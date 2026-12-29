// Taking a payment on the counter itself, the way a store simulator does it: the camera leans over the register,
// the cash drawer slides out with notes and coins you click, the change collects on a dish, and for a card the
// terminal swivels round so you type the total on its keys. The numbers live in ui.payment (the strip at the
// bottom); this file only draws them and turns clicks on the 3D things into the same actions.
import * as THREE from 'three';

const BILLS = [50, 20, 10, 5, 1];
const COINS = [0.25, 0.1, 0.05, 0.01];
const BILL_COL = { 50: ['#d9c7a3', '#8a5a2b'], 20: ['#cfe3c8', '#2f6b3a'], 10: ['#f0d9b5', '#a0522d'], 5: ['#d6d3ee', '#4b3f8f'], 1: ['#e3ead9', '#4d6b3c'] };
const label = (v) => v >= 1 ? '$' + v : Math.round(v * 100) + '¢';

// ---------------------------------------------------------------- shared look (made once)
let looks = null;
function canvas(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
function billTex(v) {
  const [paper, ink] = BILL_COL[v];
  return canvas(128, 288, (g, W, H) => {
    g.fillStyle = paper; g.fillRect(0, 0, W, H);
    g.strokeStyle = ink; g.lineWidth = 5; g.strokeRect(6, 6, W - 12, H - 12);
    g.lineWidth = 1.5; for (let y = 22; y < H - 20; y += 7) { g.globalAlpha = 0.18; g.beginPath(); g.moveTo(14, y); g.lineTo(W - 14, y + 4); g.stroke(); }
    g.globalAlpha = 1;
    // a round seal with a shopping basket in the middle (our own design, no real banknote)
    g.beginPath(); g.arc(W / 2, H / 2, 34, 0, Math.PI * 2); g.fillStyle = 'rgba(255,255,255,.55)'; g.fill(); g.lineWidth = 3; g.stroke();
    g.strokeStyle = ink; g.lineWidth = 3; g.beginPath(); g.moveTo(W / 2 - 18, H / 2 - 6); g.lineTo(W / 2 + 18, H / 2 - 6); g.lineTo(W / 2 + 12, H / 2 + 14); g.lineTo(W / 2 - 12, H / 2 + 14); g.closePath(); g.stroke();
    g.beginPath(); g.arc(W / 2, H / 2 - 6, 11, Math.PI, 0); g.stroke();
    g.fillStyle = ink; g.textAlign = 'center'; g.font = '800 40px "Barlow Condensed", sans-serif';
    g.save(); g.translate(W / 2, 52); g.fillText(v, 0, 14); g.restore();
    g.save(); g.translate(W / 2, H - 40); g.rotate(Math.PI); g.fillText(v, 0, 14); g.restore();
    g.font = '700 13px "Barlow", sans-serif'; g.fillText('STORE DOLLARS', W / 2, H / 2 + 56);
  });
}
function coinTex(v) {
  const copper = v === 0.01;
  return canvas(96, 96, (g, W, H) => {
    const grd = g.createRadialGradient(W * 0.4, H * 0.35, 4, W / 2, H / 2, W / 2);
    grd.addColorStop(0, copper ? '#f3b58a' : '#f4f6f8'); grd.addColorStop(1, copper ? '#9a5530' : '#9aa3ad');
    g.fillStyle = grd; g.beginPath(); g.arc(W / 2, H / 2, W / 2 - 1, 0, Math.PI * 2); g.fill();
    g.strokeStyle = copper ? '#7a3f20' : '#6b7480'; g.lineWidth = 3; g.beginPath(); g.arc(W / 2, H / 2, W / 2 - 7, 0, Math.PI * 2); g.stroke();
    g.fillStyle = copper ? '#5a2e15' : '#3d444c'; g.textAlign = 'center'; g.font = '800 30px "Barlow Condensed", sans-serif'; g.fillText(label(v), W / 2, H / 2 + 11);
  });
}
function getLooks() {
  if (looks) return looks;
  const std = (o) => new THREE.MeshStandardMaterial(o);
  looks = {
    billGeo: new THREE.BoxGeometry(0.06, 0.0025, 0.135),
    stackGeo: new THREE.BoxGeometry(0.06, 1, 0.135),
    coinGeo: new THREE.CylinderGeometry(0.0145, 0.0145, 0.0024, 20),
    trayMat: std({ color: 0x2a2f36, roughness: 0.6, metalness: 0.3 }),
    cupMat: std({ color: 0x3a4048, roughness: 0.45, metalness: 0.5 }),
    dishMat: std({ color: 0x1d2228, roughness: 0.5, metalness: 0.2 }),
    bill: {}, billSide: {}, coin: {}, coinSide: {},
  };
  for (const v of BILLS) {
    looks.bill[v] = std({ map: billTex(v), roughness: 0.85 });
    looks.billSide[v] = std({ color: BILL_COL[v][0], roughness: 0.9 });
  }
  for (const v of COINS) {
    looks.coin[v] = std({ map: coinTex(v), roughness: 0.35, metalness: 0.75 });
    looks.coinSide[v] = std({ color: v === 0.01 ? 0xb26a40 : 0xc3c9d0, roughness: 0.35, metalness: 0.85 });
  }
  return looks;
}
// box faces: +x -x +y -y +z -z; the picture goes on top
const billMats = (v) => { const L = getLooks(); return [L.billSide[v], L.billSide[v], L.bill[v], L.billSide[v], L.billSide[v], L.billSide[v]]; };
const coinMats = (v) => { const L = getLooks(); return [L.coinSide[v], L.coin[v], L.coinSide[v]]; };

// the tray inside a counter's drawer: notes at the back, coin cups at the front. Built the first time it opens.
function fillDrawer(drawer) {
  if (drawer.userData.tray) return drawer.userData.tray;
  const L = getLooks(), tray = new THREE.Group(), picks = [];
  tray.position.set(0, -0.02, 0.17);
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.008, 0.3), L.trayMat); base.position.y = -0.03; tray.add(base);
  for (const x of [-0.2, 0.2]) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.05, 0.3), L.trayMat); s.position.set(x, -0.006, 0); tray.add(s); }
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.05, 0.008), L.trayMat); back.position.set(0, -0.006, 0.15); tray.add(back);
  BILLS.forEach((v, i) => {
    const x = -0.16 + i * 0.08;
    if (i) { const d = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.04, 0.16), L.trayMat); d.position.set(x - 0.04, -0.01, 0.06); tray.add(d); }
    const h = 0.012 + (BILLS.length - i) * 0.002;
    const stack = new THREE.Mesh(L.stackGeo, billMats(v)); stack.scale.y = h; stack.position.set(x, -0.026 + h / 2, 0.06);
    stack.userData = { till: 'bill', v }; tray.add(stack); picks.push(stack);
  });
  COINS.forEach((v, i) => {
    const x = -0.135 + i * 0.09;
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.028, 0.012, 20, 1, true), L.cupMat); cup.position.set(x, -0.02, -0.09); cup.material.side = THREE.DoubleSide; tray.add(cup);
    const pile = new THREE.Group(); pile.position.set(x, -0.023, -0.09);
    for (let n = 0; n < 9; n++) { const c = new THREE.Mesh(L.coinGeo, coinMats(v)); c.position.set(Math.sin(n * 2.4) * 0.009, n * 0.0022, Math.cos(n * 2.4) * 0.009); c.rotation.set(Math.sin(n) * 0.2, 0, Math.cos(n) * 0.2); c.userData = { till: 'coin', v }; pile.add(c); picks.push(c); }
    tray.add(pile);
  });
  drawer.add(tray);
  drawer.userData.tray = tray; drawer.userData.picks = picks;
  return tray;
}

// ---------------------------------------------------------------- the terminal's keys, drawn on its face
const KEYS = [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['C', '0', '<']];
const TW = 200, TH = 380;
function keyAt(u, v) {
  const x = u * TW, y = (1 - v) * TH;
  if (y > 312 && y < 366) return x < TW / 2 ? 'X' : 'OK';
  if (y < 96 || y > 306) return null;
  const r = Math.floor((y - 96) / 53), c = Math.floor((x - 14) / ((TW - 28) / 3));
  return KEYS[r]?.[c] ?? null;
}
function drawTerminal(g, amount, hot) {
  g.fillStyle = '#16181b'; g.fillRect(0, 0, TW, TH);
  g.fillStyle = '#c9e7d4'; g.beginPath(); g.roundRect(12, 12, TW - 24, 74, 6); g.fill();
  g.fillStyle = '#20382a'; g.font = '600 15px "Barlow", sans-serif'; g.fillText('AMOUNT', 22, 34);
  g.textAlign = 'right'; g.font = '700 36px "Barlow Condensed", sans-serif'; g.fillText(amount, TW - 22, 74); g.textAlign = 'center';
  const kw = (TW - 28) / 3;
  KEYS.forEach((row, r) => row.forEach((k, c) => {
    const x = 14 + c * kw, y = 96 + r * 53;
    g.fillStyle = hot === k ? '#5b6573' : '#353b43'; g.beginPath(); g.roundRect(x + 3, y + 3, kw - 6, 47, 6); g.fill();
    g.fillStyle = k === 'C' ? '#facc15' : '#f3f4f6'; g.font = '700 26px "Barlow Condensed", sans-serif'; g.fillText(k === '<' ? '⌫' : k, x + kw / 2, y + 36);
  }));
  g.fillStyle = hot === 'X' ? '#f87171' : '#dc2626'; g.beginPath(); g.roundRect(16, 314, TW / 2 - 22, 50, 6); g.fill();
  g.fillStyle = hot === 'OK' ? '#4ade80' : '#16a34a'; g.beginPath(); g.roundRect(TW / 2 + 6, 314, TW / 2 - 22, 50, 6); g.fill();
  g.fillStyle = '#fff'; g.font = '700 22px "Barlow", sans-serif'; g.fillText('CANCEL', TW / 4 + 2, 346); g.fillText('OK', TW * 0.75 - 2, 346);
  g.textAlign = 'left';
}

// ---------------------------------------------------------------- the register screen facing the cashier
function drawTill(g, W, H, k, change, digits) {
  g.fillStyle = '#eef1f4'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#1f2a37'; g.fillRect(0, 0, W, 40);
  g.fillStyle = '#e5e7eb'; g.font = '600 20px "Barlow", sans-serif'; g.fillText(k.payBy === 'cash' ? 'CASH PAYMENT' : 'CARD PAYMENT', 14, 27);
  const row = (y, name, val, big, col) => { g.fillStyle = '#4b5563'; g.font = `600 ${big ? 24 : 21}px "Barlow", sans-serif`; g.fillText(name, 20, y); g.textAlign = 'right'; g.fillStyle = col || '#111827'; g.font = `700 ${big ? 46 : 36}px "Barlow Condensed", sans-serif`; g.fillText(val, W - 20, y); g.textAlign = 'left'; };
  const sum = Math.round(change.reduce((a, v) => a + v, 0) * 100) / 100;
  row(92, 'TOTAL', '$' + k.due.toFixed(2), true);
  if (k.payBy === 'cash') {
    const due = Math.round((k.tendered - k.due) * 100) / 100;
    row(150, 'CASH GIVEN', '$' + k.tendered.toFixed(2));
    row(204, 'CHANGE DUE', '$' + due.toFixed(2), false, '#047857');
    g.fillStyle = sum === due ? '#dcfce7' : '#fff'; g.fillRect(12, 230, W - 24, 78);
    row(284, 'YOUR CHANGE', '$' + sum.toFixed(2), true, sum > due ? '#b91c1c' : sum === due ? '#15803d' : '#111827');
  } else {
    row(160, 'ON THE TERMINAL', '$' + ((+digits || 0) / 100).toFixed(2), true, '#1d4ed8');
    g.fillStyle = '#6b7280'; g.font = '500 20px "Barlow", sans-serif'; g.fillText('The card is in. Type the total, then OK.', 20, 260);
  }
}

export class Till3D {
  constructor({ world, camera, canvas, ui }) {
    this.world = world; this.camera = camera; this.canvas = canvas; this.ui = ui;
    this.active = null; this.ease = 0; this.ray = new THREE.Raycaster(); this.hover = null;
    this.pile = new THREE.Group();
    this.camPos = new THREE.Vector3(); this.camLook = new THREE.Vector3(); this.q = new THREE.Quaternion(); this.m = new THREE.Matrix4();
    // phones: a short tap on the canvas is a click (the mouse path comes through input.mouse.clicked)
    let down = null;
    canvas.addEventListener('pointerdown', (e) => { if (this.active && e.pointerType === 'touch') down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
    canvas.addEventListener('pointerup', (e) => {
      if (!this.active || e.pointerType !== 'touch' || !down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), dt = performance.now() - down.t; down = null;
      if (moved < 14 && dt < 500) { const r = canvas.getBoundingClientRect(); this.touchT = performance.now(); this.click(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); }
    });
  }
  // the counter's 3D group, or null (then the old window is used)
  group(fid) { const e = this.world.furn.get(fid); return e && e.data.type === 'checkout' && e.group.userData.drawer ? e.group : null; }

  open(k, fid) {
    const g = this.group(fid); if (!g || this.ui.payEl) return false;
    this.close();
    const cash = k.payBy === 'cash';
    this.active = { k, fid, g, cash, change: [], digits: '' };
    this.ease = 0;
    // the register screen shows this payment
    const scr = g.userData.screen;
    if (scr) {
      const c = document.createElement('canvas'); c.width = 512; c.height = 320;
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      this.active.till = { scr, old: scr.material.map, c, tex };
      scr.material.map = tex; scr.material.needsUpdate = true;
    }
    if (cash) {
      fillDrawer(g.userData.drawer);
      this.pile.clear(); this.pile.position.set(0.24, 0.886, -0.27); g.add(this.pile);
      if (!this.dish) { this.dish = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.085, 0.008, 28), getLooks().dishMat); this.dish.position.y = -0.002; this.dish.userData = { till: 'dish' }; }
      this.pile.add(this.dish);
    } else {
      // the terminal swivels round to the cashier and shows its keys
      const pin = g.userData.pin, face = g.userData.pinFace;
      const c = document.createElement('canvas'); c.width = TW; c.height = TH;
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      this.active.term = { pin, face, old: face.material.map, c, tex, hot: null, y0: pin.userData.y0 ?? (pin.userData.y0 = pin.position.y) };
      face.material = face.material.clone(); face.material.map = tex;
      face.userData.till = 'terminal';
    }
    this.ui.payment(k, this);
    this.ui.onPayClose = () => this.close();
    return true;
  }
  close() {
    const a = this.active; if (!a) return;
    this.active = null; this.ui.onPayClose = null;
    if (a.till) { a.till.scr.material.map = a.till.old; a.till.scr.material.needsUpdate = true; a.till.tex.dispose(); }
    if (a.term) { const { pin, face, old, tex } = a.term; face.material.dispose(); face.material = new THREE.MeshBasicMaterial({ map: old }); delete face.userData.till; tex.dispose(); pin.rotation.copy(pin.userData.rot0); pin.scale.setScalar(1); pin.position.y = a.term.y0; }
    this.pile.clear(); this.pile.removeFromParent();
    this.setHover(null);
    this.canvas.style.cursor = '';
  }
  // ui.payment calls this whenever the change or the typed amount changes
  sync(change, digits) {
    const a = this.active; if (!a) return;
    a.change = change.slice(); a.digits = digits;
    if (a.till) { const g = a.till.c.getContext('2d'); drawTill(g, 512, 320, a.k, a.change, a.digits); a.till.tex.needsUpdate = true; }
    if (a.term) this.drawTerm();
    if (a.cash) this.buildPile();
  }
  drawTerm() { const t = this.active.term; drawTerminal(t.c.getContext('2d'), '$' + ((+this.active.digits || 0) / 100).toFixed(2), t.hot); t.tex.needsUpdate = true; }
  // the change on the dish: notes fanned out, coins in little stacks; click one to put it back
  buildPile() {
    const L = getLooks(); this.pile.clear(); this.pile.add(this.dish);
    let nb = 0; const coins = new Map();
    for (const v of [...this.active.change].sort((a, b) => b - a)) {
      if (v >= 1) { const m = new THREE.Mesh(L.billGeo, billMats(v)); m.position.set(-0.02 + nb * 0.006, 0.004 + nb * 0.0026, 0.004 * Math.sin(nb * 1.7)); m.rotation.y = 0.5 + Math.sin(nb * 2.1) * 0.25; m.userData = { till: 'take', v }; this.pile.add(m); nb++; }
      else { const n = coins.get(v) || 0; coins.set(v, n + 1); const i = COINS.indexOf(v); const m = new THREE.Mesh(L.coinGeo, coinMats(v)); m.position.set(0.045 - i * 0.003, 0.004 + n * 0.0023 + nb * 0.0026 * 0, -0.05 + i * 0.034); m.userData = { till: 'take', v }; this.pile.add(m); }
    }
  }
  picks() {
    const a = this.active; if (!a) return [];
    if (a.cash) return [...(a.g.userData.drawer.userData.picks || []), ...this.pile.children.filter(m => m.userData.till === 'take')];
    return [a.term.face];
  }
  hit(nx, ny) { this.camera.updateMatrixWorld(); this.ray.setFromCamera({ x: nx, y: ny }, this.camera); return this.ray.intersectObjects(this.picks(), false)[0] || null; }
  // a click on the canvas while paying: true if it hit something of the register
  click(nx, ny, src) {
    const a = this.active, s = this.ui.payState; if (!a || !s) return false;
    if (src === 'mouse' && performance.now() - (this.touchT || 0) < 700) return true; // the browser's copy of a tap

    const h = this.hit(nx, ny); if (!h) return false;
    const u = h.object.userData;
    if (u.till === 'bill' || u.till === 'coin') s.add(u.v);
    else if (u.till === 'take') s.take(u.v);
    else if (u.till === 'terminal' && h.uv) {
      const key = keyAt(h.uv.x, h.uv.y); if (!key) return true;
      if (key === 'OK') s.give(); else if (key === 'X') s.cancel(); else if (key === '<') s.back(); else if (key === 'C') { while (this.active?.digits) s.back(); } else s.digit(key);
    }
    return true;
  }
  setHover(o) {
    if (this.hover === o) return;
    if (this.hover && this.hover.material?.emissive) { for (const m of [].concat(this.hover.material)) m.emissive?.setHex(0); }
    this.hover = o;
    if (o && o.material) for (const m of [].concat(o.material)) m.emissive?.setHex(0x2a3a1a);
  }
  // where the camera looks from, in the counter's own space
  pose() {
    const a = this.active;
    return a.cash ? { pos: [0.56, 1.4, -0.92], look: [0.56, 0.79, -0.42] } : { pos: [0.2, 1.36, -0.4], look: [0.57, 1.04, 0.2] };
  }
  // every frame: drawers slide on every counter where a shopper is paying cash; the paying cashier's camera leans in
  frame(dt, K, mouse) {
    for (const k of K || []) {
      const e = this.world.furn.get(k[0]); const d = e?.group.userData.drawer; if (!d) continue;
      const open = (k[1] && k[7] === 'cash' && k[2] >= k[3]) || (this.active?.cash && this.active.fid === k[0]);
      if (open && !d.userData.tray) fillDrawer(d);
      const z0 = d.userData.baseZ, target = open ? z0 - 0.3 : z0;
      d.position.z += (target - d.position.z) * Math.min(1, dt * 9);
    }
    const a = this.active; if (!a) return;
    this.ease = Math.min(1, this.ease + dt * 3);
    if (a.term) {
      const { pin } = a.term, r0 = pin.userData.rot0, t = this.ease;
      pin.rotation.set(r0.x - 0.35 * t, r0.y + Math.PI * t, 0);
      pin.scale.setScalar(1 + 1.1 * t); pin.position.y = a.term.y0 + 0.09 * t;
    }
    // hover: highlight what the mouse is over, and show a hand cursor
    if (mouse && !window.ST_TOUCH) {
      const h = this.hit(mouse.nx, mouse.ny);
      let o = h && h.object.userData.till !== 'terminal' ? h.object : null;
      if (o && o.parent && o.userData.till === 'coin') o = o.parent.children[o.parent.children.length - 1];
      this.setHover(o);
      if (a.term) { const key = h && h.uv ? keyAt(h.uv.x, h.uv.y) : null; if (key !== a.term.hot) { a.term.hot = key; this.drawTerm(); } }
      this.canvas.style.cursor = h ? 'pointer' : '';
    }
  }
  // phones: while a shopper's products are on the belt the camera leans over it, because from the usual view they are
  // only a few pixels wide. It stays a moment between shoppers, and looking around lets go of it until the next one.
  beltView(cam, dt, station, K, mouse) {
    const k = station ? (K || []).find(k => k[0] === station) : null, now = performance.now();
    if (!station) this.beltFor = null;
    if (k?.[1]) { if (k[1] !== this.beltFor) { this.beltFor = k[1]; this.beltOff = false; } this.beltT = now; }
    this.dragged = mouse.dragging ? (this.dragged || 0) + Math.abs(mouse.dx) + Math.abs(mouse.dy) : 0; // a tap that slips is not looking around
    if (!this.active && (mouse.stick || this.dragged > 90)) this.beltOff = true;
    const on = !!station && !!this.beltFor && !this.beltOff && now - this.beltT < 1500;
    if (on) this.beltG = this.world.furn.get(station)?.group || this.beltG;
    this.beltEase = Math.max(0, Math.min(1, (this.beltEase || 0) + (on ? dt : -dt) * 2.5));
    if (!this.beltEase || !this.beltG) return;
    const t = this.beltEase * this.beltEase * (3 - 2 * this.beltEase), g = this.beltG;
    g.updateMatrixWorld();
    this.camPos.set(-0.36, 2.12, -0.72).applyMatrix4(g.matrixWorld); this.camLook.set(-0.36, 0.9, 0.13).applyMatrix4(g.matrixWorld); // the belt lies between the cards at the top and the buttons at the bottom
    cam.fov += (46 - cam.fov) * t; cam.updateProjectionMatrix();
    cam.position.lerp(this.camPos, t);
    this.m.lookAt(this.camPos, this.camLook, cam.up); cam.quaternion.slerp(this.q.setFromRotationMatrix(this.m), t);
    cam.updateMatrixWorld();
  }
  get near() { return !!this.active || this.beltEase > 0.4; } // the camera is at the counter, in front of the cashier
  // after the normal camera update: blend towards the register view
  camera3(cam) {
    const a = this.active; if (!a) return;
    const p = this.pose(), g = a.g;
    g.updateMatrixWorld();
    this.camPos.set(...p.pos).applyMatrix4(g.matrixWorld);
    this.camLook.set(...p.look).applyMatrix4(g.matrixWorld);
    const t = 1 - Math.pow(1 - this.ease, 3);
    if (cam.fov !== 70) { cam.fov = 70; cam.updateProjectionMatrix(); } // the same view in first and third person
    cam.position.lerp(this.camPos, t);
    this.m.lookAt(this.camPos, this.camLook, cam.up); this.q.setFromRotationMatrix(this.m);
    cam.quaternion.slerp(this.q, t);
    cam.updateMatrixWorld(); // clicks are tested before the next render, so the matrix must already be the new view
  }
}
