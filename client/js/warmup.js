// Prepares the drawing programs (shaders) for everything that can appear in a store while the store loads, so
// the game does not freeze for a moment the first time a new kind of thing comes into view (a shopper carrying a
// product, a printed shirt, a transparent bottle at the checkout). A program is made per combination of material
// settings (textures, transparency, instancing, ...), not per object, so a few products that between them use
// every kind of product material (on a shelf, far away and in a hand) and a sample of people are enough. Runs
// once per page: the products' and people's materials are kept for the session, so their programs stay ready.
import * as THREE from 'three';
import { PRODUCTS } from '/shared/data.js';
import { unitGeo, unitGeoLow, productMaterials, sampleProducts } from './products3d.js';
import { disposeOwned } from './models.js';
import { printKeeper } from './people.js';

let done = false;
export async function warmShaders(renderer, camera, scene, actors) {
  if (done) return 0;
  done = true;
  const t0 = performance.now(), g = new THREE.Group(), temp = [];
  for (const p of sampleProducts(PRODUCTS)) {
    const mats = productMaterials(p);
    g.add(new THREE.Mesh(unitGeo(p), mats)); // in a hand, a basket or on the belt
    for (const geo of [unitGeo(p), unitGeoLow(p)]) { // on the shelves, near and far
      const im = new THREE.InstancedMesh(geo, mats, 1);
      im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3), 3);
      g.add(im); temp.push(im);
    }
  }
  const people = actors.samples(); g.add(people);
  g.add(new THREE.Mesh(new THREE.PlaneGeometry(0.01, 0.01), printKeeper()));
  g.traverse(o => { o.frustumCulled = false; });
  try {
    if (renderer.compileAsync) await renderer.compileAsync(g, camera, scene); else renderer.compile(g, camera, scene);
  } catch (e) { console.warn('shader warm-up', e); }
  for (const im of temp) im.dispose();
  disposeOwned(people);
  return performance.now() - t0;
}
