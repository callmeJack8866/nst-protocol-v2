const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { createHash } = require('node:crypto'), { spawnSync } = require('node:child_process'), { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '../..'), ops = path.join(root, '.tmp-deploy/https-ip-20261025');
const tag = path.basename(__dirname), previous = 'buyer-quote-cancel-history-272-20261209';
const prior = path.join(root, '.tmp-deploy', previous), original = path.join(__dirname, 'original'), replay = path.join(__dirname, 'replay');
const source = 'frontend/src/pages/MyOrders.tsx', test = 'test/seller-rfq-countdown.test.cjs';
const buyerTest = 'test/buyer-initial-quote-display.test.cjs', changed = [source, buyerTest, test];
const archive = path.join(__dirname, `frontend-${tag}.tgz`), patch = path.join(__dirname, 'change.patch');
const report = path.join(__dirname, 'verification.json'), reopened = path.join(__dirname, 'reopened');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const oldManifest = read(path.join(prior, 'verification.json')).manifest;
const originalHash = file => fs.existsSync(path.join(original, file)) ? sha(path.join(original, file)) : null;
const v = fs.existsSync(report) ? read(report) : {
  scope: 'My Orders: buyer and seller share the buyer inquiry cutoff, independently of the seller quote status; post-acceptance phase timers preserved.',
  priorRelease: previous, bscTestnetWrites: 0, contractChanges: false, backendChanges: false, commands: read(path.join(__dirname, 'chain-evidence.json')),
};
const save = () => fs.writeFileSync(report, JSON.stringify(v, null, 2));
function run(label, cmd, args, { cwd = root, env = {} } = {}) {
  const started = Date.now();
  const result = spawnSync(cmd, args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8', timeout: 210_000, maxBuffer: 12 * 1024 * 1024 });
  v.commands.push({ label, cmd, args, cwd, inputs: env, stdout: result.stdout || '', stderr: result.stderr || '', exitStatus: result.status, elapsedMs: Date.now() - started });
  save();
  if (result.status !== 0) throw Error(`${label}: ${result.status}\n${(result.stderr || result.stdout || result.error?.message || '').slice(-5200)}`);
  console.log(`${label}: 0 (${Date.now() - started} ms)`);
  return result.stdout;
}
function fetchAsset(entry, directory, label = entry.file === 'index.html' ? 'orders' : entry.file) {
  const dest = path.join(__dirname, directory, entry.file);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  run(`${directory}: ${entry.file}`, 'curl.exe', ['--noproxy', '*', '--compressed', '-fsS', '--connect-timeout', '6', '--max-time', '25', '-o', dest,
    `https://165.154.40.91/nst/${label}`]);
  assert.equal(sha(dest), entry.sha256, `LIVE_ASSET_MISMATCH ${entry.file}`);
  return dest;
}
function assertManifest(manifest, directory) {
  for (const { file, sha256 } of manifest) assert.equal(sha(path.join(directory, file)), sha256, file);
}
function assertReversed() {
  for (const file of changed) {
    const reverted = path.join(replay, file), before = originalHash(file);
    if (before) assert.equal(sha(reverted), before);
    else assert.equal(fs.existsSync(reverted), false);
  }
}

if (process.argv.includes('--check-local-rollback')) {
  assert.ok(v.prepared);
  assert.equal(sha(patch), v.patchSha256);
  assert.equal(sha(archive), v.archiveSha256);
  assertManifest(v.manifest, reopened);
  assertManifest(oldManifest, path.join(prior, 'public-after'));
  assertReversed();
  v.localRollbackVerified = true;
  save();
  console.log('SELLER_RFQ_COUNTDOWN_272_LOCAL_ROLLBACK_READY no mutation');
  process.exit(0);
}

if (process.argv.includes('--verify-public')) {
  for (const name of ['deploy', 'rollback']) {
    v[name] = read(path.join(ops, `${name}-${tag}.json`));
    assert.equal(v[name].exitStatus, 0);
  }
  const index = v.manifest.find(entry => entry.file === 'index.html');
  const main = v.manifest.find(entry => /^assets\/index-.*\.js$/.test(entry.file));
  const css = v.manifest.find(entry => /^assets\/index-.*\.css$/.test(entry.file));
  assert.notEqual(main.sha256, oldManifest.find(entry => /^assets\/index-.*\.js$/.test(entry.file)).sha256);
  const html = fs.readFileSync(fetchAsset(index, 'public-after'), 'utf8');
  assert.ok(html.includes(main.file));
  assert.ok(html.includes(css.file));
  fetchAsset(css, 'public-after');
  const js = fs.readFileSync(fetchAsset(main, 'public-after'), 'utf8');
  for (const label of ['询价倒计时', '询价已截止', '询价期限待核实', '卖方已取消报价', '收起已失效报价记录']) assert.ok(js.includes(label), label);
  for (const { file, after } of v.sourceHashes) assert.equal(sha(path.join(root, file)), after);
  assert.equal(sha(archive), v.archiveSha256);
  v.publicVerified = true;
  save();
  console.log('SELLER_RFQ_COUNTDOWN_272_PUBLIC_VERIFIED');
  process.exit(0);
}

assert.equal(sha(path.join(prior, 'modified', source)), originalHash(source), 'The edit must layer on the previously published My Orders source');
assertManifest(oldManifest, path.join(prior, 'public-after'));
v.chainEvidence = JSON.parse(v.commands.find(c => c.label.startsWith('Read #272 immutable')).stdout);
assert.equal(v.chainEvidence.inquiryDeadline, 1796775592);
assert.equal(v.chainEvidence.validity, 3600);
assert.equal(v.chainEvidence.inquiryDeadline - v.chainEvidence.buyerRejectedAt - 1, 28 * 60 + 28);

run('baseline #272: seller placeholder versus buyer timer', process.execPath, [test, '--baseline'], { env: { SELLER_RFQ_UI_ROOT: original } });
run('all frontend and order regressions', process.execPath, ['--test', ...fs.readdirSync(path.join(root, 'test')).filter(n => /\.test\.(cjs|mjs)$/.test(n)).map(n => 'test/' + n)]);
const prefix = path.relative(root, original).replaceAll('\\', '/');
const patchText = changed.map(file => {
  const result = spawnSync('git', ['-c', 'core.autocrlf=false', 'diff', '--no-index', '--', originalHash(file) ? `${prefix}/${file}` : '/dev/null', file], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 1, result.stderr);
  return result.stdout.replaceAll(`a/${prefix}/`, 'a/');
}).join('');
fs.writeFileSync(patch, patchText);
fs.cpSync(original, replay, { recursive: true });
const apply = ['-c', 'core.autocrlf=false', 'apply', '--whitespace=nowarn', '--directory=' + path.relative(root, replay).replaceAll('\\', '/')];
run('apply reopened scoped patch to source copy', 'git', [...apply, patch]);
for (const file of changed) assert.equal(sha(path.join(replay, file)), sha(path.join(root, file)));
run('patched copy verifies both timers and preserves seller initial windows', process.execPath, ['--test', path.join(replay, test), path.join(replay, buyerTest)],
  { env: { SELLER_RFQ_UI_ROOT: replay, BUYER_INITIAL_UI_ROOT: replay } });
run('rehearse rollback of all source changes on copy', 'git', [...apply, '--reverse', patch]);
assertReversed();
run('rollback copy reproduces exact prior behavior', process.execPath, [test, '--baseline'], { env: { SELLER_RFQ_UI_ROOT: replay } });

fetchAsset(oldManifest.find(entry => entry.file === 'index.html'), 'public-before');
const reminders = JSON.parse(run('read existing public reminder configuration', 'curl.exe', ['--noproxy', '*', '-fsS', '--max-time', '15', 'https://165.154.40.91/nst-api/v1/policy']));
const env = { VITE_ALERTS_ENABLED: String(reminders.enabled), VITE_NOTIFICATION_API_URL: '/nst-api', VITE_ALERTS_PUBLIC_JWK: JSON.stringify(reminders.publicJwk) };
const work = path.join(__dirname, 'modified'), frontend = path.join(work, 'frontend');
fs.cpSync(path.join(prior, 'modified/frontend'), frontend, { recursive: true, filter: name => !['node_modules', 'dist', '.git'].includes(path.basename(name)) && !name.endsWith('.tsbuildinfo') });
fs.cpSync(path.join(prior, 'modified/shared'), path.join(work, 'shared'), { recursive: true });
fs.copyFileSync(path.join(root, source), path.join(work, source));
if (!fs.existsSync(path.join(frontend, 'node_modules'))) fs.symlinkSync(path.join(root, 'frontend/node_modules'), path.join(frontend, 'node_modules'), 'junction');
run('production build from the previously shipped source plus My Orders change', 'python', ['C:/Users/MT/.codex/skills/rapid-project-delivery/scripts/timed_command.py', '--label', tag + '-build',
  '--cwd', frontend, '--log', path.join(__dirname, 'delivery-timings.jsonl'), '--', 'npm.cmd', 'run', 'build'], { cwd: frontend, env });
const dist = path.join(frontend, 'dist');
v.manifest = fs.readdirSync(dist, { recursive: true }).filter(entry => fs.statSync(path.join(dist, entry)).isFile())
  .map(name => name.replaceAll('\\', '/')).sort().map(file => ({ file, sha256: sha(path.join(dist, file)) }));
const css = v.manifest.find(entry => /^assets\/index-.*\.css$/.test(entry.file));
const preview = path.join(__dirname, 'countdown-browser-fixture.html');
run('render real My Orders card markup for #272 with release CSS', process.execPath, [test, '--preview', preview, path.join(dist, css.file)], { env: { SELLER_RFQ_UI_ROOT: work } });
const html = run('Edge verifies both countdowns and the expired state are visible', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-background-networking', '--dump-dom', '--virtual-time-budget=1500',
    '--user-data-dir=' + path.join(__dirname, 'edge-fixture-profile'), pathToFileURL(preview).href]);
assert.match(html, /<output id="result">SELLER_RFQ_COUNTDOWN_BROWSER_OK<\/output>/);
v.browserVerified = true;
const checksum = manifest => manifest.map(entry => `${entry.sha256}  ${entry.file}`).join('\n') + '\n';
fs.writeFileSync(path.join(ops, `${tag}-before.sha256`), checksum(oldManifest));
fs.writeFileSync(path.join(ops, `${tag}.sha256`), checksum(v.manifest));
run('package frontend', 'tar.exe', ['-czf', archive, '-C', dist, '.']);
fs.mkdirSync(reopened, { recursive: true });
run('reopen frontend package', 'tar.exe', ['-xzf', archive, '-C', reopened]);
assertManifest(v.manifest, reopened);
fs.copyFileSync(archive, path.join(ops, `frontend-${tag}.tgz`));
for (const mode of ['deploy', 'rollback']) {
  const template = fs.readFileSync(path.join(ops, `${mode}-${previous}.sh`), 'utf8');
  fs.writeFileSync(path.join(ops, `${mode}-${tag}.sh`), template.replaceAll(previous, tag).replaceAll('BUYER_QUOTE_CANCEL_HISTORY_272', 'SELLER_RFQ_COUNTDOWN_272'));
}
fs.writeFileSync(path.join(__dirname, 'deploy-stream.py'), fs.readFileSync(path.join(prior, 'deploy-stream.py'), 'utf8').replaceAll(previous, tag));
v.sourceHashes = changed.map(file => ({ file, before: originalHash(file), after: sha(path.join(root, file)) }));
v.patchSha256 = sha(patch);
v.archiveSha256 = sha(archive);
v.preflightVerified = true;
v.prepared = true;
save();
console.log('SELLER_RFQ_COUNTDOWN_272_PREPARED');
