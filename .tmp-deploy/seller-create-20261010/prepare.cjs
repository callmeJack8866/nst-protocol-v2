const fs = require('fs'), path = require('path'), crypto = require('crypto');
const base = path.resolve(__dirname), root = path.resolve(base, '../..');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const files = ['frontend/src/utils/sellerOrderTransaction.ts', 'frontend/src/utils/sellerOrderTransaction.test.ts', 'frontend/src/hooks/useContracts.ts'];
async function main() {
  if (fs.existsSync(path.join(base, 'baseline.json'))) throw Error('Baseline already preserved');
  const response = await fetch('http://165.154.40.91/nst/?check=seller-create-20261010', { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw Error(`HTTP ${response.status}`);
  const entry = (await response.text()).match(/src="([^"]+\.js)"/)?.[1];
  if (!entry?.startsWith('/nst/assets/index-')) throw Error('Unexpected site entry');
  const script = await fetch('http://165.154.40.91' + entry, { signal: AbortSignal.timeout(15000) });
  if (!script.ok) throw Error('Entry unavailable');
  const served = Buffer.from(await script.arrayBuffer());
  const prior = JSON.parse(fs.readFileSync(path.join(root, '.tmp-deploy/seller-create-20261004/release.json')));
  if (entry !== prior.entry || hash(served) !== prior.sha256) throw Error('Live website differs from prior verified stage; preserve before continuing');
  const manifest = files.map(file => {
    const original = path.join(base, 'original', file); fs.mkdirSync(path.dirname(original), { recursive: true });
    fs.copyFileSync(path.join(root, file), original);
    return { file, before: hash(fs.readFileSync(original)) };
  });
  const previousStage = path.join(root, '.tmp-deploy/seller-create-20261004/stage');
  fs.cpSync(previousStage, path.join(base, 'stage'), { recursive: true, dereference: false,
    filter: source => !source.includes('node_modules') && !source.includes(path.sep + 'dist') });
  const runtime = path.join(base, 'stage/frontend/node_modules');
  fs.symlinkSync(path.join(root, 'frontend/node_modules'), runtime, 'junction');
  fs.writeFileSync(path.join(base, 'baseline.json'), JSON.stringify({ manifest, website: { entry, sha256: hash(served), status: response.status }, broadcast: false }, null, 2));
  console.log('BASELINE_AND_ISOLATED_STAGE_PRESERVED', entry, hash(served));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
