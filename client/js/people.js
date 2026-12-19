import {sculpt} from './sculpt.js';
import { footprint } from './footprint.js';
// Toy-style people: chunky, soft, low-poly (flat-shaded facets), big heads, short legs, mitten hands.
//
// A drop-in replacement for makeCharacter / lookFromSeed / animateCharacter in models.js, with the same exports and
// the same userData.parts names (hips, legL, legR, kneeL, kneeR, torso, armL, armR, elbowL, elbowR, head, mouth,
// hold, side) and userData.hipY, so actors.js can switch its import over.
//
// - Everything is built from Three.js primitives, no model files.
// - lookFromSeed is deterministic (rng(seed) only), so every player sees the same shopper.
// - A look with `badge` set is a uniform (staff, players): the shopper outfit extras and hand props are left out.
//   An optional `role` ('cashier' | 'stocker' | 'cleaner' | 'guard' | 'butcher' | 'deli') adds the role's details.
// - The pieces of each joint are merged into one mesh per material (about 35 draw calls per person). The merged
//   geometries belong to the character: free them with disposeCharacter(obj) when it is removed.
// - Adults are about 1.65-1.75 m tall, like before; eyes are at about 1.37 m.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SKIN_TONES, HAIR_COLOURS, CLOTH, INKS, cleanSkin, hasPrint } from '/shared/skin.js';
import { drawPrint, randomPrint } from './prints.js';
import { detailed, simpleDetail } from './detail.js';

const BASE = 1.045;

// ------------------------------------------------------------------ shared materials and shapes
const mats = new Map();
function mat(color, o = {}) {
  const key = [color, o.rough, o.metal, o.flat, o.double, o.opacity, o.basic, o.emissive, o.tex, o.tips].join('|');
  let m = mats.get(key);
  if (!m) {
    const hairy = o.tex === 'hair' || o.tex === 'curl' || o.tex === 'hairCap', fabric = o.tex === 'cloth' || o.tex === 'knit';
    const base = { color, roughness: o.rough ?? (hairy ? 0.5 : o.tex === 'skin' ? 0.52 : 0.8), metalness: o.metal ?? 0, flatShading: !!o.flat, emissive: o.emissive ?? 0 };
    // soft materials: fabric and hair catch a sheen at the edges, skin a warm glow where light passes the edge
    // (a cheap stand-in for light under the skin); everything else stays a plain standard material
    const lift = (k, t) => new THREE.Color(color).lerp(new THREE.Color(0xffffff), t).multiplyScalar(k);
    m = o.basic ? new THREE.MeshBasicMaterial({ color })
      : fabric ? new THREE.MeshPhysicalMaterial({ ...base, sheen: 1, sheenColor: lift(0.55, 0.45), sheenRoughness: 0.75 })
      // hair: a shine that runs round the head across the strands (anisotropic, like real hair), a soft sheen
      : hairy ? new THREE.MeshPhysicalMaterial({ ...base, roughness: 0.5, specularIntensity: 0.6, specularColor: lift(1, 0.5), anisotropy: o.tex === 'curl' ? 0.25 : 0.65, anisotropyRotation: Math.PI / 2, sheen: 0.35, sheenColor: lift(0.5, 0.15), sheenRoughness: 0.45 })
      : o.tex === 'skin' ? new THREE.MeshPhysicalMaterial({ ...base, sheen: 0.6, sheenColor: new THREE.Color(0.55, 0.22, 0.16), sheenRoughness: 0.55 })
      : new THREE.MeshStandardMaterial(base);
    const t = !o.basic && o.tex && surface(o.tex);
    if (t) { if (t.map) m.map = t.map; if (t.bump) { m.bumpMap = t.bump; m.bumpScale = t.scale; } if (t.alpha) { m.alphaMap = t.alpha; m.alphaTest = 0.5; m.alphaToCoverage = !simpleDetail(); } } // alpha to coverage: soft lock tips where edges are smoothed (multisampling)
    // fabric: soft creases over the fine weave
    if (o.tex === 'cloth' && typeof document !== 'undefined') { m.normalMap = folds(); m.normalScale.set(0.55, 0.55); }
    if (!o.basic) personShading(m);
    if (o.double) m.side = THREE.DoubleSide;
    if (o.opacity != null) { m.transparent = true; m.opacity = o.opacity; m.depthWrite = false; }
    mats.set(key, m);
  }
  return detailed(m); // on low graphics: the same colour without the fabric and hair texture
}

// Light on people: the undersides (under the chin, the arms, the hem) get less of the room's light, as if the body
// shaded them, and the edges facing away from the camera catch a little more of it, so a figure stands out from
// what is behind it. A few lines added to the standard shader; one program key for every person material.
function personShading(m) {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      {
        vec3 wn = inverseTransformDirection(normal, viewMatrix);
        float rim = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
        reflectedLight.indirectDiffuse *= mix(0.62, 1.06, wn.y * 0.5 + 0.5) * (1.0 + rim * 0.9);
      }`);
  };
  m.customProgramCacheKey = () => 'person';
}

// soft creases in cloth: a normal map of gentle, mostly sideways folds (drawn once)
let foldTex = null;
function folds() {
  if (foldTex) return foldTex;
  const n = 128, r = rng(4242), hgt = new Float32Array(n * n);
  for (let k = 0; k < 14; k++) { // each crease: a soft ridge along a gently curving line
    const y0 = r() * n, a = (r() - 0.5) * 0.6, amp = 0.4 + r() * 0.6, w = 3 + r() * 6, ph = r() * 6, len = 0.4 + r() * 0.6, x0 = r() * n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let dx = x - x0; dx -= Math.round(dx / n) * n;
      const along = Math.abs(dx) / (n * len * 0.5); if (along > 1) continue;
      let dy = y - (y0 + dx * a + Math.sin(dx * 0.07 + ph) * 3); dy -= Math.round(dy / n) * n;
      hgt[y * n + x] += amp * Math.exp(-(dy * dy) / (w * w)) * (1 - along * along);
    }
  }
  const c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'), img = g.createImageData(n, n), H = (x, y) => hgt[((y + n) % n) * n + ((x + n) % n)];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const nx = (H(x - 1, y) - H(x + 1, y)) * 2.2, ny = (H(x, y - 1) - H(x, y + 1)) * 2.2, l = Math.hypot(nx, ny, 1), i = (y * n + x) * 4;
    img.data[i] = (nx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255; img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  foldTex = new THREE.CanvasTexture(c); foldTex.wrapS = foldTex.wrapT = THREE.RepeatWrapping; foldTex.repeat.set(2, 1.5); foldTex.anisotropy = 4;
  return foldTex;
}

// ------------------------------------------------------------------ surface textures (drawn once, shared by everyone)
// cloth: a fine weave; knit: rows of stitches; hair: strands running from the crown down; curl: tight curls;
// skin: a soft, barely-there grain. Greyscale, so the colour of each material shows through unchanged.
const surfaces = new Map();
function canvasTex(size, draw, rep) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); t.anisotropy = 4;
  return t;
}
function surface(kind) {
  if (typeof document === 'undefined') return null;
  if (surfaces.has(kind)) return surfaces.get(kind);
  const r = rng(kind.length * 977 + 13);
  let out = null;
  if (kind === 'cloth') {
    const bump = canvasTex(64, (g, n) => {
      g.fillStyle = '#808080'; g.fillRect(0, 0, n, n);
      for (let y = 0; y < n; y += 2) for (let x = 0; x < n; x += 2) {
        const v = ((x + y) / 2) % 2 ? 150 : 105; const k = v + (r() - 0.5) * 30;
        g.fillStyle = `rgb(${k},${k},${k})`; g.fillRect(x, y, 2, 2);
      }
    }, [10, 10]);
    out = { bump, scale: 0.6 };
  } else if (kind === 'knit') {
    const bump = canvasTex(64, (g, n) => {
      g.fillStyle = '#707070'; g.fillRect(0, 0, n, n);
      for (let y = 0; y < n; y += 8) for (let x = 0; x < n; x += 8) { // little V stitches
        g.strokeStyle = '#d8d8d8'; g.lineWidth = 2.5;
        g.beginPath(); g.moveTo(x + 1, y + 1); g.lineTo(x + 4, y + 7); g.lineTo(x + 7, y + 1); g.stroke();
      }
    }, [12, 8]);
    out = { bump, scale: 1.4 };
  } else if (kind === 'hair' || kind === 'curl' || kind === 'hairCap') {
    // Hair: many fine strands in locks (a darker gap between locks, strands lighter and darker within one), the
    // crown at the top of the texture and the ends at the bottom. The cap over the head also gets ragged ends
    // (an alpha map: locks that end in points), so the hairline is not a clean cut.
    const curl = kind === 'curl', n = 256;
    const locks = []; for (let x = 0; x < n;) { const w = 9 + r() * 16; locks.push([x + w / 2, w, 0.55 + r() * 0.45]); x += w; }
    const draw = (g, alpha, bump) => {
      if (curl) {
        g.fillStyle = bump ? '#707070' : '#bcbcbc'; g.fillRect(0, 0, n, n);
        for (let i = 0; i < 1500; i++) { // little coils, overlapping
          const x = r() * n, y = r() * n, rad = 2.5 + r() * 4, k = bump ? 140 + r() * 115 | 0 : 95 + r() * 160 | 0;
          g.strokeStyle = `rgba(${k},${k},${k},${alpha})`; g.lineWidth = 1 + r() * 1.2;
          g.beginPath(); g.arc(x, y, rad, r() * 6, r() * 6 + 4.6); g.stroke();
        }
        return;
      }
      g.fillStyle = bump ? '#5a5a5a' : '#a8a8a8'; g.fillRect(0, 0, n, n);
      // each lock: a soft band, brighter in the middle (rounded), the gaps between locks dark
      for (const [cx, w, lit] of locks) for (const dx of [-n, 0, n]) {
        const gr = g.createLinearGradient(cx + dx - w / 2, 0, cx + dx + w / 2, 0);
        const k = bump ? 200 : 150 + lit * 70 | 0, e = bump ? 70 : 105;
        gr.addColorStop(0, `rgb(${e},${e},${e})`); gr.addColorStop(0.5, `rgb(${k},${k},${k})`); gr.addColorStop(1, `rgb(${e},${e},${e})`);
        g.fillStyle = gr; g.fillRect(cx + dx - w / 2, 0, w, n);
      }
      for (let i = 0; i < 2600; i++) { // fine strands along the locks, gently wavy
        const x = r() * n, k = bump ? 90 + r() * 165 | 0 : 70 + r() * 185 | 0, len = n * (0.25 + r() * 0.75), y0 = r() * n - n * 0.2;
        g.strokeStyle = `rgba(${k},${k},${k},${alpha})`; g.lineWidth = 0.35 + r() * 0.9;
        g.beginPath(); g.moveTo(x, y0);
        for (let y = 0; y <= len; y += 6) g.lineTo(x + Math.sin((y0 + y) * 0.04 + x * 0.3) * 1.3, y0 + y);
        g.stroke();
      }
      if (!bump) { // ends a little lighter than the roots
        const gr = g.createLinearGradient(0, 0, 0, n); gr.addColorStop(0, 'rgba(0,0,0,0.18)'); gr.addColorStop(0.6, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(255,255,255,0.12)');
        g.fillStyle = gr; g.fillRect(0, 0, n, n);
      }
    };
    const rep = curl ? [5, 5] : [4, 1];
    const map = canvasTex(n, (g) => draw(g, 0.5, false), rep); map.colorSpace = THREE.SRGBColorSpace;
    const bump = canvasTex(n, (g) => draw(g, 0.85, true), rep);
    out = { map, bump, scale: curl ? 2.4 : 2 };
    if (kind === 'hairCap') { // locks ending in points along the bottom edge
      out.alpha = canvasTex(n, (g) => {
        g.fillStyle = '#fff'; g.fillRect(0, 0, n, n); g.fillStyle = '#000';
        for (const [cx, w] of locks) {
          const tip = n - 3 - r() * 10, deep = 10 + r() * 22;
          g.beginPath(); g.moveTo(cx - w / 2 - 1, n); g.lineTo(cx - w / 2 - 1, tip - deep); g.quadraticCurveTo(cx - w * 0.15, tip - deep * 0.2, cx, tip);
          g.quadraticCurveTo(cx + w * 0.15, tip - deep * 0.2, cx + w / 2 + 1, tip - deep); g.lineTo(cx + w / 2 + 1, n); g.fill();
          for (let i = 0; i < 4; i++) { const x = cx + (r() - 0.5) * w; g.fillRect(x, tip - deep * r(), 0.7, n); } // a few stray gaps
        }
      }, rep);
    }
  } else if (kind === 'skin') {
    const bump = canvasTex(64, (g, n) => {
      g.fillStyle = '#808080'; g.fillRect(0, 0, n, n);
      for (let i = 0; i < 500; i++) { const k = 110 + r() * 40 | 0; g.fillStyle = `rgb(${k},${k},${k})`; g.fillRect(r() * n, r() * n, 1.5, 1.5); }
    }, [4, 4]);
    out = { bump, scale: 0.25 };
  }
  surfaces.set(kind, out);
  return out;
}
// while a character is being built: which colours are its skin, hair and clothes (they get those surfaces)
let CUR = null;
function autoTex(color, o) {
  if (!CUR || o.tex || o.basic || o.opacity != null || color == null || color.isMaterial) return o;
  if (color === CUR.skin) return { ...o, tex: 'skin' };
  if (color === CUR.hair || color === CUR.beard) return { ...o, tex: CUR.curl ? 'curl' : o.tips ? 'hairCap' : 'hair' };
  if (CUR.knit != null && color === CUR.knit) return { ...o, tex: 'knit' };
  if (CUR.cloth.has(color)) return { ...o, tex: 'cloth' };
  return o;
}
let layer="body";
function add(parent, geo, color, p = [0, 0, 0], s = 1, r = [0, 0, 0], o = {}) {
  o = Q===LIGHT && !o.basic && !o.opacity ? {double:o.double,shadow:false,order:o.order} : autoTex(color,o);
  const m = new THREE.Mesh(geo, color && color.isMaterial ? color : mat(color, o));
  m.userData.layer=layer;
  m.position.set(p[0], p[1], p[2]);
  if (typeof s === 'number') m.scale.setScalar(s); else m.scale.set(s[0], s[1], s[2]);
  if (o.order) m.rotation.order = o.order;
  m.rotation.set(r[0], r[1], r[2]);
  m.castShadow = o.shadow ?? true; m.receiveShadow = true;
  parent.add(m); return m;
}
// smooth, rounded shapes: more segments than a low-poly look (small details keep few, they are tiny on screen)
// Q: segments of the round parts. Everyone is built at FULL; far away a light copy (LIGHT) takes over (addLowDetail)
const FULL = 1.24, FULL_HQ = 1.4, LIGHT = 0.52;
let Q = FULL;
const sg = n => n >= 8 ? Math.max(6, Math.round(n * Q)) : n;
const ball = (r, w = 12, h = 9) => new THREE.SphereGeometry(r, sg(w), sg(h));
const dome = (r, cover = 0.5, w = 16, h = 8) => new THREE.SphereGeometry(r, sg(w), sg(h), 0, Math.PI * 2, 0, Math.PI * cover);
const caps = (r, l, seg = 8) => new THREE.CapsuleGeometry(r, l, 4, sg(seg));
const cyl = (rt, rb, h, seg = 12, open = false, ts = 0, tl = Math.PI * 2) => new THREE.CylinderGeometry(rt, rb, h, sg(seg), 1, open, ts, tl);
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const torus = (r, t, arc = Math.PI * 2, seg = 16) => new THREE.TorusGeometry(r, t, 8, sg(seg), arc);
const lathe = (pts, seg = 12, p0 = 0, pl = Math.PI * 2) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), sg(seg), p0, pl);
const group = (parent, p = [0, 0, 0]) => { const g = new THREE.Group(); g.position.set(p[0], p[1], p[2]); parent.add(g); return g; };
const joint = (parent, p) => { const g = group(parent, p); g.userData.joint = true; return g; };
const mix = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();
const shade = (c, k) => new THREE.Color(c).multiplyScalar(k).getHex();

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

// body profiles, in torso coordinates (0 = hip joint): [radius, height]
const SHIRT = [[0, 0.03], [0.331, 0.03], [0.351, 0.12], [0.338, 0.24], [0.294, 0.35], [0.255, 0.45], [0.19, 0.53], [0.11, 0.58], [0, 0.6]];
const BUFF = [[0, 0.03], [0.25, 0.03], [0.26, 0.12], [0.285, 0.24], [0.315, 0.35], [0.3, 0.45], [0.22, 0.54], [0.12, 0.59], [0, 0.6]];
const HIPS = [[0, -0.1], [0.17, -0.1], [0.245, -0.05], [0.27, 0.02], [0.272, 0.12], [0, 0.12]];
function radiusAt(prof, y) {
  for (let i = 1; i < prof.length; i++) {
    const [x0, y0] = prof[i - 1], [x1, y1] = prof[i];
    if (y1 > y0 && y >= y0 && y <= y1) return x0 + (x1 - x0) * (y - y0) / (y1 - y0);
  }
  return y < prof[1][1] ? prof[1][0] : 0.1;
}
// the part of a profile between two heights, pushed out a little (clothes on top of clothes)
function slice(prof, y0, y1, grow) {
  const pts = [[radiusAt(prof, y0) + grow, y0]];
  for (const [x, y] of prof) if (y > y0 && y < y1 && x > 0) pts.push([x + grow, y]);
  pts.push([radiusAt(prof, y1) + grow, y1]);
  return pts;
}

// ------------------------------------------------------------------ palettes and shopper types
const SKINS = [0xf7d5bd, 0xf0c39e, 0xe2a77c, 0xc98b5c, 0xa86c45, 0x87522f, 0x66391f];
const HAIRS = [0x2a1b12, 0x4a2c18, 0x6b4423, 0x9a5b2a, 0xd9a54a, 0x15100c, 0xb4532a, 0x7a3e1d, 0x8c3a1e, 0xe6d3a3, 0x3a2418];
const GREY = 0xe2ded8;
const TOPS = [0xf28b30, 0x2fbfad, 0xe4473d, 0x4b80c8, 0xf7c948, 0x8a63d2, 0x3f7a55, 0xff6fa8, 0x2e4374, 0x6cc3e8, 0xb294d9, 0x7bc96f, 0xf4f1ea];
const BOTTOMS = [0x3e5d8f, 0x30405f, 0x4c6c9c, 0x2a2c33, 0x8a6b4f, 0xcbb27c, 0x4c515d, 0x473a86];
const SHOES = [0xf4f4f2, 0x2a2c33, 0x8a5a3a, 0xe8423a, 0x9de05a, 0x8d939b];
export const ARCHETYPES = ['grandma', 'grandpa', 'teen', 'gym', 'business', 'hipster', 'tourist', 'runner', 'parent', 'kid', 'shopper'];
const WEIGHTS = [1, 1, 1.2, 0.8, 1, 0.9, 0.8, 0.9, 1, 0.7, 3];

// one shopper type, with its own clothes, accessories and the thing in its left hand
export function lookFor(kind, seed) {
  const r = rng(seed * 31 + 7), p = (arr) => arr[Math.floor(r() * arr.length)];
  const base = { kind, skin: p(SKINS), hair: p(HAIRS), shoes: p(SHOES), pants: p(BOTTOMS), shirt: p(TOPS), width: 0.95 + r() * 0.15, depth: 1 + r() * 0.12, scale: 0.97 + r() * 0.08 };
  const k = {
    grandma: () => ({ female: true, elder: true, hair: GREY, brows: 0xc9c2b9, hairStyle: p(['bun', 'bun', 'curly', 'pixie']), knit: true, shirt: p([0xb294d9, 0xe9a3b8, 0x8fc1d4, 0xd9c08a]), longSleeves: true,
      pants: p([0x7a4b8f, 0x5b6b8c, 0x8a5a4a]), skirt: true, legs: mix(base.skin, 0xc9a48a, 0.4), shoes: 0x70503b, glasses: { c: p([0xd14f7a, 0x6b4a3a, 0x3b6fb6]), r: 0.064 },
      blush: true, browTilt: -0.12, width: 1.08 + r() * 0.1, depth: 1.12, scale: 0.88 + r() * 0.05, extras: ['buttons', 'pearls'] }),
    grandpa: () => ({ elder: true, hair: GREY, brows: 0xf4f4f4, browW: 1.3, hairStyle: 'bald', hat: { type: 'flatcap', c: p([0x8c6c4e, 0x5e6b4a, 0x6d6f73]) },
      shirt: p([0x7d8f4e, 0x8a6b4f, 0x5b6b8c, 0xa35d4a]), longSleeves: true, pants: p([0x8a6b4f, 0x4c515d, 0x5b5348]), shoes: 0x3f2d23, beard: 'walrus', beardC: 0xf2f2f2,
      noseR: 0.046, noseC: mix(base.skin, 0xe07a64, 0.35), glasses: r() < 0.6 ? { c: 0x3b3b3b, r: 0.046 } : null, mouth: 'none', width: 1.1 + r() * 0.08, depth: 1.18, scale: 0.95,
      extras: ['buttons'], hand: 'cane' }),
    teen: () => ({ hairStyle: p(['spiky', 'quiff', 'mohawk', 'afro', 'locs', 'sidepart']), hair: r() < 0.3 ? p([0xe8679a, 0x2fa8a0, 0x7a5ad8, 0x3b6fd6]) : base.hair, hat: { type: 'headphones', c: p([0x25b3a5, 0xe8423a, 0xf4f4f2, 0x2a2c33]) }, longSleeves: true, pants: p([0x3e5d8f, 0x2a2c33]),
      shoes: 0xf4f4f2, sole: p([0xe04848, 0x2a2c33, 0x4b80c8]), width: 0.9, scale: 1 + r() * 0.06, mouth: 'flat', extras: ['hoodie'], hand: 'phone' }),
    gym: () => ({ hairStyle: p(['buzz', 'buzz', 'topknot', 'short']), hat: { type: 'headband', c: p([0xffffff, 0xe4473d, 0x2fbfad]) }, buff: true, shirt: p([0xe4473d, 0x2a2c33, 0x4b80c8, 0xf7c948]), sleeves: 'none',
      arm: 0.09, shorts: true, pants: p([0x27365f, 0x2a2c33]), socks: 0xffffff, shoes: 0x3b3f48, sole: 0xf2f2f2, width: 1.15, scale: 1.04 + r() * 0.04, mouth: 'grin', browTilt: 0.12, hand: 'shaker',
      print: r() < 0.35 ? randomPrint(r) : null }),
    business: () => { const f = r() < 0.6; return { female: f, hairStyle: f ? p(['bob', 'bun', 'pixie', 'wavy']) : p(['short', 'sidepart', 'sidepart']), shirt: p([0x2e4374, 0x3a3f4a, 0x6b2f3a]), longSleeves: true, cuff: 0xffffff,
      pants: 0x4c515d, skirt: f, legs: f ? mix(base.skin, 0x2a2224, 0.55) : undefined, shoes: f ? 0xb3263a : 0x2a1d16, width: 0.95 + r() * 0.06, extras: ['blazer', f ? 'pendant' : 'tie'], hand: 'coffee' }; },
    hipster: () => ({ hair: p([0xb4532a, 0x6b4423, 0x2a1b12]), hairStyle: 'short', hat: { type: 'beanie', c: p([0xe1a43a, 0xc0392b, 0x2f5c40]) }, beard: 'full',
      shirt: p([0x3f7a55, 0xa63d40, 0x2e5c8a]), longSleeves: true, pants: 0x4c6c9c, cuffs: 0x7d9cc6, shoes: 0x7a4a2b, sole: 0xe9dcc4, glasses: { c: 0x1d1d1d, r: 0.052 },
      extras: ['flannel', 'tote'], hand: 'plant' }),
    tourist: () => ({ hairStyle: 'short', hat: { type: 'sunhat', c: 0xe8cd8a, band: p([0xd9534f, 0x2e4374]) }, noseC: mix(base.skin, 0xe9735f, 0.6), noseR: 0.042,
      shirt: p([0x2fbfad, 0xff8c42, 0x6cc3e8]), shorts: true, pants: 0xcbb27c, socks: 0xffffff, shoes: 0x8a5a3a, sole: 0x5a3a25, width: 1.18 + r() * 0.08, depth: 1.28,
      mouth: 'grin', blush: true, extras: ['flowers', 'camera'], hand: 'icecream' }),
    runner: () => { const c = p([0xff5fa2, 0x2fbfad, 0xf28b30]); return { female: true, hairStyle: p(['ponytail', 'ponytail', 'braids']), tie: c, hat: { type: 'headband', c }, shirt: c, sleeves: 'none',
      pants: p([0x473a86, 0x2a2c33]), shoes: p([0x9de05a, 0xf4f4f2]), sole: 0xffffff, width: 0.9, hand: 'bottle', print: r() < 0.35 ? randomPrint(r) : null }; },
    parent: () => ({ hairStyle: p(['short', 'quiff', 'sidepart', 'buzz']), beard: r() < 0.6 ? 'stubble' : null, width: 1.04, depth: 1.05, browTilt: -0.08, extras: ['baby'], hand: 'bag', baby: p(SKINS), babyHat: p([0xf7c948, 0x6cc3e8, 0xff6fa8]) }),
    kid: () => ({ kid: true, hairStyle: p(['curly', 'short', 'ponytail', 'pigtails', 'afro', 'braids']), shirt: p([0xf7c948, 0x7bc96f, 0xff6fa8, 0x6cc3e8]), stripe: p([0xf28b30, 0xffffff, 0x4b80c8]), shorts: true,
      pants: p([0x3c6fd6, 0xe8423a, 0x2a2c33]), socks: 0xffffff, shoes: p([0xe8423a, 0x3c6fd6, 0x9de05a]), sole: 0xffffff, scale: 0.64 + r() * 0.08, headS: 1.18, mouth: 'grin',
      blush: true, extras: ['stripes'], hand: 'balloon', balloon: p([0x4aa8ff, 0xe8423a, 0xf7c948, 0x9b5de5]) }),
    shopper: () => { const f = r() < 0.5; return { female: f, hairStyle: f ? p(['bob', 'long', 'ponytail', 'bun', 'curly', 'wavy', 'braids', 'pixie', 'afro', 'locs']) : p(['short', 'short', 'buzz', 'curly', 'bald', 'quiff', 'sidepart', 'afro', 'topknot', 'locs']),
      longSleeves: r() < 0.4, skirt: f && r() < 0.3, width: 0.92 + r() * 0.28, depth: 1 + r() * 0.25, glasses: r() < 0.2 ? { c: 0x2a2c33, r: 0.05 } : null,
      beard: !f && r() < 0.3 ? p(['full', 'stubble', 'mustache']) : null, hat: r() < 0.15 ? { type: p(['beanie', 'cap']), c: p(TOPS) } : null,
      jacket: r() < 0.25 ? p([0x3a3f4a, 0x6b4a2a, 0x2f5c40, 0x2e4374]) : null, bag: r() < 0.3 ? p([0x2a2c33, 0x8a5a3a, 0xc8743a]) : null, blush: r() < 0.3,
      mouth: p(['smile', 'smile', 'grin', 'flat']), print: r() < 0.4 ? randomPrint(r) : null,
      pattern: r() < 0.22 ? p(['stripes', 'stripes', 'checks', 'dots', 'zigzag']) : null, patC: p([0xffffff, 0x2a2c33, 0xf7c948, 0x2e4374, 0xe4473d]) }; },
  }[kind] || (() => ({}));
  return { ...base, ...k() };
}

export function lookFromSeed(seed) {
  const r = rng(seed), total = WEIGHTS.reduce((a, b) => a + b, 0);
  let x = r() * total, i = 0;
  while (x > WEIGHTS[i] && i < WEIGHTS.length - 1) x -= WEIGHTS[i++];
  return lookFor(ARCHETYPES[i], seed);
}

// a player's own look from the "Your look" editor (shared/skin.js); team = the player's colour, worn when the
// top is left on "my colour". The store apron and name badge are optional; the print goes on the back too,
// where the player sees it from the camera (and on the front when there is no apron over it).
const BUILD = { slim: [0.9, 0.95], regular: [1, 1.02], broad: [1.16, 1.12] };
const LENS = { small: 0.046, round: 0.056, big: 0.066, shades: 0.06 };
export function lookFromSkin(skin, team = 0xef4444) {
  const s = cleanSkin(skin) || cleanSkin({});
  const tone = SKIN_TONES[s.tone], bottom = CLOTH[s.bottomC], [width, depth] = BUILD[s.build];
  return {
    kind: 'player', custom: true, extras:s.jewelry==='none'?[]:[s.jewelry], skin: tone, hair: HAIR_COLOURS[s.hairC], hairStyle: s.hair, mouth: s.mouth,
    beard: s.beard === 'none' ? null : s.beard,
    glasses: s.glasses === 'none' ? null : { c: INKS[s.glassC], r: LENS[s.glasses], shades: s.glasses === 'shades' },
    hat: s.hat === 'none' ? null : { type: s.hat, c: CLOTH[s.hatC] },
    shirt: s.top === -1 ? team : CLOTH[s.top], sleeves: s.sleeves, pattern: s.pattern === 'none' ? null : s.pattern, patC: CLOTH[s.patC],
    pants: bottom, shorts: s.bottom === 'shorts', skirt: s.bottom === 'skirt' ? bottom : false, legs: s.bottom === 'skirt' ? tone : undefined,
    socks: s.bottom === 'shorts' ? 0xffffff : null, shoes: CLOTH[s.shoes], sole: s.shoes === 0 ? 0xd8d4cc : undefined,
    width, depth, scale: 1,
    apron: s.apron ? 0x1f7a4d : null, badge: s.apron ? 0xe9e6df : null,
    print: hasPrint(s.print) ? s.print : null, printBack: true,
  };
}

// fill in defaults and read the older look fields (booleans, numbered hair styles, colour-only hats)
function normalize(look) {
  const L = { ...look };
  L.width ??= 1; L.depth ??= 1 + (L.belly || 0) * 0.4;
  if (L.glasses === true) L.glasses = { c: 0x2a2c33, r: 0.05 };
  if (L.beard === true) L.beard = 'full';
  if (typeof L.hat === 'number') L.hat = { type: 'flatcap', c: L.hat };
  if (typeof L.hairStyle === 'number') L.hairStyle = ['short', 'long', 'bald', 'bun', 'ponytail', 'buzz'][L.hairStyle] || 'short';
  if (L.skirt === true) L.skirt = L.pants;
  L.sleeves ??= L.longSleeves || L.jacket ? 'long' : 'short';
  L.uniform = L.badge != null && !L.custom; // a player's own look keeps its clothes under the apron
  if (L.uniform) {
    L.print = null; L.printBack = false; L.pattern = null; // staff wear plain uniforms
    L.extras = []; L.hand = null; L.headS = 1; L.shoes = 0x2a2c33; L.sole = 0x3b3430; L.legs = L.skirt ? L.legs : undefined; L.buff = false; L.shorts = false; L.socks = null; L.sleeves = look.longSleeves || L.sleeves === 'long' ? 'long' : 'short';
    const hats = [];
    if (L.chef) hats.push({ type: 'chef' });
    if (L.hairnet) hats.push({ type: 'hairnet' });
    if (L.cap) hats.push({ type: 'guard', c: L.cap, badge: L.badge });
    if (L.role === 'cleaner') { hats.push({ type: 'bandana', c: 0x8a63d2 }); L.gloves = 0xf3d23c; }
    if (L.role === 'stocker') { hats.push({ type: 'cap', c: L.apron ?? 0x23935a, brim: shade(L.apron ?? 0x23935a, 0.8) }); L.gloves = 0xe2a93b; }
    if (L.role === 'butcher' && !L.female) { L.beard = 'walrus'; L.mouth = 'none'; }
    if (L.role === 'guard') { L.browTilt = 0.28; L.mouth = 'flat'; if (!L.female) L.beard = 'mustache'; }
    L.hat = hats;
  }
  return L;
}

// ------------------------------------------------------------------ the character
export function makeCharacter(look) {
  Q = simpleDetail() ? FULL : FULL_HQ; // rounder outlines unless graphics are on low
  const g = buildCharacter(look);
  g.userData.look = look;
  return g;
}

// Far from the camera a person is drawn with a light copy of the same body: the copy's merged pieces are moved onto
// the same joints (one skeleton, one animation), shown instead of the full ones by setCharacterFar. Built on demand,
// one at a time (actors.js), so the light copies never cost a frame hitch all at once.
export function addLowDetail(ch) {
  if (ch.userData.lowDone || !ch.userData.look) return;
  ch.userData.lowDone = true;
  Q = LIGHT; const low = buildCharacter(ch.userData.look); Q = simpleDetail() ? FULL : FULL_HQ;
  const sk = ch.userData.skeleton, lowSk = low.userData.skeleton;
  if (!sk || !lowSk || sk.bones.length !== lowSk.bones.length) { disposeCharacter(low); return; }
  const far = !!ch.userData.far;
  for (const m of ch.children) if (m.userData.charGeo) { m.userData.lod = 'full'; m.visible = !far; }
  // the light meshes move over to this person's own skeleton (same joints, same bind pose)
  for (const m of [...low.children]) if (m.userData.charGeo) { m.userData.lod = 'light'; m.visible = far; ch.add(m); m.bind(sk, new THREE.Matrix4()); }
  lowSk.dispose(); disposeCharacter(low); // only the empty shell is left
}
export function setCharacterFar(ch, far) {
  if (!!ch.userData.far === far) return;
  ch.userData.far = far;
  if (!ch.userData.lowDone) return;
  ch.traverse(o => { if (o.userData.lod) o.visible = (o.userData.lod === 'light') === far; });
}

function buildCharacter(look) {
  layer='body';const L = normalize(look);
  const g = new THREE.Group();
  CUR = { skin: L.skin, hair: L.hair, beard: L.beardC, curl: L.hairStyle === 'curly' || L.hairStyle === 'afro', knit: L.knit ? (L.jacket ?? L.shirt) : null,
    cloth: new Set([L.pants, L.shirt, L.jacket, L.sleeve, typeof L.skirt === 'number' ? L.skirt : null, L.apron, L.legs, L.cuffs, L.stripe].filter(c => c != null)) };
  const root = joint(g); root.scale.setScalar(L.scale ?? 1);
  const body = joint(root); body.scale.set(BASE*1.12,BASE*.839,BASE*1.14);
  const W = L.width * .866, D = L.depth * .979, prof = L.buff ? BUFF : SHIRT, skin = L.skin;
  const R = y => radiusAt(prof, y);
  const P = { L, g, root, body, W, D, R, fz: y => R(y) * 0.8 * D, sx: y => R(y) * W };

  // hips and legs: tapered trousers and trainers
  const hips = joint(body, [0, 0.71, 0]); P.hips = hips;
  layer='trousers';add(hips, lathe(HIPS), L.pants, [0, 0, 0], [W, 1, 0.82 * D]);
  if (L.skirt) add(hips, cyl(0.285, 0.35, 0.28, 14, true), L.skirt, [0, -0.03, 0], [W, 1, 0.84 * D], [0, 0, 0], { double: true });
  for (const sd of [-1, 1]) {
    const hip = joint(hips, [sd * 0.12 * W, 0, 0]);
    layer=L.shorts?'body':'trousers';const legC = L.shorts ? skin : (L.legs ?? L.pants);
    if(L.skirt)layer="body";add(hip, cyl(0.097, 0.069, 0.345, 12), legC, [0,-0.1725,0]);
    if(L.shorts){
      layer='trousers';add(hip,cyl(.119,.125,.25,18),L.pants,[0,-.1,0]);
      if(Q!==LIGHT)for(const z of [-.017,.017])add(hip,box(.009,.218,.012),0xf7f3e8,[sd*.122,-.106,z]);
    }else if(Q!==LIGHT){
      add(hip,lathe([[.081,-.346],[.087,-.31],[.082,-.29],[.098,-.142],[.107,-.02]]),legC);
      add(hip,cyl(.089,.085,.016,12),shade(legC,.89),[0,-.313,0]);
    }
    if(L.shorts){
      add(hip,cyl(.126,.126,.012,18),shade(L.pants,.72),[0,-.219,0]);
      layer='body';
    }
    const knee = joint(hip,[0,-0.345,0]);
    add(knee, ball(0.069,10,6), legC);
    add(knee,lathe(!L.shorts&&Q!==LIGHT?[[.073,-.31],[.078,-.275],[.071,-.254],[.079,-.22],[.084,-.09],[.081,0]]:[[.054,-.31],[.06,-.21],[.076,-.105],[.069,0]]),legC);
    if (L.socks || L.cuffs) add(knee,cyl(0.065,0.064,0.064,10),L.cuffs || L.socks,[0,-0.245,0]);
    if(!L.shorts&&!L.skirt&&Q!==LIGHT){
      add(knee,sculpt('Denim'),legC,[0,.023,0],[.97,1,.96],[0,sd*.53,0],{double:true});
      add(knee,cyl(.093,.096,.018,20),shade(legC,.76),[0,-.276,0],[1,1,1.08]);
      add(hip,sculpt('Denim'),legC,[0,-.031,0],[1.04,1,1.06],[0,sd*.3,0],{double:true});
    }
    layer='shoes';
    add(knee,ball(0.5,12,8),L.shoes,[0,-0.31,0.045],[0.158,0.118,0.28]);
    add(knee,ball(0.5,12,6),L.sole ?? 0x393535,[0,-0.355,0.045],[0.16,0.05,0.285]);
    for (const z of [0.055,0.08,0.105]) add(knee,box(0.082,0.009,0.012),L.sole ?? 0xe7ded2,[0,-0.252-(z-0.055)*0.12,z]);
    P[sd < 0 ? 'legL' : 'legR'] = hip; P[sd < 0 ? 'kneeL' : 'kneeR'] = knee;
  }

  // torso: one soft bean shape
  layer='shirt';const torso = joint(hips); P.torso = torso;
  const top = L.jacket ?? L.shirt;
  // a patterned shirt (stripes, checks, dots...): its own material, the pattern laid out by height so stripes stay even
  const patM = L.pattern && !L.jacket && typeof document !== 'undefined' ? patternMat(L.shirt, L.pattern, L.patC ?? 0xffffff) : null;
  const torsoGeo = lathe(prof);
  if(Q!==LIGHT && !L.jacket && !L.apron && !L.buff && !patM){
    const fabric=sculpt('Cotton'),pos=fabric.attributes.position;
    for(let i=0;i<pos.count;i++){
      const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
      const r=Math.hypot(x,z/.8);
      const area=L.print && y>.17 && Math.abs(x)<.19;
      const fit=(radiusAt(prof,Math.max(.03,y))+(area?.002:.009+(r-.277)*.48))/r;
      pos.setXYZ(i,x*fit,y,z*fit);
    }
    fabric.computeVertexNormals();
    add(torso,fabric,top,[0,0,0],[W,1,D]);
    add(torso,sculpt('Hem'),shade(top,.93),[0,.004,0],[W*1.038,1,D*1.038],[0,0,0],{double:true});
    add(torso,torus(.109,.012,Math.PI*2,20),shade(top,.83),[0,.569,0],[W,.86,1],[Math.PI/2,0,0]);
  }
  if (patM) heightUV(torsoGeo, 0.03, 0.6);
  add(torso, torsoGeo, patM ?? top, [0, 0, 0], [W, 1, 0.8 * D]);
  if(!L.apron&&!L.buff){
    add(torso,lathe([[.321,.034],[.337,.019],[.337,.008],[.308,.008],[.305,.025]]),patM??shade(top,.84),[0,0,0],[W,1,.8*D],[0,0,0],{double:true});
    add(torso,torus(.119,.014,Math.PI*2,26),shade(top,.74),[0,.574,0],[W,.8,1],[Math.PI/2,0,0]);
  }
  layer='body';add(torso, cyl(0.072, 0.09, 0.145, 12), skin, [0, 0.6, 0]);

  // arms: shoulder ball, upper arm, elbow, forearm, a mitten hand with a thumb
  const ar = L.arm ?? 0.068, sleeve = (patM && !L.sleeve) ? patM : L.jacket ?? L.sleeve ?? L.shirt;
  for (const sd of [-1, 1]) {
    layer=L.sleeves==='none'?'body':'shirt';const sh = joint(torso, [sd * (R(0.36) * W + ar * 0.28), 0.465, 0]);
    if(Q!==LIGHT && L.sleeves!=='none'){
      const len=L.sleeves==='long'?.347:.249;
      add(sh,sculpt('Tailor'),sleeve,[-sd*.012,.082-len,0],[ar*1.51,len,ar*1.47]);
      if(L.sleeves==='short'){
        add(sh,cyl(ar*1.47,ar*1.47,.017,22),shade(L.sleeve??top,.87),[-sd*.012,.09-len,0]);
        add(sh,sculpt('Rib'),shade(L.sleeve??top,.89),[-sd*.012,.092-len,0],[ar*1.5,.021,ar*1.5],[0,0,0],{double:true});
        layer='body';add(sh,caps(ar*.94,.127),skin,[0,-.166,0]);
      }
      layer='shirt';add(torso,ball(.5,12,9),sleeve,[sd*(R(.36)*W-.062),.46,0],[.211,.146,.175],[0,0,-sd*.28]);
    }else{
    add(sh, ball(ar * 1.04, 10, 8), L.sleeves === 'none' ? skin : sleeve);
    add(sh, caps(ar * 1.03, 0.18), L.sleeves === 'long' ? sleeve : skin, [0, -0.13, 0]);
    if (L.sleeves === 'short') add(sh, cyl(ar * 1.14, ar * 1.2, 0.11, 10), sleeve, [0, -0.05, 0]);
    }
    const el = joint(sh, [0, -0.26, 0]);
    layer=L.sleeves==='long'?'shirt':'body';const fore = L.sleeves === 'long' ? sleeve : skin;
    add(el, ball(ar * 0.99, 10, 8), fore);
    add(el, caps(ar * 0.92, 0.151), fore, [0, -0.107, 0]);
    if (L.cuff && L.sleeves === 'long') add(el, cyl(ar * 1.05, ar * 1.05, 0.03, 10), L.cuff, [0, -0.19, 0]);
    layer='body';const hand = group(el, [0, -0.245, 0]);
    add(hand, ball(0.5, 10, 8), L.gloves ?? skin, [0, 0, 0], [0.094, 0.118, 0.099]);
    add(hand, ball(0.024, 8, 6), L.gloves ?? skin, [-sd*.042,.008,.039]);
    if(Q!==LIGHT) for(let i=0;i<4;i++) add(hand,ball(.5,7,5),L.gloves??skin,[sd*.007,-.043,(i-1.5)*.021],[.062,.06+.013*Math.sin(i),.026],[0,0,sd*-.21]);
    P[sd < 0 ? 'armL' : 'armR'] = sh; P[sd < 0 ? 'elbowL' : 'elbowR'] = el; P[sd < 0 ? 'handL' : 'handR'] = hand;
  }

  // head: big and round; face, hair and hats live in a group scaled with the head size
  const hs = (L.headS ?? 1) * .755;
  const head = joint(torso, [0, 0.617 + 0.235 * hs, 0]); P.head = head;
  const f = group(head); f.scale.set(hs * .86, hs * 1.18, hs * .89);
  const headMesh=add(f,Q!==LIGHT?sculpt('Portrait'):ball(.245,12,9),skin,[0,0,0],Q!==LIGHT?1:[1,1,.95]);
  headMesh.userData.complexion=L;
  P.mouth = face(f, L);
  layer='hair';hair(f, L);
  layer='hat';
  for (const h of [].concat(L.hat ?? [])){
    const crown=group(f,[0,.014,0]);crown.scale.set(1.055,1.032,1.055);hat(crown,h);
  }
  layer='accessories';
  if (L.glasses) glasses(f, L.glasses);
  if (L.beard) beard(f, L);

  layer='shirt';dress(P, L);layer='body';

  // places the game hangs things on: boxes in both hands, a basket in the right hand
  const hold = group(root, [0, 0.92, 0.42]); P.hold = hold;
  const side = group(root, [(R(0.3) * W + 0.16) * BASE, 0.11, 0.04]); side.rotation.y = Math.PI / 2; P.side = side;

  g.userData.parts = P;
  g.userData.hipY = 0.71;
  g.userData.handY = -0.245; // the mitten, on the forearm (elbow) joint: the game hangs the baton and the mop there
  g.userData.phase = rng((L.skin ^ L.shirt) >>> 0)() * 6;
  animateCharacter(g, 0, false, 'walk');
  // the thing in the left hand; some keep the arm in a fixed pose (phone, coffee, cane...)
  if (L.hand) handProp(P, L);
  g.userData.holdL = P.holdL || null;
  g.userData.arm = null;
  animateCharacter(g, 0, false, 'walk');
  mergeJoints(g);
  footprint(g,0.93,0.64,2);
  CUR = null;
  return g;
}

// the merged meshes are this character's own; materials are shared and stay
export function disposeCharacter(obj) {
  obj.traverse(o => { if (o.userData.charGeo) { o.geometry.dispose(); releasePrint(o); } });
  if (obj.userData.skeleton) { obj.userData.skeleton.dispose(); obj.userData.skeleton = null; }
}

// ------------------------------------------------------------------ face
function face(f, L) {
  const dark = 0x1f1a24;
  for (const sd of [-1, 1]) {
    const eye = group(f,[sd*.084,.019,.211]); eye.rotation.y = sd*0.33;
    add(eye,ball(0.5,12,8),dark,[0,0.005,0],[.098,.052,.031]);
    add(eye,ball(0.5,12,8),0xfff6e9,[0,0,0.003],[.096,.048,.034]);
    const iris=L.hair%2?0x476d72:0x75462a;
    if(Q!==LIGHT)add(eye,ball(.5,16,8),shade(iris,.48),[0,0,.015],[.047,.047,.014]);
    add(eye,ball(.5,16,8),iris,[0,0,.017],[.041,.042,.014]);
    add(eye,ball(.013,14,8),dark,[0,0,.022]);
    add(eye,ball(0.005,6,4),0xffffff,[.006,.007,.031],1,[0,0,0],{basic:true});
    if(L.blush || L.hairStyle==='quiff') for(const [dx,dy] of [[0,0],[.019,.009],[.032,-.004],[.044,.008]]){
        const x=.098+dx;
        add(f,ball(.0034,5,4),mix(L.skin,0x5c2d1d,.48),[sd*x,-.024+dy,Math.sqrt(.241**2-x*x)-.004]);
      }
      const bw = L.browW ?? 1;
    if(Q!==LIGHT){
      add(f,sculpt('Arch'),L.brows??L.hair,[sd*.086,.067,.231],[sd,bw,1],[0,sd*.16,sd*(L.browTilt??0)]);
      add(eye,sculpt('Eyelid'),mix(L.hair,0x331714,.46),[0,.002,.011],[sd,1,1]);
      add(eye,sculpt('Eyelid'),mix(L.skin,0x88392f,.27),[0,-.002,.009],[sd,-.92,.92]);
      add(eye,ball(.003,6,4),0xfff8d5,[-.008,-.005,.033],1,[0,0,0],{basic:true});
    }else add(f, caps(0.010 * bw, 0.05 * bw, 6), L.brows ?? L.hair, [sd * 0.088, .074, .225], [1, 1, 0.8], [0, 0, Math.PI / 2 + sd * (L.browTilt ?? 0)], { shadow: false });
    add(f, ball(0.5, 8, 6), L.skin, [sd * 0.239, -0.010, 0], [0.06, 0.1, 0.08]); // ears
    if(Q!==LIGHT) add(f,ball(.5,8,6),mix(L.skin,0x702617,.29),[sd*.252,-.009,.029],[.028,.059,.022]);
  }
  add(f,sculpt('Bridge'),L.skin,[0,0,.004]);
  if(Q!==LIGHT)for(const sd of [-1,1])add(f,ball(.5,7,5),mix(L.skin,0x692b1d,.5),[sd*.014,-.033,.265],[.013,.006,.008]);
  const mz = L.beard === 'full' ? 0.254 : L.beard === 'stubble' ? 0.248 : 0.244, mc = 0x5b2126;
  if(Q!==LIGHT && !L.beard && ['smile','flat','grin'].includes(L.mouth??'smile')){
    const smile=L.mouth==='flat'?.4:L.mouth==='grin'?1.22:.88;
    add(f,sculpt('Lip'),mix(L.skin,0x963f39,.55),[0,-.081,.246],[1,.82*smile,1]);
    add(f,sculpt('Lip'),mix(L.skin,0xc06658,.55),[0,-.093,.246],[.96,smile,1]);
    return add(f,sculpt('Lip'),0x59262a,[0,-.087,.255],[.97,.32*smile,.26]);
  }
  switch (L.mouth ?? 'smile') {
    case 'smile': return add(f, torus(0.034, 0.0065, Math.PI, 10), mc, [0, -0.06, mz], 1, [0, 0, Math.PI], { shadow: false });
    case 'grin': {
      add(f, box(0.068, 0.014, 0.012), 0xffffff, [0, -0.072, mz + 0.01], 1, [0, 0, 0], { shadow: false });
      return add(f, cyl(0.046, 0.046, 0.02, 12, false, Math.PI / 2, Math.PI), mc, [0, -0.065, mz], 1, [-Math.PI / 2, 0, 0], { shadow: false });
    }
    case 'o': return add(f, torus(0.017, 0.008, Math.PI * 2, 10), mc, [0, -0.08, mz], 1, [0, 0, 0], { shadow: false });
    case 'flat': return add(f, box(0.05, 0.008, 0.012), mc, [0, -0.08, mz], 1, [0, 0, 0], { shadow: false });
    default: return null;
  }
}

// ------------------------------------------------------------------ hair
function hairCap(f, c, cover = 0.52, tilt = -0.6, r = 0.266) {
  return add(f, dome(r, cover), c, [0, 0.012, -0.012], [1, 0.97, 0.97], [tilt, 0, 0], { double: true, tips: true });
}
// a lock of fringe: a flattened ball with its poles at the sides, so the strands run across it (no pinch at the front)
const lock = () => ball(0.5, 14, 8).rotateZ(Math.PI / 2);
const BIG_ON_TOP = new Set(['afro', 'quiff', 'topknot', 'mohawk', 'spiky']); // flattened under a hat
const sweep=sculpt('Wave');
sweep.computeVertexNormals();
function hair(f, L) {
  const c = L.hair, s0 = L.hairStyle ?? 'short';
  if (s0 === 'none') return;
  const covered = [].concat(L.hat ?? []).some(h => h.type !== 'headphones' && h.type !== 'headband'); // no fringe under a hat
  const s = covered && BIG_ON_TOP.has(s0) ? 'short' : s0;
  if(Q!==LIGHT&&!covered&&['curly','quiff','sidepart'].includes(s)){
    const tuft=sculpt('Bangs');
    for(let j=-5;j<=5;j++){
      const x=j*.034,side=j<0?-1:1;
      const part=s==='sidepart';
      add(f,tuft,mix(c,0xb17e55,.04+.082*Math.cos(j*8)**2),[x,.19-.04*Math.abs(j)/5+(part?.035:0),.188-.085*(j/5)**2],
        [part?side*.91:.64,.66+.16*Math.sin(j),.79],[.1,-x*2.4,part?-side*.51:.18*Math.sin(j*7)],{tex:'hair'});
    }
  }
  if (s === 'bald') { // a fringe of hair around the back
    for (const sd of [-1, 1]) add(f, ball(0.5, 8, 6), c, [sd * 0.205, 0.03, -0.1], [0.1, 0.13, 0.17]);
    add(f, ball(0.5, 10, 6), c, [0, 0, -0.2], [0.3, 0.13, 0.12]);
    return;
  }
  if(Q!==LIGHT && s==='curly' && !covered){
    hairCap(f,c,.55,-.57,.264);
    for(let i=0;i<18;i++){
      const a=1.01+i*.25;
      add(f,sculpt('Bangs'),mix(c,0xa77a55,.045+.028*Math.cos(i*3.1)),[.19*Math.sin(a),.166+.029*Math.sin(7*i),.183*Math.cos(a)],
        [.97,.83,.77],[.22,a,.55*Math.cos(a*2)],{tex:'hair'});
    }
    add(f,ball(.5,16,10),c,[0,.18,.026],[.438,.241,.44],[0,0,-.12],{tex:'curl'});
    const curl=sculpt('Coil');
    for(let ring=0;ring<3;ring++){
      const count=[22,16,9][ring],radius=[.223,.163,.075][ring];
      for(let i=0;i<count;i++){
        const a=2*Math.PI*(i+.42*ring)/count,k=.89+.12*Math.sin(7.4*i+ring);
        const front=Math.max(0,Math.cos(a));
        add(f,curl,mix(c,0xab7854,.02+.095*Math.pow(Math.cos(i*3.76),4)),
          [radius*Math.sin(a),.092+.073*ring+.047*front-.023*Math.sin(i*4.1),radius*Math.cos(a)],
          [k,k*.83,k],[.64+.34*front,a+.75*Math.sin(i*2.1),.6*Math.cos(a*3)],{tex:'curl'});
      }
    }
    return;
  }
  if (s === 'curly' && !covered) { // a cloud of little balls
    const pts = [];
    for (const [e, n, front] of [[0.15, 10, false], [0.8, 9, true], [1.2, 6, true]]) for (let i = 0; i < n; i++) {
      const a = (i + 0.5) / n * Math.PI * 2;
      if (!front && Math.cos(a) > 0.2) continue;
      pts.push([Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)]);
    }
    pts.push([0, 1, 0]);
    for (const [x, y, z] of pts) add(f, ball(0.085, 8, 6), c, [x * 0.25, y * 0.25 + 0.02, z * 0.24 - 0.01]);
    return;
  }
  if (s === 'afro') { // a big round halo of curls, the face left clear
    hairCap(f, c, 0.55, -0.55, 0.27);
    add(f, ball(0.33, 14, 10), c, [0, 0.13, -0.1], [1.06, 0.92, 0.9]);
    return;
  }
  if (s === 'buzz') { hairCap(f, c, 0.5, -0.55, 0.256); return; }
  if (s === 'mohawk') { // shaved sides, a crest from the forehead to the back
    hairCap(f, mix(L.skin, c, 0.5), 0.5, -0.55, 0.254);
    for (let i = 0; i < 5; i++) { const a = -0.55 + i * 0.42; add(f, ball(0.5, 8, 6), c, [0, Math.cos(a) * 0.27, Math.sin(a) * 0.27], [0.06, 0.16, 0.1], [a, 0, 0]); }
    return;
  }
  hairCap(f, c);
  if(Q!==LIGHT && !covered && ['short','sidepart','quiff','pixie'].includes(s)){
    const tall=s==='quiff';
    for(let n=0;n<8;n++){
      const k=n/7, span=.256+.119*Math.sin(k*Math.PI);
      add(f,sweep,n%2?c:mix(c,0xb37a45,.075),[-.055+.091*k,.095+(tall?.137:.106)*Math.sin(k*1.49),.197-.145*k],
        [span,tall?.243:.18,.206],[.35,-.09,-.02],{tex:'hair'});
    }
  }
  if (s === 'bun') add(f, ball(0.105, 10, 8), c, [0, 0.21, -0.15]);
  if (s === 'topknot') { add(f, ball(0.085, 10, 8), c, [0, 0.29, -0.05]); add(f, cyl(0.045, 0.05, 0.03, 8), shade(c, 0.6), [0, 0.225, -0.035]); }
  if (s === 'ponytail') {
    add(f, cyl(0.045, 0.045, 0.05, 8), L.tie ?? 0xe8577a, [0, 0.12, -0.255], 1, [1.1, 0, 0]);
    add(f, caps(0.065, 0.17, 8), c, [0, -0.02, -0.31], [1, 1, 0.9], [0.3, 0, 0]);
  }
  if (s === 'pigtails') for (const sd of [-1, 1]) { // two bunches tied above the ears
    add(f, cyl(0.035, 0.035, 0.04, 8), L.tie ?? 0xf7c948, [sd * 0.245, 0.06, -0.06], 1, [0, 0, sd * 1.2]);
    add(f, caps(0.06, 0.12, 8), c, [sd * 0.3, -0.04, -0.07], 1, [0, 0, sd * 0.45]);
  }
  if (s === 'braids') for (const sd of [-1, 1]) { // two plaits down the back
    for (let i = 0; i < 5; i++) add(f, ball(0.5, 8, 6), c, [sd * (0.16 + i * 0.008), -0.06 - i * 0.07, -0.14 - i * 0.012], [0.085, 0.09, 0.085]);
    add(f, ball(0.025, 6, 4), L.tie ?? 0xe8577a, [sd * 0.2, -0.4, -0.2]);
  }
  if (s === 'locs') { // locs hanging round the back and sides
    for (let i = 0; i < 13; i++) {
      const a = Math.PI * (0.38 + i / 12 * 1.24), x = Math.sin(a) * 0.235, z = Math.cos(a) * 0.235 - 0.02, len = 0.16 + (i % 3) * 0.04;
      add(f, caps(0.028, len, 6), c, [x, -0.02 - len / 2, z], 1, [Math.cos(a) * -0.18, 0, Math.sin(a) * 0.18]);
    }
  }
  if (s === 'bob' || s === 'long' || s === 'wavy') {
    const len = s === 'bob' ? 0.26 : 0.38;
    if(s==='wavy' && Q!==LIGHT){
      const lock=sculpt('Swell'),strand=sculpt('Tress');
      for(let i=0;i<34;i++){
        const a=-2.045+i*.124,k=1+.065*Math.cos(i*3.91),side=Math.sin(a);
        const pos=[0,.29*(1-k),0],rot=[0,Math.PI-a,.035*Math.sin(i*4)];
        const scale=[.94,k,.98+.045*Math.sin(i*1.9)];
        const tint=mix(c,0xc59062,.025+.135*Math.pow(Math.sin(i*2.15),4));
        add(f,lock,tint,pos,scale,rot,{tex:'hair'});
        if(i%3!==1)add(f,strand,mix(tint,0xe3b688,.23),pos,scale,rot,{tex:'hair'});
      }
    }else if (s === 'wavy') { // soft waves: the back falls in a few rounded layers
      for (let i = 0; i < 4; i++) add(f, ball(0.5, 12, 8), c, [(i % 2 ? 0.02 : -0.02), 0.06 - i * 0.12, -0.14 - i * 0.012], [0.5 - i * 0.03, 0.18, 0.28]);
      for (const sd of [-1, 1]) for (let i = 0; i < 3; i++) add(f, ball(0.5, 10, 8), c, [sd * (0.2 + (i % 2) * 0.012), 0.03 - i * 0.11, -0.07], [0.09, 0.14, 0.2]);
    } else {
      add(f, ball(0.5, 12, 8), c, [0, 0.02 - len * 0.45, -0.13], [0.52, len + 0.14, 0.3]);
      for (const sd of [-1, 1]) add(f, ball(0.5, 10, 8), c, [sd * 0.205, 0.04 - len * 0.38, -0.04], [0.13, len + 0.02, 0.27]);
    }
    if (!covered && s !== 'wavy') add(f, lock(), c, [-0.06, 0.155, 0.16], [0.3, 0.1, 0.16], [0.45, 0, 0.4]);
  }
  if (covered) return;
  if (s === 'short') add(f, lock(), c, [0.05, 0.16, 0.15], [0.32, 0.09, 0.15], [0.55, 0, -0.25]);
  if (s === 'quiff') add(f, lock(), c, [0, 0.215, 0.1], [0.36, 0.17, 0.27], [0.45, 0, 0]); // swept up and back
  if (s === 'sidepart') add(f, lock(), c, [-0.06, 0.17, 0.145], [0.36, 0.1, 0.19], [0.5, 0, 0.32]); // a side-swept fringe
  if (s === 'pixie') {
    add(f, lock(), c, [0.06, 0.135, 0.17], [0.3, 0.09, 0.13], [0.6, 0, -0.5]);
    for (const sd of [-1, 1]) add(f, ball(0.5, 8, 6), c, [sd * 0.215, -0.01, 0.05], [0.07, 0.14, 0.1]);
  }
  if (s === 'pigtails' || s === 'braids' || s === 'locs') add(f, lock(), c, [0, 0.17, 0.15], [0.34, 0.08, 0.14], [0.55, 0, 0]); // a short fringe
  if (s === 'spiky') for (const i of [-1, 0, 1]) add(f, new THREE.ConeGeometry(0.06, 0.15, 6), c, [i * 0.085, 0.17, 0.15], 1, [1.85, 0, -i * 0.35]);
}

// ------------------------------------------------------------------ hats and headwear
function hat(f, h) {
  const c = h.c;
  switch (h.type) {
    case 'beanie':
      add(f, dome(0.278, 0.5), c, [0, 0.1, -0.02], [1, 1.12, 1], [-0.28, 0, 0], { tex: 'knit' });
      add(f, cyl(0.282, 0.282, 0.085, 16), h.band ?? shade(c, 0.85), [0, 0.11, -0.02], [1, 1, 0.98], [-0.28, 0, 0], { tex: 'knit' });
      if (h.pom) add(f, ball(0.07, 8, 6), h.pom, [0, 0.41, -0.11]);
      break;
    case 'flatcap':
      add(f, dome(0.29, 0.5, 16, 6), c, [0, 0.12, -0.01], [1, 0.5, 1.06], [-0.1, 0, 0]);
      add(f, ball(0.5, 12, 6), shade(c, 0.9), [0, 0.135, 0.22], [0.36, 0.035, 0.2], [0.18, 0, 0]);
      add(f, ball(0.022, 6, 4), c, [0, 0.27, 0]);
      break;
    case 'sunhat':
      add(f, cyl(0.48, 0.48, 0.022, 20), c, [0, 0.16, 0], 1, [-0.1, 0, 0]);
      add(f, cyl(0.2, 0.25, 0.18, 16), c, [0, 0.255, -0.015], 1, [-0.1, 0, 0]);
      add(f, cyl(0.247, 0.252, 0.05, 16), h.band ?? 0xd9534f, [0, 0.2, -0.01], 1, [-0.1, 0, 0]);
      break;
    case 'cap': case 'capBack': {
      const back = h.type === 'capBack';
      add(f, dome(0.272, 0.5, 16, 7), c, [0, 0.07, -0.01], [1, 0.98, 1], [-0.22, 0, 0]);
      add(f, ball(0.5, 12, 6), h.brim ?? c, back ? [0, 0.1, -0.29] : [0, 0.14, 0.25], [0.34, 0.035, 0.28], [back ? -0.25 : 0.15, 0, 0]);
      add(f, ball(0.025, 6, 4), h.brim ?? c, [0, 0.335, -0.07]);
      break;
    }
    case 'chef':
      add(f, cyl(0.215, 0.235, 0.2, 16), 0xffffff, [0, 0.26, -0.01], 1, [-0.08, 0, 0]);
      for (const [x, z] of [[-0.09, 0.05], [0.09, 0.05], [0, -0.09], [0, 0.08]]) add(f, ball(0.12, 10, 8), 0xffffff, [x, 0.39, z - 0.02]);
      add(f, ball(0.14, 10, 8), 0xffffff, [0, 0.44, -0.02]);
      break;
    case 'guard': // peaked cap with a badge
      add(f, cyl(0.245, 0.245, 0.09, 16), c, [0, 0.17, -0.01]);
      add(f, cyl(0.31, 0.26, 0.075, 16), c, [0, 0.245, -0.02], 1, [-0.08, 0, 0]);
      add(f, ball(0.5, 12, 6), 0x15171c, [0, 0.14, 0.22], [0.34, 0.035, 0.2], [0.28, 0, 0], { rough: 0.3 });
      add(f, cyl(0.04, 0.04, 0.015, 6), h.badge ?? 0xf2c14e, [0, 0.19, 0.255], 1, [Math.PI / 2, 0, 0], { metal: 0.6, rough: 0.35 });
      break;
    case 'hairnet':
      add(f, dome(0.285, 0.6, 16, 9), 0xffffff, [0, 0.015, -0.015], [1, 0.98, 0.98], [-0.62, 0, 0], { opacity: 0.5, smooth: true, shadow: false });
      break;
    case 'bandana':
      hairCap(f, c, 0.5, -0.5, 0.275);
      add(f, ball(0.045, 8, 6), c, [0, 0.04, -0.275]);
      for (const sd of [-1, 1]) add(f, ball(0.5, 8, 6), c, [sd * 0.04, -0.04, -0.27], [0.06, 0.13, 0.04], [0, 0, sd * 0.4]);
      break;
    case 'headband':
      add(f, torus(0.218, 0.032, Math.PI * 2, 20), c, [0, 0.14, -0.005], [1, 0.94, 1], [Math.PI / 2, 0, 0]);
      break;
    case 'headphones':
      add(f, torus(0.285, 0.026, Math.PI, 18), c, [0, 0.03, -0.02]);
      for (const sd of [-1, 1]) {
        add(f, cyl(0.085, 0.085, 0.07, 12), c, [sd * 0.27, 0, -0.01], 1, [0, 0, Math.PI / 2]);
        add(f, cyl(0.06, 0.06, 0.02, 12), h.pad ?? 0x2a2c33, [sd * 0.31, 0, -0.01], 1, [0, 0, Math.PI / 2]);
      }
      break;
  }
}
function glasses(f, gl) {
  const r = gl.r ?? 0.05, c = gl.c ?? 0x2a2c33;
  for (const sd of [-1, 1]) {
    add(f, torus(r, 0.011, Math.PI * 2, 18), c, [sd * 0.09, 0.025, 0.24], 1, [0, 0, 0], { shadow: false });
    if (gl.shades) add(f, cyl(r, r, 0.006, 18), 0x15171c, [sd * 0.09, 0.025, 0.238], 1, [Math.PI / 2, 0, 0], { shadow: false, rough: 0.12 });
    add(f, box(0.012, 0.012, 0.2), c, [sd * (0.09 + r), 0.035, 0.14], 1, [0, 0, 0], { shadow: false });
  }
  add(f, box(Math.max(0.03, 0.18 - 2 * r), 0.012, 0.012), c, [0, 0.035, 0.245], 1, [0, 0, 0], { shadow: false });
}
function beard(f, L) {
  const b = L.beard, c = L.beardC ?? (b === 'stubble' ? mix(L.skin, L.hair, 0.45) : L.hair);
  if (b === 'full') {
    add(f, ball(0.5, 12, 8), c, [0, -0.12, 0.085], [0.44, 0.34, 0.34]);
    add(f, ball(0.5, 10, 6), c, [0, -0.05, 0.215], [0.18, 0.065, 0.075]);
  } else if (b === 'stubble') {
    return; // stubble follows the jaw through vertex shading
  } else if (b === 'mustache' || b === 'walrus') {
    const k = b === 'walrus' ? 1.35 : 1;
    for (const sd of [-1, 1]) add(f, ball(0.5, 8, 6), c, [sd * 0.045 * k, -0.052, 0.226], [0.11 * k, 0.05 * k, 0.06], [0, 0, sd * 0.3]);
  }
}

// ------------------------------------------------------------------ clothes and things on the body
function shell(P, c, y0, y1, p0 = -Math.PI, pl = Math.PI * 2, grow = 0.006, o = {}) {
  const prof = P.L.buff ? BUFF : SHIRT;
  return add(P.torso, lathe(slice(prof, y0, y1, grow), Math.max(2, Math.round(pl / (Math.PI * 2) * 16)), p0, pl), c, [0, 0, 0], [P.W, 1, 0.8 * P.D], [0, 0, 0], { double: true, ...o });
}
// a point on the front of the shirt: x across, height y
function onFront(P, x, y, out = 0.006) {
  const rx = P.R(y) * P.W, rz = P.R(y) * 0.8 * P.D;
  return [x, y, rz * Math.sqrt(Math.max(0, 1 - (x * x) / (rx * rx))) + out];
}
// ------------------------------------------------------------------ patterned fabric
const patMats = new Map();
const hexCss = (h) => '#' + new THREE.Color(h).getHexString();
const PATTERN_REPEAT = { stripes: [1, 4], checks: [7, 4.5], dots: [9, 5.5], zigzag: [8, 5], camo: [2.5, 1.6] };
function patternMat(base, kind, ink) {
  const key = `${base}|${kind}|${ink}`;
  if (patMats.has(key)) return detailed(patMats.get(key));
  const n = 128, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'), B = hexCss(base), I = hexCss(ink);
  g.fillStyle = B; g.fillRect(0, 0, n, n); g.fillStyle = I; g.strokeStyle = I;
  const dot = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
  if (kind === 'stripes') { g.fillRect(0, 10, n, 22); g.fillRect(0, 74, n, 22); }
  else if (kind === 'checks') { // a soft plaid: wide bands crossing, darker where they meet, a thin line between
    g.globalAlpha = 0.5; g.fillRect(0, 0, n, 44); g.fillRect(0, 0, 44, n); g.globalAlpha = 0.35; g.fillRect(0, 84, n, 6); g.fillRect(84, 0, 6, n); g.globalAlpha = 1;
  } else if (kind === 'dots') { dot(32, 32, 13); dot(96, 96, 13); } // staggered polka dots once tiled
  else if (kind === 'zigzag') {
    g.lineWidth = 12; g.lineJoin = 'miter';
    for (const y0 of [28, 92]) { g.beginPath(); g.moveTo(-16, y0 + 16); for (let x = 0; x <= n + 32; x += 32) g.lineTo(x, y0 + ((x / 32) % 2 ? 16 : -16)); g.stroke(); }
  } else if (kind === 'camo') { // blobs in the ink and a mix of both colours, tiling at the edges
    const r = rng(7), mid = hexCss(mix(base, ink, 0.5));
    for (let i = 0; i < 26; i++) {
      g.fillStyle = i % 2 ? I : mid; const x = r() * n, y = r() * n, rx = 10 + r() * 16, ry = 7 + r() * 11, a = r() * 3;
      for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) { g.beginPath(); g.ellipse(x + ox, y + oy, rx, ry, a, 0, Math.PI * 2); g.fill(); }
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.anisotropy = 4;
  map.repeat.set(...(PATTERN_REPEAT[kind] || [4, 4]));
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, map, roughness: 0.82 });
  const cloth = surface('cloth'); if (cloth?.bump) { m.bumpMap = cloth.bump; m.bumpScale = cloth.scale; }
  patMats.set(key, m);
  return detailed(m);
}
// texture v by height (y0..y1) instead of along the outline, so the pattern is not squeezed on the shoulders
function heightUV(geo, y0, y1) {
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, (pos.getY(i) - y0) / (y1 - y0));
  uv.needsUpdate = true;
}

// ------------------------------------------------------------------ shirt prints (words, pictures, doodles)
// One material per different print, shared by everyone wearing it and freed when the last one is removed
// (releasePrint, from disposeCharacter / disposeOwned).
const printMats = new Map();
function printMat(pr) {
  const key = JSON.stringify(pr);
  let m = printMats.get(key);
  if (m) return m;
  const c = document.createElement('canvas'); c.width = c.height = 256;
  drawPrint(c.getContext('2d'), 256, pr);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  m = new THREE.MeshStandardMaterial({ map, transparent: true, alphaTest: 0.04, depthWrite: false, roughness: 0.72, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  m.userData.print = { key, refs: 0 };
  printMats.set(key, m);
  return m;
}
// one print material that is never freed, so the drawing program for shirt prints stays ready (warmup.js)
export function printKeeper() { const m = printMat({ text: '', icon: 'star', ink: 0, doodle: '', pens: [1, 2, 7] }); m.userData.print.refs++; return m; }
export function releasePrint(mesh) {
  const pr = mesh.material?.userData?.print;
  if (!pr || --pr.refs > 0) return;
  printMats.delete(pr.key); mesh.material.map.dispose(); mesh.material.dispose();
}
// the print sits on the chest (or between the shoulder blades), following the curve of the shirt
function printPatch(P, m, back) {
  const prof = P.L.buff ? BUFF : SHIRT, y0 = 0.19, y1 = 0.48, n = 10, pts = [], w = 1.2;
  for (let i = 0; i <= n; i++) { const y = y0 + (y1 - y0) * i / n; pts.push(new THREE.Vector2(radiusAt(prof, y) + 0.007, y)); }
  add(P.torso, new THREE.LatheGeometry(pts, 14, (back ? Math.PI : 0) - w / 2, w), m, [0, 0, 0], [P.W, 1, 0.8 * P.D], [0, 0, 0], { shadow: false });
}
function wearPrint(P, L) {
  if (!L.print || typeof document === 'undefined') return;
  const m = printMat(L.print);
  if (!L.apron && !L.jacket) printPatch(P, m, false);
  if (L.printBack) printPatch(P, m, true);
}

function dress(P, L) {
  const t = P.torso;
  wearPrint(P, L);
  if (L.jacket) shell(P, L.shirt, 0.08, 0.56, -0.28, 0.56, 0.004); // the shirt showing under an open jacket
  for (const x of L.extras ?? []) switch (x) {
    case 'buttons': for (const y of [0.16, 0.26, 0.36, 0.45]) add(t, ball(0.018, 6, 4), 0xf7ecd2, onFront(P, 0, y, 0.004)); break;
    case 'pearls': layer='jewelry';for (let i = -5; i <= 5; i++) { const a = i / 5 * 1.15, x = Math.sin(a) * 0.13, y = 0.535 - Math.cos(a) * 0.075; add(t, ball(0.016, 6, 4), 0xfdfbf5, onFront(P, x, y, 0.026), 1, [0, 0, 0], { rough: 0.3 }); } layer='shirt';break;
    case 'hoodie':
      add(t, torus(0.129, 0.027, Math.PI * 2, 14), L.shirt, [0, 0.565, -0.02], [P.W, 0.8, 1], [Math.PI / 2, 0, 0]);
      add(t, ball(0.5, 10, 8), L.shirt, [0, 0.57, -0.16], [0.32, 0.17, 0.2]);
      add(t, box(0.3 * P.W, 0.13, 0.03), shade(L.shirt, 0.88), onFront(P, 0, 0.17, 0.0));
      for (const sd of [-1, 1]) add(t, cyl(0.008, 0.008, 0.15, 5), 0xf4f1ea, onFront(P, sd * 0.05, 0.48, 0.02));
      break;
    case 'blazer':
      shell(P, 0xf6f3ee, 0.22, 0.56, -0.3, 0.6, 0.003);
      for (const sd of [-1, 1]) add(t, box(0.065, 0.3, 0.02), shade(L.shirt, 0.82), onFront(P, sd * 0.07, 0.39, 0.006), 1, [-0.3, 0, -sd * 0.42]);
      for (const y of [0.13, 0.21]) add(t, ball(0.016, 6, 4), 0x1d1d1d, onFront(P, 0, y, 0.004));
      break;
    case 'pendant': {
      layer='jewelry';
      const pts=[];
      for(let i=-12;i<=12;i++){
        const k=i/12,y=.423+.157*Math.abs(k)**1.38;
        pts.push(new THREE.Vector3(...onFront(P,.087*k,y,.024)));
      }
      const metal={metal:.64,rough:.21};
      add(t,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),28,.005,6,false),0xffcf78,[0,0,0],1,[0,0,0],metal);
      add(t,torus(.023,.005,Math.PI*2,18),0xffce6e,onFront(P,0,.405,.03),1,[0,0,0],metal);
      add(t,ball(.015,10,8),0x36ada6,onFront(P,0,.405,.031),[1,1,.6],[0,0,0],metal);
      layer='shirt';break;
    }
    case 'tie': add(t, box(0.045, 0.22, 0.015), 0xc0392b, onFront(P, 0, 0.38, 0.012), 1, [-0.2, 0, 0]); add(t, box(0.05, 0.04, 0.02), 0xa33022, onFront(P, 0, 0.5, 0.012)); break;
    case 'flannel':
      for (const y of [0.15, 0.3, 0.45]) shell(P, shade(L.shirt, 0.72), y - 0.018, y + 0.018);
      for (const a of [-1.2, -0.55, 0.1, 0.75, 1.4, 2.4, 3.0]) shell(P, shade(L.shirt, 0.72), 0.03, 0.55, a, 0.08, 0.004);
      break;
    case 'tote': {
      const c = 0xf2e6cc;
      add(t, box(0.035, 0.62, 0.012), shade(c, 0.85), onFront(P, 0, 0.3, 0.012), 1, [0, 0, 0.82]);
      add(t, box(0.07, 0.26, 0.28), c, [P.R(0.08) * P.W + 0.03, 0.06, -0.12]);
      break;
    }
    case 'flowers': {
      const r = rng(11);
      for (let i = 0; i < 16; i++) {
        const y = 0.1 + r() * 0.4, a = (r() - 0.5) * 3.4, rr = P.R(y) + 0.006, pos = [Math.sin(a) * rr * P.W, y, Math.cos(a) * rr * 0.8 * P.D];
        add(t, cyl(0.035, 0.035, 0.012, 5), [0xffd166, 0xff6fa8, 0xffffff][i % 3], pos, 1, [Math.PI / 2, a, 0], { order: 'YXZ', shadow: false });
      }
      break;
    }
    case 'camera': {
      const [x, y, z] = onFront(P, 0, 0.3, 0);
      add(t, box(0.15, 0.09, 0.07), 0x2a2d35, [x, y, z + 0.035], 1, [0, 0, 0], { rough: 0.4 });
      add(t, cyl(0.035, 0.04, 0.05, 12), 0x15161b, [x, y, z + 0.09], 1, [Math.PI / 2, 0, 0]);
      add(t, cyl(0.022, 0.022, 0.01, 10), 0x6fa8dc, [x, y, z + 0.117], 1, [Math.PI / 2, 0, 0], { rough: 0.1 });
      for (const sd of [-1, 1]) add(t, box(0.02, 0.26, 0.012), 0x2a2d35, onFront(P, sd * 0.09, 0.44, 0.006), 1, [-0.35, 0, sd * 0.3]);
      break;
    }
    case 'baby': { // a baby in a carrier on the chest
      const c = 0x5c6470, z = P.fz(0.3);
      add(t, ball(0.5, 12, 8), c, [0, 0.3, z + 0.07], [0.34, 0.36, 0.2]);
      for (const sd of [-1, 1]) add(t, box(0.05, 0.3, 0.02), c, onFront(P, sd * 0.11 * P.W, 0.46, 0.005), 1, [-0.45, 0, -sd * 0.15]);
      const b = group(t, [0, 0.5, z + 0.1]);
      add(b, ball(0.12, 12, 9), L.baby ?? 0xf6d3b5);
      for (const sd of [-1, 1]) {
        add(b, ball(0.5, 8, 6), 0x1d1b24, [sd * 0.04, 0, 0.105], [0.025, 0.032, 0.02], [0, 0, 0], { smooth: true });
        add(b, ball(0.5, 8, 6), 0xf29a8e, [sd * 0.065, -0.03, 0.09], [0.03, 0.018, 0.015]);
        add(t, ball(0.04, 8, 6), L.baby ?? 0xf6d3b5, [sd * 0.12, 0.4, z + 0.15]);
      }
      add(b, dome(0.128, 0.45, 12, 6), L.babyHat ?? 0xf7c948, [0, 0.01, -0.01], 1, [-0.4, 0, 0], { double: true });
      add(b, ball(0.035, 6, 4), L.babyHat ?? 0xf7c948, [0, 0.12, -0.05]);
      break;
    }
    case 'stripes': for (const y of [0.2, 0.32]) shell(P, L.stripe ?? 0xffffff, y - 0.025, y + 0.025); break;
  }
  // a cross-body bag (older looks)
  if (L.bag) {
    add(t, box(0.03, 0.62, 0.012), L.bag, onFront(P, 0, 0.3, 0.012), 1, [0, 0, 0.82]);
    add(t, box(0.07, 0.17, 0.2), L.bag, [P.R(0.08) * P.W + 0.03, 0.04, -0.06]);
  }
  // uniforms
  if (L.apron) {
    const am = L.apron, sc = [P.W, 1, 0.8 * P.D];
    add(t, cyl(0.305, L.skirt ? 0.35 : 0.31, 0.34, 16, true, -1.05, 2.1), am, [0, 0.12, 0], sc, [0, 0, 0], { double: true }); // flares over a skirt
    add(t, cyl(0.245, 0.296, 0.19, 16, true, -0.6, 1.2), am, [0, 0.38, 0], sc, [0, 0, 0], { double: true });
    for (const sd of [-1, 1]) add(t, box(0.025, 0.16, 0.012), am, onFront(P, sd * 0.08 * P.W, 0.52, 0.006), 1, [-0.5, 0, sd * 0.2]);
    add(t, box(0.2 * P.W, 0.075, 0.015), shade(am, 0.82), [0, 0.06, 0.305 * 0.8 * P.D + 0.006]);
  }
  if (L.badge != null) {
    const gold = L.role === 'guard';
    const bib = 0.296 - (0.41 - 0.285) / 0.19 * 0.051; // apron bib radius at the badge
    const [x, y, z] = L.apron ? [0.075 * P.W, 0.41, bib * 0.8 * P.D + 0.008] : onFront(P, 0.11 * P.W, 0.38, 0.006);
    if (gold) add(t, cyl(0.035, 0.035, 0.012, 5), L.badge, [x, y, z], 1, [Math.PI / 2, 0, 0], { metal: 0.6, rough: 0.35 });
    else add(t, box(0.08, 0.045, 0.012), L.badge, [x, y, z], 1, [0, 0, 0], { shadow: false });
  }
  if (L.role === 'guard') {
    add(P.torso, cyl(0.3, 0.3, 0.05, 16), 0x15161a, [0, 0.05, 0], [P.W, 1, 0.8 * P.D]);
    add(P.torso, box(0.07, 0.05, 0.02), 0xf2c14e, [0, 0.05, 0.3 * 0.8 * P.D + 0.008], 1, [0, 0, 0], { metal: 0.6, rough: 0.35 });
    for (const sd of [-1, 1]) add(P[sd < 0 ? 'armL' : 'armR'], box(0.12, 0.025, 0.1), 0x15161a, [0, (L.arm ?? 0.068) * 1.2, 0]);
  }
}

// ------------------------------------------------------------------ things held in the left hand
const ARM_HOLD = { phone: [-0.95, -1.0, 0.12], coffee: [-0.5, -1.15, 0.1], cane: [-0.2, -0.15, 0.22], shaker: [-0.4, -1.4, 0.2], icecream: [-0.6, -0.95, 0.15], plant: [-0.55, -1.0, 0.1], balloon: [-0.1, -0.25, 0.35] };
function handProp(P, L) {
  const h = P.handL, kind = L.hand, hold = ARM_HOLD[kind];
  if (hold) { P.holdL = hold; P.armL.rotation.set(hold[0], 0, -hold[2]); P.elbowL.rotation.set(hold[1], 0, 0); }
  // the prop is built level with the ground for this arm pose
  P.g.updateMatrixWorld(true);
  const q = new THREE.Quaternion(); h.getWorldQuaternion(q);
  const g = group(h); g.quaternion.copy(q.invert());
  switch (kind) {
    case 'phone': { const s = group(g, [0, 0.03, 0.04]); s.rotation.x = 1.15; add(s, box(0.07, 0.13, 0.014), 0x22242b); add(s, box(0.058, 0.108, 0.004), 0x8fd8ff, [0, 0, -0.008], 1, [0, 0, 0], { emissive: 0x2a6f8f }); break; }
    case 'coffee':
      add(g, cyl(0.046, 0.036, 0.13, 12), 0xf4efe6, [0, 0.02, 0.07]);
      add(g, cyl(0.047, 0.042, 0.05, 12), 0xa8693a, [0, 0.02, 0.07]);
      add(g, cyl(0.049, 0.049, 0.022, 12), 0x3a2a22, [0, 0.095, 0.07]);
      break;
    case 'shaker':
      add(g, cyl(0.052, 0.046, 0.19, 12), 0x2a2c33, [0, 0.03, 0.07]);
      add(g, cyl(0.055, 0.055, 0.045, 12), 0x9a5ae0, [0, 0.145, 0.07]);
      add(g, cyl(0.053, 0.05, 0.035, 12), 0xffffff, [0, 0.02, 0.07]);
      break;
    case 'bottle':
      add(g, cyl(0.038, 0.038, 0.17, 10), 0x5ec8f2, [0, 0.02, 0.06], 1, [0, 0, 0], { rough: 0.3 });
      add(g, cyl(0.022, 0.022, 0.04, 8), 0xffffff, [0, 0.125, 0.06]);
      break;
    case 'icecream':
      add(g, cyl(0.05, 0.004, 0.14, 8), 0xd9a35b, [0, 0.02, 0.06]);
      add(g, ball(0.058, 10, 8), 0xf7a1c4, [0, 0.1, 0.06]);
      add(g, ball(0.05, 10, 8), 0x9be3c3, [0, 0.16, 0.06]);
      break;
    case 'plant':
      add(g, cyl(0.08, 0.06, 0.1, 10), 0xc9693d, [0, 0.07, 0.07]);
      add(g, cyl(0.088, 0.088, 0.025, 10), 0xb85c33, [0, 0.12, 0.07]);
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; add(g, ball(0.5, 8, 6), i % 2 ? 0x4caf50 : 0x3a8f43, [Math.sin(a) * 0.05, 0.22 + (i % 3) * 0.02, 0.07 + Math.cos(a) * 0.05], [0.07, 0.16, 0.035], [0.5, a, 0], { order: 'YXZ' }); }
      break;
    case 'bag': // paper shopping bag with a baguette and greens
      add(g, box(0.12, 0.24, 0.2), 0xcda46c, [0, -0.16, 0]);
      add(g, box(0.125, 0.03, 0.205), 0xb88f58, [0, -0.04, 0]);
      add(g, caps(0.035, 0.3, 8), 0xd9a35b, [0, 0.02, 0.05], 1, [0.35, 0, 0]);
      add(g, new THREE.ConeGeometry(0.04, 0.12, 6), 0x5cb85c, [0, 0, -0.05], 1, [-0.3, 0, 0]);
      break;
    case 'cane': {
      const p = new THREE.Vector3(); h.getWorldPosition(p); P.body.worldToLocal(p);
      const len = p.y;
      add(g, cyl(0.017, 0.017, len, 8), 0x6b4226, [0, -len / 2, 0.04]);
      add(g, caps(0.022, 0.08, 6), 0x6b4226, [0, 0, 0.07], 1, [Math.PI / 2, 0, 0]);
      add(g, cyl(0.022, 0.022, 0.02, 8), 0x2a2c33, [0, -len + 0.01, 0.04]);
      break;
    }
    case 'balloon': { // tied to the hand, floating above the shoulder
      const p = new THREE.Vector3(); h.getWorldPosition(p); P.body.worldToLocal(p);
      const top = new THREE.Vector3(p.x - 0.2, p.y + 1.55, p.z - 0.05), dir = top.clone().sub(p), len = dir.length();
      const s = group(P.body, [p.x, p.y, p.z]); s.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      add(s, cyl(0.005, 0.005, len, 4), 0xf4f4f2, [0, len / 2, 0], 1, [0, 0, 0], { shadow: false });
      add(P.body, ball(0.2, 14, 11), L.balloon ?? 0x4aa8ff, [top.x, top.y + 0.22, top.z], [1, 1.15, 1], [0, 0, 0], { rough: 0.35 });
      add(P.body, new THREE.ConeGeometry(0.03, 0.05, 6), L.balloon ?? 0x4aa8ff, [top.x, top.y - 0.005, top.z]);
      break;
    }
  }
}

// ------------------------------------------------------------------ one skinned mesh per material
// Every piece is fixed to its joint (weight 1), so the whole person is a handful of skinned meshes (one per material,
// split by whether it casts a shadow) moved by one skeleton made of the joints: a few draws per person instead of one
// per joint and material. The joints stay ordinary objects that animateCharacter turns.
// Keep print and accessory materials intact. Batch opaque tints with the same surface response.
const tinted = new Map();
function bakeTint(m,geo,n){
  if(!m.isMeshStandardMaterial || m.isMeshPhysicalMaterial || m.transparent || m.map || m.userData.print || m.emissive.getHex() || m.alphaMap || m.normalMap || m.roughnessMap || m.metalnessMap)return m;
  const key=[m.map?.uuid,m.bumpMap?.uuid,m.bumpScale,m.roughness,m.metalness,m.side,m.flatShading].join('/');
  let material=tinted.get(key);
  if(!material){material=m.clone();material.color.set(0xffffff);material.vertexColors=true;tinted.set(key,material)}
  const c=new Uint8Array(n*3),color=m.color;
  for(let i=0;i<n;i++){c[i*3]=Math.round(color.r*255);c[i*3+1]=Math.round(color.g*255);c[i*3+2]=Math.round(color.b*255)}
  geo.setAttribute('color',new THREE.Uint8BufferAttribute(c,3,true));return material;
}
function mergeJoints(g) {
  g.updateMatrixWorld(true);
  const joints = []; g.traverse(o => { if (o.userData.joint) joints.push(o); });
  const index = new Map(joints.map((j, i) => [j, i]));
  const P = g.userData.parts, noShadow = new Set([P.head, P.elbowL, P.elbowR]);
  const inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), buckets = new Map(), pieces = [];
  g.traverse(o => { if (o.isMesh) pieces.push(o); });
  for (const m of pieces) {
    let j = m.parent; while (j && !j.userData.joint) j = j.parent;
    if (!j) continue;
    let geo = m.geometry.clone();
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
    // keep the shared vertices (indexed): far less memory than splitting every triangle apart
    if (!geo.index) geo.setIndex([...Array(geo.attributes.position.count).keys()]);
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    const surfaceMat=bakeTint(m.material,geo,geo.attributes.position.count);
    if(m.userData.complexion && geo.attributes.color){
      const look=m.userData.complexion,v=geo.attributes.position,c=geo.attributes.color;
      const beard=new THREE.Color(look.beardC??look.hair),tone=new THREE.Color();
      for(let i=0;i<v.count;i++){
        const x=Math.abs(v.getX(i)),y=v.getY(i),z=v.getZ(i);
        const warm=Math.exp(-(((x-.13)/.07)**2+((y+.04)/.048)**2))*Math.max(0,z*4);
        tone.copy(m.material.color);
        if(z>.12)tone.multiplyScalar(1-.19*Math.exp(-(((x-.084)/.061)**2+((y-.029)/.033)**2))-.08*Math.exp(-((y+.162)**2)/.001));
        tone.r=Math.min(1,tone.r*(1+.105*warm));tone.g*=1-.245*warm;tone.b*=1-.18*warm;
        if(look.beard==='stubble'&&z>-.04){
          const density=THREE.MathUtils.smoothstep(-y+.36*x,.086,.16);
          tone.lerp(beard,density*(.31+.09*Math.sin(i*121.4)));
        }
        c.setXYZ(i,tone.r,tone.g,tone.b);
      }
    }
    const local=new THREE.Matrix4().multiplyMatrices(inv,m.matrixWorld);
    if(local.determinant()<0){
      const idx=geo.index.array;
      for(let k=0;k<idx.length;k+=3){const tmp=idx[k+1];idx[k+1]=idx[k+2];idx[k+2]=tmp;}
    }
    geo.applyMatrix4(local);
    // one joint per vertex, full weight: bytes are enough (4 + 4 bytes a vertex instead of 8 + 16)
    const n = geo.attributes.position.count, si = new Uint8Array(n * 4), sw = new Uint8Array(n * 4), ji = index.get(j);
    for (let i = 0; i < n; i++) { si[i * 4] = ji; sw[i * 4] = 255; }
    geo.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(si, 4)); geo.setAttribute('skinWeight', new THREE.Uint8BufferAttribute(sw, 4, true));
    const shadow = Q!==LIGHT && m.castShadow && !noShadow.has(j);
    const layerName=m.userData.layer||'body',key = layerName+surfaceMat.uuid + (shadow ? 's' : '');
    if (!buckets.has(key)) buckets.set(key, { layerName, mat: surfaceMat, shadow, geos: [] });
    buckets.get(key).geos.push(geo);
    m.geometry.dispose(); m.removeFromParent();
  }
  const skeleton = new THREE.Skeleton(joints); // bind pose: the joints as they are now
  g.userData.skeleton = skeleton;
  for (const b of buckets.values()) {
    const merged = mergeGeometries(b.geos, false); b.geos.forEach(x => x.dispose());
    const mesh = new THREE.SkinnedMesh(merged, b.mat);
    mesh.name='Doll / '+b.layerName;
    mesh.userData.layer=b.layerName;
    mesh.castShadow = b.shadow; mesh.receiveShadow = true; mesh.userData.charGeo = true;
    if (b.mat.userData.print) b.mat.userData.print.refs++;
    g.add(mesh); mesh.bind(skeleton, new THREE.Matrix4());
  }
  P.mouth = null;
  // drop the groups that only held pieces
  const empty = []; g.traverse(o => { if (o.isGroup && !o.userData.joint && !o.children.length && o !== P.hold && o !== P.side && o !== P.handL && o !== P.handR) empty.push(o); });
  for (const o of empty) o.removeFromParent();
}

// ------------------------------------------------------------------ animation
// pose: 'walk' | 'carry' | 'truck' | 'work' | 'cart' | 'basket' | 'wave' | 'point' | 'thumbs' | 'shrug' | 'clap' | 'nod' | 'clean' | 'mop'
//       jobs (workPose): 'scan' | 'pay' | 'till' | 'stock' | 'take' | 'chop' | 'slice' | 'clean' | 'guard'
// userData.rag = { k, t } (set by the game while someone is knocked down) makes the limbs go floppy.
// A bouncy waddle: short quick steps, the body rolls side to side and squashes a little on every step,
// the arms follow a beat late (a soft spring), the head wobbles.
const RIGHT_ONLY = new Set(['wave', 'point', 'thumbs', 'nod', 'basket', 'walk']);
// two-bone leg: thigh LEG_A, shin to the sole LEG_B (model units). Returns [hip, knee] rotations that put the sole at
// (z forward, y up) from the hip joint, knee bending forwards.
const LEG_A = 0.345, LEG_B = 0.38;
function legIK(z, y, LEG_A, LEG_B) {
  const d = Math.max(0.05, Math.min(Math.hypot(z, y), (LEG_A + LEG_B) * 0.999));
  const al = Math.atan2(z, -y);
  const g = Math.acos(Math.max(-1, Math.min(1, (LEG_A * LEG_A + d * d - LEG_B * LEG_B) / (2 * LEG_A * d))));
  const k = Math.acos(Math.max(-1, Math.min(1, (LEG_A * LEG_A + LEG_B * LEG_B - d * d) / (2 * LEG_A * LEG_B))));
  return [-(al + g), Math.PI - k];
}
// Arm targets ([shoulder forward, elbow bend, shoulder out] left and right) and body bend for the jobs people do.
// t is a clock in seconds; seed staggers people doing the same job so they don't move in step.
const smooth = x => x * x * (3 - 2 * x);
function workPose(pose, t, seed) {
  const TAU = Math.PI * 2;
  switch (pose) {
    case 'scan': { // pick an item off the belt on the right, pass it over the scanner, drop it to the left
      const c = ((t + seed) / 0.85) % 1, a = Math.cos(c * TAU), dip = Math.max(0, Math.sin(c * TAU));
      return { l: [-0.95, -1.15 + Math.max(0, Math.sin(t * 9)) * 0.08, 0.12], r: [-1.05 - dip * 0.18, -0.75 + dip * 0.2, 0.1 + 0.45 * a],
        lean: 0.12, twist: -0.12 * a, headX: 0.32, headY: -0.3 * a };
    }
    case 'pay': { // hands the receipt over the counter
      const c = Math.min(1, ((t + seed) % 2.2) / 0.6);
      return { l: [-0.95, -1.15, 0.12], r: [-0.9 - 0.55 * smooth(c), -0.9 + 0.7 * smooth(c), 0.05], lean: 0.08, headX: 0.05 };
    }
    case 'till': { // waiting at the counter: hands resting on it, now and then a tap on the screen
      const tap = Math.max(0, Math.sin((t + seed) * 1.3)) ** 8;
      return { l: [-0.85, -1.05, 0.12], r: [-0.85 - tap * 0.35, -1.05 + tap * 0.3, 0.1], lean: 0.06 };
    }
    case 'stock': { // the box on the floor beside them (actors.js), the right hand putting items on the shelf, high and low
      const n = Math.floor((t + seed) / 0.7), c = ((t + seed) / 0.7) % 1;
      const lvl = Math.floor(Math.abs(Math.sin(n * 12.9898 + seed * 78.233)) * 43758.5453) % 3; // 0 low, 1 middle, 2 top shelf
      const out = c < 0.45 ? smooth(c / 0.45) : c < 0.6 ? 1 : 1 - smooth((c - 0.6) / 0.4);
      const reachF = [-0.95, -1.45, -2.35][lvl], reachE = [-0.15, -0.2, -0.1][lvl];
      return { l: [-0.3 - 0.25 * out, -0.55, 0.1], r: [-0.7 + (reachF + 0.7) * out, -1.0 + (reachE + 1.0) * out, 0.06 - 0.12 * (1 - out)],
        lean: [0.42, 0.14, -0.06][lvl] * (0.4 + 0.6 * out), crouch: lvl === 0 ? 0.055 * out : 0, headX: [0.45, 0.12, -0.35][lvl] * out };
    }
    case 'take': { // bending into a fridge (or clearing out-of-date stock): both hands reach in and come back
      const c = ((t + seed) / 1.1) % 1, out = Math.sin(c * Math.PI);
      return { l: [-1.0 - 0.35 * out, -0.6 + 0.4 * out, 0.06], r: [-1.0 - 0.35 * out, -0.6 + 0.4 * out, 0.06], lean: 0.22 + 0.16 * out, crouch: 0.012 * out, headX: 0.35 };
    }
    case 'chop': { // butcher: the left hand holds the meat, the right brings the cleaver down
      const c = ((t + seed) / 0.6) % 1, hit = c < 0.18 ? smooth(c / 0.18) : 1 - smooth((c - 0.18) / 0.82);
      return { l: [-0.8, -1.1, -0.1], r: [-1.35 + 0.55 * hit, -1.25 + 0.75 * hit, 0.12], lean: 0.2, headX: 0.45, headY: 0.05 };
    }
    case 'slice': { // deli: steady saw strokes through the cheese or ham
      const s = Math.sin((t + seed) * TAU * 1.5);
      return { l: [-0.8, -1.1, -0.1], r: [-0.95 - 0.22 * s, -1.0 + 0.32 * s, 0.14], lean: 0.18, headX: 0.42, twist: 0.04 * s };
    }
    case 'clean': { // mopping: both hands on the handle, the body turns and the mop swings side to side
      const s = Math.sin((t + seed) * TAU * 0.9);
      return { l: [-0.72, -0.6, -0.08 + 0.12 * s], r: [-0.55, -0.45, 0.05 - 0.12 * s], lean: 0.16, twist: 0.28 * s, headX: 0.3, headY: 0.15 * s, mop: s };
    }
    case 'guard': { // standing guard: hands behind the back, looking around the shop
      return { l: [0.45, -0.55, 0.1], r: [0.45, -0.55, 0.1], lean: -0.03, headY: Math.sin((t + seed) * 0.4) * 0.45 };
    }
  }
  return null;
}
export function animateCharacter(ch, dt, moving, pose, speed = 1) {
  const P = ch.userData.parts; if (!P) return;
  const u = ch.userData;
  // the walk follows the real ground speed (userData.vel, m/s, set by the game): the steps match the distance
  // covered (no sliding feet), slow walkers take smaller steps, and starting/stopping blends in and out
  const kk = dt > 0 ? 1 - Math.exp(-dt * 8) : 1;
  const v = moving ? (u.vel ?? 1.6 * speed) : 0;
  u.walkW ??= moving ? 1 : 0; u.rate ??= 1.6;
  const weight = moving ? Math.min(1,Math.max(.24,v/1.05)) : 0;
  u.walkW += (weight-u.walkW)*kk;
  const amp = Math.min(1, 0.4 + v * 0.45); // slow walkers swing their arms less
  u.rate += ((moving ? Math.max(4.5, Math.min(16, v * 6.8)) : u.walkW > 0.08 ? u.rate : 1.6) - u.rate) * kk;
  u.phase += dt * u.rate;
  const W = u.walkW, ph = u.phase;

  // ---- jobs: each pose has its own rhythm on a clock of its own (u.wt, seconds), plus how much the body bends
  u.wt = (u.wt || 0) + dt;
  const job = workPose(pose, u.wt, u.seedT ??= Math.random() * 10);
  u.crouch = (u.crouch || 0) + ((job ? job.crouch || 0 : 0) - (u.crouch || 0)) * kk;

  // ---- legs with planted feet. A foot that carries the weight stays put on the floor (it slides back under the
  // body exactly as fast as the body moves), then lifts and swings forward in an arc. The knees bend to reach the
  // floor (two-bone IK), so the hips dip as the stride opens. Short quick steps when walking; runners take longer
  // strides and spend part of each step with both feet in the air.
  const ms = u.unit ?? BASE * (P.root.scale.x || 1); // model units -> metres
  const vg = moving ? v : 0;
  if (vg > 0.05) u.cad = Math.max(1.4, Math.min(3.2, vg / 0.75)); // strides per second
  u.cad ??= 1.6;
  if (W > 0.02) u.gp = ((u.gp ?? (u.phase / (Math.PI * 2))) + dt * u.cad) % 1;
  u.gp ??= 0;
  const S = Math.max(vg, 0.3) / u.cad;                    // metres per stride (two steps)
  const duty = Math.max(0.22, Math.min(0.62, 0.45 / S));  // share of the stride a foot is on the floor
  const sweep = S * duty / ms, half = sweep / 2;          // how far the planted foot travels under the hip
  const lift = (0.05 + 0.03 * Math.min(1, vg / 4)) * W;
  const legA = u.legA ?? LEG_A, legB = u.legB ?? LEG_B, reach = legA + legB;
  const feet = [0, 0.5].map(off => {
    const f = (u.gp + off) % 1;
    if (f < duty) return { z: (half - sweep * (f / duty)) * W, y: 0, down: true };
    const t = (f - duty) / (1 - duty), e = t * t * (3 - 2 * t);
    return { z: (-half + sweep * e) * W, y: lift * Math.sin(Math.PI * t), down: false };
  });
  // the hips sit as high as the planted leg(s) allow; in a running leap they float a little higher
  let hipH = u.hipY - u.crouch;
  for (const ft of feet) if (ft.down) hipH = Math.min(hipH, Math.sqrt(Math.max(0, (reach * 0.985) ** 2 - ft.z * ft.z)));
  if (!feet[0].down && !feet[1].down) hipH = Math.min(u.hipY - u.crouch, Math.sqrt(Math.max(0, (reach * 0.985) ** 2 - half * half * W * W))) + 0.012 * W;
  u.hipH = u.hipH == null || dt === 0 ? hipH : u.hipH + (hipH - u.hipH) * Math.min(1, dt * 30);
  for (const [i, ft] of feet.entries()) {
    const [hx, kx] = legIK(ft.z, ft.y - u.hipH, legA, legB);
    (i ? P.legR : P.legL).rotation.x = hx; (i ? P.kneeR : P.kneeL).rotation.x = kx;
  }
  // which leg is ahead drives the arm swing, the hip roll and the twist of the body (opposite arm to leg)
  const sw = Math.max(-1, Math.min(1, (feet[1].z - feet[0].z) / (sweep || 1))) * W * amp, step = Math.abs(sw);
  P.hips.position.y = u.hipH + (u.hipOff || 0) + Math.sin(ph) * 0.003 * (1 - W);
  P.hips.rotation.z = sw * 0.06;
  P.legL.rotation.z = P.legR.rotation.z = -sw * 0.06; // the hips roll, the feet stay where they are
  P.legL.rotation.y = P.legR.rotation.y = 0;
  P.torso.rotation.y = sw * 0.1 + (job ? job.twist || 0 : 0);
  // lean into the walk a little more the faster someone goes (a guard running after a thief leans in)
  P.torso.rotation.x = job && job.lean != null ? job.lean : pose === 'cart' ? 0.15 : pose === 'carry' ? -0.05 : W * (0.04 + Math.min(0.12, v * 0.025));
  const sq = 1 - (1 - step) * 0.05 * W + Math.sin(ph * 1.3) * 0.01 * (1 - W); // squash on each footfall, breathing when still
  P.torso.scale.set(1 + (1 - sq) * 0.5, sq, 1 + (1 - sq) * 0.5);

  // arm targets: [shoulder forward, elbow bend, shoulder out] for left and right
  const swing = [-sw * 0.75, -0.25 - 0.25 * W, 0.09 + 0.05 * W];
  let l = swing, r = [sw * 0.75, swing[1], swing[2]], rez = 0;
  switch (pose) {
    case 'carry': l = r = [-1.3, -0.35, 0.02]; break;
    case 'truck': l = r = [-1.05, -0.5, 0.06]; break; // both hands on the hand truck's handle
    case 'mop': l = [-0.75, -0.55, 0.05]; r = [-0.6, -0.45, 0.08]; break; // holding the mop, not mopping
    case 'cart': l = r = [-1.75, -0.2, 0]; break;
    case 'work': { const w = Math.sin(ph * 5) * 0.2; l = [-0.9 + w, -0.9, 0.15]; r = [-0.9 - w, -0.9, 0.15]; break; }
    case 'basket': r = [-0.05, -0.1, 0.28]; break;
    case 'wave': r = [0, 0, 2.5]; rez = 0.4 + Math.sin(ph * 6) * 0.35; break;
    case 'point': r = [-1.5, -0.05, 0.05]; break;
    case 'thumbs': r = [-1.0, -1.2, 0.2]; break;
    case 'shrug': l = r = [-0.3, -1.3, 0.6]; break;
    case 'clap': { const c = Math.abs(Math.sin(ph * 8)) * 0.3; l = r = [-1.2, -0.8, -0.35 + c]; break; }
    default: if (job) { l = job.l; r = job.r; }
  }
  if (u.holdL && RIGHT_ONLY.has(pose)) l = [u.holdL[0] + (pose === 'walk' ? Math.sin(ph) * 0.08 * W : 0), u.holdL[1], u.holdL[2]];
  // knocked down: arms flung out and flopping, legs loose
  const rag = u.rag, rk = rag ? Math.min(1, Math.max(0, rag.k)) : 0;
  if (rk > 0) {
    const flop = Math.sin(rag.t * 11) * 0.35 * Math.exp(-rag.t * 2.5);
    l = [-0.5 * rk + flop, -0.5 * rk, 1.15 * rk + flop]; r = [-0.4 * rk - flop, -0.6 * rk, 1.05 * rk - flop]; rez = 0;
    P.legL.rotation.set(-0.35 * rk, 0, -0.22 * rk); P.legR.rotation.set(-0.15 * rk, 0, 0.26 * rk);
    P.kneeL.rotation.x = 0.35 * rk; P.kneeR.rotation.x = 0.55 * rk;
  }
  // soft spring toward the targets (snaps on the first frame); floppier while knocked down
  const tgt = [...l, ...r, rez];
  const a = u.arm || (u.arm = tgt.slice());
  const k = dt > 0 ? 1 - Math.exp(-dt * (rk > 0 ? 7 : 12)) : 1;
  for (let i = 0; i < tgt.length; i++) a[i] += (tgt[i] - a[i]) * k;
  P.armL.rotation.set(a[0], 0, -a[2]); P.elbowL.rotation.set(a[1], 0, 0);
  P.armR.rotation.set(a[3], 0, a[5]); P.elbowR.rotation.set(a[4], 0, a[6]);

  u.mopSway = job && job.mop != null ? job.mop : 0;
  P.head.rotation.x = job && job.headX != null ? job.headX : pose === 'work' || pose === 'clean' ? 0.25 : pose === 'nod' ? Math.abs(Math.sin(ph * 4)) * 0.35 : pose === 'shrug' ? -0.1 : u.holdL === ARM_HOLD.phone ? 0.3 : 0;
  P.head.rotation.y = job && job.headY != null ? job.headY : (1 - W) * Math.sin(ph * 0.35) * 0.25;
  P.head.rotation.z = W * Math.sin(ph) * 0.06 + (pose === 'shrug' ? 0.15 : 0);
  if (rk > 0) { P.head.rotation.x = -0.35 * rk; P.head.rotation.y = 0; P.head.rotation.z = 0.2 * rk; }
}
