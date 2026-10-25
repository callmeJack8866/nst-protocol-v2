const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const dir = __dirname;
const root = path.resolve(dir, '../..');
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const source = [
  'contracts/core/OptionsSettlement.sol', 'contracts/core/OptionsSettlementExerciseV2.sol',
  'hardhat.config.ts', 'frontend/src/pages/MyOrders.tsx', 'frontend/src/hooks/useContracts.ts',
  'frontend/src/contracts/abis.ts', 'frontend/src/utils/marginActions.ts',
  'frontend/src/utils/marginActions.test.ts', 'test/MarginRiskChain.test.ts',
];
const changed = execFileSync('git', ['diff', '--name-only'], { cwd: root, encoding: 'utf8', stdio: ['ignore','pipe','ignore'] }).trim().split(/\r?\n/)
  .filter(p => /^(artifacts|cache|typechain-types)\//.test(p));
const created = execFileSync('git', ['ls-files', '--others', '--exclude-standard', 'artifacts'], { cwd: root, encoding: 'utf8' })
  .trim().split(/\r?\n/).filter(Boolean);
const files = [...new Set([...source, ...changed, ...created])];
const entries = [];
let patch = '';
const empty = path.join(dir, 'empty-baseline');
fs.writeFileSync(empty, '');
for (const name of files) {
  const original = path.join(dir, 'original', name);
  const current = path.join(dir, 'current', name);
  fs.mkdirSync(path.dirname(current), { recursive: true });
  fs.copyFileSync(path.join(root, name), current);
  if (!fs.existsSync(original)) {
    try {
      const content = execFileSync('git', ['show', `HEAD:${name}`], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] });
      fs.mkdirSync(path.dirname(original), { recursive: true });
      fs.writeFileSync(original, content);
    } catch { /* New files have no baseline. */ }
  }
  const exists = fs.existsSync(original);
  const entry = { path: name, before: exists ? sha(original) : null, after: sha(current), source: source.includes(name) };
  entries.push(entry);
  if (!entry.source) continue;
  let diff;
  try { diff = execFileSync('git', ['-c', 'core.autocrlf=false', 'diff', '--no-index', '--binary', '--', exists ? original : empty, current], { encoding: 'utf8', stdio: ['ignore','pipe','ignore'] }); }
  catch (error) { if (error.status !== 1) throw error; diff = error.stdout; }
  diff = diff.replace(/^diff --git .*$/m, `diff --git a/${name} b/${name}`)
    .replace(/^--- .*$/m, exists ? `--- a/${name}` : '--- /dev/null')
    .replace(/^\+\+\+ .*$/m, `+++ b/${name}`);
  if (!exists) diff = diff.replace(/^(index .*\n)/m, 'new file mode 100644\n$1');
  patch += diff;
}
fs.writeFileSync(path.join(dir, 'change.patch'), patch);
fs.writeFileSync(path.join(dir, 'files.json'), JSON.stringify(entries, null, 2));
const rehearsal = path.join(dir, 'patch-rehearsal');
fs.mkdirSync(rehearsal, { recursive: true });
for (const entry of entries.filter(e => e.source && e.before)) {
  const target = path.join(rehearsal, entry.path);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(dir, 'original', entry.path), target);
}
// A fresh numbered rehearsal preserves previous failed outputs for diagnostics.
for (const entry of entries.filter(e => e.source && !e.before)) {
  const target = path.join(rehearsal, entry.path);
  if (fs.existsSync(target)) fs.unlinkSync(target);
}
const applyOptions = { cwd: rehearsal, env: { ...process.env, GIT_CEILING_DIRECTORIES: dir } };
execFileSync('git', ['-c', 'core.autocrlf=false', 'apply', '--no-index', '--check', path.join(dir, 'change.patch')], applyOptions);
execFileSync('git', ['-c', 'core.autocrlf=false', 'apply', '--no-index', path.join(dir, 'change.patch')], applyOptions);
for (const entry of entries.filter(e => e.source)) {
  if (sha(path.join(rehearsal, entry.path)) !== entry.after) throw Error(`Patch replay hash mismatch: ${entry.path}`);
}
console.log(`PATCH_REPLAY_OK: ${source.length} source files; ${entries.length} total files hashed; unrelated .specstory preserved.`);
