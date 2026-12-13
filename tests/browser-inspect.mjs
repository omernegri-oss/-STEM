// Inspecting a product up close: from the price calculator's button and with I while carrying a box; the package
// turns to its back (nutrition table) with the Back button, by dragging and with the arrow keys; the player does not
// walk while inspecting, the store is not drawn underneath, Esc closes it. Also on a phone-sized screen.
// Output: shots/88-inspect-*.png   Run: node tests/browser-inspect.mjs
import { createRequire } from 'node:module';
import os from 'node:os'; import fs from 'node:fs'; import path from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
process.env.SAVES_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'st-inspect-'));
const { startServer, rooms } = await import('../server/index.js');
const OUT = process.env.SHOTS || './shots';
fs.mkdirSync(OUT, { recursive: true });
const port = 3139;
const srv = startServer(port);
const browser = await chromium.launch();
const errors = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const waitFor = async (page, fn, ms = 12000, arg) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await page.evaluate(fn, arg)) return true; await sleep(150); } throw new Error('timeout: ' + fn); };
async function start(viewport) {
  const page = await browser.newPage({ viewport });
  page.on('pageerror', e => errors.push(`PAGEERROR ${e.message}\n${e.stack}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => { window.ST_NO_ONLINE = true; localStorage.setItem('st_seen_help', '1'); localStorage.setItem('st_cam', 'tps'); localStorage.setItem('st_gfx_auto', '0'); });
  await page.goto(`http://localhost:${port}/?low`); await sleep(500);
  await page.click('#m-create'); await sleep(500);
  await page.click('#l-start'); await sleep(900);
  await page.fill('#n-input', 'Inspect Mart ' + (Date.now() % 1000)); await page.click('#n-vote');
  await waitFor(page, () => window.__G.meta && window.__G.meta.phase !== 'naming');
  await sleep(500);
  if (await page.evaluate(() => !document.getElementById('help').classList.contains('hidden'))) await page.click('#help-close');
  return page;
}
const isOpen = (page) => page.evaluate(() => window.__dbg.inspector.isOpen && !document.getElementById('inspect').classList.contains('hidden'));
const calls = (page) => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(window.__dbg.S.renderer.info.render.calls)))));

// ---- from the price calculator
const A = await start({ width: 1100, height: 700 });
const storeCalls = await calls(A);
await A.evaluate(() => window.__dbg.ui.priceCalc('chips'));
await A.waitForSelector('.pc-wrap [data-inspect]');
await A.click('.pc-wrap [data-inspect]');
await waitFor(A, () => window.__dbg.inspector.isOpen);
assert.ok(await isOpen(A), 'the inspect view opens from the price calculator');
assert.equal(await A.$('.pc-wrap'), null, 'the price calculator closes');
assert.equal(await A.textContent('#insp-name'), await A.evaluate(() => window.__dbg.inspector.product.name), 'the product name is shown');
await sleep(500);
const inspCalls = await calls(A);
assert.ok(inspCalls < 20 && storeCalls > 100, `only the product is drawn (draw calls: store ${storeCalls}, inspecting ${inspCalls})`);
await A.screenshot({ path: `${OUT}/88-inspect-front.png` });
assert.equal(await A.evaluate(() => window.__dbg.inspector.side), 'front');
await A.click('#insp-back'); await sleep(900);
assert.equal(await A.evaluate(() => window.__dbg.inspector.side), 'back', 'Back turns the package around');
assert.ok(await A.evaluate(() => document.getElementById('insp-back').classList.contains('on')), 'the Back button is lit');
await A.screenshot({ path: `${OUT}/88-inspect-back.png` });
console.log('price calculator → inspect, front and back ✓');

// drag to turn, arrow keys, zoom; the player does not walk meanwhile
const yaw0 = await A.evaluate(() => window.__dbg.inspector._state().yaw);
await A.mouse.move(550, 350); await A.mouse.down(); await A.mouse.move(700, 330, { steps: 8 }); await A.mouse.up(); await sleep(300);
const yaw1 = await A.evaluate(() => window.__dbg.inspector._state().yaw);
assert.ok(Math.abs(yaw1 - yaw0) > 1, 'dragging turns it: ' + (yaw1 - yaw0).toFixed(2));
await A.keyboard.press('ArrowRight'); await sleep(700);
const yaw2 = await A.evaluate(() => window.__dbg.inspector._state().yaw);
assert.ok(Math.abs(yaw2 - yaw1 - Math.PI / 2) < 0.25, 'the right arrow turns a quarter: ' + (yaw2 - yaw1).toFixed(2));
await A.mouse.move(550, 350); await A.mouse.wheel(0, -400); await sleep(200);
assert.ok(await A.evaluate(() => window.__dbg.inspector._state().zoom < 1), 'scrolling zooms in');
const pos0 = await A.evaluate(() => [window.__dbg.me.x, window.__dbg.me.z]);
await A.keyboard.down('w'); await sleep(600); await A.keyboard.up('w');
const pos1 = await A.evaluate(() => [window.__dbg.me.x, window.__dbg.me.z]);
assert.ok(Math.hypot(pos1[0] - pos0[0], pos1[1] - pos0[1]) < 0.01, 'the player stands still while inspecting');
await A.keyboard.press('Escape'); await sleep(300);
assert.ok(!(await isOpen(A)), 'Esc closes it');
assert.ok((await calls(A)) > 100, 'the store is drawn again');
console.log('turning, zoom, standing still, Esc ✓');

// ---- I while carrying a box of a product
const room = rooms.get(await A.evaluate(() => window.__G.code)), p = [...room.players.values()][0];
p.carry = [{ id: 'test-box', pid: 'milk', qty: 6 }];
await waitFor(A, () => (window.__G.carry || []).includes('milk'));
await A.keyboard.press('i');
await waitFor(A, () => window.__dbg.inspector.isOpen);
assert.equal(await A.evaluate(() => window.__dbg.inspector.product.id), 'milk', 'I inspects the product in the carried box');
assert.match(await A.textContent('#insp-sub'), /box you carry/);
await A.keyboard.press('i'); await sleep(200);
assert.ok(!(await isOpen(A)), 'I again closes it');
p.carry = [{ dept: 'pack', pid: 'ribeye' }];
await waitFor(A, () => (window.__G.carry || []).includes('pack:ribeye'));
await A.keyboard.press('i'); await waitFor(A, () => window.__dbg.inspector.isOpen); await sleep(500);
assert.equal(await A.evaluate(() => window.__dbg.inspector.product.id), 'ribeye', 'a wrapped cut of meat can be inspected');
await A.screenshot({ path: `${OUT}/88-inspect-meat.png` });
await A.keyboard.press('Escape');
p.carry = [];
console.log('I with a box and with meat ✓');

// ---- a phone
const P = await start({ width: 390, height: 844 });
await P.evaluate(() => window.__dbg.inspectProduct('cereal', 'From the shelf'));
await waitFor(P, () => window.__dbg.inspector.isOpen); await sleep(500);
const over = await P.evaluate(() => document.documentElement.scrollWidth - innerWidth);
assert.ok(over <= 0, 'no sideways scrolling on a phone');
const box = await P.evaluate(() => { const b = document.querySelector('.insp-bottom').getBoundingClientRect(); return [b.left, b.right, innerWidth]; });
assert.ok(box[0] >= 0 && box[1] <= box[2], 'the buttons fit the screen');
await P.screenshot({ path: `${OUT}/88-inspect-phone.png` });
await P.click('#insp-back'); await sleep(900);
await P.screenshot({ path: `${OUT}/88-inspect-phone-back.png` });
await P.click('#insp-close'); await sleep(200);
assert.ok(!(await isOpen(P)), 'Close closes it');
console.log('phone ✓');

console.log('errors:', errors.length ? errors.join('\n') : 'none');
await browser.close(); srv.close();
if (errors.length) process.exit(1);
console.log('✅ inspect test passed');
process.exit(0);
