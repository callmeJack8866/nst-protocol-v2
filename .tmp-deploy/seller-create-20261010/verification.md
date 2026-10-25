# 卖方发布报价：固定 Gas 上限导致发布前失败

2026-10-10，北京时间。针对截图的钱包、ETH、名义本金 50 USDT、开仓费率 3.5%、保证金 5 USDT 排查。

## 根因与边界

链上 SellerOrderModule 仍是此前已升级的 `0xE1b6093626ae46c51B494c7C6EAde383c46FBac0`。此前全网订单扫描修复已经生效，但查重仍需要遍历该卖方自身的关联订单。当前钱包有 32 条关联订单，页面固定 5,000,000 Gas 不足。降低名义本金不会减少这段检查的 Gas。

只读基线字面结果：同参数 5,000,000 Gas 返回 CALL_EXCEPTION/missing revert data；12,000,000 和 30,000,000 Gas 返回订单编号 222。初次 `eth_estimateGas=5049757`，USDT 余额和 Vault 授权充足。该证据证明存在固定 Gas 阻塞；未获取截图那次浏览器请求的完整隐藏参数，未声称复刻所有未展示字段。

## 修改

- 发布前以最多 15,000,000 Gas 为范围调用实际 `estimateGas`。
- 选用估算值加 25% 余量，向上取整，最低 5,000,000，最高 15,000,000。
- 静态校验与准备发送的额度相同；真实费用按实际 Gas 消耗计，而非按上限全额计。
- 估算失败、缺失估算接口、业务校验失败或超过上限时不发送交易，不做无限抬高 Gas 的补救。
- 保留钱包拒签、重复提交锁、回执状态检查和失败交易哈希。
- 不修改保证金、服务费、重复订单限制、地址、ABI 或合约实现。

## 已验证结果

使用实际修改后的 helper，在 BSC Testnet 对该钱包进行了估算和静态校验，并在准备发送边界拦截广播：

```text
estimatedGas=5061583
preflightGasLimit=6326979
preparedGasLimit=6326979
preflightOrderId=222
broadcast=false
balanceBefore=21365492493845267403489
balanceAfter=21365492493845267403489
```

余额相等与未广播记录不等于用户已签名成功；真实钱包发布仍是验收步骤。

本地 40 条历史记录的交易回归字面输出：

```text
OWN_HISTORY_GAS_VERIFIED count=40 fixed5m=reverted estimate=5747682 limit=7184603 gasUsed=5631638 serviceFee=1 collateral=50
8 passing (5s)
```

Hardhat/EDR 的 `estimateGas` 在历史记录压力用例中触及其 2^24 模拟上限，首次失败日志保留。该本地用例采用有界只读 staticCall 搜索估计额度，不冒充生产估算；真实 `estimateGas` 路径已在 BSC Testnet 单独验证。

根目录交易 helper 12 项通过；隔离发布副本相同 12 项通过；页面类型检查及隔离 Vite 构建通过。代码包重新解包后 12 项测试通过；增量补丁回放逐字节相符；本地回滚在隔离副本还原原始哈希，实际工作区只做预检。

## 发布范围与回滚

发布副本从已在线、已核对 entry/哈希的 10 月 4 日网页源码建立，仅调整交易 helper、相关测试以及 hook 的 Gas 调用点。未混入 10 月 5 日尚未发布的拒绝成交扣费/初始 Feed 退款规则，也未发布其他脏工作区内容。

实际网页发布结果、六个资源的 HTTP 状态/字节哈希、旧版本备份及后台进程前后快照见 `release.json` 和 `verification.json`。该任务不升级合约，不创建用户真实订单，不收取用户资金，也不重启后台或 keeper。

四个主要角色：`frontend.tgz`（实际发布的网页包，源码另见 `modified.tgz`）、`change.patch`、`verification.json`、`rollback-web.ps1`。

`rollback-web.ps1` 默认只预检，加 `-Apply` 才恢复旧网页；回滚会恢复旧 500 万固定上限，谨慎执行。`rollback.ps1` 是本地源码回滚，保留此前脏工作，有后续修改时按哈希停止；本地源码回滚后应重新构建。

完整精确命令、输入参数、stdout/stderr、退出状态以及失败诊断尝试保存在 `verification.json`，发布前后不把只读校验称为真实用户成交。
