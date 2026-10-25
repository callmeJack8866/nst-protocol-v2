# 初始价格拒绝扣费与超时退款：本地完成，尚未发布

2026-10-05，北京时间。所有历史工作区改动保留，未发送升级或用户资金交易。

## 已确认规则

- 初始价格未回传而超过原有期限：取消时退回卖方全部锁定保证金，不收原 5% 超时罚金。
- 初始价格已回传：等待卖方确认或拒绝，没有确认超时，也没有自动扣罚。
- 卖方主动拒绝：仅卖方承担当前锁定保证金的 150 bp（1.5%），退款为保证金减去该费用。整数最小单位向下取整。
- 买卖双方既有初始 Feed 服务费独立计算，本次未改变 FeedProtocol 的计费金额、计费时点或退款规则。
- 费用进入 Vault 利润池，不计为买方期权费收入。普通买方拒绝报价、喂价员拒绝任务、Feed 失败不进入卖方主动拒绝扣费分支。
- 保留 Config 的历史字段以兼容存储布局；新超时退款路径不再读取该 500 bp 字段。

## 关键修改

1. QuoteModule.rejectTradeAfterInitialFeed：通过卖方身份、订单状态、初始价格检查后，原子扣费并回退成交；记录订单、付款方、基数、比例与实际扣费事件。
2. QuoteModule.failTradeAfterInitialFeed：价格已回传时阻止迟到失败绕过确认或拒绝分支，即使调用方是旧 Core。
3. 两个结算实现的 cancelOrderDueToFeedTimeout：全额退卖方保证金；新增零超时罚率读取接口。V2 是实际部署目标，旧完整实现体积仍超限。
4. keeper：检查实际结算实现已采用零超时扣罚，发送前再次核对，旧实现或读取失败时停止发送。
5. 页面：读取实际 QuoteModule 与结算实现的费率，拒绝前读取当前保证金，展示扣费金额、退款额、独立服务费与 Gas。缺失新接口时不猜测费率。
6. 资金解析器：以成功回执、核心合约事件、交易目标、发起方及方法共同归属拒绝扣费；RFQ 卖方字段被清空后仍按事件卖方归属。

## 验证

- 基线同路径：10 passing，旧行为为超时扣 5%，卖方拒绝全退。
- 修改后合约回归：124 passing。
- 费用、资金归属、旧实现拦截、keeper 与期限边界：9 项通过。
- 页面 TypeScript、Vite 构建及后端解析器严格编译通过。
- BSC Testnet 只读升级预检：QuoteModule 与结算 V2 存储布局通过，运行时代码低于 24,576 字节；未广播交易。
- 补丁在隔离副本回放后与源码逐字节相符；回滚还原所有原始哈希；代码包已重新解包并执行费用计算。

完整流程字面输出：

```text
INITIAL_REFUSAL_FUNDS_OK margin=10 rejectionFee=0.15 refund=9.85 initialServiceBuyer=1.5 initialServiceSeller=1.5 duplicateCharge=0
```

所有精确命令、输入参数、完整 stdout/stderr、退出状态、基线/修改后哈希及已修正失败尝试均在同目录 `verification.json`。

## 发布与回滚边界

本包是本次增量，不是整个脏工作区的发布。上线需升级 QuoteModule、结算 V2，并协调既有初始 Feed/Core 修复、网页、资金解析器与 keeper；代理地址保持不变。后端解析器来自上一版发布源码副本，正式发布前应核对远端现状。

尚未上线、未重启服务、未补偿 #213 历史 0.50 USDT。

四个主要产物：`modified.tgz`、`change.patch`、`verification.json`、`rollback.ps1`。

本地回滚先预检：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .tmp-deploy/initial-price-refusal-20261005/rollback.ps1
```

加 `-Apply` 还原本次源码，不撤销此前脏工作；若后续有改动，哈希检查停止回滚。源码回滚后重新运行 Hardhat 编译、前端类型检查与构建，以同步生成物。本次仅在隔离副本执行了 `-Apply`。
