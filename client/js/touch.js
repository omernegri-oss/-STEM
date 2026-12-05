// Phones and tablets: a joystick to walk, drag anywhere on the game to look around, tap to click, and buttons
// for the keyboard keys. Everything here becomes the same key and mouse input the computer version uses.
const KEYS = { ' ': 'Space', e: 'KeyE', q: 'KeyQ', f: 'KeyF', 1: 'Digit1', t: 'KeyT', r: 'KeyR', v: 'KeyV', escape: 'Escape', b: 'KeyB' };

function key(type, k) {
  dispatchEvent(new KeyboardEvent(type, { key: k === 'escape' ? 'Escape' : k, code: KEYS[k] || '', bubbles: true }));
}

export function initTouch({ canvas, input }) {
  document.body.classList.add('touch');
  const root = document.getElementById('touch');
  root.hidden = false;

  // ------------------------------------------------------------------ joystick: WASD by direction
  const pad = root.querySelector('.tc-stick'), knob = pad.querySelector('i');
  let stick = null;
  const setStick = (dx, dy) => {
    const r = pad.clientWidth / 2, len = Math.hypot(dx, dy), k = len > r ? r / len : 1;
    knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    const nx = dx / r, ny = dy / r, dead = 0.28;
    for (const [name, on] of [['w', ny < -dead], ['s', ny > dead], ['a', nx < -dead], ['d', nx > dead]]) on ? input.virtual.add(name) : input.virtual.delete(name);
  };
  pad.addEventListener('touchstart', (e) => {
    const t = e.changedTouches[0], r = pad.getBoundingClientRect();
    stick = { id: t.identifier, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
    setStick(t.clientX - stick.cx, t.clientY - stick.cy); e.preventDefault();
  }, { passive: false });
  pad.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) if (stick && t.identifier === stick.id) setStick(t.clientX - stick.cx, t.clientY - stick.cy);
    e.preventDefault();
  }, { passive: false });
  const endStick = (e) => { for (const t of e.changedTouches) if (stick && t.identifier === stick.id) { stick = null; setStick(0, 0); } };
  pad.addEventListener('touchend', endStick); pad.addEventListener('touchcancel', endStick);

  // ------------------------------------------------------------------ the game view: drag to look, tap to click
  const looks = new Map();
  const point = (t) => { input.mouse.x = t.clientX; input.mouse.y = t.clientY; input.mouse.nx = (t.clientX / innerWidth) * 2 - 1; input.mouse.ny = -(t.clientY / innerHeight) * 2 + 1; };
  canvas.addEventListener('touchstart', (e) => {
    const a = document.activeElement; if (a && a !== canvas && a.blur) a.blur();
    for (const t of e.changedTouches) looks.set(t.identifier, { x: t.clientX, y: t.clientY, sx: t.clientX, sy: t.clientY, moved: false });
    point(e.changedTouches[0]);
    e.preventDefault(); // no scrolling, no zoom, no copied mouse clicks
  }, { passive: false });
  canvas.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      const l = looks.get(t.identifier); if (!l) continue;
      if (!l.moved && Math.hypot(t.clientX - l.sx, t.clientY - l.sy) > 10) l.moved = true;
      if (l.moved) { input.mouse.dragging = true; input.mouse.dx += (t.clientX - l.x) * 1.4; input.mouse.dy += (t.clientY - l.y) * 1.4; }
      l.x = t.clientX; l.y = t.clientY;
      point(t);
    }
    e.preventDefault();
  }, { passive: false });
  const endLook = (e) => {
    for (const t of e.changedTouches) {
      const l = looks.get(t.identifier); if (!l) continue;
      looks.delete(t.identifier);
      if (!l.moved && e.type === 'touchend') { point(t); input.mouse.clicked = { button: 0, x: t.clientX, y: t.clientY }; }
    }
    if (!looks.size) input.mouse.dragging = false;
  };
  canvas.addEventListener('touchend', endLook); canvas.addEventListener('touchcancel', endLook);

  // ------------------------------------------------------------------ buttons = keys (held while the finger is down)
  for (const b of root.querySelectorAll('[data-key]')) {
    const k = b.dataset.key;
    b.addEventListener('touchstart', (e) => { b.classList.add('on'); key('keydown', k); e.preventDefault(); }, { passive: false });
    const up = (e) => { b.classList.remove('on'); key('keyup', k); e.preventDefault(); };
    b.addEventListener('touchend', up, { passive: false }); b.addEventListener('touchcancel', up, { passive: false });
  }
}
