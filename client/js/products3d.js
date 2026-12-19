import {sculpt} from './sculpt.js';
// Product models, all made in code.
// - Packaged goods are soft, toy-like shapes (rounded cartons, rimmed cans, chunky caps) with printed labels: the
//   label band of a can, bottle, jar or tub carries the package art, centred on the front.
// - Fresh food is modelled one product at a time (an apple has a stem and a leaf, bananas come in a bunch, a steak
//   has a fat rim and marbling, eggs sit in their carton) with small painted textures for peel, marbling and grain.
// - Bags match what is in them (BAGS): puffed-up shiny crisp bags, lumpy frosty frozen bags with a clear window,
//   paper sacks of flour and sugar that stand like blocks, rice with a crimped top, a stand-up pouch of dumplings.
// - Bread is made to look real: a baked crust (colour, bumps, cracks and blisters in a normal map), browner on top,
//   scoring cuts that open onto pale crumb with a raised "ear", and a dusting of flour.
// unitGeo(p) is the geometry of one unit of a product; productMaterials(p) the matching material array (one per
// geometry group: every model is merged to one group per material, so a shelf of one product is a few draw calls).
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { SHAPE_DIMS } from '/shared/data.js';
import { detailed } from './detail.js';
import { isTech, techFront, techBack, techSide, techThumb } from './electronics.js';
const TECH_SHAPES = ['watchbox', 'headbox', 'phonebox', 'tabletbox', 'consolebox', 'camerabox', 'laptopbox', 'tvbox'];

const V3 = THREE.Vector3, V2 = THREE.Vector2;
const D = SHAPE_DIMS;
const ATTRS = ['position', 'normal', 'uv'];
const clamp01 = (x) => x < 0 ? 0 : x > 1 ? 1 : x;
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------- detail
// Every model is built twice: full detail for units close to the camera and a light version (about a third of
// the segments) for the rest of the store (world.js picks one per unit). The geometry classes below scale their
// segment counts by DETAIL while the light set is built.
let DETAIL = 1;
const sd = (n, min) => n == null ? n : Math.max(min, Math.round(n * DETAIL));
class SphereG extends THREE.SphereGeometry { constructor(r, w = 32, h = 16, ...a) { super(r, sd(w, 5), sd(h, 3), ...a); } }
class CylG extends THREE.CylinderGeometry { constructor(rt, rb, h, rs = 32, hs = 1, ...a) { super(rt, rb, h, sd(rs, 5), hs, ...a); } }
class TorusG extends THREE.TorusGeometry { constructor(r, t, rs = 12, ts = 48, arc) { super(r, t, sd(rs, 3), sd(ts, 5), arc); } }
class CircleG extends THREE.CircleGeometry { constructor(r, s = 32, ...a) { super(r, sd(s, 5), ...a); } }
class LatheG extends THREE.LatheGeometry { constructor(pts, s = 12, ...a) { super(pts, sd(s, 5), ...a); } }
class BoxG extends THREE.BoxGeometry { constructor(w, h, d, ws = 1, hs = 1, ds = 1) { super(w, h, d, sd(ws, 1), sd(hs, 1), sd(ds, 1)); } }
class PlaneG extends THREE.PlaneGeometry { constructor(w, h, ws = 1, hs = 1) { super(w, h, sd(ws, 1), sd(hs, 1)); } }

// ---------------------------------------------------------------- geometry helpers
function based(g) { g.computeBoundingBox(); g.translate(0, -g.boundingBox.min.y, 0); return g; }
const tf = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) =>
  new THREE.Matrix4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new V3(sx, sy, sz));
// non-indexed, with exactly position / normal / uv (so any parts can be merged)
function clean(g) {
  const c = g.index ? g.toNonIndexed() : g.clone();
  for (const k of Object.keys(c.attributes)) if (!ATTRS.includes(k)) c.deleteAttribute(k);
  if (!c.attributes.normal) c.computeVertexNormals();
  if (!c.attributes.uv) c.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(c.attributes.position.count * 2), 2));
  return c;
}
function split(g) {
  if (!g.groups.length) return [{ geo: g, mi: 0 }];
  return g.groups.map(gr => {
    const s = new THREE.BufferGeometry();
    for (const k of ATTRS) { const a = g.attributes[k]; s.setAttribute(k, new THREE.BufferAttribute(a.array.slice(gr.start * a.itemSize, (gr.start + gr.count) * a.itemSize), a.itemSize)); }
    return { geo: s, mi: gr.materialIndex };
  });
}
// a product model: parts are added with a material role (or one role per group of a multi-material part) and an
// optional transform, then merged into one geometry with one group per role
function model() {
  const buckets = new Map();
  const api = {
    add(g, role, m) {
      const c = clean(g); if (m) c.applyMatrix4(m);
      for (const { geo, mi } of split(c)) {
        const r = Array.isArray(role) ? role[mi] : role; if (r == null) continue;
        // the light set leaves out crumbs under 5 mm (each material keeps one part, so the groups still match)
        if (DETAIL < 1 && buckets.has(r)) { geo.computeBoundingSphere(); if (geo.boundingSphere.radius < 0.005) continue; }
        if (!buckets.has(r)) buckets.set(r, []); buckets.get(r).push(geo);
      }
      return api;
    },
    done() {
      const roles = [...buckets.keys()];
      const geos = roles.map(r => { const l = buckets.get(r); return l.length === 1 ? l[0] : mergeGeometries(l, false); });
      const g = mergeGeometries(geos, true); g.groups.forEach((gr, i) => { gr.materialIndex = i; });
      based(g); g.computeBoundingSphere();
      return { geo: g, roles };
    },
  };
  return api;
}
// a box with softly rounded edges; the label art of each face covers the whole face (round edges included)
function softBox(w, h, d, r) {
  const n = DETAIL < 1 ? 2 : 3, g = new BoxG(1, 1, 1, n, n, n).toNonIndexed(); // 2 is the fewest that keeps the rounding
  const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
  r = Math.min(r, w / 2, h / 2, d / 2);
  const bx = w / 2 - r, by = h / 2 - r, bz = d / 2 - r, half = 0.5 / n, per = pos.count / 6, v = new V3(), nn = new V3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    nn.set(v.x - Math.sign(v.x) * half, v.y - Math.sign(v.y) * half, v.z - Math.sign(v.z) * half).normalize();
    const x = bx * Math.sign(v.x) + nn.x * r, y = by * Math.sign(v.y) + nn.y * r, z = bz * Math.sign(v.z) + nn.z * r;
    pos.setXYZ(i, x, y, z); nor.setXYZ(i, nn.x, nn.y, nn.z);
    switch (Math.floor(i / per)) { // planar uv per face, as seen from outside
      case 0: uv.setXY(i, 0.5 - z / d, y / h + 0.5); break;
      case 1: uv.setXY(i, z / d + 0.5, y / h + 0.5); break;
      case 2: uv.setXY(i, x / w + 0.5, 0.5 - z / d); break;
      case 3: uv.setXY(i, x / w + 0.5, z / d + 0.5); break;
      case 4: uv.setXY(i, x / w + 0.5, y / h + 0.5); break;
      default: uv.setXY(i, 0.5 - x / w, y / h + 0.5);
    }
  }
  return g;
}
// the label band of a round package: `rep` copies of the art around it, the first one centred on the front (+z)
function band(rt, rb, y0, y1, seg, rep) {
  const g = new CylG(rt, rb, y1 - y0, seg, 1, true, -Math.PI / rep, Math.PI * 2);
  g.translate(0, (y0 + y1) / 2, 0);
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * rep);
  return g;
}
const lathe = (pts, seg = 14) => new LatheG(pts.map(([r, y]) => new V2(r, y)), seg);
const disc = (r, y, seg = 14, up = true) => new CircleG(r, seg).rotateX(up ? -Math.PI / 2 : Math.PI / 2).translate(0, y, 0);
const ellG = (rx, ry, rz, ws = 12, hs = 8) => new SphereG(1, ws, hs).scale(rx, ry, rz);
const cyl = (rt, rb, h, seg = 10, open = false) => new CylG(rt, rb, h, seg, 1, open);
// smooth organic shapes: weld the seams, move every vertex, smooth normals again
function organic(g, fn, keepUV = false) {
  let w = g.clone();
  if (!keepUV) { w.deleteAttribute('normal'); w.deleteAttribute('uv'); w = mergeVertices(w, 1e-6); }
  const p = w.attributes.position, v = new V3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); fn(v, i); p.setXYZ(i, v.x, v.y, v.z); }
  w.computeVertexNormals();
  if (keepUV) { // the uv seam keeps its own vertices: average the normals of vertices in the same place
    const n = w.attributes.normal, key = (i) => `${Math.round(p.getX(i) * 1e5)},${Math.round(p.getY(i) * 1e5)},${Math.round(p.getZ(i) * 1e5)}`, acc = new Map();
    for (let i = 0; i < p.count; i++) { const k = key(i), a = acc.get(k) || [0, 0, 0]; a[0] += n.getX(i); a[1] += n.getY(i); a[2] += n.getZ(i); acc.set(k, a); }
    for (let i = 0; i < p.count; i++) { const a = acc.get(key(i)), l = Math.hypot(a[0], a[1], a[2]) || 1; n.setXYZ(i, a[0] / l, a[1] / l, a[2] / l); }
  }
  return w;
}
// uv from a view from above: u along x, v from front (0) to back (1)
function planarUV(g, w, d, cx = 0, cz = 0) {
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { uv[i * 2] = (p.getX(i) - cx) / w + 0.5; uv[i * 2 + 1] = 0.5 - (p.getZ(i) - cz) / d; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
}
const wob = (x, y, z) => Math.sin(x * 1.7 + Math.sin(z * 2.3) * 1.3) * Math.sin(y * 2.1 + Math.sin(x * 1.9) * 1.1) * Math.sin(z * 1.3 + Math.sin(y * 2.7) * 1.2);
// a tube along a curve with its own radius at every point (t 0..1), cross-section rx(t) x ry(t) and an optional
// flat underside; uv: u along the curve, v around. Normals are analytic (smooth, no seam).
function tube(curve, n, rad, { radial = 10, flatY = null, squash = 1, up = new V3(0, 1, 0) } = {}) {
  n = sd(n, 3); radial = sd(radial, 5);
  const pos = [], nor = [], uv = [], idx = [], P = new V3(), T = new V3(), N = new V3(), B = new V3();
  for (let i = 0; i <= n; i++) {
    const t = i / n; curve.getPointAt(t, P); curve.getTangentAt(t, T).normalize();
    B.crossVectors(T, up); if (B.lengthSq() < 1e-8) B.set(1, 0, 0); B.normalize(); N.crossVectors(B, T).normalize(); // N ~ up, B sideways
    const r = rad(t);
    for (let j = 0; j <= radial; j++) {
      const a = j / radial * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      let yy = ca * r * squash; const xx = sa * r;
      if (flatY != null && yy < -flatY * r) yy = -flatY * r - (yy + flatY * r) * 0.08;
      pos.push(P.x + B.x * xx + N.x * yy, P.y + B.y * xx + N.y * yy, P.z + B.z * xx + N.z * yy);
      const nx = sa / 1, ny = ca / squash, l = Math.hypot(nx, ny) || 1;
      nor.push((B.x * nx + N.x * ny) / l, (B.y * nx + N.y * ny) / l, (B.z * nx + N.z * ny) / l);
      uv.push(t, j / radial);
    }
  }
  const R = radial + 1;
  for (let i = 0; i < n; i++) for (let j = 0; j < radial; j++) { const a = i * R + j, b = a + 1, c = a + R, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  // face the triangles outward (the winding depends on the frame)
  const p0 = new V3().fromArray(pos, idx[0] * 3), p1 = new V3().fromArray(pos, idx[1] * 3), p2 = new V3().fromArray(pos, idx[2] * 3);
  const fn = new V3().subVectors(p1, p0).cross(new V3().subVectors(p2, p0)), n0 = new V3().fromArray(nor, idx[0] * 3);
  if (fn.dot(n0) < 0) { for (let k = 0; k < idx.length; k += 3) { const s = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = s; } g.setIndex(idx); }
  return g;
}
const curve3 = (pts) => new THREE.CatmullRomCurve3(pts.map(p => new V3(...p)));

// ---------------------------------------------------------------- bread: shapes
// A loaf-like body: a superellipsoid (len x hgt x wid) with a flat base, slightly uneven, grooves pressed in along
// the scoring cuts (the same cuts the crust texture paints), planar uv from above.
// A loaf is a squashed superellipsoid (flat base, rounded edge) with a little lumpiness, scored on top.
// Its uv is the unit sphere unrolled from the top: the middle of the texture is the top of the loaf and the rim of
// the texture its foot, so the sides get their own texture (no streaks) and the crust painter can find where on the
// loaf every texel lies (cuts, browning and flour land exactly on the grooves of the mesh).
const BREAD = {
  loaf: { ws: 40, hs: 20, pe: 2.8, pv: 1.7, base: 0.16, hk: 0.96, seed: 1 },
  bun: { ws: 28, hs: 14, pe: 2.1, pv: 1.5, base: 0.2, hk: 0.95, seed: 4 },
  stick: { ws: 56, hs: 14, pe: 2.0, pv: 1.25, base: 0.22, hk: 0.95, seed: 7 },
};
const BREAD_TH = Math.PI * 0.66; // the rim of the uv disk: a little past the widest point
// unit-sphere direction -> point on the crust (before scoring); returns the height of the top
function breadAt(kind, ux, uy, uz, out) {
  const B = BREAD[kind], d = D[kind], sgn = (x) => Math.sign(x) || 1, top = d.h * B.hk * (1 - B.base * 0.5);
  let x = sgn(ux) * Math.abs(ux) ** (2 / B.pe), z = sgn(uz) * Math.abs(uz) ** (2 / B.pe), y = sgn(uy) * Math.abs(uy) ** (2 / B.pv);
  if (y < 0) y *= B.base;
  x *= d.w / 2; z *= d.d / 2; y *= top;
  const k = 1 + wob(x * 60 + B.seed, y * 60, z * 60) * 0.035; x *= k; z *= k; y *= 1 + wob(z * 50, x * 50 + B.seed, y * 40) * 0.05;
  out.x = x; out.y = y; out.z = z; return top;
}
// how far the scoring lowers (the opened cut) or raises (the ear beside it) the crust at x, z
function scoreAt(cuts, x, z) {
  let dy = 0;
  for (const c of cuts) {
    const dx = x - c.x, dz = z - c.z, t = dx * c.dx + dz * c.dz, s = dx * -c.dz + dz * c.dx;
    if (Math.abs(t) > c.hl) continue;
    const along = 1 - (t / c.hl) ** 2, wc = c.w * Math.pow(along, 0.6) * 1.7;
    if (Math.abs(s) < wc) dy -= c.depth * (1 - (s / wc) ** 2) * Math.sqrt(along);
    else if (s > 0 && s < wc * 1.8) dy += c.depth * 0.3 * Math.sin((s - wc) / (wc * 0.8) * Math.PI) * along;
  }
  return dy;
}
const breadUV = (ux, uy, uz) => { const r = Math.min(1, Math.acos(Math.max(-1, Math.min(1, uy))) / BREAD_TH), ph = Math.atan2(uz, ux); return [0.5 + 0.5 * r * Math.cos(ph), 0.5 + 0.5 * r * Math.sin(ph)]; };
function breadBody(kind) {
  const B = BREAD[kind], g = new SphereG(1, B.ws, B.hs), p = g.attributes.position, uv = g.attributes.uv, o = new V3();
  for (let i = 0; i < p.count; i++) { const [u, v] = breadUV(p.getX(i), p.getY(i), p.getZ(i)); uv.setXY(i, u, v); }
  return organic(g, (v) => {
    const top = breadAt(kind, v.x, v.y, v.z, o);
    o.y += scoreAt(BREAD_CUTS[kind], o.x, o.z) * smooth(0.3, 0.6, o.y / top);
    v.copy(o);
  }, true);
}
const cut = (x, z, ang, hl, w, depth) => ({ x, z, dx: Math.cos(ang), dz: Math.sin(ang), hl, w, depth });
export const BREAD_CUTS = {
  loaf: [-0.066, -0.022, 0.022, 0.066].map(x => cut(x, 0, 1.15, 0.04, 0.0055, 0.008)),
  bun: [cut(0, 0, 0.35, 0.03, 0.005, 0.006)],
  stick: [-0.15, -0.09, -0.03, 0.03, 0.09, 0.15].map(x => cut(x, 0, 0.16, 0.042, 0.0068, 0.007)),
};
function croissantGeo() {
  const w = D.crescent.w, d = D.crescent.d, s = d * 0.5, c = w * 0.9, R = (c * c / 4 + s * s) / (2 * s), span = Math.asin(c / 2 / R);
  const pts = []; for (let i = 0; i <= 8; i++) { const a = -span + i / 8 * span * 2; pts.push(new V3(R * Math.sin(a), 0, R * Math.cos(a) - (R - s) - d * 0.22)); }
  const curve = new THREE.CatmullRomCurve3(pts), NSEG = 7, rmax = d * 0.3;
  const rad = (t) => { const env = Math.pow(Math.sin(Math.PI * clamp01(t * 1.02 - 0.01)), 0.7), bump = 0.5 - 0.5 * Math.cos(Math.PI * 2 * NSEG * t); return Math.max(0.0012, rmax * env * (0.8 + 0.2 * Math.pow(bump, 0.6))); };
  const g = tube(curve, 70, rad, { radial: 12, squash: 0.78, flatY: 0.45 });
  return g;
}

// ---- cuts of meat: a thick slab with rounded edges and a slightly domed face. Its uv holds, as one painting, the
// face of the cut seen from above (v 0.3..1) and its sides unrolled as a strip (v 0..0.27, u = angle / 2π), so the
// painter (cutMaps) knows for every texel whether it is on the face or the side, how far in from the edge it is and
// in which direction - and puts the fat cap, the marbling, the bone and the grain exactly where they belong.
const CUT_K = 1.3; // the view from above covers ±1.3 × the half sizes
const wav = (s, a1, a2, a3) => (a) => 1 + a1 * Math.sin(2 * a + s) + a2 * Math.sin(3 * a + 2 * s) + a3 * Math.sin(5 * a + 3 * s);
// angles: 0 = +x (right), π/2 = +z (the front, towards the customer), π = left, 3π/2 = the back
const CUTS = {
  ribeye: { rx: 0.074, rz: 0.056, h: 0.024, R: wav(1, 0.06, 0.045, 0.02), fat: [2.2, 4.3], cap: 0.0095, marb: 0.6, kernel: true, base: 0x721f2b, seed: 1 },
  wagyu: { rx: 0.068, rz: 0.052, h: 0.02, R: wav(4, 0.05, 0.04, 0.02), fat: [3.5, 5.4], cap: 0.0065, marb: 1.8, base: 0x902d39, seed: 2 },
  tbone: { rx: 0.08, rz: 0.06, h: 0.022, R: wav(7, 0.04, 0.03, 0.02), fat: [2.4, 4.4], cap: 0.0085, marb: 0.45, bone: true, base: 0x7a1020, seed: 3 },
  lamb: { rx: 0.03, rz: 0.025, h: 0.017, R: wav(2, 0.05, 0.03, 0.02), fat: [3.3, 6.1], cap: 0.0055, marb: 0.25, base: 0x92202e, fatCol: 0xf6f1e7, seed: 5 },
  chicken: { rx: 0.066, rz: 0.031, h: 0.02, R: (a) => (1 - 0.3 * Math.cos(a)) * (1 + 0.03 * Math.sin(3 * a + 1)), dome: 0.6, paint: 'chicken', seed: 6 },
  burger: { rx: 0.035, rz: 0.035, h: 0.013, R: wav(3, 0.015, 0.02, 0.012), dome: 0.1, bev: 0.004, paint: 'mince', seed: 8 },
};
// the crimped end seal of a bag: a flat strip of film (y 0..h, centred on x) cut in a zig-zag along its top edge.
// The fine pressed ridges are in its normal map: u runs in ridges (one per CRIMP metres), so the tile repeats.
const BAG_SEAL = 0.085, CRIMP = 0.0022;
function crimpSeal(w, h, tooth) { // tooth 0: a straight cut edge
  const n = tooth ? Math.max(3, Math.round(w / tooth * DETAIL)) : 4, pos = [], nor = [], uv = [], idx = []; // fewer, bigger teeth far away
  for (let i = 0; i <= 2 * n; i++) {
    const x = (i / (2 * n) - 0.5) * w, top = h - (i % 2 ? tooth * 0.75 : 0);
    pos.push(x, 0, 0, x, top, 0); nor.push(0, 0, 1, 0, 0, 1); uv.push(x / CRIMP, 0, x / CRIMP, top / h);
  }
  for (let i = 0; i < 2 * n; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); return g;
}
// ---- bags: each bag product comes in the kind of bag it has in real shops (all fit the shelf space of a 'bag')
//  pillow:  a film tube sealed at both ends with crimped zig-zag seals: crisps puffed up with air in shiny metallised
//           film; frozen fries and vegetables in frosty film, lumpy with what is inside, with a clear window
//  brick:   a filled block with a flat base that stands up: paper sacks of flour (the top folded down flat over the
//           front) and sugar (a flat glued top), rice in glossy film with round shoulders up to a crimped top
//  standup: a stand-up pouch: a round gusset base, the body thinning to a flat straight top seal
export const BAGS = {
  chips: { kind: 'pillow', w: 0.17, h: 0.25, d: 0.08, film: 'metal' },
  fries: { kind: 'pillow', w: 0.165, h: 0.25, d: 0.07, film: 'frost', lumps: 'fries', window: 'fries' },
  veggies: { kind: 'pillow', w: 0.155, h: 0.235, d: 0.066, film: 'frost', lumps: 'peas', window: 'veggies' },
  rice: { kind: 'brick', w: 0.14, h: 0.215, d: 0.066, film: 'gloss', top: 'crimp', window: 'rice' },
  flour: { kind: 'brick', w: 0.135, h: 0.235, d: 0.075, film: 'paper', top: 'fold', field: 0x9a6a36 },
  sugar: { kind: 'brick', w: 0.12, h: 0.175, d: 0.072, film: 'paper', top: 'flat', field: 0x2f6fc0 },
  dumplings: { kind: 'standup', w: 0.16, h: 0.235, d: 0.075, film: 'gloss', window: 'dumplings' },
};
const BRICK_SEAL = 0.02, POUCH_SEAL = 0.024, FOLD = 0.032; // crimped top of a film brick; flat top seal of a pouch; the folded-down top of a paper sack
// the printed front of a bag (the label art covers it): its size in metres
export function bagFace(p) {
  const B = BAGS[p.id];
  if (!B) { const d = D[p.shape] || D.box; return { w: d.w, h: p.shape === 'bag' ? d.h * (1 - 2 * BAG_SEAL) : d.h }; }
  if (B.kind === 'pillow') return { w: B.w, h: B.h * (1 - 2 * BAG_SEAL) };
  if (B.kind === 'standup') return { w: B.w, h: B.h - POUCH_SEAL };
  return { w: B.w, h: B.h - (B.top === 'crimp' ? BRICK_SEAL : 0) };
}
// what fills a frozen bag pushes the film out in little lumps: round peas, long fries (only up close)
const lumpAt = (kind, x, y) => kind === 'fries'
  ? Math.max(0, Math.sin(x * 260 + Math.sin(y * 21) * 4 + y * 70)) * (0.55 + 0.45 * Math.sin(y * 95 + x * 30))
  : Math.max(0, Math.sin(x * 330 + Math.sin(y * 170) * 1.6)) * Math.max(0, Math.sin(y * 330 + Math.sin(x * 150) * 1.6)) * 1.6;
function pillowBag(B) {
  const bw = B.w, bh = B.h, bd = B.d, sealH = BAG_SEAL * bh, bodyH = bh - 2 * sealH + 0.012, lumps = B.lumps && DETAIL === 1;
  const bag = new BoxG(bw, bodyH, bd, lumps ? 13 : 8, lumps ? 17 : 10, 2), pos = bag.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const X = pos.getX(i), Y = pos.getY(i), x = X / (bw / 2), y = Y / (bodyH / 2);
    // crisps are blown up with air: rounder all over; food packed in film is flatter, with a fuller middle
    const fill = B.film === 'metal' ? (0.22 + 0.78 * Math.sqrt(Math.max(0, 1 - x * x))) * (1 - Math.pow(Math.abs(y), 2.4)) : (0.12 + 0.88 * (1 - x * x)) * (1 - Math.pow(Math.abs(y), 3));
    let z = pos.getZ(i) * Math.max(0.02, fill);
    if (lumps) z += Math.sign(z) * lumpAt(B.lumps, X, Y) * 0.0035 * (1 - x * x) * (1 - y ** 4);
    pos.setZ(i, z); pos.setX(i, X * (1 - (B.film === 'metal' ? 0.08 : 0.05) * (1 - y * y))); // the filled middle pulls the folded sides in
  }
  bag.computeVertexNormals();
  const seal = crimpSeal(bw, sealH + 0.006, 0.0045);
  return model().add(bag, ['side', 'side', 'top', 'top', 'label', 'back'])
    .add(seal, 'seal', tf(0, bodyH / 2 - 0.006, 0)).add(seal, 'seal', tf(0, -bodyH / 2 + 0.006, 0, 0, 0, Math.PI));
}
function brickBag(B) {
  const { w, d } = B, paper = B.film === 'paper', sealH = B.top === 'crimp' ? BRICK_SEAL : 0, bodyH = B.h - sealH;
  // film: round shoulders pinched shut into the crimped seal over the top 14%
  const pinch = (ny) => B.top === 'crimp' ? Math.max(0.05, Math.sqrt(Math.max(0, 1 - (Math.max(0, ny - 0.86) / 0.14) ** 2))) : 1;
  const g = new BoxG(w, bodyH, d, 6, B.top === 'crimp' ? 18 : 12, 4), pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), z = pos.getZ(i); const y = pos.getY(i), nx = x / (w / 2), ny = y / bodyH + 0.5, nz = z / (d / 2);
    z *= 1 + (paper ? 0.05 : 0.09) * (1 - nx ** 4) * (1 - (2 * ny - 1) ** 4); // the contents push the big faces out a little
    if (paper) x -= Math.sign(x) * 0.007 * (1 - nz * nz) * smooth(0.8, 1, Math.abs(nx)) * smooth(0, 0.06, ny); // the side gusset folds in
    else x *= 1 - 0.035 * (1 - (2 * ny - 1) ** 2); // film pulls in at the waist
    pos.setXYZ(i, x, y, z * pinch(ny));
  }
  g.computeVertexNormals();
  const m = model().add(g, ['side', 'side', paper ? 'ptop' : 'top', paper ? 'ptop' : 'top', 'label', 'back']);
  if (B.top === 'crimp') m.add(crimpSeal(w * 0.97, sealH + 0.006, 0.004), 'seal', tf(0, bodyH / 2 - 0.006, 0));
  if (B.top === 'fold') { // the mouth of the sack folded down flat over the front: two layers of paper with a rounded fold
    // the flap carries the top of the front print (the print runs on over the fold), the fold itself is plain paper
    const fz = d / 2 + 0.0012, flap = softBox(w * 0.995, FOLD, 0.004, 0.0018), fu = flap.attributes.uv, k = FOLD / bodyH;
    for (let i = 0; i < fu.count; i++) fu.setY(i, 1 - k + fu.getY(i) * k);
    m.add(flap, 'label', tf(0, bodyH / 2 - FOLD / 2 + 0.0015, fz - 0.0008));
    m.add(cyl(0.0024, 0.0024, w * 0.995, 8), 'ptop', tf(0, bodyH / 2 + 0.0004, fz - 0.002, 0, 0, Math.PI / 2));
  }
  return m;
}
function standupBag(B) {
  const { w, d } = B, bodyH = B.h - POUCH_SEAL + 0.004;
  const g = new BoxG(w, bodyH, d, 8, 14, 2), pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const nx = pos.getX(i) / (w / 2), ny = clamp01(pos.getY(i) / bodyH + 0.5);
    // widest just above the base (the gusset opens out into an oval foot), thinning to nothing at the top seal
    const prof = Math.pow(Math.max(0, 1 - ny ** 2.2), 0.8) * (1 - 0.22 * (1 - smooth(0, 0.08, ny)));
    pos.setZ(i, pos.getZ(i) * Math.max(0.02, prof * (1 - 0.8 * nx ** 6)));
    pos.setX(i, pos.getX(i) * (1 - 0.03 * smooth(0.12, 0.5, ny) * (1 - smooth(0.5, 0.9, ny)))); // a little waist
  }
  g.computeVertexNormals();
  return model().add(g, ['side', 'side', 'top', 'top', 'label', 'back'])
    .add(crimpSeal(w, POUCH_SEAL + 0.004, 0), 'seal', tf(0, bodyH / 2 - 0.004, 0));
}
const bagModel = (B) => B.kind === 'pillow' ? pillowBag(B) : B.kind === 'brick' ? brickBag(B) : standupBag(B);
// a soft window over an angle range [a0, a1] (a1 may pass 2π)
const winA = (a, [a0, a1], soft = 0.3) => Math.max(...[a, a + Math.PI * 2].map(t => smooth(a0 - soft, a0, t) * (1 - smooth(a1, a1 + soft, t))));
function cutSlab(C) {
  const { rx, rz, h, R } = C, n = sd(44, 12), bev = C.bev || Math.min(0.005, h * 0.3), lift = h * (C.dome ?? 0.12);
  const pos = [], uv = [], idx = [];
  const topUV = (x, z) => [0.5 + x / (2 * rx * CUT_K), 0.3 + 0.7 * (0.5 + z / (2 * rz * CUT_K))];
  // a ring of the outline at height y, pulled in by `inset` metres and scaled by `scale` (inner rings of the face)
  const ring = (y, inset, scale, side) => {
    const ids = [];
    for (let i = 0; i <= n; i++) {
      const a = (i % n) / n * Math.PI * 2, r = R(a), ex = rx * r * Math.cos(a), ez = rz * r * Math.sin(a), l = Math.hypot(ex, ez), k = scale * (1 - inset / l);
      const x = ex * k, z = ez * k, yy = scale < 1 ? y + lift * (1 - scale * scale) + wob(x * 90 + C.seed, 1, z * 90) * h * 0.05 : y;
      pos.push(x, yy, z); if (side) uv.push(i / n, 0.27 * clamp01(y / h)); else uv.push(...topUV(x, z));
      ids.push(pos.length / 3 - 1);
    }
    return ids;
  };
  const strip = (A, B) => { for (let i = 0; i < n; i++) idx.push(A[i], B[i], A[i + 1], A[i + 1], B[i], B[i + 1]); };
  const bot = ring(0, bev * 0.5, 1, false);
  const s0 = ring(0, bev * 0.5, 1, true), s1 = ring(h * 0.5, -0.0012, 1, true), s2 = ring(h - bev, 0, 1, true);
  const t0 = ring(h - bev, 0, 1, false), t1 = ring(h - bev * 0.3, bev * 0.45, 1, false), t2 = ring(h, bev, 1, false);
  const inner = [0.75, 0.5, 0.25].map(s => ring(h, bev, s, false));
  strip(s0, s1); strip(s1, s2); strip(t0, t1); strip(t1, t2); strip(t2, inner[0]); strip(inner[0], inner[1]); strip(inner[1], inner[2]);
  const ct = pos.length / 3; pos.push(0, h + lift, 0); uv.push(...topUV(0, 0));
  const cb = pos.length / 3; pos.push(0, 0, 0); uv.push(...topUV(0, 0));
  for (let i = 0; i < n; i++) { idx.push(ct, inner[2][i + 1], inner[2][i]); idx.push(cb, bot[i], bot[i + 1]); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return organic(g, () => {}, true); // smooth normals across the uv seams
}
// a rounded chunk (kebab meat, cheese crumbs): a box pushed half-way to a ball, uv kept per face
const chunkGeo = (sx, sy, sz, seed = 0) => organic(new BoxG(1, 1, 1, 2, 2, 2), v => {
  const n = v.clone().normalize().multiplyScalar(0.62); v.lerp(n, 0.45); v.multiplyScalar(1 + wob(v.x * 5 + seed, v.y * 5, v.z * 5) * 0.12); v.set(v.x * sx, v.y * sy, v.z * sz);
}, true);
// the wedge of a cheese wheel: rind on the top, the bottom and the round side; the two cut faces show the paste
// (uv of a cut face: u from the centre of the wheel (0) to the rind (1), v from the bottom to the top). Turned so
// that one cut face looks at the customer.
function cheeseWedge(r, h, th, paste = 'cheese', rind = 'rind') {
  const m = model();
  m.add(new CylG(r, r, h, 16, 1, true, -th / 2, th), rind, tf(0, h / 2, 0));
  m.add(new CircleG(r, 16, -th / 2 - Math.PI / 2, th).rotateX(-Math.PI / 2), rind, tf(0, h, 0));
  m.add(new CircleG(r, 16, Math.PI / 2 - th / 2, th).rotateX(Math.PI / 2), rind);
  const quad = (a, b, c, d, us) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([us[0], 0, us[1], 0, us[2], 1, us[0], 0, us[2], 1, us[3], 1], 2)); g.computeVertexNormals(); return g; };
  const end = (t) => [r * Math.sin(t), r * Math.cos(t)];
  { const [ex, ez] = end(-th / 2); m.add(quad([0, 0, 0], [ex, 0, ez], [ex, h, ez], [0, h, 0], [0, 1, 1, 0]), paste); }
  { const [ex, ez] = end(th / 2); m.add(quad([ex, 0, ez], [0, 0, 0], [0, h, 0], [ex, h, ez], [1, 0, 0, 1]), paste); }
  return m;
}
// turn a finished model about y and centre it over the origin
function turnCentre(g, ry) { g.rotateY(ry); g.computeBoundingBox(); const b = g.boundingBox; g.translate(-(b.min.x + b.max.x) / 2, 0, -(b.min.z + b.max.z) / 2); g.computeBoundingSphere(); return g; }

// ---------------------------------------------------------------- shapes
const D_ = (k) => D[k];
export const SHAPE_MATS = {}; // shape -> material role of each group
const ID_GEO = {}, ID_MATS = {}; // per product overrides
function build(IG = ID_GEO, IM = ID_MATS, SM = SHAPE_MATS) {
  const G = {};
  const put = (key, m, to = G, mats = SM) => { const { geo, roles } = m.done(); to[key] = geo; mats[key] = roles; return geo; };
  const byId = (id, m) => put(id, m, IG, IM);

  // --- cartons and boxes: soft rounded edges
  put('box', model().add(softBox(D.box.w, D.box.h, D.box.d, 0.011), ['side', 'side', 'top', 'top', 'label', 'back']));
  put('flatbox', model().add(softBox(D.flatbox.w, D.flatbox.h, D.flatbox.d, 0.01), ['side', 'side', 'label', 'top', 'label', 'back']));
  // pillow bag: a filled film tube, pinched shut at both ends into crimped seals with a zig-zag cut edge;
  // the picture on the front, the nutrition panel on the back. Each bag product has its own bag (BAGS).
  put('bag', pillowBag({ ...D.bag }));
  for (const [id, B] of Object.entries(BAGS)) byId(id, bagModel(B));
  // --- cans: label band between rolled metal rims
  const canParts = (m, r, h) => m.add(band(r, r, 0.011, h - 0.013, 16, 2), 'label')
    .add(lathe([[0.0005, 0.003], [r * 0.8, 0], [r * 0.97, 0.003], [r, 0.011]], 16), 'metal')
    .add(lathe([[r, h - 0.013], [r * 0.9, h - 0.006], [r * 0.94, h - 0.0012], [r * 0.9, h], [r * 0.85, h - 0.004], [0.0005, h - 0.004]], 16), 'metal');
  {
    const r = D.can.w / 2, h = D.can.h;
    put('can', canParts(model(), r, h));
    const pull = canParts(model(), r, h)
      .add(new TorusG(0.008, 0.0016, 4, 10), 'metal', tf(0, h - 0.0028, r * 0.35, Math.PI / 2, 0, 0, 1, 1, 0.6))
      .add(new BoxG(0.008, 0.0012, 0.012), 'metal', tf(0, h - 0.003, r * 0.15));
    byId('energy', pull); IG.catfood=IG.energy; IM.catfood=IM.energy;
    // coffee: a tin with a snap-on plastic lid
    byId('coffee', model().add(band(r, r, 0.006, h - 0.016, 16, 2), 'label')
      .add(lathe([[0.0005, 0.002], [r * 0.85, 0], [r, 0.006]], 16), 'metal')
      .add(lathe([[r * 1.03, h - 0.018], [r * 1.04, h - 0.004], [r * 0.98, h], [0.0005, h]], 16), 'cap'));
  }
  // --- bottles: glossy body, a label band, a screw cap
  {
    const r = D.bottle.w / 2, h = D.bottle.h;
    const body = [[0.0005, 0.004], [r * 0.72, 0], [r * 0.95, 0.006], [r, 0.022], [r, h * 0.56], [r * 0.94, h * 0.64], [r * 0.64, h * 0.735], [r * 0.4, h * 0.8], [r * 0.35, h * 0.85], [r * 0.37, h * 0.865], [r * 0.35, h * 0.885]];
    put('bottle', model().add(lathe(body, 14), 'glass')
      .add(band(r * 1.012, r * 1.012, h * 0.16, h * 0.53, 14, 2), 'label')
      .add(lathe([[r * 0.38, h * 0.88], [r * 0.41, h * 0.885], [r * 0.41, h * 0.98], [r * 0.35, h], [0.0005, h]], 14), 'cap'));
    // wine: tall shoulders, long neck, foil capsule
    const wine = [[0.0005, 0.012], [r * 0.6, 0.004], [r * 0.92, 0.002], [r, 0.014], [r, h * 0.6], [r * 0.9, h * 0.68], [r * 0.5, h * 0.74], [r * 0.34, h * 0.78], [r * 0.32, h * 0.95]];
    byId('wine', model().add(lathe(wine, 14), 'glass')
      .add(band(r * 1.012, r * 1.012, h * 0.2, h * 0.5, 14, 2), 'label')
      .add(lathe([[r * 0.34, h * 0.8], [r * 0.345, h * 0.995], [r * 0.3, h], [0.0005, h]], 12), 'cap'));
    // kombucha: a short brown glass bottle with a crown cap
    const kb = [[0.0005, 0.004], [r * 0.8, 0], [r, 0.012], [r, h * 0.5], [r * 0.92, h * 0.6], [r * 0.5, h * 0.72], [r * 0.33, h * 0.78], [r * 0.32, h * 0.9]];
    byId('kombucha', model().add(lathe(kb, 14), 'glass')
      .add(band(r * 1.012, r * 1.012, h * 0.12, h * 0.46, 14, 2), 'label')
      .add(lathe([[r * 0.36, h * 0.89], [r * 0.37, h * 0.93], [r * 0.3, h * 0.94], [0.0005, h * 0.94]], 12), 'metal'));
  }
  // --- jars: glass body, label band, a wide lid
  {
    const r = D.jar.w / 2, h = D.jar.h;
    put('jar', model().add(lathe([[0.0005, 0.003], [r * 0.8, 0], [r * 0.97, 0.004], [r, 0.014], [r, h * 0.72], [r * 0.95, h * 0.8], [r * 0.85, h * 0.84], [r * 0.85, h * 0.86]], 16), 'glass')
      .add(band(r * 1.012, r * 1.012, h * 0.14, h * 0.66, 16, 3), 'label')
      .add(lathe([[r * 0.87, h * 0.835], [r * 0.93, h * 0.84], [r * 0.94, h * 0.965], [r * 0.89, h], [0.0005, h]], 18), 'lid'));
  }
  // --- milk / juice carton: rounded box, gable top with a sealed fin, a screw cap on the front slope
  {
    const w = D.carton.w, h = D.carton.h, bh = h * 0.8, gh = h * 0.15;
    const gable = new THREE.ExtrudeGeometry(new THREE.Shape([new V2(-w / 2, 0), new V2(w / 2, 0), new V2(0, gh)]), { depth: w * 0.98, bevelEnabled: false });
    gable.translate(0, 0, -w * 0.49); gable.rotateY(Math.PI / 2); gable.translate(0, bh - 0.001, 0);
    const ang = Math.atan2(gh, w / 2);
    put('carton', model().add(softBox(w, bh, w, 0.006).translate(0, bh / 2, 0), ['label', 'label', 'top', 'top', 'label', 'label'])
      .add(gable, 'top')
      .add(softBox(w * 0.98, gh * 0.4, 0.007, 0.002), 'top', tf(0, bh + gh + gh * 0.12, 0))
      .add(lathe([[0.0125, 0], [0.013, 0.003], [0.013, 0.011], [0.011, 0.014], [0.0005, 0.014]], 12), 'cap', tf(0, bh + gh * 0.48, w * 0.24, ang)));
  }
  // --- tub (yogurt, ice cream, deli salads): tapered cup with a rolled rim and a lid
  {
    const r = D.tub.w / 2, h = D.tub.h;
    put('tub', model().add(band(r * 0.98, r * 0.82, 0.003, h * 0.88, 18, 4), 'label')
      .add(disc(r * 0.82, 0.003, 16, false), 'top')
      .add(new TorusG(r * 0.985, 0.0035, 6, 22).rotateX(Math.PI / 2), 'top', tf(0, h * 0.885, 0))
      .add(lathe([[r * 1.0, h * 0.88], [r * 0.99, h * 0.94], [r * 0.7, h * 0.985], [0.0005, h]], 18), 'foil'));
  }
  // --- household
  {
    // toilet roll pack: plastic-wrapped block with soft bulging sides; the top shows the roll ends
    const pk = new BoxG(D.pack.w, D.pack.h, D.pack.d, 4, 4, 3), pp = pk.attributes.position;
    for (let i = 0; i < pp.count; i++) {
      const x = pp.getX(i) / (D.pack.w / 2), y = pp.getY(i) / (D.pack.h / 2), z = pp.getZ(i) / (D.pack.d / 2);
      const soft = 1 - 0.07 * Math.pow(Math.max(Math.abs(x), Math.abs(z)), 6) * (Math.abs(y) > 0.9 ? 1 : 0.35);
      pp.setX(i, pp.getX(i) * soft); pp.setZ(i, pp.getZ(i) * soft);
    }
    pk.computeVertexNormals();
    put('pack', model().add(pk, ['label', 'label', 'rolls', 'top', 'label', 'label']));
    // handled jug: rounded body (label on the front), sloped shoulder, cap, a hollow handle on the back corner
    const gw = D.jug.w, gh = D.jug.h, gd = D.jug.d;
    put('jug', model().add(softBox(gw, gh * 0.74, gd, 0.02), ['side', 'side', 'side', 'side', 'label', 'label'], tf(0, gh * 0.37, 0))
      .add(cyl(gw * 0.17, gw * 0.46, gh * 0.12, 14).scale(1, 1, gd / gw), 'side', tf(-gw * 0.16, gh * 0.79, 0))
      .add(lathe([[gw * 0.16, 0], [gw * 0.17, 0.004], [gw * 0.17, gh * 0.075], [gw * 0.15, gh * 0.085], [0.0005, gh * 0.085]], 14), 'cap', tf(-gw * 0.16, gh * 0.845, 0))
      .add(new TorusG(gh * 0.13, 0.011, 6, 10, Math.PI), 'side', tf(gw * 0.3, gh * 0.66, 0, 0, 0, -Math.PI / 2)));
    // squeeze bottle: flat oval body with a flip-top cap
    const sw = D.squeeze.w, sh = D.squeeze.h, k = D.squeeze.d / sw;
    put('squeeze', model().add(band(sw / 2, sw / 2 * 0.94, 0.006, sh * 0.8, 16, 2).scale(1, 1, k), 'label')
      .add(lathe([[0.0005, 0.001], [sw * 0.42, 0], [sw * 0.47, 0.006]], 16).scale(1, 1, k), 'side')
      .add(lathe([[sw / 2, sh * 0.8], [sw * 0.44, sh * 0.86], [sw * 0.3, sh * 0.88]], 16).scale(1, 1, k), 'side')
      .add(lathe([[sw * 0.3, sh * 0.875], [sw * 0.31, sh * 0.97], [sw * 0.27, sh], [0.0005, sh]], 14).scale(1, 1, 0.85), 'cap')
      .add(new BoxG(sw * 0.2, 0.004, 0.008), 'cap', tf(0, sh * 0.99, sw * 0.27)));
    // big gusseted bag of washing powder: like the pillow bag, wider and with a flat base
    const pb = new BoxG(D.pouch.w, D.pouch.h, D.pouch.d, 6, 8, 2), ppb = pb.attributes.position;
    for (let i = 0; i < ppb.count; i++) {
      const x = ppb.getX(i) / (D.pouch.w / 2), y = ppb.getY(i) / (D.pouch.h / 2), z = ppb.getZ(i);
      const bulge = (1 - x * x * 0.6) * (y > 0.6 ? 1 - (y - 0.6) * 1.6 : 1);
      ppb.setZ(i, z * (0.45 + 0.55 * bulge));
    }
    pb.computeVertexNormals();
    put('pouch', model().add(pb, ['side', 'side', 'top', 'top', 'label', 'back']));
  }

  // --- produce
  {
    const R = D.sphere.w / 2, H = D.sphere.h;
    const apple = DETAIL===1?sculpt('Orchard').scale(R,H,R):new SphereG(R,9,6).translate(0,H*.5,0);
    const leaf = () => DETAIL===1?sculpt("Leaf"):ellG(0.015, 0.0022, 0.0075, 8, 4).translate(0.013, 0, 0);
    put('sphere', model().add(apple, 'apple').add(cyl(0.0022, 0.0028, 0.018, 5), 'stem', tf(0.002, H * 0.93, 0, 0, 0, -0.25)).add(leaf(), 'leaf', tf(0.003, H * 0.97, 0, 0.3, 0.5, 0.35)));
    IG.apples=G.sphere; IM.apples=SM.sphere;
    // orange: dimpled peel, a small star where the stem was
    byId('oranges', model().add(DETAIL===1?sculpt('Valencia').scale(R,R,R):new SphereG(R,9,6), 'peel', tf(0, R * 0.94, 0))
      .add(cyl(0.006, 0.0065, 0.003, 5), 'leaf', tf(0, R * 1.88, 0)).add(cyl(0.0015, 0.0015, 0.005, 4), 'stem', tf(0, R * 1.9, 0)));
    // vine tomato: lobed, flattened, a green star of sepals with a stalk
    {
      const t = DETAIL===1?sculpt('Vine').scale(R,R,R):new SphereG(R,9,6).scale(1,.8,1);
      const m = model().add(t, 'plain', tf(0, R * 0.8, 0));
      for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; m.add(ellG(0.014, 0.0018, 0.004, 6, 3).translate(0.012, 0, 0), 'leaf', tf(0, R * 1.5, 0, 0, a, -0.25)); }
      m.add(cyl(0.002, 0.0025, 0.014, 5), 'leaf', tf(0, R * 1.62, 0, 0, 0, 0.3));
      byId('tomatoes', m);
    }
    for (const id of ['pepperRed','pepperGold','pepperGreen']) {
      const bell=DETAIL===1 ? sculpt('Bell').scale(R,R*.95,R) : new SphereG(R*.9,9,6).translate(0,R,0);
      const m=model().add(bell,'pepper');
      m.add(DETAIL===1?sculpt('Stem'):cyl(.003,.006,.014,7),'leaf',tf(.002,(DETAIL===1?1.77:1.92)*R,0,0,0,-.34));
      m.add(ellG(.011,.004,.011,8,5),'leaf',tf(0,1.8*R,0));
      byId(id,m);
    }
    // lettuce: a pale heart wrapped in ruffled darker leaves
    {
      const m = model().add(organic(new SphereG(R * 0.82, 14, 10), v => { v.y *= 0.95; const k = 1 + wob(v.x * 200, v.y * 200, v.z * 200) * 0.06; v.multiplyScalar(k); }), 'plain', tf(0, R * 0.86, 0));
      for (let i = 0; i < 7; i++) {
        const a = i / 7 * Math.PI * 2 + (i % 2) * 0.3, lf = organic(new SphereG(1, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62), v => { const k = 1 + Math.sin(Math.atan2(v.z, v.x) * 9) * 0.06 * (1 - v.y); v.x *= k; v.z *= k; });
        const M = new THREE.Matrix4().makeTranslation(Math.cos(a) * R * 0.22, R * 0.78, Math.sin(a) * R * 0.22)
          .multiply(new THREE.Matrix4().makeRotationY(-a)).multiply(new THREE.Matrix4().makeRotationZ(0.4 - Math.PI / 2)).multiply(new THREE.Matrix4().makeScale(R * 0.78, R * 0.42, R * 0.64));
        m.add(lf, 'leaf', M);
      }
      byId('lettuce', m);
    }
    // potato: lumpy, a few eyes
    {
      const m = model().add(organic(new SphereG(1, 16, 10), v => { v.set(v.x * R * 1.2, v.y * R * 0.72, v.z * R * 0.92); const k = 1 + wob(v.x * 90 + 3, v.y * 90, v.z * 90) * 0.12; v.multiplyScalar(k); }, true), 'potato', tf(0, R * 0.7, 0));
      for (const [x, y, z] of [[0.025, 0.012, 0.03], [-0.03, 0.02, 0.022], [0.01, 0.055, 0.012]]) m.add(ellG(0.0035, 0.002, 0.0035, 6, 4), 'stem', tf(x, y, z));
      byId('potatoes', m);
    }
    // avocado: pear-shaped, pebbly dark skin, a stub of stalk
    byId('avocados', model().add(organic(lathe([[0.0005, 0], [R * 0.6, H * 0.03], [R * 0.86, H * 0.18], [R * 0.86, H * 0.42], [R * 0.66, H * 0.72], [R * 0.42, H * 0.97], [R * 0.25, H * 1.1], [0.0005, H * 1.14]], 16), v => { v.x *= 0.95; }, true), 'avocado')
      .add(cyl(0.0035, 0.004, 0.008, 6), 'stem', tf(0, H * 1.15, 0)));
    // bananas: a bunch of three curved, five-sided fruit joined at the crown
    {
      const L = D.long.w, m = model();
      for (let i = 0; i < 3; i++) {
        const z = (i - 1) * 0.019, y = 0.019 + (i === 1 ? 0.006 : 0);
        const c = curve3([[-L * 0.5, y + 0.018, z * 0.5], [-L * 0.2, y + 0.002, z], [L * 0.15, y, z * 1.1], [L * 0.46, y + 0.024, z * 1.3]]);
        m.add(tube(c, 24, t => 0.0115 * Math.pow(Math.sin(Math.PI * clamp01(t * 0.94 + 0.04)), 0.55) + 0.001, { radial: 5 }), 'plain');
        m.add(cyl(0.0025, 0.003, 0.008, 5), 'stem', tf(L * 0.47, y + 0.026, z * 1.3, 0, 0, -0.9));
      }
      m.add(cyl(0.004, 0.006, 0.026, 6), 'stem', tf(-L * 0.52, 0.04, 0, 0, 0, 1.1));
      byId('bananas', m);
    }
    // carrots: tapering, slightly bent, with a tuft of leaves
    {
      const L = D.long.w, m = model();
      const c = curve3([[-L * 0.46, 0.022, 0], [-L * 0.1, 0.021, 0.004], [L * 0.25, 0.017, -0.003], [L * 0.5, 0.012, 0.002]]);
      m.add(organic(tube(c, 22, t => Math.max(0.0012, 0.019 * Math.pow(1 - t, 0.75) * (t < 0.04 ? Math.sqrt(t / 0.04) : 1)) * (1 + 0.04 * Math.sin(t * 60)), { radial: 10 }), () => {}), 'plain');
      for (let i = 0; i < 4; i++) { const a = (i - 1.5) * 0.35; m.add(tube(curve3([[0, 0, 0], [-0.03, 0.012, a * 0.02], [-0.06, 0.016 + i * 0.003, a * 0.05]]), 6, t => 0.0025 * (1 - t) + 0.0006, { radial: 5 }), 'leaf', tf(-L * 0.46, 0.022, 0)); }
      byId('carrots', m);
    }
    // strawberries: a green punnet heaped with berries
    {
      const r = D.tub.w / 2, h = D.tub.h, m = model();
      m.add(cyl(r * 0.98, r * 0.82, h * 0.55, 4, true).rotateY(Math.PI / 4).scale(1.1, 1, 0.9), 'punnet', tf(0, h * 0.275, 0));
      m.add(new PlaneG(r * 1.2, r * 1.0).rotateX(-Math.PI / 2), 'punnet', tf(0, 0.002, 0));
      const berry = organic(new SphereG(0.013, 10, 8), v => { if (v.y < 0) { const k = 1 + v.y / 0.013 * 0.55; v.x *= k; v.z *= k; v.y *= 1.35; } });
      const spots = [[-0.024, 0.04, -0.012], [0.004, 0.044, -0.016], [0.028, 0.04, -0.008], [-0.018, 0.045, 0.014], [0.012, 0.047, 0.012], [0.032, 0.041, 0.018], [-0.006, 0.058, 0.0], [0.02, 0.057, -0.002]];
      spots.forEach(([x, y, z], i) => { const Mb = tf(x, y, z, 0.5 + (i % 3) * 0.25, i * 1.3, 0.3); m.add(berry, 'plain', Mb); m.add(cyl(0.0085, 0.0085, 0.0015, 6), 'leaf', Mb.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.0128, 0))); });
      byId('strawberry', m);
    }
  }

  // --- meat on foam trays, under a clear film, with a printed sticker
  {
    const w = D.slab.w, d = D.slab.d, sticker = () => new PlaneG(0.06, 0.045).rotateX(-Math.PI / 2);
    const trayParts = (m, role) => m.add(softBox(w, 0.012, d, 0.005), role, tf(0, 0.006, 0))
      .add(softBox(w, 0.006, 0.006, 0.0025), role, tf(0, 0.014, d / 2 - 0.003)).add(softBox(w, 0.006, 0.006, 0.0025), role, tf(0, 0.014, -d / 2 + 0.003))
      .add(softBox(0.006, 0.006, d, 0.0025), role, tf(w / 2 - 0.003, 0.014, 0)).add(softBox(0.006, 0.006, d, 0.0025), role, tf(-w / 2 + 0.003, 0.014, 0));
    const tray = (m, dark = false) => trayParts(m, dark ? 'trayDark' : 'tray');
    // the cling film: flat over the food, falling steeply to the rim of the tray
    const film = (m, top) => {
      const g = new PlaneG(w * 0.99, d * 0.99, 10, 8).rotateX(-Math.PI / 2), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const fx = Math.abs(p.getX(i)) / (w / 2), fz = Math.abs(p.getZ(i)) / (d / 2); p.setY(i, 0.017 + (top - 0.017) * (1 - fx ** 8) * (1 - fz ** 8)); }
      g.computeVertexNormals(); return m.add(g, 'film').add(sticker(), 'label', tf(w * 0.3, top + 0.0012, d * 0.27, 0, -0.2, 0));
    };
    const BASE_Y = 0.012;
    // steaks: one thick cut, the fat cap on one side (and on the T-bone, the bone)
    for (const id of ['ribeye', 'wagyu', 'tbone']) {
      const C = CUTS[id], m = tray(model(), id === 'wagyu');
      m.add(cutSlab(C), 'steak', tf(0, BASE_Y, 0));
      byId(id, film(m, BASE_Y + C.h * 1.15 + 0.004));
    }
    // lamb chops: three small cuts, each with its fat rim and a cleaned rib bone
    {
      const C = CUTS.lamb, m = tray(model()), chop = cutSlab(C);
      for (let i = 0; i < 3; i++) {
        const x = (i - 1) * 0.062, ry = 0.18 * (i - 1);
        m.add(chop, 'steak', tf(x, BASE_Y, -0.022, 0, ry, 0));
        m.add(cyl(0.0042, 0.0052, 0.06, 7).rotateX(Math.PI / 2).translate(0, 0, 0.052), 'bone', tf(x, BASE_Y + C.h * 0.5, -0.022, 0, ry, 0));
      }
      byId('lamb', film(m, BASE_Y + C.h * 1.15 + 0.004));
    }
    // chicken breast: two plump fillets
    {
      const C = CUTS.chicken, m = tray(model()), f = DETAIL===1?sculpt('Fillet'):cutSlab(C);
      if(DETAIL===1){
        const p=f.attributes.position,uv=f.attributes.uv;
        for(let i=0;i<p.count;i++)uv.setXY(i,.5+p.getX(i)/(2*C.rx*CUT_K),.65+.7*p.getZ(i)/(2*C.rz*CUT_K));
      }
      m.add(f, 'chick', tf(0.004, BASE_Y, -0.032, 0, 0.12, 0)).add(f, 'chick', tf(-0.002, BASE_Y, 0.032, 0, Math.PI + 0.1, 0));
      byId('chicken', film(m, BASE_Y + C.h * 1.6 + 0.004));
    }
    // burgers: four patties, each on a square of waxed paper
    {
      const C = CUTS.burger, m = tray(model()), patty = cutSlab(C), paper = new PlaneG(0.08, 0.068).rotateX(-Math.PI / 2);
      for (let i = 0; i < 4; i++) {
        const x = (i % 2 - 0.5) * 0.086, z = (Math.floor(i / 2) - 0.5) * 0.07;
        m.add(paper, 'paper', tf(x, BASE_Y + 0.0006, z, 0, (i - 1.5) * 0.05, 0)).add(patty, 'mince', tf(x, BASE_Y + 0.001, z, 0, i * 1.3, 0));
      }
      byId('burgers', film(m, BASE_Y + C.h * 1.1 + 0.004));
    }
    // ground beef: a soft mound of mince
    {
      const m = tray(model());
      m.add(planarUV(organic(new SphereG(1, 22, 9, 0, Math.PI * 2, 0, Math.PI / 2), v => { v.set(v.x * w * 0.42, v.y * 0.026, v.z * d * 0.38); const k = 1 + wob(v.x * 150, v.y * 300, v.z * 150) * 0.06; v.x *= k; v.z *= k; v.y *= 1 + wob(v.z * 220, v.x * 220, 1) * 0.2; }), w * 0.9, d * 0.82), 'mince', tf(0, BASE_Y, 0));
      byId('groundbeef', film(m, BASE_Y + 0.03));
    }
    // kebabs: six hand-shaped logs of spiced mince with parsley, on a dark tray
    {
      const m = tray(model(), true), L = 0.084, r = 0.0105;
      const log = tube(curve3([[-L / 2, 0, 0], [0, 0.0008, 0.001], [L / 2, 0, 0]]), 18, t => r * Math.pow(Math.sin(Math.PI * clamp01(t)), 0.32) * (1 + 0.07 * Math.sin(t * Math.PI * 9)) + 0.0006, { radial: 10, flatY: 0.6 });
      for (let i = 0; i < 6; i++) m.add(log, 'mince', tf((i % 2 - 0.5) * 0.094, BASE_Y + r * 0.62, (Math.floor(i / 2) - 1) * 0.044, 0, (i % 3 - 1) * 0.06, 0));
      byId('kebabs', film(m, BASE_Y + r * 1.7 + 0.004));
    }
    // chicken skewers: marinated chunks with red and green pepper and onion on wooden sticks
    {
      const m = tray(model()), stick = cyl(0.0016, 0.0016, 0.19, 5).rotateZ(Math.PI / 2), tip = cyl(0.0001, 0.0016, 0.012, 5).rotateZ(-Math.PI / 2);
      const chunks = [chunkGeo(0.021, 0.019, 0.02, 1), chunkGeo(0.02, 0.02, 0.021, 2)];
      const pep = organic(new BoxG(0.02, 0.018, 0.0035, 3, 1, 1), v => { v.z -= v.x * v.x * 10; }, true);
      const onion = organic(new BoxG(0.018, 0.017, 0.006, 3, 1, 1), v => { v.z -= v.x * v.x * 9; }, true);
      for (let s = 0; s < 4; s++) {
        const z = (s - 1.5) * 0.034, y = BASE_Y + 0.011;
        m.add(stick, 'wood', tf(0, y, z)).add(tip, 'wood', tf(0.101, y, z));
        ['c', 'r', 'c', 'o', 'c', 'g', 'c'].forEach((k, i) => {
          const x = -0.066 + i * 0.022, rot = tf(x, y, z, (i * 1.7 + s) % 3 * 0.3, Math.PI / 2, (i + s) % 2 * 0.2);
          if (k === 'c') m.add(chunks[(i + s) % 2], 'chunk', rot); else m.add(k === 'o' ? onion : pep, k === 'r' ? 'pepperR' : k === 'g' ? 'pepperG' : 'onion', rot);
        });
      }
      byId('skewers', film(m, BASE_Y + 0.026));
    }
    // a generic cut for any other meat on a tray
    put('slab', tray(model()).add(cutSlab(CUTS.ribeye), 'plain', tf(0, BASE_Y, 0)).add(sticker(), 'label', tf(w * 0.3, 0.04, d * 0.27, 0, -0.2, 0)));
    // BBQ ribs: a glazed rack with bone ends showing on one side
    {
      const m = tray(model(), true);
      m.add(planarUV(organic(softBox(w * 0.82, 0.024, d * 0.6, 0.01), v => { v.y += Math.max(0, v.y) * Math.cos(v.x * 95) * 0.25; }), w * 0.82, d * 0.6), 'glaze', tf(0, 0.024, 0));
      for (let i = 0; i < 6; i++) m.add(cyl(0.0045, 0.0045, 0.016, 6), 'bone', tf(-w * 0.34 + i * w * 0.135, 0.022, d * 0.33, Math.PI / 2, 0, 0));
      m.add(sticker(), 'label', tf(w * 0.3, 0.039, -d * 0.24, 0, 0.2, 0));
      byId('ribs', m);
    }
    // sausages: three plump links on a tray
    {
      const m = tray(model());
      for (let i = 0; i < 3; i++) {
        const z = (i - 1) * 0.028;
        m.add(tube(curve3([[-0.085, 0.022, z], [0, 0.023, z + 0.006], [0.085, 0.022, z]]), 18, t => 0.012 * Math.pow(Math.sin(Math.PI * clamp01(t)), 0.25) + 0.0008, { radial: 10 }), 'sausage');
      }
      m.add(sticker(), 'label', tf(D.long.w * 0.3, 0.037, 0.03, 0, -0.2, 0));
      byId('sausages', m);
    }
  }
  // --- deli
  {
    // sliced ham: fanned slices on a tray
    const w = D.slab.w, d = D.slab.d, m = model();
    m.add(softBox(w, 0.01, d, 0.004), 'tray', tf(0, 0.005, 0));
    for (let i = 0; i < 4; i++) m.add(organic(cyl(0.052, 0.052, 0.004, 20), v => { const a = Math.atan2(v.z, v.x); const k = 1 + 0.05 * Math.sin(a * 3 + i); v.x *= k * 1.15; v.z *= k; }), 'plain', tf(-0.04 + i * 0.026, 0.013 + i * 0.004, 0, 0, 0, -0.08));
    m.add(new PlaneG(0.06, 0.045).rotateX(-Math.PI / 2), 'label', tf(w * 0.3, 0.032, d * 0.28, 0, -0.2, 0));
    byId('ham', m);
    // salami: a dusty log with a cut face and string ties
    const sm = model(), L = D.long.w;
    sm.add(tube(curve3([[-L * 0.46, 0.022, 0], [0, 0.022, 0.002], [L * 0.44, 0.022, 0]]), 16, t => 0.021 * (t < 0.12 ? Math.sqrt(t / 0.12) * 0.7 + 0.3 : 1), { radial: 14 }), 'plain');
    sm.add(new CircleG(0.021, 16).rotateY(Math.PI / 2), 'cut', tf(L * 0.44, 0.022, 0));
    for (const x of [-0.04, 0.0, 0.04]) sm.add(new TorusG(0.0214, 0.0012, 4, 16), 'string', tf(x, 0.022, 0, 0, Math.PI / 2, 0));
    byId('salami', sm);
    // cheeses: a gouda wedge in red wax, a blue cheese wedge with its natural rind, a block of orange cheddar and
    // a ball of fresh mozzarella in a clear bag of brine
    {
      const gouda = put('wedge', cheeseWedge(D.wedge.w * 0.95, D.wedge.h, Math.PI / 3.2)); turnCentre(gouda, Math.PI / 2 + Math.PI / 6.4 - 0.25);
      byId('bluecheese', cheeseWedge(D.wedge.w * 0.85, D.wedge.h * 0.78, Math.PI / 3.6)); turnCentre(IG.bluecheese, Math.PI / 2 + Math.PI / 7.2 - 0.25);
      const cb = model(), bw = 0.12, bh = 0.062, bd = 0.08;
      cb.add(organic(softBox(bw, bh, bd, 0.004), v => { v.y += wob(v.x * 70, 2, v.z * 70) * 0.0008; }, true), 'cheese', tf(0, bh / 2, 0));
      cb.add(new PlaneG(0.05, 0.034).rotateX(-Math.PI / 2), 'label', tf(bw * 0.18, bh + 0.0008, bd * 0.12, 0, -0.15, 0));
      byId('cheddar', cb);
      const R = D.sphere.w / 2, mz = model();
      mz.add(organic(new SphereG(1, 18, 12), v => { v.set(v.x * R * 0.74, v.y * R * 0.66, v.z * R * 0.7); if (v.y > R * 0.52) { v.x *= 0.82; v.z *= 0.82; } }, true), 'mozz', tf(0, R * 0.72, 0));
      mz.add(organic(new SphereG(1, 16, 10), v => { v.set(v.x * R * 0.95, (v.y > 0 ? v.y * 1.05 : v.y * 0.85) * R * 0.88, v.z * R * 0.86); }), 'film', tf(0, R * 0.78, 0));
      mz.add(softBox(R * 1.3, 0.014, 0.002, 0.001), 'film', tf(0, R * 1.66, 0));
      mz.add(new PlaneG(R * 1.1, R * 0.62), 'label', tf(0, R * 0.8, R * 0.86 + 0.0015));
      byId('mozzarella', mz);
    }
    // rotisserie chicken: golden body, drumsticks with bone ends, wings
    {
      const R = D.sphere.w / 2, cm = model();
      cm.add(organic(new SphereG(1, 16, 10), v => { v.set(v.x * R * 1.15, v.y * R * 0.72, v.z * R * 0.95); if (v.y < -R * 0.4) v.y = -R * 0.4; }), 'plain', tf(0, R * 0.72, 0));
      for (const s of [-1, 1]) {
        cm.add(ellG(R * 0.42, R * 0.3, R * 0.3, 10, 7), 'plain', tf(R * 0.75, R * 0.62, s * R * 0.55, 0, s * 0.4, 0.4));
        cm.add(cyl(R * 0.07, R * 0.06, R * 0.3, 5), 'bone', tf(R * 1.15, R * 0.82, s * R * 0.62, 0, 0, -0.9));
        cm.add(ellG(R * 0.35, R * 0.16, R * 0.22, 8, 6), 'plain', tf(-R * 0.4, R * 0.75, s * R * 0.85, 0, 0, 0.2));
      }
      byId('roastchicken', cm);
    }
    // sushi platter: black tray, maki rolls and nigiri
    {
      const w = D.flatbox.w, d = D.flatbox.d, m = model();
      m.add(softBox(w, 0.014, d, 0.006), 'trayDark', tf(0, 0.007, 0));
      for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) {
        const x = -w * 0.33 + i * 0.028, z = -d * 0.22 + j * 0.03;
        m.add(cyl(0.0125, 0.0125, 0.018, 12, true), 'nori', tf(x, 0.023, z));
        m.add(disc(0.0115, 0.032, 12), 'rice', tf(x, 0, z));
        m.add(disc(0.005, 0.0322, 8), 'fish', tf(x, 0, z));
      }
      for (let i = 0; i < 3; i++) {
        const x = w * 0.2 + (i % 2) * 0.03 - 0.01, z = -d * 0.25 + i * 0.03;
        m.add(ellG(0.017, 0.009, 0.01, 10, 6), 'rice', tf(x, 0.022, z));
        m.add(organic(softBox(0.04, 0.006, 0.016, 0.003), v => { v.y -= Math.abs(v.x) * 0.15; }), 'fish', tf(x, 0.032, z));
      }
      m.add(new PlaneG(0.05, 0.03).rotateX(-Math.PI / 2), 'label', tf(w * 0.3, 0.015, d * 0.32, 0, 0, 0));
      byId('sushi', m);
    }
    // ready salad: a bowl with a clear dome lid, greens and cherry tomatoes inside
    {
      const r = D.tub.w / 2, h = D.tub.h, m = model();
      m.add(band(r, r * 0.8, 0.003, h * 0.45, 18, 4), 'label').add(disc(r * 0.8, 0.003, 16, false), 'top');
      for (let i = 0; i < 9; i++) { const a = i * 2.4, rr = r * 0.55 * Math.sqrt((i + 0.5) / 9); m.add(organic(ellG(0.02, 0.006, 0.012, 8, 5), v => { v.y += Math.sin(v.x * 300) * 0.002; }), i % 2 ? 'leaf' : 'plain', tf(Math.cos(a) * rr, h * 0.5 + (i % 3) * 0.006, Math.sin(a) * rr, 0.3, a, 0.2)); }
      for (const [x, z] of [[0.015, 0.01], [-0.02, -0.006], [0.0, -0.022]]) m.add(ellG(0.008, 0.008, 0.008, 8, 6), 'tomato', tf(x, h * 0.62, z));
      m.add(lathe([[r * 1.01, h * 0.45], [r * 0.98, h * 0.6], [r * 0.75, h * 0.86], [r * 0.4, h * 0.98], [0.0005, h]], 18), 'film');
      byId('salad', m);
    }
    // eggs: an open pulp carton holding six eggs, with a label strip on the front
    {
      const w = D.flatbox.w, d = D.flatbox.d, m = model();
      m.add(softBox(w * 0.9, 0.04, d * 0.8, 0.008), 'pulp', tf(0, 0.02, 0));
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) m.add(organic(new SphereG(0.022, 12, 9), v => { if (v.y > 0) v.y *= 1.32; }), 'egg', tf(-w * 0.28 + i * w * 0.28, 0.048, -d * 0.18 + j * d * 0.36, 0.1 * (i - 1), 0, 0.12 * (j - 0.5)));
      m.add(softBox(w * 0.9, 0.05, 0.012, 0.004), 'pulp', tf(0, 0.045, -d * 0.4, -0.35, 0, 0));
      m.add(new PlaneG(w * 0.62, 0.03), 'label', tf(0, 0.02, d * 0.401));
      byId('eggs', m);
    }
  }
  // --- bakery: realistic crusts (see breadMaps)
  {
    for (const k of ['loaf', 'bun', 'stick']) put(k, model().add(breadBody(k), 'crust'));
    put('crescent', model().add(croissantGeo(), 'crust'));
  }
  // --- electronics: a blister card on a hook, and a boxed appliance (see data: shapes 'blister', 'appliance')
  if (D.blister) {
    const w = D.blister.w, h = D.blister.h, m = model();
    m.add(softBox(w, h, 0.004, 0.0015), ['side', 'side', 'side', 'side', 'label', 'side'], tf(0, h / 2, -0.012));
    m.add(organic(softBox(w * 0.7, h * 0.55, 0.022, 0.008), () => {}), 'film', tf(0, h * 0.4, 0.0));
    put('blister', m);
  }
  // electronics: printed retail boxes, upright, a picture of the device on the front (see electronics.js)
  for (const k of TECH_SHAPES) if (D[k]) put(k, model().add(softBox(D[k].w, D[k].h, D[k].d, Math.min(0.006, D[k].d * 0.08)), ['side', 'side', 'side', 'side', 'label', 'back']));
  if (D.appliance) put('appliance', model().add(softBox(D.appliance.w, D.appliance.h, D.appliance.d, 0.008), ['side', 'side', 'top', 'top', 'label', 'label']));
  for (const k of Object.keys(D)) if (!G[k]) { G[k] = G.box; SM[k] = SM.box; } // any shape not modelled yet
  return G;
}
export const PRODUCT_GEOS = build();
// the light set: same parts and material groups (so the same materials fit), fewer segments
const LOW_ID = {}, LOW_IM = {}, LOW_SM = {};
DETAIL = 0.3; const LOW_GEOS = build(LOW_ID, LOW_IM, LOW_SM); DETAIL = 1;
// the geometry of one unit of this product (its own model, or its package shape)
export function unitGeo(p) { return (p && (ID_GEO[p.id] || PRODUCT_GEOS[p.shape])) || PRODUCT_GEOS.box; }
// the same unit, light, for the far side of the store
export function unitGeoLow(p) { return (p && (LOW_ID[p.id] || LOW_GEOS[p.shape])) || LOW_GEOS.box; }
// tris of the light model vs the full one, per product (tests)
export function detailRatio(p) { const t = (g) => g.attributes.position.count / 3; return t(unitGeoLow(p)) / t(unitGeo(p)); }
const rolesOf = (p) => ID_MATS[p.id] || SHAPE_MATS[p.shape] || SHAPE_MATS.box;
// The fewest products that between them use every kind of product material (warmup.js prepares their drawing
// programs). A material's program depends on its role and, for three roles, on the product's shape.
const roleVariant = (r, p) => r === 'side' ? r + (isTech(p) || ['box', 'flatbox', 'bag', 'pouch', 'appliance'].includes(p.shape))
  : r === 'crust' ? r + (p.shape === 'crescent') : r === 'rind' ? r + (p.id === 'bluecheese') : r;
export function sampleProducts(list) {
  const seen = new Set(), out = [];
  for (const p of list) { const keys = rolesOf(p).map(r => roleVariant(r, p)); if (keys.some(k => !seen.has(k))) { for (const k of keys) seen.add(k); out.push(p); } }
  return out;
}

// ---------------------------------------------------------------- packaging artwork
// Every product gets a brand identity (typeface, colours, layout) and a drawn product image ("photo window")
// instead of an emoji. Drawn once per product on a 256x256 canvas that wraps the package.
const hex = (c) => '#' + c.toString(16).padStart(6, '0');
function shade(c, f) { const col = new THREE.Color(c); col.multiplyScalar(f); return '#' + col.getHexString(); }
function lum(c) { const col = new THREE.Color(c); return 0.299 * col.r + 0.587 * col.g + 0.114 * col.b; }
function rnd(seed) { let s = seed >>> 0 || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const seedOf = (id) => [...id].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7);

// brand identities: background, ink, accent, typefaces, layout
const BRAND_STYLE = {
  'Golden Fields': { bg: '#efe6d2', ink: '#3b2f1e', accent: '#b8862b', brandFont: '700 26px "Playfair Display"', nameFont: '"Barlow Condensed"', nameWeight: 700, layout: 'heritage' },
  'Pantry Pride': { bg: '#ffffff', ink: '#1d1f22', accent: '#c8272d', brandFont: '700 22px "Barlow Condensed"', nameFont: '"Barlow Condensed"', nameWeight: 700, layout: 'band' },
  'Daily Fresh': { bg: '#f7faf6', ink: '#1f3a2a', accent: '#2f7d4a', brandFont: '600 21px Barlow', nameFont: 'Barlow', nameWeight: 700, layout: 'clean' },
  'Sunny Farm': { bg: '#f6efe0', ink: '#4a2c17', accent: '#d9822b', brandFont: '30px Pacifico', nameFont: '"Barlow Condensed"', nameWeight: 600, layout: 'heritage' },
  'Nordic Choice': { bg: '#eef3f6', ink: '#1c2b3a', accent: '#3a6f9a', brandFont: '500 20px Barlow', nameFont: 'Barlow', nameWeight: 600, layout: 'clean' },
  'Casa Bella': { bg: '#1f3b2c', ink: '#f3eee2', accent: '#c0392b', brandFont: 'italic 700 26px "Playfair Display"', nameFont: '"Playfair Display"', nameWeight: 700, layout: 'dark' },
  'Green Leaf': { bg: '#c9a97c', ink: '#2e2416', accent: '#3f6b35', brandFont: '22px "Archivo Black"', nameFont: '"Barlow Condensed"', nameWeight: 700, layout: 'kraft' },
  'Valley Farms': { bg: '#fbfaf7', ink: '#22303a', accent: '#5b8c3a', brandFont: '700 24px "Playfair Display"', nameFont: 'Barlow', nameWeight: 700, layout: 'clean' },
  'Blue Harbor': { bg: '#172a45', ink: '#ffffff', accent: '#4fa3d9', brandFont: '700 22px "Barlow Condensed"', nameFont: '"Barlow Condensed"', nameWeight: 700, layout: 'dark' },
  'Maple & Co': { bg: '#141414', ink: '#efe7d3', accent: '#c9a45c', brandFont: '900 24px "Playfair Display"', nameFont: '"Playfair Display"', nameWeight: 700, layout: 'premium' },
  // household brands (all invented)
  "Miller's": { bg: '#f3e6cf', ink: '#4a2c17', accent: '#b9762f', brandFont: '700 26px "Playfair Display"', nameFont: '"Barlow Condensed"', nameWeight: 700, layout: 'heritage' },
  'CloudSoft': { bg: '#e8f3fc', ink: '#173a63', accent: '#2b7bd0', brandFont: 'italic 700 30px "Playfair Display"', nameFont: '"Barlow Condensed"', nameWeight: 700, layout: 'wave' },
  'Citrus Clean': { bg: '#ffffff', ink: '#1d2a12', accent: '#e8c21a', brandFont: '700 24px "Barlow Condensed"', nameFont: '"Barlow Condensed"', nameWeight: 700, layout: 'band' },
  'Brightwave': { bg: '#0f8a4a', ink: '#ffffff', accent: '#ffd400', brandFont: '26px "Archivo Black"', nameFont: '"Barlow Condensed"', nameWeight: 700, layout: 'burst' },
  'Silk & Shine': { bg: '#ffffff', ink: '#0d2a5c', accent: '#1d4ed8', brandFont: '700 24px Barlow', nameFont: 'Barlow', nameWeight: 700, layout: 'clean' },
  'Crunchtown': { bg: '#d42a1e', ink: '#ffffff', accent: '#ffd23f', brandFont: '23px "Archivo Black"', nameFont: '"Barlow Condensed"', nameWeight: 700, layout: 'snack' },
  'Lotus Kitchen': { bg: '#7d1c1c', ink: '#fff3d6', accent: '#e8b84a', brandFont: 'italic 700 26px "Playfair Display"', nameFont: '"Barlow Condensed"', nameWeight: 700, layout: 'dark' },
  'Rosewood': { bg: '#fbe9ef', ink: '#5a1f35', accent: '#c2416c', brandFont: '28px Pacifico', nameFont: 'Barlow', nameWeight: 600, layout: 'heritage' },
};
const BRANDS = Object.keys(BRAND_STYLE);
const BRAND_FOR = { pasta: 'Casa Bella', tomsauce: 'Casa Bella', olives: 'Casa Bella', salami: 'Casa Bella', truffle: 'Maple & Co', wine: 'Maple & Co', wagyu: 'Maple & Co', honey: 'Golden Fields', flour: 'Golden Fields', cereal: 'Golden Fields',
  chips: 'Crunchtown', dumplings: 'Lotus Kitchen', fries: 'Nordic Choice',
  bread: "Miller's", rolls: "Miller's", baguette: "Miller's", croissant: "Miller's", sugar: 'Pantry Pride', rice: 'Pantry Pride', beans: 'Pantry Pride', toiletpaper: 'CloudSoft', detergent: 'Brightwave', washpowder: 'Brightwave', bleach: 'Citrus Clean', dishsoap: 'Citrus Clean', shampoo: 'Silk & Shine', soap: 'Rosewood', water: 'Nordic Choice', fishsticks: 'Blue Harbor', sushi: 'Blue Harbor', milk: 'Valley Farms', butter: 'Valley Farms', cream: 'Valley Farms', eggs: 'Sunny Farm', yogurt: 'Sunny Farm',
  salad: 'Daily Fresh', hummus: 'Daily Fresh', mozzarella: 'Casa Bella', bluecheese: 'Maple & Co', tbone: 'Maple & Co', cheddar: 'Valley Farms', skewers: 'Daily Fresh', kebabs: 'Sunny Farm', burgers: 'Pantry Pride', potsalad: 'Daily Fresh', kombucha: 'Green Leaf', veggies: 'Green Leaf', coffee: 'Maple & Co', chocolate: 'Maple & Co' };
const DESCRIPTOR = { grocery: 'CLASSIC', fridge: 'KEEP REFRIGERATED', frozen: 'KEEP FROZEN  −18°C', produce: 'FRESH', meat: 'FRESH · BUTCHER CUT', deli: 'DELI SELECTION', household: 'HOME CARE', bakery: 'BAKED TODAY' };
const SIZES = { box: '500 g', flatbox: '400 g', bag: '1 kg', can: '400 g', bottle: '1.5 L', jar: '350 g', carton: '1 L', tub: '150 g', slab: '500 g', wedge: '250 g', pack: '12 ROLLS', jug: '2 L', squeeze: '500 ml', pouch: '3 kg' };
const SIZE_FOR = { toiletpaper: '12 ROLLS', soap: '4 × 100 g', cereal: '750 g', milk: '1 L · 3%', water: '1.5 L', detergent: '1.5 L · 30 WASHES', washpowder: '3 kg · 40 WASHES' };

// --- small painting helpers for the product images (soft shading so they read like photos)
function ball(g, x, y, r, col, hi = 0.35) {
  const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  gr.addColorStop(0, shade(col, 1 + hi)); gr.addColorStop(0.55, hex(col)); gr.addColorStop(1, shade(col, 0.55));
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
}
function ell(g, x, y, rx, ry, col, rot = 0, hi = 0.3) {
  g.save(); g.translate(x, y); g.rotate(rot); g.scale(1, ry / rx); ball(g, 0, 0, rx, col, hi); g.restore();
}
function shadow(g, x, y, rx) { g.fillStyle = 'rgba(0,0,0,0.18)'; g.beginPath(); g.ellipse(x, y, rx, rx * 0.22, 0, 0, Math.PI * 2); g.fill(); }
const MOTIFS = {
  cereal(g, w, h, r) { ell(g, w / 2, h * 0.62, w * 0.36, h * 0.16, 0xf2f2ee, 0, 0.1); for (let i = 0; i < 26; i++) ell(g, w * 0.22 + r() * w * 0.56, h * 0.42 + r() * h * 0.2, 10 + r() * 6, 6 + r() * 3, 0xe0a030, r() * 3); },
  pasta(g, w, h, r) { g.lineCap = 'round'; for (let i = 0; i < 22; i++) { g.strokeStyle = r() < 0.5 ? '#e8c46a' : '#d9b257'; g.lineWidth = 3; g.beginPath(); const x = w * 0.15 + r() * w * 0.7; g.moveTo(x, h * 0.25); g.bezierCurveTo(x + 30 * (r() - 0.5), h * 0.45, x + 40 * (r() - 0.5), h * 0.6, x + 20 * (r() - 0.5), h * 0.85); g.stroke(); } },
  rice(g, w, h, r) { for (let i = 0; i < 140; i++) ell(g, w * 0.15 + r() * w * 0.7, h * 0.35 + r() * h * 0.45, 5, 2.4, 0xf4f1e6, r() * 3, 0.15); },
  beans(g, w, h, r) { for (let i = 0; i < 40; i++) ell(g, w * 0.18 + r() * w * 0.64, h * 0.4 + r() * h * 0.4, 9, 6, 0xb5482a, r() * 3); },
  chips(g, w, h, r) { // a heap of golden crisps: wavy rims, a lighter middle, a few darker brown spots
    shadow(g, w / 2, h * 0.86, 96);
    for (let i = 0; i < 16; i++) {
      const x = w * 0.5 + (r() - 0.5) * w * 0.62 * (1 - i / 22), y = h * 0.5 + (i / 16) * h * 0.3 + (r() - 0.5) * 18, rx = 30 + r() * 9, ry = 21 + r() * 7, a = (r() - 0.5) * 1.4;
      g.save(); g.translate(x, y); g.rotate(a); g.beginPath();
      for (let k = 0; k <= 40; k++) { const t = k / 40 * Math.PI * 2, wv = 1 + 0.06 * Math.sin(t * 7 + i) + 0.04 * Math.sin(t * 3 + i * 2); g.lineTo(Math.cos(t) * rx * wv, Math.sin(t) * ry * wv); }
      const gr = g.createRadialGradient(-rx * 0.25, -ry * 0.3, 2, 0, 0, rx); gr.addColorStop(0, '#fbe39a'); gr.addColorStop(0.6, '#f0c457'); gr.addColorStop(1, '#c98a2a');
      g.fillStyle = gr; g.fill(); g.strokeStyle = 'rgba(150,95,25,0.5)'; g.lineWidth = 1; g.stroke();
      g.fillStyle = 'rgba(150,90,30,0.45)'; for (let k = 0; k < 4; k++) { g.beginPath(); g.arc((r() - 0.5) * rx * 1.2, (r() - 0.5) * ry * 1.1, 1 + r() * 2, 0, Math.PI * 2); g.fill(); }
      g.strokeStyle = 'rgba(255,245,210,0.55)'; g.lineWidth = 1.2; g.beginPath(); g.ellipse(-rx * 0.15, -ry * 0.2, rx * 0.5, ry * 0.35, 0, Math.PI * 1.1, Math.PI * 1.7); g.stroke();
      g.restore();
    }
  },
  cookies(g, w, h, r) { for (const [x, y] of [[0.35, 0.55], [0.62, 0.5], [0.5, 0.72]]) { ell(g, w * x, h * y, 34, 30, 0xc98a45, 0, 0.2); for (let i = 0; i < 6; i++) ell(g, w * x + (r() - 0.5) * 40, h * y + (r() - 0.5) * 34, 4, 3.5, 0x3d2416, r() * 3, 0.1); } },
  soda(g, w, h, r) { for (let i = 0; i < 40; i++) { const x = w * 0.15 + r() * w * 0.7, y = h * 0.3 + r() * h * 0.55, s = 2 + r() * 6; g.strokeStyle = 'rgba(255,255,255,0.65)'; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, s, 0, Math.PI * 2); g.stroke(); } },
  water(g, w, h, r) { g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 4; for (let k = 0; k < 3; k++) { g.beginPath(); for (let x = 20; x <= w - 20; x += 4) g.lineTo(x, h * (0.5 + k * 0.1) + Math.sin(x / 18 + k) * 6); g.stroke(); } MOTIFS.soda(g, w, h, r); },
  coffee(g, w, h, r) { for (let i = 0; i < 18; i++) { const x = w * 0.18 + r() * w * 0.64, y = h * 0.38 + r() * h * 0.42, a = r() * 3; ell(g, x, y, 13, 9, 0x5a3420, a, 0.35); g.strokeStyle = '#2b170c'; g.lineWidth = 1.5; g.beginPath(); g.ellipse(x, y, 9, 1.5, a, 0, Math.PI * 2); g.stroke(); } },
  tomsauce(g, w, h, r) { ball(g, w * 0.4, h * 0.6, 34, 0xc8341f); ball(g, w * 0.62, h * 0.58, 28, 0xd9442a); g.fillStyle = '#2f6b2a'; for (const x of [0.4, 0.62]) { g.beginPath(); g.ellipse(w * x, h * 0.6 - 30, 10, 4, 0.4, 0, Math.PI * 2); g.fill(); } void r; },
  chocolate(g, w, h) { for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) { const x = w * 0.2 + i * 40, y = h * 0.45 + j * 40; g.fillStyle = '#4a2a1a'; g.fillRect(x, y, 36, 36); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x, y, 36, 5); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, y + 31, 36, 5); } },
  oil(g, w, h) { const x = w / 2, y = h * 0.62; const gr = g.createRadialGradient(x - 10, y - 10, 4, x, y, 44); gr.addColorStop(0, '#f6e27a'); gr.addColorStop(1, '#8a7a12'); g.fillStyle = gr; g.beginPath(); g.moveTo(x, y - 62); g.bezierCurveTo(x + 40, y - 10, x + 40, y + 34, x, y + 34); g.bezierCurveTo(x - 40, y + 34, x - 40, y - 10, x, y - 62); g.fill(); ell(g, w * 0.3, h * 0.78, 16, 10, 0x5b6b2a, 0.3); ell(g, w * 0.7, h * 0.8, 14, 9, 0x4f5e24, -0.2); },
  flour(g, w, h) { g.strokeStyle = '#b08433'; g.lineWidth = 3; for (const dx of [-40, 0, 40]) { const x = w / 2 + dx; g.beginPath(); g.moveTo(x, h * 0.88); g.quadraticCurveTo(x + dx * 0.2, h * 0.6, x + dx * 0.3, h * 0.36); g.stroke(); for (let k = 0; k < 6; k++) { ell(g, x + dx * 0.3 * (1 - k / 8) - 7, h * (0.4 + k * 0.05), 7, 4, 0xd9a443, -0.6); ell(g, x + dx * 0.3 * (1 - k / 8) + 7, h * (0.4 + k * 0.05), 7, 4, 0xd9a443, 0.6); } }
    shadow(g, w / 2, h * 0.9, 80); ell(g, w / 2, h * 0.84, 74, 22, 0xfbf8f1, 0, 0.12); ell(g, w / 2 - 6, h * 0.8, 44, 14, 0xffffff, 0, 0.08); }, // a heap of flour in front of the wheat
  sugar(g, w, h, r) { for (let i = 0; i < 6; i++) { const x = w * 0.25 + (i % 3) * 46, y = h * 0.5 + Math.floor(i / 3) * 40; g.fillStyle = '#ffffff'; g.fillRect(x, y, 36, 34); g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(x + 30, y, 6, 34); g.fillRect(x, y + 28, 36, 6); } void r; },
  pbutter(g, w, h) { ball(g, w * 0.4, h * 0.62, 26, 0xb07a3c); ball(g, w * 0.62, h * 0.6, 22, 0xa56f35); ell(g, w * 0.52, h * 0.78, 60, 14, 0xc8914c, 0, 0.1); },
  honey(g, w, h) { g.strokeStyle = '#e0a020'; g.lineWidth = 3; for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) { const x = w * 0.22 + i * 30 + (j % 2) * 15, y = h * 0.45 + j * 26; g.beginPath(); for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2 + Math.PI / 6; g.lineTo(x + Math.cos(a) * 15, y + Math.sin(a) * 15); } g.closePath(); g.fillStyle = 'rgba(232,170,40,0.55)'; g.fill(); g.stroke(); } },
  catfood(g, w, h) { const x = w / 2, y = h * 0.64; for (const [dx, dy, s] of [[-30, -20, 12], [-10, -36, 12], [14, -36, 12], [34, -20, 12]]) ball(g, x + dx, y + dy, s, 0x3a3a3a, 0.2); ell(g, x + 2, y + 6, 30, 24, 0x3a3a3a, 0, 0.2); },
  toiletpaper(g, w, h) { for (let i = 0; i < 3; i++) { const x = w * 0.28 + i * 52, y = h * 0.62; g.fillStyle = '#f7f7f4'; g.fillRect(x - 22, y - 30, 44, 60); ell(g, x, y - 30, 22, 8, 0xffffff, 0, 0.05); ell(g, x, y - 30, 7, 3, 0xb9a98a, 0, 0); } },
  energy(g, w, h) { g.fillStyle = '#e8f03a'; g.beginPath(); g.moveTo(w * 0.55, h * 0.3); g.lineTo(w * 0.38, h * 0.62); g.lineTo(w * 0.52, h * 0.62); g.lineTo(w * 0.44, h * 0.9); g.lineTo(w * 0.66, h * 0.52); g.lineTo(w * 0.52, h * 0.52); g.closePath(); g.fill(); },
  detergent(g, w, h, r) { for (let i = 0; i < 16; i++) { const x = w * 0.2 + r() * w * 0.6, y = h * 0.4 + r() * h * 0.45, s = 8 + r() * 16; const gr = g.createRadialGradient(x - s / 3, y - s / 3, 1, x, y, s); gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(1, 'rgba(190,220,255,0.35)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, s, 0, Math.PI * 2); g.fill(); } },
  wine(g, w, h) { for (let i = 0; i < 9; i++) ball(g, w * 0.4 + (i % 3) * 22 - Math.floor(i / 3) * 4, h * 0.45 + Math.floor(i / 3) * 22, 12, 0x4a1630, 0.4); ell(g, w * 0.62, h * 0.38, 18, 9, 0x3f5a2a, -0.5); },
  truffle(g, w, h) { ball(g, w * 0.45, h * 0.62, 32, 0x2e2420, 0.15); ball(g, w * 0.62, h * 0.66, 20, 0x3a2e28, 0.15); MOTIFS.pasta(g, w, h * 0.6, rnd(3)); },
  milk(g, w, h) { const gr = g.createLinearGradient(0, h * 0.5, 0, h); gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#dfe6ec'); g.fillStyle = gr; g.beginPath(); g.moveTo(0, h * 0.68); for (let x = 0; x <= w; x += 8) g.lineTo(x, h * 0.66 + Math.sin(x / 20) * 8); g.lineTo(w, h); g.lineTo(0, h); g.fill(); for (const [x, s] of [[0.3, 10], [0.55, 14], [0.75, 8]]) ball(g, w * x, h * 0.52 - s, s, 0xffffff, 0.05); },
  yogurt(g, w, h) { MOTIFS.milk(g, w, h); for (const [x, y] of [[0.38, 0.5], [0.6, 0.48]]) { ell(g, w * x, h * y, 22, 26, 0xc8202d, 0, 0.35); g.fillStyle = '#f5e08a'; for (let i = 0; i < 8; i++) g.fillRect(w * x - 12 + (i % 3) * 10, h * y - 12 + Math.floor(i / 3) * 10, 2, 3); } },
  butter(g, w, h) { g.fillStyle = '#f2d36b'; g.fillRect(w * 0.3, h * 0.52, w * 0.4, h * 0.22); g.fillStyle = '#f8e39a'; g.fillRect(w * 0.3, h * 0.52, w * 0.4, 8); g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(w * 0.3, h * 0.72, w * 0.4, 6); },
  eggs(g, w, h) { for (const [x, y] of [[0.35, 0.62], [0.55, 0.58], [0.7, 0.68], [0.45, 0.76]]) ell(g, w * x, h * y, 22, 28, 0xead2b0, 0.2, 0.3); },
  cheese(g, w, h) { MOTIFS.gouda(g, w, h); },
  juice(g, w, h) { for (const [x, y, s] of [[0.38, 0.62, 40], [0.66, 0.58, 30]]) { ball(g, w * x, h * y, s, 0xf08a1a, 0.25); g.fillStyle = '#ffd27a'; g.beginPath(); g.arc(w * x, h * y, s * 0.82, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#f2a640'; g.lineWidth = 2; for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; g.beginPath(); g.moveTo(w * x, h * y); g.lineTo(w * x + Math.cos(a) * s * 0.8, h * y + Math.sin(a) * s * 0.8); g.stroke(); } } },
  cream(g, w, h) { MOTIFS.milk(g, w, h); },
  salad(g, w, h, r) { for (let i = 0; i < 14; i++) ell(g, w * 0.2 + r() * w * 0.6, h * 0.4 + r() * h * 0.42, 22, 12, r() < 0.5 ? 0x5f9a3a : 0x86b84a, r() * 3); for (let i = 0; i < 5; i++) ball(g, w * 0.25 + r() * w * 0.5, h * 0.45 + r() * h * 0.35, 8, 0xd23a2a); },
  kombucha(g, w, h) { ell(g, w * 0.48, h * 0.62, 34, 22, 0xc89b4a, 0.4); ell(g, w * 0.62, h * 0.7, 16, 10, 0xb88a3a, -0.3); },
  pizza(g, w, h) { ball(g, w / 2, h * 0.62, 58, 0xd9a25a, 0.1); g.fillStyle = '#c4452c'; g.beginPath(); g.arc(w / 2, h * 0.62, 50, 0, Math.PI * 2); g.fill(); for (const [dx, dy] of [[-22, -14], [18, -20], [-6, 18], [26, 14], [-30, 20]]) ball(g, w / 2 + dx, h * 0.62 + dy, 9, 0x8a2a1e, 0.2); g.fillStyle = 'rgba(250,240,200,0.6)'; g.beginPath(); g.arc(w / 2 - 6, h * 0.6, 24, 0, Math.PI * 2); g.fill(); },
  icecream(g, w, h) { for (const [x, y, s] of [[0.4, 0.62, 30], [0.6, 0.6, 28], [0.5, 0.48, 26]]) ball(g, w * x, h * y, s, 0xf5ead0, 0.08); },
  fries(g, w, h, r) { for (let i = 0; i < 18; i++) { g.save(); g.translate(w * 0.25 + r() * w * 0.5, h * 0.5 + r() * h * 0.3); g.rotate((r() - 0.5) * 1.2); g.fillStyle = '#e8b84a'; g.fillRect(-4, -26, 8, 52); g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(2, -26, 2, 52); g.restore(); } },
  veggies(g, w, h, r) { for (let i = 0; i < 26; i++) { const t = r(); ball(g, w * 0.2 + r() * w * 0.6, h * 0.4 + r() * h * 0.42, t < 0.4 ? 7 : 9, t < 0.4 ? 0x5a9a3a : t < 0.7 ? 0xe58a2a : 0xf0d040); } },
  fishsticks(g, w, h) { for (let i = 0; i < 4; i++) { g.save(); g.translate(w * 0.5, h * 0.48 + i * 20); g.rotate(-0.08 + i * 0.05); const gr = g.createLinearGradient(0, -8, 0, 8); gr.addColorStop(0, '#e7a64a'); gr.addColorStop(1, '#b8742c'); g.fillStyle = gr; g.fillRect(-60, -8, 120, 16); g.restore(); } },
  dumplings(g, w, h) { for (const [x, y] of [[0.35, 0.6], [0.6, 0.56], [0.48, 0.74]]) { ell(g, w * x, h * y, 30, 20, 0xf1e6d0, 0, 0.15); g.strokeStyle = 'rgba(0,0,0,0.15)'; g.lineWidth = 2; for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(w * x + k * 9, h * y - 18); g.lineTo(w * x + k * 7, h * y - 6); g.stroke(); } } },
  popsicles(g, w, h) { [0xd23a3a, 0xf0a020, 0x6a3fb0].forEach((c, i) => { const x = w * (0.32 + i * 0.18); g.fillStyle = '#e2c79a'; g.fillRect(x - 4, h * 0.7, 8, 34); g.fillStyle = hex(c); g.beginPath(); g.roundRect ? g.roundRect(x - 18, h * 0.38, 36, h * 0.34, 16) : g.rect(x - 18, h * 0.38, 36, h * 0.34); g.fill(); }); },
  frozenmeat(g, w, h) { ell(g, w / 2, h * 0.62, 56, 18, 0x6a3a26, 0, 0.2); g.strokeStyle = '#3d2014'; g.lineWidth = 3; for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(w / 2 - 40, h * 0.62 + k * 6); g.lineTo(w / 2 + 40, h * 0.62 + k * 6 - 4); g.stroke(); } },
  steak(g, w, h, r, col = 0xa8322c) { ell(g, w / 2, h * 0.62, 62, 40, col, 0.1, 0.15); g.strokeStyle = 'rgba(255,240,230,0.55)'; g.lineWidth = 2; for (let i = 0; i < 12; i++) { g.beginPath(); const x = w / 2 + (r() - 0.5) * 90, y = h * 0.62 + (r() - 0.5) * 50; g.moveTo(x, y); g.quadraticCurveTo(x + 10, y + 6, x + 22 * r(), y + 10 * r()); g.stroke(); } g.strokeStyle = 'rgba(255,245,235,0.8)'; g.lineWidth = 7; g.beginPath(); g.ellipse(w / 2, h * 0.62, 60, 38, 0.1, 3.6, 5.2); g.stroke(); },
  gouda(g, w, h) { g.fillStyle = '#e8b93c'; g.beginPath(); g.moveTo(w * 0.22, h * 0.78); g.lineTo(w * 0.78, h * 0.78); g.lineTo(w * 0.7, h * 0.42); g.closePath(); g.fill(); g.fillStyle = '#f3cc58'; g.beginPath(); g.moveTo(w * 0.22, h * 0.78); g.lineTo(w * 0.7, h * 0.42); g.lineTo(w * 0.62, h * 0.4); g.closePath(); g.fill(); g.fillStyle = 'rgba(160,110,20,0.6)'; for (const [x, y, s] of [[0.5, 0.66, 7], [0.62, 0.7, 5], [0.65, 0.56, 4], [0.4, 0.72, 4]]) { g.beginPath(); g.arc(w * x, h * y, s, 0, Math.PI * 2); g.fill(); } },
  olives(g, w, h, r) { for (let i = 0; i < 14; i++) ell(g, w * 0.22 + r() * w * 0.56, h * 0.42 + r() * h * 0.38, 15, 11, r() < 0.5 ? 0x4f5a1e : 0x2c2a20, r() * 3, 0.45); },
  hummus(g, w, h) { ell(g, w / 2, h * 0.64, 60, 26, 0xd9bf8c, 0, 0.1); g.strokeStyle = 'rgba(150,110,60,0.6)'; g.lineWidth = 2; g.beginPath(); g.ellipse(w / 2, h * 0.64, 36, 14, 0, 0, Math.PI * 2); g.stroke(); g.fillStyle = 'rgba(200,120,40,0.7)'; g.beginPath(); g.ellipse(w / 2, h * 0.64, 14, 5, 0, 0, Math.PI * 2); g.fill(); },
  roast(g, w, h) { shadow(g, w / 2, h * 0.8, 60); ell(g, w / 2, h * 0.62, 58, 40, 0xb8732e, 0, 0.35); ell(g, w * 0.3, h * 0.68, 18, 12, 0xa8652a, 0.6); ell(g, w * 0.7, h * 0.68, 18, 12, 0xa8652a, -0.6); },
  bread(g, w, h) { shadow(g, w / 2, h * 0.8, 70); ell(g, w / 2, h * 0.62, 78, 40, 0xb9762f, 0, 0.35); g.strokeStyle = 'rgba(245,225,180,0.9)'; g.lineWidth = 5; g.lineCap = 'round'; for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(w / 2 + k * 26 - 10, h * 0.62 - 20); g.lineTo(w / 2 + k * 26 + 10, h * 0.62 + 8); g.stroke(); } },
  rolls(g, w, h) { for (const [x, y] of [[0.36, 0.56], [0.62, 0.54], [0.5, 0.72]]) { shadow(g, w * x, h * y + 22, 30); ell(g, w * x, h * y, 34, 26, 0xc98b3f, 0, 0.35); g.strokeStyle = 'rgba(245,225,180,0.85)'; g.lineWidth = 3; g.beginPath(); g.moveTo(w * x - 14, h * y - 6); g.lineTo(w * x + 14, h * y - 6); g.stroke(); } },
  baguette(g, w, h) { for (const [dy, rot] of [[0, -0.35], [26, -0.3]]) { g.save(); g.translate(w / 2, h * 0.58 + dy); g.rotate(rot); ell(g, 0, 0, 96, 15, 0xc68a3c, 0, 0.35); g.strokeStyle = 'rgba(245,225,180,0.9)'; g.lineWidth = 4; g.lineCap = 'round'; for (let k = -3; k <= 3; k++) { g.beginPath(); g.moveTo(k * 24 - 6, -8); g.lineTo(k * 24 + 6, 6); g.stroke(); } g.restore(); } },
  croissant(g, w, h) { g.save(); g.translate(w / 2, h * 0.64); for (let k = -3; k <= 3; k++) { const a = k * 0.32; ell(g, Math.sin(a) * 62, -Math.cos(a) * 30 + 16, 24 - Math.abs(k) * 4, 22 - Math.abs(k) * 3.5, k % 2 ? 0xd9963a : 0xc9842c, a, 0.4); } g.restore(); },
  bleach(g, w, h) { // a lemon half and a splash
    g.fillStyle = 'rgba(120,190,255,0.55)'; for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2; g.beginPath(); g.ellipse(w / 2 + Math.cos(a) * 52, h * 0.62 + Math.sin(a) * 30, 12, 5, a, 0, Math.PI * 2); g.fill(); }
    ball(g, w / 2, h * 0.62, 40, 0xf2d21a, 0.3); g.fillStyle = '#fbeea0'; g.beginPath(); g.arc(w / 2, h * 0.62, 32, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#efd25a'; g.lineWidth = 2; for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2; g.beginPath(); g.moveTo(w / 2, h * 0.62); g.lineTo(w / 2 + Math.cos(a) * 30, h * 0.62 + Math.sin(a) * 30); g.stroke(); } },
  dishsoap(g, w, h, r) { MOTIFS.bleach(g, w, h); for (let i = 0; i < 10; i++) { const x = w * 0.15 + r() * w * 0.7, y = h * 0.35 + r() * h * 0.5, s = 5 + r() * 12; const gr = g.createRadialGradient(x - s / 3, y - s / 3, 1, x, y, s); gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(1, 'rgba(255,255,255,0.15)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, s, 0, Math.PI * 2); g.fill(); } },
  shampoo(g, w, h, r) { // water drops on a blue swirl
    g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 6; g.beginPath(); for (let a = 0; a < Math.PI * 3; a += 0.1) g.lineTo(w / 2 + Math.cos(a) * a * 9, h * 0.6 + Math.sin(a) * a * 6); g.stroke();
    for (let i = 0; i < 7; i++) { const x = w * 0.2 + r() * w * 0.6, y = h * 0.38 + r() * h * 0.42, s = 6 + r() * 8; const gr = g.createRadialGradient(x - s / 3, y - s / 2, 1, x, y, s); gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, 'rgba(120,180,255,0.4)'); g.fillStyle = gr; g.beginPath(); g.moveTo(x, y - s * 1.6); g.quadraticCurveTo(x + s, y, x, y + s); g.quadraticCurveTo(x - s, y, x, y - s * 1.6); g.fill(); } },
  soap(g, w, h, r) { for (const [x, y, c] of [[0.38, 0.6, 0xf6c3d5], [0.6, 0.66, 0xf9d9e4]]) { g.save(); g.translate(w * x, h * y); g.rotate(-0.15); const gr = g.createLinearGradient(0, -24, 0, 24); gr.addColorStop(0, shade(c, 1.1)); gr.addColorStop(1, shade(c, 0.8)); g.fillStyle = gr; g.beginPath(); g.roundRect ? g.roundRect(-44, -24, 88, 48, 20) : g.rect(-44, -24, 88, 48); g.fill(); g.restore(); } MOTIFS.dishsoap.call(null, g, w, h * 0.7, r); },
  washpowder(g, w, h, r) { // a white flower and fresh laundry swirl on a sunburst
    g.fillStyle = 'rgba(255,212,0,0.85)'; for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2; g.beginPath(); g.moveTo(w / 2, h * 0.6); g.lineTo(w / 2 + Math.cos(a) * 90, h * 0.6 + Math.sin(a) * 90); g.lineTo(w / 2 + Math.cos(a + 0.18) * 90, h * 0.6 + Math.sin(a + 0.18) * 90); g.fill(); }
    for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; ell(g, w / 2 + Math.cos(a) * 18, h * 0.6 + Math.sin(a) * 18, 16, 10, 0xffffff, a, 0.1); } ball(g, w / 2, h * 0.6, 9, 0xf2c21a); void r; },
  burgers(g, w, h) { for (const [x, y] of [[0.36, 0.6], [0.63, 0.64]]) { ell(g, w * x, h * y + 7, 48, 18, 0xeee8da, 0, 0.05); ell(g, w * x, h * y, 40, 15, 0x9e2a22, 0, 0.25); g.fillStyle = 'rgba(245,215,205,0.75)'; for (let i = 0; i < 22; i++) g.fillRect(w * x - 32 + (i * 37) % 64, h * y - 9 + (i * 13) % 16, 3, 2); } },
  skewers(g, w, h) { g.strokeStyle = '#c9a06a'; g.lineWidth = 3; g.beginPath(); g.moveTo(w * 0.1, h * 0.67); g.lineTo(w * 0.9, h * 0.57); g.stroke(); [0xe0a050, 0xc4231b, 0xe0a050, 0xf0e6d8, 0xe0a050, 0x2f7d23, 0xe0a050].forEach((c, i) => { const x = w * (0.2 + i * 0.1), y = h * (0.655 - i * 0.0125); if (c === 0xe0a050) ball(g, x, y, 15, c, 0.3); else ell(g, x, y, 6, 16, c, 0, 0.3); }); },
  kebabs(g, w, h) { for (let i = 0; i < 3; i++) { g.save(); g.translate(w / 2, h * (0.5 + i * 0.1)); ell(g, 0, 0, 64, 12, 0x8a3324, 0, 0.3); g.fillStyle = '#3b7a29'; for (let k = 0; k < 13; k++) g.fillRect(-54 + k * 9, -5 + (k * 7) % 9, 3, 2); g.restore(); } },
  tbone(g, w, h, r) { MOTIFS.steak(g, w, h, r, 0xa8322c); g.fillStyle = '#efe3cc'; g.fillRect(w * 0.53, h * 0.47, 7, h * 0.3); g.fillRect(w * 0.37, h * 0.44, w * 0.34, 8); },
  bluecheese(g, w, h, r) { g.fillStyle = '#efe8d2'; g.beginPath(); g.moveTo(w * 0.2, h * 0.8); g.lineTo(w * 0.8, h * 0.8); g.lineTo(w * 0.66, h * 0.42); g.closePath(); g.fill(); g.strokeStyle = '#3f6273'; g.lineWidth = 2.5; for (let i = 0; i < 9; i++) { const x = w * (0.32 + r() * 0.36), y = h * (0.55 + r() * 0.2); g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 10, y - 6, x + 18 * r(), y + 8); g.stroke(); } g.fillStyle = '#cbbf9f'; g.fillRect(w * 0.2, h * 0.8, w * 0.6, 6); },
  mozzarella(g, w, h) { ball(g, w * 0.42, h * 0.62, 34, 0xf7f5ee, 0.1); ball(g, w * 0.63, h * 0.67, 25, 0xf3f0e6, 0.1); ell(g, w * 0.56, h * 0.45, 16, 7, 0x3f8a2e, -0.5, 0.3); ell(g, w * 0.66, h * 0.47, 13, 6, 0x4a9a36, 0.4, 0.3); },
  cheddar(g, w, h) { g.fillStyle = '#e8901f'; g.fillRect(w * 0.26, h * 0.5, w * 0.48, h * 0.26); g.fillStyle = '#f6ad44'; g.beginPath(); g.moveTo(w * 0.26, h * 0.5); g.lineTo(w * 0.36, h * 0.4); g.lineTo(w * 0.84, h * 0.4); g.lineTo(w * 0.74, h * 0.5); g.closePath(); g.fill(); g.fillStyle = '#c87512'; g.beginPath(); g.moveTo(w * 0.74, h * 0.5); g.lineTo(w * 0.84, h * 0.4); g.lineTo(w * 0.84, h * 0.66); g.lineTo(w * 0.74, h * 0.76); g.closePath(); g.fill(); },
  sushi(g, w, h) { for (let i = 0; i < 3; i++) { const x = w * 0.3 + i * 50, y = h * 0.64; ell(g, x, y, 22, 14, 0xf6f4ee, 0, 0.1); ell(g, x, y - 10, 22, 9, i === 1 ? 0xe8774a : 0xf08a6a, 0, 0.3); } },
};
const MOTIF_FOR = { detergent: 'washpowder', groundbeef: 'burgers', cheese: 'gouda', ribeye: 'steak', wagyu: 'steak', lamb: 'steak', ribs: 'steak', chicken: 'steak', ham: 'steak', salami: 'steak', sausages: 'frozenmeat', potsalad: 'salad', roastchicken: 'roast', strawberry: 'yogurt' };
const MEAT_COL = { chicken: 0xe8b8a0, ham: 0xe8a0a0, lamb: 0xb04a3c, salami: 0x9a2a2a, wagyu: 0xc04a44 };

// ---- the clear window of a bag: what is inside, pressed against the film, under its shine
const WINDOW = {
  rice(g, x, y, w, h, r) {
    g.fillStyle = '#bdb196'; g.fillRect(x, y, w, h);
    for (let i = 0; i < w * h / 11; i++) {
      const gx = x + r() * w, gy = y + r() * h, a = r() * Math.PI, l = 4.6 + r() * 1.6;
      g.save(); g.translate(gx, gy); g.rotate(a);
      const gr = g.createLinearGradient(0, -1.6, 0, 1.6); gr.addColorStop(0, '#fffdf6'); gr.addColorStop(1, r() < 0.15 ? '#d8cfb6' : '#ebe5d4');
      g.fillStyle = gr; g.beginPath(); g.ellipse(0, 0, l / 2, 1.55, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(110,95,60,0.28)'; g.lineWidth = 0.4; g.stroke(); g.restore();
    }
  },
  fries(g, x, y, w, h, r) {
    g.fillStyle = '#a8752a'; g.fillRect(x, y, w, h);
    for (let i = 0; i < w * h / 110; i++) {
      const fx = x + r() * w, fy = y + r() * h, a = (r() - 0.5) * 2.4, L = 34 + r() * 34, T = 9.5 + r() * 3;
      g.save(); g.translate(fx, fy); g.rotate(a);
      const gr = g.createLinearGradient(-T / 2, 0, T / 2, 0); gr.addColorStop(0, '#f8de86'); gr.addColorStop(0.5, '#eebd52'); gr.addColorStop(1, '#c48a2c');
      g.fillStyle = gr; g.beginPath(); g.roundRect(-T / 2, -L / 2, T, L, 1.5); g.fill();
      g.fillStyle = 'rgba(140,90,25,0.45)'; g.fillRect(-T / 2, L / 2 - 2.5, T, 2.5); g.strokeStyle = 'rgba(120,75,20,0.35)'; g.lineWidth = 0.8; g.strokeRect(-T / 2, -L / 2, T, L); // the cut end and edges
      g.restore();
    }
  },
  veggies(g, x, y, w, h, r) {
    g.fillStyle = '#304a22'; g.fillRect(x, y, w, h);
    for (let i = 0; i < w * h / 34; i++) {
      const vx = x + r() * w, vy = y + r() * h, t = r();
      if (t < 0.38) ball(g, vx, vy, 4.6 + r() * 1.2, 0x5ea53a, 0.45); // peas
      else if (t < 0.62) { // diced carrot
        g.save(); g.translate(vx, vy); g.rotate(r() * 1.5); const s = 7 + r() * 2;
        g.fillStyle = '#e8781f'; g.beginPath(); g.roundRect(-s / 2, -s / 2, s, s, 1.8); g.fill();
        g.fillStyle = '#f6a04a'; g.beginPath(); g.roundRect(-s / 2, -s / 2, s, s * 0.45, 1.5); g.fill(); g.restore();
      } else if (t < 0.85) { // sweetcorn
        g.save(); g.translate(vx, vy); g.rotate(r() * 3);
        const gr = g.createRadialGradient(-1, -1, 0.5, 0, 0, 4.5); gr.addColorStop(0, '#fff2a0'); gr.addColorStop(1, '#e8b81c');
        g.fillStyle = gr; g.beginPath(); g.roundRect(-3.4, -3.9, 6.8, 7.8, 2.6); g.fill(); g.restore();
      } else { // a piece of green bean
        g.save(); g.translate(vx, vy); g.rotate(r() * 3); const gr = g.createLinearGradient(0, -3, 0, 3); gr.addColorStop(0, '#7cbf4e'); gr.addColorStop(1, '#3f7a26');
        g.fillStyle = gr; g.beginPath(); g.roundRect(-9, -3, 18, 6, 3); g.fill(); g.restore();
      }
    }
  },
  dumplings(g, x, y, w, h, r) {
    g.fillStyle = '#8f846e'; g.fillRect(x, y, w, h);
    const rows = Math.max(2, Math.round(h / 38));
    for (let i = 0; i < rows * 3; i++) {
      const dx = x + (i % 3 + 0.5 + (Math.floor(i / 3) % 2 ? 0.25 : -0.1) + (r() - 0.5) * 0.15) * w / 3, dy = y + (Math.floor(i / 3) + 0.6) * h / rows + (r() - 0.5) * 5;
      g.save(); g.translate(dx, dy); g.rotate((r() - 0.5) * 0.5); g.scale(0.9, 0.9);
      g.fillStyle = 'rgba(40,30,15,0.35)'; g.beginPath(); g.ellipse(2, 9, 27, 8, 0, 0, Math.PI * 2); g.fill();
      const gr = g.createRadialGradient(-6, -6, 2, 0, 0, 30); gr.addColorStop(0, '#fbf6ea'); gr.addColorStop(1, '#ddd1b8');
      g.fillStyle = gr; g.beginPath(); g.moveTo(-26, 6); g.quadraticCurveTo(-24, -18, 0, -20); g.quadraticCurveTo(24, -18, 26, 6); g.quadraticCurveTo(0, 14, -26, 6); g.fill();
      g.strokeStyle = 'rgba(150,130,95,0.55)'; g.lineWidth = 1.2; // the pleats along the top
      for (let k = -3; k <= 3; k++) { g.beginPath(); g.moveTo(k * 5.5, -17 + Math.abs(k) * 0.6); g.quadraticCurveTo(k * 6.5 + 2, -9, k * 7, -3); g.stroke(); }
      g.restore();
    }
  },
};
function bagWindow(g, x, y, w, h, kind, r, frost) {
  g.save(); g.beginPath(); g.roundRect(x, y, w, h, 14); g.clip();
  WINDOW[kind](g, x, y, w, h, r);
  let gr = g.createLinearGradient(0, y, 0, y + 16); gr.addColorStop(0, 'rgba(0,0,0,0.3)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x, y, w, 16);
  gr = g.createLinearGradient(x, y, x + w, y + h); // the film's shine: a broad soft streak and a thin one
  for (const [a, b, k] of [[0.16, 0.27, 0.34], [0.66, 0.71, 0.2]]) { gr.addColorStop(a, 'rgba(255,255,255,0)'); gr.addColorStop((a + b) / 2, `rgba(255,255,255,${k})`); gr.addColorStop(b, 'rgba(255,255,255,0)'); }
  g.fillStyle = gr; g.fillRect(x, y, w, h);
  if (frost) { for (let i = 0; i < w * h / 12; i++) { g.fillStyle = `rgba(255,255,255,${0.12 + r() * 0.35})`; g.fillRect(x + r() * w, y + r() * h, 0.8 + r() * 1.4, 0.8 + r() * 1.4); } }
  g.restore();
  g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 1.4; g.beginPath(); g.roundRect(x + 0.7, y + 0.7, w - 1.4, h - 1.4, 14); g.stroke();
}
// paper: fine fibres and a slightly uneven tone; frozen film: a light frost
function paperGrain(g, W, H, r) {
  for (let i = 0; i < W * H / 14; i++) { g.fillStyle = r() < 0.5 ? `rgba(90,70,40,${r() * 0.07})` : `rgba(255,255,255,${r() * 0.12})`; g.fillRect(r() * W, r() * H, 1 + r() * 3, 0.6); }
}
function frostOver(g, W, H, r) {
  for (let i = 0; i < W * H / 40; i++) { g.fillStyle = `rgba(255,255,255,${0.05 + r() * 0.16})`; g.fillRect(r() * W, r() * H, 0.7 + r(), 0.7 + r()); }
}
// the top and base of a paper sack: the folded and glued flaps
const ptopCache = new Map();
function paperTopTexture(p) {
  if (ptopCache.has(p.id)) return ptopCache.get(p.id);
  const brand = BRAND_FOR[p.id] || BRANDS[seedOf(p.id) % BRANDS.length], S = BRAND_STYLE[brand];
  const W = 128, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), r = rnd(seedOf(p.id) + 3);
  g.fillStyle = S.layout === 'band' ? '#ffffff' : S.bg; g.fillRect(0, 0, W, H); paperGrain(g, W, H, r);
  g.strokeStyle = 'rgba(60,45,25,0.35)'; g.lineWidth = 1.2; g.beginPath();
  g.moveTo(0, 0); g.lineTo(W * 0.3, H / 2); g.lineTo(0, H); g.moveTo(W, 0); g.lineTo(W * 0.7, H / 2); g.lineTo(W, H); g.moveTo(W * 0.3, H / 2); g.lineTo(W * 0.7, H / 2); g.stroke();
  g.fillStyle = 'rgba(0,0,0,0.06)'; g.beginPath(); g.moveTo(0, 0); g.lineTo(W * 0.3, H / 2); g.lineTo(0, H); g.fill();
  if (S.layout === 'band') { g.fillStyle = S.accent; g.fillRect(0, 0, W, 10); g.fillRect(0, H - 10, W, 10); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; ptopCache.set(p.id, t); return t;
}
const texCache = new Map();
export function packagingTexture(p) {
  if (isTech(p)) return techFront(p);
  if (texCache.has(p.id)) return texCache.get(p.id);
  // a bag's art has the shape of its front (taller faces give the picture more room)
  const B = BAGS[p.id], face = bagFace(p), W = 256, H = B ? Math.round(W * face.h / face.w) : 256, E = H - 256;
  const c = document.createElement('canvas'); c.width = W * 2; c.height = H * 2;
  const g = c.getContext('2d'); g.scale(2, 2); // drawn at 2x for sharp print
  const r = rnd(seedOf(p.id));
  const brand = BRAND_FOR[p.id] || BRANDS[seedOf(p.id) % BRANDS.length];
  const S = BRAND_STYLE[brand];
  // background
  g.fillStyle = S.bg; g.fillRect(0, 0, W, H);
  if (S.layout === 'kraft') { for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(80,55,25,${r() * 0.12})`; g.fillRect(r() * W, r() * H, 1 + r() * 2, 1); } }
  if (S.layout === 'premium') { g.strokeStyle = S.accent; g.lineWidth = 2; g.strokeRect(8, 8, W - 16, H - 16); }
  // dairy cartons: gingham print on the top half, like classic milk cartons
  if (p.shape === 'carton') { const check = shade(p.id === 'milk' ? 0x2f5fb3 : p.id === 'cream' ? 0xc8272d : p.color === 0xffffff ? 0x2f5fb3 : p.color, p.id === 'milk' ? 1 : 0.8); g.fillStyle = check; for (let y = 0; y < 66; y += 12) for (let x = 0; x < W; x += 12) { g.globalAlpha = ((x + y) / 12) % 2 ? 0.85 : 0.35; g.fillRect(x, y, 12, 12); } g.globalAlpha = 1; }
  if (S.layout === 'wave') { const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#bcdcf6'); g.fillStyle = gr; g.fillRect(0, 0, W, H); g.fillStyle = 'rgba(43,123,208,0.18)'; for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(0, H * (0.75 + k * 0.08)); for (let x = 0; x <= W; x += 8) g.lineTo(x, H * (0.75 + k * 0.08) + Math.sin(x / 26 + k) * 8); g.lineTo(W, H); g.lineTo(0, H); g.fill(); } }
  if (S.layout === 'snack') { // crisps: a loud colour to the edges with a sunburst behind the picture
    const gr = g.createRadialGradient(W / 2, H * 0.42, 10, W / 2, H * 0.42, W * 0.9); gr.addColorStop(0, shade(new THREE.Color(S.bg).getHex(), 1.25)); gr.addColorStop(1, shade(new THREE.Color(S.bg).getHex(), 0.7)); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,210,60,0.22)'; for (let k = 0; k < 18; k++) { const a = k / 18 * Math.PI * 2; g.beginPath(); g.moveTo(W / 2, H * 0.42); g.lineTo(W / 2 + Math.cos(a) * W, H * 0.42 + Math.sin(a) * W); g.lineTo(W / 2 + Math.cos(a + 0.17) * W, H * 0.42 + Math.sin(a + 0.17) * W); g.fill(); }
  }
  if (B?.film === 'paper') paperGrain(g, W, H, r);
  if (S.layout === 'burst') { const gr = g.createRadialGradient(W / 2, H * 0.5, 10, W / 2, H * 0.5, W * 0.8); gr.addColorStop(0, '#2cc46c'); gr.addColorStop(1, '#0a6a36'); g.fillStyle = gr; g.fillRect(0, 0, W, H); }
  // product colour field behind the image
  const fieldTop = 70, fieldH = 116 + E * 0.75;
  if (B?.window) bagWindow(g, 14, fieldTop - 2, W - 28, fieldH + 4, B.window, r, B.film === 'frost'); // a clear window: the food itself
  else {
    const fg = g.createLinearGradient(0, fieldTop, 0, fieldTop + fieldH);
    const fc = B?.field ?? p.color; fg.addColorStop(0, shade(fc, 1.12)); fg.addColorStop(1, shade(fc, 0.72));
    g.fillStyle = fg;
    if (S.layout === 'band' || S.layout === 'clean') g.fillRect(0, fieldTop, W, fieldH);
    else if (S.layout !== 'snack') { g.beginPath(); g.ellipse(W / 2, fieldTop + fieldH / 2, W * 0.46, fieldH * 0.5, 0, 0, Math.PI * 2); g.fill(); }
    // the product image
    g.save(); g.beginPath(); g.rect(0, fieldTop - 20, W, fieldH + 22); g.clip();
    const motif = MOTIFS[p.id] || MOTIFS[MOTIF_FOR[p.id]];
    if (motif) { g.save(); g.translate(0, fieldTop - 72 + E * 0.375); motif(g, W, 230, r, MEAT_COL[p.id] || 0xa8322c); g.restore(); }
    else { shadow(g, W / 2, fieldTop + fieldH - 14, 50); ball(g, W / 2, fieldTop + fieldH / 2, 42, p.color); }
    g.restore();
  }
  // brand line
  g.textAlign = 'center'; g.textBaseline = 'middle';
  if (S.layout === 'band') { g.fillStyle = S.accent; g.fillRect(0, 0, W, 50); g.fillStyle = '#ffffff'; g.font = S.brandFont; g.fillText(brand.toUpperCase(), W / 2, 26); }
  else if (S.layout === 'snack') { g.font = S.brandFont; g.lineWidth = 5; g.strokeStyle = shade(new THREE.Color(S.bg).getHex(), 0.45); g.lineJoin = 'round'; g.strokeText(brand.toUpperCase(), W / 2, 34); g.fillStyle = S.accent; g.fillText(brand.toUpperCase(), W / 2, 34); }
  else { g.fillStyle = S.layout === 'dark' || S.layout === 'premium' ? S.accent : S.ink; g.font = S.brandFont; g.fillText(S.layout === 'premium' ? brand.toUpperCase() : brand, W / 2, 34); }
  if (S.layout === 'heritage') { g.strokeStyle = S.accent; g.lineWidth = 1.5; g.beginPath(); g.moveTo(40, 56); g.lineTo(W - 40, 56); g.stroke(); }
  // product name (fits the width; up to two lines)
  const name = S.layout === 'premium' || S.nameFont.includes('Playfair') ? p.name : p.name.toUpperCase();
  const words = name.split(' ');
  const lines = words.length > 2 ? [words.slice(0, Math.ceil(words.length / 2)).join(' '), words.slice(Math.ceil(words.length / 2)).join(' ')] : [name];
  g.fillStyle = S.ink;
  lines.forEach((ln, i) => {
    let size = lines.length > 1 ? 26 : 32;
    const font = () => `${S.nameWeight} ${size}px ${S.nameFont}, "Barlow", Arial, sans-serif`;
    g.font = font(); while (g.measureText(ln).width > W - 24 && size > 12) { size--; g.font = font(); }
    g.fillText(ln, W / 2, fieldTop + fieldH + 22 + i * (size + 1) - (lines.length > 1 ? 4 : 0));
  });
  // descriptor, size and barcode
  g.font = '600 12px Barlow, Arial, sans-serif'; g.fillStyle = S.layout === 'dark' || S.layout === 'premium' ? S.accent : S.accent;
  g.fillText(p.id === 'wine' ? 'RESERVE 2021' : DESCRIPTOR[p.cat] || '', W / 2, fieldTop - 9);
  g.font = '600 15px "Barlow Condensed", Arial, sans-serif'; g.fillStyle = S.ink; g.textAlign = 'left'; g.fillText(SIZE_FOR[p.id] || SIZES[p.shape] || '', 12, H - 18);
  // weight / count badge in the corner (a starburst on boxes and bags, a roundel on bottles)
  if (['box', 'bag', 'pouch', 'pack', 'flatbox'].includes(p.shape)) {
    const bx = W - 34, by = 84, rr = 24; g.fillStyle = S.layout === 'burst' ? '#ffd400' : S.accent; g.beginPath();
    for (let k = 0; k < 24; k++) { const a = k / 24 * Math.PI * 2, rad = k % 2 ? rr : rr * 0.82; g.lineTo(bx + Math.cos(a) * rad, by + Math.sin(a) * rad); } g.closePath(); g.fill();
    g.fillStyle = S.layout === 'burst' ? '#0a3a1e' : '#ffffff'; g.textAlign = 'center'; g.font = '700 11px "Barlow Condensed", Arial, sans-serif';
    const t = (SIZE_FOR[p.id] || SIZES[p.shape] || '').split(' · ')[0].split(' '); t.slice(0, 2).forEach((s, i) => g.fillText(s, bx, by - (t.length > 1 ? 5 : 0) + i * 11));
  }
  // Printed edge shading and a soft foil highlight, baked into the existing label atlas.
  const finish = g.createLinearGradient(0, 0, W, 0);
  finish.addColorStop(0, 'rgba(24,12,10,.19)');
  finish.addColorStop(.09, 'rgba(255,255,255,.04)');
  finish.addColorStop(.26, B?.film === 'paper' ? 'rgba(255,255,255,.05)' : 'rgba(255,255,255,.16)');
  finish.addColorStop(.42, 'rgba(255,255,255,0)');
  finish.addColorStop(.9, 'rgba(24,12,10,.02)');
  finish.addColorStop(1, 'rgba(24,12,10,.19)');
  g.fillStyle = finish; g.fillRect(0, 0, W, H);
  if (B?.film === 'frost') frostOver(g, W, H, r);
  if (B?.kind === 'standup') { g.strokeStyle = 'rgba(0,0,0,0.25)'; g.setLineDash([3, 2]); g.lineWidth = 1; g.beginPath(); g.moveTo(8, 7); g.lineTo(W - 8, 7); g.stroke(); g.setLineDash([]); } // where the zip runs
  g.fillStyle = '#fff'; g.fillRect(W - 74, H - 36, 62, 28); g.fillStyle = '#111';
  for (let i = 0, x = W - 70; x < W - 16; i++) { const bw = 1 + ((i * 7 + p.id.length) % 3); g.fillRect(x, H - 33, bw, 20); x += bw + 1 + (i % 2); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.wrapS = THREE.RepeatWrapping; // label bands repeat the art around
  texCache.set(p.id, t);
  return t;
}
// the side of a carton or bag: brand colour stripe, product name and small print
const sideCache = new Map();
function sideTexture(p) {
  if (isTech(p)) return techSide(p);
  if (sideCache.has(p.id)) return sideCache.get(p.id);
  const brand = BRAND_FOR[p.id] || BRANDS[seedOf(p.id) % BRANDS.length], S = BRAND_STYLE[brand];
  const W = 128, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = S.layout === 'burst' ? '#0f8a4a' : S.bg; g.fillRect(0, 0, W, H);
  if (BAGS[p.id]?.film === 'paper') { paperGrain(g, W, H, rnd(seedOf(p.id) + 4)); g.fillStyle = 'rgba(60,45,25,0.18)'; g.fillRect(W / 2 - 1, 34, 2, H - 34); } // the gusset's fold
  g.fillStyle = S.accent; g.fillRect(0, 0, W, 34);
  g.fillStyle = '#ffffff'; g.font = '700 16px "Barlow Condensed", Arial, sans-serif'; g.textAlign = 'center'; g.fillText(brand.toUpperCase(), W / 2, 23, W - 10);
  g.fillStyle = ['burst', 'dark', 'premium', 'snack'].includes(S.layout) ? '#e8e8e8' : '#3a3a3a';
  g.font = '700 12px Barlow, Arial, sans-serif'; g.fillText(p.cat === 'household' ? 'DIRECTIONS' : 'NUTRITION FACTS', W / 2, 54);
  g.fillRect(10, 60, W - 20, 1.5);
  g.font = '500 9px Barlow, Arial, sans-serif'; g.textAlign = 'left';
  const r = rnd(seedOf(p.id) + 5);
  for (let i = 0; i < 12; i++) { const y = 74 + i * 12; g.fillRect(10, y, 30 + r() * 50, 4); g.fillRect(W - 28, y, 18, 4); }
  g.fillRect(10, 222, W - 20, 1.5);
  g.font = '600 10px Barlow, Arial, sans-serif'; g.fillText('Best before: see top', 10, 240);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  sideCache.set(p.id, t); return t;
}
// ---- the back of a pack: a nutrition table per 100 g with %RI, the ingredients, how to store it and the barcode
// (household packs: directions and warnings). Typical values, close to real products of each kind.
//            kcal  fat   sat   carb  sugar fibre prot  salt
const NUTRI = {
  rice: [350, 0.6, 0.2, 78, 0.1, 1.3, 7.1, 0.01], chips: [536, 34, 3.1, 50, 0.6, 4.4, 6.5, 1.3], flour: [341, 1.4, 0.2, 71, 1.5, 3.1, 10, 0.01],
  sugar: [400, 0, 0, 100, 100, 0, 0, 0], fries: [150, 5, 0.5, 23, 0.5, 2.3, 2.3, 0.1], veggies: [65, 0.5, 0.1, 9.5, 3.8, 3.6, 3.1, 0.05],
  dumplings: [210, 6.5, 2.2, 29, 2.1, 1.6, 8.4, 1], cereal: [378, 0.9, 0.2, 84, 8, 3, 7, 1.1], pasta: [359, 1.5, 0.3, 72, 3.5, 3, 12.5, 0.01],
  cookies: [488, 23, 12, 63, 34, 2.5, 5.6, 0.6], chocolate: [535, 30, 18, 57, 56, 2.1, 7.3, 0.24], truffle: [365, 2.2, 0.5, 70, 3.2, 3.5, 13, 0.05],
  butter: [717, 81, 51, 0.6, 0.6, 0, 0.7, 1.5], eggs: [143, 9.9, 3.1, 0.7, 0.4, 0, 12.6, 0.36], cheese: [330, 26, 16, 1.5, 0.5, 0, 22, 1.8],
  pizza: [250, 9.5, 4.2, 30, 3.5, 2, 10.5, 1.2], fishsticks: [210, 9, 0.9, 19, 1.5, 1, 13, 0.8], popsicles: [85, 0, 0, 21, 19, 0.3, 0.2, 0.01],
  frozenmeat: [245, 18, 8, 3, 0.8, 0.5, 18, 1.1], sushi: [145, 2.5, 0.5, 25, 5, 0.6, 5.5, 1],
};
const NUTRI_CAT = { grocery: [380, 5, 1, 70, 10, 3, 9, 0.8], frozen: [180, 7, 2, 20, 3, 2, 9, 0.8], fridge: [200, 12, 7, 5, 4, 0, 15, 1], deli: [200, 10, 3, 15, 3, 1, 12, 1.2] };
const INGREDIENTS = {
  rice: 'Jasmine rice (100%).', chips: 'Potatoes, sunflower oil (34%), sea salt.', flour: 'Wheat flour, calcium carbonate, iron, niacin, thiamin.',
  sugar: 'Sugar (100%).', fries: 'Potatoes (95%), sunflower oil, dextrose.', veggies: 'Peas (30%), carrots (30%), sweetcorn (20%), green beans (20%).',
  dumplings: 'Wheat flour, pork (28%), cabbage, onion, water, soy sauce (soya, wheat), ginger, sesame oil.',
  cereal: 'Maize (88%), sugar, barley malt extract, salt, niacin, iron, vitamin B6, riboflavin, thiamin, folic acid.',
  pasta: 'Durum wheat semolina, water.', cookies: 'Wheat flour, chocolate chips (25%) (sugar, cocoa mass, cocoa butter), butter (milk), sugar, eggs, salt.',
  chocolate: 'Sugar, cocoa butter, whole milk powder, cocoa mass, emulsifier (soya lecithin), vanilla.', truffle: 'Durum wheat semolina, eggs (20%), black summer truffle (1.5%), salt.',
  butter: 'Cream (milk), salt (1.5%).', eggs: 'Free-range eggs.', cheese: 'Cheddar cheese (milk), salt, starter cultures, rennet.',
  pizza: 'Wheat flour, tomato (24%), mozzarella (milk) (18%), water, olive oil, yeast, salt, basil, oregano.',
  fishsticks: 'Alaska pollock (65%), breadcrumbs (wheat), sunflower oil, water, salt.', popsicles: 'Water, fruit juices from concentrate (30%), sugar, natural flavourings.',
  frozenmeat: 'Beef (95%), salt, onion, black pepper.', sushi: 'Cooked rice (rice, rice vinegar, sugar), salmon (fish) (18%), cucumber, avocado, nori seaweed.',
};
const DIRECTIONS = {
  washpowder: ['Normal soil: 75 ml per wash', 'Heavy soil or hard water: 110 ml', 'Hand wash: 35 ml in 5 L water', 'Washes well from 20 to 60 °C'],
  soap: ['Lather with warm water', 'Rinse off well', 'For external use only'],
};
const NUT_ROWS = [['Energy', 0], ['Fat', 1], ['of which saturates', 2, 1], ['Carbohydrate', 3], ['of which sugars', 4, 1], ['Fibre', 5], ['Protein', 6], ['Salt', 7]];
const RI = [2000, 70, 20, 260, 90, 0, 50, 6];
const STORE_LINE = { frozen: 'Keep frozen at -18 °C. Do not refreeze once thawed.', fridge: 'Keep refrigerated at 0-5 °C. Once opened, use within 3 days.', deli: 'Keep refrigerated at 0-5 °C. Eat on the day of purchase.' };
const fmtG = (v) => v === 0 ? '0 g' : v < 0.1 ? '<0.1 g' : (v < 10 ? v.toFixed(1) : Math.round(v)) + ' g';
function wrapText(g, text, x, y, maxW, lh, maxLines = 9) {
  let line = '', n = 0;
  for (const w of text.split(' ')) {
    const t = line ? line + ' ' + w : w;
    if (g.measureText(t).width > maxW && line) { if (n + 1 >= maxLines) { g.fillText(line + '…', x, y + n * lh); return n + 1; } g.fillText(line, x, y + n * lh); n++; line = w; } else line = t;
  }
  if (line) { g.fillText(line, x, y + n * lh); n++; }
  return n;
}
function barcode(g, x, y, w, h, seed) {
  const r = rnd(seed), digits = Array.from({ length: 13 }, (_, i) => i === 0 ? 5 : Math.floor(r() * 10));
  g.fillStyle = '#ffffff'; g.fillRect(x - 3, y - 3, w + 6, h + 13); g.fillStyle = '#111111';
  for (let bx = x; bx < x + w - 2;) { const bw = 0.8 + Math.floor(r() * 3) * 0.8; g.fillRect(bx, y, bw, h - (bx < x + 3 || bx > x + w - 6 || Math.abs(bx - x - w / 2) < 1.5 ? 0 : 4)); bx += bw + 0.8 + Math.floor(r() * 2) * 0.8; }
  g.font = '500 7px Barlow, Arial, sans-serif'; g.textAlign = 'center'; g.fillText(digits.join('').replace(/^(\d)(\d{6})(\d{6})$/, '$1 $2 $3'), x + w / 2, y + h + 5); g.textAlign = 'left';
}
function recycleMark(g, x, y, s, col) {
  g.strokeStyle = col; g.fillStyle = col; g.lineWidth = s * 0.14;
  for (let k = 0; k < 3; k++) {
    const a0 = -Math.PI / 2 + k * Math.PI * 2 / 3, a1 = a0 + Math.PI * 2 / 3 - 0.55;
    g.beginPath(); g.arc(x, y, s * 0.42, a0 + 0.25, a1); g.stroke();
    const ax = x + Math.cos(a1) * s * 0.42, ay = y + Math.sin(a1) * s * 0.42, t = a1 + Math.PI / 2;
    g.beginPath(); g.moveTo(ax + Math.cos(t) * s * 0.2, ay + Math.sin(t) * s * 0.2); g.lineTo(ax + Math.cos(a1) * s * 0.17, ay + Math.sin(a1) * s * 0.17); g.lineTo(ax - Math.cos(a1) * s * 0.17, ay - Math.sin(a1) * s * 0.17); g.closePath(); g.fill();
  }
}
const backCache = new Map();
function backTexture(p) {
  if (isTech(p)) return techBack(p);
  if (backCache.has(p.id)) return backCache.get(p.id);
  const face = bagFace(p), B = BAGS[p.id];
  const W = 256, H = Math.round(W * face.h / face.w), K = 2.5, c = document.createElement('canvas'); c.width = Math.round(W * K); c.height = Math.round(H * K);
  const g = c.getContext('2d'); g.scale(K, K);
  const brand = BRAND_FOR[p.id] || BRANDS[seedOf(p.id) % BRANDS.length], S = BRAND_STYLE[brand];
  g.fillStyle = S.layout === 'burst' ? '#0f8a4a' : S.bg; g.fillRect(0, 0, W, H);
  if (B?.film === 'paper') paperGrain(g, W, H, rnd(seedOf(p.id) + 6));
  if (B?.kind === 'pillow') { g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(W * 0.12, 0, 1.2, H); g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(W * 0.12 + 1.2, 0, 1, H); } // the long seam where the film overlaps
  const wide = W > H * 1.2, m = p.shape === 'bag' && B?.kind !== 'brick' ? 15 : 7, ink = '#1b1b1b', soft = '#6b6b6b';
  // brand strip
  const sh = wide ? 18 : 24; g.fillStyle = S.accent; g.fillRect(0, m, W, sh);
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 ${wide ? 12 : 15}px "Barlow Condensed", Arial, sans-serif`;
  g.fillText(brand.toUpperCase() + '  ·  ' + p.name.toUpperCase(), W / 2, m + sh / 2 + 1, W - 16);
  g.textBaseline = 'alphabetic';
  // white panel(s)
  const top = m + sh + 6, bottom = H - m - 2, panel = (x0, x1) => { g.fillStyle = '#ffffff'; g.beginPath(); g.roundRect(x0, top, x1 - x0, bottom - top, 5); g.fill(); };
  const colA = wide ? [7, W * 0.6] : [9, W - 9], colB = wide ? [W * 0.6 + 5, W - 7] : null;
  panel(...colA); if (colB) panel(...colB);
  let y = top + (wide ? 13 : 17);
  const x0 = colA[0] + 7, x1 = colA[1] - 7, household = p.cat === 'household';
  if (household) {
    g.fillStyle = ink; g.textAlign = 'left'; g.font = `700 ${wide ? 11 : 14}px "Barlow Condensed", Arial, sans-serif`; g.fillText('DIRECTIONS', x0, y);
    g.fillRect(x0, y + 4, x1 - x0, 1.5); y += wide ? 16 : 20;
    g.font = `500 ${wide ? 8 : 10}px Barlow, Arial, sans-serif`;
    (DIRECTIONS[p.id] || ['Use as directed', 'Store in a cool, dry place']).forEach((t, i) => {
      g.fillStyle = S.accent; g.beginPath(); g.arc(x0 + 5, y - 3, 5, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.font = `700 8px Barlow, Arial, sans-serif`; g.fillText(String(i + 1), x0 + 5, y);
      g.fillStyle = ink; g.textAlign = 'left'; g.font = `500 ${wide ? 8 : 10}px Barlow, Arial, sans-serif`; g.fillText(t, x0 + 14, y, x1 - x0 - 14); y += wide ? 12 : 15;
    });
    // warning: an orange diamond with an exclamation mark
    y += 6; const dx = x0 + 9; g.fillStyle = '#ffffff'; g.strokeStyle = '#d71920'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(dx, y - 9); g.lineTo(dx + 9, y); g.lineTo(dx, y + 9); g.lineTo(dx - 9, y); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = ink; g.font = '900 11px Barlow, Arial, sans-serif'; g.textAlign = 'center'; g.fillText('!', dx, y + 4); g.textAlign = 'left';
    g.font = `700 ${wide ? 8 : 9.5}px Barlow, Arial, sans-serif`; g.fillText('WARNING', dx + 14, y - 2);
    g.font = `500 ${wide ? 7.5 : 8.5}px Barlow, Arial, sans-serif`; wrapText(g, 'Causes serious eye irritation. Keep out of reach of children. If swallowed, call a doctor.', dx + 14, y + 9, x1 - dx - 14, 10, 3);
  } else {
    const N = NUTRI[p.id] || NUTRI_CAT[p.cat] || NUTRI_CAT.grocery, rowH = wide ? 10.5 : Math.min(14, Math.max(11, (H - 215) / 8));
    const fs = wide ? 7.5 : 9.5, cV = x1 - (wide ? 30 : 40), cR = x1;
    g.fillStyle = ink; g.textAlign = 'left'; g.font = `700 ${wide ? 10.5 : 13.5}px "Barlow Condensed", Arial, sans-serif`; g.fillText('NUTRITION INFORMATION', x0, y);
    g.fillRect(x0, y + 4, x1 - x0, 2); y += rowH + 2;
    g.font = `600 ${fs - 0.5}px Barlow, Arial, sans-serif`; g.fillText('Typical values', x0, y); g.textAlign = 'right'; g.fillText('per 100 g', cV, y); g.fillText('%RI*', cR, y);
    g.fillRect(x0, y + 3.5, x1 - x0, 1); y += rowH;
    NUT_ROWS.forEach(([label, k, sub]) => {
      g.textAlign = 'left'; g.font = `${sub ? 400 : 600} ${fs}px Barlow, Arial, sans-serif`; g.fillStyle = ink;
      g.fillText(label, x0 + (sub ? 8 : 0), y, cV - x0 - (wide ? 46 : 62));
      g.textAlign = 'right'; g.font = `500 ${fs}px Barlow, Arial, sans-serif`;
      const v = k === 0 ? `${Math.round(N[0] * 4.184)} kJ / ${N[0]} kcal` : fmtG(N[k]);
      g.fillText(v, cV, y); g.fillText(RI[k] ? Math.round(N[k] / RI[k] * 100) + '%' : '-', cR, y);
      g.fillStyle = k === 0 ? ink : '#cfcfcf'; g.fillRect(x0, y + 3.5, x1 - x0, k === 0 ? 1.2 : 0.7); y += rowH;
    });
    g.fillStyle = soft; g.textAlign = 'left'; g.font = `400 ${wide ? 6 : 7}px Barlow, Arial, sans-serif`;
    g.fillText('*Reference intake of an average adult (8400 kJ / 2000 kcal)', x0, y - 1, x1 - x0); y += wide ? 6 : 10;
    // ingredients and storage: under the table, or in the second panel on a wide pack
    let ix0 = x0, ix1 = x1;
    if (colB) { ix0 = colB[0] + 6; ix1 = colB[1] - 6; y = top + 13; }
    g.fillStyle = ink; g.font = `700 ${wide ? 8 : 9.5}px "Barlow Condensed", Arial, sans-serif`; g.fillText('INGREDIENTS', ix0, y); y += wide ? 9 : 11;
    g.font = `400 ${wide ? 7 : 8.5}px Barlow, Arial, sans-serif`;
    y += wrapText(g, INGREDIENTS[p.id] || 'See the front of the pack.', ix0, y, ix1 - ix0, wide ? 8.5 : 10.5, wide ? 6 : 4) * (wide ? 8.5 : 10.5) + 3;
    g.font = `600 ${wide ? 6.5 : 8}px Barlow, Arial, sans-serif`;
    y += wrapText(g, STORE_LINE[p.cat] || 'Store in a cool, dry place. Once opened, keep in an airtight container.', ix0, y, ix1 - ix0, wide ? 8 : 9.5, 3) * (wide ? 8 : 9.5);
  }
  // barcode, recycling mark and best-before box along the bottom
  const bxR = (colB || colA)[1] - 7, bw = wide ? 56 : 72, bh = wide ? 18 : 24;
  barcode(g, bxR - bw, bottom - bh - 14, bw, bh, seedOf(p.id) + 9);
  const lx = (colB || colA)[0] + (wide ? 14 : 18), ly = bottom - (wide ? 16 : 22);
  recycleMark(g, lx, ly, wide ? 16 : 20, '#3a8a3a');
  g.fillStyle = soft; g.font = `600 ${wide ? 6.5 : 7.5}px Barlow, Arial, sans-serif`; g.textAlign = 'left';
  g.fillText('Best before:', lx + (wide ? 12 : 16), ly - 2); g.fillText('see top of pack', lx + (wide ? 12 : 16), ly + 7);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  backCache.set(p.id, t); return t;
}
// the pressed ridges of a crimped seal: one ridge per tile (see crimpSeal), a slight shine on their crests
const crimpMaps = () => bake('crimp', 16, 8, (u, v, o) => { const r = Math.sin(u * Math.PI) ** 2; o[0] = o[1] = o[2] = 0.86 + 0.14 * r; o[3] = r * 0.9; o[4] = 0.45 - r * 0.15; }, 4, true);
function sealColour(p) {
  const brand = BRAND_FOR[p.id] || BRANDS[seedOf(p.id) % BRANDS.length], S = BRAND_STYLE[brand];
  return new THREE.Color(S.layout === 'burst' ? '#0f8a4a' : S.layout === 'band' ? S.accent : S.bg);
}
// the top of a toilet-roll pack: roll ends seen through the wrap
let rollsTex = null;
function rollsTexture() {
  if (rollsTex) return rollsTex;
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#dfe8f0'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) { const x = 44 + i * 84, y = 64 + j * 128; ball(g, x, y, 40, 0xf7f7f4, 0.08); g.fillStyle = '#c9b48e'; g.beginPath(); g.arc(x, y, 13, 0, Math.PI * 2); g.fill(); g.fillStyle = '#8a7350'; g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(0, 0, 256, 256);
  rollsTex = new THREE.CanvasTexture(c); rollsTex.colorSpace = THREE.SRGBColorSpace; return rollsTex;
}
// small product picture for the interface (data URL of the packaging art)
export function productThumb(p) { if (isTech(p)) return techThumb(p); const t = packagingTexture(p); return t.image.toDataURL ? t.image.toDataURL('image/png') : ''; }

// ---------------------------------------------------------------- painted surfaces (fresh food and bread)
function hash2(x, y, s) { let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; }
function vn(x, y, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fb(x, y, oct = 4, s = 0) { let t = 0, a = 0.5, n = 0; for (let i = 0; i < oct; i++) { t += vn(x, y, s + i * 31) * a; n += a; a *= 0.5; x *= 2.03; y *= 2.03; } return t / n; }
// noise that wraps around u (for round fruit: no seam where the texture closes)
const fbU = (u, v, fu, fv, oct, s) => fb(u * fu, v * fv, oct, s) * (1 - u) + fb((u - 1) * fu, v * fv, oct, s) * u;
const rgb = (c) => { const k = new THREE.Color(c); return [k.r, k.g, k.b]; }; // linear
const mixc = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const texCache2 = new Map();
// fn(u, v, out) fills out = [r, g, b, height, roughness] (colour in sRGB 0..1); gives colour, normal and roughness maps
function bake(key, W, H, fn, strength = 2, wrap = false) {
  if (texCache2.has(key)) return texCache2.get(key);
  const N = W * H, col = new Uint8ClampedArray(N * 4), rough = new Uint8ClampedArray(N * 4), nor = new Uint8ClampedArray(N * 4), hgt = new Float32Array(N), o = [0, 0, 0, 0, 0.8];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    o[3] = 0; o[4] = 0.8; fn((x + 0.5) / W, 1 - (y + 0.5) / H, o);
    const i = y * W + x, k = i * 4;
    col[k] = clamp01(o[0]) * 255; col[k + 1] = clamp01(o[1]) * 255; col[k + 2] = clamp01(o[2]) * 255; col[k + 3] = 255;
    rough[k] = rough[k + 1] = rough[k + 2] = clamp01(o[4]) * 255; rough[k + 3] = 255;
    hgt[i] = o[3];
  }
  const h = (xx, yy) => wrap ? hgt[((yy + H) % H) * W + (xx + W) % W] : hgt[Math.min(H - 1, Math.max(0, yy)) * W + Math.min(W - 1, Math.max(0, xx))];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const nx = (h(x - 1, y) - h(x + 1, y)) * strength, ny = (h(x, y + 1) - h(x, y - 1)) * strength, l = Math.hypot(nx, ny, 1), k = (y * W + x) * 4;
    nor[k] = (nx / l * 0.5 + 0.5) * 255; nor[k + 1] = (ny / l * 0.5 + 0.5) * 255; nor[k + 2] = (1 / l * 0.5 + 0.5) * 255; nor[k + 3] = 255;
  }
  const tex = (data, srgb) => {
    const c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').putImageData(new ImageData(data, W, H), 0, 0);
    const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
  };
  const out = { map: tex(col, true), roughnessMap: tex(rough, false), normalMap: tex(nor, false) };
  texCache2.set(key, out);
  return out;
}

// ---- bread: the crust, painted texel by texel at the matching point of the loaf (see breadAt)
// colours are given in sRGB and used in linear (the canvas is converted back by toSRGB)
const LOOK = {
  // farmhouse loaf: deep brown, roasted ridges, opened cuts with dark ears, patches of flour
  loaf: { top: rgb(0x6f3813), mid: rgb(0x94531f), side: rgb(0xb7783a), foot: rgb(0xd2a061), ear: rgb(0x341707),
    grigne: rgb(0xdcab64), grigneDeep: rgb(0xa86a2c), flour: rgb(0xeee8dc), flourAmt: 0.65, crackle: 0.8, blister: 0.6, rough: 0.6, seed: 1 },
  // crusty white roll: golden, a single cut, a light dusting
  bun: { top: rgb(0x9a5421), mid: rgb(0xae6a2d), side: rgb(0xca934f), foot: rgb(0xdfba80), ear: rgb(0x55290c),
    grigne: rgb(0xe3bb78), grigneDeep: rgb(0xbc8443), flour: rgb(0xefe9de), flourAmt: 0.3, crackle: 0.45, blister: 0.4, rough: 0.5, seed: 4 },
  // baguette: golden crust, fine crackle and little blisters, six open grignes with sharp dark ears
  stick: { top: rgb(0x96501a), mid: rgb(0xae6c2a), side: rgb(0xc78f4a), foot: rgb(0xd9a866), ear: rgb(0x4f240a),
    grigne: rgb(0xe2b46e), grigneDeep: rgb(0xb47633), flour: rgb(0xefe9de), flourAmt: 0.05, crackle: 0.55, blister: 0.5, rough: 0.48, seed: 7 },
};
// x, z: where on the loaf (for the cuts); nx, nz: the unrolled surface (for noise: no stretching down the sides);
// yn: height over the top (1 top, 0 widest point, < 0 underneath)
function crustPixel(o, x, z, nx, nz, yn, cuts, L) {
  const s = L.seed, tb = 1 - smooth(0.12, 0.85, yn);              // 0 on top, 1 down the sides
  let c = tb < 0.5 ? mixc(L.top, L.mid, tb * 2) : mixc(L.mid, L.side, (tb - 0.5) * 2);
  c = mixc(c, L.foot, smooth(0.14, -0.1, yn));                     // the paler foot, where the dough spread
  const n1 = fb(nx * 55 + s, nz * 55, 4, 1), n2 = fb(nx * 170, nz * 170 + s, 3, 2);
  const k = 0.8 + 0.38 * n1; c = [c[0] * k, c[1] * k, c[2] * k];  // uneven browning
  c = mixc(c, L.ear, smooth(0.6, 0.8, fb(nx * 26, nz * 26 + s, 3, 3)) * (1 - tb) * 0.5); // roasted patches on top
  // fine crackle: a net of thin dark lines, mostly on top
  const cr = Math.abs(fb(nx * 95 + s, nz * 95, 3, 4) - 0.5), crack = (1 - smooth(0, 0.013, cr)) * (1 - tb * 0.6) * L.crackle;
  c = mixc(c, L.ear, crack * 0.25);
  // tiny blisters: raised bubbles with darker tops
  const bl = smooth(0.76, 0.95, vn(nx * 430, nz * 430, 9 + s)) * L.blister;
  c = mixc(c, L.ear, bl * 0.12);
  let height = n1 * 0.8 + n2 * 0.3 - crack * 0.6 + bl * 0.45, rough = L.rough + n2 * 0.15 + crack * 0.15, open = 0;
  const onTop = smooth(0.3, 0.6, yn);
  if (onTop > 0) for (const ct of cuts) {
    const dx = x - ct.x, dz = z - ct.z, t = dx * ct.dx + dz * ct.dz, sd = dx * -ct.dz + dz * ct.dx;
    if (Math.abs(t) > ct.hl * 1.05) continue;
    const along = Math.max(0, 1 - (t / ct.hl) ** 2), wc = ct.w * Math.pow(along, 0.6) * 1.15;
    if (Math.abs(sd) < wc) {                                    // the opened cut: paler, torn fibres running along it
      const inside = 1 - Math.abs(sd) / wc, fib = vn(t * 900, sd * 2600, 21) * 0.6 + vn(t * 2200, sd * 6000, 22) * 0.4;
      let g = mixc(L.grigneDeep, L.grigne, Math.pow(inside, 0.6) * (0.7 + 0.5 * fib));
      g = mixc(g, L.mid, (1 - inside) * 0.4);
      c = mixc(c, g, onTop); height = lerp(height, -1.8 * Math.pow(inside, 0.4) + fib * 0.6, onTop); rough = 0.85; open = 1;
    } else if (sd > 0 && sd < wc + 0.005) {                       // the ear: a raised, crisp, darker lip
      const e = 1 - (sd - wc) / 0.005; c = mixc(c, L.ear, e * 0.85 * along * onTop); height += e * 1.4 * along * onTop; rough = 0.42;
    } else if (sd < 0 && sd > -wc - 0.002) { c = mixc(c, L.ear, 0.35 * along * onTop); height -= 0.3 * onTop; }
  }
  // flour: patchy, mostly on top, and missing from the cuts (they opened after the dusting)
  const fl = smooth(0.48, 0.7, fb(nx * 18 + 5 + s, nz * 18, 4, 6)) * (1 - tb * 0.8) * L.flourAmt * (open ? 0.08 : 1);
  const speck = vn(nx * 900, nz * 900, 7 + s) > 0.9 ? 0.5 * L.flourAmt * (1 - tb * 0.7) : 0;
  const f = clamp01(fl + speck); c = mixc(c, L.flour, f); rough = lerp(rough, 0.97, f); height += f * 0.25;
  o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; o[3] = height; o[4] = rough;
}
// colours above are linear: the canvas is sRGB
const toSRGB = (o) => { for (let i = 0; i < 3; i++) o[i] = o[i] <= 0.0031308 ? o[i] * 12.92 : 1.055 * Math.pow(o[i], 1 / 2.4) - 0.055; };
const CRO = { pale: rgb(0xd9a55e), dark: rgb(0x8f4914), layer: rgb(0xf0d29a), ear: rgb(0x4a220a) };
const BREAD_TEX = { loaf: [512, 256], bun: [256, 256], stick: [1024, 160] };
export function breadMaps(kind) {
  if (BREAD[kind]) {
    const d = D[kind], P = new V3(), sc = BREAD_TH / (Math.PI / 2);
    const top0 = d.h * BREAD[kind].hk, ax = (d.w / 2 + top0) * 0.85 * sc, az = (d.d / 2 + top0) * 0.85 * sc;
    return bake('bread-' + kind, BREAD_TEX[kind][0], BREAD_TEX[kind][1], (u, v, o) => {
      const px = 2 * u - 1, pz = 2 * v - 1, r = Math.min(1, Math.hypot(px, pz)), ph = Math.atan2(pz, px), th = r * BREAD_TH;
      const top = breadAt(kind, Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph), P);
      crustPixel(o, P.x, P.z, px * ax, pz * az, P.y / top, BREAD_CUTS[kind], LOOK[kind]);
      const grain=vn(u*178,v*169,83),f=1-.18*smooth(.68,.92,grain)-.14*smooth(.64,.9,vn(u*21,v*15,81));
      o[0]*=f; o[1]*=f*f; o[2]*=f*f;
      toSRGB(o);
    }, 2.2);
  }
  // croissant: u runs along the crescent, v around it (0 = top). Seven rolled segments: glossy, egg-washed
  // golden-brown ridges, paler creases where the layers show
  return bake('bread-croissant', 512, 128, (u, v, o) => {
    const NSEG = 7, sp = u * NSEG, f = sp - Math.floor(sp), crease = 1 - smooth(0, 0.16, Math.min(f, 1 - f));
    const top = Math.cos(v * Math.PI * 2) * 0.5 + 0.5, env = Math.sin(Math.PI * u);
    let c = mixc(CRO.pale, CRO.dark, clamp01(top * (1 - crease * 0.7) * (0.55 + 0.45 * env)));
    const layers = 0.5 + 0.5 * Math.sin(f * Math.PI * 2 * 9 + fb(u * 40, v * 8, 2, 3) * 3);
    c = mixc(c, CRO.layer, crease * layers * 0.55);
    const n = fb(u * 90, v * 30, 4, 5), k = 0.9 + 0.2 * n; c = [c[0] * k, c[1] * k, c[2] * k];
    c = mixc(c, CRO.ear, smooth(0.65, 0.8, fb(u * 30, v * 12, 3, 6)) * top * 0.35);
    o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; o[3] = (1 - crease) * 1.2 + layers * crease * 0.5 + n * 0.5; o[4] = lerp(0.38, 0.75, crease); toSRGB(o);
  }, 2.5);
}

// ---- fresh food
function paint(key, W, H, fn, wrap = true) {
  if (texCache2.has(key)) return texCache2.get(key);
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), img = g.createImageData(W, H), o = [0, 0, 0];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { fn((x + 0.5) / W, 1 - (y + 0.5) / H, o); toSRGB(o); const k = (y * W + x) * 4; img.data[k] = clamp01(o[0]) * 255; img.data[k + 1] = clamp01(o[1]) * 255; img.data[k + 2] = clamp01(o[2]) * 255; img.data[k + 3] = 255; }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  texCache2.set(key, t); return t;
}
// A separate colour layer keeps the peel pattern independent of the store lighting.
function fruitSkin(p) {
  const base = rgb(p.color);
  return paint('skin-' + p.id, 384, 192, (u, v, o) => {
    const patches = fbU(u,v,6,4,3,52);
    const pores = fbU(u,v,85,48,2,53);
    let c = base.map(x => x * ((0.5 + patches * 0.62 + pores * 0.34) * (0.54 + 0.46 * Math.sin(Math.PI*v))));
    if (p.id === 'bananas') {
      c = mixc(c, [0.22,0.35,0.025], smooth(0.83,1,Math.abs(2*v-1)) * 0.6);
      c = mixc(c, [0.17,0.055,0.012], smooth(0.7,0.87,pores) * 0.84);
    } else if (p.id === 'tomatoes') {
      c = mixc(c,[.44,.012,.007],.33);
      const shoulder=smooth(.64,.96,v+.04*Math.sin(u*44));
      c=mixc(c,[.65,.42,.045],shoulder*patches*.84);
      c=mixc(c,[1,.51,.19],smooth(.73,.9,pores)*.23);
    } else {
      c = mixc(c,[1,0.56,0.08], smooth(0.63,0.84,pores) * 0.48);
    }
    if(p.id==='oranges')c=mixc(c,[.79,.16,.006],.25+pores*.20);
    o[0]=c[0]; o[1]=c[1]; o[2]=c[2];
  });
}
// apple skin: streaks running stem to base, a yellow-green flush, pale freckles
const appleTex = (col) => paint('apple' + col, 512, 512, (u, v, o) => {
  const b = rgb(col), s = fbU(u, v, 30, 2.2, 3, 11), fl = fbU(u, v, 4, 1.5, 3, 12);
  let c = mixc(b, [b[0] * 0.55, b[1] * 0.5, b[2] * 0.5], s * 0.8);
  c = mixc(c, [0.75, 0.62, 0.12], smooth(0.62, 0.85, fl) * 0.45 + smooth(0.86, 1, v) * 0.35);
  const stripe = Math.sin(194 * u + 14 * fl + 5 * s);
  c = mixc(c,[0.28,0.006,0.008],smooth(0.12,1,stripe)*s*0.85);
  c = mixc(c,[1,0.45,0.028],smooth(0.5,0.87,fl)*0.56);
  if (vn(u * 113, v * 72, 13) > 0.89) c = mixc(c, [0.95, 0.85, 0.55], 0.22);
  o[0] = c[0]; o[1] = c[1]; o[2] = c[2];
});
const POT = { dark: rgb(0x8f6638), light: rgb(0xbf9862), eye: rgb(0x4d3119) }, SAL = { a: rgb(0x6e1214), b: rgb(0x9a2326) };
const potatoTex = () => paint('potato', 128, 128, (u, v, o) => {
  const n = fbU(u, v, 8, 6, 4, 31), d = fbU(u, v, 40, 30, 2, 32);
  let c = mixc(POT.dark, POT.light, n); c = mixc(c, POT.eye, smooth(0.62, 0.72, d) * 0.7);
  o[0] = c[0]; o[1] = c[1]; o[2] = c[2];
});
const bumpTex = (key, fn, rep) => { const t = paint(key, 128, 128, (u, v, o) => { const k = fn(u, v); o[0] = o[1] = o[2] = k; }); t.colorSpace = THREE.NoColorSpace; t.repeat.set(rep, rep); return t; };
const dimples = () => bumpTex('dimples', (u, v) => 0.6 - smooth(0.62, 0.8, vn(u * 48, v * 48, 41)) * 0.5 + vn(u * 160, v * 160, 42) * 0.1, 3);
const pebbles = () => bumpTex('pebbles', (u, v) => 0.3 + smooth(0.35, 0.75, vn(u * 36, v * 36, 51)) * 0.5 + vn(u * 120, v * 120, 52) * 0.2, 3);
// meat: marbled flesh (planar from above), mince, salami, cheese with holes
// ---- the butcher and cheese counters: colour, relief (normal map) and wetness, painted per product
const MC = { fat: rgb(0xf3ead8), fatY: rgb(0xe6d09c), silver: rgb(0xdcc9c3), bone: rgb(0xeee3cd), boneDark: rgb(0xcab590), marrow: rgb(0xa94a40),
  minceDark: rgb(0x560c16), minceLight: rgb(0xa42a36), minceFat: rgb(0xeed2cc), parsley: rgb(0x3b7a29), onion: rgb(0xece4d2),
  chickLight: rgb(0xf3b9a8), chickDark: rgb(0xd88473), chickWhite: rgb(0xf5e3dc), chickFat: rgb(0xf2dc9a) };
const scl = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
// T-bone: the stem of the T between the two muscles, the bar of the T (the vertebra) along the back
function boneMask(C, x, z) {
  const bx = C.rx * 0.12, zb = -C.rz * 0.64;
  const stem = (1 - smooth(0.0048, 0.0058, Math.abs(x - bx))) * smooth(zb - 0.002, zb, z);
  const bar = (1 - smooth(0.0058, 0.007, Math.abs(z - (zb - 0.006)))) * (1 - smooth(0.044, 0.05, Math.abs(x - bx)));
  return { m: Math.max(stem, bar), spongy: bar * (1 - smooth(0.002, 0.0045, Math.abs(z - (zb - 0.006)))) };
}
const PAINT = {
  // a steak or chop: muscle with bundles, fibre ends and marbling; a creamy fat cap on one side; a dark cut edge
  steak(o, C, side, a, e, x, z, y) {
    const sd = C.seed, base = rgb(C.base), dark = scl(base, 0.62), light = mixc(base, rgb(0xc4283c), 0.3), fatC = C.fatCol ? rgb(C.fatCol) : MC.fat;
    const fw = winA(a, C.fat, 0.35), capT = C.cap * fw * (0.7 + 0.6 * fb(a * 2.2 + sd, 0.5, 2, 131));
    let c, h, rough;
    if (!side) {
      if (e < capT) {                                                  // the fat cap
        const t = e / capT, n = fb(x * 170 + sd, z * 170, 3, 132);
        c = mixc(MC.fatY, fatC, clamp01(smooth(0, 0.7, t) * 0.8 + n * 0.2)); h = 0.55 + n * 0.35; rough = 0.55;
        if (capT - e < 0.0012) { c = mixc(c, MC.silver, 0.55); h -= 0.3; }  // the thin skin between fat and meat
      } else {
        const bund = fb(x * 80 + sd, z * 80, 3, 133), grain = vn(x * 1500, z * 1500, 134), patch = fb(x * 28, z * 28 + sd, 2, 135);
        c = scl(mixc(dark, light, clamp01(0.15 + bund * 0.55 + patch * 0.35)), 0.9 + grain * 0.16);
        // marbling: a web of fat veins that thicken and thin out, finer threads between them, and small flecks.
        // |noise - 0.5| is small along winding lines; the threshold sets how much of the face turns to fat (wagyu: a lace)
        const M = C.marb, wv = 0.45 + 0.9 * fb(x * 24 + 9, z * 24 - sd, 2, 138);
        const v1 = Math.abs(fb(x * 40 + sd, z * 40, 4, 136) - 0.5), v2 = Math.abs(fb(x * 100, z * 100 + sd, 3, 137) - 0.5);
        const t1 = 0.0115 * Math.min(M, 1.15) * wv, t2 = 0.008 * Math.min(M, 1.4) * wv, t3 = 0.007 * Math.max(0, M - 0.8) * wv;
        let marb = Math.max(1 - smooth(t1 * 0.55, t1, v1), (1 - smooth(t2 * 0.5, t2, v2)) * 0.85);
        if (t3 > 0) marb = Math.max(marb, (1 - smooth(t3 * 0.5, t3, Math.abs(fb(x * 210 + 4, z * 210, 2, 148) - 0.5))) * 0.8);   // wagyu: a fine lace between the veins
        marb = Math.max(marb, smooth(0.95 - 0.015 * M, 0.985 - 0.01 * M, vn(x * 300 + sd, z * 300, 139)) * 0.8);
        if (C.kernel) {                                                 // ribeye: the eye of fat, and the seam round the cap
          const kd = Math.hypot((x + C.rx * 0.16) / 0.013, (z + C.rz * 0.05) / 0.009) * (0.75 + fb(x * 110, z * 110, 2, 145) * 0.5);
          marb = Math.max(marb, 1 - smooth(0.7, 1, kd));
          const seam = Math.abs(Math.hypot(x + C.rx * 0.95, z + C.rz * 0.1) - C.rx * 0.72 + (fb(x * 60, z * 60, 2, 146) - 0.5) * 0.01);
          const sw = 0.0012 + 0.0024 * fb(x * 45, z * 45 + 3, 2, 147);
          marb = Math.max(marb, (1 - smooth(sw * 0.5, sw, seam)) * smooth(C.rx * 0.1, -C.rx * 0.05, x));
        }
        marb = clamp01(marb);
        c = mixc(c, mixc(fatC, MC.fatY, 0.15 + 0.3 * (1 - marb)), marb * 0.95);
        h = bund * 0.5 + grain * 0.18 + marb * 0.35; rough = 0.38 + marb * 0.12;
        c = mixc(c, scl(c, 0.72), (1 - smooth(0, 0.0035, e)) * 0.45);   // the cut edge has darkened a little in the air
      }
    } else {                                                           // the sides: grain through the thickness, the fat cap as a band
      const sa = a * (C.rx + C.rz) * 0.5, fatSide = smooth(0.0015, 0.0035, capT);
      const fib = vn(sa * 1700, y * 70, 141) * 0.6 + vn(sa * 3400, y * 140, 142) * 0.4;
      c = mixc(dark, light, 0.22 + fib * 0.4);
      c = mixc(c, fatC, smooth(0.35, 0.8, 1 - Math.abs(fb(sa * 70 + sd, y * 260, 3, 143) - 0.5) / (0.004 + 0.006 * C.marb)) * Math.min(1, C.marb) * 0.8);
      const n = fb(sa * 160, y * 700, 3, 144);
      c = mixc(c, mixc(MC.fatY, fatC, 0.5 + n * 0.5), fatSide);
      h = lerp(fib * 0.6, 0.5 + n * 0.3, fatSide); rough = lerp(0.42, 0.55, fatSide);
      c = mixc(c, scl(c, 0.7), (1 - smooth(0, C.h * 0.25, y)) * 0.35);  // wetter and darker where it lies in the tray
    }
    if (C.bone) {                                                      // T-bone: ivory bone, spongy and reddish in the vertebra
      const k = side ? 0.97 : 1, b = boneMask(C, x * k, z * k);
      if (b.m > 0) {
        const n = vn(x * 900 + y * 500, z * 900, 138);
        const bc = mixc(mixc(MC.boneDark, MC.bone, 0.4 + n * 0.6), MC.marrow, b.spongy * (0.4 + 0.5 * vn(x * 1400, z * 1400 + y * 900, 139)));
        c = mixc(c, bc, b.m); h = lerp(h, 0.9 + n * 0.3 - b.spongy * 0.4, b.m); rough = lerp(rough, 0.62, b.m);
      }
    }
    o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; o[3] = h; o[4] = rough;
  },
  // chicken breast: pale pink, fine fibres running along the fillet, a translucent sheen, bits of yellow fat at the rim
  chicken(o, C, side, a, e, x, z, y) {
    const th = 0.35, al = side ? a * (C.rx + C.rz) * 0.5 : x * Math.cos(th) + z * Math.sin(th), ac = side ? y : -x * Math.sin(th) + z * Math.cos(th);
    const fib = vn(al * 140, ac * 2400, 151) * 0.6 + vn(al * 280, ac * 4800, 152) * 0.4, patch = fb(x * 38 + 3, z * 38 + y * 50, 3, 153);
    let c = mixc(MC.chickDark, MC.chickLight, clamp01(0.2 + patch * 0.65 + (fib - 0.5) * 0.3));
    c = mixc(c, MC.chickWhite, smooth(0.66, 0.82, fb(x * 22 + 7, z * 22 + y * 40, 3, 154)) * 0.25);
    if (!side) {
      c = mixc(c, MC.chickFat, (1 - smooth(0, 0.0035, e)) * smooth(0.55, 0.72, fb(a * 3.2, 1.7, 2, 155)) * 0.75);
      const t = Math.abs(z - C.rz * 0.35 - (x - C.rx * 0.2) * 0.12);   // the white sinew of the tenderloin
      c = mixc(c, MC.chickWhite, (1 - smooth(0.0008, 0.0022, t)) * 0.7 * smooth(-C.rx * 0.2, C.rx * 0.1, x));
    }
    o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; o[3] = patch * 0.5 + fib * 0.35; o[4] = 0.32;
  },
  mince(o, C, side, a, e, x, z, y) { minceAt(o, side ? a * (C.rx + C.rz) * 0.5 : x, side ? y : z, 0, C.seed, 0.45); },
};
// ground meat: short worm-like strands from the grinder, specks of fat, dark crevices (with parsley and onion for kebabs)
function minceAt(o, x, z, parsley = 0, sd = 0, fatAmt = 1) {
  const w = fb(x * 40 + sd, z * 40, 2, 161) * 5;
  const ridge = (1 - Math.abs(2 * vn(x * 330 + w, z * 330 - w, 162) - 1)) * 0.65 + (1 - Math.abs(2 * vn(x * 650 - w, z * 650 + w, 163) - 1)) * 0.35;
  let c = mixc(MC.minceDark, MC.minceLight, smooth(0.3, 0.92, ridge));
  const fat = smooth(0.72 + (1 - fatAmt) * 0.1, 0.86 + (1 - fatAmt) * 0.08, vn(x * 520 + sd, z * 520, 164)); c = mixc(c, MC.minceFat, fat * 0.85);
  if (parsley) {
    c = mixc(c, [c[0] * 0.86, c[1] * 0.74, c[2] * 0.58], 0.3 * parsley);                         // spices: browner
    c = mixc(c, MC.parsley, smooth(0.8, 0.88, vn(x * 760 + 5, z * 760, 165)) * parsley);
    c = mixc(c, MC.onion, smooth(0.86, 0.93, vn(x * 640, z * 640 + 9, 166)) * 0.7 * parsley);
  }
  o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; o[3] = ridge + fat * 0.3; o[4] = 0.5 - ridge * 0.12;
}
// the painting of one cut (see cutSlab for its uv)
function cutMaps(id) {
  const C = CUTS[id], P = PAINT[C.paint || 'steak'];
  return bake('cut-' + id, 256, 256, (u, v, o) => {
    if (v > 0.285) {
      const x = (u - 0.5) * 2 * C.rx * CUT_K, z = ((Math.max(v, 0.3) - 0.3) / 0.7 - 0.5) * 2 * C.rz * CUT_K;
      let a = Math.atan2(z / C.rz, x / C.rx); if (a < 0) a += Math.PI * 2;
      const r = C.R(a), rr = Math.hypot(C.rx * r * Math.cos(a), C.rz * r * Math.sin(a)), s = Math.hypot(x / C.rx, z / C.rz) / r;
      P(o, C, false, a, Math.max(0, (1 - s) * rr), x, z, C.h);
      const fibres=.92+.08*Math.sin(313*u+49*v+9*vn(u*7,v*7,152))*.6+.08*vn(u*163,v*183,101);
      o[0]*=fibres;o[1]*=fibres;o[2]*=fibres;
      toSRGB(o);
    } else {
      const a = u * Math.PI * 2, r = C.R(a);
      P(o, C, true, a, 0, C.rx * r * Math.cos(a), C.rz * r * Math.sin(a), Math.min(1, v / 0.27) * C.h); toSRGB(o);
    }
  }, 2.6);
}
const minceMaps = (id) => id === 'kebabs'
  ? bake('mince-kebabs', 256, 128, (u, v, o) => { minceAt(o, u * 0.084, v * 0.066, 1, 2); toSRGB(o); }, 3)   // the tube: along x around
  : bake('mince-' + id, 256, 256, (u, v, o) => { minceAt(o, u * 0.18, v * 0.123, 0, 1); toSRGB(o); }, 3);
// cheese: the paste of a cut face (u, v over the face), with the rind showing at its edges
const CH = { gouda: rgb(0xf3cb52), goudaDeep: rgb(0xe2a932), goudaRind: rgb(0xe9c062), wax: rgb(0xb8231d), crystal: rgb(0xfbf1d2),
  blue: rgb(0xf6edd2), vein: rgb(0x245a6c), vein2: rgb(0x4f8a84), pocket: rgb(0x173440), blueRind: rgb(0xcbbf9f),
  ched: rgb(0xf09c27), chedDeep: rgb(0xd77f18), chedCrystal: rgb(0xfde6b8) };
const PASTE = {
  gouda: { W: 0.133, H: 0.08, fn(o, x, y, er, holes) {
    let c = scl(mixc(CH.goudaDeep, CH.gouda, 0.5 + fb(x * 35, y * 35, 3, 171) * 0.5), 1), h = fb(x * 200, y * 200, 3, 173) * 0.4, rough = 0.62;
    const grain = vn(x * 900, y * 900, 172); c = scl(c, 0.96 + grain * 0.07); h += grain * 0.25;
    for (const [hx, hy, hr] of holes) { const d = Math.hypot(x - hx, (y - hy) * 1.15) / hr; if (d < 1) { const k = 1 - d * d; c = mixc(c, scl(CH.goudaDeep, 0.6 + (y - hy) / hr * 0.15), smooth(0, 0.35, k)); h -= k * 1.6; rough = 0.5; } }
    if (vn(x * 1300, y * 1300, 174) > 0.93) { c = mixc(c, CH.crystal, 0.7); h += 0.3; }          // crystals of an aged gouda
    c = mixc(c, CH.goudaRind, 1 - smooth(0.0018, 0.0034, er)); c = mixc(c, CH.wax, 1 - smooth(0.0008, 0.0014, er)); if (er < 0.0014) { rough = 0.35; h += 0.4; }
    o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; o[3] = h; o[4] = rough;
  }, holes: 9, hole: [0.0018, 0.0045] },
  bluecheese: { W: 0.119, H: 0.062, fn(o, x, y, er) {
    let c = mixc(CH.blue, scl(CH.blue, 0.92), fb(x * 30, y * 30, 3, 181));
    const v1 = Math.abs(fb(x * 55 + 3, y * 55, 4, 182) - 0.5), v2 = Math.abs(fb(x * 110, y * 110 + 5, 3, 183) - 0.5);
    // the mould grows along channels in the paste: a speckled blue-green there, and dark pockets
    const chan = clamp01((1 - smooth(0.01, 0.05, v1)) + (1 - smooth(0.005, 0.03, v2)) * 0.7), speck = smooth(0.35, 0.65, vn(x * 420, y * 420, 188));
    const vein = chan * (0.45 + 0.55 * speck), pocket = Math.max(smooth(0.8, 0.9, vn(x * 300, y * 300, 184)), chan * smooth(0.72, 0.85, vn(x * 650, y * 650, 189)));
    c = mixc(c, mixc(CH.vein2, CH.vein, fb(x * 300, y * 300, 2, 185)), vein * 0.9); c = mixc(c, CH.pocket, pocket * 0.85);
    const crumb = fb(x * 380, y * 380, 3, 186), crack = 1 - smooth(0, 0.02, Math.abs(fb(x * 90, y * 90, 3, 187) - 0.5));
    c = mixc(c, scl(c, 0.9), crack * 0.2); c = mixc(c, CH.blueRind, 1 - smooth(0.002, 0.0032, er));
    o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; o[3] = crumb * 0.45 - pocket * 0.9 - crack * 0.35 - vein * 0.15; o[4] = 0.75;
  } },
  cheddar: { W: 0.12, H: 0.08, fn(o, x, y) {
    let c = mixc(CH.chedDeep, CH.ched, 0.5 + fb(x * 30, y * 30, 3, 191) * 0.5);
    const crumb = fb(x * 420, y * 420, 3, 192), crack = (1 - smooth(0, 0.006, Math.abs(fb(x * 55, y * 55, 3, 193) - 0.5))) * smooth(0.45, 0.6, fb(x * 20, y * 20, 2, 190));
    c = scl(c, 0.96 + crumb * 0.06); c = mixc(c, scl(c, 0.82), crack * 0.45);
    if (vn(x * 1100, y * 1100, 194) > 0.95) c = mixc(c, CH.chedCrystal, 0.6);                 // crystals of a mature cheddar
    o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; o[3] = crumb * 0.35 - crack * 0.6; o[4] = 0.66;
  } },
};
function pasteMaps(id) {
  const P = PASTE[id] || PASTE.gouda, r = rnd(seedOf(id) + 77), holes = [];
  for (let i = 0; i < (P.holes || 0); i++) holes.push([0.012 + r() * (P.W - 0.024), 0.01 + r() * (P.H - 0.02), P.hole[0] + r() * (P.hole[1] - P.hole[0])]);
  return bake('paste-' + id, 256, 256, (u, v, o) => { P.fn(o, u * P.W, v * P.H, Math.min((1 - v) * P.H, v * P.H, (1 - u) * P.W), holes);
    const pore=smooth(.78,.98,vn(u*110,v*104,215))*.14;
    o[0]*=1-pore;o[1]*=1-pore;o[2]*=1-1.4*pore;toSRGB(o); }, 2.7);
}
const blueRindTex = () => paint('bluerind', 128, 128, (u, v, o) => {
  let c = mixc(CH.blueRind, scl(CH.blueRind, 0.82), fb(u * 9, v * 9, 3, 195));
  c = mixc(c, CH.vein2, smooth(0.72, 0.86, vn(u * 60, v * 60, 196)) * 0.6); o[0] = c[0]; o[1] = c[1]; o[2] = c[2];
});
const chunkTex = () => paint('chunk', 64, 64, (u, v, o) => {
  let c = mixc(rgb(0xc0601f), rgb(0xe39a45), fb(u * 6, v * 6, 3, 197));
  if (vn(u * 40, v * 40, 198) > 0.8) c = mixc(c, rgb(0x9c3318), 0.7); if (vn(u * 50 + 3, v * 50, 199) > 0.88) c = mixc(c, MC.parsley, 0.7);
  o[0] = c[0]; o[1] = c[1]; o[2] = c[2];
});
const mozzLines = () => bumpTex('mozz', (u, v) => 0.5 + Math.sin(v * 60 + fb(u * 4, v * 4, 2, 201) * 6) * 0.08 + vn(u * 40, v * 40, 202) * 0.1, 1);
const salamiTex = () => paint('salamicut', 128, 128, (u, v, o) => {
  const f = vn(u * 26, v * 26, 81) > 0.72 || vn(u * 60, v * 60, 82) > 0.86; const c = f ? [0.93, 0.86, 0.82] : mixc(SAL.a, SAL.b, vn(u * 50, v * 50, 83));
  o[0] = c[0]; o[1] = c[1]; o[2] = c[2];
}, false);

// BBQ ribs: a sticky mahogany glaze, charred at the edges of the bones, lighter where the sauce pooled
const RB = { dark: rgb(0x3e1006), mid: rgb(0x7a240c), light: rgb(0xa8401a), char: rgb(0x1a0804) };
const ribsTex = () => paint('ribs', 256, 128, (u, v, o) => {
  const n = fb(u * 9, v * 5, 4, 191), bone = Math.abs(Math.sin(u * Math.PI * 6.2 + n * 0.8));
  let c = mixc(RB.dark, RB.mid, smooth(0.25, 0.75, n) * (0.55 + bone * 0.45));
  c = mixc(c, RB.light, smooth(0.62, 0.8, fb(u * 14 + 3, v * 9, 3, 192)) * 0.6);
  c = mixc(c, RB.char, (smooth(0.68, 0.82, fb(u * 30, v * 22, 3, 193)) * 0.8 + (1 - smooth(0.05, 0.22, bone)) * 0.5) * 0.85);
  o[0] = c[0]; o[1] = c[1]; o[2] = c[2];
});
// raw pork sausages: pink meat seen through the casing, specks of fat, darker twists at the ends
const SG = { a: rgb(0xa4544a), b: rgb(0xc7806f), fat: rgb(0xeed6cc) };
const sausageTex = () => paint('sausage', 256, 64, (u, v, o) => {
  let c = mixc(SG.a, SG.b, fbU(v, u, 6, 22, 3, 195));
  c = mixc(c, SG.fat, smooth(0.84, 0.93, vn(u * 190, v * 90, 196)) * 0.6);
  const end = Math.min(u, 1 - u); c = scl(c, 0.78 + 0.22 * smooth(0, 0.08, end));
  o[0] = c[0]; o[1] = c[1]; o[2] = c[2];
});

// ---------------------------------------------------------------- materials
const matCache = new Map();
const SHARED = {};
function shared(role) {
  if (SHARED[role]) return SHARED[role];
  const S = (o) => new THREE.MeshStandardMaterial(o), Ph = (o) => new THREE.MeshPhysicalMaterial(o);
  const m = {
    metal: () => S({ color: 0xd1d5db, metalness: 0.9, roughness: 0.28 }),
    foil: () => S({ color: 0xe5e7eb, metalness: 0.85, roughness: 0.3 }),
    tray: () => S({ color: 0xf8fafc, roughness: 0.75 }),
    trayDark: () => Ph({ color: 0x1b1d21, roughness: 0.3, clearcoat: 0.6 }),
    stem: () => S({ color: 0x5b3a1a, roughness: 0.9 }),
    leaf: () => Ph({ color: 0x3f8a32, roughness: 0.55, clearcoat: 0.3, side: THREE.DoubleSide }),
    fat: () => Ph({ color: 0xf1ddd0, roughness: 0.45, clearcoat: 0.3 }),
    bone: () => S({ color: 0xefe6d2, roughness: 0.6 }),
    rind: () => Ph({ color: 0xc0201e, roughness: 0.35, clearcoat: 0.6 }),
    paper: () => S({ color: 0xf3efe6, roughness: 0.55 }),
    wood: () => S({ color: 0xd8b98a, roughness: 0.75 }),
    pepperR: () => Ph({ color: 0xc21d16, roughness: 0.22, clearcoat: 0.8 }),
    pepperG: () => Ph({ color: 0x2f7d23, roughness: 0.22, clearcoat: 0.8 }),
    onion: () => Ph({ color: 0xf1e9dd, roughness: 0.4, clearcoat: 0.4 }),
    string: () => S({ color: 0xe9e1cf, roughness: 0.95 }),
    rice: () => S({ color: 0xf6f3ea, roughness: 0.8 }),
    nori: () => S({ color: 0x1d2a1f, roughness: 0.6 }),
    fish: () => Ph({ color: 0xf08a5c, roughness: 0.35, clearcoat: 0.5 }),
    punnet: () => Ph({ color: 0x3f9b4a, roughness: 0.35, clearcoat: 0.4, side: THREE.DoubleSide }),
    egg: () => S({ color: 0xead2b0, roughness: 0.6 }),
    pulp: () => S({ color: 0xb9ada0, roughness: 0.95 }),
    tomato: () => Ph({ color: 0xd8321f, roughness: 0.3, clearcoat: 0.7 }),
    // cling film adds only its reflections: a white film, even a faint one, turns the red of the meat under it milky pink
    film: () => Ph({ color: 0x000000, roughness: 0.14, specularIntensity: 0.5, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, clearcoat: 0.25, clearcoatRoughness: 0.08 }),
  }[role];
  SHARED[role] = m ? m() : S({ color: 0x9ca3af });
  return SHARED[role];
}
// AgX tone mapping (scene.js) pulls strong reds toward salmon pink. Raw meat and cheese get their colour back with a
// saturation lift of the lit colour, just before tone mapping (works the same with or without the post-processing pass).
// The amount is a uniform, not part of the shader's code: every amount shares one shader program (each different
// code is a program of its own, prepared while the game runs: a stall the first time it is seen).
function punch(m, k) {
  const amount = { value: k };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uPunch = amount;
    sh.fragmentShader = 'uniform float uPunch;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>
    { float l = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722)); gl_FragColor.rgb = mix(vec3(l), gl_FragColor.rgb, uPunch); }`);
  };
  m.customProgramCacheKey = () => 'punch'; m.userData.punch = amount; return m;
}
// the film (or paper) of a bag: metallised crisp film shines, frozen-food film is frosty, paper is matte
function bagFilm(film, map) {
  if (film === 'paper') return new THREE.MeshStandardMaterial({ map, roughness: 0.9 });
  const o = { metal: { metalness: 0.22, roughness: 0.26, clearcoat: 0.9, clearcoatRoughness: 0.12 }, frost: { roughness: 0.62, clearcoat: 0.12, clearcoatRoughness: 0.6 }, gloss: { roughness: 0.35, clearcoat: 0.7, clearcoatRoughness: 0.2 } }[film];
  return new THREE.MeshPhysicalMaterial({ map, ...o });
}
function brandAccent(p) { const b = BRAND_FOR[p.id] || BRANDS[seedOf(p.id) % BRANDS.length]; return new THREE.Color(BRAND_STYLE[b].accent); }
function roleMat(r, p) {
  const col = new THREE.Color(p.color), S = (o) => new THREE.MeshStandardMaterial(o), Ph = (o) => new THREE.MeshPhysicalMaterial(o);
  switch (r) {
    case 'label': case 'back': if (BAGS[p.id]) return bagFilm(BAGS[p.id].film, r === 'label' ? packagingTexture(p) : backTexture(p));
      if (r === 'back') return Ph({ map: backTexture(p), roughness: 0.5, clearcoat: p.shape === 'bag' ? 0.45 : 0.2, clearcoatRoughness: 0.35 });
    { const glossy = ['bottle', 'jar', 'squeeze', 'jug', 'pack', 'can', 'tub', 'carton'].includes(p.shape); return Ph({ map: packagingTexture(p), roughness: glossy ? 0.3 : 0.5, clearcoat: glossy ? 0.7 : 0.25, clearcoatRoughness: 0.35 }); }
    case 'ptop': return S({ map: paperTopTexture(p), roughness: 0.92 });
    case 'seal': { const cm = crimpMaps(); return Ph({ color: sealColour(p), map: cm.map, normalMap: cm.normalMap, roughnessMap: cm.roughnessMap, roughness: 1, metalness: BAGS[p.id]?.film === 'metal' ? 0.35 : 0.05, clearcoat: BAGS[p.id]?.film === 'frost' ? 0.15 : 0.5, clearcoatRoughness: 0.3, side: THREE.DoubleSide }); }
    case 'side': return isTech(p) || ['box', 'flatbox', 'bag', 'pouch', 'appliance'].includes(p.shape) ? S({ map: sideTexture(p), roughness: 0.55 }) : Ph({ color: p.color, roughness: 0.4, clearcoat: 0.4 });
    case 'top': return S({ color: col.clone().multiplyScalar(0.85), roughness: 0.55 });
    case 'plain':
      if (p.id === 'bananas' || p.id === 'tomatoes') return Ph({ map: fruitSkin(p), roughness: p.id === 'bananas' ? 0.58 : 0.35, clearcoat: p.id === 'bananas' ? 0.1 : 0.44 });
      return Ph({ color: p.color, roughness: p.cat === 'meat' || p.cat === 'deli' ? 0.5 : 0.38, clearcoat: p.cat === 'produce' ? 0.6 : 0.25, clearcoatRoughness: 0.4 });
    case 'glass': return Ph({ color: p.color, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.08 });
    case 'cap': return Ph({ color: col.clone().lerp(new THREE.Color(0xffffff), 0.3), roughness: 0.35, clearcoat: 0.4 });
    case 'lid': return S({ color: brandAccent(p), metalness: 0.6, roughness: 0.32 });
    case 'crust': { const mp = breadMaps(p.shape), o = { normalScale:new THREE.Vector2(1.45,1.45), map: mp.map, normalMap: mp.normalMap, roughnessMap: mp.roughnessMap, roughness: 1 };
      // the same colour lift as meat: tone mapping turns golden-brown crust salmon pink (no extra shader: cheese and meat use these)
      return punch(p.shape === 'crescent' ? Ph({ ...o, clearcoat: 0.45, clearcoatRoughness: 0.5, normalScale: new V2(1.2, 1.2) }) : S({ ...o, normalScale: new V2(1.32, 1.32) }), 1.1); }
    case 'apple': return Ph({ map: appleTex(p.color), roughness: 0.42, clearcoat: 0.7, clearcoatRoughness: 0.3 });
    case 'pepper': return Ph({color:p.color,roughness:.31,clearcoat:.37,clearcoatRoughness:.24,bumpMap:dimples(),bumpScale:.14});
    case 'peel': return Ph({ map: fruitSkin(p), bumpMap: dimples(), bumpScale: 1.5, roughness: 0.47, clearcoat: 0.25 });
    case 'potato': return S({ map: potatoTex(), bumpMap: pebbles(), bumpScale: 1.5, roughness: 0.9 });
    case 'avocado': return Ph({ color: p.color, bumpMap: pebbles(), bumpScale: 4, roughness: 0.6, clearcoat: 0.2 });
    case 'steak': case 'chick': case 'mince': {
      const mp = r === 'chick' ? cutMaps('chicken') : r === 'steak' ? cutMaps(CUTS[p.id] ? p.id : 'ribeye') : p.id === 'burgers' ? cutMaps('burger') : minceMaps(p.id);
      // raw meat is wet but not mirror-like: a soft sheen, so the deep red is not washed out by reflections
      return punch(Ph({ map: mp.map, normalMap: mp.normalMap, roughnessMap: mp.roughnessMap, normalScale:new THREE.Vector2(1.36,1.36), roughness: 1.08, clearcoat: r === 'chick' ? 0.25 : 0.12, clearcoatRoughness: 0.5, specularIntensity: 0.6 }), r === 'chick' ? 1.09 : 1.045); }
    case 'cheese': { const mp = pasteMaps(p.id); return punch(S({ normalScale:new THREE.Vector2(1.18,1.18), map: mp.map, normalMap: mp.normalMap, roughnessMap: mp.roughnessMap, roughness: 1 }), 1.07); }
    case 'rind': if (p.id === 'bluecheese') return S({ map: blueRindTex(), bumpMap: pebbles(), bumpScale: 1.2, roughness: 0.9 });
      return punch(Ph({ color: 0xa01420, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.3, bumpMap: dimples(), bumpScale: 0.3 }), 1.4);
    case 'mozz': return Ph({ color: 0xf8f6ef, roughness: 0.42, clearcoat: 0.3, clearcoatRoughness: 0.35, bumpMap: mozzLines(), bumpScale: 0.6 });
    case 'glaze': return punch(Ph({ map: ribsTex(), roughness: 0.34, clearcoat: 0.85, clearcoatRoughness: 0.28, bumpMap: dimples(), bumpScale: 0.6 }), 1.2);
    case 'sausage': return punch(Ph({ map: sausageTex(), roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.3 }), 1.2);
    case 'chunk': return punch(Ph({ map: chunkTex(), roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.3 }), 1.25);
    case 'cut': return S({ map: salamiTex(), roughness: 0.6 });
    case 'rolls': return Ph({ map: rollsTexture(), roughness: 0.2, clearcoat: 0.6 });
  }
  return shared(r);
}
// deli tubs show their contents through a clear lid; ice cream has a coloured plastic lid
for (const id of ['olives', 'potsalad', 'hummus']) ID_MATS[id] = ['label', 'top', 'plain'];
ID_MATS.icecream = ['label', 'top', 'cap'];
PRODUCT_GEOS.long = ID_GEO.bananas; SHAPE_MATS.long = ID_MATS.bananas;

// One material array per product, indexed like the groups of unitGeo(p).
export function productMaterials(p) {
  let arr = matCache.get(p.id);
  if (!arr) { arr = rolesOf(p).map(r => roleMat(r, p)); matCache.set(p.id, arr); }
  return detailed(arr); // on low graphics: the same colours and pictures without the fine surface detail
}
