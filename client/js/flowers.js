// Garden flowers for the park beds: roses, cyclamen, tulips, daisies and lavender. Every petal and leaf is a
// small curved card cut out of a drawn texture (veins, a darker base, the silver marbling on cyclamen leaves);
// petals are tinted per flower with vertex colours. All the flowers in a scene share four meshes: petals,
// leaves, stems and flower centres.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ------------------------------------------------------------------ textures (2 x 2 atlases, drawn once)
let mats = null;
function cell(g, col, row, draw) { g.save(); g.translate(col * 128, row * 128); g.beginPath(); draw(g); g.restore(); }
function petalAtlas() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  // each petal drawn white with a darker base and fine veins: the tint comes from the vertex colour
  const petal = (col, row, path, eye = 0.35) => cell(g, col, row, (g) => {
    path(g); g.closePath();
    const gr = g.createLinearGradient(0, 128, 0, 0);
    gr.addColorStop(0, `rgba(${255 * (1 - eye)},${255 * (1 - eye)},${255 * (1 - eye)},1)`); gr.addColorStop(0.35, '#f4f4f4'); gr.addColorStop(1, '#ffffff');
    g.fillStyle = gr; g.fill(); g.save(); g.clip();
    g.strokeStyle = 'rgba(0,0,0,0.08)'; g.lineWidth = 1.2;
    for (let k = -5; k <= 5; k++) { g.beginPath(); g.moveTo(64, 128); g.quadraticCurveTo(64 + k * 6, 70, 64 + k * 11, 0); g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(0, 0, 128, 30); // paler, thinner edge
    g.restore();
  });
  // rose: a wide rounded petal with a slightly wavy rim
  petal(0, 0, (g) => { g.moveTo(64, 126); g.bezierCurveTo(8, 100, -4, 30, 26, 10); g.quadraticCurveTo(44, 0, 64, 8); g.quadraticCurveTo(84, 0, 102, 10); g.bezierCurveTo(132, 30, 120, 100, 64, 126); }, 0.3);
  // cyclamen: long, narrow, twisted-looking, with a dark eye at the base
  petal(1, 0, (g) => { g.moveTo(64, 127); g.bezierCurveTo(30, 110, 34, 30, 58, 3); g.quadraticCurveTo(64, 0, 70, 3); g.bezierCurveTo(94, 30, 98, 110, 64, 127); }, 0.62);
  // tulip: a long oval
  petal(0, 1, (g) => { g.moveTo(64, 127); g.bezierCurveTo(14, 110, 14, 20, 64, 2); g.bezierCurveTo(114, 20, 114, 110, 64, 127); }, 0.2);
  // daisy: a thin strap, notched at the tip
  petal(1, 1, (g) => { g.moveTo(64, 127); g.bezierCurveTo(50, 100, 46, 20, 54, 4); g.lineTo(64, 12); g.lineTo(74, 4); g.bezierCurveTo(82, 20, 78, 100, 64, 127); }, 0.08);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function leafAtlas() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  const veins = (g, n, col = 'rgba(210,235,170,0.45)') => { g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); g.moveTo(64, 128); g.lineTo(64, 6); g.stroke(); g.lineWidth = 1;
    for (let k = 1; k <= n; k++) { const y = 120 - k * (110 / (n + 1)); for (const s of [-1, 1]) { g.beginPath(); g.moveTo(64, y); g.quadraticCurveTo(64 + s * 18, y - 10, 64 + s * 36, y - 26); g.stroke(); } } };
  const fill = (g, a, b) => { const gr = g.createLinearGradient(0, 128, 128, 0); gr.addColorStop(0, a); gr.addColorStop(1, b); g.fillStyle = gr; g.fill(); };
  // rose leaf: an oval with a toothed edge
  cell(g, 0, 0, (g) => { g.moveTo(64, 127); for (let k = 0; k <= 16; k++) { const t = k / 16, a = Math.PI * t, r = (k % 2 ? 50 : 56) * Math.sin(a); g.lineTo(64 - r * 0.9, 127 - t * 122); } for (let k = 16; k >= 0; k--) { const t = k / 16, a = Math.PI * t, r = (k % 2 ? 50 : 56) * Math.sin(a); g.lineTo(64 + r * 0.9, 127 - t * 122); } g.closePath(); fill(g, '#2f5d23', '#4c8a33'); g.save(); g.clip(); veins(g, 6); g.restore(); });
  // cyclamen leaf: heart-shaped, dark green with a silver pattern
  cell(g, 1, 0, (g) => { g.moveTo(64, 124); g.bezierCurveTo(-10, 100, 0, 10, 52, 16); g.lineTo(64, 30); g.lineTo(76, 16); g.bezierCurveTo(128, 10, 138, 100, 64, 124); g.closePath(); fill(g, '#1d3b1c', '#2c5228'); g.save(); g.clip();
    g.strokeStyle = 'rgba(200,215,205,0.55)'; g.lineWidth = 9; g.beginPath(); g.moveTo(22, 88); g.bezierCurveTo(30, 40, 98, 40, 106, 88); g.stroke(); g.lineWidth = 3; g.strokeStyle = 'rgba(220,230,220,0.35)'; g.beginPath(); g.moveTo(40, 96); g.bezierCurveTo(46, 66, 82, 66, 88, 96); g.stroke(); veins(g, 4, 'rgba(160,190,150,0.35)'); g.restore(); });
  // tulip leaf: long, blue-green, curling
  cell(g, 0, 1, (g) => { g.moveTo(64, 127); g.bezierCurveTo(22, 90, 34, 30, 64, 2); g.bezierCurveTo(94, 30, 106, 90, 64, 127); g.closePath(); fill(g, '#3d6b4a', '#6a9a72'); g.save(); g.clip(); g.strokeStyle = 'rgba(220,240,220,0.25)'; for (let k = -3; k <= 3; k++) { g.beginPath(); g.moveTo(64 + k * 4, 127); g.lineTo(64 + k * 6, 2); g.stroke(); } g.restore(); });
  // lavender / daisy leaf: narrow and soft grey-green
  cell(g, 1, 1, (g) => { g.moveTo(64, 127); g.bezierCurveTo(50, 90, 52, 30, 64, 4); g.bezierCurveTo(76, 30, 78, 90, 64, 127); g.closePath(); fill(g, '#55704a', '#7f9a6e'); g.save(); g.clip(); veins(g, 3, 'rgba(230,240,210,0.3)'); g.restore(); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function materials() {
  if (mats) return mats;
  mats = {
    petal: new THREE.MeshStandardMaterial({ map: petalAtlas(), vertexColors: true, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.55 }),
    leaf: new THREE.MeshStandardMaterial({ map: leafAtlas(), vertexColors: true, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.6 }),
    stem: new THREE.MeshStandardMaterial({ color: 0x3f6b2a, roughness: 0.7 }),
    bud: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }),
  };
  return mats;
}

// ------------------------------------------------------------------ pieces
const CELL = { rose: [0, 0], cyclamen: [1, 0], tulip: [0, 1], daisy: [1, 1] };
const col3 = new THREE.Color();
// a card w x h standing on its base at the origin (pointing +y, facing +z), cupped across (edges towards -z)
// and curled along its length (the tip towards +z), cut from one cell of an atlas, tinted `color`
function card(w, h, cellXY, color, { cup = 0.25, curl = 0.15, twist = 0 } = {}) {
  const g = new THREE.PlaneGeometry(w, h, 2, 4); g.translate(0, h / 2, 0);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), t = y / h, u = x / (w / 2);
    const z = -cup * u * u * w * 0.5 * Math.sin(Math.PI * Math.min(1, t * 1.2 + 0.1)) + curl * t * t * h;
    const a = twist * t, c = Math.cos(a), s = Math.sin(a);
    p.setXYZ(i, x * c - z * s, y, x * s + z * c);
    uv.setXY(i, (cellXY[0] + uv.getX(i)) * 0.5, (1 - cellXY[1] + uv.getY(i)) * 0.5);
  }
  g.computeVertexNormals();
  col3.set(color); const cs = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const k = 0.9 + (p.getY(i) / h) * 0.12; cs[i * 3] = col3.r * k; cs[i * 3 + 1] = col3.g * k; cs[i * 3 + 2] = col3.b * k; }
  g.setAttribute('color', new THREE.BufferAttribute(cs, 3));
  return g;
}
const tmpQ = new THREE.Quaternion();
// tilt outwards from the flower's axis by `tilt`, push out `r0`, turn to `yaw` around it, then move to `at`
function place(g, { tilt = 0, r0 = 0, yaw = 0, roll = 0, at, s = 1 }) {
  g.rotateY(roll); g.rotateX(tilt); g.translate(0, 0, r0); g.rotateY(yaw); g.scale(s, s, s); g.translate(at.x, at.y, at.z); return g;
}
function stem(a, b, r) { // a thin green cylinder from a to b
  const d = new THREE.Vector3().subVectors(b, a), g = new THREE.CylinderGeometry(r * 0.8, r, d.length(), 5, 1, true);
  g.applyQuaternion(tmpQ.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}
function ball(r, color, at, sx = 1, sy = 1) {
  const g = new THREE.SphereGeometry(r, 8, 6).scale(sx, sy, sx).translate(at.x, at.y, at.z);
  col3.set(color); const n = g.attributes.position.count, cs = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const k = 0.85 + 0.3 * Math.random(); cs[i * 3] = col3.r * k; cs[i * 3 + 1] = col3.g * k; cs[i * 3 + 2] = col3.b * k; }
  g.setAttribute('color', new THREE.BufferAttribute(cs, 3)); return g;
}

// ------------------------------------------------------------------ the plants
export const FLOWER_COLORS = {
  rose: [0xb3101e, 0xd81b3c, 0xf49ab6, 0xfff1dc, 0xf6c445, 0xe8603c],
  cyclamen: [0xd61f7c, 0xf27bb3, 0xf7eef3, 0xa21caf, 0xe11d48],
  tulip: [0xdc2626, 0xf59e0b, 0xfacc15, 0xf472b6, 0xffffff, 0x7c3aed],
  daisy: [0xffffff, 0xfff7e0, 0xfb923c, 0xfde047],
  lavender: [0x8b6fd6, 0x7c5cc4, 0xa78bfa],
};
const V = (x, y, z) => new THREE.Vector3(x, y, z);
function rose(o, x, z, color, rnd) {
  // a little bush: three or four canes, each with a bloom (one still a bud) and toothed leaves in threes
  const canes = 3 + Math.floor(rnd() * 2);
  for (let c = 0; c < canes; c++) {
    const a = rnd() * 6.28, lean = 0.04 + rnd() * 0.1, h = 0.4 + rnd() * 0.25;
    const top = V(x + Math.cos(a) * lean, h, z + Math.sin(a) * lean);
    o.stem.push(stem(V(x, 0, z), top, 0.01));
    for (let k = 0; k < 4; k++) {
      const t = 0.25 + k * 0.17, at = V(x + (top.x - x) * t, h * t, z + (top.z - z) * t), ya = rnd() * 6.28;
      for (const d of [-0.5, 0, 0.5]) o.leaf.push(place(card(0.055, 0.085, [0, 0], 0xffffff, { cup: 0.18, curl: 0.25 }), { tilt: 1.0 + Math.abs(d) * 0.4, yaw: ya + d, at }));
    }
    if (c === canes - 1 && rnd() < 0.6) { // a bud
      for (let k = 0; k < 4; k++) o.petal.push(place(card(0.035, 0.05, CELL.rose, color, { cup: 0.6, curl: -0.05 }), { tilt: 0.08, r0: 0.003, yaw: k * 1.57, at: top }));
      o.bud.push(ball(0.018, 0x3f6b2a, V(top.x, top.y - 0.01, top.z), 1, 0.9)); continue;
    }
    const s = 0.85 + rnd() * 0.35;
    for (const [n, tilt, r0, sz, cup] of [[3, 0.1, 0.004, 0.045, 0.6], [5, 0.42, 0.014, 0.058, 0.45], [7, 0.85, 0.024, 0.07, 0.32], [6, 1.2, 0.03, 0.072, 0.22]]) {
      const a0 = rnd() * 6.28;
      for (let k = 0; k < n; k++) o.petal.push(place(card(sz * 1.15, sz, CELL.rose, color, { cup, curl: tilt > 0.5 ? 0.4 : 0.05 }), { tilt, r0, yaw: a0 + k * 6.283 / n, at: V(top.x, top.y - 0.015 * s, top.z), s }));
    }
    o.bud.push(ball(0.02, 0x3f6b2a, V(top.x, top.y - 0.03, top.z), 1, 0.8)); // the green cup under the bloom
  }
}
function cyclamen(o, x, z, color, rnd) {
  // a rosette of heart-shaped marbled leaves lying low, flowers nodding on thin red-brown stalks above
  const n = 6 + Math.floor(rnd() * 3);
  for (let k = 0; k < n; k++) o.leaf.push(place(card(0.13, 0.12, [1, 0], 0xffffff, { cup: 0.12, curl: -0.15 }), { tilt: 1.15 + rnd() * 0.25, r0: 0.03, yaw: k * 6.283 / n + rnd() * 0.4, at: V(x, 0.04, z) }));
  const f = 5 + Math.floor(rnd() * 4);
  for (let k = 0; k < f; k++) {
    const a = rnd() * 6.28, d = 0.03 + rnd() * 0.05, hx = x + Math.cos(a) * d, hz = z + Math.sin(a) * d, hy = 0.2 + rnd() * 0.1;
    o.stem.push(stem(V(x, 0.03, z), V(hx, hy, hz), 0.004));
    o.bud.push(ball(0.008, 0x4a2a1e, V(hx, hy - 0.005, hz)));
    // five petals swept straight up from the nodding head, slightly twisted
    for (let p = 0; p < 5; p++) o.petal.push(place(card(0.032, 0.08, CELL.cyclamen, color, { cup: 0.3, curl: -0.08, twist: 0.6 }), { tilt: 0.28, r0: 0.004, yaw: a + p * 1.2566, at: V(hx, hy - 0.012, hz) }));
  }
}
function tulip(o, x, z, color, rnd) {
  const h = 0.32 + rnd() * 0.12, top = V(x + (rnd() - 0.5) * 0.04, h, z + (rnd() - 0.5) * 0.04);
  o.stem.push(stem(V(x, 0, z), top, 0.007));
  for (let k = 0; k < 2; k++) o.leaf.push(place(card(0.06, 0.26, [0, 1], 0xffffff, { cup: 0.35, curl: 0.25 }), { tilt: 0.35, yaw: rnd() * 6.28, at: V(x, 0, z) }));
  const a0 = rnd() * 6.28;
  for (let k = 0; k < 6; k++) o.petal.push(place(card(0.065, 0.095, CELL.tulip, color, { cup: 0.5, curl: -0.06 }), { tilt: k % 2 ? 0.18 : 0.08, r0: k % 2 ? 0.012 : 0.006, yaw: a0 + k * 1.047, at: top }));
}
function daisy(o, x, z, color, rnd) {
  const h = 0.26 + rnd() * 0.14, top = V(x + (rnd() - 0.5) * 0.05, h, z + (rnd() - 0.5) * 0.05), face = rnd() * 0.4;
  o.stem.push(stem(V(x, 0, z), top, 0.005));
  for (let k = 0; k < 3; k++) o.leaf.push(place(card(0.035, 0.14, [1, 1], 0xffffff, { cup: 0.2, curl: 0.3 }), { tilt: 0.8, yaw: rnd() * 6.28, at: V(x, 0, z) }));
  const n = 16;
  for (let k = 0; k < n; k++) o.petal.push(place(card(0.055, 0.075, CELL.daisy, color, { cup: 0.1, curl: 0.12 }), { tilt: 1.45 - face, r0: 0.01, yaw: k * 6.283 / n, at: top }));
  o.bud.push(ball(0.024, color === 0xfde047 ? 0x6b3f1d : 0xf2b705, V(top.x, top.y + 0.008, top.z), 1, 0.55));
}
function lavender(o, x, z, color, rnd) {
  const n = 5 + Math.floor(rnd() * 4);
  for (let k = 0; k < 4; k++) o.leaf.push(place(card(0.02, 0.12, [1, 1], 0xc9d6c0, { cup: 0.2, curl: 0.2 }), { tilt: 0.4, yaw: rnd() * 6.28, at: V(x, 0, z) }));
  for (let k = 0; k < n; k++) {
    const a = rnd() * 6.28, lean = 0.05 + rnd() * 0.08, h = 0.35 + rnd() * 0.15, tx = x + Math.cos(a) * lean, tz = z + Math.sin(a) * lean;
    o.stem.push(stem(V(x, 0, z), V(tx, h, tz), 0.003));
    for (let j = 0; j < 9; j++) { const t = 0.66 + j * 0.04; o.bud.push(ball(0.014 - j * 0.0008, color, V(x + (tx - x) * t, h * t, z + (tz - z) * t), 1, 1.3)); }
  }
}
const KINDS = { rose, cyclamen, tulip, daisy, lavender };

// plants: [{ x, z, kind, color? }]; returns a group of four meshes
export function flowerField(plants, rnd = Math.random) {
  const o = { petal: [], leaf: [], stem: [], bud: [] }, M = materials();
  for (const p of plants) { const cols = FLOWER_COLORS[p.kind]; KINDS[p.kind](o, p.x, p.z, p.color ?? cols[Math.floor(rnd() * cols.length)], rnd); }
  const grp = new THREE.Group();
  for (const k of Object.keys(o)) if (o[k].length) { const m = new THREE.Mesh(mergeGeometries(o[k]), M[k]); m.receiveShadow = true; grp.add(m); }
  return grp;
}
