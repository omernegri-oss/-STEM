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
// the start screen fits a finger: 44px targets that don't steal each other's taps, no keyboard help, New Store in view
await sleep(400); await page.screenshot({ path: `${OUT}/92-phone-start.png` });
for (const [width, height] of [[phone.viewport.width, phone.viewport.height], [844, 390], [640, 360]]) {
  await page.setViewportSize({ width, height }); await sleep(200);
  const start = await E(() => {
    const menu = document.getElementById('menu'), on = e => e.checkVisibility() && e.getBoundingClientRect().width > 0, create = document.getElementById('m-create').getBoundingClientRect(), small = [];
    const newStore = create.bottom <= innerHeight; // before anything below scrolls the menu
    for (const e of [...menu.querySelectorAll('button, a.btn, select, input:not([type=checkbox]), label.check')].filter(on)) {
      e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      if ([[0, -21], [0, 21], [-21, 0], [21, 0]].some(([dx, dy]) => { const h = document.elementFromPoint(x + dx, y + dy); return !h || (h !== e && !e.contains(h)); })) small.push(e.id || e.getAttribute('aria-label') || e.textContent.trim());
    }
    menu.scrollTop = 0;
    return { newStore, small, zoom: [...menu.querySelectorAll('select, input:not([type=checkbox])')].filter(e => on(e) && parseFloat(getComputedStyle(e).fontSize) < 16).map(e => e.id), keys: [...menu.querySelectorAll('.help')].filter(on).some(e => /WASD/.test(e.textContent)), wide: menu.scrollWidth > menu.clientWidth };
  });
  assert.deepEqual(start, { newStore: true, small: [], zoom: [], keys: false, wide: false }, `the start screen at ${width}x${height}`);
}
await page.setViewportSize(phone.viewport);
console.log('start screen fits a finger ✓');
await E(() => document.querySelector('#m-create').click()); await waitFor(() => !document.getElementById('lobby').classList.contains('hidden'));
await E(() => document.querySelector('#l-start').click()); await waitFor(() => window.__G.meta && window.__G.meta.phase === 'naming');
await page.fill('#n-input', 'Phone Mart'); await E(() => document.querySelector('#n-vote').click());
await waitFor(() => window.__G.meta.phase === 'prep');
assert.ok(await E(() => !document.getElementById('touch').hidden), 'on-screen controls are shown');
await sleep(1500);
await page.screenshot({ path: `${OUT}/93-phone.png` });
// walk: hold the joystick forward for a moment
const p0 = await E(() => ({ x: window.__dbg.me.x, z: window.__dbg.me.z }));
await touch('.tc-walk', 0, -60, 1500);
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
// look: hold the right stick to the side
await touch('.tc-look', 50, 0, 800); await sleep(200);
const yaw2 = await E(() => window.__dbg.rig.yaw);
console.log('look stick yaw', yaw1.toFixed(2), '->', yaw2.toFixed(2));
assert.ok(Math.abs(yaw2 - yaw1) > 0.3, 'the look stick turns the view');
// only the buttons you can use are on the screen: nothing to do yet, so just the camera button (no punch, no baton, no jump)
const shownNow = await E(() => [...document.querySelectorAll('#touch button')].filter(b => !b.hidden && b.offsetParent).map(b => b.dataset.key));
console.log('buttons on screen', shownNow.join(','));
assert.deepEqual(shownNow, ['v'], 'with nothing to do only the camera button shows');
// a button is a key: VIEW switches the camera
const fps0 = await E(() => window.__dbg.rig.fps);
await touch('[data-key="v"]', 0, 0, 120); await sleep(400);
assert.notEqual(await E(() => window.__dbg.rig.fps), fps0, 'the VIEW button switches the camera');
await touch('[data-key="v"]', 0, 0, 120); await sleep(300);
// stand at the computer: the action button appears with what it does, and a tap uses it
await E(() => { const g = window.__dbg.net.room.game, p = [...g.players.values()][0]; const c = g.s.furniture.find(f => f.type === 'computer'); p.x = c.x + 0.5; p.z = c.z + 1.6; Object.assign(window.__dbg.me, { x: p.x, z: p.z, rot: Math.PI }); window.__dbg.rig.yaw = 0; });
await waitFor(() => !document.getElementById('tc-use').hidden, 10000);
console.log('action button:', await E(() => document.getElementById('tc-use').textContent));
await touch('#tc-use', 0, 0, 120); await sleep(800);
assert.ok(await E(() => !document.getElementById('panel').classList.contains('hidden')), 'the action button opens the computer');
await E(() => document.getElementById('p-close').click()); await sleep(300);
// the dock is tappable: Money panel
await E(() => document.querySelector('#dock [data-panel="finance"]').click()); await sleep(600);
assert.ok(await E(() => !document.getElementById('panel').classList.contains('hidden')), 'panels open on the phone');
await page.screenshot({ path: `${OUT}/94-phone-panel.png` });
await E(() => document.getElementById('p-close').click());
// the register card is clear of the chat, the guide's corner, the walk stick and the action buttons, on a big and a small phone
const big = page.viewportSize();
for (const size of [big, { width: 667, height: 375 }]) {
  await page.setViewportSize(size); await sleep(300);
  const hit = await E(() => {
    const ui = window.__dbg.ui, chat = document.getElementById('chat-log'), use = document.getElementById('tc-use'), was = use.hidden;
    for (const t of ['Delivery from FixturePro Store Supply is at the loading zone.', 'Delivery from Pantry Wholesale is at the loading zone.']) ui.system(t);
    use.hidden = false; use.textContent = 'Scan the products 2/3 now'; document.body.classList.add('guide-on');
    ui.stationBar({ station: { kind: 'checkout', scanned: 2, total: 3, pids: ['flour', 'sugar', 'oil'] } });
    const text = document.getElementById('sb-hint').textContent, b = document.getElementById('station-bar').getBoundingClientRect();
    const over = [chat, document.getElementById('chat-input'), document.querySelector('.tc-walk'), use].filter(e => { const r = e.getBoundingClientRect(); return Math.min(r.right, b.right) - Math.max(r.left, b.left) > 1 && Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) > 1; }).map(e => e.id || e.className);
    use.hidden = was; document.body.classList.remove('guide-on'); ui.stationBar(null);
    return { over, text, inside: b.left >= 0 && b.bottom <= innerHeight };
  });
  assert.deepEqual(hit.over, [], `the register card covers nothing at ${size.width}x${size.height}`); assert.ok(hit.inside, 'and it is on the screen');
  assert.doesNotMatch(hit.text, /press E|click/i, 'a phone has no E key');
}
await page.setViewportSize(big); await sleep(300);
// scanning: products on the belt are a few pixels wide, so a tap next to them counts, and a tap far from the register does not
await E(() => {
  const g = window.__dbg.net.room.game, p = [...g.players.values()][0], t = g.s.furniture.find(f => f.type === 'checkout');
  Object.assign(window.__dbg.me, { x: t.x + 0.5, z: t.z - 0.5, rot: 0 }); p.x = t.x + 0.5; p.z = t.z - 0.5; p.station = t.id;
  window.__scan = { act: window.__dbg.net.act, sent: 0, fps: window.__dbg.rig.fps }; window.__dbg.rig.fps = false; // from above, where they are smallest
  window.__dbg.net.act = function (a, m) { if (a === 'work') { window.__scan.sent++; return; } return window.__scan.act.call(this, a, m); };
});
await waitFor(() => !!window.__G.station, 20000); await sleep(2500);
const tapNear = (dx, dy) => E(([dx, dy]) => {
  const { world, S } = window.__dbg, id = window.__G.station; world.beltKey = null; window.__scan.sent = 0;
  world.setCheckouts([[id, 77, 0, 1, ['flour'], 0, 0, '']]); world.beltRoot.updateMatrixWorld(true); world.setCheckouts = () => {};
  const m = world.beltItems[0], v = m.getWorldPosition(m.position.clone()).project(S.camera), el = document.getElementById('game');
  const t = new Touch({ identifier: 8, target: el, clientX: (v.x + 1) / 2 * innerWidth + dx, clientY: (1 - v.y) / 2 * innerHeight + dy });
  el.dispatchEvent(new TouchEvent('touchstart', { touches: [t], changedTouches: [t], bubbles: true, cancelable: true }));
  el.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [t], bubbles: true, cancelable: true }));
}, [dx, dy]);
for (const [dx, dy, want] of [[0, -2, 1], [22, 14, 1], [-25, -10, 1], [90, 0, 0]]) {
  await tapNear(dx, dy); await sleep(900);
  assert.equal(await E(() => window.__scan.sent), want, `a tap ${dx},${dy} pixels from the product ${want ? 'scans it' : 'does nothing'}`);
  await E(() => { delete window.__dbg.world.setCheckouts; });
}
// with a shopper at the register the camera leans over the belt; looking around lets go of it, and the next shopper brings it back
await E(() => {
  const G = window.__G, id = G.station; let s = G.snap; window.__cid = 77;
  const put = v => { if (v) v.K = [[id, window.__cid, window.__pay ? 1 : 0, 1, ['flour'], 0, 0, ...(window.__pay || [''])]]; return v; };
  Object.defineProperty(G, 'snap', { configurable: true, get: () => s, set: v => { s = put(v); } }); put(s); window.__unfake = () => { delete G.snap; G.snap = s; };
});
const lean = () => E(() => window.__dbg.till.beltEase), leaned = async (what, want) => { const t0 = Date.now(); while (await lean() !== want) { assert.ok(Date.now() - t0 < 15000, `${what}: ${await lean()}`); await sleep(200); } };
await leaned('the camera leans over the belt', 1); await sleep(500);
const seen = await E(async () => {
  const T = await import('three'), { world, S } = window.__dbg, B = new T.Box3().setFromObject(world.beltItems[0]), c = B.getCenter(new T.Vector3()).project(S.camera), xs = [];
  for (const x of [B.min.x, B.max.x]) for (const y of [B.min.y, B.max.y]) for (const z of [B.min.z, B.max.z]) xs.push((new T.Vector3(x, y, z).project(S.camera).x + 1) / 2 * innerWidth);
  return { wide: Math.max(...xs) - Math.min(...xs), under: document.elementFromPoint((c.x + 1) / 2 * innerWidth, (1 - c.y) / 2 * innerHeight)?.id };
});
console.log('a product on the belt is', Math.round(seen.wide), 'pixels wide');
assert.ok(seen.wide > 40, 'a product is as wide as a finger'); assert.equal(seen.under, 'game', 'and nothing covers it');
assert.ok(await E(() => document.getElementById('tc-turn').hidden && document.getElementById('tc-move').hidden), 'no buttons that move the register while scanning');
assert.equal(await E(() => getComputedStyle(document.getElementById('chat-input')).visibility), 'hidden', 'the chat line is off the belt');
assert.equal(await E(() => { const r = document.getElementById('chat-input').getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2).id; }), 'game', 'and a tap where it was reaches the products');
await page.screenshot({ path: `${OUT}/95-phone-register.png` });
// the green button says what a tap does, whole, also when it is time to pay
const useText = () => E(() => { const b = document.getElementById('tc-use'); return { text: b.textContent, fits: b.scrollHeight <= b.clientHeight + 1 && b.scrollWidth <= b.clientWidth + 1 }; });
for (const [payBy, tendered, want] of [['cash', 10, 'Open the cash drawer'], ['card', 0, 'Open the card terminal']]) {
  await E(([payBy, tendered]) => { window.__pay = [payBy, tendered, 4.28]; }, [payBy, tendered]);
  const t0 = Date.now(); while ((await useText()).text !== want) { assert.ok(Date.now() - t0 < 8000, `the ${payBy} button says "${(await useText()).text}", not "${want}"`); await sleep(150); }
  assert.ok((await useText()).fits, `"${want}" fits on the button`);
}
await E(() => { window.__pay = null; });
// the longest things a button can say fit on it, on a big and a small phone
for (const size of [big, { width: 667, height: 375 }]) {
  await page.setViewportSize(size); await sleep(300);
  const cut = await E(async () => {
    const { PRODUCTS, FURNITURE } = await import('./shared/data.js'), b = document.getElementById('tc-use'), was = b.textContent, bad = [];
    const texts = PRODUCTS.flatMap(p => [`Stock ${p.name}  ·  [X] close door`, `Put the ${p.name} dough in the oven`, `Pick up another box (${p.name})`]).concat(Object.values(FURNITURE).map(f => `Repair ${f.name} (0/6)  ·  [X] call technician $180`));
    for (const t of new Set(texts.map(window.__dbg.tcShort))) { b.textContent = t; if (b.scrollHeight > b.clientHeight + 1 || b.scrollWidth > b.clientWidth + 1) bad.push(t); }
    b.textContent = was; return bad;
  });
  assert.deepEqual(cut, [], `every text fits on the button at ${size.width}x${size.height}`);
}
await page.setViewportSize(big); await sleep(300);
await touch('#game', 160, 0, 100); await leaned('dragging lets go of the belt', 0);
await E(() => { window.__cid = 78; }); await leaned('the next shopper brings it back', 1);
await E(() => { window.__unfake(); }); await leaned('it goes back when nobody is left', 0);
assert.equal(await E(() => getComputedStyle(document.getElementById('chat-input')).visibility), 'visible', 'and the chat line comes back');
await E(() => { window.__dbg.net.act = window.__scan.act; window.__dbg.rig.fps = window.__scan.fps; [...window.__dbg.net.room.players.values()][0].station = null; });
await waitFor(() => !window.__G.station, 20000);
console.log('taps near a product scan it ✓');
// what you carry: no key names, and not under the thumb that walks
await E(() => { [...window.__dbg.net.room.players.values()][0].carry = [{ pid: 'flour', qty: 6, exp: 99 }]; });
await waitFor(() => !document.getElementById('carry').classList.contains('hidden'), 20000);
assert.doesNotMatch(await E(() => document.getElementById('carry').textContent), /\bQ\b/, 'a phone has no Q key');
assert.ok(await E(() => document.getElementById('carry').getBoundingClientRect().bottom <= document.querySelector('.tc-walk').getBoundingClientRect().top), 'the carry line is above the walk stick');
await E(() => { [...window.__dbg.net.room.players.values()][0].carry = []; });
await waitFor(() => !(window.__G.carry || []).length, 20000);
// moving a shelf on the phone: stand in front of it, tap MOVE, then tap where it should go
const shelfId = await E(() => { const g = window.__dbg.net.room.game; const f = g.newFixture('shelf', 3, 3, 0, 0); g.s.furniture.push(f); g.rebuildGrid(); f.slots[0] = { pid: 'flour', qty: 6, exp: 99, expired: false }; g.dirtyWorld(); return f.id; });
await waitFor(new Function(`return window.__G.world.furniture.some(f => f.id === ${shelfId})`), 20000);
await E(() => { const m = window.__dbg.me; m.x = 4; m.z = 5.2; m.rot = Math.PI; window.__dbg.rig.yaw = 0; });
await sleep(500);
await waitFor(() => !document.querySelector('#touch [data-key="t"]').hidden, 10000);
await touch('[data-key="t"]', 0, 0, 120); await sleep(600);
assert.equal(await E(() => window.__dbg.build.moving), shelfId, 'MOVE lifts the shelf in front of you');
assert.ok(await E(() => { const c = document.getElementById('chat').getBoundingClientRect(), b = document.getElementById('buildbar').getBoundingClientRect(); return b.width > 0 && (c.left >= b.right || c.top >= b.bottom); }), 'the arrange window does not hide the chat');
assert.ok(await E(() => { const r = document.getElementById('chat-input').getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.id === 'chat-input'; }), 'and a tap still opens it (there is no Enter key)');
assert.doesNotMatch(await E(() => document.getElementById('prompt').textContent + document.getElementById('build-hint')?.textContent + document.getElementById('buildbar').textContent), /\bEsc\b|\bR rotat|WASD|\([MRP]\)/, 'arranging names the buttons of the phone, not keys');
// tap a free spot on the floor: where the camera sees tile (8, 4) of the store
const at = await E(() => {
  const THREE_V = window.__dbg.S.camera.position.constructor; const v = new THREE_V(8.5, 0, 4.5).project(window.__dbg.S.camera);
  return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight };
});
await sleep(600);
await E(([x, y]) => {
  const el = document.getElementById('game');
  const t = new Touch({ identifier: 9, target: el, clientX: x, clientY: y });
  el.dispatchEvent(new TouchEvent('touchstart', { touches: [t], changedTouches: [t], bubbles: true, cancelable: true }));
  el.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [t], bubbles: true, cancelable: true }));
}, [at.x, at.y]);
await sleep(1500);
const moved = await E((id) => { const f = window.__dbg.net.room.game.s.furniture.find(f => f.id === id); return { x: f.x, z: f.z, qty: f.slots[0].qty, build: window.__dbg.build.active }; }, shelfId);
console.log('shelf after the tap', JSON.stringify(moved));
assert.ok(moved.x !== 3 || moved.z !== 3, 'a tap puts the shelf down somewhere else');
assert.equal(moved.qty, 6, 'with its products'); assert.equal(moved.build, false, 'and you are back to playing');
console.log('move on the phone ✓');
// holding the phone upright asks to turn it
await page.setViewportSize({ width: 412, height: 915 }); await sleep(400);
assert.ok(await E(() => getComputedStyle(document.getElementById('rotate-note')).display !== 'none'), 'portrait asks to turn the phone');
console.log('errors:', errors.length ? errors : 'none');
assert.equal(errors.length, 0);
console.log('✅ phone test passed');
await browser.close(); srv.close();
