// Final check in real browsers: four players in one store (a fifth is turned away), everyone sees everyone and
// their moves, a whole day (open -> close -> report -> next day) on every screen, then the store is saved,
// closed and opened again by its code with the same day, money and fixtures. Fails on any page error.
//   node tests/browser-final.mjs
import { createRequire } from 'node:module';
import os from 'node:os'; import fs from 'node:fs'; import path from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
process.env.SAVES_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'st-final-'));
const { startServer, rooms, persistence } = await import('../server/index.js');
const { CLOSE_HOUR } = await import('../shared/data.js');
const OUT = process.env.SHOTS || './shots';
const port = 3126;
const srv = startServer(port);
const errors = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch();
async function newPage(name) {
  const ctx = await browser.newContext({ viewport: { width: 800, height: 500 } });
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error') errors.push(`[${name}] ${m.text()}`); });
  page.on('pageerror', e => errors.push(`[${name}] PAGEERROR ${e.message}\n${e.stack}`));
  await page.addInitScript(() => { window.ST_NO_ONLINE = true; localStorage.setItem('st_seen_help', '1'); localStorage.setItem('st_cam', 'tps'); });
  await page.goto(`http://localhost:${port}/?low`);
  await page.waitForFunction(() => window.__dbg, null, { timeout: 90000 });
  return page;
}
async function waitFor(page, fn, ms = 30000, arg) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await page.evaluate(fn, arg)) return true; await sleep(200); } throw new Error('timeout: ' + fn); }
const ok = (t) => console.log('ok', t);

// ---- four players join one store; a fifth is turned away
const names = ['Alice', 'Bob', 'Carol', 'Dan'];
const pages = [];
pages.push(await newPage(names[0]));
await pages[0].fill('#m-name', names[0]); await pages[0].click('#m-create');
await waitFor(pages[0], () => !document.getElementById('lobby').classList.contains('hidden'));
const code = (await pages[0].textContent('#l-code')).trim();
for (const n of names.slice(1)) {
  const p = await newPage(n); pages.push(p);
  await p.fill('#m-name', n); await p.fill('#m-code', code); await p.click('#m-join');
  await waitFor(p, () => !document.getElementById('lobby').classList.contains('hidden'));
}
const room = rooms.get(code);
assert.equal(room.players.size, 4); ok('four players in the lobby');
const fifth = await newPage('Eve');
await fifth.fill('#m-name', 'Eve'); await fifth.fill('#m-code', code); await fifth.click('#m-join'); await sleep(1500);
assert.equal(room.players.size, 4);
assert.ok(await fifth.evaluate(() => document.getElementById('lobby').classList.contains('hidden')), 'the fifth player must not get in');
await fifth.context().close(); ok('a fifth player is turned away (the store is full)');

await pages[0].click('#l-start');
await waitFor(pages[0], () => window.__G.meta && window.__G.meta.phase === 'naming');
await pages[0].fill('#n-input', 'Final Check Mart'); await sleep(300);
for (const p of pages) await p.click('#n-vote');
for (const p of pages) await waitFor(p, () => window.__G.meta.phase === 'prep', 60000);
ok('the store is named by vote and everyone is in the store');

// ---- everyone sees the other three, and sees them move
for (const p of pages) await waitFor(p, () => window.__dbg.actors.players.size === 4, 30000);
ok('every screen shows all four players');
const game = room.game;
const dan = [...game.players.values()].find(p => p.name === 'Dan');
await pages[3].evaluate(() => { const m = window.__dbg.me; m.x = 6.5; m.z = 6.5; });
for (const p of pages.slice(0, 3)) await waitFor(p, (id) => { const e = window.__dbg.actors.players.get(id); return e && Math.hypot(e.x - 6.5, e.z - 6.5) < 0.6; }, 30000, dan.id);
ok("Dan's move shows on the other three screens");

// ---- a whole day: open, close, the report on every screen, the next day
const day0 = game.s.day;
await pages[0].evaluate(() => window.__dbg.net.act('open'));
for (const p of pages) await waitFor(p, () => window.__G.meta.phase === 'open');
ok('the store opens on every screen');
// let the day run a little, then jump to closing time
game.s.speed = 3; await sleep(4000);
game.s.minute = CLOSE_HOUR * 60 - 1;
for (const p of pages) await waitFor(p, () => window.__G.meta.phase === 'report' && !document.getElementById('report').classList.contains('hidden'), 120000);
await pages[1].screenshot({ path: `${OUT}/95-final-report.png` });
ok('the day ends and every screen shows the day report');
await pages[2].click('#r-next'); // any player can start the next day
for (const p of pages) await waitFor(p, (d) => window.__G.meta.phase === 'prep' && window.__G.meta.day === d + 1 && document.getElementById('report').classList.contains('hidden'), 30000, day0);
ok(`day ${day0} -> day ${day0 + 1} on every screen`);

// ---- save, everyone leaves, the store opens again by its code with everything as it was
// something to remember: a new shelf full of stock and a different balance
if (game.gridOf(0).canPlace(game.s.furniture, 'shelf', 3, 4, 0).ok) { const f = game.newFixture('shelf', 3, 4, 0, 0); (f.slots || []).forEach((sl, i) => { sl.pid = i % 2 ? 'sugar' : 'flour'; sl.qty = 3 + i; }); game.s.furniture.push(f); game.rebuildGrid(); }
game.s.cash = 4321; game.dirtyWorld(); game.dirtyMeta();
const stocked = game.s.furniture.reduce((n, f) => n + (f.slots || []).reduce((a, sl) => a + (sl.qty || 0), 0), 0);
const before = { day: game.s.day, cash: Math.round(game.s.cash), name: game.s.name, fixtures: game.s.furniture.length, level: game.s.level };
room.save();
for (const p of pages) await p.context().close();
await sleep(1500);
rooms.delete(code); // what the server does with an empty store after a while
assert.ok(persistence.exists(code)); ok('the store was saved to disk');
const back = await newPage('Alice again');
await back.fill('#m-name', 'Alice'); await back.fill('#m-code', code); await back.click('#m-join');
await waitFor(back, () => !document.getElementById('lobby').classList.contains('hidden'), 60000);
await back.click('#l-start'); // a saved store opens in the lobby; the host starts it
await waitFor(back, () => window.__G && window.__G.meta && window.__G.meta.name && window.__G.world, 60000);
const after = await back.evaluate(() => ({ day: window.__G.meta.day, cash: Math.round(window.__G.meta.cash), name: window.__G.meta.name, fixtures: window.__G.world.furniture.length, level: window.__G.meta.level, phase: window.__G.meta.phase }));
console.log('before', JSON.stringify(before), 'after', JSON.stringify(after));
for (const k of ['day', 'cash', 'name', 'fixtures', 'level']) assert.equal(after[k], before[k], k);
assert.ok(before.fixtures >= 3, 'the new shelf was placed');
const stockedAfter = rooms.get(code).game.s.furniture.reduce((n, f) => n + (f.slots || []).reduce((a, sl) => a + (sl.qty || 0), 0), 0);
assert.ok(stocked > 0); assert.equal(stockedAfter, stocked, 'stock on the shelves');
ok(`the new shelf and its ${stocked} items came back too`);
ok('opened again by code: same day, money, name, level and fixtures');
await back.screenshot({ path: `${OUT}/96-final-reopened.png` });

console.log('errors:', errors.length ? errors : 'none');
await browser.close(); srv.close();
if (errors.length) process.exit(1);
console.log('✅ final browser check passed');
process.exit(0);
