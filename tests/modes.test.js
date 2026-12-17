import assert from 'node:assert/strict';
import { Room } from '../server/room.js';
import { EXPANSIONS } from '../shared/data.js';

function start(mode, save) {
  const room = new Room('ABCDE', {save, persistence:{save(){}, isNameTaken(){return false;}}});
  const p = room.addPlayer({readyState:1, send(){}}, 'Owner');
  room.handle(p, {t:'start', mode});
  const g = room.game;
  if (!save) {
    g.act(p,{a:'nameDraft',name:'Corner'});
    g.act(p,{a:'nameVote'});
  }
  return [g,p];
}

assert.equal(start('normal')[0].s.cash,500);
const [easy] = start('easy');
assert.equal(easy.s.cash,1000);
easy.spend(1300);
easy.s.day=8;
easy.endDay();
assert.equal(easy.s.bills.length,0);
assert.ok(easy.s.cash>=0);
const [hard] = start('hard');
const s = hard.s;
assert.equal(s.cash,500);
const low = hard.competition().traffic;
const shelf = hard.newFixture('shelf',2,2,0);
s.furniture.push(shelf);
shelf.slots = Object.keys(s.prices).slice(0,3).map(pid=>({pid,qty:10}));
for (const x of shelf.slots) s.prices[x.pid] *= 0.9;
s.ledger.satSum=95; s.ledger.satN=1;
assert.equal(hard.competition().wins,4);
s.dirt.push({});
assert.equal(hard.competition().wins,3);
assert.ok(hard.competition().traffic>low);

let [g,p]=start('chain');
assert.equal(g.s.cash,800);
function atComputer() {
  const f=g.s.furniture.find(f=>f.type==='computer');
  Object.assign(p,{x:f.x+0.5,z:f.z+0.5});
}
function visit(target) { atComputer(); return g.act(p,{a:'branch',target}); }
assert.equal(visit('new'),false);
g.s.cash=1000000;
for(let i=1;i<=5;i++){
  assert.equal(g.s.branch,i);
  g.s.level=10;
  for(let j=1;j<EXPANSIONS.length;j++){
    atComputer(); assert.ok(g.act(p,{a:'expand'}));
  }
  assert.equal(g.s.floors,2);
  g.s.day=10+i;
  assert.equal(visit('new'),i<5);
}
const cash=g.s.cash;
[g,p]=start('easy',g.serialize());
for(let i=1;i<=5;i++){
  assert.ok(visit(i));
  assert.equal(g.s.day,10+i);
  assert.equal(g.s.cash,cash);
  assert.equal(g.s.floors,2);
  assert.equal(g.s.stores.length,4);
  assert.ok(g.s.stores.every(b=>!b.stores));
}
console.log('Modes, competition, five branches, second floors and saves passed');
