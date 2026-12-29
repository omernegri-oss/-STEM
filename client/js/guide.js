// First-day guide on screen: a small card with the current step, a marker over the thing to walk to, and a short
// note each time a step is done. Optional: it starts by itself only for a player new to the game in a brand-new
// store, can be hidden at any time, and can be started again from the help screen. The steps themselves are worked
// out from the shared store state (shared/guide.js), so what a friend does counts for everyone.
import * as THREE from 'three';
import { guideProgress, freshStore } from '/shared/guide.js';
import { FLOOR_H } from '/shared/data.js';

const KEY = 'st_guide'; // 'done' once finished, 'off' when the player hid it
const store = { get() { try { return localStorage.getItem(KEY); } catch { return null; } }, set(v) { try { localStorage.setItem(KEY, v); } catch {} } };
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export class Guide {
  constructor({ hud, scene, onStep }) {
    this.on = false; this.seen = { computer: false, price: false }; this.last = null; this.expanded = false; this.onStep = onStep;
    this.el = document.createElement('aside'); this.el.id = 'guide'; this.el.className = 'hidden';
    this.el.setAttribute('aria-live', 'polite'); this.el.setAttribute('aria-label', 'First-day guide');
    hud.appendChild(this.el);
    this.el.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.g === 'hide') { this.stop(true); this.onStep?.({ hidden: true }); }
      if (b.dataset.g === 'more') { this.expanded = !this.expanded; this.last = null; this.render(this.state); }
      b.blur(); // give the keys back to the game
    });
    // the marker over the current target: a bobbing arrow and a ring on the floor, seen through shelves
    const m = new THREE.MeshBasicMaterial({ color: 0x46d68a, depthTest: false, transparent: true, opacity: 0.9 });
    this.mark = new THREE.Group(); this.mark.renderOrder = 999; this.mark.visible = false;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.34, 4), m); cone.rotation.x = Math.PI; cone.renderOrder = 999;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.46, 32), m); ring.rotation.x = -Math.PI / 2; ring.renderOrder = 999;
    this.cone = cone; this.ring = ring; this.mark.add(cone, ring); scene.add(this.mark);
  }
  // when the player enters a store: start for newcomers in a new store, keep going if it was running for this store
  enter(meta, world, code) {
    const st = store.get();
    let running = false; try { running = sessionStorage.getItem('st_guide_store') === code; } catch {}
    if (running || (!st && freshStore(meta, world))) this.start(code);
  }
  start(code) {
    this.on = true; this.last = null; this.was = []; this.prevDone = null; this.el.classList.remove('hidden'); document.body.classList.add('guide-on');
    if (store.get() === 'off') store.set('');
    try { if (code) sessionStorage.setItem('st_guide_store', code); } catch {}
  }
  stop(hidden) {
    for (const el of document.querySelectorAll('.g-pulse')) el.classList.remove('g-pulse');
    this.on = false; this.el.classList.add('hidden'); this.mark.visible = false; document.body.classList.remove('guide-on');
    try { sessionStorage.removeItem('st_guide_store'); } catch {}
    if (hidden) store.set(store.get() === 'done' ? 'done' : 'off');
  }
  saw(what) { if (this.on && !this.seen[what]) { this.seen[what] = true; } }
  // every state update: work out the steps, tell the player when one is done, finish after the first sale
  update(meta, world, me) {
    if (!this.on || !meta || !world || meta.phase === 'naming') { if (this.on) this.el.classList.add('hidden'); return; }
    this.el.classList.remove('hidden');
    const g = guideProgress(meta, world, this.seen, this.was || []); this.was = g.steps.filter(s => s.done).map(s => s.id); this.state = g; this.me = me;
    const prev = this.prevDone;
    if (prev != null && g.doneCount > prev) {
      const next = g.steps[g.current];
      this.el.classList.remove('g-flash'); void this.el.offsetWidth; this.el.classList.add('g-flash');
      this.onStep?.({ done: g.steps.filter(s => s.done).length, total: g.total, next: next && next.title, finished: g.current < 0 });
    }
    this.prevDone = g.doneCount;
    if (g.current < 0) { store.set('done'); this.stop(false); return; }
    this.render(g);
    if (!document.getElementById('panel')?.classList.contains('hidden')) this.highlight(document.getElementById('p-body'), this.panelName?.());
  }
  render(g) {
    if (!g) return;
    const touch = document.body.classList.contains('touch');
    const step = g.steps[g.current];
    let hint = g.hint;
    if (step.id === 'unpack' && g.eta > 0 && /on its way/.test(hint)) hint += ` About ${g.eta}s.`;
    if (touch) hint = hint.replace(/ \(E\)/g, '').replace(/press E/g, 'tap the green button').replace(/hold E/g, 'hold the green button');
    const key = [g.current, hint, this.expanded, touch].join('|');
    if (key === this.last) return; this.last = key;
    const list = this.expanded ? `<ol class="g-list">${g.steps.map((s, i) => `<li class="${s.done ? 'done' : i === g.current ? 'now' : ''}">${s.done ? '✓ ' : ''}${esc(s.title)}${s.optional ? ' <small>(optional)</small>' : ''}</li>`).join('')}</ol>` : '';
    this.el.innerHTML = `<div class="g-head"><span class="g-count">First day · ${g.doneCount}/${g.total}</span>
        <button class="g-btn" data-g="more" aria-expanded="${this.expanded}">${this.expanded ? 'Less' : 'All steps'}</button><button class="g-btn" data-g="hide" title="Hide the guide (start it again from the ? help)">Hide</button></div>
      <div class="g-bar" role="progressbar" aria-label="First day steps done" aria-valuemin="0" aria-valuemax="${g.total}" aria-valuenow="${g.doneCount}"><i style="width:${(g.doneCount / g.total) * 100}%"></i></div>
      <b class="g-title">${esc(step.title)}${step.optional ? ' <small>(optional)</small>' : ''}</b>
      <p class="g-text${hint && touch && !this.expanded ? ' g-short' : ''}">${esc((touch && step.touch) || step.text)}</p>${hint ? `<p class="g-hint">${esc(hint)}</p>` : ''}${list}`;
  }
  // inside the computer: outline the tab and the button the current step needs
  highlight(body, panel) {
    if (!body) return;
    for (const el of body.querySelectorAll('.g-pulse')) el.classList.remove('g-pulse');
    const id = this.on && this.state && this.state.current >= 0 ? this.state.steps[this.state.current].id : null;
    const mark = (sel) => { const el = body.querySelector(sel); if (el) el.classList.add('g-pulse'); return !!el; };
    if (id === 'shelf') { if (panel !== 'furniture') mark('[data-goto="furniture"]'); else mark('[data-act="buyf"][data-type="shelf"]'); }
    if (id === 'stock' || (id === 'computer' && panel === 'orders')) {
      if (panel !== 'orders') mark('[data-goto="orders"]');
      else if (!mark('[data-act="order"]:not([disabled])')) mark('[data-act="qty"][data-d="1"]');
    }
  }
  // each frame: the marker bobs over the target, hidden when the player is standing at it or on another storey
  frame(t) {
    // the computer panel, the arrange panel and the register view need that corner: step aside while one is open
    if (this.on) { const open = (id) => { const e = document.getElementById(id); return !!e && !e.classList.contains('hidden'); }; this.el.classList.toggle('under', open('panel') || open('buildbar') || !!document.querySelector('.pay-dock')); }
    const g = this.state, me = this.me;
    const tg = this.on && g && g.current >= 0 ? g.target : null;
    if (!tg || !me || (me.floor || 0) !== (tg.floor || 0) || Math.hypot(me.x - tg.x, me.z - tg.z) < 1.3) { this.mark.visible = false; return; }
    const y0 = (tg.floor || 0) * FLOOR_H;
    this.mark.visible = true; this.mark.position.set(tg.x, y0, tg.z);
    this.cone.position.y = 1.9 + Math.sin(t * 3.2) * 0.12; this.cone.rotation.y = t * 1.5;
    this.ring.position.y = 0.03; const s = 1 + 0.12 * Math.sin(t * 3.2); this.ring.scale.set(s, s, s);
  }
}
