// Store style → Floor: a new store opens on warm grey granite (owned, free); every other floor costs $300 once,
// then switching between owned floors is free. Old saves (the floor was a fixed design) open on granite.
import { Game } from '../server/game.js';
import assert from 'node:assert/strict';
import { FLOORS } from '../shared/data.js';

const g = new Game('FLOOR'), s = g.s; s.phase = 'prep';
// styles are bought at the store computer
const comp = s.furniture.find(f => f.type === 'computer'), p = { id: 1, x: comp.x + 1.5, z: comp.z + 1, floor: 0, carry: [] };
assert.equal(s.floor, 'granite'); assert.deepEqual(s.styles.floor, ['granite']);
assert.equal(FLOORS[0].cost, 0);
for (const f of FLOORS.slice(1)) assert.equal(f.cost, 300, f.id);
s.cash = 500;
assert.equal(g.act(p, { a: 'style', kind: 'floor', id: 'oak' }), true);
assert.equal(s.floor, 'oak'); assert.equal(s.cash, 200); assert(s.styles.floor.includes('oak'));
assert.equal(g.act(p, { a: 'style', kind: 'floor', id: 'granite' }), true); assert.equal(s.cash, 200, 'back to granite is free');
assert.equal(g.act(p, { a: 'style', kind: 'floor', id: 'oak' }), true); assert.equal(s.cash, 200, 'an owned floor is free');
s.cash = 100;
assert.equal(g.act(p, { a: 'style', kind: 'floor', id: 'slate' }), false, 'not enough cash');
assert.equal(s.floor, 'oak'); assert.equal(s.cash, 100);
assert.equal(g.act(p, { a: 'style', kind: 'floor', id: 'nope' }), false);
// the choice survives a save and reload
const back = new Game('FLOOR2', JSON.parse(JSON.stringify(g.serialize())), { fx: () => {}, isNameTaken: () => false, save: () => {} });
assert.equal(back.s.floor, 'oak'); assert(back.s.styles.floor.includes('oak'));
// an old save: floor 'white' and no owned floors
const oldSave = JSON.parse(JSON.stringify(new Game('OLD').serialize()));
const st = oldSave.s ?? oldSave; st.floor = 'white'; delete st.styles.floor;
const old = new Game('OLD2', oldSave, { fx: () => {}, isNameTaken: () => false, save: () => {} });
assert.equal(old.s.floor, 'granite'); assert.deepEqual(old.s.styles.floor, ['granite']);
console.log('✅ floor style test passed');
