const fs = require('fs'), path = require('path'), crypto = require('crypto'), cp = require('child_process');
const root = path.resolve(__dirname, '../..'), base = __dirname;
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const manifest = JSON.parse(fs.readFileSync(path.join(base, 'baseline.json'))).manifest;
const allow = new Set(['utils/sellerOrderTransaction.ts', 'utils/sellerOrderTransaction.test.ts', 'hooks/useContracts.ts']);
function checkDirectory(previous, current, relative = '') {
  for (const name of fs.readdirSync(previous)) {
    const a = path.join(previous, name), b = path.join(current, name), rel = relative + name;
    if (fs.statSync(a).isDirectory()) checkDirectory(a, b, rel + '/');
    else if (hash(a) !== hash(b) && !allow.has(rel)) throw Error('Unrelated stage source changed: ' + rel);
  }
}
checkDirectory(path.join(root, '.tmp-deploy/seller-create-20261004/stage/frontend/src'), path.join(base, 'stage/frontend/src'));
let patch = '';
for (const item of manifest) {
  const original = path.join(base, item.original || 'original/' + item.file);
  if (hash(original) !== item.before) throw Error('Original backup drift');
  const source = path.join(root, item.file), modified = path.join(base, 'modified', item.file);
  fs.mkdirSync(path.dirname(modified), { recursive: true }); fs.copyFileSync(source, modified); item.after = hash(modified);
  const diff = cp.spawnSync('git', ['-c','core.autocrlf=false','diff','--no-index','--no-prefix','--',original,modified], { encoding: 'utf8' });
  if (![0,1].includes(diff.status)) throw Error(diff.stderr);
  patch += diff.stdout.split('\n').map(line => line.startsWith('diff --git ') ? `diff --git a/${item.file} b/${item.file}`
    : line.startsWith('--- ') ? `--- a/${item.file}` : line.startsWith('+++ ') ? `+++ b/${item.file}` : line).join('\n');
}
fs.writeFileSync(path.join(base, 'change.patch'), patch);
for (const [archive, directory] of [['modified.tgz', path.join(base,'modified')], ['frontend.tgz', path.join(base,'stage/frontend/dist')]]) {
  const result = cp.spawnSync('tar', ['-czf',path.join(base,archive),'-C',directory,'.'], { encoding:'utf8' });
  if (result.status !== 0) throw Error(result.stderr);
}
const html = fs.readFileSync(path.join(base,'stage/frontend/dist/index.html'),'utf8');
const entry = html.match(/src="([^"]+\.js)"/)?.[1];
const bytes = fs.readFileSync(path.join(base,'stage/frontend/dist/assets',path.basename(entry)),'utf8');
if (!bytes.includes('正在估算建单 Gas（不扣费）') || !bytes.includes('超过') || bytes.includes('initialPriceRejectionPenaltyRateBp')) throw Error('Release marker mismatch or pending fee rule leaked');
fs.writeFileSync(path.join(base,'files.json'),JSON.stringify({ manifest, entry, packageHash:hash(path.join(base,'frontend.tgz')), rootPackageHash:hash(path.join(base,'modified.tgz')) },null,2));
console.log('ISOLATED_PACKAGE_VERIFIED',entry,'changedSourceFiles=3 pendingFinanceChangesExcluded=true');
