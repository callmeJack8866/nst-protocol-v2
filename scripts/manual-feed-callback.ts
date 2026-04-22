/**
 * 手动补发 NST 喂价回调
 * 用于 FeedEngine 共识完成但链上回写失败时的修复
 * 
 * 用法: npx hardhat run scripts/manual-feed-callback.ts --network bscTestnet
 */
import { ethers } from "hardhat";

// ===== 配置区域 =====
const NST_ORDER_ID = 20;                          // 需要补回调的 NST 订单 ID
const FEED_PRICE = "65000";                        // 喂价结果（USDT，人工填入共识价格）
const FEED_PROTOCOL = "0x3ADc2a24943d3B9ADd5570A7ad2035Ef547c6E45";
const SUBMITTER_PRIVATE_KEY = "fbb24f682d7fd3fdd46337d72d8b1b2b8170848f5558885b8c5e076e637ca8ec";
// ===== END =====

const FEED_PROTOCOL_ABI = [
    "function submitFeed(uint256 requestId, uint256 price) external",
    "function getRequestByOrderId(uint256 orderId) view returns (uint256 requestId, uint8 status, uint256 price)",
    "function feedRequests(uint256) view returns (uint256 orderId, uint8 feedType, uint256 requestedAt, uint8 status, uint256 finalPrice, uint256 processedAt)",
];

const OPTIONS_CORE_ABI = [
    "function getOrder(uint256 orderId) view returns (tuple(uint256 orderId, address buyer, address seller, string underlyingName, string underlyingCode, string market, string country, string refPrice, uint8 direction, uint256 notionalUSDT, uint256 strikePrice, uint256 expiryTimestamp, uint256 premiumRate, uint256 premiumAmount, uint256 initialMargin, uint256 currentMargin, uint256 minMarginRate, uint256 maxPremiumRate, uint8 liquidationRule, uint8 consecutiveDays, uint8 dailyLimitPercent, uint8 exerciseDelay, uint8 sellerType, address designatedSeller, uint256 arbitrationWindow, uint256 marginCallDeadline, bool dividendAdjustment, uint8 feedRule, uint8 status, uint256 createdAt, uint256 matchedAt, uint256 settledAt, uint256 finalFeedRequestedAt, uint256 lastFeedPrice, uint256 dividendAmount))",
    "function nextRequestId() view returns (uint256)",
];

const STATUS_NAMES: Record<number, string> = {
    0: "RFQ_CREATED", 1: "QUOTING", 2: "MATCHED",
    3: "WAITING_INITIAL_FEED", 4: "LIVE", 5: "WAITING_FINAL_FEED",
    6: "PENDING_SETTLEMENT", 7: "SETTLED", 8: "CANCELLED", 9: "LIQUIDATED", 10: "ARBITRATION"
};

async function main() {
    const provider = ethers.provider;
    const submitter = new ethers.Wallet(SUBMITTER_PRIVATE_KEY, provider);
    
    console.log(`\n===== 手动补发喂价回调 =====`);
    console.log(`提交者: ${submitter.address}`);
    console.log(`NST 订单 ID: ${NST_ORDER_ID}`);
    console.log(`喂价: $${FEED_PRICE}`);

    // 1. 查链上订单状态
    const optionsCore = new ethers.Contract(
        "0x98505CE913E9Dc70142Ca6C9ca0c9a1af3EfA19a",
        OPTIONS_CORE_ABI,
        provider
    );
    const order = await optionsCore.getOrder(NST_ORDER_ID);
    const status = Number(order.status);
    console.log(`\n链上状态: ${status} (${STATUS_NAMES[status] ?? "UNKNOWN"})`);
    console.log(`buyer: ${order.buyer}`);
    console.log(`seller: ${order.seller}`);

    if (status === 4) {
        console.log("\n✅ 订单已经是 LIVE 状态，无需回调！");
        return;
    }
    if (status !== 3 && status !== 2) {
        console.log(`\n⚠️  订单状态是 ${STATUS_NAMES[status]}，不适合发起初始喂价回调`);
        return;
    }

    // 2. 查 FeedProtocol 找到对应的 requestId
    const feedProtocol = new ethers.Contract(FEED_PROTOCOL, FEED_PROTOCOL_ABI, submitter);
    const nextReqId = await optionsCore.nextRequestId().catch(() => null);
    
    console.log(`\n搜索 FeedProtocol requestId (对应 orderId=${NST_ORDER_ID})...`);
    
    // 扫描最近的 requestId 查找匹配的
    let targetRequestId: bigint | null = null;
    const maxSearch = nextReqId ? Number(nextReqId) : 50;
    
    for (let i = maxSearch; i >= 1; i--) {
        try {
            const req = await feedProtocol.feedRequests(i);
            if (Number(req.orderId) === NST_ORDER_ID) {
                targetRequestId = BigInt(i);
                console.log(`找到 requestId=${i}, status=${req.status}, feedType=${req.feedType}`);
                if (Number(req.status) === 2) {
                    console.log("⚠️  该请求已完成，检查 OptionsCore 为何没有更新");
                }
                break;
            }
        } catch {
            break;
        }
    }

    if (!targetRequestId) {
        console.log("❌ 未找到匹配的 requestId，请检查 FeedProtocol 事件");
        return;
    }

    // 3. 发起 submitFeed
    const priceWei = ethers.parseUnits(FEED_PRICE, 18);
    console.log(`\n发送 FeedProtocol.submitFeed(requestId=${targetRequestId}, price=${FEED_PRICE})...`);
    
    const tx = await feedProtocol.submitFeed(targetRequestId, priceWei);
    console.log(`TX 已发送: ${tx.hash}`);
    
    const receipt = await tx.wait();
    console.log(`✅ 已确认，区块: ${receipt.blockNumber}`);

    // 4. 验证结果
    await new Promise(r => setTimeout(r, 2000));
    const updatedOrder = await optionsCore.getOrder(NST_ORDER_ID);
    const newStatus = Number(updatedOrder.status);
    console.log(`\n更新后链上状态: ${newStatus} (${STATUS_NAMES[newStatus] ?? "UNKNOWN"})`);
    console.log(`strikePrice: ${ethers.formatEther(updatedOrder.strikePrice)} USDT`);
    console.log(`lastFeedPrice: ${ethers.formatEther(updatedOrder.lastFeedPrice)} USDT`);
    
    if (newStatus === 4) {
        console.log("\n🎉 订单已成功进入 LIVE 状态！");
    } else {
        console.log("\n⚠️ 状态未变化，可能 submitter 地址没有 FEED_PROTOCOL_ROLE 权限");
    }
}

main().catch(e => {
    console.error("❌ 执行失败:", e?.reason || e?.message || e);
    process.exit(1);
});
