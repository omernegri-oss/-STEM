// "Your look" test: the character editor in the menu (every tab, words + picture + a doodle drawn with the
// mouse), the look saved in the browser, sent to the server (checked there) and shown to a second player;
// changed again in the middle of a game from Settings. Also: a broken look from a hand-made message is cleaned.
// Output: shots/80-look-*.png   Run: node tests/browser-look.mjs
import { createRequire } from 'node:module';
import os from 'node:os'; import fs from 'node:fs'; import path from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
process.env.SAVES_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'st-look-'));
const { startServer, rooms } = await import('../server/index.js');
const OUT = process.env.SHOTS || './shots';
fs.mkdirSync(OUT, { recursive: true });
const port = 3137;
const srv = startServer(port);
const browser = await chromium.launch();
const errors = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function open(w = 1100, h = 700) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on('pageerror', e => errors.push(`PAGEERROR ${e.message}\n${e.stack}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => { window.ST_NO_ONLINE = true; localStorage.setItem('st_seen_help', '1'); localStorage.setItem('st_cam', 'tps'); });
  await page.goto(`http://localhost:${port}/?low`); await sleep(500);
  return page;
}
const waitFor = async (page, fn, ms = 12000, arg) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await page.evaluate(fn, arg)) return true; await sleep(150); } throw new Error('timeout: ' + fn); };

// ---- the editor in the menu
const A = await open();
await A.click('#m-look');
await waitFor(A, () => !document.getElementById('look').classList.contains('hidden'));
await sleep(600);
await A.screenshot({ path: `${OUT}/80-look-body.png` });
const pick = async (sel) => { await A.click(sel); await sleep(120); };
await pick('[data-key="tone"] [data-v="5"]');
await pick('[data-key="build"] [data-v="broad"]');
await pick('#look-tabs [data-tab="hair"]');
await pick('[data-key="hair"] [data-v="afro"]');
await pick('[data-key="hairC"] [data-v="10"]');
await pick('[data-key="glasses"] [data-v="shades"]');
await pick('[data-key="hat"] [data-v="headphones"]');
await pick('[data-key="hatC"] [data-v="4"]');
await A.screenshot({ path: `${OUT}/80-look-hair.png` });
await pick('#look-tabs [data-tab="clothes"]');
await pick('[data-key="top"] [data-v="7"]');
await pick('[data-key="bottom"] [data-v="shorts"]');
await pick('#lk-apron');
assert.equal(await A.evaluate(() => document.getElementById('lk-apron').checked), false, 'apron off');
await pick('#look-tabs [data-tab="print"]');
await A.fill('#lk-text', 'HELLO‮ WORLD!!!!!!!!!!'); // too long, with a hidden direction mark
await pick('.lk-icons [data-icon="star"]');
await pick('[data-ink] [data-v="2"]');
// a doodle: two strokes with two pens
const pad = await A.locator('#lk-pad').boundingBox();
const stroke = async (pts) => { await A.mouse.move(pad.x + pts[0][0] * pad.width, pad.y + pts[0][1] * pad.height); await A.mouse.down(); for (const [x, y] of pts.slice(1)) await A.mouse.move(pad.x + x * pad.width, pad.y + y * pad.height, { steps: 6 }); await A.mouse.up(); };
await stroke([[0.1, 0.1], [0.9, 0.15], [0.85, 0.3], [0.15, 0.35]]);
await pick('.lk-pens [data-pen="2"]');
await pick('.lk-pencol [data-v="7"]');
await stroke([[0.2, 0.9], [0.5, 0.7], [0.8, 0.9]]);
await sleep(700);
await A.screenshot({ path: `${OUT}/80-look-print.png` });
await pick('#look-done');
const saved = await A.evaluate(() => JSON.parse(localStorage.getItem('st_prefs')).skin);
assert.equal(saved.tone, 5); assert.equal(saved.hair, 'afro'); assert.equal(saved.glasses, 'shades'); assert.equal(saved.hat, 'headphones');
assert.equal(saved.top, 7); assert.equal(saved.bottom, 'shorts'); assert.equal(saved.apron, false);
assert.equal(saved.print.text, 'HELLO WORLD!!', 'words cut to 14 by the box (the hidden mark counted), then the mark removed');
assert.equal(saved.print.icon, 'star'); assert.equal(saved.print.ink, 2); assert.equal(saved.print.pens[1], 7);
assert.equal(saved.print.doodle.length, 536, 'doodle packed');
console.log('editor ✓', JSON.stringify(saved).length, 'bytes');

// ---- into a store: the server has the look, a friend sees it
await A.click('#m-create'); await sleep(500);
const code = await A.evaluate(() => window.__G.code);
const room = rooms.get(code), pA = [...room.players.values()][0];
await waitFor(A, () => true);
for (let i = 0; i < 40 && !pA.skin; i++) await sleep(100);
assert.deepEqual(pA.skin, saved, 'server keeps the cleaned look');
const B = await open(1100, 700);
await B.fill('#m-code', code); await B.click('#m-join'); await sleep(600);
await A.click('#l-start'); await sleep(900);
await waitFor(B, () => window.__G.players?.some(p => p.skin?.print?.text === 'HELLO WORLD!!'));
const seen = await waitFor(B, (id) => { const e = window.__dbg.actors?.players.get(id); return !!e && JSON.parse(e.skinKey || 'null')?.hair === 'afro'; }, 12000, pA.id).catch(() => false);
assert.ok(seen, 'the friend builds the player with the look');
const hasPrint = await B.evaluate((id) => { let n = 0; window.__dbg.actors.players.get(id).obj.traverse(o => { if (o.material?.userData?.print) n++; }); return n; }, pA.id);
assert.ok(hasPrint > 0, 'print mesh on the shirt');
// name the store (both vote) so the game is past the naming screen
await A.fill('#n-input', 'Look Mart ' + (Date.now() % 1000)); await sleep(300);
await A.click('#n-vote'); await B.click('#n-vote');
await waitFor(A, () => window.__G.meta && window.__G.meta.phase !== 'naming', 12000);
await sleep(400);
if (await A.evaluate(() => !document.getElementById('help').classList.contains('hidden'))) await A.click('#help-close');
for (const pg of [A, B]) if (await pg.evaluate(() => !document.getElementById('help').classList.contains('hidden'))) await pg.click('#help-close');
// stand A in front of B's camera and take a picture from B's side
const pB = [...room.players.values()].find(p => p !== pA);
// B in first person, looking along -z (towards the back wall); A 1.7 m ahead facing B (the front print: the apron is off), then turned
// away (the back print)
await B.evaluate(() => { const d = window.__dbg; d.rig.fps = true; d.rig.yaw = 0; d.rig.look = -0.05; Object.assign(d.me, { rot: 0, x: 6, z: 3, floor: 0 }); });
await A.evaluate(() => { const m = window.__dbg.me; m.x = 6; m.z = 1.3; m.rot = 0; m.floor = 0; });
await sleep(1500);
await B.screenshot({ path: `${OUT}/80-look-friend-front.png` });
await A.evaluate(() => { window.__dbg.me.rot = Math.PI; });
await sleep(1500);
await B.screenshot({ path: `${OUT}/80-look-friend.png` });
console.log('friend sees the look ✓');

// ---- change it in the game from Settings: Surprise me, Done
const before = JSON.stringify(pA.skin);
await A.click('#h-settings'); await sleep(200); await A.click('#set-look'); await sleep(400);
assert.ok(await A.evaluate(() => document.getElementById('settings').classList.contains('hidden')), 'settings closed under the editor');
// keys go to the editor, not the player
const x0 = await A.evaluate(() => window.__dbg.me.x);
await A.keyboard.down('d'); await sleep(400); await A.keyboard.up('d');
assert.equal(await A.evaluate(() => window.__dbg.me.x), x0, 'the player stays still while the editor is open');
let changed = false;
for (let i = 0; i < 6 && !changed; i++) { await A.click('#look-random'); await sleep(150); changed = await A.evaluate((b) => JSON.stringify(window.__dbg && JSON.parse(localStorage.getItem('st_prefs')).skin) !== b, before); }
await A.click('#look-done'); await sleep(500);
for (let i = 0; i < 30 && JSON.stringify(pA.skin) === before; i++) await sleep(100);
assert.notEqual(JSON.stringify(pA.skin), before, 'new look reached the server');
await waitFor(B, ([id, k]) => window.__dbg.actors.players.get(id)?.skinKey === k, 12000, [pA.id, JSON.stringify(pA.skin)]);
console.log('changed in game ✓');
// Escape closes the editor without saving
await A.click('#h-settings'); await sleep(200); await A.click('#set-look'); await sleep(300);
await A.click('#look-reset'); await A.keyboard.press('Escape'); await sleep(200);
assert.ok(await A.evaluate(() => document.getElementById('look').classList.contains('hidden')), 'escape closes');
assert.notEqual(pA.skin.hair === 'short' && pA.skin.top === -1 && !pA.skin.print.text, true, 'escape does not save');

// ---- a hand-made message with a broken look is cleaned by the server
room.handle(pB, { t: 'lobby', skin: { tone: 99, hair: '<img>', top: -5, print: { text: 'x'.repeat(500), doodle: '!!!', icon: 'nope', pens: 'x' } } });
assert.equal(pB.skin.tone, 2); assert.equal(pB.skin.hair, 'short'); assert.equal(pB.skin.top, -1);
assert.equal(pB.skin.print.text.length, 14); assert.equal(pB.skin.print.doodle, ''); assert.equal(pB.skin.print.icon, '');
room.handle(pB, { t: 'lobby', skin: 'nonsense' }); assert.equal(pB.skin, undefined);
console.log('server cleans looks ✓');

// ---- phone width: the editor fits (the two players' pages are closed first: three 3D pages at once is a lot for
// a software renderer)
await A.close(); await B.close();
const P = await browser.newPage({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 1 });
P.on('pageerror', e => errors.push(`PAGEERROR ${e.message}`));
await P.addInitScript(() => { window.ST_NO_ONLINE = true; localStorage.setItem('st_seen_help', '1'); });
await P.goto(`http://localhost:${port}/?low`); await P.waitForSelector('#m-look', { state: 'visible', timeout: 30000 });
await P.click('#m-look'); await sleep(500); await P.click('#look-tabs [data-tab="print"]'); await sleep(300);
const over = await P.evaluate(() => { const c = document.querySelector('.look-card'); return c.scrollWidth - c.clientWidth; });
assert.ok(over <= 1, 'no sideways scrolling on a phone: ' + over);
await P.screenshot({ path: `${OUT}/80-look-phone.png` });
console.log('phone ✓');

const bad = errors.filter(e => !/favicon|ERR_|net::|WebSocket/i.test(e));
if (bad.length) { console.log('errors:\n' + bad.join('\n')); process.exitCode = 1; } else console.log('errors: none');
await browser.close(); srv.close?.();
console.log(process.exitCode ? '❌ look test failed' : '✅ look test passed');
process.exit(process.exitCode || 0);
