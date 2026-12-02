// Street props built to look like the real thing instead of toy blocks: leafy trees with bark and
// branches, and cars with a proper body shape, tinted glass, tyres with rims and lights.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

// ------------------------------------------------------------------ textures drawn once
let leafTex = null, barkTex = null;
function leafTexture() {
  if (leafTex) return leafTex;
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  let s = 7; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const greens = ['#2f4a22', '#3a5a29', '#476b31', '#55783a', '#3f6230', '#61843f', '#2b421f'];
  for (let i = 0; i < 900; i++) {
    const x = r() * 256, y = r() * 256, w = 5 + r() * 7, h = 2.5 + r() * 3, a = r() * Math.PI;
    g.save(); g.translate(x, y); g.rotate(a);
    g.fillStyle = greens[Math.floor(r() * greens.length)];
    g.beginPath(); g.ellipse(0, 0, w, h, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(20,32,14,.35)'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(-w, 0); g.lineTo(w, 0); g.stroke();
    g.restore();
  }
  leafTex = new THREE.CanvasTexture(c); leafTex.colorSpace = THREE.SRGBColorSpace; leafTex.wrapS = leafTex.wrapT = THREE.RepeatWrapping; leafTex.anisotropy = 4;
  return leafTex;
}
function barkTexture() {
  if (barkTex) return barkTex;
  const c = document.createElement('canvas'); c.width = 64; c.height = 256;
  const g = c.getContext('2d'); g.fillStyle = '#4a3b2e'; g.fillRect(0, 0, 64, 256);
  let s = 11; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 160; i++) { g.fillStyle = r() < 0.5 ? 'rgba(30,22,16,.5)' : 'rgba(110,92,74,.35)'; g.fillRect(r() * 64, r() * 256, 1 + r() * 3, 10 + r() * 40); }
  barkTex = new THREE.CanvasTexture(c); barkTex.colorSpace = THREE.SRGBColorSpace; barkTex.wrapS = barkTex.wrapT = THREE.RepeatWrapping;
  return barkTex;
}

// smooth value noise from a position (the same point always gives the same bump, so the canopy has no cracks)
function noise3(x, y, z) {
  const h = (a, b, c) => { const n = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return n - Math.floor(n); };
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(h(xi, yi, zi), h(xi + 1, yi, zi), u), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v),
    l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v), w);
}
function blob(radius, seed) {
  let g = new THREE.IcosahedronGeometry(radius, 2);
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  g = mergeVertices(g);
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = noise3(v.x * 1.7 + seed, v.y * 1.7, v.z * 1.7) * 0.6 + noise3(v.x * 4 + seed, v.y * 4, v.z * 4) * 0.4;
    v.multiplyScalar(0.78 + n * 0.42); if (v.y < 0) v.y *= 0.75; // flatter underside, like a real crown
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  // spherical uv for the leaf texture
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); uv[i * 2] = (Math.atan2(v.z, v.x) / (Math.PI * 2) + 0.5) * 3; uv[i * 2 + 1] = (v.y * 0.5 + 0.5) * 2; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g.toNonIndexed();
}

// Many trees in three draw calls: trunks and branches, leafy crowns, and leaf cards that break up the outline.
export function treeField(spots, r) {
  const trunks = [], crowns = [], cards = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
  const place = (geo, x, y, z, rx, ry, rz, s) => { e.set(rx, ry, rz); q.setFromEuler(e); m4.compose(pos.set(x, y, z), q, sc.set(s, s, s)); return geo.applyMatrix4(m4); };
  for (const { x, z, s = 1 } of spots) {
    const h = (2.2 + r() * 1.2) * s, rot = r() * Math.PI * 2;
    trunks.push(place(new THREE.CylinderGeometry(0.09 * s, 0.17 * s, h, 9, 3).translate(0, h / 2, 0), x, 0, z, 0, rot, 0, 1));
    // three branches reaching into the crown
    for (let b = 0; b < 3; b++) {
      const len = 1.1 * s, a = rot + b * 2.1;
      const br = new THREE.CylinderGeometry(0.035 * s, 0.07 * s, len, 6).translate(0, len / 2, 0);
      trunks.push(place(br, x, h * 0.72, z, 0.75, a, 0, 1));
    }
    // a crown of 4-6 overlapping leafy lumps
    const n = 4 + Math.floor(r() * 3), cr = (1.05 + r() * 0.35) * s;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + r(), d = k === 0 ? 0 : cr * (0.45 + r() * 0.25);
      crowns.push(place(blob(cr * (k === 0 ? 1 : 0.75 + r() * 0.2), r() * 50), x + Math.cos(a) * d, h + cr * (0.35 + r() * 0.5), z + Math.sin(a) * d, 0, r() * 6, 0, 1));
    }
    // leaf cards around the crown edge (alpha cut-out) so the outline looks leafy instead of smooth
    for (let k = 0; k < 10; k++) {
      const a = r() * Math.PI * 2, el = (r() - 0.3) * 1.2, rad = cr * (1.15 + r() * 0.25);
      const card = new THREE.PlaneGeometry(cr * 0.9, cr * 0.9);
      cards.push(place(card, x + Math.cos(a) * rad * Math.cos(el), h + cr * 0.6 + Math.sin(el) * rad * 0.8, z + Math.sin(a) * rad * Math.cos(el), r() * 0.8, -a + Math.PI / 2, r() * 0.8, 1));
    }
  }
  const out = new THREE.Group();
  const add = (geos, material, shadow = true) => {
    if (!geos.length) return;
    for (const g of geos) { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); }
    const m = new THREE.Mesh(mergeGeometries(geos.map(g => (g.index ? g.toNonIndexed() : g)), false), material);
    m.castShadow = shadow; m.receiveShadow = true; out.add(m);
  };
  const bark = barkTexture(), leaves = leafTexture();
  add(trunks, new THREE.MeshStandardMaterial({ map: bark, color: 0xb8a690, roughness: 0.95 }));
  add(crowns, new THREE.MeshStandardMaterial({ map: leaves, color: 0xd6e0c8, roughness: 0.85 }));
  const cardTex = leafCardTexture();
  add(cards, new THREE.MeshStandardMaterial({ map: cardTex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85, color: 0xd6e0c8 }), false);
  return out;
}
let cardTexCache = null;
function leafCardTexture() {
  if (cardTexCache) return cardTexCache;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  let s = 3; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const greens = ['#33512a', '#3e6030', '#4a6e37', '#56793d', '#2c4523'];
  for (let i = 0; i < 260; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 56, x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d;
    g.save(); g.translate(x, y); g.rotate(r() * Math.PI); g.fillStyle = greens[Math.floor(r() * greens.length)];
    g.beginPath(); g.ellipse(0, 0, 3 + r() * 4, 1.6 + r() * 2, 0, 0, Math.PI * 2); g.fill(); g.restore();
  }
  cardTexCache = new THREE.CanvasTexture(c); cardTexCache.colorSpace = THREE.SRGBColorSpace;
  return cardTexCache;
}

// ------------------------------------------------------------------ cars
const glassM = new THREE.MeshStandardMaterial({ color: 0x18222b, roughness: 0.05, metalness: 0.3, envMapIntensity: 1.6 });
const tyreM = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 });
const rimM = new THREE.MeshStandardMaterial({ color: 0xc0c4c8, roughness: 0.25, metalness: 0.9 });
const trimM = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.6 });
const headM = new THREE.MeshStandardMaterial({ color: 0xf2f4f5, emissive: 0xfff6dd, emissiveIntensity: 0.25, roughness: 0.1 });
const tailM = new THREE.MeshStandardMaterial({ color: 0x8b1111, emissive: 0x7a0b0b, emissiveIntensity: 0.4, roughness: 0.2 });
const paintCache = new Map();
const paint = (color) => { if (!paintCache.has(color)) paintCache.set(color, new THREE.MeshPhysicalMaterial({ color, roughness: 0.28, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.3 })); return paintCache.get(color); };

// side profiles (length along x, height along y), extruded across the car's width
const PROFILES = {
  sedan: { len: 4.5, body: [[0, 0.32], [0, 0.72], [0.08, 0.84], [0.9, 0.92], [1.55, 0.98], [2.05, 1.38], [2.4, 1.44], [3.35, 1.42], [3.85, 1.08], [4.45, 1.0], [4.5, 0.85], [4.5, 0.36]],
    glass: [[1.62, 0.98], [2.08, 1.36], [2.42, 1.41], [3.33, 1.39], [3.8, 1.07], [3.8, 0.98]] },
  hatch: { len: 4.0, body: [[0, 0.32], [0, 0.74], [0.08, 0.86], [0.8, 0.95], [1.35, 1.0], [1.85, 1.42], [2.2, 1.48], [3.55, 1.46], [3.95, 1.1], [4.0, 0.9], [4.0, 0.36]],
    glass: [[1.42, 1.0], [1.88, 1.4], [2.22, 1.45], [3.52, 1.43], [3.88, 1.1], [3.88, 1.0]] },
  suv: { len: 4.6, body: [[0, 0.42], [0, 0.9], [0.1, 1.02], [0.95, 1.1], [1.5, 1.15], [1.95, 1.7], [2.3, 1.76], [4.3, 1.74], [4.55, 1.3], [4.6, 1.05], [4.6, 0.45]],
    glass: [[1.58, 1.15], [1.98, 1.68], [2.32, 1.73], [4.28, 1.71], [4.5, 1.3], [4.5, 1.15]] },
};
function extrudeProfile(points, width, bevel) {
  const sh = new THREE.Shape(); points.forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
  const g = new THREE.ExtrudeGeometry(sh, { depth: width, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 6 });
  g.translate(0, 0, -width / 2);
  return g;
}
export function makeCar(color, kind = 'sedan') {
  const P = PROFILES[kind] || PROFILES.sedan, W = kind === 'suv' ? 1.82 : 1.72;
  const car = new THREE.Group(), body = new THREE.Group(); car.add(body);
  const add = (geo, material, shadow = true) => { const m = new THREE.Mesh(geo, material); m.castShadow = shadow; m.receiveShadow = true; body.add(m); return m; };
  add(extrudeProfile(P.body, W - 0.12, 0.06), paint(color));
  add(extrudeProfile(P.glass, W - 0.06, 0.02), glassM, false);
  // pillars between the side windows
  const pil = P.glass[2][0] + (P.glass[3][0] - P.glass[2][0]) * 0.45;
  for (const sz of [-1, 1]) add(new THREE.BoxGeometry(0.09, (P.glass[2][1] - P.glass[0][1]) * 0.95, 0.02).translate(pil, (P.glass[0][1] + P.glass[2][1]) / 2, sz * (W / 2 - 0.005)), paint(color), false);
  // bumpers, lights, mirrors
  const lowY = P.body[0][1];
  add(new THREE.BoxGeometry(0.12, 0.16, W - 0.1).translate(-0.02, lowY + 0.08, 0), trimM);
  add(new THREE.BoxGeometry(0.12, 0.16, W - 0.1).translate(P.len + 0.02, lowY + 0.08, 0), trimM);
  for (const sz of [-1, 1]) {
    add(new THREE.BoxGeometry(0.06, 0.1, 0.32).translate(-0.01, P.body[1][1] - 0.04, sz * (W / 2 - 0.3)), headM, false);
    add(new THREE.BoxGeometry(0.06, 0.1, 0.34).translate(P.len + 0.01, P.body[P.body.length - 2][1] - 0.12, sz * (W / 2 - 0.28)), tailM, false);
    add(new THREE.BoxGeometry(0.16, 0.1, 0.12).translate(P.glass[0][0] + 0.1, P.glass[0][1] + 0.05, sz * (W / 2 + 0.05)), paint(color), false);
  }
  // tyres with alloy rims
  const tyre = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 20).rotateX(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(0.21, 0.21, 0.02, 16).rotateX(Math.PI / 2);
  for (const wx of [0.85, P.len - 0.9]) for (const sz of [-1, 1]) {
    const t = add(tyre.clone(), tyreM); t.position.set(wx, 0.34, sz * (W / 2 - 0.1));
    const rm = add(rim.clone(), rimM, false); rm.position.set(wx, 0.34, sz * (W / 2 + 0.03));
  }
  body.position.x = -P.len / 2; // centre the car on its origin
  return car;
}
