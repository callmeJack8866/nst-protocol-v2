# 买方大厅报价计数与详情一致性

## 核实与修改
- 基线：大厅独立 quoteCounts 状态和详情独立 detailQuotes 状态；详情仅向 order.buyer 展示报价。截图中的“提交卖方报价”属于非订单买方分支，原页面没有明确列出当前钱包/订单所属钱包。仅凭截图不能确定当时是哪一步未签名。
- 链上只读：#219 在区块 134787098，买方 0x27ACB338cdA60B3C164365239b2eBc01001340D8；有报价 #127，该报价已上链且当前已过期。当前有效容量为 0/5。本次不发送交易，不将当前过期状态误当作历史截图状态。
- submitQuote 原逻辑已经等待钱包交易及 tx.wait()，没有发现未签名 draft 乐观增加数量。保留原资金、授权、成交校验，不凭截图重写合约。
- 修改 BuyerHall：hall/detail 共用 quoteSnapshots；活动计数/钱包自己的报价/买方报价列表同源，使用同一秒级到期判断。未签名、授权中、未上链不生成报价记录；已上链的有效报价在买方接受之前可见。
- 买方完整列表；卖方自己的报价；其他钱包仅数量及明确身份提示和“切换至订单买方钱包”入口。保留原其他卖方报价仅订单买方可见的产品规则。
- 读取失败：保留已验证记录供参考，容量显示未知/读取失败，成交入口禁用，支持重新读取。不再把读取失败当作 0/5。
- 请求修订号阻止较旧大厅读取覆盖较新详情结果；wallet/chain session guard 丢弃旧会话响应，切钱包时清空旧订单及快照；追保、初始喂价及历史分类均不改。

## 验证及限制
- 新增 17 项测试在 root/stage 均通过：基线失败特征、未签名/授权中/拒签/未上链/回滚无链上记录、有效/终态/到期边界、身份权限、旧响应、失败与重试；包含真实 BuyerHall JSX 的 SSR 角色/计数/按钮状态测试。
- SSR 使用只读 hook mock，OrderDetailModal 降为 actions slot；没有模拟真实钱包签名，没有声明已连接钱包业务验收或浏览器整页像素验证。用户仍需分别用询价买方和报价卖方钱包复核历史场景。
- 原回归：报价样式/收起各 20(root/stage)、历史分类各 23(root/stage)、动态费用15、风险10、免保证金6组、资金/状态/同步58；root/stage 两次 TypeScript/Vite 构建成功，保留已有包体积与 Browserslist 提示。
- 仅隔离 stage 两个源码文件变化：frontend/src/pages/BuyerHall.tsx, frontend/src/utils/buyerHallQuotes.ts。原始 BuyerHall 与上次 live stage 哈希一致；未发布 root 里的其他合约/keeper/超时改动。
- 在线 /nst/assets/index-dNEBYfWY.js；SHA256 95dfbb4515ac9bf0a1c56c8227a4fddb2651cb694a76cc087c41c30c4ddea12e；所有 6 个 JS/CSS HTTP200 且与隔离构建逐字节一致。后端/keeper PID 保持不变。
- 源码补丁检查/重放通过；本地沙盒实际回滚及当前工作区回滚预检通过；远端回滚只预检，不撤销本次发布。备份 /opt/nst/app/frontend.backup-20261004-160418。

## 四类产物与回滚
- 修改网页：F:\Unstandardized_Products\NST\.tmp-deploy\buyer-hall-quotes-20261004\frontend.tgz；修改源码：F:\Unstandardized_Products\NST\.tmp-deploy\buyer-hall-quotes-20261004\modified.tgz。
- 增量补丁：F:\Unstandardized_Products\NST\.tmp-deploy\buyer-hall-quotes-20261004\change.patch；哈希：F:\Unstandardized_Products\NST\.tmp-deploy\buyer-hall-quotes-20261004\files.json。
- 本记录含基线/修改后的精确命令、输入、原文 stdout/stderr 与退出状态；commands.json/final-commands.json 为结构化原始记录。
- 本地回滚：powershell -NoProfile -File F:\Unstandardized_Products\NST\.tmp-deploy\buyer-hall-quotes-20261004\rollback.ps1 -Apply。
- 网页回滚：powershell -NoProfile -File F:\Unstandardized_Products\NST\.tmp-deploy\buyer-hall-quotes-20261004\rollback-web.ps1 -Apply。省略 -Apply 为预检。只恢复本任务变更，保留其他已有改动及当前网页副本。

## Literal verification records
### E:\nodejs\node.exe --test test/buyer-hall-quotes.test.cjs
Inputs: {}
Exit: 0

stdout:
```text
BASELINE_CONFIRMED independent counter/detail reads; nonowner hides quote records without identifying owner wallet
READ_ONLY_LIVE_SAMPLE block=134785596 quoteId=127 capacity=0/5 expired=true broadcast=false
✔ baseline reproduces missing owner-wallet explanation and independent count/detail state (1.7027ms)
✔ unsigned: no chain quote => zero capacity (0.1614ms)
✔ approval-pending: no chain quote => zero capacity (0.0748ms)
✔ wallet-rejected: no chain quote => zero capacity (0.1028ms)
✔ unmined: no chain quote => zero capacity (0.0973ms)
✔ reverted: no chain quote => zero capacity (0.0639ms)
✔ confirmed active quote counts and appears to buyer before buyer signature (0.644ms)
✔ expiry boundary, cancellation, rejection, acceptance and invalid drafts do not count (0.1588ms)
✔ seller sees own quote only; other/unconnected wallets see no private quotes (0.1406ms)
✔ new detail snapshot wins over delayed hall refresh (0.2312ms)
✔ read failure retains verified records with explicit error, then successful retry replaces both (0.1231ms)
✔ actual page JSX: buyer sees 1/5 and full confirmed quote before accepting (164.0414ms)
✔ actual page JSX: unsigned quote does not produce ghost 1/5 (72.4663ms)
✔ actual page JSX: wrong wallet has role explanation and switch entry, no other quote values (60.7266ms)
✔ actual page JSX: own seller quote visible; failed read displays unknown capacity and disables accept (139.5451ms)
✔ page guards session changes and uses shared snapshot, not local optimistic count (0.8652ms)
✔ live order #219 sample is a mined quote, currently expired; no transaction broadcast (0.4073ms)
ℹ tests 17
ℹ suites 0
ℹ pass 17
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 783.2697

```
stderr:
```text

```

### E:\nodejs\node.exe --test test/buyer-hall-quotes.test.cjs
Inputs: {"HALL_SOURCE_PREFIX":".tmp-deploy/buyer-hall-quotes-20261004/stage/"}
Exit: 0

stdout:
```text
BASELINE_CONFIRMED independent counter/detail reads; nonowner hides quote records without identifying owner wallet
READ_ONLY_LIVE_SAMPLE block=134785596 quoteId=127 capacity=0/5 expired=true broadcast=false
✔ baseline reproduces missing owner-wallet explanation and independent count/detail state (1.7784ms)
✔ unsigned: no chain quote => zero capacity (0.1691ms)
✔ approval-pending: no chain quote => zero capacity (0.0809ms)
✔ wallet-rejected: no chain quote => zero capacity (0.1035ms)
✔ unmined: no chain quote => zero capacity (0.1096ms)
✔ reverted: no chain quote => zero capacity (0.0809ms)
✔ confirmed active quote counts and appears to buyer before buyer signature (0.6761ms)
✔ expiry boundary, cancellation, rejection, acceptance and invalid drafts do not count (0.1532ms)
✔ seller sees own quote only; other/unconnected wallets see no private quotes (0.1532ms)
✔ new detail snapshot wins over delayed hall refresh (0.2348ms)
✔ read failure retains verified records with explicit error, then successful retry replaces both (0.1345ms)
✔ actual page JSX: buyer sees 1/5 and full confirmed quote before accepting (168.2863ms)
✔ actual page JSX: unsigned quote does not produce ghost 1/5 (77.742ms)
✔ actual page JSX: wrong wallet has role explanation and switch entry, no other quote values (61.4103ms)
✔ actual page JSX: own seller quote visible; failed read displays unknown capacity and disables accept (141.1062ms)
✔ page guards session changes and uses shared snapshot, not local optimistic count (6.5477ms)
✔ live order #219 sample is a mined quote, currently expired; no transaction broadcast (0.5361ms)
ℹ tests 17
ℹ suites 0
ℹ pass 17
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 803.2122

```
stderr:
```text

```

### E:\nodejs\node.exe --test test/quote-collapse.test.cjs test/quote-condition-design.test.cjs
Inputs: {}
Exit: 0

stdout:
```text
BASELINE_COLLAPSE_CONFIRMED: no master toggle; six summary tiles always visible; modified master hides details, retains four summary fields
✔ master expanded=true: four-field summary persists; details visibility follows flag (6.9188ms)
✔ master expanded=false: four-field summary persists; details visibility follows flag (0.6064ms)
✔ master toggle expanded=true: label, accessibility, one callback and no bubbling (0.2707ms)
✔ master toggle expanded=false: label, accessibility, one callback and no bubbling (0.1435ms)
✔ seller trade information owns its collapse button and price-decision controls (1.1762ms)
✔ buyer trade panel keeps existing non-collapsible behavior (0.5179ms)
✔ real page wiring covers submitted and public seller quote cards with account/chain scoped state (3.6421ms)
✔ baseline lacked master collapse and always rendered six summary tiles (2.3575ms)
BASELINE_CONFIRMED: pending quote displays lifecycle label and per-quote status table; modified decision area is blank
✔ unacted/nondecision quote status 0: blank decision area (5.8131ms)
✔ unacted/nondecision quote status 3: blank decision area (0.2723ms)
✔ unacted/nondecision quote status 4: blank decision area (0.2415ms)
✔ unacted/nondecision quote status -1: blank decision area (0.2539ms)
✔ unacted/nondecision quote status 9: blank decision area (0.2852ms)
✔ unacted/nondecision quote status NaN: blank decision area (0.256ms)
✔ confirmed status 1: exact result and library icon (0.7321ms)
✔ confirmed status 2: exact result and library icon (0.2781ms)
✔ both buyer and seller share identical row frame, metrics and status (2.738ms)
✔ selected quote border and single four-column trade panel (1.2715ms)
✔ page integration preserves gating, details, and conditional trade information (2.4226ms)
✔ baseline pending quote incorrectly displays its lifecycle badge/status cells (2.3097ms)
ℹ tests 20
ℹ suites 0
ℹ pass 20
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 413.731

```
stderr:
```text

```

### E:\nodejs\node.exe --test test/quote-collapse.test.cjs test/quote-condition-design.test.cjs
Inputs: {"QUOTE_SOURCE_PREFIX":".tmp-deploy/buyer-hall-quotes-20261004/stage/"}
Exit: 0

stdout:
```text
BASELINE_COLLAPSE_CONFIRMED: no master toggle; six summary tiles always visible; modified master hides details, retains four summary fields
✔ master expanded=true: four-field summary persists; details visibility follows flag (6.6467ms)
✔ master expanded=false: four-field summary persists; details visibility follows flag (0.5671ms)
✔ master toggle expanded=true: label, accessibility, one callback and no bubbling (0.2315ms)
✔ master toggle expanded=false: label, accessibility, one callback and no bubbling (0.1079ms)
✔ seller trade information owns its collapse button and price-decision controls (1.1076ms)
✔ buyer trade panel keeps existing non-collapsible behavior (0.5478ms)
✔ real page wiring covers submitted and public seller quote cards with account/chain scoped state (6.6699ms)
✔ baseline lacked master collapse and always rendered six summary tiles (2.5216ms)
BASELINE_CONFIRMED: pending quote displays lifecycle label and per-quote status table; modified decision area is blank
✔ unacted/nondecision quote status 0: blank decision area (6.0906ms)
✔ unacted/nondecision quote status 3: blank decision area (0.2924ms)
✔ unacted/nondecision quote status 4: blank decision area (0.3132ms)
✔ unacted/nondecision quote status -1: blank decision area (0.2921ms)
✔ unacted/nondecision quote status 9: blank decision area (0.2695ms)
✔ unacted/nondecision quote status NaN: blank decision area (0.2803ms)
✔ confirmed status 1: exact result and library icon (0.8258ms)
✔ confirmed status 2: exact result and library icon (0.3062ms)
✔ both buyer and seller share identical row frame, metrics and status (2.9245ms)
✔ selected quote border and single four-column trade panel (1.2973ms)
✔ page integration preserves gating, details, and conditional trade information (2.3344ms)
✔ baseline pending quote incorrectly displays its lifecycle badge/status cells (2.1108ms)
ℹ tests 20
ℹ suites 0
ℹ pass 20
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 408.3016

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
✔ baseline reproduces cancelled seller quote still appearing in quotes, not history (62.252ms)
✔ cancelled quote -> history, not pre-trade, retained in all (0.3576ms)
✔ expired quote -> history, not pre-trade, retained in all (0.0929ms)
✔ rejected quote -> history, not pre-trade, retained in all (0.1006ms)
✔ pending quote whose deadline passed -> history, not pre-trade, retained in all (0.092ms)
✔ exact quote deadline -> history, not pre-trade, retained in all (0.0781ms)
✔ archived quote -> history, not pre-trade, retained in all (0.0839ms)
✔ cancelled parent -> history, not pre-trade, retained in all (0.0649ms)
✔ expired parent window -> history, not pre-trade, retained in all (0.086ms)
✔ cancelled quote while parent awaits another seller -> history, not pre-trade, retained in all (0.1377ms)
✔ rejected quote while another seller holds -> history, not pre-trade, retained in all (0.0677ms)
✔ active seller quote remains in quote until its exact deadline (0.1269ms)
✔ expired and cancelled public seller orders route to history (0.1148ms)
✔ expired and cancelled buyer inquiries route to history (0.154ms)
✔ rejecting one quote leaves unexpired buyer RFQ in inquiry (0.1243ms)
✔ accepted quote waits for feed/confirmation despite old quote deadline: 2 (0.088ms)
✔ accepted quote waits for feed/confirmation despite old quote deadline: 3 (0.0469ms)
✔ live position not archived by stale listing/quote deadline: 4 (0.0965ms)
✔ live position not archived by stale listing/quote deadline: 5 (0.0633ms)
✔ settled/arbitration/pending settlement retain their existing tabs (0.123ms)
✔ BigInt status and fresh replacement quote use their own state (0.1051ms)
✔ selected in-flight trade cannot be hidden by stale archive metadata (0.0911ms)
✔ list and unread badges share classification; archived history is not hidden again (2.255ms)
ℹ tests 23
ℹ suites 0
ℹ pass 23
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 633.4329

```
stderr:
```text

```

### E:\nodejs\node.exe --test test/order-history-routing.test.cjs
Inputs: {"HISTORY_SOURCE_PREFIX":".tmp-deploy/buyer-hall-quotes-20261004/stage/"}
Exit: 0

stdout:
```text
BASELINE_CONFIRMED: cancelled quoteStatus=4 parent=QUOTING quote=true history=false
HISTORY_ROUTING_VERIFIED: quote=1 history=3 all=4; cancelled/expired/archived excluded from active quote
✔ baseline reproduces cancelled seller quote still appearing in quotes, not history (64.1375ms)
✔ cancelled quote -> history, not pre-trade, retained in all (0.3603ms)
✔ expired quote -> history, not pre-trade, retained in all (0.0977ms)
✔ rejected quote -> history, not pre-trade, retained in all (0.0925ms)
✔ pending quote whose deadline passed -> history, not pre-trade, retained in all (0.0915ms)
✔ exact quote deadline -> history, not pre-trade, retained in all (0.0766ms)
✔ archived quote -> history, not pre-trade, retained in all (0.0785ms)
✔ cancelled parent -> history, not pre-trade, retained in all (0.063ms)
✔ expired parent window -> history, not pre-trade, retained in all (0.0837ms)
✔ cancelled quote while parent awaits another seller -> history, not pre-trade, retained in all (0.1453ms)
✔ rejected quote while another seller holds -> history, not pre-trade, retained in all (0.0714ms)
✔ active seller quote remains in quote until its exact deadline (0.098ms)
✔ expired and cancelled public seller orders route to history (0.1202ms)
✔ expired and cancelled buyer inquiries route to history (0.1499ms)
✔ rejecting one quote leaves unexpired buyer RFQ in inquiry (0.1235ms)
✔ accepted quote waits for feed/confirmation despite old quote deadline: 2 (0.0842ms)
✔ accepted quote waits for feed/confirmation despite old quote deadline: 3 (0.0447ms)
✔ live position not archived by stale listing/quote deadline: 4 (0.1086ms)
✔ live position not archived by stale listing/quote deadline: 5 (0.0619ms)
✔ settled/arbitration/pending settlement retain their existing tabs (0.1042ms)
✔ BigInt status and fresh replacement quote use their own state (0.0955ms)
✔ selected in-flight trade cannot be hidden by stale archive metadata (0.0866ms)
✔ list and unread badges share classification; archived history is not hidden again (2.1119ms)
ℹ tests 23
ℹ suites 0
ℹ pass 23
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 656.3713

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
✔ baseline: dynamic handler directly requests payment with no fee confirmation (3.1626ms)
✔ fee is read live, never assumed zero when RPC fails (2.9545ms)
✔ token identity mismatch blocks quote (0.718ms)
✔ fee changes require new confirmation before wallet (2.2331ms)
✔ normal payer pays actual fee; approval and business tx have separate stages (8.7448ms)
✔ existing allowance does not request another approval (3.7158ms)
✔ fee changes after approval stop before charging (0.7502ms)
✔ insufficient balance, session switch, wallet rejection remain explicit (1.4678ms)
✔ broadcast timeout preserves tx hash and pending stage (2.133ms)
✔ repriced transaction uses replacement receipt; cancelled tx is not resubmitted (6.1328ms)
✔ actual cost is receipt transfer, not current quoted price; unrelated transfers excluded (3.2082ms)
✔ volume rule is fenced by live implementation identity, unknown implementation not free (2.4681ms)
✔ read timeout is explicit and never requests a wallet (4.953ms)
✔ actual payment JSX renders payer, live fee, gas, states and verified receipt (172.9586ms)
✔ page routes dynamic feed through guarded confirmation; initial/final hooks preserved (2.3373ms)
ℹ tests 15
ℹ suites 0
ℹ pass 15
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 698.0643

```
stderr:
```text

```

### E:\nodejs\node.exe --test test/dynamic-risk-ui.test.cjs
Inputs: {}
Exit: 0

stdout:
```text
✔ frontend ABI exactly matches the contract tuple and decodes real #216 response (3.0665ms)
✔ malformed, unknown-code or wrong-side snapshot throws instead of defaulting to normal (0.6926ms)
✔ price, margin, status and deadline changes invalidate stale reader data (0.295ms)
✔ risk reads time out and can be retried; late completion does not become current data (3.2782ms)
✔ buyer: locked 10, risk 3.97%, zero additions, deficit and minimum distinct (25.3148ms)
✔ seller: locked 10, risk 3.97%, zero additions, deficit and minimum distinct (3.6226ms)
✔ reader failure has explicit alert and retry, no guessed normal/added state, no risk percentage (2.2604ms)
✔ successful retry replaces error; 13 USDT pending state does not assert that a deposit occurred (10.5394ms)
✔ latest #216 price 8.00 risk 0% is liquidation, not a forced margin-call deposit button (1.0756ms)
✔ read hook records per-order failures, pins order and both readers to one block, and wires retry (0.5397ms)
ℹ tests 10
ℹ suites 0
ℹ pass 10
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 798.7383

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
✔ 51 premium and 2 actual fees are separate: buyer expense 53, not premium 53 (1.3785ms)
✔ seller pending premium is income; buyer fees are not charged to seller (0.2565ms)
✔ release proves buyer payment, but not seller wallet arrival (0.1567ms)
✔ confirmed premium receipt, not order status, proves seller collected it (0.1882ms)
✔ partial release and collection expose actual components without double counting (0.1572ms)
✔ feed and margin records are separate and never enter order PnL (1.1092ms)
✔ missing historical fees and missing premium fields stay unverified, not fake zero/paid (0.1895ms)
✔ unconfirmed or wrong-wallet records and duplicate logs do not alter totals (0.1934ms)
✔ seller default uses only remaining locked plus actual released premium, not original nominal fee (0.1698ms)
✔ impossible premium accounting stays unverified (0.1865ms)
✔ cancelled refund clears premium obligation while fees and penalty remain distinct (0.2011ms)
✔ settled net uses actual wallet flows, not collateral-inclusive payout as profit (0.2425ms)
✔ normal and margin-call sellers can add without waiting for the reader (0.8089ms)
✔ option buyers have no margin account, including stale reader allowances (0.1882ms)
✔ pre-trade, settlement, liquidation and timed-out margins stay closed (0.1788ms)
✔ minimum uses the negotiated rate, rounds up at token precision, and has no remainder exception (0.1499ms)
▶ holding margin risk calculation
  ✔ keeps reader basis points as raw integers instead of 18-decimal token amounts (0.8625ms)
  ✔ calculates all thresholds from the same fixed 1,000/100/5%/1% case (0.26ms)
✔ holding margin risk calculation (2.0597ms)
▶ MyOrders pre-trade role routing
  ✔ keeps every buyer RFQ phase in the buyer-only inquiry tab (0.9532ms)
  ✔ routes public seller orders and seller quotes to the seller-only quote tab (0.1975ms)
  ✔ stops using pre-trade tabs after the order enters holding (0.1433ms)
  ✔ does not expose another wallet role in either pre-trade tab (0.1227ms)
✔ MyOrders pre-trade role routing (2.4414ms)
▶ order progress and wallet-specific next action
  ✔ times initial feed from on-chain buyer acceptance, not the Feed task timestamp (0.9604ms)
  ✔ does not invent a fallback countdown when chain configuration is missing (0.1193ms)
  ✔ has no separate seller-confirmation deadline after a successful initial feed (0.2164ms)
  ✔ does not offer confirmation to an unselected seller quote (0.1364ms)
  ✔ does not call a MATCHED order with no price ready for seller confirmation (0.1197ms)
  ✔ never carries a countdown into cancelled or settled orders (0.1611ms)
  ✔ uses the buyer-acceptance step for a public seller listing (0.138ms)
  ✔ does not show cancelled parent orders as still waiting on an alternative quote (0.2155ms)
  ✔ covers every actual chain status for both wallets (0.3161ms)
✔ order progress and wallet-specific next action (4.8126ms)
▶ buyer quote selection lifecycle
  ✔ does not count cancelled, rejected, or expired quotes against capacity (0.8735ms)
  ✔ keeps all active quotes actionable before selection (0.9599ms)
  ✔ locks non-selected quotes while the selected quote waits for initial Feed (0.1371ms)
  ✔ restores an active alternative when the order returns to quoting (0.1068ms)
  ✔ marks non-selected quotes after the selected quote becomes a live holding (0.1456ms)
  ✔ uses the accepted quote phase for the parent buyer order card (0.1246ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 0 (0.1436ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 1 (0.0951ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 2 (0.1089ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 3 (0.206ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 4 (0.1017ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 5 (0.0556ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 6 (0.0786ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 7 (0.0433ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 8 (0.0922ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 9 (0.0702ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 10 (0.0529ms)
  ✔ keeps an accepted quote accepted after its former quote deadline (0.132ms)
  ✔ does not describe an active but expired alternative as waiting (0.077ms)
  ✔ exposes accepted quote terms from Feed waiting through the live trade (0.1125ms)
✔ buyer quote selection lifecycle (4.9815ms)
▶ seller holding order synchronization
  ✔ trusts a complete direct order refresh instead of retaining a stale holding status (1.1216ms)
  ✔ keeps an existing holding visible when a refresh temporarily returns no seller orders (0.1753ms)
  ✔ promotes the accepted seller quote to a holding when LIVE arrives (0.2049ms)
  ✔ does not regress a holding when a lagging RPC returns a pre-trade snapshot (0.1578ms)
  ✔ does not regress completed initial feed back to waiting while retaining quote enrichment (0.15ms)
  ✔ keeps the returned initial price when an equal-status refresh contains zero values (0.1707ms)
  ✔ keeps seller confirmation on LIVE while stale pre-trade refreshes finish (0.1699ms)
✔ seller holding order synchronization (3.686ms)
ℹ tests 58
ℹ suites 5
ℹ pass 58
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 378.9868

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
✓ 306 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                            0.47 kB │ gzip:   0.29 kB
dist/assets/index-2vbgx2um.css            94.66 kB │ gzip:  15.47 kB
dist/assets/PhCaretDown-ddSjwcwm.js        1.94 kB │ gzip:   0.96 kB
dist/assets/PhCheckCircle-C_i-3asS.js      2.67 kB │ gzip:   1.13 kB
dist/assets/PhXCircle-DhIu27cf.js          3.02 kB │ gzip:   1.19 kB
dist/assets/property-CnFDNXw5.js          17.20 kB │ gzip:   6.41 kB
dist/assets/index-7HbAu1fM.js          1,229.03 kB │ gzip: 364.87 kB
✓ built in 2.94s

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

### E:\nodejs\node.exe E:\nodejs\node_modules\npm\bin\npm-cli.js --prefix .tmp-deploy/buyer-hall-quotes-20261004/stage/frontend run build
Inputs: {}
Exit: 0

stdout:
```text

> frontend@0.0.0 build
> tsc -b && vite build

vite v7.3.0 building client environment for production...
transforming...
✓ 303 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                            0.47 kB │ gzip:   0.29 kB
dist/assets/index-B2EjseF1.css            91.90 kB │ gzip:  15.11 kB
dist/assets/PhCaretDown-ddSjwcwm.js        1.94 kB │ gzip:   0.96 kB
dist/assets/PhCheckCircle-C_i-3asS.js      2.67 kB │ gzip:   1.13 kB
dist/assets/PhXCircle-DhIu27cf.js          3.02 kB │ gzip:   1.19 kB
dist/assets/property-CnFDNXw5.js          17.20 kB │ gzip:   6.41 kB
dist/assets/index-dNEBYfWY.js          1,223.13 kB │ gzip: 362.77 kB
✓ built in 2.93s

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

### git apply --check --directory=.tmp-deploy/buyer-hall-quotes-20261004/patch-rehearsal .tmp-deploy/buyer-hall-quotes-20261004/change.patch
Inputs: {}
Exit: 0

stdout:
```text

```
stderr:
```text

```

### git apply --directory=.tmp-deploy/buyer-hall-quotes-20261004/patch-rehearsal .tmp-deploy/buyer-hall-quotes-20261004/change.patch
Inputs: {}
Exit: 0

stdout:
```text

```
stderr:
```text

```

### tar -czf .tmp-deploy/buyer-hall-quotes-20261004/frontend.tgz -C .tmp-deploy/buyer-hall-quotes-20261004/stage/frontend/dist .
Inputs: {}
Exit: 0

stdout:
```text

```
stderr:
```text

```

### tar -tzf .tmp-deploy/buyer-hall-quotes-20261004/frontend.tgz
Inputs: {}
Exit: 0

stdout:
```text
./
./assets/
./index.html
./vite.svg
./assets/index-B2EjseF1.css
./assets/index-dNEBYfWY.js
./assets/PhCaretDown-ddSjwcwm.js
./assets/PhCheckCircle-C_i-3asS.js
./assets/PhXCircle-DhIu27cf.js
./assets/property-CnFDNXw5.js

```
stderr:
```text

```

### tar -czf .tmp-deploy/buyer-hall-quotes-20261004/modified.tgz frontend/src/pages/BuyerHall.tsx frontend/src/utils/buyerHallQuotes.ts test/buyer-hall-quotes.test.cjs
Inputs: {}
Exit: 0

stdout:
```text

```
stderr:
```text

```

### tar -tzf .tmp-deploy/buyer-hall-quotes-20261004/modified.tgz
Inputs: {}
Exit: 0

stdout:
```text
frontend/src/pages/BuyerHall.tsx
frontend/src/utils/buyerHallQuotes.ts
test/buyer-hall-quotes.test.cjs

```
stderr:
```text

```

### powershell -NoProfile -File .tmp-deploy/buyer-hall-quotes-20261004/rollback.ps1 -Sandbox
Inputs: {}
Exit: 0

stdout:
```text
LOCAL_ROLLBACK_VERIFIED: original dirty files restored; task additions removed; other work preserved

```
stderr:
```text

```

### powershell -NoProfile -File .tmp-deploy/buyer-hall-quotes-20261004/rollback.ps1
Inputs: {}
Exit: 0

stdout:
```text
LOCAL_ROLLBACK_PREFLIGHT_OK

```
stderr:
```text

```

### E:\nodejs\node.exe .tmp-deploy/funding-ledger-20261003/remote.cjs pm2 list; sha256sum /opt/nst/app/frontend/assets/index-BH8uEP_7.js
Inputs: {}
Exit: 0

stdout:
```text
┌────┬────────────────────────────┬─────────────┬─────────┬─────────┬──────────┬────────┬──────┬───────────┬──────────┬──────────┬──────────┬──────────┐
│ id │ name                       │ namespace   │ version │ mode    │ pid      │ uptime │ ↺    │ status    │ cpu      │ mem      │ user     │ watching │
├────┼────────────────────────────┼─────────────┼─────────┼─────────┼──────────┼────────┼──────┼───────────┼──────────┼──────────┼──────────┼──────────┤
│ 0  │ feedengine-backend         │ default     │ 1.0.0   │ fork    │ 612257   │ 21h    │ 1    │ online    │ 0%       │ 118.7mb  │ ubuntu   │ disabled │
│ 1  │ nst-initial-feed-keeper    │ default     │ N/A     │ fork    │ 920      │ 25D    │ 0    │ online    │ 0%       │ 85.9mb   │ ubuntu   │ disabled │
│ 2  │ nst-margin-keeper          │ default     │ N/A     │ fork    │ 388644   │ 9D     │ 2    │ online    │ 0%       │ 77.7mb   │ ubuntu   │ disabled │
└────┴────────────────────────────┴─────────────┴─────────┴─────────┴──────────┴────────┴──────┴───────────┴──────────┴──────────┴──────────┴──────────┘
909a12f4f88262d5be26c4e78ec562ccc7c68c8f2f68a7bed61dc10d4d217762  /opt/nst/app/frontend/assets/index-BH8uEP_7.js

```
stderr:
```text

```

### E:\nodejs\node.exe .tmp-deploy/upload-frontend-from-server-doc.js .tmp-deploy/buyer-hall-quotes-20261004/frontend.tgz
Inputs: {}
Exit: 0

stdout:
```text
Uploading F:\Unstandardized_Products\NST\.tmp-deploy\buyer-hall-quotes-20261004\frontend.tgz -> /tmp/frontend.tgz
BACKUP=/opt/nst/app/frontend.backup-20261004-160418
/opt/nst/app/frontend/assets/PhCaretDown-ddSjwcwm.js
/opt/nst/app/frontend/assets/PhCheckCircle-C_i-3asS.js
/opt/nst/app/frontend/assets/PhXCircle-DhIu27cf.js
/opt/nst/app/frontend/assets/index-B2EjseF1.css
/opt/nst/app/frontend/assets/index-dNEBYfWY.js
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
│ 0  │ feedengine-backend         │ default     │ 1.0.0   │ fork    │ 612257   │ 21h    │ 1    │ online    │ 0%       │ 118.7mb  │ ubuntu   │ disabled │
│ 1  │ nst-initial-feed-keeper    │ default     │ N/A     │ fork    │ 920      │ 25D    │ 0    │ online    │ 0%       │ 87.9mb   │ ubuntu   │ disabled │
│ 2  │ nst-margin-keeper          │ default     │ N/A     │ fork    │ 388644   │ 9D     │ 2    │ online    │ 0%       │ 78.0mb   │ ubuntu   │ disabled │
└────┴────────────────────────────┴─────────────┴─────────┴─────────┴──────────┴────────┴──────┴───────────┴──────────┴──────────┴──────────┴──────────┘

```
stderr:
```text

```

### E:\nodejs\node.exe .tmp-deploy/buyer-hall-quotes-20261004/live-quotes.cjs
Inputs: {}
Exit: 0

stdout:
```text
{"chainId":97,"blockNumber":134787098,"timestamp":1791101154,"orderId":219,"buyer":"0x27ACB338cdA60B3C164365239b2eBc01001340D8","status":1,"quotes":[{"quoteId":127,"seller":"0x937250E937eD956eD73fB8988FFe3fACB4bc4EeC","status":0,"premiumRate":599,"expiresAt":1790697336,"createdAt":1790693839}],"broadcast":false}

```
stderr:
```text

```

### powershell -NoProfile -File .tmp-deploy/buyer-hall-quotes-20261004/rollback-web.ps1
Inputs: {}
Exit: 0

stdout:
```text
UPLOAD_OK
REMOTE_ROLLBACK_PREFLIGHT_OK /opt/nst/app/frontend.backup-20261004-160418 909a12f4f88262d5be26c4e78ec562ccc7c68c8f2f68a7bed61dc10d4d217762

```
stderr:
```text

```