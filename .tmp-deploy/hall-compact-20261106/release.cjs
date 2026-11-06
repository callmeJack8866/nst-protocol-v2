const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const remote = path.resolve(__dirname, '../https-ip-20261025');
const site = 'https://165.154.40.91';
const tag = 'hall-compact-20261106';
const report = path.join(__dirname, 'verification.json');
const v = fs.existsSync(report) ? JSON.parse(fs.readFileSync(report, 'utf8')) : { scope: 'Buyer and seller hall compact listing cards only', commands: [] };
const sources = ['frontend/src/pages/BuyerHall.tsx', 'frontend/src/pages/SellerHall.tsx', 'design-qa.md', 'test/buyer-hall-quotes.test.cjs'];
const focused = 'test/hall-compact-card.test.cjs';
const added = ['frontend/src/components/HallOrderCard.tsx', 'frontend/src/components/HallOrderCard.css', focused];
const archive = path.join(__dirname, 'frontend-hall-compact.tgz');
const sha = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const save = () => fs.writeFileSync(report, JSON.stringify(v, null, 2));

function run(label, command, args, opts = {}) {
  const cwd = opts.cwd || root;
  const env = opts.env || {};
  const started = Date.now();
  const r = spawnSync(command, args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8', timeout: 210000, maxBuffer: 24 * 1024 * 1024 });
  const { stdout, stderr, status } = r;
  v.commands.push({ label, command, args, cwd, inputs: env, stdout, stderr, status, elapsedMs: Date.now() - started });
  save();
  assert.equal(status, opts.exit ?? 0, r.error?.message || stderr || stdout);
  console.log(label + ': exit ' + status);
  return stdout;
}

function verifyPublic(dir, files, label) {
  const dest = path.join(__dirname, label);
  fs.mkdirSync(dest, { recursive: true });
  for (const file of files) {
    const target = path.join(dest, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    run('fetch public ' + label + ' ' + file, 'curl.exe', [
      '--noproxy', '*', '-fsS', '--max-time', '15', '-o', target,
      site + '/nst/' + (file === 'index.html' ? 'orders' : file),
    ]);
    assert.equal(sha(target), sha(path.join(dir, file)), 'public file differs: ' + file);
  }
}

function diff(a, b) {
  const r = spawnSync('git', ['-c', 'core.autocrlf=false', 'diff', '--no-index', '--', a, b], { cwd: root, maxBuffer: 8 * 1024 * 1024 });
  assert.equal(r.status, 1);
  return r.stdout.toString('utf8');
}

function prepare() {
  const original = path.join(__dirname, 'original');
  run('baseline lacks compact hall card', process.execPath, ['--test', focused], { env: { NST_TEST_ROOT: original }, exit: 1 });
  assert.match(v.commands.at(-1).stdout, /BuyerHall renders compact card/);
  run('modified focused tests', process.execPath, ['--test', focused]);
  const tests = fs.readdirSync(path.join(root, 'test')).filter((n) => /\.test\.(cjs|mjs)$/.test(n)).map((n) => 'test/' + n);
  run('frontend and order regressions', process.execPath, ['--test', ...tests]);

  const originalRel = path.relative(root, original).replaceAll('\\', '/');
  let patch = sources.map((f) => diff(originalRel + '/' + f, f)).join('');
  patch = patch.replaceAll('a/' + originalRel + '/', 'a/');
  for (const f of added) patch += diff('/dev/null', f);
  const patchFile = path.join(__dirname, 'change.patch');
  fs.writeFileSync(patchFile, patch);
  const replay = path.join(__dirname, 'replay');
  fs.cpSync(original, replay, { recursive: true });
  const replayRel = path.relative(root, replay).replaceAll('\\', '/');
  const gitArgs = ['-c', 'core.autocrlf=false', 'apply', '--whitespace=nowarn', '--directory=' + replayRel];
  run('reopen and apply patch', 'git', [...gitArgs, patchFile]);
  for (const f of [...sources, ...added]) assert.equal(sha(path.join(replay, f)), sha(path.join(root, f)));
  run('test reopened patch', process.execPath, ['--test', focused], { env: { NST_TEST_ROOT: replay } });
  run('execute isolated patch rollback', 'git', [...gitArgs, '--reverse', patchFile]);
  for (const f of sources) assert.equal(sha(path.join(replay, f)), sha(path.join(original, f)));
  for (const f of added) assert.equal(fs.existsSync(path.join(replay, f)), false);

  const policy = JSON.parse(run('fetch current reminder build configuration', 'curl.exe', [
    '--noproxy', '*', '-fsS', '--max-time', '15', site + '/nst-api/v1/policy',
  ]));
  const env = { VITE_ALERTS_ENABLED: String(policy.enabled), VITE_NOTIFICATION_API_URL: '/nst-api', VITE_ALERTS_PUBLIC_JWK: JSON.stringify(policy.publicJwk) };
  for (const mode of ['baseline', 'modified']) {
    const work = path.join(__dirname, mode);
    const frontend = path.join(work, 'frontend');
    fs.cpSync(path.join(root, 'frontend'), frontend, { recursive: true, filter: (p) =>
      !['node_modules', 'dist', '.git'].includes(path.basename(p)) && !p.endsWith('.tsbuildinfo')
      && (mode !== 'baseline' || !added.includes(path.relative(root, p).replaceAll('\\', '/'))) });
    fs.cpSync(path.join(root, 'shared'), path.join(work, 'shared'), { recursive: true });
    fs.symlinkSync(path.join(root, 'frontend/node_modules'), path.join(frontend, 'node_modules'), 'junction');
    if (mode === 'baseline') for (const f of sources.filter(f => f.startsWith('frontend/'))) fs.copyFileSync(path.join(original, f), path.join(work, f));
    run(mode + ' build', 'cmd.exe', ['/d', '/s', '/c', 'npm.cmd run build'], { cwd: frontend, env });
  }
  packageBuild(path.join(__dirname, 'baseline/frontend/dist'));
}

function packageBuild(baseline) {
  const original = path.join(__dirname, 'original');
  const modified = path.join(__dirname, 'modified/frontend/dist');
  const files = (dir) => fs.readdirSync(dir, { recursive: true }).filter((f) => fs.statSync(path.join(dir, f)).isFile()).map((f) => f.replaceAll('\\', '/')).sort();
  verifyPublic(baseline, files(baseline), 'public-before');
  const manifest = files(modified).map((file) => ({ file, sha256: sha(path.join(modified, file)) }));
  const originalFiles = files(baseline).map((file) => ({ file, sha256: sha(path.join(baseline, file)) }));
  const checksums = (list) => list.map(({ sha256, file }) => sha256 + '  ' + file).join('\n') + '\n';
  fs.writeFileSync(path.join(remote, tag + '-before.sha256'), checksums(originalFiles));
  fs.writeFileSync(path.join(remote, tag + '.sha256'), checksums(manifest));
  run('package modified build', 'tar.exe', ['-czf', archive, '-C', modified, '.']);
  const reopened = path.join(__dirname, 'reopened');
  fs.mkdirSync(reopened, { recursive: true });
  run('reopen modified build archive', 'tar.exe', ['-xzf', archive, '-C', reopened]);
  for (const { file, sha256 } of manifest) assert.equal(sha(path.join(reopened, file)), sha256);
  fs.copyFileSync(archive, path.join(remote, 'frontend-' + tag + '.tgz'));
  v.manifest = manifest;
  v.sourceHashes = [...sources, ...added].map((file) => ({
    file, before: added.includes(file) ? null : sha(path.join(original, file)), after: sha(path.join(root, file)),
  }));
  v.archiveSha256 = sha(archive);
  v.browser = JSON.parse(fs.readFileSync(path.join(__dirname, 'browser-check.json'), 'utf8'));
  v.prepared = true;
  save();
}

if (process.argv[2] === '--resume') {
  const previous = path.resolve(__dirname, '../seller-order-refresh-20261106/modified');
  const base = path.join(__dirname, 'baseline');
  function snapshot(dir, includeNew) {
    const result = {};
    const visit = (p) => {
      for (const entry of fs.readdirSync(p, { withFileTypes: true })) {
        const file = path.join(p, entry.name);
        const rel = path.relative(dir, file).replaceAll('\\', '/');
        if (['node_modules', 'dist', '.git'].includes(entry.name) || file.endsWith('.tsbuildinfo') || (!includeNew && added.includes(rel))) continue;
        if (entry.isDirectory()) visit(file);
        else result[rel] = sha(file);
      }
    };
    for (const part of ['frontend', 'shared']) visit(path.join(dir, part));
    return result;
  }
  assert.deepEqual(snapshot(base, false), snapshot(previous, true), 'prior release sources must equal isolated original sources');
  v.baseline = { reusedBuild: previous, sourceHashesIdentical: true };
  save();
  packageBuild(path.join(previous, 'frontend/dist'));
} else if (process.argv[2] === '--verify-public') {
  assert.equal(v.prepared, true);
  for (const name of ['deploy', 'rollback']) {
    const record = path.join(remote, name + '-' + tag + '.json');
    v[name] = JSON.parse(fs.readFileSync(record, 'utf8'));
    assert.equal(v[name].exitStatus, 0);
  }
  verifyPublic(path.join(__dirname, 'reopened'), v.manifest.map((m) => m.file), 'public-after');
  v.verified = true;
  save();
  console.log('HALL_COMPACT_VERIFIED');
} else {
  prepare();
}
