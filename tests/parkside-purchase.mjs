import pw from 'playwright';import {pathToFileURL} from 'node:url';import assert from 'node:assert/strict';
const b=await pw.chromium.launch({args:['--use-angle=d3d11','--ignore-gpu-blocklist','--enable-gpu']});try{
const p=await b.newPage({viewport:{width:1280,height:720},hasTouch:false,isMobile:false,deviceScaleFactor:1});
const errors=[];p.on('console',m=>{if(m.type()==='error'||m.text().includes('GL_INVALID')||m.text().includes('post-processing unavailable'))errors.push(m.text().slice(0,160))});p.on('pageerror',e=>errors.push(e.message.slice(0,220)));
console.log(await p.evaluate(()=>{const g=document.createElement('canvas').getContext('webgl2');return g?.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)}));
await p.addInitScript(()=>{localStorage.setItem('st_seen_help','1');localStorage.setItem('st_gfx','high');localStorage.setItem('st_gfx_auto','0')});
await p.goto(pathToFileURL('dist/Play24-Parkside.html').href+'?native4k');await p.waitForFunction(()=>!!window.__dbg,null,{timeout:60000});console.log('Ready');
await p.click('#m-studio');await p.click('#l-start');await p.waitForFunction(()=>window.__G?.meta?.phase==='naming',null,{timeout:60000});
await p.fill('#n-input','Studio Market');await p.click('#n-vote');await p.waitForFunction(()=>window.__G.meta.phase==='prep');
console.log('Started',await p.evaluate(()=>[document.body.classList.contains('touch'),window.__G.meta.name]));

console.log(await p.evaluate(async()=>{
 const {spawnCustomer}=await import('m24/server/customers.js'),{MAX_CUSTOMERS}=await import('m24/shared/data.js');
 const {net,S,actors}=__dbg,g=net.room.game,s=g.s;
 if(!s.studio||s.level!==8||!document.querySelector('#studio-goal'))throw Error('Studio missing');net.act('open');
 const {me,world}=__dbg;
 me.x=Math.floor(s.w/2);me.z=s.d+26;me.floor=0;
 const go=(key,n)=>{for(let i=0;i<n;i++)me.update(.02,{typing:()=>false,down:k=>k===key,hit:()=>false},0,world,0);return me.z};
 const inside=go('s',94),outside=go('w',103);
 if(inside<s.d+33||outside>s.d+28)throw Error([inside,outside]);

 me.x=Math.floor(s.w/2);me.z=s.d+30.5;me.vx=me.vz=0;__dbg.rig.yaw=Math.PI;__dbg.rig.look=-.14;
 return {inside,outside}
}));
await p.waitForFunction(()=>__dbg.lastInter?.action?.a==='freshBuy');
await p.waitForTimeout(1300);
const status=()=>p.evaluate(()=>({cash:__dbg.net.room.game.s.cash,prompt:__dbg.lastInter?.label,carry:__G.carry,server:[...__dbg.net.room.game.players.values()][0].carry}));
const before=await status();console.log(before);
await p.screenshot({path:'dist/buy.jpg'});
await p.keyboard.press('e');await p.waitForTimeout(1200);
const after=await status();console.log(after);
await p.screenshot({path:'dist/paid.jpg'});
assert.equal(after.cash,before.cash-15);assert.equal(after.carry[0],'flour');
assert.deepEqual(errors,[]);console.log('PASS')
}finally{await b.close()}
