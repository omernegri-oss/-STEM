// Concept lineup of the toy-style people (client/js/people.js), rendered with the same code the game would use.
// ?set=customers | staff
import * as THREE from 'three';
import { makeCharacter, lookFor, lookFromSeed, animateCharacter } from '/client/js/people.js';

const set = new URLSearchParams(location.search).get('set') || 'customers';

// [label, look, pose, phase]
const ROLE_UNIFORM = { // the same uniforms as in client/js/actors.js
  cashier: { shirt: 0x2456a6, apron: 0x1f7a4d, pants: 0x1a1a1a },
  stocker: { shirt: 0x2456a6, apron: 0x1f7a4d, pants: 0x2c3e5a },
  cleaner: { shirt: 0x55595d, pants: 0x3a3a3a },
  guard: { shirt: 0x1b2333, pants: 0x14171c, cap: 0x14171c, badge: 0xe9c84a },
  butcher: { shirt: 0xf2f2ef, apron: 0x2b2f33, chef: true, pants: 0x1a1a1a },
  deli: { shirt: 0x1a1a1a, apron: 0x6b4a2a, hairnet: true, pants: 0x1a1a1a },
};
const staff = (role, seed) => { const u = ROLE_UNIFORM[role]; return { ...lookFromSeed(seed), shirt: u.shirt, apron: u.apron, chef: u.chef, hairnet: u.hairnet, cap: u.cap || null, hat: null, badge: u.badge || 0xe9e6df, longSleeves: role === 'guard' ? true : undefined, pants: u.pants ?? 0x1a1a1a, jacket: null, bag: null, scale: 1, role }; };
const player = (seed, color) => ({ ...lookFromSeed(seed), shirt: color, pants: 0x2c3e5a, cap: null, hat: null, scale: 1, glasses: false, badge: 0xe9e6df, apron: 0x1f7a4d, jacket: null, bag: null });
// the first seed whose look passes a test (to show a spread of skin tones in one picture)
const SK = [0xf7d5bd, 0xf0c39e, 0xe2a77c, 0xc98b5c, 0xa86c45, 0x87522f, 0x66391f];
const seedOf = (make, test) => { for (let s = 1; s < 5000; s++) if (test(make(s))) return s; return 1; };
const shopper = (kind, skin, test = () => true) => lookFor(kind, seedOf(s => lookFor(kind, s), l => l.skin === SK[skin] && test(l)));
const worker = (skin, test) => seedOf(lookFromSeed, l => l.skin === SK[skin] && l.kind !== 'kid' && test(l));

const ROWS = set === 'staff' ? [[
  ['קופאית', staff('cashier', worker(1, l => l.female && l.kind === 'shopper')), 'work', 0.4],
  ['מחסנאי', staff('stocker', worker(5, l => !l.female && !l.elder)), 'carry', 0],
  ['מנקה', staff('cleaner', worker(3, l => l.female && l.kind !== 'grandma')), 'clean', 0.3],
  ['שומר', staff('guard', worker(4, l => !l.female && !l.elder && l.hairStyle !== 'bald')), 'walk', 1.2],
], [
  ['קצב', staff('butcher', worker(0, l => !l.female && !l.elder && l.kind === 'shopper')), 'work', 1.1],
  ['עובדת מעדנייה', staff('deli', worker(6, l => l.female && l.kind !== 'grandma')), 'work', 0.2],
  ['שחקן (בצבע של השחקן)', player(worker(2, l => !l.female && l.kind === 'shopper' && !l.beard), 0xf97316), 'wave', 0.9],
]] : [[
  ['סבתא', shopper('grandma', 0), 'basket', 0.2],
  ['סבא', shopper('grandpa', 2), 'walk', 0.6],
  ["נער עם קפוצ'ון", shopper('teen', 4), 'walk', 0],
  ['ספורטאי', shopper('gym', 5), 'thumbs', 0],
  ['אשת עסקים', shopper('business', 1, l => l.female), 'walk', 0.8],
], [
  ['היפסטר', shopper('hipster', 0, l => l.hair === 0xb4532a), 'point', 0],
  ['תייר', shopper('tourist', 1), 'wave', 0.5],
  ['רצה', shopper('runner', 3), 'walk', 2.2],
  ['אבא עם תינוק', shopper('parent', 2, l => l.beard), 'walk', 4.4],
  ['ילדה עם בלון', shopper('kid', 4, l => l.hairStyle === 'curly'), 'wave', 1.4],
]];

// ------------------------------------------------------------------ scene
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(devicePixelRatio); renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0xf3eadf);
scene.add(new THREE.HemisphereLight(0xfff6ea, 0xb9a48c, 1.7));
const sun = new THREE.DirectionalLight(0xfff0dc, 2.4); sun.position.set(-4, 8, 7); scene.add(sun.target); sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096); Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 5, bottom: -4, near: 1, far: 30 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; scene.add(sun);
const fill = new THREE.DirectionalLight(0xdfe9ff, 0.6); fill.position.set(6, 3, 5); scene.add(fill);

const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, flatShading: true, ...o });
const put = (geo, m, x, y, z, parent = scene) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; parent.add(o); return o; };

// floor tiles
{
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? '#e3dbcd' : '#efe9de'; g.fillRect(i * 128, j * 128, 128, 128); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(60, 10); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 20), new THREE.MeshStandardMaterial({ map: t, roughness: 0.85 }));
  floor.position.x = 40; floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
}
// a wall and a long shelf of colourful products behind the lineup
const rand = (() => { let a = 7; return () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; })();
function aisle(x0, x1, z) {
  const L = x1 - x0, cx = (x0 + x1) / 2;
  put(new THREE.PlaneGeometry(40, 8), M(0xf5ede1), cx, 4, z - 0.6);
  put(new THREE.BoxGeometry(40, 0.3, 0.05), M(0x7fcdbb), cx, 2.55, z - 0.57);
  put(new THREE.BoxGeometry(L, 0.14, 0.62), M(0x56606c), cx, 0.07, z);
  put(new THREE.BoxGeometry(L, 2.0, 0.06), M(0xe8ecf0), cx, 1.0, z - 0.3);
  const n = Math.round(L / 1.3); for (let i = 0; i <= n; i++) put(new THREE.BoxGeometry(0.06, 2.02, 0.64), M(0xd3d9e0), x0 + i * L / n, 1.01, z);
  const pal = [0xe94f4f, 0xf2a541, 0xf6d55c, 0x3caea3, 0x2a6fb0, 0x9b5de5, 0xf15bb5, 0x2ec4f0, 0x7bc96f, 0xff8c42, 0xffffff, 0x8d6e63];
  for (const y of [0.14, 0.56, 0.98, 1.4, 1.82]) {
    put(new THREE.BoxGeometry(L, 0.03, 0.58), M(0xdfe4ea), cx, y, z);
    put(new THREE.BoxGeometry(L, 0.05, 0.012), M(0xf7d046), cx, y - 0.005, z + 0.296);
    let x = x0 + 0.06;
    while (x < x1 - 0.12) {
      const r = rand(), kind = r < 0.55 ? 'box' : r < 0.8 ? 'can' : 'bottle', col = pal[Math.floor(rand() * pal.length)], cnt = 2 + Math.floor(rand() * 4);
      const w = kind === 'box' ? 0.12 + rand() * 0.1 : kind === 'can' ? 0.09 : 0.08, h = kind === 'box' ? 0.18 + rand() * 0.14 : kind === 'can' ? 0.13 : 0.26;
      for (let k = 0; k < cnt && x + w < x1 - 0.05; k++, x += w) {
        const px = x + w / 2, y0 = y + 0.015;
        if (kind === 'box') { put(new THREE.BoxGeometry(w - 0.012, h, 0.22), M(col), px, y0 + h / 2, z + 0.12); put(new THREE.BoxGeometry(w - 0.008, h * 0.3, 0.004), M(0xffffff), px, y0 + h * 0.55, z + 0.232); }
        else if (kind === 'can') { put(new THREE.CylinderGeometry(0.042, 0.042, h, 10), M(col, { roughness: 0.4 }), px, y0 + h / 2, z + 0.16); put(new THREE.CylinderGeometry(0.0435, 0.0435, h * 0.4, 10), M(0xffffff), px, y0 + h * 0.5, z + 0.16); }
        else { put(new THREE.CylinderGeometry(0.036, 0.036, h * 0.68, 10), M(col, { roughness: 0.35 }), px, y0 + h * 0.34, z + 0.16); put(new THREE.CylinderGeometry(0.014, 0.034, h * 0.26, 10), M(col, { roughness: 0.35 }), px, y0 + h * 0.81, z + 0.16); put(new THREE.CylinderGeometry(0.016, 0.016, 0.03, 8), M(0xffffff), px, y0 + h * 0.96, z + 0.16); }
      }
      x += 0.03;
    }
  }
}

// game props used in the lineup (simplified copies of the game's basket, box and mop)
function basket() {
  const g = new THREE.Group(), m = M(0xdc2626, { roughness: 0.5 }), W = 0.4, H = 0.2, D = 0.28;
  put(new THREE.BoxGeometry(W * 0.9, 0.01, D * 0.9), m, 0, 0.005, 0, g);
  for (const [w, d, x, z] of [[W, 0.012, 0, D / 2], [W, 0.012, 0, -D / 2], [0.012, D, W / 2, 0], [0.012, D, -W / 2, 0]]) put(new THREE.BoxGeometry(w, H, d), m, x, H / 2, z, g);
  for (const sd of [-1, 1]) put(new THREE.TorusGeometry(0.13, 0.008, 6, 14, Math.PI), M(0x111827), 0, H, sd * 0.05, g);
  put(new THREE.SphereGeometry(0.05, 8, 6), M(0xe23b3b), -0.1, H + 0.01, 0.03, g); put(new THREE.SphereGeometry(0.048, 8, 6), M(0x8fd14f), -0.02, H, -0.05, g);
  put(new THREE.BoxGeometry(0.08, 0.18, 0.08), M(0xffffff), 0.1, H + 0.02, 0.02, g); put(new THREE.BoxGeometry(0.082, 0.05, 0.082), M(0x2a6fb0), 0.1, H + 0.08, 0.02, g);
  return g;
}
function cardboard() {
  const g = new THREE.Group();
  put(new THREE.BoxGeometry(0.5, 0.36, 0.42), M(0xc8a26b), 0, 0.18, 0, g);
  put(new THREE.BoxGeometry(0.08, 0.005, 0.43), M(0xe7d3a8), 0, 0.362, 0, g);
  put(new THREE.BoxGeometry(0.22, 0.16, 0.005), M(0xffffff), 0, 0.19, 0.212, g);
  put(new THREE.BoxGeometry(0.16, 0.05, 0.004), M(0x1f7a4d), 0, 0.22, 0.215, g);
  return g;
}
function mop() {
  const g = new THREE.Group();
  put(new THREE.CylinderGeometry(0.015, 0.015, 1.3, 8), M(0x92400e), 0, 0.65, 0, g);
  put(new THREE.BoxGeometry(0.3, 0.06, 0.12), M(0x7dd3fc), 0, 0.03, 0, g);
  return g;
}

// ------------------------------------------------------------------ the lineup: each row is its own aisle, drawn in its own band
const W = innerWidth, H = innerHeight, rowH = H / ROWS.length, sp = 1.12;
const box = document.getElementById('labels');
renderer.setScissorTest(true);
ROWS.forEach((row, k) => {
  const X = k * 40, n = row.length;
  aisle(X - 6, X + 6, -1.9);
  const cam = new THREE.PerspectiveCamera(26, W / rowH, 0.1, 100);
  cam.position.set(X, 1.85, 6.3); cam.lookAt(X, 0.92, 0);
  const placed = [];
  row.forEach(([label, look, pose, phase], i) => {
    const ch = makeCharacter(look);
    const x = X + (i - (n - 1) / 2) * sp;
    ch.position.set(x, 0, 0);
    ch.rotation.y = Math.atan2(cam.position.x - x, cam.position.z) * 0.7 + (i % 2 ? -0.1 : 0.1);
    ch.userData.phase = phase;
    animateCharacter(ch, 0, false, pose);
    const P = ch.userData.parts;
    if (pose === 'basket') P.side.add(basket());
    if (pose === 'carry') { const b = cardboard(); b.position.set(0, -0.2, -0.05); P.hold.add(b); }
    if (pose === 'clean') { const m = mop(); m.position.set(0.3, 0, 0.35); m.rotation.x = 0.3; ch.add(m); }
    if (label.startsWith('שחקן')) { const ring = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.46, 32), new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.75 })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; ch.add(ring); }
    scene.add(ch);
    placed.push([label, x]);
  });
  sun.position.set(X - 4, 8, 7); sun.target.position.set(X, 0, 0); sun.target.updateMatrixWorld();
  fill.position.set(X + 6, 3, 5);
  const y0 = H - (k + 1) * rowH;
  renderer.setViewport(0, y0, W, rowH); renderer.setScissor(0, y0, W, rowH);
  renderer.render(scene, cam);
  for (const [label, x] of placed) {
    const v = new THREE.Vector3(x, 0, 0.5).project(cam);
    const d = document.createElement('div'); d.className = 'lb'; d.textContent = label;
    d.style.left = `${(v.x + 1) / 2 * W}px`; d.style.top = `${k * rowH + (1 - v.y) / 2 * rowH}px`;
    box.appendChild(d);
  }
});
const t = document.createElement('div'); t.className = 'title';
t.innerHTML = set === 'staff' ? '<b>הצוות והשחקן</b><span>סגנון צעצוע low-poly · client/js/people.js</span>' : '<b>לקוחות</b><span>סגנון צעצוע low-poly · client/js/people.js</span>';
box.appendChild(t);
let calls = 0; scene.traverse(o => { if (o.isMesh && o.parent && o.parent.isGroup) calls++; });
window.STATS = { meshes: calls, info: renderer.info.render };
document.fonts.ready.then(() => { window.READY = true; });
