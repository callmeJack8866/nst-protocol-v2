const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { spawnSync } = require('child_process');
const base = '.tmp-deploy/dynamic-risk-20261003';
const records = [];
function run(command, args, env = {}) {
  const r = spawnSync(command, args, { env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
  records.push({ command, args, env, stdout: r.stdout, stderr: r.stderr, exit: r.status });
  fs.writeFileSync(`${base}/commands.json`, JSON.stringify(records, null, 2));
  console.log(`${args.join(' ')}: exit=${r.status}\n${(r.stdout || '').slice(-1100)}${(r.stderr || '').slice(-900)}`);
  if (r.status !== 0) throw Error('Verification command failed');
  return r;
}
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
if (!process.argv.includes('--package-only')) {
run(process.execPath, [`${base}/baseline.cjs`]);
run(process.execPath, ['--test', 'test/dynamic-risk-ui.test.cjs']);
run(process.execPath, ['--test', 'test/dynamic-risk-ui.test.cjs'], { RISK_PAGE_PATH: `${base}/stage/frontend/src/pages/MyOrders.tsx` });
run(process.execPath, ['test/option-buyer-margin.test.cjs']);
run(process.execPath, ['--experimental-strip-types', '--test', 'frontend/src/utils/marginActions.test.ts', 'frontend/src/utils/holdingPnl.test.ts', 'test/margin-risk-calculation.test.mjs', 'test/seller-order-sync.test.mjs', 'test/quote-selection-lifecycle.test.mjs', 'test/order-progress.test.mjs']);
run(process.execPath, ['node_modules/hardhat/internal/cli/cli.js', 'test', '--no-compile', 'test/MarginRiskChain.test.ts']);
const npm = path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
run(process.execPath, [npm, '--prefix', 'frontend', 'run', 'build']);
run(process.execPath, [npm, '--prefix', `${base}/stage/frontend`, 'run', 'build']);
run(process.execPath, ['--test', 'test/dynamic-risk-ui.test.cjs'], { RISK_PAGE_PATH: `${base}/stage/frontend/src/pages/MyOrders.tsx`, RISK_PREVIEW_DIR: base });
} else records.push(...JSON.parse(fs.readFileSync(`${base}/commands.json`, 'utf8')));
function inventory(dir, prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(item => {
    if (['node_modules', 'dist'].includes(item.name)) return [];
    const name = path.posix.join(prefix, item.name);
    return item.isDirectory() ? inventory(path.join(dir, item.name), name) : [name];
  });
}
const oldStage = '.tmp-deploy/option-buyer-margin-20261003/stage';
const modifiedStage = inventory(`${base}/stage`).filter(file => !fs.existsSync(path.join(oldStage, file)) || sha(path.join(oldStage, file)) !== sha(path.join(base, 'stage', file)));
if (JSON.stringify(modifiedStage.sort()) !== JSON.stringify(['frontend/src/contracts/abis.ts', 'frontend/src/pages/MyOrders.tsx', 'frontend/src/utils/holdingRiskSnapshot.ts'])) throw Error(`Unexpected web scope: ${modifiedStage}`);
const changed = [
  ['frontend/src/pages/MyOrders.tsx', 'MyOrders.root.tsx'],
  ['frontend/src/contracts/abis.ts', 'abis.root.ts'],
  ['test/MarginRiskChain.test.ts', 'MarginRiskChain.test.ts'],
  ['test/option-buyer-margin.test.cjs', 'option-buyer-margin.test.cjs'],
];
const additions = ['frontend/src/utils/holdingRiskSnapshot.ts', 'test/dynamic-risk-ui.test.cjs'];
let patch = '';
for (const [file, backup] of changed) {
  const r = spawnSync('git', ['diff', '--no-index', '--', `${base}/original/${backup}`, file], { encoding: 'utf8' });
  if (r.status !== 1) throw Error(`Expected scoped patch ${file}`);
  patch += r.stdout.replace(/^diff --git .*$/m, `diff --git a/${file} b/${file}`).replace(/^--- .*$/m, `--- a/${file}`).replace(/^\+\+\+ .*$/m, `+++ b/${file}`);
  fs.mkdirSync(path.dirname(`${base}/patch-rehearsal/${file}`), { recursive: true });
  fs.copyFileSync(`${base}/original/${backup}`, `${base}/patch-rehearsal/${file}`);
}
for (const file of additions) {
  const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const lines = text.replace(/\n$/, '').split('\n');
  patch += `diff --git a/${file} b/${file}\nnew file mode 100644\n--- /dev/null\n+++ b/${file}\n@@ -0,0 +1,${lines.length} @@\n${lines.map(line => '+' + line).join('\n')}\n`;
}
fs.writeFileSync(`${base}/change.patch`, patch);
run('git', ['apply', '--check', `--directory=${base}/patch-rehearsal`, `${base}/change.patch`]);
run('git', ['apply', `--directory=${base}/patch-rehearsal`, `${base}/change.patch`]);
for (const file of [...changed.map(([file]) => file), ...additions]) {
  const normalize = file => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  if (normalize(file) !== normalize(`${base}/patch-rehearsal/${file}`)) throw Error(`Patch replay mismatch ${file}`);
  fs.copyFileSync(file, `${base}/patch-rehearsal/${file}`);
}
run('tar', ['-czf', `${base}/frontend.tgz`, '-C', `${base}/stage/frontend/dist`, '.']);
run('tar', ['-tzf', `${base}/frontend.tgz`]);
run('tar', ['-czf', `${base}/modified.tgz`, ...changed.map(([file]) => file), ...additions]);
run('tar', ['-tzf', `${base}/modified.tgz`]);
const manifest = { changedStageFiles: modifiedStage, changed: changed.map(([file, backup]) => ({ file, backup, originalHash: sha(`${base}/original/${backup}`), modifiedHash: sha(file) })), additions: additions.map(file => ({ file, modifiedHash: sha(file) })), packageHash: sha(`${base}/frontend.tgz`) };
fs.writeFileSync(`${base}/files.json`, JSON.stringify(manifest, null, 2));
console.log('DYNAMIC_RISK_PACKAGE_VERIFIED: scoped web changes only; unrelated timeout contract/keeper work excluded');
