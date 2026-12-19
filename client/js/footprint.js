import * as THREE from 'three';

// Shared soft footprint, also visible with real-time shadows disabled.
const plane = new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2);
const materials = new Map();
export function footprint(parent, width, depth, power = 4) {
  if (!materials.has(power)) {
    const pixels = new Uint8Array(64*64*4);
    for (let i=0;i<4096;i++) {
      const x = (i%64-31.5)/32, z = (Math.floor(i/64)-31.5)/32;
      pixels[4*i+3] = 148*Math.max(0,1-Math.pow(x,power)-Math.pow(z,power))**3;
    }
    const map = new THREE.DataTexture(pixels,64,64);
    map.magFilter = map.minFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    materials.set(power,new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false}));
  }
  const mesh = new THREE.Mesh(plane,materials.get(power));
  mesh.scale.set(width,1,depth);
  mesh.position.y = 0.012;
  mesh.raycast = () => {};
  parent?.add(mesh);
  return mesh;
}
