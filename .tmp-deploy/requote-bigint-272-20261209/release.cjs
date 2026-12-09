const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { createHash } = require('node:crypto'), { spawnSync } = require('node:child_process'), { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '../..'), ops = path.join(root, '.tmp-deploy/https-ip-20261025');
const tag = path.basename(__dirname), previous = 'seller-quote-history-272-20261209';
const prior = path.join(root, '.tmp-deploy', previous), original = path.join(__dirname, 'original'), replay = path.join(__dirname, 'replay');
const source = 'frontend/src/pages/SubmitQuotePage.tsx', test = 'test/requote-bigint-date.test.cjs', changed = [source, test];
const archive = path.join(__dirname, `frontend-${tag}.tgz`), patch = path.join(__dirname, 'change.patch');
const report = path.join(__dirname, 'verification.json'), reopened = path.join(__dirname, 'reopened');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const oldManifest = read(path.join(prior, 'verification.json')).manifest;
const evidence = '.tmp-deploy/seller-rfq-countdown-272-20261209/verification.json';
const v = fs.existsSync(report) ? read(report) : {
  scope: 'SubmitQuotePage: convert ABI bigint only at date display, preserve quote terms and expiry guards; no changes to wallet or submission payloads.',
  priorRelease: previous, bscTestnetWrites: 0, contractChanges: false, backendChanges: false, commands: [],
  chainEvidence: { reusedFrom: evidence, ...read(path.join(root, evidence)).chainEvidence },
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
function fetch(entry, zone, route = entry.file, local = entry.file) {
  const dest = path.join(__dirname, zone, local);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  run(`${zone}: ${route}`, 'curl.exe', ['--noproxy', '*', '--compressed', '-fsS', '--connect-timeout', '6', '--max-time', '25', '-o', dest,
    `https://165.154.40.91/nst/${route}`]);
  assert.equal(sha(dest), entry.sha256, `LIVE_ASSET_MISMATCH ${route}`);
  return dest;
}
const indexFile = manifest => manifest.find(entry => entry.file === 'index.html');
const mainFile = manifest => manifest.find(entry => /^assets\/index-.*\.js$/.test(entry.file));
const styleFile = manifest => manifest.find(entry => /^assets\/index-.*\.css$/.test(entry.file));
const originalHash = file => fs.existsSync(path.join(original, file)) ? sha(path.join(original, file)) : null;
function verifyFiles(manifest, directory) {
  for (const { file, sha256 } of manifest) assert.equal(sha(path.join(directory, file)), sha256, file);
}
function assertReversed() {
  assert.equal(sha(path.join(replay, source)), originalHash(source));
  assert.equal(fs.existsSync(path.join(replay, test)), false);
}

if (process.argv.includes('--check-local-rollback')) {
  assert.ok(v.prepared);
  assert.equal(sha(patch), v.patchSha256);
  assert.equal(sha(archive), v.archiveSha256);
  verifyFiles(v.manifest, reopened);
  verifyFiles(oldManifest, path.join(prior, 'reopened'));
  assertReversed();
  v.localRollbackVerified = true;
  save();
  console.log('REQUOTE_BIGINT_272_LOCAL_ROLLBACK_READY no mutation');
  process.exit(0);
}

if (process.argv.includes('--verify-public')) {
  for (const name of ['deploy', 'rollback']) {
    v[name] = read(path.join(ops, `${name}-${tag}.json`));
    assert.equal(v[name].exitStatus, 0);
  }
  const main = mainFile(v.manifest), index = indexFile(v.manifest);
  assert.notEqual(main.sha256, mainFile(oldManifest).sha256);
  const ordersHtml = fs.readFileSync(fetch(index, 'public-after', 'orders'), 'utf8');
  const quoteHtml = fs.readFileSync(fetch(index, 'public-after', 'quote/272', 'quote-272.html'), 'utf8');
  assert.ok(ordersHtml.includes(main.file) && quoteHtml.includes(main.file));
  fetch(styleFile(v.manifest), 'public-after');
  const js = fs.readFileSync(fetch(main, 'public-after'), 'utf8');
  for (const label of ['该买方询价已过期，不可继续报价。', '确认提交报价', '查看我方报价历史', '询价倒计时']) assert.ok(js.includes(label), label);
  for (const { file, after } of v.sourceHashes) assert.equal(sha(path.join(root, file)), after);
  assert.equal(sha(archive), v.archiveSha256);
  v.publicVerified = true;
  save();
  console.log('REQUOTE_BIGINT_272_PUBLIC_VERIFIED');
  process.exit(0);
}

function edge(label, html, profile, fragment = '') {
  const result = run(label, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
    '--headless=new', '--disable-gpu', '--no-first-run', '--disable-background-networking', '--dump-dom', '--virtual-time-budget=3600',
    '--user-data-dir=' + path.join(__dirname, profile), pathToFileURL(html).href + fragment]);
  const text = result.match(/<output id="result">([^<]*)<\/output>/)?.[1];
  assert.ok(text, 'Browser fixture did not finish');
  return text;
}

assert.equal(sha(path.join(prior, 'modified', source)), originalHash(source), 'Live source drift');
verifyFiles(oldManifest, path.join(prior, 'reopened'));
assert.equal(v.chainEvidence.orderId, 272);
assert.equal(v.chainEvidence.contractExpiry, 1804550400);
run('baseline: chain ABI bigint reproduces exact date TypeError', process.execPath, [test, '--baseline'], { env: { REQUOTE_BIGINT_UI_ROOT: original } });
const beforeFixture = path.join(__dirname, 'browser-before/index.html');
fs.mkdirSync(path.dirname(beforeFixture), { recursive: true });
run('bundle baseline browser route with old quote page and mock wallet', process.execPath, [test, '--preview', beforeFixture, path.join(prior, 'reopened', styleFile(oldManifest).file)],
  { env: { REQUOTE_BIGINT_UI_ROOT: path.join(prior, 'modified') } });
v.originalBrowserResult = edge('click re-quote in old browser route: BigInt crash reproduced', beforeFixture, 'edge-before');
assert.match(v.originalBrowserResult, /REQUOTE_BROWSER_FAILED: Cannot mix BigInt and other types/);
run('all frontend and order regressions', process.execPath, ['--test', ...fs.readdirSync(path.join(root, 'test')).filter(n => /\.test\.(cjs|mjs)$/.test(n)).map(n => 'test/' + n)]);
const prefix = path.relative(root, original).replaceAll('\\', '/');
const diffText = changed.map(file => {
  const diff = spawnSync('git', ['-c', 'core.autocrlf=false', 'diff', '--no-index', '--', originalHash(file) ? `${prefix}/${file}` : '/dev/null', file], { cwd: root, encoding: 'utf8' });
  assert.equal(diff.status, 1, diff.stderr);
  return diff.stdout.replaceAll(`a/${prefix}/`, 'a/');
}).join('');
fs.writeFileSync(patch, diffText);
fs.cpSync(original, replay, { recursive: true });
const apply = ['-c', 'core.autocrlf=false', 'apply', '--whitespace=nowarn', '--directory=' + path.relative(root, replay).replaceAll('\\', '/')];
run('apply reopened patch to source copy', 'git', [...apply, patch]);
for (const file of changed) assert.equal(sha(path.join(replay, file)), sha(path.join(root, file)));
run('patched copy: bigint date, quote prefill, and deadline checks', process.execPath, ['--test', path.join(replay, test)], { env: { REQUOTE_BIGINT_UI_ROOT: replay } });
run('rehearse source rollback', 'git', [...apply, '--reverse', patch]);
assertReversed();
run('reverted copy reproduces original TypeError', process.execPath, [test, '--baseline'], { env: { REQUOTE_BIGINT_UI_ROOT: replay } });

fetch(indexFile(oldManifest), 'public-before', 'orders');
const reminders = JSON.parse(run('reuse public reminder configuration', 'curl.exe', ['--noproxy', '*', '-fsS', '--max-time', '15', 'https://165.154.40.91/nst-api/v1/policy']));
const env = { VITE_ALERTS_ENABLED: String(reminders.enabled), VITE_NOTIFICATION_API_URL: '/nst-api', VITE_ALERTS_PUBLIC_JWK: JSON.stringify(reminders.publicJwk) };
const work = path.join(__dirname, 'modified'), frontend = path.join(work, 'frontend');
fs.cpSync(path.join(prior, 'modified/frontend'), frontend, { recursive: true, filter: file => !['node_modules', 'dist', '.git'].includes(path.basename(file)) && !file.endsWith('.tsbuildinfo') });
fs.cpSync(path.join(prior, 'modified/shared'), path.join(work, 'shared'), { recursive: true });
fs.copyFileSync(path.join(root, source), path.join(work, source));
if (!fs.existsSync(path.join(frontend, 'node_modules'))) fs.symlinkSync(path.join(root, 'frontend/node_modules'), path.join(frontend, 'node_modules'), 'junction');
run('build previously shipped frontend plus quote date fix', 'python', ['C:/Users/MT/.codex/skills/rapid-project-delivery/scripts/timed_command.py', '--label', tag + '-build',
  '--cwd', frontend, '--log', path.join(__dirname, 'delivery-timings.jsonl'), '--', 'npm.cmd', 'run', 'build'], { cwd: frontend, env });
const dist = path.join(frontend, 'dist');
v.manifest = fs.readdirSync(dist, { recursive: true }).filter(file => fs.statSync(path.join(dist, file)).isFile())
  .map(file => file.replaceAll('\\', '/')).sort().map(file => ({ file, sha256: sha(path.join(dist, file)) }));
const preview = path.join(__dirname, 'browser-after/index.html');
fs.mkdirSync(path.dirname(preview), { recursive: true });
run('bundle patched browser route with actual quote page and a mock wallet', process.execPath,
  [test, '--preview', preview, path.join(dist, styleFile(v.manifest).file)], { env: { REQUOTE_BIGINT_UI_ROOT: work } });
assert.equal(edge('active replay: click opens quote page, preserves terms and reaches confirmation with no write', preview, 'edge-after'), 'REQUOTE_BIGINT_BROWSER_OK');
assert.equal(edge('expired replay: direct quote page renders but submit stays disabled', preview, 'edge-expired', '#expired'), 'REQUOTE_EXPIRED_BROWSER_OK');
v.browserVerified = true;
const checksum = manifest => manifest.map(entry => `${entry.sha256}  ${entry.file}`).join('\n') + '\n';
fs.writeFileSync(path.join(ops, `${tag}-before.sha256`), checksum(oldManifest));
fs.writeFileSync(path.join(ops, `${tag}.sha256`), checksum(v.manifest));
run('package frontend', 'tar.exe', ['-czf', archive, '-C', dist, '.']);
fs.mkdirSync(reopened, { recursive: true });
run('reopen frontend package', 'tar.exe', ['-xzf', archive, '-C', reopened]);
verifyFiles(v.manifest, reopened);
fs.copyFileSync(archive, path.join(ops, `frontend-${tag}.tgz`));
for (const mode of ['deploy', 'rollback']) {
  const template = fs.readFileSync(path.join(ops, `${mode}-${previous}.sh`), 'utf8');
  fs.writeFileSync(path.join(ops, `${mode}-${tag}.sh`), template.replaceAll(previous, tag).replaceAll('SELLER_QUOTE_HISTORY_272', 'REQUOTE_BIGINT_272'));
}
fs.writeFileSync(path.join(__dirname, 'deploy-stream.py'), fs.readFileSync(path.join(prior, 'deploy-stream.py'), 'utf8').replaceAll(previous, tag));
v.sourceHashes = changed.map(file => ({ file, before: originalHash(file), after: sha(path.join(root, file)) }));
v.patchSha256 = sha(patch);
v.archiveSha256 = sha(archive);
v.preflightVerified = true;
v.prepared = true;
save();
console.log('REQUOTE_BIGINT_272_PREPARED');
