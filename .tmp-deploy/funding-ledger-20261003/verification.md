# 资金明细：回执接入与发布验证

2026-10-03；工作目录 `F:\Unstandardized_Products\NST`。本次仅发布资金展示、只读资金索引接口。未升级合约，未重启两个 keeper，未提交资金交易。

## 已修改的字段和分支

- `MyOrders.getDisplayedHoldingFees` 从写死 `recordsComplete:false` / 空事件数组，接入 `/api/nst/order/:orderId/funding?chainId=97` 的逐订单交易回执和覆盖范围；按当前订单买方/卖方过滤实际付款记录。
- 买方显示支付期权费及已锁定/已支付/已退回；卖方显示收取期权费及待收取/已释放但到账待核验/已收取。钱包到账需要实际 USDT Transfer，资金池释放不冒充到账。
- 席位卖方指定收款钱包保留实际 receiver 与受益卖方，单独显示“已支付至指定收款钱包”，不冒充当前钱包到账。该类最终净盈亏在资金归属未完整核对前继续标为待核验。
- 期权费、手续费、扣罚各自列项；保证金不是费用。喂价费使用实际转账，独立展示，不计入订单净盈亏。
- 卖方期权费使用收入正号，不作为支出扣减。普通卖方/买方的已关闭订单以订单关联的真实入金、退款和到账计算资金净额，不把含保证金的全部 payout 当作盈利。
- 空记录、同步失败、历史覆盖不完整、当前会计字段与同步快照不一致时，不显示假定零费用或已到账。刷新保留已确认记录；后端每批八个有界区块区间，持久化游标，重复刷新使用缓存。支持配置中的 BSC Testnet，其他链明确返回未匹配错误。

## 四个交付角色

1. 修改产物：`modified.tgz`（本地改动源文件和后端运行文件），`frontend.tgz`（实际发布的前端），`backend.tgz`（实际发布的八个后端文件）。
2. 补丁：`change.patch`；逐文件 before/after SHA256：`files.json`。
3. 验证记录：本文件及 `commands.json`，后者包含基线和修改后的精确命令数组、字面 stdout/stderr 和退出码。
4. 可执行回滚：`rollback.ps1`；本地独立副本实际回放已通过，线上仅执行预检而未撤销当前发布。

本地 `modified.tgz` 的 MyOrders 源文件保留先前尚未发布的初始喂价超时修改，补丁基线同样保留它。实际网页从隔离的 `stage/frontend` 构建，排除了那项尚未部署的超时 UI/ABI 改动；本次没有把未部署规则写进线上页面。

## 基线与修改后命令、输入、字面结果

精确可重放命令和全部字面结果见 `commands.json`；五个命令均退出 0。

基线输入：修改前 `original/frontend/src/pages/MyOrders.tsx`。检查真实空事件数组与 `recordsComplete:false`，字面结果：

```text
BASELINE_CONFIRMED: identity model present; fee reader is empty arrays; recordsComplete=false; actual funding history not connected.
```

修改后回归：

```powershell
node --test .tmp-deploy/funding-ledger-20261003/parser.test.cjs .tmp-deploy/funding-ledger-20261003/service.test.cjs
node --experimental-strip-types --test frontend/src/utils/holdingPnl.test.ts frontend/src/utils/marginActions.test.ts frontend/src/utils/marginCountdown.test.ts
node --experimental-strip-types .tmp-deploy/funding-ledger-20261003/render-check.mjs
node .tmp-deploy/funding-ledger-20261003/compile.cjs
```

字面结果分别包含：`tests 15 / pass 15 / fail 0`、`tests 18 / pass 18 / fail 0`、

```text
ACTUAL_COMPONENT_RENDER_OK: buyer locked 51 + own fees 2; seller receivable 51 - own fee 1; feed separate; confirmed receipt controls collected status.
CONTROLLER_SCOPE_OK: existing routes byte-equivalent after stripping additive funding route; generated JS verified
```

输入 51 USDT 期权费、买方实际费用 2、卖方实际费用 1 为明确标注的回归样例，不是假称线上订单金额。真实 React 组件渲染：买方 51 与 2 分开、支出 53；卖方收入 51 / 自付 1；他方费用隐藏。无到账转账时维持待核验。包含多订单同回执歧义、无关地址伪造日志、锁定资金扣费、退款扣罚分列、指定钱包收款、断线游标不前移、缓存和重复记录测试。

严格 TypeScript 编译与实际发布构建（均退出 0）：

```powershell
./.tmp-deploy/funding-ledger-20261003/backend/node_modules/.bin/tsc.cmd -p .tmp-deploy/funding-ledger-20261003/backend/tsconfig.funding.json
npm.cmd --prefix .tmp-deploy/funding-ledger-20261003/stage/frontend run build
```

构建字面产物：`dist/assets/index-CIRhY8V6.js`、`dist/assets/index-BTBI2vc7.css`。构建仅有既有体积/Browserslist 提示。后端整包源码原有缺件和导出不一致，因此没有用整包编译结果覆盖线上 dist；仅新增服务严格编译，并在原线上 controller 上添加资金路由。既有仲裁查询等路由经字面等价检查保留。

## 真实链上和线上接口

命令（退出 0）：

```powershell
node .tmp-deploy/funding-ledger-20261003/live-read.cjs 213
node .tmp-deploy/funding-ledger-20261003/live-read.cjs 216
node .tmp-deploy/funding-ledger-20261003/api-verify.cjs existing
node .tmp-deploy/funding-ledger-20261003/api-verify.cjs funding 213
node .tmp-deploy/funding-ledger-20261003/api-verify.cjs funding 216
node .tmp-deploy/funding-ledger-20261003/verify-served.cjs
```

线上结果（原始 payload 留存于 `served-ledger-213.json`、`served-ledger-216.json`）：

- #213：创建至区块 `134615859` 覆盖完整，14 条资金记录，未解析项 0。确认买方期权费退回 4.8、卖方保证金退回 9.5、扣罚 0.5；买方手续费 1 + 0.1，卖方报价费 1，双方喂价费独立。
- #216：创建至区块 `134615812` 覆盖完整，14 条资金记录，未解析项 0。期权费 4.8：买方已锁定，卖方待收取；买方实际手续费 1.1、卖方 1；双方各自累计实际喂价费 7.5 独立列示。浮动为 0 时买方净值 -5.9，卖方 +3.8，未把喂价费计入。
- 真实已收取/指定收款钱包分支通过收据解析与组件回归验证；本次没有为了验收另行成交或结算一笔资金交易。

字面输出：

```text
EXISTING_API_OK: authenticated NST orders HTTP 200; compatibility retained
SERVED_LEDGER_OK: #213 authenticated funding API complete; no funds transaction submitted
SERVED_LEDGER_OK: #216 authenticated funding API complete; no funds transaction submitted
```

网页 `/nst/` 和脚本 HTTP 均为 200；线上脚本与本地发布包逐字节相同：

```json
{"htmlStatus":200,"bundleStatus":200,"bundle":"/nst/assets/index-CIRhY8V6.js","sha256":"f40fcf8f235e8098ed57602e65eb07af8a7151a39054e96f1f389e2a64bd9bc5","servedMatchesLocal":true}
```

后端仅重启 `feedengine-backend`，PID 612257。`nst-initial-feed-keeper` PID 920 / 重启 0、`nst-margin-keeper` PID 388644 / 重启 2 与发布前一致。没有数据库结构迁移；仅在已有 KeyValue 中保存只读账本。

## 补丁、产物与回滚实测

`node .tmp-deploy/funding-ledger-20261003/evidence.cjs` 退出 0，原文件复制到独立副本后实际应用补丁，13 个文件的 after SHA256 全部匹配：

```text
PATCH_REPLAY_OK: 13 file hashes match modified artifact
MODIFIED_ARTIFACT_OK: SHA256=34307b1bbe82052b2a704148f3c2c12b374c9b2cc2d75ee35ac9ef9a95c022d4
```

随后实际执行回滚副本，退出 0：

```powershell
./.tmp-deploy/funding-ledger-20261003/rollback.ps1 -TargetRoot .tmp-deploy/funding-ledger-20261003/patch-rehearsal
```

```text
ROLLBACK_REPLAY_OK: 13 roles restored; original hashes verified
```

线上回滚预检退出 0，核对当前八个后端文件与原始 controller、网页备份，无实时文件变动：

```powershell
./.tmp-deploy/funding-ledger-20261003/rollback.ps1 -Server -VerifyOnly
```

```text
REMOTE_ROLLBACK_PREFLIGHT_OK: current release and original backend/web backups verified; no live files changed
```

需要真正撤销本次发布时运行 `rollback.ps1 -Server`。该入口校验当前发布哈希，保留读取得到的账本，不覆盖后续不同版本。

后端备份：`/opt/feedengine/app/feed-engine-backend/.funding-backup-20261003-184058`；网页备份：`/opt/nst/app/frontend.backup-20261003-184123`。

## 验证边界

首次读取较旧订单需要按需同步历史，期间显示同步中；历史回执不支持、付款归属歧义或字段异常时继续显示待核验。未进行真实钱包签名交互验收。先前 #213 初始喂价超时合约修复仍是独立的未部署事项，本次不宣称已修复或退回历史罚金。
