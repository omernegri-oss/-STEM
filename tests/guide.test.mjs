// First-day guide (shared/guide.js): the steps follow the real game state as a new store is set up, a step stays
// done once done, the guide is offered only for a brand-new store, and its numbers match the starting cash.
import { Game } from '../server/game.js';
import assert from 'node:assert/strict';
import { guideProgress, freshStore, GUIDE_STEPS } from '../shared/guide.js';
import { STARTING_CASH, FURNITURE, STARTER_PRODUCTS } from '../shared/data.js';

const g = new Game('GUIDE'), s = g.s; s.phase = 'prep';
const view = () => [JSON.parse(JSON.stringify(g.metaView())), JSON.parse(JSON.stringify(g.worldView()))];
const comp = s.furniture.find(f => f.type === 'computer');
const p = { id: 1, name: 'Dana', x: comp.x + 1.5, z: comp.z + 1, floor: 0, carry: [] };
const ids = (r) => r.steps.filter(x => x.done).map(x => x.id);

assert.equal(s.cash, STARTING_CASH, 'normal mode starts with STARTING_CASH');
let [m, w] = view();
assert.ok(freshStore(m, w), 'a new store gets the guide');
let r = guideProgress(m, w);
assert.equal(r.current, 0); assert.equal(r.steps[0].id, 'computer'); assert.equal(r.total, GUIDE_STEPS.length);
assert.ok(r.target && Math.hypot(r.target.x - (comp.x + 0.5), r.target.z - (comp.z + 1)) < 1.01, 'points at the computer');
// opening the computer counts only on this player's screen
assert.equal(guideProgress(m, w, { computer: true }).steps[r.current + 1].id, 'shelf');
assert.equal(guideProgress(m, w, { computer: true }).current, 1);

// the starting cash pays for the first shelf and a few boxes of the licensed products (what the guide asks for)
assert.ok(STARTER_PRODUCTS.every(pid => s.licenses.includes(pid)), 'starter products are licensed');
assert.equal(g.act(p, { a: 'buyFurniture', type: 'shelf' }), true);
assert.equal(g.act(p, { a: 'order', supplier: 'pantry', items: [{ pid: 'flour', boxes: 1 }, { pid: 'sugar', boxes: 1 }] }), true);
assert.ok(s.cash > 0 && s.cash < STARTING_CASH - FURNITURE.shelf.cost, `cash left after the first orders: ${s.cash}`);
[m, w] = view(); r = guideProgress(m, w);
assert.deepEqual(ids(r), ['computer', 'shelf', 'stock']); assert.equal(r.steps[r.current].id, 'unpack');
assert.match(r.hint, /on its way/); assert.ok(r.eta > 0, 'shows the delivery time');

// deliveries arrive: point at the shelf box; a delivery mid-unload must not undo the stock step
for (let i = 0; i < 400 && s.orders.length; i++) g.tick(0.25);
assert.equal(s.orders.length, 0, 'deliveries arrived');
[m, w] = view(); r = guideProgress(m, w, {}, ids(r));
assert.equal(r.steps[r.current].id, 'unpack');
const fbox = s.boxes.find(b => b.ftype === 'shelf');
assert.ok(fbox && r.target && r.target.x === fbox.x, 'points at the shelf box');
const was = ids(r);
assert.ok(guideProgress({ ...m, orders: [] }, { ...w, boxes: [] }, {}, was).steps.find(x => x.id === 'stock').done, 'a done step stays done');
assert.ok(!guideProgress({ ...m, orders: [] }, { ...w, boxes: [] }).steps.find(x => x.id === 'stock').done, 'without memory it would be undone');

// a stocked shelf: unpack done; the price step is optional and done by looking at a label or opening the store
s.boxes = s.boxes.filter(b => !b.ftype);
s.furniture.push({ id: 900, type: 'shelf', x: 3, z: 3, rot: 0, floor: 0, slots: [{ pid: 'flour', qty: 6, exp: 99, expired: false }, ...Array.from({ length: 7 }, () => ({ pid: null, qty: 0, exp: 0, expired: false }))] });
[m, w] = view(); r = guideProgress(m, w, {}, was);
assert.equal(r.steps[r.current].id, 'price'); assert.ok(r.steps[r.current].optional);
assert.equal(guideProgress(m, w, { price: true }, was).steps[guideProgress(m, w, { price: true }, was).current].id, 'open');
assert.equal(g.act(p, { a: 'open' }), true);
[m, w] = view(); r = guideProgress(m, w, {}, was);
assert.equal(r.steps[r.current].id, 'sale', 'opening skips the optional price step');
const till = s.furniture.find(f => f.type === 'checkout');
assert.ok(r.target && Math.abs(r.target.x - till.x) < 2, 'points at the checkout');
assert.ok(!freshStore(m, w), 'an open store is not offered the guide');

// the first sale finishes everything
s.stats.revenue = 2.29; s.ledger.served = 1;
[m, w] = view(); r = guideProgress(m, w);
assert.equal(r.current, -1); assert.equal(r.doneCount, r.total);

// a friend joining an old store (day 3, shelves up) is not offered the guide, and its state reads as finished
const old = new Game('OLDST'); old.s.day = 3; old.s.phase = 'prep'; old.s.stats.revenue = 120;
const [om, ow] = [JSON.parse(JSON.stringify(old.metaView())), JSON.parse(JSON.stringify(old.worldView()))];
assert.ok(!freshStore(om, ow)); assert.equal(guideProgress(om, ow).current, -1);
// the naming phase: not yet (the client waits), but a fresh store
const nm = new Game('NAMEX'); assert.ok(freshStore(JSON.parse(JSON.stringify(nm.metaView())), JSON.parse(JSON.stringify(nm.worldView()))));
console.log('✅ first-day guide test passed');
