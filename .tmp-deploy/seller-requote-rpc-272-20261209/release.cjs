const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { createHash } = require('node:crypto'), { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..'), ops = path.join(root, '.tmp-deploy/https-ip-20261025');
const tag = path.basename(__dirname), previous = 'margin-minimum-overview-271-20261209';
const prior = path.join(root, '.tmp-deploy', previous), original = path.join(__dirname, 'original');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const previousVerification = read(path.join(prior, 'verification.json'));
const oldManifest = previousVerification.manifest;
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const archive = path.join(__dirname, `frontend-${tag}.tgz`), report = path.join(__dirname, 'verification.json');
const page = 'frontend/src/pages/BuyerHall.tsx', requoteTest = 'test/seller-active-requote.test.cjs', rpcTest = 'test/seller-requote-rpc.test.cjs';
const changed = [page, 'frontend/src/utils/sellerRequote.ts', requoteTest, 'test/buyer-hall-quotes.test.cjs', 'test/quote-seller-direction.test.cjs'];
const added = ['frontend/src/services/sellerRequoteRead.ts', rpcTest];
const v = fs.existsSync(report) ? read(report) : {
  scope: 'Order #272 quote #174: accept named hall statuses, verify exact quote using a pinned bounded RPC fallback, keep RPC busy separate from quote invalidation.',
  priorRelease: previous, bscTestnetWrites: 0, contractChanges: false, backendChanges: false, keeperChanges: false, feedEngineChanges: false, commands: [],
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
  console.log('SELLER_REQUOTE_RPC_272_LOCAL_ROLLBACK_READY no mutation');
  process.exit(0);
}

if (process.argv.includes('--verify-before-deploy')) {
  assert.ok(v.prepared);
  assert.equal(sha(archive), v.archiveSha256);
  assert.deepEqual(verifyBaselineOnline(), v.buildPolicyInput, 'The live reminder configuration differs from the built release');
  v.preflightVerified = true;
  save();
  console.log('SELLER_REQUOTE_RPC_272_PREFLIGHT_VERIFIED');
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
  for (const text of ['链上报价读取繁忙，请稍后再点「重新报价」', '核验原报价…', '原报价撤销结果待核实，未提交新报价', '本次实际最低补足', '买方已申请行权，待你发起行权喂价']) assert.ok(js.includes(text), text);
  assert.ok(!js.includes('原报价状态或钱包网络已变化'));
  v.publicVerified = true;
  save();
  console.log('SELLER_REQUOTE_RPC_272_PUBLIC_VERIFIED');
  process.exit(0);
}

for (const file of changed.filter(p => p.startsWith('frontend/'))) assert.equal(sha(path.join(original, file)), sha(path.join(prior, 'modified', file)), `BASELINE_DRIFT ${file}`);
const untouched = ['frontend/src/hooks/useContracts.ts', 'frontend/src/contracts/abis.ts', 'shared/sellerQuoteLifecycle.mts'];
for (const file of untouched) assert.equal(sha(path.join(root, file)), sha(path.join(prior, 'modified', file)), `ORIGINAL_QUOTE_GUARD_DRIFT ${file}`);
v.unchangedQuoteContractsAndHelpers = Object.fromEntries(untouched.map(file => [file, sha(path.join(root, file))]));
if (!process.argv.includes('--resume-build')) {
  if (!process.argv.includes('--resume-regressions')) {
    run('baseline #272/#174 Hall named status', process.execPath, [requoteTest, '--rpc-baseline'], { env: { REQUOTE_SOURCE_ROOT: original } });
    run('targeted Hall and RPC regressions', process.execPath, ['--test', requoteTest, rpcTest, 'test/buyer-hall-quotes.test.cjs', 'test/order-list-rpc.test.cjs']);
  } else for (const label of ['baseline #272/#174 Hall named status', 'targeted Hall and RPC regressions']) assert.equal(v.commands.findLast(entry => entry.label === label)?.exitStatus, 0);
  run('all frontend and order regressions', process.execPath, ['--test', ...fs.readdirSync(path.join(root, 'test')).filter(n => /\.test\.(cjs|mjs)$/.test(n)).map(n => 'test/' + n)]);
  v.chainEvidence = JSON.parse(run('new reader pinned BSC Testnet #272/#174; no transaction', process.execPath, [path.join(__dirname, 'read-272.cjs'), '--new-reader']));
  assert.equal(v.chainEvidence.chainId, 97);
  assert.equal(v.chainEvidence.orderId, 272);
  assert.equal(v.chainEvidence.quoteId, 174);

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
  const replayABI = path.join(replay, untouched[1]);
  fs.mkdirSync(path.dirname(replayABI), { recursive: true });
  fs.copyFileSync(path.join(prior, 'modified', untouched[1]), replayABI);
  run('reopened patch regression', process.execPath, ['--test', path.join(replay, requoteTest), path.join(replay, rpcTest)], { env: { REQUOTE_SOURCE_ROOT: replay } });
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
fs.cpSync(path.join(prior, 'modified/frontend'), frontend, { recursive: true,
  filter: name => !['node_modules', 'dist', '.git'].includes(path.basename(name)) && !name.endsWith('.tsbuildinfo') });
fs.cpSync(path.join(prior, 'modified/shared'), path.join(work, 'shared'), { recursive: true });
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
  fs.writeFileSync(path.join(ops, `${mode}-${tag}.sh`), template.replaceAll('cancellation-245-20261111', tag).replaceAll('CANCELLATION_245', 'SELLER_REQUOTE_RPC_272'));
}
fs.writeFileSync(path.join(__dirname, 'deploy-stream.py'), fs.readFileSync(path.join(prior, 'deploy-stream.py'), 'utf8').replaceAll(previous, tag));
v.sourceHashes = [...changed, ...added].map(file => ({ file, before: changed.includes(file) ? sha(path.join(original, file)) : null, after: sha(path.join(root, file)) }));
v.archiveSha256 = sha(archive);
v.prepared = true;
save();
console.log('SELLER_REQUOTE_RPC_272_PREPARED');
