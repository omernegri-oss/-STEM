// Co-op stability over the real WebSocket server: two players acting at the same moment, dropping out and coming
// back, cash and stock staying the same for everyone, and stores saved by older versions of the game loading.
import assert from 'node:assert/strict';
import os from 'node:os'; import fs from 'node:fs'; import path from 'node:path';
import WebSocket from 'ws';
process.env.SAVES_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'st-coop-'));
const { startServer, rooms } = await import('../server/index.js');
const { Game } = await import('../server/game.js');
const { FLOORS } = await import('../shared/data.js');

// any error inside the game loop fails the test (the server only logs them)
const loopErrors = []; const logErr = console.error; console.error = (...a) => { if (/tick error/.test(String(a[0]))) loopErrors.push(String(a[0]) + ' ' + String(a[1]).slice(0, 120)); logErr(...a); };
const PORT = 3193;
startServer(PORT);
const sleep = ms => new Promise(r => setTimeout(r, ms));
class Client {
  constructor(name) { this.name = name; this.msgs = []; this.state = {}; this.errs = []; }
  async connect() {
    this.ws = new WebSocket(`ws://localhost:${PORT}`);
    await new Promise((res, rej) => { this.ws.on('open', res); this.ws.on('error', rej); });
    this.ws.on('message', d => {
      const m = JSON.parse(d); this.msgs.push(m);
      if (m.t === 'joined') this.id = m.id;
      if (m.t === 'w') this.state.world = m.world;
      if (m.t === 'm') this.state.meta = m.meta;
      if (m.t === 's') this.state.snap = m;
      if (m.t === 'lobby') this.state.lobby = m;
      if (m.t === 'err' || (m.t === 'fx' && m.k === 'err')) this.errs.push(m.text);
    });
    return this;
  }
  send(o) { this.ws.send(JSON.stringify(o)); }
  act(a, d = {}) { this.send({ t: 'a', a, ...d }); }
  at(x, z) { this.send({ t: 'p', x, z, rot: 0, anim: 0 }); }
  me() { return this.state.snap?.P.find(p => p[0] === this.id); }
  async waitFor(fn, ms = 6000, what = 'condition') { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn(this)) return true; await sleep(25); } throw new Error(`${this.name}: timeout waiting for ${what}`); }
}
const same = async (a, b, what) => { await sleep(250); assert.deepEqual(a.state.meta.cash, b.state.meta.cash, `${what}: cash`); assert.equal(a.state.world.boxes.length, b.state.world.boxes.length, `${what}: boxes`); };

// --- two friends start a store
const A = await new Client('A').connect(); A.send({ t: 'create', name: 'Ann' }); await A.waitFor(c => c.state.lobby, 6000, 'lobby');
const code = A.state.lobby.code;
let B = await new Client('B').connect(); B.send({ t: 'join', code, name: 'Ben' }); await A.waitFor(c => c.state.lobby.players.length === 2);
A.send({ t: 'start' }); await A.waitFor(c => c.state.meta?.phase === 'naming');
A.act('nameDraft', { name: 'Coop Corner' }); await sleep(150); A.act('nameVote'); B.act('nameVote');
await B.waitFor(c => c.state.meta?.phase === 'prep', 6000, 'prep');
const game = rooms.get(code).game;
const comp = A.state.world.furniture.find(f => f.type === 'computer');
A.at(comp.x + 1.5, comp.z + 1); B.at(comp.x + 1.2, comp.z + 1.3); await sleep(150);

// --- both buy at the same moment with money for only one: one purchase, never below zero, same cash for both
game.s.cash = 300;
A.act('buyFurniture', { type: 'shelf' }); B.act('buyFurniture', { type: 'shelf' });
await A.waitFor(c => c.state.meta.orders.length >= 1);
await sleep(300);
assert.equal(game.s.orders.length, 1, 'only one shelf bought'); assert.ok(game.s.cash >= 0, 'cash not negative');
assert.equal(A.state.meta.cash, 25); await same(A, B, 'after buying together');
assert.ok(B.errs.some(e => /cash|money|afford/i.test(e)) || A.errs.some(e => /cash|money|afford/i.test(e)), 'the second buyer is told why');

// --- both order stock at once: both orders go through and the cash adds up exactly
game.s.cash = 200;
A.act('order', { supplier: 'pantry', items: [{ pid: 'flour', boxes: 1 }] }); B.act('order', { supplier: 'pantry', items: [{ pid: 'sugar', boxes: 1 }] });
await A.waitFor(c => c.state.meta.orders.length === 3, 6000, 'two stock orders');
const spent = game.s.orders.filter(o => o.supplier === 'pantry').reduce((t, o) => t + o.total, 0);
assert.ok(Math.abs(200 - spent - game.s.cash) < 0.005, 'cash = before − both orders'); await same(A, B, 'after two orders');

// --- deliveries arrive; both grab the same box at the same moment: one carries it, it is not duplicated
A.act('speed', { v: 3 });
await A.waitFor(c => c.state.world.boxes.length === 3 && !c.state.meta.orders.length, 40000, 'deliveries');
A.act('speed', { v: 1 });
const box = A.state.world.boxes.find(b => b.pid);
A.at(box.x, box.z); B.at(box.x + 0.1, box.z); await sleep(150);
A.act('pickup', { id: box.id }); B.act('pickup', { id: box.id });
await sleep(400);
const carriers = [...game.players.values()].filter(p => p.carry.length === 1 && p.carry[0].pid === box.pid);
assert.equal(carriers.length, 1, 'exactly one player carries the box');
assert.equal(game.s.boxes.filter(b => b.id === box.id).length, 0, 'the carried box left the floor');
await same(A, B, 'after grabbing together');

// --- the carrier drops out: the box comes back, the other player keeps playing, nobody is left behind as a ghost
const carrier = carriers[0].id === A.id ? A : B, other = carrier === A ? B : A;
const nBoxes = game.s.boxes.length;
carrier.ws.close();
await other.waitFor(c => c.state.world.boxes.length === nBoxes + 1, 6000, 'box back after disconnect');
assert.equal(game.players.size, 1, 'the player who left is gone from the store');

// --- they come back (several times, quickly): one player per person, the full store state at once
let back;
for (let i = 0; i < 4; i++) {
  back = await new Client('back' + i).connect(); back.send({ t: 'join', code, name: carrier === A ? 'Ann' : 'Ben' });
  await back.waitFor(c => c.state.world && c.state.meta, 6000, 'state after rejoin');
  if (i < 3) { back.ws.close(); await sleep(120); }
}
await sleep(400);
assert.equal(game.players.size, 2, `no ghost players after rejoining (${[...game.players.values()].map(p => p.name)})`);
assert.equal(back.state.meta.cash, game.s.cash); assert.equal(back.state.world.boxes.length, game.s.boxes.length);
assert.equal(back.state.world.name, 'Coop Corner');

// --- both stock the same shelf at once (no shelf over-fill, no lost items)
game.s.furniture.push({ id: 950, type: 'shelf', x: 3, z: 3, rot: 0, floor: 0, slots: Array.from({ length: 8 }, () => ({ pid: null, qty: 0, exp: 0, expired: false })) }); game.rebuildGrid(); game.dirtyWorld();
const pBoxes = game.s.boxes.filter(b => b.pid).slice(0, 2);
assert.equal(pBoxes.length, 2, 'two product boxes to stock');
const [c1, c2] = [other, back];
const items0 = pBoxes.reduce((t, b) => t + b.qty, 0);
c1.at(pBoxes[0].x, pBoxes[0].z); await sleep(120); c1.act('pickup', { id: pBoxes[0].id });
c2.at(pBoxes[1].x, pBoxes[1].z); await sleep(120); c2.act('pickup', { id: pBoxes[1].id });
await sleep(300);
c1.at(4, 4.45); c2.at(4.2, 4.45); await sleep(150);
for (let k = 0; k < 12; k++) { c1.act('stock', { id: 950, n: 6 }); c2.act('stock', { id: 950, n: 6 }); await sleep(30); }
await sleep(400);
const shelf = game.s.furniture.find(f => f.id === 950);
const onShelf = shelf.slots.reduce((t, s) => t + (s?.qty || 0), 0);
const inHands = [...game.players.values()].reduce((t, p) => t + p.carry.filter(b => b.pid).reduce((u, b) => u + b.qty, 0), 0);
assert.equal(onShelf + inHands, items0, `items kept: shelf ${onShelf} + hands ${inHands} = ${items0}`);
await sleep(300);
const seen = back.state.world.furniture.find(f => f.id === 950);
assert.equal(seen.slots.reduce((t, s) => t + (s?.qty || 0), 0), onShelf, 'the shelf looks the same to the rejoined player');
for (const c of [A, B, back, other]) try { c.ws.close(); } catch {}

// --- stores saved by older versions of the game (made with those versions, tests/fixtures/saves) still load
const dir = new URL('./fixtures/saves/', import.meta.url);
const files = fs.readdirSync(dir).filter(f => f.endsWith('.json'));
assert.ok(files.length >= 3, 'old saves present');
for (const f of files) {
  const state = JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8'));
  const g = new Game('OLD' + files.indexOf(f), JSON.parse(JSON.stringify(state)), { fx: () => {}, isNameTaken: () => false, save: () => {} });
  assert.equal(g.s.cash, state.cash, `${f}: cash kept`); assert.equal(g.s.day, state.day, `${f}: day kept`);
  assert.deepEqual(g.s.furniture.map(x => x.type), state.furniture.map(x => x.type), `${f}: furniture kept`);
  assert.ok(FLOORS.some(x => x.id === g.s.floor), `${f}: floor is a known style (${g.s.floor})`);
  assert.ok(g.s.styles?.floor?.length, `${f}: owned floors`);
  const items = (st) => st.furniture.reduce((t, x) => t + (x.slots || []).reduce((u, s) => u + (s?.qty || 0), 0), 0);
  assert.equal(items(g.s), items(state), `${f}: stock on shelves kept`);
  // it plays on: an hour of game time without errors, views can be sent to players
  for (let i = 0; i < 240; i++) g.tick(0.25);
  JSON.stringify(g.metaView()); JSON.stringify(g.worldView());
  // and it saves and loads again in the new format
  const again = new Game('AGN' + files.indexOf(f), JSON.parse(JSON.stringify(g.serialize())), { fx: () => {}, isNameTaken: () => false, save: () => {} });
  assert.equal(again.s.cash, g.s.cash);
}
// loading one through the server (as "Saved stores" does), and a friend joining it
fs.copyFileSync(new URL(files[0], dir), path.join(process.env.SAVES_DIR, 'OLDSV.json.tmp'));
fs.writeFileSync(path.join(process.env.SAVES_DIR, 'OLDSV.json'), JSON.stringify({ code: 'OLDSV', savedAt: Date.now(), state: JSON.parse(fs.readFileSync(new URL(files[0], dir), 'utf8')) }));
fs.rmSync(path.join(process.env.SAVES_DIR, 'OLDSV.json.tmp'));
const H = await new Client('H').connect(); H.send({ t: 'create', load: 'OLDSV', name: 'Ann' });
await H.waitFor(c => c.state.lobby && c.state.lobby.loaded, 6000, 'old save lobby');
const J = await new Client('J').connect(); J.send({ t: 'join', code: H.state.lobby.code, name: 'Jo' });
await H.waitFor(c => c.state.lobby.players.length === 2);
H.send({ t: 'start' });
await J.waitFor(c => c.state.world && c.state.world.furniture.some(f => f.type === 'shelf') && c.state.meta, 8000, 'old store running');
assert.ok(!H.errs.length && !J.errs.length, 'no errors: ' + [...H.errs, ...J.errs].join(', '));
H.ws.close(); J.ws.close();
assert.deepEqual(loopErrors, [], 'no errors in the game loop');
console.log('✅ co-op stability test passed');
process.exit(0);
