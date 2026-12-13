// Benchmark mode: open the game with ?bench in the address. It builds the same busy store every time (two floors,
// full shelves and fridges, six staff, customers at 3x speed), stands the camera at the entrance, warms up for 10
// seconds and measures 30 seconds on this computer: frame rate, slow frames (stutters), draw calls, triangles and
// load times. The results stay on screen with a Copy button. Settings, saves and the help window are put back
// afterwards. Only uses things every version of the game has, so the same file can measure an older build.
const ON = /[?&]bench\b/.test(location.search);
if (ON) bench: {
  // the game reads these when it starts, so set them and start once more: no automatic graphics step-down, the
  // third-person camera, no help window, and the graphics level from ?bench=low|medium|high (else the player's own)
  const want = { st_gfx_auto: '0', st_seen_help: '1', st_cam: 'tps' };
  const lvl = (location.search.match(/[?&]bench=(low|medium|high)\b/) || [])[1];
  if (lvl) want.st_gfx = lvl;
  let keep = {}; try { keep = JSON.parse(sessionStorage.getItem('st_bench_keep') || 'null') || {}; } catch {}
  const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  if (Object.entries(want).some(([k, v]) => get(k) !== v)) {
    for (const k of Object.keys(want)) if (!(k in keep)) keep[k] = get(k);
    try { sessionStorage.setItem('st_bench_keep', JSON.stringify(keep)); for (const [k, v] of Object.entries(want)) localStorage.setItem(k, v); } catch {}
    if (Object.entries(want).every(([k, v]) => get(k) === v)) { location.reload(); break bench; }
  }
  const restore = () => { for (const [k, v] of Object.entries(keep)) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} } try { sessionStorage.removeItem('st_bench_keep'); } catch {} };
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const $ = (id) => document.getElementById(id);
  const until = async (fn, ms = 60000) => { const t0 = performance.now(); while (performance.now() - t0 < ms) { try { if (fn()) return true; } catch {} await sleep(100); } return false; };
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:100000;background:#111418;color:#f4f6f2;border:1px solid #2c3238;border-radius:10px;padding:10px 16px;font:600 14px Barlow,Arial,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.5);max-width:min(560px,calc(100vw - 32px))';
  const say = (t) => { box.textContent = 'Benchmark: ' + t; if (!box.isConnected) document.body.appendChild(box); };

  (async () => {
    say('loading…');
    if (!await until(() => window.__dbg && window.__G && !$('menu').classList.contains('hidden'))) return say('the game did not start.');
    const menuMs = performance.now();
    const D = window.__dbg, G = window.__G;
    if (!D.net.local) return say('works in the web version only (the store must run inside this page).');
    // a benchmark store left over from an interrupted run would block the name
    try { const sv = JSON.parse(localStorage.getItem('st_local_saves') || '{}'); for (const [c, d] of Object.entries(sv)) if (d?.state?.name === 'Benchmark Market') delete sv[c]; localStorage.setItem('st_local_saves', JSON.stringify(sv)); } catch {}
    say('opening a store…');
    const t1 = performance.now();
    $('m-create').click();
    await until(() => !$('lobby').classList.contains('hidden'));
    $('l-start').click();
    await until(() => G.started && G.world && D.S.renderer.info.render.frame > 2);
    const enterMs = performance.now() - t1;
    await until(() => G.meta && G.meta.phase === 'naming');
    $('n-input').value = 'Benchmark Market'; $('n-input').dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(300); $('n-vote').click();
    await until(() => G.meta.phase === 'prep');
    if ($('help') && !$('help').classList.contains('hidden')) $('help-close')?.click();
    const { FURNITURE, PRODUCTS } = await import(new URL('../shared/data.js', import.meta.url).href);
    // the busy store
    const g = D.net.room.game, p = [...D.net.room.players.values()][0];
    g.s.level = 10; g.s.xp = 26000; g.s.cash = 500000;
    const comp = g.s.furniture.find(f => f.type === 'computer'); p.x = comp.x + 1.5; p.z = comp.z + 1;
    while (g.s.expansion < 4) if (!g.act(p, { a: 'expand' })) break;
    const P = (type, x, z, rot = 0, floor = 0) => { if (g.gridOf(floor).canPlace(g.s.furniture, type, x, z, rot).ok) { g.s.furniture.push(g.newFixture(type, x, z, rot, floor)); g.rebuildGrid(); } };
    P('fridge', 2, 0); P('fridge', 4, 0); P('fridge_large', 6, 0); P('freezer_upright', 9, 0); P('butcher', 12, 0); P('deli', 16, 0);
    P('shelf', 2, 4); P('shelf', 4, 4); P('shelf_large', 6, 4); P('endcap', 9, 4); P('shelf', 2, 7, 2); P('shelf', 4, 7, 2); P('freezer', 9, 7, 1);
    P('produce', 12, 5); P('produce', 14, 5); P('checkout', 14, 10); P('checkout', 17, 10); P('selfcheckout', 20, 10); P('plant_tall', 21, 6);
    P('shelf_large', 2, 1, 0, 1); P('shelf', 6, 1, 0, 1); P('checkout', 16, 8, 0, 1);
    const restock = () => {
      for (const f of g.s.furniture) { const def = FURNITURE[f.type]; if (f.slots) { const prods = PRODUCTS.filter(pr => pr.cat === def.cat); f.slots.forEach((sl, i) => { if (!sl.pid || sl.qty < 3) { sl.pid = prods[(i + f.id) % prods.length].id; sl.qty = def.cap; sl.exp = g.s.day + 30; } }); } }
      g.s.licenses = PRODUCTS.map(pr => pr.id); g.dirtyWorld();
    };
    restock();
    g.s.day = Math.max(g.s.day, 6);
    for (const role of ['cashier', 'cashier', 'stocker', 'cleaner', 'butcher', 'deli']) { g.s.candidates.push({ id: g.id(), name: 'Bench ' + role, role, skill: 4, speed: 1.1, salary: 80, seed: 4242 + g.s.candidates.length }); g.act(p, { a: 'hire', id: g.s.candidates.at(-1).id }); }
    g.act(p, { a: 'open' }); g.act(p, { a: 'speed', v: 3 });
    const keepOpen = setInterval(() => { if (g.s.phase !== 'open') { restock(); g.s.cash = Math.max(g.s.cash, 100000); for (const b of g.s.bills || []) if (!b.paid) g.act(p, { a: 'payBill', id: b.id }); if (g.s.phase === 'report') g.act(p, { a: 'continue' }); else g.act(p, { a: 'open' }); g.act(p, { a: 'speed', v: 3 }); } }, 1000);
    // the camera: at the entrance, looking in, third person
    if (D.rig) D.rig.fps = false;
    const spot = { x: g.s.doorX + 0.5, z: g.s.d - 2.5 };
    const hold = setInterval(() => { D.me.x = spot.x; D.me.z = spot.z; D.me.rot = Math.PI; D.me.floor = 0; }, 50);
    // warm up
    for (let s = 10; s > 0; s--) { say(`warming up… ${s}`); await sleep(1000); }
    // measure
    const R = D.S.renderer, render = R.render.bind(R), acc = { calls: 0, tris: 0 };
    R.render = (sc, cam) => { render(sc, cam); acc.calls += R.info.render.calls; acc.tris += R.info.render.triangles; };
    const long = []; let obs = null;
    try { obs = new PerformanceObserver(l => long.push(...l.getEntries().map(e => e.duration))); obs.observe({ type: 'longtask', buffered: false }); } catch {}
    const frames = [], SECS = 30;
    await new Promise(done => {
      let last = performance.now(); const end = last + SECS * 1000;
      const f = (now) => { frames.push(now - last); last = now; if (now < end) { if (frames.length % 20 === 0) say(`measuring… ${Math.ceil((end - now) / 1000)} s`); requestAnimationFrame(f); } else done(); };
      requestAnimationFrame(t => { last = t; requestAnimationFrame(f); });
    });
    obs?.disconnect(); R.render = render; clearInterval(hold); clearInterval(keepOpen);
    const s = [...frames].sort((a, b) => a - b), q = (x) => s[Math.min(s.length - 1, Math.floor(x * s.length))];
    const total = frames.reduce((a, b) => a + b, 0);
    let gpu = '?';
    try { const gl = R.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'); gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); } catch {}
    let build = '?'; try { build = (await import(new URL('./version.js', import.meta.url).href)).BUILD; } catch {}
    let gfx = '?'; try { gfx = localStorage.getItem('st_gfx') || 'medium (default)'; } catch {}
    const res = {
      address: location.host + location.pathname, build, graphics: gfx, screen: `${innerWidth}x${innerHeight} @${devicePixelRatio}x`, gpu,
      'menu ready (s)': +(menuMs / 1000).toFixed(1), 'store opened (s)': +(enterMs / 1000).toFixed(1),
      'average fps': +(frames.length * 1000 / total).toFixed(1), 'median frame (ms)': +q(0.5).toFixed(1), '95% of frames under (ms)': +q(0.95).toFixed(1), '99% under (ms)': +q(0.99).toFixed(1),
      'slowest frame (ms)': Math.round(s.at(-1)), 'stutters over 50 ms': frames.filter(x => x > 50).length, 'over 100 ms': frames.filter(x => x > 100).length,
      'long tasks': long.length, 'draw calls / frame': Math.round(acc.calls / frames.length), 'triangles / frame': Math.round(acc.tris / frames.length),
      customers: G.snap?.C?.length || 0,
    };
    // tidy up: the benchmark store is not kept, settings back as they were
    D.net.room.save = () => {};
    try { const saves = JSON.parse(localStorage.getItem('st_local_saves') || '{}'); delete saves[G.code]; localStorage.setItem('st_local_saves', JSON.stringify(saves)); } catch {}
    restore();
    const text = Object.entries(res).map(([k, v]) => `${k}: ${v}`).join('\n');
    box.innerHTML = '';
    const h = document.createElement('div'); h.textContent = 'Benchmark results (30 s, busy store)'; h.style.cssText = 'font-size:16px;margin-bottom:6px';
    const pre = document.createElement('pre'); pre.textContent = text; pre.style.cssText = 'margin:0 0 10px;font:500 13px ui-monospace,Consolas,monospace;white-space:pre-wrap';
    const copy = document.createElement('button'); copy.textContent = 'Copy results';
    const back = document.createElement('button'); back.textContent = 'Back to the game';
    for (const b of [copy, back]) b.style.cssText = 'margin-right:8px;padding:6px 12px;border-radius:6px;border:1px solid #2c3238;background:#2f8a5b;color:#fff;font:600 13px Barlow,Arial,sans-serif;cursor:pointer';
    copy.onclick = () => { navigator.clipboard?.writeText(text); copy.textContent = 'Copied'; };
    back.onclick = () => { location.href = location.pathname; };
    box.append(h, pre, copy, back);
    window.__benchResult = res;
    console.log('BENCH ' + JSON.stringify(res));
  })().catch(e => { restore(); say('stopped: ' + e.message); });
}
