const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { createHash } = require('node:crypto'), { spawnSync } = require('node:child_process'), { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '../..'), ops = path.join(root, '.tmp-deploy/https-ip-20261025');
const tag = path.basename(__dirname), previous = 'seller-rfq-countdown-272-20261209';
const prior = path.join(root, '.tmp-deploy', previous), original = path.join(__dirname, 'original'), replay = path.join(__dirname, 'replay');
const runtime = ['shared/sellerQuoteHistory.mts', 'frontend/src/hooks/useContracts.ts', 'frontend/src/pages/MyOrders.tsx'];
const uiTest = 'test/seller-quote-history-ui.test.cjs', readTest = 'test/seller-quote-history.test.mjs';
const changed = [...runtime, 'test/initial-confirmation-window.test.cjs', readTest, uiTest];
const archive = path.join(__dirname, `frontend-${tag}.tgz`), patch = path.join(__dirname, 'change.patch');
const report = path.join(__dirname, 'verification.json'), reopened = path.join(__dirname, 'reopened');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const oldManifest = read(path.join(prior, 'verification.json')).manifest;
const evidenceFrom = '.tmp-deploy/buyer-quote-cancel-history-272-20261209/verification.json';
const originalHash = file => fs.existsSync(path.join(original, file)) ? sha(path.join(original, file)) : null;
const v = fs.existsSync(report) ? read(report) : {
  scope: 'My Orders seller RFQ records: retain the latest quote while displaying its earlier same-wallet quotes in a separate read-only foldout, using the existing getQuotes snapshot.',
  priorRelease: previous, bscTestnetWrites: 0, backendChanges: false, contractChanges: false, commands: [],
  chainEvidence: { reusedFrom: evidenceFrom, ...read(path.join(root, evidenceFrom)).chainEvidence },
};
const save = () => fs.writeFileSync(report, JSON.stringify(v, null, 2));
function run(label, cmd, args, { cwd = root, env = {} } = {}) {
  const started = Date.now();
  const result = spawnSync(cmd, args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8', timeout: 210_000, maxBuffer: 12 * 1024 * 1024 });
  v.commands.push({ label, cmd, args, cwd, inputs: env, stdout: result.stdout || '', stderr: result.stderr || '', exitStatus: result.status, elapsedMs: Date.now() - started });
  save();
  if (result.status !== 0) throw Error(`${label}: ${result.status}\n${(result.stderr || result.stdout || result.error?.message || '').slice(-5500)}`);
  console.log(`${label}: 0 (${Date.now() - started} ms)`);
  return result.stdout;
}
function download(entry, directory) {
  const dest = path.join(__dirname, directory, entry.file);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  run(`${directory}: ${entry.file}`, 'curl.exe', ['--noproxy', '*', '--compressed', '-fsS', '--connect-timeout', '6', '--max-time', '25', '-o', dest,
    `https://165.154.40.91/nst/${entry.file === 'index.html' ? 'orders' : entry.file}`]);
  assert.equal(sha(dest), entry.sha256, `LIVE_ASSET_MISMATCH ${entry.file}`);
  return dest;
}
function assertManifest(manifest, directory) {
  for (const { file, sha256 } of manifest) assert.equal(sha(path.join(directory, file)), sha256, file);
}
function assertReversed() {
  for (const file of changed) {
    const dest = path.join(replay, file), expected = originalHash(file);
    if (expected) assert.equal(sha(dest), expected);
    else assert.equal(fs.existsSync(dest), false);
  }
}

if (process.argv.includes('--check-local-rollback')) {
  assert.ok(v.prepared);
  assert.equal(sha(patch), v.patchSha256);
  assert.equal(sha(archive), v.archiveSha256);
  assertManifest(v.manifest, reopened);
  assertManifest(oldManifest, path.join(prior, 'reopened'));
  assertReversed();
  v.localRollbackVerified = true;
  save();
  console.log('SELLER_QUOTE_HISTORY_272_LOCAL_ROLLBACK_READY no mutation');
  process.exit(0);
}

const mainEntry = manifest => manifest.find(entry => /^assets\/index-.*\.js$/.test(entry.file));
const indexEntry = manifest => manifest.find(entry => entry.file === 'index.html');
if (process.argv.includes('--verify-public')) {
  for (const name of ['deploy', 'rollback']) {
    v[name] = read(path.join(ops, `${name}-${tag}.json`));
    assert.equal(v[name].exitStatus, 0);
  }
  const main = mainEntry(v.manifest);
  assert.notEqual(main.sha256, mainEntry(oldManifest).sha256);
  const index = fs.readFileSync(download(indexEntry(v.manifest), 'public-after'), 'utf8');
  assert.ok(index.includes(main.file));
  const js = fs.readFileSync(download(main, 'public-after'), 'utf8');
  for (const label of ['查看我方报价历史', '收起我方报价历史', '我方已取消报价', '买方已拒绝报价', '询价倒计时', '查看已失效报价记录']) assert.ok(js.includes(label), label);
  for (const { file, after } of v.sourceHashes) assert.equal(sha(path.join(root, file)), after);
  assert.equal(sha(archive), v.archiveSha256);
  v.publicVerified = true;
  save();
  console.log('SELLER_QUOTE_HISTORY_272_PUBLIC_VERIFIED');
  process.exit(0);
}

for (const file of runtime) assert.equal(sha(path.join(prior, 'modified', file)), originalHash(file), `Live source drift ${file}`);
assertManifest(oldManifest, path.join(prior, 'reopened'));
assert.equal(v.chainEvidence.orderId, 272);
assert.deepEqual(v.chainEvidence.records.map(q => [q.quoteId, q.status]), [[174, 4], [175, 2]]);
run('baseline #272: two quotes returned, seller only retains #175', process.execPath, [uiTest, '--baseline'], { env: { SELLER_QUOTE_HISTORY_UI_ROOT: original } });
run('all frontend and order regressions', process.execPath, ['--test', ...fs.readdirSync(path.join(root, 'test')).filter(n => /\.test\.(cjs|mjs)$/.test(n)).map(n => 'test/' + n)]);
const prefix = path.relative(root, original).replaceAll('\\', '/');
const patchText = changed.map(file => {
  const diff = spawnSync('git', ['-c', 'core.autocrlf=false', 'diff', '--no-index', '--', originalHash(file) ? `${prefix}/${file}` : '/dev/null', file], { cwd: root, encoding: 'utf8' });
  assert.equal(diff.status, 1, diff.stderr);
  return diff.stdout.replaceAll(`a/${prefix}/`, 'a/');
}).join('');
fs.writeFileSync(patch, patchText);
fs.cpSync(original, replay, { recursive: true });
const apply = ['-c', 'core.autocrlf=false', 'apply', '--whitespace=nowarn', '--directory=' + path.relative(root, replay).replaceAll('\\', '/')];
run('apply reopened scoped patch on source copy', 'git', [...apply, patch]);
for (const file of changed) assert.equal(sha(path.join(replay, file)), sha(path.join(root, file)));
run('patched copy: exact latest quote and read-only historical terms; no extra RPCs', process.execPath, ['--test', path.join(replay, uiTest), path.join(replay, readTest)],
  { env: { SELLER_QUOTE_HISTORY_UI_ROOT: replay } });
run('rehearse source rollback', 'git', [...apply, '--reverse', patch]);
assertReversed();
run('rollback copy reproduces original seller record omission', process.execPath, [uiTest, '--baseline'], { env: { SELLER_QUOTE_HISTORY_UI_ROOT: replay } });

download(indexEntry(oldManifest), 'public-before');
const reminders = JSON.parse(run('reuse public reminder configuration', 'curl.exe', ['--noproxy', '*', '-fsS', '--max-time', '15', 'https://165.154.40.91/nst-api/v1/policy']));
const env = { VITE_ALERTS_ENABLED: String(reminders.enabled), VITE_NOTIFICATION_API_URL: '/nst-api', VITE_ALERTS_PUBLIC_JWK: JSON.stringify(reminders.publicJwk) };
const work = path.join(__dirname, 'modified'), frontend = path.join(work, 'frontend');
fs.cpSync(path.join(prior, 'modified/frontend'), frontend, { recursive: true, filter: name => !['node_modules', 'dist', '.git'].includes(path.basename(name)) && !name.endsWith('.tsbuildinfo') });
fs.cpSync(path.join(prior, 'modified/shared'), path.join(work, 'shared'), { recursive: true });
for (const file of runtime) fs.copyFileSync(path.join(root, file), path.join(work, file));
if (!fs.existsSync(path.join(frontend, 'node_modules'))) fs.symlinkSync(path.join(root, 'frontend/node_modules'), path.join(frontend, 'node_modules'), 'junction');
run('build previously shipped frontend plus seller history patch', 'python', ['C:/Users/MT/.codex/skills/rapid-project-delivery/scripts/timed_command.py', '--label', tag + '-build',
  '--cwd', frontend, '--log', path.join(__dirname, 'delivery-timings.jsonl'), '--', 'npm.cmd', 'run', 'build'], { cwd: frontend, env });
const dist = path.join(frontend, 'dist');
v.manifest = fs.readdirSync(dist, { recursive: true }).filter(entry => fs.statSync(path.join(dist, entry)).isFile())
  .map(name => name.replaceAll('\\', '/')).sort().map(file => ({ file, sha256: sha(path.join(dist, file)) }));
const css = v.manifest.find(entry => /^assets\/index-.*\.css$/.test(entry.file));
const preview = path.join(__dirname, 'seller-history-browser-fixture.html');
run('render #272 card with the production history toggle', process.execPath, [uiTest, '--preview', preview, path.join(dist, css.file)], { env: { SELLER_QUOTE_HISTORY_UI_ROOT: work } });
const html = run('Edge opens/closes #174 history while #175 stays visible', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-background-networking', '--dump-dom', '--virtual-time-budget=1500',
    '--user-data-dir=' + path.join(__dirname, 'edge-fixture-profile'), pathToFileURL(preview).href]);
assert.match(html, /<output id="result">SELLER_QUOTE_HISTORY_BROWSER_OK<\/output>/);
v.browserVerified = true;
const checksum = manifest => manifest.map(entry => `${entry.sha256}  ${entry.file}`).join('\n') + '\n';
fs.writeFileSync(path.join(ops, `${tag}-before.sha256`), checksum(oldManifest));
fs.writeFileSync(path.join(ops, `${tag}.sha256`), checksum(v.manifest));
run('package frontend', 'tar.exe', ['-czf', archive, '-C', dist, '.']);
fs.mkdirSync(reopened, { recursive: true });
run('reopen frontend release', 'tar.exe', ['-xzf', archive, '-C', reopened]);
assertManifest(v.manifest, reopened);
fs.copyFileSync(archive, path.join(ops, `frontend-${tag}.tgz`));
for (const mode of ['deploy', 'rollback']) {
  const template = fs.readFileSync(path.join(ops, `${mode}-${previous}.sh`), 'utf8');
  fs.writeFileSync(path.join(ops, `${mode}-${tag}.sh`), template.replaceAll(previous, tag).replaceAll('SELLER_RFQ_COUNTDOWN_272', 'SELLER_QUOTE_HISTORY_272'));
}
fs.writeFileSync(path.join(__dirname, 'deploy-stream.py'), fs.readFileSync(path.join(prior, 'deploy-stream.py'), 'utf8').replaceAll(previous, tag));
v.sourceHashes = changed.map(file => ({ file, before: originalHash(file), after: sha(path.join(root, file)) }));
v.patchSha256 = sha(patch);
v.archiveSha256 = sha(archive);
v.preflightVerified = true;
v.prepared = true;
save();
console.log('SELLER_QUOTE_HISTORY_272_PREPARED');
