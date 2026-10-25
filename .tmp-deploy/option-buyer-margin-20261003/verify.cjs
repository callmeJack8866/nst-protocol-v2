const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { spawnSync } = require('child_process');
const base = '.tmp-deploy/option-buyer-margin-20261003';
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const records = [];
function run(command, args, expected = 0) {
  const r = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
  records.push({ command, args, stdout: r.stdout, stderr: r.stderr, exit: r.status });
  fs.writeFileSync(`${base}/commands.json`, JSON.stringify(records, null, 2));
  console.log(`${args.join(' ')}: exit=${r.status}\n${(r.stdout || '').slice(-900)}${r.stderr || ''}`);
  if (r.status !== expected) throw Error('Command failed');
  return r.stdout;
}
const oldStage = '.tmp-deploy/quote-progress-20261003/stage';
const newStage = `${base}/stage`;
function inventory(dir, prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(item => {
    if (['node_modules', 'dist'].includes(item.name)) return [];
    const relative = path.posix.join(prefix, item.name);
    return item.isDirectory() ? inventory(path.join(dir, item.name), relative) : [relative];
  });
}
const originalFiles = inventory(oldStage), stageFiles = inventory(newStage);
if (JSON.stringify(originalFiles) !== JSON.stringify(stageFiles)) throw Error('Stage file inventory changed');
const changed = originalFiles.filter(file => sha(path.join(oldStage, file)) !== sha(path.join(newStage, file)));
if (JSON.stringify(changed) !== JSON.stringify(['frontend/src/pages/MyOrders.tsx'])) throw Error(`Unexpected stage changes: ${changed}`);
if (!process.argv.includes('--package-only')) {
run(process.execPath, ['test/option-buyer-margin.test.cjs', `${base}/original/MyOrders.root.tsx`, '--baseline']);
run(process.execPath, ['test/option-buyer-margin.test.cjs']);
run(process.execPath, ['test/option-buyer-margin.test.cjs', `${base}/stage/frontend/src/pages/MyOrders.tsx`]);
run(process.execPath, ['--experimental-strip-types', '--test', 'frontend/src/utils/marginActions.test.ts']);
const npm = path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
run(process.execPath, [npm, '--prefix', 'frontend', 'run', 'build']);
run(process.execPath, [npm, '--prefix', `${base}/stage/frontend`, 'run', 'build']);
} else records.push(...JSON.parse(fs.readFileSync(`${base}/commands.json`, 'utf8')));
const diff = spawnSync('git', ['diff', '--no-index', '--', `${base}/original/MyOrders.root.tsx`, 'frontend/src/pages/MyOrders.tsx'], { encoding: 'utf8' });
if (diff.status !== 1) throw Error('Expected scoped difference');
const patch = diff.stdout.replace(/^diff --git .*$/m, 'diff --git a/frontend/src/pages/MyOrders.tsx b/frontend/src/pages/MyOrders.tsx')
  .replace(/^--- .*$/m, '--- a/frontend/src/pages/MyOrders.tsx').replace(/^\+\+\+ .*$/m, '+++ b/frontend/src/pages/MyOrders.tsx');
fs.writeFileSync(`${base}/change.patch`, patch);
fs.mkdirSync(`${base}/rehearsal/frontend/src/pages`, { recursive: true });
fs.copyFileSync(`${base}/original/MyOrders.root.tsx`, `${base}/rehearsal/frontend/src/pages/MyOrders.tsx`);
run('git', ['apply', '--check', `--directory=${base}/rehearsal`, `${base}/change.patch`]);
run('git', ['apply', `--directory=${base}/rehearsal`, `${base}/change.patch`]);
const normalize = file => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
if (normalize(`${base}/rehearsal/frontend/src/pages/MyOrders.tsx`) !== normalize('frontend/src/pages/MyOrders.tsx')) throw Error('Patch replay content mismatch');
fs.copyFileSync('frontend/src/pages/MyOrders.tsx', `${base}/rehearsal/frontend/src/pages/MyOrders.tsx`);
run('tar', ['-czf', `${base}/frontend.tgz`, '-C', `${base}/stage/frontend/dist`, '.']);
run('tar', ['-tzf', `${base}/frontend.tgz`]);
run('tar', ['-czf', `${base}/modified.tgz`, 'frontend/src/pages/MyOrders.tsx', 'test/option-buyer-margin.test.cjs']);
run('tar', ['-tzf', `${base}/modified.tgz`]);
const files = ['frontend/src/pages/MyOrders.tsx', 'test/option-buyer-margin.test.cjs', `${base}/original/MyOrders.root.tsx`, `${base}/original/MyOrders.stage.tsx`, `${base}/change.patch`, `${base}/frontend.tgz`, `${base}/modified.tgz`].map(file => ({ file, sha256: sha(file) }));
fs.writeFileSync(`${base}/files.json`, JSON.stringify({ changedStageFiles: changed, files }, null, 2));
console.log('BUILD_PACKAGE_PATCH_VERIFIED');
