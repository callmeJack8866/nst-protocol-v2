# 报价中重复按钮清理验证（2026-09-25）

输入：截图对应的卖方“我的订单 → 报价中”卡片。代码中同一卡片抬头已有“查看订单详情/取消报价/归档历史”；展开区另有“订单详情”按钮，且“参数对比”按钮与“展开报价详情”共用同一个展开状态。

## 修改前与修改后

修改前 `original/frontend/src/pages/MyOrders.tsx` SHA-256：`599DADB14CC63F9B143F980CC5D0B350EBA93F26DFF0779A14FBE553C32ADC1D`。
修改后 `current/frontend/src/pages/MyOrders.tsx` SHA-256：`CE7465DA10889E61B17EE74F4AFBEE69C8E35D574A8B5DD4F4B0BEEE2F2C83AD`。

命令（仓库根目录）：`node .tmp-deploy/seller-quote-deduplicate-20260925/verify-buttons.js`；退出码 0；原样输出：

```text
{"phase":"original","headerDetail":true,"headerCancel":true,"headerArchive":true,"bodyDetailButtons":1,"bodyExpandControls":2,"parameterDetailControl":true,"parameterComparisonVisible":false,"tradeDecisionControls":true}
{"phase":"current","headerDetail":true,"headerCancel":true,"headerArchive":true,"bodyDetailButtons":0,"bodyExpandControls":1,"parameterDetailControl":true,"parameterComparisonVisible":true,"tradeDecisionControls":true}
```

展开区的“订单详情”重复入口和“参数对比”重复展开按钮已移除；参数对比内容仍显示，参数详情可独立展开。抬头的订单详情、取消/归档及交易确认/拒绝条件没有改变。

命令：`git apply --reverse --check .tmp-deploy/seller-quote-deduplicate-20260925/MyOrders.patch`；退出码 0；无输出。

## 构建与发布

命令（`frontend` 目录）：`npm run build`；退出码 0；输出含 `✓ 282 modules transformed.`、`dist/assets/index-CixZwr8q.js`、`✓ built in 3.11s`。仅有 Browserslist 数据过期及包体较大提示。

命令（仓库根目录）：`tar -czf .tmp-deploy/seller-quote-deduplicate-20260925/frontend.tgz -C frontend/dist .`；退出码 0；包包含 `index.html` 和 `assets/index-CixZwr8q.js`；包 SHA-256：`5F87502D4C8751E1D4571FD253F68A85BCAB826EE4A17BFB1E56C2D9C1331A69`。

命令：`node .tmp-deploy/upload-frontend-from-server-doc.js .tmp-deploy/seller-quote-deduplicate-20260925/frontend.tgz`；退出码 0；输出含 `BACKUP=/opt/nst/app/frontend.backup-20260925-154952`、`nginx: configuration file /etc/nginx/nginx.conf test is successful`。

线上验证：`GET http://165.154.40.91/nst/` 返回 200，入口 `/nst/assets/index-CixZwr8q.js`；该脚本 GET 返回 200，包含 `展开参数详情`。

## 回滚预演

命令（仓库根目录）：`& .\.tmp-deploy\seller-quote-deduplicate-20260925\rollback.ps1`；退出码 0；原样输出：

```text
LOCAL_ROLLBACK_DRY_RUN_OK files=1
FRONTEND_ROLLBACK_DRY_RUN_OK
```

真实回滚命令在上述脚本后加 `-Apply`；将验证当前本地文件与远端版本，再恢复服务器备份及本地原文件。真实回滚未执行。未连接钱包进行链上按钮点击回归。
