/**
 * Feed Failure Keeper
 *
 * Marks paid feed requests as failed when the off-chain market-session guard
 * determines that the underlying market is closed. The contract records the
 * failure reason and rolls the order back to its pre-feed status.
 */

import { Contract } from 'ethers';
import { getOptionsCore, getSigner, log, FeedProtocolAddress, VolumeBasedFeedAddress, safeExecute } from './utils';
import { getTradingSessionStatus } from './tradingSession';

const FEED_PROTOCOL_ABI = [
    'function nextRequestId() view returns (uint256)',
    'function getFeedRequest(uint256 requestId) view returns (tuple(uint256 requestId, uint256 orderId, uint8 feedType, uint8 tier, uint256 deadline, uint256 createdAt, uint256 totalFeeders, uint256 submittedCount, uint256 finalPrice, bool finalized, address requester))',
    'function feedRequestFailureReason(uint256 requestId) view returns (string)',
    'function markFeedRequestFailed(uint256 requestId, string reason) external',
];

const VOLUME_BASED_FEED_ABI = [
    'function nextRequestId() view returns (uint256)',
    'function getRequest(uint256 requestId) view returns (tuple(uint256 requestId, uint256 orderId, address seller, uint256 suggestedPrice, string priceEvidence, uint256 submittedAt, uint256 deadline, bool isVerified, address verifiedBy, uint256 finalPrice, uint8 status, uint8 rejectReason, string rejectDescription, uint8 feedType, bool isInitialFeed))',
    'function markRequestFailed(uint256 requestId, uint8 reason, string description) external',
];

const ORDER_ABI = [
    'function getOrder(uint256 orderId) view returns (tuple(uint256 orderId, address buyer, address seller, string underlyingName, string underlyingCode, string market, string country, string refPrice, address settlementToken, uint8 contractStructure, uint8 direction, uint256 notionalUSDT, uint256 strikePrice, uint256 expiryTimestamp, uint256 premiumRate, uint256 premiumAmount, uint256 buyerPremiumReserve, uint256 initialMargin, uint256 currentMargin, uint256 buyerInitialMargin, uint256 buyerCurrentMargin, uint256 buyerMarginRate, uint256 buyerMaintenanceMarginRate, uint256 buyerLiquidationMarginRate, uint256 minMarginRate, uint256 maxPremiumRate, uint256 premiumEscrowAmount, uint256 premiumReleasedAmount, uint256 overnightRateBp, uint256 profitShareRate, uint256 buyerAdditionalMarginRate, uint256 buyerMarginCallDeadline, uint256 buyerWithdrawableMarginRate, uint256 buyerMaxOvernightRateBp, uint256 sellerAdditionalMarginRate, uint256 sellerMarginCallDeadline, uint256 sellerMaintenanceMarginRate, uint256 sellerLiquidationMarginRate, uint256 sellerWithdrawableMarginRate, uint8 liquidationRule, uint8 consecutiveDays, uint8 dailyLimitPercent, uint8 exerciseDelay, uint8 sellerType, address designatedSeller, uint256 arbitrationWindow, uint256 marginCallDeadline, bool dividendAdjustment, uint8 feedRule, uint8 status, uint256 createdAt, uint256 matchedAt, uint256 settledAt, uint256 finalFeedRequestedAt, uint256 lastFeedPrice, uint256 dividendAmount))',
];

const FEED_TYPE = {
    Initial: 0,
    Dynamic: 1,
    Final: 2,
    Arbitration: 3,
};

const DEFAULT_SCAN_LIMIT = Number(process.env.FEED_FAILURE_SCAN_LIMIT || 200);
const VBF_STATUS = {
    Pending: 0,
};
const VBF_REJECT_REASON = {
    MarketClosed: 2,
};

function shouldCheckTradingSession(feedType: number): boolean {
    return (
        feedType === FEED_TYPE.Dynamic ||
        feedType === FEED_TYPE.Final ||
        feedType === FEED_TYPE.Arbitration
    );
}

export async function runFeedFailureKeeper(): Promise<void> {
    const moduleName = 'FEED_FAILURE_KEEPER';
    log(moduleName, 'Starting feed failure scan...');

    const signer = getSigner();
    const feedProtocol = new Contract(FeedProtocolAddress, FEED_PROTOCOL_ABI, signer);
    const volumeBasedFeed = new Contract(VolumeBasedFeedAddress, VOLUME_BASED_FEED_ABI, signer);
    const optionsCore = new Contract(await getOptionsCore().getAddress(), ORDER_ABI, signer);

    let failedCount = 0;

    const nextRequestId = Number(await feedProtocol.nextRequestId());
    const fromRequestId = Math.max(1, nextRequestId - DEFAULT_SCAN_LIMIT);

    for (let requestId = fromRequestId; requestId < nextRequestId; requestId++) {
        try {
            const request = await feedProtocol.getFeedRequest(requestId);
            const finalized = Boolean(request.finalized);
            const orderId = Number(request.orderId);
            const feedType = Number(request.feedType);

            if (finalized || !orderId || !shouldCheckTradingSession(feedType)) continue;

            const existingReason = await feedProtocol.feedRequestFailureReason(requestId);
            if (existingReason) continue;

            const order = await optionsCore.getOrder(orderId);
            const session = getTradingSessionStatus({
                underlyingName: order.underlyingName,
                underlyingCode: order.underlyingCode,
                market: order.market,
                country: order.country,
            });

            if (session.isOpen) continue;

            log(moduleName, `Request #${requestId} order #${orderId} is outside trading session`, {
                feedType,
                market: order.market,
                country: order.country,
                session: session.sessionName,
            });

            const success = await safeExecute(
                moduleName,
                orderId,
                `markFeedRequestFailed(requestId=${requestId}, reason=non_trading_session)`,
                feedProtocol.markFeedRequestFailed(requestId, 'non_trading_session')
            );
            if (success) failedCount++;
        } catch (err: any) {
            log(moduleName, `Request #${requestId} scan error: ${err.message?.slice(0, 160)}`);
        }
    }

    const nextVolumeRequestId = Number(await volumeBasedFeed.nextRequestId());
    const fromVolumeRequestId = Math.max(1, nextVolumeRequestId - DEFAULT_SCAN_LIMIT);

    for (let requestId = fromVolumeRequestId; requestId < nextVolumeRequestId; requestId++) {
        try {
            const request = await volumeBasedFeed.getRequest(requestId);
            const status = Number(request.status);
            const orderId = Number(request.orderId);
            const feedType = Number(request.feedType);

            if (status !== VBF_STATUS.Pending || !orderId || !shouldCheckTradingSession(feedType)) continue;

            const order = await optionsCore.getOrder(orderId);
            const session = getTradingSessionStatus({
                underlyingName: order.underlyingName,
                underlyingCode: order.underlyingCode,
                market: order.market,
                country: order.country,
            });

            if (session.isOpen) continue;

            log(moduleName, `VBF request #${requestId} order #${orderId} is outside trading session`, {
                feedType,
                market: order.market,
                country: order.country,
                session: session.sessionName,
            });

            const success = await safeExecute(
                moduleName,
                orderId,
                `markRequestFailed(vbfRequestId=${requestId}, reason=non_trading_session)`,
                volumeBasedFeed.markRequestFailed(requestId, VBF_REJECT_REASON.MarketClosed, 'non_trading_session')
            );
            if (success) failedCount++;
        } catch (err: any) {
            log(moduleName, `VBF request #${requestId} scan error: ${err.message?.slice(0, 160)}`);
        }
    }

    log(moduleName, `Feed failure scan complete. Marked ${failedCount} request(s) failed.`);
}

if (require.main === module) {
    runFeedFailureKeeper()
        .then(() => process.exit(0))
        .catch((err) => {
            console.error(err);
            process.exit(1);
        });
}
