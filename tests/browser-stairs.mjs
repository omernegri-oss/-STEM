// Stairs test: buy the second floor, walk up the stairs, walk around upstairs and walk back down.
import { createRequire } from 'node:module';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DIST = path.join(ROOT, 'dist'), OUT = process.env.SHOTS || path.join(ROOT, 'shots');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const srv = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html'; fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(d); }); }).listen(3168);
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1100, height: 680 } })).newPage();
const errs = []; page.on('pageerror', e => errs.push(e.message));
await page.addInitScript(() => { window.ST_NO_ONLINE = true; localStorage.setItem('st_seen_help', '1'); localStorage.setItem('st_gfx', 'low'); localStorage.setItem('st_cam', 'fps'); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const E = (fn, a) => page.evaluate(fn, a);
const waitFor = async (fn, ms = 60000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await E(fn)) return; await sleep(250); } throw new Error('timeout ' + fn); };
await page.goto('http://localhost:3168/'); await waitFor(() => window.__dbg);
await E(() => document.querySelector('#m-create').click()); await waitFor(() => !document.getElementById('lobby').classList.contains('hidden'));
await E(() => document.querySelector('#l-start').click()); await waitFor(() => window.__G.meta && window.__G.meta.phase === 'naming');
await page.fill('#n-input', 'Stairs Mart'); await E(() => document.querySelector('#n-vote').click());
await waitFor(() => window.__G.meta.phase === 'prep');
// buy the second floor the normal way (enough cash and level, store closed)
await E(() => { const g = window.__dbg.net.room.game; g.s.level = 10; g.s.cash = 1e6; g.s.expansion = 3; g.s.xp = 30000; });
await E(() => { const g = window.__dbg.net.room.game, p = [...g.players.values()][0]; const c = g.s.furniture.find(f => f.type === 'computer'); p.x = c.x + 1.5; p.z = c.z + 1; window.__dbg.me.x = p.x; window.__dbg.me.z = p.z; });
await sleep(300);
const ok = await E(() => { const g = window.__dbg.net.room.game, p = [...g.players.values()][0]; return g.act(p, { a: 'expand' }); });
await waitFor(() => (window.__G.world.floors || 1) === 2, 20000);
const W = await E(() => window.__G.world.w);
console.log('expanded', ok, 'world', await E(() => JSON.stringify({ w: window.__G.world.w, d: window.__G.world.d, floors: window.__G.world.floors })));
// stand at the foot of the stairs, facing up them (towards -z), and hold W
await E((W) => { const m = window.__dbg.me; m.x = W - 1; m.z = 6.4; m.floor = 0; const r = window.__dbg.rig; r.fps = true; r.yaw = 0; r.look = 0; }, W);
await sleep(600);
const log = [];
await page.keyboard.down('w');
for (let i = 0; i < 16; i++) { await sleep(250); log.push(await E(() => { const m = window.__dbg.me; return [+m.x.toFixed(2), +m.z.toFixed(2), m.floor]; })); }
await page.keyboard.up('w');
console.log('walk up:', JSON.stringify(log));
// and back down: walk backwards (S) down the stairs
const down = [];
await page.keyboard.down('s');
for (let i = 0; i < 16; i++) { await sleep(250); down.push(await E(() => { const m = window.__dbg.me; return [+m.x.toFixed(2), +m.z.toFixed(2), m.floor]; })); }
await page.keyboard.up('s');
console.log('walk down:', JSON.stringify(down));
// upstairs, walk away from the landing into the room (to the left)
await E(() => { const m = window.__dbg.me; m.x = 23; m.z = 0.4; m.floor = 1; window.__dbg.rig.yaw = Math.PI / 2; });
await page.keyboard.down('w'); await sleep(1500); await page.keyboard.up('w');
console.log('upstairs walk left:', JSON.stringify(await E(() => { const m = window.__dbg.me; return [+m.x.toFixed(2), +m.z.toFixed(2), m.floor]; })));
const srvP = await E(() => { const g = window.__dbg.net.room.game, p = [...g.players.values()][0]; return [+p.x.toFixed(2), +p.z.toFixed(2), p.floor]; });
console.log('server sees', JSON.stringify(srvP), 'errors', errs.length ? errs : 'none');
// jump: Space lifts you off the floor, the server hears it (so friends see it), and you land again
// (the highest point is recorded inside the page every frame: this test machine can be slow)
await E(() => { window.__jmax = 0; window.__jsrv = 0; const tick = () => { window.__jmax = Math.max(window.__jmax, window.__dbg.me.jy || 0); window.__jsrv = Math.max(window.__jsrv, [...window.__dbg.net.room.game.players.values()][0].jy || 0); if (!window.__jstop) requestAnimationFrame(tick); }; tick(); });
await page.keyboard.press('Space');
await sleep(1500);
const jumps = await E(() => { window.__jstop = true; return [+window.__jmax.toFixed(2), +window.__jsrv.toFixed(2)]; });
const landed = await E(() => window.__dbg.me.jy);
console.log('jump: highest', jumps[0], 'm, server saw', jumps[1], 'm, landed at', landed);
if (!(jumps[0] > 0.5 && jumps[1] > 0.2 && landed === 0)) { console.log('❌ jump failed'); process.exit(1); }
const up = log.at(-1), dn = down.at(-1);
if (!(up[2] === 1 && dn[2] === 0 && dn[1] > 5)) { console.log('❌ stairs test failed'); process.exit(1); }
if (errs.length) { console.log('❌ page errors'); process.exit(1); }
console.log('✅ stairs test passed');
await browser.close(); srv.close();
