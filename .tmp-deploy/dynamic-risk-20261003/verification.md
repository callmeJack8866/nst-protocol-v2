# 动态喂价风险读取、展示及补款入口修复

## 已确认原因与改动

- 旧前端 getMarginRiskSnapshot ABI 把 Solidity 单个动态结构体返回值写成平铺返回参数。保存的 #216 链上真实响应，旧 ABI 解码 BAD_DATA，新 tuple ABI 与合约 ABI 完全一致且成功解码。尚不据此声称每次旧页面异常的完整时序都已复原。
- 字段完整、类型及买卖方身份均校验。字段缺失或异常不默认为 0/正常。
- 订单、买方和卖方风险读数在同一区块读取；最新喂价、保证金、状态或倒计时变更时旧读数失效。风险读取版本防止晚回包覆盖新读数。
- 使用直接 eth_blockNumber 获取区块，避免 getBlockNumber 缓存使喂价成功后的读数退回旧区块；保证金到账后读取区块不早于 receipt。
- 读取失败或超过 15 秒时显示“风险状态待核实”及“重新读取风险”；隐藏未经核验的比率和正常/已补款提示，提取及补款等待有效风险数据。
- “已锁定保证金”与“风险保证金率（已计入浮动盈亏）”分开，风险值取 Reader，不以现金 10/本金 100 伪装成风险 10%。
- pending feed confirmation 改成“达到追保线，待动态喂价确认”，不凭状态声称曾追加资金。
- 展示应补差额和单次最低追加，沿用无剩余差额例外规则；期权买方无需保证金和无追加入口保持不变。卖方处于正常/追保/待喂价确认阶段时按原规则可追加；强平线、追保超时或订单锁定不放开。

## 验证边界与结果

- 10 项前端测试，包含真实 payload 解码、字段异常、状态码/身份错误、过期快照、读失败/超时/重试、买卖双方真实 JSX、按钮可用性、应补与最低额区分及当前强平状态。根源与隔离发布源码分别通过。
- 26 项本地合约测试及 54 项既有前端/同步/资金回归通过，另保留期权买方 6 组视角/结构渲染检查。
- 本地合约 #216 场景：100 USDT 名义本金，初始价格 6.80，喂至 7.21。锁定 10，风险比率 397 bp =3.97%，累计追加 0，风险状态追保。应补差额 1.029411764705882352 USDT；单次最低 3 USDT；只补差额被 AdditionalMarginBelowMinimum 拦截。
- 追加 3 后卖方余额减 3、Vault 实际 USDT 加 3、订单保证金变 13，倒计时未重置。新风险比率 697 bp =6.97%，仍待 Feed 确认；再喂 7.21 后风险正常并清除追保倒计时。未广播真实钱包补款。
- 线上只读验证部署结算代理最低追加额 3.0 USDT；低 1 wei 的 addMargin eth_call 返回 AdditionalMarginBelowMinimum，保证金和倒计时未变，不广播交易。
- 当前 #216 实际读数不是历史 7.21 场景：区块 134626896、时间戳 1791029061，最新价格 8.00，锁定 10，卖方风险比率 0，风险状态 4（触及强平线）；页面应如实限制追加。历史追保阶段与当前阶段分开说明。
- 双方浏览器组件截图 seller-risk.png / buyer-risk.png 为 7.21 阶段测试数据，实际页面组件渲染与 CSS，不代表最新链上状态，也不是用户钱包签名 E2E。无网页运行时账户完整回放或钱包实际补款验收的声明。
- 发布仅 frontend/src/contracts/abis.ts, frontend/src/pages/MyOrders.tsx, frontend/src/utils/holdingRiskSnapshot.ts，没有发布工作区待完成的超时合约/keeper 修改。未升级合约、未重启后端/keeper，前次买方保证金简化已保留。
- 网页 HTTP 200，脚本 HTTP 200；/nst/assets/index-BtLcuTsL.js，SHA256 e1aebec43d7f19dd0550046394058b98e568c8ee57e53ffe16c0cac3aae6f696，与隔离构建逐字节一致。备份 /opt/nst/app/frontend.backup-20261003-202310。
- 补丁 git apply --check 与回放通过（文本归一化处理 Windows 换行）；本地沙盒回滚成功并按原始 hash 核验，真实源码保持当前修改。网页回滚只执行 --verify 预检，未撤销发布。构建仍含既有体积与 Browserslist 提示。

## 交付与回滚

- frontend.tgz：已发布网页包。modified.tgz：限定源码和测试。change.patch：相对本次开始时脏工作区的增量补丁。files.json：原始/修改 SHA256。
- 本地：powershell -NoProfile -File F:\Unstandardized_Products\NST\.tmp-deploy\dynamic-risk-20261003\rollback.ps1 -Apply，恢复原先脏文件并删除本次新增源码/测试；先检查 hash 防止覆盖后续编辑。
- 网页：powershell -NoProfile -File F:\Unstandardized_Products\NST\.tmp-deploy\dynamic-risk-20261003\rollback-web.ps1 -Apply，仅还原本次发布前网页，保留当前网页副本。

## 精确命令、输入、输出、退出码

### E:\nodejs\node.exe .tmp-deploy/dynamic-risk-20261003/baseline.cjs
Environment inputs: {}
Exit status: 0

stdout:
```text
BASELINE_CONFIRMED: old flattened ABI fails to decode captured on-chain #216 tuple; error=BAD_DATA; broadcast=false

```
stderr:
```text

```

### E:\nodejs\node.exe --test test/dynamic-risk-ui.test.cjs
Environment inputs: {}
Exit status: 0

stdout:
```text
✔ frontend ABI exactly matches the contract tuple and decodes real #216 response (3.6098ms)
✔ malformed, unknown-code or wrong-side snapshot throws instead of defaulting to normal (0.9461ms)
✔ price, margin, status and deadline changes invalidate stale reader data (0.3454ms)
✔ risk reads time out and can be retried; late completion does not become current data (3.4426ms)
✔ buyer: locked 10, risk 3.97%, zero additions, deficit and minimum distinct (39.672ms)
✔ seller: locked 10, risk 3.97%, zero additions, deficit and minimum distinct (3.7304ms)
✔ reader failure has explicit alert and retry, no guessed normal/added state, no risk percentage (2.2824ms)
✔ successful retry replaces error; 13 USDT pending state does not assert that a deposit occurred (7.0155ms)
✔ latest #216 price 8.00 risk 0% is liquidation, not a forced margin-call deposit button (1.0233ms)
✔ read hook records per-order failures, pins order and both readers to one block, and wires retry (0.4648ms)
ℹ tests 10
ℹ suites 0
ℹ pass 10
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 876.5842

```
stderr:
```text

```

### E:\nodejs\node.exe --test test/dynamic-risk-ui.test.cjs
Environment inputs: {"RISK_PAGE_PATH":".tmp-deploy/dynamic-risk-20261003/stage/frontend/src/pages/MyOrders.tsx"}
Exit status: 0

stdout:
```text
✔ frontend ABI exactly matches the contract tuple and decodes real #216 response (2.9949ms)
✔ malformed, unknown-code or wrong-side snapshot throws instead of defaulting to normal (1.1083ms)
✔ price, margin, status and deadline changes invalidate stale reader data (0.3102ms)
✔ risk reads time out and can be retried; late completion does not become current data (3.4593ms)
✔ buyer: locked 10, risk 3.97%, zero additions, deficit and minimum distinct (25.591ms)
✔ seller: locked 10, risk 3.97%, zero additions, deficit and minimum distinct (3.9265ms)
✔ reader failure has explicit alert and retry, no guessed normal/added state, no risk percentage (2.4696ms)
✔ successful retry replaces error; 13 USDT pending state does not assert that a deposit occurred (6.8226ms)
✔ latest #216 price 8.00 risk 0% is liquidation, not a forced margin-call deposit button (1.1048ms)
✔ read hook records per-order failures, pins order and both readers to one block, and wires retry (0.6052ms)
ℹ tests 10
ℹ suites 0
ℹ pass 10
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 824.1196

```
stderr:
```text

```

### E:\nodejs\node.exe test/option-buyer-margin.test.cjs
Environment inputs: {}
Exit status: 0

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
Environment inputs: {}
Exit status: 0

stdout:
```text
✔ 51 premium and 2 actual fees are separate: buyer expense 53, not premium 53 (1.3567ms)
✔ seller pending premium is income; buyer fees are not charged to seller (0.2552ms)
✔ release proves buyer payment, but not seller wallet arrival (0.1525ms)
✔ confirmed premium receipt, not order status, proves seller collected it (0.1531ms)
✔ partial release and collection expose actual components without double counting (0.9761ms)
✔ feed and margin records are separate and never enter order PnL (0.2222ms)
✔ missing historical fees and missing premium fields stay unverified, not fake zero/paid (0.1748ms)
✔ unconfirmed or wrong-wallet records and duplicate logs do not alter totals (0.1699ms)
✔ seller default uses only remaining locked plus actual released premium, not original nominal fee (0.1494ms)
✔ impossible premium accounting stays unverified (0.2261ms)
✔ cancelled refund clears premium obligation while fees and penalty remain distinct (0.2362ms)
✔ settled net uses actual wallet flows, not collateral-inclusive payout as profit (0.2084ms)
✔ normal and margin-call sellers can add without waiting for the reader (1.0433ms)
✔ option buyers have no margin account, including stale reader allowances (0.1993ms)
✔ pre-trade, settlement, liquidation and timed-out margins stay closed (0.2065ms)
✔ minimum uses the negotiated rate, rounds up at token precision, and has no remainder exception (0.1744ms)
▶ holding margin risk calculation
  ✔ keeps reader basis points as raw integers instead of 18-decimal token amounts (0.8199ms)
  ✔ calculates all thresholds from the same fixed 1,000/100/5%/1% case (0.3034ms)
✔ holding margin risk calculation (2.1244ms)
▶ order progress and wallet-specific next action
  ✔ times initial feed from on-chain buyer acceptance, not the Feed task timestamp (1.1278ms)
  ✔ does not invent a fallback countdown when chain configuration is missing (0.1989ms)
  ✔ has no separate seller-confirmation deadline after a successful initial feed (0.2885ms)
  ✔ does not offer confirmation to an unselected seller quote (0.1474ms)
  ✔ does not call a MATCHED order with no price ready for seller confirmation (0.1161ms)
  ✔ never carries a countdown into cancelled or settled orders (0.1716ms)
  ✔ uses the buyer-acceptance step for a public seller listing (0.17ms)
  ✔ does not show cancelled parent orders as still waiting on an alternative quote (0.9631ms)
  ✔ covers every actual chain status for both wallets (0.3096ms)
✔ order progress and wallet-specific next action (4.7175ms)
▶ buyer quote selection lifecycle
  ✔ does not count cancelled, rejected, or expired quotes against capacity (0.891ms)
  ✔ keeps all active quotes actionable before selection (0.2048ms)
  ✔ locks non-selected quotes while the selected quote waits for initial Feed (0.1612ms)
  ✔ restores an active alternative when the order returns to quoting (0.1289ms)
  ✔ marks non-selected quotes after the selected quote becomes a live holding (0.144ms)
  ✔ uses the accepted quote phase for the parent buyer order card (0.144ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 0 (0.152ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 1 (0.1053ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 2 (0.113ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 3 (0.156ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 4 (0.0753ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 5 (0.0588ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 6 (0.1092ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 7 (0.0612ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 8 (0.0851ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 9 (0.1005ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 10 (0.0646ms)
  ✔ keeps an accepted quote accepted after its former quote deadline (0.1269ms)
  ✔ does not describe an active but expired alternative as waiting (0.1088ms)
  ✔ exposes accepted quote terms from Feed waiting through the live trade (0.0919ms)
✔ buyer quote selection lifecycle (5.1548ms)
▶ seller holding order synchronization
  ✔ trusts a complete direct order refresh instead of retaining a stale holding status (1.2373ms)
  ✔ keeps an existing holding visible when a refresh temporarily returns no seller orders (0.1843ms)
  ✔ promotes the accepted seller quote to a holding when LIVE arrives (0.2237ms)
  ✔ does not regress a holding when a lagging RPC returns a pre-trade snapshot (0.1485ms)
  ✔ does not regress completed initial feed back to waiting while retaining quote enrichment (0.1488ms)
  ✔ keeps the returned initial price when an equal-status refresh contains zero values (0.1625ms)
  ✔ keeps seller confirmation on LIVE while stale pre-trade refreshes finish (0.1786ms)
✔ seller holding order synchronization (3.2089ms)
ℹ tests 54
ℹ suites 4
ℹ pass 54
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 362.2299

```
stderr:
```text

```

### E:\nodejs\node.exe node_modules/hardhat/internal/cli/cli.js test --no-compile test/MarginRiskChain.test.ts
Environment inputs: {}
Exit status: 0

stdout:
```text


  MarginRiskChain — 动态喂价→追保→强平
    Initial feed timeout phase separation
      √ protects #213-style callback at +572 and permits confirmation after +600 (2044ms)
      √ protects a successful price callback at deadline offset 599 (49ms)
      √ protects a successful price callback at deadline offset 600 (42ms)
      √ refunds a genuinely missing feed once, rejects repeats and late callbacks (57ms)
      √ does not allow cancellation exactly at accepted + deadline
      √ ignores a stale initial failure after a valid price callback (40ms)
    Proactive seller margin
REPLAY_216_OK: locked 10; risk 3.97%; add 3 credited; deadline retained; Feed confirms risk 6.97% and clears deadline
      √ #216 replay: 6.80 to 7.21, minimum deposit credited, original timer retained, dynamic feed restores risk (99ms)
      √ adds margin during a normal LIVE position and updates vault and risk (44ms)
      √ enforces the negotiated minimum before any transfer (38ms)
      √ keeps the original deadline after partial top-ups and insufficient Dynamic feed (97ms)
      √ allows positive deposits for zero-rate orders, but only from the seller in LIVE (49ms)
    minRequired 公式 — notionalUSDT * minMarginRate / 10000
      √ triggerMarginCall 使用正确公式阻止充足保证金的订单 (42ms)
      √ 旧公式 initialMargin*minMarginRate 会产生错误结果（纯数学回归验证）
    链路A — 动态喂价后触发追保
      √ reader uses latest valid feed PnL when calculating seller margin rate (55ms)
      √ triggerMarginCall uses latest valid feed PnL instead of raw seller margin (40ms)
      √ 动态喂价后保证金不足 → emit DynamicFeedMarginAlert (42ms)
      √ 动态喂价后可链上触发追保 → emit MarginCallTriggered (51ms)
      √ 保证金充足时动态喂价 → 不 emit DynamicFeedMarginAlert (42ms)
    链路B — 补保证金后恢复
      √ 追保触发后，卖方补足保证金 → 等待动态喂价确认后清零 (94ms)
      √ 补保证金不足 → marginCallDeadline 仍有效 (40ms)
    链路D — 买方追保运行时状态
      √ buyer margin call opens below maintenance line and clears only after dynamic feed confirmation (67ms)
      √ does not open buyer margin-call countdown at or below liquidation line (65ms)
    链路C — 超时强平
      √ 追保超时 → forceLiquidateMarginCall → 订单 LIQUIDATED
      √ deadline 未到 → forceLiquidateMarginCall revert
      √ buyer-side margin-call timeout lets only the order seller start final-feed exercise (49ms)
      √ 保证金被补足但未动态喂价确认 → forceLiquidateMarginCall revert: margin restored (38ms)


  26 passing (3s)


```
stderr:
```text

```

### E:\nodejs\node.exe E:\nodejs\node_modules\npm\bin\npm-cli.js --prefix frontend run build
Environment inputs: {}
Exit status: 0

stdout:
```text

> frontend@0.0.0 build
> tsc -b && vite build

vite v7.3.0 building client environment for production...
transforming...
✓ 291 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                     0.47 kB │ gzip:   0.30 kB
dist/assets/index-DQ0na2Bl.css     90.26 kB │ gzip:  14.45 kB
dist/assets/index-BCIYK30C.js   1,214.41 kB │ gzip: 358.42 kB
✓ built in 3.51s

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

### E:\nodejs\node.exe E:\nodejs\node_modules\npm\bin\npm-cli.js --prefix .tmp-deploy/dynamic-risk-20261003/stage/frontend run build
Environment inputs: {}
Exit status: 0

stdout:
```text

> frontend@0.0.0 build
> tsc -b && vite build

vite v7.3.0 building client environment for production...
transforming...
✓ 288 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                     0.47 kB │ gzip:   0.29 kB
dist/assets/index-DaF1RFtp.css     88.11 kB │ gzip:  14.13 kB
dist/assets/index-BtLcuTsL.js   1,208.52 kB │ gzip: 356.25 kB
✓ built in 3.03s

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

### E:\nodejs\node.exe --test test/dynamic-risk-ui.test.cjs
Environment inputs: {"RISK_PAGE_PATH":".tmp-deploy/dynamic-risk-20261003/stage/frontend/src/pages/MyOrders.tsx","RISK_PREVIEW_DIR":".tmp-deploy/dynamic-risk-20261003"}
Exit status: 0

stdout:
```text
✔ frontend ABI exactly matches the contract tuple and decodes real #216 response (5.5787ms)
✔ malformed, unknown-code or wrong-side snapshot throws instead of defaulting to normal (0.8351ms)
✔ price, margin, status and deadline changes invalidate stale reader data (0.2418ms)
✔ risk reads time out and can be retried; late completion does not become current data (3.5574ms)
✔ buyer: locked 10, risk 3.97%, zero additions, deficit and minimum distinct (4.2404ms)
✔ seller: locked 10, risk 3.97%, zero additions, deficit and minimum distinct (3.9894ms)
✔ reader failure has explicit alert and retry, no guessed normal/added state, no risk percentage (2.9ms)
✔ successful retry replaces error; 13 USDT pending state does not assert that a deposit occurred (7.8857ms)
✔ latest #216 price 8.00 risk 0% is liquidation, not a forced margin-call deposit button (0.9606ms)
✔ read hook records per-order failures, pins order and both readers to one block, and wires retry (0.4997ms)
ℹ tests 10
ℹ suites 0
ℹ pass 10
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 884.5765

```
stderr:
```text

```

### git apply --check --directory=.tmp-deploy/dynamic-risk-20261003/patch-rehearsal .tmp-deploy/dynamic-risk-20261003/change.patch
Environment inputs: {}
Exit status: 0

stdout:
```text

```
stderr:
```text

```

### git apply --directory=.tmp-deploy/dynamic-risk-20261003/patch-rehearsal .tmp-deploy/dynamic-risk-20261003/change.patch
Environment inputs: {}
Exit status: 0

stdout:
```text

```
stderr:
```text

```

### tar -czf .tmp-deploy/dynamic-risk-20261003/frontend.tgz -C .tmp-deploy/dynamic-risk-20261003/stage/frontend/dist .
Environment inputs: {}
Exit status: 0

stdout:
```text

```
stderr:
```text

```

### tar -tzf .tmp-deploy/dynamic-risk-20261003/frontend.tgz
Environment inputs: {}
Exit status: 0

stdout:
```text
./
./assets/
./index.html
./vite.svg
./assets/index-BtLcuTsL.js
./assets/index-DaF1RFtp.css

```
stderr:
```text

```

### tar -czf .tmp-deploy/dynamic-risk-20261003/modified.tgz frontend/src/pages/MyOrders.tsx frontend/src/contracts/abis.ts test/MarginRiskChain.test.ts test/option-buyer-margin.test.cjs frontend/src/utils/holdingRiskSnapshot.ts test/dynamic-risk-ui.test.cjs
Environment inputs: {}
Exit status: 0

stdout:
```text

```
stderr:
```text

```

### tar -tzf .tmp-deploy/dynamic-risk-20261003/modified.tgz
Environment inputs: {}
Exit status: 0

stdout:
```text
frontend/src/pages/MyOrders.tsx
frontend/src/contracts/abis.ts
test/MarginRiskChain.test.ts
test/option-buyer-margin.test.cjs
frontend/src/utils/holdingRiskSnapshot.ts
test/dynamic-risk-ui.test.cjs

```
stderr:
```text

```

### E:\nodejs\node.exe .tmp-deploy/funding-ledger-20261003/remote.cjs pm2 list; sha256sum /opt/nst/app/frontend/assets/index-DEUjMO3O.js
Environment inputs: {}
Exit status: 0

stdout:
```text
┌────┬────────────────────────────┬─────────────┬─────────┬─────────┬──────────┬────────┬──────┬───────────┬──────────┬──────────┬──────────┬──────────┐
│ id │ name                       │ namespace   │ version │ mode    │ pid      │ uptime │ ↺    │ status    │ cpu      │ mem      │ user     │ watching │
├────┼────────────────────────────┼─────────────┼─────────┼─────────┼──────────┼────────┼──────┼───────────┼──────────┼──────────┼──────────┼──────────┤
│ 0  │ feedengine-backend         │ default     │ 1.0.0   │ fork    │ 612257   │ 102m   │ 1    │ online    │ 0%       │ 114.2mb  │ ubuntu   │ disabled │
│ 1  │ nst-initial-feed-keeper    │ default     │ N/A     │ fork    │ 920      │ 25D    │ 0    │ online    │ 0%       │ 83.3mb   │ ubuntu   │ disabled │
│ 2  │ nst-margin-keeper          │ default     │ N/A     │ fork    │ 388644   │ 8D     │ 2    │ online    │ 0%       │ 78.0mb   │ ubuntu   │ disabled │
└────┴────────────────────────────┴─────────────┴─────────┴─────────┴──────────┴────────┴──────┴───────────┴──────────┴──────────┴──────────┴──────────┘
4e8c6634cacfd95ed501ea836ae1b6b9bed1cbfedd02bf2277bb1a0517bcb434  /opt/nst/app/frontend/assets/index-DEUjMO3O.js

```
stderr:
```text

```

### E:\nodejs\node.exe .tmp-deploy/upload-frontend-from-server-doc.js .tmp-deploy/dynamic-risk-20261003/frontend.tgz
Environment inputs: {}
Exit status: 0

stdout:
```text
Uploading F:\Unstandardized_Products\NST\.tmp-deploy\dynamic-risk-20261003\frontend.tgz -> /tmp/frontend.tgz
BACKUP=/opt/nst/app/frontend.backup-20261003-202310
/opt/nst/app/frontend/assets/index-BtLcuTsL.js
/opt/nst/app/frontend/assets/index-DaF1RFtp.css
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
Exit status: 0

stdout:
```text
┌────┬────────────────────────────┬─────────────┬─────────┬─────────┬──────────┬────────┬──────┬───────────┬──────────┬──────────┬──────────┬──────────┐
│ id │ name                       │ namespace   │ version │ mode    │ pid      │ uptime │ ↺    │ status    │ cpu      │ mem      │ user     │ watching │
├────┼────────────────────────────┼─────────────┼─────────┼─────────┼──────────┼────────┼──────┼───────────┼──────────┼──────────┼──────────┼──────────┤
│ 0  │ feedengine-backend         │ default     │ 1.0.0   │ fork    │ 612257   │ 102m   │ 1    │ online    │ 0%       │ 113.9mb  │ ubuntu   │ disabled │
│ 1  │ nst-initial-feed-keeper    │ default     │ N/A     │ fork    │ 920      │ 25D    │ 0    │ online    │ 0%       │ 83.3mb   │ ubuntu   │ disabled │
│ 2  │ nst-margin-keeper          │ default     │ N/A     │ fork    │ 388644   │ 8D     │ 2    │ online    │ 0%       │ 77.9mb   │ ubuntu   │ disabled │
└────┴────────────────────────────┴─────────────┴─────────┴─────────┴──────────┴────────┴──────┴───────────┴──────────┴──────────┴──────────┴──────────┘

```
stderr:
```text

```

### E:\nodejs\node.exe .tmp-deploy/dynamic-risk-20261003/live-minimum.cjs
Environment inputs: {}
Exit status: 0

stdout:
```text
{
  "orderId": 216,
  "minimumUsdt": "3.0",
  "testedAmount": "2999999999999999999",
  "errorName": "AdditionalMarginBelowMinimum",
  "broadcast": false,
  "marginUnchanged": true,
  "deadlineUnchanged": true
}

```
stderr:
```text

```

### powershell -NoProfile -File .tmp-deploy/dynamic-risk-20261003/rollback.ps1
Environment inputs: {}
Exit status: 0

stdout:
```text
LOCAL_ROLLBACK_PREFLIGHT_OK

```
stderr:
```text

```

### powershell -NoProfile -File .tmp-deploy/dynamic-risk-20261003/rollback-web.ps1
Environment inputs: {}
Exit status: 0

stdout:
```text
UPLOAD_OK
REMOTE_ROLLBACK_PREFLIGHT_OK /opt/nst/app/frontend.backup-20261003-202310 4e8c6634cacfd95ed501ea836ae1b6b9bed1cbfedd02bf2277bb1a0517bcb434

```
stderr:
```text

```
