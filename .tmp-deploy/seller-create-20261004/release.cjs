const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { spawnSync } = require('child_process');
const base = '.tmp-deploy/seller-create-20261004';
const remote = '.tmp-deploy/funding-ledger-20261003/remote.cjs';
function run(label, args) {
  const r = spawnSync(process.execPath, args, { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
  fs.writeFileSync(`${base}/${label}.json`, JSON.stringify({ command: process.execPath, args, stdout: r.stdout, stderr: r.stderr, exit: r.status }, null, 2));
  if (r.status !== 0) throw Error(`${label}: ${r.status}`);
  return r.stdout;
}
const before = run('remote-before', [remote, 'pm2 list; sha256sum /opt/nst/app/frontend/assets/index-dNEBYfWY.js']);
if (!before.includes('95dfbb4515ac9bf0a1c56c8227a4fddb2651cb694a76cc087c41c30c4ddea12e')) throw Error('Live baseline changed');
const deployed = run('deploy', ['.tmp-deploy/upload-frontend-from-server-doc.js', `${base}/frontend.tgz`]);
const backup = deployed.match(/BACKUP=(\/opt\/nst\/app\/frontend\.backup-\d{8}-\d{6})/)?.[1];
if (!backup) throw Error('Missing web backup');
fs.writeFileSync(`${base}/release.json`, JSON.stringify({ backup, verified: false }, null, 2));
(async () => {
  const origin = 'http://165.154.40.91';
  const page = await fetch(`${origin}/nst/?verify=seller-create-20261004`, { signal: AbortSignal.timeout(15000) });
  if (!page.ok) throw Error(`Page HTTP ${page.status}`);
  const entry = (await page.text()).match(/src="([^"]+\.js)"/)?.[1];
  if (!entry?.startsWith('/nst/assets/index-')) throw Error('Missing entry');
  const script = await fetch(origin + entry, { signal: AbortSignal.timeout(15000) });
  if (!script.ok) throw Error('Entry HTTP failed');
  const bytes = Buffer.from(await script.arrayBuffer());
  const local = fs.readFileSync(path.join(base, 'stage/frontend/dist/assets', path.basename(entry)));
  if (!bytes.equals(local)) throw Error('Served bytes mismatch');
  const assets = [];
  for (const name of fs.readdirSync(`${base}/stage/frontend/dist/assets`)) {
    const response = await fetch(`${origin}/nst/assets/${name}`, { signal: AbortSignal.timeout(15000) });
    const served = Buffer.from(await response.arrayBuffer());
    if (!response.ok || !served.equals(fs.readFileSync(`${base}/stage/frontend/dist/assets/${name}`))) throw Error(`Asset mismatch ${name}`);
    assets.push({ name, status: response.status, sha256: crypto.createHash('sha256').update(served).digest('hex') });
  }
  for (const label of ['tuple(bool buyerSide', '风险保证金率（已计入浮动盈亏）', '重新读取风险', 'RISK_READ_TIMEOUT', '期权买方无需缴纳保证金', '本次动态喂价服务费', '确认费用并发起动态喂价', '查询交易结果（不重复提交）', '实际服务费', '付款方：', '已接受 · 已锁定', '已拒绝 · 已失效', '卖方报价（', '成交信息', '收起报价模块', '展开报价模块', '收起成交信息', '当前钱包不是订单买方', '切换至订单买方钱包', '未签名、授权中及待上链不占名额。', '报价读取失败，请查看详情并重试。', '正在校验建单参数和 Gas 上限', '等待钱包确认发布报价', '本次 Gas 已耗尽', '尚未确认建单结果']) if (!bytes.toString('utf8').includes(label)) throw Error(`Missing ${label}`);
  const after = run('remote-after', [remote, 'pm2 list']);
  for (const pid of ['612257', '920', '388644']) if (!before.includes(pid) || !after.includes(pid)) throw Error(`Service changed ${pid}`);
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  fs.writeFileSync(`${base}/release.json`, JSON.stringify({ backup, verified: true, entry, sha256, assets, pageStatus: page.status, entryStatus: script.status, backendAndKeeperPidsUnchanged: true }, null, 2));
  console.log(`SELLER_CREATE_WEB_VERIFIED ${entry} SHA256=${sha256} BACKUP=${backup} HTTP=200 services unchanged`);
})().catch(e => { console.error(e.message); process.exitCode = 1; });
