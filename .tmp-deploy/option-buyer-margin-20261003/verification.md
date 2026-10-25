# 期权买方保证金展示修复

- 改动分支：hasMarginAccount(contractStructure, side) 为 false 时，显示“期权买方无需缴纳保证金”，不展示金额、比例、风险刻度、阈值或追保倒计时。
- 原始行为：期权买方显示 0 保证金及追保栏，双侧计时块为 2。
- 修改行为：期权买方显示无需缴纳说明，仅保留卖方计时块 1；买卖两种视角均适用。结构 1、2 仍显示双侧保证金和计时块 2。
- 总览与保证金详情：4 个列调用及 2 个计时调用均传入已成交订单结构；既有期权买方追加/提取入口隐藏规则保持。
- 不改合约、keeper、账户、费用或阈值；不提交资金交易。尚未发布的初始喂价超时修改继续保留在工作区，本次隔离发布仅改变 MyOrders.tsx。
- 6 组实际 JSX 渲染用例通过，卖方追保倒计时保留；保证金操作规则 4 项通过；根工作区及隔离发布目录构建均 exit 0。构建仍有既有体积/Browserslist 提示。
- 补丁回放最初出现 Windows CRLF 字节差异：文本归一化后内容完全一致；保留原始备份字节供精确回滚。git apply --check 和沙盒回滚已通过。
- 网页 HTTP 200，脚本 HTTP 200；线上脚本 /nst/assets/index-DEUjMO3O.js，SHA256 4e8c6634cacfd95ed501ea836ae1b6b9bed1cbfedd02bf2277bb1a0517bcb434，与隔离构建逐字节一致。
- 发布备份 /opt/nst/app/frontend.backup-20261003-195842；后端及两项 keeper PID 不变。
- 组件截图 margin-preview.png 用测试数据验证展示，不代表当前真实订单资金记录；未执行钱包交易 E2E。

## 可回滚操作

本地仅撤销本次 MyOrders 改动（恢复原先脏文件）和新测试文件：
`powershell -NoProfile -File F:\Unstandardized_Products\NST\.tmp-deploy\option-buyer-margin-20261003\rollback.ps1 -Apply`

网页回滚（已执行默认 --verify 检查；未撤销当前发布）：
`powershell -NoProfile -File F:\Unstandardized_Products\NST\.tmp-deploy\option-buyer-margin-20261003\rollback-web.ps1 -Apply`

## 精确命令、输入、输出和退出码

### E:\nodejs\node.exe test/option-buyer-margin.test.cjs .tmp-deploy/option-buyer-margin-20261003/original/MyOrders.root.tsx --baseline
Exit status: 0

stdout:
```text
{
  "sourcePath": ".tmp-deploy/option-buyer-margin-20261003/original/MyOrders.root.tsx",
  "mode": "baseline",
  "results": [
    {
      "viewer": "buyer",
      "structure": 0,
      "buyerNotice": false,
      "buyerMarginRows": true,
      "timerCount": 2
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
      "buyerNotice": false,
      "buyerMarginRows": true,
      "timerCount": 2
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
BASELINE_RENDER_RECORDED

```
stderr:
```text

```

### E:\nodejs\node.exe test/option-buyer-margin.test.cjs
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

### E:\nodejs\node.exe test/option-buyer-margin.test.cjs .tmp-deploy/option-buyer-margin-20261003/stage/frontend/src/pages/MyOrders.tsx
Exit status: 0

stdout:
```text
{
  "sourcePath": ".tmp-deploy/option-buyer-margin-20261003/stage/frontend/src/pages/MyOrders.tsx",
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

### E:\nodejs\node.exe --experimental-strip-types --test frontend/src/utils/marginActions.test.ts
Exit status: 0

stdout:
```text
✔ normal and margin-call sellers can add without waiting for the reader (0.792ms)
✔ option buyers have no margin account, including stale reader allowances (0.1395ms)
✔ pre-trade, settlement, liquidation and timed-out margins stay closed (0.1791ms)
✔ minimum uses the negotiated rate, rounds up at token precision, and has no remainder exception (0.1232ms)
ℹ tests 4
ℹ suites 0
ℹ pass 4
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 171.1174

```
stderr:
```text

```

### E:\nodejs\node.exe E:\nodejs\node_modules\npm\bin\npm-cli.js --prefix frontend run build
Exit status: 0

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
dist/assets/index-DQ0na2Bl.css     90.26 kB │ gzip:  14.45 kB
dist/assets/index-vZxuBe7y.js   1,211.13 kB │ gzip: 357.35 kB
✓ built in 4.20s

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

### E:\nodejs\node.exe E:\nodejs\node_modules\npm\bin\npm-cli.js --prefix .tmp-deploy/option-buyer-margin-20261003/stage/frontend run build
Exit status: 0

stdout:
```text

> frontend@0.0.0 build
> tsc -b && vite build

vite v7.3.0 building client environment for production...
transforming...
✓ 287 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                     0.47 kB │ gzip:   0.30 kB
dist/assets/index-CL8IU-Oi.css     87.50 kB │ gzip:  14.09 kB
dist/assets/index-DEUjMO3O.js   1,205.23 kB │ gzip: 355.07 kB
✓ built in 3.22s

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

### git apply --check --directory=.tmp-deploy/option-buyer-margin-20261003/rehearsal .tmp-deploy/option-buyer-margin-20261003/change.patch
Exit status: 0

stdout:
```text

```
stderr:
```text

```

### git apply --directory=.tmp-deploy/option-buyer-margin-20261003/rehearsal .tmp-deploy/option-buyer-margin-20261003/change.patch
Exit status: 0

stdout:
```text

```
stderr:
```text

```

### git apply --check --directory=.tmp-deploy/option-buyer-margin-20261003/rehearsal .tmp-deploy/option-buyer-margin-20261003/change.patch
Exit status: 0

stdout:
```text

```
stderr:
```text

```

### git apply --directory=.tmp-deploy/option-buyer-margin-20261003/rehearsal .tmp-deploy/option-buyer-margin-20261003/change.patch
Exit status: 0

stdout:
```text

```
stderr:
```text

```

### tar -czf .tmp-deploy/option-buyer-margin-20261003/frontend.tgz -C .tmp-deploy/option-buyer-margin-20261003/stage/frontend/dist .
Exit status: 0

stdout:
```text

```
stderr:
```text

```

### tar -tzf .tmp-deploy/option-buyer-margin-20261003/frontend.tgz
Exit status: 0

stdout:
```text
./
./assets/
./index.html
./vite.svg
./assets/index-CL8IU-Oi.css
./assets/index-DEUjMO3O.js

```
stderr:
```text

```

### tar -czf .tmp-deploy/option-buyer-margin-20261003/modified.tgz frontend/src/pages/MyOrders.tsx test/option-buyer-margin.test.cjs
Exit status: 0

stdout:
```text

```
stderr:
```text

```

### tar -tzf .tmp-deploy/option-buyer-margin-20261003/modified.tgz
Exit status: 0

stdout:
```text
frontend/src/pages/MyOrders.tsx
test/option-buyer-margin.test.cjs

```
stderr:
```text

```

### git apply --check --directory=.tmp-deploy/option-buyer-margin-20261003/rehearsal .tmp-deploy/option-buyer-margin-20261003/change.patch
Exit status: 0

stdout:
```text

```
stderr:
```text

```

### git apply --directory=.tmp-deploy/option-buyer-margin-20261003/rehearsal .tmp-deploy/option-buyer-margin-20261003/change.patch
Exit status: 0

stdout:
```text

```
stderr:
```text

```

### tar -czf .tmp-deploy/option-buyer-margin-20261003/frontend.tgz -C .tmp-deploy/option-buyer-margin-20261003/stage/frontend/dist .
Exit status: 0

stdout:
```text

```
stderr:
```text

```

### tar -tzf .tmp-deploy/option-buyer-margin-20261003/frontend.tgz
Exit status: 0

stdout:
```text
./
./assets/
./index.html
./vite.svg
./assets/index-CL8IU-Oi.css
./assets/index-DEUjMO3O.js

```
stderr:
```text

```

### tar -czf .tmp-deploy/option-buyer-margin-20261003/modified.tgz frontend/src/pages/MyOrders.tsx test/option-buyer-margin.test.cjs
Exit status: 0

stdout:
```text

```
stderr:
```text

```

### tar -tzf .tmp-deploy/option-buyer-margin-20261003/modified.tgz
Exit status: 0

stdout:
```text
frontend/src/pages/MyOrders.tsx
test/option-buyer-margin.test.cjs

```
stderr:
```text

```

### E:\nodejs\node.exe test/option-buyer-margin.test.cjs .tmp-deploy/option-buyer-margin-20261003/original/MyOrders.root.tsx --baseline
Exit status: 0

stdout:
```text
{
  "sourcePath": ".tmp-deploy/option-buyer-margin-20261003/original/MyOrders.root.tsx",
  "mode": "baseline",
  "results": [
    {
      "viewer": "buyer",
      "structure": 0,
      "buyerNotice": false,
      "buyerMarginRows": true,
      "timerCount": 2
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
      "buyerNotice": false,
      "buyerMarginRows": true,
      "timerCount": 2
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
BASELINE_RENDER_RECORDED

```
stderr:
```text

```

### E:\nodejs\node.exe test/option-buyer-margin.test.cjs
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

### E:\nodejs\node.exe test/option-buyer-margin.test.cjs .tmp-deploy/option-buyer-margin-20261003/stage/frontend/src/pages/MyOrders.tsx
Exit status: 0

stdout:
```text
{
  "sourcePath": ".tmp-deploy/option-buyer-margin-20261003/stage/frontend/src/pages/MyOrders.tsx",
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

### powershell -NoProfile -File .tmp-deploy/option-buyer-margin-20261003/rollback.ps1
Exit status: 0

stdout:
```text
LOCAL_ROLLBACK_PREFLIGHT_OK

```
stderr:
```text

```

### powershell -NoProfile -File .tmp-deploy/option-buyer-margin-20261003/rollback-web.ps1
Exit status: 0

stdout:
```text
UPLOAD_OK
REMOTE_ROLLBACK_PREFLIGHT_OK /opt/nst/app/frontend.backup-20261003-195842 4cbb907026016895ddd1e946b64accb7de4016f046b787c985ad2fd69aa9e792

```
stderr:
```text

```
