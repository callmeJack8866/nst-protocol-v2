# 动态喂价发布验证

## 结果
- 新增 tier ID 3：仅 BSC Testnet、动态喂价、1 人参与 / 1 人共识、1 USDT。
- 二次确认显示实际费用、付款钱包、扣费时点及 Gas；第一次点击与取消均不请求钱包。
- 喂价记录合并成交对应的初始回传价格，校验订单、价格、回传时间及最近接受报价事件，排除旧重报周期；初始与最新动态记录同时可见。
- 158 项本地测试通过；另有 3 项主网禁用测试通过，1 项正向测试按环境跳过。
- 线上合约升级回执 status=1，当前代码与编译字节码一致；网页 7 个资源 HTTP 200 且字节一致；后端 /health 为 ok。
- 原三个档位链上实际为 1/1，费用 3 / 5 / 8 USDT，本次不改变；页面同时显示名义档位与实际链上测试配置。
- 后端全量源码类型检查原有 6 项诊断，修改前后完全相同；本次 helper 类型检查和 3 个运行文件语法检查通过，部署为保留原运行文件的窄增量。
- 浏览器组件交互预览通过；线上页面浏览器观察超时。未发送用户钱包喂价交易，线上业务扣费和回传待用户实测。

## 线上证据
升级交易：0xb45506344066df85bdbaf314e493604bd48177b4d003d5bd6bbf7558a3bc28f9
原实现：0xe77A1391A8b376405E12Ff7363f76e9D171FeFe8
新实现：0xb28614acdAD300363ce38489bb5C0D9317091066
代理：0xB6aF3ED86D1eC09A1724CfffB464bF1CBFb5E498
网页入口：/nst/assets/index-D-wd4pxZ.js
网页备份：/opt/nst/app/frontend.backup-20261013-232111
后端备份：/opt/feedengine/backups/nst-dynamic-20261013-1791904038

## 原始命令、输入、逐字输出与退出状态

### frontend-tests
```json
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    "--test",
    "test/dynamic-feed-payment.test.cjs",
    "test/dynamic-feed-enhancements.test.cjs"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "inputs": {},
  "exit": 0
}
```
stdout：
```text
BASELINE_CONFIRMED first final click invokes payment directly; returned initial Feed absent from holding history when no FeedProtocol request exists
✔ only BSC Testnet offers 1/1; the original tier ids remain 0,1,2 (1.2823ms)
✔ tier change requires renewed confirmation even if the fee is unchanged (0.3755ms)
✔ second confirmation displays actual fee, payer, order, 1/1 test limit and Gas (6.6667ms)
✔ cancel and final confirm are independent callbacks; hidden dialog invokes nothing (0.377ms)
✔ real first button opens a snapshot dialog, does not call wallet/payment (105.9263ms)
✔ returned price before seller confirmation is added; not confused with latest dynamic price (0.4828ms)
✔ existing real initial request is marked, not duplicated; actual counts retained (0.1977ms)
✔ previous refused/requoted cycle, even at same price, is excluded (0.1355ms)
✔ wrong order, wrong price, missing or unreturned evidence never creates initial history (0.2754ms)
✔ latest dynamic plus trade initial are both visible by default; unknown nodes not invented (2.2299ms)
✔ choices display chain fees and disable unavailable configuration (1.659ms)
✔ backend creates dynamic tasks from on-chain tier and leaves non-dynamic defaults/idempotency intact (7.941ms)
✔ baseline reproduced direct final click and missing returned-price merge (6.4476ms)
BASELINE_CONFIRMED: direct request -> no pre-payment fee/payer/receipt dialog
✔ baseline: dynamic handler directly requests payment with no fee confirmation (4.7787ms)
✔ fee is read live, never assumed zero when RPC fails (2.4711ms)
✔ token identity mismatch blocks quote (0.6382ms)
✔ fee changes require new confirmation before wallet (0.9128ms)
✔ normal payer pays actual fee; approval and business tx have separate stages (8.6757ms)
✔ existing allowance does not request another approval (3.7587ms)
✔ fee changes after approval stop before charging (0.8332ms)
✔ insufficient balance, session switch, wallet rejection remain explicit (1.7863ms)
✔ broadcast timeout preserves tx hash and pending stage (2.6379ms)
✔ repriced transaction uses replacement receipt; cancelled tx is not resubmitted (6.6411ms)
✔ actual cost is receipt transfer, not current quoted price; unrelated transfers excluded (3.3787ms)
✔ volume rule is fenced by live implementation identity, unknown implementation not free (2.4431ms)
✔ read timeout is explicit and never requests a wallet (4.7428ms)
✔ actual payment JSX renders payer, live fee, gas, states and verified receipt (173.3264ms)
✔ page routes dynamic feed through guarded confirmation; initial/final hooks preserved (2.1551ms)
ℹ tests 28
ℹ suites 0
ℹ pass 28
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1250.2231

```
stderr：
```text
(empty)
```

### stage-tests-final-corrected
```json
{
  "command": "E:/nodejs/node.exe",
  "args": [
    "--test",
    "test/dynamic-feed-payment.test.cjs",
    "test/dynamic-feed-enhancements.test.cjs"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "inputs": {
    "FEED_SOURCE_PREFIX": ".tmp-deploy/dynamic-feed-20261013/stage/"
  },
  "exit": 0
}
```
stdout：
```text
BASELINE_CONFIRMED first final click invokes payment directly; returned initial Feed absent from holding history when no FeedProtocol request exists
✔ only BSC Testnet offers 1/1; the original tier ids remain 0,1,2 (1.2949ms)
✔ tier change requires renewed confirmation even if the fee is unchanged (0.3857ms)
✔ second confirmation displays actual fee, payer, order, 1/1 test limit and Gas (6.5676ms)
✔ cancel and final confirm are independent callbacks; hidden dialog invokes nothing (0.3101ms)
✔ real first button opens a snapshot dialog, does not call wallet/payment (103.7644ms)
✔ returned price before seller confirmation is added; not confused with latest dynamic price (0.39ms)
✔ existing real initial request is marked, not duplicated; actual counts retained (0.1907ms)
✔ previous refused/requoted cycle, even at same price, is excluded (0.1385ms)
✔ wrong order, wrong price, missing or unreturned evidence never creates initial history (0.1819ms)
✔ latest dynamic plus trade initial are both visible by default; unknown nodes not invented (2.0026ms)
✔ choices display chain fees and disable unavailable configuration (1.7671ms)
✔ backend creates dynamic tasks from on-chain tier and leaves non-dynamic defaults/idempotency intact (14.4354ms)
✔ baseline reproduced direct final click and missing returned-price merge (6.343ms)
BASELINE_CONFIRMED: direct request -> no pre-payment fee/payer/receipt dialog
✔ baseline: dynamic handler directly requests payment with no fee confirmation (9.9516ms)
✔ fee is read live, never assumed zero when RPC fails (2.3825ms)
✔ token identity mismatch blocks quote (0.5596ms)
✔ fee changes require new confirmation before wallet (0.8529ms)
✔ normal payer pays actual fee; approval and business tx have separate stages (8.4534ms)
✔ existing allowance does not request another approval (4.1503ms)
✔ fee changes after approval stop before charging (0.9266ms)
✔ insufficient balance, session switch, wallet rejection remain explicit (1.6343ms)
✔ broadcast timeout preserves tx hash and pending stage (2.2521ms)
✔ repriced transaction uses replacement receipt; cancelled tx is not resubmitted (5.6084ms)
✔ actual cost is receipt transfer, not current quoted price; unrelated transfers excluded (3.4068ms)
✔ volume rule is fenced by live implementation identity, unknown implementation not free (2.6879ms)
✔ read timeout is explicit and never requests a wallet (4.8973ms)
✔ actual payment JSX renders payer, live fee, gas, states and verified receipt (218.574ms)
✔ page routes dynamic feed through guarded confirmation; initial/final hooks preserved (3.9033ms)
ℹ tests 28
ℹ suites 0
ℹ pass 28
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1198.7175

```
stderr：
```text
(empty)
```

### regressions
```json
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    "--test",
    "test/quote-template.test.cjs",
    "test/quote-condition-design.test.cjs",
    "test/quote-collapse.test.cjs",
    "test/quote-selection-lifecycle.test.mjs",
    "test/seller-quote-lifecycle.test.mjs",
    "test/seller-quote-history.test.mjs",
    "test/buyer-hall-quotes.test.cjs",
    "test/dynamic-risk-ui.test.cjs",
    "test/option-buyer-margin.test.cjs"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "inputs": {},
  "exit": 0
}
```
stdout：
```text
BASELINE_CONFIRMED independent counter/detail reads; nonowner hides quote records without identifying owner wallet
READ_ONLY_LIVE_SAMPLE block=134787098 quoteId=127 capacity=0/5 expired=true broadcast=false
✔ baseline reproduces missing owner-wallet explanation and independent count/detail state (3.1203ms)
✔ unsigned: no chain quote => zero capacity (0.348ms)
✔ approval-pending: no chain quote => zero capacity (0.1711ms)
✔ wallet-rejected: no chain quote => zero capacity (0.1778ms)
✔ unmined: no chain quote => zero capacity (0.1339ms)
✔ reverted: no chain quote => zero capacity (0.0848ms)
✔ confirmed active quote counts and appears to buyer before buyer signature (1.0199ms)
✔ expiry boundary, cancellation, rejection, acceptance and invalid drafts do not count (0.3125ms)
✔ seller sees own quote only; other/unconnected wallets see no private quotes (0.2701ms)
✔ new detail snapshot wins over delayed hall refresh (0.3527ms)
✔ read failure retains verified records with explicit error, then successful retry replaces both (0.2341ms)
✔ actual page JSX: buyer sees 1/5 and full confirmed quote before accepting (256.9644ms)
✔ actual page JSX: unsigned quote does not produce ghost 1/5 (91.3732ms)
✔ actual page JSX: wrong wallet has role explanation and switch entry, no other quote values (68.7018ms)
✔ actual page JSX: own seller quote visible; failed read displays unknown capacity and disables accept (164.9343ms)
✔ page guards session changes and uses shared snapshot, not local optimistic count (1.9093ms)
✔ live order #219 sample is a mined quote, currently expired; no transaction broadcast (0.5081ms)
✔ frontend ABI exactly matches the contract tuple and decodes real #216 response (3.4441ms)
✔ malformed, unknown-code or wrong-side snapshot throws instead of defaulting to normal (0.7698ms)
✔ price, margin, status and deadline changes invalidate stale reader data (0.3139ms)
✔ risk reads time out and can be retried; late completion does not become current data (3.6033ms)
✔ buyer: locked 10, risk 3.97%, zero additions, deficit and minimum distinct (26.1053ms)
✔ seller: locked 10, risk 3.97%, zero additions, deficit and minimum distinct (3.6854ms)
✔ reader failure has explicit alert and retry, no guessed normal/added state, no risk percentage (2.2538ms)
✔ successful retry replaces error; 13 USDT pending state does not assert that a deposit occurred (6.8613ms)
✔ latest #216 price 8.00 risk 0% is liquidation, not a forced margin-call deposit button (0.9133ms)
✔ read hook records per-order failures, pins order and both readers to one block, and wires retry (0.4767ms)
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
✔ test\option-buyer-margin.test.cjs (679.8551ms)
BASELINE_COLLAPSE_CONFIRMED: no master toggle; six summary tiles always visible; modified master hides details, retains four summary fields
✔ master expanded=true: four-field summary persists; details visibility follows flag (14.5635ms)
✔ master expanded=false: four-field summary persists; details visibility follows flag (0.8674ms)
✔ master toggle expanded=true: label, accessibility, one callback and no bubbling (0.3086ms)
✔ master toggle expanded=false: label, accessibility, one callback and no bubbling (0.131ms)
✔ seller trade information owns its collapse button and price-decision controls (29.7729ms)
✔ buyer trade panel keeps existing non-collapsible behavior (1.149ms)
✔ real page wiring covers submitted and public seller quote cards with account/chain scoped state (3.4557ms)
✔ baseline lacked master collapse and always rendered six summary tiles (3.6544ms)
BASELINE_CONFIRMED: pending quote displays lifecycle label and per-quote status table; modified decision area is blank
✔ unacted/nondecision quote status 0: blank decision area (11.1475ms)
✔ unacted/nondecision quote status 3: blank decision area (0.5792ms)
✔ unacted/nondecision quote status 4: blank decision area (0.4925ms)
✔ unacted/nondecision quote status -1: blank decision area (0.4556ms)
✔ unacted/nondecision quote status 9: blank decision area (0.6038ms)
✔ unacted/nondecision quote status NaN: blank decision area (0.5832ms)
✔ confirmed status 1: exact result and library icon (1.1494ms)
✔ confirmed status 2: exact result and library icon (0.5879ms)
✔ both buyer and seller share identical row frame, metrics and status (1.7922ms)
✔ selected quote border and single four-column trade panel (2.801ms)
✔ page integration preserves gating, details, and conditional trade information (3.5487ms)
✔ baseline pending quote incorrectly displays its lifecycle badge/status cells (3.2369ms)
▶ buyer quote selection lifecycle
  ✔ does not count cancelled, rejected, or expired quotes against capacity (1.555ms)
  ✔ keeps all active quotes actionable before selection (0.4382ms)
  ✔ locks non-selected quotes while the selected quote waits for initial Feed (1.3223ms)
  ✔ restores an active alternative when the order returns to quoting (0.2219ms)
  ✔ marks non-selected quotes after the selected quote becomes a live holding (0.2481ms)
  ✔ uses the accepted quote phase for the parent buyer order card (0.1545ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 0 (0.2813ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 1 (0.1669ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 2 (0.2135ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 3 (0.2782ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 4 (0.124ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 5 (0.0892ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 6 (0.1334ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 7 (0.1784ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 8 (0.2226ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 9 (0.1527ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 10 (0.0796ms)
  ✔ keeps an accepted quote accepted after its former quote deadline (0.1599ms)
  ✔ does not describe an active but expired alternative as waiting (0.1032ms)
  ✔ exposes accepted quote terms from Feed waiting through the live trade (0.1243ms)
✔ buyer quote selection lifecycle (8.2366ms)
✔ one shared three-line heading: actions at right, number only once, metadata together (7.0838ms)
✔ seller terms: four real metrics, one details control, no duplicate title/status (0.9774ms)
✔ price 6.8 CNY: numerical precision and separate currency (18.0132ms)
✔ price 0.0001 CNY: numerical precision and separate currency (0.9742ms)
✔ price 65000 CNY: numerical precision and separate currency (0.965ms)
✔ missing initial price has placeholder, no invented provenance (0.6606ms)
✔ parameter comparison really sits inside the explicit details gate (8.8646ms)
✔ no extra progress panels inside inquiry and quoting templates; retry banner remains while active (7.5316ms)
✔ default-expanded modules collapse on their very first click (0.431ms)
✔ quote decision controls preserve permissions and rejection is left of acceptance (0.3847ms)
✔ visible count = valid pending plus selected, rejected/cancelled/expired excluded (15.0747ms)
✔ quote ordinal remains chronological after selection, does not reorder accepted quote first (11.8483ms)
✔ Feed source/time come from verified returned event, not request initiation time (0.4538ms)
✔ geometry uses same row frames, spacing and responsive wrap without redesigning colors (3.5013ms)
▶ seller quote history selection
  ✔ uses the latest re-quote instead of an earlier cancelled quote (0.9059ms)
  ✔ supports tuple-indexed quote results returned by ethers (0.2162ms)
  ✔ finds every order quoted by the seller without duplicate order ids (0.9146ms)
✔ seller quote history selection (3.1353ms)
▶ seller quote transaction and feed lifecycle
  ✔ has not started feeding before the buyer chooses the quote (1.9379ms)
  ✔ waits for Feed after the buyer chooses the quote (0.2808ms)
  ✔ enables the seller decision only after Feed writes a valid initial price (0.2025ms)
  ✔ marks an unselected seller quote as temporarily locked during another quote feed flow (0.2378ms)
  ✔ does not treat a matched order without a written price as feed-complete (0.1737ms)
  ✔ keeps a rejected quote out of the feed flow (0.2137ms)
  ✔ keeps the completed initial price visible but disables seller decisions after LIVE (1.4218ms)
  ✔ allows a cancelled, rejected, or expired seller quote to be replaced while the buyer inquiry is open (0.2601ms)
  ✔ does not allow re-quoting an active quote or a closed buyer inquiry (0.1627ms)
✔ seller quote transaction and feed lifecycle (6.5564ms)
ℹ tests 94
ℹ suites 3
ℹ pass 94
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1194.3468

```
stderr：
```text
(empty)
```

### contract-tests
```json
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    "node_modules/hardhat/internal/cli/cli.js",
    "test",
    "--config",
    ".tmp-deploy/dynamic-feed-20261013/hardhat.config.ts",
    "test/FeedTestTier.test.ts",
    "test/FeedProtocol.test.ts"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "inputs": {},
  "exit": 0
}
```
stdout：
```text
Compiled 1 Solidity file successfully (evm target: shanghai).


  BSC Testnet dynamic 1/1 tier
    √ keeps old enum values and all three tier configurations unchanged (874ms)
    √ requires admin, exactly 1/1 and 1 USDT, and BSC Testnet (87ms)
    √ one real submission finalizes, updates price, pays exactly 1 USDT; duplicate request/callback blocked (99ms)
    √ rejects unconfigured 1/1 and non-dynamic uses (91ms)

  FeedProtocol
    部署
DYNAMIC_FEE_CONTRACT_OK payer=buyer fee=3.0 receiptTransfers=1 duplicateFee=0
DYNAMIC_FEE_CONTRACT_OK payer=seller fee=3.0 receiptTransfers=1 duplicateFee=0
      √ dynamic service fee is charged to the initiator only, receipt matches fee and duplicate request cannot charge twice (521ms)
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
      √ 5 个喂价员提交后自动 finalize，中位数正确 (42ms)
      √ 偶数个提交取平均中位数 (41ms)
      √ emit FeedSubmitted 和 FeedFinalized 事件
      √ 重复提交 revert
      √ price=0 revert
    喂价拒绝
      √ 活跃喂价员可以拒绝，计入 rejectedFeeds
      √ 3 提交 + 2 拒绝 → 所有人响应后自动 finalize（满足 effectiveFeeds=3） (44ms)
      √ 2 提交 + 3 拒绝 → 有效报价不足 → emit FeedFinalizeSkipped，请求保持 un-finalized
      √ reject 也计入 submittedCount
    finalizeFeed 安全加固
      √ deadline 前外部调用 finalizeFeed 被拒绝
      √ 有效报价数不足 effectiveFeeds 时 finalize 被拒绝
      √ deadline 后且满足门槛可以 finalize (45ms)
    Finalize → OptionsCore 回调
      √ allows the official operator to settle an expired external consensus (73ms)
      √ finalizes active feeder consensus and updates the order (52ms)
      √ 初始喂价完成后 OptionsCore 订单状态变为 LIVE (43ms)
    Seller final feed margin grace
      √ records a charged failed final feed when seller margin is insufficient (55ms)
      √ blocks buyer final feed during seller top-up grace and allows it after timeout (66ms)
      √ blocks final feed requests while a margin-call countdown is active (50ms)
    Feed failure rollback
      √ marks a final feed as failed and rolls the order back to LIVE (61ms)
      √ marks an initial feed as failed and rolls the order back to MATCHED (43ms)


  36 passing (3s)


```
stderr：
```text
(empty)
```

### mainnet-guard-final
```json
{
  "command": "E:/nodejs/node.exe",
  "args": [
    "node_modules/hardhat/internal/cli/cli.js",
    "test",
    "--no-compile",
    "--config",
    ".tmp-deploy/dynamic-feed-20261013/hardhat.config.ts",
    "test/FeedTestTier.test.ts"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "inputs": {
    "TEST_CHAIN_ID": "56"
  },
  "exit": 0
}
```
stdout：
```text


  BSC Testnet dynamic 1/1 tier
    √ keeps old enum values and all three tier configurations unchanged (979ms)
    √ requires admin, exactly 1/1 and 1 USDT, and BSC Testnet (94ms)
    - one real submission finalizes, updates price, pays exactly 1 USDT; duplicate request/callback blocked
    √ rejects unconfigured 1/1 and non-dynamic uses (89ms)


  3 passing (1s)
  1 pending


```
stderr：
```text
(empty)
```

### root-typecheck-final
```json
{
  "command": "E:/nodejs/node.exe",
  "args": [
    "frontend/node_modules/typescript/bin/tsc",
    "-b",
    "frontend/tsconfig.json"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "inputs": {},
  "exit": 0
}
```
stdout：
```text
(empty)
```
stderr：
```text
(empty)
```

### stage-typecheck
```json
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    "frontend/node_modules/typescript/bin/tsc",
    "-b",
    ".tmp-deploy/dynamic-feed-20261013/stage/frontend/tsconfig.json"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "inputs": {},
  "exit": 0
}
```
stdout：
```text
(empty)
```
stderr：
```text
(empty)
```

### stage-build
```json
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    "frontend/node_modules/vite/bin/vite.js",
    "build",
    ".tmp-deploy/dynamic-feed-20261013/stage/frontend"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "inputs": {},
  "exit": 0
}
```
stdout：
```text
vite v7.3.0 building client environment for production...
transforming...
✓ 307 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                            0.47 kB │ gzip:   0.30 kB
dist/assets/index-CI7QrymU.css           106.78 kB │ gzip:  17.14 kB
dist/assets/PhCircle-Bl4O7lLB.js           1.90 kB │ gzip:   0.89 kB
dist/assets/PhCaretDown-ddSjwcwm.js        1.94 kB │ gzip:   0.96 kB
dist/assets/PhCheckCircle-C_i-3asS.js      2.67 kB │ gzip:   1.13 kB
dist/assets/PhXCircle-DhIu27cf.js          3.02 kB │ gzip:   1.19 kB
dist/assets/property-CnFDNXw5.js          17.20 kB │ gzip:   6.41 kB
dist/assets/index-D-wd4pxZ.js          1,232.00 kB │ gzip: 366.65 kB
✓ built in 18.08s

```
stderr：
```text
Browserslist: browsers data (caniuse-lite) is 10 months old. Please run:
  npx update-browserslist-db@latest
  Why you should do it regularly: https://github.com/browserslist/update-db#readme

(!) Some chunks are larger than 500 kB after minification. Consider:
- Using dynamic import() to code-split the application
- Use build.rollupOptions.output.manualChunks to improve chunking: https://rollupjs.org/configuration-options/#output-manualchunks
- Adjust chunk size limit for this warning via build.chunkSizeWarningLimit.

```

### backend-helper-typecheck
```json
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    "frontend/node_modules/typescript/bin/tsc",
    "--noEmit",
    "--strict",
    "--target",
    "ES2022",
    "--module",
    "commonjs",
    "--skipLibCheck",
    "--esModuleInterop",
    ".tmp-deploy/dynamic-feed-20261013/backend-stage/src/services/nst-dynamic-tier.ts"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "inputs": {},
  "exit": 0
}
```
stdout：
```text
(empty)
```
stderr：
```text
(empty)
```

### backend-build
```json
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    ".tmp-deploy/dynamic-feed-20261013/backend-build.cjs"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "inputs": {},
  "exit": 0
}
```
stdout：
```text
BACKEND_RUNTIME_SCOPE_VERIFIED exactly additive dynamic-only tier read; existing runtime byte-equivalent after stripping additions

```
stderr：
```text
(empty)
```

### backend-package
```json
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    ".tmp-deploy/dynamic-feed-20261013/backend-package.cjs"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "inputs": {},
  "exit": 0
}
```
stdout：
```text
BACKEND_PACKAGE_VERIFIED files=6 runtime=3 source=3 noEnvOrOtherRoutes

```
stderr：
```text
(empty)
```

### pack
```json
{
  "command": "E:/nodejs/node.exe",
  "args": [
    ".tmp-deploy/dynamic-feed-20261013/pack.cjs"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "inputs": {},
  "exit": 0
}
```
stdout：
```text
DYNAMIC_PACKAGE_VERIFIED /nst/assets/index-D-wd4pxZ.js files=13 stageScope=5 pendingFinanceChangesExcluded=true

```
stderr：
```text
(empty)
```

### rehearsal
```json
{
  "command": "E:/nodejs/node.exe",
  "args": [
    ".tmp-deploy/dynamic-feed-20261013/rehearse.cjs"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "inputs": {},
  "exit": 0
}
```
stdout：
```text
PATCH_REPLAY_ROLLBACK_ARCHIVES_REOPENED_VERIFIED files=13 reopenedTests=28

```
stderr：
```text
(empty)
```

### chain-audit-command
```json
{
  "command": "E:/nodejs/node.exe",
  "args": [
    "node_modules/hardhat/internal/cli/cli.js",
    "run",
    "--no-compile",
    "--network",
    "bscTestnet",
    "--config",
    ".tmp-deploy/dynamic-feed-20261013/hardhat.config.ts",
    ".tmp-deploy/dynamic-feed-20261013/audit-chain.ts"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "inputs": {},
  "exit": 0
}
```
stdout：
```text
CHAIN_UPGRADE_RECEIPT_VERIFIED 0xb45506344066df85bdbaf314e493604bd48177b4d003d5bd6bbf7558a3bc28f9 old=0xe77A1391A8b376405E12Ff7363f76e9D171FeFe8 new=0xb28614acdAD300363ce38489bb5C0D9317091066 runtimeMatches=true fee=1USDT oldTiersUnchanged=true

```
stderr：
```text
(empty)
```

### backend-publication
```json
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    ".tmp-deploy/dynamic-feed-20261013/backend-release.cjs"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "inputs": {},
  "exit": 0
}
```
stdout：
```text
DYNAMIC_BACKEND_PUBLISHED /opt/feedengine/backups/nst-dynamic-20261013-1791904038 files=6 keepersUnchanged=true

```
stderr：
```text
(empty)
```

### backend-health
```json
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    "F:\\Unstandardized_Products\\NST\\.tmp-deploy\\funding-ledger-20261003\\remote.cjs",
    "curl -fsS --max-time 15 http://127.0.0.1:3001/health"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "inputs": {},
  "exit": 0
}
```
stdout：
```text
{"status":"ok","timestamp":"2026-10-13T15:21:09.405Z","services":{"redis":{"connected":true,"latency":3}}}
```
stderr：
```text
(empty)
```

### publication
```json
{
  "command": "E:/nodejs/node.exe",
  "args": [
    ".tmp-deploy/dynamic-feed-20261013/release.cjs"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "inputs": {},
  "exit": 0
}
```
stdout：
```text
DYNAMIC_WEB_PUBLISHED_VERIFIED /nst/assets/index-D-wd4pxZ.js assets=7 servicesUnchanged=true userOrderBroadcast=false

```
stderr：
```text
(empty)
```

### rollback-local-preflight
```json
{
  "command": "powershell.exe",
  "args": [
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    ".tmp-deploy/dynamic-feed-20261013/rollback.ps1"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "inputs": {},
  "exit": 0
}
```
stdout：
```text
LOCAL_ROLLBACK_PREFLIGHT_OK

```
stderr：
```text
(empty)
```

### rollback-remote-command
```json
{
  "command": "E:/nodejs/node.exe",
  "args": [
    ".tmp-deploy/dynamic-feed-20261013/rollback-remote.cjs"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "inputs": {},
  "exit": 0
}
```
stdout：
```text
UPLOAD_OK
UPLOAD_OK
BACKEND_ROLLBACK_HASHES_VERIFIED files=6
REMOTE_WEB_BACKEND_ROLLBACK_PREFLIGHT_OK

```
stderr：
```text
(empty)
```

### rollback-chain-preflight
```json
{
  "command": "E:/nodejs/node.exe",
  "args": [
    "node_modules/hardhat/internal/cli/cli.js",
    "run",
    "--no-compile",
    "--network",
    "bscTestnet",
    "--config",
    ".tmp-deploy/dynamic-feed-20261013/hardhat.config.ts",
    ".tmp-deploy/dynamic-feed-20261013/rollback-chain.ts"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "inputs": {},
  "exit": 0
}
```
stdout：
```text
CHAIN_ROLLBACK_PREFLIGHT_OK noNewRequests=true noTransactionSent=true

```
stderr：
```text
(empty)
```

### backend-baseline-typecheck
```json
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    "frontend/node_modules/typescript/bin/tsc",
    "-p",
    ".tmp-deploy/dynamic-feed-20261013/backend-baseline/tsconfig.json",
    "--noEmit"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "inputs": {},
  "exit": 2
}
```
stdout：
```text
.tmp-deploy/dynamic-feed-20261013/backend-baseline/src/controllers/order.controller.ts(5,10): error TS2305: Module '"../services/consensus.service"' has no exported member 'ExternalSettlementPendingError'.
.tmp-deploy/dynamic-feed-20261013/backend-baseline/src/controllers/order.controller.ts(17,8): error TS2307: Cannot find module '../services/qualification.service' or its corresponding type declarations.
.tmp-deploy/dynamic-feed-20261013/backend-baseline/src/controllers/order.controller.ts(22,8): error TS2307: Cannot find module '../services/order-expiry.service' or its corresponding type declarations.
.tmp-deploy/dynamic-feed-20261013/backend-baseline/src/controllers/order.controller.ts(447,59): error TS7006: Parameter 's' implicitly has an 'any' type.
.tmp-deploy/dynamic-feed-20261013/backend-baseline/src/controllers/order.controller.ts(756,35): error TS18046: 'error' is of type 'unknown'.
.tmp-deploy/dynamic-feed-20261013/backend-baseline/src/services/source-participant.service.ts(1,10): error TS2305: Module '"./blockchain.service"' has no exported member 'getNstFeedProtocolContract'.

```
stderr：
```text
(empty)
```

### backend-modified-typecheck
```json
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    "frontend/node_modules/typescript/bin/tsc",
    "-p",
    ".tmp-deploy/dynamic-feed-20261013/backend-stage/tsconfig.json",
    "--noEmit"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "inputs": {},
  "exit": 2
}
```
stdout：
```text
.tmp-deploy/dynamic-feed-20261013/backend-stage/src/controllers/order.controller.ts(5,10): error TS2305: Module '"../services/consensus.service"' has no exported member 'ExternalSettlementPendingError'.
.tmp-deploy/dynamic-feed-20261013/backend-stage/src/controllers/order.controller.ts(17,8): error TS2307: Cannot find module '../services/qualification.service' or its corresponding type declarations.
.tmp-deploy/dynamic-feed-20261013/backend-stage/src/controllers/order.controller.ts(22,8): error TS2307: Cannot find module '../services/order-expiry.service' or its corresponding type declarations.
.tmp-deploy/dynamic-feed-20261013/backend-stage/src/controllers/order.controller.ts(447,59): error TS7006: Parameter 's' implicitly has an 'any' type.
.tmp-deploy/dynamic-feed-20261013/backend-stage/src/controllers/order.controller.ts(756,35): error TS18046: 'error' is of type 'unknown'.
.tmp-deploy/dynamic-feed-20261013/backend-stage/src/services/source-participant.service.ts(1,10): error TS2305: Module '"./blockchain.service"' has no exported member 'getNstFeedProtocolContract'.

```
stderr：
```text
(empty)
```

## 回滚与制品
源码补丁已实际重放并回滚，13 个源文件哈希恢复；修改源码、网页、后端归档均已重新解包检查。线上网页/后端及合约回滚只执行预检，未撤回发布。完整脚本和操作见 rollback.md。

## 已纠正的问题
发布包复测第一次因目录前缀缺少末尾斜杠退出 1，修正后 28 项全部通过（stage-tests-final-corrected.json）。升级脚本通过 deploymentTransaction() 读取附着代理交易不适配所用插件，现改用 deployTransaction；原实现地址读取发生缓存，chain-audit.json 使用未缓存读取、升级事件、交易 calldata 和回执重新核实实际升级结果。
