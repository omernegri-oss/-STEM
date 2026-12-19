// The stats service and the owner's dashboard (api/t.js), in memory: heartbeats, sessions, play time, peaks, devices,
// feedback and its limits, signing in with the private link, the session cookie, what is refused without it,
// feedback statuses and the itch.io numbers (itch.io itself is replaced by a stand-in here).
// No storage token here, so saving fails and is reported; the numbers live in memory. Run: node tests/stats-api.test.mjs
const quiet = console.error; console.error = (...a) => { if (!/flush failed/.test(String(a[0]))) quiet(...a); };
// a key for this test only (the API takes ADMIN_KEY from the environment when it is set)
process.env.ADMIN_KEY = 'test-only-key'; delete process.env.BLOB_READ_WRITE_TOKEN; delete process.env.ITCH_API_KEY;
const { default: handler } = await import('../tools/parkside-local/t.js');
const KEY = 'test-only-key', HOST = 'store.example.app', SITE = `https://${HOST}`;
const call = (method, { body, query = {}, headers = {}, ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile' } = {}) => new Promise((resolve) => {
  const res = { code: 200, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, status(c) { this.code = c; return this; },
    json(o) { resolve({ code: this.code, body: o, headers: this.headers }); }, end(text) { resolve({ code: this.code, text, headers: this.headers }); } };
  handler({ method, body, query, headers: { 'user-agent': ua, host: HOST, ...headers } }, res);
});
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok', m); };
const hb = (u, extra = {}, ua) => call('POST', { body: JSON.stringify({ t: 'hb', u, p: 'web', ...extra }), ua });

// ---- the game's messages
let r = await hb('aaaaaaaaaaaa', { v: 'b1', s: 1, ss: 'sessaaaa1' });
ok(r.code === 200, 'heartbeat from a phone (user agent)');
await hb('bbbbbbbbbbbb', { d: 'pc', o: 'win', ss: 'sessbbbb1' }, 'Mozilla/5.0 (Windows NT 10.0)');
await call('POST', { body: JSON.stringify({ t: 'hb', u: 'cccccccccccc', p: 'app' }), ua: 'Mozilla/5.0 Electron/30' }); // an older version: no session id
await hb('aaaaaaaaaaaa', { ss: 'sessaaaa1' }); // a second beat at once: not counted again
r = await call('POST', { body: JSON.stringify({ t: 'fb', u: 'aaaaaaaaaaaa', p: 'web', k: 'request', m: 'Please add a bakery oven', w: 'menu' }) });
ok(r.code === 200, 'feedback accepted');
r = await call('POST', { body: JSON.stringify({ t: 'fb', u: 'aaaaaaaaaaaa', k: 'complaint', m: ' ' }) });
ok(r.code === 400, 'empty feedback refused');
for (let i = 0; i < 7; i++) r = await call('POST', { body: JSON.stringify({ t: 'fb', u: 'dddddddddddd', k: i % 2 ? 'complaint' : 'bug', m: 'note ' + i }) });
ok(r.code === 429, 'seventh feedback in an hour refused');
ok(r.headers['access-control-allow-origin'] === '*', 'the game may send from any site');

// ---- without signing in: nothing
r = await call('GET', { query: { key: KEY } });
ok(r.code === 401, 'the old ?key= address gives no numbers (the key would end up in logs)');
r = await call('GET', { query: { r: 'data' } });
ok(r.code === 401, 'numbers refused without a session');
r = await call('GET', { query: { r: 'data' }, headers: { 'x-key': 'wrong' } });
ok(r.code === 401, 'numbers refused with a wrong key');
ok(!r.headers['access-control-allow-origin'], 'owner requests are not open to other sites (no CORS)');
r = await call('POST', { query: { r: 'set' }, body: { fb: 'x', st: 'closed' }, headers: { origin: SITE } });
ok(r.code === 401, 'changes refused without a session');
r = await call('GET', { query: { r: 'page' } });
ok(r.code === 200 && /This page is private/.test(r.text) && !/Unique players/.test(r.text) && !/Please add a bakery oven/.test(r.text), 'the page without a session is only the sign-in page');
ok(/script-src 'nonce-/.test(r.headers['content-security-policy']) && r.headers['x-frame-options'] === 'DENY' && r.headers['referrer-policy'] === 'no-referrer', 'strict page headers');

// ---- signing in with the private link
r = await call('POST', { query: { r: 'login' }, body: { key: 'wrong' }, headers: { origin: SITE } });
ok(r.code === 401 && !r.headers['set-cookie'], 'wrong key: no session');
r = await call('POST', { query: { r: 'login' }, body: { key: KEY }, headers: { origin: 'https://evil.example' } });
ok(r.code === 403, 'sign-in from another site refused');
r = await call('POST', { query: { r: 'login' }, body: { key: KEY } });
ok(r.code === 403, 'sign-in without an origin refused');
r = await call('POST', { query: { r: 'login' }, body: JSON.stringify({ key: KEY }), headers: { origin: SITE } });
const setC = String(r.headers['set-cookie'] || '');
ok(r.code === 200 && /^st_owner=\d+\.[0-9a-f]{64};/.test(setC), 'right key: a signed session cookie');
ok(/HttpOnly/.test(setC) && /SameSite=Strict/.test(setC) && /Secure/.test(setC) && /Max-Age=31536000/.test(setC), 'cookie: HttpOnly, Secure, SameSite=Strict, 365 days');
const cookie = setC.split(';')[0], as = (h = {}) => ({ cookie, ...h });
r = await call('GET', { query: { r: 'page' }, headers: as() });
const nonce = (r.headers['content-security-policy'].match(/nonce-([^']+)/) || [])[1];
ok(/Unique players/.test(r.text) && r.text.includes(`<script nonce="${nonce}">`), 'signed in: the dashboard page, its script allowed by the nonce');
const [exp, sig] = cookie.split('=')[1].split('.');
r = await call('GET', { query: { r: 'data' }, headers: { cookie: `st_owner=${exp}.${sig.slice(0, -1)}${sig.endsWith('0') ? '1' : '0'}` } });
ok(r.code === 401, 'a changed cookie is refused');
r = await call('GET', { query: { r: 'data' }, headers: { cookie: `st_owner=${+exp + 1000}.${sig}` } });
ok(r.code === 401, 'a cookie with a longer life written in is refused');

// ---- the numbers
r = await call('GET', { query: { r: 'data' }, headers: as() });
let d = r.body;
ok(r.code === 200 && d.online.total === 3, 'online 3');
ok(d.players.today === 3 && d.players.week === 3 && d.players.month === 3 && d.players.all === 3 && d.players.newToday === 3, 'unique players today / week / month / all: 3');
ok(d.sessions.today === 3 && d.sessions.all === 3, 'sessions: 3 (two with an id, one older version)');
ok(d.tz === 'Asia/Jerusalem' && d.since === d.today, 'time zone and the day collection began: ' + d.since);
ok(new Date(d.weekStart + 'T12:00:00Z').getUTCDay() === 0 && d.weekStart <= d.today && d.monthStart === d.today.slice(0, 8) + '01', 'week from Sunday ' + d.weekStart + ', month from ' + d.monthStart);
ok(d.peak.today === 3 && d.peak.all === 3, 'peak 3 today and ever');
ok(d.play.today === Math.round(3 * 0.75), 'play time: 3 counted beats = ' + d.play.today + ' min');
ok(d.devices.all.phone === 1 && d.devices.all.pc === 1 && d.devices.all.app === 1, 'devices ' + JSON.stringify(d.devices.all));
ok(d.os.ios === 1 && d.os.win === 1, 'os ' + JSON.stringify(d.os));
ok(d.feedback.length === 7 && d.feedbackCounts.new === 7 && d.feedback.every(f => f.st === 'new'), 'feedback list: 7, all New');
ok(d.itch.configured === false, 'itch.io: not connected without ITCH_API_KEY');
ok(Array.isArray(d.daily) && d.daily.length === 30 && d.daily[29].n === 3 && d.daily[29].sess === 3, 'daily rows with players and sessions');
r = await call('GET', { query: { r: 'data' }, headers: { 'x-key': KEY } });
ok(r.code === 200, 'a script may read with the key in a header');

// ---- statuses: New, In progress, Closed
const fid = d.feedback.find(f => f.k === 'request').id;
r = await call('POST', { query: { r: 'set' }, body: { fb: fid, st: 'progress' }, headers: as({ origin: 'https://evil.example' }) });
ok(r.code === 403, 'a change sent from another site is refused even with the cookie');
r = await call('POST', { query: { r: 'set' }, body: { fb: fid, st: 'progress' }, headers: as({ origin: SITE }) });
ok(r.code === 200, 'In progress');
r = await call('POST', { query: { r: 'set' }, body: { fb: fid, st: 'done' }, headers: as({ origin: SITE }) });
ok(r.code === 400, 'an unknown status is refused');
r = await call('POST', { query: { r: 'set' }, body: { fb: '__proto__', st: 'closed' }, headers: as({ origin: SITE }) });
ok(r.code === 400 && ({}).st === undefined, 'a message id that is not a message (__proto__) is refused');
r = await call('POST', { query: { r: 'set' }, body: { bug: 'constructor', fixed: true }, headers: as({ origin: SITE }) });
ok(r.code === 400 && ({}).fixed === undefined, 'an error id that is not an error report is refused');
d = (await call('GET', { query: { r: 'data' }, headers: as() })).body;
ok(d.feedback.find(f => f.id === fid).st === 'progress' && d.feedbackCounts.progress === 1 && d.feedbackCounts.new === 6, 'status kept, counts follow');
await call('POST', { query: { r: 'set' }, body: { fb: fid, st: 'closed' }, headers: as({ origin: SITE }) });
d = (await call('GET', { query: { r: 'data' }, headers: as() })).body;
ok(d.feedbackCounts.closed === 1, 'Closed');
// older feedback (handled or not, before statuses) reads as Closed or New
const doc = globalThis.__stats.doc;
doc.fb.oldone = { k: 'idea', m: 'old and handled', at: Date.now() - 86400000, day: d.today, done: true };
doc.fb.oldtwo = { k: 'other', m: 'old and open', at: Date.now() - 86400000, day: d.today, done: false };
d = (await call('GET', { query: { r: 'data', fresh: '1' }, headers: as() })).body;
ok(d.feedback.find(f => f.id === 'oldone').st === 'closed' && d.feedback.find(f => f.id === 'oldtwo').st === 'new', 'older feedback gets a status');

// ---- itch.io (a stand-in answers instead of itch.io)
const realFetch = globalThis.fetch; let views = 1200, downloads = 300, seen = '';
globalThis.fetch = async (url, o) => {
  if (String(url).startsWith('https://itch.io/api/1/')) { seen = String(url); return new Response(JSON.stringify(views < 0 ? { errors: ['invalid key'] } : { games: [{ id: 7, title: 'Other game', url: 'https://x.itch.io/other', views_count: 5, downloads_count: 1 }, { id: 9, title: 'Supermarket', url: 'https://x.itch.io/supermarket', views_count: views, downloads_count: downloads, published_at: '2026-11-01 10:00:00' }] }), { status: 200 }); }
  return realFetch(url, o);
};
process.env.ITCH_API_KEY = 'itch-secret-test';
d = (await call('GET', { query: { r: 'data', fresh: '1' }, headers: as() })).body;
ok(d.itch.views === 1200 && d.itch.downloads === 300 && d.itch.title === 'Supermarket', 'itch.io totals of the Supermarket page');
ok(d.itch.today && d.itch.today.views === 0 && d.itch.since === d.today, 'the first reading of the day is kept');
ok(!JSON.stringify(d).includes('itch-secret-test') && seen.includes('itch-secret-test'), 'the itch.io key is used on the server and never sent out');
views = 1250; downloads = 312;
d = (await call('GET', { query: { r: 'data', fresh: '1' }, headers: as() })).body;
ok(d.itch.today.views === 50 && d.itch.today.downloads === 12 && d.itch.month.views === 50, 'today: +50 views, +12 downloads');
views = -1;
d = (await call('GET', { query: { r: 'data', fresh: '1' }, headers: as() })).body;
ok(/invalid key/.test(d.itch.err) && !d.itch.err.includes('itch-secret-test'), 'an itch.io error is shown without the key');
globalThis.fetch = realFetch; delete process.env.ITCH_API_KEY;

// ---- leaving
r = await call('POST', { body: JSON.stringify({ t: 'bye', u: 'aaaaaaaaaaaa' }) });
d = (await call('GET', { query: { r: 'data' }, headers: as() })).body;
ok(d.online.total === 2 && d.peak.today === 3, 'bye: online 2, peak stays 3');
await hb('aaaaaaaaaaaa', { ss: 'sessaaaa2' });
d = (await call('GET', { query: { r: 'data' }, headers: as() })).body;
ok(d.sessions.today === 4 && d.players.today === 3, 'starting the game again: a new session, the same player');
r = await call('POST', { query: { r: 'logout' }, headers: as({ origin: SITE }) });
ok(/Max-Age=0/.test(String(r.headers['set-cookie'])), 'sign out clears the cookie');
console.error = () => {};
if (!process.exitCode) console.log('✅ stats api test passed');

