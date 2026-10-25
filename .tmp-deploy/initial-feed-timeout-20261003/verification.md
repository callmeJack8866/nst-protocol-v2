# #213 初始喂价超时误取消：核查与修复记录

工作区：`F:\Unstandardized_Products\NST`。本次仅本地修改、测试、链上只读核查；没有广播升级、取消、退款或补偿交易，没有修改远端 keeper/网页。
基线保留此前已发布的卖方主动追加保证金改动及尚未发布的资金明细改动。逐文件 SHA256 见 `files.json`；原件在 `original/`。

## 链上事实与根因

直接通过 BSC Testnet RPC 读取两笔成功回执及对应历史区块状态；浏览器工具读取 BscScan 链接失败，不以网页错误作为链上结论。原始解析证据 `chain-evidence.json`。

| 时点（北京时间 2026-09-27） | 链上事实 |
|---|---|
| 05:17:19 | `matchedAt=1790457439`，买方接受报价 |
| 05:26:51 | 区块 133357946，Feed request 1810 finalized，#213 InitialFeedPriceReady=6.80，状态 WAITING_INITIAL_FEED(3)→MATCHED(2) |
| 05:27:19 | 接受报价后 600 秒截止；成功回传距截止还剩 28 秒 |
| 05:28:25 | 区块 133358155，cancelOrderDueToFeedTimeout(213) 成功，reason=ift，MATCHED(2)→CANCELLED(10) |

Feed 回传交易：`0xaba12fdc3754d6d692d37f96cb540a93b42ade4b88b856090e755541dfcb023c`。
取消交易：`0xb53a8906cb208235a13d38c60486abfda7fe0d31c83634cdae2551af4d015fe6`。
历史配置 `initialFeedDeadline=600`、`initialFeedPenaltyRate=500 bp`。回传后历史订单仍保持接受报价时的 matchedAt，strikePrice=6.80、lastFeedPrice=6.80、premiumEscrow=4.80、currentMargin=10。
取消交易实际 USDT Transfer：买方 4.80，卖方 9.50；Vault FeeCollected(penalty)=0.50。不是由余额或费率推测。

根因：初始 Feed 回传将订单置为 MATCHED（等待卖方确认），但旧版超时取消允许 MATCHED 且只检查 matchedAt+600，没有检查 strikePrice；本地 keeper 同样按状态与时间判定，没有排除已回传价格。旧版确认函数没有独立期限，与取消路径隐含的总十分钟限制不一致。这不是据 RPC/CALL_EXCEPTION 猜测的原因。

## 实际修改

- `OptionsSettlement` / 实际升级目标 `OptionsSettlementExerciseV2.cancelOrderDueToFeedTimeout`：strikePrice 非零时回退 OrderNotAwaitingInitialFeed；不改变未回传价格时既有的扣罚、退款和一次性终态检查。
- `OptionsCore.onFeedFailed(Initial)`：价格已回传后拒绝迟到的失败通知，防止另一条失败处理路径撤销有效价格。
- keeper 与前端共享 `shared/initialFeedTimeout.ts`。keeper 从链上 Config 读取期限/罚率，用区块时间和固定区块读取；提交前再次读取、模拟；同进程重入扫描锁；`KEEPER_DRY_RUN=true` 模拟但不发送。
- 页面取消入口按链上期限而非 FeedEngine 某次任务状态判定，提交前重新检查价格、状态、区块时间和期限；配置读取失败时不猜测期限。
- 已回传价格优先于旧请求过期/失败记录显示；不再提示初始喂价超时或补喂价。
- 已取消订单提供按需“读取链上取消及资金记录”。二分定位 settledAt 对应区块（≤32次区块读取），查询≤33个区块，不在每次刷新扫描历史；金额读取实际成功交易的 USDT Transfer、Vault 罚金事件并验证订单 ID/目标合约。其他取消路径未匹配时明确待核验，不虚构金额。

## 规则与待确认点

1. 初始喂价从接受报价的 matchedAt 计时，当前配置 600 秒。恰好截止时不满足 `>` 超时条件。
2. 只有尚无链上初始价格且超过期限，才适用初始喂价超时取消与当前 5% 卖方保证金罚率；买方锁定期权费退回，双方其余可退保证金退回；此前已收取服务费独立处理。
3. 修复后，初始价格回传成功进入卖方确认阶段，不再按初始喂价超时取消。用户已明确选择“暂不新增确认超时，等待卖方确认或拒绝”。该阶段没有独立截止时间，不因未确认自动取消或扣罚。
4. 没有新增确认超时计时字段、取消方法或任务。页面说明与确认函数一致；卖方拒绝后的退款及询价恢复沿用原合约规则，页面不再泛称所有订单都会结束并全额退回双方资金。
5. 本修复不自动恢复 #213，也不自动返还其历史 0.50 罚金；历史补偿需单独决定并核对资金来源。

## 精确验证命令、输出、退出状态

基线使用修改前编译 artifact，而不是只用当前源码来声称旧版行为。

### 旧版喂价误取消复现
命令（首次编译修复前）：
```powershell
npx.cmd hardhat test test/MarginRiskChain.test.ts test/SettlementFundFlow.test.ts --no-compile --grep 'Initial feed timeout'
```
输入：接受时间+572/+599/+600 秒回传，之后超过+600 秒取消；另测真正未回传和恰好截止。
字面输出：`3 passing (3s)`、`4 failing`；失败断言 `Expected transaction to be reverted with custom error 'OrderNotAwaitingInitialFeed', but it didn't revert`。退出状态 4。完整 `baseline-tests.log`。

### 旧版迟到失败路径
```powershell
node .tmp-deploy/initial-feed-timeout-20261003/make-stale-baseline.cjs
npx.cmd hardhat test .tmp-deploy/initial-feed-timeout-20261003/stale-baseline.test.ts --no-compile --grep 'stale initial failure'
```
生成器基于现有测试，给本地 Core 代理装入 HEAD 的原 Core artifact；没有替换工作区源码或更改链上代理。
字面输出：`0 passing (1s)`、`1 failing`；`Expected transaction to be reverted with custom error 'InvalidStatus', but it didn't revert`。退出状态 1。`baseline-stale-failure.log`。
首次并行尝试遇到 Hardhat 缓存锁 EBUSY，未作业务证据；停止并行后上述隔离基线串行复现成功。

### 修复后相同路径
```powershell
npx.cmd hardhat test test/MarginRiskChain.test.ts test/SettlementFundFlow.test.ts --no-compile --grep 'Initial feed timeout'
```
字面输出：`8 passing (3s)`，退出状态 0。覆盖+572/+599/+600回传、卖方期限后确认、真实超时退款只一次、重复取消、取消后迟到回传、恰好截止、成功后迟到失败；`targeted-tests.log`。

### 扩展合约回归
```powershell
npx.cmd hardhat test test/MarginRiskChain.test.ts test/SettlementFundFlow.test.ts test/MarketplaceFlowRules.test.ts test/FeedProtocol.test.ts --no-compile
```
字面输出：`116 passing (31s)`，退出状态 0；`modified-tests.log`。

### Keeper 和取消回执读取
```powershell
node --experimental-strip-types --test test/initial-feed-timeout.test.mjs test/initial-feed-keeper.test.cjs test/order-cancellation.test.mjs
```
字面输出：`tests 7`、`pass 7`、`fail 0`，退出状态 0；`unit-tests.log`。
实际 keeper 模块通过 ts-node 装载和 mock 依赖运行；验证已回传价格排除、扫描/提交竞态、重复任务、非600秒配置、dry-run、错误网络、重叠扫描。没有运行联网写模式。

### 原有资金/保证金回归
```powershell
node --experimental-strip-types --test frontend/src/utils/holdingPnl.test.ts frontend/src/utils/marginActions.test.ts frontend/src/utils/marginCountdown.test.ts
```
字面输出：`tests 16`、`pass 16`、`fail 0`，退出状态 0；`funding-margin-regression.log`。

### 页面实际读取器链上验证
```powershell
node --experimental-strip-types .tmp-deploy/initial-feed-timeout-20261003/verify-cancellation.mjs
```
字面输出：`ACTUAL_UI_READER_OK: #213 buyerRefund=4.8 USDT sellerRefund=9.5 USDT penalty=0.5 USDT; no transaction sent.`，退出状态 0；`cancellation-live-read.log`、`cancellation-ui-live-read.json`。链上 decimals=18 已检查。

### 构建、组件、代理兼容
```powershell
npx.cmd hardhat compile
npm.cmd --prefix frontend run build
node .tmp-deploy/initial-feed-timeout-20261003/render-check.cjs
npx.cmd hardhat run .tmp-deploy/initial-feed-timeout-20261003/validate-upgrade.ts --network bscTestnet --no-compile
```
全部退出状态 0；合约 compile/compile-final 日志，用户确认规则后网页重建 `built in 3.70s`，本地 bundle `index-BbWxZ8qq.js`，组件 `ACTUAL_CANCELLATION_COMPONENT_RENDER_OK: cancellation lookup visible; amounts remain unknown before receipt verification.`。
升级只读校验：OptionsCore 24117/24576 bytes，V2 24528/24576 bytes（仅48字节余量），storageLayout=validated、broadcast=false。依赖地址/代理地址未修改。基础 OptionsSettlement 超大小，仅作参考/本地测试，不作为上线目标。
SSR 测试脚本最初缺少 esModuleInterop，修正后重跑成功；不是线上组件错误。没有做真实钱包签名或线上页面点击验收。

### 包、补丁和隔离回滚
```powershell
node .tmp-deploy/initial-feed-timeout-20261003/package-evidence.cjs
& ./.tmp-deploy/initial-feed-timeout-20261003/rollback.ps1
```
字面输出：`PATCH_REPLAY_OK: 15 files exact SHA256; prior margin and funding work preserved.`；`ROLLBACK_REHEARSAL_OK: 15 source files restored in isolated copy; workspace, chain and server unchanged.`。退出状态均0。
`modified.tgz` SHA256 `e01f91c0acb9a62e5644d232406e039283727a1582835f8745fa29d4cc6009e5`。
`frontend.tgz` SHA256 `92d4f7c6e933f0b7109755d0f0cf8a078992b18853d35034dd2eb9c690ba2a60`。
`change.patch` 已在独立原件副本真正应用并逐文件比对。回滚默认只演练；`-Apply` 恢复本次源文件、保留先前资金/追加保证金工作，检测后续编辑后停止；恢复后需重编译生成物。没有线上发布，因此本脚本不执行链上或服务器回滚。

## 发布状态

本次未发布。生效需要升级 OptionsCore、OptionsSettlementExerciseV2 两个实现（代理保持不变），发布实际运行的 keeper 及网页。运行服务器版本仍需发布时核验；本地 keeper 缺陷不能单凭文件证明服务器部署版本。卖方确认不设超时的规则已获用户确认，未新增确认阶段自动取消或罚金。
