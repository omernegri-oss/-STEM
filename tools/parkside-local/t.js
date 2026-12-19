// Supermarket stats and the owner's dashboard: one Vercel function.
//   POST /api/t                 the game sends a heartbeat every 45 s ({t:'hb'}), error reports ({t:'bug'}) and the
//                               feedback players write with the in-game button ({t:'fb'}: complaint, request, bug, other)
//   GET  /admin                 (rewritten to /api/t?r=page) the dashboard page, or the sign-in page without a session
//   POST /api/t?r=login         {key} from the private link: answers with a session cookie (HttpOnly, 365 days)
//   POST /api/t?r=logout        ends the session
//   GET  /api/t?r=data          the numbers (session cookie, or the key in an x-key header for scripts)
//   POST /api/t?r=set           {fb, st: new|progress|closed} or {bug, fixed}: the dashboard's buttons
//   GET  /api/t?health          a public health check (no numbers)
// Every page and request with data checks the session (or the key) here, on the server.
// Who is online right now lives in memory (heartbeats rebuild it within a minute after a restart). Everything else is
// one small JSON document in Vercel Blob: players (first day, last day, platform, device), unique players per day,
// sessions per day, play time per day, the most players online at once, itch.io snapshots, bugs and feedback.
// No names, no IP addresses: a player is a random id made by their browser.
import { put, head, del, BlobNotFoundError } from './disk.mjs';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { loginPage, dashboardPage } from './pages.mjs';

const TZ = 'Asia/Jerusalem';
const dayKey = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const daysAgo = (n) => dayKey(new Date(Date.now() - n * 86400000));
const addDays = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const ID = /^[a-z0-9]{8,24}$/, SID = /^[a-z0-9]{6,16}$/;
const clip = (s, n) => String(s ?? '').slice(0, n);
const sha = (x) => createHash('sha256').update(String(x)).digest('hex');
// the owner's key: ADMIN_KEY in the project's environment variables, otherwise the built-in one (only its hash is here)
const KEY_HASH = process.env.ADMIN_KEY ? sha(process.env.ADMIN_KEY) : '0a5107ebc947ddcb0743f70b5a5b7bc126b51da0166df7e9d0b88c56e6cb9dfd';
// where the data file lives: a path nobody can work out from this code (it depends on the storage token). Older
// versions kept it at a path made from the key's hash; it is moved on the first save.
const TOKEN = process.env.BLOB_READ_WRITE_TOKEN || '';
// Test links (Vercel preview deployments) keep their own copy: it starts from the live numbers, but a test link never
// writes to or removes the live file, so trying things there cannot change what the live dashboard shows.
const PREVIEW = process.env.VERCEL_ENV === 'preview';
const LIVE_PATH = () => `${sha('stats-file|' + TOKEN).slice(0, 32)}/data.json`;
const PATH = () => (PREVIEW ? `${sha('stats-file|preview|' + TOKEN).slice(0, 32)}/data.json` : LIVE_PATH());
const OLD_PATH = () => `${KEY_HASH.slice(0, 20)}/data.json`;
const blob = () => globalThis.__statsBlob || { put, head, del }; // tests put a stand-in for Vercel Blob here

const M = (globalThis.__stats ||= { live: new Map(), doc: null, loadedAt: 0, flushedAt: 0, dirty: false, soft: false, lock: Promise.resolve(), bugWrites: 0, bugHour: 0, lastHb: 0, pruned: 0, fbHour: 0, fbAll: 0, fbBy: new Map(), itch: null, loginHour: 0, loginFails: 0, secret: randomBytes(32).toString('hex'), oldUrl: '' });
const empty = () => ({ v: 3, since: '', users: {}, daily: {}, sess: {}, ssIds: {}, bugs: {}, play: {}, peak: {}, peakAll: [0, '', 0], fb: {}, itch: {} });
const STATUSES = ['new', 'progress', 'closed'];
function fill(d) {
  for (const [k, v] of Object.entries(empty())) if (d[k] === undefined) d[k] = v;
  for (const f of Object.values(d.fb)) if (!STATUSES.includes(f.st)) f.st = f.done ? 'closed' : 'new'; // older: handled or not
  if (!d.since) { // when collection began: the first day anything was recorded
    const days = [...Object.keys(d.daily), ...Object.values(d.users).map(u => u[0])].filter(Boolean).sort();
    d.since = days[0] || dayKey();
  }
  return d;
}
const BEAT_MIN = 0.75; // one counted heartbeat = 45 seconds of play
const ONLINE_MS = 100000; // connected now = a heartbeat in the last 100 s (the game sends one every 45 s)
const SESSION_GAP = 30 * 60000; // older versions of the game send no session id: a new session after 30 quiet minutes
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

// ------------------------------------------------------------------ storage
// null only when the file does not exist. Any other failure (no connection, storage down) throws: a save then waits
// until the numbers can be read again, so a half-empty copy in memory is never written over the real ones.
async function readAt(path) {
  let h;
  try { h = await blob().head(path); } catch (e) { if (e instanceof BlobNotFoundError) return null; throw e; }
  if(h.localDoc)return {doc:h.localDoc};
  const r = await fetch(`${h.url}?t=${Date.now()}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(`could not read the saved numbers (${r.status})`);
  return { doc: await r.json(), url: h.url };
}
async function readRemote() {
  if (!TOKEN) return null;
  const now = await readAt(PATH());
  if (PREVIEW) { // a test link: its own file, or the first copy of the live numbers (read only)
    if (now) return now.doc;
    const live = (await readAt(LIVE_PATH())) || (await readAt(OLD_PATH()));
    if (live) { live.doc.copiedAt ||= Date.now(); M.dirty = true; return live.doc; }
    return null;
  }
  // the file older versions used: moved here by the next save. It is checked every time, because an instance of the
  // older version may still be running for a moment after an update and write it again.
  const old = await readAt(OLD_PATH());
  if (old) { M.oldUrl = old.url; M.dirty = true; return now ? merge(now.doc, old.doc) : old.doc; }
  return now ? now.doc : null;
}
// union of two documents (another instance may have written since we last read)
function merge(a, b) {
  fill(a); if (!b) return a;
  fill(b);
  if (b.since && b.since < a.since) a.since = b.since;
  if (b.copiedAt && !a.copiedAt) a.copiedAt = b.copiedAt;
  for (const [u, [first, last, p, n, dev, os]] of Object.entries(b.users || {})) {
    const x = a.users[u];
    if (!x) a.users[u] = [first, last, p, n, dev, os];
    else { if (first < x[0]) x[0] = first; if (last > x[1] || (last === x[1] && !x[4])) { x[1] = last; if (dev) { x[4] = dev; x[5] = os; } } x[3] = Math.max(x[3] || 1, n || 1); }
  }
  // counters: another instance may have counted too; the larger count wins (never counted twice)
  for (const k of ['daily', 'play', 'peak', 'sess']) for (const [d, n] of Object.entries(b[k] || {})) a[k][d] = Math.max(a[k][d] || 0, n);
  for (const [s, d] of Object.entries(b.ssIds || {})) a.ssIds[s] ||= d;
  if (b.peakAll && b.peakAll[0] > a.peakAll[0]) a.peakAll = b.peakAll;
  for (const [d, y] of Object.entries(b.itch || {})) { // the day's first and last itch.io numbers
    const x = a.itch[d];
    if (!x) a.itch[d] = y; else { if (y[2] < x[2]) { x[0] = y[0]; x[1] = y[1]; x[2] = y[2]; } if (y[5] > x[5]) { x[3] = y[3]; x[4] = y[4]; x[5] = y[5]; } }
  }
  for (const [id, f] of Object.entries(b.fb || {})) { const x = a.fb[id]; if (!x) a.fb[id] = f; else if ((f.dt || 0) > (x.dt || 0)) { x.st = f.st; x.done = f.st === 'closed'; x.dt = f.dt; } } // the later click wins
  for (const [h, g] of Object.entries(b.bugs || {})) {
    const x = a.bugs[h];
    if (!x) a.bugs[h] = g; else { if (g.first < x.first) x.first = g.first; if (g.last > x.last) x.last = g.last; x.n = Math.max(x.n, g.n); x.days = [...new Set([...(x.days || []), ...(g.days || [])])].sort().slice(-60); x.fixed = x.fixed || g.fixed; }
  }
  return a;
}
async function load(force = false) {
  if (M.doc && !force && Date.now() - M.loadedAt < 10 * 60000) return M.doc;
  let remote = null, ok = true;
  try { remote = await readRemote(); M.readErr = ''; } catch (e) { ok = false; M.readErr = String((e && e.message) || e).slice(0, 200); console.error('read failed', M.readErr); }
  M.doc = merge(M.doc || fill(empty()), remote); if (ok) M.loadedAt = Date.now(); // after a failure: tried again next time
  return M.doc;
}
// Storage writes are limited (Vercel Blob counts every one), heartbeats are frequent. New players and bugs are written
// within two minutes; play time, sessions, peaks and devices every 20 minutes and when a player leaves; feedback and
// the dashboard's buttons at once.
function flushSoon(now = false, leaving = false) {
  if (!M.dirty && !M.soft) return M.lock;
  const since = Date.now() - M.flushedAt;
  if (!now && !(M.dirty && since > 120000) && !(M.soft && since > (leaving ? 180000 : 20 * 60000))) return M.lock;
  M.flushedAt = Date.now(); M.dirty = false; M.soft = false;
  M.lock = M.lock.then(async () => {
    try {
      if (!TOKEN) throw new Error('no storage connected (BLOB_READ_WRITE_TOKEN)');
      merge(M.doc, await readRemote());
      // keep the document small: 400 days of history, the newest 200 bugs and 300 feedback messages
      for (const k of ['daily', 'play', 'peak', 'sess', 'itch']) { const ds = Object.keys(M.doc[k]).sort(); for (const d of ds.slice(0, -400)) delete M.doc[k][d]; }
      const yesterday = daysAgo(1); for (const [s, d] of Object.entries(M.doc.ssIds)) if (d < yesterday) delete M.doc.ssIds[s];
      const bugs = Object.entries(M.doc.bugs).sort((a, b) => (a[1].last < b[1].last ? 1 : -1)); for (const [h] of bugs.slice(200)) delete M.doc.bugs[h];
      const fbs = Object.entries(M.doc.fb).sort((a, b) => b[1].at - a[1].at); for (const [id] of fbs.slice(300)) delete M.doc.fb[id];
      await blob().put(PATH(), JSON.stringify(M.doc), { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json', cacheControlMaxAge: 60 });
      if (M.oldUrl) { const u = M.oldUrl; M.oldUrl = ''; await blob().del(u).catch(() => {}); } // moved: remove the old copy
      M.flushErr = '';
    } catch (e) { M.dirty = true; M.flushedAt = 0; M.flushErr = String((e && e.message) || e).slice(0, 200); console.error('flush failed', M.flushErr); }
  });
  return M.lock;
}

// ------------------------------------------------------------------ itch.io (views and downloads of the game's page)
// With an itch.io API key in ITCH_API_KEY (and optionally ITCH_GAME: the game's id or the end of its address), the
// totals are read at most every 15 minutes. The first numbers of each day are kept, so the dashboard can show what
// happened today, this week and this month. The key is never sent to the browser or written to the data file.
async function itchRefresh(doc, force = false) {
  const key = process.env.ITCH_API_KEY;
  if (!key) return { configured: false };
  const fresh = M.itch && Date.now() - M.itch.at < (M.itch.err ? 5 : 15) * 60000;
  if (fresh && !force) return M.itch;
  const hide = (s) => String(s).split(key).join('…').slice(0, 160);
  try {
    const r = await fetch(`https://itch.io/api/1/${encodeURIComponent(key)}/my-games`, { signal: AbortSignal.timeout(4000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.errors) throw new Error((j.errors || ['itch.io answered ' + r.status]).join(', '));
    const want = String(process.env.ITCH_GAME || 'supermarket'), games = j.games || [];
    const g = games.find(x => String(x.id) === want) || games.find(x => String(x.url || '').replace(/\/$/, '').endsWith('/' + want)) || games[0];
    if (!g) throw new Error('there are no games on this itch.io account');
    const v = +g.views_count || 0, dl = +g.downloads_count || 0, now = Date.now(), today = dayKey();
    const x = doc.itch[today];
    if (!x) { doc.itch[today] = [v, dl, now, v, dl, now]; M.soft = true; } else if (x[3] !== v || x[4] !== dl) { x[3] = v; x[4] = dl; x[5] = now; M.soft = true; }
    M.itch = { configured: true, at: now, title: clip(g.title, 80), url: clip(g.url, 200), views: v, downloads: dl, purchases: +g.purchases_count || 0, published: clip(g.published_at || g.created_at, 40) };
  } catch (e) { M.itch = { configured: true, at: Date.now(), err: hide(e.message || e) }; }
  return M.itch;
}
// views and downloads since the first snapshot on or after a day (null when there is none yet)
function itchSince(doc, from, cur) {
  const day = Object.keys(doc.itch).sort().find(d => d >= from);
  if (!day || !cur || cur.err) return null;
  const x = doc.itch[day];
  return { from: day, at: x[2], views: cur.views - x[0], downloads: cur.downloads - x[1] };
}

// ------------------------------------------------------------------ owner sessions
// The private link carries the key after a # (never sent to servers or kept in logs). The sign-in page sends it once;
// the answer is a cookie that only this site can read or send (HttpOnly, Secure, SameSite=Strict), signed with a
// secret only the server knows. Changing ADMIN_KEY signs everyone out.
const COOKIE = process.env.MARKET_DATA ? 'st_market24_local' : 'st_owner', SESSION_DAYS = 365;
const secret = () => sha('session|' + KEY_HASH + '|' + (process.env.SESSION_SECRET || TOKEN || M.secret));
const mac = (exp) => createHmac('sha256', secret()).update('owner|' + exp).digest('hex');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
const keyOk = (k) => !!k && same(sha(k), KEY_HASH);
function cookieOf(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) { const [k, ...v] = part.trim().split('='); if (k === name) return decodeURIComponent(v.join('=')); }
  return '';
}
function renew(req,res){
  if(!signedIn(req))return false;
  const exp=Date.now()+SESSION_DAYS*86400000;
  setCookie(req,res,exp+'.'+mac(exp),SESSION_DAYS*86400);
  return true;
}
function signedIn(req) {
  const [exp, sig] = cookieOf(req, COOKIE).split('.');
  return !!exp && +exp > Date.now() && same(sig || '', mac(exp));
}
const local = (req) => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(String(req.headers.host || ''));
const setCookie = (req, res, value, maxAge) => res.setHeader('Set-Cookie', `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${local(req) ? '' : '; Secure'}`);
// requests that change something must come from the dashboard page itself
function sameOrigin(req) {
  const o = String(req.headers.origin || ''), h = String(req.headers.host || '');
  return !!o && !!h && (o === `https://${h}` || (local(req) && o === `http://${h}`));
}
const bodyOf = (req) => { let b = req.body; if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = null; } } return b && typeof b === 'object' ? b : {}; };
function pageHeaders(res, nonce) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`);
}

async function owner(req, res, r) {
  if (r === 'page') {
    const nonce = randomBytes(16).toString('base64');
    pageHeaders(res, nonce);
    return res.status(200).end(renew(req,res) ? dashboardPage(nonce) : loginPage(nonce));
  }
  res.setHeader('Cache-Control', 'no-store');
  if (r === 'login') {
    if (req.method !== 'POST' || !sameOrigin(req)) return res.status(403).json({ ok: false, error: 'not allowed' });
    const hour = Math.floor(Date.now() / 3600000); if (hour !== M.loginHour) { M.loginHour = hour; M.loginFails = 0; }
    if (M.loginFails >= 30) return res.status(429).json({ ok: false, error: 'too many tries, wait an hour' });
    if (!keyOk(String(bodyOf(req).key || ''))) { M.loginFails++; return res.status(401).json({ ok: false, error: 'wrong key' }); }
    const exp = Date.now() + SESSION_DAYS * 86400000;
    setCookie(req, res, `${exp}.${mac(exp)}`, SESSION_DAYS * 86400);
    return res.status(200).json({ ok: true });
  }
  if (r === 'logout') {
    if (req.method !== 'POST' || !sameOrigin(req)) return res.status(403).json({ ok: false });
    setCookie(req, res, '', 0);
    return res.status(200).json({ ok: true });
  }
  // everything below needs the owner: a session cookie, or the key in a header (scripts, tests)
  const byKey = keyOk(String(req.headers['x-key'] || ''));
  if (!byKey && !renew(req,res)) return res.status(401).json({ ok: false, error: 'sign in with your private link' });
  if (r === 'set') {
    if (req.method !== 'POST' || (!byKey && !sameOrigin(req))) return res.status(403).json({ ok: false });
    const b = bodyOf(req), doc = await load();
    if (b.fb != null) {
      const f = Object.hasOwn(doc.fb, String(b.fb)) ? doc.fb[String(b.fb)] : null; // own messages only (not __proto__)
      if (!f || !STATUSES.includes(b.st)) return res.status(400).json({ ok: false });
      f.st = b.st; f.done = b.st === 'closed'; f.dt = Date.now();
    } else if (b.bug != null) {
      const g = Object.hasOwn(doc.bugs, String(b.bug)) ? doc.bugs[String(b.bug)] : null; if (!g) return res.status(400).json({ ok: false });
      g.fixed = !!b.fixed; // a fixed bug shows again if it happens again
    } else return res.status(400).json({ ok: false });
    M.dirty = true; await flushSoon(true);
    return res.status(200).json({ ok: true, saved: !M.dirty, storageError: M.flushErr || '' });
  }
  if (r === 'data') return stats(req, res);
  res.status(404).json({ ok: false });
}

// ------------------------------------------------------------------ the game's messages
async function ingest(req, res) {
  let m = req.body;
  if (typeof m === 'string') { try { m = JSON.parse(m); } catch { m = null; } }
  if (!m || !ID.test(String(m.u || ''))) return res.status(400).json({ ok: false });
  const u = m.u, p = m.p === 'app' ? 'a' : 'w', today = dayKey(), now = Date.now();
  const doc = await load();
  const ua = req.headers['user-agent'];
  if (m.t === 'hb') {
    const [dev, os] = deviceOf(m, ua, p), prev = M.live.get(u);
    // a session: one start of the game (a page load, a start of the app) until it is closed
    const ss = SID.test(String(m.ss || '')) ? m.ss : '';
    if (ss ? !doc.ssIds[ss] : !prev || now - prev.t > SESSION_GAP) { if (ss) doc.ssIds[ss] = today; doc.sess[today] = (doc.sess[today] || 0) + 1; M.soft = true; }
    // play time: every heartbeat is about 45 s of play; extra beats (switching back to the tab) are not counted
    const counted = !prev || now - prev.c >= 30000;
    M.live.set(u, { t: now, p, d: dev, s: m.s ? 1 : 0, v: clip(m.v, 16), c: counted ? now : prev.c }); M.lastHb = now;
    if (counted) { doc.play[today] = (doc.play[today] || 0) + 1; M.soft = true; }
    // the most players online at once (today, and ever)
    if (now - M.pruned > 10000) { M.pruned = now; for (const [k, v] of M.live) if (now - v.t > ONLINE_MS) M.live.delete(k); }
    const n = M.live.size;
    if (n > (doc.peak[today] || 0)) { doc.peak[today] = n; M.soft = true; }
    if (n > doc.peakAll[0]) { doc.peakAll = [n, today, now]; M.soft = true; }
    const x = doc.users[u];
    if (!x) { doc.users[u] = [today, today, p, 1, dev, os]; doc.daily[today] = (doc.daily[today] || 0) + 1; M.dirty = true; }
    else {
      if (x[1] !== today) { x[1] = today; x[2] = p; x[3] = (x[3] || 1) + 1; doc.daily[today] = (doc.daily[today] || 0) + 1; M.dirty = true; }
      if (x[4] !== dev || x[5] !== os) { x[4] = dev; x[5] = os; M.soft = true; }
    }
    await itchRefresh(doc); // at most every 15 minutes, so each day has its first itch.io numbers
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
    doc.fb[id] = { k: kind, m: text, at: now, day: today, p: p === 'a' ? 'app' : 'web', d: dev, o: os, v: clip(m.v, 16), w: clip(m.w, 24), s: u.slice(0, 5), st: 'new', done: false };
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

// ------------------------------------------------------------------ the numbers for the dashboard
async function stats(req, res) {
  const doc = await load(req.query.fresh === '1');
  const now = Date.now(), today = dayKey();
  // calendar periods in Israel time: the week starts on Sunday, the month on the 1st
  const weekStart = addDays(today, -new Date(today + 'T12:00:00Z').getUTCDay()), monthStart = today.slice(0, 8) + '01';
  for (const [u, v] of M.live) if (now - v.t > ONLINE_MS) M.live.delete(u);
  const live = [...M.live.values()];
  let nToday = 0, nWeek = 0, nMonth = 0, all = 0, web = 0, app = 0, newToday = 0, newWeek = 0, newMonth = 0, returning = 0;
  const count = () => Object.fromEntries([...DEVS, 'unknown'].map(k => [k, 0]));
  const devices = { all: count(), today: count(), online: count() }, os = Object.fromEntries([...OSES, 'unknown'].map(k => [k, 0]));
  for (const [first, last, p, days, dev, o] of Object.values(doc.users)) {
    all++; if (p === 'a') app++; else web++;
    if (last === today) nToday++; if (last >= weekStart) nWeek++; if (last >= monthStart) nMonth++;
    if (first === today) newToday++; if (first >= weekStart) newWeek++; if (first >= monthStart) newMonth++;
    if ((days || 1) > 1) returning++;
    const dk = dev || (p === 'a' ? 'app' : 'unknown'); devices.all[dk]++; if (last === today) devices.today[dk]++;
    os[o || 'unknown']++;
  }
  for (const v of live) devices.online[v.d || 'unknown']++;
  const sum = (obj, from) => Object.entries(obj).reduce((t, [d, n]) => t + (d >= from ? n : 0), 0);
  const mins = (d) => Math.round((doc.play[d] || 0) * BEAT_MIN);
  const daily = []; for (let i = 29; i >= 0; i--) { const d = daysAgo(i); daily.push({ day: d, n: doc.daily[d] || 0, sess: doc.sess[d] || 0, min: mins(d), peak: doc.peak[d] || 0 }); }
  const sessFrom = Object.keys(doc.sess).sort()[0] || today;
  const sessions = { today: doc.sess[today] || 0, week: sum(doc.sess, weekStart), month: sum(doc.sess, monthStart), all: sum(doc.sess, ''), since: sessFrom };
  const play = { today: mins(today), avgToday: nToday ? Math.round(mins(today) / nToday) : 0, week: Math.round(sum(doc.play, weekStart) * BEAT_MIN), month: Math.round(sum(doc.play, monthStart) * BEAT_MIN), all: Math.round(sum(doc.play, '') * BEAT_MIN) };
  const peak = { today: doc.peak[today] || 0, all: doc.peakAll[0], allDay: doc.peakAll[1] || '' };
  const cur = await itchRefresh(doc, req.query.fresh === '1');
  const itchDays = Object.keys(doc.itch).sort();
  const itch = cur.configured === false ? { configured: false } : { ...cur, today: itchSince(doc, today, cur), week: itchSince(doc, weekStart, cur), month: itchSince(doc, monthStart, cur), since: itchDays[0] || '',
    daily: itchDays.slice(-30).map((d, i, a) => { const x = doc.itch[d], nx = doc.itch[a[i + 1]]; const end = nx ? [nx[0], nx[1]] : [x[3], x[4]]; return { day: d, views: end[0] - x[0], downloads: end[1] - x[1], partial: !nx }; }) };
  const feedback = Object.entries(doc.fb).map(([id, f]) => ({ id, k: f.k, m: f.m, at: f.at, p: f.p, d: f.d, o: f.o, v: f.v, w: f.w, s: f.s, st: f.st })).sort((a, b) => b.at - a.at);
  const bugs = Object.entries(doc.bugs).map(([h, g]) => ({ h, ...g })).sort((a, b) => (a.at || 0) < (b.at || 0) ? 1 : -1);
  await flushSoon();
  res.status(200).json({ ok: true, now, tz: TZ, today, since: doc.since, weekStart, monthStart,
    online: { total: live.length, web: live.filter(v => v.p === 'w').length, app: live.filter(v => v.p === 'a').length, inStore: live.filter(v => v.s).length },
    players: { today: nToday, week: nWeek, month: nMonth, all, newToday, newWeek, newMonth, returning, web, app },
    sessions, daily, bugs, play, peak, devices, os, itch, feedback,
    feedbackCounts: Object.fromEntries(STATUSES.map(s => [s, feedback.filter(f => f.st === s).length])),
    lastHeartbeat: M.lastHb || null, saved: !M.dirty, storage: !!TOKEN, storageError: M.flushErr || M.readErr || '', preview: PREVIEW, copiedAt: doc.copiedAt || null });
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const r = String(req.query.r || '');
    if (r) return await owner(req, res, r); // the owner's pages and requests: same site only, no CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'content-type');
    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method === 'POST') return await ingest(req, res);
    // a public health check (no numbers): is the service up, is storage connected
    if (req.method === 'GET' && req.query.health !== undefined) return res.status(200).json({ ok: true, storage: !!TOKEN, storageError: M.flushErr || M.readErr || '', key: process.env.ADMIN_KEY ? 'env' : 'built-in', itch: !!process.env.ITCH_API_KEY, preview: PREVIEW });
    // the old dashboard asked here with ?key=: it moved to /admin
    if (req.method === 'GET') return res.status(401).json({ ok: false, error: 'the dashboard moved to /admin' });
    res.status(405).end();
  } catch (e) { console.error(e); res.status(500).json({ ok: false }); }
}


