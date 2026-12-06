// Renders the toy-people concept lineup (tools/people-concept/) to media/concept/*.png.
// node tools/people-concept.mjs            (needs `npm install` for three.js; uses the pre-installed Playwright)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const THREE_DIR = path.dirname(path.dirname(require.resolve('three')));
const MAP = [['/vendor/', path.join(THREE_DIR, 'build')], ['/addons/', path.join(THREE_DIR, 'examples', 'jsm')], ['/', ROOT]];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.woff2': 'font/woff2', '.png': 'image/png' };

const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  const [pre, dir] = MAP.find(([p]) => url.startsWith(p));
  const file = path.join(dir, url.slice(pre.length));
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }); res.end(data);
  });
}).listen(0);
const port = server.address().port;

const out = path.join(ROOT, 'media', 'concept');
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const [set, width, height] of [['customers', 1600, 1240], ['staff', 1600, 1240]]) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: Number(process.env.DPR || 2) });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log(set, 'page error:', e.message));
  page.on('console', m => { if (m.type() === 'error') console.log(set, m.text()); });
  await page.goto(`http://localhost:${port}/tools/people-concept/index.html?set=${set}`);
  await page.waitForFunction(() => window.READY === true, null, { timeout: 180000 });
  console.log(set, JSON.stringify(await page.evaluate(() => window.STATS)));
  await page.screenshot({ path: path.join(out, `people-${set}.png`) });
  await ctx.close();
}
await browser.close();
server.close();
console.log('saved to', out);
