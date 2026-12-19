import {sculpt} from './sculpt.js';
// Renderer, camera, lighting with a day/night cycle, and the street environment around the store.
import * as THREE from 'three';
import { B, C, S, mat, makeStreetLamp, rng, textTexture, mergeStatic } from './models.js';
import { treeField, makeCar, CAR_KINDS, outdoor, setOutdoorEnv, setOutdoorLevel } from './street.js';
import { flowerField } from './flowers.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { pbr, setTextureQuality } from './textures.js';
import { OUT_SIDE, LOT_W, LOT_BACK } from '/shared/grid.js';

// Trees and flowers are only drawn (nothing picks or tests against them), so once their geometry is on the
// graphics card the browser's copy is let go: that saves tens of megabytes on phones.
// The outdoor panorama: plain (uncompressed) Radiance RGBE written by tools/hdri-env.py, turned into half
// floats and blurred into the same kind of reflection map the room gives (256 a side, so the materials
// that use it share their shader programs with the rest).
async function loadOutdoorEnv(pmrem) {
  const buf = new Uint8Array(await (await fetch('tex/outdoor.hdr')).arrayBuffer());
  let p = 0;
  const line = () => { const s = p; while (buf[p] !== 10) p++; return String.fromCharCode(...buf.subarray(s, p++)); };
  while (line() !== '');
  const [, h, , w] = line().split(' ').map(Number);
  const data = new Uint16Array(w * h * 4), toHalf = THREE.DataUtils.toHalfFloat;
  for (let i = 0; i < w * h; i++, p += 4) {
    const f = buf[p + 3] ? 2 ** (buf[p + 3] - 136) : 0;
    data[i * 4] = toHalf(buf[p] * f); data[i * 4 + 1] = toHalf(buf[p + 1] * f); data[i * 4 + 2] = toHalf(buf[p + 2] * f); data[i * 4 + 3] = 0x3c00;
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping; tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.flipY = true; tex.needsUpdate = true;
  const room = new THREE.Scene(); room.background = tex;
  const env = pmrem.fromScene(room, 0, 0.1, 10).texture;
  tex.dispose();
  return env;
}

function freeAfterUpload(obj) {
  obj.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry; g.computeBoundingSphere(); g.computeBoundingBox();
    for (const a of [...Object.values(g.attributes), g.index]) if (a) a.onUpload(function () { this.array = null; });
  });
  return obj;
}

// An electric car charger on the kerb at the head of a parking space (x, z), with the space painted green and an
// arrow-bolt on it. With a car: it is parked nose in (its centre at carX) with the cable plugged into the front
// wing and the charger's light green; without one the light is blue and the cable hangs on its hook.
const chargerM = { body: new THREE.MeshStandardMaterial({ color: 0xe9ecef, roughness: 0.35, metalness: 0.2 }), dark: new THREE.MeshStandardMaterial({ color: 0x23272b, roughness: 0.6 }),
  screen: new THREE.MeshStandardMaterial({ color: 0x0b1620, emissive: 0x2a7fd4, emissiveIntensity: 0.55, roughness: 0.1 }),
  busy: new THREE.MeshStandardMaterial({ color: 0x0f3d1f, emissive: 0x22e06a, emissiveIntensity: 1.4 }), free: new THREE.MeshStandardMaterial({ color: 0x0f2a3d, emissive: 0x38a0ff, emissiveIntensity: 1.4 }),
  cable: new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.5 }), paint: new THREE.MeshStandardMaterial({ color: 0x1f8a4c, roughness: 0.8 }), white: new THREE.MeshStandardMaterial({ color: 0xf1f1ea, roughness: 0.7 }) };
let boltGeo = null;
function charger(parent, x, z, car, carX, obs) {
  const g = new THREE.Group(); g.position.set(x, 0, z); parent.add(g);
  const len = 4.6;
  const pad = new THREE.Mesh(new THREE.BoxGeometry(len, 0.008, 2.3), chargerM.paint); pad.position.set(-len / 2 - 0.25, 0.006, 0); g.add(pad);
  if (!boltGeo) { const s = new THREE.Shape([[0.12, 0.5], [-0.22, -0.02], [0.0, -0.02], [-0.1, -0.5], [0.24, 0.06], [0.02, 0.06], [0.12, 0.5]].map(([a, b]) => new THREE.Vector2(a, b))); boltGeo = new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2).scale(1.3, 1, 1.3); }
  const bolt = new THREE.Mesh(boltGeo, chargerM.white); bolt.position.set(-len / 2 - 0.25, 0.012, 0); bolt.rotation.y = Math.PI / 2; g.add(bolt);
  // the post: a base, a tall rounded body, a screen and a light strip, a holster with the connector
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.42), chargerM.dark); base.position.y = 0.06; g.add(base);
  const body = new THREE.Mesh(new RoundedBoxGeometry(0.32, 1.45, 0.3, 3, 0.06), chargerM.body); body.position.y = 0.84; body.castShadow = true; g.add(body);
  const scr = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.24, 0.18), chargerM.screen); scr.position.set(-0.17, 1.2, 0); g.add(scr);
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.5, 0.03), car ? chargerM.busy : chargerM.free); led.position.set(-0.165, 0.7, 0); g.add(led);
  const hol = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.1), chargerM.dark); hol.position.set(-0.03, 0.95, 0.19); g.add(hol);
  let pts;
  if (car) {
    car.position.set(carX - x, 0, 0); car.rotation.y = Math.PI; g.add(car); // nose towards the charger
    const fx = carX - x + car.userData.vehicle.len / 2 - 0.55; // the charge port on the front wing
    pts = [[-0.03, 0.95, 0.24], [-0.15, 0.5, 0.45], [-0.35, 0.05, 0.75], [fx + 0.2, 0.1, 0.92], [fx, 0.72, 0.93]];
    obs.push({ x: carX, z, hx: car.userData.vehicle.len / 2, hz: 0.95 });
  } else {
    const plug = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 0.07), chargerM.dark); plug.position.set(-0.05, 0.98, 0.26); g.add(plug);
    pts = [[-0.05, 0.9, 0.26], [-0.12, 0.35, 0.3], [-0.1, 0.12, 0.2], [-0.04, 0.5, 0.17], [0, 0.88, 0.16]];
  }
  const cable = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), 24, 0.018, 6), chargerM.cable); g.add(cable);
  obs.push({ x, z, r: 0.3 });
}

// quality: 'low' (no shadows, no effects), 'medium' (shadows, one render pass: the default), 'high' (adds ambient
// occlusion and bloom, which draw the whole scene again and need a good graphics card)
// Rendering resolution, as a share of the screen's own pixels: each level starts at its first number and the
// game sharpens itself (up to the second) while it runs smoothly, or softens back when it doesn't
// (see sharpen() and main.js). Phones and laptops with sharp screens get a much crisper picture that way.
// On very big screens (4K) the total number of pixels is capped instead, so the frame rate holds.
const RES = { low: [1, 2], medium: [1.25, 2], high: [1.5, 2] };
const PIXEL_CAP = { low: 4800000, medium: 4800000, high: 8400000 };
const SHADOW = { low: 1024, medium: 2048, high: 4096 };
export function createScene(canvas, { quality = 'medium' } = {}) {
  const low = quality === 'low';
  let level = quality;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !low, powerPreference: 'high-performance' });
  setTextureQuality(low, renderer.capabilities.getMaxAnisotropy());
  const dpr = () => window.devicePixelRatio || 1;
  const nativePixels = new URLSearchParams(location.search).has('native4k'); // tests: draw exactly one pixel per screen pixel
  let res = RES[quality][0];
  const ratio = () => nativePixels ? 1 : Math.min(dpr(), res, Math.sqrt(PIXEL_CAP[level] / Math.max(1, innerWidth * innerHeight)));
  function applyRatio() { const r = ratio(); if (renderer.getPixelRatio() !== r) renderer.setPixelRatio(r); }
  applyRatio();
  renderer.shadowMap.enabled = !low;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xa7bfd6);
  scene.fog = new THREE.Fog(0xb4c4d2, 28, 98);

  const camera = new THREE.PerspectiveCamera(48, 1, 0.05, 300);
  // the sky: a dome around the camera, deeper blue overhead, the haze colour at the horizon, slow drifting clouds
  const sky = new THREE.Mesh(new THREE.SphereGeometry(250, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { horizon: { value: new THREE.Color(0xb4c4d2) }, top: { value: new THREE.Color(0x5d8fc4) }, clouds: { value: 1 }, time: { value: 0 } },
    vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform vec3 horizon; uniform vec3 top; uniform float clouds; uniform float time; varying vec3 vDir;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), u.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), u.x), u.y); }
      float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * n(p); p *= 2.03; a *= 0.5; } return v; }
      void main() {
        float y = max(vDir.y, 0.0);
        vec3 col = mix(horizon, top, pow(y, 0.55));
        vec2 uv = vDir.xz / (vDir.y + 0.12) * 1.6 + vec2(time * 0.004, time * 0.0015);
        float c = smoothstep(0.52, 0.78, fbm(uv)) * smoothstep(0.02, 0.25, y) * clouds;
        col = mix(col, mix(vec3(1.0), horizon, 0.25) * (0.85 + 0.15 * fbm(uv * 3.0)), c * 0.85);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  sky.renderOrder = -1; sky.frustumCulled = false; scene.add(sky);
  sky.onBeforeRender = () => { sky.position.copy(camera.position); sky.material.uniforms.time.value = performance.now() / 1000; };
  scene.add(camera); // so first-person view models attached to the camera render
  // image-based lighting for realistic reflections on glass, steel and packaging
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.4;
  // a photo panorama of a real car park for what shines outside (see street.js); not on low graphics
  if (quality !== 'low') loadOutdoorEnv(pmrem).then(setOutdoorEnv, e => console.warn('outdoor reflections unavailable', e));
  const hemi = new THREE.HemisphereLight(0xdfe7f0, 0x6f6658, 1.0);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1de, 2.6);
  sun.castShadow = true;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun); scene.add(sun.target);
  const fill = new THREE.DirectionalLight(0xc7d2fe, 0.35); fill.position.set(-20, 15, -10); scene.add(fill);

  // interior night lights (no shadows: cheap)
  const interior = [];
  for (let i = 0; i < 4; i++) { const l = new THREE.PointLight(0xfff1d0, 0, 18, 1.6); l.visible = false; scene.add(l); interior.push(l); }

  const sectors=[],breeze={value:0};
  const env = new THREE.Group(); scene.add(env);
  const state = { W: 12, D: 9, streetLamps: [], windows: [], obstacles: [] };

  function resize() {
    applyRatio();
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    if (composer) { composer.setSize(w, h); composer.setPixelRatio(renderer.getPixelRatio()); }
  }
  // high quality: ambient occlusion + soft bloom on the fluorescent lights
  let composer = null;
  const makeComposer = () => {
    // the scene is drawn into a 4x multisampled buffer so edges stay smooth with the effects on
    const rt = new THREE.WebGLRenderTarget(window.innerWidth * renderer.getPixelRatio(), window.innerHeight * renderer.getPixelRatio(), { type: THREE.HalfFloatType, samples: 4 });
    composer = new EffectComposer(renderer, rt);
    composer.addPass(new RenderPass(scene, camera));
    const ao = new GTAOPass(scene, camera, window.innerWidth, window.innerHeight);
    ao.updateGtaoMaterial({ radius: 0.48, distanceExponent: 1.5, thickness: 1, scale: 1 });
    ao.blendIntensity = 0.75;
    // Bound auxiliary buffers only. Scene, depth-tested color and final composition stay native.
    const addEffect=pass=>{
      const resizeEffect=pass.setSize.bind(pass);
      pass.setSize=(w,h)=>{
        const scale=Math.min(1,1920/w,1080/h);
        resizeEffect(Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale)));
      };
      composer.addPass(pass);
    };
    // Three r170. Preserve geometry normals, GTAO and denoise. Apply the same
    // multiplicative blend in both bloom extraction and output instead of copying 4K buffers.
    ao.needsSwap=false;
    ao.output=GTAOPass.OUTPUT.Off;
    addEffect(ao);
    const bloom=new UnrealBloomPass(new THREE.Vector2(innerWidth,innerHeight),.4,.3,1.8);
    const output=new OutputPass();
    for(const mat of [bloom.materialHighPassFilter,output.material]){
      mat.uniforms.ambientMap={value:ao.pdRenderTarget.texture};
      mat.uniforms.ambientMix={value:ao.blendIntensity};
      mat.fragmentShader=mat.fragmentShader.replace('uniform sampler2D tDiffuse;', 'uniform sampler2D tDiffuse, ambientMap; uniform float ambientMix;')
        .replace('texture2D( tDiffuse, vUv )','(texture2D(tDiffuse,vUv)*mix(vec4(1.),texture2D(ambientMap,vUv),ambientMix))');
    }
    output.uniforms.glowMap={value:bloom.renderTargetsHorizontal[0].texture};
    output.material.fragmentShader=output.material.fragmentShader.replace('uniform sampler2D tDiffuse,','uniform sampler2D glowMap; uniform sampler2D tDiffuse,')
      .replace('gl_FragColor = (texture2D','gl_FragColor = vec4(texture2D(glowMap,vUv).rgb,0.) + (texture2D');
    const draw=bloom.fsQuad.render.bind(bloom.fsQuad);
    bloom.fsQuad.render=r=>{if(bloom.fsQuad.material!==bloom.blendMaterial)draw(r)};
    addEffect(bloom);
    composer.addPass(output);
  };
  if (quality === 'high') { try { makeComposer(); } catch (e) { console.warn('post-processing unavailable', e); composer = null; } }
  const shadowSize = (q) => Math.min(SHADOW[q], renderer.capabilities.maxTextureSize);
  sun.shadow.mapSize.set(shadowSize(quality), shadowSize(quality));
  // The sun's shadow follows what the camera looks at, over an area that grows with the camera's distance,
  // so shadows near the player are fine-grained and the far side of the street gets shadows too. Its centre
  // moves in whole shadow texels so the edges don't crawl as the camera moves.
  const sunOff = new THREE.Vector3(-30, 40, 20), focus = new THREE.Vector3(), look = new THREE.Vector3(), lightRot = new THREE.Matrix4(), inv = new THREE.Matrix4();
  let shadowExt = 0;
  function fitShadow() {
    camera.getWorldDirection(look);
    const t = look.y < -0.08 ? Math.min(70, camera.position.y / -look.y) : 16;
    focus.copy(camera.position).addScaledVector(look, t); focus.y = 0;
    const ext = Math.max(16, Math.min(56, Math.ceil((t * 0.8 + 9) / 4) * 4));
    if (ext !== shadowExt) { shadowExt = ext; Object.assign(sun.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext, near: 1, far: 160 }); sun.shadow.camera.updateProjectionMatrix(); }
    const texel = 2 * ext / sun.shadow.mapSize.x;
    lightRot.lookAt(sunOff, look.set(0, 0, 0), THREE.Object3D.DEFAULT_UP); inv.copy(lightRot).invert();
    focus.applyMatrix4(inv); focus.x = Math.round(focus.x / texel) * texel; focus.y = Math.round(focus.y / texel) * texel; focus.applyMatrix4(lightRot);
    sun.target.position.copy(focus); sun.position.copy(focus).add(sunOff);
  }
  // The shadow map is redrawn every frame (frames of even cost keep the motion smooth); only while the game is
  // struggling with the picture already as soft as this level goes is it redrawn every other frame.
  let shadowSkip = false, fogNear = 9, fogFar = 52;
  renderer.shadowMap.autoUpdate = false;
  function render() {
    const now = performance.now();
    breeze.value = now * 0.001;
    const up = Math.max(0, camera.position.y - 2); scene.fog.near = fogNear + up * 1.3; scene.fog.far = fogFar + up * 2.6;
    for (const cell of sectors) { // grass and flower patches far from the camera are skipped
      const dx = Math.max(0, Math.abs(camera.position.x - cell.x) - 5), dz = Math.max(0, Math.abs(camera.position.z - cell.z) - 5);
      cell.mesh.visible = dx * dx + dz * dz < cell.range * cell.range;
    }
    shadowSkip = slow && res <= RES[level][0] ? !shadowSkip : false;
    if (renderer.shadowMap.enabled && !shadowSkip) { fitShadow(); renderer.shadowMap.needsUpdate = true; }
    if (composer) composer.render(); else renderer.render(scene, camera);
  }
  // one step sharper (dir 1) or softer (-1) within the level's range; returns the new ratio, or 0 if it can't
  let slow = false;
  function sharpen(dir) {
    const [lo, hi] = RES[level], top = Math.min(hi, Math.max(lo, dpr()));
    const next = Math.max(lo, Math.min(top, res + dir * 0.25));
    slow = dir < 0 && next === lo;
    if (next === res) return 0;
    res = next; resize();
    return res;
  }
  window.addEventListener('resize', resize); resize();

  function buildEnvironment(W, D, rival = false) {
    state.W = W; state.D = D;
    sectors.length=0;env.clear(); state.streetLamps = []; state.windows = [];
    const r = rng(1234);
    const keepApart = new Set();
    const obs = []; // what you can't walk through outside: { x, z, r } circles and { x, z, hx, hz } boxes
    const trees = []; // collected here and built together at the end (three draw calls for all of them)
    const tree = (x, z, s = 1) => { trees.push({ x, z, s, lite: low || Math.abs(x - W / 2) > W / 2 + 22 || z > D + 25 || z < -8 }); obs.push({ x, z, r: 0.26 * s }); };
    const lamp = (x, z, ry) => { const l = makeStreetLamp(); l.position.set(x, 0, z); l.rotation.y = ry; env.add(l); state.streetLamps.push(l); obs.push({ x, z, r: 0.14 }); };
    const X0 = -OUT_SIDE - 10, X1 = W + OUT_SIDE + 10, LEN = X1 - X0, XC = (X0 + X1) / 2; // the street runs past the walkable ends
    const lotX0 = W + 1.5, lotX1 = W + LOT_W - 0.5, drive0 = W + 4, drive1 = W + 11; // car park beside the store, its driveway
    // ground
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), pbr('grass', 300, 300));
    grass.rotation.x = -Math.PI / 2; grass.position.set(W / 2, -0.02, D / 2); grass.receiveShadow = true; env.add(grass);
    // sidewalk with tile texture
    const sw = new THREE.Mesh(new THREE.PlaneGeometry(LEN, 4.4), pbr('concrete', LEN, 4.4));
    sw.rotation.x = -Math.PI / 2; sw.position.set(XC, 0.005, D + 2.7); sw.receiveShadow = true; env.add(sw);
    // kerb, dropped at the loading zone (the delivery truck backs onto the pavement) and at the car park driveway
    const kerbM = pbr('concrete', LEN, 0.4, { color: 0xbdbbb6 });
    const kerbs = [[X0, -1.6], [5.6, drive0], [drive1, X1]];
    for (const [a, b] of kerbs) B(env, b - a, 0.14, 0.25, 0, (a + b) / 2, 0.05, D + 4.95, { shadow: false, material: kerbM });
    for (const [a, b] of [[-1.6, 5.6], [drive0, drive1]]) { const ramp = B(env, b - a, 0.04, 0.5, 0, (a + b) / 2, 0.0, D + 4.95, { shadow: false, material: kerbM }); ramp.rotation.x = 0.05; }
    // store apron / patio in front
    const ap = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.4, 0.6), pbr('concrete', W, 0.6, { color: 0xcfcdc8 })); ap.rotation.x = -Math.PI / 2; ap.position.set(W / 2, 0.008, D + 0.8); env.add(ap);
    // road
    const road = new THREE.Mesh(new THREE.PlaneGeometry(LEN + 60, 7), pbr('asphalt', LEN + 60, 7));
    road.rotation.x = -Math.PI / 2; road.position.set(XC, -0.005, D + 8.6); road.receiveShadow = true; env.add(road);
    // zebra crossings beside the store and further down, then centre-line dashes that stop short of them
    const zebras = [W + 2.6, -16, W + 34];
    for (const zx of zebras) for (let z = D + 5.95; z < D + 11.4; z += 1.0) B(env, 2.6, 0.01, 0.5, 0xeceae3, zx, 0.006, z, { shadow: false, rough: 0.6 });
    for (let x = X0 - 20; x < X1 + 20; x += 6) if (zebras.every(zx => Math.abs(x - zx) > 3.4)) B(env, 3, 0.01, 0.12, 0xe8e6df, x, 0.005, D + 8.6, { shadow: false, rough: 0.7 });
    // drains along both kerbs and manhole covers in the road
    for (let x = X0 + 4; x < X1 - 4; x += 13) { B(env, 0.55, 0.012, 0.28, 0x26282b, x, 0.006, D + 5.6, { shadow: false, metal: 0.6, rough: 0.6 }); B(env, 0.55, 0.012, 0.28, 0x26282b, x + 6, 0.006, D + 11.6, { shadow: false, metal: 0.6, rough: 0.6 }); }
    for (const [mx, mz] of [[-14, D + 7.6], [W / 2 + 3, D + 9.8], [W + 14, D + 7.2], [-41, D + 9.6], [W + 45, D + 7.4]]) C(env, 0.36, 0.36, 0.012, 0x34363a, mx, 0.006, mz, { shadow: false, metal: 0.7, rough: 0.45, seg: 20 });
    for (const z of [D + 5.4, D + 11.8]) B(env, LEN + 60, 0.01, 0.1, 0xe8e6df, XC, 0.004, z, { shadow: false, rough: 0.7 });
    // sidewalks across the street (by the road and in front of the houses)
    const swM = pbr('concrete', LEN, 3);
    B(env, LEN, 0.1, 3, 0, XC, 0.03, D + 13.6, { shadow: false, material: swM });
    B(env, LEN, 0.1, 3, 0, XC, 0.03, D + 26.5, { shadow: false, material: swM });
    for (let x = X0 + 6; x < X1 - 4; x += 10) tree(x + r() * 2, D + 13.5, 0.8);
    for (let x = X0 + 10; x < X1 - 6; x += 12) lamp(x, D + 12.6, -Math.PI / 2);

    // ---- the park between the street and the houses: gravel paths, a fountain on a round plaza, benches,
    // flower beds, a playground, lots of trees
    const PZ = D + 20, FX = W / 2; // the long path and the fountain
    const soil=document.createElement('canvas');soil.width=1024;soil.height=512;
    const ctx=soil.getContext('2d'),scatter=rng(4321);
    ctx.fillStyle='#b79269';ctx.fillRect(0,0,1024,512);
    for(let i=0;i<55000;i++){
      const x=scatter()*1024,y=scatter()*512,k=i<450?scatter()*33+5:scatter()**5*2.9+.42;
      ctx.fillStyle=scatter()<.5?'#795030':'#ffe2a5';
      ctx.globalAlpha=(k>4?.045:.17)*scatter()+.028;
      ctx.beginPath();ctx.ellipse(x,y,k*1.33,k*.76,scatter()*.95,0,Math.PI*2);ctx.fill();
    }
    const gravel=new THREE.CanvasTexture(soil);gravel.colorSpace=THREE.SRGBColorSpace;
    gravel.wrapS=gravel.wrapT=THREE.RepeatWrapping;gravel.repeat.set((LEN-16)/4,1);gravel.anisotropy=8;
    const pathM=new THREE.MeshStandardMaterial({map:gravel,bumpMap:gravel,bumpScale:.019,roughness:1});
    const plazaM=pbr('concrete',10.4,10.4,{color:0xcdbda2});
    const bend=x=>.43*Math.sin((x-FX)*.48)+.19*Math.sin((x-FX)*.97);
    const ribbon=new THREE.PlaneGeometry(LEN-16,2.08,Math.floor(LEN*14),4).rotateX(-Math.PI/2);
    const v=ribbon.attributes.position;
    for(let i=0;i<v.count;i++){
      const x=v.getX(i)+XC;
      v.setZ(i,v.getZ(i)+bend(x)+.047*Math.sin(13*x)+.026*Math.sin(i*71));
    }
    const trail=new THREE.Mesh(ribbon,pathM);trail.position.set(XC,.014,PZ);trail.receiveShadow=true;env.add(trail);
    
    const cross = [FX, -30, W + 30];
    for (const x of cross) B(env, 2, 0.02, 9.8, 0, x, 0.011, D + 20, { shadow: false, material: pathM });
    C(env, 5.2, 5.2, 0.022, 0, FX, 0.013, PZ, { shadow: false, material: plazaM, seg: 40 });
    // fountain: stone basin, water, a pedestal with a bowl that spills over
    const stone = 0xc9c3b6, waterM = new THREE.MeshStandardMaterial({ color: 0x4f9cc4, roughness: 0.04, metalness: 0.15, emissive: 0x0b2a3a, emissiveIntensity: 0.4 });
    C(env, 2.5, 2.6, 0.55, stone, FX, 0.27, PZ, { seg: 36, rough: 0.8 });
    C(env, 2.25, 2.25, 0.05, 0, FX, 0.5, PZ, { seg: 36, material: waterM, shadow: false });
    C(env, 0.22, 0.32, 1.35, stone, FX, 1.0, PZ, { seg: 16, rough: 0.8 });
    C(env, 0.95, 0.35, 0.28, stone, FX, 1.72, PZ, { seg: 24, rough: 0.8 });
    C(env, 0.85, 0.85, 0.04, 0, FX, 1.85, PZ, { seg: 24, material: waterM, shadow: false });
    C(env, 0.12, 0.16, 0.5, stone, FX, 2.05, PZ, { seg: 12, rough: 0.8 });
    const spill = new THREE.Mesh(new THREE.CylinderGeometry(0.97, 1.5, 1.15, 28, 1, true), new THREE.MeshStandardMaterial({ color: 0xbfe3f5, transparent: true, opacity: 0.35, roughness: 0.05, depthWrite: false, side: THREE.DoubleSide }));
    spill.position.set(FX, 1.15, PZ); env.add(spill);
    obs.push({ x: FX, z: PZ, r: 2.6 });
    // flower beds on the plaza corners: roses, cyclamen, tulips, and daisies with lavender behind them
    const soilM = pbr('soil', 2.8, 1.2), plants = [];
    const beds = [['rose', 0.42], ['cyclamen', 0.28], ['tulip', 0.16], ['daisy', 0.2]];
    for (const [bi, [ax, az]] of [[-1, -1], [1, -1], [-1, 1], [1, 1]].entries()) {
      const bx = FX + ax * 4.7, bz = PZ + az * 3.3, [kind, step] = beds[bi];
      B(env, 3.0, 0.32, 1.4, 0x8b8378, bx, 0.16, bz, { rough: 0.9 });
      { // the earth heaped a little in the middle, lumpy
        const g = new THREE.PlaneGeometry(2.8, 1.2, 28, 12).rotateX(-Math.PI / 2), p = g.attributes.position;
        for (let i = 0; i < p.count; i++) { const x = p.getX(i) / 1.4, z = p.getZ(i) / 0.6; p.setY(i, 0.05 * Math.max(0, 1 - x * x) ** 0.5 * Math.max(0, 1 - z * z) ** 0.5 + (r() - 0.5) * 0.012); }
        g.computeVertexNormals(); const m = new THREE.Mesh(g, soilM); m.position.set(bx, 0.328, bz); m.receiveShadow = true; env.add(m);
      }
      for (let x = -1.3 + step / 2; x < 1.3; x += step) for (let z = -0.5 + step / 2; z < 0.5; z += step) {
        const k = kind === 'daisy' && z * az > 0.15 ? 'lavender' : kind; // lavender along the back of the daisy bed
        if (k === 'lavender' && (Math.round(x / step) % 2)) continue;
        plants.push({ x: bx + x + (r() - 0.5) * step * 0.4, z: bz + z + (r() - 0.5) * step * 0.4, kind: k });
      }
      obs.push({ x: bx, z: bz, hx: 1.5, hz: 0.7 });
    }
    const fl = freeAfterUpload(flowerField(low?plants.filter((_,i)=>i%3===0):plants, r)); fl.position.y = 0.35; env.add(fl); keepApart.add(fl); // (merging would drop the flower colours)
    // benches with backs along the long path, facing it, and bins beside some of them
    const bench = (x, z, face) => {
      const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = face; env.add(g);
      for (const k of [-0.13, 0, 0.13]) B(g, 1.7, 0.05, 0.11, 0x92400e, 0, 0.46, k, { rough: 0.7 });
      for (const k of [0.62, 0.78]) B(g, 1.7, 0.1, 0.04, 0x92400e, 0, k, -0.24, { rough: 0.7 });
      for (const s of [-0.72, 0.72]) { B(g, 0.07, 0.46, 0.4, 0x2f3438, s, 0.23, 0, { metal: 0.6 }); B(g, 0.07, 0.5, 0.06, 0x2f3438, s, 0.68, -0.24, { metal: 0.6 }); }
      obs.push({ x, z, hx: 0.9, hz: 0.9 }); // (turned either way along the path, so square)
    };
    for (let x = X0 + 14, i = 0; x < X1 - 14; x += 9, i++) {
      if (Math.abs(x - FX) < 7 || cross.some(c => Math.abs(x - c) < 2.5)) continue;
      const side = i % 2 ? 1 : -1;
      bench(x, PZ + side * 1.75, side > 0 ? Math.PI : 0);
      if (i % 3 === 0) { C(env, 0.24, 0.22, 0.8, 0x3f4a3c, x + 1.3, 0.4, PZ + side * 1.6, { rough: 0.6 }); obs.push({ x: x + 1.3, z: PZ + side * 1.6, r: 0.26 }); }
    }
    for (const x of [FX - 12, FX + 12, -30, W + 30, X0 + 20, X1 - 20]) lamp(x, PZ - 1.4, 0);
    // playground: sand, a swing set and a slide
    const PX = -40, PZP = D + 22.4;
    B(env, 9, 0.03, 4.4, 0xe2cf9f, PX, 0.012, PZP, { shadow: false, rough: 1 });
    for (const s of [-1.6, 1.6]) for (const k of [-0.6, 0.6]) { const p = C(env, 0.05, 0.05, 2.5, 0xdc2626, PX - 2 + s, 1.2, PZP + k * 0.75, { metal: 0.4 }); p.rotation.x = k * 0.5; obs.push({ x: PX - 2 + s, z: PZP + k * 1.1, r: 0.1 }); }
    { const bar = C(env, 0.05, 0.05, 3.4, 0xdc2626, PX - 2, 2.35, PZP, { metal: 0.4 }); bar.rotation.z = Math.PI / 2; }
    for (const s of [-0.7, 0.7]) { for (const k of [-0.2, 0.2]) C(env, 0.01, 0.01, 1.8, 0x6b7280, PX - 2 + s + k, 1.45, PZP, { shadow: false }); B(env, 0.48, 0.04, 0.22, 0x1f2937, PX - 2 + s, 0.55, PZP); }
    { const sx = PX + 2.4;
      for (const s of [-0.3, 0.3]) for (const k of [0, 0.5]) C(env, 0.035, 0.035, 1.7, 0x2563eb, sx - 1.1 + k, 0.85, PZP + s, { metal: 0.4 });
      for (let y = 0.3; y < 1.6; y += 0.32) B(env, 0.06, 0.04, 0.6, 0x2563eb, sx - 1.1, y, PZP, { metal: 0.4 });
      B(env, 0.6, 0.06, 0.7, 0xfacc15, sx - 0.85, 1.65, PZP);
      const sl = B(env, 2.4, 0.05, 0.6, 0xfacc15, sx + 0.35, 0.92, PZP, { rough: 0.3 }); sl.rotation.z = -0.62;
      obs.push({ x: sx, z: PZP, hx: 1.5, hz: 0.45 });
    }
    // trees all over the park, clear of the paths, the plaza and the playground
    for (let x = X0 + 6, i = 0; x < X1 - 4; x += 6, i++) for (const zr of [D + 16.9, D + 23.4]) {
      if ((i % 2 === 0) !== (zr < D + 20) && Math.abs(x - W / 2) > 30) continue; // further down the street, every other one
      const tx = x + (r() - 0.5) * 2, tz = zr + (r() - 0.5) * 1.6;
      if (Math.hypot(tx - FX, tz - PZ) < 7 || cross.some(c => Math.abs(tx - c) < 2.6) || (Math.abs(tx - PX) < 6.5 && tz > D + 19)) continue;
      tree(tx,tz,1.03+r()*.71);
    }

    // ---- houses and closed-up shops along the far side. Homes have pitched roofs of clay tiles with gable
    // ends, a chimney now and then, and framed windows with sills and glazing bars; shops have a flat roof
    // behind a cornice, a wide shop window and a sign band. Walls and roofs carry their texture at its real
    // size (UVs in metres) and are merged per material, so the whole row costs a handful of draw calls.
    const colors = [0xb9a68d, 0xd2cbbd, 0x8f9a9e, 0xc8b8a2, 0xa89f94, 0xd9d3c7, 0x9c8f80]; // plaster tones (brick facades alternate)
    const awnCols = [0x2d4a3a, 0x5a2a2a, 0x24324a, 0x3b3b3b];
    const brickM = pbr('brick', 1, 1), plasterM = pbr('plaster', 1, 1), roofM = pbr('rooftile', 1, 1, { normalScale: 1.4 }), plaster = new Map();
    const plasterOf = (c) => { if (!plaster.has(c)) { const m = plasterM.clone(); m.color.setHex(c); plaster.set(c, m); } return plaster.get(c); };
    const winOn = outdoor(new THREE.MeshStandardMaterial({ color: 0x2c3a44, emissive: 0xffd9a0, emissiveIntensity: 0, roughness: 0.08, metalness: 0.4 }));
    const winOff = outdoor(new THREE.MeshStandardMaterial({ color: 0x27323a, roughness: 0.08, metalness: 0.5 }));
    state.windows = [winOn]; let wi = 0;
    const hr = rng(4321); // the new details draw from their own dice so the trees and cars stay where they were
    const walls = new Map(); // material -> geometries to merge
    const addWall = (m, g, x, y, z) => { g = g.index ? g.toNonIndexed() : g; g.translate(x, y, z); if (!walls.has(m)) walls.set(m, []); walls.get(m).push(g); };
    const metreBox = (w, h, d) => { // a box whose UVs are in metres on every face
      const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
      for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) uv.setXY(f * 4 + k, uv.getX(f * 4 + k) * dims[f][0], uv.getY(f * 4 + k) * dims[f][1]);
      return g;
    };
    const frameCol = [0xf3f1ea, 0xf3f1ea, 0x2b2e31, 0xe9e2d0];
    const windowAt = (x, y, z, ww, wh, fc, glass) => {
      B(env, ww + 0.14, wh + 0.14, 0.05, fc, x, y, z - 0.01, { shadow: false, rough: 0.5 }); // frame
      B(env, ww, wh, 0.03, 0, x, y, z - 0.04, { shadow: false, material: glass });
      B(env, 0.04, wh, 0.02, fc, x, y, z - 0.06, { shadow: false, rough: 0.5 }); // glazing bars
      B(env, ww, 0.04, 0.02, fc, x, y + wh * 0.18, z - 0.06, { shadow: false, rough: 0.5 });
      B(env, ww + 0.28, 0.06, 0.16, 0xd8d4cb, x, y - wh / 2 - 0.1, z - 0.06, { shadow: false, rough: 0.7 }); // sill
    };
    const market=Math.floor(W/2),front=D+28;
    {
      const box=(w,h,d,c,x,y,z,opt)=>B(env,w,h,d,c,market+x,y,front+z,opt);
      const pine=0x13483d,oak=0xbe8354;
      const label=(text,x,y,z,width,bg='#13483d')=>{
        const {tex,aspect}=textTexture(text,{size:64,pad:14,radius:1,bg,color:'#fff3cd'});
        const sign=new THREE.Mesh(new THREE.PlaneGeometry(width,width/aspect),new THREE.MeshBasicMaterial({map:tex}));
        sign.rotation.y=Math.PI;sign.position.set(market+x,y,front+z);env.add(sign);
      };
      box(8,.12,7,0xd4b891,0,0,3.5);
      box(8,3.8,.16,pine,0,1.9,7);
      box(8,1.26,.25,pine,0,3.13,0);
      label('FreshCo   /   MARKET',0,3.13,-.15,5.7);
      label('FRESH   •   LOCAL',0,2.55,6.86,3.9);
      box(8,.13,1.4,oak,0,2.5,-.55);
      const glow=new THREE.MeshBasicMaterial({color:0xfff4cc});
      for(const side of [-1,1]){
        box(.15,3.8,7,0xe9d6ae,side*4,1.9,3.5);
        box(3,.66,.2,pine,side*2.5,.33,0);
        for(const i of [1,2.5,3.94])box(.1,2.5,.2,pine,side*i,1.25,0);
        box(.3,.1,5,0,side*2,3.22,3.5,{material:glow});
        for(const [cx,z,len] of [[3.54,3.6,5.8],[1.5,3.5,2.94]]){
          const x=cx*side;
          box(.72,.35,len,pine,x,.22,z);
          box(.07,1.32,len,oak,x,.86,z);
          for(let row=0;row<4;row++){
            const y=.4+row*.35;
            box(.78,.055,len,oak,x,y,z);
            for(let i=0;i<Math.floor(len/.24);i++){
              const col=[0xd95036,0xe9b036,0x89af52,0x528eaf,0xffedbe,0x8b4663][(Math.floor(i/4)+row+(side+1))%6];
              for(const k of (cx>3?[-side]:[-1,1])){
                const u=x+k*.21,v=z-len/2+.14+i*.24;
                if(row%2)box(.19,.28,.19,col,u,y+.17,v);
                else C(env,.085,.095,.23,col,market+u,y+.15,front+v,{seg:8});
                box(.012,.09,.14,0xffefca,u+k*.097,y+.16,v);
              }
            }
          }
        }
      }
    }
    for (let x = X0 + 2, i = 0; x < X1 - 2; i++) {
      const w = 5 + Math.floor(r() * 5), h = 4 + Math.floor(r() * 7), d = 6;
      const bx = x + w / 2, bz = D + 31, fz = bz - d / 2, bw = w - 0.3;
      if(x<market+4 && x+w>market-4){
        for(const [l,u] of [[x,market-4],[market+4,x+w]])if(u>l)addWall(plasterOf(0xc6ab89),metreBox(u-l,h,d),(l+u)/2,h/2,bz);
        x+=w;continue;
      }
      const fac = i % 3 === 0 ? brickM : plasterOf(colors[i % colors.length]);
      const shop = h <= 6 && hr() < 0.6, fc = frameCol[i % frameCol.length];
      addWall(fac, metreBox(bw, h, d), bx, h / 2, bz);
      B(env, bw + 0.04, 0.45, 0.06, 0x6b6a66, bx, 0.22, fz - 0.02, { shadow: false, rough: 0.85 }); // plinth
      if (shop) {
        // flat roof: a cornice and a dark roof deck behind it
        B(env, bw + 0.2, 0.22, 0.3, 0xe6e1d6, bx, h - 0.1, fz - 0.1, { rough: 0.7 });
        B(env, bw, 0.08, d - 0.2, 0x3a3c3e, bx, h + 0.04, bz, { shadow: false, rough: 0.95 });
        B(env, bw + 0.04, 0.5, 0.08, awnCols[(i + 2) % awnCols.length], bx, 3.15, fz - 0.03, { shadow: false, rough: 0.6 }); // sign band
        const sw = bw - 2.4; // the shop window, beside the door
        B(env, sw + 0.16, 2.06, 0.06, 0x2b2e31, bx + 0.9, 1.55, fz - 0.01, { shadow: false, rough: 0.4, metal: 0.4 });
        B(env, sw, 1.9, 0.03, 0, bx + 0.9, 1.55, fz - 0.045, { shadow: false, material: (wi++ * 7919) % 3 ? winOn : winOff });
        for (let fy = 4.4; fy < h - 0.6; fy += 2.2) for (let fx = -bw / 2 + 1; fx < bw / 2 - 0.5; fx += 1.6) windowAt(bx + fx, fy, fz, 0.8, 1.0, fc, (wi++ * 7919) % 3 ? winOn : winOff);
      } else {
        for (let fy = 1.6; fy < h - 0.6; fy += 2.2) for (let fx = -w / 2 + 1.2; fx < w / 2 - 0.6; fx += 1.6) {
          if (fy < 2 && Math.abs(fx - (-w / 2 + 1.2)) < 0.1) continue; // the door goes here
          windowAt(bx + fx, fy, fz, 0.8, 1.0, fc, (wi++ * 7919) % 3 ? winOn : winOff);
        }
        // pitched roof: an attic of the wall material with gable ends, two tiled slopes that overhang, a ridge
        const rh = 1.4 + hr() * 1.0, run = d / 2 + 0.35, slope = Math.hypot(run, rh * run / (d / 2)), ang = Math.atan2(rh, d / 2);
        const tri = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, rh)]);
        const attic = new THREE.ExtrudeGeometry(tri, { depth: bw, bevelEnabled: false }).rotateY(Math.PI / 2).translate(-bw / 2, 0, 0);
        addWall(fac, attic, bx, h, bz);
        for (const sd of [-1, 1]) {
          const g = metreBox(bw + 0.5, 0.06, slope).rotateX(sd * ang);
          addWall(roofM, g, bx, h + rh * (0.5 - 0.35 / d) + 0.04, bz + sd * run / 2);
        }
        B(env, bw + 0.52, 0.12, 0.2, 0x7a3b2a, bx, h + rh + 0.02, bz, { rough: 0.8 }); // ridge tiles
        B(env, bw + 0.5, 0.08, 0.1, 0xe9e6df, bx, h - 0.06, fz - 0.33, { shadow: false, rough: 0.6 }); // gutter / fascia
        if (hr() < 0.55) addWall(brickM, metreBox(0.55, rh + 0.8, 0.55), bx + (hr() - 0.5) * (bw - 1.5), h + rh / 2 + 0.6, bz + 1.1); // chimney
      }
      // a front door with a frame and a step (closed: these are homes and shops that aren't open)
      const dx = bx - w / 2 + 1.2;
      B(env, 1.16, 2.2, 0.05, fc, dx, 1.1, fz - 0.01, { shadow: false, rough: 0.5 });
      B(env, 1.0, 2.1, 0.08, [0x3b2f25, 0x24324a, 0x4b5320, 0x5a2a2a][i % 4], dx, 1.05, fz - 0.04, { rough: 0.6 });
      B(env, 0.05, 0.05, 0.08, 0xc9a24a, dx + 0.36, 1.05, fz - 0.1, { shadow: false, metal: 0.9, rough: 0.3 }); // handle
      B(env, 1.3, 0.12, 0.4, 0x9ca3af, dx, 0.06, fz - 0.2, { shadow: false });
      if (r() < 0.5) { // awning
        for (let k = 0; k < 4; k++) { const a = B(env, (w - 1) / 4, 0.05, 1.0, k % 2 ? 0xffffff : awnCols[(i + k) % 2 ? i % awnCols.length : (i + 1) % awnCols.length], bx - (w - 1) / 2 + (w - 1) / 8 + k * (w - 1) / 4, 2.6, fz - 0.4, { shadow: false }); a.rotation.x = 0.3; }
      }
      x += w;
    }
    for (const [m, geos] of walls) { const mesh = new THREE.Mesh(mergeGeometries(geos, false), m); mesh.castShadow = mesh.receiveShadow = true; env.add(mesh); }

    // ---- the store's side of the street: trees and lamps along the pavement, clear of the door, the loading
    // zone and the car park driveway
    const clearFront = (x) => (x > -7 && x < W + 1) || (x > drive0 - 1 && x < drive1 + 1);
    for (let x = X0 + 8; x < X1 - 6; x += Math.abs(x - W / 2) > 30 ? 9 : 5.5) if (!clearFront(x)) tree(x, D + 4.2);
    for (let x = -58; x < X1 - 6; x += 8) if (!clearFront(x) && !(x > -2 && x < W + 1)) lamp(x, D + 4.6, Math.PI / 2);
    // trees behind and to the left of the store, and past the car park
    for (let i = 0; i < 18; i++) tree(i % 2 ? W + LOT_W + 2 + r() * 16 : -6 - r() * 20, -4 - r() * 14, 0.8 + r() * 0.6);
    for (let i = 0; i < 10; i++) { const x = W / 2 + (r() - 0.5) * (W + 20); tree(x > W - 1 ? -2 - r() * 8 : x, -5 - r() * 10, 0.9 + r() * 0.5); }
    for (let z = -LOT_BACK + 1; z < D; z += 4.5) tree(W + LOT_W + 1.2 + r(), z, 0.9);

    // ---- the car park beside the store: one row of spaces along the store, a double row past the aisle
    const lz0 = -LOT_BACK, lz1 = D + 0.4;
    const lot = new THREE.Mesh(new THREE.PlaneGeometry(lotX1 - lotX0, lz1 - lz0), pbr('asphalt', lotX1 - lotX0, lz1 - lz0));
    lot.rotation.x = -Math.PI / 2; lot.position.set((lotX0 + lotX1) / 2, 0.004, (lz0 + lz1) / 2); lot.receiveShadow = true; env.add(lot);
    { const dw = new THREE.Mesh(new THREE.PlaneGeometry(drive1 - drive0, 4.6), pbr('asphalt', drive1 - drive0, 4.6)); dw.rotation.x = -Math.PI / 2; dw.position.set((drive0 + drive1) / 2, 0.009, D + 2.6); env.add(dw); }
    B(env, 0.25, 0.15, lz1 - lz0, 0, lotX1 + 0.1, 0.07, (lz0 + lz1) / 2, { shadow: false, material: kerbM }); // kerbs round the car park
    B(env, lotX1 - lotX0, 0.15, 0.25, 0, (lotX0 + lotX1) / 2, 0.07, lz0 - 0.1, { shadow: false, material: kerbM });
    const parkingRows=new Map();
    const carCols = [0xc7cacd, 0x1c1f22, 0xf2f2f0, 0x3d4b5c, 0x7a1e1e, 0x5d6166, 0x2f4f3a, 0x8a7458, 0xb3121b, 0x1d3f8f, 0xe8b70f];
    const kinds = CAR_KINDS;
    const rows = [[W + 4.3, Math.PI], [W + 15.2, 0], [W + 20.2, Math.PI]]; // centre x of each row, which way the noses point
    for (const [cx] of rows) for (let z = lz0 + 0.6; z < lz1; z += 2.6) B(env, 4.6, 0.01, 0.08, 0xffffff, cx, 0.008, z, { shadow: false });
    // three electric car chargers at the end of the far row, their spaces painted green; two cars plugged in
    const chargeZ = [0, 1, 2].map(k => lz0 + 1.9 + k * 2.6);
    for (const [k, z] of chargeZ.entries()) charger(env, lotX1 - 0.32, z, k < 2 ? makeCar([0xf2f2f0, 0xb3121b][k], 'ev') : null, rows[2][0], obs);
    for (const [ri, [cx, rot]] of rows.entries()) for (let z = lz0 + 1.9, i = 0; z < lz1 - 1.2; z += 2.6, i++) {
      if (ri === 2 && i < 3) continue; // the charging spaces
      if (r() < 0.4 || (ri === 0 && z > D - 2)) continue;
      const car = makeCar(carCols[(i * 3 + ri) % carCols.length], kinds[Math.floor(r() * kinds.length)]);
      car.position.set(cx, 0, z); car.rotation.y = r() < 0.15 ? rot + Math.PI : rot;
      if(!parkingRows.has(ri))parkingRows.set(ri,new THREE.Group());
      car.traverse(o=>{if(o.isMesh)o.castShadow=false});
      parkingRows.get(ri).add(car);
      obs.push({ x: cx, z, hx: car.userData.vehicle.len / 2, hz: 0.95 });
    }
    for (const z of [lz0 + 4, (lz0 + lz1) / 2 + 2]) lamp(W + 17.7, z, 0);
    // Diffuse occlusion around the roots, also visible when shadow maps are off.
    const shade=document.createElement('canvas');shade.width=shade.height=128;
    const brush=shade.getContext('2d'),grad=brush.createRadialGradient(64,64,0,64,64,64);
    for(const [u,v] of [[0,.68],[.15,.44],[.47,.24],[.78,.105],[1,0]])grad.addColorStop(u,'rgba(24,36,29,'+v+')');
    brush.fillStyle=grad;brush.fillRect(0,0,128,128);
    const groveRand=rng(913);
    for(let j=-8;j<=8;j++){
      const x=FX+j*4.55+.89,z=PZ+(j%2?-1:1)*(3.62+groveRand()*.72);
      if(Math.abs(x-FX)<7||cross.some(v=>Math.abs(v-x)<1.4)||trees.some(t=>Math.hypot(x-t.x,z-t.z)<2.7)||obs.some(o=>Math.abs(o.x-x)<1&&Math.abs(o.z-z)<.92))continue;
      tree(x,z,.82+groveRand()*.47);
    }
    const cover=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2),new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(shade),transparent:true,depthWrite:false}),trees.length);
    const rootPose=new THREE.Object3D();
    trees.forEach(({x,z,s},i)=>{rootPose.position.set(x,.026,z);rootPose.scale.set(6.05*s,1,5.52*s);rootPose.updateMatrix();cover.setMatrixAt(i,rootPose.matrix)});
    env.add(cover);keepApart.add(cover);
    // Plant groups use their own random sequence so the original park layout stays stable.
    const flora=rng(58427),patches=new Map(),pose=new THREE.Object3D();
    function scatterOne(kind,x,y,z,w,h,d,color,lean=0){
      pose.position.set(x,y,z);pose.rotation.set(lean,flora()*6.28,lean*.42);
      pose.scale.set(w,h,d);pose.updateMatrix();
      if(!patches.has(kind))patches.set(kind,[]);
      patches.get(kind).push([pose.matrix.clone(),color]);
    }
    const clearMeadow=(x,z)=>Math.abs(z-PZ-bend(x))>1.15&&Math.abs(z-PZ)<4.65&&
      Math.hypot(x-FX,z-PZ)>5.55&&!cross.some(c=>Math.abs(x-c)<1.16)&&
      !(Math.abs(Math.abs(x-FX)-4.7)<1.62&&Math.abs(Math.abs(z-PZ)-3.3)<.85);
    const grassRand=rng(2910);
    for(let i=0;i<(low?2400:13400);i++){
      const x=FX+(grassRand()-.5)*86,z=PZ+(grassRand()-.5)*9.45;
      if(!clearMeadow(x,z))continue;
      const patch=.47+.19*Math.cos(1.4*x+2*z)+.18*Math.sin(3.6*z-x)+.13*Math.sin(x*4.1-z*.8);
      const h=.25+patch*.76+grassRand()*.34;
      const tint=new THREE.Color().setHSL(.181+.063*grassRand(),.47+.17*grassRand(),.237+.161*patch+.095*grassRand());
      scatterOne('Fescue',x,-.022,z,1.22,h*1.12,1.22,tint);
    }
    for(let i=0;i<110;i++){
      const x=FX+(grassRand()-.5)*74,z=PZ+(grassRand()>.5?1:-1)*(2.54+grassRand()*1.95);
      if(!clearMeadow(x,z)||obs.some(o=>Math.abs(o.x-x)<.73&&Math.abs(o.z-z)<.59))continue;
      const size=.64+grassRand()*.68;
      for(let j=0;j<4;j++){
        const h=size*(.52+grassRand()*.62);
        scatterOne('Thicket',x+.47*Math.cos(j*2.1)*size,-.04,z+.27*Math.sin(j*2.1),h,h,h,[0x637d2f,0x789638,0x41602c,0x56722d][j]);
      }
    }
    for(let k=0;k<(low?340:1080);k++){
      const x=FX+(flora()-.5)*76,z=PZ+(flora()-.5)*9.2;
      if(!clearMeadow(x,z))continue;
      const seed=flora(),rock=seed<.16,lav=seed>.88;
      const paint=seed<.55?0xfff7dd:seed<.74?0xffc128:0xf44321;
      const n=rock?3:lav?6:6+Math.floor(flora()*6);
      for(let j=0;j<n;j++){
        const px=x+(flora()-.5)*.79,pz=z+(flora()-.5)*.75;
        if(!clearMeadow(px,pz))continue;
        const k=.61+flora()*.85;
        if(rock){
          scatterOne('RiverStone',px,0,pz,.084*k,.086*k,.099*k,[0xb8b399,0x928673,0xd3c6ac][j]);
          continue;
        }
        const h=(lav?.30:.148)*k;
        scatterOne('stems',px,h*.5-.018,pz,.004,h,.004,0x749139);
        if(!low)for(let leaf=0;leaf<(lav?5:2);leaf++){
          scatterOne('BentBlade',px,.013,pz,1.62,lav?k*.99:k*.58,1.23,leaf%2?0x76903c:0x90a54a,.4+flora()*.67);
        }
        if(lav)scatterOne('Lavender',px,h-.02,pz,.95,k,.95,j%2?0xc79bef:0xab74df,.21);
        else{
          const size=k*(paint===0xfff7dd?.92:1.09);
          scatterOne(paint===0xfff7dd?'Chamomile':paint===0xf44321?'CornRose':'Poppy',px,h-.019,pz,size,size,size,paint,.33*flora());
          scatterOne('cores',px,h-.01,pz,.012*size,.011,.012*size,paint===0xf44321?0x492a21:0xefab26);
        }
      }
    }
    for(let j=-7;j<=7;j++){
      const x=FX+j*5.08+1.87,z=PZ+(j%2?1:-1)*(3.72+flora()*.61);
      if(!clearMeadow(x,z)||trees.some(t=>Math.hypot(t.x-x,t.z-z)<1.96))continue;
      const s=.6+flora()*.37;
      scatterOne('Cypress',x,.19,z,s*.69,s,s*.68,flora()<.5?0x58753c:0x426940);
      scatterOne('stems',x,.18,z,.102,.44,.102,0x745130);
      obs.push({x,z,r:.23});
    }
    for(const [kind,items] of patches){
      const geo=kind==='stems'?new THREE.CylinderGeometry(.78,1,1,5,1,true):kind==='cores'?new THREE.SphereGeometry(1,6,4):sculpt(kind);
      const material=new THREE.MeshLambertMaterial({side:['Poppy','Fescue','Chamomile','CornRose'].includes(kind)?THREE.DoubleSide:THREE.FrontSide});
      if(kind==='Cypress'){
        const attr=geo.attributes.position,colors=[];
        for(let n=0;n<attr.count;n++){
          const y=attr.getY(n)/5.7,u=.48+.58*y+.21*Math.sin(57*attr.getY(n)+13*attr.getX(n));
          colors.push(u,u+.05,u*.82);
        }
        geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));material.vertexColors=true;
      }
      if(['Poppy','Chamomile','CornRose','Lavender'].includes(kind))material.emissive.setHex(kind==='Lavender'?0x291538:0x201006);
      if(kind==='Thicket'||kind==='Fescue'){
        const v=geo.attributes.position,colors=[];
        for(let i=0;i<v.count;i++){
          const k=kind==='Fescue'?.39+v.getY(i)*4.5:.48+v.getY(i)*1.35+.09*Math.sin(i*76);
          colors.push(k*1.06,k,k*.84);
        }
        geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));material.vertexColors=true;
      }
      if(kind==='Fescue'){
        material.onBeforeCompile=shader=>{
          shader.uniforms.grassTime=breeze;
          shader.vertexShader='uniform float grassTime;\n'+shader.vertexShader.replace('#include <project_vertex>',`vec4 bladeWorld=instanceMatrix*vec4(transformed,1.);
          float wave=sin(bladeWorld.x*1.6+bladeWorld.z*.92+grassTime*1.95)+.55*sin(bladeWorld.x*3.7+grassTime*3.2);
          bladeWorld.x+=.18*position.y*wave;
          vec4 mvPosition=modelViewMatrix*bladeWorld;
          gl_Position=projectionMatrix*mvPosition;`);
        };
      }
      const groups=new Map();
      for(const item of items){
        const key=kind==='Cypress'?0:Math.floor(item[0].elements[12]/10);
        if(!groups.has(key))groups.set(key,[]);
        groups.get(key).push(item);
      }
      for(const [key,itemsHere] of groups){
        const batch=new THREE.InstancedMesh(geo,material,itemsHere.length);
        itemsHere.forEach(([m,c],i)=>{batch.setMatrixAt(i,m);batch.setColorAt(i,new THREE.Color(c))});
        batch.receiveShadow=true;batch.castShadow=kind==='Cypress'||kind==='Thicket'||(level==='high'&&kind==='Fescue');
        if(kind!=='Cypress')sectors.push({mesh:batch,x:key*10+5,z:PZ,range:kind==='Thicket'?35:kind==='Fescue'?16:20});
        env.add(batch);keepApart.add(batch);
      }
    }
    env.add(freeAfterUpload(treeField(trees, r)));
    state.obstacles = obs;
    // delivery pad markings
    const padTex = textTexture('LOADING ZONE', { size: 60, bg: null, color: '#e9d27a', font: 'Barlow Condensed', weight: 700 });
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(4, 2), new THREE.MeshBasicMaterial({ color: 0xe9d27a, transparent: true, opacity: 0.06 }));
    pad.rotation.x = -Math.PI / 2; pad.position.set(2, 0.012, D + 2); env.add(pad);
    for (let k = 0; k < 7; k++) { const h = B(env, 0.1, 0.011, 2.4, 0xd8c26a, 0.4 + k * 0.55, 0.011, D + 2, { shadow: false, rough: 0.8 }); h.rotation.y = 0.6; h.scale.z = 0.8; }
    for (const [x, z, w, d] of [[2, D + 1.02, 4, 0.08], [2, D + 2.98, 4, 0.08], [0.04, D + 2, 0.08, 2], [3.96, D + 2, 0.08, 2]]) B(env, w, 0.012, d, 0xd8c26a, x, 0.012, z, { shadow: false });
    const lbl = new THREE.Mesh(new THREE.PlaneGeometry(3, 3 / padTex.aspect), new THREE.MeshBasicMaterial({ map: padTex.tex, transparent: true }));
    lbl.rotation.x = -Math.PI / 2; lbl.position.set(2, 0.015, D + 3.45); env.add(lbl);
    // overflow pad (beside the building)
    const pad2 = new THREE.Mesh(new THREE.PlaneGeometry(5, 2), new THREE.MeshBasicMaterial({ color: 0xd8c26a, transparent: true, opacity: 0.05 }));
    pad2.rotation.x = -Math.PI / 2; pad2.position.set(-2.5, 0.011, D + 2); env.add(pad2);
    // Preserve a separate bounding volume per row so indoor views can skip parked vehicles.
    for(const row of parkingRows.values()){
      mergeStatic(row,new Set(),{all:true});env.add(row);keepApart.add(row);
    }
    mergeStatic(env, keepApart);
    interior.forEach((l, i) => l.position.set((W / 4) * (1 + (i % 2) * 2), 3.2, (D / 4) * (1 + Math.floor(i / 2) * 2)));
  }

  const SKY = { day: new THREE.Color(0xa7bfd6), dusk: new THREE.Color(0xd9a07a), night: new THREE.Color(0x141c2b), dawn: new THREE.Color(0xe6c0a4) };
  const tmp = new THREE.Color();
  const lightCol = new THREE.Color();
  function updateLighting(minute, phase, style = 'standard', styleColor = '#fff1d0') {
    let h = minute / 60;
    if (phase === 'report' || phase === 'bankrupt') h = 23;
    // night factor 0 day -> 1 night
    let night = 0, dusk = 0;
    if (h < 7.5) { night = 0.25; dusk = 0.6; }
    else if (h < 17) { night = 0; dusk = 0; }
    else if (h < 19.5) { dusk = (h - 17) / 2.5; }
    else if (h < 21.5) { dusk = 1 - (h - 19.5) / 2; night = (h - 19.5) / 2; }
    else { night = 1; }
    tmp.copy(SKY.day).lerp(h < 12 ? SKY.dawn : SKY.dusk, dusk * 0.8).lerp(SKY.night, night * 0.9);
    scene.background.copy(tmp); scene.fog.color.copy(tmp);
    sky.material.uniforms.horizon.value.copy(tmp);
    sky.material.uniforms.top.value.setHex(0x4f86c2).lerp(SKY.night, night * 0.95).lerp(SKY.dusk, dusk * 0.25);
    sky.material.uniforms.clouds.value = 1 - night * 0.7;
    dark += (darkTarget - dark) * 0.04; // power outage: the store lights fade out and back in
    hemi.intensity = (1.13 - night * 0.55) * (1 - dark * 0.55);
    sun.intensity = 3.19 * (1 - night * 0.85) * (1 - dusk * 0.25) * (1 - dark * 0.35);
    const amber=1-THREE.MathUtils.smoothstep(Math.min(h-7,20-h),0,4);
    sun.color.setHSL(.102,.69+dusk*.25,.836-.106*amber-.06*dusk);
    const ang = (Math.max(7, Math.min(21, h)) - 7) / 14 * Math.PI; // east->west
    sunOff.set(-Math.cos(ang) * 34, 8 + Math.sin(ang) * 26, 19); // where the sun stands, seen from what it lights (fitShadow)
    fogNear = 9 - 3 * dusk; fogFar = 52 - 11 * dusk; // close haze at street level; render() pushes it back as the camera rises
    if (night < 0.5) scene.fog.color.lerp(lightCol.setHex(0xf1dfac), 0.39 + 0.29 * amber);
    const storeOpen = phase === 'open' || phase === 'closing' || phase === 'prep';
    const base = style === 'gallery' ? 7 : 4.6; // supermarkets are brightly lit
    interior.forEach((l, i) => {
      if (style === 'disco') lightCol.setHSL(((performance.now() / 4000) + i * 0.25) % 1, 0.9, 0.6); else lightCol.set(styleColor);
      l.color.copy(lightCol);
      l.intensity = (night * 18 + dusk * 5 + (storeOpen ? base : 0)) * (1 - dark * 0.9);
      l.visible = l.intensity > 0.05;
    });
    const lampOn = night > 0.3 || dusk > 0.6;
    for (const l of state.streetLamps) l.userData.bulb.material.emissiveIntensity = lampOn ? 1.5 : 0.1;
    for (const w of state.windows) w.emissiveIntensity = lampOn ? 0.7 : 0;
    renderer.toneMappingExposure = 0.84 + night * 0.19;
    setOutdoorLevel((1 - night * 0.9) * (1 - dusk * 0.35));
    return { night, dusk };
  }

  let dark = 0, darkTarget = 0;
  function setBlackout(on) { darkTarget = on ? 1 : 0; }
  function setQuality(q) {
    if (q === level) return;
    level = q;
    renderer.shadowMap.enabled = q !== 'low';
    const size = shadowSize(q);
    if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
    res = RES[q][0]; slow = false;
    scene.traverse(o => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.needsUpdate = true); });
    if (q !== 'high') { if (composer) { try { composer.dispose(); } catch {} } composer = null; }
    else if (!composer) { try { makeComposer(); } catch { composer = null; } }
    resize();
  }
  // adapt(fps): the older name for the automatic sharpness (main.js steps it with sharpen() instead)
  const adapt = (fps) => fps < 33 ? sharpen(-1) : fps > 55 ? sharpen(1) : 0;
  return { renderer, scene, camera, sun, hemi, adapt, resize, buildEnvironment, get obstacles() { return state.obstacles; }, updateLighting, setBlackout, setQuality, render, sharpen, get resolution() { return renderer.getPixelRatio(); }, get composer() { return composer; }, get quality() { return level; } };
}

export function tileTexture(a, b, px = 64, n = 2, opts = {}) {
  const c = document.createElement('canvas'); c.width = c.height = px * n;
  const g = c.getContext('2d');
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    g.fillStyle = opts.checker ? ((i + j) % 2 ? b : a) : a;
    g.fillRect(i * px, j * px, px, px);
  }
  if (opts.plank) {
    g.fillStyle = a; g.fillRect(0, 0, px * n, px * n);
    for (let j = 0; j < n * 4; j++) {
      g.fillStyle = j % 2 ? a : b; g.fillRect(0, j * px / 4, px * n, px / 4);
      g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, j * px / 4, px * n, 2);
      g.fillRect(((j * 37) % n) * px + px / 2, j * px / 4, 2, px / 4);
    }
  } else if (opts.marble) {
    g.strokeStyle = 'rgba(120,113,108,0.18)'; g.lineWidth = 2;
    for (let k = 0; k < 9; k++) { g.beginPath(); g.moveTo(Math.random() * px * n, 0); g.bezierCurveTo(Math.random() * px * n, px, Math.random() * px * n, px * 1.2, Math.random() * px * n, px * n); g.stroke(); }
  }
  g.strokeStyle = opts.grout || 'rgba(100,116,139,0.25)'; g.lineWidth = 2;
  if (!opts.plank) for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(i * px, 0); g.lineTo(i * px, px * n); g.stroke(); g.beginPath(); g.moveTo(0, i * px); g.lineTo(px * n, i * px); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
export { B, C, S };
