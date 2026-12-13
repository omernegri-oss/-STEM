// Street props built to look like the real thing instead of toy blocks: leafy trees with bark and
// branches, and cars with a proper body shape, tinted glass, tyres with rims and lights.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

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
function clump(radius, seed, detail = 1) {
  let g = new THREE.IcosahedronGeometry(radius, detail);
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  g = mergeVertices(g);
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = noise3(v.x * 2.2 / radius + seed, v.y * 2.2 / radius, v.z * 2.2 / radius) * 0.65 + noise3(v.x * 5 / radius + seed, v.y * 5 / radius, v.z * 5 / radius) * 0.35;
    v.multiplyScalar(0.8 + n * 0.38); if (v.y < 0) v.y *= 0.72; // flatter underside, like a real clump of leaves
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  // leaves wrapped round the clump (the same leaf size on every clump)
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); uv[i * 2] = (Math.atan2(v.z, v.x) / (Math.PI * 2) + 0.5) * radius * 4.5 + seed; uv[i * 2 + 1] = (v.y * 0.5 + 0.5) * radius * 2.6; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g.toNonIndexed();
}
// paint a geometry one colour, darker towards `dark` (0..1) at the bottom and lighter at the top
function tint(g, col, y0, y1, dark) {
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const t = Math.max(0, Math.min(1, (p.getY(i) - y0) / (y1 - y0))), k = 1 - dark + dark * t * 1.15;
    c[i * 3] = col.r * k; c[i * 3 + 1] = col.g * k; c[i * 3 + 2] = col.b * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
// Many trees in three draw calls: trunks and branches, leafy crowns, and leaf cards that break up the outline.
// Three shapes (round, tall, wide). A crown is a dozen leaf clumps around a core, shaded darker inside and
// underneath and lighter where the sun reaches, so it reads as a mass of foliage rather than one ball.
const TREE_TINTS = [0xd6e0c8, 0xe2e4bc, 0xc6d8c4, 0xdbe6bc, 0xcbd6b2]; // multiply the green leaf texture
export function treeField(spots, r) {
  const trunks = [], crowns = [], cards = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
  const place = (geo, x, y, z, rx, ry, rz, s) => { e.set(rx, ry, rz); q.setFromEuler(e); m4.compose(pos.set(x, y, z), q, sc.set(s, s, s)); return geo.applyMatrix4(m4); };
  const col = new THREE.Color();
  for (const { x, z, s = 1 } of spots) {
    const kind = r() < 0.2 ? 'tall' : r() < 0.3 ? 'wide' : 'round';
    const h = (kind === 'tall' ? 2.0 : 2.2 + r() * 1.1) * s, rot = r() * Math.PI * 2;
    const cr = (1.05 + r() * 0.35) * s, rx = cr * (kind === 'tall' ? 0.72 : kind === 'wide' ? 1.35 : 1.1), ry = cr * (kind === 'tall' ? 1.75 : kind === 'wide' ? 0.75 : 0.95);
    const cy = h + ry * 0.75;
    trunks.push(place(new THREE.CylinderGeometry(0.08 * s, 0.17 * s, h + ry * 0.4, 9, 3).translate(0, (h + ry * 0.4) / 2, 0), x, 0, z, 0, rot, 0, 1));
    trunks.push(place(new THREE.CylinderGeometry(0.17 * s, 0.26 * s, 0.25 * s, 9).translate(0, 0.12 * s, 0), x, 0, z, 0, rot, 0, 1)); // root flare
    // branches reaching out into the crown (they show through its gaps)
    const nb = 4 + Math.floor(r() * 2);
    for (let b = 0; b < nb; b++) {
      const len = (kind === 'wide' ? 1.5 : 1.1) * s * (0.8 + r() * 0.4), a = rot + b * (Math.PI * 2 / nb) + r() * 0.5;
      const br = new THREE.CylinderGeometry(0.025 * s, 0.065 * s, len, 6).translate(0, len / 2, 0);
      trunks.push(place(br, x, h * (0.7 + r() * 0.25), z, kind === 'tall' ? 0.45 : 0.85, a, 0, 1));
    }
    col.setHex(TREE_TINTS[Math.floor(r() * TREE_TINTS.length)]).offsetHSL((r() - 0.5) * 0.03, 0, (r() - 0.5) * 0.05);
    const y0 = cy - ry, y1 = cy + ry;
    // the core fills the middle, the clumps make the bumpy outline
    crowns.push(tint(clump(1, r() * 50, 1).scale(rx * 0.78, ry * 0.78, rx * 0.78).translate(x, cy, z), col, y0, y1, 0.4));
    const nc = 10 + Math.floor(r() * 4);
    for (let k = 0; k < nc; k++) {
      const a = (k / nc) * Math.PI * 2 + r() * 0.6, el = Math.asin(Math.min(1, r() * 1.7 - 0.7)), d = 0.6 + r() * 0.2;
      const px = x + Math.cos(a) * Math.cos(el) * rx * d, py = cy + Math.sin(el) * ry * d, pz = z + Math.sin(a) * Math.cos(el) * rx * d;
      const g = place(clump(cr * (0.42 + r() * 0.16), r() * 50, 1), px, py, pz, r() * 0.4, r() * 6, 0, 1);
      crowns.push(tint(g, col, y0, y1, 0.35));
    }
    // leaf cards over the crown's surface, turned every way, so the outline looks leafy instead of smooth
    for (let k = 0; k < 30; k++) {
      const a = r() * Math.PI * 2, el = Math.asin(r() * 1.6 - 0.6), d = 0.88 + r() * 0.22;
      const card = new THREE.PlaneGeometry(cr * 0.85, cr * 0.85);
      cards.push(tint(place(card, x + Math.cos(a) * Math.cos(el) * rx * d, cy + Math.sin(el) * ry * d, z + Math.sin(a) * Math.cos(el) * rx * d, r() * 1.2 - 0.6, -a + Math.PI / 2 + (r() - 0.5), r() * 1.2 - 0.6, 1), col, y0, y1, 0.3));
    }
  }
  const out = new THREE.Group();
  const add = (geos, material, shadow = true) => {
    if (!geos.length) return;
    for (const g of geos) { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k); }
    const m = new THREE.Mesh(mergeGeometries(geos.map(g => (g.index ? g.toNonIndexed() : g)), false), material);
    m.castShadow = shadow; m.receiveShadow = true; out.add(m);
  };
  const bark = barkTexture(), leaves = leafTexture();
  add(trunks, new THREE.MeshStandardMaterial({ map: bark, color: 0xb8a690, roughness: 0.95 }));
  add(crowns, new THREE.MeshStandardMaterial({ map: leaves, vertexColors: true, roughness: 0.85 }));
  const cardTex = leafCardTexture();
  add(cards, new THREE.MeshStandardMaterial({ map: cardTex, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85 }), false);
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

// ------------------------------------------------------------------ cars and the delivery truck
// Bodies are a side profile with real wheel arches, extruded across the car and then bent: the sides lean in
// above the window line and the corners round off seen from above. Wheels are their own parts (tyre with
// rounded sidewalls, alloy or steel rim, a dark brake disc behind the spokes) so they can spin and steer.
// Lights: parked cars use plain lamps; cars that drive use "live" lamps that glow at night and brake lights
// that the driving code switches on.
const glassM = new THREE.MeshPhysicalMaterial({ color: 0x0f161c, roughness: 0.04, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.8 });
const tyreM = new THREE.MeshStandardMaterial({ color: 0x171717, roughness: 0.88 });
const rimM = new THREE.MeshStandardMaterial({ color: 0xc9ccd0, roughness: 0.22, metalness: 0.92 });
const steelRimM = new THREE.MeshStandardMaterial({ color: 0xd9dadb, roughness: 0.45, metalness: 0.35 });
const darkM = new THREE.MeshStandardMaterial({ color: 0x1d1f22, roughness: 0.7, metalness: 0.2 });
const trimM = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.55 });
const archM = new THREE.MeshStandardMaterial({ color: 0x0e0f10, roughness: 0.95, side: THREE.BackSide });
const chromeM = new THREE.MeshStandardMaterial({ color: 0xe5e7ea, roughness: 0.12, metalness: 1 });
const plateM = new THREE.MeshStandardMaterial({ color: 0xf1f0e8, roughness: 0.5 });
const lensM = new THREE.MeshPhysicalMaterial({ color: 0xdfe6ea, roughness: 0.05, metalness: 0.1, clearcoat: 1, emissive: 0xfff3da, emissiveIntensity: 0.06 });
const tailM = new THREE.MeshStandardMaterial({ color: 0x7a0f12, emissive: 0x5a0808, emissiveIntensity: 0.15, roughness: 0.2 });
const amberM = new THREE.MeshStandardMaterial({ color: 0xd97a12, emissive: 0x6a3200, emissiveIntensity: 0.15, roughness: 0.25 });
// live lamps, shared by every moving car and truck (night makes them glow)
const headLive = new THREE.MeshStandardMaterial({ color: 0xf4f6f7, emissive: 0xfff3d6, emissiveIntensity: 0.25, roughness: 0.08 });
const tailLive = new THREE.MeshStandardMaterial({ color: 0x8b1013, emissive: 0xb0100c, emissiveIntensity: 0.35, roughness: 0.2 });
const brakeLive = new THREE.MeshStandardMaterial({ color: 0xff3b30, emissive: 0xff1a10, emissiveIntensity: 2.6, roughness: 0.2 });
const paintCache = new Map();
const paint = (color) => { if (!paintCache.has(color)) paintCache.set(color, new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, metalness: 0.5, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.3 })); return paintCache.get(color); };

// the pool of light thrown on the road in front of a car at night
let glowM = null;
function glowMaterial() {
  if (glowM) return glowM;
  const c = document.createElement('canvas'); c.width = 128; c.height = 64;
  const g = c.getContext('2d');
  for (const sx of [40, 88]) {
    const gr = g.createRadialGradient(sx, 6, 2, sx, 22, 44);
    gr.addColorStop(0, 'rgba(255,240,205,0.9)'); gr.addColorStop(0.45, 'rgba(255,232,190,0.35)'); gr.addColorStop(1, 'rgba(255,230,190,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 64);
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  glowM = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  glowM.visible = false;
  return glowM;
}
// 0 day .. 1 night: lamps of moving cars glow, light pools appear on the road
export function setStreetNight(n) {
  headLive.emissiveIntensity = 0.25 + n * 3.2;
  tailLive.emissiveIntensity = 0.35 + n * 1.6;
  const g = glowMaterial(); g.opacity = n * 0.55; g.visible = n > 0.03;
}
function headGlow(len) { // a flat light pool ahead of a vehicle whose front is at local x = -len/2... caller places it
  const m = new THREE.Mesh(new THREE.PlaneGeometry(len, 2.3).rotateX(-Math.PI / 2), glowMaterial());
  m.renderOrder = 2; m.position.y = 0.03; return m;
}

// side profiles (length along x, height along y), extruded across the car's width; index 4->5 is the
// windscreen and 7->8 the rear window. The front of the car is x = 0.
const PROFILES = {
  sedan: { len: 4.5, wheels: [0.85, 3.6], r: 0.33, body: [[0, 0.34], [0, 0.7], [0.08, 0.83], [0.9, 0.93], [1.55, 0.99], [2.1, 1.38], [2.45, 1.44], [3.35, 1.42], [3.85, 1.07], [4.45, 1.0], [4.5, 0.86], [4.5, 0.38]] },
  hatch: { len: 4.0, wheels: [0.8, 3.2], r: 0.32, body: [[0, 0.33], [0, 0.72], [0.08, 0.86], [0.8, 0.96], [1.35, 1.01], [1.88, 1.42], [2.2, 1.48], [3.55, 1.46], [3.92, 1.06], [4.0, 0.9], [4.0, 0.38]] },
  suv: { len: 4.6, wheels: [0.92, 3.68], r: 0.38, body: [[0, 0.44], [0, 0.9], [0.1, 1.03], [0.95, 1.11], [1.55, 1.16], [1.98, 1.7], [2.3, 1.76], [4.3, 1.74], [4.53, 1.3], [4.6, 1.05], [4.6, 0.47]] },
};
// round off the corners of a line, leaving the points in `keep` sharp
function smoothLine(pts, keep, iters = 2, r = 0.18) {
  let P = pts.map((p, i) => ({ p, k: keep.has(i) || i === 0 || i === pts.length - 1 }));
  for (let it = 0; it < iters; it++) {
    const out = [];
    P.forEach((v, i) => {
      if (v.k) { out.push(v); return; }
      const a = P[i - 1].p, b = P[i + 1].p;
      out.push({ p: [v.p[0] + (a[0] - v.p[0]) * r, v.p[1] + (a[1] - v.p[1]) * r], k: false });
      out.push({ p: [v.p[0] + (b[0] - v.p[0]) * r, v.p[1] + (b[1] - v.p[1]) * r], k: false });
    });
    P = out;
  }
  return P.map(v => v.p);
}
// the underside running back from the rear end to the front, rising over each wheel in an arch
function underside(len, yBack, yFront, wheels, ra, wy) {
  const pts = [];
  const ys = (x) => yFront + (yBack - yFront) * (x / len);
  for (const cx of [...wheels].sort((a, b) => b - a)) {
    const y = ys(cx), a0 = Math.asin(Math.max(-1, Math.min(1, (y - wy) / ra)));
    for (let k = 0; k <= 12; k++) { const t = a0 + (Math.PI - 2 * a0) * (k / 12); pts.push([cx + ra * Math.cos(t), wy + ra * Math.sin(t)]); }
  }
  return pts;
}
function extrudeShape(points, width, bevel, segs = 2) {
  const sh = new THREE.Shape(); points.forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
  const g = new THREE.ExtrudeGeometry(sh, { depth: width, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: segs, curveSegments: 4 });
  g.translate(0, 0, -width / 2);
  return g;
}
// inset a convex outline by d (used for the side windows, leaving a painted frame around them)
function insetConvex(poly, d) {
  let area = 0; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; area += a[0] * b[1] - b[0] * a[1]; }
  const s = area > 0 ? 1 : -1, lines = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
    const nx = -dy / L * s, ny = dx / L * s; // inward normal
    lines.push([a[0] + nx * d, a[1] + ny * d, dx, dy]);
  }
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const [x1, y1, dx1, dy1] = lines[(i + lines.length - 1) % lines.length], [x2, y2, dx2, dy2] = lines[i];
    const den = dx1 * dy2 - dy1 * dx2; if (Math.abs(den) < 1e-9) { out.push([x2, y2]); continue; }
    const t = ((x2 - x1) * dy2 - (y2 - y1) * dx2) / den; out.push([x1 + dx1 * t, y1 + dy1 * t]);
  }
  return out;
}
function clipX(poly, x, keepLess) { // Sutherland-Hodgman against a vertical line
  const inside = p => (keepLess ? p[0] <= x : p[0] >= x), out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], ia = inside(a), ib = inside(b);
    if (ia) out.push(a);
    if (ia !== ib) { const t = (x - a[0]) / (b[0] - a[0]); out.push([x, a[1] + (b[1] - a[1]) * t]); }
  }
  return out;
}

// ---- wheels: built once per size and style, shared by every car
const wheelCache = new Map();
function wheelParts(r, w, style) {
  const key = r + '|' + w + '|' + style; if (wheelCache.has(key)) return wheelCache.get(key);
  const rr = r * (style === 'steel' ? 0.6 : 0.64);
  const prof = [[rr * 0.97, -w / 2], [r - 0.05, -w / 2], [r - 0.012, -w / 2 + 0.03], [r, -w / 2 + 0.065], [r, w / 2 - 0.065], [r - 0.012, w / 2 - 0.03], [r - 0.05, w / 2], [rr * 0.97, w / 2]];
  const tyre = new THREE.LatheGeometry(prof.map(([a, b]) => new THREE.Vector2(a, b)), 22).rotateX(Math.PI / 2);
  const parts = [];
  const lip = new THREE.TorusGeometry(rr, 0.02, 4, 20).translate(0, 0, w * 0.36); parts.push(lip);
  parts.push(new THREE.CylinderGeometry(rr, rr, w * 0.7, 18, 1, true).rotateX(Math.PI / 2));
  const dark = [new THREE.CircleGeometry(rr, 18).translate(0, 0, w * 0.05)];
  if (style === 'steel') {
    parts.push(new THREE.CircleGeometry(rr * 0.98, 28).translate(0, 0, w * 0.22));
    parts.push(new THREE.CylinderGeometry(rr * 0.42, rr * 0.46, 0.08, 20).rotateX(Math.PI / 2).translate(0, 0, w * 0.25));
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; parts.push(new THREE.CylinderGeometry(0.018, 0.018, 0.05, 6).rotateX(Math.PI / 2).translate(Math.cos(a) * rr * 0.3, Math.sin(a) * rr * 0.3, w * 0.29)); }
    for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3 + 0.3; dark.push(new THREE.CircleGeometry(rr * 0.11, 10).translate(Math.cos(a) * rr * 0.72, Math.sin(a) * rr * 0.72, w * 0.225)); }
  } else {
    for (let k = 0; k < 5; k++) {
      const a = k * Math.PI * 2 / 5;
      parts.push(new THREE.BoxGeometry(rr * 0.9, 0.055, 0.04).translate(rr * 0.5, 0, w * 0.3).rotateZ(a));
      parts.push(new THREE.BoxGeometry(rr * 0.85, 0.03, 0.035).translate(rr * 0.52, 0, w * 0.29).rotateZ(a + 0.16));
    }
    parts.push(new THREE.CylinderGeometry(0.075, 0.085, 0.07, 12).rotateX(Math.PI / 2).translate(0, 0, w * 0.32));
    parts.push(new THREE.CylinderGeometry(0.035, 0.035, 0.02, 12).rotateX(Math.PI / 2).translate(0, 0, w * 0.37));
  }
  for (const g of parts) for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  const out = { tyre, rim: mergeGeometries(parts.map(g => g.index ? g : g), false), disc: mergeGeometries(dark, false), rimMat: style === 'steel' ? steelRimM : rimM };
  wheelCache.set(key, out);
  return out;
}
// a wheel facing +z (side = 1) or -z (side = -1). userData.spin is the part that turns as the car rolls
function makeWheel(r, w, style, side) {
  const P = wheelParts(r, w, style);
  const flip = new THREE.Group(); flip.rotation.y = side > 0 ? 0 : Math.PI;
  const spin = new THREE.Group(); flip.add(spin);
  const t = new THREE.Mesh(P.tyre, tyreM); t.castShadow = true; t.receiveShadow = true;
  const rm = new THREE.Mesh(P.rim, P.rimMat); rm.receiveShadow = true;
  const d = new THREE.Mesh(P.disc, darkM);
  spin.add(t, rm, d);
  spin.userData.sign = side; // turning about local z; the flipped wheel turns the other way to roll the same way
  return { obj: flip, spin };
}

// The body is bent: sides lean in above the window line, the ends round off seen from above, the sills tuck under.
function bender(len, belt, roof, lean = 0.15, round = 0.07, tuck = 0.05) {
  const k = (x, y) => {
    const u = (x - len / 2) / (len / 2), plan = 1 - round * Math.pow(Math.min(1, Math.abs(u)), 6);
    return plan * (y > belt ? 1 - lean * Math.min(1, (y - belt) / (roof - belt)) : 1 - tuck * Math.pow(Math.max(0, (belt * 0.6 - y) / (belt * 0.6)), 2));
  };
  return (g) => {
    const p = g.attributes.position, n = g.attributes.normal, e = 0.01;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z0 = p.getZ(i);
      p.setZ(i, z0 * k(x, y));
      // faces that look sideways follow the new slope (smooth, no creases); the rest keep their normals
      const nz = n.getZ(i);
      if (Math.abs(nz) > 0.7) {
        const Fx = z0 * (k(x + e, y) - k(x - e, y)) / (2 * e), Fy = z0 * (k(x, y + e) - k(x, y - e)) / (2 * e), sg = Math.sign(nz);
        const ax = n.getX(i) - sg * Fx, ay = n.getY(i) - sg * Fy, L = Math.hypot(ax, ay, nz) || 1;
        n.setXYZ(i, ax / L, ay / L, nz / L);
      }
    }
    return g;
  };
}

export function makeCar(color, kind = 'sedan', opts = {}) {
  const P = PROFILES[kind] || PROFILES.sedan, W = kind === 'suv' ? 1.84 : 1.74, L = P.len, live = !!opts.live;
  const pm = paint(color), bodyPts = P.body;
  const belt = bodyPts[4][1], roof = Math.max(...bodyPts.map(p => p[1]));
  const bend = bender(L, belt, roof);
  const car = new THREE.Group();
  const shell = new THREE.Group(); shell.position.set(0, P.r + 0.05, 0); car.add(shell); // pitches when braking
  const body = new THREE.Group(); body.position.set(-L / 2, -(P.r + 0.05), 0); shell.add(body);
  const add = (geo, material, shadow = true, bent = true) => { const m = new THREE.Mesh(bent ? bend(geo) : geo, material); m.castShadow = shadow; m.receiveShadow = true; body.add(m); return m; };
  // outline: smooth top line + arched underside
  const ra = P.r + 0.07, top = smoothLine(bodyPts, new Set([4, 5, 7, 8]));
  const under = underside(L, bodyPts[bodyPts.length - 1][1], bodyPts[0][1], P.wheels, ra, P.r);
  const outline = [...top, ...under];
  const bev = 0.05, Wb = W - 2 * bev;
  add(extrudeShape(outline, Wb, bev, 3), pm);
  // arch liners so you can't see into the body through the arches
  for (const cx of P.wheels) add(new THREE.CylinderGeometry(ra - 0.008, ra - 0.008, W - 0.08, 16, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(cx, P.r, 0), archM, false, false);
  // windscreen and rear window: glass strips lying just outside the body surface
  // outward normal sign: work it out from which side of the edge the roof centre is
  {
    const a = bodyPts[4], b = bodyPts[5], c = bodyPts[7], d = bodyPts[8];
    const fixPane = (p, q) => {
      const dx = q[0] - p[0], dy = q[1] - p[1], Ln = Math.hypot(dx, dy); let nx = dy / Ln, ny = -dx / Ln;
      const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2; // flip the normal to point away from the car's middle
      if ((L / 2 - mx) * nx + (belt * 0.5 - my) * ny > 0) { nx = -nx; ny = -ny; }
      const o = bev + 0.004, i0 = 0.04 / Ln, i1 = 1 - 0.04 / Ln;
      const P0 = [p[0] + dx * i0 + nx * o, p[1] + dy * i0 + ny * o], P1 = [p[0] + dx * i1 + nx * o, p[1] + dy * i1 + ny * o];
      const Q1 = [P1[0] + nx * 0.014, P1[1] + ny * 0.014], Q0 = [P0[0] + nx * 0.014, P0[1] + ny * 0.014];
      return add(extrudeShape([P0, P1, Q1, Q0], W * 0.84, 0.01, 1), glassM, false);
    };
    fixPane(a, b); fixPane(c, d);
  }
  // side windows: the greenhouse outline inset to leave pillars, split by the B pillar
  const gh = [[bodyPts[4][0] + 0.06, belt + 0.02], [bodyPts[5][0], bodyPts[5][1] - 0.01], ...top.filter(p => p[0] > bodyPts[5][0] + 0.02 && p[0] < bodyPts[7][0] - 0.02 && p[1] > roof - 0.12), [bodyPts[7][0], bodyPts[7][1] - 0.01], [bodyPts[8][0] - 0.06, Math.max(belt + 0.02, bodyPts[8][1] - 0.02)], [bodyPts[8][0] - 0.06, belt + 0.02]];
  const win = insetConvex(gh, 0.07), pil = bodyPts[5][0] + (bodyPts[7][0] - bodyPts[5][0]) * 0.47;
  for (const part of [clipX(win, pil - 0.05, true), clipX(win, pil + 0.05, false)]) {
    if (part.length < 3) continue;
    const g = extrudeShape(part, 0.012, 0.006, 1);
    for (const sz of [-1, 1]) add(g.clone().translate(0, 0, sz * (Wb / 2 + bev + 0.002)), glassM, false);
  }
  // window trim along the belt line and door shut lines
  for (const sz of [-1, 1]) {
    add(new THREE.BoxGeometry(bodyPts[8][0] - bodyPts[4][0] - 0.1, 0.025, 0.012).translate((bodyPts[4][0] + bodyPts[8][0]) / 2, belt + 0.005, sz * (W / 2 + 0.004)), trimM, false);
    for (const x of [bodyPts[4][0] + 0.02, pil, bodyPts[7][0] - 0.05]) add(new THREE.BoxGeometry(0.008, belt - P.r * 0.95, 0.006).translate(x, (belt + P.r * 1.05) / 2, sz * (W / 2 + 0.002)), trimM, false);
    for (const x of [pil - 0.42, bodyPts[7][0] - 0.42]) add(new THREE.BoxGeometry(0.14, 0.025, 0.025).translate(x, belt - 0.09, sz * (W / 2 + 0.01)), chromeM, false);
    // mirror on a stalk at the front of the side window
    add(new THREE.BoxGeometry(0.05, 0.05, 0.12).translate(bodyPts[4][0] + 0.16, belt + 0.06, sz * (W / 2 + 0.05)), trimM, false, false);
    add(new THREE.BoxGeometry(0.11, 0.1, 0.17).translate(bodyPts[4][0] + 0.18, belt + 0.1, sz * (W / 2 + 0.15)), pm, false, false);
    // side sill
    add(new THREE.BoxGeometry(P.wheels[1] - P.wheels[0] - ra * 2 - 0.04, 0.07, 0.03).translate((P.wheels[0] + P.wheels[1]) / 2, bodyPts[0][1] + 0.03, sz * (W / 2 - 0.015)), trimM, false);
  }
  // front: grille, lamps, bumper, number plate
  const yF = bodyPts[1][1], yR = bodyPts[bodyPts.length - 3][1];
  add(new THREE.BoxGeometry(0.04, 0.13, W * 0.42).translate(-0.01, yF - 0.13, 0), darkM, false);
  add(new THREE.BoxGeometry(0.05, 0.012, W * 0.4).translate(-0.02, yF - 0.11, 0), chromeM, false);
  add(new THREE.BoxGeometry(0.12, 0.17, W - 0.04).translate(-0.02, bodyPts[0][1] + 0.08, 0), trimM);
  add(new THREE.BoxGeometry(0.03, 0.1, 0.42).translate(-0.06, bodyPts[0][1] + 0.12, 0), plateM, false);
  add(new THREE.BoxGeometry(0.12, 0.17, W - 0.04).translate(L + 0.02, bodyPts[bodyPts.length - 1][1] + 0.08, 0), trimM);
  add(new THREE.BoxGeometry(0.03, 0.1, 0.42).translate(L + 0.06, bodyPts[bodyPts.length - 1][1] + 0.2, 0), plateM, false);
  const lamps = { head: [], tail: [] };
  for (const sz of [-1, 1]) {
    add(new THREE.BoxGeometry(0.07, 0.12, 0.38).translate(-0.005, yF - 0.06, sz * (W / 2 - 0.3)), darkM, false);
    lamps.head.push(add(new THREE.BoxGeometry(0.06, 0.08, 0.3).translate(-0.02, yF - 0.06, sz * (W / 2 - 0.3)), live ? headLive : lensM, false));
    add(new THREE.BoxGeometry(0.06, 0.035, 0.08).translate(-0.022, yF - 0.06, sz * (W / 2 - 0.08)), amberM, false);
    lamps.tail.push(add(new THREE.BoxGeometry(0.06, 0.11, 0.4).translate(L + 0.01, yR - 0.08, sz * (W / 2 - 0.27)), live ? tailLive : tailM, false));
  }
  // wheels: front pair steer
  const wheels = [], steer = [];
  for (const [i, wx] of P.wheels.entries()) for (const sz of [-1, 1]) {
    const w = makeWheel(P.r, 0.23, 'alloy', sz);
    const pivot = new THREE.Group(); pivot.position.set(wx - L / 2, P.r, sz * (W / 2 - 0.16)); pivot.add(w.obj); car.add(pivot);
    wheels.push(w.spin); if (i === 0) steer.push(pivot);
  }
  if (live) { const gl = headGlow(3.2); gl.position.x = -L / 2 - 1.8; car.add(gl); }
  car.userData.vehicle = { wheels, steer, shell, r: P.r, lamps, len: L, front: -1 };
  return car;
}

// ---- the supplier's delivery truck: a cab-over box truck about 5.7 m long. Front is +x.
const truckGeo = {};
const sideTexCache = new Map();
function truckSideTexture(label, color) {
  const key = label + '|' + color; if (sideTexCache.has(key)) return sideTexCache.get(key);
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const g = c.getContext('2d'), col = '#' + new THREE.Color(color).getHexString();
  g.clearRect(0, 0, 1024, 512);
  // a sweeping colour band low on the side and a thin stripe above it
  g.fillStyle = col; g.beginPath(); g.moveTo(0, 512); g.lineTo(0, 360); g.bezierCurveTo(300, 330, 650, 420, 1024, 300); g.lineTo(1024, 512); g.closePath(); g.fill();
  g.globalAlpha = 0.55; g.beginPath(); g.moveTo(0, 335); g.bezierCurveTo(300, 305, 650, 395, 1024, 275); g.lineTo(1024, 288); g.bezierCurveTo(650, 408, 300, 318, 0, 348); g.closePath(); g.fill(); g.globalAlpha = 1;
  const [icon, ...rest] = label.split(' '), name = rest.join(' ') || label;
  g.fillStyle = '#1f2328'; g.textBaseline = 'middle';
  let fs = 92; g.font = `700 ${fs}px "Barlow Condensed", "Archivo Black", sans-serif`;
  while (g.measureText(name).width > 760 && fs > 40) { fs -= 4; g.font = `700 ${fs}px "Barlow Condensed", "Archivo Black", sans-serif`; }
  g.fillText(name, 190, 170);
  g.font = '110px sans-serif'; g.fillText(icon, 50, 170);
  g.font = '600 38px "Barlow", sans-serif'; g.fillStyle = '#4b5563'; g.fillText('FRESH DELIVERY  ·  EVERY DAY', 192, 250);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  sideTexCache.set(key, tex);
  return tex;
}
let doorTex = null, insideTex = null;
function rollDoorTexture() {
  if (doorTex) return doorTex;
  const c = document.createElement('canvas'); c.width = 128; c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#e4e6e7'; g.fillRect(0, 0, 128, 256);
  for (let y = 0; y < 256; y += 16) { g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(0, y, 128, 2); g.fillStyle = 'rgba(255,255,255,0.6)'; g.fillRect(0, y + 2, 128, 1); }
  g.fillStyle = '#9aa0a6'; g.fillRect(56, 232, 16, 8);
  doorTex = new THREE.CanvasTexture(c); doorTex.colorSpace = THREE.SRGBColorSpace; return doorTex;
}
function insideTexture() {
  if (insideTex) return insideTex;
  const c = document.createElement('canvas'); c.width = 256; c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#26282b'; g.fillRect(0, 0, 256, 256);
  let s = 5; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let row = 0; row < 3; row++) for (let i = 0; i < 4; i++) { // stacked cartons in the shadow of the box
    const w = 50 + r() * 12, h = 50 + r() * 10, x = 14 + i * 60 + r() * 4, y = 256 - 20 - (row + 1) * 62;
    g.fillStyle = `hsl(32, 38%, ${30 + r() * 10}%)`; g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(x, y + h * 0.45, w, 5);
  }
  g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, 0, 256, 40);
  insideTex = new THREE.CanvasTexture(c); insideTex.colorSpace = THREE.SRGBColorSpace; return insideTex;
}
const boxM = new THREE.MeshStandardMaterial({ color: 0xf3f4f2, roughness: 0.45, metalness: 0.05 });
const alloyM = new THREE.MeshStandardMaterial({ color: 0xb8bcc0, roughness: 0.35, metalness: 0.8 });
export function makeDeliveryTruck(color = 0xf97316, label = '') {
  const T = new THREE.Group();
  const shell = new THREE.Group(); shell.position.y = 0.6; T.add(shell); // the sprung part
  const body = new THREE.Group(); body.position.y = -0.6; shell.add(body);
  // everything made here is thrown away when the truck leaves: per-truck geometry and lamp materials are freed,
  // shared materials and the cached cab/wheel geometry are kept
  const mine = new Set(), own = (m) => { mine.add(m); return m; };
  const add = (geo, material, shadow = true, cached = false) => {
    const m = new THREE.Mesh(geo, material); m.castShadow = shadow; m.receiveShadow = true; body.add(m);
    Object.assign(m.userData, { owned: true, ownGeo: !cached, sharedMat: !mine.has(material) }); return m;
  };
  const R = 0.43, FX = 2.2, RX = -1.75, cabW = 2.1, boxW = 2.32;
  if (!truckGeo.cab) {
    const cabTop = smoothLine([[1.2, 0.66], [1.2, 2.62], [2.05, 2.64], [2.22, 2.56], [2.72, 1.8], [2.86, 1.62], [2.9, 1.2], [2.9, 0.62]], new Set([4]), 2, 0.2);
    const cabUnder = underside(1.7, 0.62, 0.66, [FX - 1.2], R + 0.09, R).map(([x, y]) => [x + 1.2, y]);
    truckGeo.cab = extrudeShape([...cabTop, ...cabUnder], cabW - 0.12, 0.06, 3);
    // windscreen lies on the sloped front, side windows on the doors
    const a = [2.22, 2.56], b = [2.72, 1.8], dx = b[0] - a[0], dy = b[1] - a[1], Ln = Math.hypot(dx, dy), nx = -dy / Ln, ny = dx / Ln; // outward (+x,+y)
    const o = 0.065, P0 = [a[0] + dx * 0.05 + nx * o, a[1] + dy * 0.05 + ny * o], P1 = [a[0] + dx * 0.95 + nx * o, a[1] + dy * 0.95 + ny * o];
    truckGeo.screen = extrudeShape([P0, P1, [P1[0] + nx * 0.014, P1[1] + ny * 0.014], [P0[0] + nx * 0.014, P0[1] + ny * 0.014]], cabW * 0.86, 0.01, 1);
    truckGeo.side = extrudeShape(insetConvex([[1.35, 1.82], [2.6, 1.82], [2.13, 2.52], [1.35, 2.52]], 0.04), 0.01, 0.005, 1);
    truckGeo.box = new RoundedBoxGeometry(4.05, 2.36, boxW, 3, 0.05);
    truckGeo.cabArch = new THREE.CylinderGeometry(R + 0.08, R + 0.08, cabW - 0.1, 16, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2);
    truckGeo.fender = new THREE.CylinderGeometry(R + 0.1, R + 0.1, 0.62, 16, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2);
  }
  const pm = paint(color);
  add(truckGeo.cab, pm, true, true);
  add(truckGeo.cabArch.clone().translate(FX, R, 0), archM, false);
  add(truckGeo.screen, glassM, false, true);
  for (const sz of [-1, 1]) add(truckGeo.side.clone().translate(0, 0, sz * (cabW / 2 + 0.006)), glassM, false);
  // cab details: grille with bars, lamps, bumper, step, door lines, mirrors on arms, roof marker lamps
  add(new THREE.BoxGeometry(0.05, 0.5, 1.2).translate(2.93, 1.08, 0), darkM, false);
  for (let k = 0; k < 4; k++) add(new THREE.BoxGeometry(0.03, 0.03, 1.16).translate(2.96, 0.9 + k * 0.12, 0), chromeM, false);
  add(new THREE.BoxGeometry(0.2, 0.26, cabW + 0.06).translate(2.95, 0.68, 0), darkM);
  add(new THREE.BoxGeometry(0.03, 0.12, 0.5).translate(3.06, 0.72, 0), plateM, false);
  const lamps = { head: [], tail: [], brake: [], reverse: [], blink: [] };
  const brakeMat = own(new THREE.MeshStandardMaterial({ color: 0x8b1013, emissive: 0xff1a10, emissiveIntensity: 0.35, roughness: 0.2 }));
  const revMat = own(new THREE.MeshStandardMaterial({ color: 0xe9eef0, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.15 }));
  const blinkMat = own(new THREE.MeshStandardMaterial({ color: 0xd97a12, emissive: 0xff8a00, emissiveIntensity: 0.1, roughness: 0.25 }));
  for (const sz of [-1, 1]) {
    add(new THREE.BoxGeometry(0.06, 0.2, 0.36).translate(2.91, 1.18, sz * 0.82), darkM, false);
    lamps.head.push(add(new THREE.BoxGeometry(0.05, 0.15, 0.3).translate(2.93, 1.18, sz * 0.82), headLive, false));
    lamps.blink.push(add(new THREE.BoxGeometry(0.05, 0.08, 0.12).translate(2.92, 0.98, sz * 0.92), blinkMat, false));
    add(new THREE.BoxGeometry(0.006, 1.6, 0.012).translate(1.42, 1.5, sz * (cabW / 2 + 0.004)), trimM, false);
    add(new THREE.BoxGeometry(0.006, 1.6, 0.012).translate(2.62, 1.4, sz * (cabW / 2 + 0.004)), trimM, false);
    add(new THREE.BoxGeometry(0.16, 0.03, 0.03).translate(1.6, 1.62, sz * (cabW / 2 + 0.015)), chromeM, false);
    add(new THREE.BoxGeometry(0.4, 0.06, 0.24).translate(2.1, 0.5, sz * (cabW / 2 - 0.08)), darkM, false); // step
    add(new THREE.BoxGeometry(0.03, 0.03, 0.34).translate(2.6, 2.2, sz * (cabW / 2 + 0.17)), darkM, false); // mirror arm
    add(new THREE.BoxGeometry(0.06, 0.42, 0.2).translate(2.58, 2.06, sz * (cabW / 2 + 0.36)), darkM, false);
    add(new THREE.BoxGeometry(0.02, 0.36, 0.15).translate(2.55, 2.06, sz * (cabW / 2 + 0.36)), glassM, false);
    lamps.blink.push(add(new THREE.BoxGeometry(0.2, 0.06, 0.03).translate(2.1, 0.92, sz * (cabW / 2 + 0.005)), blinkMat, false));
  }
  for (const zz of [-0.4, 0, 0.4]) add(new THREE.BoxGeometry(0.06, 0.04, 0.1).translate(2.06, 2.68, zz), amberM, false);
  // chassis rails, fuel tank, battery box
  for (const sz of [-1, 1]) add(new THREE.BoxGeometry(5.3, 0.22, 0.1).translate(-0.2, 0.68, sz * 0.46), darkM);
  add(new THREE.CylinderGeometry(0.24, 0.24, 0.8, 16).rotateZ(Math.PI / 2).translate(0.15, 0.62, -0.78), alloyM);
  add(new THREE.BoxGeometry(0.6, 0.36, 0.44).translate(0.15, 0.62, 0.8), darkM);
  // cargo box with the supplier's livery on both sides, corner posts, roll-up door at the back
  const bx = -0.85, by = 0.86 + 1.18;
  add(truckGeo.box.clone().translate(bx, by, 0), boxM);
  add(new THREE.BoxGeometry(4.1, 0.14, boxW + 0.02).translate(bx, 0.86, 0), alloyM, false);
  add(new THREE.BoxGeometry(4.1, 0.05, boxW + 0.02).translate(bx, by + 1.18, 0), alloyM, false);
  if (label) {
    const mt = own(new THREE.MeshStandardMaterial({ map: truckSideTexture(label, color), transparent: true, roughness: 0.5 }));
    for (const sz of [-1, 1]) {
      const pl = add(new THREE.PlaneGeometry(3.9, 1.95), mt, false);
      pl.position.set(bx, by + 0.02, sz * (boxW / 2 + 0.004)); pl.rotation.y = sz > 0 ? 0 : Math.PI;
    }
  }
  for (const sz of [-1, 1]) for (const ex of [-2.87, 1.17]) add(new THREE.BoxGeometry(0.08, 2.36, 0.08).translate(ex, by, sz * (boxW / 2 - 0.02)), alloyM, false);
  add(new THREE.PlaneGeometry(boxW - 0.2, 2.1).rotateY(-Math.PI / 2).translate(-2.885, by - 0.06, 0), own(new THREE.MeshBasicMaterial({ map: insideTexture() })), false);
  const door = new THREE.Group(); door.position.set(-2.895, by + 0.99, 0); body.add(door);
  const doorMesh = new THREE.Mesh(new THREE.PlaneGeometry(boxW - 0.2, 2.1).rotateY(-Math.PI / 2).translate(0, -1.05, 0), own(new THREE.MeshStandardMaterial({ map: rollDoorTexture(), roughness: 0.5, side: THREE.DoubleSide })));
  Object.assign(doorMesh.userData, { owned: true, ownGeo: true }); door.add(doorMesh);
  // rear: lamps, bumper with warning stripes, mud flaps, fenders over the twin rear wheels
  for (const sz of [-1, 1]) {
    lamps.brake.push(add(new THREE.BoxGeometry(0.05, 0.22, 0.14).translate(-2.92, 0.62, sz * 0.98), brakeMat, false));
    lamps.reverse.push(add(new THREE.BoxGeometry(0.05, 0.1, 0.1).translate(-2.92, 0.62, sz * 0.82), revMat, false));
    lamps.blink.push(add(new THREE.BoxGeometry(0.05, 0.1, 0.1).translate(-2.92, 0.62, sz * 1.1), blinkMat, false));
    add(truckGeo.fender.clone().translate(RX, R, sz * (boxW / 2 - 0.33)), archM, false);
    add(new THREE.BoxGeometry(0.02, 0.4, 0.5).translate(RX - 0.6, 0.42, sz * (boxW / 2 - 0.3)), darkM, false);
  }
  add(new THREE.BoxGeometry(0.12, 0.14, boxW - 0.2).translate(-2.95, 0.42, 0), darkM);
  add(new THREE.BoxGeometry(0.03, 0.1, 0.5).translate(-3.0, 0.62, 0), plateM, false);
  // wheels: single at the front (steering), twin at the back
  const wheels = [], steer = [];
  for (const sz of [-1, 1]) {
    const w = makeWheel(R, 0.28, 'steel', sz), pivot = new THREE.Group(); pivot.position.set(FX, R, sz * (cabW / 2 - 0.2)); pivot.add(w.obj); T.add(pivot); wheels.push(w.spin); steer.push(pivot);
    for (const zz of [boxW / 2 - 0.2, boxW / 2 - 0.5]) { const r2 = makeWheel(R, 0.28, 'steel', sz); r2.obj.position.set(RX, R, sz * zz); T.add(r2.obj); wheels.push(r2.spin); }
  }
  const gl = headGlow(4); gl.position.x = 3.0 + 2.1; Object.assign(gl.userData, { owned: true, ownGeo: true, sharedMat: true }); T.add(gl);
  T.userData.vehicle = { wheels, steer, shell, r: R, lamps, len: 5.9, front: 1, door, brakeMat, revMat, blinkMat };
  return T;
}

// Move a vehicle's moving parts for one frame. ds: metres rolled (negative backwards); steer: front wheel angle
// (radians, local); accel: m/s² along the vehicle's front (the body dips its nose when braking, squats when
// pulling away, and settles with a little bounce).
export function driveVehicle(obj, { ds = 0, steer, accel = 0, dt = 0 }) {
  const V = obj.userData.vehicle; if (!V) return;
  V.roll = ((V.roll || 0) + ds / V.r * -V.front) % (Math.PI * 200);
  for (const w of V.wheels) w.rotation.z = V.roll * w.userData.sign;
  if (steer !== undefined) { V.st = (V.st || 0) + (steer - (V.st || 0)) * Math.min(1, dt * 5); for (const p of V.steer) p.rotation.y = V.st; }
  const want = Math.max(-0.03, Math.min(0.03, accel * 0.006 * V.front));
  for (let left = Math.min(dt, 0.25); left > 1e-4; left -= 0.02) {
    const h = Math.min(left, 0.02);
    V.pv = (V.pv || 0) + ((want - (V.p || 0)) * 70 - (V.pv || 0) * 9) * h;
    V.p = (V.p || 0) + V.pv * h;
  }
  V.shell.rotation.z = V.p;
}
// a moving car's brake lights
export function carBrakes(obj, on) {
  const V = obj.userData.vehicle; if (!V || V.braking === on) return;
  V.braking = on; for (const m of V.lamps.tail) m.material = on ? brakeLive : tailLive;
}
