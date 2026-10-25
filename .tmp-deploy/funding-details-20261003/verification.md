# 资金明细：本地修改、证据边界和验证

日期：2026-10-03；工作目录：F:\Unstandardized_Products\NST。

## 修改及真实数据来源

- “订单费用明细”改为“资金明细”，当前订单买方显示支付、卖方显示收取。其他结构仍保留“持仓费”名称。
- 期权费只读取 premiumAmount 约定额及 premiumEscrowAmount / premiumReleasedAmount 会计字段，不合并手续费。
- buyer：escrow>0 为已锁定；released>0 为已支付给卖方资金池；部分锁定/释放分开展示。
- seller：escrow>0 为待收取；released>0 只证明已释放。只有确认的 premium_receipt 钱包到账记录才显示已收取。
- 手续费按当前钱包 payer/receiver、订单 ID、确认交易哈希、记录类型过滤并去重；不按 1 USDT 或 0.1% 自动假定已付。
- 净盈亏模型：浮动盈亏 + 当方期权费收入/应收 + 其他已确认收入 - 当方期权费支出/锁定 - 当方手续费。卖方期权费收入使用正号。
- 喂价费用单独显示；保证金不进入费用或净盈亏。1.5 USDT 仅作为初始喂价计费标准，不把发起次数当作付款凭证。
- 表格、持仓侧栏、摘要及历史/待结算/仲裁页面统一标注数据未核验，避免展示猜测的最终净盈亏。

## 尚未完成的数据接入

当前 MyOrders 的 allFeeEvents / allSettledEvents 是空数组，不是已连接的资金 indexer。Vault FeeCollected 不携带 orderId 或付款人，单独读取该事件也不足以按钱包、订单归属费用。premiumReleasedAmount 表示从买方资金池释放到卖方，不等于 USDT 钱包到账记录。

因此生产页面的 recordsComplete 明确为 false：历史挂单/报价/协议费、USDT 到账和退款回执尚未完整归集。无证据时显示“待资金流水核验”，不是 0 手续费、已收取或最终净盈亏。本次没有补造记录、浏览器全链日志扫描或修改费用扣款合约。

后续完整接入需要后端按 chainId/orderId/wallet 将创建、报价、接受及结算交易回执关联；确认 Vault 扣费、OrderFeeDetailRecorded 和 USDT Transfer/提现事件，保留 txHash/logIndex/确认区块/付款人/收款人/币种；对 release 与钱包 receipt 分别建账，声明历史覆盖范围完整后再开放最终净盈亏。

结算旧预览保留原行为，但新增明确提示：预览尚未与完整逐笔流水核对，不作为实际支付、到账或最终盈亏证明。其完整费用/到账模型仍属于上述未接通部分。

## 基线与修改后验证

原文件逐字节保存在 original；MyOrders 基线包含上一项已完成的主动追加保证金修改，回滚不会撤销该项。

基线命令（退出 0）：

```powershell
node --experimental-strip-types -e "import('./.tmp-deploy/funding-details-20261003/original/frontend/src/utils/holdingPnl.ts').then(m=>{const f=m.calculateHoldingFeeBreakdown({notional:1000,premium:51,feedFees:[]}); console.log(JSON.stringify({fixture:'old shared buyer/seller calculation',premium:f.premium,estimatedProtocolFee:f.protocolFee,estimatedOperationFee:f.operationFee,total:f.total,sellerNet:m.calculateHoldingNetPnl(0,f.total)}));});"
```

baseline-behavior.log 字面输出：

```json
{"fixture":"old shared buyer/seller calculation","premium":51,"estimatedProtocolFee":1,"estimatedOperationFee":1,"total":53,"sellerNet":-53}
```

新增 10 个资金回归先针对旧 API 运行，退出 1（baseline-tests.log，pass 0 / fail 10，旧 API 不具备身份、会计状态及记录入参）；该结果是新行为接口缺失，不宣称旧生产订单实际支付了测试金额。

修改后命令（退出 0）：

```powershell
node --experimental-strip-types --test frontend/src/utils/holdingPnl.test.ts frontend/src/utils/marginActions.test.ts frontend/src/utils/marginCountdown.test.ts
```

funding-tests.log：`tests 16` / `pass 16` / `fail 0`。

输入与断言包括：买方约定 51、锁定 51、确认手续费 2，期权费仍为 51、支出 53、浮动为零时净值 -53；卖方收入 51、自付报价手续费 1，不扣买方手续费 2，浮动 -0.18 时净值 +49.82；部分释放 21/锁定 30、部分钱包到账 10；卖方违约实际释放 20，不继续认列原约定 51；到账记录缺失不显示已收取；保证金 100 和喂价 1.5 独立；日志去重、钱包大小写、无确认哈希及账目异常。

```powershell
node --experimental-strip-types .tmp-deploy/funding-details-20261003/render-check.mjs
npm.cmd --prefix frontend run build
```

均退出 0。真实 React 组件 SSR 校验结果：

```text
ACTUAL_COMPONENT_RENDER_OK: buyer 51+2=53; seller +51-1=50; other-wallet fees hidden; arrival unknown stays unknown.
```

使用本地合成记录，非链上订单付款证明。preview.html 保存了实际组件渲染示例。构建产物入口 index-C7p63IKZ.js，`built in 2.91s`。原有大 bundle 和 Browserslist 数据过期警告仍存在。

## 四类产物与回滚

- 修改产物：frontend.tgz，包含本地构建；current 保存 4 个修改/新增源文件。SHA256：3a9693fe62fad9623627a6c0e96d1e5da49ecf0770c208ce2f1dd37512ab8d1a。
- 补丁：change.patch。files.json 保存前后字节 SHA256。
- 验证记录：本文件及 baseline-behavior.log、baseline-tests.log、funding-tests.log、render-check.log、build.log、patch-check.log、rollback-check.log。
- 回滚：rollback.ps1。默认只在独立副本恢复，不改工作区；-Apply 恢复本任务原文件、移除本任务新增组件，且先核对当前版本哈希。

执行命令：

```powershell
node .tmp-deploy/funding-details-20261003/package-evidence.js
& ./.tmp-deploy/funding-details-20261003/rollback.ps1
tar.exe -czf .tmp-deploy/funding-details-20261003/frontend.tgz -C frontend/dist .
tar.exe -tzf .tmp-deploy/funding-details-20261003/frontend.tgz
```

均退出 0；补丁已在隔离副本实际重放，并逐文件核对 SHA256；原始版本恢复已实际在隔离副本演练：

```text
PATCH_REPLAY_OK: 4 files match exact SHA256; prior seller-margin changes preserved.
ROLLBACK_REHEARSAL_OK: 4 files; workspace and published seller-margin release unchanged.
```

## 发布状态

本项尚未发布网页、未升级合约、未发送钱包交易。线上继续是上一项已发布的卖方主动追加版本。后端完整资金归集和浏览器真实钱包流程尚未验收；本地测试、构建和组件渲染不替代该验收。
