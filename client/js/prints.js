// Shirt prints: a few words, a little picture and a free-hand doodle, drawn onto a transparent square canvas.
// people.js wraps the canvas as a texture on the chest (and back) of a shirt; the "Your look" editor draws the
// same thing as a flat preview. Shoppers get random prints from randomPrint().
import { INKS, PRINT_ICONS, DOODLE, packDoodle, unpackDoodle, cleanPrint, hasPrint } from '/shared/skin.js';

const css = (hex) => '#' + hex.toString(16).padStart(6, '0');
const FONT = '"Archivo Black", "Heebo", "Barlow Condensed", Arial, sans-serif';

// a picture filling a box of size s centred at (x, y); ink is a css colour
function icon(g, name, x, y, s, ink) {
  const k = s / 100; // pictures are drawn on a 100 x 100 grid around their centre
  g.save(); g.translate(x, y); g.scale(k, k); g.fillStyle = ink; g.strokeStyle = ink; g.lineJoin = g.lineCap = 'round';
  const cut = (fn) => { g.save(); g.globalCompositeOperation = 'destination-out'; g.fillStyle = g.strokeStyle = '#000'; fn(); g.restore(); };
  const circle = (cx, cy, r) => { g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill(); };
  const poly = (pts) => { g.beginPath(); pts.forEach(([px, py], i) => i ? g.lineTo(px, py) : g.moveTo(px, py)); g.closePath(); g.fill(); };
  switch (name) {
    case 'star': poly(Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 20 : 48; return [Math.cos(a) * r, Math.sin(a) * r + 4]; })); break;
    case 'prism': {
      const rows=[[-41,[-19,0,19]],[-23,[-37,-14,14,37]],[1,[-35,-19,0,19,35]],[20,[-23,-9,9,23]],[39,[-17,0,17]]];
      const colors=['#63dcfa','#478af6','#9a6aef','#ff7660','#ffc744'];
      for(let i=0;i<4;i++){
        const [y,a]=rows[i],[z,b]=rows[i+1];
        let j=0,k=0;
        while(j<a.length-1||k<b.length-1){
          const t=[[a[j],y],[b[k],z]];
          if(k===b.length-1 || (j<a.length-1 && a[j+1]<b[k+1]))t.push([a[++j],y]);
          else t.push([b[++k],z]);
          g.fillStyle=colors[i+(k+j)%2];poly(t);
          g.lineWidth=.85;g.strokeStyle='#102145';g.stroke();
        }
      }
      cut(()=>{for(const d of [-1,1])poly([[d*7,-5],[d*28,-10],[d*22,5],[d*11,8]]);
        poly([[0,6],[-6,17],[6,17]]);for(let x=-10;x<12;x+=7)g.fillRect(x,30,2,11)});
      break;
    }
    case 'heart':
      g.beginPath(); g.moveTo(0, 42); g.bezierCurveTo(-60, 0, -40, -46, 0, -20); g.bezierCurveTo(40, -46, 60, 0, 0, 42); g.fill(); break;
    case 'smile':
      circle(0, 0, 46);
      cut(() => { circle(-16, -12, 7); circle(16, -12, 7); g.lineWidth = 8; g.beginPath(); g.arc(0, 2, 26, 0.25, Math.PI - 0.25); g.stroke(); });
      break;
    case 'bolt': poly([[10, -48], [-30, 6], [-4, 6], [-12, 48], [30, -8], [4, -8]]); break;
    case 'flower':
      for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; circle(Math.cos(a) * 26, Math.sin(a) * 26, 20); }
      cut(() => circle(0, 0, 14)); g.fillStyle = ink === '#f7c948' ? '#ffffff' : '#f7c948'; circle(0, 0, 11); break;
    case 'sun':
      circle(0, 0, 26);
      for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5; g.save(); g.rotate(a); poly([[-7, -32], [7, -32], [0, -48]]); g.restore(); }
      break;
    case 'moon': circle(0, 0, 44); cut(() => circle(20, -14, 38)); break;
    case 'note':
      g.save(); g.rotate(-0.35); circle(-28, 26, 14); g.restore(); g.save(); g.translate(40, -8); g.rotate(-0.35); circle(-28, 26, 14); g.restore();
      g.fillRect(-21, -40, 8, 62); g.fillRect(19, -48, 8, 62); poly([[-21, -40], [27, -48], [27, -34], [-21, -26]]); break;
    case 'crown':
      poly([[-44, 30], [-44, -24], [-22, 2], [0, -36], [22, 2], [44, -24], [44, 30]]);
      for (const [cx, cy] of [[-44, -28], [0, -40], [44, -28]]) circle(cx, cy, 7);
      cut(() => { for (const cx of [-22, 0, 22]) circle(cx, 16, 5); });
      break;
    case 'cat':
      circle(0, 8, 38); poly([[-36, -8], [-34, -46], [-8, -26]]); poly([[36, -8], [34, -46], [8, -26]]);
      cut(() => { g.beginPath(); g.ellipse(-14, 2, 5, 8, 0, 0, Math.PI * 2); g.fill(); g.beginPath(); g.ellipse(14, 2, 5, 8, 0, 0, Math.PI * 2); g.fill(); poly([[-5, 16], [5, 16], [0, 22]]);
        g.lineWidth = 3; for (const sd of [-1, 1]) for (const dy of [-4, 4]) { g.beginPath(); g.moveTo(sd * 20, 20 + dy); g.lineTo(sd * 44, 16 + dy * 2); g.stroke(); } });
      break;
    case 'pizza': // always pizza coloured
      g.fillStyle = '#f2c14e'; poly([[0, 46], [-40, -30], [40, -30]]);
      g.fillStyle = '#c98a3a'; g.beginPath(); g.moveTo(-44, -30); g.quadraticCurveTo(0, -56, 44, -30); g.lineTo(40, -24); g.quadraticCurveTo(0, -46, -40, -24); g.closePath(); g.fill();
      g.fillStyle = '#c0392b'; circle(-12, -10, 8); circle(12, 2, 8); circle(-2, 22, 6);
      break;
    case 'rainbow': {
      const cols = ['#e8423a', '#f28b30', '#f7c948', '#7bc96f', '#3b82f6', '#8a63d2'];
      g.lineWidth = 8; g.lineCap = 'butt';
      cols.forEach((c, i) => { g.strokeStyle = c; g.beginPath(); g.arc(0, 26, 48 - i * 7.5, Math.PI, 0); g.stroke(); });
      break;
    }
    case 'cart':
      g.lineWidth = 8; g.beginPath(); g.moveTo(-48, -36); g.lineTo(-34, -36); g.lineTo(-22, 18); g.lineTo(36, 18); g.stroke();
      poly([[-30, -24], [46, -24], [38, 8], [-23, 8]]); circle(-16, 34, 8); circle(30, 34, 8);
      cut(() => { for (const cx of [-8, 8, 24]) g.fillRect(cx - 2, -18, 4, 20); });
      break;
    case 'apple':
      g.beginPath(); g.moveTo(0, -22); g.bezierCurveTo(30, -42, 60, -14, 40, 22); g.bezierCurveTo(28, 48, 10, 44, 0, 38);
      g.bezierCurveTo(-10, 44, -28, 48, -40, 22); g.bezierCurveTo(-60, -14, -30, -42, 0, -22); g.fill();
      g.fillRect(-3, -44, 6, 20); g.beginPath(); g.ellipse(14, -38, 14, 6, -0.5, 0, Math.PI * 2); g.fill();
      cut(() => { g.beginPath(); g.ellipse(-22, -6, 6, 11, 0.4, 0, Math.PI * 2); g.fill(); });
      break;
  }
  g.restore();
}

// the doodle: one soft round dot per cell, like a felt-tip pen, into the box (x, y, s)
function doodle(g, packed, pens, x, y, s) {
  const cells = unpackDoodle(packed), c = s / DOODLE, cols = [null, ...pens.map(i => css(INKS[i] ?? 0))];
  for (let k = 1; k <= 3; k++) {
    g.fillStyle = cols[k]; g.beginPath();
    for (let i = 0; i < cells.length; i++) if (cells[i] === k) {
      const cx = x + (i % DOODLE + 0.5) * c, cy = y + (Math.floor(i / DOODLE) + 0.5) * c;
      g.moveTo(cx + c * 0.72, cy); g.arc(cx, cy, c * 0.72, 0, Math.PI * 2);
    }
    g.fill();
  }
}

// words, on one line or two, as big as fit in the box (x, y, w, h)
function words(g, text, x, y, w, h, ink) {
  const parts = text.split(' ');
  let lines = [text];
  if (parts.length > 1 && text.length > 7) { // break near the middle
    let best = 1, bd = 1e9;
    for (let i = 1; i < parts.length; i++) { const d = Math.abs(parts.slice(0, i).join(' ').length - parts.slice(i).join(' ').length); if (d < bd) { bd = d; best = i; } }
    lines = [parts.slice(0, best).join(' '), parts.slice(best).join(' ')];
  }
  g.save(); g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle'; g.direction = 'inherit';
  let size = h / lines.length * 0.9;
  g.font = `${size}px ${FONT}`;
  const widest = Math.max(...lines.map(l => g.measureText(l).width));
  if (widest > w) { size *= w / widest; g.font = `${size}px ${FONT}`; }
  const lh = size * 1.02, top = y + h / 2 - lh * (lines.length - 1) / 2;
  lines.forEach((l, i) => g.fillText(l, x + w / 2, top + i * lh));
  g.restore();
}

// the whole print into a canvas of n x n pixels (transparent where there is no print)
export function drawPrint(g, n, print) {
  const p = cleanPrint(print);
  g.clearRect(0, 0, n, n);
  if (!hasPrint(p)) return;
  const ink = css(INKS[p.ink] ?? 0xffffff), pic = p.icon || p.doodle, m = n * 0.04;
  const picBox = p.text ? [n * 0.17, m, n * 0.66] : [m, m, n - 2 * m]; // [x, y, size]
  if (p.doodle) doodle(g, p.doodle, p.pens, ...picBox);
  if (p.icon) { const [x, y, s] = picBox, k = p.doodle ? 0.55 : 0.92; icon(g, p.icon, x + s / 2, y + s / 2, s * k, ink); }
  if (p.text) pic ? words(g, p.text, m, n * 0.71, n - 2 * m, n * 0.27, ink) : words(g, p.text, m, n * 0.22, n - 2 * m, n * 0.56, ink);
}

// shoppers' T-shirts: a word, a picture, both, or a scribble (deterministic from r)
const SHOP_WORDS = ['HELLO', 'GOOD VIBES', 'SUMMER', 'COFFEE', 'NO. 7', 'LOVE', 'SURF CLUB', 'CITY', 'HAPPY', 'RETRO', 'WILD', 'LUCKY', 'OK!', 'YES', 'PIZZA TIME', 'BE KIND'];
export function randomPrint(r) {
  const p = (a) => a[Math.floor(r() * a.length)];
  const kind = r(), ink = Math.floor(r() * INKS.length);
  if (kind < 0.35) return { text: p(SHOP_WORDS), ink };
  if (kind < 0.7) return { icon: p(PRINT_ICONS), ink };
  if (kind < 0.85) return { icon: p(PRINT_ICONS), text: p(SHOP_WORDS), ink };
  return { doodle: scribble(r), pens: [Math.floor(r() * INKS.length), Math.floor(r() * INKS.length), Math.floor(r() * INKS.length)] };
}
// a few loopy pen lines in up to three colours
export function scribble(r) {
  const cells = new Uint8Array(DOODLE * DOODLE);
  const strokes = 2 + Math.floor(r() * 3);
  for (let s = 0; s < strokes; s++) {
    let x = 8 + r() * 24, y = 8 + r() * 24, a = r() * 6.28, turn = (r() - 0.5) * 0.5;
    const pen = 1 + (s % 3), len = 40 + r() * 60;
    for (let i = 0; i < len; i++) {
      a += turn + (r() - 0.5) * 0.35; if (r() < 0.04) turn = -turn;
      x += Math.cos(a) * 0.9; y += Math.sin(a) * 0.9;
      if (x < 3 || x > DOODLE - 4) a = Math.PI - a; if (y < 3 || y > DOODLE - 4) a = -a;
      x = Math.max(2, Math.min(DOODLE - 3, x)); y = Math.max(2, Math.min(DOODLE - 3, y));
      cells[Math.round(y) * DOODLE + Math.round(x)] = pen;
    }
  }
  return packDoodle(cells);
}
