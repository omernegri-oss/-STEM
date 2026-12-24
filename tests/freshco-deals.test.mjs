// FreshCo across the park: all six cases (right-hand aisle flour/sugar/oil, left-hand pasta/rice/beans),
// the daily deal (20% off, a different case each day) and prices following the rival's price level.
import { Game } from '../server/game.js';
import assert from 'node:assert/strict';
import { PRODUCT_MAP } from '../shared/data.js';
import { freshOffer, FRESH_CASES } from '../shared/grid.js';

const g0 = new Game('FRESH'), W = g0.s.w, D = g0.s.d, X = Math.floor(W / 2);
const spot = (i) => ({ x: i < 3 ? X : X - 0.5, z: D + 30.5 + (i % 3) });
// every case is reachable and sells what the sign says
FRESH_CASES.forEach(([pid], i) => { const s = spot(i), o = freshOffer(W, D, s.x, s.z, 0, 0, 98); assert.equal(o?.pid, pid, `case ${i}`); });
// nothing off the aisle, upstairs or across the road
assert.equal(freshOffer(W, D, X + 3, D + 31, 0), null);
assert.equal(freshOffer(W, D, X, D + 31, 1), null);
assert.equal(freshOffer(W, D, X, D + 10, 0), null);
// one deal a day, on a different case each day, 20% off; the other five at the full price
for (let day = 0; day < 12; day++) {
  const offers = FRESH_CASES.map((_, i) => freshOffer(W, D, spot(i).x, spot(i).z, 0, day, 98));
  const deals = offers.filter(o => o.deal);
  assert.equal(deals.length, 1, `day ${day}`);
  assert.equal(deals[0].pid, FRESH_CASES[(day + 2) % 6][0]);
  offers.forEach((o, i) => assert.equal(o.total, o.deal ? Math.round(FRESH_CASES[i][1] * 0.8) : FRESH_CASES[i][1]));
}
// the rival's price level moves FreshCo's prices
const cheap = freshOffer(W, D, X, D + 32.5, 0, 1, 85), dear = freshOffer(W, D, X, D + 32.5, 0, 1, 105);
assert(cheap.total < dear.total, 'cheaper rival, cheaper oil');
assert.equal(dear.total, Math.round(52 * 105 / 98));
// buying in the game charges the offer the player saw (deal included) and hands over a full box
for (const [i, day] of [[3, 1], [4, 1], [5, 1], [0, 4]]) {
  const g = new Game('FRESH'), s = g.s; s.phase = 'prep'; s.cash = 200; s.day = day;
  const { x, z } = spot(i), p = { id: 1, x, z, floor: 0, carry: [] };
  const want = freshOffer(s.w, s.d, x, z, 0, s.day, s.rivalPrice);
  assert.equal(g.act(p, { a: 'freshBuy', pid: want.pid, total: 0, qty: 999 }), true, FRESH_CASES[i][0]);
  assert.equal(s.cash, 200 - want.total);
  assert.equal(p.carry[0].pid, want.pid); assert.equal(p.carry[0].qty, PRODUCT_MAP[want.pid].box);
  console.log(want.pid, want.deal ? 'deal' : 'full', want.total, 'PASS');
}
console.log('✅ FreshCo deals test passed');
