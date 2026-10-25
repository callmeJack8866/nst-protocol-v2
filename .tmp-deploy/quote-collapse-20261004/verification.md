# 报价中订单模块收起

## 修复和两种行为

- 基线没有右上角总收起状态，卖方提交报价的六项摘要始终显示。本次新增 collapsedQuoteCardIds，键为 chainId:wallet:orderId，报价卡片的 QuoteCardToggle 只控制前端展示。
- 展开：四项摘要和报价/成交信息可见，保留既有交易进度、参数对比、报价细节及角色权限。
- 收起：保留订单头/原操作按钮及方向、名义本金、报价时间、到期时间；其余报价/成交信息/交易进度隐藏，成交按钮不再可见、不可聚焦。提交报价及卖方公开报价两条真实页面分支共用 QuoteCardDetails。
- 我方报价和成交信息可独立收起；卖方初始价格接受/拒绝按钮属于成交信息区域。总收起使用 hidden wrapper，不卸载内部状态，因此反复收起/展开不重置已有成交面板折叠状态。
- 收起操作停止冒泡，只执行 UI callback；不会取消订单、报价，不签名，不发 USDT 交易，不更改链上状态。默认报价模块展开，买方询价的原行为保持。
- quoteStatus=1 才显示卖方成交面板，确认/拒绝成交仍沿用 busy 和 sellerDecisionReady，未放宽资金/合约规则。CNY 和真实喂价价格继续使用原读取规则，不复制截图示例价格/币种到真实订单。

## 验证和边界

- 新增 8 项折叠测试，上次 12 项样式/报价状态测试均通过；root/stage 各 20 项。基线和修改后行为的精确命令、输入、literal stdout/stderr/exit 见下方。
- 原回归：历史分类 root 23/stage 24、动态费用 15、保证金风险 10、买方免保证金 6 组，以及订单状态/资金/同步等 58 项通过。第 24 个历史测试复用前一任务链上只读样本，不声称本次新读链。
- root 和隔离 stage TypeScript/Vite 构建均成功，保留既有包体积/Browserslist 提示。隔离 scope 为 frontend/src/components/QuoteConditionRow.tsx, frontend/src/components/quoteConditions.css, frontend/src/pages/MyOrders.tsx。
- 浏览器证明（实际生产共享组件 + 明确 mock 状态）：{"collapsed":{"detailsVisible":false,"scrollWidth":849,"summary":["方向","名义本金","报价时间","到期时间"],"summaryHeight":60,"tradeVisible":false,"viewport":864},"tradeDecisionHidden":true,"independentPanel":true,"innerStateRetained":true,"mobile":{"scrollWidth":375,"viewport":390},"console":[]}。参数/两个面板分别展开收起、master 反复切换、移动端无横向溢出均检查；没有 real-wallet 交易。
- 参考/实现图放在同次比较中，报告 design-qa.md scoped quote-collapse final result passed。此前持仓 QA 状态、真实页原 metadata 和业务进度均保留，不声称整页像素等价或完整已连接钱包业务验收。
- 在线 /nst/assets/index-BH8uEP_7.js，SHA256 909a12f4f88262d5be26c4e78ec562ccc7c68c8f2f68a7bed61dc10d4d217762；所有 6 个 JS/CSS HTTP 200 并与 stage 逐字节一致。备份 /opt/nst/app/frontend.backup-20261004-154727。Backend/keeper PID 未变，没有升级合约或重启后台。
- patch git apply --check/重放通过；本地沙盒回滚恢复本次前所有原始脏文件及报告，真实工作区保留修复；远端仅回滚预检，未撤销发布。

## 四类产物

- 修改网页包 F:\Unstandardized_Products\NST\.tmp-deploy\quote-collapse-20261004\frontend.tgz；修改源码包 F:\Unstandardized_Products\NST\.tmp-deploy\quote-collapse-20261004\modified.tgz。源码包可能包含本来已有的脏改动，线上只用 stage 构建。
- 增量 diff F:\Unstandardized_Products\NST\.tmp-deploy\quote-collapse-20261004\change.patch；hash manifest F:\Unstandardized_Products\NST\.tmp-deploy\quote-collapse-20261004\files.json。
- 验证记录 F:\Unstandardized_Products\NST\.tmp-deploy\quote-collapse-20261004\verification.md，commands.json 与 final-commands.json 存放精确命令输入、退出状态和原文输出。
- runnable rollback：powershell -NoProfile -File F:\Unstandardized_Products\NST\.tmp-deploy\quote-collapse-20261004\rollback.ps1 -Apply 恢复本地本次前状态；powershell -NoProfile -File F:\Unstandardized_Products\NST\.tmp-deploy\quote-collapse-20261004\rollback-web.ps1 -Apply 恢复 /opt/nst/app/frontend.backup-20261004-154727（先保留当前网页副本）。不带 -Apply 是预检，已执行。
- 本地交互预览 http://127.0.0.1:43405 保留；expanded.png / collapsed.png / collapsed-card.png / independent-panels.png / mobile.png 为组件 mock 截图，不是链上验收记录。

## 精确命令、输入、输出及退出状态

### E:\nodejs\node.exe --test test/quote-collapse.test.cjs test/quote-condition-design.test.cjs
Inputs: {}
Exit: 0

stdout:
```text
BASELINE_COLLAPSE_CONFIRMED: no master toggle; six summary tiles always visible; modified master hides details, retains four summary fields
✔ master expanded=true: four-field summary persists; details visibility follows flag (7.2011ms)
✔ master expanded=false: four-field summary persists; details visibility follows flag (0.6071ms)
✔ master toggle expanded=true: label, accessibility, one callback and no bubbling (0.2577ms)
✔ master toggle expanded=false: label, accessibility, one callback and no bubbling (0.127ms)
✔ seller trade information owns its collapse button and price-decision controls (1.2265ms)
✔ buyer trade panel keeps existing non-collapsible behavior (0.5249ms)
✔ real page wiring covers submitted and public seller quote cards with account/chain scoped state (2.0672ms)
✔ baseline lacked master collapse and always rendered six summary tiles (2.2538ms)
BASELINE_CONFIRMED: pending quote displays lifecycle label and per-quote status table; modified decision area is blank
✔ unacted/nondecision quote status 0: blank decision area (5.8868ms)
✔ unacted/nondecision quote status 3: blank decision area (0.2803ms)
✔ unacted/nondecision quote status 4: blank decision area (0.2392ms)
✔ unacted/nondecision quote status -1: blank decision area (0.2682ms)
✔ unacted/nondecision quote status 9: blank decision area (0.2481ms)
✔ unacted/nondecision quote status NaN: blank decision area (0.2897ms)
✔ confirmed status 1: exact result and library icon (0.7983ms)
✔ confirmed status 2: exact result and library icon (0.3003ms)
✔ both buyer and seller share identical row frame, metrics and status (1.3175ms)
✔ selected quote border and single four-column trade panel (3.6551ms)
✔ page integration preserves gating, details, and conditional trade information (2.415ms)
✔ baseline pending quote incorrectly displays its lifecycle badge/status cells (2.2625ms)
ℹ tests 20
ℹ suites 0
ℹ pass 20
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 418.4195

```
stderr:
```text

```

### E:\nodejs\node.exe --test test/quote-collapse.test.cjs test/quote-condition-design.test.cjs
Inputs: {"QUOTE_SOURCE_PREFIX":".tmp-deploy/quote-collapse-20261004/stage/"}
Exit: 0

stdout:
```text
BASELINE_COLLAPSE_CONFIRMED: no master toggle; six summary tiles always visible; modified master hides details, retains four summary fields
✔ master expanded=true: four-field summary persists; details visibility follows flag (7.2697ms)
✔ master expanded=false: four-field summary persists; details visibility follows flag (0.6733ms)
✔ master toggle expanded=true: label, accessibility, one callback and no bubbling (0.3232ms)
✔ master toggle expanded=false: label, accessibility, one callback and no bubbling (0.1311ms)
✔ seller trade information owns its collapse button and price-decision controls (1.177ms)
✔ buyer trade panel keeps existing non-collapsible behavior (0.5055ms)
✔ real page wiring covers submitted and public seller quote cards with account/chain scoped state (2.1727ms)
✔ baseline lacked master collapse and always rendered six summary tiles (3.8409ms)
BASELINE_CONFIRMED: pending quote displays lifecycle label and per-quote status table; modified decision area is blank
✔ unacted/nondecision quote status 0: blank decision area (5.8763ms)
✔ unacted/nondecision quote status 3: blank decision area (0.2395ms)
✔ unacted/nondecision quote status 4: blank decision area (0.233ms)
✔ unacted/nondecision quote status -1: blank decision area (0.2436ms)
✔ unacted/nondecision quote status 9: blank decision area (0.2582ms)
✔ unacted/nondecision quote status NaN: blank decision area (0.2621ms)
✔ confirmed status 1: exact result and library icon (0.7354ms)
✔ confirmed status 2: exact result and library icon (0.294ms)
✔ both buyer and seller share identical row frame, metrics and status (1.3188ms)
✔ selected quote border and single four-column trade panel (2.6575ms)
✔ page integration preserves gating, details, and conditional trade information (2.2598ms)
✔ baseline pending quote incorrectly displays its lifecycle badge/status cells (1.9136ms)
ℹ tests 20
ℹ suites 0
ℹ pass 20
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 423.2467

```
stderr:
```text

```

### E:\nodejs\node.exe --test test/order-history-routing.test.cjs
Inputs: {}
Exit: 0

stdout:
```text
BASELINE_CONFIRMED: cancelled quoteStatus=4 parent=QUOTING quote=true history=false
HISTORY_ROUTING_VERIFIED: quote=1 history=3 all=4; cancelled/expired/archived excluded from active quote
✔ baseline reproduces cancelled seller quote still appearing in quotes, not history (72.0018ms)
✔ cancelled quote -> history, not pre-trade, retained in all (0.3603ms)
✔ expired quote -> history, not pre-trade, retained in all (0.0999ms)
✔ rejected quote -> history, not pre-trade, retained in all (0.0964ms)
✔ pending quote whose deadline passed -> history, not pre-trade, retained in all (0.1087ms)
✔ exact quote deadline -> history, not pre-trade, retained in all (0.0954ms)
✔ archived quote -> history, not pre-trade, retained in all (0.0963ms)
✔ cancelled parent -> history, not pre-trade, retained in all (0.067ms)
✔ expired parent window -> history, not pre-trade, retained in all (0.088ms)
✔ cancelled quote while parent awaits another seller -> history, not pre-trade, retained in all (0.1451ms)
✔ rejected quote while another seller holds -> history, not pre-trade, retained in all (0.0703ms)
✔ active seller quote remains in quote until its exact deadline (0.0956ms)
✔ expired and cancelled public seller orders route to history (0.142ms)
✔ expired and cancelled buyer inquiries route to history (0.1233ms)
✔ rejecting one quote leaves unexpired buyer RFQ in inquiry (0.127ms)
✔ accepted quote waits for feed/confirmation despite old quote deadline: 2 (0.1001ms)
✔ accepted quote waits for feed/confirmation despite old quote deadline: 3 (0.0486ms)
✔ live position not archived by stale listing/quote deadline: 4 (0.0955ms)
✔ live position not archived by stale listing/quote deadline: 5 (0.0652ms)
✔ settled/arbitration/pending settlement retain their existing tabs (0.1153ms)
✔ BigInt status and fresh replacement quote use their own state (0.1146ms)
✔ selected in-flight trade cannot be hidden by stale archive metadata (0.1343ms)
✔ list and unread badges share classification; archived history is not hidden again (2.4003ms)
ℹ tests 23
ℹ suites 0
ℹ pass 23
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 624.3055

```
stderr:
```text

```

### E:\nodejs\node.exe --test test/order-history-routing.test.cjs
Inputs: {"HISTORY_SOURCE_PREFIX":".tmp-deploy/quote-collapse-20261004/stage/","HISTORY_LIVE_FILE":".tmp-deploy/order-history-routing-20261004/live-orders.json"}
Exit: 0

stdout:
```text
BASELINE_CONFIRMED: cancelled quoteStatus=4 parent=QUOTING quote=true history=false
LIVE_ORDER_CLASSIFIED order=206 quoteId=107 quoteStatus=4 parent=1 quote=false history=true all=true
LIVE_ORDER_CLASSIFIED order=206 quoteId=108 quoteStatus=4 parent=1 quote=false history=true all=true
LIVE_ORDER_CLASSIFIED order=206 quoteId=109 quoteStatus=4 parent=1 quote=false history=true all=true
LIVE_ORDER_CLASSIFIED order=206 quoteId=110 quoteStatus=0 parent=1 quote=false history=true all=true
LIVE_ORDER_CLASSIFIED order=206 quoteId=111 quoteStatus=4 parent=1 quote=false history=true all=true
LIVE_ORDER_CLASSIFIED order=206 quoteId=112 quoteStatus=0 parent=1 quote=false history=true all=true
LIVE_ORDER_CLASSIFIED order=206 quoteId=113 quoteStatus=4 parent=1 quote=false history=true all=true
LIVE_ORDER_CLASSIFIED order=217 quoteId=125 quoteStatus=4 parent=0 quote=false history=true all=true
HISTORY_ROUTING_VERIFIED: quote=1 history=3 all=4; cancelled/expired/archived excluded from active quote
✔ baseline reproduces cancelled seller quote still appearing in quotes, not history (75.2835ms)
✔ cancelled quote -> history, not pre-trade, retained in all (0.3871ms)
✔ expired quote -> history, not pre-trade, retained in all (0.1097ms)
✔ rejected quote -> history, not pre-trade, retained in all (0.1038ms)
✔ pending quote whose deadline passed -> history, not pre-trade, retained in all (0.096ms)
✔ exact quote deadline -> history, not pre-trade, retained in all (0.084ms)
✔ archived quote -> history, not pre-trade, retained in all (0.0869ms)
✔ cancelled parent -> history, not pre-trade, retained in all (0.0676ms)
✔ expired parent window -> history, not pre-trade, retained in all (0.0944ms)
✔ cancelled quote while parent awaits another seller -> history, not pre-trade, retained in all (0.1526ms)
✔ rejected quote while another seller holds -> history, not pre-trade, retained in all (0.1104ms)
✔ active seller quote remains in quote until its exact deadline (0.1227ms)
✔ expired and cancelled public seller orders route to history (0.1669ms)
✔ expired and cancelled buyer inquiries route to history (0.1311ms)
✔ rejecting one quote leaves unexpired buyer RFQ in inquiry (0.1234ms)
✔ accepted quote waits for feed/confirmation despite old quote deadline: 2 (0.0918ms)
✔ accepted quote waits for feed/confirmation despite old quote deadline: 3 (0.0508ms)
✔ live position not archived by stale listing/quote deadline: 4 (0.1062ms)
✔ live position not archived by stale listing/quote deadline: 5 (0.0717ms)
✔ settled/arbitration/pending settlement retain their existing tabs (0.1213ms)
✔ BigInt status and fresh replacement quote use their own state (0.1513ms)
✔ selected in-flight trade cannot be hidden by stale archive metadata (0.0951ms)
✔ captured #206 and #217 cancelled quote records classify from actual chain states (0.8113ms)
✔ list and unread badges share classification; archived history is not hidden again (2.21ms)
ℹ tests 24
ℹ suites 0
ℹ pass 24
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 643.9494

```
stderr:
```text

```

### E:\nodejs\node.exe --test test/dynamic-feed-payment.test.cjs
Inputs: {}
Exit: 0

stdout:
```text
BASELINE_CONFIRMED: direct request -> no pre-payment fee/payer/receipt dialog
✔ baseline: dynamic handler directly requests payment with no fee confirmation (2.983ms)
✔ fee is read live, never assumed zero when RPC fails (2.5851ms)
✔ token identity mismatch blocks quote (0.6011ms)
✔ fee changes require new confirmation before wallet (2.4795ms)
✔ normal payer pays actual fee; approval and business tx have separate stages (8.0432ms)
✔ existing allowance does not request another approval (3.6997ms)
✔ fee changes after approval stop before charging (0.9199ms)
✔ insufficient balance, session switch, wallet rejection remain explicit (1.6046ms)
✔ broadcast timeout preserves tx hash and pending stage (2.685ms)
✔ repriced transaction uses replacement receipt; cancelled tx is not resubmitted (5.6475ms)
✔ actual cost is receipt transfer, not current quoted price; unrelated transfers excluded (3.5564ms)
✔ volume rule is fenced by live implementation identity, unknown implementation not free (2.6173ms)
✔ read timeout is explicit and never requests a wallet (4.8097ms)
✔ actual payment JSX renders payer, live fee, gas, states and verified receipt (162.1335ms)
✔ page routes dynamic feed through guarded confirmation; initial/final hooks preserved (2.4392ms)
ℹ tests 15
ℹ suites 0
ℹ pass 15
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 682.4886

```
stderr:
```text

```

### E:\nodejs\node.exe --test test/dynamic-risk-ui.test.cjs
Inputs: {}
Exit: 0

stdout:
```text
✔ frontend ABI exactly matches the contract tuple and decodes real #216 response (3.1219ms)
✔ malformed, unknown-code or wrong-side snapshot throws instead of defaulting to normal (0.7022ms)
✔ price, margin, status and deadline changes invalidate stale reader data (0.2943ms)
✔ risk reads time out and can be retried; late completion does not become current data (3.3469ms)
✔ buyer: locked 10, risk 3.97%, zero additions, deficit and minimum distinct (26.8919ms)
✔ seller: locked 10, risk 3.97%, zero additions, deficit and minimum distinct (4.0839ms)
✔ reader failure has explicit alert and retry, no guessed normal/added state, no risk percentage (2.8286ms)
✔ successful retry replaces error; 13 USDT pending state does not assert that a deposit occurred (7.8355ms)
✔ latest #216 price 8.00 risk 0% is liquidation, not a forced margin-call deposit button (4.3123ms)
✔ read hook records per-order failures, pins order and both readers to one block, and wires retry (0.5366ms)
ℹ tests 10
ℹ suites 0
ℹ pass 10
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 797.0536

```
stderr:
```text

```

### E:\nodejs\node.exe test/option-buyer-margin.test.cjs
Inputs: {}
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

### E:\nodejs\node.exe --experimental-strip-types --test frontend/src/utils/marginActions.test.ts frontend/src/utils/holdingPnl.test.ts test/margin-risk-calculation.test.mjs test/seller-order-sync.test.mjs test/quote-selection-lifecycle.test.mjs test/order-progress.test.mjs test/my-order-tab-routing.test.mjs
Inputs: {}
Exit: 0

stdout:
```text
✔ 51 premium and 2 actual fees are separate: buyer expense 53, not premium 53 (1.5224ms)
✔ seller pending premium is income; buyer fees are not charged to seller (0.3399ms)
✔ release proves buyer payment, but not seller wallet arrival (0.1992ms)
✔ confirmed premium receipt, not order status, proves seller collected it (0.1862ms)
✔ partial release and collection expose actual components without double counting (0.1739ms)
✔ feed and margin records are separate and never enter order PnL (1.5663ms)
✔ missing historical fees and missing premium fields stay unverified, not fake zero/paid (0.2657ms)
✔ unconfirmed or wrong-wallet records and duplicate logs do not alter totals (0.2604ms)
✔ seller default uses only remaining locked plus actual released premium, not original nominal fee (0.21ms)
✔ impossible premium accounting stays unverified (0.1881ms)
✔ cancelled refund clears premium obligation while fees and penalty remain distinct (0.2247ms)
✔ settled net uses actual wallet flows, not collateral-inclusive payout as profit (0.2138ms)
✔ normal and margin-call sellers can add without waiting for the reader (0.8236ms)
✔ option buyers have no margin account, including stale reader allowances (0.1544ms)
✔ pre-trade, settlement, liquidation and timed-out margins stay closed (0.1568ms)
✔ minimum uses the negotiated rate, rounds up at token precision, and has no remainder exception (0.1368ms)
▶ holding margin risk calculation
  ✔ keeps reader basis points as raw integers instead of 18-decimal token amounts (0.6434ms)
  ✔ calculates all thresholds from the same fixed 1,000/100/5%/1% case (0.2146ms)
✔ holding margin risk calculation (1.6876ms)
▶ MyOrders pre-trade role routing
  ✔ keeps every buyer RFQ phase in the buyer-only inquiry tab (0.726ms)
  ✔ routes public seller orders and seller quotes to the seller-only quote tab (0.1683ms)
  ✔ stops using pre-trade tabs after the order enters holding (0.1502ms)
  ✔ does not expose another wallet role in either pre-trade tab (0.1336ms)
✔ MyOrders pre-trade role routing (2.103ms)
▶ order progress and wallet-specific next action
  ✔ times initial feed from on-chain buyer acceptance, not the Feed task timestamp (0.9485ms)
  ✔ does not invent a fallback countdown when chain configuration is missing (0.1407ms)
  ✔ has no separate seller-confirmation deadline after a successful initial feed (0.2257ms)
  ✔ does not offer confirmation to an unselected seller quote (0.1601ms)
  ✔ does not call a MATCHED order with no price ready for seller confirmation (0.1227ms)
  ✔ never carries a countdown into cancelled or settled orders (0.1726ms)
  ✔ uses the buyer-acceptance step for a public seller listing (0.1475ms)
  ✔ does not show cancelled parent orders as still waiting on an alternative quote (1.0646ms)
  ✔ covers every actual chain status for both wallets (0.3246ms)
✔ order progress and wallet-specific next action (4.4573ms)
▶ buyer quote selection lifecycle
  ✔ does not count cancelled, rejected, or expired quotes against capacity (0.9053ms)
  ✔ keeps all active quotes actionable before selection (0.2009ms)
  ✔ locks non-selected quotes while the selected quote waits for initial Feed (0.1877ms)
  ✔ restores an active alternative when the order returns to quoting (0.1139ms)
  ✔ marks non-selected quotes after the selected quote becomes a live holding (0.1612ms)
  ✔ uses the accepted quote phase for the parent buyer order card (0.1545ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 0 (0.1562ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 1 (0.1061ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 2 (0.1177ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 3 (0.1896ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 4 (0.0867ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 5 (0.0612ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 6 (0.0845ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 7 (0.0471ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 8 (0.0969ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 9 (0.0926ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 10 (0.0566ms)
  ✔ keeps an accepted quote accepted after its former quote deadline (0.3281ms)
  ✔ does not describe an active but expired alternative as waiting (0.119ms)
  ✔ exposes accepted quote terms from Feed waiting through the live trade (0.1553ms)
✔ buyer quote selection lifecycle (5.4627ms)
▶ seller holding order synchronization
  ✔ trusts a complete direct order refresh instead of retaining a stale holding status (1.2132ms)
  ✔ keeps an existing holding visible when a refresh temporarily returns no seller orders (0.1758ms)
  ✔ promotes the accepted seller quote to a holding when LIVE arrives (0.2321ms)
  ✔ does not regress a holding when a lagging RPC returns a pre-trade snapshot (0.1807ms)
  ✔ does not regress completed initial feed back to waiting while retaining quote enrichment (0.1497ms)
  ✔ keeps the returned initial price when an equal-status refresh contains zero values (0.169ms)
  ✔ keeps seller confirmation on LIVE while stale pre-trade refreshes finish (0.1782ms)
✔ seller holding order synchronization (3.2768ms)
ℹ tests 58
ℹ suites 5
ℹ pass 58
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 364.9091

```
stderr:
```text

```

### E:\nodejs\node.exe E:\nodejs\node_modules\npm\bin\npm-cli.js --prefix frontend run build
Inputs: {}
Exit: 0

stdout:
```text

> frontend@0.0.0 build
> tsc -b && vite build

vite v7.3.0 building client environment for production...
transforming...
✓ 305 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                            0.47 kB │ gzip:   0.29 kB
dist/assets/index-2vbgx2um.css            94.66 kB │ gzip:  15.47 kB
dist/assets/PhCaretDown-ddSjwcwm.js        1.94 kB │ gzip:   0.96 kB
dist/assets/PhCheckCircle-C_i-3asS.js      2.67 kB │ gzip:   1.13 kB
dist/assets/PhXCircle-DhIu27cf.js          3.02 kB │ gzip:   1.19 kB
dist/assets/property-CnFDNXw5.js          17.20 kB │ gzip:   6.41 kB
dist/assets/index-CcAUAymQ.js          1,227.07 kB │ gzip: 364.16 kB
✓ built in 3.13s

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

### E:\nodejs\node.exe E:\nodejs\node_modules\npm\bin\npm-cli.js --prefix .tmp-deploy/quote-collapse-20261004/stage/frontend run build
Inputs: {}
Exit: 0

stdout:
```text

> frontend@0.0.0 build
> tsc -b && vite build

vite v7.3.0 building client environment for production...
transforming...
✓ 302 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                            0.47 kB │ gzip:   0.29 kB
dist/assets/index-B2EjseF1.css            91.90 kB │ gzip:  15.11 kB
dist/assets/PhCaretDown-ddSjwcwm.js        1.94 kB │ gzip:   0.96 kB
dist/assets/PhCheckCircle-C_i-3asS.js      2.67 kB │ gzip:   1.13 kB
dist/assets/PhXCircle-DhIu27cf.js          3.02 kB │ gzip:   1.19 kB
dist/assets/property-CnFDNXw5.js          17.20 kB │ gzip:   6.41 kB
dist/assets/index-BH8uEP_7.js          1,221.17 kB │ gzip: 362.08 kB
✓ built in 2.95s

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

### git apply --check --directory=.tmp-deploy/quote-collapse-20261004/patch-rehearsal .tmp-deploy/quote-collapse-20261004/change.patch
Inputs: {}
Exit: 0

stdout:
```text

```
stderr:
```text

```

### git apply --directory=.tmp-deploy/quote-collapse-20261004/patch-rehearsal .tmp-deploy/quote-collapse-20261004/change.patch
Inputs: {}
Exit: 0

stdout:
```text

```
stderr:
```text

```

### tar -czf .tmp-deploy/quote-collapse-20261004/frontend.tgz -C .tmp-deploy/quote-collapse-20261004/stage/frontend/dist .
Inputs: {}
Exit: 0

stdout:
```text

```
stderr:
```text

```

### tar -tzf .tmp-deploy/quote-collapse-20261004/frontend.tgz
Inputs: {}
Exit: 0

stdout:
```text
./
./assets/
./index.html
./vite.svg
./assets/index-B2EjseF1.css
./assets/index-BH8uEP_7.js
./assets/PhCaretDown-ddSjwcwm.js
./assets/PhCheckCircle-C_i-3asS.js
./assets/PhXCircle-DhIu27cf.js
./assets/property-CnFDNXw5.js

```
stderr:
```text

```

### tar -czf .tmp-deploy/quote-collapse-20261004/modified.tgz frontend/src/pages/MyOrders.tsx frontend/src/components/QuoteConditionRow.tsx frontend/src/components/quoteConditions.css test/quote-condition-design.test.cjs design-qa.md test/quote-collapse.test.cjs
Inputs: {}
Exit: 0

stdout:
```text

```
stderr:
```text

```

### tar -tzf .tmp-deploy/quote-collapse-20261004/modified.tgz
Inputs: {}
Exit: 0

stdout:
```text
frontend/src/pages/MyOrders.tsx
frontend/src/components/QuoteConditionRow.tsx
frontend/src/components/quoteConditions.css
test/quote-condition-design.test.cjs
design-qa.md
test/quote-collapse.test.cjs

```
stderr:
```text

```

### powershell -NoProfile -File .tmp-deploy/quote-collapse-20261004/rollback.ps1 -Sandbox
Inputs: {}
Exit: 0

stdout:
```text
LOCAL_ROLLBACK_VERIFIED: original dirty files restored; task additions removed; other work preserved

```
stderr:
```text

```

### powershell -NoProfile -File .tmp-deploy/quote-collapse-20261004/rollback.ps1
Inputs: {}
Exit: 0

stdout:
```text
LOCAL_ROLLBACK_PREFLIGHT_OK

```
stderr:
```text

```

### E:\nodejs\node.exe .tmp-deploy/funding-ledger-20261003/remote.cjs pm2 list; sha256sum /opt/nst/app/frontend/assets/index-9n-pIoVX.js
Inputs: {}
Exit: 0

stdout:
```text
┌────┬────────────────────────────┬─────────────┬─────────┬─────────┬──────────┬────────┬──────┬───────────┬──────────┬──────────┬──────────┬──────────┐
│ id │ name                       │ namespace   │ version │ mode    │ pid      │ uptime │ ↺    │ status    │ cpu      │ mem      │ user     │ watching │
├────┼────────────────────────────┼─────────────┼─────────┼─────────┼──────────┼────────┼──────┼───────────┼──────────┼──────────┼──────────┼──────────┤
│ 0  │ feedengine-backend         │ default     │ 1.0.0   │ fork    │ 612257   │ 21h    │ 1    │ online    │ 0%       │ 120.2mb  │ ubuntu   │ disabled │
│ 1  │ nst-initial-feed-keeper    │ default     │ N/A     │ fork    │ 920      │ 25D    │ 0    │ online    │ 0%       │ 87.4mb   │ ubuntu   │ disabled │
│ 2  │ nst-margin-keeper          │ default     │ N/A     │ fork    │ 388644   │ 9D     │ 2    │ online    │ 0%       │ 78.6mb   │ ubuntu   │ disabled │
└────┴────────────────────────────┴─────────────┴─────────┴─────────┴──────────┴────────┴──────┴───────────┴──────────┴──────────┴──────────┴──────────┘
d38cc43504acc78c1fbbe5f3621bfd528dd64e6cbf21db7a34e96d76767a8490  /opt/nst/app/frontend/assets/index-9n-pIoVX.js

```
stderr:
```text

```

### E:\nodejs\node.exe .tmp-deploy/upload-frontend-from-server-doc.js .tmp-deploy/quote-collapse-20261004/frontend.tgz
Inputs: {}
Exit: 0

stdout:
```text
Uploading F:\Unstandardized_Products\NST\.tmp-deploy\quote-collapse-20261004\frontend.tgz -> /tmp/frontend.tgz
BACKUP=/opt/nst/app/frontend.backup-20261004-154727
/opt/nst/app/frontend/assets/PhCaretDown-ddSjwcwm.js
/opt/nst/app/frontend/assets/PhCheckCircle-C_i-3asS.js
/opt/nst/app/frontend/assets/PhXCircle-DhIu27cf.js
/opt/nst/app/frontend/assets/index-B2EjseF1.css
/opt/nst/app/frontend/assets/index-BH8uEP_7.js
/opt/nst/app/frontend/assets/property-CnFDNXw5.js
/opt/nst/app/frontend/index.html
/opt/nst/app/frontend/vite.svg

```
stderr:
```text
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful

```

### E:\nodejs\node.exe .tmp-deploy/funding-ledger-20261003/remote.cjs pm2 list
Inputs: {}
Exit: 0

stdout:
```text
┌────┬────────────────────────────┬─────────────┬─────────┬─────────┬──────────┬────────┬──────┬───────────┬──────────┬──────────┬──────────┬──────────┐
│ id │ name                       │ namespace   │ version │ mode    │ pid      │ uptime │ ↺    │ status    │ cpu      │ mem      │ user     │ watching │
├────┼────────────────────────────┼─────────────┼─────────┼─────────┼──────────┼────────┼──────┼───────────┼──────────┼──────────┼──────────┼──────────┤
│ 0  │ feedengine-backend         │ default     │ 1.0.0   │ fork    │ 612257   │ 21h    │ 1    │ online    │ 0%       │ 119.0mb  │ ubuntu   │ disabled │
│ 1  │ nst-initial-feed-keeper    │ default     │ N/A     │ fork    │ 920      │ 25D    │ 0    │ online    │ 0%       │ 80.5mb   │ ubuntu   │ disabled │
│ 2  │ nst-margin-keeper          │ default     │ N/A     │ fork    │ 388644   │ 9D     │ 2    │ online    │ 0%       │ 78.2mb   │ ubuntu   │ disabled │
└────┴────────────────────────────┴─────────────┴─────────┴─────────┴──────────┴────────┴──────┴───────────┴──────────┴──────────┴──────────┴──────────┘

```
stderr:
```text

```

### powershell -NoProfile -File .tmp-deploy/quote-collapse-20261004/rollback-web.ps1
Inputs: {}
Exit: 0

stdout:
```text
UPLOAD_OK
REMOTE_ROLLBACK_PREFLIGHT_OK /opt/nst/app/frontend.backup-20261004-154727 d38cc43504acc78c1fbbe5f3621bfd528dd64e6cbf21db7a34e96d76767a8490

```
stderr:
```text

```
