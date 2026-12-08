// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "../interfaces/IOptionsCore.sol";
import "../libraries/NSTTypes.sol";

interface IFeedProtocolForMarginRiskReader {
    // Decode the wire-level uint8 values without binding this independent
    // reader to the FeedProtocol implementation's enum range.
    struct ReaderFeedRequest {
        uint256 requestId;
        uint256 orderId;
        uint8 feedType;
        uint8 tier;
        uint256 deadline;
        uint256 createdAt;
        uint256 totalFeeders;
        uint256 submittedCount;
        uint256 finalPrice;
        bool finalized;
        address requester;
    }

    function getOrderFeedRequests(uint256 orderId) external view returns (uint256[] memory);
    function getFeedRequest(uint256 requestId) external view returns (ReaderFeedRequest memory);
    function feedRequestFailureReason(uint256 requestId) external view returns (string memory);
    function getFeedFee(uint8 tier) external view returns (uint256);
}

interface IVolumeBasedFeedForMarginRiskReader {
    struct VolumeBasedFeedRequest {
        uint256 requestId;
        uint256 orderId;
        address seller;
        uint256 suggestedPrice;
        string priceEvidence;
        uint256 submittedAt;
        uint256 deadline;
        bool isVerified;
        address verifiedBy;
        uint256 finalPrice;
        uint8 status;
        uint8 rejectReason;
        string rejectDescription;
        FeedType feedType;
        bool isInitialFeed;
    }

    function getOrderVolumeRequests(uint256 orderId) external view returns (uint256[] memory);
    function getRequest(uint256 requestId) external view returns (VolumeBasedFeedRequest memory);
}

contract MarginRiskReader {
    struct MarginRiskSnapshot {
        bool buyerSide;
        uint8 riskStatus;
        uint256 currentMargin;
        uint256 initialMargin;
        uint256 addedMargin;
        uint256 currentMarginRateBp;
        uint256 marginCallRateBp;
        uint256 liquidationRateBp;
        uint256 marginCallDeadline;
        uint256 requiredToMarginCallLine;
        uint256 withdrawableMargin;
        bool canDynamicFeed;
        bool canWithdrawMargin;
        bool canAddMargin;
        bool needDynamicFeedConfirm;
        string buttonStatus;
        uint256 lastFeedTime;
        string lastFeedStatus;
        bool isTradingSession;
        uint256 premiumFeeAmount;
        uint256 releasedPremiumAmount;
        uint256 overnightRateBp;
        uint256 latestFeedFeeAmount;
        string feeDetailsStatus;
    }

    IOptionsCore public immutable optionsCore;
    IFeedProtocolForMarginRiskReader public immutable feedProtocol;
    IVolumeBasedFeedForMarginRiskReader public immutable volumeBasedFeed;

    error InvalidOrder();

    constructor(address _optionsCore, address _feedProtocol, address _volumeBasedFeed) {
        optionsCore = IOptionsCore(_optionsCore);
        feedProtocol = IFeedProtocolForMarginRiskReader(_feedProtocol);
        volumeBasedFeed = IVolumeBasedFeedForMarginRiskReader(_volumeBasedFeed);
    }

    function getMarginRiskSnapshot(uint256 orderId, bool buyerSide) external view returns (MarginRiskSnapshot memory) {
        Order memory order = optionsCore.getOrder(orderId);
        if (order.orderId <= 0) revert InvalidOrder();
        return _build(order, buyerSide);
    }

    function _build(Order memory order, bool buyerSide) internal view returns (MarginRiskSnapshot memory snapshot) {
        uint256 currentMargin = buyerSide ? order.buyerCurrentMargin : order.currentMargin;
        uint256 initialMargin = buyerSide ? order.buyerInitialMargin : order.initialMargin;
        uint256 marginCallRate = buyerSide ? order.buyerMaintenanceMarginRate : (order.sellerMaintenanceMarginRate > 0 ? order.sellerMaintenanceMarginRate : order.minMarginRate);
        uint256 liquidationRate = buyerSide ? order.buyerLiquidationMarginRate : order.sellerLiquidationMarginRate;
        bool deadlineApplies = buyerSide
            ? order.marginCallSide == 2
            : (order.marginCallSide == 1 || (order.marginCallSide == 0 && order.marginCallDeadline > 0));
        uint256 deadline = deadlineApplies ? order.marginCallDeadline : 0;
        uint256 riskMargin = _riskAdjustedMargin(order, buyerSide, currentMargin);
        uint256 currentRate = order.notionalUSDT > 0 ? (riskMargin * 10000) / order.notionalUSDT : 0;
        uint256 restoreTarget = marginCallRate > 0 ? (order.notionalUSDT * marginCallRate) / 10000 : 0;
        uint256 withdrawFloor = buyerSide ? _buyerWithdrawFloor(order) : _sellerWithdrawFloor(order);
        uint8 riskStatus = _riskStatus(order.status, currentRate, marginCallRate, liquidationRate, deadline, restoreTarget, riskMargin);

        uint256 requiredToLine = riskStatus == 1 && restoreTarget > riskMargin ? restoreTarget - riskMargin : 0;
        uint256 withdrawable = riskStatus == 0 && riskMargin > withdrawFloor && currentMargin > withdrawFloor ? currentMargin - withdrawFloor : 0;
        (uint256 lastFeedTime, string memory lastFeedStatus, bool isTradingSession) = _latestFeedState(order.orderId);
        uint256 latestFeedFeeAmount = _latestFeedFeeAmount(order.orderId);

        snapshot = MarginRiskSnapshot({
            buyerSide: buyerSide,
            riskStatus: riskStatus,
            currentMargin: currentMargin,
            initialMargin: initialMargin,
            addedMargin: currentMargin > initialMargin ? currentMargin - initialMargin : 0,
            currentMarginRateBp: currentRate,
            marginCallRateBp: marginCallRate,
            liquidationRateBp: liquidationRate,
            marginCallDeadline: deadline,
            requiredToMarginCallLine: requiredToLine,
            withdrawableMargin: withdrawable,
            canDynamicFeed: order.status == OrderStatus.LIVE,
            canWithdrawMargin: order.status == OrderStatus.LIVE && riskStatus == 0 && withdrawable > 0,
            canAddMargin: order.status == OrderStatus.LIVE && (riskStatus == 0 || riskStatus == 1 || riskStatus == 2),
            needDynamicFeedConfirm: riskStatus == 2,
            buttonStatus: _buttonStatus(
                order.status == OrderStatus.LIVE,
                order.status == OrderStatus.LIVE && riskStatus == 0 && withdrawable > 0,
                order.status == OrderStatus.LIVE && (riskStatus == 0 || riskStatus == 1 || riskStatus == 2),
                riskStatus == 2
            ),
            lastFeedTime: lastFeedTime,
            lastFeedStatus: lastFeedStatus,
            isTradingSession: isTradingSession,
            premiumFeeAmount: order.premiumEscrowAmount > 0 ? order.premiumEscrowAmount : order.premiumAmount,
            releasedPremiumAmount: order.premiumReleasedAmount,
            overnightRateBp: order.overnightRateBp,
            latestFeedFeeAmount: latestFeedFeeAmount,
            feeDetailsStatus: "reader_summary"
        });
    }

    function _latestFeedState(uint256 orderId) internal view returns (uint256 lastFeedTime, string memory lastFeedStatus, bool isTradingSession) {
        (uint256 normalTime, string memory normalStatus, bool normalTradingSession) = _latestNormalFeedState(orderId);
        (uint256 vbfTime, string memory vbfStatus, bool vbfTradingSession) = _latestVolumeBasedFeedState(orderId);

        if (vbfTime > normalTime) return (vbfTime, vbfStatus, vbfTradingSession);
        if (normalTime > 0) return (normalTime, normalStatus, normalTradingSession);
        if (vbfTime > 0) return (vbfTime, vbfStatus, vbfTradingSession);
        return (0, "no_feed_request", false);
    }

    function _latestNormalFeedState(uint256 orderId) internal view returns (uint256 lastFeedTime, string memory lastFeedStatus, bool isTradingSession) {
        if (address(feedProtocol) == address(0)) return (0, "missing_feed_protocol", false);

        uint256[] memory requestIds = feedProtocol.getOrderFeedRequests(orderId);
        if (requestIds.length == 0) return (0, "no_feed_request", false);

        IFeedProtocolForMarginRiskReader.ReaderFeedRequest memory request = feedProtocol.getFeedRequest(requestIds[requestIds.length - 1]);
        string memory failureReason = feedProtocol.feedRequestFailureReason(request.requestId);
        lastFeedTime = request.createdAt;

        if (bytes(failureReason).length > 0) {
            return (lastFeedTime, failureReason, !_isEqual(failureReason, "non_trading_session"));
        }
        if (request.finalized) return (lastFeedTime, "finalized", true);
        if (block.timestamp > request.deadline) return (lastFeedTime, "expired", true);
        return (lastFeedTime, "pending", true);
    }

    function _latestVolumeBasedFeedState(uint256 orderId) internal view returns (uint256 lastFeedTime, string memory lastFeedStatus, bool isTradingSession) {
        if (address(volumeBasedFeed) == address(0)) return (0, "missing_volume_based_feed", false);

        uint256[] memory requestIds = volumeBasedFeed.getOrderVolumeRequests(orderId);
        if (requestIds.length == 0) return (0, "no_vbf_request", false);

        IVolumeBasedFeedForMarginRiskReader.VolumeBasedFeedRequest memory request = volumeBasedFeed.getRequest(requestIds[requestIds.length - 1]);
        lastFeedTime = request.submittedAt;
        if (request.status == 0) return (lastFeedTime, "vbf_pending", true);
        if (request.status == 1) return (lastFeedTime, "vbf_approved", true);
        if (request.status == 2) return (lastFeedTime, "vbf_rejected", request.rejectReason != 2);
        if (request.status == 3) return (lastFeedTime, "vbf_modified", true);
        if (request.status == 4) return (lastFeedTime, "vbf_expired", true);
        if (request.status == 5) return (lastFeedTime, "vbf_finalized", true);
        return (lastFeedTime, "vbf_unknown", true);
    }

    function _latestFeedFeeAmount(uint256 orderId) internal view returns (uint256) {
        if (address(feedProtocol) == address(0)) return 0;

        uint256[] memory requestIds = feedProtocol.getOrderFeedRequests(orderId);
        if (requestIds.length == 0) return 0;

        IFeedProtocolForMarginRiskReader.ReaderFeedRequest memory request = feedProtocol.getFeedRequest(requestIds[requestIds.length - 1]);
        return feedProtocol.getFeedFee(request.tier);
    }

    function _isEqual(string memory left, string memory right) internal pure returns (bool) {
        return keccak256(bytes(left)) == keccak256(bytes(right));
    }

    function _buttonStatus(
        bool canDynamicFeed,
        bool canWithdrawMargin,
        bool canAddMargin,
        bool needDynamicFeedConfirm
    ) internal pure returns (string memory) {
        return string.concat(
            "dynamic_feed=",
            canDynamicFeed ? "enabled" : "disabled",
            ";withdraw=",
            canWithdrawMargin ? "enabled" : "disabled",
            ";add=",
            canAddMargin ? "enabled" : "disabled",
            ";confirm=",
            needDynamicFeedConfirm ? "required" : "not_required"
        );
    }

    function _riskStatus(
        OrderStatus status,
        uint256 currentRate,
        uint256 marginCallRate,
        uint256 liquidationRate,
        uint256 deadline,
        uint256 restoreTarget,
        uint256 currentMargin
    ) internal view returns (uint8) {
        if (
            status == OrderStatus.WAITING_INITIAL_FEED ||
            status == OrderStatus.WAITING_FINAL_FEED ||
            status == OrderStatus.PENDING_SETTLEMENT ||
            status == OrderStatus.ARBITRATION ||
            status == OrderStatus.SETTLED ||
            status == OrderStatus.LIQUIDATED ||
            status == OrderStatus.CANCELLED
        ) {
            return 5;
        }
        if (liquidationRate > 0 && currentRate <= liquidationRate) return 4;
        if (deadline > 0 && block.timestamp > deadline) return 3;
        if (deadline > 0 && restoreTarget > 0 && currentMargin >= restoreTarget) return 2;
        if (marginCallRate > 0 && currentRate < marginCallRate) return 1;
        return 0;
    }

    function _sellerWithdrawFloor(Order memory order) internal pure returns (uint256) {
        return order.sellerWithdrawableMarginRate > 0 ? (order.notionalUSDT * order.sellerWithdrawableMarginRate) / 10000 : order.initialMargin;
    }

    function _buyerWithdrawFloor(Order memory order) internal pure returns (uint256) {
        return order.buyerWithdrawableMarginRate > 0 ? (order.notionalUSDT * order.buyerWithdrawableMarginRate) / 10000 : order.buyerInitialMargin;
    }

    function _riskAdjustedMargin(Order memory order, bool buyerSide, uint256 currentMargin) internal pure returns (uint256) {
        if (order.strikePrice == 0 || order.lastFeedPrice == 0 || order.notionalUSDT == 0) {
            return currentMargin;
        }
        (uint256 buyerProfit, uint256 sellerProfit) = _calculatePnL(order, order.lastFeedPrice);
        if (buyerSide) {
            if (sellerProfit >= currentMargin) return 0;
            return currentMargin + buyerProfit - sellerProfit;
        }
        if (buyerProfit >= currentMargin) return 0;
        return currentMargin + sellerProfit - buyerProfit;
    }

    function _calculatePnL(Order memory order, uint256 finalPrice) internal pure returns (uint256 buyerProfit, uint256 sellerProfit) {
        uint256 strikePrice = order.strikePrice;
        if (order.dividendAdjustment && order.dividendAmount > 0) {
            strikePrice = order.dividendAmount < strikePrice ? strikePrice - order.dividendAmount : 0;
        }
        if (strikePrice == 0) return (0, 0);

        if (order.direction == Direction.Call) {
            if (finalPrice > strikePrice) {
                buyerProfit = (finalPrice - strikePrice) * order.notionalUSDT / strikePrice;
            } else if (strikePrice > finalPrice) {
                sellerProfit = (strikePrice - finalPrice) * order.notionalUSDT / strikePrice;
            }
        } else {
            if (strikePrice > finalPrice) {
                buyerProfit = (strikePrice - finalPrice) * order.notionalUSDT / strikePrice;
            } else if (finalPrice > strikePrice) {
                sellerProfit = (finalPrice - strikePrice) * order.notionalUSDT / strikePrice;
            }
        }
    }
}
