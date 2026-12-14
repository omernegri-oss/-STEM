// Life around the store: cars driving both ways on the road, each with a driver (they stop for people in their
// lane and queue behind a parked delivery truck; wheels turn, noses dip and brake lights come on when they
// brake, lamps glow at night) and a few birds circling over the street. Each computer runs its own traffic.
// The cars are solid (`boxes`), and they don't always stop for you: about half the time a driver doesn't see you,
// honks too late and knocks you flying (`onHit`; the game tells the server, so everyone sees you fly and fall).
import * as THREE from 'three';
import { makeCar, driveVehicle, carBrakes, setStreetNight, CAR_KINDS as KINDS } from './street.js';
import { play } from './audio.js';

const COLORS = [0xc7cacd, 0x1c1f22, 0xf2f2f0, 0x3d4b5c, 0x7a1e1e, 0x5d6166, 0x2f4f3a, 0x8a7458, 0xb3121b, 0x1d3f8f, 0xe8b70f];

function makeBird() {
  const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.8, side: THREE.DoubleSide });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), m); body.scale.set(0.7, 0.6, 1.6); g.add(body);
  const wingGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0.08), new THREE.Vector3(0.42, 0, -0.02), new THREE.Vector3(0, 0, -0.1)]);
  wingGeo.computeVertexNormals();
  const wl = new THREE.Mesh(wingGeo, m), wr = new THREE.Mesh(wingGeo, m); wr.scale.x = -1;
  g.add(wl, wr); g.userData.wings = [wl, wr];
  return g;
}

export class Traffic {
  constructor(scene) { this.root = new THREE.Group(); scene.add(this.root); this.cars = []; this.birds = []; this.boxes = []; this.key = ''; }

  build(W, D) {
    this.root.clear(); this.cars = []; this.birds = []; this.boxes = [];
    this.W = W; this.D = D; this.x0 = -70; this.x1 = W + 70;
    let s = 99; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    // two lanes: towards +x on the store side, towards -x on the far side
    for (const [lane, dir, n] of [[D + 6.85, 1, 3], [D + 10.35, -1, 3]]) {
      for (let i = 0; i < n; i++) {
        const obj = makeCar(COLORS[Math.floor(r() * COLORS.length)], KINDS[Math.floor(r() * KINDS.length)], { live: true, seed: Math.floor(r() * 1e6) });
        obj.rotation.y = dir > 0 ? Math.PI : 0; // the car's front is its -x end
        this.root.add(obj);
        const cruise = 7 + r() * 4;
        const box = { x: 0, z: lane, hx: obj.userData.vehicle.len / 2 + 0.05, hz: 0.93 };
        this.boxes.push(box);
        this.cars.push({ obj, lane, dir, x: this.x0 + (i + r() * 0.5) * (this.x1 - this.x0) / n, v: cruise, cruise, box, hold: 0 });
      }
    }
    for (let i = 0; i < 7; i++) {
      const obj = makeBird(); this.root.add(obj);
      this.birds.push({ obj, a: r() * Math.PI * 2, rad: 18 + r() * 22, h: 13 + r() * 9, w: (0.12 + r() * 0.1) * (r() < 0.5 ? 1 : -1), flap: r() * 6, glide: 0, cx: W / 2 + (r() - 0.5) * 30, cz: D + 6 + (r() - 0.5) * 24 });
    }
  }

  // people: [{x, z}] of everyone who could be standing on the road; opts.night 0..1;
  // opts.obstacles: [{x, z, half}] other vehicles (the delivery truck), half = half its length;
  // opts.me: the player at this computer (cars only sometimes stop for them), opts.onHit(car) when a car hits them
  update(dt, W, D, people, { night = 0, obstacles = [], me = null, onHit = null } = {}) {
    const key = W + 'x' + D;
    if (key !== this.key) { this.key = key; this.build(W, D); }
    setStreetNight(night);
    for (const c of this.cars) {
      // the nearest person, car or truck ahead in this lane: slow down, stop about two metres before them
      let gap = Infinity, meAhead = false;
      for (const p of people) if (Math.abs(p.z - c.lane) < 1.4) {
        const d = (p.x - c.x) * c.dir;
        if (p === me && d > 0 && d < 30) {
          meAhead = true;
          if (c.yieldMe == null) c.yieldMe = Math.random() < 0.5 || me.stunned; // decided once each time you step out
          if (!c.yieldMe) { if (d < 13 && !c.honked) { c.honked = true; play('honk', c.x, c.lane); } continue; }
        }
        if (d > 0 && d < gap) gap = d;
      }
      if (!meAhead) { c.yieldMe = null; c.honked = false; }
      for (const o of this.cars) if (o !== c && o.lane === c.lane) { const d = (o.x - c.x) * c.dir; if (d > 0 && d - 5 < gap) gap = d - 5; }
      for (const o of obstacles) if (Math.abs(o.z - c.lane) < 2.4) { const d = (o.x - c.x) * c.dir - o.half - 0.6; if (d > -3 && d < gap) gap = Math.max(0, d); }
      if (c.hold > 0) { c.hold -= dt; gap = 0; } // the driver stopped after hitting someone
      const want = gap < 3.2 ? 0 : gap < 14 ? c.cruise * (gap - 3.2) / 10.8 : c.cruise;
      const v0 = c.v;
      c.v += Math.max(-9 * dt, Math.min(3 * dt, want - c.v));
      c.x += c.dir * c.v * dt;
      let wrapped = false;
      if (c.dir > 0 && c.x > this.x1) { c.x = this.x0; wrapped = true; }
      if (c.dir < 0 && c.x < this.x0) { c.x = this.x1; wrapped = true; }
      c.obj.position.set(c.x, 0, c.lane); c.box.x = c.x;
      // hit: you are in front of a car (or by its front half) still going at some speed
      if (me && onHit && c.v > 2.2 && !me.stunned && (me.floor || 0) === 0 && (me.jy || 0) < 0.6) {
        const along = (me.x - c.x) * c.dir, side = me.z - c.lane;
        if (Math.abs(side) < c.box.hz + 0.3 && along > 0 && along < c.box.hx + 0.32) { onHit(c); c.hold = 2.5; c.v = Math.min(c.v, 1.5); }
      }
      const accel = dt > 0 && !wrapped ? (c.v - v0) / dt : 0;
      c.acc = (c.acc || 0) + (accel - (c.acc || 0)) * Math.min(1, dt * 8);
      driveVehicle(c.obj, { ds: c.v * dt, accel: c.acc, dt });
      // brake lights: while slowing down and while standing in a queue
      carBrakes(c.obj, c.acc < -0.6 || (c.v < 0.4 && want < 0.5));
    }
    for (const b of this.birds) {
      b.a += b.w * dt;
      b.flap += dt * (b.glide > 0 ? 0 : 14); b.glide -= dt;
      if (b.glide < -2 - Math.random() * 3) b.glide = 1 + Math.random() * 2; // flap a while, glide a while
      const x = b.cx + Math.cos(b.a) * b.rad, z = b.cz + Math.sin(b.a) * b.rad, y = b.h + Math.sin(b.a * 3) * 0.8;
      b.obj.position.set(x, y, z);
      const sg = Math.sign(b.w); b.obj.rotation.y = Math.atan2(-Math.sin(b.a) * sg, Math.cos(b.a) * sg); // face along the circle
      const wing = b.glide > 0 ? 0.08 : Math.sin(b.flap) * 0.7;
      b.obj.userData.wings[0].rotation.z = wing; b.obj.userData.wings[1].rotation.z = -wing;
    }
  }
}
