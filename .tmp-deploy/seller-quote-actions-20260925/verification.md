# 卖方报价卡片按钮布局验证（2026-09-25）

## 输入与基线

目标：卖方“我的订单 → 报价中”的报价卡片。保持“取消报价/重新报价”“归档历史”原点击逻辑和禁用条件，仅移动到“查看订单详情”右侧；底部保留“展开报价详情”。

修改前 `frontend/src/pages/MyOrders.tsx` SHA-256：`E43FF83A1C2055E47825A810C4E1CB5BCC8FA24BF9CF856A7267967291E5729B`。线上 `/nst/` HTTP 200，入口脚本 `/nst/assets/index-DaFTzLdn.js`。

命令（仓库根目录）：`node .tmp-deploy/seller-quote-actions-20260925/verify-layout.js`；退出码 0；原样输出：

```text
{"phase":"original","headerDetail":true,"headerCancel":false,"headerArchive":false,"bodyCancel":true,"bodyArchive":true}
{"phase":"current","headerDetail":true,"headerCancel":true,"headerArchive":true,"bodyCancel":false,"bodyArchive":false}
```

## 构建与发布

命令（`frontend` 目录）：`npm run build`；退出码 0；输出含 `✓ 282 modules transformed.`、`dist/assets/index-CnklcNfE.js`、`✓ built in 3.44s`。仅有 Browserslist 数据过期和大包体提示。

命令（仓库根目录）：`tar -czf .tmp-deploy/seller-quote-actions-20260925/frontend.tgz -C frontend/dist .`；退出码 0；`tar -tzf` 验证包含 `index.html`、`assets/index-B66gL_Ue.css`、`assets/index-CnklcNfE.js`。包 SHA-256：`E03BD6D1CF16DC9502D9EAA7B095536856C7EE22C11E8B12DD38FFED90F9AF80`。

命令：`node .tmp-deploy/upload-frontend-from-server-doc.js .tmp-deploy/seller-quote-actions-20260925/frontend.tgz`；退出码 0；输出含 `BACKUP=/opt/nst/app/frontend.backup-20260925-153410`，`nginx: configuration file /etc/nginx/nginx.conf test is successful`。发布后 `/nst/` HTTP 200，`/nst/assets/index-CnklcNfE.js` HTTP 200；脚本包含“取消报价”和“归档历史”。

命令：`git apply --reverse --check .tmp-deploy/seller-quote-actions-20260925/seller-quote-actions.patch`；退出码 0，补丁可反向匹配当前快照。

## 回滚预演

命令：`& .\.tmp-deploy\seller-quote-actions-20260925\rollback.ps1`；退出码 0；原样输出：

```text
LOCAL_ROLLBACK_DRY_RUN_OK files=1
FRONTEND_ROLLBACK_DRY_RUN_OK
```

需要执行回滚时加 `-Apply`；脚本先核对本地源文件哈希和远端资源，再恢复服务器备份及本地修改前文件。未执行真实回滚，因为新界面已发布。

此次只移动按钮，没有更改交易、报价或归档业务逻辑；未进行连接钱包的线上点击回归。
