const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const base = '.tmp-deploy/option-buyer-margin-20261003';
const checks = [
  [process.execPath, ['test/option-buyer-margin.test.cjs', `${base}/original/MyOrders.root.tsx`, '--baseline']],
  [process.execPath, ['test/option-buyer-margin.test.cjs']],
  [process.execPath, ['test/option-buyer-margin.test.cjs', `${base}/stage/frontend/src/pages/MyOrders.tsx`]],
  ['powershell', ['-NoProfile', '-File', `${base}/rollback.ps1`]],
  ['powershell', ['-NoProfile', '-File', `${base}/rollback-web.ps1`]],
];
const records = checks.map(([command, args]) => {
  const r = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
  if (r.status !== 0) throw Error(`${command} ${args.join(' ')}: ${r.stderr}`);
  return { command, args, exit: r.status, stdout: r.stdout, stderr: r.stderr };
});
fs.writeFileSync(`${base}/final-commands.json`, JSON.stringify(records, null, 2));
const release = JSON.parse(fs.readFileSync(`${base}/release.json`, 'utf8'));
if (!release.verified || !fs.existsSync(`${base}/margin-preview.png`)) throw Error('Missing final proof');
const priorRecords = JSON.parse(fs.readFileSync(`${base}/commands.json`, 'utf8'));
const allRecords = [...priorRecords, ...records];
const literal = allRecords.map(r => `### ${r.command} ${r.args.join(' ')}\nExit status: ${r.exit}\n\nstdout:\n\`\`\`text\n${r.stdout || ''}\n\`\`\`\nstderr:\n\`\`\`text\n${r.stderr || ''}\n\`\`\``).join('\n\n');
fs.writeFileSync(`${base}/verification.md`, `# 期权买方保证金展示修复\n\n- 改动分支：hasMarginAccount(contractStructure, side) 为 false 时，显示“期权买方无需缴纳保证金”，不展示金额、比例、风险刻度、阈值或追保倒计时。\n- 原始行为：期权买方显示 0 保证金及追保栏，双侧计时块为 2。\n- 修改行为：期权买方显示无需缴纳说明，仅保留卖方计时块 1；买卖两种视角均适用。结构 1、2 仍显示双侧保证金和计时块 2。\n- 总览与保证金详情：4 个列调用及 2 个计时调用均传入已成交订单结构；既有期权买方追加/提取入口隐藏规则保持。\n- 不改合约、keeper、账户、费用或阈值；不提交资金交易。尚未发布的初始喂价超时修改继续保留在工作区，本次隔离发布仅改变 MyOrders.tsx。\n- 6 组实际 JSX 渲染用例通过，卖方追保倒计时保留；保证金操作规则 4 项通过；根工作区及隔离发布目录构建均 exit 0。构建仍有既有体积/Browserslist 提示。\n- 补丁回放最初出现 Windows CRLF 字节差异：文本归一化后内容完全一致；保留原始备份字节供精确回滚。git apply --check 和沙盒回滚已通过。\n- 网页 HTTP ${release.pageStatus}，脚本 HTTP ${release.entryStatus}；线上脚本 ${release.entry}，SHA256 ${release.sha256}，与隔离构建逐字节一致。\n- 发布备份 ${release.backup}；后端及两项 keeper PID 不变。\n- 组件截图 margin-preview.png 用测试数据验证展示，不代表当前真实订单资金记录；未执行钱包交易 E2E。\n\n## 可回滚操作\n\n本地仅撤销本次 MyOrders 改动（恢复原先脏文件）和新测试文件：\n\`powershell -NoProfile -File ${path.resolve(base, 'rollback.ps1')} -Apply\`\n\n网页回滚（已执行默认 --verify 检查；未撤销当前发布）：\n\`powershell -NoProfile -File ${path.resolve(base, 'rollback-web.ps1')} -Apply\`\n\n## 精确命令、输入、输出和退出码\n\n${literal}\n`);
const reopened = fs.readFileSync(`${base}/verification.md`, 'utf8');
if (!reopened.includes(release.sha256) || !reopened.includes('BASELINE_RENDER_RECORDED') || !reopened.includes('MARGIN_UI_OK')) throw Error('Evidence reopen failed');
console.log('FINAL_EVIDENCE_REOPENED: baseline, modified, builds, patch replay, local rollback rehearsal, remote preflight, live bytes verified');
