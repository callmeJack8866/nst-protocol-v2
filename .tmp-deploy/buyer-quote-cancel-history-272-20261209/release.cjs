const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { createHash } = require('node:crypto'), { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '../..'), ops = path.join(root, '.tmp-deploy/https-ip-20261025');
const tag = path.basename(__dirname), previous = 'seller-requote-rpc-272-20261209';
const prior = path.join(root, '.tmp-deploy', previous), original = path.join(__dirname, 'original');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const previousVerification = read(path.join(prior, 'verification.json'));
const oldManifest = previousVerification.manifest;
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const archive = path.join(__dirname, `frontend-${tag}.tgz`), report = path.join(__dirname, 'verification.json');
const buyerTest = 'test/buyer-initial-quote-display.test.cjs', hallTest = 'test/buyer-hall-quotes.test.cjs', rowTest = 'test/quote-condition-design.test.cjs';
const changed = ['frontend/src/pages/MyOrders.tsx', 'frontend/src/pages/BuyerHall.tsx', 'frontend/src/utils/buyerHallQuotes.ts',
  'frontend/src/components/QuoteConditionRow.tsx', 'frontend/src/components/quoteConditions.css', buyerTest, hallTest, rowTest, 'test/buyer-quote-sync.test.cjs'];
const v = fs.existsSync(report) ? read(report) : {
  scope: 'Buyer quote surfaces mark seller-cancelled quotes, separate terminal history from active quotes, and preserve capacity and acceptance.',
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
  v.localRollbackVerified = true;
  save();
  console.log('BUYER_QUOTE_CANCEL_HISTORY_272_LOCAL_ROLLBACK_READY no mutation');
  process.exit(0);
}

if (process.argv.includes('--verify-before-deploy')) {
  assert.ok(v.prepared);
  assert.equal(sha(archive), v.archiveSha256);
  assert.deepEqual(verifyBaselineOnline(), v.buildPolicyInput, 'The live reminder configuration differs from the built release');
  v.preflightVerified = true;
  save();
  console.log('BUYER_QUOTE_CANCEL_HISTORY_272_PREFLIGHT_VERIFIED');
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
  for (const text of ['卖方已取消报价', '查看已失效报价记录', '收起已失效报价记录', '不计入有效报价', '链上报价读取繁忙', '本次实际最低补足']) assert.ok(js.includes(text), text);
  const hallHtml = path.join(__dirname, 'public-after/hall.html');
  run('public Buyer Hall route', 'curl.exe', ['--noproxy', '*', '--compressed', '-fsS', '--connect-timeout', '6', '--max-time', '18', '-o', hallHtml, 'https://165.154.40.91/nst/buyer-hall']);
  assert.equal(sha(hallHtml), v.manifest.find(entry => entry.file === 'index.html').sha256);
  v.publicVerified = true;
  save();
  console.log('BUYER_QUOTE_CANCEL_HISTORY_272_PUBLIC_VERIFIED');
  process.exit(0);
}

for (const file of changed.filter(p => p.startsWith('frontend/'))) assert.equal(sha(path.join(original, file)), sha(path.join(prior, 'modified', file)), `BASELINE_DRIFT ${file}`);
const untouched = ['frontend/src/hooks/useContracts.ts', 'shared/quoteSelectionLifecycle.mts', 'frontend/src/services/sellerRequoteRead.ts'];
for (const file of untouched) assert.equal(sha(path.join(root, file)), sha(path.join(prior, 'modified', file)), `ORIGINAL_QUOTE_GUARD_DRIFT ${file}`);
v.unchangedQuoteContractsAndHelpers = Object.fromEntries(untouched.map(file => [file, sha(path.join(root, file))]));
if (!process.argv.includes('--resume-build')) {
  if (!process.argv.includes('--resume-regressions')) {
    run('baseline #272 history checkbox hides active quote', process.execPath, [buyerTest, '--cancel-history-baseline'], { env: { BUYER_INITIAL_UI_ROOT: original } });
    run('targeted buyer history, collapse and quote lifecycle', process.execPath, ['--test', buyerTest, hallTest, rowTest, 'test/quote-collapse.test.cjs', 'test/quote-selection-lifecycle.test.mjs']);
  } else for (const label of ['baseline #272 history checkbox hides active quote', 'targeted buyer history, collapse and quote lifecycle']) assert.equal(v.commands.findLast(entry => entry.label === label)?.exitStatus, 0);
  run('all frontend and order regressions', process.execPath, ['--test', ...fs.readdirSync(path.join(root, 'test')).filter(n => /\.test\.(cjs|mjs)$/.test(n)).map(n => 'test/' + n)]);
  v.chainEvidence = JSON.parse(run('read #272 cancellation status and timestamp; no transaction', process.execPath, [path.join(__dirname, 'read-272.cjs')]));
  assert.equal(v.chainEvidence.chainId, 97);
  assert.equal(v.chainEvidence.orderId, 272);
  assert.ok(v.chainEvidence.records.some(record => record.quoteId === 174 && record.status === 4 && record.cancelledAt > 0));

  const prefix = path.relative(root, original).replaceAll('\\', '/');
  const patch = changed.map(file => {
    const diff = spawnSync('git', ['-c', 'core.autocrlf=false', 'diff', '--no-index', '--', `${prefix}/${file}`, file], { cwd: root, encoding: 'utf8' });
    assert.equal(diff.status, 1, diff.stderr);
    return diff.stdout.replaceAll(`a/${prefix}/`, 'a/');
  }).join('');
  const patchFile = path.join(__dirname, 'change.patch'), replay = path.join(__dirname, 'replay');
  fs.writeFileSync(patchFile, patch);
  fs.cpSync(original, replay, { recursive: true });
  const apply = ['-c', 'core.autocrlf=false', 'apply', '--whitespace=nowarn', '--directory=' + path.relative(root, replay).replaceAll('\\', '/')];
  run('apply reopened scoped patch', 'git', [...apply, patchFile]);
  for (const file of changed) assert.equal(sha(path.join(replay, file)), sha(path.join(root, file)));
  run('reopened patch buyer history regression', process.execPath, ['--test', path.join(replay, buyerTest), path.join(replay, rowTest)],
    { env: { BUYER_INITIAL_UI_ROOT: replay, QUOTE_SOURCE_PREFIX: replay } });
  run('rehearse source rollback on copy', 'git', [...apply, '--reverse', patchFile]);
  for (const file of changed) assert.equal(sha(path.join(replay, file)), sha(path.join(original, file)));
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
for (const file of changed.filter(name => name.startsWith('frontend/'))) {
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
const css = v.manifest.find(entry => /^assets\/index-.*\.css$/.test(entry.file));
const preview = path.join(__dirname, 'history-browser-fixture.html');
run('render #272 replay with built CSS', process.execPath, [buyerTest, '--cancel-history-preview', preview, path.join(dist, css.file)], { env: { BUYER_INITIAL_UI_ROOT: work } });
const dom = run('Edge clicks native history control, active row remains visible', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-background-networking', '--dump-dom', '--virtual-time-budget=1500',
    '--user-data-dir=' + path.join(__dirname, 'edge-fixture-profile'), pathToFileURL(preview).href]);
assert.match(dom, /<output id="result">CANCEL_HISTORY_BROWSER_OK<\/output>/);
v.browserHistoryToggleVerified = true;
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
  fs.writeFileSync(path.join(ops, `${mode}-${tag}.sh`), template.replaceAll('cancellation-245-20261111', tag).replaceAll('CANCELLATION_245', 'BUYER_QUOTE_CANCEL_HISTORY_272'));
}
fs.writeFileSync(path.join(__dirname, 'deploy-stream.py'), fs.readFileSync(path.join(prior, 'deploy-stream.py'), 'utf8').replaceAll(previous, tag));
v.sourceHashes = changed.map(file => ({ file, before: sha(path.join(original, file)), after: sha(path.join(root, file)) }));
v.archiveSha256 = sha(archive);
v.prepared = true;
save();
console.log('BUYER_QUOTE_CANCEL_HISTORY_272_PREPARED');
