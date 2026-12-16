// Builds the realistic people (client/models/humans.bin) from the MakeHuman base mesh, its body-shape targets and
// its default skeleton. All of those MakeHuman assets are CC0 (makehuman/LICENSE.ASSETS.md in their repository).
//
//   git clone --depth 1 --filter=blob:none --sparse https://github.com/makehumancommunity/makehuman <dir>
//   (sparse-checkout makehuman/data/3dobjs, rigs, targets/macrodetails)
//   node tools/build-humans.mjs <dir>/makehuman/data
//
// What it does:
// - mixes the base body with MakeHuman's macro targets (gender, age, muscle, weight, height, proportions) into a
//   handful of body variants: men and women, young and old, slim to heavy, and children;
// - finds the joints from the skeleton's vertex groups, lowers the arms from MakeHuman's A-pose to hang at the sides
//   (the game's arm angles start from arms down), and maps MakeHuman's 160 bones onto the game's 12 joints
//   (hips, legs, knees, torso, arms, elbows, head), up to 4 joints a vertex, so the existing animations drive them;
// - simplifies the mesh once (all variants share one topology, only the positions differ), keeping the clothing
//   edges (neckline, sleeves, waist, trouser legs, shoes) on whole edge loops so the clothes cut cleanly;
// - stores per vertex which clothes cover it, and a small skin-detail texture in body UV space (lips, brows,
//   cheeks, nails).
import fs from 'node:fs'; import path from 'node:path';
import { MeshoptSimplifier } from 'meshoptimizer';

const DATA = process.argv[2];
if (!DATA) { console.error('usage: node tools/build-humans.mjs <makehuman/data>'); process.exit(1); }
const OUT = path.resolve('client/models');
const SCALE = 0.1; // MakeHuman units are decimetres

// ------------------------------------------------------------------ read the base mesh
const obj = fs.readFileSync(path.join(DATA, '3dobjs/base.obj'), 'utf8').split('\n');
const V = [], VT = [], faces = []; let grp = '';
for (const l of obj) {
  if (l.startsWith('v ')) { const [, x, y, z] = l.split(/\s+/); V.push(+x, +y, +z); }
  else if (l.startsWith('vt ')) { const [, u, v] = l.split(/\s+/); VT.push(+u, +v); }
  else if (l.startsWith('g ')) grp = l.slice(2).trim();
  else if (l.startsWith('f ') && grp === 'body') faces.push(l.slice(2).trim().split(/\s+/).map(t => t.split('/').map(n => +n - 1)));
}
const NV = V.length / 3;
console.log('base verts', NV, 'body faces', faces.length);

// ------------------------------------------------------------------ targets
const tcache = new Map();
function target(rel) {
  if (tcache.has(rel)) return tcache.get(rel);
  const f = path.join(DATA, 'targets', rel);
  if (!fs.existsSync(f)) { tcache.set(rel, null); return null; }
  const idx = [], d = [];
  for (const l of fs.readFileSync(f, 'utf8').split('\n')) {
    if (!l || l[0] === '#') continue;
    const [i, x, y, z] = l.trim().split(/\s+/); idx.push(+i); d.push(+x, +y, +z);
  }
  const t = { idx: Int32Array.from(idx), d: Float32Array.from(d) }; tcache.set(rel, t); return t;
}
// MakeHuman's macro modifier weights (apps/humanmodifier.py): each macro value blends its two neighbouring targets
const two = (v, lo, hi) => v < 0.5 ? [[lo, 1 - v * 2], ['average' + hi, v * 2]] : [['average' + hi, 1 - (v - 0.5) * 2], ['max' + hi, (v - 0.5) * 2]];
function ageW(a) {
  if (a < 0.1875) return [['baby', 1 - a / 0.1875], ['child', a / 0.1875]];
  if (a < 0.5) { const t = (a - 0.1875) / (0.5 - 0.1875); return [['child', 1 - t], ['young', t]]; }
  return [['young', 1 - (a - 0.5) * 2], ['old', (a - 0.5) * 2]];
}
function shape(p) {
  const pos = Float32Array.from(V);
  const add = (rel, w) => { if (w < 1e-4) return; const t = target(rel); if (!t) { console.warn('missing', rel); return; } for (let k = 0; k < t.idx.length; k++) { const i = t.idx[k] * 3; pos[i] += t.d[k * 3] * w; pos[i + 1] += t.d[k * 3 + 1] * w; pos[i + 2] += t.d[k * 3 + 2] * w; } };
  const G = [['female', 1 - p.gender], ['male', p.gender]], A = ageW(p.age);
  const M = two(p.muscle, 'minmuscle', 'muscle'), W = two(p.weight, 'minweight', 'weight');
  const R = [['african', p.race[0]], ['asian', p.race[1]], ['caucasian', p.race[2]]];
  for (const [g, gw] of G) for (const [a, aw] of A) {
    for (const [r, rw] of R) add(`macrodetails/${r}-${g}-${a}.target`, rw * gw * aw);
    for (const [m, mw] of M) for (const [w, ww] of W) {
      const base = `${g}-${a}-${m}-${w}`, cw = gw * aw * mw * ww;
      add(`macrodetails/universal-${base}.target`, cw);
      if (p.height > 0.5) add(`macrodetails/height/${base}-maxheight.target`, cw * (p.height - 0.5) * 2);
      if (p.height < 0.5) add(`macrodetails/height/${base}-minheight.target`, cw * (0.5 - p.height) * 2);
      add(`macrodetails/proportions/${base}-idealproportions.target`, cw * 0.5);
    }
  }
  return pos;
}

// ------------------------------------------------------------------ skeleton
const skel = JSON.parse(fs.readFileSync(path.join(DATA, 'rigs/default.mhskel'), 'utf8'));
const mhw = JSON.parse(fs.readFileSync(path.join(DATA, 'rigs/default_weights.mhw'), 'utf8')).weights;
const jointAt = (pos, name) => { const vs = skel.joints[name]; let x = 0, y = 0, z = 0; for (const i of vs) { x += pos[i * 3]; y += pos[i * 3 + 1]; z += pos[i * 3 + 2]; } return [x / vs.length, y / vs.length, z / vs.length]; };
const headOf = (pos, b) => jointAt(pos, skel.bones[b].head), tailOf = (pos, b) => jointAt(pos, skel.bones[b].tail);
const parentOf = b => skel.bones[b].parent;
const isUnder = (b, anc) => { for (let x = b; x; x = parentOf(x)) if (x === anc) return true; return false; };

// MakeHuman puts the character's left (.L) on +x. The game names sides by where they sit (legL at -x), so .R -> L.
const GAME = ['body', 'hips', 'legL', 'kneeL', 'legR', 'kneeR', 'torso', 'armL', 'elbowL', 'armR', 'elbowR', 'head'];
const GI = Object.fromEntries(GAME.map((n, i) => [n, i]));
function mapBone(b) {
  const s = b.endsWith('.L') ? 'R' : b.endsWith('.R') ? 'L' : '';
  if (s) {
    if (isUnder(b, `lowerleg01.${b.slice(-1)}`)) return [[`knee${s}`, 1]];
    if (isUnder(b, `upperleg01.${b.slice(-1)}`)) return [[`leg${s}`, 1]];
    if (b.startsWith('pelvis')) return [['hips', 1]];
    if (isUnder(b, `lowerarm01.${b.slice(-1)}`)) return [[`elbow${s}`, 1]];
    if (isUnder(b, `upperarm01.${b.slice(-1)}`)) return [[`arm${s}`, 1]];
    if (b.startsWith('shoulder01')) return [['torso', 0.55], [`arm${s}`, 0.45]];
    if (b.startsWith('clavicle') || b.startsWith('breast')) return [['torso', 1]];
    return [['head', 1]]; // face bones (eyes, lids, cheeks...)
  }
  switch (b) {
    case 'root': case 'spine05': return [['hips', 1]];
    case 'spine04': return [['hips', 0.45], ['torso', 0.55]];
    case 'spine03': case 'spine02': case 'spine01': case 'neck01': return [['torso', 1]];
    case 'neck02': return [['torso', 0.5], ['head', 0.5]];
    default: return [['head', 1]]; // neck03, head, jaw, tongue, face
  }
}

// ------------------------------------------------------------------ the shared topology (split at UV seams)
const key = new Map(), vOrig = [], vUV = [], tris = [];
const vid = (v, t) => { const k = v * 100000 + t; let i = key.get(k); if (i == null) { i = vOrig.length; key.set(k, i); vOrig.push(v); vUV.push(VT[t * 2], VT[t * 2 + 1]); } return i; };
for (const f of faces) { const ids = f.map(([v, t]) => vid(v, t)); for (let k = 1; k + 1 < ids.length; k++) tris.push(ids[0], ids[k], ids[k + 1]); }
const N = vOrig.length;
console.log('split verts', N, 'tris', tris.length / 3);

// game-joint weights for every base vertex
const gw = Array.from({ length: NV }, () => new Float32Array(GAME.length));
const mhDom = new Array(NV).fill(null), mhDomW = new Float32Array(NV);
for (const [b, list] of Object.entries(mhw)) {
  const map = mapBone(b);
  for (const [i, w] of list) {
    for (const [g, f] of map) gw[i][GI[g]] += w * f;
    if (w > mhDomW[i]) { mhDomW[i] = w; mhDom[i] = b; }
  }
}

// ------------------------------------------------------------------ the variants
// gender 0 female .. 1 male; age .1875 child, .5 young (25), 1 old (90); muscle/weight .5 average
const AVG = [1 / 3, 1 / 3, 1 / 3];
const VARIANTS = [
  ['man', { gender: 1, age: 0.5, muscle: 0.5, weight: 0.5, height: 0.5 }],
  ['woman', { gender: 0, age: 0.5, muscle: 0.5, weight: 0.5, height: 0.5 }],
  ['manSlim', { gender: 1, age: 0.45, muscle: 0.45, weight: 0.2, height: 0.55 }],
  ['womanSlim', { gender: 0, age: 0.45, muscle: 0.45, weight: 0.2, height: 0.55 }],
  ['manHeavy', { gender: 1, age: 0.62, muscle: 0.45, weight: 0.9, height: 0.45 }],
  ['womanHeavy', { gender: 0, age: 0.62, muscle: 0.4, weight: 0.88, height: 0.4 }],
  ['manFit', { gender: 1, age: 0.5, muscle: 0.95, weight: 0.55, height: 0.6 }],
  ['womanFit', { gender: 0, age: 0.5, muscle: 0.85, weight: 0.45, height: 0.55 }],
  ['manOld', { gender: 1, age: 0.92, muscle: 0.4, weight: 0.6, height: 0.42 }],
  ['womanOld', { gender: 0, age: 0.92, muscle: 0.35, weight: 0.62, height: 0.38 }],
  ['boy', { gender: 1, age: 0.27, muscle: 0.5, weight: 0.5, height: 0.5 }],
  ['girl', { gender: 0, age: 0.27, muscle: 0.5, weight: 0.5, height: 0.5 }],
];

// lower the arms from the A-pose: rotate each arm chain about the shoulder (linear blend with the arm weights) so
// the arm hangs ARM_OUT from straight down
const ARM_OUT = 0.1;
function lowerArms(pos) {
  for (const s of ['L', 'R']) {
    const sh = headOf(pos, `upperarm01.${s}`), wr = headOf(pos, `wrist.${s}`);
    const cur = Math.atan2(Math.abs(wr[0] - sh[0]), sh[1] - wr[1]); // angle out from straight down
    const ang = (cur - ARM_OUT) * (s === 'L' ? -1 : 1); // .L is on +x: turning it down is a negative z rotation
    const c = Math.cos(ang), sn = Math.sin(ang);
    const out = Float32Array.from(pos);
    const w = new Float32Array(NV);
    for (const [b, list] of Object.entries(mhw)) {
      const f = isUnder(b, `upperarm01.${s}`) ? 1 : b === `shoulder01.${s}` ? 0.35 : 0;
      if (f) for (const [i, wt] of list) w[i] += wt * f;
    }
    for (let i = 0; i < NV; i++) {
      if (w[i] <= 0) continue;
      const x = pos[i * 3] - sh[0], y = pos[i * 3 + 1] - sh[1];
      const rx = x * c - y * sn, ry = x * sn + y * c, k = Math.min(1, w[i]);
      out[i * 3] = pos[i * 3] + (rx + sh[0] - pos[i * 3]) * k; out[i * 3 + 1] = pos[i * 3 + 1] + (ry + sh[1] - pos[i * 3 + 1]) * k;
    }
    pos.set(out);
  }
  return pos;
}

const shapes = VARIANTS.map(([name, p]) => {
  const pos = lowerArms(shape({ ...p, race: AVG }));
  // to metres, feet on the floor, facing +z
  let minY = Infinity; for (let i = 0; i < NV; i++) minY = Math.min(minY, pos[i * 3 + 1]);
  for (let i = 0; i < NV; i++) { pos[i * 3] *= SCALE; pos[i * 3 + 1] = (pos[i * 3 + 1] - minY) * SCALE; pos[i * 3 + 2] *= SCALE; }
  return { name, p, pos };
});

// the middle of an eye opening: the eyelid vertices (MakeHuman's orbicularis03/04 bones), weighted
const lidVerts = {};
for (const sd of ['L', 'R']) { const m = new Map(); for (const b of [`orbicularis03.${sd}`, `orbicularis04.${sd}`]) for (const [i, w] of mhw[b] || []) m.set(i, (m.get(i) || 0) + w); lidVerts[sd] = [...m].filter(([, w]) => w > 0.5); }
function lidCentre(pos, sd) { let x = 0, y = 0, z = 0, W = 0; for (const [i, w] of lidVerts[sd]) { x += pos[i * 3] * w; y += pos[i * 3 + 1] * w; z += pos[i * 3 + 2] * w; W += w; } return [x / W, y / W, z / W]; }

// joints of one variant (metres): where the game's joints sit
function joints(pos) {
  const H = b => headOf(pos, b), mid = (a, b) => a.map((v, i) => (v + b[i]) / 2);
  const legL = H('upperleg01.R'), legR = H('upperleg01.L');
  const hips = mid(legL, legR); hips[2] = (legL[2] + legR[2]) / 2;
  const sp = H('spine04');
  return {
    body: [0, 0, 0], hips, legL, legR, kneeL: H('lowerleg01.R'), kneeR: H('lowerleg01.L'), ankleL: H('foot.R'), ankleR: H('foot.L'),
    torso: [hips[0], sp[1], sp[2]], armL: H('upperarm01.R'), armR: H('upperarm01.L'), elbowL: H('lowerarm01.R'), elbowR: H('lowerarm01.L'),
    wristL: H('wrist.R'), wristR: H('wrist.L'), head: H('head'), lidL: lidCentre(pos, 'R'), lidR: lidCentre(pos, 'L'), eyeL: H('eye.R'), eyeR: H('eye.L'), eyeTipL: tailOf(pos, 'eye.R'), eyeTipR: tailOf(pos, 'eye.L'), top: [0, Math.max(...Array.from({ length: NV }, (_, i) => pos[i * 3 + 1])), 0],
  };
}

// ------------------------------------------------------------------ clothing fields (on the average man)
// Garments are cut in the shader from smooth per-vertex fields, so their edges are straight lines whatever the
// triangles do: part (0 torso, 1 arm, 2 leg, 3 head), armT (0 shoulder, 1 elbow, 2 wrist, more on the hand),
// legT (0 hip, 1 knee, 2 ankle, more down the foot), torsoT (0 at the hip joints, 1 at the base of the neck).
// The face gets a few masks too: lips, brows, cheeks. All of these follow the vertex ids, so every variant shares them.
const along = (p, a, b) => { const d = b.map((v, i) => v - a[i]), L2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2; return ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / L2; };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ref = shapes[0].pos, J = joints(ref);
const neckY = headOf(ref, 'neck01')[1];
const lipW = new Float32Array(NV);
for (const [b, list] of Object.entries(mhw)) if (b.startsWith('oris')) for (const [i, w] of list) lipW[i] += w;
const cut = new Uint8Array(NV * 4), face = new Uint8Array(NV * 4), cut2 = new Uint8Array(NV * 4), part = new Uint8Array(NV);
const neckC = headOf(ref, 'neck02'), mouthC = (() => { const m = Object.keys(skel.bones).filter(b => b.startsWith('oris')).map(b => headOf(ref, b)); return [0, 1, 2].map(k => m.reduce((a, p) => a + p[k], 0) / m.length); })();
for (let i = 0; i < NV; i++) {
  const p = [ref[i * 3], ref[i * 3 + 1], ref[i * 3 + 2]], w = gw[i];
  const g = GAME[w.indexOf(Math.max(...w))], sd = p[0] < 0 ? 'L' : 'R';
  const pt = g === 'head' ? 3 : /^(arm|elbow)/.test(g) ? 1 : /^(leg|knee)/.test(g) ? 2 : 0;
  let armT = 0, legT = 0;
  if (pt === 1) armT = g.startsWith('arm') ? clamp(along(p, J['arm' + sd], J['elbow' + sd]), 0, 1) : 1 + Math.max(0, along(p, J['elbow' + sd], J['wrist' + sd]));
  if (pt === 2) {
    if (g.startsWith('leg')) legT = clamp(along(p, J['leg' + sd], J['knee' + sd]), 0, 1);
    else { const an = J['ankle' + sd]; legT = Math.max(1 + clamp(along(p, J['knee' + sd], an), 0, 1), 2 + (an[1] + 0.035 - p[1]) * 8); }
  }
  const torsoT = (p[1] - J.hips[1]) / (neckY - J.hips[1]);
  cut[i * 4] = pt * 60; cut[i * 4 + 1] = clamp(Math.round(armT * 60), 0, 255); cut[i * 4 + 2] = clamp(Math.round(legT * 60), 0, 255); cut[i * 4 + 3] = clamp(Math.round((torsoT + 1) * 80), 0, 255);
  part[i] = pt;
  // distance from the neck's middle line (a round neckline cuts at a set radius), and the beard: the lower face
  // from the cheeks down to under the jaw, in front of the ears (metres inside that area; negative outside)
  cut2[i * 4] = clamp(Math.round(Math.hypot(p[0] - neckC[0], p[2] - neckC[2]) * 1000), 0, 255);
  if (pt === 3 || p[1] > neckY) {
    const fwd = p[2] - (J.head[2] - 0.005), below = (J.eyeL[1] - 0.045) - p[1], chin = p[1] - (J.head[1] - 0.045);
    const lipGap = 0.009 - Math.hypot((p[0] - mouthC[0]) / 1.6, p[1] - mouthC[1]) ;
    const b = Math.min(fwd, below, chin, -lipGap * 0.8 + 0.004);
    cut2[i * 4 + 1] = clamp(Math.round((b + 0.05) * 2000), 0, 255);
  }
  if (pt === 3) {
    const e = p[0] < 0 ? J.eyeL : J.eyeR, dx = Math.abs(p[0] - e[0]), dy = p[1] - e[1], front = p[2] - (e[2] - 0.012);
    const brow = front > 0 ? clamp(1 - Math.abs(dy - 0.019) / 0.008, 0, 1) * clamp(1 - Math.max(0, dx - 0.018) / 0.012, 0, 1) * (p[0] * (p[0] < 0 ? -1 : 1) > 0.008 ? 1 : 0) : 0;
    const cheek = front > -0.01 ? clamp(1 - Math.hypot((dy + 0.035) / 0.022, (dx - 0.006) / 0.022), 0, 1) : 0;
    face[i * 4] = clamp(Math.round(clamp(lipW[i] * 2.2 - 0.25, 0, 1) * 255), 0, 255); face[i * 4 + 1] = Math.round(brow * 255); face[i * 4 + 2] = Math.round(cheek * 255);
  }
  // the scalp: metres above the hairline, which sits ~4 cm over the eyes at the front, drops behind the ears and
  // runs down to the nape at the back (negative is bare skin)
  {
    const h = J.head, e = J.eyeL, back = clamp((h[2] + 0.03 - p[2]) / 0.12, 0, 1), side = clamp((Math.abs(p[0]) - 0.055) / 0.03, 0, 1);
    const line = e[1] + 0.042 - back * 0.115 - side * (1 - back) * 0.03;
    const hv = pt === 3 || p[1] > neckY ? p[1] - line : -0.2;
    face[i * 4 + 3] = clamp(Math.round((hv + 0.2) * 600), 0, 255);
  }
}

// ------------------------------------------------------------------ simplify once, on the average man
const posRef = new Float32Array(N * 3);
for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) posRef[i * 3 + k] = ref[vOrig[i] * 3 + k];
// the face keeps all its detail in the full version (the head is where people look)
const lock = new Uint8Array(N);
for (let i = 0; i < N; i++) if (part[vOrig[i]] === 3 && ref[vOrig[i] * 3 + 2] > J.head[2] - 0.02) lock[i] = 1;
await MeshoptSimplifier.ready; MeshoptSimplifier.useExperimentalFeatures = true;
const attrs = new Float32Array(N * 2); for (let i = 0; i < N; i++) { attrs[i * 2] = vUV[i * 2]; attrs[i * 2 + 1] = vUV[i * 2 + 1]; }
const LODS = { full: 0.36, light: 0.1 };
const lods = {};
for (const [name, ratio] of Object.entries(LODS)) {
  const target = Math.floor(tris.length * ratio / 3) * 3;
  const [ix, err] = MeshoptSimplifier.simplifyWithAttributes(Uint32Array.from(tris), posRef, 3, attrs, 2, [0.5, 0.5], name === 'light' ? null : lock, target, 0.02, ['LockBorder']);
  lods[name] = ix; console.log('lod', name, ix.length / 3, 'tris, error', err.toFixed(4));
}
// keep only the vertices some LOD uses
const used = new Int32Array(N).fill(-1); let NK = 0;
for (const ix of Object.values(lods)) for (const i of ix) if (used[i] < 0) used[i] = NK++;
const keep = new Int32Array(NK); for (let i = 0; i < N; i++) if (used[i] >= 0) keep[used[i]] = i;
console.log('kept verts', NK);

// ------------------------------------------------------------------ write
// humans.bin: [header length u32][header JSON][aligned binary blocks]; the header lists each block's offset
const blocks = [], header = { version: 2, joints: GAME, variants: [], lods: {}, count: NK };
let offset = 0;
const push = (arr) => { const pad = (4 - (offset % 4)) % 4; if (pad) { blocks.push(new Uint8Array(pad)); offset += pad; } const b = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength); blocks.push(b); const o = offset; offset += b.byteLength; return [o, arr.length]; };
// uv as uint16, skin as 4 x u8 indices + 4 x u8 weights, region u16
const uv = new Uint16Array(NK * 2), si = new Uint8Array(NK * 4), sw = new Uint8Array(NK * 4), ct = new Uint8Array(NK * 4), fc = new Uint8Array(NK * 4), c2 = new Uint8Array(NK * 4);
for (let k = 0; k < NK; k++) {
  const i = keep[k], o = vOrig[i];
  uv[k * 2] = Math.round(Math.min(1, Math.max(0, vUV[i * 2])) * 65535); uv[k * 2 + 1] = Math.round(Math.min(1, Math.max(0, vUV[i * 2 + 1])) * 65535);
  const w = Array.from(gw[o]).map((x, j) => [j, x]).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = w.reduce((s, x) => s + x[1], 0) || 1;
  let left = 255;
  w.forEach(([j, x], n) => { const q = n === 3 ? left : Math.round(x / sum * 255); si[k * 4 + n] = j; sw[k * 4 + n] = Math.min(left, q); left -= sw[k * 4 + n]; });
  if (left > 0) sw[k * 4] += left;
  for (let c = 0; c < 4; c++) { ct[k * 4 + c] = cut[o * 4 + c]; fc[k * 4 + c] = face[o * 4 + c]; c2[k * 4 + c] = cut2[o * 4 + c]; }
}
header.uv = push(uv); header.skinIndex = push(si); header.skinWeight = push(sw); header.cut = push(ct); header.face = push(fc); header.cut2 = push(c2);
for (const [name, ix] of Object.entries(lods)) { const r = new Uint16Array(ix.length); for (let t = 0; t < ix.length; t++) r[t] = used[ix[t]]; header.lods[name] = push(r); }
// positions per variant: int16 in millimetres (people are under 2.1 m)
for (const s of shapes) {
  const q = new Int16Array(NK * 3);
  for (let k = 0; k < NK; k++) { const o = vOrig[keep[k]]; for (let c = 0; c < 3; c++) q[k * 3 + c] = Math.round(s.pos[o * 3 + c] * 1000 * 15); }
  const j = joints(s.pos);
  header.variants.push({ name: s.name, params: s.p, pos: push(q), joints: Object.fromEntries(Object.entries(j).map(([k, v]) => [k, v.map(x => +x.toFixed(4))])) });
}
header.posScale = 1 / 15000;
const hj = Buffer.from(JSON.stringify(header)); const hpad = (4 - ((4 + hj.length) % 4)) % 4;
const out = Buffer.concat([Buffer.from(Uint32Array.of(hj.length + hpad).buffer), hj, Buffer.alloc(hpad, 32), ...blocks.map(b => Buffer.from(b))]);
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'humans.bin'), out);
console.log('wrote', path.join(OUT, 'humans.bin'), (out.length / 1024).toFixed(0), 'KB');
for (const s of header.variants) console.log(s.name, 'height', s.joints.top[1], 'hips', s.joints.hips[1].toFixed(2));
