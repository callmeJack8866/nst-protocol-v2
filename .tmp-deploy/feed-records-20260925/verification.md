# 我的订单：喂价记录同步验证（2026-09-25）

## 输入与基线

- 页面：`frontend/src/pages/MyOrders.tsx` → `HoldingValuationTable`。输入为当前订单 ID、链上 FeedProtocol/VolumeBasedFeed 请求和订单的标的计价币种。
- 修改前源码：`frontend/src/hooks/useFeedAndPoints.ts` SHA-256 `FBBAB4E8884C96FBEF075D0DE4B1AA0597BE0EAF45211B3A4027CB61FA6A7DC0`；`frontend/src/pages/MyOrders.tsx` SHA-256 `2520021712C79C6A085E7B0EBE82A12F15829FB8FDD1C80556BFC40B17C7CC88`。原文件均保存在本目录。
- 基线命令：`rg -n '估价记录|估价价格' .tmp-deploy/feed-records-20260925/MyOrders.tsx`；exit 0；输出包含 `3764: ...估价记录（最新一条）`、`3777: ...估价价格`、`3799: ...暂无估价记录`。
- 基线链上只读命令：`npx ts-node -e 'import {ethers} from "ethers"; import {getProvider,FeedProtocolAddress,VolumeBasedFeedAddress} from "./scripts/keeper/utils"; (async()=>{const p=getProvider(); const normal=new ethers.Contract(FeedProtocolAddress,["function getOrderFeedRequests(uint256) view returns(uint256[])","function getFeedRequest(uint256) view returns(tuple(uint256 requestId,uint256 orderId,uint8 feedType,uint8 tier,uint256 deadline,uint256 createdAt,uint256 totalFeeders,uint256 submittedCount,uint256 finalPrice,bool finalized,address requester))"],p); const volume=new ethers.Contract(VolumeBasedFeedAddress,["function getOrderVolumeRequests(uint256) view returns(uint256[])"],p); for(const id of [199,186]){const [a,b]=await Promise.all([normal.getOrderFeedRequests(id),volume.getOrderVolumeRequests(id)]); console.log("ORDER",id,"NORMAL",a.map(String),"VOLUME",b.map(String)); if(a.length){const r=await normal.getFeedRequest(a[a.length-1]); console.log("LAST",String(r.requestId),"SPREAD_KEYS",Object.keys({...r}),"SPREAD_REQUEST_ID",String(({...r} as any).requestId));}}})();'`
- 输出（exit 0）：`ORDER 199 NORMAL [ '1802' ] VOLUME []`、`LAST 1802 ... SPREAD_REQUEST_ID undefined`、`ORDER 186 NORMAL [ '1797' ] VOLUME []`、`LAST 1797 ... SPREAD_REQUEST_ID undefined`。ethers Result 的命名属性不参与对象展开，旧 hook 返回值失去 requestId，最终被 `requestId > 0` 过滤。

## 修改后行为与验证

- `decodeFeedRequest` 显式复制链上 tuple 字段，保持 requestId/orderId、类型、时间、最终价格和完成状态；页面将旧“估价”文案改为“喂价”，价格沿用订单的标的计价币种（如 CNY），不使用结算币种或美元符号。
- 链上只读复核命令：`node --experimental-strip-types --input-type=module -e 'import {ethers} from "ethers"; import dotenv from "dotenv"; import {decodeFeedRequest} from "./frontend/src/utils/feedRequest.ts"; import fs from "node:fs"; dotenv.config(); const book=JSON.parse(fs.readFileSync("deployed-addresses.bscTestnet.uups.json","utf8")); const p=new ethers.JsonRpcProvider(process.env.BSC_TESTNET_RPC); const c=new ethers.Contract(book.FeedProtocol,["function getFeedRequest(uint256) view returns(tuple(uint256 requestId,uint256 orderId,uint8 feedType,uint8 tier,uint256 deadline,uint256 createdAt,uint256 totalFeeders,uint256 submittedCount,uint256 finalPrice,bool finalized,address requester))"],p); const r=decodeFeedRequest(await c.getFeedRequest(1802)); console.log("REQUEST",String(r.requestId),"ORDER",String(r.orderId),"FINALIZED",r.finalized,"PRICE",ethers.formatUnits(r.finalPrice,18));'`
- 输出（exit 0）：`REQUEST 1802 ORDER 199 FINALIZED true PRICE 7.0`。
- 币种核对命令：`npx ts-node -e 'import {getOptionsCore} from "./scripts/keeper/utils"; (async()=>{const order=await getOptionsCore().getOrder(199); console.log("ORDER",String(order.orderId),"MARKET",order.market,"LAST_FEED_PRICE",String(order.lastFeedPrice),"STATUS",String(order.status));})();'`；输出（exit 0）：`ORDER 199 MARKET 上交所 LAST_FEED_PRICE 7000000000000000000 STATUS 5`。订单市场对应标的价格 `7 CNY`，表格不再显示 `$7`。
- `node --experimental-strip-types --test frontend/src/utils/feedRequest.test.ts frontend/src/utils/underlyingPrice.test.ts`：exit 0；`tests 3`、`pass 3`、`fail 0`。
- `npm --prefix frontend run build`：exit 0；`281 modules transformed`，产物 `index-Da01iN-s.js`。仅有旧浏览器兼容数据和 chunk 大小提示。
- `git apply --numstat .tmp-deploy/feed-records-20260925/change.patch`：exit 0；四条路径的增删行数分别为 `5/1`、`8/5`、`31/0`、`19/0`。
- `git diff --check -- frontend/src/hooks/useFeedAndPoints.ts frontend/src/pages/MyOrders.tsx`：exit 0；只有 Windows CRLF 提示。

## 发布与回滚

- 发布命令：`tar -czf .tmp-deploy/frontend-feed-records-20260925.tgz -C frontend/dist .`；`node .tmp-deploy/upload-frontend-from-server-doc.js .tmp-deploy/frontend-feed-records-20260925.tgz`；两者 exit 0，上传包 360484 字节，线上备份 `/opt/nst/app/frontend.backup-20260925-141922`，`nginx -t` 成功。
- 线上只读检查：`Invoke-WebRequest http://165.154.40.91/nst/` 及 HTML 引用脚本；输出（exit 0）：`HTML 200`、`ASSET /nst/assets/index-Da01iN-s.js 200`、`MATCH True`、`LABEL True`、`PRICE_HEADER True`、`EMPTY_LABEL True`。线上与本地脚本 SHA-256 均为 `032C096F20C05DEB7771845E49DC35D393D35FB9C08F1B21D47FA6E8CC586BDE`。
- 回滚检查命令：`& ./.tmp-deploy/feed-records-20260925/rollback.ps1 -VerifyOnly`；exit 0；四条 `VERIFIED` 和 `REMOTE_ROLLBACK_READY`。
- 执行回滚命令：`& ./.tmp-deploy/feed-records-20260925/rollback.ps1`。校验当前文件/备份哈希后，恢复线上备份、原 hook/页面，并删除本次新增的两个工具文件，再构建原页面；本次未执行。
- 尚未在连接钱包的浏览器中对具体订单做视觉验收；链上请求解码、页面构建、发布资源和回滚准备已分别验证。
