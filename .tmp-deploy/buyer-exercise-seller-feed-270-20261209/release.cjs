const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { createHash } = require('node:crypto'), { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..'), ops = path.join(root, '.tmp-deploy/https-ip-20261025');
const tag = path.basename(__dirname), previous = 'initial-price-reject-dialog-20261208';
const prior = path.join(root, '.tmp-deploy', previous), original = path.join(__dirname, 'online-baseline');
const stagedPrevious = path.join(root, '.tmp-deploy/buyer-exercise-seller-feed-267-20261208');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const previousVerification = read(path.join(prior, 'verification.json'));
const oldManifest = previousVerification.manifest;
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const archive = path.join(__dirname, `frontend-${tag}.tgz`), report = path.join(__dirname, 'verification.json');
const test = 'test/exercise-seller-feed.test.cjs';
const changed = ['frontend/src/pages/MyOrders.tsx', 'frontend/src/hooks/useFeedAndPoints.ts', 'test/FinalFeedTimeBasis.test.ts', 'test/dynamic-risk-ui.test.cjs'];
const added = ['frontend/src/utils/exerciseSellerFeed.ts', test];
const v = fs.existsSync(report) ? read(report) : {
  scope: 'Order 270 and the carried-forward #267 repair: seller task hint, real final-feed receipt and timeout takeover in My Orders.',
  priorRelease: previous, bscTestnetWrites: 0, localHardhatAcceptance: true, contractChanges: false, backendChanges: false, keeperChanges: false, commands: [],
};
const save = () => fs.writeFileSync(report, JSON.stringify(v, null, 2));
function run(label, cmd, args, opts = {}) {
  const cwd = opts.cwd || root, env = opts.env || {}, start = Date.now();
  const result = spawnSync(cmd, args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8', timeout: 210_000, maxBuffer: 12 * 1024 * 1024 });
  v.commands.push({ label, cmd, args, cwd, inputs: env, stdout: result.stdout || '', stderr: result.stderr || '', exitStatus: result.status, elapsedMs: Date.now() - start });
  save();
  if (result.status !== 0) throw new Error(`${label}: failed, see ${report}\n${(result.stderr || result.stdout || result.error?.message || '').slice(-6500)}`);
  console.log(`${label}: ${result.status} (${Date.now() - start} ms)`);
  return result.stdout;
}
function serve(manifest, label) {
  for (const entry of manifest) {
    const dest = path.join(__dirname, label, entry.file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (entry.file !== 'index.html' && fs.existsSync(dest) && sha(dest) === entry.sha256) continue;
    run(`${label}: ${entry.file}`, 'curl.exe', ['--noproxy', '*', '--compressed', '-fsS', '--retry', '1', '--connect-timeout', '6', '--max-time', '40', '-o', dest,
      `https://165.154.40.91/nst/${entry.file === 'index.html' ? 'orders' : entry.file}`]);
    assert.equal(sha(dest), entry.sha256, `LIVE_ASSET_MISMATCH ${entry.file}`);
  }
}
const policyArgs = ['--noproxy', '*', '-fsS', '--max-time', '15', 'https://165.154.40.91/nst-api/v1/policy'];
const toBuildEnv = policy => ({ VITE_ALERTS_ENABLED: String(policy.enabled), VITE_NOTIFICATION_API_URL: '/nst-api', VITE_ALERTS_PUBLIC_JWK: JSON.stringify(policy.publicJwk) });
function verifyBaselineOnline() {
  // Assets from the last release are already hash-checked. The remote deploy
  // script checks the complete server manifest again before changing anything.
  fs.cpSync(path.join(prior, 'public-after'), path.join(__dirname, 'public-before'), { recursive: true });
  for (const entry of oldManifest) assert.equal(sha(path.join(__dirname, 'public-before', entry.file)), entry.sha256);
  serve(oldManifest, 'public-before');
  return toBuildEnv(JSON.parse(run('read existing public reminder configuration', 'curl.exe', policyArgs)));
}

if (process.argv.includes('--check-local-rollback')) {
  assert.equal(sha(archive), v.archiveSha256);
  for (const entry of oldManifest) assert.equal(sha(path.join(prior, 'public-after', entry.file)), entry.sha256);
  for (const entry of v.manifest) assert.equal(sha(path.join(__dirname, 'reopened', entry.file)), entry.sha256);
  for (const file of changed) assert.equal(sha(path.join(__dirname, 'replay', file)), sha(path.join(original, file)));
  for (const file of added) assert.ok(!fs.existsSync(path.join(__dirname, 'replay', file)));
  v.localRollbackVerified = true;
  save();
  console.log('BUYER_EXERCISE_SELLER_FEED_270_LOCAL_ROLLBACK_READY no mutation');
  process.exit(0);
}

if (process.argv.includes('--verify-before-deploy')) {
  assert.ok(v.prepared);
  assert.equal(sha(archive), v.archiveSha256);
  assert.deepEqual(verifyBaselineOnline(), v.buildPolicyInput, 'The live reminder configuration differs from the built release');
  v.preflightVerified = true;
  save();
  console.log('BUYER_EXERCISE_SELLER_FEED_270_PREFLIGHT_VERIFIED');
  process.exit(0);
}

if (process.argv.includes('--verify-public')) {
  for (const name of ['deploy', 'rollback']) {
    v[name] = read(path.join(ops, `${name}-${tag}.json`));
    assert.equal(v[name].exitStatus, 0);
  }
  serve(v.manifest, 'public-after');
  assert.equal(sha(archive), v.archiveSha256);
  for (const entry of v.sourceHashes) assert.equal(sha(path.join(root, entry.file)), entry.after);
  const main = v.manifest.find(entry => /^assets\/index-.*\.js$/.test(entry.file));
  assert.notEqual(main.sha256, oldManifest.find(entry => /^assets\/index-.*\.js$/.test(entry.file)).sha256);
  const js = fs.readFileSync(path.join(__dirname, 'public-after', main.file), 'utf8');
  for (const text of ['买方已申请行权，待你发起行权喂价', '待我方发起行权喂价', '等待第三方喂价', '卖方发起行权喂价截止时间', '仍在卖方发起行权喂价的期限内', '期权买方无需缴纳保证金']) assert.ok(js.includes(text), text);
  v.publicVerified = true;
  save();
  console.log('BUYER_EXERCISE_SELLER_FEED_270_PUBLIC_VERIFIED');
  process.exit(0);
}

for (const file of changed.filter(p => p.startsWith('frontend/'))) assert.equal(sha(path.join(original, file)), sha(path.join(prior, 'modified', file)), `BASELINE_DRIFT ${file}`);
for (const file of [...changed, ...added].filter(p => p.startsWith('frontend/'))) {
  assert.equal(sha(path.join(__dirname, 'original', file)), sha(path.join(stagedPrevious, 'modified', file)), `STAGED_SOURCE_DRIFT ${file}`);
}
if (!process.argv.includes('--resume-build')) {
  if (!process.argv.includes('--resume-regressions')) {
  run('baseline #267/#270 seller mistake', process.execPath, [test, '--baseline'], { env: { EXERCISE_SELLER_FEED_ROOT: original } });
  run('targeted exercise regressions', process.execPath, ['--test', test, 'test/exercise-entry.test.cjs', 'test/exercise-agreed-delay.test.cjs', 'test/exercise-deadline-ui.test.cjs', 'test/holding-sidebar-risk.test.cjs']);
  const acceptance = run('real local EVM transactions and receipts (31337)', process.execPath, ['node_modules/hardhat/internal/cli/bootstrap.js', 'test', '--network', 'hardhat', '--no-compile', 'test/FinalFeedTimeBasis.test.ts']);
  v.localEvmEvidence = ['SELLER_WINDOW_EVIDENCE', 'BUYER_TAKEOVER_EVIDENCE'].map(prefix => JSON.parse(acceptance.split(/\r?\n/).find(line => line.startsWith(prefix)).slice(prefix.length + 1)));
  assert.equal(v.localEvmEvidence[0].receiptStatus, 1);
  assert.equal(v.localEvmEvidence[0].sellerRequestCount, 1);
  assert.equal(v.localEvmEvidence[0].buyerRequestCount, 0);
  assert.ok(v.localEvmEvidence[0].createdAt < v.localEvmEvidence[0].deadline && v.localEvmEvidence[1].createdAt >= v.localEvmEvidence[1].deadline);
  } else {
    for (const name of ['baseline #267/#270 seller mistake', 'targeted exercise regressions', 'real local EVM transactions and receipts (31337)']) {
      assert.equal(v.commands.findLast(entry => entry.label === name)?.exitStatus, 0);
    }
  }
  run('all frontend and order regressions', process.execPath, ['--test', ...fs.readdirSync(path.join(root, 'test')).filter(n => /\.test\.(cjs|mjs)$/.test(n)).map(n => 'test/' + n)]);
  const evidence = run('read #270 from BSC Testnet; no transaction', process.execPath, [path.join(__dirname, 'read-270.cjs')]);
  v.chainEvidence = evidence.trim().split(/\r?\n/).map(JSON.parse);
  assert.equal(v.chainEvidence[0].chainId, 97);
  assert.equal(v.chainEvidence[0].order.exerciseDelay, '0');
  assert.equal(v.chainEvidence[0].duration, '600');
  assert.ok(v.chainEvidence.some(({ task }) => task?.feedType === '2' && task.finalized && BigInt(task.finalPrice) > 0n));

  const prefix = path.relative(root, original).replaceAll('\\', '/');
  const patch = [...changed, ...added].map(file => {
    const diff = spawnSync('git', ['-c', 'core.autocrlf=false', 'diff', '--no-index', '--', changed.includes(file) ? `${prefix}/${file}` : '/dev/null', file], { cwd: root, encoding: 'utf8' });
    assert.equal(diff.status, 1, diff.stderr);
    return diff.stdout.replaceAll(`a/${prefix}/`, 'a/');
  }).join('');
  const patchFile = path.join(__dirname, 'change.patch'), replay = path.join(__dirname, 'replay');
  fs.writeFileSync(patchFile, patch);
  fs.cpSync(original, replay, { recursive: true });
  const apply = ['-c', 'core.autocrlf=false', 'apply', '--whitespace=nowarn', '--directory=' + path.relative(root, replay).replaceAll('\\', '/')];
  run('apply reopened scoped patch', 'git', [...apply, patchFile]);
  for (const file of [...changed, ...added]) assert.equal(sha(path.join(replay, file)), sha(path.join(root, file)));
  run('reopened patch regression', process.execPath, ['--test', path.join(replay, test)], { env: { EXERCISE_SELLER_FEED_ROOT: replay } });
  run('rehearse source rollback on copy', 'git', [...apply, '--reverse', patchFile]);
  for (const file of changed) assert.equal(sha(path.join(replay, file)), sha(path.join(original, file)));
  for (const file of added) assert.ok(!fs.existsSync(path.join(replay, file)));
} else {
  assert.equal(v.commands.findLast(c => c.label === 'rehearse source rollback on copy')?.exitStatus, 0);
}

const offline = process.argv.includes('--offline-build');
const env = offline ? toBuildEnv(JSON.parse(previousVerification.commands.find(entry => entry.label === 'read existing reminder configuration' && entry.exitStatus === 0).stdout)) : verifyBaselineOnline();
v.buildPolicyInput = env;
v.buildPolicySource = offline ? previous : 'live';
v.preflightVerified = !offline;
const work = path.join(__dirname, 'modified'), frontend = path.join(work, 'frontend');
fs.cpSync(path.join(stagedPrevious, 'modified/frontend'), frontend, { recursive: true,
  filter: name => !['node_modules', 'dist', '.git'].includes(path.basename(name)) && !name.endsWith('.tsbuildinfo') });
fs.cpSync(path.join(stagedPrevious, 'modified/shared'), path.join(work, 'shared'), { recursive: true });
for (const file of [...changed, ...added].filter(name => name.startsWith('frontend/'))) {
  const dest = path.join(work, file);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(path.join(root, file), dest);
}
if (!fs.existsSync(path.join(frontend, 'node_modules'))) fs.symlinkSync(path.join(root, 'frontend/node_modules'), path.join(frontend, 'node_modules'), 'junction');
run('production build in isolated source copy', 'python', ['C:/Users/MT/.codex/skills/rapid-project-delivery/scripts/timed_command.py', '--label', tag + '-build', '--cwd', frontend,
  '--log', path.join(__dirname, 'delivery-timings.jsonl'), '--', 'npm.cmd', 'run', 'build'], { cwd: frontend, env });
const dist = path.join(frontend, 'dist');
v.manifest = fs.readdirSync(dist, { recursive: true }).filter(name => fs.statSync(path.join(dist, name)).isFile())
  .map(name => name.replaceAll('\\', '/')).sort().map(file => ({ file, sha256: sha(path.join(dist, file)) }));
const checksum = manifest => manifest.map(entry => `${entry.sha256}  ${entry.file}`).join('\n') + '\n';
fs.writeFileSync(path.join(ops, `${tag}-before.sha256`), checksum(oldManifest));
fs.writeFileSync(path.join(ops, `${tag}.sha256`), checksum(v.manifest));
run('package modified frontend', 'tar.exe', ['-czf', archive, '-C', dist, '.']);
const reopened = path.join(__dirname, 'reopened');
fs.mkdirSync(reopened, { recursive: true });
run('reopen modified frontend', 'tar.exe', ['-xzf', archive, '-C', reopened]);
for (const entry of v.manifest) assert.equal(sha(path.join(reopened, entry.file)), entry.sha256);
fs.copyFileSync(archive, path.join(ops, `frontend-${tag}.tgz`));
for (const mode of ['deploy', 'rollback']) {
  const template = fs.readFileSync(path.join(ops, `${mode}-cancellation-245-20261111.sh`), 'utf8');
  fs.writeFileSync(path.join(ops, `${mode}-${tag}.sh`), template.replaceAll('cancellation-245-20261111', tag).replaceAll('CANCELLATION_245', 'BUYER_EXERCISE_SELLER_FEED_270'));
}
fs.writeFileSync(path.join(__dirname, 'deploy-stream.py'), fs.readFileSync(path.join(prior, 'deploy-stream.py'), 'utf8').replaceAll(previous, tag)
  .replace("assert release['prepared']", "assert release['prepared'] and release['preflightVerified'], 'Run --verify-before-deploy first'"));
v.sourceHashes = [...changed, ...added].map(file => ({ file, before: changed.includes(file) ? sha(path.join(original, file)) : null, after: sha(path.join(root, file)) }));
v.archiveSha256 = sha(archive);
v.prepared = true;
save();
console.log('BUYER_EXERCISE_SELLER_FEED_270_PREPARED');
