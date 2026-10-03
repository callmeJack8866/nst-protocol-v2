import { ethers } from 'ethers';
import { reconcileMarginCallsForOrder } from './marginKeeper';
import {
    FeedProtocolAddress,
    VolumeBasedFeedAddress,
    getMarginCallManager,
    getMarginRiskReader,
    getOptionsCore,
    getOptionsSettlement,
    getProvider,
    log,
} from './utils';

const POLL_INTERVAL_MS = 12_000;
const FULL_SCAN_INTERVAL_MS = 5 * 60_000;
const MAX_BLOCK_RANGE = 50;

async function main() {
    const provider = getProvider();
    const network = await provider.getNetwork();
    if (network.chainId !== 97n) throw new Error(`Unexpected chain ${network.chainId}`);
    const contracts = {
        optionsCore: getOptionsCore(),
        optionsSettlement: getOptionsSettlement(),
        marginCallManager: getMarginCallManager(),
        marginRiskReader: getMarginRiskReader(),
    };
    const feed = new ethers.Contract(FeedProtocolAddress, [
        'event FeedFinalized(uint256 indexed requestId, uint256 finalPrice, uint256 timestamp)',
        'function getFeedRequest(uint256 requestId) view returns (tuple(uint256 requestId, uint256 orderId, uint8 feedType, uint8 tier, uint256 deadline, uint256 createdAt, uint256 totalFeeders, uint256 submittedCount, uint256 finalPrice, bool finalized, address requester))',
    ], provider);
    const volumeFeed = new ethers.Contract(VolumeBasedFeedAddress, [
        'event PriceApproved(uint256 indexed requestId, address indexed feeder, uint256 finalPrice, uint256 timestamp)',
        'event PriceModified(uint256 indexed requestId, address indexed feeder, uint256 originalPrice, uint256 modifiedPrice, string reason, uint256 timestamp)',
        'function getRequest(uint256 requestId) view returns (tuple(uint256 requestId, uint256 orderId, address seller, uint256 suggestedPrice, string priceEvidence, uint256 submittedAt, uint256 deadline, bool isVerified, address verifiedBy, uint256 finalPrice, uint8 status, uint8 rejectReason, string rejectDescription, uint8 feedType, bool isInitialFeed))',
    ], provider);
    let cursor = Math.max(0, await provider.getBlockNumber() - 12);
    let polling = false;
    let scanning = false;
    const activeOrders = new Set<number>();

    const reconcileOne = async (orderId: number) => {
        if (activeOrders.has(orderId)) return;
        activeOrders.add(orderId);
        try {
            await reconcileMarginCallsForOrder(contracts, orderId);
        } finally {
            activeOrders.delete(orderId);
        }
    };

    const poll = async () => {
        if (polling) return;
        polling = true;
        try {
            const latest = await provider.getBlockNumber();
            while (cursor < latest) {
                const end = Math.min(cursor + MAX_BLOCK_RANGE, latest);
                const logs = await feed.queryFilter(feed.filters.FeedFinalized(), cursor + 1, end);
                for (const entry of logs) {
                    const logEntry = entry as ethers.EventLog;
                    const request = await feed.getFeedRequest(logEntry.args[0]);
                    if (Number(request.feedType) !== 1 || !request.finalized) continue;
                    const orderId = Number(request.orderId);
                    log('MARGIN_SERVICE', `Finalized dynamic feed for Order #${orderId}`);
                    await reconcileOne(orderId);
                }
                const volumeLogs = [
                    ...(await volumeFeed.queryFilter(volumeFeed.filters.PriceApproved(), cursor + 1, end)),
                    ...(await volumeFeed.queryFilter(volumeFeed.filters.PriceModified(), cursor + 1, end)),
                ];
                for (const entry of volumeLogs) {
                    const logEntry = entry as ethers.EventLog;
                    const request = await volumeFeed.getRequest(logEntry.args[0]);
                    if (Number(request.feedType) !== 1 || Number(request.status) !== 5) continue;
                    const orderId = Number(request.orderId);
                    log('MARGIN_SERVICE', `Finalized volume-based dynamic feed for Order #${orderId}`);
                    await reconcileOne(orderId);
                }
                cursor = end;
            }
        } catch (error) {
            log('MARGIN_SERVICE', 'Event poll deferred', { error: (error as Error).message });
        } finally {
            polling = false;
        }
    };

    const fullScan = async () => {
        if (scanning) return;
        scanning = true;
        try {
            const nextOrderId = Number(await contracts.optionsCore.nextOrderId());
            for (let orderId = 1; orderId < nextOrderId; orderId++) {
                try {
                    await reconcileOne(orderId);
                } catch (error) {
                    log('MARGIN_SERVICE', `Order #${orderId} scan deferred`, { error: (error as Error).message });
                }
            }
            log('MARGIN_SERVICE', 'Fallback scan complete', { checked: nextOrderId - 1 });
        } catch (error) {
            log('MARGIN_SERVICE', 'Fallback scan deferred', { error: (error as Error).message });
        } finally {
            scanning = false;
        }
    };

    log('MARGIN_SERVICE', `Starting chain ${network.chainId}, FeedProtocol ${FeedProtocolAddress}`);
    await poll();
    void fullScan();
    setInterval(() => void poll(), POLL_INTERVAL_MS);
    setInterval(() => void fullScan(), FULL_SCAN_INTERVAL_MS);
}

main().catch((error) => {
    console.error('[MARGIN_SERVICE] Fatal:', error);
    process.exitCode = 1;
});
