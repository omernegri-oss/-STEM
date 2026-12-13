// Shared walking for shoppers and staff: smooth turns, a short speed-up when setting off, rounded corners,
// and stepping aside for people in the way (everyone passes on the same side, like on a pavement).

const TURN = 9;        // radians per second
const ACCEL = 3.2;     // reaches walking speed in about a third of a second
const LOOK = 0.95;     // how far ahead someone in the way is noticed (m)

export function turnToward(a, b, max) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + Math.max(-max, Math.min(max, d));
}

// people near `e` on the same floor (shoppers, staff at work and players)
function* others(game, e) {
  const f = e.floor || 0;
  for (const o of game.customers) if (o !== e && (o.floor || 0) === f) yield o;
  for (const o of game.s.staff) if (o !== e && o.present && (o.floor || 0) === f) yield o;
  for (const o of game.players.values()) if (o !== e && (o.floor || 0) === f) yield o;
}

// a sideways nudge away from whoever is just ahead (0 when the way is clear), and how close the nearest person
// straight ahead is (to slow down behind them instead of walking through them)
function sidestep(game, e, ux, uz) {
  let sx = 0, sz = 0, block = Infinity;
  for (const o of others(game, e)) {
    const dx = o.x - e.x, dz = o.z - e.z;
    if (Math.abs(dx) > LOOK || Math.abs(dz) > LOOK) continue;
    const d = Math.hypot(dx, dz); if (d < 0.01 || d > LOOK) continue;
    const fwd = dx * ux + dz * uz, ahead = fwd / d; if (ahead < 0.25) continue;
    // keep right of them; if they are already on that side, go round the other way
    const side = dx * -uz + dz * ux, s = side > 0.12 ? -1 : 1;
    const w = (1 - d / LOOK) * ahead * 1.1;
    sx += -uz * s * w; sz += ux * s * w;
    if (Math.abs(side) < 0.42) block = Math.min(block, fwd);
  }
  return [sx, sz, block];
}

// Walk along a list of [x, z, floor] waypoints at speed `sp`. Returns true once the list is empty.
export function stepAlong(game, e, list, sp, dt) {
  if (!list || !list.length) { e.moving = false; e.v = 0; return true; }
  e.v = Math.min(sp, (e.moving ? (e.v ?? sp) : 0) + sp * ACCEL * dt);
  let step = e.v * dt;
  // round the corners: head for the next waypoint a little before reaching this one
  while (list.length > 1 && Math.hypot(list[0][0] - e.x, list[0][1] - e.z) < 0.22 && (list[1][2] ?? e.floor) === (list[0][2] ?? e.floor)) {
    if (list[0][2] !== undefined) e.floor = list[0][2];
    list.shift();
  }
  const [tx, tz, tf] = list[0];
  const dx = tx - e.x, dz = tz - e.z, d = Math.hypot(dx, dz);
  if (d <= step) {
    e.x = tx; e.z = tz; if (tf !== undefined) e.floor = tf; list.shift();
    e.moving = true;
    return !list.length;
  }
  let ux = dx / d, uz = dz / d;
  // step aside for people ahead, but not on the last stretch (queues and counters need the exact spot)
  const g = game.gridOf(e.floor || 0);
  if (d + (list.length > 1 ? 1 : 0) > 0.9) {
    const [sx, sz, block] = sidestep(game, e, ux, uz);
    let turned = false;
    if (sx || sz) {
      let ax = ux + sx, az = uz + sz; const l = Math.hypot(ax, az) || 1; ax /= l; az /= l;
      const nx = e.x + ax * step, nz = e.z + az * step;
      const inside = nz < game.s.d || (e.floor || 0) > 0;
      if (ax * ux + az * uz > 0.3 && (!inside || !g.isBlocked(Math.floor(nx), Math.floor(nz)))) { ux = ax; uz = az; turned = true; }
    }
    // no room to step round (a shelf on that side): ease off behind them rather than walk through them
    if (!turned && block < 0.75) { const k = Math.max(0.2, (block - 0.3) / 0.45); step *= k; e.v *= Math.max(0.5, k); }
  }
  e.x += ux * step; e.z += uz * step;
  e.rot = turnToward(e.rot || 0, Math.atan2(ux, uz), TURN * dt);
  e.moving = true;
  return false;
}
