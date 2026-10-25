const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { spawnSync } = require('child_process');
const base = '.tmp-deploy/order-history-routing-20261004';
const remote = '.tmp-deploy/funding-ledger-20261003/remote.cjs';
function run(label, args) {
  const r = spawnSync(process.execPath, args, { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
  fs.writeFileSync(`${base}/${label}.json`, JSON.stringify({ command: process.execPath, args, stdout: r.stdout, stderr: r.stderr, exit: r.status }, null, 2));
  if (r.status !== 0) throw Error(`${label}: ${r.status}`);
  return r.stdout;
}
const before = run('remote-before', [remote, 'pm2 list; sha256sum /opt/nst/app/frontend/assets/index-DPld5Xib.js']);
if (!before.includes('2c67906ee6af1fb1e2ce9aacb325ea8e9aaf1a1689051ff4163efa42477002ad')) throw Error('Live baseline changed');
const deployed = run('deploy', ['.tmp-deploy/upload-frontend-from-server-doc.js', `${base}/frontend.tgz`]);
const backup = deployed.match(/BACKUP=(\/opt\/nst\/app\/frontend\.backup-\d{8}-\d{6})/)?.[1];
if (!backup) throw Error('Missing web backup');
fs.writeFileSync(`${base}/release.json`, JSON.stringify({ backup, verified: false }, null, 2));
(async () => {
  const origin = 'http://165.154.40.91';
  const page = await fetch(`${origin}/nst/?verify=order-history-routing-20261004`, { signal: AbortSignal.timeout(15000) });
  if (!page.ok) throw Error(`Page HTTP ${page.status}`);
  const entry = (await page.text()).match(/src="([^"]+\.js)"/)?.[1];
  if (!entry?.startsWith('/nst/assets/index-')) throw Error('Missing entry');
  const script = await fetch(origin + entry, { signal: AbortSignal.timeout(15000) });
  if (!script.ok) throw Error('Entry HTTP failed');
  const bytes = Buffer.from(await script.arrayBuffer());
  const local = fs.readFileSync(path.join(base, 'stage/frontend/dist/assets', path.basename(entry)));
  if (!bytes.equals(local)) throw Error('Served bytes mismatch');
  for (const label of ['tuple(bool buyerSide', '风险保证金率（已计入浮动盈亏）', '重新读取风险', 'RISK_READ_TIMEOUT', '期权买方无需缴纳保证金', '本次动态喂价服务费', '确认费用并发起动态喂价', '查询交易结果（不重复提交）', '实际服务费', '付款方：']) if (!bytes.toString('utf8').includes(label)) throw Error(`Missing ${label}`);
  const after = run('remote-after', [remote, 'pm2 list']);
  for (const pid of ['612257', '920', '388644']) if (!before.includes(pid) || !after.includes(pid)) throw Error(`Service changed ${pid}`);
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  fs.writeFileSync(`${base}/release.json`, JSON.stringify({ backup, verified: true, entry, sha256, pageStatus: page.status, entryStatus: script.status, backendAndKeeperPidsUnchanged: true }, null, 2));
  console.log(`HISTORY_ROUTING_WEB_VERIFIED ${entry} SHA256=${sha256} BACKUP=${backup} HTTP=200 services unchanged`);
})().catch(e => { console.error(e.message); process.exitCode = 1; });
