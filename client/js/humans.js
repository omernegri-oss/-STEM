// Realistic people: MakeHuman bodies (CC0; built by tools/build-humans.mjs into /models/humans.bin) dressed in
// clothes cut from the body itself, on the same 12 joints the toy people used (hips, legL/R, kneeL/R, torso,
// armL/R, elbowL/R, head) so animateCharacter in people.js drives them unchanged.
//
// - loadHumans() fetches the body file once; until it has arrived makeHuman() returns null (the caller falls back).
// - Every body variant shares one topology; a garment is the body's own triangles in that garment's region, pushed
//   out along the normals and skinned with the same weights, so it moves exactly with the body. Skin the clothes
//   cover is not drawn.
// - Two levels of detail share the vertices: 'full' (about 9.6k triangles) and 'light' (about 2.7k).
import * as THREE from 'three';

let DATA = null, loading = null;
export function loadHumans(url = '/models/humans.bin') {
  return loading ??= fetch(url).then(r => { if (!r.ok) throw new Error('humans ' + r.status); return r.arrayBuffer(); }).then(buf => { DATA = parse(buf); return DATA; })
    .catch(e => { console.warn('realistic people unavailable:', e.message); loading = null; return null; });
}
export const humansReady = () => !!DATA;

function parse(buf) {
  const hl = new Uint32Array(buf, 0, 1)[0];
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
  const base = 4 + hl, arr = (T, [o, n]) => new T(buf, base + o, n);
  const d = { h, n: h.count, joints: h.joints, R: h.regions };
  d.uv = new Float32Array(d.n * 2); { const u = arr(Uint16Array, h.uv); for (let i = 0; i < u.length; i++) d.uv[i] = u[i] / 65535; }
  d.skinIndex = arr(Uint8Array, h.skinIndex); d.skinWeight = arr(Uint8Array, h.skinWeight); d.cut = arr(Uint8Array, h.cut); d.face = arr(Uint8Array, h.face);
  d.lods = Object.fromEntries(Object.entries(h.lods).map(([k, v]) => [k, arr(Uint16Array, v)]));
  d.variants = new Map(h.variants.map(v => [v.name, v]));
  for (const v of h.variants) v.posQ = arr(Int16Array, v.pos);
  return d;
}

// ------------------------------------------------------------------ shared per-variant geometry
// positions and smooth normals (welded across the UV seams so the shading has no lines)
const shapeCache = new Map();
function variantShape(name) {
  if (shapeCache.has(name)) return shapeCache.get(name);
  const v = DATA.variants.get(name), n = DATA.n, pos = new Float32Array(n * 3), s = DATA.h.posScale;
  for (let i = 0; i < n * 3; i++) pos[i] = v.posQ[i] * s;
  const nrm = new Float32Array(n * 3), idx = DATA.lods.full;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) { nrm[k] += nx; nrm[k + 1] += ny; nrm[k + 2] += nz; }
  }
  // weld: vertices at the same spot (a UV seam) share one normal
  const spot = new Map();
  for (let i = 0; i < n; i++) { const k = `${v.posQ[i * 3]},${v.posQ[i * 3 + 1]},${v.posQ[i * 3 + 2]}`; const l = spot.get(k); l ? l.push(i) : spot.set(k, [i]); }
  for (const l of spot.values()) if (l.length > 1) {
    let x = 0, y = 0, z = 0; for (const i of l) { x += nrm[i * 3]; y += nrm[i * 3 + 1]; z += nrm[i * 3 + 2]; }
    for (const i of l) { nrm[i * 3] = x; nrm[i * 3 + 1] = y; nrm[i * 3 + 2] = z; }
  }
  for (let i = 0; i < n; i++) { const l = Math.hypot(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]) || 1; nrm[i * 3] /= l; nrm[i * 3 + 1] /= l; nrm[i * 3 + 2] /= l; }
  const out = { pos, nrm, joints: v.joints, attrs: new Map() };
  shapeCache.set(name, out);
  return out;
}

// The clothes are cut by three signed fields per vertex (positive = covered): top, bottom, shoes, and hair on the
// head. They are linear in the vertex data, so the shader interpolates them and cuts every garment edge as a smooth
// line across the triangles (see cutShader). Here the same fields pick which triangles each piece needs at all.
function fields(i, o) {
  const c = DATA.cut, pt = Math.round(c[i * 4] / 60), armT = c[i * 4 + 1] / 60, legT = c[i * 4 + 2] / 60, torsoT = c[i * 4 + 3] / 80 - 1;
  const top = pt === 1 ? o.sleeve - armT : pt !== 2 ? Math.min(o.neck - torsoT, torsoT - o.waistTop) : -1;
  const bottom = pt === 2 ? o.leg - legT : pt !== 1 ? o.waistBottom - torsoT : -1;
  const shoe = pt === 2 ? legT - o.shoe : -1;
  const hair = DATA.face[i * 4 + 3] / 600 - 0.2 - o.hairline;
  return [top, bottom, shoe, hair];
}

// a body or garment geometry: the shape pushed out by `push` metres; `pick(fieldsA, fieldsB, fieldsC)` keeps a triangle
const geoCache = new Map();
function piece(name, lod, key, outfit, pick, push = 0) {
  key = `${name}|${lod}|${key}`;
  if (geoCache.has(key)) return geoCache.get(key);
  const S = variantShape(name), idx = DATA.lods[lod], tri = [], F = [];
  for (let i = 0; i < DATA.n; i++) F.push(fields(i, outfit));
  for (let t = 0; t < idx.length; t += 3) if (pick(F[idx[t]], F[idx[t + 1]], F[idx[t + 2]])) tri.push(idx[t], idx[t + 1], idx[t + 2]);
  const g = new THREE.BufferGeometry();
  let pos = S.pos;
  if (push) { pos = new Float32Array(S.pos.length); for (let i = 0; i < S.pos.length; i++) pos[i] = S.pos[i] + S.nrm[i] * push; }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(S.nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(DATA.uv, 2));
  g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(DATA.skinIndex, 4));
  g.setAttribute('skinWeight', new THREE.Uint8BufferAttribute(DATA.skinWeight, 4, true));
  g.setAttribute('cut', new THREE.Uint8BufferAttribute(DATA.cut, 4));
  g.setAttribute('face', new THREE.Uint8BufferAttribute(DATA.face, 4));
  g.setIndex(new THREE.BufferAttribute(Uint16Array.from(tri), 1));
  g.computeBoundingSphere();
  geoCache.set(key, g);
  return g;
}

// ------------------------------------------------------------------ the cut shader
// kind 0 skin (hidden where a worn garment covers it), 1 top, 2 bottom, 3 shoes, 4 hair
const CUT_VERT = `
attribute vec4 cut; attribute vec4 face;
uniform vec4 uOutfit; uniform vec4 uOutfit2;
varying vec4 vCov; varying vec4 vFace;
`;
const CUT_MAIN = `
{
  float pt = floor(cut.x / 60.0 + 0.5), armT = cut.y / 60.0, legT = cut.z / 60.0, torsoT = cut.w / 80.0 - 1.0;
  float top = pt == 1.0 ? uOutfit.x - armT : pt != 2.0 ? min(uOutfit.y - torsoT, torsoT - uOutfit.z) : -1.0;
  float bottom = pt == 2.0 ? uOutfit.w - legT : pt != 1.0 ? uOutfit2.x - torsoT : -1.0;
  float shoe = pt == 2.0 ? legT - uOutfit2.y : -1.0;
  float hair = face.w / 600.0 - 0.2 - uOutfit2.z;
  vCov = vec4(top, bottom, shoe, hair);
  vFace = face / 255.0;
}
`;
const CUT_FRAG_HEAD = `
uniform int uKind; uniform vec3 uWorn; uniform vec3 uLip; uniform vec3 uBrow;
varying vec4 vCov; varying vec4 vFace;
`;
const CUT_FRAG = `
  if (uKind == 0) {
    if ((uWorn.x > 0.5 && vCov.x > 0.0) || (uWorn.y > 0.5 && vCov.y > 0.0) || (uWorn.z > 0.5 && vCov.z > 0.0)) discard;
    diffuseColor.rgb = mix(diffuseColor.rgb, uLip, smoothstep(0.15, 0.7, vFace.x) * 0.55);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.06, 0.9, 0.88), vFace.z * 0.45);
    diffuseColor.rgb = mix(diffuseColor.rgb, uBrow, smoothstep(0.25, 0.8, vFace.y) * 0.85);
  } else if (uKind == 1) { if (vCov.x <= 0.0) discard; }
  else if (uKind == 2) { if (vCov.y <= 0.0) discard; }
  else if (uKind == 3) { if (vCov.z <= 0.0) discard; }
  else { if (vCov.w <= 0.0) discard; }
`;
function cutMaterial(kind, params, outfit, extra = {}) {
  const m = new THREE.MeshStandardMaterial(params);
  const U = {
    uKind: { value: kind }, uOutfit: { value: new THREE.Vector4(outfit.sleeve, outfit.neck, outfit.waistTop, outfit.leg) },
    uOutfit2: { value: new THREE.Vector4(outfit.waistBottom, outfit.shoe, outfit.hairline, 0) },
    uWorn: { value: new THREE.Vector3(outfit.wornTop ? 1 : 0, outfit.wornBottom ? 1 : 0, outfit.wornShoe ? 1 : 0) },
    uLip: { value: new THREE.Color(extra.lip ?? 0x9a4a4a) }, uBrow: { value: new THREE.Color(extra.brow ?? 0x2a1b12) },
  };
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = CUT_VERT + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + CUT_MAIN);
    sh.fragmentShader = CUT_FRAG_HEAD + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + CUT_FRAG);
  };
  m.customProgramCacheKey = () => 'human-cut';
  m.userData.cutUniforms = U;
  return m;
}

// ------------------------------------------------------------------ materials
const mats = new Map();
function mat(key, make) { let m = mats.get(key); if (!m) { m = make(); mats.set(key, m); } return m; }
let eyeTex = null;
function eyeMat(iris) {
  return mat('eye' + iris, () => {
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 32; const x = cv.getContext('2d');
    x.fillStyle = '#f4efe8'; x.fillRect(0, 0, 64, 32);
    // the sphere's front (+z) is u = 0.25 on a default SphereGeometry
    const ix = 16, iy = 16, c = new THREE.Color(iris);
    const gr = x.createRadialGradient(ix, iy, 1, ix, iy, 6.5); gr.addColorStop(0, '#000'); gr.addColorStop(0.28, '#000'); gr.addColorStop(0.32, '#' + c.clone().multiplyScalar(0.6).getHexString()); gr.addColorStop(0.9, '#' + c.getHexString()); gr.addColorStop(1, '#2a2018');
    x.fillStyle = gr; x.beginPath(); x.ellipse(ix, iy, 4, 7, 0, 0, Math.PI * 2); x.fill();
    eyeTex = new THREE.CanvasTexture(cv); eyeTex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({ map: eyeTex, roughness: 0.15, metalness: 0 });
  });
}
const eyeGeo = new THREE.SphereGeometry(0.0122, 16, 12), EYE_BACK = 0.0105;

// ------------------------------------------------------------------ which body
// the toy look's kind and build pick a body; returns the variant name
export function variantFor(L) {
  if (L.kid) return L.female ? 'girl' : 'boy';
  const f = L.female ? 'woman' : 'man';
  if (L.elder) return f + 'Old';
  if (L.buff) return f + 'Fit';
  const w = L.width ?? 1, d = L.depth ?? 1;
  if (w * d > 1.22) return f + 'Heavy';
  if (w < 0.94) return f + 'Slim';
  return f;
}

// ------------------------------------------------------------------ the character
const bone = (parent, at, from) => { const b = new THREE.Bone(); b.position.set(at[0] - from[0], at[1] - from[1], at[2] - from[2]); b.userData.joint = true; parent.add(b); return b; };
const grp = (parent, p) => { const g = new THREE.Group(); g.position.set(p[0], p[1], p[2]); parent.add(g); return g; };

export function makeHuman(look, { lod = 'full' } = {}) {
  if (!DATA) return null;
  const L = look, name = variantFor(L), S = variantShape(name), J = S.joints;
  const g = new THREE.Group();
  const root = new THREE.Group(); root.userData.joint = true; g.add(root);
  const body = new THREE.Bone(); body.userData.joint = true; root.add(body);
  const O = [0, 0, 0];
  const hips = bone(body, J.hips, O);
  const legL = bone(hips, J.legL, J.hips), kneeL = bone(legL, J.kneeL, J.legL);
  const legR = bone(hips, J.legR, J.hips), kneeR = bone(legR, J.kneeR, J.legR);
  const torso = bone(hips, J.torso, J.hips);
  const armL = bone(torso, J.armL, J.torso), elbowL = bone(armL, J.elbowL, J.armL);
  const armR = bone(torso, J.armR, J.torso), elbowR = bone(armR, J.elbowR, J.armR);
  const head = bone(torso, J.head, J.torso);
  const handL = grp(elbowL, [J.wristL[0] - J.elbowL[0], J.wristL[1] - J.elbowL[1] - 0.06, J.wristL[2] - J.elbowL[2]]);
  const handR = grp(elbowR, [J.wristR[0] - J.elbowR[0], J.wristR[1] - J.elbowR[1] - 0.06, J.wristR[2] - J.elbowR[2]]);
  // in the same order as the joints in humans.bin (the skin indices point at these)
  const bones = [body, hips, legL, kneeL, legR, kneeR, torso, armL, elbowL, armR, elbowR, head];
  g.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);

  // what is worn: cut lines in the fields' units (armT 1 = elbow, 2 = wrist; legT 1 = knee, 2 = ankle; torsoT 1 = neck)
  const sleeves = L.sleeves ?? 'short';
  const outfit = {
    sleeve: sleeves === 'long' ? 1.93 : sleeves === 'short' ? 0.42 : -0.02, neck: 0.93, waistTop: 0.14,
    leg: L.shorts ? 0.62 : L.skirt ? 0.75 : 1.97, waistBottom: 0.2, shoe: 1.86,
    hairline: L.hairStyle === 'bald' ? 9 : L.hairStyle === 'buzz' ? 0.012 : 0, wornTop: true, wornBottom: true, wornShoe: true,
  };
  const ok = (k) => (a, b, c) => a[k] > 0 || b[k] > 0 || c[k] > 0;
  const okSkin = (a, b, c) => [a, b, c].some(f => f[0] <= 0 && f[1] <= 0 && f[2] <= 0);
  const okey = `${outfit.sleeve},${outfit.leg},${outfit.hairline}`;
  const add = (geo, m, shadow = true) => { const mesh = new THREE.SkinnedMesh(geo, m); mesh.castShadow = shadow; mesh.receiveShadow = true; mesh.userData.charGeo = true; mesh.userData.lod = lod; mesh.frustumCulled = false; g.add(mesh); mesh.bind(skeleton, new THREE.Matrix4()); return mesh; };
  const lip = new THREE.Color(L.skin).lerp(new THREE.Color(0x9c3f45), L.female ? 0.5 : 0.32).multiplyScalar(0.92);
  const brow = new THREE.Color(L.brows ?? L.hair).multiplyScalar(0.9);
  add(piece(name, lod, 'skin' + okey, outfit, okSkin), cutMaterial(0, { color: L.skin, roughness: 0.55 }, outfit, { lip, brow }));
  add(piece(name, lod, 'top' + okey, outfit, ok(0), 0.0075), cutMaterial(1, { color: L.jacket ?? L.shirt, roughness: 0.9 }, outfit));
  add(piece(name, lod, 'bottom' + okey, outfit, ok(1), 0.0055), cutMaterial(2, { color: L.pants, roughness: 0.85 }, outfit));
  add(piece(name, lod, 'shoe' + okey, outfit, ok(2), 0.01), cutMaterial(3, { color: L.shoes ?? 0x2a2c33, roughness: 0.55 }, outfit));
  if (L.hairStyle !== 'bald') add(piece(name, lod, 'hair' + okey, outfit, ok(3), L.hairStyle === 'buzz' ? 0.002 : 0.007), cutMaterial(4, { color: L.hair, roughness: 0.7 }, outfit));
  // eyes on the head joint
  for (const k of ['eyeL', 'eyeR']) {
    const e = new THREE.Mesh(eyeGeo, eyeMat(L.eyes ?? 0x5a3a22));
    const c = J[k === 'eyeL' ? 'lidL' : 'lidR']; e.position.set(c[0] - J.head[0], c[1] - J.head[1] - 0.001, c[2] - J.head[2] - EYE_BACK);
    head.add(e);
  }

  root.scale.setScalar(L.kid ? 1 : (L.scale ?? 1)); // after binding: the skin follows the scaled joints
  const P = { L, g, root, body, hips, legL, legR, kneeL, kneeR, torso, armL, armR, elbowL, elbowR, head, handL, handR, mouth: null };
  P.hold = grp(root, [0, J.armL[1] - 0.38, 0.42]);
  const side = grp(root, [J.armR[0] + 0.2, 0.11, 0.04]); side.rotation.y = Math.PI / 2; P.side = side;
  g.userData.parts = P;
  g.userData.skeleton = skeleton;
  g.userData.human = name; g.userData.joints = J;
  const legA = Math.hypot(J.legL[1] - J.kneeL[1], J.legL[2] - J.kneeL[2]);
  Object.assign(g.userData, { hipY: J.hips[1], legA, legB: J.hips[1] - legA, base: 1, squash: 0, handY: J.wristL[1] - J.elbowL[1] - 0.07 });
  g.userData.phase = Math.random() * 6;
  g.userData.look = look;
  return g;
}
