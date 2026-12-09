const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { createHash } = require('node:crypto'), { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '../..'), ops = path.join(root, '.tmp-deploy/https-ip-20261025');
const tag = 'initial-price-reject-dialog-20261208', prior = path.join(root, '.tmp-deploy/seller-active-requote-20261208');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const oldManifest = read(path.join(prior, 'verification.json')).manifest;
const sha = p => createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const test = 'test/initial-price-reject-dialog.test.cjs';
const sources = ['frontend/src/pages/MyOrders.tsx'];
const added = [test];
const changed = [...sources, ...added];
const original = path.join(__dirname, 'original'), archive = path.join(__dirname, 'frontend-' + tag + '.tgz');
const report = path.join(__dirname, 'verification.json'), v = fs.existsSync(report) ? read(report) : {
  scope: 'Reuse the NST in-page confirmation style for seller initial-price rejection; revalidate the preview before the unchanged transaction.',
  priorRelease: path.basename(prior),
  chainWrites: 0, contractChanges: false, backendChanges: false, keeperChanges: false, commands: [],
};
const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2));
const save = () => write(report, v);
const files = d => fs.readdirSync(d, { recursive: true }).filter(f => fs.statSync(path.join(d, f)).isFile()).map(f => f.replaceAll('\\', '/')).sort();
function run(label, cmd, args, o = {}) {
  const cwd = o.cwd || root, inputs = o.env || {}, start = Date.now();
  const r = spawnSync(cmd, args, { cwd, env: { ...process.env, ...inputs }, encoding: 'utf8', timeout: 210000, maxBuffer: 12 * 1024 * 1024 });
  v.commands.push({ label, command: cmd, args, cwd, inputs, stdout: r.stdout || '', stderr: r.stderr || '', exitStatus: r.status, elapsedMs: Date.now() - start });
  save();
  assert.equal(r.status, 0, r.error?.message || r.stderr || r.stdout);
  console.log(label + ': ' + r.status);
  return r.stdout;
}
function served(manifest, label) {
  for (const f of manifest) {
    const dest = path.join(__dirname, label, f.file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (f.file !== 'index.html' && fs.existsSync(dest) && sha(dest) === f.sha256) continue;
    run('served ' + label + ' ' + f.file, 'curl.exe', [
      '--noproxy', '*', '--compressed', '-fsS', '--retry', '1', '--connect-timeout', '6', '--max-time', '40', '-o', dest,
      'https://165.154.40.91/nst/' + (f.file === 'index.html' ? 'orders' : f.file),
    ]);
    assert.equal(sha(dest), f.sha256, 'LIVE_ASSET_MISMATCH ' + f.file);
  }
}
if (process.argv[2] === '--verify-public') {
  for (const n of ['deploy', 'rollback']) {
    v[n] = read(path.join(ops, n + '-' + tag + '.json'));
    assert.equal(v[n].exitStatus, 0);
  }
  served(v.manifest, 'public-after');
  assert.equal(sha(archive), v.archiveSha256);
  for (const f of v.sourceHashes) assert.equal(sha(path.join(root, f.file)), f.after);
  const bundle = v.manifest.find(f => /^assets\/index-.*\.js$/.test(f.file));
  assert.notEqual(bundle.sha256, oldManifest.find(f => /^assets\/index-.*\.js$/.test(f.file)).sha256);
  const js = fs.readFileSync(path.join(__dirname, 'public-after', bundle.file), 'utf8');
  for (const s of ['确认拒绝初始价格', '当前锁定保证金', '预计退回保证金', '实际金额以链上结果为准', '按原条件新报价']) assert.ok(js.includes(s), s);
  assert.ok(!js.includes('确认拒绝本次成交？卖方当前保证金'));
  v.verified = true;
  save();
  console.log('INITIAL_PRICE_REJECT_DIALOG_PUBLIC_VERIFIED');
  process.exit(0);
}

if (!process.argv.includes('--resume-build')) {
  run('baseline: price rejection uses native browser confirm', process.execPath,
    [test, '--baseline'], { env: { REJECT_DIALOG_ROOT: original } });
  run('targeted regressions', process.execPath, ['--test', test, 'test/initial-confirmation-window.test.cjs', 'test/initial-feed-financial-rules.test.cjs', 'test/quote-condition-design.test.cjs', 'test/quote-template.test.cjs']);
  const preserved = [
    ['frontend/src/pages/MyOrders.tsx', 'const handleAcceptQuote =', 'const handleConfirmTradeAfterInitialFeed ='],
    ['frontend/src/pages/MyOrders.tsx', 'const handleCancelInitialFeedTimeout =', 'const handleRejectQuote ='],
  ];
  v.transactionBlocks = preserved.map(([file, start, end]) => {
    const select = base => {
      const text = fs.readFileSync(path.join(base, file), 'utf8');
      const first = text.indexOf(start), last = text.indexOf(end, first);
      assert.ok(first >= 0 && last > first, start);
      return text.slice(first, last);
    };
    const previous = select(original), current = select(root);
    assert.equal(current, previous, start);
    return { file, function: start, sha256: createHash('sha256').update(current).digest('hex'), unchanged: true };
  });
  run('all frontend/order regressions', process.execPath, ['--test', ...fs.readdirSync(path.join(root, 'test')).filter(n => /\.test\.(cjs|mjs)$/.test(n)).map(n => 'test/' + n)]);
  let patch = '';
  for (const file of changed) {
    const prefix = path.relative(root, original).replaceAll('\\', '/');
    const before = sources.includes(file) ? prefix + '/' + file : '/dev/null';
    const diff = spawnSync('git', ['-c', 'core.autocrlf=false', 'diff', '--no-index', '--', before, file], { cwd: root, encoding: 'utf8' });
    assert.equal(diff.status, 1, diff.stderr);
    patch += diff.stdout.replaceAll('a/' + prefix + '/', 'a/');
  }
  const patchFile = path.join(__dirname, 'change.patch'), replay = path.join(__dirname, 'replay');
  fs.writeFileSync(patchFile, patch);
  fs.cpSync(original, replay, { recursive: true });
  const apply = ['-c', 'core.autocrlf=false', 'apply', '--whitespace=nowarn', '--directory=' + path.relative(root, replay).replaceAll('\\', '/')];
  run('apply reopened scoped patch', 'git', [...apply, patchFile]);
  for (const file of changed) assert.equal(sha(path.join(replay, file)), sha(path.join(root, file)));
  run('run tests from reopened patch', process.execPath, ['--test', path.join(replay, test)],
    { env: { REJECT_DIALOG_ROOT: replay } });
  run('rehearse source rollback', 'git', [...apply, '--reverse', patchFile]);
  for (const file of sources) assert.equal(sha(path.join(replay, file)), sha(path.join(original, file)));
  for (const file of added) assert.ok(!fs.existsSync(path.join(replay, file)));
} else {
  assert.equal(v.commands.findLast(c => c.label === 'rehearse source rollback')?.exitStatus, 0);
}
for (const file of sources.filter(f => f.startsWith('frontend/'))) {
  assert.equal(sha(path.join(original, file)), sha(path.join(prior, 'modified', file)), 'BASELINE_DRIFT ' + file);
}
served(oldManifest, 'public-before');
const policy = JSON.parse(run('read existing reminder configuration', 'curl.exe', [
  '--noproxy', '*', '-fsS', '--max-time', '15', 'https://165.154.40.91/nst-api/v1/policy',
]));
const env = { VITE_ALERTS_ENABLED: String(policy.enabled), VITE_NOTIFICATION_API_URL: '/nst-api', VITE_ALERTS_PUBLIC_JWK: JSON.stringify(policy.publicJwk) };
const work = path.join(__dirname, 'modified'), front = path.join(work, 'frontend');
// Use the previous release tree for every file not listed in this patch.
fs.cpSync(path.join(prior, 'modified/frontend'), front, { recursive: true,
  filter: p => !['node_modules', 'dist', '.git'].includes(path.basename(p)) && !p.endsWith('.tsbuildinfo') });
fs.cpSync(path.join(prior, 'modified/shared'), path.join(work, 'shared'), { recursive: true });
for (const file of changed.filter(f => f.startsWith('frontend/'))) {
  const dest = path.join(work, file);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(path.join(root, file), dest);
}
if (!fs.existsSync(path.join(front, 'node_modules'))) fs.symlinkSync(path.join(root, 'frontend/node_modules'), path.join(front, 'node_modules'), 'junction');
run('single production build', 'python', ['C:/Users/MT/.codex/skills/rapid-project-delivery/scripts/timed_command.py',
  '--label', tag + '-build', '--cwd', front, '--log', path.join(__dirname, 'delivery-timings.jsonl'), '--', 'npm.cmd', 'run', 'build'], { cwd: front, env });
const dist = path.join(front, 'dist');
v.manifest = files(dist).map(file => ({ file, sha256: sha(path.join(dist, file)) }));
const css = v.manifest.find(f => /^assets\/index-.*\.css$/.test(f.file));
const preview = path.join(__dirname, 'initial-price-reject-preview.html');
const screenshot = path.join(__dirname, 'initial-price-reject-preview.png');
assert.ok(css);
run('render in-page dialog fixture with built stylesheet', process.execPath,
  [test, '--preview', path.join(dist, css.file), preview], { env: { REJECT_DIALOG_ROOT: work } });
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
run('capture dark dialog fixture in headless Edge', edge, ['--headless=new', '--disable-gpu', '--no-first-run',
  '--disable-background-networking', '--hide-scrollbars', '--window-size=960,640', '--virtual-time-budget=1200',
  '--user-data-dir=' + path.join(__dirname, 'visual-test-browser'), '--screenshot=' + screenshot, pathToFileURL(preview).href]);
const png = fs.readFileSync(screenshot);
assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
assert.ok(png.length > 1000);
v.visualFixture = { screenshot: path.basename(screenshot), sha256: sha(screenshot), fixture: path.basename(preview), liveWallet: false };
const checks = m => m.map(f => f.sha256 + '  ' + f.file).join('\n') + '\n';
fs.writeFileSync(path.join(ops, tag + '-before.sha256'), checks(oldManifest));
fs.writeFileSync(path.join(ops, tag + '.sha256'), checks(v.manifest));
run('package modified frontend', 'tar.exe', ['-czf', archive, '-C', dist, '.']);
const reopen = path.join(__dirname, 'reopened');
fs.mkdirSync(reopen, { recursive: true });
run('reopen modified frontend', 'tar.exe', ['-xzf', archive, '-C', reopen]);
for (const f of v.manifest) assert.equal(sha(path.join(reopen, f.file)), f.sha256);
fs.copyFileSync(archive, path.join(ops, 'frontend-' + tag + '.tgz'));
for (const mode of ['deploy', 'rollback']) {
  const template = fs.readFileSync(path.join(ops, mode + '-cancellation-245-20261111.sh'), 'utf8');
  fs.writeFileSync(path.join(ops, mode + '-' + tag + '.sh'), template.replaceAll('cancellation-245-20261111', tag).replaceAll('CANCELLATION_245', 'INITIAL_PRICE_REJECT_DIALOG'));
}
v.sourceHashes = changed.map(file => ({ file, before: sources.includes(file) ? sha(path.join(original, file)) : null, after: sha(path.join(root, file)) }));
v.archiveSha256 = sha(archive);
v.prepared = true;
save();
console.log('INITIAL_PRICE_REJECT_DIALOG_PREPARED');
