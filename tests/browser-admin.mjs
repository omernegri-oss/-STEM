// The owner's dashboard end to end, in a browser, against the real api/t.js (in memory, a test-only key):
// - without signing in: only the sign-in page, and every data request is refused
// - the private link (also the old /stats/#key=... link) signs in, and the key leaves the address bar
// - starting the game updates the numbers (players connected now, today, sessions)
// - feedback sent with the in-game button appears, with its category, date and status; statuses New / In progress /
//   Closed are saved; the filters work
// - signing out; the page fits a phone
// Run after `node tools/build-static.mjs` (it serves dist/). Screenshots: shots/85-admin-*.png
import { createRequire } from 'node:module';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
process.env.ADMIN_KEY = 'test-only-key'; delete process.env.BLOB_READ_WRITE_TOKEN; delete process.env.ITCH_API_KEY;
const quiet = console.error; console.error = (...a) => { if (!/flush failed/.test(String(a[0]))) quiet(...a); };
const { default: handler } = await import('../api/t.js');
const DIST = path.resolve('dist'), OUT = process.env.SHOTS || 'shots', KEY = 'test-only-key';
fs.mkdirSync(OUT, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
// a small stand-in for Vercel: /admin and /api/t go to the function, everything else is the static game
const srv = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), query = Object.fromEntries(u.searchParams);
  if (u.pathname === '/admin' || u.pathname === '/api/t') {
    if (u.pathname === '/admin') query.r = 'page';
    let raw = ''; for await (const c of req) raw += c;
    const body = /json/.test(req.headers['content-type'] || '') ? (() => { try { return JSON.parse(raw); } catch { return raw; } })() : raw;
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = (o) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
    return handler(Object.assign(req, { query, body }), res);
  }
  // /stats/ is copied into the site by the Vercel build (vercel.json); here it is served from the repository
  let f = u.pathname.startsWith('/stats/') ? path.join(path.resolve('stats'), decodeURIComponent(u.pathname.slice(7))) + (u.pathname.endsWith('/') ? '/' : '') : path.join(DIST, decodeURIComponent(u.pathname)); if (f.endsWith('/')) f += 'index.html';
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(d); });
}).listen(0);
const BASE = `http://localhost:${srv.address().port}`;
const browser = await chromium.launch();
const errors = [];
const watch = (p, who) => { p.on('pageerror', e => errors.push(`${who} PAGEERROR ${e.message}`)); p.on('console', m => { if (m.type() === 'error' && !/401|403|favicon|ERR_|WebSocket|peer/i.test(m.text())) errors.push(`${who} ${m.text()}`); }); };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ---- the owner, not signed in
const owner = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const A = await owner.newPage(); watch(A, 'admin');
await A.goto(`${BASE}/admin`);
assert.ok(await A.isVisible('text=This page is private'), 'sign-in page');
assert.equal(await A.locator('text=Unique players').count(), 0, 'no numbers on the sign-in page');
assert.equal(await A.evaluate(() => fetch('/api/t?r=data').then(r => r.status)), 401, 'data refused without signing in');
assert.equal(await A.evaluate(() => fetch('/api/t?r=set', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"fb":"x","st":"closed"}' }).then(r => r.status)), 401, 'changes refused without signing in');
await A.goto('about:blank'); await A.goto(`${BASE}/admin#key=not-the-key`); // a fresh load, as when the link is opened
await A.waitForSelector('text=That link or key is not right');
assert.ok(!A.url().includes('not-the-key'), 'a wrong key leaves the address bar too');
assert.equal((await owner.cookies()).length, 0, 'no cookie for a wrong key');
console.log('locked without the link ✓');

// ---- the private link (here the old /stats/ address, which forwards it)
await A.goto(`${BASE}/stats/#key=${KEY}`);
await A.waitForSelector('text=Unique players', { timeout: 15000 });
assert.ok(!A.url().includes(KEY) && A.url().endsWith('/admin'), 'the key is gone from the address bar: ' + A.url());
const ck = (await owner.cookies()).find(c => c.name === 'st_owner');
assert.ok(ck && ck.httpOnly && ck.sameSite === 'Strict', 'session cookie: HttpOnly, SameSite=Strict');
assert.equal(await A.evaluate(() => document.cookie.includes('st_owner')), false, 'the page script cannot read the cookie');
await A.waitForFunction(() => document.getElementById('online').textContent === '0');
console.log('signed in with the link ✓');

// ---- a player starts the game: the numbers move
const game = await browser.newContext({ viewport: { width: 1100, height: 700 } });
const G = await game.newPage(); watch(G, 'game');
await G.addInitScript((url) => { window.ST_STATS_URL = url; localStorage.setItem('st_seen_help', '1'); }, `${BASE}/api/t`);
await G.goto(`${BASE}/?low`);
await G.waitForFunction(() => window.__dbg && !document.getElementById('menu').classList.contains('hidden'), null, { timeout: 30000 });
await sleep(800);
await A.click('#refresh');
await A.waitForFunction(() => document.getElementById('online').textContent === '1', null, { timeout: 10000 });
const tiles = await A.evaluate(() => [...document.querySelectorAll('#players .tile .val, #sessions .tile .val')].map(e => e.textContent));
assert.deepEqual(tiles, ['1', '1', '1', '1', '1', '1', '1', '1'], 'today / week / month / all time players and sessions: ' + tiles);
console.log('starting the game updates the numbers ✓');

// ---- feedback from the in-game button
await G.click('#m-feedback');
await G.click('#fb-kind [data-k="complaint"]');
await G.fill('#fb-text', 'The checkout line is too long <b>not bold</b>');
await G.click('#fb-send');
await G.waitForSelector('text=Thank you!');
await G.click('#m-feedback'); await G.click('#fb-kind [data-k="request"]'); await G.fill('#fb-text', 'Please add a bakery oven'); await G.click('#fb-send'); await G.waitForSelector('text=Thank you!');
await A.click('#refresh');
await A.waitForSelector('.fb >> text=The checkout line is too long');
const item = A.locator('.fb', { hasText: 'checkout line' });
assert.ok(await item.locator('text=Complaint').count() && await item.locator('.chip.st-new').count(), 'category and status New');
assert.equal(await item.locator('b').count(), 0, 'the message is shown as text, not as HTML');
assert.match(await A.textContent('#fbTitle'), /2 new · 0 in progress · 0 closed/);
await item.locator('select').selectOption('progress');
await sleep(400);
await A.reload(); await A.waitForSelector('.fb >> text=checkout line');
assert.equal(await A.locator('.fb', { hasText: 'checkout line' }).locator('select').inputValue(), 'progress', 'In progress was saved');
await A.click('#fSt [data-st="closed"]');
assert.ok(await A.isVisible('text=Nothing matches these filters.'), 'filter: Closed shows nothing yet');
await A.click('#fSt [data-st="open"]');
await A.selectOption('#fCat', 'request');
assert.equal(await A.locator('.fb').count(), 1, 'filter: Requests');
await A.selectOption('#fCat', '');
await A.fill('#fText', 'bakery');
assert.equal(await A.locator('.fb').count(), 1, 'search');
await A.fill('#fText', '');
await A.locator('.fb', { hasText: 'bakery' }).locator('select').selectOption('closed');
await sleep(400);
assert.equal(await A.locator('.fb').count(), 1, 'closed items leave the Open list');
assert.match(await A.textContent('#fbTitle'), /0 new · 1 in progress · 1 closed/);
console.log('feedback, statuses and filters ✓');
await A.screenshot({ path: `${OUT}/85-admin.png`, fullPage: true });

// ---- a phone
const phone = await owner.newPage(); await phone.setViewportSize({ width: 390, height: 844 }); watch(phone, 'phone');
await phone.goto(`${BASE}/admin`); await phone.waitForSelector('text=Unique players');
const over = await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth);
assert.ok(over <= 0, 'no sideways scrolling on a phone: ' + over);
await phone.screenshot({ path: `${OUT}/85-admin-phone.png`, fullPage: true });
console.log('phone ✓');

// ---- sign out
await A.click('#out');
await A.waitForSelector('text=This page is private');
assert.equal(await A.evaluate(() => fetch('/api/t?r=data').then(r => r.status)), 401, 'signed out: data refused');
console.log('sign out ✓');

const bad = errors.filter(e => !/favicon/i.test(e));
if (bad.length) { console.log('errors:\n' + bad.join('\n')); process.exitCode = 1; } else console.log('errors: none');
await browser.close(); srv.close();
console.log(process.exitCode ? '❌ admin test failed' : '✅ admin test passed');
process.exit(process.exitCode || 0);
