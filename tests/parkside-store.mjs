import pw from 'playwright';import {pathToFileURL} from 'node:url';import assert from 'node:assert/strict';
const b=await pw.chromium.launch({args:['--use-angle=d3d11','--ignore-gpu-blocklist','--enable-gpu']});try{
const p=await b.newPage({viewport:{width:3840,height:2160},hasTouch:false,isMobile:false,deviceScaleFactor:1});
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
 for(let i=0;i<MAX_CUSTOMERS;i++){
   const c=spawnCustomer(g),x=s.w*(.16+i%5*.17),z=[1.86,4.78,5.61][Math.floor(i/5)];
   Object.assign(c,{x,z,seed:1009+i*7919,wp:Array.from({length:80},(_,k)=>[x+((k+i)%2?.38:-.38),z,0]),speed:.85+i%3*.11});
 }
 const r=S.renderer,original=r.render.bind(r);
 r.render=(scene,cam)=>{
 if(cam===S.camera){__dbg.world.setCeilingVisible(false);cam.position.set(s.w*.5,Math.max(s.w,s.d)*.84,s.d*1.10);cam.lookAt(s.w*.5,0,s.d*.47);cam.updateMatrixWorld()}
 return original(scene,cam)};
 return [s.w,s.d,s.phase,g.customers.length];
}));
await p.waitForTimeout(6500);
await p.screenshot({path:'dist/'+(process.argv[2]||'store')+'.jpg'});
console.log(await p.evaluate(async()=>{
 const r=__dbg.S.renderer,g=r.getContext(),ext=g.getExtension('WEBGL_debug_renderer_info'),gpu=ext&&g.getParameter(ext.UNMASKED_RENDERER_WEBGL);
 const {actors,net,S}=__dbg,game=net.room.game,s=game.s;
 let native=true;let inside=100,visible=100,walk=0;
 let times=[],first=performance.now(),prev=first,f=r.info.render.frame,init=f;
 while(performance.now()-first<20000){
 await new Promise(requestAnimationFrame);const now=performance.now();
 if(r.info.render.frame!==f){native=native&&g.drawingBufferWidth===3840&&g.drawingBufferHeight===2160;if(times.length%12===0){
 inside=Math.min(inside,game.customers.filter(c=>c.x>0&&c.x<s.w&&c.z>0&&c.z<s.d).length);
 visible=Math.min(visible,[...actors.customers.values()].filter(e=>{const v=e.obj.position.clone();v.y+=1;v.project(S.camera);return e.obj.visible&&Math.abs(v.x)<1&&Math.abs(v.y)<1&&Math.abs(v.z)<1}).length);
 walk=Math.max(walk,game.customers.filter(c=>c.moving).length);}
 times.push(now-prev);prev=now; f=r.info.render.frame}
 }
 times.sort((a,b)=>a-b);return {native,quality:S.quality,inside,visible,walk,gpu,frames:times.length,elapsed:prev-first,fps:times.length*1000/(prev-first),p95:times[Math.floor(.95*times.length)],res:[g.drawingBufferWidth,g.drawingBufferHeight],tri:r.info.render.triangles,calls:r.info.render.calls}
}));assert.deepEqual(errors,[]);console.log("PASS");
}finally{await b.close()}


