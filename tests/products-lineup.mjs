// Product line-up: every product (by department), stocked fixtures, delivery boxes and the store's machines,
// in a studio with the game's own models. Also counts the triangles each product costs.
// Output: shots/products-*.png   Run: node tools/build-static.mjs && node tests/products-lineup.mjs
import { createRequire } from 'node:module';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DIST = path.join(ROOT, 'dist'), OUT = process.env.SHOTS || path.join(ROOT, 'shots');
const TAG = process.env.TAG || 'products';
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null; // e.g. ONLY=all,produce
const want = (k) => !ONLY || ONLY.some(o => k.startsWith(o));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const PORT = 3172;
const srv = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html'; fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(d); }); }).listen(PORT);
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await page.addInitScript((gfx) => { window.ST_NO_ONLINE = true; localStorage.setItem('st_seen_help', '1'); localStorage.setItem('st_gfx', gfx); localStorage.setItem('st_gfx_auto', '0'); localStorage.setItem('st_cam', 'tps'); }, process.env.GFX || 'high'); // GFX=low: how products look on low graphics
const sleep = ms => new Promise(r => setTimeout(r, ms));
const E = (fn, a) => page.evaluate(fn, a);
const waitFor = async (fn, ms = 90000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await E(fn)) return; await sleep(250); } throw new Error('timeout ' + fn); };
await page.goto(`http://localhost:${PORT}/`); await waitFor(() => window.__dbg);
await sleep(600); // fonts for the package print

// ------------------------------------------------------------------ studio
await E(async () => {
  const THREE = await import('three');
  const { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js');
  const P = await import('./js/products3d.js'), Mo = await import('./js/models.js'), D = await import('/shared/data.js');
  const cv = document.createElement('canvas'); cv.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:99999;background:#d8d4cc';
  document.body.appendChild(cv);
  const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight, false);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 1.15; renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0xd8d4cc);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.45;
  scene.add(new THREE.HemisphereLight(0xdfe7f0, 0x6f6658, 1.0));
  const sun = new THREE.DirectionalLight(0xfff1de, 2.2); sun.position.set(5, 10, 8); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 10, bottom: -10, near: 1, far: 40 }); scene.add(sun, sun.target);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 40), new THREE.MeshStandardMaterial({ color: 0xc9c3b8, roughness: 0.9 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.02, 100);
  const root = new THREE.Group(); scene.add(root);
  const geoOf = (p) => (P.unitGeo ? P.unitGeo(p) : P.PRODUCT_GEOS[p.shape]);
  // stock one fixture like the game does (world.js rebuildUnits)
  const stock = (type, pids, x, z, rot = 0) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot; root.add(g);
    const f = Mo.makeFurniture(type, {}); g.add(f);
    const layout = D.slotRegions(type);
    layout.forEach((L, si) => {
      const p = D.PRODUCT_MAP[pids[si % pids.length]]; if (!p) return;
      const d = D.SHAPE_DIMS[p.shape] || D.SHAPE_DIMS.box, width = L.x1 - L.x0;
      const cols = Math.max(1, Math.floor(width / (d.w + 0.012))), rows = Math.max(1, Math.floor(L.depth / (d.d + 0.01)));
      const layers = Math.max(1, Math.min(d.stack, Math.floor(L.h / (d.h + 0.005))));
      const dx = width / cols, dz = L.depth / rows, n = Math.min(D.slotCap(type, p.id), cols * rows * layers);
      const im = new THREE.InstancedMesh(geoOf(p), P.productMaterials(p), n); im.receiveShadow = true;
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), c = new THREE.Color();
      for (let i = 0; i < n; i++) {
        const row = Math.floor(i / (cols * layers)), rem = i % (cols * layers), layer = Math.floor(rem / cols), col = rem % cols;
        const j = ((i * 9301 + 7 * 49297) % 233280) / 233280;
        const lx = L.x0 + dx * (col + 0.5) + (L.pile ? (j - 0.5) * 0.03 : 0), lz = L.zf - dz * (row + 0.5) - 0.005;
        const ly = L.y + layer * (d.h + 0.003) + (L.pile && layer ? -0.02 : 0);
        const spin = L.pile || p.shape === 'sphere' || p.shape === 'can' ? j * 6 : (j - 0.5) * 0.08;
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), spin); v.set(lx, ly, lz); m.compose(v, q, s); im.setMatrixAt(i, m);
        im.setColorAt(i, c.setRGB(1, 1, 1).multiplyScalar(0.94 + j * 0.08));
      }
      g.add(im);
    });
    return g;
  };
  window.__st = { THREE, P, Mo, D, renderer, scene, camera, root, sun, stock, geoOf };
});

const render = (cam) => E((cam) => {
  const { renderer, scene, camera, sun } = window.__st;
  camera.fov = cam.fov || 30; camera.position.set(...cam.pos); camera.updateProjectionMatrix(); camera.lookAt(...cam.at);
  sun.target.position.set(...cam.at); sun.position.set(cam.at[0] + 5, 10, cam.at[2] + 8);
  renderer.render(scene, camera); return true;
}, cam);
const clear = () => E(() => { const { root } = window.__st; root.clear(); root.position.set(0, 0, 0); });

// ------------------------------------------------------------------ triangles per product
const tris = await E(() => {
  const { D, geoOf } = window.__st;
  const out = {};
  for (const p of D.PRODUCTS) { const g = geoOf(p); out[p.id] = Math.round((g.index ? g.index.count : g.attributes.position.count) / 3); }
  return out;
});
const totals = Object.values(tris); console.log('triangles per product: min', Math.min(...totals), 'max', Math.max(...totals), 'avg', Math.round(totals.reduce((a, b) => a + b, 0) / totals.length));
console.log(JSON.stringify(tris));

// ------------------------------------------------------------------ every product, one row per department
const CATS = await E(() => Object.keys(window.__st.D.CATEGORIES));
if (want('all')) {
  await clear();
  const size = await E((CATS) => {
    const { THREE, D, P, root, geoOf } = window.__st;
    let z = 0, maxW = 0;
    for (const cat of CATS) {
      const list = D.PRODUCTS.filter(p => p.cat === cat); let x = 0;
      for (const p of list) {
        const d = D.SHAPE_DIMS[p.shape];
        const n = d.w < 0.1 ? 3 : 2;
        for (let k = 0; k < n; k++) {
          const m = new THREE.Mesh(geoOf(p), P.productMaterials(p)); m.castShadow = true; m.receiveShadow = true;
          m.position.set(x + k * (d.w + 0.015), 0, z - (k % 2) * 0.02); m.rotation.y = (k - 1) * 0.12; root.add(m);
        }
        x += n * (d.w + 0.015) + 0.08;
      }
      maxW = Math.max(maxW, x); z -= 0.55;
    }
    root.position.x = -maxW / 2;
    return { w: maxW, d: -z };
  }, CATS);
  await render({ pos: [0, 2.6, 3.2], at: [0, 0, -size.d / 2 + 0.25], fov: 40 }); await page.screenshot({ path: `${OUT}/${TAG}-all.png` });
}
// close-ups, one department at a time
for (const cat of CATS) {
  if (!want(cat)) continue;
  await clear();
  const box = await E((cat) => {
    const { THREE, D, P, root, geoOf } = window.__st;
    // a grid: a few products per row, rows stepping back, so the camera can come close
    const list = D.PRODUCTS.filter(p => p.cat === cat), cols = list.length <= 4 ? 2 : list.length <= 9 ? 3 : 4;
    let z = 0, maxX = 0;
    for (let r = 0; r * cols < list.length; r++) {
      let x = 0, depth = 0;
      for (const p of list.slice(r * cols, r * cols + cols)) {
        const d = D.SHAPE_DIMS[p.shape];
        const n = d.w < 0.1 ? 3 : 2;
        for (let k = 0; k < n; k++) {
          const m = new THREE.Mesh(geoOf(p), P.productMaterials(p)); m.castShadow = true; m.receiveShadow = true;
          m.position.set(x + k * (d.w + 0.012), 0, z + (k % 2) * -0.03); m.rotation.y = (k - (n - 1) / 2) * 0.25; root.add(m);
        }
        x += n * (d.w + 0.012) + 0.06; depth = Math.max(depth, d.d);
      }
      maxX = Math.max(maxX, x); z -= depth + 0.12;
    }
    root.position.set(0, 0, 0); root.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(root), c = bb.getCenter(new THREE.Vector3());
    root.position.set(-c.x, 0, -c.z);
    return { w: bb.max.x - bb.min.x, d: bb.max.z - bb.min.z };
  }, cat);
  const dist = Math.max(0.5, Math.max(box.w * 0.95, box.d * 1.5));
  await render({ pos: [0, dist * 0.62, dist], at: [0, 0.04, -0.02], fov: 32 }); await page.screenshot({ path: `${OUT}/${TAG}-${cat}.png` });
  if (cat === 'meat' || cat === 'deli') { // up close, half a department at a time
    for (const [k, side] of [['a', -1], ['b', 1]]) {
      const cx = side * box.w * 0.25;
      await render({ pos: [cx, box.d * 0.55 + 0.1, box.d * 0.62 + 0.18], at: [cx, 0.02, box.d * 0.08], fov: 34 }); await page.screenshot({ path: `${OUT}/${TAG}-${cat}-close-${k}.png` });
    }
  }
  if (cat === 'bakery') { // the crust up close
    await render({ pos: [-box.w * 0.22, 0.28, box.d * 0.5 + 0.38], at: [-box.w * 0.22, 0.03, box.d * 0.2], fov: 32 }); await page.screenshot({ path: `${OUT}/${TAG}-bread-close.png` });
  }
}

// ------------------------------------------------------------------ packs: the front, then the back (nutrition table), and a crimped seal
if (want('packs')) {
  await clear();
  const w = await E(() => {
    const { THREE, D, P, root, geoOf } = window.__st;
    let x = 0;
    for (const id of ['chips', 'rice', 'fries', 'veggies', 'cereal', 'cookies', 'pizza', 'washpowder']) {
      const p = D.PRODUCT_MAP[id], d = D.SHAPE_DIMS[p.shape], m = new THREE.Mesh(geoOf(p), P.productMaterials(p));
      m.castShadow = m.receiveShadow = true; m.position.set(x + d.w / 2, 0, 0); m.userData.pack = true; root.add(m); x += d.w + 0.05;
    }
    root.position.set(-x / 2, 0, 0); return x;
  });
  const cam = { pos: [0, 0.42, w * 0.85], at: [0, 0.13, 0], fov: 32 };
  await render(cam); await page.screenshot({ path: `${OUT}/${TAG}-packs-front.png` });
  await E(() => window.__st.root.children.forEach(m => { m.rotation.y = Math.PI; }));
  await render(cam); await page.screenshot({ path: `${OUT}/${TAG}-packs-back.png` });
  await render({ pos: [-w / 2 + 0.06, 0.33, 0.3], at: [-w / 2 + 0.09, 0.17, 0], fov: 30 }); await page.screenshot({ path: `${OUT}/${TAG}-packs-close.png` });
}

// ------------------------------------------------------------------ stocked fixtures
if (want('shelves')) {
  await clear();
  await E(() => {
    const { stock } = window.__st;
    stock('shelf', ['cereal', 'pasta', 'rice', 'beans', 'chips', 'cookies', 'soda', 'water'], -3.3, 0);
    stock('shelf', ['coffee', 'tomsauce', 'chocolate', 'oil', 'flour', 'sugar', 'pbutter', 'honey'], -1.1, 0);
    stock('shelf', ['toiletpaper', 'detergent', 'bleach', 'dishsoap', 'shampoo', 'soap', 'washpowder', 'catfood'], 1.1, 0);
    stock('endcap', ['energy', 'wine', 'truffle', 'catfood'], 2.9, 0);
  });
  await render({ pos: [-0.2, 1.5, 4.6], at: [-0.2, 0.85, 0], fov: 42 }); await page.screenshot({ path: `${OUT}/${TAG}-shelves.png` });
  await render({ pos: [-1.6, 1.25, 1.6], at: [-1.6, 0.8, 0], fov: 40 }); await page.screenshot({ path: `${OUT}/${TAG}-shelves-close.png` });
}
if (want('chilled')) {
  await clear();
  await E(() => {
    const { stock, root } = window.__st;
    const f1 = stock('fridge', ['milk', 'yogurt', 'butter', 'eggs', 'cheese', 'juice', 'cream', 'salad', 'kombucha', 'milk'], -2.2, 0);
    const f2 = stock('freezer_upright', ['pizza', 'icecream', 'fries', 'veggies', 'fishsticks', 'dumplings', 'popsicles', 'frozenmeat', 'pizza', 'fries'], 0.1, 0);
    stock('freezer', ['pizza', 'icecream', 'fishsticks', 'popsicles'], 2.4, 0.2);
    for (const f of [f1, f2]) f.traverse(o => { if (o.userData.doors) o.userData.doors.forEach(d => { d.visible = false; }); });
    void root;
  });
  await render({ pos: [0, 1.7, 4.8], at: [0, 0.9, 0], fov: 42 }); await page.screenshot({ path: `${OUT}/${TAG}-chilled.png` });
}
if (want('fresh')) {
  await clear();
  await E(() => {
    const { stock } = window.__st;
    stock('produce', ['apples', 'bananas', 'tomatoes', 'lettuce'], -2.3, 0);
    stock('produce', ['carrots', 'oranges', 'potatoes', 'avocados'], -0.1, 0);
    stock('bakery', ['bread', 'rolls', 'baguette', 'croissant', 'bread', 'rolls'], 2.1, 0);
  });
  await render({ pos: [0, 1.9, 3.6], at: [0, 0.55, 0], fov: 42 }); await page.screenshot({ path: `${OUT}/${TAG}-fresh.png` });
  await clear();
  await E(() => {
    const { stock } = window.__st;
    stock('butcher', ['ribeye', 'tbone', 'burgers', 'skewers'], -1.65, 0);
    stock('deli', ['gouda', 'bluecheese', 'cheddar', 'mozzarella'], 1.65, 0);
  });
  await render({ pos: [0, 2.1, 4.4], at: [0, 0.7, 0.9], fov: 42 }); await page.screenshot({ path: `${OUT}/${TAG}-counters.png` });
}
// ------------------------------------------------------------------ delivery boxes, hand truck, cart, basket
if (want('boxes')) {
  await clear();
  await E(() => {
    const { Mo, root } = window.__st;
    const add = (o, x, z, ry = 0, y = 0) => { o.position.set(x, y, z); o.rotation.y = ry; o.traverse(m => { if (m.isMesh) m.castShadow = true; }); root.add(o); return o; };
    ['cereal', 'milk', 'apples', 'ribeye', 'pizza', 'detergent', 'bread', 'soda'].forEach((pid, i) => add(Mo.makeBox(pid), -2.1 + (i % 4) * 0.62, (i < 4 ? 0 : -0.7), (i % 3 - 1) * 0.2));
    add(Mo.makeBox('chips'), -2.1 + 0.62, 0, 0.1, 0.37);
    add(Mo.makeFBox('shelf'), 0.8, -0.2, 0.3);
    add(Mo.makeHandTruck(), 1.9, 0.1, -0.5);
    add(Mo.makeCart(), 2.8, -0.4, -0.4);
    add(Mo.makeBasket(), 3.5, 0.3, 0.3);
  });
  await render({ pos: [0.6, 1.8, 3.4], at: [0.6, 0.25, -0.3], fov: 42 }); await page.screenshot({ path: `${OUT}/${TAG}-boxes.png` });
}
// ------------------------------------------------------------------ the store's machines
if (want('machines')) {
  await clear();
  await E(() => {
    const { Mo, root } = window.__st;
    const add = (t, x, z, ry = 0) => { const o = Mo.makeFurniture(t, {}); o.position.set(x, 0, z); o.rotation.y = ry; root.add(o); return o; };
    add('checkout', -2.6, 0); add('selfcheckout', -0.6, 0); add('computer', 1.0, 0); add('oven', 2.5, 0); add('vending', 3.6, 0);
  });
  await render({ pos: [0.4, 2.0, 4.6], at: [0.4, 0.8, 0], fov: 42 }); await page.screenshot({ path: `${OUT}/${TAG}-machines.png` });
  await render({ pos: [-2.6, 1.6, 1.9], at: [-2.6, 0.85, 0], fov: 42 }); await page.screenshot({ path: `${OUT}/${TAG}-checkout.png` });
}
console.log('errors:', errs.length ? errs.join('\n') : 'none');
await browser.close(); srv.close(); process.exit(errs.length ? 1 : 0);
