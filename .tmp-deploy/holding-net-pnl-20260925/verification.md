# 我的订单净盈亏公式验证（2026-09-25）

## 输入与基线

- 输入：我的订单持仓页及左侧持仓列表；`浮动盈亏` 来自订单成交价与最新标的喂价；`费用合计` 为该页费用明细表显示的期权/持仓费、协议费、挂单/报价费和已产生的普通 Feed 费用（隔夜利息按天展示，未计入当前合计）。
- 修改前 `frontend/src/pages/MyOrders.tsx` 备份 SHA-256：`01F211AED9B9E13C22982DBBE095B923A6D5FEB6E671F76BF5A302ECE39A87D3`；备份保存在本目录。
- 基线命令：`rg -n 'function calculatePnL|premiumAmount: premium|const total = premium|净盈亏（含期权费' .tmp-deploy/holding-net-pnl-20260925/MyOrders.tsx`。
- 基线输出（exit 0）：`1115:function calculatePnL(order: any, view: 'buyer' | 'seller') {`、`1127:    premiumAmount: premium,`、`3686:  const total = premium + protocolFee + operationFee + feedFee;`。此前净盈亏只扣期权费，未使用下方显示的费用合计。

## 修改与验证

- `getDisplayedHoldingFees` 给费用明细表与持仓盈亏使用同一个费用汇总结果。净盈亏统一为 `浮动盈亏 - 费用合计`；持仓主卡、左侧列表和明细均传入同一订单的喂价记录，不再单独叠加期权费。
- 修改命令：`rg -n 'function calculatePnL|getDisplayedHoldingFees|calculateHoldingNetPnl|净盈亏（浮动盈亏' frontend/src/pages/MyOrders.tsx`；输出（exit 0）：`1116:function getDisplayedHoldingFees(order: any, feedRecords: HoldingFeedRecord[]) {`、`1126:function calculatePnL(order: any, view: 'buyer' | 'seller', feedRecords: HoldingFeedRecord[] = []) {`、`1139:  const net = calculateHoldingNetPnl(floating, getDisplayedHoldingFees(order, feedRecords).total);`、`3688:  const { premium, protocolFee, operationFee, feedFee, total } = getDisplayedHoldingFees(order, feedRecords);`。
- `node --experimental-strip-types --test frontend/src/utils/holdingPnl.test.ts frontend/src/utils/feedRequest.test.ts frontend/src/utils/underlyingPrice.test.ts`：exit 0；输出 `tests 5`、`pass 5`、`fail 0`。覆盖 `0 - 4 = -4`、正/负浮动盈亏及费用组成。
- `npm --prefix frontend run build`：exit 0；`282 modules transformed`，产物 `index-GFl260K1.js`。仅有浏览器兼容数据和 chunk 大小提示。
- `git apply --numstat .tmp-deploy/holding-net-pnl-20260925/change.patch`：exit 0；页面 `23/16`、新计算工具 `24/0`、新测试 `21/0`。
- `git diff --check -- frontend/src/pages/MyOrders.tsx`：exit 0；只有 Windows CRLF 转换提示。

## 发布与回滚

- 发布命令：`tar -czf .tmp-deploy/frontend-holding-net-pnl-20260925.tgz -C frontend/dist .`，随后 `node .tmp-deploy/upload-frontend-from-server-doc.js .tmp-deploy/frontend-holding-net-pnl-20260925.tgz`；exit 0。归档 360325 字节，线上备份 `/opt/nst/app/frontend.backup-20260925-143020`，`nginx -t` 成功。
- 线上只读检查：`Invoke-WebRequest http://165.154.40.91/nst/` 及其 HTML 引用的 JS；输出（exit 0）：`HTML 200`、`ASSET /nst/assets/index-GFl260K1.js 200`、`MATCH True`、`FORMULA_LABEL True`、`FEE_LABEL True`。本地与线上 JS SHA-256 均为 `5E999916B192535AC5899B516C468E343E48C42382FA4E5DDC8509E76D57AF11`。
- 回滚检查命令：`& ./.tmp-deploy/holding-net-pnl-20260925/rollback.ps1 -VerifyOnly`；exit 0；输出三条 `VERIFIED` 和 `REMOTE_ROLLBACK_READY`。
- 执行回滚命令：`& ./.tmp-deploy/holding-net-pnl-20260925/rollback.ps1`。会先校验备份/当前文件哈希，再恢复线上旧版、原始页面，删除本次新增的计算工具和测试，重新构建；本次未执行。
- 未在连接钱包的页面针对用户截图所示具体订单逐项视觉核对；公式、测试、线上资源和回滚准备已分别验证。
