const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { spawnSync } = require('child_process');
const base = '.tmp-deploy/option-buyer-margin-20261003';
const remote = '.tmp-deploy/funding-ledger-20261003/remote.cjs';
function run(label, args) {
  const r = spawnSync(process.execPath, args, { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
  fs.writeFileSync(`${base}/${label}.json`, JSON.stringify({ command: process.execPath, args, stdout: r.stdout, stderr: r.stderr, exit: r.status }, null, 2));
  if (r.status !== 0) throw Error(`${label}: ${r.status}`);
  return r.stdout;
}
const baselineEntry = 'index-cV9oglJP.js';
const baselineHash = '4cbb907026016895ddd1e946b64accb7de4016f046b787c985ad2fd69aa9e792';
const before = run('remote-before', [remote, `pm2 list; sha256sum /opt/nst/app/frontend/assets/${baselineEntry}`]);
if (!before.includes(baselineHash)) throw Error('Live baseline changed');
const deployed = run('deploy', ['.tmp-deploy/upload-frontend-from-server-doc.js', `${base}/frontend.tgz`]);
const backup = deployed.match(/BACKUP=(\/opt\/nst\/app\/frontend\.backup-\d{8}-\d{6})/)?.[1];
if (!backup) throw Error('Missing web backup');
fs.writeFileSync(`${base}/release.json`, JSON.stringify({ backup, verified: false }, null, 2));
(async () => {
  const origin = 'http://165.154.40.91';
  const page = await fetch(`${origin}/nst/?verify=option-buyer-margin-20261003`, { signal: AbortSignal.timeout(15000) });
  if (!page.ok) throw Error(`HTTP ${page.status}`);
  const html = await page.text();
  const entry = html.match(/src="([^"]+\.js)"/)?.[1];
  if (!entry?.startsWith('/nst/assets/index-')) throw Error('Missing entry');
  const script = await fetch(origin + entry, { signal: AbortSignal.timeout(15000) });
  if (!script.ok) throw Error('Entry fetch failed');
  const bytes = Buffer.from(await script.arrayBuffer());
  const local = fs.readFileSync(path.join(base, 'stage/frontend/dist/assets', path.basename(entry)));
  if (!bytes.equals(local)) throw Error('Served bytes mismatch');
  if (!bytes.toString('utf8').includes('期权买方无需缴纳保证金')) throw Error('Notice missing');
  const after = run('remote-after', [remote, 'pm2 list']);
  for (const pid of ['612257', '920', '388644']) if (!before.includes(pid) || !after.includes(pid)) throw Error(`Service changed ${pid}`);
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  fs.writeFileSync(`${base}/release.json`, JSON.stringify({ backup, verified: true, entry, sha256, pageStatus: page.status, entryStatus: script.status, backendAndKeeperPidsUnchanged: true }, null, 2));
  console.log(`LIVE_WEB_VERIFIED ${entry} SHA256=${sha256} HTTP=200 BACKUP=${backup}`);
})().catch(e => { console.error(e.message); process.exitCode = 1; });
