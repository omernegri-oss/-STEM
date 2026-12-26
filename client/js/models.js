// Procedural stylized low-poly models built from primitives (no external assets).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FURNITURE, CATEGORIES, PRODUCT_MAP, slotRegions } from '/shared/data.js';
import { PRODUCT_GEOS, productMaterials, packagingTexture } from './products3d.js';
import { surfaceMaps, pbrShared } from './textures.js';
import { tillScreen, customerDisplay, terminalFace, scannerGlass, dashboardScreen, keyboardTop, cardboardSide, cardboardTop } from './screens.js';
import { releasePrint } from './people.js';
import { demoConsole, demoPhone, demoTablet, demoLaptop, demoTV } from './electronics.js';

// shared plain materials by colour
const matCache = new Map();
export function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? 0.65, metalness: opts.metal ?? 0.0,
      transparent: !!opts.opacity && opts.opacity < 1, opacity: opts.opacity ?? 1, emissive: opts.emissive ?? 0x000000,
      emissiveIntensity: opts.ei ?? 1, depthWrite: opts.opacity ? opts.opacity > 0.6 : true, side: opts.side ?? THREE.FrontSide, flatShading: !!opts.flat });
    if (opts.env != null) m.envMapIntensity = opts.env; // how much of the sky/room it reflects (glass: less, so the goods behind show)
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
    if (o.userData.charGeo) { o.geometry.dispose(); releasePrint(o); } // a person's merged body parts (people.js) and shirt print
    if (o.userData.skeleton) { o.userData.skeleton.dispose(); o.userData.skeleton = null; } // and the skeleton's bone texture
    if (!o.userData.owned) return;
    if (o.userData.ownTex && o.material?.map) o.material.map.dispose();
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
      const steel = mat(0x405361, { metal: 0.55, rough: 0.35 }), upr = mat(0x4b5563, { metal: 0.6, rough: 0.4 });
      B(g, W - 0.02, 0.15, 0.03, 0x2d333b, 0, 0.075, 0.3, { material: mat(0x2d333b, { metal: 0.4, rough: 0.5 }) });
      // pegboard on the goods side; the back (the next aisle sees it) is a painted panel like the end panels
      const backM = pbrShared('plaster', 'gondolaback', 1, { color: 0x1a5e55, roughness: 0.55, metalness: 0.1, normalScale: 0.35 });
      const peg = new THREE.Mesh(new THREE.BoxGeometry(W - 0.06, h - 0.15, 0.025), [backM, backM, backM, backM, pegboardMat(W, h), backM]); peg.position.set(0, h / 2 + 0.07, -0.29); peg.castShadow = true; peg.receiveShadow = true; g.add(peg);
      const xs = [-W / 2 + 0.03, W / 2 - 0.03, ...[...new Set(regs.map(r => r.x1))].filter(x => x < W / 2 - 0.1).map(x => x + 0.03)];
      for (const x of xs) { B(g, 0.05, h, 0.05, 0, x, h / 2, -0.29, { material: upr }); B(g, 0.03, 0.35, 0.56, 0, x, 0.3, 0.01, { material: upr }); }
      const strip = mat(0xfff4d8, { emissive: 0xffe2ac, ei: 0.8 });
      for (const y of [...ys.slice(1), h]) {
        B(g, W - 0.12, 0.012, 0.034, 0, 0, y - 0.048, 0.268, { material: strip, shadow: false });
      }
      for (const y of ys) {
        B(g, W - 0.08, 0.022, 0.56, 0, 0, y - 0.011, -0.01, { material: steel });
        B(g, W - 0.08, 0.05, 0.016, 0xe5e7eb, 0, y - 0.022, 0.275, { material: mat(0x172930, { rough: 0.3 }) });
        B(g, W - 0.08, 0.008, 0.017, cc, 0, y + 0.005, 0.276, { shadow: false });
      }
      B(g, W - 0.06, 0.022, 0.56, 0, 0, h - 0.011, -0.01, { material: steel });
      // end panels with a rolled front edge, as on real gondola runs
      for (const sx of [-1, 1]) {
        B(g, 0.02, h - 0.02, 0.58, 0, sx * (W / 2 - 0.01), h / 2 - 0.0, -0.0, { material: mat(0x14564e, { metal: 0.12, rough: 0.38 }) });
        C(g, 0.014, 0.014, h - 0.02, 0, sx * (W / 2 - 0.01), h / 2, 0.29, { material: steel, seg: 8 });
      }
      B(g,W,.024,.61,0,0,h+.201,0,{material:steel});
      B(g,W,.014,.04,0,0,h+.183,.285,{material:strip,shadow:false});
      B(g, W, 0.2, 0.035, 0xffffff, 0, h + 0.1, 0.26, { material: mat(0x083e39, { rough: 0.4 }) });
      B(g, W, 0.025, 0.04, cc, 0, h + 0.01, 0.26, { shadow: false });
      const lbl = makeLabel(type === 'endcap' ? 'SPECIAL OFFER' : CATEGORIES[def.cat].name.toUpperCase(), 0.114, { bg: null, color: '#fffbe3', size: 48 }, W - 0.15);
      lbl.position.set(0, h + 0.1, 0.282); g.add(lbl);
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
          B(door, dw - 0.04, h - 0.3, 0.02, 0xdbeafe, dw / 2 - 0.02, h / 2 + 0.04, 0, { material: mat(0xeef6ff, { opacity: 0.1, rough: 0.04, metal: 0, env: 0.35 }), shadow: false });
          for (const [w_, hh, x, y] of [[0.04, h - 0.26, 0.0, h / 2 + 0.04], [0.04, h - 0.26, dw - 0.04, h / 2 + 0.04], [dw - 0.04, 0.04, dw / 2 - 0.02, 0.21], [dw - 0.04, 0.04, dw / 2 - 0.02, h - 0.11]]) B(door, w_, hh, 0.03, 0, x, y, 0, { material: frame });
          B(door, 0.025, 0.9, 0.04, 0, dw - 0.12, h / 2, 0.035, { material: frame });
          // vertical LED strip behind each door frame
          B(g, 0.014, h - 0.4, 0.014, 0xffffff, -W / 2 + dw * i + 0.05, h / 2 + 0.06, 0.36, { material: mat(0xfff8ee, { emissive: 0xfff4e0, ei: 0.8 }), shadow: false });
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
      // island chest freezer: an open tub (so the food inside shows through the sliding glass lids), white
      // outside, icy liner inside with a low divider, stainless rails and a coloured band along the front
      const white = mat(0xf4f6f8, { rough: 0.32 }), trim = mat(0xb8bec6, { metal: 0.85, rough: 0.22 });
      const liner = mat(0xe3edf7, { rough: 0.6, emissive: 0xbfdcff, ei: 0.18 }), wall = 0.05, top = 0.78;
      B(g, W - 0.06, 0.1, 0.86, 0, 0, 0.05, 0, { material: mat(0x2f343a, { metal: 0.3, rough: 0.5 }) }); // recessed plinth
      for (const sz of [-1, 1]) B(g, W, top - 0.1, wall, 0, 0, 0.1 + (top - 0.1) / 2, sz * (0.46 - wall / 2), { material: white });
      for (const sx of [-1, 1]) B(g, wall, top - 0.1, 0.92, 0, sx * (W / 2 - wall / 2), 0.1 + (top - 0.1) / 2, 0, { material: white });
      B(g, W - 2 * wall, 0.2, 0.92 - 2 * wall, 0, 0, 0.2, 0, { material: white }); // the floor of the well is at 0.3
      B(g, W - 2 * wall - 0.01, 0.012, 0.92 - 2 * wall - 0.01, 0, 0, 0.306, 0, { material: liner, shadow: false });
      for (const sz of [-1, 1]) B(g, W - 2 * wall - 0.01, top - 0.32, 0.008, 0, 0, 0.3 + (top - 0.32) / 2, sz * (0.46 - wall - 0.005), { material: liner, shadow: false });
      for (const sx of [-1, 1]) B(g, 0.008, top - 0.32, 0.92 - 2 * wall - 0.01, 0, sx * (W / 2 - wall - 0.005), 0.3 + (top - 0.32) / 2, 0, { material: liner, shadow: false });
      B(g, 0.02, 0.14, 0.82, 0, 0, 0.37, 0, { material: mat(0xd6dde6, { metal: 0.6, rough: 0.3 }) }); // divider between the two halves
      B(g, W - 0.12, 0.004, 0.012, 0, 0, 0.33, 0.005, { material: trim, shadow: false }); // wire between front and back rows
      for (const z of [-0.46, 0.46]) B(g, W, 0.05, 0.03, 0, 0, top + 0.02, z, { material: trim });
      for (const x of [-W / 2 + 0.015, W / 2 - 0.015, 0]) B(g, 0.03, 0.05, 0.94, 0, x, top + 0.02, 0, { material: trim });
      B(g, W - 0.04, 0.16, 0.01, cc, 0, 0.56, 0.466, { shadow: false });
      B(g, W + 0.01, 0.035, 0.05, 0, 0, 0.42, 0.47, { material: mat(0x9aa1a9, { metal: 0.7, rough: 0.3 }) }); // bumper rail
      const lid = new THREE.Group(); g.add(lid); g.userData.lid = lid;
      B(lid, W / 2 - 0.04, 0.012, 0.88, 0, -W / 4, top + 0.055, 0, { material: mat(0xdbeafe, { opacity: 0.18, rough: 0.02 }), shadow: false });
      B(lid, 0.03, 0.025, 0.86, 0, -0.05, top + 0.07, 0, { material: trim, shadow: false }); // lid handle
      B(g, W / 2 - 0.04, 0.012, 0.88, 0, W / 4, top + 0.045, 0, { material: mat(0xdbeafe, { opacity: 0.18, rough: 0.02 }), shadow: false });
      const led = B(g, 0.08, 0.04, 0.02, 0x22c55e, W / 2 - 0.15, 0.25, 0.465, { emissive: 0x22c55e });
      g.userData.led = led;
      const lbl = makeLabel('FROZEN', 0.07, { bg: null, color: '#fff', size: 30, font: 'Barlow Condensed', weight: 700 }, 0.3);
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
      // market stand: crates of real-looking (photo) oak on a slatted base with a dark kick plate
      const wood = pbrShared('wood', 'crate', 1, { color: 0xd8b07c, roughness: 0.75 }), wood2 = pbrShared('wood', 'stand', 1, { color: 0x9a6a3c, roughness: 0.8 });
      B(g, W, 0.36, 0.84, 0, 0, 0.18, -0.01, { material: mat(0x3a2a1e, { rough: 0.9 }) }); // the core (shows only between slats)
      B(g, W - 0.02, 0.07, 0.02, 0, 0, 0.035, 0.425, { material: mat(0x1d1f22, { rough: 0.6 }) }); // kick plate
      const slats = Math.round(W / 0.12);
      for (let i = 0; i < slats; i++) B(g, W / slats - 0.012, 0.28, 0.02, 0, -W / 2 + (i + 0.5) * W / slats, 0.21, 0.425, { material: i % 3 === 1 ? wood : wood2 });
      B(g, W, 0.03, 0.04, 0, 0, 0.36, 0.425, { material: wood }); // top rail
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
      const accent = meat ? 0xa1403e : 0xb98546;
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
      const enamel=mat(meat?0x552134:0x0e4944,{rough:.33}), brass=mat(0xeac27f,{metal:.58,rough:.28});
      B(g,2.99,.49,.026,0,0,.296,cz+.438,{material:enamel});
      for(const h of [.102,.492]) B(g,2.96,.012,.018,0,0,h,cz+.459,{material:brass});
      const title=makeLabel(meat?'BUTCHER   /   FRESH CUTS':'DELI   /   ARTISAN CHEESE',.154,{bg:null,color:'#ffe5ac',size:48,weight:700},2.2);
      title.position.set(0,.303,cz+.462);g.add(title);
      B(g, 3, 0.55, 0.85, meat ? 0x7f1d1d : 0x713f12, 0, 0.28, cz);
      B(g, 3, 0.06, 0.85, 0xf8fafc, 0, 0.58, cz);
      B(g, 2.92, 0.02, 0.6, meat ? 0x443135 : 0x334647, 0, 0.615, cz + 0.03, { emissive: 0xffffff, ei: 0.08 });
      const glass = B(g, 2.96, 0.5, 0.03, 0xe0f2fe, 0, 0.88, cz + 0.32, { opacity: 0.25, rough: 0.05, shadow: false }); glass.rotation.x = -0.35;
      B(g, 2.96, 0.03, 0.4, 0xe0f2fe, 0, 1.12, cz + 0.02, { opacity: 0.3, shadow: false });
      B(g, 3, 0.06, 0.06, accent, 0, 0.62, cz + 0.43);
      B(g, 3, 0.05, 0.28, 0xe2e8f0, 0, 1.1, cz - 0.3);
      B(g, 0.5, 0.1, 0.28, 0xf8fafc, 0.9, 1.15, cz - 0.3); // scale
      const led = B(g, 0.1, 0.05, 0.02, 0x22c55e, 1.35, 0.4, cz + 0.467, { emissive: 0x22c55e });
      g.userData.led = led;
      // staff aisle mat
      const mt = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 0.9), new THREE.MeshStandardMaterial({ color: 0x2f3236, ...surfaceMaps('rubber', 1, 1), roughness: 1 }));
      mt.rotation.x = -Math.PI / 2; mt.position.set(0, 0.006, 0); mt.receiveShadow = true; g.add(mt);
      break;
    }
    case 'computer': {
      // office desk: wood top on a steel frame, a monitor running StoreOS, keyboard and mouse, the PC under the
      // desk, a printer with paper, a desk phone, a mug and a pile of delivery notes
      const woodM = pbrShared('wood', 'desk', 1.2, { color: 0xc8b8a0 }), frame = mat(0x2b2f33, { metal: 0.6, rough: 0.4 });
      const dark = mat(0x1c1f23, { rough: 0.45 }), light = mat(0xe8eaec, { rough: 0.45 });
      B(g, 1.8, 0.04, 0.72, 0, 0, 0.77, 0, { material: woodM });
      for (const x of [-0.84, 0.84]) {
        for (const z of [-0.3, 0.3]) B(g, 0.05, 0.73, 0.05, 0, x, 0.38, z, { material: frame });
        B(g, 0.06, 0.03, 0.68, 0, x, 0.015, 0, { material: frame });
        B(g, 0.04, 0.05, 0.6, 0, x, 0.72, 0, { material: frame });
      }
      B(g, 1.64, 0.36, 0.015, 0, 0, 0.53, -0.31, { material: frame });
      // monitor on a stand, facing the front (+z)
      B(g, 0.26, 0.014, 0.18, 0, -0.2, 0.797, -0.17, { material: dark });
      B(g, 0.05, 0.34, 0.03, 0, -0.2, 0.96, -0.2, { material: dark });
      B(g, 0.86, 0.51, 0.03, 0, -0.2, 1.3, -0.17, { material: dark });
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.82, 0.46), new THREE.MeshBasicMaterial({ map: dashboardScreen() }));
      scr.position.set(-0.2, 1.305, -0.154); g.add(scr); g.userData.screen = scr;
      // keyboard, mouse on its pad
      B(g, 0.44, 0.018, 0.15, 0, -0.2, 0.799, 0.12, { material: dark });
      const kb = new THREE.Mesh(new THREE.PlaneGeometry(0.43, 0.14).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: keyboardTop(), roughness: 0.6 }));
      kb.position.set(-0.2, 0.809, 0.12); g.add(kb);
      B(g, 0.22, 0.004, 0.18, 0, 0.17, 0.792, 0.13, { material: mat(0x334155, { rough: 0.9 }) });
      S(g, 0.03, 0x2a2d31, 0.17, 0.8, 0.13).scale.set(0.75, 0.45, 1.2);
      // the PC under the desk with its power light
      B(g, 0.2, 0.44, 0.44, 0, 0.62, 0.22, -0.04, { material: dark });
      B(g, 0.012, 0.012, 0.005, 0, 0.62, 0.38, 0.182, { material: mat(0x38bdf8, { emissive: 0x38bdf8, ei: 2 }), shadow: false });
      // printer with a sheet in the tray
      B(g, 0.36, 0.15, 0.3, 0, 0.6, 0.865, -0.14, { material: light });
      B(g, 0.28, 0.01, 0.04, 0, 0.6, 0.9, 0.012, { material: dark });
      B(g, 0.21, 0.004, 0.12, 0, 0.6, 0.85, 0.06, { material: mat(0xffffff, { rough: 0.8 }) }).rotation.x = 0.12;
      // desk phone, mug, paperwork
      B(g, 0.17, 0.04, 0.15, 0, 0.32, 0.81, -0.2, { material: dark }).rotation.x = -0.15;
      C(g, 0.022, 0.022, 0.19, 0, 0.32, 0.84, -0.24, { material: dark, seg: 8 }).rotation.z = Math.PI / 2;
      C(g, 0.04, 0.036, 0.095, 0, 0.36, 0.838, 0.16, { material: mat(0xf1f1ee, { rough: 0.3 }), seg: 14 });
      const notes = B(g, 0.21, 0.025, 0.3, 0, -0.72, 0.803, 0.05, { material: mat(0xfafaf7, { rough: 0.85 }) }); notes.rotation.y = 0.2;
      B(g, 0.21, 0.004, 0.3, 0, -0.7, 0.818, 0.04, { material: mat(0xfff7d6, { rough: 0.85 }) }).rotation.y = -0.1;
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
      // checkout lane: conveyor belt (rollers at both ends) -> scanner (laser glass flat and upright) -> bagging
      // well. The till faces the cashier (-z); the customer display and the card terminal face the shopper (+z).
      // a light cabinet with a white stone top and a wooden front, like a modern store counter
      const body = mat(0xe4ded3, { rough: 0.5 }), panel = mat(0x2f3439, { rough: 0.5, metal: 0.2 }), steel = mat(0xcbd5e1, { metal: 0.85, rough: 0.22 });
      const stone = mat(0xf1efea, { rough: 0.22, env: 0.6 });
      const black = mat(0x16181b, { rough: 0.4 });
      B(g, W - 0.04, 0.08, 0.6, 0, 0, 0.04, 0, { material: panel });
      B(g, W, 0.76, 0.66, 0, 0, 0.46, 0, { material: body });
      B(g, W - 0.06, 0.5, 0.012, 0, 0, 0.47, 0.336, { material: panel });
      B(g, W - 0.06, 0.02, 0.014, 0, 0, 0.75, 0.337, { material: mat(0x14b8a6, { emissive: 0x0f766e, ei: 0.5 }), shadow: false });
      B(g, W, 0.04, 0.72, 0, 0, 0.86, 0, { material: stone });
      const oak = [0xd59455,0xaa6738,0xc47b44].map(c => mat(c,{rough:0.52}));
      for (let i=0; i<36; i++) {
        B(g,(W-0.1)/40,0.51,0.022,0,(i-17.5)*(W-0.1)/36,0.47,0.35,{material:oak[i%3],shadow:false});
      }
      B(g,1.06,.317,.022,0,0,.47,.37,{material:mat(0xe3b671,{metal:.54,rough:.3})});
      B(g,1.02,0.288,0.042,0,0,0.47,0.375,{material:black});
      const brand = makeLabel('FRESH  MARKET',0.166,{bg:null,color:'#fff6da',size:56,weight:800},0.92);
      brand.position.set(0,0.47,0.4); g.add(brand);
      for (const y of [0.18,0.77]) B(g,W,0.021,0.04,0,0,y,0.346,{material:steel});
      const belt = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.025, 0.42), beltMat()); belt.position.set(-0.42, 0.89, 0.06); belt.receiveShadow = true; g.add(belt);
      g.userData.belt = belt;
      for (const x of [-0.955, 0.115]) C(g, 0.016, 0.016, 0.42, 0, x, 0.889, 0.06, { material: steel, seg: 10 }).rotation.x = Math.PI / 2;
      for (const z of [-0.17, 0.29]) B(g, 1.1, 0.045, 0.025, 0, -0.42, 0.905, z, { material: steel });
      C(g, 0.018, 0.018, 0.34, 0, -0.75, 0.925, 0.06, { material: mat(0x111827, { rough: 0.3 }), seg: 8 }).rotation.x = Math.PI / 2; // divider bar
      // scanner: flat window in the counter and an upright one behind it, both showing the red laser lines
      const glass = new THREE.MeshBasicMaterial({ map: scannerGlass() });
      B(g, 0.3, 0.012, 0.32, 0, 0.27, 0.882, 0.06, { material: black });
      const flat = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.26).rotateX(-Math.PI / 2), glass); flat.position.set(0.27, 0.889, 0.06); g.add(flat);
      B(g, 0.3, 0.22, 0.06, 0, 0.27, 0.98, -0.12, { material: black });
      const up = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.14), glass); up.position.set(0.27, 0.99, -0.089); g.add(up);
      // bagging well with a bag rack
      B(g, 0.52, 0.02, 0.62, 0, 0.72, 0.87, 0.0, { material: steel });
      for (const x of [0.66, 0.98]) C(g, 0.012, 0.012, 0.36, 0, x, 1.06, -0.05, { material: steel, seg: 8 });
      C(g, 0.01, 0.01, 0.33, 0, 0.82, 1.235, -0.05, { material: steel, seg: 8 }).rotation.z = Math.PI / 2;
      for (const x of [0.74, 0.92]) { const bag = B(g, 0.16, 0.3, 0.12, 0xf8fafc, x, 1.03, -0.02, { material: mat(0xf8fafc, { opacity: 0.85, rough: 0.6 }) }); bag.castShadow = false; }
      // till: monitor on a pole, facing the cashier, slightly tilted back
      C(g, 0.02, 0.02, 0.28, 0, 0.62, 1.02, -0.22, { material: steel, seg: 10 });
      B(g, 0.14, 0.012, 0.12, 0, 0.62, 0.885, -0.22, { material: black });
      const till = new THREE.Group(); till.position.set(0.62, 1.22, -0.24); till.rotation.set(-0.22, Math.PI, 0, 'YXZ'); g.add(till);
      B(till, 0.37, 0.26, 0.035, 0, 0, 0, -0.018, { material: black });
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.215), new THREE.MeshBasicMaterial({ map: tillScreen() })); scr.position.z = 0.001; till.add(scr);
      g.userData.screen = scr;
      // customer display on the back of the pole
      const cd = new THREE.Group(); cd.position.set(0.62, 1.41, -0.21); cd.rotation.set(-0.15, 0, 0, 'YXZ'); g.add(cd);
      B(cd, 0.2, 0.1, 0.03, 0, 0, 0, -0.016, { material: black });
      const cds = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.085), new THREE.MeshBasicMaterial({ map: customerDisplay() })); cds.position.z = 0.001; cd.add(cds);
      // card terminal on a swivel stand, tilted up towards the shopper
      C(g, 0.035, 0.045, 0.02, 0, 0.58, 0.89, 0.24, { material: black, seg: 14 });
      C(g, 0.012, 0.012, 0.09, 0, 0.58, 0.94, 0.24, { material: steel, seg: 8 });
      const pin = new THREE.Group(); pin.position.set(0.58, 1.03, 0.24); pin.rotation.set(-0.55, 0, 0, 'YXZ'); g.add(pin);
      B(pin, 0.09, 0.17, 0.03, 0, 0, 0, -0.015, { material: black });
      const pf = new THREE.Mesh(new THREE.PlaneGeometry(0.08, 0.15), new THREE.MeshBasicMaterial({ map: terminalFace() })); pf.position.z = 0.001; pin.add(pf); g.userData.pin = pin; g.userData.pinFace = pf; pin.userData.rot0 = pin.rotation.clone();
      B(pin, 0.07, 0.012, 0.025, 0, 0, 0.085, -0.02, { material: mat(0x3b4048) }); // card slot lip
      // receipt printer with a curl of paper, the cash drawer, the lane light
      B(g, 0.15, 0.11, 0.17, 0, 0.92, 0.935, -0.2, { material: black });
      B(g, 0.07, 0.11, 0.003, 0, 0.92, 1.04, -0.13, { material: mat(0xffffff, { rough: 0.8 }), shadow: false }).rotation.x = 0.35;
      // the cash drawer slides out towards the cashier when a shopper pays cash (till3d.js fills the tray)
      const drawer = new THREE.Group(); drawer.position.set(0.62, 0.78, -0.335); g.add(drawer);
      drawer.userData.baseZ = -0.335; g.userData.drawer = drawer;
      B(drawer, 0.42, 0.11, 0.05, 0, 0, 0, 0, { material: mat(0x1f2937) });
      B(drawer, 0.16, 0.012, 0.012, 0, 0, 0, -0.027, { material: steel, shadow: false });
      C(g, 0.025, 0.025, 1.3, 0, -W / 2 + 0.06, 1.5, -0.28, { material: steel });
      const lamp = B(g, 0.22, 0.22, 0.06, 0x22c55e, -W / 2 + 0.06, 2.2, -0.28, { emissive: 0x22c55e, ei: 0.25 });
      g.userData.lamp = lamp;
      const num = makeLabel('1', 0.13, { bg: null, color: '#ffffff', size: 60, font: 'Barlow Condensed', weight: 700 }, 0.13); num.position.set(-W / 2 + 0.06, 2.2, -0.245); g.add(num);
      // cashier stool
      C(g, 0.17, 0.17, 0.05, 0x1f2937, -0.4, 0.68, -0.85, { material: mat(0x1f2937) }); C(g, 0.025, 0.025, 0.66, 0, -0.4, 0.34, -0.85, { material: steel });
      C(g, 0.2, 0.22, 0.03, 0, -0.4, 0.015, -0.85, { material: steel, seg: 16 });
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
    case 'tech_table': {
      // demo table: white top with a lit edge, devices to try along the front, boxes on two shelves underneath
      // and on a riser at the back, a dark backboard with the department name
      const white = mat(0xf4f5f7, { rough: 0.35 }), dark = mat(0x23262b, { rough: 0.45, metal: 0.3 }), wood = mat(0xc89b6d, { rough: 0.55 });
      const top = 0.86, back = -0.46, regs = slotRegions(type);
      B(g, W - 0.04, 0.06, 0.9, 0, 0, 0.03, -0.04, { material: dark }); // plinth
      for (const sx of [-1, 0, 1]) B(g, sx ? 0.04 : 0.03, top - 0.06, 0.82, 0, sx * (W / 2 - 0.04), 0.06 + (top - 0.06) / 2, -0.06, { material: white });
      B(g, W - 0.08, top - 0.06, 0.02, 0, 0, 0.06 + (top - 0.06) / 2, back, { material: white });
      for (const y of [...new Set(regs.filter(r => r.y < top).map(r => r.y))]) B(g, W - 0.1, 0.02, 0.8, 0, 0, y - 0.01, -0.06, { material: wood });
      B(g, W, 0.045, 1.0, 0, 0, top + 0.0225, 0, { material: white }); // the table top
      B(g, W + 0.004, 0.012, 1.004, cc, 0, top + 0.01, 0, { material: mat(cc, { emissive: cc, ei: 0.9 }), shadow: false }); // lit edge
      const ry = regs.find(r => r.y > top).y;
      B(g, W - 0.08, ry - top - 0.045, 0.42, 0, 0, top + 0.045 + (ry - top - 0.045) / 2, -0.26, { material: wood }); // riser
      B(g, W, 0.62, 0.03, 0, 0, top + 0.045 + 0.31, -0.485, { material: dark }); // backboard
      const lbl = makeLabel('NOVA    /    TECH STUDIO', 0.1, { bg: null, color: '#f8fafc', size: 40, font: 'Barlow Condensed', weight: 700 }, 1.2);
      lbl.position.set(0, top + 0.55, -0.468); g.add(lbl);
      B(g, W - 0.2, 0.012, 0.012, cc, 0, top + 0.47, -0.468, { material: mat(cc, { emissive: cc, ei: 1.1 }), shadow: false });
      const y0 = top + 0.045;
      demoConsole(g,-.842,y0,.18);
      demoLaptop(g,-.423,y0,.272);demoTablet(g,-.005,y0,.31);
      for(let i=0;i<4;i++)demoPhone(g,.302+i*.173,y0,.32,i>>1,!!(i%2));
      for(const [x,title] of [[-.762,'PLAYCORE   X'],[-.42,'NOTE   14'],[0,'TAB   11'],[.386,'HALO   PRO'],[.736,'ICE   S']]){
        const tag=makeLabel(title,.028,{bg:'#121d2a',color:'#e4f9ff',size:36,font:'Barlow Condensed',weight:700},.248);
        tag.position.set(x,y0+.024,.462);tag.rotation.x=-.36;g.add(tag);
      }
      // little price cards in front of the devices
      for (const x of [-.762,-.42,0,.386,.736]) B(g, 0.252, 0.037, 0.004, 0xffffff, x, y0 + 0.019, 0.452, { material: mat(0xffffff, { rough: 0.4 }), shadow: false });
      break;
    }
    case 'tech_case': {
      // lit glass vitrine: dark frame, glass shelves with LED strips, two glass doors and a lock
      const h = 1.76, frame = mat(0x1f2328, { metal: 0.6, rough: 0.35 }), glass = mat(0xdbeafe, { opacity: 0.16, rough: 0.02, metal: 0.1 });
      const shelfGlass = mat(0xcfe8ff, { opacity: 0.35, rough: 0.05, metal: 0.1 }), led = mat(0xffffff, { emissive: 0xffffff, ei: 1.3 });
      B(g, W, 0.14, 0.86, 0, 0, 0.07, -0.02, { material: frame });
      B(g, W, 0.1, 0.86, 0, 0, h - 0.05, -0.02, { material: frame });
      B(g, W - 0.04, h - 0.24, 0.03, 0, 0, h / 2, -0.43, { material: mat(0x2c3036, { rough: 0.6 }) }); // back panel
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) B(g, 0.04, h, 0.04, 0, sx * (W / 2 - 0.02), h / 2, sz > 0 ? 0.39 : -0.43, { material: frame });
      for (const sx of [-1, 1]) B(g, 0.01, h - 0.24, 0.8, 0, sx * (W / 2 - 0.02), h / 2, -0.02, { material: glass, shadow: false });
      for (const y of [...new Set(slotRegions(type).map(r => r.y))]) {
        if (y > 0.2) B(g, W - 0.08, 0.012, 0.78, 0, 0, y - 0.006, -0.03, { material: shelfGlass, shadow: false });
        B(g, W - 0.1, 0.01, 0.015, 0xffffff, 0, y + 0.33, 0.33, { material: led, shadow: false });
      }
      B(g, 0.03, h - 0.24, 0.03, 0, 0, h / 2, 0.39, { material: frame }); // the middle stile where the doors meet
      for (const sx of [-1, 1]) B(g, W / 2 - 0.05, h - 0.26, 0.012, 0, sx * (W / 4), h / 2, 0.4, { material: glass, shadow: false });
      C(g, 0.016, 0.016, 0.02, 0, 0, 0.92, 0.42, { material: mat(0xd4af37, { metal: 0.9, rough: 0.25 }), seg: 14 }).rotation.x = Math.PI / 2; // the lock
      B(g, 0.006, 0.012, 0.004, 0x333333, 0, 0.92, 0.431, { shadow: false });
      B(g, W, 0.012, 0.012, cc, 0, h - 0.1, 0.41, { material: mat(cc, { emissive: cc, ei: 1 }), shadow: false });
      const lbl = makeLabel('ELECTRONICS', 0.06, { bg: null, color: '#f8fafc', size: 34, font: 'Barlow Condensed', weight: 700 }, 0.8);
      lbl.position.set(0, h - 0.045, 0.415); g.add(lbl);
      break;
    }
    case 'tv_wall': {
      // two demo TVs on a slatted wall, a soundbar under each, boxed sets on two decks below
      const h = 2.3, slat = mat(0x2a2522, { rough: 0.7 }), dark = mat(0x1d2024, { metal: 0.4, rough: 0.45 }), deck = mat(0xe5e7eb, { metal: 0.4, rough: 0.35 });
      B(g, W, h, 0.04, 0, 0, h / 2, -0.47, { material: dark });
      for (let i = 0; i < 13; i++) B(g, 0.11, h - 0.04, 0.02, 0, -W / 2 + 0.08 + i * 0.152, h / 2, -0.44, { material: slat });
      for (const sx of [-1, 1]) B(g, 0.04, 1.34, 0.86, 0, sx * (W / 2 - 0.02), 0.67, -0.02, { material: dark });
      B(g, W - 0.08, 0.1, 0.86, 0, 0, 0.05, -0.02, { material: dark });
      B(g, W - 0.08, 0.025, 0.86, 0, 0, 0.7, -0.02, { material: deck });
      B(g, W - 0.08, 0.025, 0.86, 0, 0, 1.33, -0.02, { material: deck });
      B(g, W - 0.08, 0.012, 0.012, cc, 0, 0.69, 0.41, { material: mat(cc, { emissive: cc, ei: 1 }), shadow: false });
      for (const sx of [-1, 1]) { demoTV(g, sx * 0.48, 1.78, -0.41, 0.9, sx > 0); B(g, 0.6, 0.05, 0.07, 0, sx * 0.48, 1.44, -0.395, { material: mat(0x111214, { rough: 0.5 }) }); }
      const lbl = makeLabel('TV & VIDEO', 0.1, { bg: null, color: '#f8fafc', size: 40, font: 'Barlow Condensed', weight: 700 }, 1);
      lbl.position.set(0, h - 0.1, -0.425); g.add(lbl);
      break;
    }
    default: B(g, W, 1, D, 0x94a3b8, 0, 0.5, 0);
  }
  const ud = g.userData;
  mergeStatic(g, new Set([ud.glow, ud.led, ud.belt, ud.screen, ud.lamp, ud.lid, ud.tool, ud.drawer, ud.pin, ...(ud.doors || []), ...ud.anim.map(a => a.obj)]));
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
// opts.all: also merge textured and fading (transparent but fully opaque right now) pieces, by material: for parts of
// the building whose materials fade together (the storefront), never for see-through glass (opacity below 1)
export function mergeStatic(group, exclude = new Set(), opts = {}) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const buckets = new Map(), keep = [];
  const skip = new Set();
  for (const o of exclude) o && o.traverse(c => skip.add(c));
  group.traverse(o => {
    if (o === group || skip.has(o)) return;
    if (!o.isMesh || Array.isArray(o.material) || (opts.all ? o.material.opacity < 0.99 : (o.material.map || o.material.transparent))) { if (o.isMesh || o.isSprite) keep.push(o); return; }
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

// ------------------------------------------------------------------ seeded random numbers
// (the people themselves live in people.js)
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

// ------------------------------------------------------------------ props
export function productTexture(p) { return packagingTexture(p); }
export function productMaterial(p) { return productMaterials(p); }
// delivery cartons: printed cardboard sides (handling marks, hand-hole, barcode sticker) and a taped top
let cbSideM = null, cbTopM = null;
function cardboard() {
  cbSideM ||= new THREE.MeshStandardMaterial({ map: cardboardSide(), roughness: 0.92 });
  cbTopM ||= new THREE.MeshStandardMaterial({ map: cardboardTop(), roughness: 0.85 });
  return [cbSideM, cbTopM];
}
function carton(g, w, h, d) {
  const [side, top] = cardboard();
  B(g, w, h, d, 0, 0, h / 2, 0, { material: side });
  const t = new THREE.Mesh(cachedGeo(`cbtop${w},${d}`, () => new THREE.PlaneGeometry(d, w).rotateX(-Math.PI / 2).rotateY(Math.PI / 2)), top);
  t.position.y = h + 0.002; t.receiveShadow = true; g.add(t);
}
export function makeFBox(type) {
  const def = FURNITURE[type];
  const g = new THREE.Group();
  carton(g, 0.95, 0.5, 0.75);
  const lbl = makeLabel(def.icon + ' ' + def.name, 0.12, { bg: '#ffffff', color: '#1e293b', size: 34 }, 0.85);
  lbl.position.set(0, 0.3, 0.38); g.add(lbl);
  const l2 = lbl.clone(); l2.rotation.y = Math.PI; l2.position.z = -0.38; g.add(l2);
  return g;
}

const boxLabelMats = new Map();
export function makeBox(pid, color) {
  const g = new THREE.Group();
  const kind=PRODUCT_MAP[pid]?.cat;
  const dims=kind==='bakery'?[1.13,.83,1]:kind==='electronics'?[1.08,.88,1.04]:[1,1,1];
  g.scale.set(...dims);
  carton(g, 0.5, 0.36, 0.42);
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

