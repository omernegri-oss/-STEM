// HUD, the store computer, info panels and overlays.
import {
  PRODUCTS, PRODUCT_MAP, SUPPLIERS, SUPPLIER_MAP, FURNITURE, CATEGORIES, ROLES, SHIFTS, TEAM_UPGRADES, ACHIEVEMENTS,
  LEVEL_XP, MAX_LEVEL, EVENT_TYPES, PLAYER_ROLES, EXPANSIONS, FURNITURE_SUPPLIER, fmtMoney, fmtTime, licenseCost, priceLimits, slotCap, HIRE_FEE_DAYS, PROMO_OFF, PROMO_MAX, BRANDS, LIGHTS, FLOORS, HIRE_FROM_DAY, rackCap,
  buyPrice, priceVerdict, buyShare,
} from '/shared/data.js';
import { play, audio, setSfx, setMusic } from './audio.js';

const $ = (id) => document.getElementById(id);
import { svg, furnitureIcon, ROLE_ICON, msgIcon, productImg, noEmoji } from './icons.js';
// every text shown passes through esc(): it escapes HTML and drops emoji
const esc = s => noEmoji(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const stars = (rep) => { const s = Math.max(0, Math.min(5, rep / 20)); const full = Math.floor(s), half = s - full >= 0.5; return '★'.repeat(full) + (half ? '' : '') + '☆'.repeat(5 - full - (half ? 1 : 0)); };
const skillStars = n => '★'.repeat(n) + '☆'.repeat(5 - n);
const discountFor = (sup, boxes) => { let d = 0; for (const [n, pct] of sup.discounts) if (boxes >= n) d = pct; return d; };
const COMPUTER_TABS = { orders: 'Order stock', licenses: 'Products', furniture: 'Furniture', prices: 'Prices', staff: 'Staff', upgrades: 'Upgrades', style: 'Style', bills: 'Bills', messages: 'Messages' };
const BUY_GROUPS = [['Shelving & coolers', ['shelf', 'shelf_large', 'endcap', 'produce', 'bakery', 'fridge', 'fridge_large', 'freezer', 'freezer_upright']],
  ['Electronics', ['tech_table', 'tech_case', 'tv_wall']],
  ['Service', ['checkout', 'selfcheckout', 'butcher', 'deli', 'oven', 'rack', 'bin', 'computer']],
  ['Plants & decor', ['plant', 'flowerpot', 'cactus', 'plant_tall', 'lamp', 'sign', 'bench', 'balloons', 'vending', 'flowers', 'fountain', 'neon', 'statue']]];

// the notes and coins making up a cash amount (largest first), as small pictures
function cashNotes(v) {
  let c = Math.round(v * 100); const out = [];
  for (const d of [10000, 5000, 2000, 1000, 500, 100, 25, 10, 5, 1]) while (c >= d) { out.push(d); c -= d; }
  return out.map(d => `<span class="den ${d >= 100 ? 'bill' : 'coin'} small">${d >= 100 ? '$' + d / 100 : d + '¢'}</span>`).join(' ');
}

export class UI {
  constructor({ G, net, onPanel }) {
    this.G = G; this.net = net; this.onPanel = onPanel;
    this.panel = null; this.tab = {}; this.cart = {}; this.lastRender = 0; this.panelDirty = false;
    this.lastCash = null; this.cashDeltaT = 0;
    this.bind();
  }

  bind() {
    document.querySelectorAll('#dock button').forEach(b => b.addEventListener('click', () => this.onPanel(b.dataset.panel)));
    $('p-close').addEventListener('click', () => this.closePanel());
    $('p-body').addEventListener('click', (e) => this.panelClick(e));
    // while the mouse is moving over the panel, hold the live refresh so buttons don't change under the cursor
    for (const ev of ['pointermove', 'pointerdown']) $('panel').addEventListener(ev, () => { this.lastPointer = performance.now(); });
    $('p-body').addEventListener('change', (e) => this.panelChange(e));
    $('h-open').addEventListener('click', () => this.net.act('open'));
    document.querySelectorAll('.tb-speed button').forEach(b => b.addEventListener('click', () => { const v = +b.dataset.speed; if (v === 0) this.net.act('pause'); else this.net.act('speed', { v }); }));
    $('h-sfx').addEventListener('click', () => { setSfx(!audio.sfx); this.audioButtons(); });
    $('h-music').addEventListener('click', () => { setMusic(!audio.music); this.audioButtons(); });
    $('h-code').addEventListener('click', () => { navigator.clipboard?.writeText(this.G.code); });
    this.audioButtons();
    $('n-input').addEventListener('input', (e) => this.net.act('nameDraft', { name: e.target.value }));
    $('n-vote').addEventListener('click', () => this.net.act('nameVote'));
    const ci = $('chat-input');
    ci.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { const t = ci.value.trim(); if (t) this.net.send({ t: 'chat', text: t }); ci.value = ''; ci.blur(); e.preventDefault(); }
      if (e.key === 'Escape') ci.blur();
      e.stopPropagation();
    });
  }
  audioButtons() { $('h-sfx').classList.toggle('off', !audio.sfx); $('h-music').classList.toggle('off', !audio.music); }

  // ------------------------------------------------------------------------------------------ HUD
  updateHud() {
    const G = this.G, M = G.meta; if (!M) return;
    const time = G.snap ? G.snap.time : 420, phase = G.snap ? G.snap.phase : M.phase, cash = G.snap ? G.snap.cash : M.cash;
    const title = M.name || M.nameDraft || 'New Store';
    setText('h-name', M.chain ? '#' + M.chain.current + ' · ' + title : M.rival ? title + ' · ' + M.rival.wins + '/4' : title);
    setText('h-code', G.code);
    setText('h-day', `Day ${M.day}`);
    setText('h-time', fmtTime(time));
    const ph = $('h-phase');
    const label = { naming: 'NAMING', prep: 'CLOSED', open: 'OPEN', closing: 'CLOSING', report: 'NIGHT', bankrupt: 'CLOSED DOWN' }[phase] || phase;
    if (ph.textContent !== label) { ph.textContent = label; ph.className = 'phase-chip ' + phase; }
    const cEl = $('h-cash'), ct = fmtMoney(cash);
    if (cEl.textContent !== ct) { cEl.textContent = ct; cEl.classList.toggle('neg', cash < 0); }
    if (this.lastCash !== null && Math.abs(cash - this.lastCash) >= 0.01) {
      const d = cash - this.lastCash; const el = $('h-cashdelta');
      el.textContent = (d > 0 ? '+' : '') + fmtMoney(d); el.className = 'delta ' + (d > 0 ? 'up' : 'down'); el.style.opacity = 1; this.cashDeltaT = 1.6;
    }
    this.lastCash = cash;
    setText('h-stars', stars(M.rep));
    setText('h-level', `Lv ${M.level}`);
    const cur = LEVEL_XP[M.level - 1], next = LEVEL_XP[M.level] ?? cur;
    // small debts note next to the cash: unpaid bills, red once one is overdue
    const owed = (M.bills || []).filter(b => !b.paid), owedSum = owed.reduce((a, b) => a + b.total, 0), late = owed.some(b => M.day > b.due);
    const dEl = $('h-debt'); dEl.classList.toggle('hidden', !owed.length); dEl.classList.toggle('late', late);
    if (owed.length) setText('h-debt', `Debts ${fmtMoney(owedSum)}${late ? ' · overdue' : ''}`);
    $('h-xp').style.width = (M.level >= MAX_LEVEL ? 100 : Math.min(100, (M.xp - cur) / (next - cur) * 100)) + '%';
    document.querySelectorAll('.tb-speed button').forEach(b => { const v = +b.dataset.speed; b.classList.toggle('sel', v === 0 ? M.paused : (!M.paused && M.speed === v)); });
    $('h-open').classList.toggle('hidden', phase !== 'prep');
    // unread computer messages + unpaid bills
    const unread = this.unread();
    const unpaid = (M.bills || []).filter(b => !b.paid).length;
    const mb = $('h-msgs');
    mb.innerHTML = `${svg('mail', 14)}<span>${unread}</span>${unpaid ? `${svg('receipt', 14)}<span>${unpaid}</span>` : ''}`;
    mb.classList.toggle('hot', unread > 0 || unpaid > 0);
    $('naming').classList.toggle('hidden', phase !== 'naming');
    if (phase === 'naming') this.renderNaming();
    if (phase !== 'report' && !$('report').classList.contains('hidden')) $('report').classList.add('hidden');
    if (phase === 'report' && M.report && $('report').classList.contains('hidden')) this.showReport(M.report);
    $('bankrupt').classList.toggle('hidden', phase !== 'bankrupt');
    if (phase === 'bankrupt') this.renderBankrupt();
  }
  tickHud(dt) { if (this.cashDeltaT > 0) { this.cashDeltaT -= dt; if (this.cashDeltaT <= 0) $('h-cashdelta').style.opacity = 0; } }

  lastSeen() { try { return +localStorage.getItem('st_seen_' + this.G.code) || 0; } catch { return 0; } }
  markSeen() { const inbox = this.G.meta?.inbox || []; const seq = inbox.reduce((a, m) => Math.max(a, m.seq), 0); try { localStorage.setItem('st_seen_' + this.G.code, seq); } catch {} }
  unread() { const seen = this.lastSeen(); return (this.G.meta?.inbox || []).filter(m => m.seq > seen).length; }

  renderNaming() {
    const M = this.G.meta; const inp = $('n-input');
    if (document.activeElement !== inp && inp.value !== M.nameDraft) inp.value = M.nameDraft || '';
    $('n-votes').innerHTML = (this.G.players || []).map(p => `<span class="${M.nameVotes.includes(p.id) ? 'yes' : ''}" style="border:2px solid ${esc(p.color)}">${M.nameVotes.includes(p.id) ? '' : ''} ${esc(p.name)}</span>`).join('');
    $('n-vote').textContent = M.nameVotes.includes(this.G.me) ? '↩ Take back my vote' : 'I like this name!';
  }
  renderBankrupt() {
    const M = this.G.meta;
    const why = M.bankruptReason === 'evicted' ? 'You never paid the rent, so the landlord changed the locks.' : 'Five days in the red… the bank took the keys.';
    $('bk-body').innerHTML = `<h2>${M.bankruptReason === 'evicted' ? 'Evicted!' : 'Bankrupt!'}</h2><p>${why}</p>
      <div class="report-hero"><div><small>Days</small><div class="big-num">${M.day}</div></div><div><small>Customers</small><div class="big-num">${M.stats.customers}</div></div><div><small>Revenue</small><div class="big-num">${fmtMoney(M.stats.revenue)}</div></div></div>
      <button class="btn big primary" id="bk-restart">Start over with the same name</button>`;
    $('bk-restart').onclick = () => this.net.act('restart');
  }
  renderSide() {
    const G = this.G;
    $('playerlist').innerHTML = (G.players || []).map(p => `<div class="pp"><i style="background:${esc(p.color)}"></i>${esc(p.name)}${p.id === G.me ? ' (you)' : ''}</div>`).join('');
  }

  // ------------------------------------------------------------------------------------------ chat & errors
  // The chat only shows team messages, level-ups and arrived deliveries.
  system(text) {
    const el = document.createElement('div'); el.className = 'sys'; el.textContent = noEmoji(text);
    const log = $('chat-log'); log.appendChild(el); while (log.children.length > 8) log.firstChild.remove();
    setTimeout(() => el.classList.add('fade'), 14000);
  }
  chat(from, color, text) {
    const el = document.createElement('div'); el.innerHTML = `<b style="color:${esc(color)}">${esc(from)}:</b> ${esc(text)}`;
    const log = $('chat-log'); log.appendChild(el); while (log.children.length > 8) log.firstChild.remove();
    setTimeout(() => el.classList.add('fade'), 12000);
  }
  toast(text) { this.system(text); }
  // in-page yes/no question (browser confirm() dialogs are blocked in some places the game runs)
  ask(text, yes = 'Yes', no = 'Cancel') {
    return new Promise((resolve) => {
      const wrap = document.createElement('div'); wrap.className = 'ask-wrap';
      wrap.innerHTML = `<div class="ask" role="dialog" aria-modal="true"><p></p><div class="row"><button class="btn" data-no></button><button class="btn primary" data-yes></button></div></div>`;
      wrap.querySelector('p').textContent = text; wrap.querySelector('[data-yes]').textContent = yes; wrap.querySelector('[data-no]').textContent = no;
      const done = (v) => { wrap.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
      const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } if (e.key === 'Enter') { e.stopPropagation(); done(true); } };
      wrap.onclick = (e) => { if (e.target.closest('[data-yes]')) done(true); else if (e.target.closest('[data-no]') || e.target === wrap) done(false); };
      document.addEventListener('keydown', onKey, true);
      if (document.pointerLockElement) document.exitPointerLock();
      document.body.appendChild(wrap); wrap.querySelector('[data-yes]').focus();
    });
  }
  // price calculator for one product (opened from its shelf label): what you pay, what you charge, what you make
  priceCalc(pid) {
    const p = PRODUCT_MAP[pid]; if (!p || document.querySelector('.pc-wrap')) return;
    const [lo, hi] = priceLimits(p);
    const cost = buyPrice(p, this.G.meta?.level || 1); // from a supplier this store can order from now
    const cur = () => this.G.world.prices[pid] ?? p.price;
    let typed = cur().toFixed(2), fresh = true; // the first key typed replaces the shown price, like a calculator
    const wrap = document.createElement('div'); wrap.className = 'ask-wrap pc-wrap';
    const keys = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', 'del'];
    wrap.innerHTML = `<div class="pc" role="dialog" aria-modal="true" aria-label="Price calculator">
      <div class="pc-head">${productImg(pid, 40)}<div><b>${esc(p.name)}</b><small>${esc(CATEGORIES[p.cat]?.name || '')}</small></div><button class="pc-x" data-close aria-label="Close">${svg('close', 16)}</button></div>
      <div class="pc-screen"><small>Selling price</small><div class="pc-val"></div></div>
      <div class="pc-body">
        <div class="pc-pad">${keys.map(k => `<button data-k="${k}">${k === 'del' ? '⌫' : k}</button>`).join('')}
          <button data-step="-0.10">−0.10</button><button data-k="clear">C</button><button data-step="0.10">+0.10</button></div>
        <div class="pc-info">
          <div class="kv"><span>You buy for</span><b>${fmtMoney(cost)}</b></div>
          <div class="kv"><span>You sell for</span><b class="pc-sell"></b></div>
          <div class="kv pc-profit-row"><span>Profit per item</span><b class="pc-profit"></b></div>
          <div class="kv"><span>Margin</span><b class="pc-margin"></b></div>
          <div class="pc-verdict"></div>
          <div class="note">Allowed ${fmtMoney(lo)} – ${fmtMoney(hi)} · usual price ${fmtMoney(p.price)}${this.G.world.saleActive ? '<br>Sale running: shoppers pay 15% less' : ''}</div>
          <button class="btn small" data-usual>Use usual price</button>
          <button class="btn small pc-promo" data-promo></button>
          <button class="btn small" data-inspect title="Turn the package to read the front and the back (I)">Inspect the package</button>
        </div>
      </div>
      <div class="row"><button class="btn" data-close>Cancel</button><button class="btn primary" data-set>Set price</button></div>
    </div>`;
    const val = () => { const v = parseFloat(typed); return isNaN(v) ? 0 : v; };
    const show = () => {
      const promos = this.G.world.promos || [], onPromo = promos.includes(pid);
      const v = val(), sell = v * (this.G.world.saleActive ? 0.85 : 1) * (onPromo ? 1 - PROMO_OFF : 1), profit = sell - cost, ratio = sell / p.price;
      const pb = wrap.querySelector('[data-promo]');
      pb.textContent = onPromo ? 'End promotion' : `Put on promotion (−${Math.round(PROMO_OFF * 100)}%)  ·  ${promos.length}/${PROMO_MAX} running`;
      pb.classList.toggle('on', onPromo);
      wrap.querySelector('.pc-val').textContent = '$' + (typed || '0');
      wrap.querySelector('.pc-sell').textContent = fmtMoney(sell);
      const pe = wrap.querySelector('.pc-profit'); pe.textContent = fmtMoney(profit); pe.className = 'pc-profit ' + (profit > 0 ? 'pos' : 'neg');
      wrap.querySelector('.pc-margin').textContent = sell > 0 ? Math.round(profit / sell * 100) + '%' : '—';
      const out = v < lo || v > hi;
      const verdict = priceVerdict(ratio, profit); // the same rule the shoppers use (shared/data.js)
      const [cls, text] = out ? ['bad', `Not allowed: choose between ${fmtMoney(lo)} and ${fmtMoney(hi)}`] : [verdict.cls, verdict.text];
      const vd = wrap.querySelector('.pc-verdict'); vd.textContent = text; vd.className = 'pc-verdict ' + cls;
      wrap.querySelector('[data-set]').disabled = out;
    };
    const press = (k) => {
      if (k === 'del') { typed = fresh ? '' : typed.slice(0, -1); fresh = false; }
      else if (k === 'clear') { typed = ''; fresh = false; }
      else {
        if (fresh) { typed = ''; fresh = false; }
        if (k === '.' && typed.includes('.')) return;
        if (typed.includes('.') && typed.split('.')[1].length >= 2) return;
        if (typed.replace('.', '').length >= 6) return;
        typed = (typed === '0' && k !== '.' ? '' : typed) + k;
        if (typed === '.') typed = '0.';
      }
      play('click'); show();
    };
    const step = (d) => { typed = Math.max(0, Math.round((val() + d) * 100) / 100).toFixed(2); fresh = true; play('click'); show(); };
    const done = (setIt) => {
      if (setIt) {
        const v = Math.round(val() * 100) / 100;
        if (v < lo || v > hi) { this.error(`Price must be between ${fmtMoney(lo)} and ${fmtMoney(hi)}`); return; }
        this.G.world.prices[pid] = v; this.net.act('setPrice', { pid, price: v }); this.markDirty();
        this.system(`${p.name} now sells for ${fmtMoney(v)}.`);
      }
      wrap.remove(); document.removeEventListener('keydown', onKey, true);
    };
    const onKey = (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); done(false); }
      else if (e.key === 'Enter') { e.preventDefault(); done(true); }
      else if (/^[0-9]$/.test(e.key) || e.key === '.' || e.key === ',') press(e.key === ',' ? '.' : e.key);
      else if (e.key === 'Backspace') press('del');
      else if (e.key === 'ArrowUp' || e.key === '+') step(0.1);
      else if (e.key === 'ArrowDown' || e.key === '-') step(-0.1);
    };
    wrap.onclick = (e) => {
      const b = e.target.closest('button');
      if (e.target === wrap || (b && b.hasAttribute('data-close'))) return done(false);
      if (!b) return;
      if (b.dataset.k) press(b.dataset.k);
      else if (b.dataset.step) step(+b.dataset.step);
      else if (b.hasAttribute('data-usual')) { typed = p.price.toFixed(2); fresh = true; show(); }
      else if (b.hasAttribute('data-inspect')) { done(false); this.onInspect?.(pid, 'From the shelf'); }
      else if (b.hasAttribute('data-promo')) {
        // a promotion: yellow sign on the shelf, 20% off, and many more shoppers pick the product
        const promos = this.G.world.promos || (this.G.world.promos = []), on = promos.includes(pid);
        if (!on && promos.length >= PROMO_MAX) { this.error(`Only ${PROMO_MAX} promotions can run at once. End one first.`); return; }
        if (on) this.G.world.promos = promos.filter(x => x !== pid); else promos.push(pid);
        this.net.act('promo', { pid, on: !on }); play('click'); show();
      }
      else if (b.hasAttribute('data-set')) done(true);
    };
    document.addEventListener('keydown', onKey, true);
    if (document.pointerLockElement) document.exitPointerLock();
    document.body.appendChild(wrap); show();
  }
  // taking the payment at a staffed register: count change from the cash drawer, or type the total on the card terminal
  // With `till` (till3d.js) the drawer and the terminal are the 3D ones on the counter, and this is only a strip
  // at the bottom with the totals; both share the same change count.
  payment(k, till = null) {
    if (this.payEl) return;
    this.payFor = k.cid;
    const dock = !!till;
    const wrap = document.createElement('div'); wrap.className = dock ? 'pay-wrap pay-dock' : 'ask-wrap pay-wrap';
    const due = k.due, cash = k.payBy === 'cash';
    const screen = `<div class="pos-screen"><div><span>TOTAL</span><b>${fmtMoney(due)}</b></div>${cash ? `<div><span>CASH GIVEN</span><b>${fmtMoney(k.tendered)}</b></div><div class="hl"><span>CHANGE DUE</span><b>${fmtMoney(k.tendered - due)}</b></div>` : '<div><span>PAYMENT</span><b>CARD</b></div>'}</div>`;
    const DEN = [[50, 'bill'], [20, 'bill'], [10, 'bill'], [5, 'bill'], [1, 'bill'], [0.25, 'coin'], [0.1, 'coin'], [0.05, 'coin'], [0.01, 'coin']];
    const label = (v) => v >= 1 ? '$' + v : Math.round(v * 100) + '¢';
    wrap.innerHTML = cash
      ? `<div class="pay" role="dialog" aria-modal="true" aria-label="Cash payment">
          <div class="pay-head"><b>Cash payment</b>${dock ? `<small class="pay-how">${window.ST_TOUCH ? 'Tap' : 'Click'} notes and coins in the open drawer</small><button class="btn mini" data-simple>Simple window</button>` : ''}<button class="pc-x" data-close aria-label="Close">${svg('close', 16)}</button></div>
          ${screen}
          <div class="customer-cash">The customer hands you ${cashNotes(k.tendered)}</div>
          <div class="tray"><div class="tray-items"></div><div class="tray-sum"><small>Your change</small><b class="pay-sum">$0.00</b></div></div>
          <div class="drawer">${DEN.map(([v, kind]) => `<button class="den ${kind}" data-v="${v}">${label(v)}</button>`).join('')}</div>
          <div class="pay-msg"></div>
          <div class="row"><button class="btn" data-clear>Clear</button><button class="btn primary" data-give>Give change</button></div>
        </div>`
      : `<div class="pay" role="dialog" aria-modal="true" aria-label="Card payment">
          <div class="pay-head"><b>Card payment</b>${dock ? `<small class="pay-how">${window.ST_TOUCH ? 'Tap the total on the card terminal, then OK' : 'Type the total on the card terminal, then OK (or use the number keys and Enter)'}</small><button class="btn mini" data-simple>Simple window</button>` : ''}<button class="pc-x" data-close aria-label="Close">${svg('close', 16)}</button></div>
          ${screen}
          <div class="terminal">
            <div class="term-screen"><small>The customer's card is in. Enter the amount</small><b class="term-amt">$0.00</b></div>
            <div class="term-keys">${['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(d => `<button data-d="${d}">${d}</button>`).join('')}
              <button class="red" data-cancel>Cancel</button><button data-d="0">0</button><button class="yellow" data-back>Clear</button>
              <button class="green ok" data-ok>OK</button></div>
          </div>
          <div class="pay-msg"></div>
        </div>`;
    let change = [], digits = '';
    const sum = () => Math.round(change.reduce((a, v) => a + v, 0) * 100) / 100;
    const show = () => {
      if (cash) {
        const counts = new Map(); for (const v of change) counts.set(v, (counts.get(v) || 0) + 1);
        wrap.querySelector('.tray-items').innerHTML = change.length ? [...counts].sort((a, b) => b[0] - a[0]).map(([v, n]) => `<button class="den small ${v >= 1 ? 'bill' : 'coin'}" data-take="${v}" title="Take one back">${label(v)}${n > 1 ? ` <i>×${n}</i>` : ''}</button>`).join('') : `<span class="tray-empty">${window.ST_TOUCH ? 'Tap' : 'Click'} notes and coins in the drawer</span>`;
        wrap.querySelector('.pay-sum').textContent = fmtMoney(sum());
      } else wrap.querySelector('.term-amt').textContent = fmtMoney((+digits || 0) / 100);
      till?.sync(change, digits);
    };
    const msg = (t) => { const m = wrap.querySelector('.pay-msg'); m.textContent = t; m.classList.toggle('on', !!t); };
    this.payMsg = msg;
    const give = () => {
      if (cash) this.net.act('payCash', { change: sum() });
      else this.net.act('payCard', { amount: (+digits || 0) / 100 });
      msg('');
    };
    this.payState = {
      add: (v) => { change.push(v); play('coin'); show(); },
      take: (v) => { const i = change.lastIndexOf(v); if (i >= 0) change.splice(i, 1); play('click'); show(); },
      clear: () => { change = []; show(); },
      digit: (d) => { if (digits.length < 7) digits = (digits + d).replace(/^0+/, ''); play('beep'); show(); },
      back: () => { digits = digits.slice(0, -1); play('click'); show(); },
      give, cancel: () => this.closePayment('cancel key'),
    };
    wrap.onclick = (e) => {
      const b = e.target.closest('button');
      if ((e.target === wrap && !dock) || (b && (b.hasAttribute('data-close') || b.hasAttribute('data-cancel')))) return this.closePayment(e.target === wrap ? 'clicked outside' : 'close button');
      if (!b) return;
      if (b.hasAttribute('data-simple')) { this.closePayment('simple window'); return this.payment(k); }
      if (b.dataset.v) { change.push(+b.dataset.v); play('coin'); }
      else if (b.dataset.take) { const i = change.lastIndexOf(+b.dataset.take); if (i >= 0) change.splice(i, 1); }
      else if (b.hasAttribute('data-clear')) change = [];
      else if (b.hasAttribute('data-give') || b.hasAttribute('data-ok')) return give();
      else if (b.dataset.d) { if (digits.length < 7) digits = (digits + b.dataset.d).replace(/^0+/, ''); play('click'); }
      else if (b.hasAttribute('data-back')) digits = digits.slice(0, -1);
      show();
    };
    this.payKey = (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); this.closePayment('escape'); return; }
      if (e.key === 'Enter') { e.preventDefault(); give(); return; }
      if (!cash && /^[0-9]$/.test(e.key)) { if (digits.length < 7) digits = (digits + e.key).replace(/^0+/, ''); play('click'); }
      else if (e.key === 'Backspace') { if (cash) change.pop(); else digits = digits.slice(0, -1); }
      show();
    };
    document.addEventListener('keydown', this.payKey, true);
    if (document.pointerLockElement) document.exitPointerLock();
    document.body.appendChild(wrap); this.payEl = wrap; show();
  }
  closePayment(why = 'closed') {
    if (!this.payEl) return;
    this.lastPayClose = { why, cid: this.payFor, at: Date.now() };
    this.payEl.remove(); this.payEl = null; this.payFor = null; this.payMsg = null; this.payState = null;
    document.removeEventListener('keydown', this.payKey, true);
    this.onPayClose?.(why);
  }
  error(text) {
    if (this.payMsg) this.payMsg(noEmoji(text));
    const el = document.createElement('div'); el.className = 'e'; el.textContent = noEmoji(text);
    const box = $('toast-err'); box.prepend(el); while (box.children.length > 2) box.lastChild.remove();
    setTimeout(() => el.remove(), 2200); play('error');
  }
  showReport(r) {
    const el = $('report'); el.classList.remove('hidden');
    const row = (k, v, cls = '') => `<div class="kv"><span>${k}</span><b class="${cls}">${v}</b></div>`;
    const top = r.top.map(([pid, n]) => `${esc(PRODUCT_MAP[pid]?.name)} ×${n}`).join('<br>') || '<i>No sales</i>';
    const dem = r.demand.map(([pid, n]) => `${esc(PRODUCT_MAP[pid]?.name)} (${n})`).join('<br>') || '<i>Nothing</i>';
    $('r-body').innerHTML = `<h2>Day ${r.day} Report</h2>
      <div class="report-hero"><div><small>Profit</small><div class="big-num" style="color:${r.profit >= 0 ? '#46b97a' : '#e0574d'}">${fmtMoney(r.profit)}</div></div>
        <div><small>Customers served</small><div class="big-num">${r.served}</div></div><div><small>Satisfaction</small><div class="big-num">${r.avgSat}%</div></div>
        <div><small>Reputation</small><div class="big-num stars" style="font-size:22px">${stars(r.rep)}</div></div></div>
      <div class="report-grid"><div><div class="section-title">Income</div>${row('Sales', fmtMoney(r.revenue), 'pos')}${row('Tips', fmtMoney(r.tips), 'pos')}${row('Bonuses', fmtMoney(r.bonus), 'pos')}
        <div class="section-title">Spent today</div>${row('Stock orders', fmtMoney(r.cogs), 'neg')}${row('Salaries (paid automatically)', fmtMoney(r.salaries), 'neg')}${row('Bills paid', fmtMoney(r.rent + r.power + r.maint), 'neg')}${row('Furniture, licenses & other', fmtMoney(r.other), 'neg')}
        ${this.G.meta.mode === 'easy' ? row('Weekly bills waived', '$0') : r.bill ? row(`<b>New bill to pay (rent, power, upkeep${r.billDays > 1 ? `, ${r.billDays} days` : ''})</b>`, fmtMoney(r.bill), 'neg') : row(`<b>No bill today</b><br><small>so far this week (the bill comes in ${r.nextBillIn || 1} day${(r.nextBillIn || 1) > 1 ? 's' : ''})</small>`, fmtMoney(r.unbilled || 0))}${row('<b>Cash now</b>', fmtMoney(r.cash), r.cash >= 0 ? 'pos' : 'neg')}
        ${this.debtsHtml(r, row)}</div>
        <div>${r.rating ? `<div class="section-title">Day rating <span class="rate-stars">${'★'.repeat(r.rating.stars)}${'☆'.repeat(5 - r.rating.stars)}</span> <small>${r.rating.score}/100${r.streak > 1 ? ` · ${r.streak} good days in a row` : ''}</small></div>${r.rating.parts.map(p => row(p[0], `${p[1]}/${p[2]}`, p[1] >= p[2] * 0.7 ? 'pos' : p[1] < p[2] * 0.35 ? 'neg' : '')).join('')}` : ''}
        ${r.challenge ? `<div class="section-title">Goals</div>${row(esc(challengeText(r.challenge)), r.challenge.done ? '+' + fmtMoney(r.challenge.reward) : 'missed', r.challenge.done ? 'pos' : 'neg')}${(r.goals || []).map(g => row(esc(goalText(g)), g.done ? '+' + fmtMoney(g.reward) : 'missed', g.done ? 'pos' : 'neg')).join('')}` : ''}
        <div class="section-title">Customers</div>${row('Visitors', r.customers)}${row('Checked out', r.served)}${row('Left empty-handed', r.lost)}${row('Left angry', r.angry, r.angry ? 'neg' : '')}${row('Products wasted', r.waste, r.waste ? 'neg' : '')}
        <div class="section-title">Best sellers</div><div class="note" style="font-size:13px">${top}</div><div class="section-title">Customers asked for</div><div class="note" style="font-size:13px">${dem}</div></div></div>
      <div style="text-align:center;margin-top:16px"><button class="btn big primary" id="r-next">Start Day ${r.day + 1}</button><p class="note">${r.bill ? 'Pay the bill on the computer within 3 days.' : 'Rent, power and upkeep are billed once a week.'}</p></div>`;
    $('r-next').onclick = () => this.net.act('continue');
    const copy=document.createElement('button');
    copy.className='btn';copy.textContent='Copy a challenge';
    copy.onclick=async()=>{
      const message=`Supermarket · Day ${r.day} | ${r.served} customers | ${r.avgSat}% satisfaction | ${fmtMoney(r.profit)} profit. Can you beat my shift?`;
      try{await navigator.clipboard.writeText(message);copy.textContent='Challenge copied';}
      catch{const field=document.createElement('textarea');field.readOnly=true;field.value=message;copy.replaceWith(field);field.select()}
    };
    $('r-next').before(copy);
  }

  // the two side goals of the day, with live progress
  goalsHtml(M) {
    return (M.goals || []).map(g => `<div class="note" style="margin-top:6px">Side goal: ${esc(goalText(g))} · <b>${goalProgress(g)}</b> · reward ${fmtMoney(g.reward)}${g.done ? ' (done)' : ''}</div>`).join('');
  }
  // the night report's list of unpaid bills, with when each one becomes overdue and what happens then
  debtsHtml(r, row) {
    const list = r.debts || [];
    if (!list.length) return `<div class="section-title">Debts</div><div class="note debts-ok">No debts. All bills are paid.</div>`;
    const lines = list.map(d => {
      const state = d.evictIn <= 0 ? '<span class="neg">evicted when the next day starts!</span>'
        : d.due < r.day ? `<span class="neg">overdue, ${d.evictIn} day${d.evictIn > 1 ? 's' : ''} until eviction</span>`
        : d.due === r.day ? '<span class="neg">overdue from tomorrow (+5% rent fee)</span>' : `due by the end of day ${d.due}`;
      return row(`Day ${d.day} bill<br><small>${state}${d.late ? ` · includes ${fmtMoney(d.late)} late fee` : ''}</small>`, fmtMoney(d.total), 'neg');
    }).join('');
    return `<div class="section-title">Debts (unpaid bills)</div>${lines}${row('<b>Total owed</b>', fmtMoney(r.debtTotal), 'neg')}${r.cash < r.debtTotal ? `<div class="note neg">Cash is lower than what you owe. Sell more before the due date.</div>` : ''}`;
  }

  // ------------------------------------------------------------------------------------------ panels
  isComputerTab(name) { return !!COMPUTER_TABS[name]; }
  openPanel(name) {
    if (this.panel === name) { this.closePanel(); return; }
    this.panel = name; $('panel').classList.remove('hidden');
    $('panel').classList.toggle('computer', this.isComputerTab(name));
    document.querySelectorAll('#dock button').forEach(b => b.classList.toggle('sel', b.dataset.panel === name));
    this.lastHtml = ''; this.renderPanel(true); play('click');
    // keyboard users land in the window: on its selected tab (or the close button), so Tab moves through it
    ($('p-body').querySelector('.comp-tabs .sel') || $('p-close'))?.focus({ preventScroll: true });
  }
  openComputer() { this.openPanel(this.tab.computer || 'orders'); }
  closePanel() {
    if (this.panel === 'messages') this.markSeen();
    this.panel = null; $('panel').classList.add('hidden');
    if (document.activeElement?.closest?.('#panel')) document.getElementById('game')?.focus({ preventScroll: true }); // keys back to the game
    document.querySelectorAll('#dock button').forEach(b => b.classList.remove('sel'));
  }
  markDirty() { this.panelDirty = true; }
  maybeRender() {
    if (!this.panel || !this.panelDirty) return;
    const now = performance.now();
    if (now - this.lastRender < 1000 || now - (this.lastClick || 0) < 1500 || now - (this.lastPointer || 0) < 900) return;
    const ae = document.activeElement;
    if (ae && ae.closest && ae.closest('#p-body') && ae.tagName === 'INPUT') return;
    this.renderPanel();
  }
  renderPanel(scrollTop = false) {
    const body = $('p-body'); const sc = body.scrollTop;
    this.panelDirty = false; this.lastRender = performance.now();
    const fn = { orders: this.pOrders, licenses: this.pLicenses, furniture: this.pFurniture, prices: this.pPrices, staff: this.pStaff, upgrades: this.pUpgrades, style: this.pStyle,
      bills: this.pBills, messages: this.pMessages, inventory: this.pInventory, finance: this.pFinance, stats: this.pStats }[this.panel];
    if (!fn || !this.G.meta || !this.G.world) return;
    let [title, html] = fn.call(this);
    if (this.isComputerTab(this.panel)) {
      this.tab.computer = this.panel;
      const unread = this.unread(), unpaid = (this.G.meta.bills || []).filter(b => !b.paid).length;
      title = `StoreOS / ${title}`;
      html = `<div class="tabs comp-tabs">${Object.entries(COMPUTER_TABS).map(([k, v]) => `<button data-goto="${k}" class="${k === this.panel ? 'sel' : ''}">${v}${k === 'messages' && unread ? ` <span class="chip bad">${unread}</span>` : ''}${k === 'bills' && unpaid ? ` <span class="chip bad">${unpaid}</span>` : ''}</button>`).join('')}</div>` + html;
      if (this.panel === 'messages') this.markSeen();
    }
    if (html === this.lastHtml && !scrollTop) return;
    this.lastHtml = html;
    $('p-title').innerHTML = title;
    // the computer's tab bar is kept as is when only the page below it changed (buttons stay put under the cursor)
    const m = html.match(/^(<div class="tabs comp-tabs">[\s\S]*?<\/div>)([\s\S]*)$/);
    const tabsEl = body.querySelector(':scope > .comp-tabs'), contentEl = body.querySelector(':scope > .p-content');
    if (m && tabsEl && contentEl) {
      if (tabsEl.outerHTML !== m[1]) tabsEl.outerHTML = m[1];
      contentEl.innerHTML = m[2];
    } else if (m) body.innerHTML = `${m[1]}<div class="p-content">${m[2]}</div>`;
    else body.innerHTML = html;
    body.scrollTop = scrollTop ? 0 : sc;
    if (this.panel === 'finance') this.drawChart();
    this.onRendered?.(body, this.panel);
  }

  stockCounts() {
    const W = this.G.world, c = {};
    const add = (pid, k, n) => { (c[pid] ||= { shelf: 0, box: 0, rack: 0, exp: 0 })[k] += n; };
    for (const f of W.furniture) {
      if (f.slots) for (const s of f.slots) if (s.pid && s.qty) add(s.pid, s.expired ? 'exp' : 'shelf', s.qty);
      if (f.boxes) for (const b of f.boxes) add(b.pid, 'rack', b.qty);
    }
    for (const b of W.boxes) if (b.pid) add(b.pid, 'box', b.qty);
    return c;
  }

  pOrders() {
    const M = this.G.meta, lvl = M.level;
    let sid = this.tab.orders || 'pantry';
    let h = '<div class="tabs">';
    for (const s of SUPPLIERS) h += `<button data-tab="orders" data-v="${s.id}" class="${s.id === sid ? 'sel' : ''} ${lvl < s.level ? 'locked' : ''}">${svg('truck', 15)} ${esc(s.name)}${lvl < s.level ? ` ${s.level}` : ''}</button>`;
    h += '</div>';
    const sup = SUPPLIER_MAP[sid], cart = (this.cart[sid] ||= {}), counts = this.stockCounts();
    const shortage = (M.events || []).find(e => e.type === 'shortage');
    h += `<p class="note">${esc(sup.desc)} · Delivery fee <b>${fmtMoney(sup.fee)}</b> · ~<b>${Math.round(sup.time)}s</b> · Min <b>${sup.minOrder}</b> box${sup.minOrder > 1 ? 'es' : ''}${sup.discounts.length ? ' · Bulk: ' + sup.discounts.map(([n, p]) => `${n}+ −${p}%`).join(', ') : ''}</p>`;
    if (lvl < sup.level) h += `<p class="chip warn">Unlocks at store level ${sup.level}</p>`;
    h += `<table class="t"><tr><th>Product</th><th>Box</th><th>Box cost</th><th>Your price</th><th>In store</th><th>Shelf life</th><th>Boxes</th></tr>`;
    let boxes = 0, sub = 0;
    // what the store may sell comes first, the locked products after it
    const lic = (p) => M.licenses.includes(p.id) ? 0 : 1;
    for (const p of PRODUCTS.filter(p => sup.cats.includes(p.cat)).sort((a, b) => lic(a) - lic(b))) {
      const licensed = M.licenses.includes(p.id), short = shortage && shortage.pid === p.id;
      const boxCost = p.box * p.cost * sup.markup;
      const q = cart[p.id] || 0; boxes += q; sub += q * boxCost;
      const c = counts[p.id] || { shelf: 0, box: 0, rack: 0 };
      h += `<tr class="${licensed ? '' : 'locked'}"><td class="pcell">${productImg(p.id)}<b>${esc(p.name)}</b> <span class="chip">${CATEGORIES[p.cat].name}</span>${short ? ' <span class="chip bad">OUT</span>' : ''}${licensed ? '' : ` <span class="chip">${lvl < p.level ? 'Lv' + p.level : 'needs license'}</span>`}</td>
        <td>${p.box}×</td><td>${fmtMoney(boxCost)}</td><td>${fmtMoney(this.G.world.prices[p.id] ?? p.price)}</td><td>${c.shelf}${c.box + c.rack ? ` <span class="note">+${c.box + c.rack} boxed</span>` : ''}</td><td>${p.life}d</td>
        <td>${!licensed || short ? '' : `<span class="stepper"><button data-act="qty" data-pid="${p.id}" data-d="-1">−</button><b>${q}</b><button data-act="qty" data-pid="${p.id}" data-d="1">+</button><button data-act="qty" data-pid="${p.id}" data-d="5">⁺⁵</button></span>`}</td></tr>`;
    }
    h += '</table>';
    const disc = discountFor(sup, boxes), total = boxes ? sub * (1 - disc / 100) + sup.fee : 0, okMin = boxes >= sup.minOrder;
    h += `<div class="order-foot"><div class="sum">${boxes} box${boxes !== 1 ? 'es' : ''} · Subtotal ${fmtMoney(sub)}${disc ? ` · <span class="chip good">−${disc}%</span>` : ''} · Delivery ${fmtMoney(boxes ? sup.fee : 0)}<br>Total: <b>${fmtMoney(total)}</b> ${total > M.cash ? '<span class="chip bad">Not enough cash</span>' : ''}</div>
      <div><button class="btn small" data-act="clearcart">Clear</button> <button class="btn primary" data-act="order" ${!boxes || !okMin || total > M.cash || lvl < sup.level ? 'disabled' : ''}>Order</button></div></div>`;
    h += this.ordersOnTheWay();
    return ['Order stock', h];
  }
  ordersOnTheWay() {
    const M = this.G.meta; if (!M.orders.length) return '';
    let h = `<div class="section-title">On the way</div>`;
    for (const o of M.orders) {
      const eta = Math.max(5, Math.ceil(o.remaining / (this.G.meta.speed || 1) / 5) * 5);
      const name = o.supplier === 'fixtures' ? FURNITURE_SUPPLIER.name : SUPPLIER_MAP[o.supplier].name;
      const what = o.furniture && o.furniture.length ? o.furniture.map(f => `${f.n}× ${FURNITURE[f.type].name}`).join(', ') : o.items.map(i => `${i.boxes}× ${PRODUCT_MAP[i.pid].name}`).join(', ');
      h += `<div class="kv"><span>${esc(name)}: ${esc(what)}</span><b>~${eta}s</b></div>`;
    }
    return h;
  }

  pLicenses() {
    const M = this.G.meta;
    let h = `<p class="note">Before you can order a product you need to unlock it (one-time license, $50–$200). New products become available as your store levels up.</p><table class="t"><tr><th>Product</th><th>Section</th><th>Sells for</th><th>Level</th><th></th></tr>`;
    for (const p of PRODUCTS) {
      const owned = M.licenses.includes(p.id), lock = M.level < p.level, cost = licenseCost(p);
      h += `<tr class="${lock ? 'locked' : ''}"><td class="pcell">${productImg(p.id)}<b>${esc(p.name)}</b></td><td>${CATEGORIES[p.cat].name}</td><td>${fmtMoney(p.price)}</td><td>${p.level}</td>
        <td>${owned ? '<span class="chip good">Unlocked</span>' : lock ? `<span class="chip">Level ${p.level}</span>` : `<button class="btn small primary" data-act="license" data-pid="${p.id}" ${M.cash < cost ? 'disabled' : ''}>Unlock ${fmtMoney(cost)}</button>`}</td></tr>`;
    }
    return ['Products & licenses', h + '</table>'];
  }

  pFurniture() {
    const M = this.G.meta;
    let h = `<p class="note">Everything is delivered by ${esc(FURNITURE_SUPPLIER.name)} in a box to the loading area (delivery ${fmtMoney(FURNITURE_SUPPLIER.fee)}, ~${FURNITURE_SUPPLIER.time}s). Carry the box inside and ${window.ST_TOUCH ? 'tap the green button' : 'press E'} to place it wherever you like.</p>`;
    for (const [title, types] of BUY_GROUPS) {
      h += `<div class="section-title">${title}</div><div class="cards">`;
      for (const type of types) {
        const d = FURNITURE[type], lock = M.level < d.level;
        h += `<div class="card ${lock ? 'locked' : ''}"><div class="row"><span class="ci">${svg(furnitureIcon(type), 26)}</span><span class="price">${fmtMoney(d.cost)}</span></div><h4>${esc(d.name)}</h4><p>${esc(d.desc)}${d.slots ? `<br>${d.slots} product sections` : ''}${d.power ? ` · $${d.power}/day` : ''}${d.appeal > 0 ? ` · +${d.appeal}` : ''}</p>
          <button class="btn small primary" data-act="buyf" data-type="${type}" ${lock || M.cash < d.cost + FURNITURE_SUPPLIER.fee ? 'disabled' : ''}>${lock ? `Level ${d.level}` : 'Buy'}</button></div>`;
      }
      h += '</div>';
    }
    return ['Furniture & decor', h + this.ordersOnTheWay()];
  }

  pPrices() {
    const W = this.G.world, M = this.G.meta;
    const list = PRODUCTS.filter(p => M.licenses.includes(p.id));
    let h = `<div style="display:flex;gap:6px;margin-bottom:8px;flex-wrap:wrap"><span class="note" style="align-self:center">All products:</span><button class="btn small" data-act="priceall" data-v="0.9">−10%</button><button class="btn small" data-act="priceall" data-v="1">Suggested</button><button class="btn small" data-act="priceall" data-v="1.1">+10%</button><button class="btn small" data-act="priceall" data-v="1.25">+25%</button></div>`;
    h += `<table class="t"><tr><th>Product</th><th>Cost</th><th>Suggested</th><th>Allowed</th><th>Your price</th><th>Profit</th><th>Customers think</th></tr>`;
    for (const p of list) {
      const price = W.prices[p.id] ?? p.price, [lo, hi] = priceLimits(p), ratio = price / p.price;
      const cost = buyPrice(p, M.level);
      const vv = priceVerdict(ratio, price - buyPrice(p, M.level)), react = [vv.label + (vv.label === 'Pricey' || vv.label === 'Expensive' || vv.label === 'Rip-off' ? ` · ${Math.round(buyShare(ratio) * 100)}% buy` : ''), vv.cls];
      h += `<tr><td class="pcell">${productImg(p.id)}<b>${esc(p.name)}</b></td><td>${fmtMoney(cost)}</td><td>${fmtMoney(p.price)}</td><td class="note">${fmtMoney(lo)} – ${fmtMoney(hi)}</td>
        <td><span class="stepper"><button data-act="price" data-pid="${p.id}" data-d="-0.1" aria-label="Lower the price of ${esc(p.name)}">−</button><input data-price="${p.id}" aria-label="Price of ${esc(p.name)}" value="${price.toFixed(2)}" /><button data-act="price" data-pid="${p.id}" data-d="0.1" aria-label="Raise the price of ${esc(p.name)}">+</button></span></td>
        <td><b class="${price - cost > 0 ? 'pos' : 'neg'}">${fmtMoney(price - cost)}</b></td><td><span class="chip ${react[1]}">${react[0]}</span></td></tr>`;
    }
    return ['Prices', h + '</table><p class="note">Prices must stay between just above cost and twice the suggested price.</p>'];
  }

  pStaff() {
    const M = this.G.meta;
    const payroll = M.staff.reduce((a, s) => a + Math.round(s.salary * SHIFTS[s.shift].pay), 0), max = 4 + M.expansion * 3;
    let h = `<div class="section-title">Your team (${M.staff.length}/${max}) · Payroll ${fmtMoney(payroll)}/day</div><div class="cards">`;
    for (const s of M.staff) {
      const r = ROLES[s.role], hc = s.happiness > 60 ? '#46b97a' : s.happiness > 30 ? '#e3a33b' : '#e0574d';
      h += `<div class="card"><div class="row"><span class="ci">${svg(ROLE_ICON[s.role] || 'users', 26)}</span><span class="chip ${s.absent ? 'bad' : s.present ? 'good' : ''}">${s.absent ? 'Sick' : s.present ? 'Working' : 'Off duty'}</span></div>
        <h4>${esc(s.name)}</h4><p>${r.name} · <span class="stars">${skillStars(s.skill)}</span><br>Speed ${s.speed.toFixed(2)} · ${fmtMoney(s.salary)}/day</p>
        <div title="Happiness ${s.happiness}%"><div class="bar" style="display:inline-block;width:70%;vertical-align:middle"><div style="width:${s.happiness}%;background:${hc}"></div></div></div>
        <select data-shift="${s.id}">${Object.entries(SHIFTS).map(([k, v]) => `<option value="${k}" ${s.shift === k ? 'selected' : ''}>${v.name} ${v.start}:00–${v.end}:00 (${Math.round(v.pay * 100)}% pay)</option>`).join('')}</select>
        <div class="row"><button class="btn small good" data-act="raise" data-id="${s.id}">Raise</button><button class="btn small bad" data-act="fire" data-id="${s.id}">Fire</button></div></div>`;
    }
    const unlocks = Object.values(ROLES).sort((a, b) => a.level - b.level).map(r => `${r.name} level ${r.level}`).join(' · ');
    h += `</div><div class="section-title">Job applicants</div>${M.day < HIRE_FROM_DAY ? `<p class="chip warn">You can hire staff from day ${HIRE_FROM_DAY} (${HIRE_FROM_DAY - M.day} day${HIRE_FROM_DAY - M.day > 1 ? 's' : ''} to go).</p>` : ''}<p class="note">Staff become available as the store grows: ${unlocks}. Hiring costs a one-time recruitment fee of one day's wage.</p><div class="cards">`;
    for (const c of M.candidates) {
      const r = ROLES[c.role], early = M.day < HIRE_FROM_DAY, lock = early || M.level < r.level, fee = Math.round(c.salary * HIRE_FEE_DAYS);
      h += `<div class="card ${lock ? 'locked' : ''}"><div class="row"><span class="ci">${svg(ROLE_ICON[c.role] || 'users', 26)}</span><span class="price">${fmtMoney(c.salary)}<span class="note">/day</span></span></div>
        <h4>${esc(c.name)}</h4><p>${r.name}. ${esc(r.desc)}<br><span class="stars">${skillStars(c.skill)}</span> · Speed ${c.speed.toFixed(2)}</p>
        <button class="btn small primary" data-act="hire" data-id="${c.id}" ${lock || M.staff.length >= max || M.cash < fee ? 'disabled' : ''}>${early ? `From day ${HIRE_FROM_DAY}` : lock ? `Unlocks at level ${r.level}` : `Hire · ${fmtMoney(fee)} fee`}</button></div>`;
    }
    return ['Staff', h + '</div>'];
  }

  chainPanel(M) {
    const { list, current, cost } = M.chain;
    const can = this.G.host && M.phase === 'prep';
    const places = ['Old Town','North Park','Harbour','Central','West End','Marina'];
    const managers = ['Maya','Leo','Noa','Amir','Ella','Ari'];
    const flow = [0,12,8,16,10,14];
    const selected = this.district ?? list.find(b => b.id === current).district;
    const shop = list.find(b => b.district === selected);
    const visit = ['prep','open'].includes(M.phase) && shop?.phase === M.phase;
    const canManage = M.phase === 'prep' && (this.G.host || current === shop?.id);
    const crew = list.flatMap(b => (b.team || []).map(p => `<button data-act="district" data-id="${b.district}" class="crewMember ${p.id === this.G.me ? 'self' : ''}">
      <span>${esc(p.name)}${p.id === this.G.me ? ' · You' : ''}</span><strong>#${b.id} · ${places[b.district]}</strong></button>`)).join('');
    const activity = (shop?.log || []).map(e => {
      const action = e.pid ? 'Ordered ' + e.boxes + ' × ' + esc(PRODUCT_MAP[e.pid]?.name || e.pid)
        : 'Hired ' + esc(e.name) + ' · ' + esc(ROLES[e.role]?.name || e.role) + ' · ' + fmtMoney(e.wage) + '/day';
      return `<div class="managerEvent"><span>Day ${e.day} · ${fmtTime(e.minute)}</span><b>${action}</b><span>−${fmtMoney(e.cost)}</span></div>`;
    }).join('');
    const pins = places.map((name,i) => {
      const b = list.find(b => b.district === i);
      return `<button data-act="district" data-id="${i}" class="cityPin ${b ? 'owned' : ''} ${selected === i ? 'selected' : ''}" aria-pressed="${selected === i}">
        <b>${b ? '#' + b.id : '+'} · ${name}</b><small>${b ? b.phase.toUpperCase() + (b.team?.length ? ' · ' + b.team.length + ' here' : '') : '+' + flow[i] + '% traffic'}</small></button>`;
    }).join('');
    const detail = shop ? `
      <div class="cityFact">Day ${shop.day} · Level ${shop.level} · ${shop.floors}F</div>
      <strong>${shop.manager ? managers[selected] + ' · Manager' : 'No manager'}</strong>
      <p>Orders low stock, hires staff, covers checkout, cleans and restocks. $40/day.</p>
      <button class="btn small" data-act="manager" data-id="${shop.id}" data-hire="${!shop.manager}" ${!canManage || (!shop.manager && M.cash < 100) ? 'disabled' : ''}>${shop.manager ? 'Dismiss manager' : 'Hire ' + managers[selected] + ' · $100'}</button>
      ${shop.id === current ? '' : `<button class="btn small primary" data-act="branch" data-id="${shop.id}" ${visit ? '' : 'disabled'}>Travel solo</button>`}
      ` : `<div class="cityFact">+${flow[selected]}% customer traffic</div>
      <p>New store with a checkout and a computer. Add shelves and stock before opening.</p>
      ${cost ? `<button class="btn primary" data-act="branch" data-id="new" data-district="${selected}" ${!can || M.cash < cost ? 'disabled' : ''}>Open #${list.length + 1} · ${fmtMoney(cost)}</button>` : 'All five branches open'}`;
    return `<section class="city">
      <div class="cityTitle"><b>City map</b><span>${list.length} / 5 branches · Shared cash ${fmtMoney(M.cash)}</span></div>
      <div class="crewBar"><div><b>Team locations</b><small>Travel independently</small></div>${crew}</div>
      <div class="cityLayout"><div class="cityMap">
        <svg viewBox="0 0 510 230" preserveAspectRatio="none" aria-hidden="true">
          <defs><pattern id="blocks" width="52" height="39" patternUnits="userSpaceOnUse"><rect width="52" height="39" fill="#b6cabe"/><rect x="2" y="2" width="48" height="35" rx="4" fill="#dfe5d9"/><path d="M6 7h20v11H6zM30 7h15v24H30zM6 22h20v9H6z" fill="#c0cfc6"/></pattern></defs>
          <rect width="510" height="230" fill="url(#blocks)"/>
          <path fill="#85bd89" d="M184 0h144v73l-71 19-73-33zM0 147l73-10 58 93H0z"/>
          <path d="M425 -20Q340 58 395 103T342 255" fill="none" stroke="#6bb8d1" stroke-width="44"/>
          <path d="M0 112H510M164 0v230M332 0v230M0 14L510 212" stroke="#e7bd7e" stroke-width="12"/>
          <path d="M0 112H510M164 0v230M332 0v230M0 14L510 212" stroke="#fff7e5" stroke-width="7"/>
        </svg>${pins}</div>
        <div class="cityInfo"><h3>${places[selected]}</h3>${detail}</div></div>
      ${shop ? `<div class="cityTitle"><b>Manager log · ${places[selected]}</b><span>${shop.staffCount} staff · ${shop.deliveries} deliveries pending</span></div>
      ${activity || '<p>No manager activity yet.</p>'}
      <p>Managers check stock every 10 game minutes. From day 6 they can hire one eligible worker per day. They reserve $200 plus payroll and bills across the chain.</p>` : ''}
      <div class="cityTitle"><b>Branch activity</b><span>${can ? 'Select a district to manage it' : M.phase === 'open' ? 'Live sales · Select an open branch to visit' : 'Select a branch to travel'}</span></div>
      <div class="cityRow labels"><span>Branch</span><span>Manager</span><span>Stock</span><span>Served</span><span>Sales</span><span>Bills</span></div>
      ${list.map(b => `<button class="cityRow" data-act="district" data-id="${b.district}"><b>${b.id === current ? '● ' : ''}${places[b.district]}</b><span>${b.manager ? managers[b.district] : '—'}</span><span>${b.units}</span><span>${b.served}</span><span>${fmtMoney(b.revenue)}</span><span>${fmtMoney(b.due)}</span></button>`).join('')}
      <p>Travel moves only you. Put down items, return your cart and leave the checkout first. The clock and cash are shared.</p>
    </section>`;
  }

  pUpgrades() {
    const M = this.G.meta;
    const cur = EXPANSIONS[M.expansion], next = EXPANSIONS[M.expansion + 1];
    let h = `<div class="section-title">Store size</div><div class="sel-card">Now: ${cur.w}×${cur.d}${M.floors > 1 ? ' on 2 floors' : ''} · rent ${fmtMoney(M.mode === 'easy' ? 0 : cur.rent)}/day`;
    if (M.chain) h = this.chainPanel(M) + h;
    if (M.rival) {
      const { scores, rival, traffic } = M.rival;
      h = `<div class="section-title">You vs FreshCo · ${traffic}% customer traffic</div>
        <div class="sel-card">Each win adds 17 percentage points to traffic and lets more shoppers in at once.
        <table><thead><tr><th>Metric</th><th>You</th><th>FreshCo</th></tr></thead><tbody>
        ${['Price vs suggested ↓','Service ↑','Cleanliness ↑','Stock ↑'].map((name,i) =>
          `<tr><td>${name}</td><td>${!i && !scores[i] ? '—' : scores[i] + '%'}</td><td>${rival[i]}%</td></tr>`).join('')}
        </tbody></table>Stock more varieties and units, clean spills and keep shoppers satisfied.</div>` + h;
    }
    if (next) {
      const lock = M.level < next.level;
      h += `<br><b>Next: ${next.floors ? 'A second floor with stairs' : `${next.w}×${next.d}`}</b> · rent becomes ${fmtMoney(M.mode === 'easy' ? 0 : next.rent)}/day<div class="btns"><button class="btn primary" data-act="expand" ${lock || M.cash < next.cost ? 'disabled' : ''}>${lock ? `Level ${next.level}` : `Expand for ${fmtMoney(next.cost)}`}</button></div><div class="note">Only while the store is closed.</div>`;
    } else h += '<br>Maximum size reached!';
    h += '</div><div class="section-title">Team upgrades</div><div class="cards">';
    for (const u of TEAM_UPGRADES) {
      const owned = M.upgrades[u.id], noFloor = u.floors && (M.floors || 1) < u.floors, lock = M.level < u.level, needs = u.requires && !M.upgrades[u.requires];
      h += `<div class="card ${owned ? 'owned' : ''} ${lock ? 'locked' : ''}"><span class="ci">${svg('wrench', 26)}</span><h4>${esc(u.name)}</h4><p>${esc(u.desc)}</p>
        <div class="row"><span class="price">${owned ? 'Owned' : fmtMoney(u.cost)}</span>${owned ? '' : `<button class="btn small primary" data-act="upgrade" data-id="${u.id}" ${lock || noFloor || needs || M.cash < u.cost ? 'disabled' : ''}>${lock ? `Lv${u.level}` : noFloor ? 'Needs 2nd floor' : needs ? 'Needs ' + TEAM_UPGRADES.find(x => x.id === u.requires).name : 'Buy'}</button>`}</div></div>`;
    }
    return ['Upgrades & expansion', h + '</div>'];
  }

  // store look: brand colour (sign and aprons), floor and lighting mood. Pay once, switch back for free.
  pStyle() {
    const M = this.G.meta, W = this.G.world, owned = { floor: [FLOORS[0].id], ...(M.styles || { brand: ['berry'], light: ['standard'] }) };
    const card = (kind, o, current, swatch) => {
      const has = (owned[kind] || []).includes(o.id), lock = M.level < o.level, use = current === o.id;
      return `<div class="card ${use ? 'owned' : ''} ${lock ? 'locked' : ''}"><span class="swatch" style="background:${swatch}"></span><h4>${esc(o.name)}</h4>${o.appeal ? `<p>+${o.appeal} store appeal</p>` : ''}
        <div class="row"><span class="price">${use ? 'In use' : has ? 'Owned' : o.cost ? fmtMoney(o.cost) : 'Free'}</span>${use ? '' : `<button class="btn small primary" data-act="style" data-kind="${kind}" data-id="${o.id}" ${lock || (!has && M.cash < o.cost) ? 'disabled' : ''}>${lock ? `Lv${o.level}` : has ? 'Use' : 'Buy'}</button>`}</div></div>`;
    };
    let h = `<div class="section-title">Brand colour <small>storefront sign and staff aprons</small></div><div class="cards">${BRANDS.map(o => card('brand', o, W.brand || 'berry', o.sign)).join('')}</div>`;
    h += `<div class="section-title">Floor <small>both storeys</small></div><div class="cards">${FLOORS.map(o => card('floor', o, FLOORS.some(f => f.id === W.floor) ? W.floor : FLOORS[0].id, `linear-gradient(135deg,${o.a} 0 50%,${o.b} 50% 100%)`)).join('')}</div>`;
    h += `<div class="section-title">Lighting mood</div><div class="cards">${LIGHTS.map(o => card('light', o, W.lighting || 'standard', o.color === 'rainbow' ? 'linear-gradient(90deg,#f43f5e,#f59e0b,#22c55e,#3b82f6,#a855f7)' : o.color)).join('')}</div>`;
    return ['Store style', h];
  }

  pBills() {
    if (this.G.meta.mode === 'easy') return '<p class="note">Easy mode · Weekly bills are waived. Salaries cannot take your cash below zero.</p>';
    const M = this.G.meta;
    const bills = [...(M.bills || [])].sort((a, b) => (a.paid - b.paid) || b.day - a.day);
    let h = `<p class="note">Rent, electricity and maintenance are billed once a week. Pay within 3 days: late bills get a small fee, and 5 days late means eviction. Salaries are paid automatically.</p>`;
    if (!bills.length) h += '<p class="note">No bills yet.</p>';
    for (const b of bills) {
      const late = !b.paid && M.day > b.due;
      h += `<div class="sel-card" style="${late ? 'border-color:#a5362f;background:rgba(224,87,77,.1)' : ''}"><h4>Bill for day ${b.day} ${b.paid ? '<span class="chip good">Paid</span>' : late ? '<span class="chip bad">OVERDUE</span>' : `<span class="chip warn">Due end of day ${b.due}</span>`}</h4>
        <div class="kv"><span>Rent</span><b>${fmtMoney(b.items.rent)}</b></div><div class="kv"><span>Electricity</span><b>${fmtMoney(b.items.power)}</b></div><div class="kv"><span>Maintenance</span><b>${fmtMoney(b.items.maint)}</b></div>${b.items.late ? `<div class="kv"><span>Late fees</span><b class="neg">${fmtMoney(b.items.late)}</b></div>` : ''}
        <div class="row" style="margin-top:6px"><span class="price">${fmtMoney(b.total)}</span>${b.paid ? '' : `<button class="btn small primary" data-act="paybill" data-id="${b.id}" ${M.cash < b.total ? 'disabled' : ''}>Pay now</button>`}</div></div>`;
    }
    return ['Bills', h];
  }

  pMessages() {
    const M = this.G.meta, seen = this.lastSeen();
    let h = '';
    if (M.pendingSale) h += `<div class="sel-card"><h4>Flash sale offer</h4>Run a store-wide 15% discount today to attract a crowd?<div class="btns"><button class="btn small good" data-act="sale" data-v="1">Run the sale</button><button class="btn small" data-act="sale" data-v="0">No thanks</button></div></div>`;
    const ch = M.challenge;
    if (ch) h += `<div class="sel-card"><h4>Today's challenge ${ch.done ? '(done)' : ch.failed ? '(failed)' : ''}</h4>${esc(challengeText(ch))} · ${challengeProgress(ch, M)} · reward ${fmtMoney(ch.reward)}${this.goalsHtml(M)}</div>`;
    const list = [...(M.inbox || [])].sort((a, b) => b.seq - a.seq);
    if (!list.length) h += '<p class="note">No messages yet.</p>';
    for (const m of list) h += `<div class="msg ${m.seq > seen ? 'new' : ''}"><span class="mi">${svg(msgIcon(m.icon), 18)}</span><div><div class="mt">${esc(m.text)}</div><div class="note">Day ${m.day}, ${fmtTime(m.min)}</div></div></div>`;
    return ['Messages', h];
  }

  pInventory() {
    const W = this.G.world, M = this.G.meta, counts = this.stockCounts();
    let h = `<div class="section-title">Products in the store</div><table class="t"><tr><th>Product</th><th>On shelves</th><th>In boxes</th><th>In racks</th><th>Expired</th><th>Sold today</th></tr>`;
    const list = PRODUCTS.filter(p => counts[p.id] || (M.ledger.sold || {})[p.id]);
    if (!list.length) h += `<tr><td colspan="6" class="note">Nothing in stock yet. Order products on the store computer.</td></tr>`;
    for (const p of list) {
      const c = counts[p.id] || { shelf: 0, box: 0, rack: 0, exp: 0 };
      h += `<tr><td><b>${esc(p.name)}</b></td><td>${c.shelf || '<span class="chip bad">0</span>'}</td><td>${c.box}</td><td>${c.rack}</td><td>${c.exp ? `<span class="chip bad">${c.exp}</span>` : '-'}</td><td>${M.ledger.sold[p.id] || 0}</td></tr>`;
    }
    h += `</table><div class="section-title">Fixtures</div><table class="t"><tr><th>Fixture</th><th>Floor</th><th>Contents</th><th>Fill</th><th>Status</th></tr>`;
    for (const f of W.furniture.filter(f => f.slots || f.boxes)) {
      const def = FURNITURE[f.type];
      let fill = 0, cont = '';
      if (f.slots) { fill = f.slots.reduce((a, s) => a + (s.pid ? s.qty / slotCap(f.type, s.pid) : 0), 0) / def.slots; cont = f.slots.map(s => s.pid ? `${esc(PRODUCT_MAP[s.pid].name)} ${s.qty}${s.expired ? '' : ''}` : '—').join(', '); }
      else { fill = f.boxes.length / rackCap(f, M.upgrades); cont = `${f.boxes.length} boxes`; }
      const st = f.broken ? `<span class="chip bad">BROKEN ${f.temp}°C</span>` : f.temp !== undefined ? `<span class="chip blue">${f.temp}°C</span>${f.open ? ' <span class="chip warn">door open</span>' : ''}` : '';
      h += `<tr><td><b>${esc(def.name)}</b>${f.upg ? ' ' : ''}</td><td>${(f.floor || 0) + 1}</td><td style="font-size:12px">${cont}</td><td style="width:110px"><div class="bar"><div style="width:${Math.round(fill * 100)}%;background:${fill < 0.25 ? '#e0574d' : fill < 0.5 ? '#e3a33b' : '#46b97a'}"></div></div></td><td>${st}</td></tr>`;
    }
    return ['Stock', h + '</table>'];
  }

  pFinance() {
    const M = this.G.meta, L = M.ledger, fc = M.fixed || { rent: 0, power: 0, maint: 0 };
    const salaries = M.staff.filter(s => !s.absent).reduce((a, s) => a + Math.round(s.salary * SHIFTS[s.shift].pay), 0);
    const row = (k, v, cls = '') => `<div class="kv"><span>${k}</span><b class="${cls}">${v}</b></div>`;
    const inc = L.revenue + L.tips + L.bonus, spent = L.cogs + L.other + L.salaries + L.rent + L.power + L.maint;
    const unpaid = (M.bills || []).filter(b => !b.paid).reduce((a, b) => a + b.total, 0);
    let h = `<div class="grid2"><div><div class="section-title">Cash</div><div class="big-num" style="color:${M.cash >= 0 ? '#46b97a' : '#e0574d'}">${fmtMoney(M.cash)}</div>
      ${unpaid ? `<p class="chip bad">Unpaid bills: ${fmtMoney(unpaid)}. Pay them on the computer.</p>` : ''}
      <div class="section-title">Today so far</div>${row('Sales', fmtMoney(L.revenue), 'pos')}${row('Tips', fmtMoney(L.tips), 'pos')}${row('Bonuses', fmtMoney(L.bonus), 'pos')}
      ${row('Stock purchases', fmtMoney(L.cogs), 'neg')}${row('Furniture, licenses & other', fmtMoney(L.other), 'neg')}${row('Bills paid', fmtMoney(L.rent + L.power + L.maint), 'neg')}${row('<b>Net</b>', fmtMoney(inc - spent), inc - spent >= 0 ? 'pos' : 'neg')}
      <div class="section-title">Tonight</div>${row('Salaries (automatic)', fmtMoney(salaries), 'neg')}${row('New bill: rent', fmtMoney(fc.rent), 'neg')}${row('New bill: electricity', fmtMoney(fc.power), 'neg')}${row('New bill: maintenance', fmtMoney(fc.maint), 'neg')}</div>
      <div><div class="section-title">Last days</div><canvas class="chart" id="fin-chart"></canvas><div class="note">green revenue · red expenses · blue profit</div>
      <div class="section-title">Best sellers</div>`;
    h += Object.entries(M.stats.sold).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([pid, n]) => row(esc(PRODUCT_MAP[pid].name), `${n} sold`)).join('') || '<p class="note">No sales yet.</p>';
    return ['Money', h + '</div></div>'];
  }
  drawChart() {
    const cv = $('fin-chart'); if (!cv) return;
    const H = this.G.meta.history.slice(-14);
    const dpr = devicePixelRatio || 1; const w = cv.clientWidth, h = cv.clientHeight; cv.width = w * dpr; cv.height = h * dpr;
    const g = cv.getContext('2d'); g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
    if (!H.length) { g.fillStyle = '#8d949a'; g.font = '500 13px Barlow'; g.fillText('Finish a day to see history', 10, h / 2); return; }
    const max = Math.max(100, ...H.map(d => Math.max(d.revenue, d.expenses))), bw = w / H.length;
    const y = v => h - 18 - (v / max) * (h - 30);
    H.forEach((d, i) => {
      const x = i * bw;
      g.fillStyle = '#46b97a'; g.fillRect(x + bw * 0.12, y(d.revenue), bw * 0.36, y(0) - y(d.revenue));
      g.fillStyle = '#c4544b'; g.fillRect(x + bw * 0.52, y(d.expenses), bw * 0.36, y(0) - y(d.expenses));
      g.fillStyle = '#8d949a'; g.font = '500 10px Barlow'; g.textAlign = 'center'; g.fillText('D' + d.day, x + bw / 2, h - 4);
    });
    g.strokeStyle = '#5b9fe0'; g.lineWidth = 2; g.beginPath();
    H.forEach((d, i) => { const x = i * bw + bw / 2, yy = y(Math.max(0, d.profit)); i ? g.lineTo(x, yy) : g.moveTo(x, yy); }); g.stroke();
  }

  pStats() {
    const M = this.G.meta, cur = LEVEL_XP[M.level - 1], next = LEVEL_XP[M.level];
    const row = (k, v) => `<div class="kv"><span>${k}</span><b>${v}</b></div>`;
    const ch = M.challenge;
    let h = `<div class="grid2"><div><div class="section-title">Store</div>${row('Level', `${M.level} / ${MAX_LEVEL}${next ? ` (${M.xp - cur}/${next - cur} XP)` : ' (MAX)'}`)}<div class="bar" style="margin:4px 0 8px"><div style="width:${next ? (M.xp - cur) / (next - cur) * 100 : 100}%;background:#3aa56d"></div></div>
      ${row('Reputation', `<span class="stars">${stars(M.rep)}</span>`)}${row('Store appeal', M.appeal)}${row('Days open', M.day)}${row('Customers served', M.stats.customers)}${row('Total revenue', fmtMoney(M.stats.revenue))}${row('Customers punched ', M.stats.punched || 0)}${row('Shoplifters caught', M.stats.caught || 0)}${row('Stolen goods', fmtMoney(M.stats.stolen || 0), M.stats.stolen ? 'neg' : '')}
      ${ch ? `<div class="section-title">Today's challenge</div><div class="sel-card">${esc(challengeText(ch))}<br><b>${challengeProgress(ch, M)}</b> · reward ${fmtMoney(ch.reward)} ${ch.done ? '(done)' : ch.failed ? '(failed)' : ''}${this.goalsHtml(M)}</div>` : ''}</div>
      <div><div class="section-title">Achievements (${Object.keys(M.achievements).length}/${ACHIEVEMENTS.length})</div><div class="ach">`;
    for (const a of ACHIEVEMENTS) { const got = M.achievements[a.id]; h += `<div class="${got ? 'yes' : 'no'}" title="${esc(a.desc)}"><i>${svg(got ? 'award' : 'star', 24)}</i><b>${esc(a.name)}</b>${esc(a.desc)}</div>`; }
    return ['Progress', h + '</div></div></div>'];
  }

  panelClick(e) {
    this.lastClick = performance.now();
    const b = e.target.closest('[data-tab],[data-act],[data-goto]'); if (!b) return;
    if (b.dataset.goto) { this.panel = null; this.openPanel(b.dataset.goto); return; }
    if (b.dataset.tab) { this.tab[b.dataset.tab] = b.dataset.v; this.lastHtml = ''; this.renderPanel(true); play('click'); return; }
    const a = b.dataset.act, net = this.net;
    switch (a) {
      case 'qty': { const sid = this.tab.orders || 'pantry'; const cart = (this.cart[sid] ||= {}); cart[b.dataset.pid] = Math.max(0, (cart[b.dataset.pid] || 0) + +b.dataset.d); play('click'); this.renderPanel(); break; }
      case 'clearcart': this.cart[this.tab.orders || 'pantry'] = {}; this.renderPanel(); break;
      case 'order': {
        const sid = this.tab.orders || 'pantry'; const cart = this.cart[sid] || {};
        net.act('order', { supplier: sid, items: Object.entries(cart).filter(([, n]) => n > 0).map(([pid, boxes]) => ({ pid, boxes })) });
        this.cart[sid] = {}; setTimeout(() => this.renderPanel(), 200); break;
      }
      case 'license': net.act('license', { pid: b.dataset.pid }); break;
      case 'buyf': net.act('buyFurniture', { type: b.dataset.type, n: 1 }); break;
      case 'paybill': net.act('payBill', { id: +b.dataset.id }); break;
      case 'sale': net.act('sale', { accept: b.dataset.v === '1' }); break;
      case 'district': this.district = Number(b.dataset.id); this.renderPanel(); break;
      case 'manager': net.act('manager', { id: Number(b.dataset.id), hire: b.dataset.hire === 'true' }); break;
      case 'branch': net.act('branch', { district: Number(b.dataset.district), target: b.dataset.id === 'new' ? 'new' : Number(b.dataset.id) }); break;
      case 'expand': net.act('expand'); break;
      case 'price': {
        const pid = b.dataset.pid; const p = PRODUCT_MAP[pid]; const [lo, hi] = priceLimits(p);
        const v = Math.max(lo, Math.min(hi, Math.round(((this.G.world.prices[pid] ?? p.price) + +b.dataset.d) * 100) / 100));
        this.G.world.prices[pid] = v; net.act('setPrice', { pid, price: v }); this.renderPanel(); break;
      }
      case 'priceall': net.act('priceAll', { mult: +b.dataset.v }); break;
      case 'hire': net.act('hire', { id: +b.dataset.id }); break;
      case 'fire': { const id = +b.dataset.id; this.ask('Let this employee go?', 'Let go').then(ok => { if (ok) net.act('fire', { id }); }); break; }
      case 'raise': net.act('raise', { id: +b.dataset.id }); break;
      case 'upgrade': net.act('buyUpgrade', { id: b.dataset.id }); break;
      case 'style': net.act('style', { kind: b.dataset.kind, id: b.dataset.id }); break;
    }
  }
  panelChange(e) {
    const t = e.target;
    if (t.dataset.price) {
      const p = PRODUCT_MAP[t.dataset.price], [lo, hi] = priceLimits(p);
      let v = parseFloat(t.value);
      if (!isNaN(v)) { if (v < lo || v > hi) this.error(`Price must be between ${fmtMoney(lo)} and ${fmtMoney(hi)}`); v = Math.max(lo, Math.min(hi, v)); this.G.world.prices[p.id] = v; this.net.act('setPrice', { pid: p.id, price: v }); }
      t.blur();
    }
    if (t.dataset.shift) this.net.act('shift', { id: +t.dataset.shift, shift: t.value });
  }

  // checkout / department status bar for the local player
  stationBar(inter) {
    const el = $('station-bar');
    if (!inter || !inter.station) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    const s = inter.station;
    if (s.kind === 'checkout') {
      $('sb-title').textContent = s.idle ? `Register open, ${s.queue || 0} in line` : s.pay ? (s.payBy === 'cash' ? `Cash: $${s.tendered.toFixed(2)} for $${s.due.toFixed(2)} · ${window.ST_TOUCH ? 'tap the green button' : 'press E'} to give change` : `Card · total $${s.due.toFixed(2)} · ${window.ST_TOUCH ? 'tap the green button' : 'press E'} for the card terminal`) : `Scanning ${s.scanned}/${s.total}`;
      $('sb-items').innerHTML = s.idle ? '' : s.pids.map((pid, i) => `<span class="sbi ${i < s.scanned ? 'done' : ''}" title="${esc(PRODUCT_MAP[pid].name)}">${productImg(pid, 30)}</span>`).join('');
      $('sb-fill').style.width = s.idle ? '0%' : (s.scanned / Math.max(1, s.total) * 100) + '%';
      $('sb-hint').textContent = s.idle ? 'Customers will line up here. Walk away to leave.' : s.pay ? (s.payBy === 'cash' ? 'Count the change from the drawer and hand it over' : 'Type the total on the card terminal and press OK') : window.ST_TOUCH ? 'Tap each product on the belt to pass it over the scanner' : 'Click each product on the belt to pass it over the scanner (or press E)';
    } else {
      const p = s.req ? PRODUCT_MAP[s.req.pid] : null;
      $('sb-title').textContent = p ? `Order: ${s.req.qty}× ${p.name} (${p.unit})` : `${s.meat ? 'Butcher' : 'Deli'}: no orders waiting`;
      const steps = [['1. Take from fridge', s.dept === null && s.where === 'fridge'], ['2. Cut & wrap', s.dept === 'raw'], ['3. Hand over', s.dept === 'pack']];
      $('sb-items').innerHTML = steps.map(([t, on]) => `<span class="${on ? '' : 'done'}" style="font-size:14px">${t}</span>`).join('  ');
      $('sb-fill').style.width = s.dept === 'raw' ? Math.min(100, s.progress / s.presses * 100) + '%' : s.dept === 'pack' ? '100%' : '0%';
      $('sb-hint').textContent = 'Fridge (back left) → station (back right) → counter (front)';
    }
  }
}

function challengeText(ch) {
  return { serve: `Check out ${ch.target} customers today`, revenue: `Earn ${fmtMoney(ch.target)} in sales today`, noangry: `Serve ${ch.target}+ customers with no angry walk-outs`,
    sat: `Average satisfaction ${ch.target}%+ today`, cat: `Sell ${ch.target} ${CATEGORIES[ch.cat]?.name || ''} items today` }[ch.type] || '';
}
function goalText(g) {
  return { lost0: 'Nobody leaves empty-handed (serve 8+)', waste0: 'No wasted products (serve 8+)', tips: `Collect ${fmtMoney(g.target)} in tips`, rep: `End the day with reputation ${g.target}+` }[g.type] || '';
}
function goalProgress(g) {
  return g.type === 'tips' ? `${fmtMoney(g.progress)} / ${fmtMoney(g.target)}` : g.type === 'rep' ? `${g.progress} / ${g.target}` : `${g.progress} so far`;
}
function challengeProgress(ch, M) {
  return ch.type === 'revenue' ? `${fmtMoney(ch.progress)} / ${fmtMoney(ch.target)}` : ch.type === 'sat' ? `${ch.progress}% now` : `${ch.progress}/${ch.target}`;
}
function setText(id, t) { const el = $(id); if (el && el.textContent !== String(t)) el.textContent = t; }
export { esc, stars };
