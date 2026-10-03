# 动态喂价与追保联动验证（2026-09-25）

## 输入与基线

- 工作区：`F:\Unstandardized_Products\NST`；页面：`frontend/src/pages/MyOrders.tsx` 的持仓保证金总览；测试网络：BSC Testnet（chainId 97）。
- 原始文件已逐一保存于本目录，原始 SHA-256 固定在 `rollback.ps1`。其中 `MyOrders.tsx` 原始哈希为 `9E523B06A39D87764B84F8F8EC339CB9E080A645CCD84A6B1DF7AC78816A8367`。
- 基线命令：`rg -n '状态同步中' .tmp-deploy/dynamic-feed-margin-backup/MyOrders.tsx`
- 基线输出（exit 0）：`4114:              {waitingButtonStatus ? '状态同步中' : snapshot.dynamicFeedHighlighted ? '动态喂价并更新状态' : '动态喂价'}`
- 基线配置：`frontend/.env.production` 中 `VITE_MARGIN_RISK_READER_ADDRESS` 与 `VITE_MARGIN_CALL_MANAGER_ADDRESS` 原为空值（备份 `frontend.env.production`）；此时 reader 缺席，页面无法取得 `canDynamicFeed`。

## 修改与命令结果

- 页面按钮固定显示“动态喂价”；仅在订单不是 LIVE、交易进行中或当前喂价请求未结束时禁用。Feed 回传后刷新订单及 reader 风险快照，并在 20 秒后复核追保 deadline。
- 新的 MarginRiskReader 地址 `0xf4f5F843a475e28071c78DCb4b592a4Ff48e8E36`；MarginCallManager 地址 `0xe693b91545b64AC029B78662e8eED719ED39676b`。manager 已获 OptionsCore `SETTLEMENT_ROLE`。reader ABI 修正为返回 tuple。
- 独立 `nst-margin-keeper` 服务每 12 秒检查普通与跟量成交动态 Feed 完成事件；完成后按 reader 的最新价格/保证金状态调用 manager 触发不足一侧的追保。每 5 分钟兜底复核 LIVE 订单。
- 修改命令：`rg -n '^              动态喂价$' frontend/src/pages/MyOrders.tsx`；输出（exit 0）：`4118:              动态喂价`。
- 配置命令：`rg -n 'VITE_MARGIN_RISK_READER_ADDRESS|VITE_MARGIN_CALL_MANAGER_ADDRESS' frontend/.env.production`；输出（exit 0）：`7:VITE_MARGIN_RISK_READER_ADDRESS=0xf4f5F843a475e28071c78DCb4b592a4Ff48e8E36` 与 `8:VITE_MARGIN_CALL_MANAGER_ADDRESS=0xe693b91545b64AC029B78662e8eED719ED39676b`。
- `npx ts-node scripts/keeper/marginKeeper.test.ts`：exit 0；seller/buyer 触发、非 LIVE 跳过、已有 deadline 不重复触发。
- `npx hardhat test test/MarginRiskChain.test.ts`：exit 0；输出 `15 passing (2s)`；覆盖动态喂价后风险计算、追保触发/恢复、双方状态与追保超时。
- `npm --prefix frontend run build`：exit 0；Vite 产出 `index-C1JADdcO.js`。
- `git apply --numstat .tmp-deploy/dynamic-feed-margin-backup/change.patch`：exit 0；新服务 `119 0 scripts/keeper/marginService.ts`，共 8 个变更路径；补丁中新服务 119 行与源文件逐行一致。
- `git diff --check`：exit 0（只有 Windows CRLF 转换警告）。

## 线上与链上核验

- 命令：`Invoke-WebRequest http://165.154.40.91/nst/` 及其 HTML 引用的 JS 资源；实际输出（均 exit 0）：`HTML 200`、`ASSET /nst/assets/index-C1JADdcO.js 200`、`LABEL True`、`READER True`。
- 线上 JS 与本地 `frontend/dist/assets/index-C1JADdcO.js` SHA-256 相同：`38E9F487CE70423FEE4849AED58A0479CDE823FC91189649EEFCBE46AC2E2D2C`。
- 命令：`node .tmp-deploy/dynamic-feed-margin-backup/inspect-remote.js`；输出（exit 0）：PM2 `nst-margin-keeper` 状态 `online`，最新 `Fallback scan complete { checked: 212 }`；线上服务包 SHA-256 `db446b63eaf039483fed66733c3291a22b6701ca7fcf6a75e50eb7c5459ccfe7`，与本地 `margin-service.cjs` 相同。
- 命令：`npx ts-node -e 'import {ethers} from "ethers"; import {getProvider,getMarginRiskReader,MarginCallManagerAddress,OptionsCoreAddress} from "./scripts/keeper/utils"; (async()=>{const p=getProvider(); const role=ethers.id("SETTLEMENT_ROLE"); const core=new ethers.Contract(OptionsCoreAddress,["function hasRole(bytes32,address) view returns(bool)"],p); const reader=getMarginRiskReader(); const snap=await reader.getMarginRiskSnapshot(199,false); console.log("CHAIN",String((await p.getNetwork()).chainId)); console.log("MANAGER_ROLE",await core.hasRole(role,MarginCallManagerAddress)); console.log("RISK",Number(snap.riskStatus),"MARGIN",String(snap.currentMargin),"DEADLINE",String(snap.marginCallDeadline));})();'`
- 上述命令输出（exit 0）：`CHAIN 97`、`MANAGER_ROLE true`、`RISK 5 MARGIN 200000000000000000000 DEADLINE 0`。
- 未使用用户真实持仓发起新的动态喂价交易；线上完成事件触发追保的实盘结果尚未观测。合约链路由 15 项本地测试覆盖，线上 reader/role/服务与页面资源已单独核验。

## 回滚

- 检查命令：`& ./.tmp-deploy/dynamic-feed-margin-backup/rollback.ps1 -VerifyOnly`；exit 0；输出包括全部九个 `VERIFIED`、`REMOTE_ROLLBACK_READY`、`CHAIN_ROLLBACK_READY true`。
- 执行命令：`& ./.tmp-deploy/dynamic-feed-margin-backup/rollback.ps1`。脚本停止服务、恢复线上 frontend 备份、撤销 manager 的链上角色、按 SHA-256 校验恢复原文件/配置，最后重新构建原页面。执行会改变线上状态，未在本次验收中运行。
