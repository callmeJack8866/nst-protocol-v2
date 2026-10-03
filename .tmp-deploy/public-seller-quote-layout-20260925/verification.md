# 报价中公开卖单卡片布局验证（2026-09-25）

目标：仅在「我的订单 → 报价中」将卖方公开报价卡片对齐「询价中」的紧凑抬头、右侧操作、可展开详情结构。保留原订单取消与重新发布处理函数。输入为本次修改前的 `original/frontend/src/pages/MyOrders.tsx` 与修改后的 `current/frontend/src/pages/MyOrders.tsx`。

## 基线与修改

原文件 SHA-256：`FB192B13DF67A3E7E52DCCF22514D75CA3727F2B699E494AE3CE44425185EF8F`。
修改后 SHA-256：`599DADB14CC63F9B143F980CC5D0B350EBA93F26DFF0779A14FBE553C32ADC1D`。

命令（仓库根目录）：`node .tmp-deploy/public-seller-quote-layout-20260925/verify-layout.js`；退出码 0；原样输出：

```text
{"phase":"original","quoteTabScoped":false,"compactHeader":false,"headerCancel":false,"headerArchive":false,"expandableBody":false,"republishActions":false}
{"phase":"current","quoteTabScoped":true,"compactHeader":true,"headerCancel":true,"headerArchive":true,"expandableBody":true,"republishActions":true}
```

命令：`git apply --reverse --check .tmp-deploy/public-seller-quote-layout-20260925/MyOrders.patch`；退出码 0；无输出。补丁可对当前文件反向匹配。

## 构建与发布

命令（`frontend` 目录）：`npm run build`；退出码 0；输出含 `✓ 282 modules transformed.`、`dist/assets/index-DsfirtjO.js`、`✓ built in 3.00s`。Browserslist 数据过期及包体较大为非阻断提示。

命令（仓库根目录）：`tar -czf .tmp-deploy/public-seller-quote-layout-20260925/frontend.tgz -C frontend/dist .`；退出码 0；`tar -tzf` 包含 `index.html`、`assets/index-DsfirtjO.js`。包 SHA-256：`696C35AAAB3D8F1395B6946B074FD6A6C16E8E9E190780E28CF0BED426BB0DA2`。

命令：`node .tmp-deploy/upload-frontend-from-server-doc.js .tmp-deploy/public-seller-quote-layout-20260925/frontend.tgz`；退出码 0；输出含 `BACKUP=/opt/nst/app/frontend.backup-20260925-154306` 及 `nginx: configuration file /etc/nginx/nginx.conf test is successful`。

发布后 HTTP 检查：`GET http://165.154.40.91/nst/` 返回 200，入口脚本 `/nst/assets/index-DsfirtjO.js`；该脚本 `HEAD` 返回 200，`GET` 返回 200，内容包含 `我的公开报价` 与 `展开查看报价详情`。

## 回滚预演

命令（仓库根目录）：`& .\.tmp-deploy\public-seller-quote-layout-20260925\rollback.ps1`；退出码 0；原样输出：

```text
LOCAL_ROLLBACK_DRY_RUN_OK files=1
FRONTEND_ROLLBACK_DRY_RUN_OK
```

若需执行真实回滚，加 `-Apply`。脚本先校验本地当前文件与远端资源，再恢复服务器备份和本地原文件。真实回滚未执行。未连接测试钱包点击链上按钮；本次验证覆盖布局分支、构建、部署资源及回滚预演。
