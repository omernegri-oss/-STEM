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

const [city,owner] = start('chain');
function manage(a, props) {
  const f = city.s.furniture.find(f=>f.type==='computer');
  Object.assign(owner,{x:f.x+0.5,z:f.z+0.5});
  return city.act(owner,{a,...props});
}
city.s.cash = 20000;
for (const [i,district] of [0,4,3,1,5].entries()) {
  if (i) {
    assert.equal(manage('branch',{target:'new',district:0}),false);
    assert.equal(manage('branch',{target:'new',district:99}),false);
    assert.ok(manage('branch',{target:'new',district}));
  }
  assert.ok(manage('manager',{id:i+1,hire:true}));
  assert.equal(manage('manager',{id:i+1,hire:true}),false);
  const f=city.newFixture('shelf',2,2,0);
  city.s.furniture.push(f);
  city.spawnBox('flour',10,90,1,2);
  city.rebuildGrid();
}
assert.equal(city.s.cash,9500);
assert.ok(manage('manager',{id:2,hire:false}));
assert.ok(manage('manager',{id:2,hire:true}));
assert.ok(manage('open',{}));
assert.equal(manage('manager',{id:1,hire:false}),false);
for(let i=0;i<65;i++) city.tick(0.05);
const branches = city.branchView().list;
assert.ok(branches.every(b=>b.phase==='open' && b.manager && b.units>0));
assert.ok(city.s.stores.every(b=>b.minute===city.s.minute));
city.s.paused=true;
const now=city.s.minute;
city.tick(1);
assert.ok(city.s.stores.every(b=>b.minute===now));
city.s.paused=false;
const saved=city.serialize();
assert.ok(saved.stores.every(b=>!b.stores && b.cash===undefined));
const [restored]=start('normal',saved);
assert.equal(restored.branchView().list.filter(b=>b.manager).length,5);
for(let i=0;i<8000 && city.s.phase!=='report';i++) city.tick(0.05);
assert.ok(city.s.stores.every(b=>b.phase==='report' && b.ledger.salaries===40));
assert.equal(city.s.phase,'report');
console.log('Parallel sales',city.branchView().list.map(b=>b.revenue));
city.beginNewDay();
assert.ok(city.s.stores.every(b=>b.day===2 && b.phase==='prep'));
assert.ok(manage('branch',{target:1}));
assert.equal(city.s.district,0);
console.log('City and manager tests passed');

const [live,host] = start('chain');
function desk(a, props={}) {
  const f=live.s.furniture.find(f=>f.type==='computer');
  Object.assign(host,{x:f.x+1,z:f.z+0.5,floor:f.floor});
  return live.act(host,{a,...props});
}
live.s.cash=5000;
assert.ok(desk('manager',{id:1,hire:true}));
const display=live.newFixture('shelf',2,2,0);
Object.assign(display.slots[0],{pid:'flour',qty:1,exp:30});
live.s.furniture.push(display);
live.s.day=6;
live.s.level=4;
live.s.candidates=[{...live.s.candidates[0],role:'cleaner',salary:70}];
for(let x=2;x<6;x++) live.addDirt(x,5);
assert.ok(desk('branch',{target:'new',district:3}));
assert.ok(desk('open'));
for(let i=0;i<30;i++) live.tick(.05);
const remote=live.remotes[0];
assert.equal(remote.s.orders.length,1);
assert.equal(remote.s.staff[0].role,'cleaner');
assert.equal(remote.s.managerLog.length,2);
const wallet=live.s.cash, clock=live.s.minute, queue=remote.rt, shoppers=remote.customers;
remote.managerPlan();
assert.equal(remote.s.orders.length,1);
assert.equal(desk('branch',{target:'new'}),false);
host.cart=true;
assert.equal(desk('branch',{target:1}),false);
host.cart=false;
assert.ok(desk('branch',{target:1}));
assert.equal(live.s.phase,'open');
assert.equal(live.s.cash,wallet);
assert.equal(live.s.minute,clock);
assert.equal(live.rt,queue);
assert.equal(live.customers,shoppers);
assert.ok(desk('branch',{target:2}));
assert.equal(remote.rt,queue);
assert.equal(remote.s.staff.length,1);
assert.equal(live.serialize().stores[0].managerLog.length,2);
for(let i=0;i<900;i++) live.tick(.05);
assert.equal(remote.s.orders.length,0);
assert.ok(remote.s.furniture.find(f=>f.type==='shelf').slots.some(sl=>sl.qty>0) || remote.s.ledger.revenue>0);
assert.ok(desk('branch',{target:1}));
live.s.cash=200;
live.s.boxes=[];
for(const sl of live.s.furniture.find(f=>f.type==='shelf').slots) sl.qty=0;
live.managerPlan();
assert.equal(live.s.orders.length,0);
assert.equal(live.s.cash,200);
console.log('Manager orders, hires, budget and live transfers passed');
