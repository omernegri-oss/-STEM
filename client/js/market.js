// The detailed shoppers and staff from the Blender roster (client/assets/market-characters): 100 skinned GLB
// characters with an 18-joint skeleton. They replace the built-in people on medium and high graphics; on low
// graphics and phones the light built-in people stay (each of these has about ten times the triangles).
//
// They move with the game's own animation (people.js animateCharacter: planted feet, carrying, baskets, carts,
// mops, gestures, being knocked over), driven through their bones; staff standing at their job play the
// character's own Work clip. Each file is fetched the first time someone needs it; until then the built-in
// person is used, so nothing waits for a download.
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

const BASE = new URL('../assets/market-characters/', import.meta.url);
// the store's jobs -> the roster's roles (the roster has no butcher or deli: the bakery staff wear the right whites)
const STAFF_ROLE = { cashier: 'Checkout', stocker: 'Produce', cleaner: 'Cleaning', guard: 'Security', butcher: 'Bakery', deli: 'Bakery', manager: 'Manager' };
const SHOPPER_POOL = 16; // how many different shoppers one session downloads (about 1.5 MB each)

let on = false, roster = null, loader = null, onLoad = null, warm = null;
const templates = new Map(); // file -> prepared template, or a promise while it loads
// one material for every character: their colours are baked into the vertices (one draw call per person
// instead of thirty-odd)
const skinMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68, metalness: 0 });

// call once at start: true on medium/high graphics. onReady(file) runs whenever another character arrives.
// warmUp(obj) prepares the drawing programs for the first one (so the first shopper to appear doesn't stall a frame)
export function initMarket(enabled, onReady, warmUp) {
  on = enabled; onLoad = onReady; warm = warmUp;
  if (!on || roster) return;
  roster = fetch(new URL('manifest.json', BASE)).then(r => r.ok ? r.json() : null).then(m => {
    if (!m?.characters?.length) { on = false; return null; }
    const byRole = new Map();
    for (const c of m.characters) { if (!byRole.has(c.role)) byRole.set(c.role, []); byRole.get(c.role).push(c); }
    roster = byRole;
    for (let i = 0; i < SHOPPER_POOL; i++) { const f = pick('Shopper', i); if (f) load(f); } // the session's shoppers, in the background
    return byRole;
  }).catch(() => { on = false; roster = null; return null; });
}
export const marketOn = () => on;

// which file a shopper (by seed) or a staff member (by job and seed) is; null if none or the list isn't in yet
function pick(role, seed) {
  if (!(roster instanceof Map)) return null;
  const list = roster.get(role);
  if (!list?.length) return null;
  const n = role === 'Shopper' ? Math.min(SHOPPER_POOL, list.length) : list.length;
  // the session's pool of shoppers is spread over the whole roster
  const i = Math.abs(Math.floor(seed)) % n;
  return list[role === 'Shopper' ? Math.floor(i * list.length / n) : i].file;
}

// downloads go two at a time, so the shopper pool never crowds out what the game itself is loading
const queue = []; let busy = 0;
function load(file, front = false) {
  if (templates.has(file)) return;
  // the loader is fetched only when a character is (and if it can't be, the built-in people simply stay)
  loader ||= import('three/addons/loaders/GLTFLoader.js').then(m => new m.GLTFLoader());
  let done; templates.set(file, new Promise(r => { done = r; }));
  (front ? queue.unshift.bind(queue) : queue.push.bind(queue))(() => loader.then(l => l.loadAsync(new URL(file, BASE).href))
    .then(g => {
      const t = prepare(g); templates.set(file, t);
      if (t && warm) { const w = warm; warm = null; try { w(instance(t, 'shopper')); } catch {} }
      onLoad?.(file);
    })
    .catch(e => { console.warn('character unavailable', file, e); templates.set(file, null); })
    .finally(() => { done(); busy--; pump(); }));
  pump();
}
function pump() { while (busy < 2 && queue.length) { busy++; queue.shift()(); } }

// once per file: bake the material colours into the vertices, measure the arms
function prepare(gltf) {
  const scene = gltf.scene;
  // The file's body is one mesh with a primitive per material (33 of them): the loader makes each a skinned mesh
  // with its own skeleton, i.e. 33 draws and 33 bone textures per person. Merge them into one mesh with the
  // material colours baked into the vertices, all on the first part's skeleton.
  const parts = []; scene.traverse(o => { if (o.isSkinnedMesh) parts.push(o); });
  if (!parts.length) return null;
  const mesh = parts[0];
  mesh.geometry = mergeParts(parts);
  for (const p of parts) {
    for (const m of Array.isArray(p.material) ? p.material : [p.material]) m.dispose();
    if (p !== mesh) { p.geometry.dispose(); p.removeFromParent(); }
  }
  mesh.material = skinMat;
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.frustumCulled = false; // a skinned mesh's bounds don't follow the pose; people are small anyway
  const bone = (name) => scene.getObjectByName(name);
  // A forearm modelled bent (holding a phone, a scanner, a baguette) rests at that angle: the game's arm poses
  // count from a straight arm, so the rest bend is taken off (and that hand keeps its prop up when free).
  const bend = (hand) => { const t = bone(hand).position; return -Math.atan2(t.z, -t.y); };
  const bendL = bend('HandL'), bendR = bend('HandR');
  const clips = new Map(gltf.animations.map(a => [a.name, a]));
  return { scene, bendL, bendR, clips, unit: bone('Character')?.scale.x ?? scene.children[0]?.scale.x ?? 1 };
}

function mergeParts(parts) {
  const names = ['position', 'normal', 'skinIndex', 'skinWeight'];
  let n = 0, ni = 0;
  for (const p of parts) { n += p.geometry.attributes.position.count; ni += p.geometry.index ? p.geometry.index.count : p.geometry.attributes.position.count; }
  const out = new THREE.BufferGeometry(), c = new THREE.Color();
  for (const name of names) {
    const a0 = parts[0].geometry.attributes[name], size = a0.itemSize;
    const Arr = a0.array.constructor, arr = new Arr(n * size);
    let o = 0;
    for (const p of parts) {
      const a = p.geometry.attributes[name];
      for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) arr[o++] = a.getComponent(i, k);
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size, a0.normalized));
  }
  const col = new Float32Array(n * 3), index = new (n > 65535 ? Uint32Array : Uint16Array)(ni);
  let base = 0, o = 0;
  for (const p of parts) {
    const g = p.geometry, cnt = g.attributes.position.count, m = Array.isArray(p.material) ? p.material[0] : p.material;
    c.copy(m.color || c.set(0xffffff)); // linear already
    for (let v = 0; v < cnt; v++) { col[(base + v) * 3] = c.r; col[(base + v) * 3 + 1] = c.g; col[(base + v) * 3 + 2] = c.b; }
    if (g.index) for (let k = 0; k < g.index.count; k++) index[o++] = base + g.index.getX(k);
    else for (let k = 0; k < cnt; k++) index[o++] = base + k;
    base += cnt;
  }
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.computeBoundingSphere();
  return out;
}

// A ready character for a shopper or a member of staff, or null (not loaded yet: use a built-in person)
export function makeMarketPerson(job, seed) {
  if (!on) return null;
  if (roster && !(roster instanceof Map)) return null; // the list is still coming
  const file = pick(job === 'shopper' ? 'Shopper' : STAFF_ROLE[job] || 'Shopper', seed);
  if (!file) return null;
  const t = templates.get(file);
  if (t === undefined) { load(file, true); return null; } // someone is waiting for this one: it jumps the queue
  if (!t || t instanceof Promise) return null;
  return instance(t, job);
}
// which file a job/seed maps to (actors.js rebuilds a built-in person once their file is in)
export function marketFileFor(job, seed) { return on ? pick(job === 'shopper' ? 'Shopper' : STAFF_ROLE[job] || 'Shopper', seed) : null; }

function instance(t, job) {
  const model = clone(t.scene);
  const g = new THREE.Group(); g.add(model);
  const b = (name) => model.getObjectByName(name);
  let skeleton = null; model.traverse(o => { if (o.isSkinnedMesh) skeleton = o.skeleton; });
  // The prop hand (bent in the model) becomes the game's "left" hand: the one people.js keeps a phone or a coffee
  // in while the other carries the basket, waves or points. When that is the model's own left hand, the game's
  // pose is mirrored onto the bones (mirrorPose below).
  const propL = t.bendL < -0.6, propR = t.bendR < -0.6;
  const mirror = propL && !propR;
  const side = mirror ? { l: 'L', r: 'R' } : { l: 'R', r: 'L' }; // game's left/right arm -> the model's bones
  const P = {
    root: model, body: model, hips: b('Hips'), torso: b('Spine'), head: b('Head'),
    armL: b('UpperArm' + side.l), elbowL: b('Forearm' + side.l), handL: b('Hand' + side.l),
    armR: b('UpperArm' + side.r), elbowR: b('Forearm' + side.r), handR: b('Hand' + side.r),
    legL: b('Thigh' + side.l), kneeL: b('Shin' + side.l), legR: b('Thigh' + side.r), kneeR: b('Shin' + side.r),
  };
  // where carried boxes and the basket go (same places as on a built-in person)
  P.hold = new THREE.Group(); P.hold.position.set(0, 0.92, 0.42); g.add(P.hold);
  P.side = new THREE.Group(); P.side.position.set(0.3, 0.11, 0.04); P.side.rotation.y = Math.PI / 2; g.add(P.side);
  const restL = mirror ? t.bendL : t.bendR, restR = mirror ? t.bendR : t.bendL;
  const u = g.userData;
  u.parts = P; u.market = { mirror, restL, restR, job };
  u.skeleton = skeleton; // disposed with the person (disposeOwned)
  u.unit = t.unit; // bone units -> metres
  u.legA = 0.41; u.legB = 0.365; // hip to knee, knee to ankle (bone units)
  u.hipY = 0.765; u.hipOff = 0.11; // standing hip height above the ankle; the ankle's height off the floor
  u.handY = -0.26; // the hand on the forearm bone (mop, baton)
  u.phase = Math.random() * 6;
  if (propL || propR) u.holdL = [-0.12, restL, 0.06]; // the prop hand stays up while it is free
  if (t.clips.has('Work') && job !== 'shopper') {
    u.mixer = new THREE.AnimationMixer(model);
    u.work = u.mixer.clipAction(t.clips.get('Work'));
  }
  g.userData.lowDone = true; // no far-away copy: it would be the same mesh
  return g;
}

// After the game has posed a market person for this frame: take the modelled rest bend off the elbows and, when the
// prop hand is the model's left, mirror the pose (the game's left side drives the model's left).
export function settleMarketPose(ch) {
  const m = ch.userData.market; if (!m) return;
  const P = ch.userData.parts;
  P.elbowL.rotation.x -= m.restL; P.elbowR.rotation.x -= m.restR;
  if (!m.mirror) return;
  for (const k of ['hips', 'torso', 'head', 'armL', 'armR', 'elbowL', 'elbowR', 'legL', 'legR', 'kneeL', 'kneeR']) {
    const r = P[k].rotation; r.y = -r.y; r.z = -r.z;
  }
}

// Staff standing at their job play the character's own Work clip; walking (or carrying, mopping...) hands back to the
// game's animation. Returns true while the clip is in charge this frame.
export function marketWork(ch, dt, working) {
  const u = ch.userData; if (!u.work) return false;
  if (working) {
    if (!u.work.isRunning()) u.work.reset().play();
    u.mixer.update(dt);
    return true;
  }
  if (u.work.isRunning()) { u.work.stop(); resetBones(ch); }
  return false;
}
function resetBones(ch) {
  const P = ch.userData.parts;
  for (const k of ['hips', 'torso', 'head', 'armL', 'armR', 'elbowL', 'elbowR', 'legL', 'legR', 'kneeL', 'kneeR']) P[k].quaternion.identity();
  P.hips.position.set(0, 0.88, 0);
}
