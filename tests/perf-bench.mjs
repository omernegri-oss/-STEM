// Performance benchmark: the same busy store (as the soak test: two floors, 20+ fixtures and the electronics department, full shelves, six
// staff, customers at 3x speed), the same camera spot, a fixed graphics level. Measures load times, frame
// times and stutters, draw calls, triangles, GPU objects, shader programs and main-thread time per frame.
// Compares builds: run it on two dist folders.
//   node tests/perf-bench.mjs [distDir=dist] [label]     env: GFX=low|medium|high (default high), SECS=30, VW=1280
// Headless Chromium renders with SwiftShader (on the CPU, no graphics card): absolute frame rates are far below
// a real computer, but the two builds can be compared in the same run. PROFILE=1 lists where the main thread's time goes.
import { createRequire } from 'node:module';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');
const DIST = path.resolve(process.argv[2] || 'dist'), LABEL = process.argv[3] || path.basename(path.dirname(DIST));
const GFX = process.env.GFX || 'high', SECS = +process.env.SECS || 30, VW = +process.env.VW || 1280, VH = Math.round(VW * 9 / 16);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
const srv = http.createServer((req, res) => {
  let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html';
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(d); });
}).listen(0);
const port = srv.address().port;
const browser = await chromium.launch({ args: ['--enable-precise-memory-info'] });
const page = await browser.newPage({ viewport: { width: VW, height: VH } });
const errors = [];
page.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
page.on('console', m => { if (m.type() === 'error' && !/favicon|ERR_/.test(m.text())) errors.push(m.text()); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const E = (fn, a) => page.evaluate(fn, a);
const waitFor = async (fn, ms = 60000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await E(fn)) return; await sleep(100); } throw new Error('timeout ' + fn); };
await page.addInitScript((gfx) => { window.ST_NO_ONLINE = true; localStorage.setItem('st_seen_help', '1'); localStorage.setItem('st_cam', 'tps'); localStorage.setItem('st_gfx', gfx); localStorage.setItem('st_gfx_auto', '0'); localStorage.setItem('st_stats', '0'); }, GFX);
const cdp = await page.context().newCDPSession(page);
await cdp.send('Performance.enable');

// ---- load: page to menu, then New Store to the first frame of the store
const tLoad = Date.now();
await page.goto(`http://localhost:${port}/`);
await waitFor(() => window.__dbg && !document.getElementById('menu').classList.contains('hidden'));
const menuMs = Date.now() - tLoad;
const tEnter = Date.now();
await page.click('#m-create');
await waitFor(() => !document.getElementById('lobby').classList.contains('hidden'));
await page.click('#l-start');
await waitFor(() => window.__G.started && window.__G.world && window.__dbg.S.renderer.info.render.frame > 2);
const enterMs = Date.now() - tEnter;
await waitFor(() => window.__G.meta && window.__G.meta.phase === 'naming');
await page.fill('#n-input', 'Bench Market'); await sleep(200); await page.click('#n-vote');
await waitFor(() => window.__G.meta.phase === 'prep');

// ---- the busy store (same as browser-soak.mjs)
await page.addScriptTag({ type: 'module', content: "import { FURNITURE, PRODUCTS } from './shared/data.js'; window.__benchData = { FURNITURE, PRODUCTS };" });
await waitFor(() => !!window.__benchData);
await E(() => {
  const g = window.__dbg.net.room.game, p = [...window.__dbg.net.room.players.values()][0];
  g.s.level = 10; g.s.xp = 26000; g.s.cash = 500000;
  const comp = g.s.furniture.find(f => f.type === 'computer'); p.x = comp.x + 1.5; p.z = comp.z + 1;
  while (g.s.expansion < 4) if (!g.act(p, { a: 'expand' })) break;
  const P = (type, x, z, rot = 0, floor = 0) => { if (g.gridOf(floor).canPlace(g.s.furniture, type, x, z, rot).ok) { g.s.furniture.push(g.newFixture(type, x, z, rot, floor)); g.rebuildGrid(); } };
  P('fridge', 2, 0); P('fridge', 4, 0); P('fridge_large', 6, 0); P('freezer_upright', 9, 0); P('butcher', 12, 0); P('deli', 16, 0);
  P('shelf', 2, 4); P('shelf', 4, 4); P('shelf_large', 6, 4); P('endcap', 9, 4); P('shelf', 2, 7, 2); P('shelf', 4, 7, 2); P('freezer', 9, 7, 1);
  P('produce', 12, 5); P('produce', 14, 5); P('checkout', 14, 10); P('checkout', 17, 10); P('selfcheckout', 20, 10); P('plant_tall', 21, 6);
  P('shelf_large', 2, 1, 0, 1); P('shelf', 6, 1, 0, 1); P('checkout', 16, 8, 0, 1);
  const { FURNITURE, PRODUCTS } = window.__benchData;
  // the electronics department and the security gates (builds that have them)
  if (FURNITURE.tech_table) { P('tech_table', 12, 7); P('tech_case', 16, 4, 2); P('tv_wall', 18, 1); g.s.upgrades.gates = true; }
  const restock = () => {
    for (const f of g.s.furniture) { const def = FURNITURE[f.type]; if (f.slots) { const prods = PRODUCTS.filter(pr => pr.cat === def.cat && (!pr.fits || pr.fits.includes(f.type))); f.slots.forEach((sl, i) => { if (!sl.pid || sl.qty < 3) { sl.pid = prods[(i + f.id) % prods.length].id; sl.qty = def.cap; sl.exp = g.s.day + 30; } }); } }
    g.s.licenses = PRODUCTS.map(p => p.id); g.dirtyWorld();
  };
  restock();
  g.s.day = Math.max(g.s.day, 6);
  for (const role of ['cashier', 'cashier', 'stocker', 'cleaner', 'butcher', 'deli']) { g.s.candidates.push({ id: g.id(), name: 'Bench ' + role, role, skill: 4, speed: 1.1, salary: 80, seed: 4242 + g.s.candidates.length }); g.act(p, { a: 'hire', id: g.s.candidates.at(-1).id }); }
  g.act(p, { a: 'open' }); g.act(p, { a: 'speed', v: 3 });
  setInterval(() => { if (g.s.phase !== 'open') { restock(); g.s.cash = Math.max(g.s.cash, 100000); for (const b of g.s.bills || []) if (!b.paid) g.act(p, { a: 'payBill', id: b.id }); if (g.s.phase === 'report') g.act(p, { a: 'continue' }); else g.act(p, { a: 'open' }); g.act(p, { a: 'speed', v: 3 }); } }, 1000);
});
// the camera: standing near the entrance, looking into the store (held still for the whole measurement)
await E(() => { const g = window.__dbg.net.room.game; window.__benchSpot = { x: g.s.doorX + 0.5, z: g.s.d - 2.5, rot: Math.PI }; });
await E(() => { setInterval(() => { const m = window.__dbg.me, s = window.__benchSpot; m.x = s.x; m.z = s.z; m.rot = s.rot; m.floor = 0; }, 50); });
// warm up: shaders compiled, customers inside
const tWarm = Date.now();
await waitFor(() => (window.__G.snap?.C?.length || 0) >= 12, 40000).catch(() => {});
await sleep(Math.max(0, 8000 - (Date.now() - tWarm)));

// ---- measure: draw calls and triangles summed over every render of a frame (shadow maps, post-processing)
await E(() => {
  const R = window.__dbg.S.renderer, orig = R.render.bind(R), acc = window.__benchAcc = { calls: 0, tris: 0, frames: 0 };
  R.render = (s, c) => { orig(s, c); acc.calls += R.info.render.calls; acc.tris += R.info.render.triangles; };
  (function f() { acc.frames++; requestAnimationFrame(f); })();
});
const m0 = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value]));
if (process.env.PROFILE) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start'); }
await E((secs) => new Promise(done => {
  const A = window.__benchAcc; A.calls = A.tris = A.frames = 0;
  const d = []; let last = performance.now(); const end = last + secs * 1000;
  (function f(now) { d.push(now - last); last = now; if (now < end) requestAnimationFrame(f); else { window.__benchFrames = d.slice(1); done(); } })(last);
  requestAnimationFrame(t => { last = t; });
}), SECS);
const m1 = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value]));
// PROFILE=1: where the main thread's time goes (self time per function, top 30)
if (process.env.PROFILE) {
  const { profile } = await cdp.send('Profiler.stop');
  const self = new Map(), dt = new Map(profile.nodes.map(n => [n.id, 0]));
  profile.samples.forEach((id, i) => dt.set(id, dt.get(id) + (profile.timeDeltas[i] || 0)));
  for (const n of profile.nodes) { const c = n.callFrame, k = `${c.functionName || '(anon)'} ${c.url.split('/').pop()}:${c.lineNumber + 1}`; self.set(k, (self.get(k) || 0) + dt.get(n.id) / 1000); }
  const tot = [...self.values()].reduce((a, b) => a + b, 0);
  for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log(`${(v / tot * 100).toFixed(1).padStart(5)}%  ${v.toFixed(0).padStart(6)} ms  ${k}`);
}
const r = await E(() => {
  const d = window.__benchFrames, s = [...d].sort((a, b) => a - b), q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  const info = window.__dbg.S.renderer.info, total = d.reduce((a, b) => a + b, 0);
  return { frames: d.length, fps: +(d.length * 1000 / total).toFixed(2), p50: +q(0.5).toFixed(1), p95: +q(0.95).toFixed(1), p99: +q(0.99).toFixed(1), max: +s.at(-1).toFixed(0),
    over50: d.filter(x => x > 50).length, over100: d.filter(x => x > 100).length, over250: d.filter(x => x > 250).length,
    calls: Math.round(window.__benchAcc.calls / window.__benchAcc.frames), tris: Math.round(window.__benchAcc.tris / window.__benchAcc.frames), geo: info.memory.geometries, tex: info.memory.textures, programs: info.programs?.length || 0,
    heapMB: Math.round((performance.memory?.usedJSHeapSize || 0) / 1048576), customers: window.__G.snap?.C?.length || 0, staff: window.__G.snap?.S?.length || 0 };
});
const task = (m1.TaskDuration - m0.TaskDuration) * 1000, script = (m1.ScriptDuration - m0.ScriptDuration) * 1000;
const out = { label: LABEL, gfx: GFX, viewport: `${VW}x${VH}`, menuMs, enterMs, ...r, mainMsPerFrame: +(task / r.frames).toFixed(1), scriptMsPerFrame: +(script / r.frames).toFixed(1), errors: errors.length };
console.log(JSON.stringify(out));
// ANALYZE=1: where the triangles are (visible meshes, instances counted, shadows not)
if (process.env.ANALYZE) {
  const top = await E(() => {
    const S = window.__dbg.S, byKey = new Map(), cam = S.camera || window.__dbg.rig?.camera;
    const tris = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;
    S.scene.traverseVisible(o => {
      if (!o.isMesh || !o.geometry?.attributes?.position) return;
      let key;
      if (o.isInstancedMesh) key = 'products: ' + (o.userData.pid || o.geometry.uuid.slice(0, 4));
      else if (o.userData.charGeo) key = 'people';
      else { let p = o; while (p.parent && p.parent !== S.scene && !p.userData.ftype && !p.userData.kind) p = p.parent; key = p.userData.ftype || p.userData.kind || p.name || o.name || p.type; }
      const n = tris(o.geometry) * (o.isInstancedMesh ? o.count : 1);
      const e = byKey.get(key) || { tris: 0, meshes: 0, inst: 0 }; e.tris += n; e.meshes++; e.inst += o.isInstancedMesh ? o.count : 0; byKey.set(key, e);
    });
    return [...byKey].sort((a, b) => b[1].tris - a[1].tris).slice(0, 30).map(([k, e]) => `${String(Math.round(e.tris)).padStart(9)} tris  ${String(e.meshes).padStart(4)} meshes ${e.inst ? String(e.inst).padStart(5) + ' units' : ''}  ${k}`);
  });
  console.log(top.join('\n'));
}
if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
if (errors.length) console.log(errors.slice(0, 5).join('\n'));
await browser.close(); srv.close();
process.exit(0);
