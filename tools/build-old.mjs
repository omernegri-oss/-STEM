// Test links only (Vercel preview deployments, never the live site): builds the version from before the current
// upgrade (a fixed commit) into dist/old/, with the benchmark mode added, so the two can be measured on the same
// computer: <test link>/?bench and <test link>/old/?bench. A failure here never stops the main build.
//   node tools/build-old.mjs            (does nothing outside a Vercel preview)
//   node tools/build-old.mjs --force    (build it anyway, e.g. on this computer)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REF = process.env.OLD_REF || '0bc6848253da17723d4bcaa961b3e23a081e822d'; // the live version before the upgrade
if (process.env.VERCEL_ENV !== 'preview' && !process.argv.includes('--force')) { console.log('build-old: skipped (not a test link)'); process.exit(0); }
const owner = process.env.VERCEL_GIT_REPO_OWNER || 'omernegri-oss', slug = process.env.VERCEL_GIT_REPO_SLUG || '-STEM';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'store-old-'));
try {
  try { // with git when there is one, otherwise the archive GitHub serves for that commit
    if (process.env.OLD_NO_GIT) throw new Error('git not used (OLD_NO_GIT)');
    const git = (...a) => execFileSync('git', a, { cwd: tmp, stdio: 'inherit' });
    git('init', '-q'); git('fetch', '-q', '--depth', '1', `https://github.com/${owner}/${slug}.git`, REF); git('checkout', '-q', 'FETCH_HEAD');
  } catch (e) {
    console.log('build-old: no git checkout (' + e.message + '), downloading the archive');
    const r = await fetch(`https://codeload.github.com/${owner}/${slug}/tar.gz/${REF}`);
    if (!r.ok) throw new Error('archive: ' + r.status);
    const tgz = path.join(os.tmpdir(), path.basename(tmp) + '.tgz');
    fs.writeFileSync(tgz, Buffer.from(await r.arrayBuffer()));
    try { execFileSync('tar', ['-xzf', tgz, '--strip-components=1', '-C', tmp], { stdio: 'inherit' }); } finally { fs.rmSync(tgz, { force: true }); }
  }
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(tmp, 'node_modules'), 'dir');
  execFileSync(process.execPath, ['tools/build-static.mjs'], { cwd: tmp, stdio: 'inherit' });
  const out = path.join(ROOT, 'dist', 'old');
  fs.rmSync(out, { recursive: true, force: true });
  fs.cpSync(path.join(tmp, 'dist'), out, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'client/js/bench.js'), path.join(out, 'js/bench.js'));
  const label = '<div style="position:fixed;right:10px;bottom:10px;z-index:99999;background:#7a2e2e;color:#fff;font:600 12px Arial,sans-serif;padding:5px 9px;border-radius:6px;pointer-events:none">Old version (before the upgrade)</div>';
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8')
    .replace('<title>', '<title>OLD · ').replace('</body>', `  ${label}\n  <script type="module" src="js/bench.js"></script>\n</body>`);
  fs.writeFileSync(path.join(out, 'index.html'), html);
  console.log('build-old: the version before the upgrade is at /old/');
} catch (e) {
  console.warn('build-old: could not build the old version:', e.message);
} finally {
  try { fs.unlinkSync(path.join(tmp, 'node_modules')); } catch {} // the link only, never the real node_modules
  fs.rmSync(tmp, { recursive: true, force: true });
}
