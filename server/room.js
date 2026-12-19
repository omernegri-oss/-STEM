// A multiplayer room: up to 4 players sharing one supermarket. Owns the Game and the network fan-out.
import { Game } from './game.js';
import { MAX_PLAYERS, TICK_RATE, PLAYER_COLORS, PLAYER_ROLES } from '../shared/data.js';
import { cleanSkin } from '../shared/skin.js';

const r2 = v => Math.round(v * 100) / 100;
const REACTIONS = new Set(['😡', '😵', '💢']);
// carried things are sent as short codes: 'milk', 'f:shelf' (furniture box), 'raw:ribeye', 'pack:ribeye'
const carryCode = (b) => b.ftype ? 'f:' + b.ftype : b.dept ? `${b.dept}:${b.pid}` : b.pid;

export class Room {
  constructor(code, { save = null, isPublic = true, persistence }) {
    this.code = code;
    this.isPublic = isPublic;
    this.persistence = persistence;
    this.players = new Map();
    this.nextPid = 1;
    this.started = false;
    this.loaded = !!save;
    this.emptySince = null;
    this.tickN = 0;
    this.lastWorld = 0; this.lastMeta = 0;
    this.game = new Game(code, save, {
      fx: (m) => this.localFx(this.game, m),
      isNameTaken: (name, code) => persistence.isNameTaken(name, code),
      save: () => this.save(),
    });
    this.game.players = this.players;
  }

  games() { return [this.game, ...(this.game.remotes || [])]; }
  location(p) { return this.game.remotes?.find(g => g.players.has(p.id)) || this.game; }

  addBranch(state) {
    const g = new Game(this.code, state);
    g.hooks.fx = m => this.localFx(g, m);
    g.s.cash = this.game.s.cash;
    (this.game.remotes ||= []).push(g);
    return g;
  }

  setupChain() {
    if (!this.game.s.stores) return;
    this.game.players = new Map(this.players);
    this.game.remotes = [];
    for (const b of this.game.s.stores) this.addBranch(b);
  }

  localFx(g, m) {
    if (!g || m.to) return this.fx(m);
    for (const p of g.players.values()) this.send(p, { t:'fx', ...m });
  }

  metaFor(g) {
    const meta = g.metaView();
    const chain = g === this.game ? meta.chain : this.game.branchView();
    if (chain) {
      chain.current = g.s.branch;
      for (const b of chain.list) {
        const store = this.games().find(x => x.s.branch === b.id);
        b.team = [...(store?.players.values() || [])].map(p => ({ id: p.id, name: p.name }));
      }
      Object.assign(meta, { chain, cash: this.game.s.cash, speed: this.game.s.speed, paused: this.game.s.paused });
    }
    return meta;
  }

  transfer(p, msg, from) {
    const root = this.game;
    const fail = text => { this.fx({ k:'err', text, to:p.id }); return false; };
    if (!['prep','open'].includes(from.s.phase) || !from.nearComputer(p) || p.stunUntil > Date.now())
      return fail('Visit another store from your computer during prep or opening hours.');
    if (p.carry.length || p.cart || p.station) return fail('Put down your items, return your cart and leave the checkout first.');
    let dest;
    if (msg.target === 'new') {
      if (!p.host) return fail('Only the host can buy a new store.');
      const state = root.purchaseBranch(msg.district, fail);
      if (!state) return;
      root.s.stores.push(state);
      dest = this.addBranch(state);
    } else dest = this.games().find(g => g.s.branch === msg.target);
    if (!dest || dest === from || dest.s.phase !== from.s.phase) return fail('That branch is unavailable.');
    from.players.delete(p.id);
    dest.players.set(p.id,p);
    Object.assign(p, { x:dest.s.doorX+1, z:dest.s.d-2, floor:0, rot:Math.PI, jy:0, anim:0, ready:false, emote:'' });
    root.dirtyMeta();
    this.sendFullState(p);
    this.send(p, this.snapshot(dest));
    if (msg.target === 'new') this.save();
  }

  get hostId() { for (const p of this.players.values()) if (p.host) return p.id; return null; }

  addPlayer(ws, name, color) {
    if (this.players.size >= MAX_PLAYERS) return null;
    const used = new Set([...this.players.values()].map(p => p.color));
    if (!color || used.has(color)) color = PLAYER_COLORS.find(c => !used.has(c)) || PLAYER_COLORS[0];
    const s = this.game.s;
    const p = {
      id: this.nextPid++, ws, name: String(name || 'Player').slice(0, 16) || 'Player', color,
      role: 'manager', x: s.doorX + 1 + (this.players.size - 1.5) * 0.8, z: s.d - 2, rot: Math.PI, anim: 0,
      carry: [], station: null, host: this.players.size === 0, emote: '', emoteT: 0, ready: false, floor: 0, stunUntil: 0,
    };
    this.players.set(p.id, p);
    this.game.players.set(p.id, p); this.game.dirtyMeta();
    this.emptySince = null;
    this.send(p, { t: 'joined', id: p.id, code: this.code, started: this.started });
    this.sendLobby();
    if (this.started) this.sendFullState(p);
    this.fx({ k: 'info', text: `${p.name} joined the store!` });
    this.sendPlayers();
    return p;
  }

  removePlayer(p) {
    if (!this.players.has(p.id)) return;
    const location = this.location(p);
    // drop whatever they were carrying
    for (const b of p.carry) if (!b.dept) location.respawnBox(b, p.x, p.z, p.floor || 0);
    p.carry = [];
    location.players.delete(p.id); location.dirtyWorld();
    this.players.delete(p.id);
    if (p.host && this.players.size) [...this.players.values()][0].host = true;
    const s = this.game.s;
    s.nameVotes = s.nameVotes.filter(v => v !== p.id);
    this.game.dirtyMeta();
    if (!this.players.size) { this.emptySince = Date.now(); this.save(); }
    else { this.fx({ k: 'info', text: `${p.name} left the store.` }); this.sendLobby(); this.sendPlayers(); }
  }

  save() {
    if (!this.game.s.name) return;
    let state;
    try { state = this.game.serialize(); this.persistence.save(this.code, state); } catch (e) { console.error('save failed', e); return; }
    // friends in the store keep a copy too, so they can carry on with it on their own computer later:
    // at the end of every day, and otherwise at most once a minute
    const now = Date.now();
    if (this.players.size > 1 && (this.game.s.phase === 'report' || now - (this.copyAt || 0) > 60000)) {
      this.copyAt = now;
      this.broadcast({ t: 'saveCopy', code: this.code, state });
    }
  }

  send(p, obj) {
    if (p.ws && p.ws.readyState === 1) p.ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj));
  }
  broadcast(obj) {
    const str = JSON.stringify(obj);
    for (const p of this.players.values()) this.send(p, str);
  }
  fx(m) {
    if (m.to) { const p = this.players.get(m.to); if (p) this.send(p, { t: 'fx', ...m }); return; }
    this.broadcast({ t: 'fx', ...m });
  }

  lobbyView() {
    return {
      t: 'lobby', code: this.code, started: this.started, isPublic: this.isPublic, storeName: this.game.s.name,
      day: this.game.s.day, loaded: !!this.game.s.name,
      players: [...this.players.values()].map(p => ({ id: p.id, name: p.name, color: p.color, role: p.role, host: p.host, skin: p.skin })),
    };
  }
  sendLobby() { this.broadcast(this.lobbyView()); }
  sendPlayers() {
    this.broadcast({ t: 'pl', players: [...this.players.values()].map(p => ({ id: p.id, name: p.name, color: p.color, role: p.role, host: p.host, skin: p.skin })) });
  }
  sendFullState(p) {
    const g = this.location(p);
    this.send(p, { t: 'w', world: g.worldView() });
    this.send(p, { t: 'm', meta: this.metaFor(g) });
  }

  handle(p, msg) {
    if (!this.players.has(p.id)) return;
    const g = this.location(p);
    if (msg.branch != null && msg.branch !== g.s.branch && ['p','a'].includes(msg.t)) return;
    switch (msg.t) {
      case 'p': {
        if (typeof msg.x !== 'number' || typeof msg.z !== 'number') return;
        p.x = msg.x; p.z = msg.z; p.rot = +msg.rot || 0; p.anim = msg.anim | 0; p.jy = Math.max(0, Math.min(1.2, +msg.jy || 0));
        p.floor = Math.max(0, Math.min((g.s.floors || 1) - 1, msg.floor | 0));
        if (p.station) {
          const f = g.fixture(p.station);
          if (!f || (f.floor || 0) !== p.floor || Math.hypot(f._back[0] + 0.5 - p.x, f._back[1] + 0.5 - p.z) > 1.3) p.station = null;
        }
        return;
      }
      case 'lobby': {
        if (msg.color && PLAYER_COLORS.includes(msg.color) && ![...this.players.values()].some(o => o !== p && o.color === msg.color)) p.color = msg.color;
        if (msg.role && PLAYER_ROLES[msg.role]) p.role = msg.role;
        if (msg.name) p.name = String(msg.name).slice(0, 16);
        if ('skin' in msg) p.skin = cleanSkin(msg.skin) || undefined; // the player's own look (checked: palette values only)
        this.sendLobby(); this.sendPlayers();
        return;
      }
      case 'start': {
        if (!p.host || this.started) return;
        if (!this.loaded) g.configureMode(msg.mode);
        this.setupChain();
        this.started = true;
        this.sendLobby();
        for (const q of this.players.values()) this.sendFullState(q);
        return;
      }
      case 'a': {
        if (!this.started) return;
        const root = this.game;
        if (!root.s.stores) return g.act(p,msg);
        if (msg.a === 'branch') return this.transfer(p,msg,g);
        if (msg.a === 'manager') return root.setManager(p,msg,text => this.fx({k:'err',text,to:p.id}),g);
        if (['open','speed','pause','continue','restart'].includes(msg.a)) {
          if (msg.a === 'restart' && !p.host) return;
          if (msg.a === 'continue' && root.s.phase !== 'report') return this.fx({ k:'err', to:p.id, text:'Waiting for the other stores to close.' });
          if (root.act(p,msg) && msg.a === 'restart') {
            this.setupChain();
            for (const q of this.players.values()) {
              Object.assign(q,{floor:0,x:root.s.doorX+1,z:root.s.d-2,carry:[],station:null,cart:false});
              this.sendFullState(q);
            }
          }
          return;
        }
        g.s.cash = root.s.cash;
        g.act(p, msg);
        root.s.cash = g.s.cash;
        if (g.metaDirty || g.worldDirty) root.dirtyMeta();
        return;
      }
      case 'chat': {
        const text = String(msg.text || '').slice(0, 140).trim();
        if (!text) return;
        this.broadcast({ t: 'chat', from: p.name, color: p.color, text });
        return;
      }
      case 'emote': {
        p.emote = String(msg.e || '').slice(0, 4); p.emoteT = 3;
        return;
      }
      case 'ping': {
        this.localFx(g, { k: 'ping', x: +msg.x, z: +msg.z, color: p.color, name: p.name });
        return;
      }
    }
  }

  tick(dt) {
    this.tickN++;
    if (this.started) this.game.tick(dt);
    for (const p of this.players.values()) if (p.emoteT > 0) { p.emoteT -= dt; if (p.emoteT <= 0) p.emote = ''; }
    if (!this.started || !this.players.size) return;
    const now = Date.now();
    const games = this.games();
    const refresh = (games.some(g => g.metaDirty) && now - this.lastMeta > 250) || now - this.lastMeta > 2000;
    if (refresh) this.lastMeta = now;
    for (const g of games) {
      if (!g.players.size) continue;
      if (g.worldDirty && now - (g.lastWorldSent || 0) > 180) {
        g.worldDirty = false; g.lastWorldSent = now;
        const world = g.worldView();
        for (const p of g.players.values()) this.send(p, {t:'w',world});
      }
      if (refresh) {
        g.metaDirty = false;
        const meta = this.metaFor(g);
        for (const p of g.players.values()) this.send(p, {t:'m',meta});
      }
      if (this.tickN % 2 === 0) {
        const snap = this.snapshot(g);
        for (const p of g.players.values()) this.send(p,snap);
      }
    }
    if (refresh) this.game.metaDirty = false;
  }

  snapshot(g = this.game) {
    const s = g.s;
    const now = Date.now();
    const P = [...g.players.values()].map(p => [p.id, r2(p.x), r2(p.z), r2(p.rot), p.anim, p.carry.map(carryCode), p.station, p.emote, p.floor || 0, p.stunUntil > now ? 1 : 0, p.baton && !p.carry.length ? 1 : 0, p.cart ? 1 : 0, p.carry.length && p.carry[p.carry.length - 1].raw ? 1 : 0, r2(p.jy || 0)]);
    const C = g.customers.map(c => [c.id, r2(c.x), r2(c.z), r2(c.rot), c.moving ? 1 : 0, REACTIONS.has(c.thought) ? c.thought : '',
      c.basket.slice(0, 8).map(b => b.pid), c.seed, (c.cart && c.z < s.d + 2.2 ? 1 : 0) | (c.vip ? 2 : 0) | (c.mood < 25 ? 4 : 0) | (c.paid ? 8 : 0) | (c.stunT > 0 ? 16 : 0) | (c.stealing && !c.caught ? 32 : 0), c.floor || 0]);
    const S = s.staff.filter(st => st.present).map(st => [st.id, r2(st.x), r2(st.z), r2(st.rot), st.moving ? 1 : 0, st.role,
      st.carry ? carryCode(st.carry) : '', st.seed, REACTIONS.has(st.thought) ? st.thought : '', st.anim || (st.task && st.task.stage ? st.task.stage : st.state), st.floor || 0, st.stunT > 0 ? 1 : 0]);
    const K = [], N = [];
    for (const f of s.furniture) {
      const kind = f.type === 'checkout' || f.type === 'selfcheckout' ? 'k' : (f.type === 'butcher' || f.type === 'deli') ? 'n' : null;
      if (!kind) continue;
      const rt = g.rt.get(f.id);
      if (kind === 'k') {
        const c = g.customerAtRegister(f);
        const op = g.operatorOf(f);
        const paying = c && c.due != null;
        // [id, customer, scanned, items, pids, queue, operator, payBy, cash handed over, total due]
        K.push([f.id, c ? c.id : 0, c ? c.scanned : 0, c ? c.basket.length : 0, c ? c.basket.map(b => b.pid) : [], rt ? rt.queue.length : 0, op ? (op.type === 'player' ? op.p.id : -op.st.id) : 0,
          paying ? c.payBy : '', paying ? c.tendered : 0, paying ? c.due : 0]);
      } else {
        const c = g.customerAtCounter(f);
        const op = g.operatorOf(f);
        N.push([f.id, c ? c.id : 0, c ? c.counterReq.pid : '', c ? c.counterReq.qty : 0, rt ? rt.progress || 0 : 0, rt ? rt.queue.length : 0, op ? (op.type === 'player' ? op.p.id : -op.st.id) : 0]);
      }
    }
    const G = g.pigeons.map(p => [p.id, r2(p.x), r2(p.z)]);
    const WK = g.walkers.map(w => [w.id, r2(w.x), r2(w.z), r2(w.rot), w.moving ? 1 : 0, w.seed, w.stunT > 0 ? 1 : 0, w.bag ? 1 : 0]);
    // st: the server's own tick clock (seconds), so clients can play movement back evenly even when updates arrive in bursts
    return { t: 's', branch: s.branch, time: r2(s.minute), st: this.tickN / TICK_RATE, phase: s.phase, cash: this.game.s.cash, P, C, S, K, N, G, WK };
  }
}
