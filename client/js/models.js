// Procedural stylized low-poly models built from primitives (no external assets).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FURNITURE, CATEGORIES, PRODUCT_MAP, slotRegions } from '/shared/data.js';
import { PRODUCT_GEOS, productMaterials, packagingTexture } from './products3d.js';
import { surfaceMaps, pbrShared } from './textures.js';

// shared plain materials by colour
const matCache = new Map();
export function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? 0.65, metalness: opts.metal ?? 0.0,
      transparent: !!opts.opacity && opts.opacity < 1, opacity: opts.opacity ?? 1, emissive: opts.emissive ?? 0x000000,
      emissiveIntensity: opts.ei ?? 1, depthWrite: opts.opacity ? opts.opacity > 0.6 : true, side: opts.side ?? THREE.FrontSide, flatShading: !!opts.flat });
    matCache.set(key, m);
  }
  return m;
}
const geoCache = new Map();
function boxGeo(w, h, d) {
  const k = `b${w},${h},${d}`; let g = geoCache.get(k);
  if (!g) { g = new THREE.BoxGeometry(w, h, d); geoCache.set(k, g); }
  return g;
}
function cylGeo(rt, rb, h, seg = 12) {
  const k = `c${rt},${rb},${h},${seg}`; let g = geoCache.get(k);
  if (!g) { g = new THREE.CylinderGeometry(rt, rb, h, seg); geoCache.set(k, g); }
  return g;
}
// any other shared geometry, built once per key
export function cachedGeo(key, make) { let g = geoCache.get(key); if (!g) { g = make(); geoCache.set(key, g); } return g; }
function sphGeo(r, w = 12, h = 10) {
  const k = `s${r},${w},${h}`; let g = geoCache.get(k);
  if (!g) { g = new THREE.SphereGeometry(r, w, h); geoCache.set(k, g); }
  return g;
}
export function B(parent, w, h, d, color, x = 0, y = 0, z = 0, opts = {}) {
  const m = new THREE.Mesh(boxGeo(w, h, d), opts.material || mat(color, opts));
  m.position.set(x, y, z); m.castShadow = opts.shadow !== false; m.receiveShadow = true;
  parent.add(m); return m;
}
export function C(parent, rt, rb, h, color, x = 0, y = 0, z = 0, opts = {}) {
  const m = new THREE.Mesh(cylGeo(rt, rb, h, opts.seg || 12), opts.material || mat(color, opts));
  m.position.set(x, y, z); m.castShadow = opts.shadow !== false; m.receiveShadow = true;
  parent.add(m); return m;
}
export function S(parent, r, color, x = 0, y = 0, z = 0, opts = {}) {
  const m = new THREE.Mesh(sphGeo(r, opts.w || 12, opts.h || 10), opts.material || mat(color, opts));
  m.position.set(x, y, z); m.castShadow = opts.shadow !== false; parent.add(m); return m;
}

// ------------------------------------------------------------------ product geometries (see products3d.js)
export const UNIT_GEOS = PRODUCT_GEOS;
export function slotLayout(type) { return slotRegions(type); }

// free the per-object GPU resources of a removed object (only things marked as owned; caches stay)
export function disposeOwned(obj) {
  obj.traverse(o => {
    if (!o.userData.owned) return;
    if (o.material && !o.userData.sharedMat) o.material.dispose();
    if (o.userData.ownGeo && o.geometry) o.geometry.dispose();
  });
}

// ------------------------------------------------------------------ text sprites
const spriteTexCache = new Map();
export function textTexture(text, { size = 48, color = '#1e293b', bg = 'rgba(255,255,255,0.95)', pad = 14, radius = 18, bold = true, border = null, font = 'Barlow', weight = null } = {}) {
  const key = [text, size, color, bg, border, font, weight, bold, pad, radius].join('|');
  if (spriteTexCache.has(key)) { const hit = spriteTexCache.get(key); spriteTexCache.delete(key); spriteTexCache.set(key, hit); return hit; }
  const c = document.createElement('canvas'); const g = c.getContext('2d');
  const f = `${weight || (bold ? '700' : '500')} ${size}px "${font}", "Barlow", "Heebo", "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
  g.font = f; const w = Math.ceil(g.measureText(text).width) + pad * 2; const h = size + pad * 1.3;
  c.width = w; c.height = h; g.font = f;
  if (bg) { g.fillStyle = bg; roundRect(g, 2, 2, w - 4, h - 4, radius); g.fill(); if (border) { g.lineWidth = 4; g.strokeStyle = border; g.stroke(); } }
  g.fillStyle = color; g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const res = { tex: t, aspect: w / h };
  spriteTexCache.set(key, res);
  // keep the cache bounded (floating "+$4.35" texts are almost all unique): free the least recently used.
  // A sprite still showing an evicted texture just re-uploads it on its next frame.
  if (spriteTexCache.size > 400) { const [k0, old] = spriteTexCache.entries().next().value; spriteTexCache.delete(k0); old.tex.dispose(); }
  return res;
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
export function makeSprite(text, height = 0.4, opts = {}) {
  const { tex, aspect } = textTexture(text, opts);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: opts.depthTest ?? true, transparent: true }));
  s.scale.set(height * aspect, height, 1); s.renderOrder = 10; s.userData.owned = true;
  return s;
}
export function makeLabel(text, height = 0.2, opts = {}, maxW = 10) {
  const { tex, aspect } = textTexture(text, opts);
  let w = height * aspect, h = height;
  if (w > maxW) { h *= maxW / w; w = maxW; }
  const m = new THREE.Mesh(cachedGeo('plane1', () => new THREE.PlaneGeometry(1, 1)), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
  m.scale.set(w, h, 1); m.userData.owned = true; m.renderOrder = 2;
  return m;
}
export function setSpriteText(s, text, height = 0.4, opts = {}) {
  if (s.userData.text === text) return;
  s.userData.text = text;
  const { tex, aspect } = textTexture(text, opts);
  s.material.map = tex; s.material.needsUpdate = true; s.scale.set(height * aspect, height, 1);
}

// ------------------------------------------------------------------ baton
// a black side-handle baton: rubber grip, long shaft, short side handle, metal end caps. Points along +z from the hand.
let batonMats = null;
export function makeBaton() {
  batonMats ||= { shaft: new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.45, metalness: 0.2 }),
    grip: new THREE.MeshStandardMaterial({ color: 0x232629, roughness: 0.95 }), cap: new THREE.MeshStandardMaterial({ color: 0x8a9096, roughness: 0.3, metalness: 0.8 }) };
  const g = new THREE.Group();
  const cyl = (r, len, m, z) => { const c = new THREE.Mesh(cachedGeo(`bat${r}:${len}`, () => new THREE.CylinderGeometry(r, r, len, 12)), m); c.rotation.x = Math.PI / 2; c.position.z = z; c.castShadow = true; g.add(c); return c; };
  cyl(0.02, 0.14, batonMats.grip, 0.0);
  cyl(0.017, 0.46, batonMats.shaft, 0.3);
  cyl(0.019, 0.02, batonMats.cap, 0.54);
  cyl(0.021, 0.02, batonMats.cap, -0.08);
  const side = new THREE.Mesh(cachedGeo('batside', () => new THREE.CylinderGeometry(0.016, 0.016, 0.12, 10)), batonMats.grip); side.position.set(0, 0.06, 0.09); side.castShadow = true; g.add(side);
  return g;
}

// ------------------------------------------------------------------ shelf-edge price labels
// a printed label: product name on the left, the price large on the right, and a small calculator button
const tagTexCache = new Map();
export const TAG_W = 0.3, TAG_H = 0.075;
function tagTexture(name, price, sale, promo) {
  const key = `${name}|${price}|${sale}|${promo}`; sale = sale || promo;
  if (tagTexCache.has(key)) return tagTexCache.get(key);
  const W = 512, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = sale ? '#fde047' : '#fbfbf8'; g.fillRect(0, 0, W, H);
  g.fillStyle = sale ? '#b91c1c' : '#2f8a5b'; g.fillRect(0, 0, W, 10); // coloured top strip like a real shelf label
  g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 3; g.strokeRect(1.5, 1.5, W - 3, H - 3);
  // name (up to two lines)
  g.fillStyle = '#111827'; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  g.font = `700 34px Barlow, "Segoe UI", Arial, sans-serif`;
  const maxW = 260, words = name.split(' '), lines = [''];
  for (const w of words) { const t = lines.at(-1) ? lines.at(-1) + ' ' + w : w; if (g.measureText(t).width > maxW && lines.at(-1)) lines.push(w); else lines[lines.length - 1] = t; }
  if (lines.length > 2) { lines.length = 2; lines[1] += '…'; }
  lines.forEach((l, i) => g.fillText(l, 16, (lines.length === 1 ? 64 : 50) + i * 34, maxW));
  g.font = '500 20px Barlow, Arial, sans-serif'; g.fillStyle = '#4b5563'; g.fillText(promo ? 'PROMO  −20%' : sale ? 'SALE  per item' : 'per item', 16, 112);
  // price
  const [d, cents] = price.toFixed(2).split('.');
  g.fillStyle = sale ? '#b91c1c' : '#111827'; g.textAlign = 'right';
  g.font = '700 30px "Barlow Condensed", Barlow, Arial, sans-serif'; const cw = g.measureText(cents).width;
  g.fillText(cents, 420, 62);
  g.font = '700 74px "Barlow Condensed", Barlow, Arial, sans-serif'; g.fillText('$' + d + '.', 420 - cw - 2, 100);
  // calculator button
  g.fillStyle = '#1f2937'; g.beginPath(); g.roundRect ? g.roundRect(436, 24, 64, 80, 10) : g.rect(436, 24, 64, 80); g.fill();
  g.fillStyle = '#9ca3af'; g.fillRect(446, 34, 44, 16);
  g.fillStyle = '#e5e7eb'; for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) g.fillRect(446 + q * 16, 58 + r * 14, 11, 9);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  tagTexCache.set(key, t);
  if (tagTexCache.size > 300) { const [k0, old] = tagTexCache.entries().next().value; tagTexCache.delete(k0); old.dispose(); }
  return t;
}
export function makePriceTag(name, price, sale, promo = false) {
  const m = new THREE.Mesh(cachedGeo('plane1', () => new THREE.PlaneGeometry(1, 1)), new THREE.MeshBasicMaterial({ map: tagTexture(name, price, sale, promo), toneMapped: false }));
  m.scale.set(TAG_W, TAG_H, 1); m.userData.owned = true;
  return m;
}

// ------------------------------------------------------------------ furniture
const STEEL = 0xcbd5e1, DARK = 0x334155, WHITE = 0xf8fafc, WOOD = 0xb7834f, WOOD2 = 0x8b5a2b;
export function catColor(cat) { return new THREE.Color(CATEGORIES[cat]?.color || '#94a3b8').getHex(); }

export function makeFurniture(type, f = {}) {
  const def = FURNITURE[type];
  const g = new THREE.Group();
  const W = def.w, D = def.d;
  const cc = def.cat ? catColor(def.cat) : 0x94a3b8;
  g.userData.anim = [];
  switch (type) {
    case 'shelf': case 'shelf_large': case 'endcap': {
      // metal gondola shelving: kick plate, pegboard back, steel decks with price rails, header
      const h = type === 'shelf_large' ? 1.9 : type === 'endcap' ? 1.48 : 1.7;
      const regs = slotRegions(type), ys = [...new Set(regs.map(r => r.y))];
      const steel = mat(0xdfe3e8, { metal: 0.55, rough: 0.35 }), upr = mat(0x4b5563, { metal: 0.6, rough: 0.4 });
      B(g, W - 0.02, 0.15, 0.03, 0x2d333b, 0, 0.075, 0.3, { material: mat(0x2d333b, { metal: 0.4, rough: 0.5 }) });
      const peg = new THREE.Mesh(new THREE.BoxGeometry(W - 0.06, h - 0.15, 0.025), pegboardMat(W, h)); peg.position.set(0, h / 2 + 0.07, -0.29); peg.castShadow = true; peg.receiveShadow = true; g.add(peg);
      const xs = [-W / 2 + 0.03, W / 2 - 0.03, ...[...new Set(regs.map(r => r.x1))].filter(x => x < W / 2 - 0.1).map(x => x + 0.03)];
      for (const x of xs) { B(g, 0.05, h, 0.05, 0, x, h / 2, -0.29, { material: upr }); B(g, 0.03, 0.35, 0.56, 0, x, 0.3, 0.01, { material: upr }); }
      for (const y of ys) {
        B(g, W - 0.08, 0.022, 0.56, 0, 0, y - 0.011, -0.01, { material: steel });
        B(g, W - 0.08, 0.05, 0.016, 0xe5e7eb, 0, y - 0.022, 0.275, { material: mat(0xf3f4f6, { rough: 0.3 }) });
        B(g, W - 0.08, 0.008, 0.017, cc, 0, y + 0.005, 0.276, { shadow: false });
      }
      B(g, W - 0.06, 0.022, 0.56, 0, 0, h - 0.011, -0.01, { material: steel });
      B(g, W, 0.2, 0.035, 0xffffff, 0, h + 0.1, -0.29, { material: mat(0xf8fafc, { rough: 0.4 }) });
      B(g, W, 0.025, 0.04, cc, 0, h + 0.01, -0.29, { shadow: false });
      const lbl = makeLabel(type === 'endcap' ? 'SPECIAL OFFER' : CATEGORIES[def.cat].name, 0.07, { bg: null, color: '#334155', size: 32 }, 0.6);
      lbl.position.set(-W / 2 + 0.35, h + 0.1, -0.27); g.add(lbl);
      if (type === 'endcap') B(g, W - 0.06, 0.2, 0.02, 0x8a1c1c, 0, h + 0.1, -0.268, { shadow: false });
      break;
    }
    case 'fridge': case 'freezer_upright': case 'fridge_large': {
      // glass-door merchandiser (or open multideck for the large one) with LED lighting
      const h = 2.05, open = type === 'fridge_large', frozen = type === 'freezer_upright';
      const body = mat(open ? 0x1f2937 : 0x111827, { metal: 0.5, rough: 0.35 });
      const inner = mat(frozen ? 0xdbeafe : 0xf1f5f9, { rough: 0.5, emissive: 0xffffff, ei: 0.12 });
      B(g, W, 0.18, 0.92, 0, 0, 0.09, 0, { material: body });
      B(g, W - 0.04, 0.12, 0.02, 0x374151, 0, 0.09, 0.465, { material: mat(0x374151, { metal: 0.7, rough: 0.3 }) }); // grille
      B(g, W, h - 0.18, 0.05, 0, 0, h / 2 + 0.09, -0.44, { material: body });
      B(g, W - 0.1, h - 0.3, 0.02, 0, 0, h / 2 + 0.06, -0.41, { material: inner });
      B(g, 0.05, h, 0.92, 0, -W / 2 + 0.025, h / 2, 0, { material: body }); B(g, 0.05, h, 0.92, 0, W / 2 - 0.025, h / 2, 0, { material: body });
      B(g, W, 0.16, 0.92, 0, 0, h + 0.08, 0, { material: body });
      const wire = mat(0xe5e7eb, { metal: 0.7, rough: 0.3, opacity: 0.95 });
      for (const y of [...new Set(slotRegions(type).map(r => r.y))]) {
        B(g, W - 0.12, 0.015, 0.6, 0, 0, y - 0.008, 0.0, { material: wire });
        B(g, W - 0.12, 0.04, 0.012, 0xffffff, 0, y - 0.02, 0.305, { material: mat(0xf8fafc) });
        if (open) B(g, W - 0.12, 0.012, 0.02, 0xffffff, 0, y + 0.29, 0.28, { material: mat(0xffffff, { emissive: 0xffffff, ei: 1.2 }), shadow: false });
      }
      const header = B(g, W, 0.16, 0.03, 0, 0, h + 0.08, 0.465, { material: mat(0x24282c, { rough: 0.4, metal: 0.3 }) }); void cc;
      void header;
      const lbl = makeLabel(frozen ? 'FROZEN FOODS' : 'DAIRY & CHILLED', 0.07, { bg: null, color: '#e8eae6', size: 32, font: 'Barlow Condensed', weight: 600 }, 0.9);
      lbl.position.set(-W / 2 + 0.5, h + 0.08, 0.483); g.add(lbl);
      if (!open) {
        const doors = W > 2.5 ? 3 : 2;
        g.userData.doors = [];
        const frame = mat(0x9ca3af, { metal: 0.85, rough: 0.25 });
        for (let i = 0; i < doors; i++) {
          const dw = W / doors;
          const door = new THREE.Group(); door.position.set(-W / 2 + dw * i + 0.02, 0, 0.45);
          B(door, dw - 0.04, h - 0.3, 0.02, 0xdbeafe, dw / 2 - 0.02, h / 2 + 0.04, 0, { material: mat(0xdbeafe, { opacity: 0.16, rough: 0.02, metal: 0.1 }), shadow: false });
          for (const [w_, hh, x, y] of [[0.04, h - 0.26, 0.0, h / 2 + 0.04], [0.04, h - 0.26, dw - 0.04, h / 2 + 0.04], [dw - 0.04, 0.04, dw / 2 - 0.02, 0.21], [dw - 0.04, 0.04, dw / 2 - 0.02, h - 0.11]]) B(door, w_, hh, 0.03, 0, x, y, 0, { material: frame });
          B(door, 0.025, 0.9, 0.04, 0, dw - 0.12, h / 2, 0.035, { material: frame });
          // vertical LED strip behind each door frame
          B(g, 0.02, h - 0.4, 0.02, 0xffffff, -W / 2 + dw * i + 0.05, h / 2 + 0.06, 0.36, { material: mat(0xffffff, { emissive: 0xffffff, ei: 1.4 }), shadow: false });
          g.add(door); g.userData.doors.push(door);
        }
      } else {
        B(g, W - 0.1, 0.03, 0.06, 0x111827, 0, 0.3, 0.42, { material: mat(0x111827) });
        B(g, W - 0.1, 0.06, 0.08, 0x9ca3af, 0, h - 0.05, 0.43, { material: mat(0x9ca3af, { metal: 0.6 }) }); // night blind roll
      }
      const led = B(g, 0.08, 0.04, 0.02, 0x22c55e, W / 2 - 0.15, 0.09, 0.47, { emissive: 0x22c55e });
      g.userData.led = led;
      break;
    }
    case 'freezer': {
      // island chest freezer with sliding glass lids
      const white = mat(0xf8fafc, { rough: 0.35 }), trim = mat(0x9ca3af, { metal: 0.85, rough: 0.25 });
      B(g, W, 0.72, 0.92, 0, 0, 0.36, 0, { material: white });
      B(g, W - 0.08, 0.04, 0.84, 0xbfdbfe, 0, 0.3, 0, { material: mat(0xbfdbfe, { emissive: 0x93c5fd, ei: 0.4 }) });
      B(g, W, 0.12, 0.94, 0, 0, 0.06, 0, { material: mat(0x374151, { metal: 0.4 }) });
      for (const z of [-0.46, 0.46]) B(g, W, 0.08, 0.03, 0, 0, 0.76, z, { material: trim });
      for (const x of [-W / 2 + 0.015, W / 2 - 0.015, 0]) B(g, 0.03, 0.08, 0.94, 0, x, 0.76, 0, { material: trim });
      B(g, W - 0.04, 0.16, 0.01, cc, 0, 0.56, 0.466, { shadow: false });
      const lid = new THREE.Group(); g.add(lid); g.userData.lid = lid;
      B(lid, W / 2 - 0.04, 0.02, 0.88, 0, -W / 4, 0.8, 0, { material: mat(0xdbeafe, { opacity: 0.2, rough: 0.02 }), shadow: false });
      B(g, W / 2 - 0.04, 0.02, 0.88, 0, W / 4, 0.79, 0, { material: mat(0xdbeafe, { opacity: 0.2, rough: 0.02 }), shadow: false });
      const led = B(g, 0.08, 0.04, 0.02, 0x22c55e, W / 2 - 0.15, 0.4, 0.465, { emissive: 0x22c55e });
      g.userData.led = led;
      const lbl = makeLabel('Frozen', 0.07, { bg: null, color: '#fff', size: 30 }, 0.3);
      lbl.position.set(-W / 2 + 0.22, 0.56, 0.473); g.add(lbl);
      break;
    }
    case 'bakery': {
      // bread rack: dark frame, slanted-look oak shelves with a front lip, a chalkboard header
      const oak = mat(0xb98a55, { rough: 0.75 }), frame = mat(0x2a2623, { rough: 0.6 });
      B(g, W - 0.04, 0.3, 0.6, 0, 0, 0.15, 0, { material: frame });
      B(g, W - 0.04, 1.75, 0.03, 0, 0, 0.875, -0.3, { material: mat(0x3a332d, { rough: 0.8 }) });
      for (const x of [-W / 2 + 0.03, 0, W / 2 - 0.03]) B(g, 0.04, 1.75, 0.6, 0, x, 0.875, 0, { material: frame });
      for (const y of [...new Set(slotRegions(type).map(r => r.y))]) { B(g, W - 0.08, 0.025, 0.56, 0, 0, y - 0.0125, 0.01, { material: oak }); B(g, W - 0.08, 0.06, 0.02, 0, 0, y + 0.02, 0.29, { material: oak }); }
      B(g, W, 0.26, 0.04, 0, 0, 1.88, -0.29, { material: mat(0x1c1c1a, { rough: 0.9 }) });
      const lbl = makeLabel('FRESH BREAD  ·  baked here today', 0.09, { bg: null, color: '#f2efe8', size: 34, font: 'Barlow Condensed', weight: 600 }, W - 0.2); lbl.position.set(0, 1.88, -0.265); g.add(lbl);
      break;
    }
    case 'oven': {
      // deck oven: stainless body on legs, two glass doors that glow while baking, control panel, vent hood
      const steel = mat(0xc9ced4, { metal: 0.8, rough: 0.3 }), dark = mat(0x1b1d20, { rough: 0.5 });
      for (const [x, z] of [[-0.4, -0.38], [0.4, -0.38], [-0.4, 0.38], [0.4, 0.38]]) B(g, 0.06, 0.3, 0.06, 0, x, 0.15, z, { material: steel });
      B(g, 0.92, 1.3, 0.88, 0, 0, 0.95, 0, { material: steel });
      B(g, 0.96, 0.12, 0.92, 0, 0, 1.66, 0, { material: dark });
      const glowM = new THREE.MeshStandardMaterial({ color: 0x241408, emissive: 0xff8a2a, emissiveIntensity: 0, roughness: 0.15 });
      const glow = new THREE.Group();
      for (const y of [0.72, 1.24]) { const door = new THREE.Mesh(boxGeo(0.62, 0.34, 0.02), glowM); door.position.set(-0.1, y, 0.45); glow.add(door); }
      g.add(glow); g.userData.glow = glow; g.userData.glowMat = glowM;
      for (const y of [0.72, 1.24]) { B(g, 0.66, 0.38, 0.015, 0, -0.1, y, 0.442, { material: dark }); const h = C(g, 0.012, 0.012, 0.5, 0, -0.1, y + 0.21, 0.48, { material: steel }); h.rotation.z = Math.PI / 2; }
      B(g, 0.16, 0.9, 0.015, 0, 0.36, 0.98, 0.445, { material: dark });
      for (let i = 0; i < 3; i++) C(g, 0.03, 0.03, 0.02, 0xdfe3e8, 0.36, 1.3 - i * 0.14, 0.46, { material: steel }).rotation.x = Math.PI / 2;
      const led = B(g, 0.08, 0.03, 0.01, 0x22c55e, 0.36, 0.72, 0.455, { emissive: 0x22c55e, ei: 1.5, shadow: false }); g.userData.led = led;
      break;
    }
    case 'produce': {
      const wood = mat(0xb7834f, { rough: 0.8 }), wood2 = mat(0x8b5a2b, { rough: 0.85 });
      B(g, W, 0.36, 0.86, 0, 0, 0.18, 0, { material: wood2 });
      for (const r of slotRegions(type)) {
        const cx = (r.x0 + r.x1) / 2, cw = r.x1 - r.x0, cz = r.zf - r.depth / 2;
        B(g, cw, 0.03, r.depth, 0, cx, r.y - 0.015, cz, { material: wood });
        for (const zz of [r.zf, r.zf - r.depth]) for (const yy of [0.03, 0.09]) B(g, cw, 0.04, 0.02, 0, cx, r.y + yy, zz, { material: wood });
        for (const xx of [r.x0, r.x1]) B(g, 0.02, 0.12, r.depth, 0, xx, r.y + 0.05, cz, { material: wood });
        if (r.y > 0.6) B(g, cw, r.y - 0.36, r.depth, 0, cx, (r.y + 0.36) / 2, cz, { material: wood2 });
      }
      for (const x of [-W / 2 + 0.04, W / 2 - 0.04]) C(g, 0.025, 0.025, 1.7, 0, x, 0.85, -0.38, { material: wood2 });
      B(g, W, 0.24, 0.04, 0x166534, 0, 1.75, -0.38, { material: mat(0x166534, { rough: 0.6 }) });
      const lbl = makeLabel('Fresh Produce', 0.09, { bg: null, color: '#fff', size: 32 }, 0.7); lbl.position.set(-W / 2 + 0.45, 1.75, -0.355); g.add(lbl);
      break;
    }
    case 'butcher': case 'deli': {
      // 3x3 department: back row = walk-in fridge + prep station, middle = staff aisle, front = display counter
      const meat = type === 'butcher';
      const accent = meat ? 0xdc2626 : 0xeab308;
      // --- big fridge (back left, 2 tiles)
      const fx = -0.5, fz = -1;
      B(g, 2, 0.12, 0.9, DARK, fx, 0.06, fz);
      B(g, 2, 2.3, 0.08, 0xe2e8f0, fx, 1.15, fz - 0.41);
      B(g, 0.08, 2.3, 0.9, 0xe2e8f0, fx - 0.96, 1.15, fz); B(g, 0.08, 2.3, 0.9, 0xe2e8f0, fx + 0.96, 1.15, fz);
      B(g, 2, 0.12, 0.9, 0xe2e8f0, fx, 2.32, fz);
      B(g, 1.85, 2.1, 0.02, meat ? 0xfee2e2 : 0xfef9c3, fx, 1.15, fz - 0.36, { emissive: 0xffffff, ei: 0.18 });
      for (const y of [0.55, 1.15]) B(g, 1.85, 0.03, 0.75, 0xcbd5e1, fx, y, fz);
      if (meat) {
        B(g, 1.85, 0.03, 0.03, 0x64748b, fx, 2.1, fz - 0.1, { metal: 0.8 });
        for (let i = 0; i < 4; i++) { const h = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.38, 3, 8), mat(i % 2 ? 0xb91c1c : 0x991b1b)); h.position.set(fx - 0.65 + i * 0.43, 1.7, fz - 0.1); h.castShadow = true; g.add(h); B(g, 0.02, 0.15, 0.02, 0x94a3b8, fx - 0.65 + i * 0.43, 2.02, fz - 0.1); }
        for (let i = 0; i < 5; i++) { B(g, 0.28, 0.06, 0.2, [0xb91c1c, 0xfda4af, 0x9a3412][i % 3], fx - 0.7 + i * 0.35, 0.6, fz); B(g, 0.28, 0.06, 0.2, [0x991b1b, 0xbe123c][i % 2], fx - 0.7 + i * 0.35, 1.2, fz); }
      } else {
        for (let i = 0; i < 4; i++) { C(g, 0.17, 0.17, 0.14, i % 2 ? 0xfacc15 : 0xfde68a, fx - 0.6 + i * 0.4, 0.64, fz, { seg: 14 }); C(g, 0.15, 0.15, 0.12, 0xfbbf24, fx - 0.6 + i * 0.4, 1.24, fz, { seg: 14 }); }
        for (let i = 0; i < 4; i++) { const sal = C(g, 0.05, 0.05, 0.35, 0x9f1239, fx - 0.6 + i * 0.4, 1.75, fz - 0.1); sal.rotation.z = Math.PI / 2; }
      }
      g.userData.doors = [];
      for (let i = 0; i < 2; i++) {
        const door = new THREE.Group(); door.position.set(fx - 1 + i, 0, fz + 0.45);
        B(door, 0.96, 2.05, 0.03, 0xbae6fd, 0.5, 1.15, 0, { opacity: 0.25, rough: 0.05, shadow: false });
        B(door, 0.04, 2.05, 0.05, 0x94a3b8, 0.02, 1.15, 0); B(door, 0.96, 0.05, 0.05, 0x94a3b8, 0.5, 0.15, 0); B(door, 0.96, 0.05, 0.05, 0x94a3b8, 0.5, 2.15, 0);
        B(door, 0.03, 0.5, 0.06, 0x334155, 0.88, 1.15, 0.03);
        g.add(door); g.userData.doors.push(door);
      }
      const plaque = makeLabel(meat ? 'Butcher' : 'Deli', 0.12, { bg: meat ? '#dc2626' : '#ca8a04', color: '#fff', size: 34 }, 0.6);
      plaque.position.set(fx - 0.6, 2.2, fz + 0.47); g.add(plaque);
      // --- prep station (back right)
      const sx = 1, sz = -1;
      B(g, 0.92, 0.9, 0.8, 0xcbd5e1, sx, 0.45, sz, { metal: 0.5, rough: 0.35 });
      B(g, 0.96, 0.05, 0.84, 0xe5e7eb, sx, 0.92, sz, { metal: 0.6, rough: 0.2 });
      if (meat) {
        B(g, 0.6, 0.12, 0.45, 0xb7834f, sx - 0.05, 1.0, sz + 0.05);
        const cleaver = new THREE.Group(); cleaver.position.set(sx + 0.05, 1.09, sz + 0.1); g.add(cleaver);
        B(cleaver, 0.22, 0.01, 0.12, 0xe5e7eb, 0, 0, 0, { metal: 0.9, rough: 0.15 }); B(cleaver, 0.03, 0.03, 0.14, 0x1e293b, -0.15, 0.01, 0);
        C(g, 0.1, 0.12, 0.28, 0x94a3b8, sx + 0.28, 1.08, sz - 0.2, { metal: 0.7 }); C(g, 0.12, 0.05, 0.1, 0x94a3b8, sx + 0.28, 1.27, sz - 0.2, { metal: 0.7 });
        g.userData.tool = cleaver;
      } else {
        // cheese slicer machine with a round blade
        B(g, 0.5, 0.12, 0.4, 0xef4444, sx, 1.0, sz);
        B(g, 0.12, 0.3, 0.3, 0xef4444, sx - 0.18, 1.2, sz);
        const blade = new THREE.Group(); blade.position.set(sx - 0.05, 1.22, sz); g.add(blade);
        const bl = C(blade, 0.17, 0.17, 0.02, 0xe5e7eb, 0, 0, 0, { metal: 0.9, rough: 0.15, seg: 24 }); bl.rotation.z = Math.PI / 2;
        B(g, 0.3, 0.02, 0.25, 0x94a3b8, sx + 0.12, 1.08, sz, { metal: 0.7 });
        C(g, 0.09, 0.09, 0.2, 0xfacc15, sx + 0.12, 1.16, sz, { seg: 12 }).rotation.z = Math.PI / 2;
        g.userData.tool = blade;
      }
      // --- display counter (front row)
      const cz = 1;
      B(g, 3, 0.55, 0.85, meat ? 0x7f1d1d : 0x713f12, 0, 0.28, cz);
      B(g, 3, 0.06, 0.85, 0xf8fafc, 0, 0.58, cz);
      B(g, 2.92, 0.02, 0.6, meat ? 0xfecaca : 0xfef9c3, 0, 0.615, cz + 0.03, { emissive: 0xffffff, ei: 0.08 });
      const glass = B(g, 2.96, 0.5, 0.03, 0xe0f2fe, 0, 0.88, cz + 0.32, { opacity: 0.25, rough: 0.05, shadow: false }); glass.rotation.x = -0.35;
      B(g, 2.96, 0.03, 0.4, 0xe0f2fe, 0, 1.12, cz + 0.02, { opacity: 0.3, shadow: false });
      B(g, 3, 0.06, 0.06, accent, 0, 0.62, cz + 0.43);
      B(g, 3, 0.05, 0.28, 0xe2e8f0, 0, 1.1, cz - 0.3);
      B(g, 0.5, 0.1, 0.28, 0xf8fafc, 0.9, 1.15, cz - 0.3); // scale
      const led = B(g, 0.1, 0.05, 0.02, 0x22c55e, 1.35, 0.4, cz + 0.43, { emissive: 0x22c55e });
      g.userData.led = led;
      // staff aisle mat
      const mt = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 0.9), new THREE.MeshStandardMaterial({ color: 0x2f3236, ...surfaceMaps('rubber', 1, 1), roughness: 1 }));
      mt.rotation.x = -Math.PI / 2; mt.position.set(0, 0.006, 0); mt.receiveShadow = true; g.add(mt);
      break;
    }
    case 'computer': {
      const woodM = pbrShared('wood', 'desk', 1.2, { color: 0xc8b8a0 });
      B(g, 1.8, 0.05, 0.7, 0, 0, 0.76, 0, { material: woodM });
      for (const x of [-0.85, 0.85]) for (const z of [-0.3, 0.3]) B(g, 0.05, 0.75, 0.05, 0x2b2f33, x, 0.37, z, { metal: 0.6, rough: 0.4 });
      B(g, 1.7, 0.4, 0.04, 0, 0, 0.55, -0.32, { material: woodM });
      // monitor facing the front (+z)
      C(g, 0.1, 0.14, 0.03, 0x1e293b, -0.2, 0.8, -0.15); B(g, 0.05, 0.3, 0.05, 0x1e293b, -0.2, 0.95, -0.17);
      B(g, 0.85, 0.52, 0.05, 0x111827, -0.2, 1.3, -0.15);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.45), new THREE.MeshBasicMaterial({ map: textTexture('StoreOS', { size: 40, bg: '#1d2b26', color: '#e9efe9', pad: 30, radius: 2, font: 'Barlow', weight: 600 }).tex }));
      scr.position.set(-0.2, 1.3, -0.12); g.add(scr); g.userData.screen = scr;
      B(g, 0.5, 0.02, 0.16, 0x334155, -0.2, 0.79, 0.12);
      B(g, 0.07, 0.02, 0.1, 0x334155, 0.2, 0.79, 0.12);
      B(g, 0.3, 0.14, 0.26, 0xe5e7eb, 0.6, 0.85, -0.1); // printer
      B(g, 0.16, 0.06, 0.1, 0x1e293b, 0.65, 0.8, 0.18); // phone
      break;
    }
    case 'flowerpot': {
      C(g, 0.14, 0.1, 0.24, 0x7c3aed, 0, 0.12, 0);
      for (let i = 0; i < 6; i++) { const a = i * 1.05; C(g, 0.008, 0.008, 0.28, 0x16a34a, Math.cos(a) * 0.05, 0.36, Math.sin(a) * 0.05); S(g, 0.045, [0xf43f5e, 0xfacc15, 0xf97316][i % 3], Math.cos(a) * 0.06, 0.52, Math.sin(a) * 0.06, { flat: true }); }
      break;
    }
    case 'cactus': {
      C(g, 0.18, 0.14, 0.26, 0x8a5a3c, 0, 0.13, 0, { rough: 0.9 });
      C(g, 0.11, 0.12, 0.7, 0x4a6b3a, 0, 0.6, 0, { seg: 12, rough: 0.8 });
      const arm = C(g, 0.06, 0.06, 0.3, 0x506f3f, 0.15, 0.7, 0, { seg: 10, rough: 0.8 }); arm.rotation.z = -0.9;
      C(g, 0.06, 0.06, 0.25, 0x506f3f, 0.26, 0.88, 0, { seg: 10, rough: 0.8 });
      break;
    }
    case 'plant_tall': {
      C(g, 0.24, 0.2, 0.4, 0xe7e5e4, 0, 0.2, 0);
      C(g, 0.04, 0.06, 1.3, 0x7c4a1e, 0, 1.0, 0);
      for (let i = 0; i < 7; i++) S(g, 0.28 - (i % 3) * 0.04, i % 2 ? 0x15803d : 0x22c55e, Math.cos(i * 0.9) * 0.22, 1.5 + (i % 3) * 0.2, Math.sin(i * 0.9) * 0.22, { flat: true, w: 8, h: 6 });
      break;
    }
    case 'checkout': {
      // checkout lane: conveyor belt -> flatbed scanner -> bagging area, POS facing the cashier (-z)
      const body = mat(0xe5e7eb, { rough: 0.5 }), wood = mat(0x9a6b3f, { rough: 0.6 }), steel = mat(0xcbd5e1, { metal: 0.8, rough: 0.25 });
      B(g, W, 0.84, 0.66, 0, 0, 0.42, 0, { material: body });
      B(g, W - 0.04, 0.5, 0.01, 0, 0, 0.45, 0.335, { material: wood });
      B(g, W, 0.04, 0.72, 0, 0, 0.86, 0, { material: steel });
      const belt = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.025, 0.42), beltMat()); belt.position.set(-0.42, 0.89, 0.06); belt.receiveShadow = true; g.add(belt);
      g.userData.belt = belt;
      for (const z of [-0.17, 0.29]) B(g, 1.08, 0.04, 0.03, 0, -0.42, 0.9, z, { material: steel });
      B(g, 0.32, 0.03, 0.03, 0x111827, -0.7, 0.92, 0.06, { material: mat(0x111827) }); // divider bar
      // flatbed scanner + tower
      B(g, 0.28, 0.02, 0.3, 0x111827, 0.27, 0.885, 0.06, { material: mat(0x0f172a, { rough: 0.05, metal: 0.3 }) });
      B(g, 0.2, 0.004, 0.02, 0xef4444, 0.27, 0.897, 0.06, { material: mat(0xef4444, { emissive: 0xef4444, ei: 2 }), shadow: false });
      B(g, 0.28, 0.2, 0.05, 0x1f2937, 0.27, 0.98, -0.11, { material: mat(0x1f2937) });
      B(g, 0.22, 0.12, 0.005, 0x0f172a, 0.27, 0.98, -0.083, { material: mat(0x0f172a, { rough: 0.05 }) });
      // bagging area with bags
      B(g, 0.52, 0.02, 0.62, 0, 0.72, 0.87, 0.0, { material: steel });
      for (const x of [0.6, 0.85]) { const bag = B(g, 0.2, 0.26, 0.14, 0xf8fafc, x, 1.01, 0.12, { material: mat(0xf8fafc, { opacity: 0.85, rough: 0.6 }) }); bag.castShadow = false; }
      // POS: monitor facing cashier, customer display, receipt printer, card terminal
      C(g, 0.02, 0.02, 0.25, 0, 0.62, 1.0, -0.22, { material: steel });
      const scr = B(g, 0.32, 0.22, 0.03, 0x0ea5e9, 0.62, 1.2, -0.24, { emissive: 0x0ea5e9, ei: 0.7 }); scr.rotation.y = Math.PI; scr.rotation.x = 0.2;
      g.userData.screen = scr;
      B(g, 0.34, 0.24, 0.02, 0x111827, 0.62, 1.2, -0.23, { material: mat(0x111827) }).rotation.x = -0.2;
      B(g, 0.16, 0.1, 0.03, 0x22c55e, 0.62, 1.32, -0.2, { emissive: 0x16a34a, ei: 0.5 });
      B(g, 0.14, 0.1, 0.16, 0x374151, 0.9, 0.93, -0.22, { material: mat(0x374151) });
      B(g, 0.08, 0.005, 0.05, 0xffffff, 0.9, 0.985, -0.16, { shadow: false });
      C(g, 0.015, 0.015, 0.12, 0, 0.9, 0.94, 0.2, { material: steel });
      B(g, 0.09, 0.14, 0.03, 0x111827, 0.9, 1.06, 0.2, { material: mat(0x111827) }).rotation.x = -0.4;
      B(g, 0.07, 0.05, 0.005, 0x38bdf8, 0.9, 1.08, 0.217, { emissive: 0x38bdf8, ei: 0.8, shadow: false }).rotation.x = -0.4;
      // cash drawer and lane light
      B(g, 0.4, 0.1, 0.05, 0x1f2937, 0.62, 0.78, -0.335, { material: mat(0x1f2937) });
      C(g, 0.025, 0.025, 1.3, 0, -W / 2 + 0.06, 1.5, -0.28, { material: steel });
      const lamp = B(g, 0.22, 0.22, 0.06, 0x22c55e, -W / 2 + 0.06, 2.2, -0.28, { emissive: 0x22c55e, ei: 0.25 });
      g.userData.lamp = lamp;
      // cashier stool
      C(g, 0.17, 0.17, 0.05, 0x1f2937, -0.4, 0.68, -0.85, { material: mat(0x1f2937) }); C(g, 0.025, 0.025, 0.66, 0, -0.4, 0.34, -0.85, { material: steel });
      staffMat(g, -0.5);
      break;
    }
    case 'selfcheckout': {
      B(g, 0.7, 0.9, 0.6, 0xf1f5f9, 0, 0.45, -0.1);
      B(g, 0.72, 0.04, 0.62, 0x334155, 0, 0.92, -0.1);
      C(g, 0.03, 0.03, 0.5, 0x475569, 0, 1.2, -0.3);
      const scr = B(g, 0.4, 0.3, 0.04, 0x10b981, 0, 1.4, -0.25, { emissive: 0x10b981, ei: 0.7 }); scr.rotation.x = -0.3;
      g.userData.screen = scr;
      B(g, 0.2, 0.02, 0.2, 0xef4444, 0.12, 0.95, 0.05, { emissive: 0xef4444, ei: 0.5 });
      break;
    }
    case 'rack': {
      for (const x of [-W / 2 + 0.05, W / 2 - 0.05]) for (const z of [-0.38, 0.38]) B(g, 0.06, 1.95, 0.06, 0x2a4a7a, x, 0.98, z, { metal: 0.4, rough: 0.5 });
      for (const y of [0.1, 0.65, 1.2, 1.75]) { B(g, W - 0.04, 0.05, 0.8, 0xa58a5c, 0, y, 0); B(g, W, 0.08, 0.05, 0xd0682a, 0, y, 0.4, { metal: 0.4, rough: 0.5 }); }
      break;
    }
    case 'bin': {
      C(g, 0.2, 0.17, 0.6, 0x16a34a, 0, 0.3, 0); C(g, 0.22, 0.22, 0.06, 0x14532d, 0, 0.62, 0);
      break;
    }
    case 'plant': {
      C(g, 0.2, 0.15, 0.35, 0xc2410c, 0, 0.18, 0);
      for (let i = 0; i < 6; i++) S(g, 0.16 + (i % 3) * 0.03, i % 2 ? 0x16a34a : 0x22c55e, Math.cos(i) * 0.14, 0.55 + (i % 3) * 0.15, Math.sin(i * 2) * 0.12, { flat: true });
      break;
    }
    case 'lamp': {
      C(g, 0.16, 0.18, 0.04, DARK, 0, 0.02, 0); C(g, 0.02, 0.02, 1.6, DARK, 0, 0.8, 0);
      C(g, 0.12, 0.24, 0.28, 0xfef3c7, 0, 1.65, 0, { emissive: 0xfde68a, ei: 0.8 });
      break;
    }
    case 'sign': {
      const b1 = B(g, 0.6, 0.8, 0.04, 0x1e293b, 0, 0.45, 0.12); b1.rotation.x = -0.25;
      const b2 = B(g, 0.6, 0.8, 0.04, 0x1e293b, 0, 0.45, -0.12); b2.rotation.x = 0.25;
      const s = makeSprite('FRESH DEALS!', 0.14, { bg: '#1e293b', color: '#fde047', size: 36 }); s.position.set(0, 0.95, 0); g.add(s);
      break;
    }
    case 'bench': {
      B(g, 1.6, 0.06, 0.42, WOOD, 0, 0.45, 0); B(g, 1.6, 0.35, 0.05, WOOD, 0, 0.7, -0.2);
      for (const x of [-0.7, 0.7]) B(g, 0.06, 0.45, 0.4, DARK, x, 0.22, 0);
      break;
    }
    case 'balloons': {
      // cardboard promo display (POS stand) with product trays and a header card
      const card = 0xc9a97c;
      B(g, 0.7, 0.08, 0.5, card, 0, 0.04, 0); B(g, 0.66, 1.3, 0.04, card, 0, 0.69, -0.23);
      for (const x of [-0.33, 0.33]) B(g, 0.03, 1.3, 0.48, card, x, 0.69, 0);
      for (const y of [0.32, 0.72, 1.12]) { B(g, 0.64, 0.02, 0.46, card, 0, y, 0); for (let i = 0; i < 4; i++) B(g, 0.13, 0.18, 0.12, [0x1f5135, 0x8a1c1c, 0xe9e4d8][(i + Math.round(y * 10)) % 3], -0.22 + i * 0.15, y + 0.1, 0.06); }
      const hd = makeLabel('WEEKLY OFFER', 0.16, { bg: '#8a1c1c', color: '#ffffff', size: 34, font: 'Barlow Condensed', weight: 700, radius: 2 }, 0.62); hd.position.set(0, 1.5, -0.2); g.add(hd);
      break;
    }
    case 'vending': {
      B(g, 0.8, 1.9, 0.75, 0x1d2023, 0, 0.95, -0.05);
      B(g, 0.55, 1.3, 0.03, 0xe0f2fe, -0.08, 1.15, 0.33, { emissive: 0x93c5fd, ei: 0.4 });
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) C(g, 0.04, 0.04, 0.13, [0xc8272d, 0xb9bdc2, 0x1f5135, 0xe9a23b][c], -0.28 + c * 0.13, 0.65 + r * 0.3, 0.25, { seg: 8, metal: 0.6, rough: 0.3 });
      B(g, 0.12, 0.3, 0.03, 0x111827, 0.3, 1.2, 0.33);
      break;
    }
    case 'flowers': {
      B(g, 1.8, 0.5, 0.7, WOOD, 0, 0.25, 0);
      const cols = [0xf43f5e, 0xfacc15, 0xa855f7, 0xffffff, 0xfb923c, 0xec4899];
      for (let i = 0; i < 6; i++) {
        const x = -0.75 + i * 0.3; C(g, 0.12, 0.1, 0.25, 0x0ea5e9, x, 0.62, 0);
        for (let j = 0; j < 5; j++) S(g, 0.06, cols[(i + j) % 6], x + Math.cos(j * 1.3) * 0.07, 0.85 + j * 0.03, Math.sin(j * 1.3) * 0.07, { flat: true });
      }
      break;
    }
    case 'fountain': {
      // café seating: round tables and chairs (deli/café corner)
      const metal = { metal: 0.7, rough: 0.35 };
      for (const [tx, tz] of [[-0.45, -0.45], [0.5, 0.45]]) {
        C(g, 0.38, 0.38, 0.03, 0xe9e4d8, tx, 0.74, tz, { seg: 24, rough: 0.4 }); C(g, 0.03, 0.03, 0.72, 0x2b2f33, tx, 0.37, tz, metal); C(g, 0.22, 0.22, 0.02, 0x2b2f33, tx, 0.01, tz, metal);
        for (const a of [0, Math.PI]) { const cx = tx + Math.cos(a) * 0.55, cz = tz + Math.sin(a) * 0.55; B(g, 0.4, 0.04, 0.4, 0x6b4a2a, cx, 0.46, cz); for (const [lx, lz] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]]) C(g, 0.015, 0.015, 0.46, 0x2b2f33, cx + lx, 0.23, cz + lz, metal); B(g, 0.04, 0.4, 0.4, 0x6b4a2a, cx + Math.cos(a) * 0.2, 0.68, cz); }
      }
      break;
    }
    case 'neon': {
      // digital signage screen on a stand
      C(g, 0.18, 0.2, 0.03, 0x2b2f33, 0, 0.015, 0, { metal: 0.6 }); C(g, 0.03, 0.03, 1.3, 0x2b2f33, 0, 0.65, 0, { metal: 0.6 });
      B(g, 0.8, 0.48, 0.05, 0x111316, 0, 1.45, 0);
      const s = makeLabel('FRESH DEALS THIS WEEK', 0.14, { bg: '#1f5135', color: '#f4f6f2', size: 34, font: 'Barlow Condensed', weight: 700, radius: 0, pad: 30 }, 0.74); s.position.set(0, 1.45, 0.03); s.material.toneMapped = false; g.add(s);
      break;
    }
    case 'statue': {
      // coffee bar kiosk: counter with an espresso machine and cups
      B(g, 0.9, 0.95, 0.7, 0, 0, 0.475, 0, { material: mat(0x2b2f33, { rough: 0.5 }) });
      B(g, 0.92, 0.04, 0.72, 0xe9e4d8, 0, 0.97, 0, { rough: 0.3 });
      B(g, 0.4, 0.35, 0.3, 0xb9bdc2, -0.1, 1.17, -0.1, { metal: 0.85, rough: 0.25 });
      for (let i = 0; i < 4; i++) C(g, 0.035, 0.03, 0.09, 0xf2f2ef, 0.22 + (i % 2) * 0.09, 1.04, 0.12 + Math.floor(i / 2) * 0.1, { seg: 10 });
      const hd = makeLabel('COFFEE TO GO', 0.12, { bg: '#2b2f33', color: '#e9e4d8', size: 34, font: 'Barlow Condensed', weight: 700, radius: 0 }, 0.8); hd.position.set(0, 0.6, 0.36); g.add(hd);
      break;
    }
    default: B(g, W, 1, D, 0x94a3b8, 0, 0.5, 0);
  }
  const ud = g.userData;
  mergeStatic(g, new Set([ud.glow, ud.led, ud.belt, ud.screen, ud.lamp, ud.lid, ud.tool, ...(ud.doors || []), ...ud.anim.map(a => a.obj)]));
  return g;
}

let pegTex = null, beltTex = null, pegM = null, beltM = null;
function pegboardMat() {
  if (!pegTex) {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    g.fillStyle = '#e7eaee'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#9aa3ad';
    for (let x = 8; x < 64; x += 16) for (let y = 8; y < 64; y += 16) { g.beginPath(); g.arc(x, y, 2.4, 0, 7); g.fill(); }
    pegTex = new THREE.CanvasTexture(c); pegTex.wrapS = pegTex.wrapT = THREE.RepeatWrapping; pegTex.repeat.set(8, 7); pegTex.colorSpace = THREE.SRGBColorSpace;
  }
  return pegM ||= new THREE.MeshStandardMaterial({ map: pegTex, roughness: 0.55, metalness: 0.3 });
}
export function beltMat() {
  if (!beltTex) {
    const c = document.createElement('canvas'); c.width = 64; c.height = 64; const g = c.getContext('2d');
    g.fillStyle = '#1f2328'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#2b3036';
    for (let x = 0; x < 64; x += 8) g.fillRect(x, 0, 3, 64);
    beltTex = new THREE.CanvasTexture(c); beltTex.wrapS = beltTex.wrapT = THREE.RepeatWrapping; beltTex.repeat.set(6, 1);
  }
  return beltM ||= new THREE.MeshStandardMaterial({ map: beltTex, roughness: 0.85 });
}
export function beltTexture() { return beltTex; }

function staffMat(g, x) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshStandardMaterial({ color: 0x2f3236, ...surfaceMaps('rubber', 1, 1), roughness: 1 }));
  m.rotation.x = -Math.PI / 2; m.position.set(x, 0.006, -1); m.receiveShadow = true; g.add(m);
  const t = makeSprite('STAFF', 0.12, { bg: null, color: '#bfdbfe', size: 30 }); t.position.set(x, 0.1, -1.3); g.add(t);
}

// Merge static meshes of a group into one mesh per material. Objects in `exclude` (and their children) stay separate.
export function mergeStatic(group, exclude = new Set()) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const buckets = new Map(), keep = [];
  const skip = new Set();
  for (const o of exclude) o && o.traverse(c => skip.add(c));
  group.traverse(o => {
    if (o === group || skip.has(o)) return;
    if (!o.isMesh || o.material.map || o.material.transparent) { if (o.isMesh || o.isSprite) keep.push(o); return; }
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    const key = o.material.uuid + (o.castShadow ? 's' : '');
    if (!buckets.has(key)) buckets.set(key, { mat: o.material, shadow: o.castShadow, geos: [] });
    buckets.get(key).geos.push(g);
  });
  // re-parent kept objects directly under the group with their baked local transform
  const kept = keep.map(o => { const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld); return { o, m }; });
  const excluded = [...exclude].filter(Boolean).map(o => { const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld); return { o, m }; });
  group.clear();
  for (const b of buckets.values()) {
    const merged = mergeGeometries(b.geos, false); if (!merged) continue;
    const m = new THREE.Mesh(merged, b.mat); m.castShadow = b.shadow; m.receiveShadow = true;
    group.add(m);
  }
  for (const { o, m } of [...kept, ...excluded]) { o.removeFromParent(); m.decompose(o.position, o.quaternion, o.scale); group.add(o); }
  return group;
}

export function ghostify(obj, ok) {
  const m = new THREE.MeshBasicMaterial({ color: ok ? 0x22c55e : 0xef4444, transparent: true, opacity: 0.45, depthWrite: false });
  obj.traverse(o => { if (o.isMesh) { o.material = m; o.castShadow = false; } if (o.isSprite) o.visible = false; });
  obj.userData.ghostMat = m;
  return obj;
}

// ------------------------------------------------------------------ people: chunky low-poly "toy" figures
// Short bean-shaped bodies, big heads, stubby legs with big round shoes, thick arms ending in round mitts.
// Every body part (hips, upper/lower legs, torso, upper/lower arms, head) is ONE mesh merged from a few
// low-poly primitives with the colours baked into the vertices, and every person shares ONE flat-shaded
// matte material: about a dozen draw calls per person, shadows only from the body and legs.
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
// warm, a little more saturated than real life
const SKINS = [0xf6d2b5, 0xebba93, 0xdca277, 0xc78a5c, 0xa66d45, 0x80502f, 0x5c3722, 0xf9dfca];
const HAIRS = [0x2e1e13, 0x4d2e18, 0x734524, 0xa66c30, 0xdcab58, 0x1b1515, 0xa03c1d, 0xe6c47a];
const GREYS = [0xdcd8d2, 0xc7c2bb, 0xf0efea, 0xb9b4ad];
const TEES = [0xe4553e, 0xf1a43a, 0x3f8fd3, 0x4daf6c, 0x8c5fc8, 0xf2cf4a, 0xe8719e, 0x2eb0a3, 0xf4f0e7, 0x3b434f, 0xca473b, 0x6a90d9];
const KNITS = [0xdc908a, 0xa9c8a0, 0xe8c27b, 0xa1b7d9, 0xc89dd3, 0xd5b088, 0xb9574e, 0x8fb7b0];
const JEANS = [0x40609a, 0x36517d, 0x4c6da0, 0x2d3f5f];
const SLACKS = [0x3a3f48, 0x6b5944, 0x8c7b5e, 0x30402f, 0x4c3c55, 0x5c6571, 0x7a3e3a];
const SNEAKERS = [0xf4f2eb, 0xe4553e, 0x3f8fd3, 0x2b2b2e, 0xf2cf4a, 0x4daf6c];
const LEATHER = [0x2b221d, 0x5b3723, 0x7c4b2b, 0x1f1f24];
const BAGS = [0x7b4b2b, 0x2b2b2e, 0xc2553b, 0x5b6c8b, 0xdab26b, 0x8c5fc8];
const BRIGHT = [0xff7b59, 0x4fc2ea, 0xffcf55, 0xa1d569, 0xee5566, 0xad93ed, 0x2eb0a3];
const BLAZERS = [0x2b3344, 0x3c4048, 0x6c2b36, 0x30493a, 0x7b6b59, 0x1f2430];
const TWEED = [0x7b6b56, 0x4b4b49, 0x6c5b41, 0x5b4b3b, 0x3f4a55];

// the customer types: lookFromSeed picks one, then varies its colours, height, width and extras
const TYPES = {
  grandma: (r, p) => ({ female: true, elder: true, hair: p(GREYS), hairStyle: 'bun', glasses: 'big', jacket: p(KNITS), jacketStyle: 'cardigan', shirt: p([0xf5f0e5, 0xeccaca, 0xd9e3f0]), skirt: true, skirtLong: true, pants: p([0x6b4c6f, 0x4c5b7b, 0x7b5b49, 0x3f5b4d, 0x8b3c3c]), shoes: p(LEATHER), longSleeves: true, scale: 0.88 + r() * 0.06, width: 1.05 + r() * 0.13, belly: 0.2 + r() * 0.2, brow: -0.18, blush: true, hunch: 0.12, bag: r() < 0.45 ? p(BAGS) : null }),
  grandpa: (r, p) => ({ elder: true, hair: p(GREYS), hairStyle: 'rim', flatcap: r() < 0.6 ? p(TWEED) : null, jacket: r() < 0.5 ? p([0x8a7d68, 0x6b7a6b, 0x7a6a7f, 0x9a8a6a]) : null, jacketStyle: 'cardigan', shirt: p([0xeae5d9, 0xcad7e4, 0xd9caa9, 0xb5c4a8]), pants: p(SLACKS), shoes: p(LEATHER), longSleeves: true, beard: r() < 0.55 ? 'stache' : null, glasses: r() < 0.5 ? true : null, brow: 0.2, hunch: 0.1, scale: 0.9 + r() * 0.07, width: 1.0 + r() * 0.14, belly: 0.3 + r() * 0.25 }),
  teen: (r, p) => { const f = r() < 0.45; return { female: f, hood: true, shirt: p([...TEES, 0x55606e, 0x2b2b2e]), longSleeves: true, headphones: r() < 0.65 ? p(BRIGHT) : null, capBack: r() < 0.3 ? p(TEES) : null, hairStyle: f ? p(['long', 'ponytail', 'bob']) : p(['fringe', 'quiff', 'fringe']), pants: r() < 0.6 ? p(JEANS) : 0x2b2b2e, shoes: p(SNEAKERS), sole: 0xf4f2eb, scale: 0.92 + r() * 0.06, width: 0.9 + r() * 0.08, brow: 0.08, mouth: false }; },
  gym: (r, p) => ({ tank: true, chest: true, shirt: p([0x2b2b2e, 0xe4553e, 0x3f8fd3, 0xf4f0e7, 0x4daf6c, 0xf1a43a]), shorts: true, pants: p([0x2b2b2e, 0x3a3f48, 0x2d3f5f, 0x6c2b36]), shoes: p(SNEAKERS), sole: 0xf4f2eb, socks: 0xf4f2eb, hairStyle: 'buzz', headband: r() < 0.35 ? p(BRIGHT) : null, beard: r() < 0.3 ? 'full' : null, width: 1.2 + r() * 0.1, armT: 1.35, legT: 1.12, scale: 1.0 + r() * 0.08, belly: 0, brow: 0.25 }),
  business: (r, p) => { const f = r() < 0.5, suit = p(BLAZERS); return { female: f, jacket: suit, jacketStyle: 'blazer', shirt: p([0xf5f3ee, 0xd0e1f1, 0xf1dfdf, 0xe9e2f3]), skirt: f && r() < 0.6, pants: suit, shoes: p(LEATHER), longSleeves: true, phone: true, glasses: r() < 0.3 ? true : null, hairStyle: f ? p(['bob', 'long', 'bun']) : p(['short', 'quiff']), scale: 0.97 + r() * 0.08, width: 0.95 + r() * 0.1, belly: r() * 0.2, brow: 0.12, mouth: true }; },
  hipster: (r, p) => ({ beanie: p([0xc2553b, 0x4c5b3b, 0xe1a53b, 0x3b4b6b, 0x6b3b5b, 0x2b2b2e]), beanieSlouch: true, beard: 'big', glasses: r() < 0.5 ? 'round' : null, shirt: p([0xa9453b, 0x3f6c4b, 0x4c608b, 0x7b3c4b, 0xc28a3b]), longSleeves: true, pants: p(JEANS), shoes: p(LEATHER), hairStyle: 'short', bag: r() < 0.5 ? p([0xe9dcc0, 0x3b3b3b, 0x7b4b2b]) : null, scale: 0.98 + r() * 0.08, width: 0.95 + r() * 0.1, brow: 0.0 }),
  tourist: (r, p) => ({ sunhat: p([0xf1e3b7, 0xe9d7a1, 0xfaf8f0, 0xd9c08a]), hatBand: p(BRIGHT), camera: true, sunglasses: r() < 0.6, shirt: p([0xff8b5d, 0x4fc2ea, 0xffd75d, 0x70d4a9, 0xf27ca9, 0xffffff]), shorts: true, pants: p([0xd9c79f, 0x8c7b5e, 0x4c6da0, 0x6b8f5b]), socks: 0xf4f2eb, shoes: p(SNEAKERS), sole: 0xf4f2eb, backpack: r() < 0.5 ? p(BRIGHT) : null, belly: 0.3 + r() * 0.35, width: 1.05 + r() * 0.15, blush: r() < 0.5, hairStyle: 'short', scale: 0.95 + r() * 0.08, brow: -0.08, mouth: true }),
  runner: (r, p) => { const f = r() < 0.55; return { female: f, hairStyle: f ? 'ponytail' : p(['buzz', 'short']), headband: p(BRIGHT), tank: r() < 0.6, shirt: p(BRIGHT), shorts: true, pants: p([0x2b2b2e, 0x3b434f, 0x2d3f5f]), shoes: p([0xff7b59, 0x4fc2ea, 0xa1d569, 0xf4f2eb]), sole: 0xf4f2eb, socks: 0xf4f2eb, width: 0.88 + r() * 0.07, legT: 1.05, scale: 0.98 + r() * 0.08, belly: 0, brow: 0.1, blush: true }; },
  dad: (r, p) => ({ baby: true, babyHat: p([0xf7c7d1, 0xc0e1f7, 0xf7e8a7, 0xc9efd0]), carrier: p([0x3b434f, 0x6a90d9, 0x7b5b49, 0xca473b, 0x4c5b3b]), beard: r() < 0.5 ? 'full' : null, hairStyle: p(['short', 'short', 'rim', 'quiff']), glasses: r() < 0.3 ? true : null, shirt: p(TEES), pants: r() < 0.6 ? p(JEANS) : p(SLACKS), shoes: p(SNEAKERS), sole: 0xf4f2eb, belly: 0.3 + r() * 0.3, width: 1.05 + r() * 0.12, scale: 0.98 + r() * 0.07, brow: -0.12 }),
  kid: (r, p) => { const f = r() < 0.5; return { female: f, kid: true, cap: r() < 0.65 ? p(BRIGHT) : null, capBack: null, shirt: p([...BRIGHT, ...TEES.slice(0, 7)]), shorts: r() < 0.6, pants: r() < 0.5 ? p(JEANS) : p(BRIGHT), socks: 0xf4f2eb, shoes: p(SNEAKERS), sole: 0xf4f2eb, hairStyle: f ? p(['ponytail', 'bob', 'long']) : p(['fringe', 'short']), backpack: r() < 0.35 ? p(BRIGHT) : null, scale: 0.6 + r() * 0.12, headScale: 1.2, legT: 1.1, armT: 1.05, width: 0.95 + r() * 0.1, belly: r() * 0.3, blush: true, brow: -0.12, mouth: true }; },
  student: (r, p) => { const f = r() < 0.5; return { female: f, backpack: p([...BRIGHT, 0x2b2b2e, 0x3b4b6b]), glasses: r() < 0.5 ? (r() < 0.5 ? 'round' : true) : null, shirt: p([...KNITS, ...TEES]), longSleeves: r() < 0.7, pants: r() < 0.6 ? p(JEANS) : p(SLACKS), shoes: p(SNEAKERS), sole: 0xf4f2eb, headphones: r() < 0.2 ? p(BRIGHT) : null, hairStyle: f ? p(['bob', 'long', 'ponytail', 'bun']) : p(['fringe', 'quiff', 'short']), scale: 0.95 + r() * 0.07, width: 0.92 + r() * 0.1, brow: 0.0 }; },
  mom: (r, p) => ({ female: true, bag: r() < 0.7 ? p(BAGS) : null, hairStyle: p(['bob', 'long', 'ponytail', 'bun']), jacket: r() < 0.4 ? p(KNITS) : null, jacketStyle: 'cardigan', shirt: p(TEES), longSleeves: r() < 0.5, skirt: r() < 0.4, pants: r() < 0.5 ? p(JEANS) : p([...KNITS, ...SLACKS]), shoes: p([...LEATHER, ...SNEAKERS]), sunglasses: r() < 0.15, scale: 0.93 + r() * 0.06, width: 1.0 + r() * 0.12, belly: r() * 0.25, blush: r() < 0.3, brow: -0.05, mouth: true }),
};
const TYPE_W = { grandma: 1, grandpa: 1, teen: 1, gym: 0.8, business: 1, hipster: 0.9, tourist: 0.8, runner: 0.8, dad: 0.75, kid: 0.9, student: 1, mom: 1.1 };
export const PERSON_TYPES = Object.keys(TYPES);

export function lookFromSeed(seed) {
  const r = rng(seed);
  const p = (arr) => arr[Math.floor(r() * arr.length)];
  let pick = r() * Object.values(TYPE_W).reduce((a, b) => a + b, 0), type = 'mom';
  for (const [t, w] of Object.entries(TYPE_W)) { if ((pick -= w) < 0) { type = t; break; } }
  const base = { type, skin: p(SKINS), hair: p(HAIRS), shoes: p(SNEAKERS), sole: null, hairStyle: 'short', width: 0.95 + r() * 0.15, scale: 0.95 + r() * 0.1, belly: r() * 0.3, brow: 0, mouth: r() < 0.6, beard: null, glasses: null, bag: null, jacket: null, hat: null, cap: null, longSleeves: false, skirt: false };
  return { ...base, ...TYPES[type](r, p) };
}

// ------------------------------------------------------------------ building blocks
let toyMat = null;
function toyMaterial() { return toyMat ||= new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.86, metalness: 0 }); }
const BASES = new Map();
function base(key, make) {
  let g = BASES.get(key);
  if (!g) { g = make(); if (g.index) g = g.toNonIndexed(); for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); BASES.set(key, g); }
  return g;
}
const BALL = () => base('ball', () => new THREE.SphereGeometry(1, 10, 7));
const BALL_S = () => base('ballS', () => new THREE.SphereGeometry(1, 7, 5));
const DOME = () => base('dome', () => new THREE.SphereGeometry(1, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2));
const CYL = () => base('cyl', () => new THREE.CylinderGeometry(1, 1, 1, 8));
const CYL12 = () => base('cyl12', () => new THREE.CylinderGeometry(1, 1, 1, 12));
const BOX = () => base('box', () => new THREE.BoxGeometry(1, 1, 1));
const RING = () => base('ring', () => new THREE.TorusGeometry(1, 0.22, 4, 12));
const ARC = () => base('arc', () => new THREE.TorusGeometry(1, 0.1, 4, 10, Math.PI));
// the body outline (radius by height, for a width of 1); the body, apron and jacket details follow it
const BODY_PTS = [[0.0, 0.05], [0.235, 0.05], [0.262, 0.1], [0.272, 0.2], [0.268, 0.3], [0.25, 0.39], [0.222, 0.47], [0.17, 0.54], [0.09, 0.59], [0.0, 0.61]];
function bodyR(y) {
  for (let i = 1; i < BODY_PTS.length; i++) { const [r1, y1] = BODY_PTS[i]; if (y <= y1) { const [r0, y0] = BODY_PTS[i - 1]; return r0 + (r1 - r0) * (y - y0) / ((y1 - y0) || 1); } }
  return 0;
}
const lathe = (pts, segs, phi0 = 0, phiLen = Math.PI * 2) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), segs, phi0, phiLen);
const BODY = () => base('body', () => lathe(BODY_PTS, 10));
const PELVIS = () => base('pelvis', () => lathe([[0.0, -0.1], [0.16, -0.1], [0.222, -0.065], [0.25, 0.0], [0.256, 0.07], [0.25, 0.12]], 10));
const SKIRT = (long) => base('skirt' + long, () => lathe([[0.24, 0.12], [0.262, 0.05], [0.29, -0.08], [0.315, long ? -0.3 : -0.2], [0.27, long ? -0.31 : -0.21]].reverse(), 10));
// a strip of cloth on the body surface: from height y0 to y1, k times the body radius, around the front
function band(y0, y1, k, phi = Math.PI) {
  const segs = Math.max(2, Math.ceil(phi * 2 / (Math.PI / 10))); // twice as fine as the body: the facets never poke through
  return base(`band${y0}|${y1}|${k}|${phi}`, () => {
    const pts = []; for (let i = 0; i <= 4; i++) { const y = y0 + (y1 - y0) * i / 4; pts.push([bodyR(y) * k, y]); }
    return lathe(pts, segs, -phi, phi * 2);
  });
}
const _o = new THREE.Object3D(), _c = new THREE.Color(), _hsl = { h: 0, s: 0, l: 0 };
// collects coloured pieces and merges them into one mesh
class Kit {
  constructor() { this.parts = []; }
  add(geo, color, pos, scl = 1, rot = null) {
    _o.position.set(pos[0], pos[1], pos[2]);
    if (typeof scl === 'number') _o.scale.setScalar(scl); else _o.scale.set(scl[0], scl[1], scl[2]);
    if (rot) _o.rotation.set(rot[0], rot[1], rot[2]); else _o.rotation.set(0, 0, 0);
    _o.updateMatrix();
    const g = geo.clone().applyMatrix4(_o.matrix);
    _c.setHex(color).getHSL(_hsl); _c.setHSL(_hsl.h, Math.min(1, _hsl.s * 1.22), _hsl.l * (_hsl.l > 0.8 ? 0.94 : 0.97)); // toy colours: a little richer than real life
    const n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = _c.r; a[i * 3 + 1] = _c.g; a[i * 3 + 2] = _c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    this.parts.push(g);
    return this;
  }
  mesh(parent, shadow = false) {
    if (!this.parts.length) return null;
    const m = new THREE.Mesh(mergeGeometries(this.parts), toyMaterial());
    for (const p of this.parts) p.dispose();
    this.parts = [];
    m.castShadow = shadow; m.receiveShadow = true;
    m.userData.owned = m.userData.ownGeo = m.userData.sharedMat = true; // the geometry is this person's, the material is everyone's
    parent.add(m); return m;
  }
}
const shade = (hex, k) => { _c.setHex(hex); return new THREE.Color(Math.min(1, _c.r * k), Math.min(1, _c.g * k), Math.min(1, _c.b * k)).getHex(); };
const HIP_Y = 0.545, SHOULDER_Y = 0.47, NECK_Y = 0.56, UPPER = 0.18, LOWER = 0.2;
// customer extras a staff member or a player never wears (their look comes from lookFromSeed too)
const NOT_AT_WORK = { hood: false, headphones: null, capBack: null, flatcap: null, beanie: null, sunhat: null, headband: null, camera: false, baby: false, phone: false, backpack: null, tank: false, shorts: false, chest: false, skirt: false, sunglasses: false, kid: false, headScale: 1, armT: 1, legT: 1, hunch: 0, jacketStyle: null };

export function makeCharacter(look) {
  const L = look.uniform ? { ...look, ...NOT_AT_WORK } : look;
  const g = new THREE.Group();
  const root = new THREE.Group(); g.add(root);
  const sc = L.scale || 1; root.scale.setScalar(sc);
  const W = Math.max(0.85, Math.min(1.32, L.width || 1)), belly = L.belly || 0;
  const zs = 0.8 + (W - 1) * 0.45 + belly * 0.24; // body depth: the belly makes it rounder
  const aT = L.armT || 1, lT = L.legT || 1, hs = L.headScale || (L.kid ? 1.2 : 1);
  const skin = L.skin ?? 0xebba93, hair = L.hair ?? 0x4d2e18, top = L.shirt ?? 0x3f8fd3, pantsC = L.pants ?? 0x40609a;
  const bodyC = L.jacket ?? top, shoeC = L.shoes ?? 0x2b2b2e, soleC = L.sole ?? shade(shoeC, 0.6);
  const sleeveC = L.tank ? skin : bodyC, foreC = L.jacket || L.longSleeves ? bodyC : skin, mitt = L.gloves ?? skin;
  const frontZ = (y, x = 0) => zs * Math.sqrt(Math.max(0, bodyR(y) ** 2 - (x / W) ** 2));
  const P = {};
  g.userData.hipY = HIP_Y;
  const hips = new THREE.Group(); hips.position.y = HIP_Y; root.add(hips); P.hips = hips;

  // hips: trousers (or a skirt)
  const hk = new Kit();
  hk.add(PELVIS(), pantsC, [0, 0, 0], [W, 1, zs]);
  if (L.skirt) hk.add(SKIRT(!!L.skirtLong), pantsC, [0, 0, 0], [W, 1, zs]);
  if (L.belt) { hk.add(band(0.06, 0.11, 1.03), L.belt, [0, 0, 0], [W, 1, zs]); hk.add(BOX(), 0xd9b44a, [0, 0.085, frontZ(0.085) * 1.03 + 0.008], [0.07, 0.05, 0.02]); }
  hk.mesh(hips, true);

  // legs: short and thick, big round shoes
  const legC = L.shorts || L.skirt ? skin : pantsC;
  for (const side of [-1, 1]) {
    const leg = new THREE.Group(); leg.position.set(side * 0.12 * W, -0.04, 0); hips.add(leg);
    const uk = new Kit();
    uk.add(BALL(), L.skirt ? skin : pantsC, [0, 0, 0], 0.088 * lT);
    uk.add(CYL(), L.skirt && !L.shorts ? skin : pantsC, [0, -0.1, 0], [0.086 * lT, 0.2, 0.086 * lT]);
    if (L.shorts) uk.add(CYL(), pantsC, [0, -0.06, 0], [0.098 * lT, 0.14, 0.098 * lT]); // the short leg of the shorts
    uk.mesh(leg, true);
    const knee = new THREE.Group(); knee.position.y = -0.2; leg.add(knee);
    const kk = new Kit();
    kk.add(BALL(), legC, [0, 0, 0], 0.082 * lT);
    kk.add(CYL(), legC, [0, -0.08, 0], [0.079 * lT, 0.16, 0.079 * lT]);
    if (L.socks) kk.add(CYL(), L.socks, [0, -0.15, 0], [0.084 * lT, 0.06, 0.084 * lT]);
    kk.add(BALL(), shoeC, [0, -0.228, 0.045], [0.112, 0.08, 0.168]);
    kk.add(BOX(), soleC, [0, -0.29, 0.045], [0.21, 0.03, 0.31]);
    kk.mesh(knee, true);
    P[side < 0 ? 'legL' : 'legR'] = leg; P[side < 0 ? 'kneeL' : 'kneeR'] = knee;
  }

  // torso: a bean, wider at the bottom
  const torso = new THREE.Group(); hips.add(torso); P.torso = torso;
  const tk = new Kit();
  tk.add(BODY(), bodyC, [0, 0, 0], [W, 1, zs]);
  if (L.chest) tk.add(BALL(), bodyC, [0, 0.42, 0.01], [0.285 * W, 0.15, 0.2]); // broad gym chest
  tk.add(CYL(), skin, [0, 0.6, 0], [0.095, 0.06, 0.09]); // neck
  if (L.jacket) { // an open jacket shows the shirt down the front
    tk.add(band(0.14, 0.57, 1.012, 0.2, 2), top, [0, 0, 0], [W, 1, zs]);
    if (L.jacketStyle === 'blazer') { tk.add(band(0.36, 0.56, 1.025, 0.32, 4), shade(bodyC, 0.82), [0, 0, 0], [W, 1, zs]); tk.add(band(0.36, 0.56, 1.03, 0.2, 2), top, [0, 0, 0], [W, 1, zs]); }
    else for (const y of [0.18, 0.28, 0.38]) tk.add(BALL_S(), 0xf1e6cf, [0.06 * W, y, frontZ(y, 0.06 * W) + 0.01], 0.016);
  }
  if (L.hood) { // hoodie: front pocket, hood lying on the back, two strings
    tk.add(band(0.1, 0.24, 1.022, 0.55, 4), shade(top, 0.86), [0, 0, 0], [W, 1, zs]);
    tk.add(BALL(), shade(top, 0.9), [0, 0.55, -0.12 * zs], [0.2 * W, 0.11, 0.13]);
    for (const sd of [-1, 1]) tk.add(CYL(), 0xf4f2eb, [sd * 0.045, 0.46, frontZ(0.46, 0.045) + 0.01], [0.008, 0.12, 0.008]);
  }
  if (L.apron) { // bib apron: skirt part, bib, neck straps, waist tie and a name tag
    tk.add(band(0.06, 0.33, 1.035, 1.05, 6), L.apron, [0, 0, 0], [W, 1, zs]);
    tk.add(band(0.31, 0.5, 1.04, 0.5, 3), L.apron, [0, 0, 0], [W, 1, zs]);
    tk.add(band(0.29, 0.33, 1.045, Math.PI, 10), L.apron, [0, 0, 0], [W, 1, zs]);
    for (const sd of [-1, 1]) tk.add(BOX(), L.apron, [sd * 0.09 * W, 0.535, 0.08 * zs], [0.03, 0.12, 0.02], [-0.5, 0, sd * -0.3]);
    tk.add(BOX(), 0xf6f3ea, [-0.07 * W, 0.42, frontZ(0.42, 0.07 * W) * 1.04 + 0.006], [0.07, 0.04, 0.01]);
  }
  if (L.badge && !L.apron) tk.add(BOX(), L.badge, [0.08 * W, 0.43, frontZ(0.43, 0.08 * W) + 0.006], [0.055, 0.045, 0.012]);
  if (L.badge && L.apron) tk.add(BOX(), L.badge, [0.07 * W, 0.44, frontZ(0.44, 0.07 * W) * 1.04 + 0.006], [0.04, 0.03, 0.01]);
  if (L.radio) tk.add(BOX(), 0x222428, [-0.13 * W, 0.47, frontZ(0.47, 0.13 * W) + 0.02], [0.05, 0.08, 0.03]);
  if (L.bag) { // cross-body bag: strap over the shoulder, bag on the hip
    tk.add(BOX(), shade(L.bag, 0.8), [0.02, 0.34, frontZ(0.34) + 0.012], [0.035, 0.62, 0.02], [0, 0, 0.72]);
    tk.add(BOX(), L.bag, [0.27 * W + 0.02, 0.12, 0.02], [0.09, 0.2, 0.25]);
  }
  if (L.backpack) {
    tk.add(BOX(), L.backpack, [0, 0.33, -frontZ(0.33) - 0.06], [0.32 * W, 0.34, 0.15]);
    tk.add(BOX(), shade(L.backpack, 0.8), [0, 0.24, -frontZ(0.33) - 0.14], [0.22 * W, 0.14, 0.05]);
    for (const sd of [-1, 1]) tk.add(BOX(), shade(L.backpack, 0.8), [sd * 0.11 * W, 0.4, frontZ(0.4, 0.11 * W) + 0.008], [0.035, 0.24, 0.02]);
  }
  if (L.camera) {
    const z = frontZ(0.36) + 0.04;
    tk.add(BOX(), 0x26282c, [0, 0.36, z], [0.14, 0.09, 0.07]);
    tk.add(CYL(), 0x3b3e44, [0, 0.36, z + 0.05], [0.032, 0.05, 0.032], [Math.PI / 2, 0, 0]);
    for (const sd of [-1, 1]) tk.add(BOX(), 0x26282c, [sd * 0.08, 0.47, frontZ(0.47, 0.08) + 0.02], [0.018, 0.2, 0.015], [0, 0, sd * 0.45]);
  }
  if (L.baby) { // a baby in a carrier on the chest
    const z = frontZ(0.3) + 0.05, cc = L.carrier ?? 0x3b434f;
    tk.add(BOX(), cc, [0, 0.29, z], [0.26, 0.24, 0.1]);
    for (const sd of [-1, 1]) tk.add(BOX(), cc, [sd * 0.11 * W, 0.47, frontZ(0.47, 0.11 * W) + 0.01], [0.04, 0.2, 0.025]);
    tk.add(BALL(), skin, [0, 0.47, z + 0.02], 0.1);
    tk.add(DOME(), L.babyHat ?? 0xf7c7d1, [0, 0.49, z + 0.015], [0.105, 0.09, 0.105], [-0.3, 0, 0]);
    for (const sd of [-1, 1]) tk.add(BALL_S(), skin, [sd * 0.12, 0.33, z + 0.04], 0.04);
  }
  tk.mesh(torso, true);

  // arms: thick, ending in round mitts
  for (const side of [-1, 1]) {
    const sh = new THREE.Group(); sh.position.set(side * (0.222 * W + 0.05 * aT), SHOULDER_Y, 0); torso.add(sh);
    const ak = new Kit();
    ak.add(BALL(), sleeveC, [0, 0, 0], 0.078 * aT);
    ak.add(CYL(), sleeveC, [0, -0.09, 0], [0.07 * aT, 0.18, 0.07 * aT]);
    ak.mesh(sh);
    const el = new THREE.Group(); el.position.y = -UPPER; sh.add(el);
    const ek = new Kit();
    ek.add(BALL(), foreC, [0, 0, 0], 0.066 * aT);
    ek.add(CYL(), foreC, [0, -0.07, 0], [0.064 * aT, 0.12, 0.064 * aT]);
    if (L.jacket || L.longSleeves) ek.add(CYL(), shade(foreC, 0.88), [0, -0.13, 0], [0.07 * aT, 0.035, 0.07 * aT]); // cuff
    ek.add(BALL(), mitt, [0, -LOWER, 0.005], [0.088 * aT, 0.094 * aT, 0.082 * aT]);
    if (L.phone && side < 0) ek.add(BOX(), 0x1e2126, [0, -0.215, 0.085], [0.07, 0.12, 0.016], [-0.25, 0, 0]);
    ek.mesh(el);
    P[side < 0 ? 'armL' : 'armR'] = sh; P[side < 0 ? 'elbowL' : 'elbowR'] = el;
  }

  // head: big and round; a simple face that reads from a high camera
  const head = new THREE.Group(); head.position.y = NECK_Y; torso.add(head); P.head = head;
  const K = new Kit();
  const H = (geo, color, off, scl = 1, rot = null) => K.add(geo, color, [off[0] * hs, (0.23 + off[1]) * hs, off[2] * hs], typeof scl === 'number' ? scl * hs : scl.map(v => v * hs), rot);
  H(BALL(), skin, [0, 0, 0], [0.235, 0.215, 0.215]);
  H(BALL(), skin, [0, -0.06, 0.01], [0.222, 0.15, 0.2]); // round cheeks and jaw
  for (const sd of [-1, 1]) H(BALL_S(), skin, [sd * 0.226, -0.005, -0.005], [0.04, 0.055, 0.03]);
  for (const sd of [-1, 1]) { // oval eyes with a light dot, thick brows that show the mood
    H(BALL_S(), 0x1d1712, [sd * 0.075, 0.02, 0.196], [0.03, 0.042, 0.017]);
    H(BALL_S(), 0xffffff, [sd * 0.075 + 0.009, 0.036, 0.211], 0.009);
    const b = L.brow || 0;
    H(BOX(), shade(hair, 0.72), [sd * 0.078, 0.08 + (b < 0 ? -b * 0.03 : 0), 0.19], [0.078, 0.024, 0.024], [0, sd * 0.28, sd * b]);
  }
  H(BALL_S(), shade(skin, 0.93), [0, -0.022, 0.212], 0.034); // a small round nose
  if (L.blush) for (const sd of [-1, 1]) H(BALL_S(), 0xf0938a, [sd * 0.13, -0.045, 0.168], [0.036, 0.02, 0.012]);
  if (L.mouth && !L.beard) H(BOX(), 0x6b2b24, [0, -0.086, 0.205], [L.kid ? 0.045 : 0.05, 0.014, 0.012]);
  // hair: chunky, simple shapes
  const style = L.chef || L.hairnet || L.beanie || L.hood && false ? 'under' : L.hairStyle || 'short';
  const cap = () => { H(DOME(), hair, [0, 0.03, -0.012], [0.25, 0.2, 0.236], [-0.25, 0, 0]); H(BALL(), hair, [0, -0.02, -0.055], [0.226, 0.155, 0.2]); };
  if (style === 'under') H(BALL(), hair, [0, -0.03, -0.07], [0.22, 0.14, 0.18]); // only the back shows
  else if (style === 'buzz') { H(DOME(), hair, [0, 0.03, -0.01], [0.242, 0.19, 0.228], [-0.2, 0, 0]); H(BALL(), hair, [0, -0.02, -0.05], [0.222, 0.14, 0.195]); }
  else if (style === 'rim') { for (const sd of [-1, 1]) H(BALL(), hair, [sd * 0.205, -0.01, -0.06], [0.045, 0.07, 0.11]); H(BALL(), hair, [0, -0.01, -0.175], [0.16, 0.075, 0.065]); }
  else {
    cap();
    if (style === 'fringe' || style === 'bob' || style === 'long') H(BALL(), hair, [0, 0.14, 0.15], [0.17, 0.055, 0.085], [0.45, 0, 0]);
    if (style === 'quiff') H(BALL(), hair, [0.03, 0.19, 0.1], [0.13, 0.075, 0.11], [0.3, 0, 0]);
    if (style === 'bob' || style === 'long') {
      for (const sd of [-1, 1]) H(BALL(), hair, [sd * 0.2, -0.06, -0.02], [0.075, 0.17, 0.15]);
      H(BALL(), hair, style === 'long' ? [0, -0.13, -0.12] : [0, -0.06, -0.12], style === 'long' ? [0.22, 0.25, 0.12] : [0.22, 0.18, 0.12]);
    }
    if (style === 'bun') H(BALL(), hair, [0, 0.19, -0.11], 0.085);
    if (style === 'ponytail') { H(BALL_S(), L.headband ?? shade(hair, 0.6), [0, 0.08, -0.215], 0.035); H(BALL(), hair, [0, 0.03, -0.285], [0.075, 0.09, 0.075]); }
  }
  // beards
  if (L.beard === 'full' || L.beard === 'big') {
    const big = L.beard === 'big';
    H(BALL(), hair, [0, big ? -0.12 : -0.1, 0.08], big ? [0.2, 0.165, 0.15] : [0.2, 0.135, 0.15]);
    H(BALL_S(), shade(hair, 0.9), [0, -0.058, 0.2], [0.075, 0.026, 0.035]);
  } else if (L.beard === 'stache') H(BALL_S(), hair, [0, -0.058, 0.205], [0.08, 0.028, 0.035]);
  // glasses
  if (L.glasses) {
    const big = L.glasses === 'big', rr = big ? 0.06 : L.glasses === 'round' ? 0.05 : 0.046, fc = big ? 0x5b3b2b : 0x1e1e22;
    for (const sd of [-1, 1]) { H(RING(), fc, [sd * 0.077, 0.02, 0.214], [rr, rr * (big ? 0.95 : 0.85), rr]); H(BOX(), fc, [sd * 0.2, 0.03, 0.12], [0.012, 0.014, 0.16], [0, sd * 0.35, 0]); }
    H(BOX(), fc, [0, 0.03, 0.218], [0.04, 0.012, 0.012]);
  }
  if (L.sunglasses) { for (const sd of [-1, 1]) H(CYL(), 0x15171b, [sd * 0.075, 0.02, 0.212], [0.052, 0.012, 0.043], [Math.PI / 2, 0, 0]); H(BOX(), 0x15171b, [0, 0.03, 0.218], [0.05, 0.012, 0.012]); }
  // hats
  if (L.cap || L.capBack) { // baseball cap (a guard's has a gold badge)
    const c = L.cap || L.capBack, back = !L.cap;
    H(DOME(), c, [0, 0.05, 0], [0.25, 0.17, 0.245], [-0.1, 0, 0]);
    H(BOX(), shade(c, 0.85), [0, 0.07, back ? -0.27 : 0.27], [0.24, 0.022, 0.17], [back ? -0.12 : 0.12, 0, 0]);
    H(BALL_S(), shade(c, 0.85), [0, 0.22, 0], 0.022);
    if (L.badge && L.belt) H(BALL_S(), 0xe9c84a, [0, 0.13, 0.235], [0.035, 0.04, 0.012]);
  }
  if (L.visor) { H(CYL12(), L.visor, [0, 0.1, 0], [0.242, 0.055, 0.226]); H(BOX(), shade(L.visor, 0.85), [0, 0.085, 0.27], [0.25, 0.02, 0.15], [0.15, 0, 0]); }
  if (L.flatcap) { H(DOME(), L.flatcap, [0, 0.08, 0.02], [0.262, 0.12, 0.262], [0.15, 0, 0]); H(BOX(), shade(L.flatcap, 0.85), [0, 0.085, 0.26], [0.22, 0.02, 0.1], [0.25, 0, 0]); }
  if (L.beanie) {
    H(DOME(), L.beanie, [0, 0.045, -0.01], [0.252, 0.26, 0.242], [-0.15, 0, 0]);
    H(CYL12(), shade(L.beanie, 0.85), [0, 0.07, 0], [0.252, 0.065, 0.238]);
    if (L.beanieSlouch) H(BALL(), L.beanie, [0, 0.2, -0.13], [0.15, 0.12, 0.13]);
  }
  if (L.sunhat) { H(CYL12(), L.sunhat, [0, 0.11, 0], [0.38, 0.022, 0.38]); H(CYL12(), L.sunhat, [0, 0.18, 0], [0.2, 0.13, 0.2]); H(CYL12(), L.hatBand ?? 0xc2553b, [0, 0.14, 0], [0.205, 0.035, 0.205]); }
  if (L.hat) { H(CYL12(), L.hat, [0, 0.18, 0], [0.2, 0.14, 0.19]); H(CYL12(), L.hat, [0, 0.11, 0], [0.3, 0.02, 0.29]); H(CYL12(), shade(L.hat, 0.6), [0, 0.13, 0], [0.205, 0.03, 0.195]); }
  if (L.chef) { // tall white toque
    H(CYL12(), 0xf7f7f2, [0, 0.13, 0], [0.235, 0.09, 0.225]);
    H(CYL12(), 0xf7f7f2, [0, 0.25, 0], [0.21, 0.2, 0.2]);
    for (const [x, z] of [[-0.08, 0.06], [0.08, 0.06], [-0.08, -0.06], [0.08, -0.06]]) H(BALL(), 0xf7f7f2, [x, 0.38, z], 0.12);
    H(BALL(), 0xf7f7f2, [0, 0.42, 0], 0.13);
  }
  if (L.hairnet) { H(DOME(), 0xeef0f2, [0, 0.02, -0.01], [0.268, 0.25, 0.258], [-0.12, 0, 0]); H(CYL12(), 0xdfe2e6, [0, 0.03, -0.01], [0.262, 0.03, 0.252]); for (const sd of [-1, 1]) H(BALL_S(), 0xeef0f2, [sd * 0.12, 0.2, -0.05], 0.09); }
  if (L.bandana) { H(DOME(), L.bandana, [0, 0.04, -0.01], [0.25, 0.2, 0.24], [-0.25, 0, 0]); H(BALL_S(), shade(L.bandana, 0.85), [0, 0.05, -0.24], 0.045); H(BOX(), L.bandana, [0, -0.03, -0.25], [0.05, 0.1, 0.02], [0.2, 0, 0]); }
  if (L.headband) H(CYL12(), L.headband, [0, 0.1, 0], [0.244, 0.042, 0.228]);
  if (L.headphones) { H(ARC(), 0x2b2b2e, [0, 0.0, 0], [0.252, 0.27, 0.252]); for (const sd of [-1, 1]) H(CYL12(), L.headphones, [sd * 0.24, 0.0, 0], [0.078, 0.06, 0.078], [0, 0, Math.PI / 2]); }
  if (L.headset) { H(ARC(), 0x2b2b2e, [0, 0.0, 0], [0.245, 0.26, 0.245]); H(CYL12(), 0x2b2b2e, [-0.235, 0.0, 0], [0.06, 0.04, 0.06], [0, 0, Math.PI / 2]); H(BOX(), 0x2b2b2e, [-0.19, -0.07, 0.12], [0.012, 0.012, 0.17], [0, -0.55, 0]); H(BALL_S(), 0x2b2b2e, [-0.13, -0.09, 0.19], 0.02); }
  K.mesh(head);
  P.mouth = new THREE.Object3D(); P.mouth.position.set(0, (0.23 - 0.086) * hs, 0.205 * hs); head.add(P.mouth);

  // where things are held: boxes in front at waist height, the shopping basket in the right hand
  const hold = new THREE.Group(); hold.position.set(0, 1.02, 0.42); root.add(hold); P.hold = hold;
  const sideHold = new THREE.Group(); sideHold.position.set(0.34 * W, 0.47, 0.22); root.add(sideHold); P.side = sideHold;
  g.userData.parts = P;
  g.userData.scale = sc;
  g.userData.handY = -LOWER; // the mitt, on the forearm (elbow) group
  g.userData.hunch = L.hunch || 0;
  g.userData.phase = Math.random() * 6;
  g.userData.spring = { L: [0, 0, 0.2, 0], R: [0, 0, 0.2, 0] }; // shoulder pitch, its speed, splay, its speed
  return g;
}

// two-bone arm reaching for a point (in the person's own space, metres): shoulder pitch and elbow bend
const SH_Y = HIP_Y + SHOULDER_Y;
function reach(ty, tz) {
  let dy = ty - SH_Y, dz = tz, d = Math.hypot(dy, dz);
  const dmax = UPPER + LOWER - 0.002, dmin = 0.06;
  if (d > dmax) { dy *= dmax / d; dz *= dmax / d; d = dmax; }
  if (d < dmin) { dy *= dmin / (d || 1); dz *= dmin / (d || 1); d = dmin; }
  const phiT = Math.atan2(dz, -dy);
  const a = Math.acos(Math.max(-1, Math.min(1, (UPPER * UPPER + d * d - LOWER * LOWER) / (2 * UPPER * d))));
  const phiU = phiT - a;
  const ey = -UPPER * Math.cos(phiU), ez = UPPER * Math.sin(phiU);
  const phiF = Math.atan2(dz - ez, -(dy - ey));
  return [-phiU, -(phiF - phiU)];
}
const clamp01 = (v) => Math.max(0, Math.min(1, v));

// pose: 'walk' | 'carry' | 'truck' | 'cart' | 'basket' | 'work' | 'clean' | 'mop' | 'wave' | 'point' | 'thumbs' | 'shrug' | 'clap' | 'nod'
// Bouncy toy walk: the body waddles from side to side, squashes when a foot lands and stretches between
// steps, the arms swing on springs (so they trail the body) and the head bobs.
export function animateCharacter(ch, dt, moving, pose, speed = 1) {
  const P = ch.userData.parts; if (!P) return;
  const U = ch.userData; dt = Math.min(Math.max(dt, 0), 0.1);
  U.phase += dt * (moving ? 7.6 * speed : 1.5);
  const ph = U.phase, st = moving ? Math.sin(ph) : 0, up = moving ? Math.abs(Math.cos(ph)) : 0;
  const sc = U.scale || 1;
  // legs: short stompy steps, the lifted foot bends at the knee
  P.legL.rotation.x = st * 0.62; P.legR.rotation.x = -st * 0.62;
  P.legL.rotation.z = 0; P.legR.rotation.z = 0;
  P.kneeL.rotation.x = moving ? 0.1 + 0.95 * Math.max(0, Math.sin(ph + 1.7)) : 0.02;
  P.kneeR.rotation.x = moving ? 0.1 + 0.95 * Math.max(0, Math.sin(ph + 1.7 + Math.PI)) : 0.02;
  // waddle: the weight rocks over the standing leg, the body pops up between steps
  const rock = moving ? -Math.cos(ph) * 0.085 : 0;
  P.hips.rotation.z = rock; P.hips.position.x = moving ? Math.cos(ph) * 0.028 : 0;
  P.hips.position.y = (U.hipY || HIP_Y) + (moving ? up * 0.045 - 0.012 : 0);
  // squash when a foot lands, stretch in between; breathing when standing
  const s = moving ? (up - 0.5) * 0.09 : Math.sin(ph * 1.3) * 0.012;
  P.torso.scale.set(1 - s * 0.45, 1 + s, 1 - s * 0.45);
  P.torso.rotation.y = st * 0.08; P.torso.rotation.z = -rock * 0.35;
  P.torso.rotation.x = (U.hunch || 0) + (pose === 'cart' ? 0.12 : pose === 'truck' ? 0.08 : moving ? 0.05 : 0);
  // arm targets: [pitch, splay outwards, elbow]
  let l = [-st * 0.7, 0.22 + up * 0.05, -0.3 - (moving ? 0.15 : 0)], r = [st * 0.7, 0.22 + up * 0.05, -0.3 - (moving ? 0.15 : 0)];
  const ik = (ty, tz, out) => { const [a, e] = reach(ty / sc, tz / sc); return [a, out, e]; };
  if (pose === 'carry') { l = ik(0.98, 0.36, 0.04); r = ik(0.98, 0.36, 0.04); }
  else if (pose === 'truck') { l = ik(1.06, 0.4, 0.1); r = ik(1.06, 0.4, 0.1); }
  else if (pose === 'cart') { l = ik(1.04, 0.3, 0.06); r = ik(1.04, 0.3, 0.06); }
  else if (pose === 'basket') { const [a, e] = reach(0.8, 0.22); r = [a, 0.12, e]; }
  else if (pose === 'work') { const w = Math.sin(ph * 5) * 0.045; l = ik(0.93 + w, 0.33, 0.06); r = ik(0.93 - w, 0.33, 0.06); }
  else if (pose === 'clean' || pose === 'mop') { const w = pose === 'clean' ? Math.sin(ph * 6) * 0.05 : 0; l = ik(0.8 + w, 0.3, -0.45); r = ik(0.92 + w, 0.3, 0.02); } // both hands on the mop handle
  else if (pose === 'wave') r = [-2.75, 0.38 + Math.sin(ph * 7) * 0.12, -0.35 + Math.sin(ph * 7) * 0.45];
  else if (pose === 'point') r = [-1.45, 0.1, -0.05];
  else if (pose === 'thumbs') r = [-0.85, 0.25, -1.25];
  else if (pose === 'shrug') { l = [-0.15, 0.75, -1.5]; r = [-0.15, 0.75, -1.5]; }
  else if (pose === 'clap') { const c = Math.abs(Math.sin(ph * 8)) * 0.3; l = [-1.15, -0.66 + c, -0.4]; r = [-1.15, -0.66 + c, -0.4]; }
  // knocked over: everything goes floppy (soft springs, limbs thrown out, wobbling as they settle)
  const rag = U.rag, rk = rag ? clamp01(rag.k) : 0;
  if (rk > 0) {
    const t = rag.t || 0, j = Math.exp(-t * 2.2), fl = (f, a) => Math.sin(t * f + a) * j;
    l = [-0.5 + fl(11, 0) * 0.8, 1.2 + fl(7, 1) * 0.3, -0.2 - Math.abs(fl(9, 2)) * 0.8];
    r = [-0.2 + fl(10, 3) * 0.8, 1.3 + fl(8, 4) * 0.3, -0.3 - Math.abs(fl(12, 5)) * 0.8];
  }
  // shoulders follow their targets on springs: the arms trail the body and overshoot a little
  const K = rk > 0 ? 60 : 170, D = rk > 0 ? 7 : 16;
  const sp = U.spring || (U.spring = { L: [0, 0, 0.2, 0], R: [0, 0, 0.2, 0] });
  for (const [S, tgt] of [[sp.L, l], [sp.R, r]]) {
    let left = dt;
    while (left > 1e-5) { const h = Math.min(left, 1 / 120); S[1] += (K * (tgt[0] - S[0]) - D * S[1]) * h; S[0] += S[1] * h; S[3] += (K * (tgt[1] - S[2]) - D * S[3]) * h; S[2] += S[3] * h; left -= h; }
  }
  const ek = 1 - Math.exp(-dt * 16);
  P.armL.rotation.x = sp.L[0]; P.armL.rotation.z = -sp.L[2]; P.elbowL.rotation.x += (l[2] - P.elbowL.rotation.x) * ek;
  P.armR.rotation.x = sp.R[0]; P.armR.rotation.z = sp.R[2]; P.elbowR.rotation.x += (r[2] - P.elbowR.rotation.x) * ek;
  // head: bobs with the steps, looks around a little when standing
  P.head.rotation.x = moving ? Math.cos(ph * 2) * 0.05 - 0.02 : 0;
  P.head.rotation.y = moving ? -st * 0.05 : Math.sin(ph * 0.4) * 0.18;
  P.head.rotation.z = -rock * 0.6;
  if (pose === 'work' || pose === 'clean') P.head.rotation.x = 0.25;
  else if (pose === 'nod') P.head.rotation.x = Math.abs(Math.sin(ph * 4)) * 0.35;
  else if (pose === 'shrug') { P.head.rotation.z = 0.18; P.head.rotation.x = -0.08; }
  if (rk > 0) { // legs splay, knees and head flop
    const t = rag.t || 0, j = Math.exp(-t * 2.2), fl = (f, a) => Math.sin(t * f + a) * j;
    const mix = (a, b) => a + (b - a) * rk;
    P.legL.rotation.x = mix(P.legL.rotation.x, -0.4 + fl(10, 2) * 0.5); P.legR.rotation.x = mix(P.legR.rotation.x, 0.25 + fl(12, 3) * 0.5);
    P.legL.rotation.z = -0.35 * rk; P.legR.rotation.z = 0.35 * rk;
    P.kneeL.rotation.x = mix(P.kneeL.rotation.x, 0.5 + Math.abs(fl(9, 1)) * 0.6); P.kneeR.rotation.x = mix(P.kneeR.rotation.x, 0.3 + Math.abs(fl(11, 4)) * 0.6);
    P.head.rotation.x = mix(P.head.rotation.x, -0.5 + fl(8, 5) * 0.5); P.head.rotation.z = mix(P.head.rotation.z, 0.35 + fl(6, 6) * 0.4);
    P.torso.scale.set(1, 1, 1); P.hips.rotation.z *= 1 - rk;
  }
}

// ------------------------------------------------------------------ props
export function productTexture(p) { return packagingTexture(p); }
export function productMaterial(p) { return productMaterials(p); }
export function makeFBox(type) {
  const def = FURNITURE[type];
  const g = new THREE.Group();
  B(g, 0.95, 0.5, 0.75, 0xb98b55, 0, 0.25, 0);
  B(g, 0.1, 0.005, 0.76, 0xe7d3a8, 0, 0.502, 0, { shadow: false });
  const lbl = makeLabel(def.icon + ' ' + def.name, 0.12, { bg: '#ffffff', color: '#1e293b', size: 34 }, 0.85);
  lbl.position.set(0, 0.3, 0.38); g.add(lbl);
  const l2 = lbl.clone(); l2.rotation.y = Math.PI; l2.position.z = -0.38; g.add(l2);
  return g;
}

const boxLabelMats = new Map();
export function makeBox(pid, color) {
  const g = new THREE.Group();
  B(g, 0.5, 0.36, 0.42, 0xc8a26b, 0, 0.18, 0);
  B(g, 0.08, 0.005, 0.43, 0xe7d3a8, 0, 0.362, 0, { shadow: false });
  const p = PRODUCT_MAP[pid];
  const lm = p ? (boxLabelMats.get(pid) || boxLabelMats.set(pid, new THREE.MeshStandardMaterial({ map: productTexture(p), roughness: 0.6 })).get(pid)) : mat(color);
  for (const [z, ry] of [[0.212, 0], [-0.212, Math.PI]]) { const l = new THREE.Mesh(cachedGeo('boxlabel', () => new THREE.PlaneGeometry(0.26, 0.26)), lm); l.position.set(0, 0.19, z); l.rotation.y = ry; g.add(l); }
  return g;
}
let latticeTex = null;
function latticeMap() {
  if (!latticeTex) {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#fff';
    for (let i = 0; i <= 64; i += 8) { g.fillRect(i - 1, 0, 2, 64); g.fillRect(0, i - 1, 64, 2); }
    latticeTex = new THREE.CanvasTexture(c); latticeTex.wrapS = latticeTex.wrapT = THREE.RepeatWrapping;
  }
  return latticeTex;
}
const latticeMats = new Map();
export function makeBasket(color = 0xdc2626) {
  // plastic shopping basket with slotted sides and two handles
  const g = new THREE.Group();
  const m = latticeMats.get(color) || latticeMats.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.5, alphaMap: latticeMap(), alphaTest: 0.5, side: THREE.DoubleSide })).get(color);
  const W = 0.4, H = 0.2, D = 0.28;
  B(g, W * 0.9, 0.01, D * 0.9, color, 0, 0.005, 0, { material: mat(color, { rough: 0.5 }) });
  for (const [w, d, x, z] of [[W, 0.005, 0, D / 2], [W, 0.005, 0, -D / 2], [0.005, D, W / 2, 0], [0.005, D, -W / 2, 0]]) { const p = new THREE.Mesh(boxGeo(w, H, d), m); p.position.set(x, H / 2, z); g.add(p); }
  B(g, W + 0.01, 0.02, D + 0.01, color, 0, H, 0, { material: mat(color, { rough: 0.5 }), shadow: false });
  for (const sd of [-1, 1]) { const h = new THREE.Mesh(cachedGeo('handle', () => new THREE.TorusGeometry(0.13, 0.008, 6, 14, Math.PI)), mat(0x111827)); h.position.set(0, H, sd * 0.05); g.add(h); }
  return g;
}
// one cart is built and merged once; every cart in the game is a clone that shares its geometry
let cartProto = null;
export function makeCart() { cartProto ||= buildCart(); const g = cartProto.clone(); g.userData.itemsAt = cartProto.userData.itemsAt; return g; }
function buildCart() {
  // wire shopping trolley: mesh basket, tubular frame, blue handle and child-seat flap, casters
  const g = new THREE.Group();
  const wire = latticeMats.get('wire') || latticeMats.set('wire', new THREE.MeshStandardMaterial({ color: 0xc0c7d0, metalness: 0.85, roughness: 0.3, alphaMap: latticeMap(), alphaTest: 0.5, side: THREE.DoubleSide })).get('wire');
  const tube = mat(0xb6bec8, { metal: 0.9, rough: 0.25 });
  const W = 0.52, L = 0.8, H = 0.42, y0 = 0.5;
  for (const [w, h, d, x, y, z] of [[W, H, 0.005, 0, y0 + H / 2, L / 2], [W * 0.85, H, 0.005, 0, y0 + H / 2, -L / 2], [0.005, H, L, W / 2, y0 + H / 2, 0], [0.005, H, L, -W / 2, y0 + H / 2, 0], [W, 0.005, L, 0, y0, 0]]) { const p = new THREE.Mesh(boxGeo(w, h, d), wire); p.position.set(x, y, z); g.add(p); }
  for (const x of [-W / 2, W / 2]) { const r = C(g, 0.01, 0.01, L, 0, x, y0 + H, 0, { material: tube }); r.rotation.x = Math.PI / 2; const b = C(g, 0.012, 0.012, L, 0, x * 0.8, 0.12, -0.02, { material: tube }); b.rotation.x = Math.PI / 2; C(g, 0.012, 0.012, y0, 0, x, y0 / 2 + 0.06, -L / 2, { material: tube }); }
  const handle = C(g, 0.018, 0.018, W + 0.04, 0x1d4ed8, 0, y0 + H + 0.12, -L / 2 - 0.08, { material: mat(0x1d4ed8, { rough: 0.4 }) }); handle.rotation.z = Math.PI / 2;
  for (const x of [-W / 2, W / 2]) { const a = C(g, 0.01, 0.01, 0.2, 0, x, y0 + H + 0.05, -L / 2 - 0.04, { material: tube }); a.rotation.x = -0.6; }
  for (const [x, z] of [[-0.22, -0.32], [0.22, -0.32], [-0.18, 0.32], [0.18, 0.32]]) { const w = C(g, 0.045, 0.045, 0.03, 0x1f2937, x, 0.045, z, { material: mat(0x1f2937) }); w.rotation.z = Math.PI / 2; }
  B(g, W * 0.8, 0.02, 0.2, 0x1d4ed8, 0, y0 + H - 0.05, -L / 2 + 0.12, { material: mat(0x1d4ed8, { rough: 0.45 }) });
  for (const x of [-W / 2 - 0.01, W / 2 + 0.01]) B(g, 0.03, 0.03, 0.1, 0x1d4ed8, x, y0 + H, L / 2 - 0.06, { material: mat(0x1d4ed8, { rough: 0.45 }), shadow: false }); // corner bumpers
  g.traverse(o => { if (o.isMesh) o.castShadow = false; });
  mergeStatic(g); // a handful of draw calls instead of ~30
  g.userData.itemsAt = new THREE.Vector3(0, y0 + 0.02, 0.05);
  return g;
}
export function makeHandTruck() {
  const g = new THREE.Group();
  B(g, 0.05, 1.1, 0.05, 0xef4444, -0.22, 0.55, -0.05); B(g, 0.05, 1.1, 0.05, 0xef4444, 0.22, 0.55, -0.05);
  B(g, 0.5, 0.03, 0.3, 0x94a3b8, 0, 0.03, 0.12, { metal: 0.6 });
  for (const x of [-0.26, 0.26]) C(g, 0.09, 0.09, 0.06, 0x111827, x, 0.09, -0.05).rotation.z = Math.PI / 2;
  return g;
}

export function makeTruck(color = 0xf97316, label = '') {
  const g = new THREE.Group();
  B(g, 2.4, 1.7, 1.6, 0xffffff, -0.5, 1.35, 0);
  B(g, 2.42, 0.35, 1.62, color, -0.5, 1.0, 0, { shadow: false });
  B(g, 1.0, 1.15, 1.5, color, 1.25, 1.0, 0);
  B(g, 0.05, 0.5, 1.3, 0x93c5fd, 1.76, 1.3, 0, { opacity: 0.7, rough: 0.05 });
  B(g, 3.4, 0.2, 1.4, 0x334155, 0, 0.4, 0);
  for (const x of [-1.2, 1.2]) for (const z of [-0.72, 0.72]) { const w = C(g, 0.32, 0.32, 0.22, 0x111827, x, 0.32, z, { seg: 14 }); w.rotation.x = Math.PI / 2; }
  B(g, 0.1, 0.12, 0.25, 0xfde047, 1.76, 0.75, 0.5, { emissive: 0xfde047, ei: 0.5 }); B(g, 0.1, 0.12, 0.25, 0xfde047, 1.76, 0.75, -0.5, { emissive: 0xfde047, ei: 0.5 });
  if (label) { const s = makeSprite(label, 0.4, { bg: null, color: '#1e293b', size: 44 }); s.position.set(-0.5, 1.6, 0.82); g.add(s); }
  return g;
}

export function makeTree(r) {
  const g = new THREE.Group();
  C(g, 0.12, 0.16, 1.2, 0x4b3a2c, 0, 0.6, 0, { rough: 0.95 });
  const cols = [0x3c5a2c, 0x46663a, 0x557445]; // natural foliage greens
  for (let i = 0; i < 3; i++) S(g, 0.75 - i * 0.15, cols[i], (r() - 0.5) * 0.3, 1.5 + i * 0.45, (r() - 0.5) * 0.3, { flat: true, w: 8, h: 6 });
  return g;
}
export function makeStreetLamp() {
  const g = new THREE.Group();
  C(g, 0.06, 0.08, 3.6, 0x334155, 0, 1.8, 0);
  B(g, 0.6, 0.08, 0.15, 0x334155, 0.25, 3.6, 0);
  const bulb = B(g, 0.25, 0.08, 0.2, 0xfef9c3, 0.45, 3.55, 0, { emissive: 0xfde68a, ei: 0.2 });
  g.userData.bulb = bulb;
  return g;
}
export function makePigeon() {
  const g = new THREE.Group();
  S(g, 0.12, 0x9ca3af, 0, 0, 0).scale.set(1, 0.8, 1.3);
  S(g, 0.07, 0x6b7280, 0, 0.1, 0.12);
  B(g, 0.03, 0.02, 0.06, 0xf59e0b, 0, 0.09, 0.2);
  const wl = B(g, 0.22, 0.02, 0.12, 0x6b7280, -0.12, 0.03, 0); const wr = B(g, 0.22, 0.02, 0.12, 0x6b7280, 0.12, 0.03, 0);
  g.userData.wings = [wl, wr];
  return g;
}
