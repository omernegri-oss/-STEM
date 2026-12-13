// Transient visual effects: floating money text, sparkles, confetti, pings, delivery trucks.
import * as THREE from 'three';
import { makeSprite, mat, UNIT_GEOS, disposeOwned } from './models.js';
import { makeDeliveryTruck, driveVehicle } from './street.js';
import { SUPPLIER_MAP } from '/shared/data.js';

const SUP_COLORS = { pantry: 0xf59e0b, dairy: 0x38bdf8, green: 0x16a34a, polar: 0x6366f1, prime: 0xdc2626, bella: 0x15803d, express: 0xec4899, mega: 0x475569 };

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.items = [];
    this.trucks = [];
    this.partGeo = new THREE.BoxGeometry(0.08, 0.08, 0.02);
  }
  float(text, x, z, color = '#16a34a', y = 1.8) {
    const s = makeSprite(text, 0.36, { bg: null, color, size: 54 });
    s.position.set(x, y, z); s.material.depthTest = false;
    this.scene.add(s);
    this.items.push({ obj: s, t: 0, life: 1.6, vy: 0.9, kind: 'float' });
  }
  burst(x, y, z, n = 14, colors = [0xfacc15, 0xf97316, 0xec4899, 0x22c55e, 0x3b82f6], speed = 3) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(this.partGeo, mat(colors[i % colors.length]));
      m.position.set(x, y, z);
      const a = Math.random() * Math.PI * 2, u = Math.random();
      this.scene.add(m);
      this.items.push({ obj: m, t: 0, life: 1.2 + Math.random() * 0.5, v: new THREE.Vector3(Math.cos(a) * speed * u, 2 + Math.random() * speed, Math.sin(a) * speed * u), spin: Math.random() * 10, kind: 'part' });
    }
  }
  // products hop from a carried box onto the shelf
  fly(shape, color, from, to, n = 2) {
    for (let i = 0; i < Math.min(4, n); i++) {
      const m = new THREE.Mesh(UNIT_GEOS[shape] || UNIT_GEOS.box, mat(color));
      const yb = from.y || 0;
      m.position.set(from.x, yb + 1.1, from.z); m.visible = false; this.scene.add(m);
      this.items.push({ obj: m, t: -i * 0.07, life: 0.38, kind: 'fly', from: new THREE.Vector3(from.x, yb + 1.1, from.z), to: new THREE.Vector3(to.x + (Math.random() - 0.5) * 0.8, yb + 0.6 + Math.random() * 0.9, to.z + (Math.random() - 0.5) * 0.3) });
    }
  }
  sparkle(x, z) { this.burst(x, 0.3, z, 8, [0xffffff, 0x7dd3fc, 0xfef08a], 1.5); }
  ping(x, z, color, name) {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.45, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(color), transparent: true, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05; ring.userData.owned = ring.userData.ownGeo = true; g.add(ring);
    const pin = makeSprite('▼  ' + name, 0.22, { bg: 'rgba(17,20,24,0.78)', color: '#f4f6f2', size: 40, radius: 8, font: 'Barlow', weight: 600 }); pin.position.y = 1.4; pin.material.depthTest = false; g.add(pin);
    g.position.set(x, 0, z); this.scene.add(g);
    this.items.push({ obj: g, ring, t: 0, life: 4, kind: 'ping' });
  }
  // A supplier's truck comes down the near lane, swings its nose out past the loading zone, backs in with its
  // reversing lamps on, opens the roll-up door with the hazard lights blinking, then pulls out and drives off.
  truck(padX, padZ, supplier) {
    const sup = SUPPLIER_MAP[supplier];
    const obj = makeDeliveryTruck(SUP_COLORS[supplier] || 0xf97316, sup ? `${sup.icon} ${sup.name}` : '');
    const L = padZ + 4.85, D = padZ - 2, park = [padX, D + 5.5]; // L: near lane centre; parked with the back of the box over the pad
    const segs = [
      { path: route([[padX - 30, L], [padX - 2, L]], bezier([padX - 2, L], [padX + 1.6, L], [padX + 3.6, D + 7.85], [padX + 5, D + 9.0])), dir: 1, vs: 8, vmax: 8, ve: 0, a: 2, b: 2.2, lane: true },
      { wait: 0.7 },
      { path: route(bezier([padX + 5, D + 9.0], [padX + 3.5, D + 7.7], [park[0], park[1] + 2.4], park)), dir: -1, vmax: 1.6, ve: 0, a: 0.9, b: 1.0 },
      { wait: 4.2, door: true },
      { path: route(bezier(park, [park[0], park[1] + 2.6], [padX + 2.6, L], [padX + 6, L]), [[padX + 6, L], [padX + 75, L]]), dir: 1, vmax: 10, ve: 10, a: 1.8, b: 2, lane: true },
    ];
    obj.position.set(segs[0].path.pts[0][0], 0, L);
    this.scene.add(obj);
    this.trucks.push({ obj, t: 0, segs, i: 0, s: 0, v: segs[0].vs, w: 0, door: 0, x: obj.position.x, z: L });
  }
  // where the trucks are, for the cars on the road to queue behind
  obstacles() { return this.trucks.map(tr => ({ x: tr.obj.position.x, z: tr.obj.position.z, half: 3.0 })); }
  stepTruck(tr, dt, cars) {
    const V = tr.obj.userData.vehicle, seg = tr.segs[tr.i];
    let ds = 0, braking = false, reversing = false, steer = 0;
    if (!seg) return true;
    if (seg.wait !== undefined) {
      tr.w += dt; braking = true;
      if (seg.door) tr.door = Math.min(1, Math.max(0, Math.min(tr.w / 0.9, (seg.wait - tr.w) / 0.9)));
      if (tr.w >= seg.wait) { tr.i++; tr.w = 0; tr.s = 0; tr.door = 0; }
    } else {
      const P = seg.path, left = P.len - tr.s;
      let target = Math.min(seg.vmax, Math.sqrt(seg.ve * seg.ve + 2 * seg.b * Math.max(0, left)));
      if (seg.lane && cars) { // keep a distance behind cars in the same lane
        const h = tr.obj.position;
        for (const c of cars) if (c.dir > 0 && Math.abs(c.lane - h.z) < 1.6) { const gap = c.x - h.x - 5.2; if (gap > -1 && gap < 30) target = Math.min(target, Math.max(0, (gap - 1) * 0.6)); }
      }
      const v0 = tr.v;
      tr.v = target > tr.v ? Math.min(target, tr.v + seg.a * dt) : Math.max(target, tr.v - Math.max(seg.b, 4) * dt);
      ds = Math.min(tr.v * dt, left); tr.s += ds;
      braking = tr.v < v0 - 1e-4 || (tr.v < 0.05 && target < 0.05);
      tr.acc = (tr.acc || 0) + (((tr.v - v0) / Math.max(dt, 1e-3)) * seg.dir - (tr.acc || 0)) * Math.min(1, dt * 8);
      const p = pathAt(P, tr.s), h = headingAt(P, tr.s);
      let dh = headingAt(P, tr.s + 0.4) - headingAt(P, tr.s - 0.4); dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      const curv = dh / Math.max(0.05, Math.min(P.len, tr.s + 0.4) - Math.max(0, tr.s - 0.4));
      steer = -Math.atan(4.0 * curv * seg.dir); steer = Math.max(-0.6, Math.min(0.6, steer));
      tr.obj.position.set(p.x, 0, p.z);
      tr.obj.rotation.y = -(seg.dir > 0 ? h : h + Math.PI);
      reversing = seg.dir < 0;
      ds *= seg.dir;
      if (left - ds * seg.dir <= 1e-3 && (seg.ve > 0 || tr.v < 0.02 || left < 0.01)) { tr.i++; tr.s = 0; }
    }
    driveVehicle(tr.obj, { ds, steer: seg.wait !== undefined ? undefined : steer, accel: tr.acc || 0, dt });
    // lamps: brake, reversing, hazard lights while stopped at the pad; the roll-up door
    V.brakeMat.emissiveIntensity = braking ? 2.6 : 0.35;
    V.revMat.emissiveIntensity = reversing ? 2.2 : 0;
    const hazard = seg.wait !== undefined || reversing;
    V.blinkMat.emissiveIntensity = hazard && (tr.t % 0.8) < 0.4 ? 3 : 0.1;
    V.door.children[0].scale.y = 1 - tr.door * 0.93; V.door.children[0].position.y = 0;
    return tr.i >= tr.segs.length;
  }
  update(dt) {
    for (const it of this.items) {
      it.t += dt;
      const k = it.t / it.life;
      if (it.kind === 'float') { it.obj.position.y += it.vy * dt; it.obj.material.opacity = 1 - Math.max(0, k - 0.6) / 0.4; }
      else if (it.kind === 'part') {
        it.v.y -= 9 * dt; it.obj.position.addScaledVector(it.v, dt);
        if (it.obj.position.y < 0.02) { it.obj.position.y = 0.02; it.v.multiplyScalar(0.3); }
        it.obj.rotation.x += it.spin * dt; it.obj.rotation.y += it.spin * dt;
      } else if (it.kind === 'fly') {
        const k2 = Math.max(0, Math.min(1, it.t / it.life)); it.obj.visible = it.t >= 0;
        it.obj.position.lerpVectors(it.from, it.to, k2); it.obj.position.y += Math.sin(k2 * Math.PI) * 0.6; it.obj.rotation.y = k2 * 6;
      } else if (it.kind === 'ping') { const s = 1 + (it.t * 2 % 1) * 1.5; it.ring.scale.set(s, s, s); it.ring.material.opacity = 1 - (it.t * 2 % 1); }
    }
    this.items = this.items.filter(it => { if (it.t >= it.life) { this.scene.remove(it.obj); disposeOwned(it.obj); return false; } return true; });
    for (const tr of this.trucks) { tr.t += dt; tr.done = this.stepTruck(tr, Math.min(dt, 0.1), this.cars ? this.cars() : null); }
    this.trucks = this.trucks.filter(tr => { if (tr.done || tr.t > 60) { this.scene.remove(tr.obj); disposeOwned(tr.obj); return false; } return true; });
  }
}

// ---- paths for the truck: polylines measured by length, with the heading along them
function bezier(p0, p1, p2, p3, n = 28) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    out.push([a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]]);
  }
  return out;
}
function route(...parts) {
  const pts = [];
  for (const part of parts) for (const p of part) { const q = pts[pts.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6) pts.push(p); }
  const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, cum, len: cum[cum.length - 1] };
}
function pathAt(P, s) {
  const { pts, cum } = P; s = Math.max(0, Math.min(P.len, s));
  let i = 1; while (i < pts.length - 1 && cum[i] < s) i++;
  const a = pts[i - 1], b = pts[i], t = (s - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1);
  return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t };
}
// heading along the path, smoothed over half a metre so the truck turns smoothly between the polyline's points
function headingAt(P, s) {
  const s0 = Math.max(0, Math.min(P.len - 0.6, s - 0.3)), a = pathAt(P, s0), b = pathAt(P, s0 + 0.6);
  return Math.atan2(b.z - a.z, b.x - a.x);
}
