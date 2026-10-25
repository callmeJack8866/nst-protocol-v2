const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const base = '.tmp-deploy/quote-progress-20261003';
const modified = ['shared/quoteSelectionLifecycle.mts', 'frontend/src/pages/MyOrders.tsx', 'frontend/src/components/OrderProgressPanel.tsx', 'frontend/src/utils/orderProgress.ts', 'test/quote-selection-lifecycle.test.mjs', 'test/order-progress.test.mjs'];
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function makePatch() {
  let patch = '';
  for (const file of modified) {
    const original = `${base}/original/${file}`;
    const result = spawnSync('git', ['diff', '--no-index', '--', fs.existsSync(original) ? original : 'NUL', file], { encoding: 'utf8' });
    if (![0, 1].includes(result.status)) throw Error(result.stderr);
    patch += result.stdout.replaceAll(original, file).replace(`diff --git a/NUL b/${file}`, `diff --git a/${file} b/${file}`);
  }
  fs.writeFileSync(`${base}/change.patch`, patch);
}
if (process.argv.includes('--patch-only')) { makePatch(); console.log('TASK_SCOPED_PATCH_OK'); process.exit(0); }
const records = [];
function run(label, executable, args, cwd = process.cwd(), expectedExit = 0) {
  const result = spawnSync(executable, args, { cwd, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
  const output = (result.stdout || '') + (result.stderr || '');
  fs.writeFileSync(`${base}/${label}.log`, output);
  records.push({ command: [executable, ...args].join(' '), cwd, exitStatus: result.status, output });
  fs.writeFileSync(`${base}/commands.json`, JSON.stringify(records, null, 2));
  if (result.status !== expectedExit) throw Error(`${label} exited ${result.status}: ${output.slice(-1800)}`);
  console.log(`${label}: exit=${result.status}`);
  return output;
}
run('baseline', process.execPath, ['--experimental-strip-types', `${base}/check.mjs`, '--baseline']);
run('modified', process.execPath, ['--experimental-strip-types', `${base}/check.mjs`]);
run('regressions', process.execPath, ['--experimental-strip-types', '--test', 'test/quote-selection-lifecycle.test.mjs', 'test/order-progress.test.mjs', 'test/seller-quote-lifecycle.test.mjs', 'test/seller-order-sync.test.mjs', 'test/my-order-tab-routing.test.mjs']);
const npmCli = path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
if (!fs.existsSync(npmCli)) throw Error('Configured npm CLI missing');
run('root-build', process.execPath, [npmCli, '--prefix', 'frontend', 'run', 'build']);
run('release-build', process.execPath, [npmCli, '--prefix', `${base}/stage/frontend`, 'run', 'build']);
run('render-check', process.execPath, [`${base}/render-check.cjs`]);
const files = modified.map(file => ({ path: file, original: fs.existsSync(`${base}/original/${file}`) ? hash(`${base}/original/${file}`) : null, modified: hash(file) }));
fs.writeFileSync(`${base}/files.json`, JSON.stringify(files, null, 2));
makePatch();
const prior = '.tmp-deploy/funding-ledger-20261003/stage';
const expectedChanges = new Set(['frontend/src/pages/MyOrders.tsx', 'frontend/src/components/OrderProgressPanel.tsx', 'frontend/src/utils/orderProgress.ts', 'shared/quoteSelectionLifecycle.mts']);
const changes = [];
function walk(folder, relative = '') {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const name = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) walk(path.join(folder, entry.name), name);
    else if (entry.isFile()) {
      const current = `${base}/stage/${name}`, original = `${prior}/${name}`;
      if (!fs.existsSync(original) || hash(current) !== hash(original)) {
        if (!expectedChanges.has(name)) throw Error(`Unrelated release source changed: ${name}`);
        changes.push(name);
      }
    }
  }
}
walk(`${base}/stage/frontend/src`, 'frontend/src');
walk(`${base}/stage/shared`, 'shared');
fs.writeFileSync(`${base}/release-scope.json`, JSON.stringify({ changedFiles: changes, pendingTimeoutContractChangesIncluded: false, fundingAndWalletSourcesUnchanged: true }, null, 2));
run('package', 'tar', ['-czf', `${base}/modified.tgz`, ...modified]);
run('reopen-package', 'tar', ['-tzf', `${base}/modified.tgz`]);
run('web-package', 'tar', ['-czf', `${base}/frontend.tgz`, '-C', `${base}/stage/frontend/dist`, '.']);
run('reopen-web-package', 'tar', ['-tzf', `${base}/frontend.tgz`]);
console.log(`PACKAGED_OK modifiedSHA256=${hash(`${base}/modified.tgz`)} frontendSHA256=${hash(`${base}/frontend.tgz`)}`);
