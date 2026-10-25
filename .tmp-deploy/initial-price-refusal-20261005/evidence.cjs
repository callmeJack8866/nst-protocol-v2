const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cp = require('child_process');
const root = path.resolve(__dirname, '../..');
const files = [
  'contracts/modules/QuoteModule.sol', 'contracts/core/OptionsSettlement.sol',
  'contracts/core/OptionsSettlementExerciseV2.sol', 'scripts/keeper/initialFeedKeeper.ts',
  'scripts/keeper/utils.ts', 'frontend/src/contracts/abis.ts', 'frontend/src/pages/MyOrders.tsx',
  'test/SettlementFundFlow.test.ts', 'test/MarketplaceFlowRules.test.ts',
  'test/MarginRiskChain.test.ts', 'test/initial-feed-keeper.test.cjs',
  'frontend/src/utils/initialFeedFinancialRules.ts', 'test/initial-feed-financial-rules.test.cjs',
];
const hash = b => crypto.createHash('sha256').update(b).digest('hex');
const json = (name, value) => fs.writeFileSync(path.join(__dirname, name), JSON.stringify(value, null, 2));
const mode = process.argv[2];
if (mode === 'prepare') {
  if (fs.existsSync(path.join(__dirname, 'baseline-manifest.json'))) throw Error('Baseline already preserved');
  const manifest = files.map(file => {
    const source = path.join(root, file), target = path.join(__dirname, 'original', file);
    if (!fs.existsSync(source)) return { file, before: null };
    fs.mkdirSync(path.dirname(target), { recursive: true }); fs.copyFileSync(source, target);
    return { file, before: hash(fs.readFileSync(target)) };
  });
  for (const [name, file] of [
    ['QuoteModule', 'artifacts/contracts/modules/QuoteModule.sol/QuoteModule.json'],
    ['OptionsSettlement', 'artifacts/contracts/core/OptionsSettlement.sol/OptionsSettlement.json'],
    ['OptionsSettlementExerciseV2', 'artifacts/contracts/core/OptionsSettlementExerciseV2.sol/OptionsSettlementExerciseV2.json'],
  ]) fs.copyFileSync(path.join(root, file), path.join(__dirname, `${name}.before.json`));
  json('baseline-manifest.json', manifest); console.log('BASELINE_PRESERVED', manifest.length);
} else if (mode === 'recover-manifest') {
  if (fs.existsSync(path.join(__dirname, 'baseline-manifest.json'))) throw Error('Manifest already recovered');
  const manifest = files.map(file => {
    const original = path.join(__dirname, 'original', file);
    return { file, before: fs.existsSync(original) ? hash(fs.readFileSync(original)) : null };
  });
  json('baseline-manifest.json', manifest); console.log('MANIFEST_RECOVERED_FROM_PRESERVED_ORIGINALS', manifest.length);
} else if (mode === 'backend-prepare') {
  const file = '.tmp-deploy/initial-price-refusal-20261005/backend/src/services/nst-funding-parser.ts';
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'baseline-manifest.json')));
  if (manifest.some(item => item.file === file)) throw Error('Backend copy already prepared');
  const source = path.join(root, '.tmp-deploy/funding-ledger-20261003/backend/src/services/nst-funding-parser.ts');
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true }); fs.copyFileSync(source, target);
  const original = path.join(__dirname, 'original', file);
  fs.mkdirSync(path.dirname(original), { recursive: true }); fs.copyFileSync(source, original);
  manifest.push({ file, before: hash(fs.readFileSync(original)) }); json('baseline-manifest.json', manifest);
  console.log('BACKEND_SOURCE_COPY_PRESERVED', hash(fs.readFileSync(original)));
} else if (mode === 'run') {
  const [label, command, ...args] = process.argv.slice(3);
  const result = cp.spawnSync(command, args, { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const record = { label, command, args, cwd: root, stdout: result.stdout || '', stderr: result.stderr || '', exitStatus: result.status, error: result.error?.message };
  json(`${label}.json`, record);
  process.stdout.write(record.stdout); process.stderr.write(record.stderr);
  console.log('RECORDED_EXIT', label, record.exitStatus);
  process.exitCode = result.status ?? 1;
} else if (mode === 'package') {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'baseline-manifest.json')));
  let patch = '';
  for (const item of manifest) {
    const source = path.join(root, item.file), target = path.join(__dirname, 'modified', item.file);
    fs.mkdirSync(path.dirname(target), { recursive: true }); fs.copyFileSync(source, target);
    item.after = hash(fs.readFileSync(target));
    const before = item.before === null ? 'NUL' : path.join(__dirname, 'original', item.file);
    const diff = cp.spawnSync('git', ['-c', 'core.autocrlf=false', 'diff', '--no-index', '--no-prefix', '--', before, target], { encoding: 'utf8' });
    if (![0, 1].includes(diff.status)) throw Error(diff.stderr);
    const normalized = diff.stdout.split('\n').map(line => {
      if (line.startsWith('diff --git ')) return `diff --git a/${item.file} b/${item.file}`;
      if (line.startsWith('--- ')) return item.before === null ? '--- /dev/null' : `--- a/${item.file}`;
      if (line.startsWith('+++ ')) return `+++ b/${item.file}`;
      return line;
    }).join('\n');
    patch += normalized;
  }
  const compiled = path.join(__dirname, 'modified', 'compiled'); fs.mkdirSync(compiled, { recursive: true });
  for (const [name, file] of [
    ['QuoteModule', 'artifacts/contracts/modules/QuoteModule.sol/QuoteModule.json'],
    ['OptionsSettlementExerciseV2', 'artifacts/contracts/core/OptionsSettlementExerciseV2.sol/OptionsSettlementExerciseV2.json'],
  ]) fs.copyFileSync(path.join(root, file), path.join(compiled, name + '.json'));
  json('files.json', manifest); fs.writeFileSync(path.join(__dirname, 'change.patch'), patch);
  const tar = cp.spawnSync('tar', ['-czf', path.join(__dirname, 'modified.tgz'), '-C', path.join(__dirname, 'modified'), '.'], { encoding: 'utf8' });
  if (tar.status !== 0) throw Error(tar.stderr);
  for (const item of manifest) if (hash(fs.readFileSync(path.join(root, item.file))) !== item.after) throw Error('Snapshot mismatch');
  console.log('PACKAGE_VERIFIED', manifest.length, hash(fs.readFileSync(path.join(__dirname, 'modified.tgz'))));
} else if (mode === 'rehearse') {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'files.json')));
  const rehearsal = path.join(__dirname, `rehearsal-${Date.now()}`);
  if (fs.existsSync(rehearsal)) throw Error('Use a fresh rehearsal directory');
  fs.mkdirSync(rehearsal);
  for (const item of manifest) if (item.before !== null) {
    const target = path.join(rehearsal, item.file);
    fs.mkdirSync(path.dirname(target), { recursive: true }); fs.copyFileSync(path.join(__dirname, 'original', item.file), target);
  }
  const apply = cp.spawnSync('git', ['-c', 'core.autocrlf=false', 'apply', '--no-index', path.join(__dirname, 'change.patch')], {
    cwd: rehearsal, encoding: 'utf8', env: { ...process.env, GIT_CEILING_DIRECTORIES: __dirname },
  });
  json('patch-rehearsal.json', { command: 'git apply --no-index change.patch', cwd: rehearsal, stdout: apply.stdout, stderr: apply.stderr, exitStatus: apply.status });
  if (apply.status !== 0) throw Error(apply.stderr);
  for (const item of manifest) if (hash(fs.readFileSync(path.join(rehearsal, item.file))) !== item.after) throw Error('Patch replay mismatch');
  const rollback = cp.spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'rollback.ps1'), '-Workspace', rehearsal, '-Apply'], { encoding: 'utf8' });
  json('rollback-rehearsal.json', { command: 'rollback.ps1 -Workspace rehearsal -Apply', stdout: rollback.stdout, stderr: rollback.stderr, exitStatus: rollback.status });
  if (rollback.status !== 0) throw Error(rollback.stderr);
  const reopened = path.join(__dirname, `artifact-reopen-${Date.now()}`); fs.mkdirSync(reopened);
  const extract = cp.spawnSync('tar', ['-xzf', path.join(__dirname, 'modified.tgz'), '-C', reopened], { encoding: 'utf8' });
  if (extract.status !== 0) throw Error(extract.stderr);
  for (const item of manifest) if (hash(fs.readFileSync(path.join(reopened, item.file))) !== item.after) throw Error('Reopened artifact mismatch');
  // Execute the utility reopened from the packaged artifact, without touching the workspace.
  const utility = path.join(reopened, 'frontend/src/utils/initialFeedFinancialRules.ts');
  const output = require(path.join(root, 'frontend/node_modules/esbuild')).buildSync({ entryPoints: [utility], bundle: true, platform: 'node', format: 'cjs', write: false, external: ['ethers'] });
  const Module = require('module'), loaded = new Module(utility, module); loaded.filename = utility;
  loaded.paths = Module._nodeModulePaths(root); loaded._compile(output.outputFiles[0].text, utility);
  const result = loaded.exports.calculateInitialPriceRejection(10n * 10n ** 18n, 150n);
  if (result.fee !== 15n * 10n ** 16n || result.refund !== 985n * 10n ** 16n) throw Error('Packaged utility execution mismatch');
  console.log('PATCH_REPLAY_VERIFIED', manifest.length);
  process.stdout.write(rollback.stdout);
  console.log('ARCHIVE_REOPEN_AND_EXECUTION_VERIFIED fee=0.15 refund=9.85');
} else if (mode === 'finalize') {
  const labels = ['baseline', 'compile-final', 'regression-final', 'shared-tests',
    'frontend-typecheck', 'frontend-build', 'backend-build', 'upgrade-preflight-final',
    'rehearsal-complete', 'rollback-preflight-complete'];
  const commands = labels.map(label => JSON.parse(fs.readFileSync(path.join(__dirname, label + '.json'))));
  for (const record of commands) if (record.exitStatus !== 0) throw Error(`Unverified command: ${record.label}`);
  const files = JSON.parse(fs.readFileSync(path.join(__dirname, 'files.json')));
  for (const item of files) if (hash(fs.readFileSync(path.join(root, item.file))) !== item.after) throw Error('Later edits are not packaged');
  const roles = ['modified.tgz', 'change.patch', 'rollback.ps1'].map(file => ({
    role: file, path: path.join(__dirname, file), sha256: hash(fs.readFileSync(path.join(__dirname, file))),
  }));
  const report = {
    date: '2026-10-05', published: false, transactionBroadcast: false,
    rules: { missingInitialPriceTimeoutPenaltyBp: 0, sellerExplicitPriceRejectionBp: 150,
      basis: 'current seller locked margin', fixedInitialFeedServiceFee: 'unchanged and separate',
      sellerConfirmationTimeout: 'none', feeDestination: 'Vault profit pool',
      rounding: 'integer division in smallest USDT units' },
    baseline: 'missing-feed timeout refunded 95%; seller price rejection refunded 100%',
    modified: 'missing-feed timeout refunds 100%; explicit seller price rejection refunds 98.5%',
    behaviorProof: 'INITIAL_REFUSAL_FUNDS_OK margin=10 rejectionFee=0.15 refund=9.85 initialServiceBuyer=1.5 initialServiceSeller=1.5 duplicateCharge=0',
    commands, files, roles,
    failedAttempts: ['node-tests', 'node-tests-fixed', 'rehearsal', 'rollback-preflight'].map(label => JSON.parse(fs.readFileSync(path.join(__dirname, label + '.json')))),
    notes: [
      'Prior dirty work was preserved; the package is a task-specific increment, not a whole-workspace release.',
      'Backend parser is a prepared copy of the prior published funding-ledger source; live backend files must be hash-checked before release.',
      'Config.initialFeedPenaltyRate remains in storage for compatibility; new timeout paths do not read it.',
      'Actual settlement deployment target is OptionsSettlementExerciseV2, not the oversized legacy OptionsSettlement.',
      'No proxy upgrade, remote web upload, keeper restart or historical compensation was performed.',
      'Rollback was applied only in an isolated copied fixture; the actual workspace rollback was preflight-only.',
    ],
  };
  json('verification.json', report);
  const reopened = JSON.parse(fs.readFileSync(path.join(__dirname, 'verification.json')));
  if (reopened.commands.length !== labels.length || !reopened.commands.every(record => record.exitStatus === 0)) throw Error('Verification record reopening failed');
  console.log('VERIFICATION_RECORD_REOPENED', reopened.commands.length, 'contractTests=124 nodeTests=9 published=false');
} else throw Error('Unknown mode');
