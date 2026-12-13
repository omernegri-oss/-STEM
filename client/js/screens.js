// Pictures drawn once for the store's equipment: the till screen, the customer display, the card terminal
// (screen and keypad), the scanner glass, the office computer's StoreOS dashboard, a keyboard and a monitor
// bezel. Each is a small canvas, cached, shared by every fixture that shows it.
import * as THREE from 'three';

const cache = new Map();
function canvasTex(key, w, h, draw, opts = {}) {
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (opts.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  cache.set(key, t);
  return t;
}
const font = (w, px, fam = 'Barlow') => `${w} ${px}px "${fam}", "Archivo", sans-serif`;
function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); }

// the cashier's till: a receipt list on the left, the total and big buttons on the right
export function tillScreen() {
  return canvasTex('till', 512, 320, (g, W, H) => {
    g.fillStyle = '#eef1f4'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#1f2a37'; g.fillRect(0, 0, W, 34);
    g.fillStyle = '#e5e7eb'; g.font = font(600, 18); g.fillText('REGISTER 1', 12, 23); g.textAlign = 'right'; g.fillText('09:41', W - 12, 23); g.textAlign = 'left';
    const items = [['Whole Milk 1L', '1.29'], ['Corn Flakes', '3.49'], ['Bananas  0.84 kg', '1.42'], ['Tomato Pasta', '0.99'], ['Cheddar 200 g', '2.79'], ['Sparkling Water', '0.69']];
    g.fillStyle = '#ffffff'; rr(g, 10, 44, 300, 266, 6); g.fill();
    g.font = font(500, 17);
    items.forEach(([n, p], i) => { const y = 72 + i * 30; g.fillStyle = i % 2 ? '#ffffff' : '#f6f7f9'; g.fillRect(14, y - 20, 292, 28); g.fillStyle = '#1f2328'; g.fillText(n, 22, y); g.textAlign = 'right'; g.fillText(p, 296, y); g.textAlign = 'left'; });
    g.fillStyle = '#1f2a37'; rr(g, 322, 44, 180, 92, 6); g.fill();
    g.fillStyle = '#9ca3af'; g.font = font(600, 16); g.fillText('TOTAL', 336, 70);
    g.fillStyle = '#ffffff'; g.font = font(700, 40, 'Barlow Condensed'); g.fillText('$10.67', 336, 116);
    const btn = (y, c, t) => { g.fillStyle = c; rr(g, 322, y, 180, 50, 6); g.fill(); g.fillStyle = '#fff'; g.font = font(700, 20); g.textAlign = 'center'; g.fillText(t, 412, y + 32); g.textAlign = 'left'; };
    btn(146, '#16a34a', 'PAY'); btn(204, '#2563eb', 'CARD'); btn(262, '#9ca3af', 'VOID');
  });
}
// the small display facing the customer
export function customerDisplay() {
  return canvasTex('cdisp', 256, 128, (g, W, H) => {
    g.fillStyle = '#0b1a14'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#5eead4'; g.font = font(600, 20); g.fillText('Sparkling Water', 14, 34); g.textAlign = 'right'; g.fillText('0.69', W - 14, 34); g.textAlign = 'left';
    g.fillStyle = '#a7f3d0'; g.font = font(700, 44, 'Barlow Condensed'); g.fillText('TOTAL', 14, 100); g.textAlign = 'right'; g.fillText('$10.67', W - 14, 100);
  });
}
// card terminal: screen above a 4x4 keypad (number keys, then red, yellow, green)
export function terminalFace() {
  return canvasTex('pinpad', 160, 300, (g, W, H) => {
    g.fillStyle = '#1b1e22'; g.fillRect(0, 0, W, H);
    const sg = g.createLinearGradient(0, 14, 0, 120); sg.addColorStop(0, '#1d4ed8'); sg.addColorStop(1, '#1e3a8a');
    g.fillStyle = sg; rr(g, 12, 14, W - 24, 104, 6); g.fill();
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = font(600, 17); g.fillText('$10.67', W / 2, 46);
    g.font = font(500, 13); g.fillText('Tap, insert or', W / 2, 74); g.fillText('swipe card', W / 2, 92);
    g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 2; for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(W / 2 - 10, 108, 6 + k * 5, -0.7, 0.7); g.stroke(); }
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];
    keys.forEach((k, i) => { const x = 16 + (i % 3) * 44, y = 134 + Math.floor(i / 3) * 36; g.fillStyle = '#3a3f46'; rr(g, x, y, 38, 30, 5); g.fill(); g.fillStyle = '#e5e7eb'; g.font = font(600, 16); g.fillText(k, x + 19, y + 21); });
    [['#dc2626', 'X'], ['#eab308', '<'], ['#16a34a', 'O']].forEach(([c, t], i) => { const x = 16 + i * 44, y = 134 + 4 * 36; g.fillStyle = c; rr(g, x, y, 38, 26, 5); g.fill(); g.fillStyle = '#111'; g.font = font(700, 15); g.fillText(t, x + 19, y + 18); });
    g.textAlign = 'left';
  });
}
// the scanner's glass with its red laser pattern
export function scannerGlass() {
  return canvasTex('scanglass', 128, 128, (g, W, H) => {
    g.fillStyle = '#0d1116'; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(230,30,30,.5)'; g.lineWidth = 1.2;
    for (let i = -4; i <= 4; i++) { g.beginPath(); g.moveTo(W / 2 + i * 10 - 40, 0); g.lineTo(W / 2 + i * 10 + 40, H); g.stroke(); g.beginPath(); g.moveTo(W / 2 + i * 10 + 40, 0); g.lineTo(W / 2 + i * 10 - 40, H); g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(0, 0, W, H / 3);
  });
}
// the office computer: StoreOS with sales bars, stock warnings and today's numbers
export function dashboardScreen() {
  return canvasTex('storeos', 512, 300, (g, W, H) => {
    g.fillStyle = '#f3f5f4'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#1d2b26'; g.fillRect(0, 0, W, 36); g.fillRect(0, 36, 96, H - 36);
    g.fillStyle = '#e9efe9'; g.font = font(700, 20); g.fillText('StoreOS', 12, 25);
    g.font = font(500, 14); ['Orders', 'Stock', 'Staff', 'Money', 'Prices'].forEach((t, i) => { if (i === 1) { g.fillStyle = '#2f5d4f'; g.fillRect(0, 50 + i * 34 - 18, 96, 28); } g.fillStyle = '#d7e3dc'; g.fillText(t, 14, 50 + i * 34); });
    const card = (x, y, w, h, t, v, c) => { g.fillStyle = '#fff'; rr(g, x, y, w, h, 6); g.fill(); g.fillStyle = '#6b7280'; g.font = font(600, 12); g.fillText(t, x + 10, y + 20); g.fillStyle = c; g.font = font(700, 26, 'Barlow Condensed'); g.fillText(v, x + 10, y + 50); };
    card(108, 48, 122, 62, 'SALES TODAY', '$1,284', '#15803d'); card(240, 48, 122, 62, 'CUSTOMERS', '86', '#1f2937'); card(372, 48, 128, 62, 'LOW STOCK', '3 items', '#b45309');
    g.fillStyle = '#fff'; rr(g, 108, 120, 250, 168, 6); g.fill();
    g.fillStyle = '#6b7280'; g.font = font(600, 12); g.fillText('SALES BY HOUR', 118, 140);
    [22, 35, 48, 40, 62, 78, 70, 92, 66].forEach((v, i) => { g.fillStyle = i === 7 ? '#15803d' : '#86b49c'; g.fillRect(122 + i * 25, 276 - v * 1.3, 17, v * 1.3); });
    g.fillStyle = '#fff'; rr(g, 368, 120, 132, 168, 6); g.fill();
    g.fillStyle = '#6b7280'; g.font = font(600, 12); g.fillText('REORDER', 378, 140);
    [['Milk', '#dc2626'], ['Bread', '#d97706'], ['Eggs', '#d97706'], ['Apples', '#16a34a'], ['Rice', '#16a34a']].forEach(([n, c], i) => { g.fillStyle = c; g.beginPath(); g.arc(384, 160 + i * 25, 5, 0, 7); g.fill(); g.fillStyle = '#1f2937'; g.font = font(500, 14); g.fillText(n, 396, 165 + i * 25); });
  });
}
// a keyboard seen from above
export function keyboardTop() {
  return canvasTex('kbd', 256, 80, (g, W, H) => {
    g.fillStyle = '#2a2d31'; g.fillRect(0, 0, W, H);
    for (let r = 0; r < 5; r++) for (let k = 0; k < 15; k++) {
      let w = 13, x = 4 + k * 16.6; if (r === 4 && k > 3 && k < 11) { if (k !== 4) continue; w = 16.6 * 7 - 3; }
      g.fillStyle = '#3d4147'; rr(g, x, 4 + r * 15, w, 12, 2); g.fill(); g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(x + 1, 5 + r * 15, w - 2, 2);
    }
  });
}

// ---- cardboard for delivery boxes: kraft fibres, darker worn edges, a fold line under the flaps, handling marks,
// a hand-hole and a shipping sticker with a barcode; the top has the flap seam under a strip of packing tape
function kraft(g, W, H, seed) {
  g.fillStyle = '#c69c64'; g.fillRect(0, 0, W, H);
  let s = seed; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 1400; i++) { g.fillStyle = r() < 0.5 ? 'rgba(90,60,25,.10)' : 'rgba(255,235,200,.10)'; g.fillRect(r() * W, r() * H, 1 + r() * 6, 1); }
  for (let x = 0; x < W; x += 5) { g.fillStyle = 'rgba(80,55,25,.035)'; g.fillRect(x, 0, 2, H); } // corrugation showing through
  const e = g.createLinearGradient(0, 0, 0, H); e.addColorStop(0, 'rgba(70,45,15,.22)'); e.addColorStop(0.05, 'rgba(70,45,15,0)'); e.addColorStop(0.95, 'rgba(70,45,15,0)'); e.addColorStop(1, 'rgba(70,45,15,.25)');
  g.fillStyle = e; g.fillRect(0, 0, W, H);
  const f = g.createLinearGradient(0, 0, W, 0); f.addColorStop(0, 'rgba(70,45,15,.2)'); f.addColorStop(0.04, 'rgba(70,45,15,0)'); f.addColorStop(0.96, 'rgba(70,45,15,0)'); f.addColorStop(1, 'rgba(70,45,15,.2)');
  g.fillStyle = f; g.fillRect(0, 0, W, H);
}
export function cardboardSide() {
  return canvasTex('cbside', 256, 192, (g, W, H) => {
    kraft(g, W, H, 17);
    g.fillStyle = 'rgba(70,45,15,.28)'; g.fillRect(0, 14, W, 2); // fold line below the top flaps
    // this side up
    g.strokeStyle = g.fillStyle = 'rgba(30,25,20,.75)'; g.lineWidth = 3;
    for (const x of [14, 28]) { g.beginPath(); g.moveTo(x, 50); g.lineTo(x, 30); g.stroke(); g.beginPath(); g.moveTo(x - 6, 36); g.lineTo(x, 27); g.lineTo(x + 6, 36); g.fill(); }
    g.fillRect(9, 53, 25, 3);
    // recycling mark
    g.lineWidth = 2.5; for (let k = 0; k < 3; k++) { const a = k * 2.094 - 1.57; g.beginPath(); g.arc(22 + Math.cos(a) * 7, 172 + Math.sin(a) * 7, 6, a + 0.6, a + 2.2); g.stroke(); }
    // hand-hole
    g.fillStyle = 'rgba(40,25,10,.75)'; g.beginPath(); g.ellipse(W / 2, 26, 22, 6, 0, 0, 7); g.fill();
    // shipping sticker with a barcode
    g.fillStyle = '#f7f5ef'; g.fillRect(196, 136, 52, 46); g.fillStyle = '#1b1b1b';
    for (let x = 200, i = 0; x < 244; i++) { const w = 1 + ((i * 7) % 3); g.fillRect(x, 142, w, 22); x += w + 1 + ((i * 5) % 2); }
    g.fillRect(200, 168, 30, 2); g.fillRect(200, 173, 40, 2);
  });
}
export function cardboardTop() {
  return canvasTex('cbtop', 256, 256, (g, W, H) => {
    kraft(g, W, H, 29);
    g.fillStyle = 'rgba(55,35,10,.55)'; g.fillRect(W / 2 - 1, 0, 2, H); // where the flaps meet
    const t = g.createLinearGradient(W / 2 - 22, 0, W / 2 + 22, 0);
    t.addColorStop(0, 'rgba(150,105,50,.75)'); t.addColorStop(0.35, 'rgba(205,160,95,.8)'); t.addColorStop(0.5, 'rgba(235,205,150,.85)'); t.addColorStop(1, 'rgba(150,105,50,.75)');
    g.fillStyle = t; g.fillRect(W / 2 - 22, 0, 44, H);
    g.fillStyle = 'rgba(255,255,255,.12)'; for (let y = 0; y < H; y += 11) g.fillRect(W / 2 - 22, y, 44, 1);
  });
}
