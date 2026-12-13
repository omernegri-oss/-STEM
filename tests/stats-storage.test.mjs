// Where the stats service keeps its numbers (api/t.js), with a stand-in for Vercel Blob:
// - the live site moves the file older versions used to its new place, then removes the old one
// - a test link (a Vercel preview) starts from a copy of the live numbers and never writes to or removes the live file
// - when the saved numbers cannot be read (no connection), nothing is saved over them until they can
// Run: node tests/stats-storage.test.mjs
import { createHash } from 'node:crypto';
import { BlobNotFoundError } from '@vercel/blob';
const sha = (x) => createHash('sha256').update(String(x)).digest('hex');
const quiet = console.error; console.error = (...a) => { if (!/flush failed|read failed/.test(String(a[0]))) quiet(...a); };
process.env.ADMIN_KEY = 'test-only-key'; process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_test_only'; delete process.env.ITCH_API_KEY;
const TOKEN = process.env.BLOB_READ_WRITE_TOKEN;
const OLD = `${sha('test-only-key').slice(0, 20)}/data.json`;
const LIVE = `${sha('stats-file|' + TOKEN).slice(0, 32)}/data.json`;
const PREV = `${sha('stats-file|preview|' + TOKEN).slice(0, 32)}/data.json`;

// the stand-in storage: files in memory, every write and removal written down
const files = new Map(), log = [], BASE = 'https://blob.test/';
let down = false; // storage cannot be reached
globalThis.__statsBlob = {
  head: async (p) => { if (down) throw new Error('fetch failed'); if (!files.has(p)) throw new BlobNotFoundError(); return { url: BASE + p }; },
  put: async (p, body) => { files.set(p, String(body)); log.push('put ' + p); return { url: BASE + p }; },
  del: async (u) => { const p = String(u).slice(BASE.length); files.delete(p); log.push('del ' + p); },
};
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, o) => {
  const s = String(u);
  if (!s.startsWith(BASE)) return realFetch(u, o);
  const p = s.slice(BASE.length).split('?')[0];
  return files.has(p) ? new Response(files.get(p), { headers: { 'content-type': 'application/json' } }) : new Response('', { status: 404 });
};

const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok', m); };
const HOST = 'store.example.app';
const callWith = (handler) => (method, { body, query = {}, headers = {} } = {}) => new Promise((resolve) => {
  const res = { code: 200, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, status(c) { this.code = c; return this; },
    json(o) { resolve({ code: this.code, body: o }); }, end(text) { resolve({ code: this.code, text }); } };
  handler({ method, body, query, headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64)', host: HOST, ...headers } }, res);
});
// a fresh copy of the service (its memory lives on globalThis, so it is cleared first)
async function service(env, tag) {
  delete globalThis.__stats;
  if (env) process.env.VERCEL_ENV = env; else delete process.env.VERCEL_ENV;
  const { default: handler } = await import(`../api/t.js?${tag}`);
  return callWith(handler);
}
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
// what an older version of the service saved: one player, one feedback message without a status
const original = JSON.stringify({ v: 2, users: { oldplayer01: [today, today, 'w', 1, 'pc', 'linux'] }, daily: { [today]: 1 }, bugs: {}, play: { [today]: 4 }, peak: { [today]: 1 }, peakAll: [1, today, Date.now()],
  fb: { f1: { k: 'request', m: 'More fruit please', at: Date.now(), day: today, p: 'web', done: false } } });
files.set(OLD, original);
ok(new Set([OLD, LIVE, PREV]).size === 3, 'the old file, the live file and a test link\'s copy have three different addresses');

// ---- a test link
let call = await service('preview', 'preview');
let r = await call('POST', { body: JSON.stringify({ t: 'hb', u: 'testlinkplayer1', p: 'web', ss: 'sess000001' }) });
ok(r.code === 200, 'a test link takes a heartbeat');
ok(files.get(OLD) === original, 'the live file is untouched');
ok(!log.some(l => l.endsWith(OLD) || l.endsWith(LIVE)), 'a test link never writes to or removes the live file: ' + log.join(', '));
ok(files.has(PREV), 'a test link saves to its own copy');
let d = (await call('GET', { query: { r: 'data' }, headers: { 'x-key': 'test-only-key' } })).body;
ok(d.preview === true && d.copiedAt > 0, 'the dashboard knows it is a test link and when the copy was taken');
ok(d.players.all === 2 && d.players.today === 2, 'a test link shows the live numbers plus its own player');
ok(d.feedback.length === 1 && d.feedback[0].st === 'new', 'the live feedback is in the copy (with a status)');
r = await call('POST', { query: { r: 'set' }, body: { fb: 'f1', st: 'closed' }, headers: { 'x-key': 'test-only-key' } });
ok(r.code === 200 && files.get(OLD) === original, 'closing a message on a test link leaves the live file as it was');
r = await call('GET', { query: { health: '' } });
ok(r.body.preview === true, 'the health check says it is a test link');

// ---- the live site, after the upgrade: the old file is moved
log.length = 0;
call = await service('', 'live');
r = await call('POST', { body: JSON.stringify({ t: 'hb', u: 'liveplayer0001', p: 'web', ss: 'sess000002' }) });
ok(r.code === 200, 'the live site takes a heartbeat');
ok(files.has(LIVE) && !files.has(OLD), 'the live site moved the old file to its new place and removed the old one: ' + log.join(', '));
const moved = JSON.parse(files.get(LIVE));
ok(moved.users.oldplayer01 && moved.users.liveplayer0001 && !moved.users.testlinkplayer1, 'nothing is lost in the move, and the test link\'s player is not in the live numbers');
ok(moved.fb.f1.st === 'new', 'the status changed on the test link did not reach the live numbers');
ok(!log.some(l => l.endsWith(PREV)), 'the live site does not touch the test link\'s copy');
d = (await call('GET', { query: { r: 'data' }, headers: { 'x-key': 'test-only-key' } })).body;
ok(d.preview === false && !d.copiedAt && d.players.all === 2, 'the live dashboard: not a test link, two players');

// ---- a new test link after the upgrade copies from the new live file
files.delete(PREV); log.length = 0;
call = await service('preview', 'preview2');
await call('POST', { body: JSON.stringify({ t: 'hb', u: 'testlinkplayer2', p: 'web', ss: 'sess000003' }) });
d = (await call('GET', { query: { r: 'data' }, headers: { 'x-key': 'test-only-key' } })).body;
ok(d.players.all === 3 && !log.some(l => l.endsWith(LIVE)), 'a later test link copies the moved live file and leaves it alone');

// ---- storage cannot be read: a freshly started live service must not save its almost empty numbers over the real ones
const before = files.get(LIVE); log.length = 0; down = true;
call = await service('', 'down');
r = await call('POST', { body: JSON.stringify({ t: 'hb', u: 'newplayer00001', p: 'web', ss: 'sess000004' }) });
ok(r.code === 200, 'heartbeats are still taken while storage is down');
ok(files.get(LIVE) === before && !log.length, 'nothing is saved while the saved numbers cannot be read');
d = (await call('GET', { query: { r: 'data' }, headers: { 'x-key': 'test-only-key' } })).body;
ok(/fetch failed/.test(d.storageError), 'the dashboard says storage could not be read: ' + d.storageError);
down = false;
await call('POST', { body: JSON.stringify({ t: 'hb', u: 'newplayer00002', p: 'web', ss: 'sess000005' }) });
const after = JSON.parse(files.get(LIVE));
ok(after.users.oldplayer01 && after.users.liveplayer0001 && after.users.newplayer00001 && after.users.newplayer00002, 'when storage is back, the saved numbers and the new ones are joined, nothing lost');

console.log(process.exitCode ? '❌ stats storage test failed' : '✅ stats storage test passed');
