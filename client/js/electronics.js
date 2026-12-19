// Electronics department art: the printed boxes (a picture of the device on the front, the specs and what's in
// the box on the back, the brand down the sides), square thumbnails for the menus, and the demo devices that
// sit on the display table and hang on the TV wall. All brands are invented.
import * as THREE from 'three';
import { SHAPE_DIMS } from '/shared/data.js';

// brand, box colour scheme and a line of features per product
const TECH = {
  smartwatch: { brand: 'NOVA', model: 'Watch S2', bg: '#f5f5f4', ink: '#111827', accent: '#ef4444', feats: ['Heart rate & sleep', 'GPS · 5 ATM', '2-day battery'], size: '44 mm · Midnight' },
  headphones: { brand: 'SONORA', model: 'Studio ANC', bg: '#111317', ink: '#f5f5f4', accent: '#f59e0b', feats: ['Active noise cancelling', '40 h battery', 'Bluetooth 5.3'], size: 'Over-ear · Silver' },
  phone: { brand: 'NOVA', model: 'Halo Pro', bg: '#fafafa', ink: '#111827', accent: '#6366f1', feats: ['6.1" OLED display', 'Triple camera 48 MP', '256 GB'], size: '256 GB · Graphite' },
  tablet: { brand: 'NOVA', model: 'Tab 11', bg: '#fafafa', ink: '#111827', accent: '#0ea5e9', feats: ['11" Liquid display', 'All-day battery', '128 GB · Wi-Fi'], size: '128 GB · Silver' },
  console: { brand: 'PLAYCORE', model: 'PlayCore X', bg: '#0b1020', ink: '#f8fafc', accent: '#22d3ee', feats: ['4K 120 fps gaming', '1 TB SSD', 'Wireless controller'], size: '1 TB · White' },
  camera: { brand: 'PIXELON', model: 'Z50 Mirrorless', bg: '#18181b', ink: '#fafafa', accent: '#facc15', feats: ['24 MP full frame', '4K video', '24-70 mm lens kit'], size: 'Body + lens' },
  laptop: { brand: 'NOVA', model: 'Book Air 14', bg: '#fafafa', ink: '#111827', accent: '#8b5cf6', feats: ['14" Retina display', '16 GB · 512 GB SSD', '18 h battery'], size: '512 GB · Space Grey' },
  tv: { brand: 'VISTAR', model: 'Smart TV 43', bg: '#0f172a', ink: '#f8fafc', accent: '#38bdf8', feats: ['4K UHD · HDR10', 'Smart apps built in', 'Dolby Audio'], size: '43" · 108 cm' },
};
export const isTech = (p) => p && p.cat === 'electronics';
const T = (p) => TECH[p.id] || { brand: 'NOVA', model: p.name, bg: '#fafafa', ink: '#111827', accent: '#6366f1', feats: [], size: '' };

function canvas(W, H) { const c = document.createElement('canvas'); c.width = W; c.height = H; return [c, c.getContext('2d')]; }
function tex(c, aniso = 8) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t; }
function rr(g, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

// a bright screen picture: a soft colourful wallpaper with a few app tiles (phones, tablets) or a landscape (TV)
function wallpaper(g, x, y, w, h, seed = 0, kind = 'abstract') {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  if (kind === 'landscape') {
    const sky = g.createLinearGradient(0, y, 0, y + h); sky.addColorStop(0, '#163267'); sky.addColorStop(0.55, '#ff8267'); sky.addColorStop(1, '#ffbf63');
    g.fillStyle = sky; g.fillRect(x, y, w, h);
    g.fillStyle = '#fff3c4'; g.beginPath(); g.arc(x + w * 0.68, y + h * 0.5, h * 0.12, 0, Math.PI * 2); g.fill();
    for (const [c, k, a] of [['#823f70', 0.62, 0.9], ['#472961', 0.72, 1.3], ['#161d43', 0.84, 2.1]]) {
      g.fillStyle = c; g.beginPath(); g.moveTo(x, y + h);
      for (let i = 0; i <= 24; i++) { const t = i / 24; g.lineTo(x + w * t, y + h * k - Math.abs(Math.sin(t * 7 * a + seed + k * 9)) * h * 0.16); }
      g.lineTo(x + w, y + h); g.fill();
    }
  } else {
    const hue = [250, 200, 320, 160, 20][seed % 5];
    const gr = g.createLinearGradient(x, y, x + w, y + h); gr.addColorStop(0, `hsl(${hue},85%,62%)`); gr.addColorStop(1, `hsl(${(hue + 70) % 360},80%,45%)`);
    g.fillStyle = gr; g.fillRect(x, y, w, h);
    for (let k = 0; k < 3; k++) { g.fillStyle = `hsla(${(hue + 30 + k * 40) % 360},90%,75%,0.35)`; g.beginPath(); g.ellipse(x + w * (0.2 + k * 0.3), y + h * (0.3 + k * 0.2), w * 0.45, h * 0.18, 0.5 + k, 0, Math.PI * 2); g.fill(); }
  }
  g.restore();
}
function appGrid(g, x, y, w, h) {
  const cols = 4, s = w / (cols * 1.6), gap = (w - cols * s) / (cols + 1);
  const cs = ['#f97316', '#22c55e', '#3b82f6', '#eab308', '#ec4899', '#14b8a6', '#a855f7', '#ef4444'];
  for (let r = 0; r < 4 && y + gap + r * (s + gap) + s < y + h * 0.8; r++) for (let c = 0; c < cols; c++) { g.fillStyle = cs[(r * cols + c) % cs.length]; rr(g, x + gap + c * (s + gap), y + h * 0.12 + r * (s + gap * 1.4), s, s, s * 0.25); g.fill(); }
}

// ---------------------------------------------------------------- the devices, drawn (box fronts and thumbnails)
const DRAW = {
  phone(g, x, y, w, h) {
    const pw = Math.min(w * 0.48, h * 0.46), ph = pw * 2.05, px = x + (w - pw) / 2, py = y + (h - ph) / 2;
    g.fillStyle = '#1f2937'; rr(g, px, py, pw, ph, pw * 0.16); g.fill();
    wallpaper(g, px + pw * 0.05, py + pw * 0.05, pw * 0.9, ph - pw * 0.1, 1); appGrid(g, px + pw * 0.05, py + pw * 0.05, pw * 0.9, ph - pw * 0.1);
    g.fillStyle = '#0b0b0b'; rr(g, px + pw * 0.36, py + pw * 0.08, pw * 0.28, pw * 0.07, pw * 0.035); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1.5; rr(g, px, py, pw, ph, pw * 0.16); g.stroke();
  },
  tablet(g, x, y, w, h) {
    const tw = Math.min(w * 0.8, h * 0.62), th = tw * 1.38, tx = x + (w - tw) / 2, ty = y + (h - th) / 2;
    g.fillStyle = '#d1d5db'; rr(g, tx, ty, tw, th, tw * 0.07); g.fill();
    g.fillStyle = '#111'; rr(g, tx + tw * 0.03, ty + tw * 0.03, tw * 0.94, th - tw * 0.06, tw * 0.05); g.fill();
    wallpaper(g, tx + tw * 0.06, ty + tw * 0.06, tw * 0.88, th - tw * 0.12, 3); appGrid(g, tx + tw * 0.06, ty + tw * 0.06, tw * 0.88, th - tw * 0.12);
  },
  laptop(g, x, y, w, h) {
    const lw = Math.min(w * 0.82, h * 1.25), lh = lw * 0.6, lx = x + (w - lw) / 2, ly = y + (h - lh * 1.12) / 2;
    g.fillStyle = '#9ca3af'; rr(g, lx, ly, lw, lh, lw * 0.03); g.fill();
    g.fillStyle = '#0b0b0b'; rr(g, lx + lw * 0.025, ly + lw * 0.025, lw * 0.95, lh - lw * 0.04, lw * 0.02); g.fill();
    wallpaper(g, lx + lw * 0.04, ly + lw * 0.04, lw * 0.92, lh - lw * 0.07, 0);
    g.fillStyle = '#cbd5e1'; g.beginPath(); g.moveTo(lx - lw * 0.08, ly + lh + lh * 0.09); g.lineTo(lx + lw * 1.08, ly + lh + lh * 0.09); g.lineTo(lx + lw, ly + lh); g.lineTo(lx, ly + lh); g.fill();
    g.fillStyle = '#94a3b8'; g.fillRect(lx + lw * 0.42, ly + lh + lh * 0.01, lw * 0.16, lh * 0.03);
  },
  smartwatch(g, x, y, w, h) {
    const s = Math.min(w, h) * 0.5, cx = x + w / 2, cy = y + h / 2;
    g.fillStyle = '#1f2937'; rr(g, cx - s * 0.36, y + h * 0.04, s * 0.72, h * 0.92, s * 0.2); g.fill(); // strap
    for (let i = 0; i < 6; i++) { g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(cx - s * 0.3, y + h * 0.08 + i * h * 0.03, s * 0.6, 1.5); g.fillRect(cx - s * 0.3, y + h * 0.75 + i * h * 0.03, s * 0.6, 1.5); }
    g.fillStyle = '#374151'; rr(g, cx - s * 0.52, cy - s * 0.62, s * 1.04, s * 1.24, s * 0.28); g.fill();
    g.fillStyle = '#000'; rr(g, cx - s * 0.45, cy - s * 0.55, s * 0.9, s * 1.1, s * 0.22); g.fill();
    g.strokeStyle = '#ef4444'; g.lineWidth = s * 0.08; g.lineCap = 'round'; g.beginPath(); g.arc(cx, cy, s * 0.32, -Math.PI / 2, Math.PI * 1.1); g.stroke();
    g.strokeStyle = '#22c55e'; g.beginPath(); g.arc(cx, cy, s * 0.21, -Math.PI / 2, Math.PI * 0.7); g.stroke();
    g.strokeStyle = '#38bdf8'; g.beginPath(); g.arc(cx, cy, s * 0.1, -Math.PI / 2, Math.PI * 0.2); g.stroke();
    g.fillStyle = '#6b7280'; g.fillRect(cx + s * 0.5, cy - s * 0.2, s * 0.08, s * 0.22);
  },
  headphones(g, x, y, w, h) {
    const s = Math.min(w, h) * 0.42, cx = x + w / 2, cy = y + h * 0.52;
    g.strokeStyle = '#cbd5e1'; g.lineWidth = s * 0.16; g.lineCap = 'round'; g.beginPath(); g.arc(cx, cy, s * 0.95, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
    g.strokeStyle = '#6b7280'; g.lineWidth = s * 0.07; g.beginPath(); g.arc(cx, cy, s * 0.95, Math.PI * 1.12, Math.PI * 1.88); g.stroke();
    for (const sx of [-1, 1]) {
      g.fillStyle = '#d1d5db'; rr(g, cx + sx * s * 0.95 - s * 0.32, cy - s * 0.1, s * 0.64, s * 0.95, s * 0.3); g.fill();
      g.fillStyle = '#374151'; rr(g, cx + sx * s * 0.95 - s * 0.22 - sx * s * 0.08, cy + s * 0.02, s * 0.44, s * 0.72, s * 0.2); g.fill();
    }
  },
  camera(g, x, y, w, h) {
    const cw = Math.min(w * 0.82, h * 1.2), ch = cw * 0.62, cx = x + (w - cw) / 2, cy = y + (h - ch) / 2 + ch * 0.06;
    g.fillStyle = '#27272a'; rr(g, cx, cy, cw, ch, cw * 0.06); g.fill();
    g.fillStyle = '#3f3f46'; rr(g, cx + cw * 0.3, cy - ch * 0.16, cw * 0.36, ch * 0.22, cw * 0.03); g.fill();
    g.fillStyle = '#18181b'; rr(g, cx - cw * 0.02, cy + ch * 0.05, cw * 0.2, ch * 0.9, cw * 0.06); g.fill(); // grip
    const lx = cx + cw * 0.52, ly = cy + ch * 0.55, lr = ch * 0.42;
    for (const [r, c] of [[1, '#52525b'], [0.85, '#18181b'], [0.62, '#1e3a8a'], [0.36, '#0b1023']]) { g.fillStyle = c; g.beginPath(); g.arc(lx, ly, lr * r, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = 'rgba(255,255,255,0.5)'; g.beginPath(); g.arc(lx - lr * 0.2, ly - lr * 0.2, lr * 0.1, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ef4444'; g.beginPath(); g.arc(cx + cw * 0.86, cy + ch * 0.15, cw * 0.025, 0, Math.PI * 2); g.fill();
  },
  console(g, x, y, w, h) {
    const bw = Math.min(w * 0.36, h * 0.5), bh = bw * 1.5, bx = x + w * 0.32 - bw / 2, by = y + (h - bh) / 2;
    g.fillStyle = '#f8fafc'; rr(g, bx, by, bw, bh, bw * 0.1); g.fill(); g.fillStyle = '#111827'; g.fillRect(bx + bw * 0.44, by, bw * 0.12, bh);
    g.fillStyle = '#22d3ee'; g.fillRect(bx + bw * 0.1, by + bh * 0.1, bw * 0.25, 2.5);
    const px = x + w * 0.7, py = y + h * 0.58, s = Math.min(w, h) * 0.22; // controller
    g.fillStyle = '#e5e7eb'; g.beginPath(); g.ellipse(px - s * 0.55, py + s * 0.2, s * 0.42, s * 0.55, 0.4, 0, Math.PI * 2); g.ellipse(px + s * 0.55, py + s * 0.2, s * 0.42, s * 0.55, -0.4, 0, Math.PI * 2); g.fill();
    rr(g, px - s * 0.8, py - s * 0.35, s * 1.6, s * 0.75, s * 0.3); g.fill();
    g.fillStyle = '#374151'; for (const sx of [-0.4, 0.4]) { g.beginPath(); g.arc(px + sx * s, py + s * 0.1, s * 0.16, 0, Math.PI * 2); g.fill(); }
    for (const [dx, dy, c] of [[0.55, -0.1, '#ef4444'], [0.7, 0.02, '#3b82f6'], [0.55, 0.14, '#22c55e'], [0.4, 0.02, '#eab308']]) { g.fillStyle = c; g.beginPath(); g.arc(px + dx * s, py + dy * s - s * 0.05, s * 0.055, 0, Math.PI * 2); g.fill(); }
  },
  tv(g, x, y, w, h) {
    const tw = Math.min(w * 0.86, h * 1.4), th = tw * 0.58, tx = x + (w - tw) / 2, ty = y + (h - th) / 2 - th * 0.05;
    g.fillStyle = '#0b0b0b'; rr(g, tx, ty, tw, th, tw * 0.01); g.fill();
    wallpaper(g, tx + tw * 0.012, ty + tw * 0.012, tw * 0.976, th - tw * 0.024, 2, 'landscape');
    g.fillStyle = '#1f2937'; g.fillRect(tx + tw * 0.15, ty + th, tw * 0.05, th * 0.08); g.fillRect(tx + tw * 0.8, ty + th, tw * 0.05, th * 0.08);
  },
};

// ---------------------------------------------------------------- printed box faces
const cache = new Map();
function face(p) { const d = SHAPE_DIMS[p.shape] || SHAPE_DIMS.box; return { w: d.w, h: d.h, d: d.d }; }
// the front: brand at the top, the device big in the middle, the model name and three features
export function techFront(p) {
  const k = 'f' + p.id; if (cache.has(k)) return cache.get(k);
  const f = face(p), long = 1024, W = f.w >= f.h ? long : Math.round(long * f.w / f.h), H = f.w >= f.h ? Math.round(long * f.h / f.w) : long;
  const [c, g] = canvas(W, H), t = T(p), u = Math.min(W, H) / 256; // u: one unit of type size
  g.fillStyle = t.bg; g.fillRect(0, 0, W, H);
  const dark = t.bg < '#80'; // dark boxes get a soft glow behind the device
  if (dark) { const gr = g.createRadialGradient(W / 2, H * 0.5, 5, W / 2, H * 0.5, Math.max(W, H) * 0.6); gr.addColorStop(0, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, H); }
  g.fillStyle = t.accent; g.fillRect(0, H - 6 * u, W, 6 * u);
  g.textBaseline = 'middle'; g.fillStyle = t.ink;
  g.font = `800 ${Math.round(22 * u)}px "Barlow", Arial, sans-serif`; g.textAlign = 'left'; g.fillText(t.brand, 14 * u, 22 * u);
  const wide = W > H * 1.2;
  let size = Math.round((wide ? 30 : 26) * u); g.font = `700 ${size}px "Barlow", Arial, sans-serif`;
  while (g.measureText(t.model).width > (wide ? W * 0.34 : W * 0.9) && size > 8) { size--; g.font = `700 ${size}px "Barlow", Arial, sans-serif`; }
  // tall boxes: the name and features at the bottom (kept inside the face), the device above them
  const tx = wide ? W * 0.64 : W / 2, ty = wide ? H * 0.36 : Math.min(H * 0.77, H - 10 * u - (t.feats.length - 1) * 15 * u - size * 0.9 - 8 * u);
  const area = wide ? [W * 0.06, H * 0.12, W * 0.56, H * 0.8] : [W * 0.06, H * 0.13, W * 0.88, ty - size * 0.75 - H * 0.13];
  // Studio backdrop with a soft contact shadow under the product illustration.
  const [ax, ay, aw, ah] = area;
  g.save();
  g.translate(ax + aw * 0.5, ay + ah * 0.94);
  g.scale(aw * 0.49, ah * 0.08);
  const shadow = g.createRadialGradient(0,0,0,0,0,1);
  shadow.addColorStop(0, 'rgba(6,16,35,.35)');
  shadow.addColorStop(1, 'rgba(6,16,35,0)');
  g.fillStyle = shadow; g.fillRect(-1,-1,2,2);
  g.restore();
  g.save(); g.shadowBlur = 6 * u; g.shadowColor = 'rgba(6,16,35,.22)'; g.shadowOffsetY = 3 * u;
  (DRAW[p.id] || DRAW.phone)(g, ...area);
  g.restore();
  const gloss = g.createLinearGradient(0,0,W,H);
  for (const [pos,alpha] of [[0,.02],[.32,.04],[.33,.15],[.52,0],[1,.05]]) gloss.addColorStop(pos, 'rgba(255,255,255,' + alpha + ')');
  g.fillStyle = gloss; g.fillRect(0,0,W,H);
  g.font = `700 ${size}px "Barlow", Arial, sans-serif`; g.fillStyle = t.ink; g.textAlign = wide ? 'left' : 'center';
  g.fillText(t.model, tx, ty);
  g.font = `500 ${Math.round(12 * u)}px "Barlow", Arial, sans-serif`; g.globalAlpha = 0.75;
  t.feats.forEach((s, i) => g.fillText(s, tx, ty + (size * 0.9) + i * 15 * u, wide ? W * 0.34 : W * 0.9));
  g.globalAlpha = 1;
  const out = tex(c); cache.set(k, out); return out;
}
// the back: what's in the box, the specs, legal small print, a barcode and the recycling marks
export function techBack(p) {
  const k = 'b' + p.id; if (cache.has(k)) return cache.get(k);
  const f = face(p), long = 1024, W = f.w >= f.h ? long : Math.round(long * f.w / f.h), H = f.w >= f.h ? Math.round(long * f.h / f.w) : long;
  const [c, g] = canvas(W, H), t = T(p), u = Math.min(W, H) / 256, m = 12 * u;
  g.fillStyle = t.bg; g.fillRect(0, 0, W, H);
  g.fillStyle = t.ink; g.textBaseline = 'top'; g.textAlign = 'left';
  g.font = `800 ${Math.round(16 * u)}px "Barlow", Arial, sans-serif`; g.fillText(`${t.brand} ${t.model}`, m, m);
  g.fillStyle = t.accent; g.fillRect(m, m + 22 * u, W - 2 * m, 2 * u);
  g.fillStyle = t.ink; g.font = `700 ${Math.round(11 * u)}px "Barlow", Arial, sans-serif`; g.fillText('WHAT\'S IN THE BOX', m, m + 32 * u);
  g.font = `400 ${Math.round(10 * u)}px "Barlow", Arial, sans-serif`;
  const inBox = { phone: ['Phone', 'USB-C cable', 'Documentation'], tablet: ['Tablet', 'USB-C cable', 'Documentation'], laptop: ['Laptop', '65 W charger', 'USB-C cable'], smartwatch: ['Watch', 'Sport band (M/L)', 'Magnetic charger'], headphones: ['Headphones', 'Carry case', 'Audio & USB-C cables'], camera: ['Camera body', '24-70 mm lens', 'Battery & charger'], console: ['Console', 'Wireless controller', 'HDMI 2.1 cable'], tv: ['TV & stand', 'Remote control', 'Power cable'] }[p.id] || ['Device', 'Cable'];
  inBox.forEach((s, i) => g.fillText('·  ' + s, m, m + (46 + i * 13) * u));
  const y0 = m + (52 + inBox.length * 13) * u;
  g.font = `700 ${Math.round(11 * u)}px "Barlow", Arial, sans-serif`; g.fillText('SPECIFICATIONS', m, y0);
  g.font = `400 ${Math.round(10 * u)}px "Barlow", Arial, sans-serif`;
  [...t.feats, t.size].forEach((s, i) => g.fillText(s, m, y0 + (14 + i * 13) * u, W - 2 * m));
  g.globalAlpha = 0.6; g.font = `400 ${Math.round(7 * u)}px "Barlow", Arial, sans-serif`;
  g.fillText('Designed by ' + t.brand.charAt(0) + t.brand.slice(1).toLowerCase() + ' Labs. 2-year limited warranty.', m, H - 40 * u, W - 2 * m);
  g.globalAlpha = 1;
  g.fillStyle = '#fff'; g.fillRect(W - 80 * u, H - 32 * u, 68 * u, 24 * u); g.fillStyle = '#111';
  for (let i = 0, x = W - 76 * u; x < W - 16 * u; i++) { const bw = (1 + ((i * 7 + p.id.length) % 3)) * u * 0.8; g.fillRect(x, H - 29 * u, bw, 16 * u); x += bw + (1 + (i % 2)) * u * 0.8; }
  g.strokeStyle = t.ink; g.lineWidth = 1.2 * u; g.strokeRect(m, H - 28 * u, 14 * u, 14 * u); g.font = `700 ${Math.round(8 * u)}px Arial`; g.fillStyle = t.ink; g.fillText('CE', m + 18 * u, H - 25 * u);
  const out = tex(c); cache.set(k, out); return out;
}
// the sides and top: the brand colour with the brand name and the model
export function techSide(p) {
  const k = 's' + p.id; if (cache.has(k)) return cache.get(k);
  const [c, g] = canvas(128, 256), t = T(p);
  g.fillStyle = t.bg; g.fillRect(0, 0, 128, 256);
  g.fillStyle = t.accent; g.fillRect(0, 238, 128, 18);
  g.save(); g.translate(64, 128); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = t.ink; g.font = '800 30px "Barlow", Arial, sans-serif'; g.fillText(t.brand, -40, -18); g.font = '500 22px "Barlow", Arial, sans-serif'; g.fillText(t.model, 20, 22, 200);
  g.restore();
  const out = tex(c, 4); cache.set(k, out); return out;
}
// a square picture of the device for the menus (order list, licences, product cards)
export function techThumb(p) {
  const [c, g] = canvas(128, 128), t = T(p);
  g.fillStyle = t.bg; rr(g, 0, 0, 128, 128, 14); g.fill();
  (DRAW[p.id] || DRAW.phone)(g, 8, 8, 112, 112);
  return c.toDataURL('image/png');
}

// ---------------------------------------------------------------- demo devices (3D) for the display fixtures
let screenMats = null;
function screens() {
  if (screenMats) return screenMats;
  const mk = (kind, seed, W, H) => {
    W *= 5; H *= 5;
    const [c, g] = canvas(W, H);
    const sky = g.createLinearGradient(0,0,0,H);
    sky.addColorStop(0,seed%2 ? '#201953' : '#005187');
    sky.addColorStop(0.42,'#f79070'); sky.addColorStop(0.62,'#ffe5ab'); sky.addColorStop(1,'#27477b');
    g.fillStyle=sky; g.fillRect(0,0,W,H);
    g.fillStyle='#fff7ce'; g.beginPath(); g.arc(W*0.68,H*0.42,H*0.085,0,Math.PI*2); g.fill();
    for (let layer=0;layer<5;layer++) {
      g.fillStyle=['#cc6867','#914567','#52385e','#252d52','#0a1930'][layer];
      g.beginPath(); g.moveTo(0,H);
      for (let i=0;i<=W;i++) {
        const u=i/W, a=u*9+layer*8+seed;
        g.lineTo(i,H*(0.48+0.095*layer+Math.sin(a)*0.084+Math.sin(a*3.2)*0.026+Math.sin(a*12)*0.009+Math.sin(i*43)*0.004));
      }
      g.lineTo(W,H); g.fill();
    }
    if (kind !== 'landscape') {
      g.textAlign='center'; g.fillStyle='white'; g.font='500 '+Math.round(H*0.107)+'px Arial';
      g.fillText('09:41',W/2,H*0.235);
      const d=Math.min(H*0.085,W*0.138);
      g.fillStyle='#ffffff40'; rr(g,W/2-2.9*d,H-1.64*d,5.8*d,1.36*d,d*0.35); g.fill();
      ['#1289ff','#fb6939','#1ac07b','#8654dd'].forEach((color,i)=>{
        const x=W/2+(i-1.5)*d*1.36;
        g.fillStyle=color; rr(g,x-d/2,H-1.48*d,d,d,d*0.24); g.fill();
        g.fillStyle='white'; g.font='bold '+d*0.67+'px Arial'; g.fillText(['@','▶','☎','♫'][i],x,H-0.76*d);
      });
    }
    const t = tex(c, 4);
    return new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.55, roughness: 0.25 });
  };
  screenMats = { phone: mk('abstract', 1, 64, 128), tablet: mk('abstract', 3, 96, 128), laptop: mk('abstract', 0, 160, 100), tv: mk('landscape', 2, 256, 144), tv2: mk('abstract', 4, 256, 144) };
  return screenMats;
}
// shared (never disposed) materials and geometries: every display fixture reuses them
const M = {};
const darkBody = () => (M.dark ||= new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.35, metalness: 0.5 }));
const alu = () => (M.alu ||= new THREE.MeshStandardMaterial({ color: 0xb8bec7, roughness: 0.3, metalness: 0.8 }));
function keys() {
  if (M.keys) return M.keys;
  const [c, g] = canvas(560, 200);
  g.fillStyle = '#606b7d'; g.fillRect(0,0,560,200);
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 14; col++) {
      const space = row === 4 && col === 4;
      rr(g, col*40+2, row*40+2, space ? 236 : 36, 36, 5);
      g.fillStyle = '#161b25'; g.fill();
      g.fillStyle = '#c3d8ed'; g.fillRect(col*40+14, row*40+14, space ? 210 : 8, 3);
      if (space) col += 5;
    }
  }
  return M.keys = new THREE.MeshStandardMaterial({ map: tex(c), roughness: 0.58 });
}
const bezel = () => (M.bezel ||= new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.4, metalness: 0.3 }));
const GEO = new Map();
const boxG = (w, h, d) => { const k = `b${w},${h},${d}`; if (!GEO.has(k)) GEO.set(k, new THREE.BoxGeometry(w, h, d)); return GEO.get(k); };
const planeG = (w, h) => { const k = `p${w},${h}`; if (!GEO.has(k)) GEO.set(k, new THREE.PlaneGeometry(w, h)); return GEO.get(k); };
function box(parent, w, h, d, material, x, y, z) { const m = new THREE.Mesh(boxG(w, h, d), material); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; }
function screen(parent, w, h, material, x, y, z) { const m = new THREE.Mesh(planeG(w, h), material); m.position.set(x, y, z); parent.add(m); return m; }
import {sculpt} from './sculpt.js';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
function part(parent,geometry,material,x,y,z){
 const m=new THREE.Mesh(geometry,material);m.position.set(x,y,z);m.castShadow=true;parent.add(m);return m;
}
const ceramic=()=>M.ceramic||=new THREE.MeshStandardMaterial({color:0xeeeeef,roughness:.26,metalness:.14,side:THREE.DoubleSide});
const glow=()=>M.glow||=new THREE.MeshBasicMaterial({color:0x60dbff});
function round(parent,w,h,d,r,mat,x,y,z){
 const k=[w,h,d,r].join('/');
 if(!GEO.has(k))GEO.set(k,new RoundedBoxGeometry(w,h,d,2,r));
 return part(parent,GEO.get(k),mat,x,y,z);
}
function glass(mode){
 if(M[mode])return M[mode];
 const wide=mode==='slate',W=wide?1024:448,H=wide?640:920;
 const [c,g]=canvas(W,H);
 g.fillStyle='#090e1a';g.fillRect(0,0,W,H);
 rr(g,3,3,W-6,H-6,wide?24:57);g.clip();
 if(mode==='halo'){
   for(let j=0;j<6;j++){
     g.shadowColor=j<3?'#6ddaff':'#ffdbb3';g.shadowBlur=30;
     const y=13+j*151;
     rr(g,11,y,W-22,138,61);g.fillStyle='#030d17';g.fill();
     g.strokeStyle='#ceecff';g.lineWidth=4;g.stroke();
   }
   g.shadowBlur=0;
 }else{
   g.fillStyle=wide?'#ffc1b9':'#c1c8d3';g.fillRect(0,0,W,H);
   for(let j=0;j<4;j++){
     const a=wide?[[.03,.61],[.67,.1],[.89,.83],[.29,.96]][j]:[[.14,.17],[.96,.33],[.18,.78],[.88,1]][j];
     const x=a[0]*W,y=a[1]*H,r=wide?380:345;
     const grad=g.createRadialGradient(x-r*.5,y-r*.43,0,x,y,r);
     grad.addColorStop(0,wide?'#ffe1cb':'#fff3de');grad.addColorStop(1,wide?['#9077ed','#f68692','#ff9675','#9f83f5'][j]:['#a9a5a9','#7f889c','#637696','#354461'][j]);
     g.fillStyle=grad;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill();
   }
 }
 if(!wide){g.fillStyle='#070912';rr(g,mode==='halo'?160:211,22,mode==='halo'?128:26,28,14);g.fill()}
 return M[mode]=new THREE.MeshBasicMaterial({map:tex(c),toneMapped:false});
}
function stand(parent,x,y,z,w){
 const g=new THREE.Group();parent.add(g);g.position.set(x,y,z);
 round(g,w,.013,.097,.006,alu(),0,.0065,-.022);
 const p=new THREE.Group();g.add(p);p.position.y=.014;p.rotation.x=-.24;
 box(g,.023,.075,.019,alu(),0,.044,-.055);return p;
}
export function demoPhone(parent,x,y,z,style=0,back=false){
 const p=stand(parent,x,y,z,.081);p.rotation.y=back?Math.PI:0;
 p.rotation.x=back?.24:-.24;
 round(p,.094,.19,.013,.006,style?darkBody():ceramic(),0,.095,0);
 round(p,.092,.188,.005,.002,bezel(),0,.095,.006);
 screen(p,.089,.184,glass(style?'ice':'halo'),0,.095,.0087);
 box(p,.002,.033,.004,alu(),.047,.111,0);
 if(!style)round(p,.087,.062,.007,.003,ceramic(),0,.156,-.008);
 for(let i=0;i<3;i++){
  const u=!style&&i===2?-.004:.027,v=style?.17-i*.028:[.17,.141,.156][i];
  const depth=style?-.006:-.011;
  part(p,sculpt('Optic').rotateX(-Math.PI/2),alu(),u,v,depth);
  part(p,new THREE.CircleGeometry(.0118,24).rotateY(Math.PI),bezel(),u,v,depth-.0061);
  part(p,new THREE.CircleGeometry(.007,18).rotateY(Math.PI),darkBody(),u,v,depth-.0064);
  part(p,new THREE.CircleGeometry(.0016,10).rotateY(Math.PI),glow(),u-.003,v+.003,depth-.0066);
 }
 part(p,new THREE.CircleGeometry(.004,14).rotateY(Math.PI),ceramic(),-.022,.171,-.012);
 return p;
}
export function demoTablet(parent,x,y,z){
 const p=stand(parent,x,y,z,.19);
 round(p,.324,.212,.014,.006,alu(),0,.106,0);
 round(p,.321,.209,.004,.002,bezel(),0,.106,.007);
 screen(p,.303,.19,glass('slate'),0,.106,.0092);
 round(p,.009,.216,.009,.004,ceramic(),.149,.108,.016).rotation.z=-.18;
 box(p,.008,.012,.008,alu(),.149,.108,.016).rotation.z=-.18;
 box(p,.008,.015,.009,alu(),.172,.1,.004);return p;
}
export function demoConsole(parent,x,y,z){
 const g=new THREE.Group();g.position.set(x,y,z);parent.add(g);
 round(g,.153,.017,.25,.007,bezel(),0,.008,0);
 round(g,.081,.385,.201,.028,bezel(),0,.202,0);
 for(const d of [-1,1]){
  const wing=part(g,sculpt('Wing'),ceramic(),0,.017,0);wing.scale.x=d;
  box(g,.003,.333,.004,glow(),d*.036,.205,.102);
  for(let i=0;i<11;i++)box(g,.012,.004,.145,darkBody(),d*.036,.30+i*.008,-.006);
 }
 for(let i=0;i<2;i++)box(g,.006,.011,.003,alu(),0,.09+i*.024,.101);
 const pad=new THREE.Group();g.add(pad);pad.position.set(.148,.057,.109);pad.rotation.x=-.39;
 part(pad,sculpt('Pad'),ceramic(),0,0,0);
 round(pad,.082,.034,.008,.004,bezel(),0,.012,.024);
 for(const d of [-1,1]){
   part(pad,sculpt('Grip'),ceramic(),d*.069,-.052,-.013).scale.x=-d;
   part(pad,new THREE.CylinderGeometry(.011,.012,.016,16).rotateX(Math.PI/2),bezel(),d*.025,-.014,.027);
   for(let i=0;i<4;i++)part(pad,new THREE.CylinderGeometry(.004,.004,.007,9).rotateX(Math.PI/2),darkBody(),d*.059+.009*Math.cos(i*Math.PI/2),.001+.009*Math.sin(i*Math.PI/2),.019);
 }
}

export function demoLaptop(parent, x, y, z) {
  const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g);
  box(g, 0.32, 0.012, 0.22, alu(), 0, 0.006, 0);
  box(g, 0.28, 0.002, 0.1, keys(), 0, 0.013, -0.02);
  box(g, 0.105, 0.001, 0.059, darkBody(), 0, 0.0125, 0.07);
  box(g, 0.102, 0.001, 0.056, alu(), 0, 0.013, 0.07);
  const lid = new THREE.Group(); lid.position.set(0, 0.012, -0.11); lid.rotation.x = -0.25; g.add(lid);
  box(lid, 0.32, 0.21, 0.008, alu(), 0, 0.105, 0);
  screen(lid, 0.3, 0.19, screens().laptop, 0, 0.107, 0.0042);
  return g;
}
// a flat TV for the wall, its screen lit
export function demoTV(parent, x, y, z, w = 0.9, alt = false) {
  const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g);
  const h = +(w * 0.58).toFixed(3);
  box(g, w, h, 0.03, bezel(), 0, 0, 0);
  box(g, w * 0.65, 0.006, 0.008, alu(), 0, -h / 2 + 0.004, 0.016);
  box(g, 0.012, 0.004, 0.003, (M.led ||= new THREE.MeshBasicMaterial({ color: 0x64ffd4 })), w * 0.43, -h / 2 + 0.005, 0.016);
  screen(g, w - 0.02, h - 0.02, alt ? screens().tv2 : screens().tv, 0, 0, 0.0155);
  return g;
}
