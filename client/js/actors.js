// Characters: players, customers, employees, pigeons. Interpolates server snapshots and animates them.
import * as THREE from 'three';
import { PRODUCT_MAP, ROLES, PLAYER_ROLES, BRANDS } from '/shared/data.js';
import { heightAt } from '/shared/grid.js';
import { makeCharacter, animateCharacter, lookFromSeed, lookFromSkin, addLowDetail, setCharacterFar } from './people.js';
import { disposeOwned, textTexture, makeSprite, setSpriteText, makeBasket, makeCart, makeBox, makeFBox, makeHandTruck, makePigeon, UNIT_GEOS, mat, B, C, productMaterial, S as Sph, makeBaton } from './models.js';
import { unitGeo } from './products3d.js';
import { makeMarketPerson, settleMarketPose, marketWork, marketFileFor } from './market.js';

// visual for one carried item code: 'milk' | 'f:shelf' | 'raw:ribeye' | 'pack:ribeye'
export function carryModel(code) {
  if (code.startsWith('f:')) return makeFBox(code.slice(2));
  if (code.startsWith('raw:') || code.startsWith('pack:')) {
    const [kind, pid] = code.split(':'); const p = PRODUCT_MAP[pid]; const g = new THREE.Group();
    if (kind === 'raw') { B(g, 0.32, 0.03, 0.24, 0xe5e7eb, 0, 0.0, 0); const m = new THREE.Mesh(p ? unitGeo(p) : UNIT_GEOS.slab, p ? productMaterial(p) : mat(0xb91c1c)); m.scale.setScalar(1.3); m.position.y = 0.02; g.add(m); }
    else { B(g, 0.26, 0.1, 0.2, 0xfef3c7, 0, 0.05, 0); B(g, 0.27, 0.02, 0.05, 0xdc2626, 0, 0.1, 0); }
    return g;
  }
  return makeBox(code, PRODUCT_MAP[code]?.color ?? 0xffffff);
}
// players and staff look working age: no grandparents or kids (the seed is stepped until it gives an adult;
// still deterministic, so everyone sees the same face)
const NOT_WORKING_AGE = new Set(['grandma', 'grandpa', 'kid']);
function workingLook(seed) {
  for (let i = 0; i < 50; i++) { const l = lookFromSeed(seed + i * 7919); if (!NOT_WORKING_AGE.has(l.kind) && !l.elder && !l.kid) return l; }
  return lookFromSeed(seed);
}
const skinKey = (inf) => inf.skin ? JSON.stringify(inf.skin) : '';
// a FreshCo paper bag (green, with the name), for people who have shopped across the park
let bagParts = null;
function freshBag() {
  bagParts ||= { body: mat(0x1f6b4a, { rough: 0.85 }), fold: mat(0x174f37, { rough: 0.85 }), label: new THREE.MeshBasicMaterial({ map: textTexture('FreshCo', { size: 48, pad: 10, radius: 1, bg: '#1f6b4a', color: '#fff3cd' }).tex }) };
  const g = new THREE.Group();
  B(g, 0.24, 0.28, 0.13, 0, 0, -0.16, 0, { material: bagParts.body });
  B(g, 0.245, 0.03, 0.135, 0, 0, -0.03, 0, { material: bagParts.fold });
  for (const sx of [-0.06, 0.06]) B(g, 0.012, 0.09, 0.012, 0, sx, 0.0, 0, { material: bagParts.fold });
  const lab = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.05), bagParts.label); lab.position.set(0, -0.12, 0.067); g.add(lab);
  const lab2 = lab.clone(); lab2.position.z = -0.067; lab2.rotation.y = Math.PI; g.add(lab2);
  g.traverse(o => { if (o.isMesh) { o.userData.sharedMat = true; o.castShadow = true; } });
  return g;
}
const WORK_CLIP = new Set(['till', 'scan', 'pay', 'guard', 'clean']); // staff poses the Work clips stand in for
const GESTURES = { wave: 'wave', pnt: 'point', thum: 'thumbs', shrg: 'shrug', clap: 'clap', nod: 'nod' };

// store uniforms: brand-green polos with a name badge; white coat for the butcher, black polo at the deli
const ROLE_UNIFORM = {
  // store uniform like a real supermarket: blue shirt under a green bib apron. Each role also has its own
  // details from people.js (look.role): the stocker's cap and work gloves, the cleaner's bandana and rubber
  // gloves, the guard's peaked cap, belt and epaulettes, the butcher's chef's hat and mustache, the deli's hairnet.
  cashier: { shirt: 0x2456a6, apron: 0x1f7a4d, pants: 0x1a1a1a },
  stocker: { shirt: 0x2456a6, apron: 0x1f7a4d, pants: 0x2c3e5a },
  cleaner: { shirt: 0x55595d, pants: 0x3a3a3a, longSleeves: true },
  guard:   { shirt: 0x1b2333, pants: 0x14171c, cap: 0x14171c, badge: 0xe9c84a, longSleeves: true, width: 1.18 },
  butcher: { shirt: 0xf2f2ef, apron: 0x2b2f33, chef: true, pants: 0x1a1a1a },
  deli:    { shirt: 0x1a1a1a, apron: 0x6b4a2a, hairnet: true, pants: 0x1a1a1a },
};
const FALL_Q = new THREE.Quaternion(), YAW_Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
const turnToward = (a, b, max) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + Math.max(-max, Math.min(max, d)); };
const lerpAngle = (a, b, t) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + d * t; };

export class Actors {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group(); scene.add(this.root);
    this.players = new Map(); this.customers = new Map(); this.staff = new Map(); this.pigeons = new Map(); this.walkers = new Map();
    this.info = new Map();
    this.myId = null;
    this.showPrints = true; // Settings: words and drawings on other players' clothes
  }

  setPlayersInfo(list) {
    this.info = new Map(list.map(p => [p.id, p]));
    for (const [id, e] of this.players) {
      const inf = this.info.get(id);
      if (!inf) { this.root.remove(e.obj); disposeOwned(e.obj); this.players.delete(id); continue; }
      if (e.color !== inf.color || e.skinKey !== skinKey(inf)) { this.root.remove(e.obj); disposeOwned(e.obj); this.players.delete(id); } // rebuilt on the next snapshot
      else this.updateTag(e, inf);
    }
  }

  setShowPrints(on) {
    if (on === this.showPrints) return;
    this.showPrints = on;
    for (const [id, e] of this.players) if (id !== this.myId) { this.root.remove(e.obj); disposeOwned(e.obj); this.players.delete(id); } // rebuilt on the next snapshot
  }

  // people beyond 7 m (back within 5.7 m) are drawn with their light copy; one copy is built per frame at most
  updateDetail(camera) {
    const cp = camera.getWorldPosition(this.camPos ||= new THREE.Vector3());
    let built = false;
    for (const map of [this.players, this.customers, this.staff, this.walkers]) for (const e of map.values()) {
      const o = e.obj, d2 = o.position.distanceToSquared(cp), far = o.userData.far ? d2 > 21 : d2 > 32;
      if (far && !o.userData.lowDone) { if (built) continue; addLowDetail(o); built = true; }
      setCharacterFar(o, far);
    }
  }

  updateTag(e, inf) {
    const role = PLAYER_ROLES[inf.role];
    void role; setSpriteText(e.tag, inf.name, 0.17, { bg: 'rgba(17,20,24,0.72)', color: '#f4f6f2', size: 40, radius: 8, pad: 12, font: 'Barlow', weight: 600 });
  }

  makePlayer(id) {
    const inf = this.info.get(id) || { name: '?', color: '#888', role: 'manager' };
    const col = new THREE.Color(inf.color).getHex();
    // the player's own look from the "Your look" editor; older games (no skin sent) wear the store uniform in the player's colour
    const look = inf.skin ? { ...lookFromSkin(inf.skin, col), ...(!this.showPrints && id !== this.myId ? { print: null } : {}) }
      : { ...workingLook(id * 7777 + 13), shirt: col, pants: 0x2c3e5a, cap: null, hat: null, scale: 1, glasses: false, badge: 0xe9e6df, apron: 0x1f7a4d, jacket: null, bag: null };
    const obj = makeCharacter(look);
    const tag = makeSprite(inf.name, 0.17, { bg: 'rgba(17,20,24,0.72)', color: '#f4f6f2', size: 40, radius: 8, pad: 12, font: 'Barlow', weight: 600 }); tag.position.y = 1.86; obj.add(tag);
    const emote = { visible: false, userData: { text: '' } }; // gestures are animations, not icons
    // ring marker under players
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.42, 24), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.7 })); ring.userData.owned = ring.userData.ownGeo = true;
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; obj.add(ring);
    const carry = new THREE.Group(); obj.add(carry);
    const stars = null;
    this.root.add(obj);
    const e = { obj, tag, emote, carry, stars, carryKey: '', x: 0, z: 0, rot: 0, tx: 0, tz: 0, trot: 0, moving: false, color: inf.color, skinKey: skinKey(inf), first: true, floor: 0, kind: 'player', swingT: 0 };
    this.updateTag(e, inf);
    return e;
  }

  // The server owns stock and basket contents. Animate only the visible transfer.
  pickup(cid,pid,point){
    const e=this.customers.get(cid), p=PRODUCT_MAP[pid];
    if(!e||!p||!point||e.stun||e.obj.position.distanceToSquared(point)>8)return;
    if(e.pick)this.finishPickup(e);
    const mesh=new THREE.Mesh(unitGeo(p),productMaterial(p));
    mesh.position.copy(e.obj.worldToLocal(point.clone()));
    e.obj.add(mesh);
    e.pick={mesh,pid,start:point.clone(),time:0,index:e.items.children.length};
  }
  finishPickup(e){
    e.pick.mesh.removeFromParent();
    if(e.pick.target)e.pick.target.visible=true;
    e.pick=null;
  }
  updatePickup(e,dt){
    const parts=e.obj.userData.parts;
    const align=()=>{
      if(e.cart||!e.basket.visible)return;
      const side=parts.side;
      side.position.copy(side.parent.worldToLocal(parts.handR.getWorldPosition(new THREE.Vector3())));
      side.position.y=Math.max(.04,side.position.y-.325);
    };
    const a=e.pick;if(!a){align();return}
    const t=a.time+=dt/.91;
    if(t>=1||e.stun||e.obj.position.distanceToSquared(a.start)>9){this.finishPickup(e);return}
    const smooth=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)};
    const reach=smooth(t/.32)*(1-smooth((t-.39)/.55));
    const P=e.obj.userData.parts,origin=e.obj.worldToLocal(a.start.clone());
    const lift=Math.max(-.68,Math.min(.38,origin.y-1.08));
    P.armL.rotation.x+=(-1.42-lift-P.armL.rotation.x)*reach;
    P.armL.rotation.z+=Math.max(-.68,Math.min(.73,origin.x+.26))*reach;
    P.elbowL.rotation.x+=(-.31-P.elbowL.rotation.x)*reach;
    const bend=reach*THREE.MathUtils.clamp((.94-origin.y)*1.3,0,1.02);
    P.hips.position.y-=.65*(1-Math.cos(bend));
    for(const [leg,knee] of [[P.legL,P.kneeL],[P.legR,P.kneeR]]){
      leg.rotation.x-=bend;
      knee.rotation.x+=2*bend;
    }
    P.torso.rotation.x+=reach*(.27-.36*lift);
    align();
    P.head.rotation.x+=reach*(.18-lift*.35);
    const hand=e.obj.worldToLocal(P.handL.getWorldPosition(new THREE.Vector3()));
    const basket=e.obj.worldToLocal((a.target||e.items).getWorldPosition(new THREE.Vector3()));
    hand.y-=.047;hand.z+=.035;
    const down=smooth((t-.59)/.39);
    a.mesh.position.copy(origin).lerp(hand,smooth((t-.27)/.22)).lerp(basket,down);
    a.mesh.position.y+=.085*Math.sin(Math.PI*down);
    a.mesh.scale.setScalar(1-down*(e.cart?0:.3));
    a.mesh.rotation.z=-.17*Math.sin(Math.PI*down);
  }

  makeCustomer(seed, shopping=true) {
    const look = lookFromSeed(seed);
    if(shopping) look.hand=null;
    const market = makeMarketPerson('shopper', seed); // a detailed Blender shopper when one is loaded (market.js)
    const obj = market || makeCharacter(look);
    const bubble = { visible: false, position: { y: 0 } }, stars = null; // mood shows in body language
    const basket = makeBasket([0xef4444, 0x2563eb, 0x16a34a][seed % 3]);
    obj.userData.parts.side.add(basket);
    const items = new THREE.Group(); basket.add(items);
    this.root.add(obj);
    return { obj, bubble, basket, items, stars, itemsKey: '', cart: null, x: 0, z: 0, rot: 0, tx: 0, tz: 0, trot: 0, moving: false, first: true, scale: market ? 1 : look.scale, floor: 0, kind: 'customer' };
  }

  // another detailed character has downloaded (market.js): staff still drawn as built-in people are rebuilt on the
  // next snapshot (shoppers switch as new ones come in)
  marketArrived(file) {
    for (const [id, e] of this.staff) if (!e.obj.userData.market && marketFileFor(e.mrole, e.mseed) === file) { this.root.remove(e.obj); disposeOwned(e.obj); this.staff.delete(id); }
  }
  // the store brand colour (Style tab) changes the aprons of cashiers and stockers
  resetBranch() {
    // Local IDs may refer to different shoppers and staff in another store.
    for (const group of [this.customers, this.staff, this.walkers, this.pigeons]) {
      for (const e of group.values()) { this.root.remove(e.obj); disposeOwned(e.obj); }
      group.clear();
    }
    for (const e of this.players.values()) e.buf = [];
  }
  setBrand(id) {
    if (id === this.brandId) return;
    this.brandId = id;
    for (const e of this.staff.values()) { this.root.remove(e.obj); disposeOwned(e.obj); }
    this.staff.clear(); // rebuilt with the new apron colour on the next snapshot
  }
  makeStaff(role, seed) {
    const u = ROLE_UNIFORM[role] || {};
    const brand = BRANDS.find(b => b.id === this.brandId);
    const seeded = workingLook(seed);
    const look = { ...seeded, ...u, role, apron: (role === 'cashier' || role === 'stocker') && brand ? brand.apron : u.apron, cap: u.cap || null, hat: null, badge: u.badge || 0xe9e6df, longSleeves: u.longSleeves ?? seeded.longSleeves, pants: u.pants ?? 0x1a1a1a, jacket: null, bag: null, scale: 1, width: u.width ? Math.max(u.width, seeded.width) : seeded.width };
    const market = makeMarketPerson(role, seed);
    const obj = market || makeCharacter(look);
    const tag = { visible: false }, bubble = { visible: false, position: { y: 0 } };
    const carry = new THREE.Group(); obj.userData.parts.hold.add(carry);
    const stars = null;
    let mop = null;
    if (role === 'cleaner' && !market) { // (the detailed cleaners have their own mop)
      // the mop is held in the right hand: the handle runs from just above the mitt down to the floor ahead
      mop = new THREE.Group(); C(mop, 0.016, 0.016, 1.3, 0x92400e, 0, -0.4, 0); B(mop, 0.3, 0.06, 0.12, 0x7dd3fc, 0, -1.03, 0);
      mop.position.set(0, obj.userData.handY ?? -0.2, 0); obj.userData.parts.elbowR.add(mop);
    }
    this.root.add(obj);
    return { obj, tag, bubble, carry, stars, carryPid: '', mop, x: 0, z: 0, rot: 0, tx: 0, tz: 0, trot: 0, moving: false, first: true, floor: 0, kind: 'staff', mrole: role, mseed: seed };
  }

  // A sample of everyone who can appear in a store, used only to prepare the drawing programs while the store
  // loads (warmup.js): every kind of shopper with baskets, every staff role, a player in a patterned, printed
  // shirt with sunglasses and a hat, and the light copies of all of them. Dispose with disposeOwned afterwards.
  // one maker per sample (samples() builds them all at once, samplesAsync() one at a time between pauses)
  sampleMakers() {
    const person = (make) => ({ make, person: true }), thing = (make) => ({ make, person: false });
    const list = [];
    for (let i = 0; i < 28; i++) list.push(person(() => this.makeCustomer(1009 + i * 7919).obj));
    for (const role of Object.keys(ROLE_UNIFORM)) list.push(person(() => this.makeStaff(role, 4243 + role.length * 31).obj));
    const pr = { text: 'Hi', icon: 'star', ink: 1, doodle: '', pens: [1, 2, 7] };
    for (const [pattern, hat, glasses] of [['stripes', 'cap', 'shades'], ['camo', 'beanie', 'round'], ['none', 'none', 'none']]) {
      list.push(person(() => { const o = makeCharacter(lookFromSkin({ hair: 'curly', pattern, hat, glasses, apron: pattern === 'none', print: pr }, 0xef4444)); this.root.add(o); return o; }));
    }
    for (const code of ['f:shelf', 'raw:ribeye', 'pack:ribeye']) list.push(thing(() => carryModel(code)));
    for (const f of [makeCart, () => makeBox('milk'), makeHandTruck, makePigeon]) list.push(thing(f));
    return list;
  }
  _sample(g, { make, person }) {
    let o; try { o = make(); } catch { return; }
    if (person) { this.root.remove(o); addLowDetail(o); }
    g.add(o);
  }
  samples() { const g = new THREE.Group(); for (const m of this.sampleMakers()) this._sample(g, m); return g; }
  async samplesAsync(pause) { const g = new THREE.Group(); for (const m of this.sampleMakers()) { await pause(); this._sample(g, m); } return g; }

  applySnapshot(s, myId, localPlayer) {
    this.myId = myId;
    // movement is played back on the server's tick clock when it sends one (even when updates arrive in bursts
    // on a busy computer), otherwise on the arrival time of each update
    let now = performance.now();
    if (s.st != null) {
      now = s.st * 1000;
      if (this.latestSt != null && now < this.latestSt - 1000) { // a new game (the clock restarted)
        this.clock = null;
        for (const m of [this.players, this.customers, this.staff, this.walkers]) for (const e of m.values()) e.buf = [];
      }
      this.latestSt = now;
    } else this.latestSt = null;
    if (this.lastSnap != null && now > this.lastSnap) this.snapGap = Math.min(400, Math.max(30, (this.snapGap || 100) * 0.9 + (now - this.lastSnap) * 0.1));
    this.lastSnap = now;
    // players
    const seenP = new Set();
    for (const [id, x, z, rot, anim, carry, station, emote, floor, stun, baton, cart, , jy] of s.P) {
      seenP.add(id);
      let e = this.players.get(id);
      if (!e) { e = this.makePlayer(id); this.players.set(id, e); }
      e.fk = 'p:' + id; e.stun = !!stun;
      if (id === myId && localPlayer) { e.local = true; }
      else { e.tx = x; e.tz = z; e.trot = rot; e.moving = !!anim; e.floor = floor || 0; e.jy = jy || 0; if (e.first) { e.x = x; e.z = z; e.rot = rot; e.first = false; } this.sample(e, x, z, rot, floor || 0, now); }
      e.carryDept = carry.some(c => c.startsWith('raw:') || c.startsWith('pack:'));
      e.station = station;
      e.carryList = carry;
      e.cartOn = !!cart;
      this.setPlayerCarry(e, carry, !!cart);
      e.gesture = emote || '';
      this.setBaton(e, !!baton);
    }
    for (const [id, e] of this.players) if (!seenP.has(id)) { this.root.remove(e.obj); disposeOwned(e.obj); this.players.delete(id); }
    // customers
    const seenC = new Set();
    for (const [id, x, z, rot, moving, thought, basket, seed, flags, floor] of s.C) {
      seenC.add(id);
      let e = this.customers.get(id);
      if (!e) { e = this.makeCustomer(seed); this.customers.set(id, e); }
      e.fk = 'c:' + id;
      e.tx = x; e.tz = z; e.trot = rot; e.moving = !!moving; e.floor = floor || 0; e.stun = !!(flags & 16);
      if (e.first) { e.x = x; e.z = z; e.rot = rot; e.first = false; }
      this.sample(e, x, z, rot, floor || 0, now);
      e.flags = flags;
      // a shoplifter heading for the door gets a red marker so the team can spot them
      const thief = !!(flags & 32);
      if (thief && !e.thiefTag) { e.thiefTag = makeSprite('SHOPLIFTER', 0.16, { bg: '#b91c1c', color: '#ffffff', size: 40, radius: 6, pad: 12, font: 'Barlow Condensed', weight: 700, depthTest: false }); e.thiefTag.position.y = 1.94; e.obj.add(e.thiefTag); }
      if (e.thiefTag) e.thiefTag.visible = thief;
      e.upset = !!thought; // annoyed shoppers shake their head
      // VIP sunglasses look: purple glow ring
      const wantCart = !!(flags & 1);
      if (wantCart && !e.cart) { e.cart = makeCart(); e.cart.position.set(0, 0, 0.78); e.obj.add(e.cart); e.basket.visible = false; e.items.parent && e.items.parent.remove(e.items); e.cart.add(e.items); e.items.position.copy(e.cart.userData.itemsAt); }
      const key = basket.join(',');
      if (key !== e.itemsKey) {
        e.itemsKey = key; e.items.clear();
        basket.forEach((pid, i) => {
          const p = PRODUCT_MAP[pid]; if (!p) return;
          const m = new THREE.Mesh(unitGeo(p), productMaterial(p));
          const sc = e.cart ? 1.0 : 0.7;
          m.scale.setScalar(sc);
          if (e.cart) m.position.set(-0.15 + (i % 3) * 0.15, Math.floor(i / 6) * 0.12, -0.2 + Math.floor(i / 3) % 2 * 0.25);
          else m.position.set(-0.09 + (i % 3) * 0.09, 0.06 + Math.floor(i / 3) * 0.06, (i % 2) * 0.06 - 0.03);
          e.items.add(m);
          if(e.pick && pid===e.pick.pid && i>=e.pick.index && (!e.pick.target||!e.pick.target.parent)){
            e.pick.target=m;m.visible=false;
          }
        });
      }
    }
    for (const [id, e] of this.customers) if (!seenC.has(id)) { this.root.remove(e.obj); disposeOwned(e.obj); this.customers.delete(id); }
    // staff
    const seenS = new Set();
    for (const [id, x, z, rot, moving, role, carryPid, seed, thought, state, floor, stun] of s.S) {
      seenS.add(id);
      let e = this.staff.get(id);
      if (!e) { e = this.makeStaff(role, seed); this.staff.set(id, e); }
      e.fk = 's:' + id;
      e.tx = x; e.tz = z; e.trot = rot; e.moving = !!moving; e.state = state; e.stage = state; e.role = role; e.floor = floor || 0; e.stun = !!stun;
      e.carryDept = carryPid && (carryPid.startsWith('raw:') || carryPid.startsWith('pack:'));
      if (e.first) { e.x = x; e.z = z; e.rot = rot; e.first = false; }
      this.sample(e, x, z, rot, floor || 0, now);
      if (carryPid !== e.carryPid) {
        e.carryPid = carryPid; e.carry.clear();
        if (carryPid) { const b = carryModel(carryPid); b.position.set(0, -0.2, -0.05); e.carry.add(b); }
      }
      e.upset = !!thought;
    }
    for (const [id, e] of this.staff) if (!seenS.has(id)) { this.root.remove(e.obj); disposeOwned(e.obj); this.staff.delete(id); }
    // pigeons
    const seenG = new Set();
    for (const [id, x, z] of s.G || []) {
      seenG.add(id);
      let e = this.pigeons.get(id);
      if (!e) { const obj = makePigeon(); this.root.add(obj); e = { obj, x, z, tx: x, tz: z, t: 0 }; this.pigeons.set(id, e); }
      e.tx = x; e.tz = z;
    }
    for (const [id, e] of this.pigeons) if (!seenG.has(id)) { this.root.remove(e.obj); this.pigeons.delete(id); }
    // people walking past on the sidewalks
    const seenW = new Set();
    for (const [id, x, z, rot, moving, seed, stun, bag] of s.WK || []) {
      seenW.add(id);
      let e = this.walkers.get(id);
      if (!e || e.seed !== seed) { // a new person (the same slot gets a new passer-by at the end of the street)
        if (e) { this.root.remove(e.obj); disposeOwned(e.obj); }
        e = this.makeCustomer(seed,false); e.basket.visible = false; e.seed = seed; e.kind = 'walker'; e.x = x; e.z = z; e.rot = rot; this.walkers.set(id, e);
      }
      e.fk = 'w:' + id; e.tx = x; e.tz = z; e.trot = rot; e.moving = !!moving; e.stun = !!stun; e.floor = 0;
      if (bag && !e.bag) { e.bag = freshBag(); e.bag.position.set(0, -0.2, 0.02); e.obj.userData.parts.handR.add(e.bag); } // shopped at FreshCo
      this.sample(e, x, z, rot, 0, now);
    }
    for (const [id, e] of this.walkers) if (!seenW.has(id)) { this.root.remove(e.obj); disposeOwned(e.obj); this.walkers.delete(id); }
  }

  setPlayerCarry(e, carry, cart = false) {
    const key = carry.join(',') + (cart ? '|cart' : '');
    if (key === e.carryKey) return;
    e.carryKey = key;
    e.carry.clear();
    if (cart) { // pushing a shopping cart with the boxes inside
      const c = makeCart(); c.position.set(0, 0, 0.78); e.carry.add(c);
      carry.forEach((pid, i) => { const b = carryModel(pid); b.scale.setScalar(0.8); b.position.set((i % 2 ? 0.11 : -0.11) * (carry.length > 1 ? 1 : 0), 0.53 + Math.floor(i / 2) * 0.3, 0.78 + (i % 2 ? -0.12 : 0.14)); e.carry.add(b); });
      return;
    }
    if (!carry.length) return;
    if (carry.length === 1) {
      // held in both hands in front of the body (the hands reach the sides of the box)
      const b = carryModel(carry[0]); b.position.set(0, carry[0].startsWith('f:') ? 0.6 : carry[0].includes(':') ? 0.94 : 0.82, carry[0].startsWith('f:') ? 0.62 : carry[0].includes(':') ? 0.36 : 0.4); e.carry.add(b);
    } else {
      const ht = makeHandTruck(); ht.position.set(0, 0, 0.5); e.carry.add(ht);
      carry.forEach((pid, i) => { const b = carryModel(pid); b.position.set(0, 0.06 + i * 0.37, 0.63); b.scale.setScalar(0.95); e.carry.add(b); });
    }
  }

  setDims(W, floors, viewFloor) { this.W = W; this.floors = floors; this.viewFloor = viewFloor; }
  place(e, scale = 1) {
    const y = heightAt(this.W || 12, this.floors || 1, e.floor || 0, e.x, e.z);
    e.obj.position.set(e.x, y + (e.jy || 0), e.z); e.obj.rotation.y = e.rot;
    e.obj.visible = !(y > 1.9 && (this.viewFloor || 0) < 1) && !(e.local && this.hideLocal);
    if (this.fallPose(e)) return;
    // a punched person staggers: the whole body sways for a moment
    if (e.stun) { const t = performance.now() / 160; e.obj.rotation.z = Math.sin(t) * 0.12; e.obj.rotation.x = Math.cos(t * 0.7) * 0.06; } else if (e.obj.rotation.z) { e.obj.rotation.z = 0; e.obj.rotation.x = 0; }
  }
  swing(id) { const e = this.players.get(id); if (e) e.swingT = 0.3; }
  // knocked down: tip over backwards along the push, lie on the floor, then get back up
  // fly: hit by a car, a somersault through the air first
  fall(who, id, dx, dz, ms = 2200, fly = false) {
    const n = Math.hypot(dx, dz) || 1;
    (this.falls ||= new Map()).set(`${who}:${id}`, { t0: performance.now(), dur: Math.max(900, ms || 2200), axis: new THREE.Vector3(dz / n, 0, -dx / n), fly });
  }
  fallPose(e) {
    const f = this.falls && e.fk && this.falls.get(e.fk);
    if (!f) { if (e.obj.userData.rag) e.obj.userData.rag = null; return false; }
    const t = performance.now() - f.t0;
    if (t > f.dur) { this.falls.delete(e.fk); e.obj.userData.rag = null; return false; }
    const down = 260, up = 650;
    const k = t < down ? 1 - (1 - t / down) ** 3 : t > f.dur - up ? 1 - (t - (f.dur - up)) / up : 1;
    // a little bounce when hitting the floor
    const bounce = t > down && t < down + 220 ? Math.sin((t - down) / 220 * Math.PI) * 0.06 : 0;
    const spin = f.fly && t < 720 ? (t / 720) * Math.PI * 2 : 0;
    FALL_Q.setFromAxisAngle(f.axis, k * Math.PI * 0.48 - bounce + spin);
    YAW_Q.setFromAxisAngle(UP, e.rot);
    e.obj.quaternion.copy(FALL_Q).multiply(YAW_Q);
    e.obj.position.y += k * 0.2; // the round body lies on its back
    e.obj.userData.rag = { k, t: t / 1000 }; // limbs go floppy like a rag doll (animateCharacter)
    return true;
  }
  // the baton sits in the right hand, pointing forward
  setBaton(e, on) {
    if (on && !e.batonObj) { e.batonObj = makeBaton(); e.batonObj.position.set(0, e.obj.userData.handY ?? -0.2, 0.03); e.obj.userData.parts.elbowR.add(e.batonObj); }
    if (e.batonObj) e.batonObj.visible = on;
    e.baton = on;
  }
  // ---- smooth movement: everyone is drawn a moment in the past, moving in straight lines between the
  // positions the server sent (no speeding up and slowing down between updates), facing where they walk
  sample(e, x, z, rot, f, now) {
    const b = e.buf ||= [];
    const last = b[b.length - 1];
    if (last && Math.hypot(x - last.x, z - last.z) > 3) { b.length = 0; e.x = x; e.z = z; e.rot = rot; e.vel = 0; } // jumped (end of the street, knocked away)
    b.push({ t: now, x, z, rot, f });
    if (b.length > 8) b.shift();
  }
  follow(e, now, dt, k) {
    const b = e.buf;
    if (!b || !b.length) { e.x += (e.tx - e.x) * k; e.z += (e.tz - e.z) * k; e.rot = lerpAngle(e.rot, e.trot, k); return; }
    const rt = this.latestSt != null ? this.clock : now - this.delay();
    while (b.length > 2 && b[1].t <= rt) b.shift();
    let x, z, rot, f;
    const a = b[0];
    if (b.length === 1 || rt <= a.t) ({ x, z, rot, f } = a);
    else {
      const c = b[1], t = Math.min(1.2, (rt - a.t) / Math.max(1, c.t - a.t)); // a little past the newest point, never far
      x = a.x + (c.x - a.x) * t; z = a.z + (c.z - a.z) * t; rot = c.rot; f = t < 0.5 ? a.f : c.f;
    }
    e.floor = f;
    this.motion(e, x, z, dt, b.length > 1, rot, k);
  }
  // move to (x, z); work out the real speed for the walk cycle and turn the body toward where it is going
  motion(e, x, z, dt, track = true, rot = null, k = 0.2) {
    const px = e.px ?? x, pz = e.pz ?? z, d = Math.hypot(x - px, z - pz);
    e.x = x; e.z = z; e.px = x; e.pz = z;
    if (dt > 0) {
      const inst = d > 2 ? 0 : d / dt;
      // Let feet settle quickly at a counter. Reset the gait on branch transfers.
        const previous=e.vel||0;
        e.vel=d>2 ? 0 : previous+(inst-previous)*(1-Math.exp(-dt*(inst<previous?18:11)));
    }
    // legs move while the drawn body moves (the server's moving flag arrives a moment before the body stops)
    if (track) { e.obj.userData.vel = e.vel; e.walking = e.vel > (e.walking ? .12 : .23); } else { delete e.obj.userData.vel; e.walking = undefined; }
    if (rot == null) return; // the local player turns itself
    if (e.vel > 0.35 && d > 1e-4 && d < 2) e.rot = turnToward(e.rot, Math.atan2(x - px, z - pz), (5.4+Math.min(4.6,e.vel*2.1))*dt);
    else e.rot = lerpAngle(e.rot, rot, k);
  }

  delay() { return Math.min(260, Math.max(70, (this.snapGap || 100) * 1.5)); }

  update(dt, local, camera) {
    if (camera) this.updateDetail(camera);
    const k = 1 - Math.exp(-dt * 12);
    const now = performance.now();
    // the frame time handed in is capped for the animations; movement uses the real time that passed
    const rdt = this.lastUpd != null ? Math.min(1, Math.max(0, (now - this.lastUpd) / 1000)) : dt; this.lastUpd = now;
    // the walk cycle runs on the same real time as the movement, so the planted feet keep up even at a low frame rate
    const adt = Math.min(0.25, rdt);
    if (this.latestSt != null) { // the playback clock runs in real time and is nudged to stay a little behind the newest update
      const target = this.latestSt - this.delay();
      this.clock = this.clock == null ? target : this.clock + rdt * 1000;
      const diff = target - this.clock;
      if (Math.abs(diff) > 700) this.clock = target; else this.clock += diff * Math.min(1, rdt * 2.5);
    }
    for (const [id, e] of this.players) {
      if (e.local && local) { e.x = local.x; e.z = local.z; e.rot = local.rot; e.moving = local.moving; e.floor = local.floor; e.jy = local.jy || 0; }
      else this.follow(e, now, rdt, k);
      if (e.local && local) this.motion(e, e.x, e.z, rdt, true);
      this.place(e);
      const carrying = e.carryList && e.carryList.length;
      const pose = e.station ? 'work' : e.cartOn ? 'cart' : carrying > 1 ? 'truck' : carrying ? 'carry' : (e.gesture && !e.moving) ? GESTURES[e.gesture] || 'walk' : 'walk';
      animateCharacter(e.obj, adt, e.walking ?? e.moving, pose, 1.1);
      if (e.swingT > 0) { e.swingT -= dt; const P = e.obj.userData.parts; P.armR.rotation.x = -1.6 - Math.sin((0.3 - e.swingT) / 0.3 * Math.PI) * 0.6; P.armR.rotation.z = 0.2; }
      else if (e.baton && !carrying) { const P = e.obj.userData.parts; P.armR.rotation.x = -0.45; P.elbowR.rotation.x = -0.7; } // baton held ready
      if (e.stun) { const P = e.obj.userData.parts; P.head.rotation.z = Math.sin(performance.now() / 150) * 0.15; }
      settleMarketPose(e.obj);
      e.tag.visible = !e.local;
    }
    for (const e of this.walkers.values()) {
      this.follow(e, now, rdt, k);
      this.place(e);
      animateCharacter(e.obj, adt, e.walking ?? e.moving, 'walk', 0.9);
      settleMarketPose(e.obj);
    }
    for (const e of this.customers.values()) {
      this.follow(e, now, rdt, k);
      this.place(e);
      animateCharacter(e.obj, adt, e.walking ?? e.moving, e.cart ? 'cart' : 'basket', 0.85);
      this.updatePickup(e,adt);
      if (e.upset) { const P = e.obj.userData.parts; P.head.rotation.y = Math.sin(performance.now() / 110) * 0.35; }
      settleMarketPose(e.obj);
    }
    for (const e of this.staff.values()) {
      this.follow(e, now, rdt, k);
      this.place(e);
      const sst = e.state, still = !(e.walking ?? e.moving);
      const pose = sst === 'stocking' ? 'stock' : sst === 'clearing' || sst === 'taking' ? 'take' : sst === 'cutting' ? (e.role === 'deli' ? 'slice' : 'chop')
        : sst === 'scan' || sst === 'pay' ? sst : e.carryPid ? 'carry' : sst === 'cleaning' ? 'clean'
        : sst === 'working' && still ? (e.role === 'guard' ? 'guard' : e.role === 'stocker' ? 'walk' : 'till') : e.mop ? 'mop' : 'walk';
      // a detailed member of staff standing at their post plays their own Work clip (scanning, mopping, keeping watch...)
      if (marketWork(e.obj, adt, still && !e.carryPid && WORK_CLIP.has(pose))) continue;
      animateCharacter(e.obj, adt, e.walking ?? e.moving, pose, 1);
      settleMarketPose(e.obj);
      // stocking: the box is put down on the floor by their left foot while they fill the shelf
      if (pose === 'stock') e.carry.position.set(0.4, -0.7, 0.05); else if (e.carry.position.y) e.carry.position.set(0, 0, 0);
      if (e.mop) { // the handle keeps leaning forward to the floor whatever the arm does
        const P = e.obj.userData.parts;
        e.mop.rotation.x = -0.62 - P.armR.rotation.x - P.elbowR.rotation.x - P.torso.rotation.x;
        e.mop.rotation.z = (e.obj.userData.mopSway || 0) * 0.3;
      }
    }
    for (const e of this.pigeons.values()) {
      e.t += dt;
      const dx = e.tx - e.x, dz = e.tz - e.z;
      e.x += dx * k; e.z += dz * k;
      e.obj.position.set(e.x, 1.2 + Math.sin(e.t * 3) * 0.4, e.z);
      if (Math.abs(dx) + Math.abs(dz) > 0.01) e.obj.rotation.y = Math.atan2(dx, dz);
      const flap = Math.sin(e.t * 25) * 0.7;
      e.obj.userData.wings[0].rotation.z = flap; e.obj.userData.wings[1].rotation.z = -flap;
    }
  }

  positions() {
    const out = [];
    for (const m of [this.players, this.customers, this.staff, this.walkers]) for (const e of m.values()) out.push(e);
    return out;
  }
}
