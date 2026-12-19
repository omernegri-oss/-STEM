// "Your look": the character editor. Skin tone, build, face, hair, hat, clothes and a shirt print (words, a
// little picture and a free-hand doodle). A small 3D stage shows the character turning; the look is saved in
// this browser and sent to everyone in the store (shared/skin.js checks it on both sides).
import * as THREE from 'three';
import { SKIN_TONES, HAIR_COLOURS, HAIR_STYLES, CLOTH, INKS, BUILDS, BEARDS, GLASSES, MOUTHS, HATS, SLEEVES, BOTTOMS, PATTERNS, PRINT_ICONS, OUTFITS,
  PRINT_TEXT_MAX, DOODLE, DEFAULT_SKIN, cleanSkin, randomSkin, packDoodle, unpackDoodle, printWords, wearOutfit } from '/shared/skin.js';
import { makeCharacter, animateCharacter, disposeCharacter, lookFromSkin } from './people.js';
import { drawPrint } from './prints.js';

const $ = (id) => document.getElementById(id);
const css = (hex) => '#' + hex.toString(16).padStart(6, '0');
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NAMES = {
  build: { slim: 'Slim', regular: 'Regular', broad: 'Broad' },
  mouth: { smile: '🙂 Smile', grin: '😁 Grin', flat: '😐 Calm', o: '😮 Wow' },
  beard: { none: 'None', stubble: 'Stubble', mustache: 'Mustache', full: 'Full beard' },
  glasses: { none: 'None', small: 'Small', round: 'Round', big: 'Big', shades: 'Sunglasses' },
  jewelry:{none:'None',pendant:'Pendant',pearls:'Pearls'},
  hat: { none: 'None', cap: 'Cap', capBack: 'Cap backwards', beanie: 'Beanie', headband: 'Headband', headphones: 'Headphones', sunhat: 'Sun hat', flatcap: 'Flat cap' },
  sleeves: { short: 'Short', long: 'Long', none: 'No sleeves' },
  bottom: { pants: 'Trousers', shorts: 'Shorts', skirt: 'Skirt' },
  pattern: { none: 'Plain', stripes: 'Stripes', checks: 'Checks', dots: 'Dots', zigzag: 'Zigzag', camo: 'Camo' },
  hair: { short: 'Short', buzz: 'Buzz cut', sidepart: 'Side part', quiff: 'Quiff', spiky: 'Spiky', mohawk: 'Mohawk', curly: 'Curly', afro: 'Afro', locs: 'Locs',
    topknot: 'Top knot', bun: 'Bun', ponytail: 'Ponytail', pigtails: 'Pigtails', braids: 'Braids', bob: 'Bob', long: 'Long', wavy: 'Wavy', pixie: 'Pixie', bald: 'Bald' },
};
const TABS = [['body', 'Body'], ['hair', 'Hair & face'], ['clothes', 'Clothes'], ['print', 'Print']];

let cur = null, team = 0xef4444, onSave = null, tab = 'body', pen = 1, cells = null;
let stage = null; // { renderer, scene, camera, ch, yaw, spin, raf, last }

// ------------------------------------------------------------------ the 3D stage
function startStage() {
  const canvas = $('look-3d');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 1.15;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xfdfbf5, 0x6b6f76, 1.9));
  const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(2, 4, 3); scene.add(key);
  const rim = new THREE.DirectionalLight(0xcfe3ff, 1.1); rim.position.set(-3, 2, -3); scene.add(rim);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(0.62, 40), new THREE.MeshStandardMaterial({ color: 0x2c3238, roughness: 0.9 }));
  floor.rotation.x = -Math.PI / 2; scene.add(floor);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
  stage = { renderer, scene, camera, ch: null, yaw: 0.35, target: null, spin: 0, raf: 0, last: performance.now(), drag: null, floor };
  // drag to turn
  canvas.onpointerdown = (e) => { stage.drag = { x: e.clientX, yaw: stage.yaw }; stage.target = null; canvas.setPointerCapture(e.pointerId); };
  canvas.onpointermove = (e) => { if (stage?.drag) stage.yaw = stage.drag.yaw + (e.clientX - stage.drag.x) * 0.012; };
  canvas.onpointerup = canvas.onpointercancel = () => { if (stage) stage.drag = null; };
  rebuild();
  const frame = (t) => {
    if (!stage) return;
    stage.raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (t - stage.last) / 1000); stage.last = t;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w && h && (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(h * renderer.getPixelRatio()))) {
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    }
    if (stage.target != null) { // turning to show the front or the back
      let d = stage.target - stage.yaw; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
      stage.yaw += d * Math.min(1, dt * 6); if (Math.abs(d) < 0.01) stage.target = null;
    } else if (!stage.drag) stage.yaw += dt * 0.25;
    if (stage.ch) { stage.ch.rotation.y = stage.yaw; animateCharacter(stage.ch, dt, false, 'walk'); }
    camera.position.set(0, 1.25, 4.6); camera.lookAt(0, 0.92, 0);
    renderer.render(scene, camera);
  };
  stage.raf = requestAnimationFrame(frame);
}
function stopStage() {
  if (!stage) return;
  cancelAnimationFrame(stage.raf);
  if (stage.ch) { stage.scene.remove(stage.ch); disposeCharacter(stage.ch); }
  stage.floor.geometry.dispose(); stage.floor.material.dispose();
  stage.renderer.dispose();
  stage = null;
}
let rebuildT = 0;
function rebuild(soon) {
  if (!stage) return;
  clearTimeout(rebuildT);
  if (soon) { rebuildT = setTimeout(() => rebuild(false), 160); return; }
  if (stage.ch) { stage.scene.remove(stage.ch); disposeCharacter(stage.ch); }
  stage.ch = makeCharacter(lookFromSkin(cur, team));
  stage.ch.rotation.y = stage.yaw;
  stage.scene.add(stage.ch);
}
// show the side the print is on
function faceTo(back) { if (stage) stage.target = back ? Math.PI : 0; }

// ------------------------------------------------------------------ controls
const swatches = (key, list, opt = {}) => `<div class="lk-sw" data-key="${key}">${opt.team ? `<button data-v="-1" class="team ${cur[key] === -1 ? 'sel' : ''}" style="background:${css(team)}" title="My player colour">★</button>` : ''}${
  list.map((c, i) => `<button data-v="${i}" class="${cur[key] === i ? 'sel' : ''}" style="background:${css(c)}" aria-label="colour ${i + 1}"></button>`).join('')}</div>`;
const choices = (key, list, cls = 'lk-chips') => `<div class="${cls}" data-key="${key}">${list.map(v => `<button data-v="${v}" class="${cur[key] === v ? 'sel' : ''}">${esc(NAMES[key]?.[v] ?? v)}</button>`).join('')}</div>`;
const row = (label, html) => `<div class="lk-row"><label>${label}</label>${html}</div>`;

function panel() {
  const P = cur.print;
  let h = '';
  if (tab === 'body') {
    h = row('Skin tone', swatches('tone', SKIN_TONES)) + row('Build', choices('build', BUILDS, 'seg')) + row('Mouth', choices('mouth', MOUTHS, 'seg'));
  } else if (tab === 'hair') {
    h = row('Hair style', choices('hair', HAIR_STYLES)) + row('Hair colour', swatches('hairC', HAIR_COLOURS)) + row('Beard', choices('beard', BEARDS, 'seg')) +
      row('Glasses', choices('glasses', GLASSES)) + (cur.glasses !== 'none' ? row('Frame colour', swatches('glassC', INKS)) : '') +
      row('Jewelry', choices('jewelry',['none','pendant','pearls'],'seg')) + row('Hat', choices('hat', HATS)) + (cur.hat !== 'none' ? row('Hat colour', swatches('hatC', CLOTH)) : '');
  } else if (tab === 'clothes') {
    h = row('Ready-made outfits', `<div class="lk-chips lk-outfits">${Object.keys(OUTFITS).map(n => `<button data-outfit="${n}">${n}</button>`).join('')}</div>`) +
      row('Top', swatches('top', CLOTH, { team: true })) + row('Pattern', choices('pattern', PATTERNS)) +
      (cur.pattern !== 'none' ? row('Pattern colour', swatches('patC', CLOTH)) : '') + row('Sleeves', choices('sleeves', SLEEVES, 'seg')) + row('Bottoms', choices('bottom', BOTTOMS, 'seg')) +
      row('Bottoms colour', swatches('bottomC', CLOTH)) + row('Shoes', swatches('shoes', CLOTH)) +
      `<label class="set-check lk-apron"><input type="checkbox" id="lk-apron" ${cur.apron ? 'checked' : ''}/> Store apron and name badge</label>`;
  } else {
    h = row('Words', `<input id="lk-text" maxlength="${PRINT_TEXT_MAX}" placeholder="Up to ${PRINT_TEXT_MAX} English letters" value="${esc(P.text)}" /><span id="lk-text-msg" class="note"></span>`) +
      row('Picture', `<div class="lk-icons"><button data-icon="" class="${P.icon ? '' : 'sel'}">None</button>${PRINT_ICONS.map(n => `<button data-icon="${n}" class="${P.icon === n ? 'sel' : ''}" title="${n}"><canvas width="44" height="44" data-draw="${n}"></canvas></button>`).join('')}</div>`) +
      row('Print colour', `<div class="lk-sw" data-ink="1">${INKS.map((c, i) => `<button data-v="${i}" class="${P.ink === i ? 'sel' : ''}" style="background:${css(c)}"></button>`).join('')}</div>`) +
      row('Doodle', `<div class="lk-doodle"><canvas id="lk-pad" width="320" height="320"></canvas><div class="lk-pens">${[1, 2, 3].map(k => `<button data-pen="${k}" class="${pen === k ? 'sel' : ''}" style="--pen:${css(INKS[P.pens[k - 1]])}">✎</button>`).join('')}<button data-pen="0" class="${pen === 0 ? 'sel' : ''}" title="Eraser">⌫</button><button id="lk-clear" title="Clear the doodle">🗑</button></div>
        <div class="lk-sw lk-pencol" data-pencol="1">${INKS.map((c, i) => `<button data-v="${i}" class="${pen && P.pens[pen - 1] === i ? 'sel' : ''}" style="background:${css(c)}"></button>`).join('')}</div></div>`) +
      `<p class="note">${cur.apron ? 'With the store apron on, the print shows on your back.' : 'The print shows on your chest and on your back.'}</p>`;
  }
  $('look-panel').innerHTML = h;
  document.querySelectorAll('#look-tabs button').forEach(b => b.classList.toggle('sel', b.dataset.tab === tab));
  if (tab === 'print') {
    document.querySelectorAll('#look-panel canvas[data-draw]').forEach(c => { const g = c.getContext('2d'); drawPrint(g, 44, { icon: c.dataset.draw, ink: 0 }); });
    drawPad();
  }
}
function set(key, v) { cur[key] = v; cur = cleanSkin(cur); panel(); rebuild(); }
function setPrint(patch, soon) { cur.print = { ...cur.print, ...patch }; cur = cleanSkin(cur); if (!soon) panel(); rebuild(soon); }

// ------------------------------------------------------------------ the doodle pad
function drawPad() {
  const c = $('lk-pad'); if (!c) return;
  const g = c.getContext('2d'), n = c.width, k = n / DOODLE;
  g.fillStyle = css(cur.top === -1 ? team : CLOTH[cur.top]); g.fillRect(0, 0, n, n); // drawn on the shirt colour
  g.strokeStyle = 'rgba(0,0,0,0.08)'; g.lineWidth = 1;
  for (let i = 1; i < DOODLE; i++) { g.beginPath(); g.moveTo(i * k, 0); g.lineTo(i * k, n); g.moveTo(0, i * k); g.lineTo(n, i * k); g.stroke(); }
  for (let i = 0; i < cells.length; i++) if (cells[i]) {
    g.fillStyle = css(INKS[cur.print.pens[cells[i] - 1]]);
    g.beginPath(); g.arc((i % DOODLE + 0.5) * k, (Math.floor(i / DOODLE) + 0.5) * k, k * 0.72, 0, Math.PI * 2); g.fill();
  }
}
function paintAt(c, e, from) {
  const r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * DOODLE, y = (e.clientY - r.top) / r.height * DOODLE;
  const steps = from ? Math.ceil(Math.hypot(x - from[0], y - from[1]) * 2) : 0;
  for (let s = 0; s <= steps; s++) { // a line from the last point, so quick strokes have no gaps
    const px = from ? from[0] + (x - from[0]) * s / Math.max(1, steps) : x, py = from ? from[1] + (y - from[1]) * s / Math.max(1, steps) : y;
    const rad = pen === 0 ? 1.6 : 0.9;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const cx = Math.floor(px) + dx, cy = Math.floor(py) + dy;
      if (cx < 0 || cy < 0 || cx >= DOODLE || cy >= DOODLE) continue;
      if (Math.hypot(cx + 0.5 - px, cy + 0.5 - py) <= rad) cells[cy * DOODLE + cx] = pen;
    }
  }
  return [x, y];
}
function hookPad() {
  const panelEl = $('look-panel');
  let last = null, active = false;
  panelEl.addEventListener('pointerdown', (e) => {
    if (e.target.id !== 'lk-pad') return;
    active = true; e.target.setPointerCapture(e.pointerId); last = paintAt(e.target, e, null); drawPad(); e.preventDefault();
  });
  panelEl.addEventListener('pointermove', (e) => { if (!active || e.target.id !== 'lk-pad') return; last = paintAt(e.target, e, last); drawPad(); });
  const end = () => { if (!active) return; active = false; last = null; setPrint({ doodle: packDoodle(cells) }, true); };
  panelEl.addEventListener('pointerup', end); panelEl.addEventListener('pointercancel', end);
}

// ------------------------------------------------------------------ open / close
let hooked = false;
function hook() {
  if (hooked) return; hooked = true;
  $('look-tabs').innerHTML = TABS.map(([k, n]) => `<button data-tab="${k}">${n}</button>`).join('');
  $('look-tabs').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; tab = b.dataset.tab; panel(); if (tab === 'print') faceTo(cur.apron); };
  const p = $('look-panel');
  p.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const box = b.parentElement;
    if (box.dataset.key) { const raw = b.dataset.v; set(box.dataset.key, /^-?\d+$/.test(raw) ? +raw : raw); return; }
    if (box.dataset.ink) { setPrint({ ink: +b.dataset.v }); faceTo(cur.apron); return; }
    if (box.dataset.pencol) { if (!pen) pen = 1; const pens = [...cur.print.pens]; pens[pen - 1] = +b.dataset.v; setPrint({ pens }); return; }
    if (b.dataset.icon != null) { setPrint({ icon: b.dataset.icon }); faceTo(cur.apron); return; }
    if (b.dataset.outfit) { cur = wearOutfit(cur, b.dataset.outfit); cells = unpackDoodle(cur.print.doodle); panel(); rebuild(); return; }
    if (b.dataset.pen != null) { pen = +b.dataset.pen; panel(); return; }
    if (b.id === 'lk-clear') { cells.fill(0); setPrint({ doodle: '' }); }
  });
  p.addEventListener('input', (e) => {
    if (e.target.id !== 'lk-text') return;
    const raw = e.target.value, ok = printWords(raw);
    // only English letters, digits and simple punctuation, and nothing rude: say so instead of silently dropping it
    $('lk-text-msg').textContent = raw.trim() && !ok ? 'Those words can\'t be printed. Use English letters, and keep it friendly.'
      : raw.replace(/\s+/g, ' ').trim() !== ok ? 'Only English letters, numbers and simple punctuation are printed.' : '';
    setPrint({ text: raw }, true); faceTo(cur.apron);
  });
  p.addEventListener('change', (e) => { if (e.target.id === 'lk-apron') set('apron', e.target.checked); });
  hookPad();
  $('look-random').onclick = () => { cur = randomSkin(); cells = unpackDoodle(cur.print.doodle); panel(); rebuild(); };
  $('look-reset').onclick = () => { cur = cleanSkin(DEFAULT_SKIN); cells = unpackDoodle(''); panel(); rebuild(); };
  $('look-cancel').onclick = () => closeLook(false);
  $('look-done').onclick = () => closeLook(true);
}

export function lookOpen() { return !$('look').classList.contains('hidden'); }
// skin: the saved look (or null), teamColour: '#rrggbb', save(skin) is called on Done
export function openLook(skin, teamColour, save) {
  hook();
  cur = cleanSkin(skin) || cleanSkin(DEFAULT_SKIN); team = new THREE.Color(teamColour || '#ef4444').getHex(); onSave = save;
  cells = unpackDoodle(cur.print.doodle); tab = 'body'; pen = 1;
  $('look').classList.remove('hidden');
  panel();
  startStage();
}
export function closeLook(keep) {
  if (!lookOpen()) return;
  clearTimeout(rebuildT);
  if (keep && onSave) onSave(cleanSkin(cur));
  $('look').classList.add('hidden');
  stopStage();
}
