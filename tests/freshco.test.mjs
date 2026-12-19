import {Game} from '../server/game.js';
import assert from 'node:assert/strict';
import {PRODUCT_MAP} from '../shared/data.js';
for(const [i,pid,total] of [[0,'flour',15],[1,'sugar',14],[2,'oil',52]]){
const g=new Game('FRESH'),s=g.s;
s.phase='prep';s.cash=100;
const p={id:1,x:Math.floor(s.w/2),z:s.d+30.5+i,floor:0,carry:[]};
const buy=()=>g.act(p,{a:'freshBuy',pid,total:0,qty:555});
assert.equal(buy(),true);assert.equal(s.cash,100-total);assert.equal(p.carry[0].qty,PRODUCT_MAP[pid].box);assert.equal(p.carry[0].pid,pid);assert(!buy());assert.equal(s.cash,100-total);
p.carry=[];s.cash=1;assert(!buy());assert.equal(s.cash,1);s.cash=100;p.z=0;assert(!buy());assert.equal(s.cash,100);assert(!p.carry.length);console.log(pid,'PASS')
}
