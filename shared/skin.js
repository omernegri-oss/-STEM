// A player's own look, made in the "Your look" editor and sent to everyone in the store. Kept small on the
// wire (palette indices, short words) and checked on both sides: anything unknown falls back to the default,
// so a broken or hand-made message can never break someone else's game.

export const SKIN_TONES = [0xf7d5bd, 0xf0c39e, 0xe2a77c, 0xc98b5c, 0xa86c45, 0x87522f, 0x66391f];
export const HAIR_COLOURS = [0x15100c, 0x2a1b12, 0x4a2c18, 0x6b4423, 0x9a5b2a, 0xb4532a, 0xd9a54a, 0xe6d3a3, 0xe2ded8,
  0xe8679a, 0x7a5ad8, 0x3b6fd6, 0x2fa8a0, 0x7bc96f, 0xe8423a];
export const HAIR_STYLES = ['short', 'buzz', 'sidepart', 'quiff', 'spiky', 'mohawk', 'curly', 'afro', 'locs', 'topknot',
  'bun', 'ponytail', 'pigtails', 'braids', 'bob', 'long', 'wavy', 'pixie', 'bald'];
// clothes, hats and shoes share one palette
export const CLOTH = [0xf4f1ea, 0xcfd3d8, 0x4c515d, 0x2a2c33, 0xe4473d, 0xb3263a, 0xf28b30, 0xf7c948, 0x7bc96f, 0x3f7a55,
  0x2fbfad, 0x6cc3e8, 0x4b80c8, 0x2e4374, 0x8a63d2, 0xff6fa8, 0x8a6b4f, 0xcbb27c];
// prints, glasses and doodle pens
export const INKS = [0xffffff, 0x1d1d1f, 0xe8423a, 0xf28b30, 0xf7c948, 0x7bc96f, 0x2fbfad, 0x3b82f6, 0x8a63d2, 0xff6fa8, 0x8a5a3a, 0x9aa1ab];
export const BUILDS = ['slim', 'regular', 'broad'];
export const BEARDS = ['none', 'stubble', 'mustache', 'full'];
export const GLASSES = ['none', 'small', 'round', 'big', 'shades'];
export const MOUTHS = ['smile', 'grin', 'flat', 'o'];
export const HATS = ['none', 'cap', 'capBack', 'beanie', 'headband', 'headphones', 'sunhat', 'flatcap'];
export const SLEEVES = ['short', 'long', 'none'];
export const BOTTOMS = ['pants', 'shorts', 'skirt'];
export const PATTERNS = ['none', 'stripes', 'checks', 'dots', 'zigzag', 'camo'];
export const PRINT_ICONS = ['star', 'heart', 'smile', 'bolt', 'flower', 'sun', 'moon', 'note', 'crown', 'cat', 'pizza', 'rainbow', 'cart', 'apple', 'prism'];
export const PRINT_TEXT_MAX = 14;
export const DOODLE = 40; // a doodle is DOODLE x DOODLE cells, 2 bits each: 0 = nothing, 1-3 = the three pens
const DOODLE_BYTES = DOODLE * DOODLE / 4;

// the look a new player starts with; top -1 = the player's own colour
export const DEFAULT_SKIN = Object.freeze({
  v: 1, jewelry:'none', tone: 2, hair: 'short', hairC: 2, build: 'regular', beard: 'none', glasses: 'none', glassC: 1, mouth: 'smile',
  hat: 'none', hatC: 13, top: -1, pattern: 'none', patC: 0, sleeves: 'short', bottom: 'pants', bottomC: 13, shoes: 3, apron: true,
  print: Object.freeze({ text: '', icon: '', ink: 0, doodle: '', pens: Object.freeze([1, 2, 7]) }),
});

// what a shirt can say: English letters, digits, spaces and simple punctuation, nothing rude (other players see it,
// also strangers in open stores). Letters in disguise (0 for o, $ for s, spaces between letters) are seen through.
const RUDE = ['shit', 'bitch', 'cunt', 'dick', 'cock', 'pussy', 'whore', 'slut', 'bastard', 'asshole', 'fag', 'retard', 'rape', 'rapist', 'nazi', 'hitler',
  'porn', 'penis', 'vagina', 'wank', 'twat', 'kys', 'sex', 'nude', 'boob', 'tits', 'dildo', 'cum', 'piss', 'crap', 'jerk', 'idiot', 'stupid', 'loser', 'ugly'];
const ANYWHERE = ['fuck', 'nigg', 'faggot', 'kkk'];
const ENDS = '(s|es|y|ie|ies|er|ers|ing|ed|head|heads|face|hole|holes|off|up|you|u)?';
const RUDE_RE = new RegExp(`^(${RUDE.join('|')})${ENDS}$`);
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '!': 'i', '|': 'l', '+': 't' };
export function isPolite(text) {
  const low = String(text).toLowerCase().replace(/[0-9@$!|+]/g, c => LEET[c] ?? c);
  const words = low.split(/[^a-z]+/).filter(Boolean);
  // letters written apart ("f u c k", "k.y.s") are read as one word
  const joined = []; let run = '';
  for (const w of words) { if (w.length === 1) run += w; else { if (run.length > 2) joined.push(run); run = ''; } }
  if (run.length > 2) joined.push(run);
  const squash = (w) => w.replace(/(.)\1+/g, '$1');
  const flat = low.replace(/[^a-z]/g, '');
  if (ANYWHERE.some(w => flat.includes(w) || squash(flat).includes(w))) return false;
  return ![...words, ...joined].some(w => RUDE_RE.test(w) || RUDE_RE.test(squash(w)));
}
export function printWords(t) {
  const s = cleanText(String(t ?? '').replace(/\s+/g, ' ').replace(/[^A-Za-z0-9 .,!?&'#+\-:]/g, ''));
  return isPolite(s) && isPolite(t ?? '') ? s : '';
}

const pick = (v, list, d) => list.includes(v) ? v : d;
const idx = (v, n, d) => Number.isInteger(v) && v >= 0 && v < n ? v : d;

// words on a shirt: printable characters only, no line breaks, at most PRINT_TEXT_MAX characters (any language;
// printWords() below narrows it to what can go on a shirt)
// control characters and the invisible direction marks that could flip or hide text
const HIDDEN = (c) => c < 32 || (c >= 0x7f && c <= 0x9f) || (c >= 0x200b && c <= 0x200f) || (c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069);
export function cleanText(s) {
  const shown = Array.from(String(s ?? '').replace(/\s+/g, ' ')).filter(ch => !HIDDEN(ch.codePointAt(0))).join('');
  return Array.from(shown.replace(/ +/g, ' ').trimStart()).slice(0, PRINT_TEXT_MAX).join('').trim();
}

// ---- doodles travel as base64 of the 2-bit cells (400 bytes -> 536 characters)
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function packDoodle(cells) {
  const bytes = new Uint8Array(DOODLE_BYTES);
  for (let i = 0; i < DOODLE * DOODLE; i++) bytes[i >> 2] |= (cells[i] & 3) << ((i & 3) * 2);
  if (!bytes.some(b => b)) return '';
  let s = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    s += B64[n >> 18 & 63] + B64[n >> 12 & 63] + (i + 1 < bytes.length ? B64[n >> 6 & 63] : '=') + (i + 2 < bytes.length ? B64[n & 63] : '=');
  }
  return s;
}
export function unpackDoodle(s) {
  const cells = new Uint8Array(DOODLE * DOODLE);
  if (typeof s !== 'string' || !s) return cells;
  const bytes = [];
  for (let i = 0; i + 3 < s.length; i += 4) {
    const v = [0, 1, 2, 3].map(k => s[i + k] === '=' ? 0 : B64.indexOf(s[i + k]));
    if (v.some(x => x < 0)) return new Uint8Array(DOODLE * DOODLE);
    const n = (v[0] << 18) | (v[1] << 12) | (v[2] << 6) | v[3];
    bytes.push(n >> 16 & 255, n >> 8 & 255, n & 255);
  }
  for (let i = 0; i < DOODLE * DOODLE; i++) cells[i] = ((bytes[i >> 2] ?? 0) >> ((i & 3) * 2)) & 3;
  return cells;
}
const DOODLE_RE = new RegExp(`^[A-Za-z0-9+/]{${Math.floor(DOODLE_BYTES / 3) * 4}}[A-Za-z0-9+/=]{4}$`);

export function cleanPrint(p) {
  const d = DEFAULT_SKIN.print;
  if (!p || typeof p !== 'object') return { ...d, pens: [...d.pens] };
  const pens = Array.isArray(p.pens) ? [0, 1, 2].map(i => idx(p.pens[i], INKS.length, d.pens[i])) : [...d.pens];
  const doodle = typeof p.doodle === 'string' && DOODLE_RE.test(p.doodle) ? p.doodle : '';
  return { text: printWords(p.text), icon: pick(p.icon, PRINT_ICONS, ''), ink: idx(p.ink, INKS.length, d.ink), doodle, pens };
}

// any object in, a valid look out (null if there is nothing usable, so the game falls back to the default face)
export function cleanSkin(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
  const D = DEFAULT_SKIN;
  return {
    v: 1, jewelry:pick(s.jewelry,['none','pendant','pearls'],'none'),
    tone: idx(s.tone, SKIN_TONES.length, D.tone), hair: pick(s.hair, HAIR_STYLES, D.hair), hairC: idx(s.hairC, HAIR_COLOURS.length, D.hairC),
    build: pick(s.build, BUILDS, D.build), beard: pick(s.beard, BEARDS, D.beard), glasses: pick(s.glasses, GLASSES, D.glasses),
    glassC: idx(s.glassC, INKS.length, D.glassC), mouth: pick(s.mouth, MOUTHS, D.mouth), hat: pick(s.hat, HATS, D.hat), hatC: idx(s.hatC, CLOTH.length, D.hatC),
    top: s.top === -1 ? -1 : idx(s.top, CLOTH.length, D.top), pattern: pick(s.pattern, PATTERNS, D.pattern), patC: idx(s.patC, CLOTH.length, D.patC), sleeves: pick(s.sleeves, SLEEVES, D.sleeves), bottom: pick(s.bottom, BOTTOMS, D.bottom),
    bottomC: idx(s.bottomC, CLOTH.length, D.bottomC), shoes: idx(s.shoes, CLOTH.length, D.shoes), apron: s.apron !== false,
    print: cleanPrint(s.print),
  };
}
export const hasPrint = (p) => !!(p && (p.text || p.icon || p.doodle));

// a random look for the "Surprise me" button (r: a 0..1 random function)
export function randomSkin(r = Math.random) {
  const p = (a) => a[Math.floor(r() * a.length)], i = (n) => Math.floor(r() * n);
  const words = ['HELLO', 'GOOD VIBES', 'SUPER', 'FRESH', 'NO. 7', 'LUCKY', 'TEAM', 'YES!', 'HAPPY', 'WOW'];
  return cleanSkin({
    tone: i(SKIN_TONES.length), hair: p(HAIR_STYLES), hairC: r() < 0.8 ? i(9) : i(HAIR_COLOURS.length), build: p(BUILDS),
    beard: r() < 0.6 ? 'none' : p(BEARDS), glasses: r() < 0.6 ? 'none' : p(GLASSES), glassC: i(INKS.length), mouth: p(MOUTHS),
    hat: r() < 0.5 ? 'none' : p(HATS), hatC: i(CLOTH.length), top: r() < 0.4 ? -1 : i(CLOTH.length), pattern: r() < 0.6 ? 'none' : p(PATTERNS), patC: i(CLOTH.length), sleeves: p(SLEEVES), bottom: p(BOTTOMS),
    bottomC: i(CLOTH.length), shoes: i(CLOTH.length), apron: r() < 0.5,
    print: r() < 0.6 ? { text: r() < 0.5 ? p(words) : '', icon: r() < 0.7 ? p(PRINT_ICONS) : '', ink: i(INKS.length) } : null,
  });
}

// ready-made outfits for the editor: they change the clothes only (body, face and hair stay)
export const OUTFITS = {
  Prism: { top: 13, pattern: 'none', sleeves: 'short', bottom: 'pants', bottomC: 0, shoes: 3, hat: 'none', apron: false, print: { icon: 'prism', text: 'NIGHT SHIFT', ink: 0 } },
  Sprint: { top: 3, pattern: 'none', sleeves: 'short', bottom: 'shorts', bottomC: 3, shoes: 0, hat: 'none', apron: false, print: { icon: 'bolt', text: 'RUN 24', ink: 0 } },
  Casual: { top: -1, pattern: 'none', sleeves: 'short', bottom: 'pants', bottomC: 12, shoes: 0, hat: 'none', apron: true, print: { icon: '', text: '', doodle: '' } },
  Sporty: { top: 4, pattern: 'stripes', patC: 0, sleeves: 'none', bottom: 'shorts', bottomC: 3, shoes: 8, hat: 'headband', hatC: 0, apron: false, print: { icon: 'bolt', text: '', ink: 0, doodle: '' } },
  Rocker: { top: 3, pattern: 'none', sleeves: 'short', bottom: 'pants', bottomC: 2, shoes: 3, hat: 'none', glasses: 'shades', glassC: 1, apron: false, print: { icon: 'star', text: 'ROCK ON', ink: 4, doodle: '' } },
  Office: { top: 0, pattern: 'none', sleeves: 'long', bottom: 'pants', bottomC: 13, shoes: 3, hat: 'none', glasses: 'small', glassC: 1, apron: true, print: { icon: '', text: '', doodle: '' } },
  Summer: { top: 7, pattern: 'dots', patC: 0, sleeves: 'short', bottom: 'shorts', bottomC: 17, shoes: 0, hat: 'sunhat', hatC: 17, apron: false, print: { icon: 'sun', text: 'SUMMER', ink: 6, doodle: '' } },
  Woodland: { top: 5, pattern: 'checks', patC: 3, sleeves: 'long', bottom: 'pants', bottomC: 12, shoes: 16, hat: 'beanie', hatC: 6, apron: false, print: { icon: '', text: '', doodle: '' } },
  Explorer: { top: 9, pattern: 'camo', patC: 17, sleeves: 'short', bottom: 'shorts', bottomC: 17, shoes: 16, hat: 'cap', hatC: 9, apron: false, print: { icon: '', text: '', doodle: '' } },
};
export function wearOutfit(skin, name) {
  const o = OUTFITS[name], s = cleanSkin(skin) || cleanSkin({});
  if (!o) return s;
  return cleanSkin({ ...s, ...o, print: { ...s.print, ...o.print } });
}
