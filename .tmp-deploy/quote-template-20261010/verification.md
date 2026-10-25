# 询价 / 报价模板发布验证

已完成并发布，仅修改网页。

- 询价：共享紧凑头部、报价列表、单一成交信息；未经接受 / 拒绝时结果栏为空。
- 报价：四栏摘要、我方报价、可折叠成交信息；参数表默认收起；拒绝在左、接受在右。
- 计数为有效报价＋已选报价，排除已拒绝、已取消及已过期；下单容量与交易权限规则保持。
- 34 项展示测试＋49 项生命周期 / 大厅测试通过；桌面、平板、手机预览通过；补丁重放、源包重新打开后的 34 项测试、本地回滚均验证。
- 新入口：/nst/assets/index-BSekCspd.js；7 个资源 HTTP 200 且与发布包逐字节一致。后端、keeper PID 与重启次数未变化。
- 网页备份：/opt/nst/app/frontend.backup-20261010-152904；远端回滚脚本备份哈希预检通过，未在在线站点执行回滚。
- 原有未发布的费用 / 初始喂价取消合约改动留在工作区；本次隔离发布未夹带。
- 浏览器业务边界：实际网站无钱包会话；未签名 / 下单 / 扣费。真实钱包成交验收不在本报告已证明项中。

## 可复核角色

- 修改产物：frontend.tgz（网页），modified.tgz（当前源文件快照）。
- 补丁：change.patch（只相对此次开始时的原工作区快照）。
- 验证：verification.json，包含命令、参数、输入、字面 stdout/stderr、退出状态与资产哈希。
- 回滚：rollback.ps1（本地）及 rollback-web.ps1（网页），默认只检查；添加 -Apply 才执行。新文件删除限于清单，既有文件恢复原哈希，后续改动会触发漂移阻止。

## 精确输入

```text
{
  "buyerPreview": {
    "statuses": [
      2,
      1
    ],
    "validPlusSelected": 1,
    "rejectedExcluded": true
  },
  "pendingPreview": {
    "statuses": [
      0,
      0
    ],
    "decisionLabels": [
      "",
      ""
    ],
    "tradePanelCount": 0
  },
  "sellerPreview": {
    "status": 1,
    "initialPriceReady": true
  },
  "walletTransactionSubmitted": false
}
```

## 字面命令记录

### baseline-probe

```text
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    ".tmp-deploy/quote-template-20261010/baseline-probe.cjs"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "sourcePrefix": "",
  "exit": 0
}
```

stdout:
```text
BASELINE_CONFIRMED: inquiry default collapsed; added progress panel present; selected quote excluded from displayed active capacity; seller parameter comparison expanded by default.

```

stderr:
```text
(empty)
```

### modified-tests

```text
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    "--test",
    "test/quote-condition-design.test.cjs",
    "test/quote-collapse.test.cjs",
    "test/quote-template.test.cjs"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "sourcePrefix": "",
  "exit": 0
}
```

stdout:
```text
BASELINE_COLLAPSE_CONFIRMED: no master toggle; six summary tiles always visible; modified master hides details, retains four summary fields
✔ master expanded=true: four-field summary persists; details visibility follows flag (9.9738ms)
✔ master expanded=false: four-field summary persists; details visibility follows flag (0.8567ms)
✔ master toggle expanded=true: label, accessibility, one callback and no bubbling (0.3421ms)
✔ master toggle expanded=false: label, accessibility, one callback and no bubbling (0.2156ms)
✔ seller trade information owns its collapse button and price-decision controls (20.2194ms)
✔ buyer trade panel keeps existing non-collapsible behavior (0.8773ms)
✔ real page wiring covers submitted and public seller quote cards with account/chain scoped state (2.8115ms)
✔ baseline lacked master collapse and always rendered six summary tiles (3.9127ms)
BASELINE_CONFIRMED: pending quote displays lifecycle label and per-quote status table; modified decision area is blank
✔ unacted/nondecision quote status 0: blank decision area (6.469ms)
✔ unacted/nondecision quote status 3: blank decision area (0.4039ms)
✔ unacted/nondecision quote status 4: blank decision area (0.305ms)
✔ unacted/nondecision quote status -1: blank decision area (0.2955ms)
✔ unacted/nondecision quote status 9: blank decision area (0.3309ms)
✔ unacted/nondecision quote status NaN: blank decision area (0.3526ms)
✔ confirmed status 1: exact result and library icon (1.2664ms)
✔ confirmed status 2: exact result and library icon (0.4778ms)
✔ both buyer and seller share identical row frame, metrics and status (1.5397ms)
✔ selected quote border and single four-column trade panel (1.6387ms)
✔ page integration preserves gating, details, and conditional trade information (2.6719ms)
✔ baseline pending quote incorrectly displays its lifecycle badge/status cells (4.8284ms)
✔ one shared three-line heading: actions at right, number only once, metadata together (6.9127ms)
✔ seller terms: four real metrics, one details control, no duplicate title/status (0.9002ms)
✔ price 6.8 CNY: numerical precision and separate currency (15.8299ms)
✔ price 0.0001 CNY: numerical precision and separate currency (0.8346ms)
✔ price 65000 CNY: numerical precision and separate currency (0.8125ms)
✔ missing initial price has placeholder, no invented provenance (0.6265ms)
✔ parameter comparison really sits inside the explicit details gate (8.2694ms)
✔ no extra progress panels inside inquiry and quoting templates; retry banner remains while active (6.4533ms)
✔ default-expanded modules collapse on their very first click (0.4242ms)
✔ quote decision controls preserve permissions and rejection is left of acceptance (0.3731ms)
✔ visible count = valid pending plus selected, rejected/cancelled/expired excluded (12.6403ms)
✔ quote ordinal remains chronological after selection, does not reorder accepted quote first (9.4508ms)
✔ Feed source/time come from verified returned event, not request initiation time (0.3878ms)
✔ geometry uses same row frames, spacing and responsive wrap without redesigning colors (0.4136ms)
ℹ tests 34
ℹ suites 0
ℹ pass 34
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 652.2353

```

stderr:
```text
(empty)
```

### stage-tests

```text
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    "--test",
    "test/quote-condition-design.test.cjs",
    "test/quote-collapse.test.cjs",
    "test/quote-template.test.cjs"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "sourcePrefix": ".tmp-deploy/quote-template-20261010/stage",
  "exit": 0
}
```

stdout:
```text
BASELINE_COLLAPSE_CONFIRMED: no master toggle; six summary tiles always visible; modified master hides details, retains four summary fields
✔ master expanded=true: four-field summary persists; details visibility follows flag (10.9259ms)
✔ master expanded=false: four-field summary persists; details visibility follows flag (1.2059ms)
✔ master toggle expanded=true: label, accessibility, one callback and no bubbling (0.3799ms)
✔ master toggle expanded=false: label, accessibility, one callback and no bubbling (0.1415ms)
✔ seller trade information owns its collapse button and price-decision controls (27.7471ms)
✔ buyer trade panel keeps existing non-collapsible behavior (1.2449ms)
✔ real page wiring covers submitted and public seller quote cards with account/chain scoped state (4.1348ms)
✔ baseline lacked master collapse and always rendered six summary tiles (3.619ms)
BASELINE_CONFIRMED: pending quote displays lifecycle label and per-quote status table; modified decision area is blank
✔ unacted/nondecision quote status 0: blank decision area (13.598ms)
✔ unacted/nondecision quote status 3: blank decision area (0.9018ms)
✔ unacted/nondecision quote status 4: blank decision area (0.7596ms)
✔ unacted/nondecision quote status -1: blank decision area (0.6622ms)
✔ unacted/nondecision quote status 9: blank decision area (0.5297ms)
✔ unacted/nondecision quote status NaN: blank decision area (0.4963ms)
✔ confirmed status 1: exact result and library icon (1.4898ms)
✔ confirmed status 2: exact result and library icon (0.7216ms)
✔ both buyer and seller share identical row frame, metrics and status (2.8725ms)
✔ selected quote border and single four-column trade panel (3.1175ms)
✔ page integration preserves gating, details, and conditional trade information (4.2229ms)
✔ baseline pending quote incorrectly displays its lifecycle badge/status cells (4.0897ms)
✔ one shared three-line heading: actions at right, number only once, metadata together (12.999ms)
✔ seller terms: four real metrics, one details control, no duplicate title/status (1.695ms)
✔ price 6.8 CNY: numerical precision and separate currency (32.8401ms)
✔ price 0.0001 CNY: numerical precision and separate currency (1.5425ms)
✔ price 65000 CNY: numerical precision and separate currency (1.8127ms)
✔ missing initial price has placeholder, no invented provenance (2.0708ms)
✔ parameter comparison really sits inside the explicit details gate (20.8029ms)
✔ no extra progress panels inside inquiry and quoting templates; retry banner remains while active (16.9921ms)
✔ default-expanded modules collapse on their very first click (0.6673ms)
✔ quote decision controls preserve permissions and rejection is left of acceptance (0.5066ms)
✔ visible count = valid pending plus selected, rejected/cancelled/expired excluded (18.022ms)
✔ quote ordinal remains chronological after selection, does not reorder accepted quote first (20.6231ms)
✔ Feed source/time come from verified returned event, not request initiation time (1.6326ms)
✔ geometry uses same row frames, spacing and responsive wrap without redesigning colors (0.522ms)
ℹ tests 34
ℹ suites 0
ℹ pass 34
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1138.676

```

stderr:
```text
(empty)
```

### lifecycle-tests

```text
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    "--test",
    "test/quote-selection-lifecycle.test.mjs",
    "test/seller-quote-lifecycle.test.mjs",
    "test/seller-quote-history.test.mjs",
    "test/buyer-hall-quotes.test.cjs"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "sourcePrefix": "",
  "exit": 0
}
```

stdout:
```text
BASELINE_CONFIRMED independent counter/detail reads; nonowner hides quote records without identifying owner wallet
READ_ONLY_LIVE_SAMPLE block=134787098 quoteId=127 capacity=0/5 expired=true broadcast=false
✔ baseline reproduces missing owner-wallet explanation and independent count/detail state (3.2088ms)
✔ unsigned: no chain quote => zero capacity (0.2286ms)
✔ approval-pending: no chain quote => zero capacity (0.0946ms)
✔ wallet-rejected: no chain quote => zero capacity (0.1625ms)
✔ unmined: no chain quote => zero capacity (0.1229ms)
✔ reverted: no chain quote => zero capacity (0.1165ms)
✔ confirmed active quote counts and appears to buyer before buyer signature (0.8111ms)
✔ expiry boundary, cancellation, rejection, acceptance and invalid drafts do not count (0.1956ms)
✔ seller sees own quote only; other/unconnected wallets see no private quotes (0.181ms)
✔ new detail snapshot wins over delayed hall refresh (0.2969ms)
✔ read failure retains verified records with explicit error, then successful retry replaces both (0.1762ms)
✔ actual page JSX: buyer sees 1/5 and full confirmed quote before accepting (241.3089ms)
✔ actual page JSX: unsigned quote does not produce ghost 1/5 (93.9561ms)
✔ actual page JSX: wrong wallet has role explanation and switch entry, no other quote values (71.7691ms)
✔ actual page JSX: own seller quote visible; failed read displays unknown capacity and disables accept (146.3371ms)
✔ page guards session changes and uses shared snapshot, not local optimistic count (1.1074ms)
✔ live order #219 sample is a mined quote, currently expired; no transaction broadcast (0.8022ms)
▶ buyer quote selection lifecycle
  ✔ does not count cancelled, rejected, or expired quotes against capacity (1.1729ms)
  ✔ keeps all active quotes actionable before selection (0.2395ms)
  ✔ locks non-selected quotes while the selected quote waits for initial Feed (1.1196ms)
  ✔ restores an active alternative when the order returns to quoting (0.1587ms)
  ✔ marks non-selected quotes after the selected quote becomes a live holding (0.2262ms)
  ✔ uses the accepted quote phase for the parent buyer order card (0.1554ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 0 (0.1724ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 1 (0.1093ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 2 (0.1142ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 3 (0.1874ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 4 (0.1055ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 5 (0.0835ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 6 (0.0895ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 7 (0.0496ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 8 (0.1084ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 9 (0.104ms)
  ✔ preserves cancelled/rejected/expired quote states in order phase 10 (0.0428ms)
  ✔ keeps an accepted quote accepted after its former quote deadline (0.2364ms)
  ✔ does not describe an active but expired alternative as waiting (0.1142ms)
  ✔ exposes accepted quote terms from Feed waiting through the live trade (0.1182ms)
✔ buyer quote selection lifecycle (6.168ms)
▶ seller quote history selection
  ✔ uses the latest re-quote instead of an earlier cancelled quote (1.0461ms)
  ✔ supports tuple-indexed quote results returned by ethers (0.2706ms)
  ✔ finds every order quoted by the seller without duplicate order ids (1.1328ms)
✔ seller quote history selection (3.7556ms)
▶ seller quote transaction and feed lifecycle
  ✔ has not started feeding before the buyer chooses the quote (1.3327ms)
  ✔ waits for Feed after the buyer chooses the quote (0.1365ms)
  ✔ enables the seller decision only after Feed writes a valid initial price (0.1216ms)
  ✔ marks an unselected seller quote as temporarily locked during another quote feed flow (0.1358ms)
  ✔ does not treat a matched order without a written price as feed-complete (0.1198ms)
  ✔ keeps a rejected quote out of the feed flow (1.0521ms)
  ✔ keeps the completed initial price visible but disables seller decisions after LIVE (0.15ms)
  ✔ allows a cancelled, rejected, or expired seller quote to be replaced while the buyer inquiry is open (0.1581ms)
  ✔ does not allow re-quoting an active quote or a closed buyer inquiry (0.141ms)
✔ seller quote transaction and feed lifecycle (4.4065ms)
ℹ tests 49
ℹ suites 3
ℹ pass 49
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1097.3324

```

stderr:
```text
(empty)
```

### typecheck

```text
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    "frontend/node_modules/typescript/bin/tsc",
    "-p",
    "frontend/tsconfig.app.json",
    "--noEmit"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "sourcePrefix": "",
  "exit": 0
}
```

stdout:
```text
(empty)
```

stderr:
```text
(empty)
```

### stage-typecheck

```text
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    "frontend/node_modules/typescript/bin/tsc",
    "-b",
    ".tmp-deploy/quote-template-20261010/stage/frontend/tsconfig.json"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "sourcePrefix": "",
  "exit": 0
}
```

stdout:
```text
(empty)
```

stderr:
```text
(empty)
```

### stage-build

```text
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    "frontend/node_modules/vite/bin/vite.js",
    "build",
    ".tmp-deploy/quote-template-20261010/stage/frontend"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "sourcePrefix": "",
  "exit": 0
}
```

stdout:
```text
vite v7.3.0 building client environment for production...
transforming...
✓ 305 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                            0.47 kB │ gzip:   0.29 kB
dist/assets/index-kIYAhA8l.css           106.60 kB │ gzip:  17.12 kB
dist/assets/PhCircle-Bl4O7lLB.js           1.90 kB │ gzip:   0.89 kB
dist/assets/PhCaretDown-ddSjwcwm.js        1.94 kB │ gzip:   0.96 kB
dist/assets/PhCheckCircle-C_i-3asS.js      2.67 kB │ gzip:   1.13 kB
dist/assets/PhXCircle-DhIu27cf.js          3.02 kB │ gzip:   1.19 kB
dist/assets/property-CnFDNXw5.js          17.20 kB │ gzip:   6.41 kB
dist/assets/index-BSekCspd.js          1,225.02 kB │ gzip: 364.45 kB
✓ built in 15.57s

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

### metadata-live

```text
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    ".tmp-deploy/quote-template-20261010/metadata-live.cjs"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "sourcePrefix": "",
  "exit": 0
}
```

stdout:
```text
{"http":200,"orderId":216,"event":"InitialFeedPriceReady","source":"core","timestamp":"1790541487","transactionHash":"0x408af546dbfcab701803cf3cea8f4dd98fbe19f79d9626e80df63a1b1c82cd30","complete":true,"transactionBroadcast":false}

```

stderr:
```text
(empty)
```

### pack

```text
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    ".tmp-deploy/quote-template-20261010/pack.cjs"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "sourcePrefix": "",
  "exit": 0
}
```

stdout:
```text
TEMPLATE_PACKAGE_VERIFIED /nst/assets/index-BSekCspd.js manifest=8 stageScope=4-source-files pendingFinanceChangesExcluded=true

```

stderr:
```text
(empty)
```

### rehearsal

```text
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    ".tmp-deploy/quote-template-20261010/rehearse.cjs"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "sourcePrefix": "",
  "exit": 0
}
```

stdout:
```text
PATCH_REPLAY_ROLLBACK_AND_REOPEN_VERIFIED files=8 reopenedTests=34

```

stderr:
```text
(empty)
```

### rollback-preflight

```text
{
  "command": "powershell.exe",
  "args": [
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    ".tmp-deploy/quote-template-20261010/rollback.ps1"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "sourcePrefix": "",
  "exit": 0
}
```

stdout:
```text
LOCAL_ROLLBACK_PREFLIGHT_OK

```

stderr:
```text
(empty)
```

### publication

```text
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    ".tmp-deploy/quote-template-20261010/release.cjs"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "sourcePrefix": "",
  "exit": 0
}
```

stdout:
```text
QUOTE_TEMPLATE_WEB_PUBLISHED_AND_VERIFIED /nst/assets/index-BSekCspd.js assets=7 servicesUnchanged=true contractUpgrade=false userOrderBroadcast=false

```

stderr:
```text
(empty)
```

### services-before

```text
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    "F:\\Unstandardized_Products\\NST\\.tmp-deploy\\funding-ledger-20261003\\remote.cjs",
    "pm2 jlist | node -e 'const fs=require(\"fs\");const names=[\"feedengine-backend\",\"nst-initial-feed-keeper\",\"nst-margin-keeper\"];console.log(JSON.stringify(JSON.parse(fs.readFileSync(0,\"utf8\")).filter(x=>names.includes(x.name)).map(x=>({name:x.name,pid:x.pid,restarts:x.pm2_env.restart_time,status:x.pm2_env.status}))))'"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "sourcePrefix": "",
  "exit": 0
}
```

stdout:
```text
[{"name":"feedengine-backend","pid":906,"restarts":0,"status":"online"},{"name":"nst-initial-feed-keeper","pid":912,"restarts":0,"status":"online"},{"name":"nst-margin-keeper","pid":918,"restarts":0,"status":"online"}]

```

stderr:
```text
(empty)
```

### remote-baseline

```text
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    "F:\\Unstandardized_Products\\NST\\.tmp-deploy\\funding-ledger-20261003\\remote.cjs",
    "sha256sum /opt/nst/app/frontend/assets/index-D9Iu1ow6.js"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "sourcePrefix": "",
  "exit": 0
}
```

stdout:
```text
a9dfe1a3670c5c2d0ef6ff051ef0582b172b3b3bde282081d11a1112d56ccb0c  /opt/nst/app/frontend/assets/index-D9Iu1ow6.js

```

stderr:
```text
(empty)
```

### upload

```text
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    "F:\\Unstandardized_Products\\NST\\.tmp-deploy\\upload-frontend-from-server-doc.js",
    "F:\\Unstandardized_Products\\NST\\.tmp-deploy\\quote-template-20261010\\frontend.tgz"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "sourcePrefix": "",
  "exit": 0
}
```

stdout:
```text
Uploading F:\Unstandardized_Products\NST\.tmp-deploy\quote-template-20261010\frontend.tgz -> /tmp/frontend.tgz
BACKUP=/opt/nst/app/frontend.backup-20261010-152904
/opt/nst/app/frontend/assets/PhCaretDown-ddSjwcwm.js
/opt/nst/app/frontend/assets/PhCheckCircle-C_i-3asS.js
/opt/nst/app/frontend/assets/PhCircle-Bl4O7lLB.js
/opt/nst/app/frontend/assets/PhXCircle-DhIu27cf.js
/opt/nst/app/frontend/assets/index-BSekCspd.js
/opt/nst/app/frontend/assets/index-kIYAhA8l.css
/opt/nst/app/frontend/assets/property-CnFDNXw5.js
/opt/nst/app/frontend/index.html
/opt/nst/app/frontend/vite.svg

```

stderr:
```text
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful

```

### services-after

```text
{
  "command": "E:\\nodejs\\node.exe",
  "args": [
    "F:\\Unstandardized_Products\\NST\\.tmp-deploy\\funding-ledger-20261003\\remote.cjs",
    "pm2 jlist | node -e 'const fs=require(\"fs\");const names=[\"feedengine-backend\",\"nst-initial-feed-keeper\",\"nst-margin-keeper\"];console.log(JSON.stringify(JSON.parse(fs.readFileSync(0,\"utf8\")).filter(x=>names.includes(x.name)).map(x=>({name:x.name,pid:x.pid,restarts:x.pm2_env.restart_time,status:x.pm2_env.status}))))'"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "sourcePrefix": "",
  "exit": 0
}
```

stdout:
```text
[{"name":"feedengine-backend","pid":906,"restarts":0,"status":"online"},{"name":"nst-initial-feed-keeper","pid":912,"restarts":0,"status":"online"},{"name":"nst-margin-keeper","pid":918,"restarts":0,"status":"online"}]

```

stderr:
```text
(empty)
```

### web-rollback-preflight

```text
{
  "command": "powershell.exe",
  "args": [
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    ".tmp-deploy/quote-template-20261010/rollback-web.ps1"
  ],
  "cwd": "F:\\Unstandardized_Products\\NST",
  "sourcePrefix": "",
  "exit": 0
}
```

stdout:
```text
UPLOAD_OK
REMOTE_ROLLBACK_PREFLIGHT_OK /opt/nst/app/frontend.backup-20261010-152904

```

stderr:
```text
(empty)
```

## 补丁重放 / 回滚 / 重新打开

```text
[
  {
    "command": "git",
    "args": [
      "-c",
      "core.autocrlf=false",
      "apply",
      "--no-index",
      "F:\\Unstandardized_Products\\NST\\.tmp-deploy\\quote-template-20261010\\change.patch"
    ],
    "cwd": "F:\\Unstandardized_Products\\NST\\.tmp-deploy\\quote-template-20261010\\rehearsal-1791617271986",
    "sourcePrefix": "",
    "stdout": "",
    "stderr": "F:/Unstandardized_Products/NST/.tmp-deploy/quote-template-20261010/change.patch:175: trailing whitespace.\n                            \nF:/Unstandardized_Products/NST/.tmp-deploy/quote-template-20261010/change.patch:303: trailing whitespace.\n                  \nF:/Unstandardized_Products/NST/.tmp-deploy/quote-template-20261010/change.patch:399: trailing whitespace.\n                  \nwarning: 3 lines add whitespace errors.\n",
    "exit": 0
  },
  {
    "command": "powershell.exe",
    "args": [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      "F:\\Unstandardized_Products\\NST\\.tmp-deploy\\quote-template-20261010\\rollback.ps1",
      "-Workspace",
      "F:\\Unstandardized_Products\\NST\\.tmp-deploy\\quote-template-20261010\\rehearsal-1791617271986",
      "-Apply"
    ],
    "cwd": "F:\\Unstandardized_Products\\NST",
    "sourcePrefix": "",
    "stdout": "LOCAL_ROLLBACK_VERIFIED: exact previous dirty source state restored\r\n",
    "stderr": "",
    "exit": 0
  },
  {
    "command": "tar",
    "args": [
      "-xzf",
      "F:\\Unstandardized_Products\\NST\\.tmp-deploy\\quote-template-20261010\\modified.tgz",
      "-C",
      "F:\\Unstandardized_Products\\NST\\.tmp-deploy\\quote-template-20261010\\artifact-reopen-1791617272842"
    ],
    "cwd": "F:\\Unstandardized_Products\\NST",
    "sourcePrefix": "",
    "stdout": "",
    "stderr": "",
    "exit": 0
  },
  {
    "command": "E:\\nodejs\\node.exe",
    "args": [
      "--test",
      "F:\\Unstandardized_Products\\NST\\.tmp-deploy\\quote-template-20261010\\artifact-reopen-1791617272842\\test\\quote-condition-design.test.cjs",
      "F:\\Unstandardized_Products\\NST\\.tmp-deploy\\quote-template-20261010\\artifact-reopen-1791617272842\\test\\quote-collapse.test.cjs",
      "F:\\Unstandardized_Products\\NST\\.tmp-deploy\\quote-template-20261010\\artifact-reopen-1791617272842\\test\\quote-template.test.cjs"
    ],
    "cwd": "F:\\Unstandardized_Products\\NST",
    "sourcePrefix": "F:\\Unstandardized_Products\\NST\\.tmp-deploy\\quote-template-20261010\\artifact-reopen-1791617272842",
    "stdout": "BASELINE_COLLAPSE_CONFIRMED: no master toggle; six summary tiles always visible; modified master hides details, retains four summary fields\n✔ master expanded=true: four-field summary persists; details visibility follows flag (7.315ms)\n✔ master expanded=false: four-field summary persists; details visibility follows flag (2.6743ms)\n✔ master toggle expanded=true: label, accessibility, one callback and no bubbling (0.3348ms)\n✔ master toggle expanded=false: label, accessibility, one callback and no bubbling (0.115ms)\n✔ seller trade information owns its collapse button and price-decision controls (17.0412ms)\n✔ buyer trade panel keeps existing non-collapsible behavior (0.6854ms)\n✔ real page wiring covers submitted and public seller quote cards with account/chain scoped state (2.1756ms)\n✔ baseline lacked master collapse and always rendered six summary tiles (3.6045ms)\nBASELINE_CONFIRMED: pending quote displays lifecycle label and per-quote status table; modified decision area is blank\n✔ unacted/nondecision quote status 0: blank decision area (8.2466ms)\n✔ unacted/nondecision quote status 3: blank decision area (0.451ms)\n✔ unacted/nondecision quote status 4: blank decision area (0.3445ms)\n✔ unacted/nondecision quote status -1: blank decision area (0.3172ms)\n✔ unacted/nondecision quote status 9: blank decision area (0.3308ms)\n✔ unacted/nondecision quote status NaN: blank decision area (0.244ms)\n✔ confirmed status 1: exact result and library icon (0.7847ms)\n✔ confirmed status 2: exact result and library icon (0.2892ms)\n✔ both buyer and seller share identical row frame, metrics and status (1.4125ms)\n✔ selected quote border and single four-column trade panel (1.5961ms)\n✔ page integration preserves gating, details, and conditional trade information (2.7925ms)\n✔ baseline pending quote incorrectly displays its lifecycle badge/status cells (8.4611ms)\n✔ one shared three-line heading: actions at right, number only once, metadata together (6.4576ms)\n✔ seller terms: four real metrics, one details control, no duplicate title/status (0.8805ms)\n✔ price 6.8 CNY: numerical precision and separate currency (14.8027ms)\n✔ price 0.0001 CNY: numerical precision and separate currency (0.7382ms)\n✔ price 65000 CNY: numerical precision and separate currency (0.7486ms)\n✔ missing initial price has placeholder, no invented provenance (0.9761ms)\n✔ parameter comparison really sits inside the explicit details gate (7.905ms)\n✔ no extra progress panels inside inquiry and quoting templates; retry banner remains while active (6.5794ms)\n✔ default-expanded modules collapse on their very first click (0.3948ms)\n✔ quote decision controls preserve permissions and rejection is left of acceptance (0.3468ms)\n✔ visible count = valid pending plus selected, rejected/cancelled/expired excluded (12.009ms)\n✔ quote ordinal remains chronological after selection, does not reorder accepted quote first (9.4655ms)\n✔ Feed source/time come from verified returned event, not request initiation time (0.4371ms)\n✔ geometry uses same row frames, spacing and responsive wrap without redesigning colors (0.5432ms)\nℹ tests 34\nℹ suites 0\nℹ pass 34\nℹ fail 0\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\nℹ duration_ms 641.3283\n",
    "stderr": "",
    "exit": 0
  }
]
```
