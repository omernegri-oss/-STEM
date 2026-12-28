// Headless simulation test: drives the authoritative Game through the full new-player flow without a browser.
import assert from 'node:assert/strict';
import { Game } from '../server/game.js';
import { spawnCustomer } from '../server/customers.js';
import { FURNITURE, PRODUCT_MAP, MAX_CUSTOMERS, licenseCost, priceLimits, EXPANSIONS, ROLES, STARTING_CASH } from '../shared/data.js';

const FURNITURE_TEMP = (f) => FURNITURE[f.type].temp;
const fx = [];
const g = new Game('TEST1', null, { fx: m => fx.push(m), isNameTaken: () => false, save: () => {} });
const p = { id: 1, name: 'Tester', x: 6, z: 7, rot: 0, carry: [], station: null, floor: 0 };
g.players.set(1, p);
const act = (m) => g.act(p, m);
const lastErr = () => fx.filter(f => f.k === 'err').map(f => f.text).at(-1);
const tickFor = (sec, dt = 0.05) => { for (let t = 0; t < sec; t += dt) g.tick(dt); };
const at = (x, z, rot = 0) => { p.x = x; p.z = z; p.rot = rot; };
const computer = () => g.s.furniture.find(f => f.type === 'computer');
const atComputer = () => { const c = computer(); at(c.x + 1.5, c.z + 1); };

// --- start: empty store with a computer + checkout, $400, flour/oil/sugar licensed
assert.equal(g.s.cash, STARTING_CASH);
assert.deepEqual(g.s.furniture.map(f => f.type).sort(), ['checkout', 'computer']);
assert.ok(g.s.licenses.includes('flour') && g.s.licenses.includes('sugar') && g.s.licenses.includes('oil'));
act({ a: 'nameDraft', name: 'Test Mart' }); act({ a: 'nameVote' });
assert.equal(g.s.phase, 'prep');

// --- the computer is the only place to buy things
at(9, 2);
assert.equal(act({ a: 'buyFurniture', type: 'shelf' }), false); assert.match(lastErr(), /computer/);
atComputer();
assert.ok(act({ a: 'buyFurniture', type: 'shelf' }), 'buy shelf ' + lastErr());
assert.ok(act({ a: 'order', supplier: 'pantry', items: [{ pid: 'flour', boxes: 1 }, { pid: 'sugar', boxes: 1 }] }), 'order ' + lastErr());
assert.equal(act({ a: 'order', supplier: 'dairy', items: [{ pid: 'milk', boxes: 1 }] }), false, 'milk needs a license');
assert.match(lastErr(), /Unlock/);
console.log('cash after shelf + flour + sugar:', g.s.cash);
assert.ok(g.s.cash >= 0 && g.s.cash < STARTING_CASH, 'the starting money covers a shelf and a few boxes');
assert.equal(act({ a: 'license', pid: 'coffee' }), false, 'coffee is level 2'); assert.ok(licenseCost(PRODUCT_MAP.milk) >= 50 && licenseCost(PRODUCT_MAP.wine) <= 200);

// --- price limits
assert.ok(act({ a: 'setPrice', pid: 'flour', price: 100 }));
assert.equal(g.s.prices.flour, priceLimits(PRODUCT_MAP.flour)[1]);
assert.ok(act({ a: 'setPrice', pid: 'flour', price: 0.01 }));
assert.equal(g.s.prices.flour, priceLimits(PRODUCT_MAP.flour)[0]);
act({ a: 'setPrice', pid: 'flour', price: 2.5 });

// --- deliveries: furniture arrives in a box that you carry and place
tickFor(45);
assert.equal(g.s.orders.length, 0);
const fbox = g.s.boxes.find(b => b.ftype === 'shelf'); assert.ok(fbox, 'furniture box delivered');
assert.ok(fx.some(f => f.k === 'delivery'));
assert.equal(act({ a: 'place', x: 2, z: 1, rot: 0 }), false, 'cannot place without carrying the box');
at(fbox.x, fbox.z); assert.ok(act({ a: 'pickup', id: fbox.id }), 'pickup furniture box ' + lastErr());
assert.ok(act({ a: 'place', x: 2, z: 1, rot: 0 }), 'place from box ' + lastErr());
const shelf = g.s.furniture.find(f => f.type === 'shelf');
for (const b of g.s.boxes.filter(b => b.pid)) {
  at(b.x, b.z); assert.ok(act({ a: 'pickup', id: b.id }));
  at(3, 2.5, Math.PI); let guard = 0; while (p.carry.length && guard++ < 10) act({ a: 'stock', id: shelf.id, n: 6 });
}
assert.equal(shelf.slots.filter(s => s.qty).length, 2, 'flour and sugar on the shelf');
// holding E sends one more press after the box empties: that one is ignored without an error message
{ const n0 = fx.filter(f => f.k === 'err').length;
  assert.equal(act({ a: 'stock', id: shelf.id, n: 3 }), false);
  assert.equal(fx.filter(f => f.k === 'err').length, n0, 'no "Pick up a product box first." right after emptying a box');
  p.emptiedT = Date.now() - 30000; act({ a: 'stock', id: shelf.id, n: 3 }); assert.match(lastErr(), /Pick up a product box/, 'later it still explains'); }

// --- open, run the register by hand
const chk = g.s.furniture.find(f => f.type === 'checkout');
at(chk._back[0] + 0.5, chk._back[1] + 0.5);
assert.ok(act({ a: 'station', id: chk.id }));
g.s.lastBillDay = 1 - 7; // as if a week had passed: the bill comes tonight, so this flow can pay it
assert.ok(act({ a: 'open' }));
act({ a: 'speed', v: 3 });
let maxC = 0; const payChecks = {};
for (let i = 0; i < 20 * 260 && g.s.phase !== 'report'; i++) {
  g.tick(0.05);
  maxC = Math.max(maxC, g.customers.length);
  const c = g.customerAtRegister(chk);
  if (c) {
    if (c.scanned < c.basket.length) { act({ a: 'work' }); continue; }
    const owed = Math.round((c.tendered - c.due) * 100) / 100;
    if (c.payBy === 'cash') {
      assert.ok(c.tendered >= c.due, 'cash covers the total');
      if (!payChecks.cashShort && owed > 0) {
        payChecks.cashShort = true;
        assert.equal(act({ a: 'payCash', change: owed - 0.01 }), false, 'too little change is refused'); assert.match(lastErr(), /not enough change/);
        assert.equal(act({ a: 'payCard', amount: c.due }), false, 'a cash customer does not pay by card');
      }
      if (!payChecks.cashOver && owed > 0 && payChecks.cashShort) {
        payChecks.cashOver = true; const before = g.s.cash;
        assert.ok(act({ a: 'payCash', change: owed + 1 }), 'too much change is accepted');
        assert.ok(Math.abs(g.s.cash - before - (c.due - 1)) < 0.011, 'the extra change is lost');
        continue;
      }
      act({ a: 'payCash', change: owed });
    } else {
      if (!payChecks.card) {
        payChecks.card = true;
        assert.equal(act({ a: 'payCard', amount: c.due + 1 }), false, 'wrong card amount is refused'); assert.match(lastErr(), /not paying/);
        assert.equal(act({ a: 'payCash', change: 0 }), false, 'a card customer does not pay cash');
      }
      assert.ok(act({ a: 'payCard', amount: c.due }), 'right card amount accepted ' + lastErr());
    }
  }
}
console.log('payment checks', payChecks);
assert.ok(payChecks.card && payChecks.cashShort && payChecks.cashOver, 'cash and card customers both came to the register');
const r = g.s.report;
console.log('day 1', { served: r.served, revenue: r.revenue, profit: r.profit, sat: r.avgSat, bill: r.bill, maxC, inbox: g.s.inbox.length });
assert.equal(g.s.phase, 'report');
assert.ok(r.served >= 3, 'customers served at the register');
assert.ok(maxC <= MAX_CUSTOMERS, 'never more than 15 shoppers');
assert.ok(g.s.inbox.some(m => m.icon === '🗣️'), 'missing products reported as computer messages');
assert.ok(!fx.some(f => f.k === 'toast'), 'no toasts other than level-up and delivery');
const bill = g.s.bills.find(b => !b.paid); assert.ok(bill, 'rent bill created');
assert.ok(r.rating && r.rating.stars >= 1 && r.rating.stars <= 5 && r.rating.parts.length === 5, 'the day gets a star rating with a breakdown');
assert.equal(r.rating.score, r.rating.parts.reduce((x, p) => x + p[1], 0), 'the rating is the sum of its parts');
assert.equal(r.goals.length, 2, 'two side goals are judged each day'); assert.notEqual(r.goals[0].type, r.goals[1].type, 'and they differ');
assert.equal(r.debts.length, g.s.bills.filter(b => !b.paid).length, 'the night report lists every unpaid bill');
assert.equal(r.debtTotal, Math.round(g.s.bills.filter(b => !b.paid).reduce((x, b) => x + b.total, 0) * 100) / 100, 'and the total owed');
assert.ok(r.debts.every(d => d.due >= d.day && typeof d.evictIn === 'number'), 'with due day and days until eviction');
act({ a: 'continue' });
atComputer();
const cashBefore = g.s.cash;
assert.ok(act({ a: 'payBill', id: bill.id }), 'pay bill ' + lastErr());
assert.equal(g.s.cash, Math.round((cashBefore - bill.total) * 100) / 100);

// --- fridges must be opened before stocking
g.s.cash = 50000; g.s.level = 10;
if (!g.licensed('milk')) assert.ok(act({ a: 'license', pid: 'milk' }));
p.carry = [{ ftype: 'fridge' }]; at(8, 3);
assert.ok(act({ a: 'place', x: 4, z: 0, rot: 0 }), 'place fridge ' + lastErr());
const fridge = g.s.furniture.find(f => f.type === 'fridge');
p.carry = [{ pid: 'milk', qty: 10, exp: 20 }]; at(5, 1.5, Math.PI);
assert.equal(act({ a: 'stock', id: fridge.id }), false); assert.match(lastErr(), /Open/);
assert.ok(act({ a: 'door', id: fridge.id })); assert.ok(fridge.open);
assert.ok(act({ a: 'stock', id: fridge.id, n: 6 }));
act({ a: 'door', id: fridge.id }); assert.equal(fridge.open, false);

// --- butcher: take from the big fridge -> cut at the station -> hand over at the counter
p.carry = [{ ftype: 'butcher' }]; at(8, 3);
assert.ok(act({ a: 'place', x: 7, z: 1, rot: 0 }) || act({ a: 'place', x: 2, z: 4, rot: 0 }), 'place butcher ' + lastErr());
const butcher = g.s.furniture.find(f => f.type === 'butcher');
g.s.minute = 9 * 60; const saveEvent = g.triggerEvent; g.triggerEvent = () => {}; // no random fridge breakdowns mid-test
butcher.slots[0] = { pid: 'ribeye', qty: 6, exp: g.s.day + 5, expired: false };
// only the test customers in the store, so random shoppers can't use up the meat or take the counter
const saveSpawn = g.updateSpawning; g.updateSpawning = () => {};
act({ a: 'open' }); g.customers.length = 0;
const bc = spawnCustomer(g); bc.list = []; bc.counterReq = { pid: 'ribeye', qty: 2, cat: 'meat' };
const sp = butcher._spots;
for (let i = 0; i < 20 * 40 && !g.customerAtCounter(butcher); i++) g.tick(0.05);
assert.ok(g.customerAtCounter(butcher), 'customer waiting at butcher');
at(...sp.fridgeSpot); assert.ok(act({ a: 'deptTake', id: butcher.id }), 'take ' + lastErr());
assert.equal(p.carry[0].dept, 'raw'); assert.equal(butcher.slots[0].qty, 4);
assert.equal(act({ a: 'deptServe', id: butcher.id }), false, 'must cut first');
at(...sp.stationSpot); for (let i = 0; i < 5; i++) act({ a: 'deptCut', id: butcher.id });
assert.equal(p.carry[0].dept, 'pack');
at(...sp.counterSpot); assert.ok(act({ a: 'deptServe', id: butcher.id }), 'serve ' + lastErr());
assert.equal(g.s.stats.butcher, 1); assert.ok(bc.basket.filter(b => b.pid === 'ribeye').length === 2);

// --- butcher employee does the same routine
p.x = 1; p.z = 8;
// staff unlock with store levels and cost a one-time recruitment fee (one day's wage)
atComputer();
const lvlBefore = g.s.level, dayKeep = g.s.day;
g.s.day = Math.max(dayKeep, 6); // staff can be hired from day 6
g.s.level = 2; g.refreshCandidates();
assert.ok(g.s.candidates.length > 0 && g.s.candidates.every(c => ROLES[c.role].level === 3), 'level 1-2: applicants preview the level-3 roles');
assert.equal(act({ a: 'hire', id: g.s.candidates[0].id }), false, 'no hiring before level 3'); assert.match(lastErr(), /not unlocked/);
g.s.level = 3; g.refreshCandidates();
const cand = g.s.candidates[0], cashKeep = g.s.cash;
g.s.cash = 5000; g.s.day = 5;
assert.equal(act({ a: 'hire', id: cand.id }), false, 'no hiring in the first five days'); assert.match(lastErr(), /from day 6/);
g.s.day = Math.max(dayKeep, 6);
g.s.cash = cand.salary - 1;
assert.equal(act({ a: 'hire', id: cand.id }), false, 'fee needs cash'); assert.match(lastErr(), /recruitment fee/);
g.s.cash = 5000;
assert.ok(act({ a: 'hire', id: cand.id }), 'hire at level 3 ' + lastErr());
assert.equal(g.s.cash, 5000 - cand.salary, 'recruitment fee = one day of wages');
assert.ok(ROLES.cashier.level === 3 && ROLES.butcher.level === 6 && ROLES.deli.level === 7 && ROLES.cashier.baseSalary >= 85);
g.s.staff = g.s.staff.filter(st => st.id !== cand.id); g.s.cash = cashKeep + 5000; g.s.level = Math.max(lvlBefore, 6);
console.log('staff levels & recruitment fee ✓');
g.s.candidates.push({ id: g.id(), name: 'Bob Butcher', role: 'butcher', skill: 4, speed: 1.2, salary: 90, seed: 2 });
assert.ok(act({ a: 'hire', id: g.s.candidates.at(-1).id }) || (atComputer(), act({ a: 'hire', id: g.s.candidates.at(-1).id })));
p.x = 1; p.z = 8;
g.customers.length = 0; g.s.minute = 10 * 60; butcher.broken = false; butcher.warm = 0; butcher.open = false; // mid-morning, so closing time can't cut the test short
butcher.slots[0] = { pid: 'ribeye', qty: 6, exp: g.s.day + 5, expired: false };
const bc2 = spawnCustomer(g); bc2.list = []; bc2.counterReq = { pid: 'ribeye', qty: 1, cat: 'meat' };
const stages = new Set();
for (let i = 0; i < 20 * 180 && g.s.stats.butcher < 2; i++) { g.tick(0.05); const st = g.s.staff[0]; if (st.task) stages.add(st.task.stage); }
console.log('butcher stages', [...stages].join(' → '));
if (g.s.stats.butcher < 2) console.log('debug', JSON.stringify({ staff: g.s.staff.map(st => ({ role: st.role, present: st.present, x: st.x, z: st.z, task: st.task })), c: g.customers.map(c => ({ state: c.state, x: c.x, z: c.z, req: c.counterReq })), slot: butcher.slots[0], minute: g.s.minute, phase: g.s.phase }));
assert.equal(g.s.stats.butcher, 2, 'butcher employee served the customer');
assert.ok(stages.has('cutting') && stages.has('taking'));

// --- punching
g.customers.length = 0; for (const st of g.s.staff) { st.x = 1; st.z = 1; } // nobody else within reach
const victim = spawnCustomer(g);
g.updateSpawning = saveSpawn; g.triggerEvent = saveEvent; victim.state = 'shop'; victim.x = 6; victim.z = 6; victim.floor = 0; victim.basket = [{ pid: 'flour', price: 2, src: shelf.id }];
at(6, 5, 0); // facing +z towards the customer
assert.ok(act({ a: 'punch' }));
assert.equal(victim.state, 'leaving', 'punched customer leaves'); assert.equal(victim.basket.length, 0, 'and buys nothing');
const p2 = { id: 2, name: 'Friend', x: 6, z: 5.9, rot: 0, carry: [{ pid: 'flour', qty: 12, exp: 99 }], station: null, floor: 0 };
g.players.set(2, p2);
await new Promise(r => setTimeout(r, 600));
at(6, 5, 0);
assert.ok(act({ a: 'punch' }));
assert.ok(p2.stunUntil > Date.now(), 'friend is dizzy'); assert.equal(p2.carry.length, 0, 'friend dropped the box');
assert.ok(fx.some(f => f.k === 'knock' && f.id === 2));
assert.equal(g.act(p2, { a: 'drop' }), false, 'stunned players cannot act');
g.players.delete(2);

// --- second floor with stairs; shoppers walk upstairs
for (let i = 0; i < 20 * 200 && g.s.phase !== 'report'; i++) { g.tick(0.05); if (g.s.phase === 'closing') { g.customers = []; } }
act({ a: 'continue' });
atComputer();
while (g.s.expansion < EXPANSIONS.length - 1) assert.ok(act({ a: 'expand' }), 'expand ' + lastErr());
assert.equal(g.s.floors, 2); assert.equal(g.grids.length, 2);
p.floor = 1; p.x = 5; p.z = 5; p.carry = [{ ftype: 'shelf' }];
assert.ok(act({ a: 'place', x: 4, z: 4, rot: 0 }), 'place upstairs ' + lastErr());
const up = g.s.furniture.find(f => f.floor === 1);
up.slots[0] = { pid: 'honey', qty: 12, exp: 99, expired: false };
if (!g.licensed('honey')) g.s.licenses.push('honey');
p.floor = 0; at(3, 10);
act({ a: 'open' });
const climber = spawnCustomer(g); climber.list = ['honey'];
let reachedUp = false;
for (let i = 0; i < 20 * 80 && !climber.basket.length; i++) { g.tick(0.05); if (climber.floor === 1) reachedUp = true; }
assert.ok(reachedUp, 'customer climbed the stairs'); assert.equal(climber.basket[0]?.pid, 'honey', 'bought the upstairs product');

// --- the baton: only with empty hands; a hit customer leaves without buying and the store's reputation drops
{
  const g3 = new Game('BATON', null, { fx: () => {}, isNameTaken: () => false, save: () => {} });
  const q = { id: 7, name: 'Q', x: 5, z: 5, rot: 0, carry: [], station: null, floor: 0 };
  const r2 = { id: 8, name: 'R', x: 5, z: 6.2, rot: 0, carry: [], station: null, floor: 0 };
  g3.players.set(7, q); g3.players.set(8, r2);
  g3.act(q, { a: 'nameDraft', name: 'Baton Mart' }); g3.act(q, { a: 'nameVote' }); g3.act(r2, { a: 'nameVote' });
  q.carry.push({ pid: 'flour', qty: 1, exp: 99 });
  assert.equal(g3.act(q, { a: 'baton' }), false, 'no baton with full hands');
  q.carry = [];
  assert.ok(g3.act(q, { a: 'baton' })); assert.equal(q.baton, true);
  // a friend 1.2 m in front (the fist would also reach), knocked down for longer
  assert.ok(g3.act(q, { a: 'punch', weapon: 'baton' }));
  assert.ok(r2.stunUntil - Date.now() > 2500, 'baton stuns a friend for about 3 s');
  // a customer 1.6 m in front: out of fist reach, inside baton reach
  r2.x = 50; q.punchAt = 0;
  const c = spawnCustomer(g3); c.state = 'shop'; c.x = 5; c.z = 6.6; c.floor = 0; c.basket = [{ pid: 'flour', price: 2.29 }];
  g3.s.rep = 60;
  assert.ok(g3.act(q, { a: 'punch', weapon: 'baton' }));
  assert.equal(c.state, 'leaving', 'the customer leaves'); assert.equal(c.basket.length, 0, 'without buying');
  assert.ok(g3.s.rep < 57, `reputation drops (now ${g3.s.rep.toFixed(1)})`);
  console.log('baton ✓ (rep', g3.s.rep.toFixed(1) + ')');
}

// --- bakery: dough is delivered raw, baked in the oven, then stocked on the bread rack; staff leave dough alone
{
  const g6 = new Game('BAKE', null, { fx: () => {}, isNameTaken: () => false, save: () => {} });
  const q = { id: 7, name: 'Q', x: 4.5, z: 4.5, rot: 0, carry: [], station: null, floor: 0 };
  g6.players.set(7, q); g6.act(q, { a: 'nameDraft', name: 'Bake Mart' }); g6.act(q, { a: 'nameVote' });
  g6.s.level = 3; g6.s.licenses.push('bread');
  const oven = g6.newFixture('oven', 4, 2, 0, 0), rack = g6.newFixture('bakery', 6, 2, 0, 0);
  g6.s.furniture.push(oven, rack); g6.rebuildGrid();
  g6.deliver({ supplier: 'miller', items: [{ pid: 'bread', boxes: 1 }] });
  const box = g6.s.boxes.find(b => b.pid === 'bread'); assert.equal(box.raw, true, 'delivered as dough');
  q.x = box.x; q.z = box.z; assert.ok(g6.act(q, { a: 'pickup', id: box.id })); assert.equal(q.carry[0].raw, true);
  q.x = 5; q.z = 3.5;
  assert.equal(g6.act(q, { a: 'stock', id: rack.id }), false, 'dough cannot go on the rack');
  assert.ok(g6.act(q, { a: 'ovenLoad', id: oven.id })); assert.equal(q.carry.length, 0);
  assert.equal(g6.act(q, { a: 'ovenTake', id: oven.id }), false, 'still baking');
  for (let i = 0; i < 20 * 21; i++) g6.tick(0.05);
  assert.ok(oven.oven.left <= 0, 'baked after about 20 seconds');
  assert.ok(g6.act(q, { a: 'ovenTake', id: oven.id })); assert.equal(q.carry[0].raw, undefined); assert.equal(q.carry[0].exp, g6.s.day + 1);
  let guard = 0; while (q.carry.length && guard++ < 10) assert.ok(g6.act(q, { a: 'stock', id: rack.id, n: 6 }));
  assert.equal(rack.slots.reduce((a, sl) => a + sl.qty, 0), 8, 'eight loaves on the bread rack');
  console.log('bakery ✓');
}

// --- promotions: 20% off at the register, a limit of four, never below cost
{
  const g5 = new Game('PROMO', null, { fx: () => {}, isNameTaken: () => false, save: () => {} });
  const q = { id: 7, name: 'Q', x: 5, z: 5, rot: 0, carry: [], station: null, floor: 0 };
  g5.players.set(7, q); g5.act(q, { a: 'nameDraft', name: 'Promo Mart' }); g5.act(q, { a: 'nameVote' });
  assert.ok(g5.act(q, { a: 'promo', pid: 'flour' })); assert.deepEqual(g5.s.promos, ['flour']);
  assert.equal(g5.effPrice('flour'), Math.round(PRODUCT_MAP.flour.price * 0.8 * 100) / 100);
  for (const pid of ['sugar', 'oil', 'cereal']) assert.ok(g5.act(q, { a: 'promo', pid }));
  assert.equal(g5.act(q, { a: 'promo', pid: 'pasta' }), false, 'a fifth promotion is refused');
  assert.ok(g5.act(q, { a: 'promo', pid: 'flour' })); assert.equal(g5.s.promos.includes('flour'), false, 'toggled off');
  g5.s.prices.pasta = priceLimits(PRODUCT_MAP.pasta)[0];
  assert.equal(g5.act(q, { a: 'promo', pid: 'pasta' }), false, 'no promotion below cost');
  console.log('promotions ✓');
}

// --- power outage: fridges warm (open doors much faster), self-checkouts are down, then the power returns
{
  const g6 = new Game('BLACK', null, { fx: () => {}, isNameTaken: () => false, save: () => {} });
  const q = { id: 9, name: 'Q', x: 5, z: 5, rot: 0, carry: [], station: null, floor: 0 };
  g6.players.set(9, q); g6.act(q, { a: 'nameDraft', name: 'Dark Mart' }); g6.act(q, { a: 'nameVote' });
  g6.s.phase = 'open'; g6.s.minute = 10 * 60;
  const f1 = g6.newFixture('fridge', 2, 2, 0), f2 = g6.newFixture('fridge', 5, 2, 0); g6.s.furniture.push(f1, f2); f2.open = true;
  g6.triggerEvent('blackout');
  assert.ok(g6.eventActive('blackout'), 'outage is active');
  const until = g6.s.events.find(e => e.type === 'blackout').until; assert.ok(until - g6.s.minute >= 60 && until - g6.s.minute <= 90, 'lasts 60 to 90 minutes');
  g6.updateFixtures(20);
  assert.ok(f1.temp > FURNITURE_TEMP(f1) && f2.temp > f1.temp, `both fridges warm and the open one faster (${f1.temp} / ${f2.temp})`);
  g6.s.minute = until + 1; g6.updateEvents();
  assert.equal(g6.eventActive('blackout'), false, 'the power comes back'); assert.ok(g6.s.inbox.some(m => /power is back/.test(m.text)), 'and says so');
  const before = f1.temp; g6.updateFixtures(10); assert.ok(f1.temp < before, 'fridges cool down again');
  console.log('power outage ✓');
}

// --- two registers: both get a queue and both can be operated at the same time by two players
{
  const g8 = new Game('TWOREG', null, { fx: () => {}, isNameTaken: () => false, save: () => {} });
  const A = { id: 1, name: 'A', x: 5, z: 5, rot: 0, carry: [], station: null, floor: 0 }, Bp = { id: 2, name: 'B', x: 6, z: 5, rot: 0, carry: [], station: null, floor: 0 };
  g8.players.set(1, A); g8.players.set(2, Bp); g8.act(A, { a: 'nameDraft', name: 'Two Reg' }); g8.act(A, { a: 'nameVote' }); g8.act(Bp, { a: 'nameVote' });
  g8.s.cash = 5000; g8.s.level = 3;
  const comp8 = g8.s.furniture.find(f => f.type === 'computer'); A.x = comp8.x + 1.5; A.z = comp8.z + 1;
  assert.ok(g8.act(A, { a: 'buyFurniture', type: 'checkout', n: 1 }), 'a second register can be bought');
  g8.s.orders.forEach(o => { o.remaining = 0; }); g8.tick(0.05);
  const box = g8.s.boxes.find(b => b.ftype === 'checkout'); assert.ok(box, 'its box arrives');
  let spot = null; for (let x = 0; x < g8.s.w - 2 && !spot; x++) for (let z = 0; z < g8.s.d - 1 && !spot; z++) if (g8.gridOf(0).canPlace(g8.s.furniture, 'checkout', x, z, 0).ok) spot = [x, z];
  A.carry.push({ ftype: 'checkout', qty: 1 }); assert.ok(g8.act(A, { a: 'place', x: spot[0], z: spot[1], rot: 0 }), 'and can be placed');
  const regs = g8.s.furniture.filter(f => f.type === 'checkout'); assert.equal(regs.length, 2, 'two registers in the store');
  for (const [pl, f] of [[A, regs[0]], [Bp, regs[1]]]) { pl.x = f._back[0] + 0.5; pl.z = f._back[1] + 0.5; assert.ok(g8.act(pl, { a: 'station', id: f.id }), `${pl.name} runs a register`); }
  assert.notEqual(A.station, Bp.station, 'each player stands at a different register');
  assert.ok(regs.every(f => g8.operatorOf(f) && g8.operatorOf(f).type === 'player'), 'both registers have an operator');
  // a long queue triggers the hint once a day
  g8.s.phase = 'open'; const rt0 = g8.rt.get(regs[0].id); rt0.queue = [101, 102, 103, 104, 105]; g8.queueHint(5);
  assert.ok(g8.s.inbox.some(m => /Buy another Checkout Counter/.test(m.text)), 'a long queue suggests another register');
  const n0 = g8.s.inbox.length; rt0.queue = [101, 102, 103, 104, 105]; g8.queueHint(5); assert.equal(g8.s.inbox.length, n0, 'but only once a day');
  console.log('two registers ✓');
}

// --- a stocked shelf can be moved later, products and all
{
  const gm = new Game('MOVE', null, { fx: () => {}, isNameTaken: () => false, save: () => {} });
  const q = { id: 5, name: 'Q', x: 5, z: 5, rot: 0, carry: [], station: null, floor: 0 };
  gm.players.set(5, q); gm.act(q, { a: 'nameDraft', name: 'Move Mart' }); gm.act(q, { a: 'nameVote' });
  const sh = gm.newFixture('shelf', 2, 2, 0); gm.s.furniture.push(sh); gm.rebuildGrid();
  sh.slots[0] = { pid: 'flour', qty: 7, exp: 99, expired: false };
  let spot = null; for (let x = 0; x < gm.s.w - 2 && !spot; x++) for (let z = 4; z < gm.s.d - 2 && !spot; z++) if (gm.gridOf(0).canPlace(gm.s.furniture, 'shelf', x, z, 1, sh.id).ok) spot = [x, z];
  assert.ok(gm.act(q, { a: 'move', id: sh.id, x: spot[0], z: spot[1], rot: 1 }), 'the shelf moves');
  assert.deepEqual([sh.x, sh.z, sh.rot], [spot[0], spot[1], 1]); assert.equal(sh.slots[0].qty, 7, 'with its products');
  for (const type of ['fridge', 'rack', 'freezer', 'produce']) {
    const f = gm.newFixture(type, 0, 0, 0); let at = null;
    for (let x = 0; x < gm.s.w - 3 && !at; x++) for (let z = 0; z < gm.s.d - 2 && !at; z++) if (gm.gridOf(0).canPlace(gm.s.furniture, type, x, z, 0).ok) at = [x, z];
    f.x = at[0]; f.z = at[1]; gm.s.furniture.push(f); gm.rebuildGrid();
    let to = null; for (let x = gm.s.w - 3; x >= 0 && !to; x--) for (let z = gm.s.d - 3; z >= 0 && !to; z--) if ((x !== f.x || z !== f.z) && gm.gridOf(0).canPlace(gm.s.furniture, type, x, z, 0, f.id).ok) to = [x, z];
    assert.ok(gm.act(q, { a: 'move', id: f.id, x: to[0], z: to[1], rot: 0 }), type + ' moves');
  }
  console.log('moving fixtures ✓');
}

// --- people walking past outside: always some on the sidewalks, they can be hit and knocked down, then walk on
{
  const fxs = [];
  const gw = new Game('WALK', null, { fx: m => fxs.push(m), isNameTaken: () => false, save: () => {} });
  const q = { id: 6, name: 'Q', x: 5, z: 5, rot: 0, carry: [], station: null, floor: 0 };
  gw.players.set(6, q); gw.act(q, { a: 'nameDraft', name: 'Walk Mart' }); gw.act(q, { a: 'nameVote' });
  gw.tick(0.05);
  assert.equal(gw.walkers.length, 8, 'eight people walk past');
  assert.ok(gw.walkers.every(w => w.z > gw.s.d + 3), 'on the sidewalks, outside the store');
  // someone on the store's own pavement: people on the park side may turn off towards FreshCo (about 1 run in 1000)
  const w = gw.walkers[0]; w.lane = w.z = gw.s.d + 4.3; w.x = 0; w.shop = null;
  const x0 = w.x; gw.updateWalkers(1); assert.ok(Math.abs(w.x - x0) > 0.9, 'they walk');
  // stand next to one, facing them, and punch
  q.x = w.x - w.dir * 0.9; q.z = w.z; q.rot = w.dir > 0 ? Math.PI / 2 : -Math.PI / 2; q.punchAt = 0;
  // the punch lands on the nearest person in front: the other passers-by step out of reach (they start at random spots)
  for (const o of gw.walkers) if (o !== w && Math.hypot(o.x - q.x, o.z - q.z) < 3) o.x = q.x + 8 * (o.x >= q.x ? 1 : -1);
  assert.ok(gw.punch(q, {}));
  assert.ok(w.stunT > 0, 'the passer-by is knocked down'); assert.ok(fxs.some(f => f.k === 'fall' && f.who === 'w' && f.id === w.id), 'and falls for everyone to see');
  const xs = w.x; gw.updateWalkers(1); assert.equal(w.x, xs, 'lies still on the pavement');
  gw.updateWalkers(3); gw.updateWalkers(1); assert.notEqual(w.x, xs, 'then gets up and walks on');
  const snap = new (await import('../server/room.js')).Room('WALK2', { persistence: { save() {}, load() {}, exists() { return false; }, activeNames: () => [] } });
  snap.game.updateWalkers(0.05); assert.equal(snap.snapshot().WK.length, 8, 'the passers-by are in every snapshot');
  console.log('passers-by ✓');
}

// --- the bill comes once a week: day 7 for days 1-7, day 14 for days 8-14
{
  const gb = new Game('BILLS', null, { fx: () => {}, isNameTaken: () => false, save: () => {} });
  const q = { id: 2, name: 'Q', x: 5, z: 5, rot: 0, carry: [], station: null, floor: 0 };
  gb.players.set(2, q); gb.act(q, { a: 'nameDraft', name: 'Bill Mart' }); gb.act(q, { a: 'nameVote' });
  const daily = (() => { const f = gb.fixedCosts(); return f.rent + f.power + f.maint; })();
  const billsOn = [];
  for (let d = 1; d <= 15; d++) { gb.s.cash = 1e5; const last = gb.s.bills.at(-1)?.id; gb.endDay(); if (gb.s.bills.at(-1)?.id !== last) billsOn.push([gb.s.day, gb.s.bills.at(-1).total]); gb.s.bills.forEach(b => { b.paid = true; }); gb.beginNewDay(); }
  assert.deepEqual(billsOn.map(b => b[0]), [7, 14], 'one bill a week');
  assert.equal(billsOn[0][1], daily * 7, 'covering the whole week');
  assert.equal(gb.s.bills.at(-1).due, 17, 'due three days later');
  console.log('weekly bills ✓');
}

// --- second-floor upgrades: the café and the storage loft need the 2nd floor
{
  const { rackCap } = await import('../shared/data.js');
  const g8 = new Game('LOFT', null, { fx: () => {}, isNameTaken: () => false, save: () => {} });
  const q = { id: 4, name: 'L', x: 5, z: 5, rot: 0, carry: [], station: null, floor: 0 };
  g8.players.set(4, q); g8.act(q, { a: 'nameDraft', name: 'Loft Mart' }); g8.act(q, { a: 'nameVote' });
  g8.s.level = 10; g8.s.cash = 1e6; g8.nearComputer = () => true; // these are bought on the store computer
  assert.equal(g8.act(q, { a: 'buyUpgrade', id: 'cafe' }), false, 'no café without a second floor');
  g8.s.expansion = 3; assert.ok(g8.act(q, { a: 'expand' })); assert.equal(g8.s.floors, 2);
  const ap = g8.appeal(), inc = g8.fixedCosts().income;
  assert.ok(g8.act(q, { a: 'buyUpgrade', id: 'cafe' }), 'café bought');
  assert.equal(g8.appeal(), ap + 8, 'café adds appeal'); assert.equal(g8.fixedCosts().income, inc + 120, 'and daily income');
  assert.equal(g8.worldView().cafe, true, 'the café shows upstairs');
  const rack = { upg: false };
  assert.equal(rackCap(rack, g8.s.upgrades), 8);
  assert.ok(g8.act(q, { a: 'buyUpgrade', id: 'loft' }), 'loft bought');
  assert.equal(rackCap(rack, g8.s.upgrades), 14, 'racks hold 6 more boxes');
  console.log('second-floor upgrades ✓');
}

// --- cheat mode: only with the right code; money, free furniture and stock, a level up
// (the real code is not in the repository: the test swaps in a hash of a made-up one)
{
  const { sha256 } = await import('../shared/sha256.js');
  const g9 = new Game('CHEAT', null, { fx: () => {}, isNameTaken: () => false, save: () => {} });
  const q = { id: 3, name: 'Q', x: 5, z: 5, rot: 0, carry: [], station: null, floor: 0 };
  g9.players.set(3, q); g9.act(q, { a: 'nameDraft', name: 'Cheat Mart' }); g9.act(q, { a: 'nameVote' });
  const PASS = 'test-only-code'; g9.cheatHash = sha256(PASS);
  const cash0 = g9.s.cash;
  assert.equal(g9.act(q, { a: 'cheat', pass: 'guess', op: 'money', amount: 1000 }), false, 'a wrong code does nothing');
  assert.equal(g9.s.cash, cash0);
  assert.ok(g9.act(q, { a: 'cheat', pass: PASS, op: 'money', amount: 1000 })); assert.equal(g9.s.cash, cash0 + 1000, 'money added');
  assert.ok(g9.act(q, { a: 'cheat', pass: PASS, op: 'furniture', type: 'fridge', n: 2 })); assert.equal(g9.s.boxes.filter(b => b.ftype === 'fridge').length, 2, 'free furniture boxes');
  const pid = Object.keys(PRODUCT_MAP).find(k => !g9.s.licenses.includes(k));
  assert.ok(g9.act(q, { a: 'cheat', pass: PASS, op: 'stock', pid, boxes: 3 })); assert.equal(g9.s.boxes.filter(b => b.pid === pid).length, 3, 'free stock');
  assert.ok(g9.s.licenses.includes(pid), 'and the product is unlocked'); assert.equal(g9.s.cash, cash0 + 1000, 'nothing was charged');
  const lv = g9.s.level; assert.ok(g9.act(q, { a: 'cheat', pass: PASS, op: 'level' })); assert.equal(g9.s.level, lv + 1, 'one level up');
  console.log('cheat mode ✓');
}

// --- store style: brand colour and lighting are bought once, then free to switch
{
  const g7 = new Game('STYLE', null, { fx: () => {}, isNameTaken: () => false, save: () => {} });
  const q = { id: 4, name: 'Q', x: 5, z: 5, rot: 0, carry: [], station: null, floor: 0 };
  g7.players.set(4, q); g7.act(q, { a: 'nameDraft', name: 'Style Mart' }); g7.act(q, { a: 'nameVote' });
  g7.s.cash = 1000; const appeal0 = g7.appeal();
  assert.ok(g7.act(q, { a: 'style', kind: 'brand', id: 'blue' })); assert.equal(g7.s.brand, 'blue'); assert.equal(g7.s.cash, 850, 'a new colour costs money');
  assert.ok(g7.act(q, { a: 'style', kind: 'brand', id: 'berry' })); assert.equal(g7.s.cash, 850, 'the first colour is free to return to');
  assert.ok(g7.act(q, { a: 'style', kind: 'brand', id: 'blue' })); assert.equal(g7.s.cash, 850, 'a bought colour is free to switch back to');
  assert.equal(g7.act(q, { a: 'style', kind: 'brand', id: 'black' }), false, 'locked until level 5');
  assert.equal(g7.act(q, { a: 'style', kind: 'light', id: 'nope' }), false, 'unknown style refused');
  g7.s.level = 2; assert.ok(g7.act(q, { a: 'style', kind: 'light', id: 'warm' })); assert.equal(g7.worldView().lighting, 'warm'); assert.equal(g7.appeal(), appeal0 + 2, 'lighting adds store appeal');
  assert.equal(g7.worldView().brand, 'blue');
  console.log('store style ✓');
}

// --- shoplifters: caught by a punch (goods back, no penalty), caught by the guard, or gone with the goods
{
  const { catchThief } = await import('../server/customers.js');
  const g4 = new Game('THIEF', null, { fx: () => {}, isNameTaken: () => false, save: () => {} });
  const q = { id: 7, name: 'Q', x: 5, z: 5, rot: 0, carry: [], station: null, floor: 0 };
  g4.players.set(7, q); g4.act(q, { a: 'nameDraft', name: 'Thief Mart' }); g4.act(q, { a: 'nameVote' });
  const sh = g4.newFixture('shelf', 3, 2, 0, 0); g4.s.furniture.push(sh); sh.slots[0].pid = 'flour'; sh.slots[0].qty = 3; sh.slots[0].exp = 99; g4.rebuildGrid();
  g4.s.phase = 'open'; g4.s.minute = 10 * 60;
  const mk = () => { const c = spawnCustomer(g4); c.thief = true; c.state = 'shop'; c.x = 5; c.z = 6.2; c.floor = 0; c.list = []; c.timer = 0; c.counterReq = null; c.basket = [{ pid: 'flour', price: 2.29, src: sh.id }]; return c; };
  // 1) a punch stops them: the flour goes back, reputation does not drop
  let c = mk(); g4.spawnT = 1e9; g4.tick(0.05);
  assert.equal(c.stealing, true, 'heads for the door instead of the register'); assert.equal(c.state, 'leaving');
  const rep0 = g4.s.rep, qty0 = sh.slots[0].qty;
  c.x = 5; c.z = 6.2; q.punchAt = 0;
  assert.ok(g4.act(q, { a: 'punch' }));
  assert.equal(c.caught, true); assert.equal(c.basket.length, 0); assert.equal(sh.slots[0].qty, qty0 + 1, 'goods back on the shelf');
  assert.ok(g4.s.rep >= rep0, 'no reputation penalty for stopping a thief'); assert.equal(g4.s.stats.caught, 1);
  // 2) nobody stops them: they get away
  g4.customers = []; c = mk(); for (let i = 0; i < 20 * 30 && !c.escaped; i++) g4.tick(0.05);
  assert.equal(c.escaped, true); assert.ok(g4.s.stats.stolen > 2, 'the loss is recorded');
  // 3) a guard catches them
  g4.customers = []; g4.s.staff.push({ id: 99, name: 'Gil Guard', role: 'guard', skill: 3, speed: 1, salary: 94, seed: 5, shift: 'full', happiness: 80, present: true, x: 7.5, z: 7.4, rot: 0, floor: 0, state: 'idle', route: null, task: null, post: null, carry: null, timer: 0 });
  c = mk(); c.x = 2; c.z = 3; for (let i = 0; i < 20 * 30 && !c.caught && !c.escaped; i++) g4.tick(0.05);
  assert.equal(c.caught, true, 'the guard stopped the shoplifter'); assert.equal(g4.s.stats.caught, 2);
  // 4) security gates: a shoplifter with a gadget sets them off and freezes at the door; one with food walks through
  g4.s.staff = []; g4.customers = []; g4.s.upgrades.gates = true;
  const fxs = []; g4.fx = (m) => fxs.push(m);
  c = mk(); c.basket = [{ pid: 'phone', price: 649, src: sh.id }];
  let frozeAt = null;
  for (let i = 0; i < 20 * 30 && !c.escaped; i++) { g4.tick(0.05); if (c.alarmed && frozeAt === null) frozeAt = { x: c.x, z: c.z }; if (c.alarmed && c.stunT > 0.5) assert.ok(Math.hypot(c.x - frozeAt.x, c.z - frozeAt.z) < 0.01, 'frozen while the alarm rings'); }
  assert.equal(c.alarmed, true, 'the gates went off'); assert.ok(fxs.some(m => m.k === 'gate'), 'the alarm is shown to the players');
  assert.ok(frozeAt.z < g4.s.d + 0.4, 'stopped at the door, before getting out');
  g4.customers = []; fxs.length = 0; c = mk();
  for (let i = 0; i < 20 * 30 && !c.escaped; i++) g4.tick(0.05);
  assert.ok(!c.alarmed && !fxs.some(m => m.k === 'gate'), 'food has no security tag'); assert.equal(c.escaped, true);
  g4.s.upgrades.gates = false;
  void catchThief;
  console.log('shoplifters ✓ (caught', g4.s.stats.caught + ', stolen $' + g4.s.stats.stolen + ')');
}

// --- unpaid bills lead to eviction
g.s.bills = [{ id: 999, day: g.s.day - 3, due: g.s.day - 1, items: { rent: 100, power: 10, maint: 5, late: 0 }, total: 115, paid: false }];
g.customers = []; g.endDay(); g.beginNewDay(); g.beginNewDay();
assert.notEqual(g.s.phase, 'bankrupt', 'three days late is not yet eviction (the game is gentler now)');
g.beginNewDay(); g.beginNewDay();
assert.equal(g.s.phase, 'bankrupt'); assert.equal(g.s.bankruptReason, 'evicted');

// --- serialization round-trip
const g2 = new Game('TEST1', JSON.parse(JSON.stringify(g.serialize())), { fx: () => {}, isNameTaken: () => false });
assert.equal(g2.s.floors, 2); assert.equal(g2.s.furniture.length, g.s.furniture.length);
g2.tick(0.05);
console.log('✅ sim test passed');
process.exit(0);
