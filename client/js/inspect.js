// Inspect a product up close: the package fills the screen and turns with the mouse (or a finger), so both sides can be
// read: the front with its picture, the back with the nutrition table and ingredients.
//
// It uses the game's own renderer and the product's own model and materials. While it is open the store is not drawn
// (the game goes on underneath: other players, customers and the clock keep running).
//   inspect.open(product)  inspect.close()  inspect.isOpen  inspect.render(dt) -> true when it drew this frame
import * as THREE from 'three';
import { unitGeo, productMaterials } from './products3d.js';

export function createInspector(renderer, environment) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x2a2f36);
  scene.environment = environment;
  const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(1.5, 2.5, 3); scene.add(key);
  const rim = new THREE.DirectionalLight(0xdfe8ff, 0.6); rim.position.set(-2.5, 1.5, -2); scene.add(rim);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x50555c, 0.5));
  const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 20);
  const holder = new THREE.Group(); scene.add(holder);
  // a soft round shadow under the product
  const shadowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(0,0,0,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; scene.add(shadow);

  const el = document.getElementById('inspect');
  const $ = (id) => document.getElementById(id);
  let product = null, mesh = null, yaw = 0, pitch = 0.18, pitch0 = 0.18, goal = null, zoom = 1, size = 1, spin = 0, tall = 1, wide = 1;
  let drag = null, onClose = null;

  function fit() {
    const box = new THREE.Box3().setFromObject(mesh), s = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    mesh.position.sub(c); // turn around its own middle
    size = Math.max(s.x, s.y, s.z); tall = s.y; wide = Math.hypot(s.x, s.z); // as it turns, its width reaches the diagonal
    // a flat product (a tray of meat, a pizza) is seen from above, where its label is; a standing one from the front
    pitch0 = s.y < 0.5 * Math.max(s.x, s.z) ? 0.85 : 0.18;
    shadow.position.y = -s.y / 2 - 0.002; shadow.scale.setScalar(Math.max(s.x, s.z) * 1.8);
  }
  function open(p, { from } = {}) {
    if (!p) return;
    close(true);
    product = p;
    mesh = new THREE.Mesh(unitGeo(p), productMaterials(p));
    holder.add(mesh); fit();
    yaw = 0; pitch = pitch0; zoom = 1; goal = null; spin = 0;
    $('insp-name').textContent = p.name;
    $('insp-sub').textContent = from || '';
    el.classList.remove('hidden'); document.body.classList.add('inspecting'); // the game's bars step aside
    if (document.pointerLockElement) document.exitPointerLock();
  }
  function close(quiet) {
    if (!product) return;
    if (mesh) { holder.remove(mesh); mesh = null; } // geometry and materials are shared with the store: not disposed
    product = null; el.classList.add('hidden'); document.body.classList.remove('inspecting');
    if (!quiet && onClose) onClose();
  }
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const turnTo = (a) => { goal = yaw + wrap(a - yaw); };

  // drag to turn (mouse or finger), wheel or pinch to zoom
  const view = $('insp-view'), touches = new Map();
  view.addEventListener('pointerdown', (e) => { view.setPointerCapture(e.pointerId); touches.set(e.pointerId, [e.clientX, e.clientY]); drag = { x: e.clientX, y: e.clientY }; goal = null; spin = 0; });
  let pinch = 0;
  view.addEventListener('pointermove', (e) => {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (touches.size === 2) { // pinch: the distance between the two fingers
      const [a, b] = [...touches.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch > 10) zoom = THREE.MathUtils.clamp(zoom * pinch / d, 0.45, 1.6);
      pinch = d; return;
    }
    pinch = 0;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag = { x: e.clientX, y: e.clientY };
    yaw += dx * 0.011; pitch = THREE.MathUtils.clamp(pitch + dy * 0.008, -1.2, 1.2); spin = dx * 0.011;
  });
  const up = (e) => { touches.delete(e.pointerId); pinch = 0; if (touches.size === 1) { const [p] = touches.values(); drag = { x: p[0], y: p[1] }; } if (!touches.size) drag = null; };
  view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
  view.addEventListener('wheel', (e) => { e.preventDefault(); zoom = THREE.MathUtils.clamp(zoom * (e.deltaY > 0 ? 1.1 : 0.9), 0.45, 1.6); }, { passive: false });
  $('insp-front').onclick = () => turnTo(0);
  $('insp-back').onclick = () => turnTo(Math.PI);
  $('insp-close').onclick = () => close();
  addEventListener('keydown', (e) => {
    if (!product) return;
    const k = e.key.toLowerCase();
    if (k === 'escape' || k === 'i') { close(); e.stopImmediatePropagation(); e.preventDefault(); }
    else if (k === 'arrowleft' || k === 'a') { goal = (goal ?? yaw) - Math.PI / 2; e.stopImmediatePropagation(); }
    else if (k === 'arrowright' || k === 'd') { goal = (goal ?? yaw) + Math.PI / 2; e.stopImmediatePropagation(); }
    else if (k === 'f') { turnTo(0); e.stopImmediatePropagation(); }
    else if (k === 'b') { turnTo(Math.PI); e.stopImmediatePropagation(); }
    else e.stopImmediatePropagation(); // nothing else reaches the game while inspecting
  }, true);

  const size2 = new THREE.Vector2();
  function render(dt) {
    if (!product) return false;
    if (goal != null) { const d = goal - yaw; yaw += d * Math.min(1, dt * 9); if (Math.abs(d) < 0.002) { yaw = goal; goal = null; } }
    else if (!drag && Math.abs(spin) > 1e-4) { yaw += spin; spin *= Math.pow(0.02, dt); } // a flick keeps turning a little
    holder.rotation.set(0, yaw, 0); mesh.rotation.x = 0;
    renderer.getSize(size2); camera.aspect = size2.x / Math.max(1, size2.y);
    // far enough that it fills about 65% of the height (room for the bars) and 85% of the width (a phone held upright)
    const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), seen = Math.abs(Math.cos(pitch)) * tall + Math.abs(Math.sin(pitch)) * wide;
    const r = (Math.max(seen / 2 / (0.65 * t), wide / 2 / (0.85 * t * camera.aspect)) + wide / 2) * zoom;
    camera.position.set(0, Math.sin(pitch) * r, Math.cos(pitch) * r); camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    const f = side() === 'front'; $('insp-front').classList.toggle('on', f); $('insp-back').classList.toggle('on', !f);
    return true;
  }
  // which side faces the viewer (for the buttons' highlight)
  const side = () => (Math.cos(wrap(yaw)) >= 0 ? 'front' : 'back');
  return { open, close, render, get isOpen() { return !!product; }, get product() { return product; }, get side() { return side(); }, set onClose(f) { onClose = f; }, _state: () => ({ yaw, pitch, zoom, size }) };
}
