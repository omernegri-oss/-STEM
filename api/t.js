// Supermarket stats: one Vercel function.
//   POST /api/t           the game sends a heartbeat every 45 s ({t:'hb'}), error reports ({t:'bug'}) and the
//                         feedback players write with the in-game button ({t:'fb'}: bug, complaint, request, idea)
//   GET  /api/t?key=...   the private dashboard reads the numbers (key = ADMIN_KEY)
// Who is online right now lives in memory (heartbeats rebuild it within a minute after a restart).
// Everything else is one small JSON document in Vercel Blob: users (first day, last day, platform, device), a count of
// players per day, play time per day (counted heartbeats), the most players online at once, the bug list and the
// feedback. No names, no IP addresses: a player is a random id made by their browser.
import { put, head } from '@vercel/blob';
import { createHash } from 'node:crypto';

const TZ = 'Asia/Jerusalem';
const dayKey = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const daysAgo = (n) => dayKey(new Date(Date.now() - n * 86400000));
const ID = /^[a-z0-9]{8,24}$/;
const clip = (s, n) => String(s ?? '').slice(0, n);
const sha = (x) => createHash('sha256').update(String(x)).digest('hex');
// the dashboard key: ADMIN_KEY in the project's environment variables, otherwise the built-in one (only its hash is here)
const KEY_HASH = process.env.ADMIN_KEY ? sha(process.env.ADMIN_KEY) : '0a5107ebc947ddcb0743f70b5a5b7bc126b51da0166df7e9d0b88c56e6cb9dfd';
const PATH = () => `${KEY_HASH.slice(0, 20)}/data.json`;

const M = (globalThis.__stats ||= { live: new Map(), doc: null, loadedAt: 0, flushedAt: 0, dirty: false, soft: false, lock: Promise.resolve(), bugWrites: 0, bugHour: 0, lastHb: 0, pruned: 0, fbHour: 0, fbAll: 0, fbBy: new Map() });
const empty = () => ({ v: 2, users: {}, daily: {}, bugs: {}, play: {}, peak: {}, peakAll: [0, '', 0], fb: {} });
const fill = (d) => { for (const [k, v] of Object.entries(empty())) if (d[k] === undefined) d[k] = v; return d; };
const BEAT_MIN = 0.75; // one counted heartbeat = 45 seconds of play
const KINDS = ['bug', 'complaint', 'request', 'idea', 'other'];
const DEVS = ['phone', 'tablet', 'pc', 'app'], OSES = ['win', 'mac', 'linux', 'chromeos', 'android', 'ios', 'other'];
// the kind of device: what the game says, otherwise read from the browser's user agent (older versions of the game)
function deviceOf(m, ua, p) {
  ua = String(ua || '');
  let d = DEVS.includes(m.d) ? m.d : null, o = OSES.includes(m.o) ? m.o : null;
  if (!d) d = p === 'a' || /Electron/.test(ua) ? 'app' : /iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua)) ? 'tablet' : /Mobi|iPhone|Android/i.test(ua) ? 'phone' : 'pc';
  if (!o) o = /Windows/.test(ua) ? 'win' : /iPhone|iPad|iPod/.test(ua) ? 'ios' : /Android/.test(ua) ? 'android' : /CrOS/.test(ua) ? 'chromeos' : /Mac OS X|Macintosh/.test(ua) ? 'mac' : /Linux/.test(ua) ? 'linux' : 'other';
  return [d, o];
}

async function readRemote() {
  try {
    const h = await head(PATH());
    const r = await fetch(`${h.url}?t=${Date.now()}`, { cache: 'no-store' });
    if (r.ok) return await r.json();
  } catch { /* not created yet */ }
  return null;
}
// union of two documents (another instance may have written since we last read)
function merge(a, b) {
  fill(a); if (!b) return a;
  for (const [u, [first, last, p, n, dev, os]] of Object.entries(b.users || {})) {
    const x = a.users[u];
    if (!x) a.users[u] = [first, last, p, n, dev, os];
    else { if (first < x[0]) x[0] = first; if (last > x[1] || (last === x[1] && !x[4])) { x[1] = last; if (dev) { x[4] = dev; x[5] = os; } } x[3] = Math.max(x[3] || 1, n || 1); }
  }
  for (const [d, n] of Object.entries(b.daily || {})) a.daily[d] = Math.max(a.daily[d] || 0, n);
  // counters: another instance may have counted too; the larger count wins (never counted twice)
  for (const [d, n] of Object.entries(b.play || {})) a.play[d] = Math.max(a.play[d] || 0, n);
  for (const [d, n] of Object.entries(b.peak || {})) a.peak[d] = Math.max(a.peak[d] || 0, n);
  if (b.peakAll && b.peakAll[0] > a.peakAll[0]) a.peakAll = b.peakAll;
  for (const [id, f] of Object.entries(b.fb || {})) { const x = a.fb[id]; if (!x) a.fb[id] = f; else if ((f.dt || 0) > (x.dt || 0)) { x.done = f.done; x.dt = f.dt; } } // the later click wins
  for (const [h, g] of Object.entries(b.bugs || {})) {
    const x = a.bugs[h];
    if (!x) a.bugs[h] = g; else { if (g.first < x.first) x.first = g.first; if (g.last > x.last) x.last = g.last; x.n = Math.max(x.n, g.n); x.days = [...new Set([...(x.days || []), ...(g.days || [])])].sort().slice(-60); x.fixed = x.fixed || g.fixed; }
  }
  return a;
}
async function load(force = false) {
  if (M.doc && !force && Date.now() - M.loadedAt < 10 * 60000) return M.doc;
  const remote = await readRemote();
  M.doc = merge(M.doc || empty(), remote); M.loadedAt = Date.now();
  return M.doc;
}
// Storage writes are limited (Vercel Blob counts every one), heartbeats are frequent. New players and bugs are written
// within two minutes; play time, peaks and devices every 20 minutes and when a player leaves; feedback and the
// dashboard's buttons at once.
function flushSoon(now = false, leaving = false) {
  if (!M.dirty && !M.soft) return M.lock;
  const since = Date.now() - M.flushedAt;
  if (!now && !(M.dirty && since > 120000) && !(M.soft && since > (leaving ? 180000 : 20 * 60000))) return M.lock;
  M.flushedAt = Date.now(); M.dirty = false; M.soft = false;
  M.lock = M.lock.then(async () => {
    try {
      merge(M.doc, await readRemote());
      // keep the document small: the daily history covers 400 days, the bug list the newest 200
      const days = Object.keys(M.doc.daily).sort(); for (const d of days.slice(0, -400)) delete M.doc.daily[d];
      const bugs = Object.entries(M.doc.bugs).sort((a, b) => (a[1].last < b[1].last ? 1 : -1)); for (const [h] of bugs.slice(200)) delete M.doc.bugs[h];
      for (const k of ['play', 'peak']) { const ds = Object.keys(M.doc[k]).sort(); for (const d of ds.slice(0, -400)) delete M.doc[k][d]; }
      const fbs = Object.entries(M.doc.fb).sort((a, b) => b[1].at - a[1].at); for (const [id] of fbs.slice(300)) delete M.doc.fb[id];
      await put(PATH(), JSON.stringify(M.doc), { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json', cacheControlMaxAge: 60 });
      M.flushErr = '';
    } catch (e) { M.dirty = true; M.flushedAt = 0; M.flushErr = String((e && e.message) || e).slice(0, 200); console.error('flush failed', M.flushErr); }
  });
  return M.lock;
}

async function ingest(req, res) {
  let m = req.body;
  if (typeof m === 'string') { try { m = JSON.parse(m); } catch { m = null; } }
  if (!m || !ID.test(String(m.u || ''))) return res.status(400).json({ ok: false });
  const u = m.u, p = m.p === 'app' ? 'a' : 'w', today = dayKey(), now = Date.now();
  const doc = await load();
  const ua = req.headers['user-agent'];
  if (m.t === 'hb') {
    const [dev, os] = deviceOf(m, ua, p), prev = M.live.get(u);
    // play time: every heartbeat is about 45 s of play; extra beats (switching back to the tab) are not counted
    const counted = !prev || now - prev.c >= 30000;
    M.live.set(u, { t: now, p, d: dev, s: m.s ? 1 : 0, v: clip(m.v, 16), c: counted ? now : prev.c }); M.lastHb = now;
    if (counted) { doc.play[today] = (doc.play[today] || 0) + 1; M.soft = true; }
    // the most players online at once (today, and ever)
    if (now - M.pruned > 10000) { M.pruned = now; for (const [k, v] of M.live) if (now - v.t > 100000) M.live.delete(k); }
    const n = M.live.size;
    if (n > (doc.peak[today] || 0)) { doc.peak[today] = n; M.soft = true; }
    if (n > doc.peakAll[0]) { doc.peakAll = [n, today, now]; M.soft = true; }
    const x = doc.users[u];
    if (!x) { doc.users[u] = [today, today, p, 1, dev, os]; doc.daily[today] = (doc.daily[today] || 0) + 1; M.dirty = true; }
    else {
      if (x[1] !== today) { x[1] = today; x[2] = p; x[3] = (x[3] || 1) + 1; doc.daily[today] = (doc.daily[today] || 0) + 1; M.dirty = true; }
      if (x[4] !== dev || x[5] !== os) { x[4] = dev; x[5] = os; M.soft = true; }
    }
  } else if (m.t === 'bye') {
    M.live.delete(u);
    await flushSoon(false, true);
    return res.status(200).json({ ok: true });
  } else if (m.t === 'fb') {
    // feedback from the in-game button. Limits: 6 an hour from one player, 120 an hour in all
    const text = clip(String(m.m ?? '').trim(), 600), kind = KINDS.includes(m.k) ? m.k : 'other';
    if (text.length < 2) return res.status(400).json({ ok: false });
    const hour = Math.floor(now / 3600000); if (hour !== M.fbHour) { M.fbHour = hour; M.fbAll = 0; M.fbBy = new Map(); }
    const mine = (M.fbBy.get(u) || 0) + 1;
    if (mine > 6 || M.fbAll >= 120) return res.status(429).json({ ok: false, error: 'too many' });
    M.fbBy.set(u, mine); M.fbAll++;
    const [dev, os] = deviceOf(m, ua, p), id = createHash('sha1').update(u + '|' + now + '|' + text).digest('hex').slice(0, 12);
    doc.fb[id] = { k: kind, m: text, at: now, day: today, p: p === 'a' ? 'app' : 'web', d: dev, o: os, v: clip(m.v, 16), w: clip(m.w, 24), s: u.slice(0, 5), done: false };
    M.dirty = true; await flushSoon(true);
    return res.status(200).json({ ok: true });
  } else if (m.t === 'bug') {
    const msg = clip(m.m, 300), st = clip(m.st, 1500);
    if (!msg) return res.status(400).json({ ok: false });
    const hour = Math.floor(now / 3600000); if (hour !== M.bugHour) { M.bugHour = hour; M.bugWrites = 0; }
    if (M.bugWrites++ > 200) return res.status(429).json({ ok: false });
    const h = createHash('sha1').update(msg + '|' + st.split('\n').slice(0, 2).join('|')).digest('hex').slice(0, 12);
    const g = (doc.bugs[h] ||= { m: msg, st, first: today, last: today, n: 0, days: [], v: '', p: '', w: '', ua: '' });
    g.n++; g.last = today; if (!g.days.includes(today)) g.days.push(today);
    g.v = clip(m.v, 16); g.p = p === 'a' ? 'app' : 'web'; g.w = clip(m.w, 24); g.ua = clip(req.headers['user-agent'], 160); g.at = now; g.fixed = false;
    M.dirty = true;
  } else return res.status(400).json({ ok: false });
  await flushSoon();
  res.status(200).json({ ok: true });
}

async function stats(req, res) {
  const key = String(req.query.key || req.headers['x-key'] || '');
  if (!key || sha(key) !== KEY_HASH) return res.status(401).json({ ok: false, error: 'wrong key' });
  const doc = await load(req.query.fresh === '1');
  if (req.query.fixed) { // mark a bug as handled (it shows again if it happens again)
    const g = doc.bugs[String(req.query.fixed)]; if (g) { g.fixed = true; M.dirty = true; await flushSoon(true); }
  }
  for (const [q, done] of [['fbdone', true], ['fbopen', false]]) { // mark feedback as handled, or open it again
    const f = req.query[q] && doc.fb[String(req.query[q])]; if (f) { f.done = done; f.dt = Date.now(); M.dirty = true; await flushSoon(true); }
  }
  const now = Date.now(), today = dayKey(), d7 = daysAgo(6), d30 = daysAgo(29);
  for (const [u, v] of M.live) if (now - v.t > 100000) M.live.delete(u);
  const live = [...M.live.values()];
  let nToday = 0, n7 = 0, n30 = 0, all = 0, web = 0, app = 0, newToday = 0;
  const count = () => Object.fromEntries([...DEVS, 'unknown'].map(k => [k, 0]));
  const devices = { all: count(), today: count(), online: count() }, os = Object.fromEntries([...OSES, 'unknown'].map(k => [k, 0]));
  for (const [first, last, p, , dev, o] of Object.values(doc.users)) {
    all++; if (p === 'a') app++; else web++;
    if (last === today) nToday++; if (last >= d7) n7++; if (last >= d30) n30++; if (first === today) newToday++;
    const dk = dev || (p === 'a' ? 'app' : 'unknown'); devices.all[dk]++; if (last === today) devices.today[dk]++;
    os[o || 'unknown']++;
  }
  for (const v of live) devices.online[v.d || 'unknown']++;
  const mins = (d) => Math.round((doc.play[d] || 0) * BEAT_MIN);
  const daily = []; for (let i = 29; i >= 0; i--) { const d = daysAgo(i); daily.push({ day: d, n: doc.daily[d] || 0, min: mins(d), peak: doc.peak[d] || 0 }); }
  const sumMin = (from) => Math.round(Object.entries(doc.play).reduce((t, [d, n]) => t + (d >= from ? n : 0), 0) * BEAT_MIN);
  const play = { today: mins(today), avgToday: nToday ? Math.round(mins(today) / nToday) : 0, week: sumMin(d7), month: sumMin(d30), all: sumMin('') };
  const peak = { today: doc.peak[today] || 0, all: doc.peakAll[0], allDay: doc.peakAll[1] || '' };
  const feedback = Object.entries(doc.fb).map(([id, f]) => ({ id, ...f })).sort((a, b) => b.at - a.at);
  const bugs = Object.entries(doc.bugs).map(([h, g]) => ({ h, ...g })).sort((a, b) => (a.at || 0) < (b.at || 0) ? 1 : -1);
  await flushSoon();
  res.status(200).json({ ok: true, now, today,
    online: { total: live.length, web: live.filter(v => v.p === 'w').length, app: live.filter(v => v.p === 'a').length, inStore: live.filter(v => v.s).length },
    today: nToday, newToday, week: n7, month: n30, all, platforms: { web, app }, daily, bugs,
    play, peak, devices, os, feedback, feedbackOpen: feedback.filter(f => !f.done).length,
    lastHeartbeat: M.lastHb || null, saved: !M.dirty, storage: !!process.env.BLOB_READ_WRITE_TOKEN, storageError: M.flushErr || '' });
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'content-type, x-key');
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method === 'POST') return await ingest(req, res);
    // a public health check (no numbers): is the service up, is storage connected
    if (req.method === 'GET' && req.query.health !== undefined) return res.status(200).json({ ok: true, storage: !!process.env.BLOB_READ_WRITE_TOKEN, storageError: M.flushErr || '', key: process.env.ADMIN_KEY ? 'env' : 'built-in' });
    if (req.method === 'GET') return await stats(req, res);
    res.status(405).end();
  } catch (e) { console.error(e); res.status(500).json({ ok: false }); }
}
