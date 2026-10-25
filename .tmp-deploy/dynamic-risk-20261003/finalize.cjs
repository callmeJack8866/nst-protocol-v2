const fs = require('fs'), path = require('path');
const { spawnSync } = require('child_process');
const base = '.tmp-deploy/dynamic-risk-20261003';
const checks = [
  [process.execPath, [`${base}/live-minimum.cjs`]],
  ['powershell', ['-NoProfile', '-File', `${base}/rollback.ps1`]],
  ['powershell', ['-NoProfile', '-File', `${base}/rollback-web.ps1`]],
];
const final = checks.map(([command, args]) => {
  const r = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
  if (r.status !== 0) throw Error(`${command} ${args.join(' ')}: exit=${r.status} ${r.stdout} ${r.stderr}`);
  return { command, args, stdout: r.stdout, stderr: r.stderr, exit: r.status };
});
fs.writeFileSync(`${base}/final-commands.json`, JSON.stringify(final, null, 2));
const release = JSON.parse(fs.readFileSync(`${base}/release.json`, 'utf8'));
const live = JSON.parse(fs.readFileSync(`${base}/live-read.json`, 'utf8'));
const minimum = JSON.parse(fs.readFileSync(`${base}/live-minimum.json`, 'utf8'));
const commands = JSON.parse(fs.readFileSync(`${base}/commands.json`, 'utf8'));
const manifest = JSON.parse(fs.readFileSync(`${base}/files.json`, 'utf8'));
const ops = ['remote-before','deploy','remote-after'].map(name => JSON.parse(fs.readFileSync(`${base}/${name}.json`, 'utf8')));
if (!release.verified || !fs.existsSync(`${base}/seller-risk.png`) || !minimum.marginUnchanged || !minimum.deadlineUnchanged) throw Error('Incomplete verification');
const literal = [...commands, ...ops, ...final].map(r => `### ${r.command} ${r.args.join(' ')}\nEnvironment inputs: ${JSON.stringify(r.env || {})}\nExit status: ${r.exit}\n\nstdout:\n\`\`\`text\n${r.stdout || ''}\n\`\`\`\nstderr:\n\`\`\`text\n${r.stderr || ''}\n\`\`\``).join('\n\n');
fs.writeFileSync(`${base}/verification.md`, `# 动态喂价风险读取、展示及补款入口修复\n\n## 已确认原因与改动\n\n- 旧前端 getMarginRiskSnapshot ABI 把 Solidity 单个动态结构体返回值写成平铺返回参数。保存的 #216 链上真实响应，旧 ABI 解码 BAD_DATA，新 tuple ABI 与合约 ABI 完全一致且成功解码。尚不据此声称每次旧页面异常的完整时序都已复原。\n- 字段完整、类型及买卖方身份均校验。字段缺失或异常不默认为 0/正常。\n- 订单、买方和卖方风险读数在同一区块读取；最新喂价、保证金、状态或倒计时变更时旧读数失效。风险读取版本防止晚回包覆盖新读数。\n- 使用直接 eth_blockNumber 获取区块，避免 getBlockNumber 缓存使喂价成功后的读数退回旧区块；保证金到账后读取区块不早于 receipt。\n- 读取失败或超过 15 秒时显示“风险状态待核实”及“重新读取风险”；隐藏未经核验的比率和正常/已补款提示，提取及补款等待有效风险数据。\n- “已锁定保证金”与“风险保证金率（已计入浮动盈亏）”分开，风险值取 Reader，不以现金 10/本金 100 伪装成风险 10%。\n- pending feed confirmation 改成“达到追保线，待动态喂价确认”，不凭状态声称曾追加资金。\n- 展示应补差额和单次最低追加，沿用无剩余差额例外规则；期权买方无需保证金和无追加入口保持不变。卖方处于正常/追保/待喂价确认阶段时按原规则可追加；强平线、追保超时或订单锁定不放开。\n\n## 验证边界与结果\n\n- 10 项前端测试，包含真实 payload 解码、字段异常、状态码/身份错误、过期快照、读失败/超时/重试、买卖双方真实 JSX、按钮可用性、应补与最低额区分及当前强平状态。根源与隔离发布源码分别通过。\n- 26 项本地合约测试及 54 项既有前端/同步/资金回归通过，另保留期权买方 6 组视角/结构渲染检查。\n- 本地合约 #216 场景：100 USDT 名义本金，初始价格 6.80，喂至 7.21。锁定 10，风险比率 397 bp =3.97%，累计追加 0，风险状态追保。应补差额 1.029411764705882352 USDT；单次最低 3 USDT；只补差额被 AdditionalMarginBelowMinimum 拦截。\n- 追加 3 后卖方余额减 3、Vault 实际 USDT 加 3、订单保证金变 13，倒计时未重置。新风险比率 697 bp =6.97%，仍待 Feed 确认；再喂 7.21 后风险正常并清除追保倒计时。未广播真实钱包补款。\n- 线上只读验证部署结算代理最低追加额 ${minimum.minimumUsdt} USDT；低 1 wei 的 addMargin eth_call 返回 ${minimum.errorName}，保证金和倒计时未变，不广播交易。\n- 当前 #216 实际读数不是历史 7.21 场景：区块 ${live.blockNumber}、时间戳 ${live.timestamp}，最新价格 8.00，锁定 10，卖方风险比率 0，风险状态 4（触及强平线）；页面应如实限制追加。历史追保阶段与当前阶段分开说明。\n- 双方浏览器组件截图 seller-risk.png / buyer-risk.png 为 7.21 阶段测试数据，实际页面组件渲染与 CSS，不代表最新链上状态，也不是用户钱包签名 E2E。无网页运行时账户完整回放或钱包实际补款验收的声明。\n- 发布仅 ${manifest.changedStageFiles.join(', ')}，没有发布工作区待完成的超时合约/keeper 修改。未升级合约、未重启后端/keeper，前次买方保证金简化已保留。\n- 网页 HTTP ${release.pageStatus}，脚本 HTTP ${release.entryStatus}；${release.entry}，SHA256 ${release.sha256}，与隔离构建逐字节一致。备份 ${release.backup}。\n- 补丁 git apply --check 与回放通过（文本归一化处理 Windows 换行）；本地沙盒回滚成功并按原始 hash 核验，真实源码保持当前修改。网页回滚只执行 --verify 预检，未撤销发布。构建仍含既有体积与 Browserslist 提示。\n\n## 交付与回滚\n\n- frontend.tgz：已发布网页包。modified.tgz：限定源码和测试。change.patch：相对本次开始时脏工作区的增量补丁。files.json：原始/修改 SHA256。\n- 本地：powershell -NoProfile -File ${path.resolve(base,'rollback.ps1')} -Apply，恢复原先脏文件并删除本次新增源码/测试；先检查 hash 防止覆盖后续编辑。\n- 网页：powershell -NoProfile -File ${path.resolve(base,'rollback-web.ps1')} -Apply，仅还原本次发布前网页，保留当前网页副本。\n\n## 精确命令、输入、输出、退出码\n\n${literal}\n`);
const reopened = fs.readFileSync(`${base}/verification.md`, 'utf8');
if (!reopened.includes(release.sha256) || !reopened.includes('REPLAY_216_OK') || !reopened.includes('BASELINE_CONFIRMED')) throw Error('Report reopen failed');
console.log(`DYNAMIC_RISK_FINAL_VERIFIED entry=${release.entry} baseline BAD_DATA -> tuple decode OK; replay funds/deadline/risk OK; rollback verified`);
