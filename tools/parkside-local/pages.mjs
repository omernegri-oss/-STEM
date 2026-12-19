// The owner's dashboard pages, sent by api/t.js only after it has checked who is asking:
//   loginPage  - for anyone without a session: takes the key from the private link (after the #), swaps it for a
//                session cookie, removes it from the address bar. Shows no numbers.
//   dashboardPage - the numbers, the feedback list with statuses, error reports and how everything is counted.
// Both get a fresh nonce for their one script (the page's Content-Security-Policy allows nothing else).

const STYLE = `
:root { color-scheme: dark; --bg: #0f1113; --panel: #171a1d; --raise: #1f2327; --line: #2b3035; --ink: #ecefec; --muted: #9aa1a6; --faint: #6c7378;
  --accent: #3fa46f; --accent-ink: #ffffff; --bar: #3fa46f; --bar-hover: #6cc596; --grid: #262b30;
  --good: #46b97a; --warn: #e3a33b; --bad: #e0574d; --info: #5b9be0; --focus: #8fd3ad; }
@media (prefers-color-scheme: light) { :root:not([data-theme="dark"]) { color-scheme: light; --bg: #f4f5f3; --panel: #ffffff; --raise: #f0f2ef; --line: #dde1dc; --ink: #1b1f1d; --muted: #5d655f; --faint: #8b938d;
  --accent: #23784b; --bar: #2f8a5b; --bar-hover: #1f6b43; --grid: #e7eae6; --good: #23784b; --warn: #a3650a; --bad: #b8382f; --info: #2f6db3; --focus: #23784b; } }
* { box-sizing: border-box; }
html, body { margin: 0; background: var(--bg); color: var(--ink); }
body { font: 15px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; -webkit-font-smoothing: antialiased; }
main { max-width: 1080px; margin: 0 auto; padding: 20px 16px 64px; }
h1 { font-size: 21px; margin: 0; letter-spacing: -0.01em; }
h2 { font-size: 15px; margin: 30px 0 10px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); font-weight: 650; }
h2 small { text-transform: none; letter-spacing: 0; font-weight: 400; color: var(--faint); margin-left: 6px; }
a { color: var(--accent); }
button, select, input { font: inherit; color: var(--ink); }
button { background: var(--raise); border: 1px solid var(--line); border-radius: 8px; padding: 6px 12px; cursor: pointer; }
button:hover { border-color: var(--accent); }
button.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); font-weight: 600; }
:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.muted { color: var(--muted); } .faint { color: var(--faint); } .small { font-size: 13px; }
.num { font-variant-numeric: tabular-nums; }
`;

export function loginPage(nonce) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">
<title>Owner dashboard · Supermarket</title>
<style>${STYLE}
.gate { max-width: 440px; margin: 16vh auto 0; padding: 0 16px; }
.card { background: var(--panel); border: 1px solid var(--line); border-radius: 14px; padding: 24px; }
.card p { margin: 10px 0; color: var(--muted); }
.card input { width: 100%; padding: 10px 12px; border-radius: 8px; border: 1px solid var(--line); background: var(--raise); margin: 6px 0 12px; }
.err { color: var(--bad); min-height: 22px; font-size: 14px; }
</style></head>
<body><div class="gate"><div class="card">
  <h1>Owner dashboard</h1>
  <p id="msg">This page is private. Open it with your private link.</p>
  <form id="f"><label class="small muted" for="k">Or paste the private link (or just the key) here</label>
  <input id="k" type="password" autocomplete="off" spellcheck="false" placeholder="https://…/admin#key=…">
  <div class="err" id="err" role="alert"></div>
  <button class="primary" type="submit">Sign in</button></form>
</div><p class="small faint" style="text-align:center;margin-top:14px">Supermarket game · owner only</p></div>
<script nonce="${nonce}">
const err = document.getElementById('err'), msg = document.getElementById('msg');
const keyFrom = (s) => { s = String(s || '').trim(); const m = s.match(/[#&?]key=([^&#\\s]+)/); return m ? decodeURIComponent(m[1]) : (/^[\\w-]{8,200}$/.test(s) ? s : ''); };
async function signIn(key) {
  err.textContent = '';
  const r = await fetch('/api/t?r=login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key }), credentials: 'same-origin' }).catch(() => null);
  if (r && r.ok) { location.replace('/admin'); return; }
  err.textContent = !r ? 'No connection. Try again.' : r.status === 429 ? 'Too many tries. Wait an hour and try again.' : 'That link or key is not right.';
  msg.textContent = 'This page is private. Open it with your private link.';
}
// the key from the link: taken out of the address bar (and the browser history) at once
const fromLink = keyFrom(location.hash);
if (location.hash) history.replaceState(null, '', location.pathname);
if (fromLink) { msg.textContent = 'Signing in…'; signIn(fromLink); }
document.getElementById('f').addEventListener('submit', (e) => { e.preventDefault(); const k = keyFrom(document.getElementById('k').value); if (k) signIn(k); else err.textContent = 'Paste the whole private link, or the key.'; });
</script></body></html>`;
}

export function dashboardPage(nonce) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">
<title>Owner dashboard · Supermarket</title>
<style>${STYLE}
header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
header .meta { margin-top: 4px; font-size: 13px; color: var(--muted); }
header .meta b { color: var(--ink); font-weight: 600; }
.actions { display: flex; gap: 8px; }
.banner { margin-top: 14px; padding: 10px 14px; border-radius: 10px; border: 1px solid var(--line); background: var(--panel); font-size: 14px; }
.banner.warn { border-color: color-mix(in srgb, var(--warn) 60%, transparent); }
.banner.bad { border-color: color-mix(in srgb, var(--bad) 60%, transparent); }
.grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
@media (max-width: 820px) { .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.tile { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 13px 15px 12px; min-width: 0; }
.tile .lbl { font-size: 13px; color: var(--muted); }
.tile .val { font-size: 32px; font-weight: 700; line-height: 1.15; margin-top: 2px; font-variant-numeric: tabular-nums; }
.tile .sub { font-size: 12px; color: var(--faint); margin-top: 3px; }
.now { display: flex; align-items: center; gap: 18px; flex-wrap: wrap; background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 14px 18px; }
.now .val { font-size: 46px; font-weight: 750; line-height: 1; font-variant-numeric: tabular-nums; }
.now .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--good); display: inline-block; margin-right: 8px; animation: pulse 1.8s infinite; }
@keyframes pulse { 50% { opacity: .35; } }
@media (prefers-reduced-motion: reduce) { .now .dot { animation: none; } }
.panel { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 14px 16px; }
.chart { position: relative; height: 190px; margin-top: 6px; }
.chart svg { display: block; width: 100%; height: 100%; overflow: visible; }
.chart .tip { position: absolute; pointer-events: none; background: var(--raise); border: 1px solid var(--line); border-radius: 8px; padding: 7px 10px; font-size: 12.5px; white-space: nowrap; box-shadow: 0 6px 20px rgba(0,0,0,.25); transform: translate(-50%, calc(-100% - 10px)); display: none; z-index: 2; }
.chart .tip b { display: block; font-size: 13px; margin-bottom: 2px; }
.chead { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.chead .title { font-weight: 650; }
table { width: 100%; border-collapse: collapse; font-size: 13px; font-variant-numeric: tabular-nums; }
th, td { text-align: right; padding: 5px 8px; border-bottom: 1px solid var(--grid); }
th:first-child, td:first-child { text-align: left; }
th { color: var(--muted); font-weight: 600; }
.tablewrap { max-height: 300px; overflow: auto; margin-top: 10px; }
.filters { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-bottom: 12px; }
.filters select, .filters input { background: var(--raise); border: 1px solid var(--line); border-radius: 8px; padding: 6px 10px; }
.filters input { flex: 1; min-width: 160px; }
.seg { display: inline-flex; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
.seg button { border: 0; border-radius: 0; background: var(--raise); padding: 6px 11px; }
.seg button + button { border-left: 1px solid var(--line); }
.seg button[aria-pressed="true"] { background: var(--accent); color: var(--accent-ink); }
.fb { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px; margin-bottom: 10px; display: grid; grid-template-columns: 1fr auto; gap: 6px 14px; }
.fb .msg { white-space: pre-wrap; word-break: break-word; grid-column: 1; }
.fb .top { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font-size: 13px; color: var(--muted); grid-column: 1; }
.fb .side { grid-column: 2; grid-row: 1 / span 3; align-self: start; }
.fb .side select { background: var(--raise); border: 1px solid var(--line); border-radius: 8px; padding: 5px 8px; }
.fb .meta { font-size: 12px; color: var(--faint); grid-column: 1; }
.fb.closed { opacity: .62; }
@media (max-width: 560px) { .fb { grid-template-columns: 1fr; } .fb .side { grid-column: 1; grid-row: auto; } }
.chip { display: inline-flex; align-items: center; gap: 5px; padding: 1px 9px; border-radius: 99px; font-size: 12px; font-weight: 600; border: 1px solid var(--line); background: var(--raise); color: var(--ink); }
.chip .sw { width: 8px; height: 8px; border-radius: 2px; }
.st-new { color: var(--info); } .st-progress { color: var(--warn); } .st-closed { color: var(--good); }
.empty { padding: 18px; text-align: center; color: var(--muted); background: var(--panel); border: 1px dashed var(--line); border-radius: 12px; }
.bug { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 11px 14px; margin-bottom: 10px; }
.bug.fixed { opacity: .55; }
.bug .msg { font: 600 13px ui-monospace, Consolas, monospace; word-break: break-word; }
.bug .meta { color: var(--muted); font-size: 12px; margin-top: 4px; display: flex; gap: 12px; flex-wrap: wrap; align-items: center; }
.bug pre { background: var(--bg); border: 1px solid var(--line); border-radius: 8px; padding: 10px; font-size: 12px; overflow: auto; max-height: 220px; margin: 8px 0 0; }
details summary { cursor: pointer; color: var(--muted); font-size: 12.5px; }
.hbars { display: grid; grid-template-columns: 110px 1fr 54px; gap: 8px 10px; align-items: center; font-size: 13.5px; }
.hbars .track { height: 12px; background: var(--raise); border-radius: 3px; overflow: hidden; }
.hbars .fill { height: 100%; background: var(--bar); border-radius: 0 3px 3px 0; min-width: 2px; }
.hbars .v { text-align: right; color: var(--muted); font-variant-numeric: tabular-nums; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
@media (max-width: 720px) { .two { grid-template-columns: 1fr; } }
dl.defs { margin: 0; display: grid; grid-template-columns: 210px 1fr; gap: 8px 16px; font-size: 14px; }
dl.defs dt { font-weight: 650; } dl.defs dd { margin: 0; color: var(--muted); }
@media (max-width: 640px) { dl.defs { grid-template-columns: 1fr; } dl.defs dd { margin-bottom: 8px; } }
.steps { margin: 6px 0 0; padding-left: 20px; color: var(--muted); font-size: 14px; } .steps li { margin: 3px 0; }
code { font: 12.5px ui-monospace, Consolas, monospace; background: var(--raise); border: 1px solid var(--line); border-radius: 5px; padding: 0 5px; }
footer { margin-top: 40px; font-size: 12.5px; color: var(--faint); }
</style></head>
<body><main>
<header>
  <div><h1>Supermarket · Owner dashboard</h1>
  <div class="meta" id="meta">Loading…</div></div>
  <div class="actions"><button id="refresh" type="button">Refresh</button><button id="out" type="button">Sign out</button></div>
</header>
<div id="banner"></div>

<h2>Right now</h2>
<div class="now"><div><div class="val" id="online">–</div></div><div><div><span class="dot"></span><b>Players connected now</b></div><div class="small muted" id="onlineSub"></div></div></div>

<h2>Unique players <small>people who started the game</small></h2>
<div class="grid" id="players"></div>

<h2>Sessions <small>times the game was started</small></h2>
<div class="grid" id="sessions"></div>

<h2>itch.io page <small>counted by itch.io, kept separately</small></h2>
<div id="itch"></div>

<h2>Last 30 days</h2>
<div class="panel">
  <div class="chead"><span class="title">Unique players per day</span><button id="tableBtn" type="button" aria-expanded="false">Show as a table</button></div>
  <div class="chart" id="chart"><svg id="svg" role="img" aria-label="Unique players per day, last 30 days"></svg><div class="tip" id="tip"></div></div>
  <div class="tablewrap" id="table" hidden></div>
</div>

<h2>Play time and busiest moments</h2>
<div class="grid" id="play"></div>

<h2 id="fbTitle">Feedback from players</h2>
<div class="filters">
  <select id="fCat" aria-label="Category"><option value="">All categories</option><option value="complaint">Complaints</option><option value="request">Requests</option><option value="bug">Bug reports</option><option value="other">Other</option></select>
  <div class="seg" id="fSt" role="group" aria-label="Status"></div>
  <input id="fText" type="search" placeholder="Search the messages" aria-label="Search the messages">
</div>
<div id="fb"></div>

<h2>Error reports <small>sent by the game automatically</small></h2>
<div id="bugs"></div>

<h2>Devices</h2>
<div class="two"><div class="panel"><div class="chead"><span class="title">Kind of device</span><span class="small faint">all players</span></div><div class="hbars" id="dev" style="margin-top:10px"></div></div>
<div class="panel"><div class="chead"><span class="title">System</span><span class="small faint">all players</span></div><div class="hbars" id="os" style="margin-top:10px"></div></div></div>

<h2>How things are counted</h2>
<div class="panel"><dl class="defs" id="defs"></dl></div>
<footer>Private page: only someone signed in with the owner's link can open it or read its numbers. This browser stays signed in for a year after your last visit. Sign out on shared devices.</footer>
</main>
<script nonce="${nonce}">
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const TZ = 'Asia/Jerusalem';
const fmtN = (n) => n == null ? '–' : Number(n).toLocaleString('en-GB');
const dayFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const dayShort = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const day = (d) => d ? dayFmt.format(new Date(d + 'T12:00:00Z')) : '';
const dayS = (d) => d ? dayShort.format(new Date(d + 'T12:00:00Z')) : '';
const when = (t) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(new Date(t));
const clock = (t) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(new Date(t));
const hm = (m) => m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : m + ' min';
const KIND = { complaint: 'Complaint', request: 'Request', idea: 'Request', bug: 'Bug report', other: 'Other' };
const KCOL = { complaint: 'var(--bad)', request: 'var(--info)', idea: 'var(--info)', bug: 'var(--warn)', other: 'var(--faint)' };
const ST = { new: 'New', progress: 'In progress', closed: 'Closed' };
const DEV = { pc: 'Computer (browser)', phone: 'Phone', tablet: 'Tablet', app: 'Desktop app', unknown: 'Not known' };
const OS = { win: 'Windows', mac: 'macOS', linux: 'Linux', chromeos: 'ChromeOS', android: 'Android', ios: 'iPhone / iPad', other: 'Other', unknown: 'Not known' };
let D = null, filt = { cat: '', st: 'open', text: '' };
try { const f = JSON.parse(localStorage.getItem('owner_filters') || 'null'); if (f) filt = { ...filt, ...f, text: '' }; } catch {}

const tile = (lbl, val, sub, title) => '<div class="tile"' + (title ? ' title="' + esc(title) + '"' : '') + '><div class="lbl">' + esc(lbl) + '</div><div class="val">' + val + '</div><div class="sub">' + (sub || '&nbsp;') + '</div></div>';

async function load(fresh) {
  const r = await fetch('/api/t?r=data' + (fresh ? '&fresh=1' : ''), { credentials: 'same-origin', cache: 'no-store' }).catch(() => null);
  if (r && r.status === 401) { location.reload(); return; }
  if (!r || !r.ok) { $('banner').innerHTML = '<div class="banner bad">Could not load the numbers' + (r ? ' (error ' + r.status + ')' : ' (no connection)') + '. They will be tried again in a minute.</div>'; return; }
  D = await r.json(); render();
}

function render() {
  const d = D;
  $('meta').innerHTML = 'Times are Israel time (' + esc(d.tz) + ') · Collecting since <b>' + esc(day(d.since)) + '</b> · Updated ' + esc(clock(d.now));
  const warn = [];
  if (d.preview) warn.push('<div class="banner warn"><b>Test link.</b> These numbers are a copy of the live ones' + (d.copiedAt ? ' taken on ' + esc(when(d.copiedAt)) : '') + ', plus whatever happens on this test link. Nothing done here reaches the live site or its dashboard.</div>');
  if (!d.storage) warn.push('<div class="banner bad">Storage is not connected: the numbers are kept only until the service restarts. Connect a Vercel Blob store (see the setup instructions).</div>');
  else if (d.storageError) warn.push('<div class="banner warn">The last save failed: ' + esc(d.storageError) + '. It is tried again automatically.</div>');
  $('banner').innerHTML = warn.join('');
  // right now
  $('online').textContent = fmtN(d.online.total);
  $('onlineSub').textContent = fmtN(d.online.inStore) + ' in a store · ' + fmtN(d.online.web) + ' on the website · ' + fmtN(d.online.app) + ' in the desktop app' + (d.lastHeartbeat ? ' · last heard from ' + clock(d.lastHeartbeat) : '');
  // unique players
  const P = d.players;
  $('players').innerHTML = tile('Today', fmtN(P.today), fmtN(P.newToday) + ' new today')
    + tile('This week', fmtN(P.week), 'since ' + esc(dayS(d.weekStart)) + ' · ' + fmtN(P.newWeek) + ' new')
    + tile('This month', fmtN(P.month), 'since ' + esc(dayS(d.monthStart)) + ' · ' + fmtN(P.newMonth) + ' new')
    + tile('All time', fmtN(P.all), 'since ' + esc(day(d.since)) + ' · ' + fmtN(P.returning) + ' came back on another day');
  const S = d.sessions, sNote = S.since > d.since ? ' (counted since ' + esc(day(S.since)) + ')' : '';
  $('sessions').innerHTML = tile('Today', fmtN(S.today), P.today ? (S.today / P.today).toFixed(1) + ' per player' : '')
    + tile('This week', fmtN(S.week), 'since ' + esc(dayS(d.weekStart))) + tile('This month', fmtN(S.month), 'since ' + esc(dayS(d.monthStart)))
    + tile('All time', fmtN(S.all), 'since ' + esc(day(S.since)) + sNote);
  renderItch(d.itch);
  renderChart(d.daily);
  $('play').innerHTML = tile('Play time today', hm(d.play.today), d.play.avgToday ? 'about ' + hm(d.play.avgToday) + ' per player' : '')
    + tile('Play time this month', hm(d.play.month), 'this week ' + hm(d.play.week)) + tile('Most connected at once today', fmtN(d.peak.today), '')
    + tile('Most connected at once ever', fmtN(d.peak.all), d.peak.allDay ? 'on ' + esc(day(d.peak.allDay)) : '');
  renderFeedback(); renderBugs(); renderBars('dev', d.devices.all, DEV); renderBars('os', d.os, OS); renderDefs();
}

function renderItch(it) {
  if (!it || it.configured === false) {
    $('itch').innerHTML = '<div class="panel"><b>Not connected yet.</b> To see the itch.io page\\'s views and downloads here:<ol class="steps">'
      + '<li>On itch.io, open <b>Settings → API keys</b> and press <b>Generate new API key</b>.</li>'
      + '<li>On vercel.com, open the project <b>store</b> → <b>Settings → Environment Variables</b> and add <code>ITCH_API_KEY</code> with that key (Production and Preview).</li>'
      + '<li>Redeploy (Deployments → the newest → Redeploy). The numbers appear within a minute.</li></ol>'
      + '<p class="small faint" style="margin:8px 0 0">The key stays on the server: it is never shown on this page or sent to players.</p></div>';
    return;
  }
  if (it.err) { $('itch').innerHTML = '<div class="banner warn">itch.io did not answer: ' + esc(it.err) + '. Check <code>ITCH_API_KEY</code> (and <code>ITCH_GAME</code> if you have several games).</div>'; return; }
  const part = (x, k) => x ? fmtN(x[k]) : '–', since = (x) => x ? 'since ' + esc(x.from === D.today ? clock(x.at) : dayS(x.from)) : 'from tomorrow';
  $('itch').innerHTML = '<div class="grid">'
    + tile('Page views, all time', fmtN(it.views), 'itch.io\\'s own total' + (it.published ? ' since ' + esc(day(String(it.published).slice(0, 10))) : ''))
    + tile('Downloads, all time', fmtN(it.downloads), 'itch.io\\'s own total')
    + tile('Views / downloads today', part(it.today, 'views') + ' <span class="faint">/</span> ' + part(it.today, 'downloads'), since(it.today))
    + tile('Views / downloads this month', part(it.month, 'views') + ' <span class="faint">/</span> ' + part(it.month, 'downloads'), it.month ? since(it.month) : 'since ' + esc(day(it.since)))
    + '</div><p class="small faint" style="margin:8px 2px 0">' + (it.title ? esc(it.title) + ' · ' : '') + 'read from itch.io every 15 minutes · last at ' + esc(clock(it.at)) + (it.url ? ' · <a href="' + esc(it.url) + '" target="_blank" rel="noopener noreferrer">open the page</a>' : '') + '</p>';
}

function renderChart(rows) {
  const svg = $('svg'), box = $('chart'), W = box.clientWidth || 600, H = box.clientHeight || 190, pl = 34, pr = 6, pt = 8, pb = 24;
  const max = Math.max(4, ...rows.map(r => r.n)), step = niceStep(max), top = Math.ceil(max / step) * step;
  const iw = W - pl - pr, ih = H - pt - pb, bw = iw / rows.length, gap = Math.min(4, bw * 0.25), y = (v) => pt + ih - v / top * ih;
  let g = '';
  for (let v = 0; v <= top; v += step) g += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="var(--grid)" stroke-width="1"/><text x="' + (pl - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end" font-size="11" fill="var(--faint)">' + v + '</text>';
  rows.forEach((r, i) => {
    const x = pl + i * bw + gap / 2, w = Math.max(1, bw - gap), h = Math.max(r.n ? 2 : 0, ih - (y(r.n) - pt)), r4 = Math.min(4, w / 2, h);
    if (h > 0) g += '<path data-i="' + i + '" fill="var(--bar)" d="M' + x + ',' + (pt + ih) + 'v' + -(h - r4) + 'q0,' + -r4 + ' ' + r4 + ',' + -r4 + 'h' + (w - 2 * r4) + 'q' + r4 + ',0 ' + r4 + ',' + r4 + 'v' + (h - r4) + 'z"/>';
    if (i % 5 === 4 || i === rows.length - 1) g += '<text x="' + (x + w / 2) + '" y="' + (H - 6) + '" text-anchor="middle" font-size="11" fill="var(--faint)">' + esc(dayS(r.day).replace(/^\\w+ /, '')) + '</text>';
  });
  g += '<rect id="hit" x="' + pl + '" y="' + pt + '" width="' + iw + '" height="' + ih + '" fill="transparent"/>';
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.innerHTML = g;
  const tip = $('tip');
  svg.onpointermove = (e) => {
    const rc = svg.getBoundingClientRect(), i = Math.max(0, Math.min(rows.length - 1, Math.floor((e.clientX - rc.left - pl) / bw)));
    const r = rows[i]; svg.querySelectorAll('path').forEach(p => p.setAttribute('fill', +p.dataset.i === i ? 'var(--bar-hover)' : 'var(--bar)'));
    tip.innerHTML = '<b>' + esc(dayS(r.day)) + '</b>' + fmtN(r.n) + ' players · ' + fmtN(r.sess) + ' sessions<br>' + hm(r.min) + ' played · ' + fmtN(r.peak) + ' at once at most';
    tip.style.left = Math.max(80, Math.min(W - 80, pl + i * bw + bw / 2)) + 'px'; tip.style.top = y(r.n) + 'px'; tip.style.display = 'block';
  };
  svg.onpointerleave = () => { tip.style.display = 'none'; svg.querySelectorAll('path').forEach(p => p.setAttribute('fill', 'var(--bar)')); };
  $('table').innerHTML = '<table><thead><tr><th>Day</th><th>Players</th><th>Sessions</th><th>Play time</th><th>Most at once</th></tr></thead><tbody>'
    + rows.slice().reverse().map(r => '<tr><td>' + esc(dayS(r.day)) + '</td><td>' + fmtN(r.n) + '</td><td>' + fmtN(r.sess) + '</td><td>' + hm(r.min) + '</td><td>' + fmtN(r.peak) + '</td></tr>').join('') + '</tbody></table>';
}
function niceStep(max) { const raw = max / 4, p = Math.pow(10, Math.floor(Math.log10(raw))); return [1, 2, 5, 10].map(m => m * p).find(s => s >= raw) || raw; }
$('tableBtn').onclick = () => { const t = $('table'); t.hidden = !t.hidden; $('tableBtn').textContent = t.hidden ? 'Show as a table' : 'Hide the table'; $('tableBtn').setAttribute('aria-expanded', String(!t.hidden)); };

function renderFeedback() {
  const c = D.feedbackCounts, all = D.feedback;
  $('fbTitle').innerHTML = 'Feedback from players <small>' + fmtN(c.new) + ' new · ' + fmtN(c.progress) + ' in progress · ' + fmtN(c.closed) + ' closed</small>';
  const opts = [['open', 'Open'], ['new', 'New'], ['progress', 'In progress'], ['closed', 'Closed'], ['', 'All']];
  $('fSt').innerHTML = opts.map(([v, l]) => '<button type="button" data-st="' + v + '" aria-pressed="' + (filt.st === v) + '">' + l + '</button>').join('');
  $('fCat').value = filt.cat;
  const q = filt.text.trim().toLowerCase();
  const list = all.filter(f => (!filt.cat || (filt.cat === 'request' ? (f.k === 'request' || f.k === 'idea') : f.k === filt.cat))
    && (!filt.st || (filt.st === 'open' ? f.st !== 'closed' : f.st === filt.st)) && (!q || f.m.toLowerCase().includes(q)));
  if (!list.length) { $('fb').innerHTML = '<div class="empty">' + (all.length ? 'Nothing matches these filters.' : 'No feedback yet. Players send it with the Feedback button in the game\\'s menu.') + '</div>'; return; }
  $('fb').innerHTML = list.map(f => '<div class="fb ' + esc(f.st) + '" data-id="' + esc(f.id) + '">'
    + '<div class="top"><span class="chip"><span class="sw" style="background:' + KCOL[f.k] + '"></span>' + esc(KIND[f.k] || 'Other') + '</span><span>' + esc(when(f.at)) + '</span>'
    + '<span class="chip st-' + esc(f.st) + '">' + esc(ST[f.st]) + '</span></div>'
    + '<div class="msg">' + esc(f.m) + '</div>'
    + '<div class="meta">' + esc([f.p === 'app' ? 'desktop app' : 'website', DEV[f.d] ? DEV[f.d].toLowerCase() : '', OS[f.o] || '', f.w ? 'sent from: ' + f.w : '', f.v ? 'build ' + f.v : '', 'player ' + (f.s || '?')].filter(Boolean).join(' · ')) + '</div>'
    + '<div class="side"><label class="small muted">Status <select data-set="' + esc(f.id) + '">' + Object.entries(ST).map(([v, l]) => '<option value="' + v + '"' + (f.st === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label></div></div>').join('');
}
$('fSt').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; filt.st = b.dataset.st; saveFilt(); renderFeedback(); };
$('fCat').onchange = () => { filt.cat = $('fCat').value; saveFilt(); renderFeedback(); };
$('fText').oninput = () => { filt.text = $('fText').value; renderFeedback(); };
function saveFilt() { try { localStorage.setItem('owner_filters', JSON.stringify({ cat: filt.cat, st: filt.st })); } catch {} }
$('fb').onchange = async (e) => {
  const sel = e.target.closest('select[data-set]'); if (!sel) return;
  const f = D.feedback.find(x => x.id === sel.dataset.set), before = f.st; f.st = sel.value; recount(); renderFeedback();
  const ok = await post({ fb: f.id, st: f.st });
  if (!ok) { f.st = before; recount(); renderFeedback(); alert('The status could not be saved. Try again.'); }
};
function recount() { for (const s of ['new', 'progress', 'closed']) D.feedbackCounts[s] = D.feedback.filter(f => f.st === s).length; }
async function post(body) {
  const r = await fetch('/api/t?r=set', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' }).catch(() => null);
  if (r && r.status === 401) { location.reload(); return false; }
  return !!(r && r.ok);
}

function renderBugs() {
  const b = D.bugs;
  if (!b.length) { $('bugs').innerHTML = '<div class="empty">No error reports.</div>'; return; }
  $('bugs').innerHTML = b.slice(0, 60).map(g => '<div class="bug' + (g.fixed ? ' fixed' : '') + '"><div class="msg">' + esc(g.m) + '</div>'
    + '<div class="meta"><span>' + fmtN(g.n) + ' times on ' + fmtN((g.days || []).length) + ' days</span><span>first ' + esc(day(g.first)) + '</span><span>last ' + esc(day(g.last)) + '</span>'
    + (g.v ? '<span>build ' + esc(g.v) + '</span>' : '') + (g.w ? '<span>' + esc(g.w) + '</span>' : '') + '<button type="button" data-bug="' + esc(g.h) + '" data-fixed="' + (g.fixed ? 0 : 1) + '">' + (g.fixed ? 'Reopen' : 'Mark fixed') + '</button></div>'
    + (g.st ? '<details><summary>Stack trace</summary><pre>' + esc(g.st) + '</pre></details>' : '') + '</div>').join('');
}
$('bugs').onclick = async (e) => {
  const b = e.target.closest('button[data-bug]'); if (!b) return;
  const g = D.bugs.find(x => x.h === b.dataset.bug); g.fixed = b.dataset.fixed === '1'; renderBugs();
  if (!await post({ bug: g.h, fixed: g.fixed })) { g.fixed = !g.fixed; renderBugs(); }
};

function renderBars(id, counts, names) {
  const rows = Object.entries(counts).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]), max = Math.max(1, ...rows.map(r => r[1]));
  $(id).innerHTML = rows.length ? rows.map(([k, n]) => '<span>' + esc(names[k] || k) + '</span><div class="track"><div class="fill" style="width:' + (n / max * 100).toFixed(1) + '%"></div></div><span class="v">' + fmtN(n) + '</span>').join('') : '<span class="muted">No players yet.</span>';
}

function renderDefs() {
  const it = D.itch && D.itch.configured !== false;
  const defs = [
    ['Unique player', 'One copy of the game: a browser, or the desktop app on one computer, that started the game. It is a random id kept on that device (no names, accounts or IP addresses). The same person on two devices counts twice; clearing the browser\\'s data makes a new id. Players who turned statistics off in Settings are not counted.'],
    ['Today, this week, this month', 'Calendar periods in Israel time (' + esc(D.tz) + '): today since midnight, the week since Sunday, the month since the 1st. A player counts once in each period, however often they play.'],
    ['All time', 'Since collection began on ' + esc(day(D.since)) + '.'],
    ['Session', 'One start of the game, from opening it until it is closed: each page load on the website, each start of the desktop app. Older versions of the game do not say when they start: for them a new session begins after 30 minutes without a heartbeat.'],
    ['Connected now', 'Players whose game sent a heartbeat in the last 100 seconds. The game sends one every 45 seconds while it is open (on the menu only while its tab is visible), and says goodbye when it is closed.'],
    ['Play time', 'Each heartbeat counts as 45 seconds of play (extra heartbeats within 30 seconds are not counted).'],
    ['itch.io views and downloads', it ? 'itch.io\\'s own totals for the game\\'s page, read every 15 minutes. Today, this week and this month are the change since the first reading of that day, week or month (readings began on ' + esc(day(D.itch.since)) + '). itch.io counts views and downloads in its own way; they are not the same people as the players above.' : 'Not connected (see above).'],
    ['Feedback', 'Sent by players with the Feedback button in the game. Each starts as New; you can mark it In progress or Closed. Players are not answered.'],
    ['Times', 'All dates and times on this page are Israel time (' + esc(D.tz) + ').'],
  ];
  $('defs').innerHTML = defs.map(([t, d]) => '<dt>' + t + '</dt><dd>' + d + '</dd>').join('');
}

$('refresh').onclick = () => load(true);
$('out').onclick = async () => { await fetch('/api/t?r=logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {}); location.replace('/admin'); };
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => D && renderChart(D.daily), 150); });
load(false);
setInterval(() => { if (!document.hidden) load(false); }, 60000);
</script></body></html>`;
}
