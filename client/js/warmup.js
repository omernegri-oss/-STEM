// Prepares the drawing programs (shaders) for everything that can appear in a store, so the game does not freeze
// for a moment the first time a new kind of thing comes into view (a shopper carrying a product, a printed shirt, a
// transparent bottle at the checkout). A program is made per combination of material settings (textures,
// transparency, instancing, ...), not per object, so a few products that between them use every kind of product
// material (on a shelf, far away and in a hand) and a sample of people are enough.
// It also paints every product's pictures (bread crusts, meat and cheese are painted in code) and sends the
// pictures to the graphics card. Done once per page: the materials are kept for the session.
// Two ways in:
// - prewarm(): from the main menu, in small pieces while the browser has nothing else to do, so it is all ready by
//   the time a store opens and the menu stays responsive;
// - warmShaders(): a store is opening. Whatever the menu did not get to is finished at once.
import * as THREE from 'three';
import { PRODUCTS } from '/shared/data.js';
import { unitGeo, unitGeoLow, productMaterials, sampleProducts } from './products3d.js';
import { disposeOwned } from './models.js';
import { printKeeper } from './people.js';

const MAPS = ['map', 'normalMap', 'roughnessMap', 'bumpMap', 'alphaMap', 'emissiveMap'];
let job = null, hurry = false, wake = null;
export const warmState = { step: 'waiting', done: false, ms: 0 };
// work in short slices (about 12 ms) and let the page draw a frame and answer the player in between (no pauses
// once the store is opening)
let slice = 0;
function pause() {
  if (hurry || performance.now() - slice < 12) return Promise.resolve();
  return new Promise(res => { const go = () => { wake = null; slice = performance.now(); res(); }; wake = go; setTimeout(go, 0); });
}
let release = null;
const untilHurry = () => hurry ? Promise.resolve() : new Promise(res => { release = res; });
export function prewarm(renderer, camera, scene, actors) {
  if (!job) job = run(renderer, camera, scene, actors);
  return job;
}
export function warmShaders(renderer, camera, scene, actors) {
  hurry = true; if (wake) wake(); if (release) { release(); release = null; }
  return prewarm(renderer, camera, scene, actors);
}
async function run(renderer, camera, scene, actors) {
  let busy = 0; const timed = (fn) => { const t = performance.now(); try { return fn(); } finally { busy += performance.now() - t; } };
  const g = new THREE.Group(), temp = [];
  // every product's materials: the painted pictures are made here, one product at a time
  warmState.step = 'products';
  // (once the store is opening, only what the programs need: the store paints what it shows itself)
  for (const p of PRODUCTS) { await pause(); if (hurry) break; timed(() => productMaterials(p)); }
  for (const p of sampleProducts(PRODUCTS)) {
    const mats = productMaterials(p);
    g.add(new THREE.Mesh(unitGeo(p), mats)); // in a hand, a basket or on the belt
    for (const geo of [unitGeo(p), unitGeoLow(p)]) { // on the shelves, near and far
      const im = new THREE.InstancedMesh(geo, mats, 1);
      im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3), 3);
      g.add(im); temp.push(im);
    }
  }
  // a sample of people, one at a time
  warmState.step = 'people';
  const people = await actors.samplesAsync(async () => { await pause(); });
  g.add(people);
  g.add(new THREE.Mesh(new THREE.PlaneGeometry(0.01, 0.01), printKeeper()));
  g.traverse(o => { o.frustumCulled = false; });
  // send every picture to the graphics card, a few at a time
  warmState.step = 'pictures';
  const texs = new Set();
  g.traverse(o => { for (const m of [].concat(o.material || [])) for (const k of MAPS) if (m[k]) texs.add(m[k]); });
  for (const p of PRODUCTS) for (const m of productMaterials(p)) for (const k of MAPS) if (m[k]) texs.add(m[k]);
  let n = 0;
  for (const t of texs) { if (n++ % 4 === 0) await pause(); if (hurry) break; timed(() => { try { renderer.initTexture(t); } catch {} }); }
  // the drawing programs. Where the graphics card builds programs in the background (KHR_parallel_shader_compile)
  // they are started here, one object at a time, while the menu stays smooth. Without it, building a program holds
  // the whole page (up to a second each on a slow card), so they wait for the store to open, and are then started
  // all together so the store's first frames are drawn first (as the game always did).
  warmState.step = 'programs';
  const parts = [...g.children.filter(o => o !== people), ...people.children];
  const parallel = renderer.extensions.has('KHR_parallel_shader_compile');
  if (!parallel) { warmState.step = 'programs wait for the store'; await untilHurry(); }
  const started = [];
  for (const o of parts) {
    await pause();
    const t = performance.now();
    try { started.push(renderer.compileAsync(o, camera, scene)); } catch (e) { console.warn('shader warm-up', e); }
    busy += performance.now() - t;
  }
  await Promise.all(started).catch(() => {});
  for (const im of temp) im.dispose();
  disposeOwned(people);
  Object.assign(warmState, { step: 'ready', done: true, ms: Math.round(busy) });
  return busy;
}
