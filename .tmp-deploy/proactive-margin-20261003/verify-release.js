const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const base = 'http://165.154.40.91/nst/';
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
async function main() {
  const result = {};
  for (const file of ['index.html', 'assets/index-BCnjrEzC.js', 'assets/index-iKrUefze.css']) {
    const response = await fetch(base + (file === 'index.html' ? '' : file), { signal: AbortSignal.timeout(20000), cache: 'no-store' });
    if (!response.ok) throw Error(`${file}: HTTP ${response.status}`);
    const remote = Buffer.from(await response.arrayBuffer());
    const local = fs.readFileSync(path.resolve(__dirname, '../../frontend/dist', file));
    if (sha(remote) !== sha(local)) throw Error(`${file}: served bytes mismatch`);
    result[file] = { status: response.status, sha256: sha(remote), bytes: remote.length };
  }
  const release = JSON.parse(fs.readFileSync(path.join(__dirname, 'chain-release.json'), 'utf8'));
  if (release.after?.status !== 1) throw Error('Upgrade has no successful receipt');
  fs.writeFileSync(path.join(__dirname, 'served-release.json'), JSON.stringify({ url: base, files: result }, null, 2));
  console.log(JSON.stringify({ url: base, files: result, chainUpgradeStatus: release.after.status }, null, 2));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
