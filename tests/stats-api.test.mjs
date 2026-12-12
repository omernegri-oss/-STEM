// The stats service (api/t.js), in memory: heartbeats, play time, peaks, devices, feedback and its limits.
// No storage token here, so saving fails and is reported; the numbers live in memory. Run: node tests/stats-api.test.mjs
const quiet = console.error; console.error = (...a) => { if (!/flush failed/.test(String(a[0]))) quiet(...a); };
// a key for this test only (the API takes ADMIN_KEY from the environment when it is set)
process.env.ADMIN_KEY = 'test-only-key'; delete process.env.BLOB_READ_WRITE_TOKEN;
const { default: handler } = await import('../api/t.js');
const KEY = 'test-only-key';
const call = (method, { body, query = {}, ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile' } = {}) => new Promise((resolve) => {
  const res = { code: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, json(o) { resolve({ code: this.code, body: o }); }, end() { resolve({ code: this.code }); } };
  handler({ method, body, query, headers: { 'user-agent': ua } }, res);
});
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok', m); };
let r = await call('POST', { body: JSON.stringify({ t: 'hb', u: 'aaaaaaaaaaaa', p: 'web', v: 'b1', s: 1 }) });
ok(r.code === 200, 'heartbeat from a phone (user agent)');
r = await call('POST', { body: JSON.stringify({ t: 'hb', u: 'bbbbbbbbbbbb', p: 'web', d: 'pc', o: 'win' }), ua: 'Mozilla/5.0 (Windows NT 10.0)' });
r = await call('POST', { body: JSON.stringify({ t: 'hb', u: 'cccccccccccc', p: 'app' }), ua: 'Mozilla/5.0 Electron/30' });
r = await call('POST', { body: JSON.stringify({ t: 'hb', u: 'aaaaaaaaaaaa', p: 'web' }) }); // a second beat at once: not counted again
r = await call('POST', { body: JSON.stringify({ t: 'fb', u: 'aaaaaaaaaaaa', p: 'web', k: 'request', m: 'Please add a bakery oven', w: 'menu' }) });
ok(r.code === 200, 'feedback accepted');
r = await call('POST', { body: JSON.stringify({ t: 'fb', u: 'aaaaaaaaaaaa', k: 'complaint', m: ' ' }) });
ok(r.code === 400, 'empty feedback refused');
for (let i = 0; i < 7; i++) r = await call('POST', { body: JSON.stringify({ t: 'fb', u: 'dddddddddddd', k: 'idea', m: 'idea ' + i }) });
ok(r.code === 429, 'seventh feedback in an hour refused');
r = await call('GET', { query: { key: 'wrong' } });
ok(r.code === 401, 'wrong key refused');
r = await call('GET', { query: { key: KEY } });
const d = r.body;
ok(r.code === 200 && d.online.total === 3, 'online 3');
ok(d.peak.today === 3 && d.peak.all === 3, 'peak 3 today and ever');
ok(d.play.today === Math.round(3 * 0.75), 'play time: 3 counted beats = ' + d.play.today + ' min');
ok(d.devices.all.phone === 1 && d.devices.all.pc === 1 && d.devices.all.app === 1, 'devices ' + JSON.stringify(d.devices.all));
ok(d.os.ios === 1 && d.os.win === 1, 'os ' + JSON.stringify(d.os));
ok(d.feedback.length === 7 && d.feedbackOpen === 7, 'feedback list ' + d.feedback.length);
const fid = d.feedback.find(f => f.k === 'request').id;
r = await call('GET', { query: { key: KEY, fbdone: fid } });
ok(r.body.feedbackOpen === 6 && r.body.feedback.find(f => f.id === fid).done, 'mark feedback handled');
r = await call('GET', { query: { key: KEY, fbopen: fid } });
ok(r.body.feedbackOpen === 7, 'open it again');
ok(Array.isArray(d.daily) && d.daily.length === 30 && 'min' in d.daily[29] && 'peak' in d.daily[29], 'daily has minutes and peaks');
r = await call('POST', { body: JSON.stringify({ t: 'bye', u: 'aaaaaaaaaaaa' }) });
r = await call('GET', { query: { key: KEY } });
ok(r.body.online.total === 2 && r.body.peak.today === 3, 'bye: online 2, peak stays 3');
console.error = () => {};
if (!process.exitCode) console.log('✅ stats api test passed');
