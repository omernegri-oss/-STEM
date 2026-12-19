// Anonymous usage statistics and error reports, so the developer can see how many people play and what breaks.
// What is sent: a random id made in this browser (no name, no account), a random id for this start of the game, web or
// app, the kind of device (phone, tablet or computer, and its system), the build, whether you are in a store, and
// JavaScript errors (message and stack trace). Nothing else. Players can turn it off in Settings. Feedback (the in-game button) is sent only when the
// player writes it and presses Send.
import { BUILD } from './version.js';

// the stats service (api/t.js + stats/ in the repository, hosted on Vercel). Empty = nothing is ever sent.
export const STATS_URL = '';

const off = () => { try { return localStorage.getItem('st_stats') === '0'; } catch { return false; } };
export const telemetryAllowed = () => !off();
export function setTelemetry(on) { try { localStorage.setItem('st_stats', on ? '1' : '0'); } catch {} if (on) beat(); }
// never from automated tests, and never when there is no service (the dashboard's own test points the game at a
// stand-in service with ST_STATS_URL)
// a copy of the game on Vercel (the live site or a test link) reports to its own server, so plays on a test link stay
// on that test link's dashboard; everywhere else (GitHub Pages, itch.io, the desktop app) to the live site
const URL_ = () => window.ST_STATS_URL || (/\.vercel\.app$/.test(location.hostname) ? location.origin + '/api/t' : STATS_URL);
const enabled = () => !!URL_() && (!!window.ST_STATS_URL || (!window.ST_NO_ONLINE && !navigator.webdriver)) && !off();
// this start of the game (a page load, a start of the app): the dashboard counts sessions with it
let SESSION = ''; try { SESSION = Array.from(crypto.getRandomValues(new Uint8Array(10)), b => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join(''); } catch {}

function uid() {
  try {
    let u = localStorage.getItem('st_uid');
    if (!/^[a-z0-9]{12}$/.test(u || '')) { u = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join(''); localStorage.setItem('st_uid', u); }
    return u;
  } catch { return null; }
}
const platform = () => (window.desktopApp ? 'app' : 'web');
// the kind of device and its system (an iPad says it is a Mac: it is the Mac with a touch screen)
const UA = navigator.userAgent || '', ipad = /Macintosh/.test(UA) && navigator.maxTouchPoints > 1;
const device = () => window.desktopApp ? 'app' : /iPad|Tablet/i.test(UA) || ipad || (/Android/i.test(UA) && !/Mobile/i.test(UA)) ? 'tablet' : /Mobi|iPhone|Android/i.test(UA) ? 'phone' : 'pc';
const system = () => /Windows/.test(UA) ? 'win' : /iPhone|iPad|iPod/.test(UA) || ipad ? 'ios' : /Android/.test(UA) ? 'android' : /CrOS/.test(UA) ? 'chromeos' : /Mac OS X|Macintosh/.test(UA) ? 'mac' : /Linux/.test(UA) ? 'linux' : 'other';
const version = () => (window.desktopApp ? `app ${window.desktopApp.info?.version || ''} ${BUILD}`.trim() : BUILD).slice(0, 16);

function send(obj) {
  const u = uid(); if (!u || !enabled()) return;
  // text/plain keeps this a "simple" request: no CORS preflight
  try { fetch(URL_(), { method: 'POST', body: JSON.stringify({ ...obj, u, p: platform(), v: version(), d: device(), o: system() }), headers: { 'content-type': 'text/plain' }, keepalive: true, mode: 'cors', credentials: 'omit' }).catch(() => {}); } catch {}
}
// feedback from the in-game button: a complaint, a request, a bug report or something else. It goes to the owner's
// private dashboard; nobody answers back. Resolves to 'sent', 'busy' (too many in an hour), 'offline' or 'test'.
export const FEEDBACK_KINDS = ['complaint', 'request', 'bug', 'other'];
export async function sendFeedback(kind, text) {
  if (!URL_() || (!window.ST_STATS_URL && (window.ST_NO_ONLINE || navigator.webdriver))) return 'test';
  const u = uid() || 'anon' + Math.random().toString(36).slice(2, 10);
  try {
    const r = await fetch(URL_(), { method: 'POST', body: JSON.stringify({ t: 'fb', k: kind, m: String(text).slice(0, 600), u, p: platform(), v: version(), d: device(), o: system(), w: state().where }), headers: { 'content-type': 'text/plain' }, mode: 'cors', credentials: 'omit' });
    return r.ok ? 'sent' : r.status === 429 ? 'busy' : 'offline';
  } catch { return 'offline'; }
}

let state = () => ({ inStore: false, where: 'menu' });
function beat() { const s = state(); if (document.hidden && !s.inStore) return; send({ t: 'hb', s: s.inStore ? 1 : 0, ...(SESSION ? { ss: SESSION } : {}) }); }

const reported = new Set();
// an error report: at most 8 different ones per session
export function reportBug(message, stack = '') {
  const m = String(message || '').slice(0, 300); if (!m || reported.has(m) || reported.size >= 8) return;
  if (/ResizeObserver loop|^Script error\.?$/.test(m) || /(chrome|moz|safari)-extension:\/\//.test(stack || '')) return; // browser noise, other people's extensions
  reported.add(m);
  send({ t: 'bug', m, st: String(stack || '').slice(0, 1500), w: state().where });
}

export function initTelemetry(getState) {
  state = getState;
  addEventListener('error', (e) => reportBug(e.message || (e.error && e.error.message), e.error && e.error.stack || `${e.filename || ''}:${e.lineno || ''}`));
  addEventListener('unhandledrejection', (e) => { const r = e.reason; reportBug('Unhandled: ' + (r && r.message || r), r && r.stack); });
  beat();
  setInterval(beat, 45000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) beat(); });
  addEventListener('pagehide', () => { const u = uid(); if (u && enabled() && navigator.sendBeacon) navigator.sendBeacon(URL_(), JSON.stringify({ t: 'bye', u })); });
}
