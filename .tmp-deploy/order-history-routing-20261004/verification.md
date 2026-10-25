# 已取消和过期订单归入历史

## 根因与修复

- 基线复现：sellerQuotePending=true、quoteStatus=4、父订单 QUOTING 时，原真实 filterOrders 返回 quote=true/history=false。该分支只排除 Accepted，不排除取消/拒绝/过期；并在历史判断之前处理角色。
- 先判定终态再路由角色：取消、拒绝、合约标记过期、未成交报价实际到期，以及已归档报价进入历史；不再留在询价/报价。未成交询价和公开卖单到期也进入历史。
- 列表与未读角标继续共用同一个 filterOrders，去掉后置的“隐藏已归档报价”过滤；已归档记录仍可在历史和全部查看。全部保留所有记录，不因过期而消失。
- 仅卖方自己的失效报价归档，拒绝单个报价不会取消买方仍有效的询价。取消后重新报价按新报价状态和期限分类，不继承旧报价的历史状态。
- 已接受报价等待初始 Feed/卖方确认时不按旧报价期限归档；真实持仓不因合约到期或旧询价/报价期限进入历史。已选中的正在履约交易也不被历史归档标志误隐藏。持仓、待结算、仲裁和已结算分类保持原规则。
- 本次只改订单筛选/可见性，不发资金交易、取消交易、不调用链上归档、不更改订单或报价链上状态。

## 验证

- 23 项真实页面筛选函数测试通过，覆盖状态、期限边界、BigInt、角色、旧归档标志、新报价替换、列表和角标一致性；隔离发布源码加真实链上数据，共 24 项通过。
- BSC Testnet 区块 134778732 只读取得 #206、#217 共 8 条报价记录：#217 quoteId=125、quoteStatus=4；#206 多条 quoteStatus=4，父订单仍为 QUOTING。新版全部归 history=true/quote=false/all=true；状态仍 Active 但实际期限已过的两条报价同样进历史。精确输入保存 live-orders.json，真实函数输出见下方 LIVE_ORDER_CLASSIFIED。
- 15 项上次动态喂价费用回归、10 项风险回归、6 组期权买方保证金 JSX 检查、58 项报价/资金/同步/进度/角色路由回归通过；两套 TypeScript+Vite 构建通过。既有体积和 Browserslist 提示保留。
- 新网页仅 frontend/src/pages/MyOrders.tsx 相对前次发布有变化；未发布根工作区待处理的超时合约/keeper 改动。未升级合约、未重启后端或 keeper；服务 PID 不变。
- HTTP 200/200，/nst/assets/index-BLZmjkWb.js，SHA256 e040dd75dd1c5dde9332b4b7ee088cdda7b1fc898e8c0633a287571355b5012c 与隔离构建逐字节一致。备份 /opt/nst/app/frontend.backup-20261004-150508。
- 单元测试调用真实页面函数，链上数据为真实只读捕获；未用用户已连接钱包完整手工点击所有分页，本次不声称完成该项浏览器验收。没有真实链上变更。
- 增量补丁 git apply --check/重放和 SHA256 核对通过；本地沙盒回滚成功，真实源码保持修复状态；远端只做回滚预检，未撤销发布。

## 交付与回滚

- F:\Unstandardized_Products\NST\.tmp-deploy\order-history-routing-20261004\frontend.tgz：已发布静态网页包。
- F:\Unstandardized_Products\NST\.tmp-deploy\order-history-routing-20261004\modified.tgz：限定源码和新增测试，根源码包含本来已存在的脏改动；线上用 isolated stage 构建。
- F:\Unstandardized_Products\NST\.tmp-deploy\order-history-routing-20261004\change.patch：本次相对原始脏文件的增量补丁。
- F:\Unstandardized_Products\NST\.tmp-deploy\order-history-routing-20261004\files.json：原始/修改及网页包 hash。
- F:\Unstandardized_Products\NST\.tmp-deploy\order-history-routing-20261004\rollback.ps1：默认预检；-Apply 恢复本次前脏文件并仅移除新增测试；-Sandbox 已核验。
- F:\Unstandardized_Products\NST\.tmp-deploy\order-history-routing-20261004\rollback-web.ps1：默认远端预检；-Apply 恢复本次前静态网页，保留当前网页副本。

## 精确命令、输入、输出、退出状态

### E:\nodejs\node.exe .tmp-deploy/order-history-routing-20261004/live-orders.cjs
Environment inputs: {}
Exit: 0

stdout:
```text
LIVE_ORDERS_CAPTURED block=134778732 quoteRecords=8 ids=206,217 broadcast=false

```
stderr:
```text

```

### E:\nodejs\node.exe --test test/order-history-routing.test.cjs
Environment inputs: {}
Exit: 0

stdout:
```text
BASELINE_CONFIRMED: cancelled quoteStatus=4 parent=QUOTING quote=true history=false
HISTORY_ROUTING_VERIFIED: quote=1 history=3 all=4; cancelled/expired/archived excluded from active quote
✔ baseline reproduces cancelled seller quote still appearing in quotes, not history (66.8112ms)
✔ cancelled quote -> history, not pre-trade, retained in all (0.3979ms)
✔ expired quote -> history, not pre-trade, retained in all (0.1165ms)
✔ rejected quote -> history, not pre-trade, retained in all (0.102ms)
✔ pending quote whose deadline passed -> history, not pre-trade, retained in all (0.1018ms)
✔ exact quote deadline -> history, not pre-trade, retained in all (0.0949ms)
✔ archived quote -> history, not pre-trade, retained in all (0.106ms)
✔ cancelled parent -> history, not pre-trade, retained in all (0.0697ms)
✔ expired parent window -> history, not pre-trade, retained in all (0.0904ms)
✔ cancelled quote while parent awaits another seller -> history, not pre-trade, retained in all (0.1692ms)
✔ rejected quote while another seller holds -> history, not pre-trade, retained in all (0.0845ms)
✔ active seller quote remains in quote until its exact deadline (0.1089ms)
✔ expired and cancelled public seller orders route to history (0.1582ms)
✔ expired and cancelled buyer inquiries route to history (0.1235ms)
✔ rejecting one quote leaves unexpired buyer RFQ in inquiry (0.1511ms)
✔ accepted quote waits for feed/confirmation despite old quote deadline: 2 (0.1143ms)
✔ accepted quote waits for feed/confirmation despite old quote deadline: 3 (0.0512ms)
✔ live position not archived by stale listing/quote deadline: 4 (0.1409ms)
✔ live position not archived by stale listing/quote deadline: 5 (0.0691ms)
✔ settled/arbitration/pending settlement retain their existing tabs (0.122ms)
✔ BigInt status and fresh replacement quote use their own state (0.1231ms)
✔ selected in-flight trade cannot be hidden by stale archive metadata (0.0994ms)
✔ list and unread badges share classification; archived history is not hidden again (2.3043ms)
ℹ tests 23
ℹ suites 0
ℹ pass 23
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 695.7979

```
stderr:
```text

```

### E:\nodejs\node.exe --test test/order-history-routing.test.cjs
Environment inputs: {"HISTORY_SOURCE_PREFIX":".tmp-deploy/order-history-routing-20261004/stage/","HISTORY_LIVE_FILE":".tmp-deploy/order-history-routing-20261004/live-orders.json"}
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
✔ baseline reproduces cancelled seller quote still appearing in quotes, not history (73.2733ms)
✔ cancelled quote -> history, not pre-trade, retained in all (0.3403ms)
✔ expired quote -> history, not pre-trade, retained in all (0.0928ms)
✔ rejected quote -> history, not pre-trade, retained in all (0.1169ms)
✔ pending quote whose deadline passed -> history, not pre-trade, retained in all (0.0993ms)
✔ exact quote deadline -> history, not pre-trade, retained in all (0.0816ms)
✔ archived quote -> history, not pre-trade, retained in all (0.0824ms)
✔ cancelled parent -> history, not pre-trade, retained in all (0.065ms)
✔ expired parent window -> history, not pre-trade, retained in all (0.0931ms)
✔ cancelled quote while parent awaits another seller -> history, not pre-trade, retained in all (0.1781ms)
✔ rejected quote while another seller holds -> history, not pre-trade, retained in all (0.0705ms)
✔ active seller quote remains in quote until its exact deadline (0.1245ms)
✔ expired and cancelled public seller orders route to history (0.1498ms)
✔ expired and cancelled buyer inquiries route to history (0.1419ms)
✔ rejecting one quote leaves unexpired buyer RFQ in inquiry (0.129ms)
✔ accepted quote waits for feed/confirmation despite old quote deadline: 2 (0.0912ms)
✔ accepted quote waits for feed/confirmation despite old quote deadline: 3 (0.0624ms)
✔ live position not archived by stale listing/quote deadline: 4 (0.117ms)
✔ live position not archived by stale listing/quote deadline: 5 (0.0597ms)
✔ settled/arbitration/pending settlement retain their existing tabs (0.1207ms)
✔ BigInt status and fresh replacement quote use their own state (0.1205ms)
✔ selected in-flight trade cannot be hidden by stale archive metadata (0.099ms)
✔ captured #206 and #217 cancelled quote records classify from actual chain states (0.7842ms)
✔ list and unread badges share classification; archived history is not hidden again (2.3081ms)
ℹ tests 24
ℹ suites 0
ℹ pass 24
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 664.9652

```
stderr:
```text

```

### E:\nodejs\node.exe --test test/dynamic-feed-payment.test.cjs
Environment inputs: {}
Exit: 0

stdout:
```text
BASELINE_CONFIRMED: direct request -> no pre-payment fee/payer/receipt dialog
✔ baseline: dynamic handler directly requests payment with no fee confirmation (4.8167ms)
✔ fee is read live, never assumed zero when RPC fails (3.5198ms)
✔ token identity mismatch blocks quote (3.1242ms)
✔ fee changes require new confirmation before wallet (1.1917ms)
✔ normal payer pays actual fee; approval and business tx have separate stages (8.9693ms)
✔ existing allowance does not request another approval (3.9686ms)
✔ fee changes after approval stop before charging (0.9296ms)
✔ insufficient balance, session switch, wallet rejection remain explicit (1.839ms)
✔ broadcast timeout preserves tx hash and pending stage (2.3453ms)
✔ repriced transaction uses replacement receipt; cancelled tx is not resubmitted (6.1229ms)
✔ actual cost is receipt transfer, not current quoted price; unrelated transfers excluded (3.9957ms)
✔ volume rule is fenced by live implementation identity, unknown implementation not free (3.0639ms)
✔ read timeout is explicit and never requests a wallet (6.1071ms)
✔ actual payment JSX renders payer, live fee, gas, states and verified receipt (237.1521ms)
✔ page routes dynamic feed through guarded confirmation; initial/final hooks preserved (2.3678ms)
ℹ tests 15
ℹ suites 0
ℹ pass 15
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 789.9906

```
stderr:
```text

```

### E:\nodejs\node.exe --test test/dynamic-risk-ui.test.cjs
Environment inputs: {}
Exit: 0

stdout:
```text
✔ frontend ABI exactly matches the contract tuple and decodes real #216 response (5.3365ms)
✔ malformed, unknown-code or wrong-side snapshot throws instead of defaulting to normal (1.1849ms)
✔ price, margin, status and deadline changes invalidate stale reader data (0.4657ms)
✔ risk reads time out and can be retried; late completion does not become current data (4.0919ms)
✔ buyer: locked 10, risk 3.97%, zero additions, deficit and minimum distinct (30.8172ms)
✔ seller: locked 10, risk 3.97%, zero additions, deficit and minimum distinct (3.9629ms)
✔ reader failure has explicit alert and retry, no guessed normal/added state, no risk percentage (2.5852ms)
✔ successful retry replaces error; 13 USDT pending state does not assert that a deposit occurred (7.6911ms)
✔ latest #216 price 8.00 risk 0% is liquidation, not a forced margin-call deposit button (1.1044ms)
✔ read hook records per-order failures, pins order and both readers to one block, and wires retry (0.5835ms)
ℹ tests 10
ℹ suites 0
ℹ pass 10
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 857.5743

```
stderr:
```text

```

### E:\nodejs\node.exe test/option-buyer-margin.test.cjs
Environment inputs: {}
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
Environment inputs: {}
Exit: 0

stdout:
```text
✔ 51 premium and 2 actual fees are separate: buyer expense 53, not premium 53 (1.4456ms)
✔ seller pending premium is income; buyer fees are not charged to seller (0.3076ms)
✔ release proves buyer payment, but not seller wallet arrival (0.171ms)
✔ confirmed premium receipt, not order status, proves seller collected it (0.1822ms)
✔ partial release and collection expose actual components without double counting (0.1701ms)
✔ feed and margin records are separate and never enter order PnL (1.242ms)
✔ missing historical fees and missing premium fields stay unverified, not fake zero/paid (0.1709ms)
✔ unconfirmed or wrong-wallet records and duplicate logs do not alter totals (0.1956ms)
✔ seller default uses only remaining locked plus actual released premium, not original nominal fee (0.1552ms)
✔ impossible premium accounting stays unverified (0.1947ms)
✔ cancelled refund clears premium obligation while fees and penalty remain distinct (0.2255ms)
✔ settled net uses actual wallet flows, not collateral-inclusive payout as profit (0.204ms)
✔ normal and margin-call sellers can add without waiting for the reader (0.9474ms)
✔ option buyers have no margin account, including stale reader allowances (0.2142ms)
✔ pre-trade, settlement, liquidation and timed-out margins stay closed (0.1993ms)
✔ minimum uses the negotiated rate, rounds up at token precision, and has no remainder exception (0.2025ms)
▶ holding margin risk calculation
  ✔ keeps reader basis points as raw integers instead of 18-decimal token amounts (0.6799ms)
  ✔ calculates all thresholds from the same fixed 1,000/100/5%/1% case (0.2096ms)
✔ holding margin risk calculation (1.8152ms)
▶ MyOrders pre-trade role routing
  ✔ keeps every buyer RFQ phase in the buyer-only inquiry tab (1.0577ms)
  ✔ routes public seller orders and seller quotes to the seller-only quote tab (0.2381ms)
  ✔ stops using pre-trade tabs after the order enters holding (0.163ms)
  ✔ does not expose another wallet role in either pre-trade tab (0.1153ms)
✔ MyOrders pre-trade role routing (2.8115ms)
▶ order progress and wallet-specific next action
  ✔ times initial feed from on-chain buyer acceptance, not the Feed task timestamp (0.819ms)
  ✔ does not invent a fallback countdown when chain configuration is missing (0.1142ms)
  ✔ has no separate seller-confirmation deadline after a successful initial feed (0.217ms)
  ✔ does not offer confirmation to an unselected seller quote (0.1451ms)
  ✔ does not call a MATCHED order with no price ready for seller confirmation (0.1094ms)
  ✔ never carries a countdown into cancelled or settled orders (1.0837ms)
  ✔ uses the buyer-acceptance step for a public seller listing (0.2444ms)
  ✔ does not show cancelled parent orders as still waiting on an alternative quote (0.1353ms)
  ✔ covers every actual chain status for both wallets (0.3007ms)
✔ order progress and wallet-specific next action (4.2702ms)
▶ buyer quote selection lifecycle
  ✔ does not count cancelled, rejected, or expired quotes against capacity (0.9009ms)
  ✔ keeps all active quotes actionable before selection (1.0535ms)
  ✔ locks non-selected quotes while the selected quote waits for initial Feed (0.1464ms)
  ✔ restores an active alternative when the order returns to quoting (0.1141ms)
  ✔ marks non-selected quotes after the selected quote becomes a live holding (0.1715ms)
  ✔ uses the accepted quote phase for the parent buyer order card (0.1365ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 0 (0.1681ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 1 (0.0931ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 2 (0.1218ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 3 (0.1904ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 4 (0.1074ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 5 (0.0551ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 6 (0.0965ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 7 (0.0458ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 8 (0.0871ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 9 (0.1064ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 10 (0.0455ms)
  ✔ keeps an accepted quote accepted after its former quote deadline (0.1161ms)
  ✔ does not describe an active but expired alternative as waiting (0.0863ms)
  ✔ exposes accepted quote terms from Feed waiting through the live trade (0.1098ms)
✔ buyer quote selection lifecycle (5.3555ms)
▶ seller holding order synchronization
  ✔ trusts a complete direct order refresh instead of retaining a stale holding status (1.2061ms)
  ✔ keeps an existing holding visible when a refresh temporarily returns no seller orders (0.1896ms)
  ✔ promotes the accepted seller quote to a holding when LIVE arrives (0.2252ms)
  ✔ does not regress a holding when a lagging RPC returns a pre-trade snapshot (0.1679ms)
  ✔ does not regress completed initial feed back to waiting while retaining quote enrichment (0.1472ms)
  ✔ keeps the returned initial price when an equal-status refresh contains zero values (0.1661ms)
  ✔ keeps seller confirmation on LIVE while stale pre-trade refreshes finish (0.2045ms)
✔ seller holding order synchronization (3.2211ms)
ℹ tests 58
ℹ suites 5
ℹ pass 58
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 354.4993

```
stderr:
```text

```

### E:\nodejs\node.exe E:\nodejs\node_modules\npm\bin\npm-cli.js --prefix frontend run build
Environment inputs: {}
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
dist/assets/index-BWASVyEK.js   1,227.32 kB │ gzip: 362.94 kB
✓ built in 3.45s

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

### E:\nodejs\node.exe E:\nodejs\node_modules\npm\bin\npm-cli.js --prefix .tmp-deploy/order-history-routing-20261004/stage/frontend run build
Environment inputs: {}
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
dist/index.html                     0.47 kB │ gzip:   0.30 kB
dist/assets/index-lJe6P0ql.css     87.53 kB │ gzip:  14.10 kB
dist/assets/index-BLZmjkWb.js   1,221.43 kB │ gzip: 360.99 kB
✓ built in 3.86s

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

### git apply --check --directory=.tmp-deploy/order-history-routing-20261004/patch-rehearsal .tmp-deploy/order-history-routing-20261004/change.patch
Environment inputs: {}
Exit: 0

stdout:
```text

```
stderr:
```text

```

### git apply --directory=.tmp-deploy/order-history-routing-20261004/patch-rehearsal .tmp-deploy/order-history-routing-20261004/change.patch
Environment inputs: {}
Exit: 0

stdout:
```text

```
stderr:
```text

```

### tar -czf .tmp-deploy/order-history-routing-20261004/frontend.tgz -C .tmp-deploy/order-history-routing-20261004/stage/frontend/dist .
Environment inputs: {}
Exit: 0

stdout:
```text

```
stderr:
```text

```

### tar -tzf .tmp-deploy/order-history-routing-20261004/frontend.tgz
Environment inputs: {}
Exit: 0

stdout:
```text
./
./assets/
./index.html
./vite.svg
./assets/index-BLZmjkWb.js
./assets/index-lJe6P0ql.css

```
stderr:
```text

```

### tar -czf .tmp-deploy/order-history-routing-20261004/modified.tgz frontend/src/pages/MyOrders.tsx test/order-history-routing.test.cjs
Environment inputs: {}
Exit: 0

stdout:
```text

```
stderr:
```text

```

### tar -tzf .tmp-deploy/order-history-routing-20261004/modified.tgz
Environment inputs: {}
Exit: 0

stdout:
```text
frontend/src/pages/MyOrders.tsx
test/order-history-routing.test.cjs

```
stderr:
```text

```

### powershell -NoProfile -File .tmp-deploy/order-history-routing-20261004/rollback.ps1 -Sandbox
Environment inputs: {}
Exit: 0

stdout:
```text
LOCAL_ROLLBACK_VERIFIED: original dirty files restored; task additions removed; other work preserved

```
stderr:
```text

```

### powershell -NoProfile -File .tmp-deploy/order-history-routing-20261004/rollback.ps1
Environment inputs: {}
Exit: 0

stdout:
```text
LOCAL_ROLLBACK_PREFLIGHT_OK

```
stderr:
```text

```

### E:\nodejs\node.exe .tmp-deploy/funding-ledger-20261003/remote.cjs pm2 list; sha256sum /opt/nst/app/frontend/assets/index-DPld5Xib.js
Environment inputs: {}
Exit: 0

stdout:
```text
┌────┬────────────────────────────┬─────────────┬─────────┬─────────┬──────────┬────────┬──────┬───────────┬──────────┬──────────┬──────────┬──────────┐
│ id │ name                       │ namespace   │ version │ mode    │ pid      │ uptime │ ↺    │ status    │ cpu      │ mem      │ user     │ watching │
├────┼────────────────────────────┼─────────────┼─────────┼─────────┼──────────┼────────┼──────┼───────────┼──────────┼──────────┼──────────┼──────────┤
│ 0  │ feedengine-backend         │ default     │ 1.0.0   │ fork    │ 612257   │ 20h    │ 1    │ online    │ 0%       │ 118.6mb  │ ubuntu   │ disabled │
│ 1  │ nst-initial-feed-keeper    │ default     │ N/A     │ fork    │ 920      │ 25D    │ 0    │ online    │ 0%       │ 81.2mb   │ ubuntu   │ disabled │
│ 2  │ nst-margin-keeper          │ default     │ N/A     │ fork    │ 388644   │ 9D     │ 2    │ online    │ 0%       │ 78.7mb   │ ubuntu   │ disabled │
└────┴────────────────────────────┴─────────────┴─────────┴─────────┴──────────┴────────┴──────┴───────────┴──────────┴──────────┴──────────┴──────────┘
2c67906ee6af1fb1e2ce9aacb325ea8e9aaf1a1689051ff4163efa42477002ad  /opt/nst/app/frontend/assets/index-DPld5Xib.js

```
stderr:
```text

```

### E:\nodejs\node.exe .tmp-deploy/upload-frontend-from-server-doc.js .tmp-deploy/order-history-routing-20261004/frontend.tgz
Environment inputs: {}
Exit: 0

stdout:
```text
Uploading F:\Unstandardized_Products\NST\.tmp-deploy\order-history-routing-20261004\frontend.tgz -> /tmp/frontend.tgz
BACKUP=/opt/nst/app/frontend.backup-20261004-150508
/opt/nst/app/frontend/assets/index-BLZmjkWb.js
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
Environment inputs: {}
Exit: 0

stdout:
```text
┌────┬────────────────────────────┬─────────────┬─────────┬─────────┬──────────┬────────┬──────┬───────────┬──────────┬──────────┬──────────┬──────────┐
│ id │ name                       │ namespace   │ version │ mode    │ pid      │ uptime │ ↺    │ status    │ cpu      │ mem      │ user     │ watching │
├────┼────────────────────────────┼─────────────┼─────────┼─────────┼──────────┼────────┼──────┼───────────┼──────────┼──────────┼──────────┼──────────┤
│ 0  │ feedengine-backend         │ default     │ 1.0.0   │ fork    │ 612257   │ 20h    │ 1    │ online    │ 0%       │ 118.5mb  │ ubuntu   │ disabled │
│ 1  │ nst-initial-feed-keeper    │ default     │ N/A     │ fork    │ 920      │ 25D    │ 0    │ online    │ 0%       │ 83.1mb   │ ubuntu   │ disabled │
│ 2  │ nst-margin-keeper          │ default     │ N/A     │ fork    │ 388644   │ 9D     │ 2    │ online    │ 0%       │ 78.2mb   │ ubuntu   │ disabled │
└────┴────────────────────────────┴─────────────┴─────────┴─────────┴──────────┴────────┴──────┴───────────┴──────────┴──────────┴──────────┴──────────┘

```
stderr:
```text

```

### powershell -NoProfile -File .tmp-deploy/order-history-routing-20261004/rollback-web.ps1
Environment inputs: {}
Exit: 0

stdout:
```text
UPLOAD_OK
REMOTE_ROLLBACK_PREFLIGHT_OK /opt/nst/app/frontend.backup-20261004-150508 2c67906ee6af1fb1e2ce9aacb325ea8e9aaf1a1689051ff4163efa42477002ad

```
stderr:
```text

```
