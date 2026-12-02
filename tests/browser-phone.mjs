// Phone test: an emulated phone held sideways plays the website with the on-screen controls.
// Joystick walks, dragging looks around, tapping clicks, and the buttons act like the keyboard keys.
import { createRequire } from 'node:module';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DIST = path.join(ROOT, 'dist'), OUT = process.env.SHOTS || path.join(ROOT, 'shots');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
const srv = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html'; fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(d); }); }).listen(3177);
const browser = await chromium.launch();
const phone = devices['Pixel 7 landscape'] || { viewport: { width: 915, height: 412 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2.6 };
const ctx = await browser.newContext({ ...phone });
const page = await ctx.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message));
await page.addInitScript(() => { window.ST_NO_ONLINE = true; localStorage.setItem('st_seen_help', '1'); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const E = (fn, a) => page.evaluate(fn, a);
const waitFor = async (fn, ms = 60000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await E(fn)) return; await sleep(250); } throw new Error('timeout ' + fn); };
// a finger on an element: start, move by (dx, dy), lift
const touch = (sel, dx, dy, holdMs = 0) => E(async ([sel, dx, dy, holdMs]) => {
  const el = document.querySelector(sel), r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  const mk = (cx, cy) => new Touch({ identifier: 7, target: el, clientX: cx, clientY: cy });
  const fire = (type, t) => el.dispatchEvent(new TouchEvent(type, { touches: type === 'touchend' ? [] : [t], changedTouches: [t], bubbles: true, cancelable: true }));
  fire('touchstart', mk(x, y));
  for (let i = 1; i <= 5; i++) fire('touchmove', mk(x + dx * i / 5, y + dy * i / 5));
  await new Promise(r => setTimeout(r, holdMs));
  fire('touchend', mk(x + dx, y + dy));
}, [sel, dx, dy, holdMs]);

await page.goto('http://localhost:3177/');
await waitFor(() => window.__dbg);
assert.ok(await E(() => document.body.classList.contains('touch')), 'phone mode is on');
await E(() => document.querySelector('#m-create').click()); await waitFor(() => !document.getElementById('lobby').classList.contains('hidden'));
await E(() => document.querySelector('#l-start').click()); await waitFor(() => window.__G.meta && window.__G.meta.phase === 'naming');
await page.fill('#n-input', 'Phone Mart'); await E(() => document.querySelector('#n-vote').click());
await waitFor(() => window.__G.meta.phase === 'prep');
assert.ok(await E(() => !document.getElementById('touch').hidden), 'on-screen controls are shown');
await sleep(1500);
await page.screenshot({ path: `${OUT}/93-phone.png` });
// walk: hold the joystick forward for a moment
const p0 = await E(() => ({ x: window.__dbg.me.x, z: window.__dbg.me.z }));
await touch('.tc-stick', 0, -60, 1500);
const p1 = await E(() => ({ x: window.__dbg.me.x, z: window.__dbg.me.z }));
const walked = Math.hypot(p1.x - p0.x, p1.z - p0.z);
console.log('walked', walked.toFixed(2), 'm');
assert.ok(walked > 0.3, 'the joystick walks');
// look: drag on the game view
const yaw0 = await E(() => window.__dbg.rig.yaw);
await touch('#game', 160, 0, 200);
await sleep(300);
const yaw1 = await E(() => window.__dbg.rig.yaw);
console.log('yaw', yaw0.toFixed(2), '->', yaw1.toFixed(2));
assert.ok(Math.abs(yaw1 - yaw0) > 0.05, 'dragging turns the view');
// a button is a key: VIEW switches the camera
const fps0 = await E(() => window.__dbg.rig.fps);
await touch('[data-key="v"]', 0, 0, 120); await sleep(400);
assert.notEqual(await E(() => window.__dbg.rig.fps), fps0, 'the VIEW button switches the camera');
await touch('[data-key="v"]', 0, 0, 120); await sleep(300);
// the dock is tappable: Money panel
await E(() => document.querySelector('#dock [data-panel="finance"]').click()); await sleep(600);
assert.ok(await E(() => !document.getElementById('panel').classList.contains('hidden')), 'panels open on the phone');
await page.screenshot({ path: `${OUT}/94-phone-panel.png` });
await E(() => document.getElementById('p-close').click());
// holding the phone upright asks to turn it
await page.setViewportSize({ width: 412, height: 915 }); await sleep(400);
assert.ok(await E(() => getComputedStyle(document.getElementById('rotate-note')).display !== 'none'), 'portrait asks to turn the phone');
console.log('errors:', errors.length ? errors : 'none');
assert.equal(errors.length, 0);
console.log('✅ phone test passed');
await browser.close(); srv.close();
