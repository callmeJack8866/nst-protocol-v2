# 动态喂价费用确认和交易进度

## 改动与已验证行为

- 基线：原 handleDynamicFeed 直接调用 requestFeed，没有发起前费用确认、付款方/扣费时点说明或逐步交易进度。原始脏文件完整保留，基线命令和结果见下方。
- 普通动态喂价在发起前从实际 FeedProtocol.getFeedFee(tier) 读取费用，从实际 USDT.decimals() 读取精度，并核对喂价合约 USDT/OptionsCore 绑定。无费用回包不显示 0、不打开付款确认。实际使用链上档位，未把 3 或 1.5 写成普通动态费用。
- 测试网只读核验：普通动态服务费 3.0 USDT，付款方为发起钱包；查询区块 134632555。请求成功上链时 safeTransferFrom 收取，USDT 授权不收服务费；另有 tBNB 网络 Gas。喂价费独立于订单净盈亏。
- 跟量成交不借用普通档位：当前已部署实现 0xb3dc94817058176550fc066432fa2082514a8b21 动态分支没有 USDT 收取，服务费 0.0。链上实现字节码去除编译 metadata/UUPS 自身 immutable 后与本地源码编译产物一致；使用链上实现 hash 0x714fc2508cadb2e22e84ad290fe8260f3b9e32822856cba527841a2c7ae91cf2 识别该收费规则。实现升级为未知版本时显示待核验并停止提交，绝不把接口缺失当成免费。查询区块 134632559。
- 预备交易、授权等待钱包/授权处理中、等待喂价钱包确认、请求链上处理中、请求成功等待回价、失败分别显示。首次不足授权只授权本次实际额度，不新增无限授权。提交前和授权后再次核对费用/实现，费用变化需要重新确认。
- 身份和链改变立即使本次上下文失效；重复点击由同步 ref 锁保护。交易哈希广播后保持 pending，90 秒确认等待后只提供查询结果，不盲目重发。发起或授权已广播信息保留在当前账户/链的本机缓存，刷新后恢复查询；加速替换使用实际替换回执，取消替换没有重复请求。
- 成功后服务费取本订单动态请求交易回执中的真实 USDT Transfer（发起账户→喂价合约）；网络 Gas 取 gasUsed×gasPrice，喂价请求 ID 取合约对应本订单 dynamic 事件。当前规则价格不冒充历史扣款金额。当前钱包本机已核验回执记录可查看实际费用、付款方和交易链接。已有订单资金流水/风险计算保持不变。

## 测试、发布、范围与限制

- 新增 15 项前端流程/实际 JSX 测试：RPC 失败、非写死费用 8.25、绑定错误、费用变化、正常双阶段付款、已授权、授权后费用变化、余额不足、切钱包、钱包取消、已广播超时、加速/取消替换、真实流水解析、未知 VBF 实现、超时、页面入口防重复。根工作区和隔离发布源码均通过；截图中 8.25 和账户 0x000… 为明确标记的测试数据，不是当前线上收费。
- 57 项 FeedProtocol/VolumeBasedFeed 本地合约测试通过。新增测试验证买方或卖方发起各自承担动态费，对手方没有扣费；USDT 回执和余额一致，重复动态请求不再收取费用。VBF 动态建议价在 allowance=0 时提交成功，双方及合约 USDT 余额未变。
- 原有 10 项动态风险测试、6 组期权买方保证金 JSX 检查、54 项资金计算/追保/报价/同步回归通过。根工作区、隔离发布目录均 TypeScript+Vite 构建成功。保留已有 bundle 体积和 Browserslist 提示。
- 浏览器读取真实新增组件的 SSR 界面，验证费用、付款方、扣费时点、Gas、成功回执字段，无用户钱包签名或真实扣款。真实钱包发起→扣费→Feed 回传的端到端验收未执行，本次不把本地合约资金验证当成真实钱包验收。
- 仅发布 frontend/src/components/DynamicFeedPaymentDetails.tsx, frontend/src/pages/MyOrders.tsx, frontend/src/utils/dynamicFeedPayment.ts；从前次已发布 stage 增量构建，保留之前保证金/报价/资金修复，不发布根目录待处理的初始喂价超时合约和 keeper 修改。本次没有升级合约或重启后端/keeper。
- HTTP 200/200；线上 bundle /nst/assets/index-DPld5Xib.js，SHA256 2c67906ee6af1fb1e2ce9aacb325ea8e9aaf1a1689051ff4163efa42477002ad 与隔离构建逐字节一致；后端及 keeper PID 不变。静态备份 /opt/nst/app/frontend.backup-20261003-204829。
- 基线验证输出 BASELINE_CONFIRMED；修改后输出 DYNAMIC_FEE_CONTRACT_OK / VOLUME_DYNAMIC_FEE_CONTRACT_OK / DYNAMIC_FEED_PAYMENT_PACKAGE_VERIFIED。补丁 git apply --check 与增量重放通过。本地沙盒回滚按原始 SHA256 成功；远端回滚仅预检，未撤销本次发布。

## 可核验交付和回滚

- F:\Unstandardized_Products\NST\.tmp-deploy\dynamic-feed-fees-20261003\frontend.tgz：线上已发布网页包。
- F:\Unstandardized_Products\NST\.tmp-deploy\dynamic-feed-fees-20261003\modified.tgz：根工作区限定修改与新增测试源码（包含原本保留的其他脏修改）；网页以 isolated stage 为准。
- F:\Unstandardized_Products\NST\.tmp-deploy\dynamic-feed-fees-20261003\change.patch：相对本次原始脏文件的窄增量补丁。
- F:\Unstandardized_Products\NST\.tmp-deploy\dynamic-feed-fees-20261003\files.json：原始、修改及包的 SHA256。
- F:\Unstandardized_Products\NST\.tmp-deploy\dynamic-feed-fees-20261003\rollback.ps1：默认校验；-Apply 恢复本次前的脏文件，保留其他工作；-Sandbox 已回放验证。
- F:\Unstandardized_Products\NST\.tmp-deploy\dynamic-feed-fees-20261003\rollback-web.ps1：默认预检；-Apply 仅还原本次网页前的静态备份，不重启后端/keeper。

## 精确命令、输入、输出和退出状态

### E:\nodejs\node.exe .tmp-deploy/dynamic-feed-fees-20261003/live-read.cjs
Inputs/environment: {}
Exit: 0

stdout:
```text
LIVE_DYNAMIC_FEE_VERIFIED normal=3.0 USDT payer=initiator; volume=0.0 USDT sourceMatch=true codeHash=0x714fc2508cadb2e22e84ad290fe8260f3b9e32822856cba527841a2c7ae91cf2; decimals=18; blocks=134632555/134632559; broadcast=false

```
stderr:
```text

```

### E:\nodejs\node.exe --test test/dynamic-feed-payment.test.cjs
Inputs/environment: {}
Exit: 0

stdout:
```text
BASELINE_CONFIRMED: direct request -> no pre-payment fee/payer/receipt dialog
✔ baseline: dynamic handler directly requests payment with no fee confirmation (3.1463ms)
✔ fee is read live, never assumed zero when RPC fails (2.8614ms)
✔ token identity mismatch blocks quote (0.8438ms)
✔ fee changes require new confirmation before wallet (3.6326ms)
✔ normal payer pays actual fee; approval and business tx have separate stages (8.3327ms)
✔ existing allowance does not request another approval (3.8625ms)
✔ fee changes after approval stop before charging (0.975ms)
✔ insufficient balance, session switch, wallet rejection remain explicit (1.4702ms)
✔ broadcast timeout preserves tx hash and pending stage (2.1056ms)
✔ repriced transaction uses replacement receipt; cancelled tx is not resubmitted (5.3967ms)
✔ actual cost is receipt transfer, not current quoted price; unrelated transfers excluded (3.4318ms)
✔ volume rule is fenced by live implementation identity, unknown implementation not free (2.4843ms)
✔ read timeout is explicit and never requests a wallet (4.549ms)
✔ actual payment JSX renders payer, live fee, gas, states and verified receipt (166.8434ms)
✔ page routes dynamic feed through guarded confirmation; initial/final hooks preserved (2.1031ms)
ℹ tests 15
ℹ suites 0
ℹ pass 15
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 683.3572

```
stderr:
```text

```

### E:\nodejs\node.exe --test test/dynamic-feed-payment.test.cjs
Inputs/environment: {"FEED_SOURCE_PREFIX":".tmp-deploy/dynamic-feed-fees-20261003/stage/"}
Exit: 0

stdout:
```text
BASELINE_CONFIRMED: direct request -> no pre-payment fee/payer/receipt dialog
✔ baseline: dynamic handler directly requests payment with no fee confirmation (3.0694ms)
✔ fee is read live, never assumed zero when RPC fails (2.4652ms)
✔ token identity mismatch blocks quote (1.9047ms)
✔ fee changes require new confirmation before wallet (1.0223ms)
✔ normal payer pays actual fee; approval and business tx have separate stages (8.1456ms)
✔ existing allowance does not request another approval (3.5626ms)
✔ fee changes after approval stop before charging (0.7846ms)
✔ insufficient balance, session switch, wallet rejection remain explicit (1.45ms)
✔ broadcast timeout preserves tx hash and pending stage (2.0789ms)
✔ repriced transaction uses replacement receipt; cancelled tx is not resubmitted (5.8209ms)
✔ actual cost is receipt transfer, not current quoted price; unrelated transfers excluded (3.3382ms)
✔ volume rule is fenced by live implementation identity, unknown implementation not free (2.5629ms)
✔ read timeout is explicit and never requests a wallet (4.5185ms)
✔ actual payment JSX renders payer, live fee, gas, states and verified receipt (167.1274ms)
✔ page routes dynamic feed through guarded confirmation; initial/final hooks preserved (2.6284ms)
ℹ tests 15
ℹ suites 0
ℹ pass 15
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 680.8677

```
stderr:
```text

```

### E:\nodejs\node.exe node_modules/hardhat/internal/cli/cli.js test --no-compile test/FeedProtocol.test.ts test/VolumeBasedFeed.test.ts
Inputs/environment: {}
Exit: 0

stdout:
```text


  FeedProtocol
    部署
DYNAMIC_FEE_CONTRACT_OK payer=buyer fee=3.0 receiptTransfers=1 duplicateFee=0
DYNAMIC_FEE_CONTRACT_OK payer=seller fee=3.0 receiptTransfers=1 duplicateFee=0
      √ dynamic service fee is charged to the initiator only, receipt matches fee and duplicate request cannot charge twice (1546ms)
      √ charges buyer and seller 1.5 USDT each exactly once when initial feed is requested
      √ does not charge either party when the seller has not authorized the initial feed fee
      √ Config 地址正确
      √ nextRequestId 初始为 1
    喂价员注册
      √ 满足最低质押可注册
      √ 低于最低质押 revert
      √ 重复注册 revert
      √ 追加质押
    档位配置
      √ Tier 5-3 正确
      √ Tier 7-5 正确
      √ Tier 10-7 正确
    喂价提交→聚合→Finalize→回调
      √ 5 个喂价员提交后自动 finalize，中位数正确
      √ 偶数个提交取平均中位数
      √ emit FeedSubmitted 和 FeedFinalized 事件
      √ 重复提交 revert
      √ price=0 revert
    喂价拒绝
      √ 活跃喂价员可以拒绝，计入 rejectedFeeds
      √ 3 提交 + 2 拒绝 → 所有人响应后自动 finalize（满足 effectiveFeeds=3） (38ms)
      √ 2 提交 + 3 拒绝 → 有效报价不足 → emit FeedFinalizeSkipped，请求保持 un-finalized (38ms)
      √ reject 也计入 submittedCount (48ms)
    finalizeFeed 安全加固
      √ deadline 前外部调用 finalizeFeed 被拒绝
      √ 有效报价数不足 effectiveFeeds 时 finalize 被拒绝
      √ deadline 后且满足门槛可以 finalize
    Finalize → OptionsCore 回调
      √ allows the official operator to settle an expired external consensus (40ms)
      √ finalizes active feeder consensus and updates the order (42ms)
      √ 初始喂价完成后 OptionsCore 订单状态变为 LIVE (39ms)
    Seller final feed margin grace
      √ records a charged failed final feed when seller margin is insufficient (55ms)
      √ blocks buyer final feed during seller top-up grace and allows it after timeout (53ms)
      √ blocks final feed requests while a margin-call countdown is active (52ms)
    Feed failure rollback
      √ marks a final feed as failed and rolls the order back to LIVE (83ms)
      √ marks an initial feed as failed and rolls the order back to MATCHED (59ms)

  VolumeBasedFeed
    安全校验 — 买方冒充卖方
VOLUME_DYNAMIC_FEE_CONTRACT_OK serviceFee=0 USDT; gas separate; allowance=0; both balances unchanged
      √ dynamic suggested price collects no USDT in the current implementation (599ms)
      √ initial feed charges buyer and seller 1.5 USDT each on suggestion submission
      √ reverts atomically when the buyer has not authorized the initial feed fee
      √ 买方调用 submitSuggestedPrice → revert: caller is not order seller
      √ 第三方（stranger）调用 submitSuggestedPrice → revert: caller is not order seller
    安全校验 — 不存在的订单
      √ orderId=0 → revert: order does not exist
      √ orderId=99999（从未创建）→ revert: order does not exist
      √ NormalFeed 订单（feedRule=0）→ revert: order feedRule is not VolumeBasedFeed
    安全校验 — 错误状态提交
      √ 订单处于 MATCHED 状态，提交 FeedType.Final → revert: order not in correct status for final feed
      √ 订单处于 MATCHED 状态，提交 FeedType.Dynamic → revert: order must be LIVE for dynamic feed
      √ 订单处于 MATCHED(非 LIVE/WAITING_FINAL_FEED)，提交 FeedType.Initial 成功（合法场景）
    安全校验 — 重复请求防护
      √ 同一订单同一 feedType 第二次提交 → revert: pending request already exists
      √ 不同 feedType 可以各自提交（Initial + Dynamic 不互斥）
      √ blocks final suggested price while a margin-call countdown is active
      √ opens seller final-feed margin grace and lets buyer submit final VBF after timeout (38ms)
      √ Pending 请求被拒绝后，可以重新提交同一 feedType
    喂价员操作 — approve / modify / reject
      √ approvePrice → emit PriceApproved + 订单状态变 LIVE
      √ modifyPrice → emit PriceModified + finalPrice 为修正价格
      √ rejectPrice → emit PriceRejected，请求变为 Rejected
      √ markRequestFailed records a failed initial VBF request without advancing order
      √ markRequestFailed rolls WAITING_FINAL_FEED VBF order back to LIVE (71ms)
      √ 非 FEEDER_ROLE 调用 approvePrice → revert
      √ Pending 请求过期后无法 approve → revert: request expired
      √ price=0 时 revert: price must be positive
      √ priceEvidence 为空时 revert: evidence required


  57 passing (4s)


```
stderr:
```text

```

### E:\nodejs\node.exe --test test/dynamic-risk-ui.test.cjs
Inputs/environment: {}
Exit: 0

stdout:
```text
✔ frontend ABI exactly matches the contract tuple and decodes real #216 response (4.1398ms)
✔ malformed, unknown-code or wrong-side snapshot throws instead of defaulting to normal (0.684ms)
✔ price, margin, status and deadline changes invalidate stale reader data (0.314ms)
✔ risk reads time out and can be retried; late completion does not become current data (3.3ms)
✔ buyer: locked 10, risk 3.97%, zero additions, deficit and minimum distinct (26.2238ms)
✔ seller: locked 10, risk 3.97%, zero additions, deficit and minimum distinct (3.8154ms)
✔ reader failure has explicit alert and retry, no guessed normal/added state, no risk percentage (2.4489ms)
✔ successful retry replaces error; 13 USDT pending state does not assert that a deposit occurred (12.0473ms)
✔ latest #216 price 8.00 risk 0% is liquidation, not a forced margin-call deposit button (1.1641ms)
✔ read hook records per-order failures, pins order and both readers to one block, and wires retry (0.4768ms)
ℹ tests 10
ℹ suites 0
ℹ pass 10
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 816.0336

```
stderr:
```text

```

### E:\nodejs\node.exe test/option-buyer-margin.test.cjs
Inputs/environment: {}
Exit: 0

stdout:
```text
{
  "sourcePath": "frontend/src/pages/MyOrders.tsx",
  "mode": "verified",
  "results": [
    {
      "viewer": "buyer",
      "structure": 0,
      "buyerNotice": true,
      "buyerMarginRows": false,
      "timerCount": 1
    },
    {
      "viewer": "buyer",
      "structure": 1,
      "buyerNotice": false,
      "buyerMarginRows": true,
      "timerCount": 2
    },
    {
      "viewer": "buyer",
      "structure": 2,
      "buyerNotice": false,
      "buyerMarginRows": true,
      "timerCount": 2
    },
    {
      "viewer": "seller",
      "structure": 0,
      "buyerNotice": true,
      "buyerMarginRows": false,
      "timerCount": 1
    },
    {
      "viewer": "seller",
      "structure": 1,
      "buyerNotice": false,
      "buyerMarginRows": true,
      "timerCount": 2
    },
    {
      "viewer": "seller",
      "structure": 2,
      "buyerNotice": false,
      "buyerMarginRows": true,
      "timerCount": 2
    }
  ]
}
MARGIN_UI_OK: 6 viewer/structure cases; seller countdown retained; both overview/detail paths wired

```
stderr:
```text

```

### E:\nodejs\node.exe --experimental-strip-types --test frontend/src/utils/marginActions.test.ts frontend/src/utils/holdingPnl.test.ts test/margin-risk-calculation.test.mjs test/seller-order-sync.test.mjs test/quote-selection-lifecycle.test.mjs test/order-progress.test.mjs
Inputs/environment: {}
Exit: 0

stdout:
```text
✔ 51 premium and 2 actual fees are separate: buyer expense 53, not premium 53 (1.384ms)
✔ seller pending premium is income; buyer fees are not charged to seller (0.2851ms)
✔ release proves buyer payment, but not seller wallet arrival (0.202ms)
✔ confirmed premium receipt, not order status, proves seller collected it (0.1644ms)
✔ partial release and collection expose actual components without double counting (0.1644ms)
✔ feed and margin records are separate and never enter order PnL (1.3948ms)
✔ missing historical fees and missing premium fields stay unverified, not fake zero/paid (0.2865ms)
✔ unconfirmed or wrong-wallet records and duplicate logs do not alter totals (0.2356ms)
✔ seller default uses only remaining locked plus actual released premium, not original nominal fee (0.1885ms)
✔ impossible premium accounting stays unverified (0.2527ms)
✔ cancelled refund clears premium obligation while fees and penalty remain distinct (0.2592ms)
✔ settled net uses actual wallet flows, not collateral-inclusive payout as profit (0.3318ms)
✔ normal and margin-call sellers can add without waiting for the reader (0.8155ms)
✔ option buyers have no margin account, including stale reader allowances (0.2173ms)
✔ pre-trade, settlement, liquidation and timed-out margins stay closed (0.2344ms)
✔ minimum uses the negotiated rate, rounds up at token precision, and has no remainder exception (0.2559ms)
▶ holding margin risk calculation
  ✔ keeps reader basis points as raw integers instead of 18-decimal token amounts (0.6239ms)
  ✔ calculates all thresholds from the same fixed 1,000/100/5%/1% case (0.6547ms)
✔ holding margin risk calculation (2.1136ms)
▶ order progress and wallet-specific next action
  ✔ times initial feed from on-chain buyer acceptance, not the Feed task timestamp (0.8528ms)
  ✔ does not invent a fallback countdown when chain configuration is missing (0.1247ms)
  ✔ has no separate seller-confirmation deadline after a successful initial feed (0.2146ms)
  ✔ does not offer confirmation to an unselected seller quote (0.1359ms)
  ✔ does not call a MATCHED order with no price ready for seller confirmation (0.1089ms)
  ✔ never carries a countdown into cancelled or settled orders (0.8893ms)
  ✔ uses the buyer-acceptance step for a public seller listing (0.1474ms)
  ✔ does not show cancelled parent orders as still waiting on an alternative quote (0.1178ms)
  ✔ covers every actual chain status for both wallets (0.2621ms)
✔ order progress and wallet-specific next action (4.0148ms)
▶ buyer quote selection lifecycle
  ✔ does not count cancelled, rejected, or expired quotes against capacity (0.8344ms)
  ✔ keeps all active quotes actionable before selection (0.1992ms)
  ✔ locks non-selected quotes while the selected quote waits for initial Feed (0.9995ms)
  ✔ restores an active alternative when the order returns to quoting (0.1829ms)
  ✔ marks non-selected quotes after the selected quote becomes a live holding (0.1803ms)
  ✔ uses the accepted quote phase for the parent buyer order card (0.2221ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 0 (0.1464ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 1 (0.0904ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 2 (0.1142ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 3 (0.1859ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 4 (0.0796ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 5 (0.0584ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 6 (0.0978ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 7 (0.0548ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 8 (0.0804ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 9 (0.0816ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 10 (0.0429ms)
  ✔ keeps an accepted quote accepted after its former quote deadline (0.1192ms)
  ✔ does not describe an active but expired alternative as waiting (0.1011ms)
  ✔ exposes accepted quote terms from Feed waiting through the live trade (0.1158ms)
✔ buyer quote selection lifecycle (5.3903ms)
▶ seller holding order synchronization
  ✔ trusts a complete direct order refresh instead of retaining a stale holding status (1.3019ms)
  ✔ keeps an existing holding visible when a refresh temporarily returns no seller orders (0.1807ms)
  ✔ promotes the accepted seller quote to a holding when LIVE arrives (0.2126ms)
  ✔ does not regress a holding when a lagging RPC returns a pre-trade snapshot (0.1411ms)
  ✔ does not regress completed initial feed back to waiting while retaining quote enrichment (0.1452ms)
  ✔ keeps the returned initial price when an equal-status refresh contains zero values (0.1565ms)
  ✔ keeps seller confirmation on LIVE while stale pre-trade refreshes finish (0.2159ms)
✔ seller holding order synchronization (3.3067ms)
ℹ tests 54
ℹ suites 4
ℹ pass 54
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 328.474

```
stderr:
```text

```

### E:\nodejs\node.exe E:\nodejs\node_modules\npm\bin\npm-cli.js --prefix frontend run build
Inputs/environment: {}
Exit: 0

stdout:
```text

> frontend@0.0.0 build
> tsc -b && vite build

vite v7.3.0 building client environment for production...
transforming...
✓ 293 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                     0.47 kB │ gzip:   0.29 kB
dist/assets/index-BRdQdgz8.css     90.29 kB │ gzip:  14.45 kB
dist/assets/index-B9Ou-d8V.js   1,227.48 kB │ gzip: 362.97 kB
✓ built in 3.54s

```
stderr:
```text
Browserslist: browsers data (caniuse-lite) is 10 months old. Please run:
  npx update-browserslist-db@latest
  Why you should do it regularly: https://github.com/browserslist/update-db#readme

(!) Some chunks are larger than 500 kB after minification. Consider:
- Using dynamic import() to code-split the application
- Use build.rollupOptions.output.manualChunks to improve chunking: https://rollupjs.org/configuration-options/#output-manualchunks
- Adjust chunk size limit for this warning via build.chunkSizeWarningLimit.

```

### E:\nodejs\node.exe E:\nodejs\node_modules\npm\bin\npm-cli.js --prefix .tmp-deploy/dynamic-feed-fees-20261003/stage/frontend run build
Inputs/environment: {}
Exit: 0

stdout:
```text

> frontend@0.0.0 build
> tsc -b && vite build

vite v7.3.0 building client environment for production...
transforming...
✓ 290 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                     0.47 kB │ gzip:   0.29 kB
dist/assets/index-lJe6P0ql.css     87.53 kB │ gzip:  14.10 kB
dist/assets/index-DPld5Xib.js   1,221.59 kB │ gzip: 360.97 kB
✓ built in 2.88s

```
stderr:
```text
Browserslist: browsers data (caniuse-lite) is 10 months old. Please run:
  npx update-browserslist-db@latest
  Why you should do it regularly: https://github.com/browserslist/update-db#readme

(!) Some chunks are larger than 500 kB after minification. Consider:
- Using dynamic import() to code-split the application
- Use build.rollupOptions.output.manualChunks to improve chunking: https://rollupjs.org/configuration-options/#output-manualchunks
- Adjust chunk size limit for this warning via build.chunkSizeWarningLimit.

```

### E:\nodejs\node.exe --test test/dynamic-feed-payment.test.cjs
Inputs/environment: {"FEED_SOURCE_PREFIX":".tmp-deploy/dynamic-feed-fees-20261003/stage/","FEED_PREVIEW_DIR":".tmp-deploy/dynamic-feed-fees-20261003/preview"}
Exit: 0

stdout:
```text
BASELINE_CONFIRMED: direct request -> no pre-payment fee/payer/receipt dialog
✔ baseline: dynamic handler directly requests payment with no fee confirmation (3.3374ms)
✔ fee is read live, never assumed zero when RPC fails (2.6202ms)
✔ token identity mismatch blocks quote (0.5726ms)
✔ fee changes require new confirmation before wallet (2.335ms)
✔ normal payer pays actual fee; approval and business tx have separate stages (7.9823ms)
✔ existing allowance does not request another approval (3.8563ms)
✔ fee changes after approval stop before charging (0.8682ms)
✔ insufficient balance, session switch, wallet rejection remain explicit (1.5186ms)
✔ broadcast timeout preserves tx hash and pending stage (2.1481ms)
✔ repriced transaction uses replacement receipt; cancelled tx is not resubmitted (6.5051ms)
✔ actual cost is receipt transfer, not current quoted price; unrelated transfers excluded (3.3506ms)
✔ volume rule is fenced by live implementation identity, unknown implementation not free (2.6115ms)
✔ read timeout is explicit and never requests a wallet (5.2833ms)
✔ actual payment JSX renders payer, live fee, gas, states and verified receipt (174.5126ms)
✔ page routes dynamic feed through guarded confirmation; initial/final hooks preserved (2.3409ms)
ℹ tests 15
ℹ suites 0
ℹ pass 15
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 690.7473

```
stderr:
```text

```

### git apply --check --directory=.tmp-deploy/dynamic-feed-fees-20261003/patch-rehearsal .tmp-deploy/dynamic-feed-fees-20261003/change.patch
Inputs/environment: {}
Exit: 0

stdout:
```text

```
stderr:
```text

```

### git apply --directory=.tmp-deploy/dynamic-feed-fees-20261003/patch-rehearsal .tmp-deploy/dynamic-feed-fees-20261003/change.patch
Inputs/environment: {}
Exit: 0

stdout:
```text

```
stderr:
```text

```

### tar -czf .tmp-deploy/dynamic-feed-fees-20261003/frontend.tgz -C .tmp-deploy/dynamic-feed-fees-20261003/stage/frontend/dist .
Inputs/environment: {}
Exit: 0

stdout:
```text

```
stderr:
```text

```

### tar -tzf .tmp-deploy/dynamic-feed-fees-20261003/frontend.tgz
Inputs/environment: {}
Exit: 0

stdout:
```text
./
./assets/
./index.html
./vite.svg
./assets/index-DPld5Xib.js
./assets/index-lJe6P0ql.css

```
stderr:
```text

```

### tar -czf .tmp-deploy/dynamic-feed-fees-20261003/modified.tgz frontend/src/pages/MyOrders.tsx test/FeedProtocol.test.ts test/VolumeBasedFeed.test.ts frontend/src/utils/dynamicFeedPayment.ts frontend/src/components/DynamicFeedPaymentDetails.tsx test/dynamic-feed-payment.test.cjs
Inputs/environment: {}
Exit: 0

stdout:
```text

```
stderr:
```text

```

### tar -tzf .tmp-deploy/dynamic-feed-fees-20261003/modified.tgz
Inputs/environment: {}
Exit: 0

stdout:
```text
frontend/src/pages/MyOrders.tsx
test/FeedProtocol.test.ts
test/VolumeBasedFeed.test.ts
frontend/src/utils/dynamicFeedPayment.ts
frontend/src/components/DynamicFeedPaymentDetails.tsx
test/dynamic-feed-payment.test.cjs

```
stderr:
```text

```

### powershell -NoProfile -File .tmp-deploy/dynamic-feed-fees-20261003/rollback.ps1 -Sandbox
Inputs/environment: {}
Exit: 0

stdout:
```text
LOCAL_ROLLBACK_VERIFIED: original dirty files restored; task additions removed; other work preserved

```
stderr:
```text

```

### powershell -NoProfile -File .tmp-deploy/dynamic-feed-fees-20261003/rollback.ps1
Inputs/environment: {}
Exit: 0

stdout:
```text
LOCAL_ROLLBACK_PREFLIGHT_OK

```
stderr:
```text

```

### E:\nodejs\node.exe .tmp-deploy/funding-ledger-20261003/remote.cjs pm2 list; sha256sum /opt/nst/app/frontend/assets/index-BtLcuTsL.js
Inputs/environment: {}
Exit: 0

stdout:
```text
┌────┬────────────────────────────┬─────────────┬─────────┬─────────┬──────────┬────────┬──────┬───────────┬──────────┬──────────┬──────────┬──────────┐
│ id │ name                       │ namespace   │ version │ mode    │ pid      │ uptime │ ↺    │ status    │ cpu      │ mem      │ user     │ watching │
├────┼────────────────────────────┼─────────────┼─────────┼─────────┼──────────┼────────┼──────┼───────────┼──────────┼──────────┼──────────┼──────────┤
│ 0  │ feedengine-backend         │ default     │ 1.0.0   │ fork    │ 612257   │ 2h     │ 1    │ online    │ 0%       │ 119.0mb  │ ubuntu   │ disabled │
│ 1  │ nst-initial-feed-keeper    │ default     │ N/A     │ fork    │ 920      │ 25D    │ 0    │ online    │ 0%       │ 87.4mb   │ ubuntu   │ disabled │
│ 2  │ nst-margin-keeper          │ default     │ N/A     │ fork    │ 388644   │ 8D     │ 2    │ online    │ 0%       │ 79.9mb   │ ubuntu   │ disabled │
└────┴────────────────────────────┴─────────────┴─────────┴─────────┴──────────┴────────┴──────┴───────────┴──────────┴──────────┴──────────┴──────────┘
e1aebec43d7f19dd0550046394058b98e568c8ee57e53ffe16c0cac3aae6f696  /opt/nst/app/frontend/assets/index-BtLcuTsL.js

```
stderr:
```text

```

### E:\nodejs\node.exe .tmp-deploy/upload-frontend-from-server-doc.js .tmp-deploy/dynamic-feed-fees-20261003/frontend.tgz
Inputs/environment: {}
Exit: 0

stdout:
```text
Uploading F:\Unstandardized_Products\NST\.tmp-deploy\dynamic-feed-fees-20261003\frontend.tgz -> /tmp/frontend.tgz
BACKUP=/opt/nst/app/frontend.backup-20261003-204829
/opt/nst/app/frontend/assets/index-DPld5Xib.js
/opt/nst/app/frontend/assets/index-lJe6P0ql.css
/opt/nst/app/frontend/index.html
/opt/nst/app/frontend/vite.svg

```
stderr:
```text
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful

```

### E:\nodejs\node.exe .tmp-deploy/funding-ledger-20261003/remote.cjs pm2 list
Inputs/environment: {}
Exit: 0

stdout:
```text
┌────┬────────────────────────────┬─────────────┬─────────┬─────────┬──────────┬────────┬──────┬───────────┬──────────┬──────────┬──────────┬──────────┐
│ id │ name                       │ namespace   │ version │ mode    │ pid      │ uptime │ ↺    │ status    │ cpu      │ mem      │ user     │ watching │
├────┼────────────────────────────┼─────────────┼─────────┼─────────┼──────────┼────────┼──────┼───────────┼──────────┼──────────┼──────────┼──────────┤
│ 0  │ feedengine-backend         │ default     │ 1.0.0   │ fork    │ 612257   │ 2h     │ 1    │ online    │ 0%       │ 115.5mb  │ ubuntu   │ disabled │
│ 1  │ nst-initial-feed-keeper    │ default     │ N/A     │ fork    │ 920      │ 25D    │ 0    │ online    │ 0%       │ 80.5mb   │ ubuntu   │ disabled │
│ 2  │ nst-margin-keeper          │ default     │ N/A     │ fork    │ 388644   │ 8D     │ 2    │ online    │ 0%       │ 78.5mb   │ ubuntu   │ disabled │
└────┴────────────────────────────┴─────────────┴─────────┴─────────┴──────────┴────────┴──────┴───────────┴──────────┴──────────┴──────────┴──────────┘

```
stderr:
```text

```

### powershell -NoProfile -File .tmp-deploy/dynamic-feed-fees-20261003/rollback-web.ps1
Inputs/environment: {}
Exit: 0

stdout:
```text
UPLOAD_OK
REMOTE_ROLLBACK_PREFLIGHT_OK /opt/nst/app/frontend.backup-20261003-204829 e1aebec43d7f19dd0550046394058b98e568c8ee57e53ffe16c0cac3aae6f696

```
stderr:
```text

```
