# 初始喂价费：验证记录（2026-09-25）

## 基线

命令（仓库根目录）：

```powershell
rg -n 'total: premium|safeTransferFrom\(msg.sender, address\(this\), tierConfig.totalFee\)' .tmp-deploy/initial-feed-fee-20260925/original/frontend/src/utils/holdingPnl.ts .tmp-deploy/initial-feed-fee-20260925/original/contracts/feed/FeedProtocol.sol
```

退出码 0；原样输出：

```text
.tmp-deploy/initial-feed-fee-20260925/original/frontend/src/utils/holdingPnl.ts:18:    total: premium + protocolFee + operationFee + feedFee,
.tmp-deploy/initial-feed-fee-20260925/original/contracts/feed/FeedProtocol.sol:364:        usdt.safeTransferFrom(msg.sender, address(this), tierConfig.totalFee);
.tmp-deploy/initial-feed-fee-20260925/original/contracts/feed/FeedProtocol.sol:444:        usdt.safeTransferFrom(msg.sender, address(this), tierConfig.totalFee);
```

基线 BSC Testnet（只读）：`FeedProtocol` 5/3 档 3.0 USDT；`nextRequestId=1810`；`VolumeBasedFeed.nextRequestId=1`；实现地址分别为 `0xDB7F1f602649266D8B4fd9F9160ec98A553b86De`、`0x93205714777fb072C5C9bC4b9A7784CEe2126c8`。基线 `/nst/` HTTP 200，脚本 `/nst/assets/index-GFl260K1.js`。

## 修改与输入

- 初始喂价：正常喂价 5/3 档（3 USDT）在同一链上请求中从 `order.buyer`、`order.seller` 各收 1.5 USDT；跟量喂价初始建议提交同理。重复请求和缺授权均整笔回滚。
- 前端：在卖方发布/报价和买方接受时预授权对应喂价合约；授权不扣款。旧订单可在等待初始喂价卡片手动检查/授权。
- 页面：单列“喂价服务费”，初始喂价 1.5 USDT/人/次；订单费用合计与净盈亏不含喂价费。
- 本地合约测试输入：模拟 18 位 USDT，匹配订单，正常与跟量初始喂价请求；比较请求前后买卖双方余额；重复请求和撤销对手方 allowance。
- 页面算例输入：名义本金 1000、期权费 4.8、喂价费 `[3,5]`、浮动盈亏 10；订单费用合计 6.8、净盈亏 3.2。

## 修改后执行结果

命令：`npx hardhat test test/FeedProtocol.test.ts test/VolumeBasedFeed.test.ts`；退出码 0；末尾原样输出：`55 passing (5s)`。

命令：`node --experimental-strip-types --test src/utils/holdingPnl.test.ts`（工作目录 `frontend`）；退出码 0；末尾原样输出：`tests 2`、`pass 2`、`fail 0`。

命令：`npm run build`（工作目录 `frontend`）；退出码 0；输出：`✓ 282 modules transformed.`、`dist/assets/index-DaFTzLdn.js`、`✓ built in 3.91s`。构建只有 Browserslist 数据过期和包体积警告。

命令：`npx hardhat run scripts/upgrade-uups.ts --network bscTestnet`，分别设置 `CONTRACT_NAME=FeedProtocol`、`PROXY_ADDRESS=0xB6aF3ED86D1eC09A1724CfffB464bF1CBFb5E498` 及 `CONTRACT_NAME=VolumeBasedFeed`、`PROXY_ADDRESS=0x7a9D47603BcD94d92C6b65cF0eA4f8b2a57CADA6`；两个升级与存储布局检查退出码 0。新实现分别为 `0xe77A1391A8b376405E12Ff7363f76e9D171FeFe8`、`0xB3dC94817058176550Fc066432fA2082514A8B21`。

测试网只读核对：链 ID 97，两个代理实现均为上述地址，链上字节码剔除 UUPS `__self` immutable 槽后与编译产物逐字节一致；`nextRequestId` 仍为 1810/1；USDT 精度为 18，两个喂价合约和前端同指向 `0x6ae0833E637D1d99F3FCB6204860386f6a6713C0`，两个喂价合约均连接同一 OptionsCore。线上 `/nst/` 与 `/nst/assets/index-DaFTzLdn.js` 均 HTTP 200，脚本包含“初始喂价”和“单独结算”。部署前端备份：`/opt/nst/app/frontend.backup-20260925-152115`。

本地源代码前后查询命令：

```powershell
rg -n 'total: premium|safeTransferFrom\(order.buyer|safeTransferFrom\(order.seller' frontend/src/utils/holdingPnl.ts contracts/feed/FeedProtocol.sol contracts/feed/VolumeBasedFeed.sol
```

退出码 0；关键原样输出：

```text
frontend/src/utils/holdingPnl.ts:19:    total: premium + protocolFee + operationFee,
contracts/feed/VolumeBasedFeed.sol:301:            usdt.safeTransferFrom(order.buyer, address(this), amountPerParty);
contracts/feed/VolumeBasedFeed.sol:302:            usdt.safeTransferFrom(order.seller, address(this), amountPerParty);
contracts/feed/FeedProtocol.sol:447:            usdt.safeTransferFrom(order.buyer, address(this), perPartyFee);
contracts/feed/FeedProtocol.sol:448:            usdt.safeTransferFrom(order.seller, address(this), perPartyFee);
```

全量 `npx hardhat test --no-compile` 退出码 1，已有 `test/SeatSellerFundFlow.test.ts` 以 ESM 命名导入 CommonJS `hardhat` 的错误；本次专项测试均通过。未用真实用户钱包发起有资金扣款的线上订单；链上逐方余额变化已由本地合约测试覆盖。升级前已经创建的喂价请求按当时合约计费，不会追溯分摊。

## 回滚演练

命令：`& .\.tmp-deploy\initial-feed-fee-20260925\rollback.ps1`；退出码 0；原样输出：

```text
LOCAL_ROLLBACK_DRY_RUN_OK files=12
DRY-RUN VolumeBasedFeed 0xB3dC94817058176550Fc066432fA2082514A8B21 -> 0x93205714777fb072C5C9bC4b9A7784CEe2126c8
DRY-RUN FeedProtocol 0xe77A1391A8b376405E12Ff7363f76e9D171FeFe8 -> 0xDB7F1f602649266D8B4fd9F9160ec98A553b86De
FRONTEND_ROLLBACK_DRY_RUN_OK
```

实际执行需 `& .\.tmp-deploy\initial-feed-fee-20260925\rollback.ps1 -Apply`，脚本会检查当前文件哈希、代理实现和前端资产，再恢复测试网实现、前端备份与本地源文件。未实际回滚，因为当前功能已部署。
