const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const dir = __dirname;
const root = path.resolve(dir, '../..');
const files = ['frontend/src/pages/MyOrders.tsx', 'frontend/src/utils/holdingPnl.ts',
  'frontend/src/utils/holdingPnl.test.ts', 'frontend/src/components/HoldingFundingDetails.tsx'];
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const empty = path.join(dir, 'empty-baseline');
fs.writeFileSync(empty, '');
const records = [];
let patch = '';
const rehearsal = path.join(dir, 'patch-rehearsal');
for (const file of files) {
  const original = path.join(dir, 'original', file);
  const current = path.join(dir, 'current', file);
  const exists = fs.existsSync(original);
  fs.mkdirSync(path.dirname(current), { recursive: true });
  fs.copyFileSync(path.join(root, file), current);
  records.push({ path: file, before: exists ? sha(original) : null, after: sha(current) });
  let diff;
  try { diff = execFileSync('git', ['-c', 'core.autocrlf=false', 'diff', '--no-index', '--binary', '--', exists ? original : empty, current], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); }
  catch (error) { if (error.status !== 1) throw error; diff = error.stdout; }
  diff = diff.replace(/^diff --git .*$/m, `diff --git a/${file} b/${file}`)
    .replace(/^--- .*$/m, exists ? `--- a/${file}` : '--- /dev/null').replace(/^\+\+\+ .*$/m, `+++ b/${file}`);
  if (!exists) diff = diff.replace(/^(index .*\n)/m, 'new file mode 100644\n$1');
  patch += diff;
  const copy = path.join(rehearsal, file);
  fs.mkdirSync(path.dirname(copy), { recursive: true });
  if (exists) fs.copyFileSync(original, copy); else if (fs.existsSync(copy)) fs.unlinkSync(copy);
}
fs.writeFileSync(path.join(dir, 'change.patch'), patch);
fs.writeFileSync(path.join(dir, 'files.json'), JSON.stringify(records, null, 2));
const options = { cwd: rehearsal, env: { ...process.env, GIT_CEILING_DIRECTORIES: dir } };
execFileSync('git', ['-c', 'core.autocrlf=false', 'apply', '--no-index', '--whitespace=nowarn', '--check', path.join(dir, 'change.patch')], options);
execFileSync('git', ['-c', 'core.autocrlf=false', 'apply', '--no-index', '--whitespace=nowarn', path.join(dir, 'change.patch')], options);
for (const record of records) if (sha(path.join(rehearsal, record.path)) !== record.after) throw Error(`Patch replay mismatch: ${record.path}`);
console.log('PATCH_REPLAY_OK: 4 files match exact SHA256; prior seller-margin changes preserved.');
