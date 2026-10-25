const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const dir = __dirname;
const root = path.resolve(dir, '../..');
const files = ['contracts/core/OptionsCore.sol', 'contracts/core/OptionsSettlement.sol', 'contracts/core/OptionsSettlementExerciseV2.sol',
  'scripts/keeper/initialFeedKeeper.ts', 'scripts/keeper/utils.ts', 'shared/initialFeedTimeout.ts',
  'frontend/src/pages/MyOrders.tsx', 'frontend/src/contracts/abis.ts', 'frontend/src/components/OrderCancellationDetails.tsx', 'frontend/src/services/orderCancellation.ts',
  'test/MarginRiskChain.test.ts', 'test/SettlementFundFlow.test.ts', 'test/initial-feed-timeout.test.mjs', 'test/initial-feed-keeper.test.cjs', 'test/order-cancellation.test.mjs'];
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const empty = path.join(dir, 'empty-baseline');
fs.writeFileSync(empty, '');
const records = [];
let patch = '';
const rehearsal = path.join(dir, 'patch-rehearsal');
for (const file of files) {
  const original = path.join(dir, 'original', file), current = path.join(dir, 'current', file);
  const exists = fs.existsSync(original);
  fs.mkdirSync(path.dirname(current), { recursive: true }); fs.copyFileSync(path.join(root, file), current);
  records.push({ path: file, before: exists ? sha(original) : null, after: sha(current) });
  let diff;
  try { diff = execFileSync('git', ['-c', 'core.autocrlf=false', 'diff', '--no-index', '--binary', '--', exists ? original : empty, current], { encoding: 'utf8', stdio: ['ignore','pipe','ignore'] }); }
  catch (e) { if (e.status !== 1) throw e; diff = e.stdout; }
  diff = diff.replace(/^diff --git .*$/m, `diff --git a/${file} b/${file}`).replace(/^--- .*$/m, exists ? `--- a/${file}` : '--- /dev/null').replace(/^\+\+\+ .*$/m, `+++ b/${file}`);
  if (!exists) diff = diff.replace(/^(index .*\n)/m, 'new file mode 100644\n$1');
  patch += diff;
  const copy = path.join(rehearsal, file); fs.mkdirSync(path.dirname(copy), { recursive: true });
  if (exists) fs.copyFileSync(original, copy); else if (fs.existsSync(copy)) fs.unlinkSync(copy);
}
fs.writeFileSync(path.join(dir, 'change.patch'), patch);
fs.writeFileSync(path.join(dir, 'files.json'), JSON.stringify(records, null, 2));
const opts = { cwd: rehearsal, env: { ...process.env, GIT_CEILING_DIRECTORIES: dir } };
execFileSync('git', ['-c', 'core.autocrlf=false', 'apply', '--no-index', '--whitespace=nowarn', '--check', path.join(dir, 'change.patch')], opts);
execFileSync('git', ['-c', 'core.autocrlf=false', 'apply', '--no-index', '--whitespace=nowarn', path.join(dir, 'change.patch')], opts);
for (const record of records) if (sha(path.join(rehearsal, record.path)) !== record.after) throw Error(`Patch mismatch: ${record.path}`);
const artifactDir = path.join(dir, 'compiled'); fs.mkdirSync(artifactDir, { recursive: true });
for (const name of ['OptionsCore', 'OptionsSettlementExerciseV2']) fs.copyFileSync(path.join(root, 'artifacts/contracts/core', name + '.sol', name + '.json'), path.join(artifactDir, name + '.json'));
execFileSync('tar', ['-czf', path.join(dir, 'modified.tgz'), '-C', dir, 'current', 'compiled']);
execFileSync('tar', ['-czf', path.join(dir, 'frontend.tgz'), '-C', path.join(root, 'frontend'), 'dist']);
console.log(`PATCH_REPLAY_OK: ${records.length} files exact SHA256; prior margin and funding work preserved.`);
console.log(`MODIFIED_ARCHIVE_SHA256=${sha(path.join(dir, 'modified.tgz'))}`);
console.log(`FRONTEND_ARCHIVE_SHA256=${sha(path.join(dir, 'frontend.tgz'))}`);
