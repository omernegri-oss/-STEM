// Fine surface detail on low graphics.
//
// Every combination of material features (bump map, normal map, roughness map, clear coat, ...) is a shader program
// of its own, and a program is prepared the first time it is needed: on a weak computer that is a stall of 50-100 ms
// each, while the store opens or in the middle of play. Products and people bring many such combinations. On low
// graphics the shared materials of products and people drop that detail and use a plain standard material with the
// same colour and picture, so they share the few programs the rest of the store already uses (and draw faster).
//
// - detailed(m) is called where a shared material (or a product's array of them) is handed out: it remembers the
//   material and gives back its simple twin on low graphics.
// - setSimpleDetail(on, scene) switches: the materials already in the scene are swapped for their twin (or back).
// The twins are made once and kept, like the shared materials they stand for (never disposed per object).
import * as THREE from 'three';

let simple = false;
const known = new WeakSet(), twinOf = new WeakMap(), fullOf = new WeakMap(), arrays = new WeakMap();
export const simpleDetail = () => simple;

const fine = (m) => m && m.isMeshStandardMaterial && (m.bumpMap || m.normalMap || m.roughnessMap || m.isMeshPhysicalMaterial);
function twin(m) {
  if (!fine(m)) return m;
  let s = twinOf.get(m); if (s) return s;
  // a clear coat reads as a shine: a little less roughness keeps glossy things looking glossy without it
  const coat = m.isMeshPhysicalMaterial ? m.clearcoat || 0 : 0;
  const rough = Math.min(1, m.roughness) * (m.roughnessMap ? 0.75 : 1) * (1 - 0.35 * coat);
  s = new THREE.MeshStandardMaterial({
    color: m.color, map: m.map, roughness: rough, metalness: m.metalness, emissive: m.emissive, emissiveMap: m.emissiveMap,
    emissiveIntensity: m.emissiveIntensity, alphaMap: m.alphaMap, alphaTest: m.alphaTest, transparent: m.transparent,
    opacity: m.opacity, side: m.side, depthWrite: m.depthWrite, depthTest: m.depthTest, blending: m.blending,
    vertexColors: m.vertexColors, flatShading: m.flatShading, envMap: m.envMap, envMapIntensity: m.envMapIntensity,
    polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor, polygonOffsetUnits: m.polygonOffsetUnits,
  });
  s.name = m.name; s.userData = { ...m.userData, simple: true };
  // a shader patch (the colour lift of meat and cheese) comes along, with its program key
  if (Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile')) s.onBeforeCompile = m.onBeforeCompile;
  if (Object.prototype.hasOwnProperty.call(m, 'customProgramCacheKey')) s.customProgramCacheKey = m.customProgramCacheKey;
  twinOf.set(m, s); fullOf.set(s, m);
  return s;
}

// a shared material, or a product's array of them, as it should be used now
export function detailed(m) {
  if (Array.isArray(m)) {
    for (const x of m) known.add(x);
    if (!simple) return m;
    let a = arrays.get(m); if (!a) { a = m.map(twin); arrays.set(m, a); fullOf.set(a, m); }
    return a;
  }
  if (m) known.add(m);
  return simple ? twin(m) : m;
}

// low graphics on or off: swap the materials already in the scene
export function setSimpleDetail(on, root) {
  if (on === simple) return;
  simple = on;
  const one = (m) => (on ? (known.has(m) ? twin(m) : m) : fullOf.get(m) || m);
  root?.traverse(o => {
    const m = o.material; if (!m) return;
    if (Array.isArray(m)) o.material = on ? (m.some(x => known.has(x)) ? detailed(fullOf.get(m) || m) : m) : fullOf.get(m) || m.map(one);
    else o.material = one(m);
  });
}
