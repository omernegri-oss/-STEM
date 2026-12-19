// Multiplayer protocol test: 4 WebSocket clients share one store; checks sync, limits, persistence.
import assert from 'node:assert/strict';
import os from 'node:os'; import fs from 'node:fs'; import path from 'node:path';
import WebSocket from 'ws';
import { STARTING_CASH } from '../shared/data.js';
process.env.SAVES_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'st-mp-'));
const { startServer, rooms } = await import('../server/index.js');

const PORT = 3190;
const srv = startServer(PORT);
const sleep = ms => new Promise(r => setTimeout(r, ms));

class Client {
  constructor(name) { this.name = name; this.msgs = []; this.state = {}; }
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
      if (m.t === 'err' || (m.t === 'fx' && m.k === 'err')) this.lastErr = m.text;
    });
    return this;
  }
  send(o) { this.ws.send(JSON.stringify(o)); }
  act(a, d = {}) { this.send({ t: 'a', a, ...d }); }
  async waitFor(fn, ms = 4000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn(this)) return true; await sleep(30); } throw new Error(`${this.name}: timeout waiting`); }
}

const A = await new Client('A').connect();
A.send({ t: 'create', name: 'Ann', color: '#ef4444' });
await A.waitFor(c => c.state.lobby);
const code = A.state.lobby.code;
const others = [];
for (const n of ['Ben', 'Cat', 'Dov']) { const c = await new Client(n).connect(); c.send({ t: 'join', code, name: n }); others.push(c); }
for (const c of others) await c.waitFor(c => c.state.lobby && c.state.lobby.players.length >= 2);
await A.waitFor(c => c.state.lobby.players.length === 4);
// unique colours assigned
assert.equal(new Set(A.state.lobby.players.map(p => p.color)).size, 4, 'unique colours');
// 5th player rejected
const E = await new Client('Eve').connect(); E.send({ t: 'join', code, name: 'Eve' });
await E.waitFor(c => c.lastErr); assert.match(E.lastErr, /full/);
// only the host can start
others[0].send({ t: 'start' }); await sleep(200);
assert.equal(A.state.lobby.started, false);
A.send({ t: 'start' });
for (const c of [A, ...others]) await c.waitFor(c => c.state.world && c.state.meta);
assert.equal(A.state.meta.phase, 'naming');

// naming: everyone must vote, editing resets votes
A.act('nameDraft', { name: 'Quad Mart' }); await sleep(150);
A.act('nameVote'); others[0].act('nameVote'); others[1].act('nameVote'); await sleep(300);
assert.equal(A.state.meta.phase, 'naming');
others[2].act('nameDraft', { name: 'Quad Market' }); await A.waitFor(c=>c.state.meta.nameDraft==='Quad Market');
assert.deepEqual(A.state.meta.nameVotes, [], 'edit resets votes');
for (const c of [A, ...others]) c.act('nameVote');
for (const c of [A, ...others]) await c.waitFor(c => c.state.meta.phase === 'prep');
assert.equal(others[1].state.world.name, 'Quad Market');

// buying happens on the store computer; everyone shares the cash
const comp = A.state.world.furniture.find(f => f.type === 'computer');
others[0].send({ t: 'p', x: comp.x + 1.5, z: comp.z + 1, rot: 0, anim: 0 }); await sleep(100);
others[0].act('buyFurniture', { type: 'shelf' });
await others[2].waitFor(c => c.state.meta.cash === STARTING_CASH - 250 - 25);
others[1].send({ t: 'p', x: comp.x + 1.5, z: comp.z + 1, rot: 0, anim: 0 }); await sleep(100);
others[1].act('order', { supplier: 'pantry', items: [{ pid: 'flour', boxes: 2 }] });
A.act('speed', { v: 3 });
await others[2].waitFor(c => c.state.world.boxes.length === 3, 30000);
// a furniture box is carried and placed
const fbox = A.state.world.boxes.find(b => b.ftype === 'shelf');
A.send({ t: 'p', x: fbox.x, z: fbox.z, rot: 0, anim: 0 }); await sleep(100);
A.act('pickup', { id: fbox.id }); await sleep(150);
A.act('place', { x: 2, z: 1, rot: 0 });
await others[1].waitFor(c => c.state.world.furniture.some(f => f.type === 'shelf'));

// positions are relayed; carried boxes are visible to others
const box = others[2].state.world.boxes.find(b => b.pid);
others[2].send({ t: 'p', x: box.x, z: box.z, rot: 0, anim: 0 }); await sleep(100);
others[2].act('pickup', { id: box.id });
await A.waitFor(c => { const p = c.state.snap?.P.find(p => p[0] === others[2].id); return p && p[5].length === 1 && Math.abs(p[1] - box.x) < 0.01; });
// disconnecting while carrying drops the box back into the world
others[2].ws.close();
await A.waitFor(c => c.state.world.boxes.filter(b => b.pid).length === 2);
// chat
others[0].send({ t: 'chat', text: 'hello team' });
await A.waitFor(c => c.msgs.some(m => m.t === 'chat' && m.text === 'hello team' && m.from === 'Ben'));
// friends get a copy of the save, and the computer they play on can keep it (importSave)
rooms.get(code).copyAt = 0; rooms.get(code).save();
await others[0].waitFor(c => c.msgs.some(m => m.t === 'saveCopy' && m.code === code && m.state && m.state.name === 'Quad Market'));
const copy = others[0].msgs.find(m => m.t === 'saveCopy');
console.log('save copy size', JSON.stringify(copy.state).length, 'bytes');
const { persistence: P } = await import('../server/index.js');
const Imp = await new Client('Imp').connect();
Imp.send({ t: 'importSave', code: 'QQCOPY', state: copy.state }); await sleep(200);
assert.ok(P.exists('QQCOPY') && P.list().find(x => x.code === 'QQCOPY').friend, 'a friend copy is kept and marked');
Imp.send({ t: 'importSave', code, state: copy.state }); await sleep(200); // the open store is not overwritten
P.remove('QQCOPY'); Imp.ws.close();
console.log('save copy for friends ✓');
// late joiner gets full state immediately
const F = await new Client('Fay').connect(); F.send({ t: 'join', code, name: 'Fay' });
await F.waitFor(c => c.state.world && c.state.world.name === 'Quad Market' && c.state.meta);

// persistence: everyone leaves, room saved, can be resumed by code
for (const c of [A, others[0], others[1], F]) c.ws.close();
await sleep(400);
const room = rooms.get(code); room.save();
const G = await new Client('Gus').connect();
G.send({ t: 'list' });
await G.waitFor(c => c.msgs.some(m => m.t === 'rooms'));
rooms.delete(code);
G.send({ t: 'create', load: code, name: 'Gus' });
await G.waitFor(c => c.state.lobby && c.state.lobby.loaded);
G.send({ t: 'start' });
await G.waitFor(c => c.state.world && c.state.world.furniture.length === 3 && c.state.meta.phase === 'prep');
// a second store cannot take the same name
const H = await new Client('Hal').connect(); H.send({ t: 'create', name: 'Hal' });
await H.waitFor(c => c.state.lobby); H.send({ t: 'start' }); await H.waitFor(c => c.state.meta);
H.act('nameDraft', { name: 'quad market' }); await sleep(100); H.act('nameVote');
await H.waitFor(c => c.lastErr && /taken/.test(c.lastErr));
// deleting a saved store: refused while it is open, refused for online friends, allowed for the player at this computer
const { persistence } = await import('../server/index.js');
persistence.save('ZZTOP', { name: 'Old Store', day: 3, level: 2, cash: 10 });
const FR = new Client('Friend'); FR.ws = new WebSocket(`ws://localhost:${PORT}/?friend=1`);
await new Promise(r => FR.ws.on('open', r)); FR.ws.on('message', d => { const m = JSON.parse(d); FR.msgs.push(m); if (m.t === 'err') FR.lastErr = m.text; });
FR.send({ t: 'deleteSave', code: 'ZZTOP' }); await FR.waitFor(c => c.lastErr && /Only the player/.test(c.lastErr));
assert.ok(persistence.exists('ZZTOP'), 'a friend cannot delete saves');
const OW = await new Client('Owner').connect();
OW.send({ t: 'deleteSave', code: code }); await OW.waitFor(c => c.lastErr && /open right now/.test(c.lastErr));
assert.ok(persistence.exists(code), 'an open store is not deleted');
OW.send({ t: 'deleteSave', code: 'ZZTOP' }); await OW.waitFor(c => c.msgs.some(m => m.t === 'rooms' && !m.saves.some(x => x.code === 'ZZTOP')));
assert.equal(persistence.exists('ZZTOP'), false, 'the owner deletes a saved store');
console.log('delete saved store ✓');
console.log('✅ multiplayer test passed');
srv.close(); process.exit(0);

