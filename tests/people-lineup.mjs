// People line-up: every customer type, every staff role and a player, from the front and the side, every
// pose and animation, and a shot from the normal game camera inside a running store. Also measures the
// draw calls one person costs. Output: shots/people-*.png   Run: node tools/build-static.mjs && node tests/people-lineup.mjs
import { createRequire } from 'node:module';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DIST = path.join(ROOT, 'dist'), OUT = process.env.SHOTS || path.join(ROOT, 'shots');
const TAG = process.env.TAG || 'people';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const PORT = 3171;
const srv = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html'; fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(d); }); }).listen(PORT);
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await page.addInitScript((gfx) => { window.ST_NO_ONLINE = true; localStorage.setItem('st_seen_help', '1'); localStorage.setItem('st_gfx', gfx); localStorage.setItem('st_gfx_auto', '0'); localStorage.setItem('st_cam', 'tps'); }, process.env.GFX || 'high'); // GFX=low: how people look on low graphics
const sleep = ms => new Promise(r => setTimeout(r, ms));
const E = (fn, a) => page.evaluate(fn, a);
const waitFor = async (fn, ms = 90000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await E(fn)) return; await sleep(250); } throw new Error('timeout ' + fn); };
await page.goto(`http://localhost:${PORT}/`); await waitFor(() => window.__dbg);

// ------------------------------------------------------------------ a studio: own renderer over the page
await E(async () => {
  const THREE = await import('three');
  const { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js');
  const M = await import('./js/people.js'), A = await import('./js/actors.js');
  const cv = document.createElement('canvas'); cv.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:99999;background:#d8d4cc';
  document.body.appendChild(cv);
  const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight, false);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 1.15; renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0xd8d4cc);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.4;
  scene.add(new THREE.HemisphereLight(0xdfe7f0, 0x6f6658, 1.0));
  const sun = new THREE.DirectionalLight(0xfff1de, 2.4); sun.position.set(6, 12, 9); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 8, bottom: -8, near: 1, far: 40 }); scene.add(sun, sun.target);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 30), new THREE.MeshStandardMaterial({ color: 0xbdb7ad, roughness: 0.9 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const camera = new THREE.PerspectiveCamera(28, innerWidth / innerHeight, 0.1, 100);
  const actors = new A.Actors(scene); actors.setDims(60, 1, 0);
  window.__studio = { THREE, M, A, renderer, scene, camera, actors, sun };
});

// draw calls of one person (customer with basket, a staff member, a player), shadows included
const calls = await E(async () => {
  const { renderer, scene, camera, actors, M } = window.__studio;
  camera.position.set(0, 1.2, 6); camera.lookAt(0, 0.9, 0);
  const count = () => { renderer.render(scene, camera); return [renderer.info.render.calls, renderer.info.render.triangles]; };
  const empty = count();
  const out = {};
  const one = (label, obj) => { scene.add(obj); obj.position.set(0, 0, 0); const [c, t] = count(); out[label] = c - empty[0] + ' calls / ' + Math.round((t - empty[1]) / 100) / 10 + 'k tris'; scene.remove(obj); };
  one('customer', actors.makeCustomer(12345).obj);
  one('cashier', actors.makeStaff('cashier', 777).obj);
  one('butcher', actors.makeStaff('butcher', 778).obj);
  actors.info = new Map([[9, { id: 9, name: 'Test', color: '#e11d48', role: 'manager' }]]);
  one('player', actors.makePlayer(9).obj);
  for (const m of [actors.root]) m.clear();
  return out;
});
console.log('draw calls per person (with shadows):', JSON.stringify(calls));

// ------------------------------------------------------------------ line-up: customer types, staff, a player
const ROLES = ['cashier', 'stocker', 'cleaner', 'guard', 'butcher', 'deli'];
const setup = await E((ROLES) => {
  const { actors, M } = window.__studio;
  // one seed per customer type (the types come from lookFromSeed; older builds have none, then 12 seeds)
  const seeds = [], seen = new Set();
  for (let s = 1; s < 5000 && seeds.length < 14; s++) { const l = M.lookFromSeed(s); const t = l.kind || ('seed' + s); if (!seen.has(t)) { seen.add(t); seeds.push([s, t]); } if (!l.kind && seeds.length >= 12) break; }
  const players = [[1, '#e11d48'], [2, '#2563eb'], [3, '#f59e0b'], [4, '#16a34a']];
  actors.info = new Map(players.map(([id, color]) => [id, { id, name: 'Player ' + id, color, role: 'manager' }]));
  window.__lineSeeds = seeds;
  return { seeds: seeds.map(s => s[1]), players: players.length };
}, ROLES);
console.log('customer types:', setup.seeds.join(', '));

const snap = (opts) => E(async ({ rot, poses }) => {
  const { actors, renderer, scene, camera } = window.__studio;
  const seeds = window.__lineSeeds;
  const ROLES = ['cashier', 'stocker', 'cleaner', 'guard', 'butcher', 'deli'];
  const s = { P: [], C: [], S: [], G: [], WK: [] };
  if (!poses) {
    seeds.forEach(([seed], i) => s.C.push([100 + i, (i - (seeds.length - 1) / 2) * 1.0, 1.2, rot, 0, '', [], seed, 0, 0]));
    ROLES.forEach((role, i) => s.S.push([200 + i, (i - 3) * 1.1, -1.4, rot, 0, role, '', 900 + i * 31, '', 'idle', 0, 0]));
    s.P.push([1, 3.9, -1.4, rot, 0, [], null, '', 0, 0, 0, 0, 0, 0]);
    s.P.push([2, 5.0, -1.4, rot, 0, [], null, '', 0, 0, 0, 0, 0, 0]);
  } else {
    // one person per pose: [label, kind, ...]
    const X = (i) => (i - 7.5) * 1.12;
    const pp = (id, i, o = {}) => s.P.push([id, X(i), 0, rot, o.moving ? 1 : 0, o.carry || [], o.station || null, o.emote || '', 0, o.stun ? 1 : 0, o.baton ? 1 : 0, o.cart ? 1 : 0, 0, 0]);
    actors.info = new Map(Array.from({ length: 20 }, (_, k) => [k + 1, { id: k + 1, name: ['walk', 'carry', 'hand truck', 'cart', 'basket', 'checkout', 'clean', 'wave', 'point', 'thumbs', 'shrug', 'clap', 'nod', 'punch', 'baton', 'fall'][k] || 'P', color: ['#e11d48', '#2563eb', '#f59e0b', '#16a34a'][k % 4], role: 'manager' }]));
    pp(1, 0, { moving: true });
    pp(2, 1, { carry: ['milk'] });
    pp(3, 2, { carry: ['milk', 'bread', 'eggs'] });
    pp(4, 3, { cart: true, carry: ['milk'], moving: true });
    s.C.push([300, X(4), 0, rot, 1, '', ['milk', 'bread', 'apple'], window.__lineSeeds[0][0], 0, 0]);
    s.S.push([400, X(5), 0, rot, 0, 'cashier', '', 911, '', 'working', 0, 0]);
    s.S.push([401, X(6), 0, rot, 0, 'cleaner', '', 912, '', 'cleaning', 0, 0]);
    ['wave', 'pnt', 'thum', 'shrg', 'clap', 'nod'].forEach((em, k) => pp(8 + k, 7 + k, { emote: em }));
    pp(14, 13, {}); pp(15, 14, { baton: true }); pp(16, 15, {});
  }
  actors.applySnapshot(s, 999, null);
  if (poses) actors.fall('p', 16, 0.3, 1, 4000);
  // run the animation a moment (fixed 60 fps steps: this machine renders slowly) so springs settle;
  // the fall and the punch run on the real clock, so wait for them too
  for (let i = 0; i < 90; i++) actors.update(1 / 60, null);
  if (poses) { await new Promise(r => setTimeout(r, 1000)); actors.swing(14); for (let i = 0; i < 9; i++) actors.update(1 / 60, null); }
  if (poses) { camera.position.set(0, 2.2, 17); camera.fov = 40; camera.updateProjectionMatrix(); camera.lookAt(0, 0.85, 0); }
  else if (Math.abs(rot) > 0.1) { camera.position.set(0, 2.4, 15); camera.fov = 36; camera.updateProjectionMatrix(); camera.lookAt(0, 0.8, 0); }
  else { camera.position.set(0, 2.6, 15.5); camera.fov = 34; camera.updateProjectionMatrix(); camera.lookAt(0, 0.75, 0); }
  renderer.render(scene, camera);
  return true;
}, opts);

await snap({ rot: 0 }); await page.screenshot({ path: `${OUT}/${TAG}-lineup-front.png` });
await snap({ rot: Math.PI / 2 }); await page.screenshot({ path: `${OUT}/${TAG}-lineup-side.png` });
// close-up of the customers, from the front
await E(() => { const { renderer, scene, camera } = window.__studio; camera.position.set(0, 1.5, 9); camera.fov = 40; camera.updateProjectionMatrix(); camera.lookAt(0, 0.9, 1.2); renderer.render(scene, camera); });
await page.screenshot({ path: `${OUT}/${TAG}-lineup-closeup.png` });
await snap({ rot: 0 });
// close-up of the staff roles and the players, from the front
await E(() => { const { renderer, scene, camera } = window.__studio; camera.position.set(1, 1.4, 4.4); camera.fov = 45; camera.updateProjectionMatrix(); camera.lookAt(1, 0.85, -1.4); renderer.render(scene, camera); });
await page.screenshot({ path: `${OUT}/${TAG}-staff-closeup.png` });
await E(() => { const { actors } = window.__studio; actors.applySnapshot({ P: [], C: [], S: [], G: [], WK: [] }, 999, null); });
await snap({ rot: 0.5, poses: true }); await page.screenshot({ path: `${OUT}/${TAG}-poses.png` });
// the poses up close, in two halves
for (const [k, x] of [['a', -4.5], ['b', 4.5]]) {
  await E((x) => { const { renderer, scene, camera } = window.__studio; camera.position.set(x, 1.6, 6.2); camera.fov = 50; camera.updateProjectionMatrix(); camera.lookAt(x, 0.8, 0); renderer.render(scene, camera); }, x);
  await page.screenshot({ path: `${OUT}/${TAG}-poses-${k}.png` });
}
// walking cycle: four moments of the same walk, from the side
for (let k = 0; k < 4; k++) {
  await E(async (k) => {
    const { actors, renderer, scene, camera, M } = window.__studio;
    actors.applySnapshot({ P: [], C: [], S: [], G: [], WK: [] }, 999, null);
    for (const e of [...actors.customers.values()]) actors.root.remove(e.obj);
    if (!window.__walker) { window.__walker = M.makeCharacter(M.lookFromSeed(window.__lineSeeds[1][0])); scene.add(window.__walker); window.__walker.rotation.y = Math.PI / 2; }
    M.animateCharacter(window.__walker, 0.11, true, 'walk', 1);
    camera.position.set(0, 1.0, 5); camera.fov = 30; camera.updateProjectionMatrix(); camera.lookAt(0, 0.8, 0);
    renderer.render(scene, camera);
  }, k);
  await page.screenshot({ path: `${OUT}/${TAG}-walk-${k}.png`, clip: { x: 500, y: 150, width: 600, height: 650 } });
}
// every haircut, head and shoulders, in two rows of shots
const STYLES = ['short', 'buzz', 'quiff', 'sidepart', 'afro', 'curly', 'locs', 'topknot', 'mohawk', 'spiky', 'bob', 'long', 'wavy', 'ponytail', 'bun', 'pixie', 'pigtails', 'braids', 'bald'];
await E((STYLES) => {
  const { scene, M, actors } = window.__studio;
  actors.applySnapshot({ P: [], C: [], S: [], G: [], WK: [] }, 999, null);
  if (window.__walker) { scene.remove(window.__walker); window.__walker = null; }
  window.__hair = STYLES.map((st, i) => {
    const l = M.lookFor('shopper', 40 + i * 7); l.hairStyle = st; l.hat = null; l.glasses = null; l.beard = null; l.jacket = null; l.bag = null;
    const c = M.makeCharacter(l); c.position.set((i % 10 - 4.5) * 0.78, 0, Math.floor(i / 10) * -40); c.rotation.y = 0.35; scene.add(c); return c;
  });
}, STYLES);
for (const [k, z] of [['a', 0], ['b', -40]]) {
  await E((z) => { const { renderer, scene, camera } = window.__studio; camera.position.set(0, 1.5, z + 5.4); camera.fov = 46; camera.updateProjectionMatrix(); camera.lookAt(0, 1.25, z); renderer.render(scene, camera); }, z);
  await page.screenshot({ path: `${OUT}/${TAG}-hair-${k}.png` });
}
await E(() => { const { scene } = window.__studio; for (const c of window.__hair) scene.remove(c); });
console.log('studio errors:', errs.length ? errs : 'none');
await E(() => { document.querySelector('canvas[style*="99999"]').remove(); });

// ------------------------------------------------------------------ the normal game camera in a running store
if (!process.env.NO_STORE) {
  await E(() => document.querySelector('#m-create').click()); await waitFor(() => !document.getElementById('lobby').classList.contains('hidden'));
  await E(() => document.querySelector('#l-start').click()); await waitFor(() => window.__G.meta && window.__G.meta.phase === 'naming');
  await page.fill('#n-input', 'Toy Mart'); await E(() => document.querySelector('#n-vote').click());
  await waitFor(() => window.__G.meta.phase === 'prep');
  // a team: hire a cashier and a stocker, then open and let customers come in
  await E(() => {
    const g = window.__dbg.net.room.game, p = [...g.players.values()][0];
    g.s.day = 6; g.s.level = 6; g.s.cash = 50000; g.nearComputer = () => true;
    for (const role of ['cashier', 'stocker', 'cleaner']) { const c = g.s.candidates.find(c => c.role === role) || g.s.candidates[0]; if (c) g.act(p, { a: 'hire', id: c.id }); }
    g.act(p, { a: 'open' });
  });
  await E(() => { const g = window.__dbg.net.room.game; g.s.clock = (g.s.clock || 0) + 60; });
  await waitFor(() => (window.__dbg.net.room.game.customers || []).length >= 4, 120000).catch(() => console.log('few customers came'));
  // a crowd inside the store, animated by their own loop (customers of every type, the staff roles, carts)
  await E(async () => {
    const M = await import('./js/people.js'), A = await import('./js/actors.js');
    const scene = window.__dbg.S.scene, W = window.__G.world.w, D = window.__G.world.d;
    const crowd = [], seen = new Set();
    for (let s = 1; s < 4000 && crowd.length < 12; s++) { const l = M.lookFromSeed(s); if (!seen.has(l.kind)) { seen.add(l.kind); crowd.push(M.makeCharacter(l)); } }
    const staff = new A.Actors(scene); staff.setDims(W, 1, 0);
    staff.applySnapshot({ P: [], C: [], S: ['cashier', 'stocker', 'cleaner', 'guard', 'butcher', 'deli'].map((role, i) => [500 + i, 2 + i * 1.3, D - 3.2, 0.4, i % 2, role, i === 1 ? 'milk' : '', 40 + i, '', i === 2 ? 'cleaning' : 'idle', 0, 0]), G: [], WK: [] }, 999, null);
    crowd.forEach((c, i) => { c.position.set(1.6 + (i % 6) * 1.5, 0, 2.2 + Math.floor(i / 6) * 1.8); c.rotation.y = 0.5 + i * 0.7; scene.add(c); });
    let last = performance.now();
    const tick = () => { const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now; crowd.forEach((c, i) => M.animateCharacter(c, dt, i % 3 !== 0, i % 4 === 1 ? 'basket' : 'walk', 1)); staff.update(dt, null); requestAnimationFrame(tick); };
    tick();
  });
  await sleep(4000);
  await page.screenshot({ path: `${OUT}/${TAG}-in-store.png` });
  await E(() => { const r = window.__dbg.rig; r.yaw += 2.4; });
  await sleep(1500);
  await page.screenshot({ path: `${OUT}/${TAG}-in-store-2.png` });
}
console.log('errors:', errs.length ? errs : 'none');
await browser.close(); srv.close();
