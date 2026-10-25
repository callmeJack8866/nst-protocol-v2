# 卖方主动追加保证金：验证与发布记录

工作目录：`F:\Unstandardized_Products\NST`。日期：2026-10-03。

## 已落实规则

- LIVE 的正常持仓卖方可主动追加，读取 reader 失败不再单独禁用入口。
- 期权买方隐藏追加、提取保证金入口；其他结构的买方保证金能力保留。
- 单次最低额 = 成交订单名义本金 × sellerAdditionalMarginRate / 10000，按最小代币单位向上取整。比例为零仍要求金额大于零。没有剩余差额例外。
- addMargin 原本支持正常持仓；本次在两份结算实现中补充最低金额校验，校验发生在 Vault 转账前。新增错误 AdditionalMarginBelowMinimum，无存储字段变化。
- 追加不清除追保、不重置截止时间；达到风险调整后的追保线，仍需 Dynamic feed 确认。
- 成功回执后按 receipt.blockNumber 读取订单和风险；丢弃先前风险请求结果，保留最近成功快照，失败提示已上链同步中。
- 提交期间锁定操作，切换钱包后阻止旧弹窗提交。

## 基线与修改后行为

基线使用 original 中保存、且已与升级前链上运行码核对一致的 V2 artifact；在本地 Hardhat fixture 中升级到这份旧实现进行重放。未操作测试网用户资金。

```powershell
node .tmp-deploy/proactive-margin-20261003/create-baseline-test.js
npx.cmd hardhat test --no-compile .tmp-deploy/proactive-margin-20261003/baseline-fixture.test.ts --grep 'Proactive seller margin'
```

退出码 **2**，baseline-tests.log 原始输出摘录：

```text
  2 passing (2s)
  2 failing
AssertionError: Expected transaction to be reverted with custom error 'AdditionalMarginBelowMinimum', but it didn't revert
```

旧实现允许低于成交最低值的追加。正常追加及正金额/卖方/LIVE 限制原先存在。本次修复不是仅放开按钮。

```powershell
npx.cmd hardhat test test/MarginRiskChain.test.ts test/SettlementFundFlow.test.ts
```

退出码 **0**，contract-tests.log：`42 passing (14s)`。

新增回归输入：名义本金 10000 USDT；最低率 300bp，299 拦截、300 接受；最低率 100bp 的追保订单分次补款，剩余缺口 50 时仍要求最低 100；期间原 deadline 不变；达到恢复线后 riskStatus=2，Dynamic feed 后 deadline 清零。零比例允许正数，零金额、非卖方、非 LIVE 拦截。其余回归涵盖风险调整喂价、追保、超时强平、结算和资金退款路径。

```powershell
node --experimental-strip-types --test frontend/src/utils/marginActions.test.ts frontend/src/utils/marginCountdown.test.ts frontend/src/utils/marginRisk.test.ts frontend/src/utils/holdingPnl.test.ts
npm.cmd --prefix frontend run build
```

均退出码 **0**。frontend-tests.log：`tests 8`、`pass 8`、`fail 0`。frontend-build.log：`built in 3.29s`；入口为 `index-BCnjrEzC.js`。仍有原有 bundle 大小及 Browserslist 数据过期警告。

## 测试网升级

代理：`0x3C6756ba03F6aA554557EB8F2E3B227bEc124C60`，保持不变。

- 原实现：`0x206DE1Cb7816526f34bD145A4Ab2301D26e9a0A9`。
- 新实现：`0xb86dD54C0B13CD293c8AB85b5B8775c6687bb662`。
- 升级交易：`0xfc0beea5e7880584197c04756a25c9202b6577668c59ed4a83d1a6d482c7977e`。
- 区块：134600270；receipt.status = **1**。
- 当前实现运行码 24518 / 24576 字节；链上代码与编译 artifact 一致。
- optionsCore、config、vaultManager、usdt、settlementConfirmation、paused 前后均一致；管理员角色已确认。

最初 Paris 编译超部署体积。仅 V2 增加 Shanghai 编译覆盖；测试网先通过 PUSH0 创建 eth_call 验证：

```powershell
$env:MARGIN_RELEASE_MODE='probe-shanghai'
npx.cmd hardhat run --no-compile .tmp-deploy/proactive-margin-20261003/chain-release.ts --network bscTestnet
```

退出码 **0**，输出：`PUSH0 creation eth_call passed: 0x0000000000000000000000000000000000000000000000000000000000000000; no transaction sent.`

```powershell
$env:MARGIN_RELEASE_MODE='validate'
npx.cmd hardhat run --no-compile .tmp-deploy/proactive-margin-20261003/chain-release.ts --network bscTestnet
```

退出码 **0**，输出：`Storage layout validation passed; runtime 24518/24576 bytes.`

deploy 命令发送了成功升级，但 upgradeProxy 返回的 attached contract 没有 deploymentTransaction，原脚本回执断言退出 **1**。没有再次发送升级；recover 模式只读取链上 Upgraded 事件和交易回执，退出 **0**，核实发送人、status、运行码和全部依赖。脚本现已支持此回执读取路径。详见 chain-upgrade.log、upgrade-recovery.log、chain-release.json。

```powershell
npx.cmd hardhat run --no-compile .tmp-deploy/proactive-margin-20261003/live-probe.ts --network bscTestnet
```

退出码 **0**。live-probe.json/log：LIVE 订单 #216，最低额 `3000000000000000000`，模拟金额 `2999999999999999999`，错误 `AdditionalMarginBelowMinimum`；marginUnchanged=true、deadlineUnchanged=true、broadcast=false。

## 网页发布与文件验证

```powershell
tar.exe -czf .tmp-deploy/proactive-margin-20261003/frontend.tgz -C frontend/dist .
node .tmp-deploy/upload-frontend-from-server-doc.js .tmp-deploy/proactive-margin-20261003/frontend.tgz
node .tmp-deploy/proactive-margin-20261003/verify-release.js
```

均退出码 **0**。nginx 配置检查通过；部署前备份 `/opt/nst/app/frontend.backup-20261003-164654`。

`http://165.154.40.91/nst/`、JS、CSS 均 HTTP **200**，线上内容与本地构建 SHA256 完全一致，见 served-release.json。

发布包 SHA256：`1009f599a8eacfcf68dc59bc98335f385c3c9af8ed9c93b9500cd567270a7c56`。

## 四类交付物与回滚

1. 修改产物：frontend.tgz；current 下保存 9 个源文件及配套生成 artifact。
2. 补丁：change.patch。package-evidence.js 在隔离副本中实际重放并比较原始字节 SHA256，`PATCH_REPLAY_OK: 9 source files; 23 total files hashed; unrelated .specstory preserved.`，退出 **0**。Windows Git 前缀和换行问题已纠正；补丁保留实际文件字节。
3. 验证记录：本文件、各原始日志、chain-release.json、live-probe.json、served-release.json、files.json。
4. 回滚入口：rollback.ps1；默认只做隔离副本恢复，不改线上。

```powershell
& ./.tmp-deploy/proactive-margin-20261003/rollback.ps1 -CheckOnline
```

退出码 **0**，实际隔离恢复 23 个文件并校验原始 SHA256；同时链上 upgradeTo(oldImplementation) 只读模拟通过、服务器备份/当前版本/NGINX 检查通过：

```text
SOURCE_ROLLBACK_REHEARSAL_OK: 23 files; .specstory and upgrade manifest preserved.
Rollback upgradeTo simulation passed; no transaction sent.
FRONTEND_ROLLBACK_DRY_RUN_OK
VERIFY_ONLY: live release unchanged; use -Apply for actual rollback.
```

真正回滚使用 `rollback.ps1 -Apply`，会先重复校验，再回滚代理实现、恢复服务器备份、恢复源文件及编译 artifact。若版本或文件后来变化，脚本中止避免覆盖；保留新旧实现的 OpenZeppelin manifest 和无关 .specstory 修改。

## 验证边界

完成的是本地真实合约交易回归、测试网真实升级、测试网最低值只读模拟及静态网页发布核验。没有代替用户签名或追加测试网资金；浏览器实际钱包“正常追加→追保分次追加→Dynamic feed”完整点击流程仍待人工验收。未来升级继续检查 EIP-170 体积余量及目标链指令兼容性。
