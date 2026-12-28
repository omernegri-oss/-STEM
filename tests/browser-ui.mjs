// UI interaction test: butcher routine with real keys, fridge doors, build card, computer tabs (prices, staff,
// bills, messages / flash sale), level-up chat line, report -> next day.
import { createRequire } from 'node:module';
import os from 'node:os'; import fs from 'node:fs'; import path from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
process.env.SAVES_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'st-ui-'));
const { startServer, rooms } = await import('../server/index.js');
const { deptSpots } = await import('../shared/grid.js');
const OUT = process.env.SHOTS || './shots';
const port = 3131;
const srv = startServer(port);
const browser = await chromium.launch();
const errors = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const page = await browser.newPage({ viewport: { width: 1000, height: 640 } });
page.on('pageerror', e => errors.push(`PAGEERROR ${e.message}\n${e.stack}`));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.addInitScript(() => { window.ST_NO_ONLINE = true; localStorage.setItem('st_seen_help', '1'); localStorage.setItem('st_cam', 'tps'); });
await page.goto(`http://localhost:${port}/?low`); await sleep(600);
await page.click('#m-create'); await sleep(400); await page.click('#l-start'); await sleep(600);
const code = await page.evaluate(() => window.__G.code);
const room = rooms.get(code), g = room.game, p = [...room.players.values()][0];
const E = (fn) => page.evaluate(fn);
const waitFor = async (fn, ms = 12000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await E(fn)) return true; await sleep(150); } throw new Error('timeout: ' + fn); };
const tp = (x, z, rot = 0) => page.evaluate(([x, z, rot]) => { const m = window.__dbg.me; m.x = x; m.z = z; m.rot = rot; }, [x, z, rot]);
g.act(p, { a: 'nameDraft', name: 'UI Test ' + Date.now() % 1000 }); g.act(p, { a: 'nameVote' });
g.s.level = 6; g.s.cash = 80000;
const put = (type, x, z, rot = 0) => { g.s.furniture.push(g.newFixture(type, x, z, rot, 0)); g.rebuildGrid(); g.dirtyWorld(); return g.s.furniture.at(-1); };
const butcher = put('butcher', 2, 1, 0);
const fridge = put('fridge', 7, 0, 0);
butcher.slots[0] = { pid: 'ribeye', qty: 8, exp: 99, expired: false };
await waitFor(() => window.__G.world.furniture.length === 4);

// --- fridge doors: open with E, then stock, then close
p.carry = [{ pid: 'milk', qty: 10, exp: 99 }];
await tp(fridge.x + 1, fridge.z + 1.45, Math.PI);
await waitFor(() => window.__dbg.lastInter?.action?.a === 'door');
// what you carry and the names of the players share a corner: neither may cover the other
await waitFor(() => !document.getElementById('carry').classList.contains('hidden') && document.querySelector('#playerlist .pp'));
assert.ok(await E(() => { const r = id => document.getElementById(id).getBoundingClientRect(), c = r('carry'); return c.bottom <= r('playerlist').top && c.top >= r('chat').bottom; }), 'the carry line is clear of the player names and the chat');
await page.keyboard.press('e');
await waitFor(() => window.__G.world.furniture.find(f => f.type === 'fridge').open);
await waitFor(() => window.__dbg.lastInter?.action?.a === 'stock');
await page.keyboard.down('e'); await waitFor(() => !(window.__G.carry || []).length, 15000); await page.keyboard.up('e');
await page.screenshot({ path: `${OUT}/70-fridge-open.png` });
await waitFor(() => window.__dbg.lastInter?.action?.a === 'door');
await page.keyboard.press('e');
await waitFor(() => !window.__G.world.furniture.find(f => f.type === 'fridge').open);
console.log('fridge door ✓');

// --- butcher: fridge -> station -> counter with real keys
g.act(p, { a: 'open' });
const { spawnCustomer } = await import('../server/customers.js');
const c = spawnCustomer(g); c.counterReq = { pid: 'ribeye', qty: 2, cat: 'meat' }; c.list = [];
const sp = deptSpots(butcher);
await tp(...sp.counterSpot, 0);
await waitFor(() => (window.__G.snap?.N || []).some(n => n[1]), 40000);
await tp(...sp.fridgeSpot, Math.PI);
await waitFor(() => window.__dbg.lastInter?.action?.a === 'deptTake');
await page.screenshot({ path: `${OUT}/71-butcher-fridge.png` });
await page.keyboard.press('e');
await waitFor(() => (window.__G.carry || [])[0] === 'raw:ribeye');
await tp(...sp.stationSpot, Math.PI);
await waitFor(() => window.__dbg.lastInter?.action?.a === 'deptCut');
await page.keyboard.down('e'); await waitFor(() => (window.__G.carry || [])[0] === 'pack:ribeye', 15000); await page.keyboard.up('e');
await tp(...sp.counterSpot, 0);
await waitFor(() => window.__dbg.lastInter?.action?.a === 'deptServe');
await page.screenshot({ path: `${OUT}/72-butcher-serve.png` });
await page.keyboard.press('e');
await waitFor(() => window.__G.meta.stats.butcher >= 1);
assert.equal(butcher.slots[0].qty, 6);
console.log('butcher routine ✓');

// --- build card: pack the fridge into a box
await tp(9, 5); await page.keyboard.press('b'); await sleep(300);
await page.evaluate((id) => { window.__dbg.build.selected = id; window.__dbg.build.render(); }, fridge.id);
await page.click('#buildbar [data-act="pack"]');
await waitFor(() => window.__G.world.boxes.some(b => b.ftype === 'fridge'));
await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
console.log('pack into box ✓');

// --- computer tabs (keep the clock at midday so the end-of-day report doesn't cover the screen)
g.s.minute = Math.min(g.s.minute, 12 * 60);
// click a panel button from the page once it is there (the panel re-renders while the game runs, so
// Playwright's own click can keep waiting for it to hold still on a slow machine)
const tap = async (sel) => { const t0 = Date.now(); while (!(await page.evaluate((q) => !!document.querySelector(q), sel))) { if (Date.now() - t0 > 30000) throw new Error('no ' + sel); await sleep(150); } await page.evaluate((q) => document.querySelector(q).click(), sel); };
const comp = g.s.furniture.find(f => f.type === 'computer');
await tp(comp.x + 1.5, comp.z + 1, -Math.PI / 2);
await waitFor(() => window.__dbg.lastInter?.action?.a === '_computer');
await page.keyboard.press('e'); await sleep(300);
await tap('[data-goto="prices"]'); await sleep(300);
await page.fill('input[data-price="flour"]', '99'); await page.keyboard.press('Tab');
await waitFor(() => window.__G.world.prices.flour === 4.58);
console.log('price max limit ✓');
g.s.day = Math.max(g.s.day, 6); // staff can be hired from day 6
g.s.candidates.push({ id: g.id(), name: 'Testy McTest', role: 'butcher', skill: 5, speed: 1.2, salary: 99, seed: 3 }); g.dirtyMeta();
await tap('[data-goto="staff"]'); await sleep(500);
await tap(`[data-act="hire"][data-id="${g.s.candidates.at(-1).id}"]`);
await waitFor(() => window.__G.meta.staff.length === 1);
console.log('hire ✓');
g.triggerEvent('sale');
await page.evaluate(() => document.querySelector('[data-goto="messages"]').click()); await sleep(500); // script click: the panel refreshes while the game runs
await page.screenshot({ path: `${OUT}/73-messages-sale.png` });
await page.evaluate(() => document.querySelector('[data-act="sale"][data-v="1"]').click()); // the panel refreshes while the game runs
await waitFor(() => window.__G.meta.saleActive === true);
console.log('flash sale via messages ✓');

// --- level up appears in chat
g.addXp(8000);
await waitFor(() => /store level \d+/i.test(document.getElementById('chat-log').textContent));
console.log('level-up chat ✓');

// --- report, then pay the bill on the computer
g.s.lastBillDay = g.s.day - 7; // the weekly bill comes tonight
g.customers = []; g.s.minute = 22 * 60 + 1; g.s.phase = 'closing';
await waitFor(() => window.__G.meta.phase === 'report');
await waitFor(() => !document.getElementById('report').classList.contains('hidden'));
const dayNow = g.s.day;
await page.click('#r-next');
await waitFor(new Function(`return window.__G.meta.day === ${dayNow + 1}`));
await page.keyboard.press('Escape'); await sleep(200);
await waitFor(() => window.__dbg.lastInter?.action?.a === '_computer');
await page.keyboard.press('e'); await sleep(300);
await tap('[data-goto="bills"]'); await sleep(400);
await page.screenshot({ path: `${OUT}/74-bills.png` });
await tap('[data-act="paybill"]');
await waitFor(() => window.__G.meta.bills.every(b => b.paid));
console.log('bill paid ✓');

// --- feedback from Settings: typing does not move the player, Send needs a kind and some text (tests never send)
await page.keyboard.press('Escape'); await sleep(200);
await page.click('#h-settings'); await sleep(200); await page.click('#set-feedback'); await sleep(200);
assert.ok(await E(() => !document.getElementById('feedback').classList.contains('hidden') && document.getElementById('settings').classList.contains('hidden')));
const before = await E(() => [window.__dbg.me.x, window.__dbg.me.z]);
await page.click('#fb-text'); await page.keyboard.type('www sss the shelves are hard to see at night');
assert.ok(await E(() => document.getElementById('fb-send').disabled), 'Send waits for a kind');
await page.click('#fb-kind [data-k="other"]'); assert.ok(await E(() => !document.getElementById('fb-send').disabled));
const after = await E(() => [window.__dbg.me.x, window.__dbg.me.z]);
assert.ok(Math.hypot(after[0] - before[0], after[1] - before[1]) < 0.05, 'typing in the box does not walk');
await page.screenshot({ path: `${OUT}/75-feedback.png` });
await page.click('#fb-send');
await waitFor(() => /Thank you/.test(document.getElementById('fb-msg').textContent));
await waitFor(() => document.getElementById('feedback').classList.contains('hidden'), 4000);
console.log('feedback ✓');
console.log('errors:', errors.length ? errors.join('\n') : 'none');
await browser.close(); srv.close(); process.exit(errors.length ? 1 : 0);
