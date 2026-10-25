# 卖方主动建单 Gas 阻断修复

## Findings
- P1: SellerOrderModule._hasActiveSameClassSellerOrder scans every global OrderBook id, returning each full Order tuple. Gas grows with all wallets history. The buyer module already uses its own account index.
- Live read-only simulation: 219 global orders; both sampled wallets have sufficient USDT and vault allowance. Original module fails with 5m and 25m gas, succeeds with 90m. The candidate code, applied ONLY via eth_call state override, succeeds at 5m for both wallets. No user order/fee/approval transaction sent.
- This reproduces an independently confirmed creation blocker; the screenshot transaction hash is still needed to attribute that particular historical revert conclusively.
- Changed seller scan to getSellerOrders(actor), cached validity period. Kept all predicates and duplicate rejection; no early break because accepted RFQs may append old createdAt values. No storage fields, selectors, addresses, fee rules or access controls changed.
- Frontend preflight now uses the same 5m gas limit as the actual send; no increase to 90m, no Gas burn workaround. Receipt must be status1; failure keeps hash, distinguishes stage/exhausted gas, and preserves custom error data. Form now has progress + transaction link and synchronous repeated-click lock.

## Verification and release state
- Local baseline: 51 unrelated orders, 5m call reverts / 16m call succeeds. Modified: 219 unrelated orders, estimate 840427, used 799811 in the recorded fixture. Exact 51 USDT debit includes 50 margin + 1 creation fee. Local test funds only.
- Contract tests include duplicate/no debit, direction/asset/structure, cancellation/refund/repost, expiry/matched exclusion, nonchronological index, role/margin rules, and actual implementation upgrade + rollback preserving orders/balances/dependencies. Existing OrderBook architecture and public seller order flow also checked.
- ChainID97 proxy 0x7A24feF8bcD2744E34B8982e7389Ad9F3a17aa7b original implementation 0xb1a3DFa6a96Ba06F017195A6eDC61A0868953c8A. OpenZeppelin UUPS storage validation passes; runtime 13664 bytes <24576; signer admin role and core/dependency bindings verified. Rollback upgradeTo.staticCall passes, no broadcast.
- Web built in isolated previous-live stage; scope frontend/src/hooks/useContracts.ts, frontend/src/pages/CreateSellerOrder.tsx, frontend/src/utils/sellerOrderTransaction.ts. Root unpublished initial-feed timeout work is not included in this web package. Existing SSR/logic tests and builds pass; no connected-wallet browser or real user creation acceptance claimed.
- Pre-release phase: verify.cjs performed tests and simulation only. The subsequent user confirmation authorized testnet upgrade and web publication. The final published results below supersede the earlier pending-release state; candidate state override remains simulation evidence, not a user order.

## Artifacts
- Modified source F:\Unstandardized_Products\NST\.tmp-deploy\seller-create-20261004\modified.tgz; frontend F:\Unstandardized_Products\NST\.tmp-deploy\seller-create-20261004\frontend.tgz.
- Scoped diff F:\Unstandardized_Products\NST\.tmp-deploy\seller-create-20261004\change.patch; exact inputs/stdout/stderr/exit F:\Unstandardized_Products\NST\.tmp-deploy\seller-create-20261004\commands.json.
- Local rollback: powershell -NoProfile -File F:\Unstandardized_Products\NST\.tmp-deploy\seller-create-20261004\rollback.ps1 -Apply. Sandboxed restore and working-copy preflight passed; unrelated dirty work retained.
- Chain release is default validate only: node node_modules/hardhat/internal/cli/cli.js run --no-compile F:\Unstandardized_Products\NST\.tmp-deploy\seller-create-20261004\chain-release.ts --network bscTestnet. Only set SELLER_RELEASE_MODE=deploy after user confirmation. rollback-check remains read-only; rollback sends only after a recorded task upgrade.

## Literal records
### E:\nodejs\node.exe node_modules/hardhat/internal/cli/cli.js compile
Inputs: {}
Exit: 0
stdout:
```text
Nothing to compile
No need to generate any newer typings.

```
stderr:
```text

```

### E:\nodejs\node.exe node_modules/hardhat/internal/cli/cli.js test --no-compile test/SellerOrderCreateGas.test.ts test/OrderBookModules.test.ts
Inputs: {}
Exit: 0
stdout:
```text


  Seller order creation gas and index parity
BASELINE_SELLER_GAS globalOrders=51 5m=reverted 16m=passed noBroadcast=true
    √ baseline global scan exceeds 5m after unrelated order growth (1367ms)
MODIFIED_SELLER_GAS globalOrders=219 before=840427 after=840427 used=799811
    √ modified scan stays below 5m with 219 unrelated orders; exact 51 USDT debit and 50 margin (877ms)
    √ rejects active duplicate with no debit; allows distinct direction, structure and asset (207ms)
    √ cancellation releases margin and permits repost; expiry and matched records do not block (201ms)
    √ does not early-break on nonchronological accepted RFQ index entries (196ms)
    √ keeps authorization and option buyer margin rules (178ms)
LOCAL_CHAIN_UPGRADE_ROLLBACK_VERIFIED existing order/funds/dependencies preserved
    √ rehearses implementation upgrade and rollback while preserving orders, balances and dependencies (230ms)

  OrderBook module architecture
    √ creates a buyer RFQ, accepts a seller quote, and stores state in OrderBook (466ms)
    √ stores and returns the buyer RFQ asset category independently from market metadata (421ms)
    √ rejects invalid buyer margin rules by contract structure (437ms)
    √ stores overnight rate and win-win profit share on quote acceptance (432ms)


  11 passing (5s)


```
stderr:
```text

```

### E:\nodejs\node.exe node_modules/hardhat/internal/cli/cli.js test --no-compile test/MarketplaceFlowRules.test.ts --grep public seller order
Inputs: {}
Exit: 0
stdout:
```text


  NST marketplace flow rules
    √ keeps an accepted public seller order pending until feed return and seller confirmation (1423ms)
    √ stores public seller order margin-call terms separately from runtime deadlines (444ms)
    √ rejects a second active public seller order with the same class (495ms)
    √ rejects accepting expired public seller orders (551ms)


  4 passing (3s)


```
stderr:
```text

```

### E:\nodejs\node.exe --experimental-strip-types --test frontend/src/utils/sellerOrderTransaction.test.ts
Inputs: {}
Exit: 0
stdout:
```text
✔ seller order preflight precedes send; send skips estimation and waits for receipt (1.355ms)
✔ contract preflight failure does not open the wallet or send a transaction (0.5239ms)
✔ same-budget preflight prevents unlimited-success / bounded-send OOG mismatch (0.2189ms)
✔ receipt failure preserves hash and labels exhausted gas rather than claiming success (0.3163ms)
✔ wallet rejection has no broadcast hash; progress uses actual stages (0.2642ms)
✔ status-zero receipt is never accepted as a successful order (0.2242ms)
✔ known contract error selector survives the stage wrapper for readable business errors (0.1883ms)
ℹ tests 7
ℹ suites 0
ℹ pass 7
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 151.0028

```
stderr:
```text

```

### E:\nodejs\node.exe --test .tmp-deploy/seller-create-20261004/seller-presentation-tests.cjs
Inputs: {}
Exit: 0
stdout:
```text
✔ calculates spread seller-order fees with overnight rate in percent per day (0.801ms)
✔ shows only the actual seller creation funding requirement (0.1308ms)
✔ builds structure-specific seller collection rows (14.4641ms)
✔ formats token display amounts with thousands separators (0.258ms)
✔ keeps opening fee rate for every seller-order structure submission (0.7764ms)
✔ validates required seller margin and date order before publishing (1.4445ms)
✔ validates seller maintenance line above liquidation line (0.1845ms)
✔ builds createSellerOrder params from seller form controls (0.9521ms)
✔ rejects seller USDC settlement before unsupported backend call (0.1141ms)
✔ orders createSellerOrder args to match OptionsCore ABI (10.2795ms)
ℹ tests 10
ℹ suites 0
ℹ pass 10
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 248.6368

```
stderr:
```text

```

### E:\nodejs\node.exe --test test/buyer-hall-quotes.test.cjs test/quote-collapse.test.cjs test/quote-condition-design.test.cjs
Inputs: {}
Exit: 0
stdout:
```text
BASELINE_CONFIRMED independent counter/detail reads; nonowner hides quote records without identifying owner wallet
READ_ONLY_LIVE_SAMPLE block=134787098 quoteId=127 capacity=0/5 expired=true broadcast=false
✔ baseline reproduces missing owner-wallet explanation and independent count/detail state (2.2841ms)
✔ unsigned: no chain quote => zero capacity (0.1834ms)
✔ approval-pending: no chain quote => zero capacity (0.0785ms)
✔ wallet-rejected: no chain quote => zero capacity (0.0953ms)
✔ unmined: no chain quote => zero capacity (0.103ms)
✔ reverted: no chain quote => zero capacity (0.0747ms)
✔ confirmed active quote counts and appears to buyer before buyer signature (0.659ms)
✔ expiry boundary, cancellation, rejection, acceptance and invalid drafts do not count (0.163ms)
✔ seller sees own quote only; other/unconnected wallets see no private quotes (0.1469ms)
✔ new detail snapshot wins over delayed hall refresh (0.2803ms)
✔ read failure retains verified records with explicit error, then successful retry replaces both (0.158ms)
✔ actual page JSX: buyer sees 1/5 and full confirmed quote before accepting (171.9447ms)
✔ actual page JSX: unsigned quote does not produce ghost 1/5 (73.7072ms)
✔ actual page JSX: wrong wallet has role explanation and switch entry, no other quote values (63.2536ms)
✔ actual page JSX: own seller quote visible; failed read displays unknown capacity and disables accept (139.7987ms)
✔ page guards session changes and uses shared snapshot, not local optimistic count (0.945ms)
✔ live order #219 sample is a mined quote, currently expired; no transaction broadcast (0.5329ms)
BASELINE_COLLAPSE_CONFIRMED: no master toggle; six summary tiles always visible; modified master hides details, retains four summary fields
✔ master expanded=true: four-field summary persists; details visibility follows flag (7.0863ms)
✔ master expanded=false: four-field summary persists; details visibility follows flag (0.7265ms)
✔ master toggle expanded=true: label, accessibility, one callback and no bubbling (0.2845ms)
✔ master toggle expanded=false: label, accessibility, one callback and no bubbling (0.1133ms)
✔ seller trade information owns its collapse button and price-decision controls (1.2867ms)
✔ buyer trade panel keeps existing non-collapsible behavior (0.5533ms)
✔ real page wiring covers submitted and public seller quote cards with account/chain scoped state (2.4467ms)
✔ baseline lacked master collapse and always rendered six summary tiles (3.4353ms)
BASELINE_CONFIRMED: pending quote displays lifecycle label and per-quote status table; modified decision area is blank
✔ unacted/nondecision quote status 0: blank decision area (7.7055ms)
✔ unacted/nondecision quote status 3: blank decision area (0.3251ms)
✔ unacted/nondecision quote status 4: blank decision area (0.2706ms)
✔ unacted/nondecision quote status -1: blank decision area (0.2826ms)
✔ unacted/nondecision quote status 9: blank decision area (0.316ms)
✔ unacted/nondecision quote status NaN: blank decision area (0.2935ms)
✔ confirmed status 1: exact result and library icon (0.9021ms)
✔ confirmed status 2: exact result and library icon (0.3349ms)
✔ both buyer and seller share identical row frame, metrics and status (3.2458ms)
✔ selected quote border and single four-column trade panel (1.3682ms)
✔ page integration preserves gating, details, and conditional trade information (2.6481ms)
✔ baseline pending quote incorrectly displays its lifecycle badge/status cells (4.514ms)
ℹ tests 37
ℹ suites 0
ℹ pass 37
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 832.4452

```
stderr:
```text

```

### E:\nodejs\node.exe --test test/buyer-hall-quotes.test.cjs test/quote-collapse.test.cjs test/quote-condition-design.test.cjs
Inputs: {"HALL_SOURCE_PREFIX":".tmp-deploy/seller-create-20261004/stage/","QUOTE_SOURCE_PREFIX":".tmp-deploy/seller-create-20261004/stage/"}
Exit: 0
stdout:
```text
BASELINE_CONFIRMED independent counter/detail reads; nonowner hides quote records without identifying owner wallet
READ_ONLY_LIVE_SAMPLE block=134787098 quoteId=127 capacity=0/5 expired=true broadcast=false
✔ baseline reproduces missing owner-wallet explanation and independent count/detail state (1.8095ms)
✔ unsigned: no chain quote => zero capacity (0.1862ms)
✔ approval-pending: no chain quote => zero capacity (0.0862ms)
✔ wallet-rejected: no chain quote => zero capacity (0.1223ms)
✔ unmined: no chain quote => zero capacity (0.0986ms)
✔ reverted: no chain quote => zero capacity (0.0733ms)
✔ confirmed active quote counts and appears to buyer before buyer signature (0.7017ms)
✔ expiry boundary, cancellation, rejection, acceptance and invalid drafts do not count (0.1575ms)
✔ seller sees own quote only; other/unconnected wallets see no private quotes (0.1495ms)
✔ new detail snapshot wins over delayed hall refresh (0.2209ms)
✔ read failure retains verified records with explicit error, then successful retry replaces both (0.1439ms)
✔ actual page JSX: buyer sees 1/5 and full confirmed quote before accepting (178.5294ms)
✔ actual page JSX: unsigned quote does not produce ghost 1/5 (72.3985ms)
✔ actual page JSX: wrong wallet has role explanation and switch entry, no other quote values (62.0959ms)
✔ actual page JSX: own seller quote visible; failed read displays unknown capacity and disables accept (139.7309ms)
✔ page guards session changes and uses shared snapshot, not local optimistic count (0.9941ms)
✔ live order #219 sample is a mined quote, currently expired; no transaction broadcast (0.4006ms)
BASELINE_COLLAPSE_CONFIRMED: no master toggle; six summary tiles always visible; modified master hides details, retains four summary fields
✔ master expanded=true: four-field summary persists; details visibility follows flag (7.2242ms)
✔ master expanded=false: four-field summary persists; details visibility follows flag (0.6081ms)
✔ master toggle expanded=true: label, accessibility, one callback and no bubbling (0.2681ms)
✔ master toggle expanded=false: label, accessibility, one callback and no bubbling (0.1192ms)
✔ seller trade information owns its collapse button and price-decision controls (1.2405ms)
✔ buyer trade panel keeps existing non-collapsible behavior (0.5257ms)
✔ real page wiring covers submitted and public seller quote cards with account/chain scoped state (2.3706ms)
✔ baseline lacked master collapse and always rendered six summary tiles (2.8798ms)
BASELINE_CONFIRMED: pending quote displays lifecycle label and per-quote status table; modified decision area is blank
✔ unacted/nondecision quote status 0: blank decision area (6.428ms)
✔ unacted/nondecision quote status 3: blank decision area (0.3708ms)
✔ unacted/nondecision quote status 4: blank decision area (0.2465ms)
✔ unacted/nondecision quote status -1: blank decision area (0.2621ms)
✔ unacted/nondecision quote status 9: blank decision area (0.2884ms)
✔ unacted/nondecision quote status NaN: blank decision area (0.2894ms)
✔ confirmed status 1: exact result and library icon (0.8764ms)
✔ confirmed status 2: exact result and library icon (0.3068ms)
✔ both buyer and seller share identical row frame, metrics and status (1.4544ms)
✔ selected quote border and single four-column trade panel (3.1174ms)
✔ page integration preserves gating, details, and conditional trade information (2.6909ms)
✔ baseline pending quote incorrectly displays its lifecycle badge/status cells (2.4827ms)
ℹ tests 37
ℹ suites 0
ℹ pass 37
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 820.2263

```
stderr:
```text

```

### E:\nodejs\node.exe --experimental-strip-types --test frontend/src/utils/marginActions.test.ts frontend/src/utils/holdingPnl.test.ts test/margin-risk-calculation.test.mjs test/seller-order-sync.test.mjs test/quote-selection-lifecycle.test.mjs test/order-progress.test.mjs test/my-order-tab-routing.test.mjs
Inputs: {}
Exit: 0
stdout:
```text
✔ 51 premium and 2 actual fees are separate: buyer expense 53, not premium 53 (1.4582ms)
✔ seller pending premium is income; buyer fees are not charged to seller (0.2669ms)
✔ release proves buyer payment, but not seller wallet arrival (0.1682ms)
✔ confirmed premium receipt, not order status, proves seller collected it (0.1906ms)
✔ partial release and collection expose actual components without double counting (0.172ms)
✔ feed and margin records are separate and never enter order PnL (0.2238ms)
✔ missing historical fees and missing premium fields stay unverified, not fake zero/paid (1.1949ms)
✔ unconfirmed or wrong-wallet records and duplicate logs do not alter totals (0.222ms)
✔ seller default uses only remaining locked plus actual released premium, not original nominal fee (0.1733ms)
✔ impossible premium accounting stays unverified (0.1907ms)
✔ cancelled refund clears premium obligation while fees and penalty remain distinct (0.2306ms)
✔ settled net uses actual wallet flows, not collateral-inclusive payout as profit (0.2085ms)
✔ normal and margin-call sellers can add without waiting for the reader (0.8051ms)
✔ option buyers have no margin account, including stale reader allowances (0.1669ms)
✔ pre-trade, settlement, liquidation and timed-out margins stay closed (0.1707ms)
✔ minimum uses the negotiated rate, rounds up at token precision, and has no remainder exception (0.1471ms)
▶ holding margin risk calculation
  ✔ keeps reader basis points as raw integers instead of 18-decimal token amounts (0.6786ms)
  ✔ calculates all thresholds from the same fixed 1,000/100/5%/1% case (0.2131ms)
✔ holding margin risk calculation (1.8025ms)
▶ MyOrders pre-trade role routing
  ✔ keeps every buyer RFQ phase in the buyer-only inquiry tab (0.8109ms)
  ✔ routes public seller orders and seller quotes to the seller-only quote tab (0.2132ms)
  ✔ stops using pre-trade tabs after the order enters holding (0.2279ms)
  ✔ does not expose another wallet role in either pre-trade tab (0.1713ms)
✔ MyOrders pre-trade role routing (2.4632ms)
▶ order progress and wallet-specific next action
  ✔ times initial feed from on-chain buyer acceptance, not the Feed task timestamp (0.8154ms)
  ✔ does not invent a fallback countdown when chain configuration is missing (0.1317ms)
  ✔ has no separate seller-confirmation deadline after a successful initial feed (0.2173ms)
  ✔ does not offer confirmation to an unselected seller quote (0.1336ms)
  ✔ does not call a MATCHED order with no price ready for seller confirmation (0.1142ms)
  ✔ never carries a countdown into cancelled or settled orders (0.1638ms)
  ✔ uses the buyer-acceptance step for a public seller listing (0.1685ms)
  ✔ does not show cancelled parent orders as still waiting on an alternative quote (0.1553ms)
  ✔ covers every actual chain status for both wallets (0.3179ms)
✔ order progress and wallet-specific next action (4.1224ms)
▶ buyer quote selection lifecycle
  ✔ does not count cancelled, rejected, or expired quotes against capacity (0.8231ms)
  ✔ keeps all active quotes actionable before selection (0.9647ms)
  ✔ locks non-selected quotes while the selected quote waits for initial Feed (0.2034ms)
  ✔ restores an active alternative when the order returns to quoting (0.1727ms)
  ✔ marks non-selected quotes after the selected quote becomes a live holding (0.1579ms)
  ✔ uses the accepted quote phase for the parent buyer order card (0.1294ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 0 (0.1485ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 1 (0.1028ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 2 (0.1499ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 3 (0.2039ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 4 (0.0937ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 5 (0.0635ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 6 (0.0986ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 7 (0.0464ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 8 (0.0976ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 9 (0.0608ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 10 (0.0541ms)
  ✔ keeps an accepted quote accepted after its former quote deadline (0.2093ms)
  ✔ does not describe an active but expired alternative as waiting (0.0857ms)
  ✔ exposes accepted quote terms from Feed waiting through the live trade (0.0935ms)
✔ buyer quote selection lifecycle (5.306ms)
▶ seller holding order synchronization
  ✔ trusts a complete direct order refresh instead of retaining a stale holding status (1.1805ms)
  ✔ keeps an existing holding visible when a refresh temporarily returns no seller orders (0.1643ms)
  ✔ promotes the accepted seller quote to a holding when LIVE arrives (0.2295ms)
  ✔ does not regress a holding when a lagging RPC returns a pre-trade snapshot (0.1424ms)
  ✔ does not regress completed initial feed back to waiting while retaining quote enrichment (0.1504ms)
  ✔ keeps the returned initial price when an equal-status refresh contains zero values (0.1617ms)
  ✔ keeps seller confirmation on LIVE while stale pre-trade refreshes finish (0.2048ms)
✔ seller holding order synchronization (3.1861ms)
ℹ tests 58
ℹ suites 5
ℹ pass 58
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 385.6579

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
dist/assets/index-ODaXEWot.js          1,230.86 kB │ gzip: 365.62 kB
✓ built in 2.98s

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

### E:\nodejs\node.exe E:\nodejs\node_modules\npm\bin\npm-cli.js --prefix .tmp-deploy/seller-create-20261004/stage/frontend run build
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
dist/assets/index-BziHX4HL.js          1,224.96 kB │ gzip: 363.51 kB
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

### E:\nodejs\node.exe node_modules/hardhat/internal/cli/cli.js run --no-compile .tmp-deploy/seller-create-20261004/chain-release.ts --network bscTestnet
Inputs: {}
Exit: 0
stdout:
```text
SELLER_STORAGE_LAYOUT_VALIDATED proxy=0x7A24feF8bcD2744E34B8982e7389Ad9F3a17aa7b baseline=0xb1a3DFa6a96Ba06F017195A6eDC61A0868953c8A candidateBytes=13664

```
stderr:
```text

```

### E:\nodejs\node.exe node_modules/hardhat/internal/cli/cli.js run --no-compile .tmp-deploy/seller-create-20261004/chain-release.ts --network bscTestnet
Inputs: {"SELLER_RELEASE_MODE":"rollback-check"}
Exit: 0
stdout:
```text
CHAIN_ROLLBACK_PREFLIGHT_OK no transaction sent

```
stderr:
```text

```

### E:\nodejs\node.exe .tmp-deploy/seller-create-20261004/probe.cjs
Inputs: {"COMPARE_CANDIDATE":"1"}
Exit: 0
stdout:
```text
{
  "chainId": 97,
  "blockNumber": 134789930,
  "timestamp": 1791102428,
  "blockGasLimit": "99512394",
  "broadcast": false,
  "orderCount": 219,
  "config": {
    "creationFee": "1000000000000000000",
    "minMarginRate": "1000",
    "minExerciseDelay": "1",
    "maxExerciseDelay": "5",
    "maxConsecutiveDays": "10",
    "minArbitrationWindow": "3600",
    "maxArbitrationWindow": "172800"
  },
  "actors": [
    {
      "actor": "0x937250E937eD956eD73fB8988FFe3fACB4bc4EeC",
      "balance": "9668200000000000000000",
      "allowance": "471600000000000000000",
      "sellerOrders": [
        199,
        204,
        211
      ],
      "calls": [
        {
          "gas": 5000000,
          "success": false,
          "error": {
            "code": "CALL_EXCEPTION",
            "message": "missing revert data (action=\"call\", data=null, reason=null, transaction={ \"data\": \"0x192092e900000000000000000000000000000000000000000000000000000000000004000000000000000000000000000000000000000000000000000000000000000440000000000000000000000000000000000000000000000000000000000000048000000000000000000000000000000000000000000000000000000000000004c00000000000000000000000000000000000000000000000000000000000000500000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001b1ae4d6e2ef500000000000000000000000000000000000000000000000000000000000006b38b4dc00000000000000000000000000000000000000000000000000000000000001f4000000000000000000000000000000000000000000000002b5e3af16b1880000000000000000000000000000000000000000000000000000000000000000006400000000000000000000000000000000000000000000000000000000000001f400000000000000000000000000000000000000000000000000000000000000640000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000006ae0833e637d1d99f3fcb6204860386f6a6713c0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000003000000000000000000000000000000000000000000000000000000000000000a0000000000000000000000000000000000000000000000000000000000000e10000000000000000000000000000000000000000000000000000000000000a8c0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ce8b4b5e5b79ee88c85e58fb00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000636303035313900000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000009e4b88ae4baa4e689800000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ce4b8ade59bbde5a4a7e9998600000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000004362e383000000000000000000000000000000000000000000000000000000000\", \"from\": \"0x937250E937eD956eD73fB8988FFe3fACB4bc4EeC\", \"to\": \"0x727EE51074cEC53123a7E1b10353A9ae98A4B4aB\" }, invocation=null, revert=null, code=CALL_EXCEPTION, version=6.16.0)",
            "data": null,
            "providerError": {
              "code": 3,
              "message": "execution reverted"
            }
          }
        },
        {
          "gas": 25000000,
          "success": false,
          "error": {
            "code": "CALL_EXCEPTION",
            "message": "missing revert data (action=\"call\", data=null, reason=null, transaction={ \"data\": \"0x192092e900000000000000000000000000000000000000000000000000000000000004000000000000000000000000000000000000000000000000000000000000000440000000000000000000000000000000000000000000000000000000000000048000000000000000000000000000000000000000000000000000000000000004c00000000000000000000000000000000000000000000000000000000000000500000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001b1ae4d6e2ef500000000000000000000000000000000000000000000000000000000000006b38b4dc00000000000000000000000000000000000000000000000000000000000001f4000000000000000000000000000000000000000000000002b5e3af16b1880000000000000000000000000000000000000000000000000000000000000000006400000000000000000000000000000000000000000000000000000000000001f400000000000000000000000000000000000000000000000000000000000000640000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000006ae0833e637d1d99f3fcb6204860386f6a6713c0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000003000000000000000000000000000000000000000000000000000000000000000a0000000000000000000000000000000000000000000000000000000000000e10000000000000000000000000000000000000000000000000000000000000a8c0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ce8b4b5e5b79ee88c85e58fb00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000636303035313900000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000009e4b88ae4baa4e689800000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ce4b8ade59bbde5a4a7e9998600000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000004362e383000000000000000000000000000000000000000000000000000000000\", \"from\": \"0x937250E937eD956eD73fB8988FFe3fACB4bc4EeC\", \"to\": \"0x727EE51074cEC53123a7E1b10353A9ae98A4B4aB\" }, invocation=null, revert=null, code=CALL_EXCEPTION, version=6.16.0)",
            "data": null,
            "providerError": {
              "code": 3,
              "message": "execution reverted"
            }
          }
        },
        {
          "gas": 90000000,
          "success": true,
          "result": "0x00000000000000000000000000000000000000000000000000000000000000dc"
        }
      ],
      "estimateError": {
        "code": "CALL_EXCEPTION",
        "message": "missing revert data (action=\"estimateGas\", data=null, reason=null, transaction={ \"data\": \"0x192092e900000000000000000000000000000000000000000000000000000000000004000000000000000000000000000000000000000000000000000000000000000440000000000000000000000000000000000000000000000000000000000000048000000000000000000000000000000000000000000000000000000000000004c00000000000000000000000000000000000000000000000000000000000000500000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001b1ae4d6e2ef500000000000000000000000000000000000000000000000000000000000006b38b4dc00000000000000000000000000000000000000000000000000000000000001f4000000000000000000000000000000000000000000000002b5e3af16b1880000000000000000000000000000000000000000000000000000000000000000006400000000000000000000000000000000000000000000000000000000000001f400000000000000000000000000000000000000000000000000000000000000640000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000006ae0833e637d1d99f3fcb6204860386f6a6713c0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000003000000000000000000000000000000000000000000000000000000000000000a0000000000000000000000000000000000000000000000000000000000000e10000000000000000000000000000000000000000000000000000000000000a8c0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ce8b4b5e5b79ee88c85e58fb00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000636303035313900000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000009e4b88ae4baa4e689800000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ce4b8ade59bbde5a4a7e9998600000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000004362e383000000000000000000000000000000000000000000000000000000000\", \"from\": \"0x937250E937eD956eD73fB8988FFe3fACB4bc4EeC\", \"to\": \"0x727EE51074cEC53123a7E1b10353A9ae98A4B4aB\" }, invocation=null, revert=null, code=CALL_EXCEPTION, version=6.16.0)",
        "data": null,
        "providerError": {
          "code": 3,
          "message": "execution reverted"
        }
      },
      "candidateSimulation": {
        "gas": 5000000,
        "success": true,
        "result": "0x00000000000000000000000000000000000000000000000000000000000000dc",
        "stateOverride": true,
        "broadcast": false
      }
    },
    {
      "actor": "0x27ACB338cdA60B3C164365239b2eBc01001340D8",
      "balance": "459231930000000000000000",
      "allowance": "468867030000000000000000",
      "sellerOrders": [
        33,
        65,
        67,
        70,
        71,
        73,
        76,
        78,
        79,
        82,
        83,
        84,
        86,
        119,
        147,
        149,
        160,
        161,
        162,
        168,
        210
      ],
      "calls": [
        {
          "gas": 5000000,
          "success": false,
          "error": {
            "code": "CALL_EXCEPTION",
            "message": "missing revert data (action=\"call\", data=null, reason=null, transaction={ \"data\": \"0x192092e900000000000000000000000000000000000000000000000000000000000004000000000000000000000000000000000000000000000000000000000000000440000000000000000000000000000000000000000000000000000000000000048000000000000000000000000000000000000000000000000000000000000004c00000000000000000000000000000000000000000000000000000000000000500000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001b1ae4d6e2ef500000000000000000000000000000000000000000000000000000000000006b38b4dc00000000000000000000000000000000000000000000000000000000000001f4000000000000000000000000000000000000000000000002b5e3af16b1880000000000000000000000000000000000000000000000000000000000000000006400000000000000000000000000000000000000000000000000000000000001f400000000000000000000000000000000000000000000000000000000000000640000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000006ae0833e637d1d99f3fcb6204860386f6a6713c0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000003000000000000000000000000000000000000000000000000000000000000000a0000000000000000000000000000000000000000000000000000000000000e10000000000000000000000000000000000000000000000000000000000000a8c0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ce8b4b5e5b79ee88c85e58fb00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000636303035313900000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000009e4b88ae4baa4e689800000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ce4b8ade59bbde5a4a7e9998600000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000004362e383000000000000000000000000000000000000000000000000000000000\", \"from\": \"0x27ACB338cdA60B3C164365239b2eBc01001340D8\", \"to\": \"0x727EE51074cEC53123a7E1b10353A9ae98A4B4aB\" }, invocation=null, revert=null, code=CALL_EXCEPTION, version=6.16.0)",
            "data": null,
            "providerError": {
              "code": 3,
              "message": "execution reverted"
            }
          }
        },
        {
          "gas": 25000000,
          "success": false,
          "error": {
            "code": "CALL_EXCEPTION",
            "message": "missing revert data (action=\"call\", data=null, reason=null, transaction={ \"data\": \"0x192092e900000000000000000000000000000000000000000000000000000000000004000000000000000000000000000000000000000000000000000000000000000440000000000000000000000000000000000000000000000000000000000000048000000000000000000000000000000000000000000000000000000000000004c00000000000000000000000000000000000000000000000000000000000000500000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001b1ae4d6e2ef500000000000000000000000000000000000000000000000000000000000006b38b4dc00000000000000000000000000000000000000000000000000000000000001f4000000000000000000000000000000000000000000000002b5e3af16b1880000000000000000000000000000000000000000000000000000000000000000006400000000000000000000000000000000000000000000000000000000000001f400000000000000000000000000000000000000000000000000000000000000640000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000006ae0833e637d1d99f3fcb6204860386f6a6713c0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000003000000000000000000000000000000000000000000000000000000000000000a0000000000000000000000000000000000000000000000000000000000000e10000000000000000000000000000000000000000000000000000000000000a8c0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ce8b4b5e5b79ee88c85e58fb00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000636303035313900000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000009e4b88ae4baa4e689800000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ce4b8ade59bbde5a4a7e9998600000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000004362e383000000000000000000000000000000000000000000000000000000000\", \"from\": \"0x27ACB338cdA60B3C164365239b2eBc01001340D8\", \"to\": \"0x727EE51074cEC53123a7E1b10353A9ae98A4B4aB\" }, invocation=null, revert=null, code=CALL_EXCEPTION, version=6.16.0)",
            "data": null,
            "providerError": {
              "code": 3,
              "message": "execution reverted"
            }
          }
        },
        {
          "gas": 90000000,
          "success": true,
          "result": "0x00000000000000000000000000000000000000000000000000000000000000dc"
        }
      ],
      "estimateError": {
        "code": "CALL_EXCEPTION",
        "message": "missing revert data (action=\"estimateGas\", data=null, reason=null, transaction={ \"data\": \"0x192092e900000000000000000000000000000000000000000000000000000000000004000000000000000000000000000000000000000000000000000000000000000440000000000000000000000000000000000000000000000000000000000000048000000000000000000000000000000000000000000000000000000000000004c00000000000000000000000000000000000000000000000000000000000000500000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001b1ae4d6e2ef500000000000000000000000000000000000000000000000000000000000006b38b4dc00000000000000000000000000000000000000000000000000000000000001f4000000000000000000000000000000000000000000000002b5e3af16b1880000000000000000000000000000000000000000000000000000000000000000006400000000000000000000000000000000000000000000000000000000000001f400000000000000000000000000000000000000000000000000000000000000640000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000006ae0833e637d1d99f3fcb6204860386f6a6713c0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000003000000000000000000000000000000000000000000000000000000000000000a0000000000000000000000000000000000000000000000000000000000000e10000000000000000000000000000000000000000000000000000000000000a8c0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ce8b4b5e5b79ee88c85e58fb00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000636303035313900000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000009e4b88ae4baa4e689800000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ce4b8ade59bbde5a4a7e9998600000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000004362e383000000000000000000000000000000000000000000000000000000000\", \"from\": \"0x27ACB338cdA60B3C164365239b2eBc01001340D8\", \"to\": \"0x727EE51074cEC53123a7E1b10353A9ae98A4B4aB\" }, invocation=null, revert=null, code=CALL_EXCEPTION, version=6.16.0)",
        "data": null,
        "providerError": {
          "code": 3,
          "message": "execution reverted"
        }
      },
      "candidateSimulation": {
        "gas": 5000000,
        "success": true,
        "result": "0x00000000000000000000000000000000000000000000000000000000000000dc",
        "stateOverride": true,
        "broadcast": false
      }
    }
  ]
}

```
stderr:
```text

```

### git apply --check --directory=.tmp-deploy/seller-create-20261004/patch-rehearsal .tmp-deploy/seller-create-20261004/change.patch
Inputs: {}
Exit: 0
stdout:
```text

```
stderr:
```text

```

### git apply --directory=.tmp-deploy/seller-create-20261004/patch-rehearsal .tmp-deploy/seller-create-20261004/change.patch
Inputs: {}
Exit: 0
stdout:
```text

```
stderr:
```text

```

### tar -czf .tmp-deploy/seller-create-20261004/frontend.tgz -C .tmp-deploy/seller-create-20261004/stage/frontend/dist .
Inputs: {}
Exit: 0
stdout:
```text

```
stderr:
```text

```

### tar -tzf .tmp-deploy/seller-create-20261004/frontend.tgz
Inputs: {}
Exit: 0
stdout:
```text
./
./assets/
./index.html
./vite.svg
./assets/index-B2EjseF1.css
./assets/index-BziHX4HL.js
./assets/PhCaretDown-ddSjwcwm.js
./assets/PhCheckCircle-C_i-3asS.js
./assets/PhXCircle-DhIu27cf.js
./assets/property-CnFDNXw5.js

```
stderr:
```text

```

### tar -czf .tmp-deploy/seller-create-20261004/modified.tgz contracts/modules/SellerOrderModule.sol frontend/src/hooks/useContracts.ts frontend/src/pages/CreateSellerOrder.tsx frontend/src/utils/sellerOrderTransaction.ts frontend/src/utils/sellerOrderTransaction.test.ts test/SellerOrderCreateGas.test.ts
Inputs: {}
Exit: 0
stdout:
```text

```
stderr:
```text

```

### tar -tzf .tmp-deploy/seller-create-20261004/modified.tgz
Inputs: {}
Exit: 0
stdout:
```text
contracts/modules/SellerOrderModule.sol
frontend/src/hooks/useContracts.ts
frontend/src/pages/CreateSellerOrder.tsx
frontend/src/utils/sellerOrderTransaction.ts
frontend/src/utils/sellerOrderTransaction.test.ts
test/SellerOrderCreateGas.test.ts

```
stderr:
```text

```

### powershell -NoProfile -File .tmp-deploy/seller-create-20261004/rollback.ps1 -Sandbox
Inputs: {}
Exit: 0
stdout:
```text
LOCAL_ROLLBACK_VERIFIED: original dirty files restored; task additions removed; other work preserved

```
stderr:
```text

```

### powershell -NoProfile -File .tmp-deploy/seller-create-20261004/rollback.ps1
Inputs: {}
Exit: 0
stdout:
```text
LOCAL_ROLLBACK_PREFLIGHT_OK

```
stderr:
```text

```

# Confirmed testnet and web publication
- User explicitly confirmed upgrading BSC Testnet and publishing the webpage. Only SellerOrderModule implementation and the isolated static frontend changed.
- Proxy unchanged 0x7A24feF8bcD2744E34B8982e7389Ad9F3a17aa7b. Implementation 0xb1a3DFa6a96Ba06F017195A6eDC61A0868953c8A -> 0xE1b6093626ae46c51B494c7C6EAde383c46FBac0. Successful upgrade receipt 0x3d79c8638d3196f129ccf5761c1c944225e02479e6a0414e7b49844c21c58d00 block 134792858 status1.
- Deployed runtime matches the audited candidate artifact; storage layout, admin role, core binding and config/orderBook/vaultManager/usdt dependencies verified unchanged.
- Live baseline from block 134789930: both sampled callers fail 5m creation simulation. After actual upgrade, block 134792901: both callers now pass 5m eth_call WITHOUT state override. Estimated gas 0x937250E937eD956eD73fB8988FFe3fACB4bc4EeC: 1238148; 0x27ACB338cdA60B3C164365239b2eBc01001340D8: 3584481. This proves the old Gas blocker is removed; no user signed order/fee/feed transaction was sent.
- State comparison: sampled orders #199/#211/#213/#216/#219 complete ABI digests and sampled user/vault USDT balances unchanged; other eight proxy implementations unchanged. These are samples, not an all-ledger reconciliation.
- Web entry /nst/assets/index-BziHX4HL.js SHA256 beefc0e6f02750d4ecf2b147d49a831be9717ec137ab7ae8019d972fa7434d10. All 6 JS/CSS resources HTTP200 and byte-for-byte equal to the already-tested isolated package. Backend/keeper PIDs unchanged, no restart.
- Previous webpage backup /opt/nst/app/frontend.backup-20261004-164953. Web and chain rollback preflight passed after upgrade; local sandbox rollback and test-chain actual implementation round-trip passed earlier. No actual production rollback performed.
- Real connected seller-wallet creation remains business acceptance, separate from live read-only simulation and deployment checks. Historical screenshot failure attribution still requires its tx hash.
## Four roles and rollback
- Modified package F:\Unstandardized_Products\NST\.tmp-deploy\seller-create-20261004\modified.tgz; published web package F:\Unstandardized_Products\NST\.tmp-deploy\seller-create-20261004\frontend.tgz.
- Diff F:\Unstandardized_Products\NST\.tmp-deploy\seller-create-20261004\change.patch.
- Exact baseline/modified/publication commands, inputs, literal outputs and exit statuses in this record, commands.json and publish-commands.json.
- Local F:\Unstandardized_Products\NST\.tmp-deploy\seller-create-20261004\rollback.ps1 -Apply; webpage F:\Unstandardized_Products\NST\.tmp-deploy\seller-create-20261004\rollback-web.ps1 -Apply; chain F:\Unstandardized_Products\NST\.tmp-deploy\seller-create-20261004\rollback-chain.ps1 -Apply. Omitting -Apply only verifies. Chain rollback restores the old Gas behavior, so do not execute it casually.
## Literal publication records
### E:\nodejs\node.exe node_modules/hardhat/internal/cli/cli.js run --no-compile .tmp-deploy/seller-create-20261004/chain-release.ts --network bscTestnet
Inputs: {"SELLER_RELEASE_MODE":"validate"}
Exit: 0
stdout:
```text
SELLER_STORAGE_LAYOUT_VALIDATED proxy=0x7A24feF8bcD2744E34B8982e7389Ad9F3a17aa7b baseline=0xb1a3DFa6a96Ba06F017195A6eDC61A0868953c8A candidateBytes=13664

```
stderr:
```text

```

### E:\nodejs\node.exe .tmp-deploy/seller-create-20261004/snapshot.cjs before
Inputs: {}
Exit: 0
stdout:
```text
CHAIN_STATE_BEFORE_VERIFIED block=134792771 sampled orders/balances; unrelated implementations captured

```
stderr:
```text

```

### E:\nodejs\node.exe node_modules/hardhat/internal/cli/cli.js run --no-compile .tmp-deploy/seller-create-20261004/chain-release.ts --network bscTestnet
Inputs: {"SELLER_RELEASE_MODE":"deploy"}
Exit: 0
stdout:
```text
SELLER_STORAGE_LAYOUT_VALIDATED proxy=0x7A24feF8bcD2744E34B8982e7389Ad9F3a17aa7b baseline=0xb1a3DFa6a96Ba06F017195A6eDC61A0868953c8A candidateBytes=13664
SELLER_CHAIN_UPGRADE_VERIFIED {"implementation":"0xE1b6093626ae46c51B494c7C6EAde383c46FBac0","txHash":"0x3d79c8638d3196f129ccf5761c1c944225e02479e6a0414e7b49844c21c58d00","blockNumber":134792858,"codeHash":"0xc7f279fa5972ae6e949ffa5b9df8b3df1a424ee52a7fdc078d4f0c3b73b92672","status":1}

```
stderr:
```text

```

### E:\nodejs\node.exe .tmp-deploy/seller-create-20261004/snapshot.cjs after
Inputs: {}
Exit: 0
stdout:
```text
CHAIN_STATE_AFTER_VERIFIED block=134792869 sampled orders/balances; unrelated implementations unchanged

```
stderr:
```text

```

### E:\nodejs\node.exe .tmp-deploy/seller-create-20261004/probe.cjs
Inputs: {"COMPARE_CANDIDATE":"0"}
Exit: 0
stdout:
```text
{
  "chainId": 97,
  "blockNumber": 134792901,
  "timestamp": 1791103765,
  "blockGasLimit": "100587362",
  "broadcast": false,
  "orderCount": 219,
  "config": {
    "creationFee": "1000000000000000000",
    "minMarginRate": "1000",
    "minExerciseDelay": "1",
    "maxExerciseDelay": "5",
    "maxConsecutiveDays": "10",
    "minArbitrationWindow": "3600",
    "maxArbitrationWindow": "172800"
  },
  "actors": [
    {
      "actor": "0x937250E937eD956eD73fB8988FFe3fACB4bc4EeC",
      "balance": "9668200000000000000000",
      "allowance": "471600000000000000000",
      "sellerOrders": [
        199,
        204,
        211
      ],
      "calls": [
        {
          "gas": 5000000,
          "success": true,
          "result": "0x00000000000000000000000000000000000000000000000000000000000000dc"
        },
        {
          "gas": 25000000,
          "success": true,
          "result": "0x00000000000000000000000000000000000000000000000000000000000000dc"
        },
        {
          "gas": 90000000,
          "success": true,
          "result": "0x00000000000000000000000000000000000000000000000000000000000000dc"
        }
      ],
      "estimate": "1238148"
    },
    {
      "actor": "0x27ACB338cdA60B3C164365239b2eBc01001340D8",
      "balance": "459231930000000000000000",
      "allowance": "468867030000000000000000",
      "sellerOrders": [
        33,
        65,
        67,
        70,
        71,
        73,
        76,
        78,
        79,
        82,
        83,
        84,
        86,
        119,
        147,
        149,
        160,
        161,
        162,
        168,
        210
      ],
      "calls": [
        {
          "gas": 5000000,
          "success": true,
          "result": "0x00000000000000000000000000000000000000000000000000000000000000dc"
        },
        {
          "gas": 25000000,
          "success": true,
          "result": "0x00000000000000000000000000000000000000000000000000000000000000dc"
        },
        {
          "gas": 90000000,
          "success": true,
          "result": "0x00000000000000000000000000000000000000000000000000000000000000dc"
        }
      ],
      "estimate": "3584481"
    }
  ]
}

```
stderr:
```text

```

### E:\nodejs\node.exe node_modules/hardhat/internal/cli/cli.js run --no-compile .tmp-deploy/seller-create-20261004/chain-release.ts --network bscTestnet
Inputs: {"SELLER_RELEASE_MODE":"rollback-check"}
Exit: 0
stdout:
```text
CHAIN_ROLLBACK_PREFLIGHT_OK no transaction sent

```
stderr:
```text

```

### E:\nodejs\node.exe .tmp-deploy/seller-create-20261004/release.cjs
Inputs: {}
Exit: 0
stdout:
```text
SELLER_CREATE_WEB_VERIFIED /nst/assets/index-BziHX4HL.js SHA256=beefc0e6f02750d4ecf2b147d49a831be9717ec137ab7ae8019d972fa7434d10 BACKUP=/opt/nst/app/frontend.backup-20261004-164953 HTTP=200 services unchanged

```
stderr:
```text

```

### powershell -NoProfile -File .tmp-deploy/seller-create-20261004/rollback-web.ps1
Inputs: {}
Exit: 0
stdout:
```text
UPLOAD_OK
REMOTE_ROLLBACK_PREFLIGHT_OK /opt/nst/app/frontend.backup-20261004-164953 95dfbb4515ac9bf0a1c56c8227a4fddb2651cb694a76cc087c41c30c4ddea12e

```
stderr:
```text

```

### E:\nodejs\node.exe .tmp-deploy/funding-ledger-20261003/remote.cjs pm2 list; sha256sum /opt/nst/app/frontend/assets/index-dNEBYfWY.js
Inputs: {}
Exit: 0
stdout:
```text
┌────┬────────────────────────────┬─────────────┬─────────┬─────────┬──────────┬────────┬──────┬───────────┬──────────┬──────────┬──────────┬──────────┐
│ id │ name                       │ namespace   │ version │ mode    │ pid      │ uptime │ ↺    │ status    │ cpu      │ mem      │ user     │ watching │
├────┼────────────────────────────┼─────────────┼─────────┼─────────┼──────────┼────────┼──────┼───────────┼──────────┼──────────┼──────────┼──────────┤
│ 0  │ feedengine-backend         │ default     │ 1.0.0   │ fork    │ 612257   │ 22h    │ 1    │ online    │ 0%       │ 121.5mb  │ ubuntu   │ disabled │
│ 1  │ nst-initial-feed-keeper    │ default     │ N/A     │ fork    │ 920      │ 25D    │ 0    │ online    │ 0%       │ 79.7mb   │ ubuntu   │ disabled │
│ 2  │ nst-margin-keeper          │ default     │ N/A     │ fork    │ 388644   │ 9D     │ 2    │ online    │ 0%       │ 78.5mb   │ ubuntu   │ disabled │
└────┴────────────────────────────┴─────────────┴─────────┴─────────┴──────────┴────────┴──────┴───────────┴──────────┴──────────┴──────────┴──────────┘
95dfbb4515ac9bf0a1c56c8227a4fddb2651cb694a76cc087c41c30c4ddea12e  /opt/nst/app/frontend/assets/index-dNEBYfWY.js

```
stderr:
```text

```

### E:\nodejs\node.exe .tmp-deploy/upload-frontend-from-server-doc.js .tmp-deploy/seller-create-20261004/frontend.tgz
Inputs: {}
Exit: 0
stdout:
```text
Uploading F:\Unstandardized_Products\NST\.tmp-deploy\seller-create-20261004\frontend.tgz -> /tmp/frontend.tgz
BACKUP=/opt/nst/app/frontend.backup-20261004-164953
/opt/nst/app/frontend/assets/PhCaretDown-ddSjwcwm.js
/opt/nst/app/frontend/assets/PhCheckCircle-C_i-3asS.js
/opt/nst/app/frontend/assets/PhXCircle-DhIu27cf.js
/opt/nst/app/frontend/assets/index-B2EjseF1.css
/opt/nst/app/frontend/assets/index-BziHX4HL.js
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
│ 0  │ feedengine-backend         │ default     │ 1.0.0   │ fork    │ 612257   │ 22h    │ 1    │ online    │ 0%       │ 119.9mb  │ ubuntu   │ disabled │
│ 1  │ nst-initial-feed-keeper    │ default     │ N/A     │ fork    │ 920      │ 25D    │ 0    │ online    │ 0%       │ 80.1mb   │ ubuntu   │ disabled │
│ 2  │ nst-margin-keeper          │ default     │ N/A     │ fork    │ 388644   │ 9D     │ 2    │ online    │ 0%       │ 77.9mb   │ ubuntu   │ disabled │
└────┴────────────────────────────┴─────────────┴─────────┴─────────┴──────────┴────────┴──────┴───────────┴──────────┴──────────┴──────────┴──────────┘

```
stderr:
```text

```

### powershell -NoProfile -File .tmp-deploy/seller-create-20261004/rollback-chain.ps1
Inputs: {}
Exit: 0
stdout:
```text
CHAIN_ROLLBACK_PREFLIGHT_OK no transaction sent

```
stderr:
```text

```