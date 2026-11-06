// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/security/ReentrancyGuardUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/security/PausableUpgradeable.sol";
import "../libraries/NSTTypes.sol";
import "../interfaces/IOptionsSettlement.sol";
import "../interfaces/ISeatManager.sol";
import "../vault/VaultManager.sol";
import "./Config.sol";

/**
 * @title IOptionsCoreForSettlement
 * @notice OptionsCore 鏆撮湶缁?Settlement 鍚堢害鐨勮鍐欐帴鍙?
 */
interface IOptionsCoreForSettlement {
    function getInitialWindowDeadlines(uint256 orderId) external view returns (uint256, uint256);
    function cancelInitialWindowTimeout(uint256 orderId) external;
    function getOrder(uint256 orderId) external view returns (Order memory);
    
    // 鍐欏叆鎺ュ彛锛堢敱 OptionsCore 鏂板锛屼粎 SETTLEMENT_ROLE 鍙皟鐢級
    function updateOrderStatus(uint256 orderId, OrderStatus newStatus) external;
    function updateOrderMargin(uint256 orderId, uint256 newMargin) external;
    function updateBuyerMargin(uint256 orderId, uint256 newMargin) external;
    function updateOrderPrice(uint256 orderId, uint256 newPrice) external;
    function updateOrderSettledAt(uint256 orderId, uint256 timestamp) external;
    function updateOrderMarginCallDeadline(uint256 orderId, uint256 deadline) external;
    function updateOrderDividend(uint256 orderId, uint256 amount) external;
    function updateOrderStrikePrice(uint256 orderId, uint256 price) external;
    function updateOrderFinalFeedRequestedAt(uint256 orderId, uint256 timestamp) external;
    function updateOrderPremiumAccounting(uint256 orderId, uint256 escrowAmount, uint256 releasedAmount) external;
}

interface ISettlementConfirmationForSettlement {
    function canSettle(uint256 orderId) external view returns (bool);
    function hasConfirmed(uint256 orderId, address party) external view returns (bool);
}

/**
 * @title OptionsSettlement
 * @notice 鏈熸潈缁撶畻鍚堢害 鈥?缁撶畻銆佷繚璇侀噾绠＄悊銆佷徊瑁併€佹竻绠?
 * @dev 浠?OptionsCore 鎷嗗垎鍑烘潵锛岄€氳繃璺ㄥ悎绾﹁皟鐢ㄨ鍐欒鍗曟暟鎹?
 */
contract OptionsSettlement is IOptionsSettlement, Initializable, AccessControlUpgradeable, ReentrancyGuardUpgradeable, PausableUpgradeable, UUPSUpgradeable {
    using SafeERC20 for IERC20;

    // ==================== Custom Errors ====================
    error AmountMustBePositive();
    error AdditionalMarginBelowMinimum();
    error ArbitrationWindowClosed();
    error CannotInitiateArbitration();
    error CannotWithdrawBelowInitialMargin();
    error DeadlineNotReached();
    error DividendAdjustmentNotEnabled();
    error DividendMustBePositive();
    error ExerciseDelayNotMet();
    error FinalFeedDeadlineNotReached();
    error InitialFeedDeadlineNotReached();
    error InvalidOrder();
    error MarginCallMustBeResolvedFirst();
    error MarginWasRestored();
    error NoArbitrators();
    error NoExpirySet();
    error NoFeedPrice();
    error NoLiquidationRuleSet();
    error NoMarginCallActive();
    error NotAuthorized();
    error NotBuyer();
    error NotPartyToOrder();
    error NotPendingSettlement();
    error NotSeller();
    error NotSellerDefaultActor();
    error OrderNotAwaitingFinalFeed();
    error OrderNotAwaitingInitialFeed();
    error OrderNotInArbitration();
    error OrderNotLive();
    error OrderNotMatchedYet();
    error StrikePriceNotSetInitialFeedRequired();
    error SettlementNotConfirmed();
    error SeatSettlementTopUpRequired();
    error SeatTopUpNotAllowed();

    // ==================== 浜嬩欢 ====================

    /// @notice 鍔ㄦ€佸杺浠峰悗淇濊瘉閲戜笉瓒筹紝闇€瑙﹀彂杩戒繚
    // ==================== 鐘舵€佸彉閲?====================
    IOptionsCoreForSettlement public optionsCore;
    Config public config;
    VaultManager public vaultManager;
    IERC20 public usdt;

    // ==================== 鏋勯€犲嚱鏁?====================
    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    function initialize(
        address _optionsCore,
        address _config,
        address _vaultManager,
        address _usdt,
        address _admin
    ) public initializer {
        __AccessControl_init();
        __ReentrancyGuard_init();
        __Pausable_init();
        __UUPSUpgradeable_init();

        optionsCore = IOptionsCoreForSettlement(_optionsCore);
        config = Config(_config);
        vaultManager = VaultManager(_vaultManager);
        usdt = IERC20(_usdt);
        _grantRole(DEFAULT_ADMIN_ROLE, _admin);
    }

    function _authorizeUpgrade(address) internal override onlyRole(DEFAULT_ADMIN_ROLE) {}

    function setSettlementConfirmation(address _settlementConfirmation) external onlyRole(DEFAULT_ADMIN_ROLE) {
        settlementConfirmation = ISettlementConfirmationForSettlement(_settlementConfirmation);
    }

    function setSeatManager(address _seatManager) external onlyRole(DEFAULT_ADMIN_ROLE) {
        seatManager = ISeatManager(_seatManager);
    }

    // ==================== 鍐呴儴杈呭姪 ====================

    /**
     * @notice 瑙ｆ瀽浠锋牸瀛楃涓蹭负 uint256
     */
    // ==================== 缁撶畻鍔熻兘 ====================

    /**
     * @notice 涔版柟鎻愬墠琛屾潈
     */
    function _holdingDays(Order memory order, uint256 endTime) internal pure returns (uint256) {
        if (order.matchedAt == 0 || endTime <= order.matchedAt) {
            return 1;
        }
        return ((endTime - order.matchedAt) + 1 days - 1) / 1 days;
    }

    function _normalSellerFees(Order memory order, uint256 buyerProfit) internal view returns (uint256 sellerFee) {
        if (order.contractStructure == ContractStructure.OptionStructure) {
            return 0;
        }

        uint256 daysHeld = _holdingDays(order, block.timestamp);
        uint256 overnightFee = (order.notionalUSDT * order.overnightRateBp * daysHeld) / 10000;
        sellerFee = overnightFee;

        if (order.contractStructure == ContractStructure.WinWinStructure && order.profitShareRate > 0) {
            uint256 shareableProfit = buyerProfit > overnightFee ? buyerProfit - overnightFee : 0;
            sellerFee += (shareableProfit * order.profitShareRate) / 10000;
        }
    }

    function _isSeatSeller(Order memory order) internal pure returns (bool) {
        return order.sellerType == SellerType.SeatSeller;
    }

    function _sellerPayoutWallet(Order memory order) internal view returns (address) {
        if (_isSeatSeller(order) && address(seatManager) != address(0)) {
            address receivingWallet = seatManager.receivingWalletOf(order.seller);
            if (receivingWallet != address(0)) {
                return receivingWallet;
            }
        }
        return order.seller;
    }

    function _transferToSeller(Order memory order, uint256 amount, string memory reason) internal {
        if (amount == 0) {
            return;
        }
        address receiver = _sellerPayoutWallet(order);
        if (receiver != order.seller) {
            vaultManager.transferMargin(order.seller, receiver, address(usdt), amount, reason);
            vaultManager.withdrawMargin(receiver, address(usdt), amount);
        } else {
            vaultManager.withdrawMargin(order.seller, address(usdt), amount);
        }
    }

    function _releaseSeatExposure(Order memory order) internal {
        if (_isSeatSeller(order) && address(seatManager) != address(0) && order.notionalUSDT > 0) {
            seatManager.updateExposure(order.seller, order.notionalUSDT, false);
        }
    }

    function _seatTopUpForPrice(Order memory order, uint256 finalPrice) internal pure returns (uint256 requiredAmount, uint256 paidAmount, uint256 remainingAmount) {
        if (!_isSeatSeller(order) || finalPrice == 0) {
            return (0, 0, 0);
        }
        (uint256 buyerProfit, ) = _calculatePnL(order, finalPrice);
        requiredAmount = buyerProfit;
        paidAmount = order.currentMargin;
        remainingAmount = requiredAmount > paidAmount ? requiredAmount - paidAmount : 0;
    }

    function _requireSeatTopUpSatisfied(Order memory order, uint256 finalPrice) internal pure {
        (, , uint256 remainingAmount) = _seatTopUpForPrice(order, finalPrice);
        if (remainingAmount > 0) revert SeatSettlementTopUpRequired();
    }

    function _releasePremiumToSeller(uint256 orderId, Order memory order) internal returns (uint256 premiumReleased) {
        premiumReleased = order.premiumEscrowAmount;
        if (premiumReleased > 0) {
            vaultManager.transferMargin(order.buyer, order.seller, address(usdt), premiumReleased, "pr");
            emit OrderFeeDetailRecorded(orderId, bytes32("p"), bytes32("pr"), premiumReleased, order.buyer, order.seller, bytes32("st"));
            optionsCore.updateOrderPremiumAccounting(
                orderId,
                0,
                order.premiumReleasedAmount + premiumReleased
            );
        }
    }

    function _releasePremiumProRata(uint256 orderId, Order memory order) internal returns (uint256 sellerEarned, uint256 buyerRefund) {
        uint256 escrow = order.premiumEscrowAmount;
        if (escrow == 0) {
            return (0, 0);
        }

        uint256 totalDuration = order.expiryTimestamp > order.matchedAt ? order.expiryTimestamp - order.matchedAt : 1;
        uint256 elapsed = block.timestamp > order.matchedAt ? block.timestamp - order.matchedAt : 0;
        if (elapsed > totalDuration) {
            elapsed = totalDuration;
        }

        sellerEarned = (escrow * elapsed) / totalDuration;
        buyerRefund = escrow - sellerEarned;
        if (sellerEarned > 0) {
            vaultManager.transferMargin(order.buyer, order.seller, address(usdt), sellerEarned, "prp");
            emit OrderFeeDetailRecorded(orderId, bytes32("p"), bytes32("prp"), sellerEarned, order.buyer, order.seller, bytes32("sd"));
            _transferToSeller(order, sellerEarned, "prp");
        }
        if (buyerRefund > 0) {
            emit OrderFeeDetailRecorded(orderId, bytes32("p"), bytes32("prr"), buyerRefund, order.buyer, order.buyer, bytes32("sd"));
            vaultManager.withdrawMargin(order.buyer, address(usdt), buyerRefund);
        }
        optionsCore.updateOrderPremiumAccounting(orderId, 0, order.premiumReleasedAmount + sellerEarned);
    }

    function _refundPremiumToBuyer(uint256 orderId, Order memory order) internal returns (uint256 refundAmount) {
        refundAmount = order.premiumEscrowAmount;
        if (refundAmount > 0) {
            vaultManager.withdrawMargin(order.buyer, address(usdt), refundAmount);
            optionsCore.updateOrderPremiumAccounting(orderId, 0, order.premiumReleasedAmount);
        }
    }

    function _emitMarginCloseRecords(
        uint256 orderId,
        Order memory order,
        string memory sellerChangeType,
        string memory buyerChangeType
    ) internal {
        if (order.currentMargin > 0) {
            emit MarginChanged(orderId, order.seller, order.currentMargin, 0, sellerChangeType, block.timestamp);
        }
        if (order.buyerCurrentMargin > 0) {
            emit MarginChanged(orderId, order.buyer, order.buyerCurrentMargin, 0, buyerChangeType, block.timestamp);
        }
    }

    function _payoutSettlement(uint256 orderId, Order memory order, uint256 buyerProfit, uint256 sellerProfit) internal returns (uint256 buyerPayout, uint256 sellerPayout) {
        uint256 sellerMargin = order.currentMargin;
        uint256 buyerMargin = order.buyerCurrentMargin;

        if (buyerProfit > 0) {
            uint256 fromSeller = buyerProfit > sellerMargin ? sellerMargin : buyerProfit;
            if (fromSeller > 0) {
                sellerMargin -= fromSeller;
                vaultManager.transferMargin(order.seller, order.buyer, address(usdt), fromSeller, "sp");
            }
            buyerPayout = fromSeller + buyerMargin;
            sellerPayout = sellerMargin;
        } else if (sellerProfit > 0) {
            uint256 fromBuyer = sellerProfit > buyerMargin ? buyerMargin : sellerProfit;
            if (fromBuyer > 0) {
                buyerMargin -= fromBuyer;
                vaultManager.transferMargin(order.buyer, order.seller, address(usdt), fromBuyer, "sp");
            }
            buyerPayout = buyerMargin;
            sellerPayout = sellerMargin + fromBuyer;
        } else {
            buyerPayout = buyerMargin;
            sellerPayout = sellerMargin;
        }

        uint256 sellerFee = _normalSellerFees(order, buyerProfit);
        if (sellerFee > buyerPayout) {
            sellerFee = buyerPayout;
        }
        if (sellerFee > 0) {
            buyerPayout -= sellerFee;
            sellerPayout += sellerFee;
            vaultManager.transferMargin(order.buyer, order.seller, address(usdt), sellerFee, "sfl");
            emit OrderFeeDetailRecorded(orderId, bytes32("sf"), bytes32("sfl"), sellerFee, order.buyer, order.seller, bytes32("st"));
        }

        uint256 premiumReleased = _releasePremiumToSeller(orderId, order);
        if (premiumReleased > 0) {
            sellerPayout += premiumReleased;
        }

        if (buyerPayout > 0) {
            vaultManager.withdrawMargin(order.buyer, address(usdt), buyerPayout);
        }
        if (sellerPayout > 0) {
            _transferToSeller(order, sellerPayout, "stp");
        }
        optionsCore.updateOrderMargin(orderId, 0);
        optionsCore.updateBuyerMargin(orderId, 0);
        _emitMarginCloseRecords(orderId, order, "s", "bs");
        _releaseSeatExposure(order);
    }

    function _calculatePnL(Order memory order, uint256 finalPrice) internal pure returns (uint256 buyerProfit, uint256 sellerProfit) {
        if (order.strikePrice <= 0) revert StrikePriceNotSetInitialFeedRequired();
        uint256 strikePrice = order.strikePrice;

        if (order.dividendAdjustment && order.dividendAmount > 0) {
            if (order.dividendAmount < strikePrice) {
                strikePrice = strikePrice - order.dividendAmount;
            } else {
                strikePrice = 0;
            }
        }


        if (strikePrice > 0) {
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

    function _payoutSellerDefault(uint256 orderId, Order memory order, bool fullDefault) internal returns (uint256 buyerPayout, uint256 sellerPayout) {
        if (order.lastFeedPrice <= 0) revert NoFeedPrice();
        (uint256 buyerProfit, ) = _calculatePnL(order, order.lastFeedPrice);

        uint256 sellerMargin = order.currentMargin;
        uint256 buyerMargin = order.buyerCurrentMargin;
        uint256 fromSeller = buyerProfit > sellerMargin ? sellerMargin : buyerProfit;
        if (fromSeller > 0) {
            sellerMargin -= fromSeller;
            vaultManager.transferMargin(order.seller, order.buyer, address(usdt), fromSeller, "sdp");
        }

        buyerPayout = fromSeller + buyerMargin;
        sellerPayout = sellerMargin;

        if (fullDefault) {
            _refundPremiumToBuyer(orderId, order);
        } else {
            _releasePremiumProRata(orderId, order);
        }

        if (buyerPayout > 0) {
            vaultManager.withdrawMargin(order.buyer, address(usdt), buyerPayout);
        }
        if (sellerPayout > 0) {
            _transferToSeller(order, sellerPayout, "sdp");
        }

        optionsCore.updateOrderMargin(orderId, 0);
        optionsCore.updateBuyerMargin(orderId, 0);
        _emitMarginCloseRecords(orderId, order, "d", "bd");
        _releaseSeatExposure(order);
        if (order.marginCallDeadline > 0) {
            optionsCore.updateOrderMarginCallDeadline(orderId, 0);
        }
    }

    function earlyExercise(uint256 orderId) external override nonReentrant whenNotPaused {
        Order memory order = optionsCore.getOrder(orderId);
        if (order.orderId <= 0) revert InvalidOrder();
        if (msg.sender != order.buyer) revert NotBuyer();
        if (order.status != OrderStatus.LIVE) revert OrderNotLive();
        if (order.marginCallDeadline > 0 && block.timestamp <= order.marginCallDeadline) revert MarginCallMustBeResolvedFirst();

        // 妫€鏌?T+X 鏉′欢锛坋xerciseDelay 瀛樺偍澶╂暟锛屽 1 = T+1锛岄渶杞崲涓虹锛?
        bool sellerMarginCallTimedOut = order.marginCallDeadline > 0 &&
            block.timestamp > order.marginCallDeadline &&
            (order.marginCallSide == 1 || order.marginCallSide == 0);

        bool sellerLiquidationReached = order.sellerLiquidationMarginRate > 0 &&
            _calcSellerRiskMargin(order) <= (order.notionalUSDT * order.sellerLiquidationMarginRate) / 10000;

        uint256 requiredDelay = uint256(order.exerciseDelay) * 1 days;
        if (!sellerMarginCallTimedOut && !sellerLiquidationReached && block.timestamp < order.matchedAt + requiredDelay) revert ExerciseDelayNotMet();

        OrderStatus oldStatus = order.status;
        optionsCore.updateOrderStatus(orderId, OrderStatus.WAITING_FINAL_FEED);
        optionsCore.updateOrderFinalFeedRequestedAt(orderId, block.timestamp);

        emit OrderStatusChanged(orderId, oldStatus, OrderStatus.WAITING_FINAL_FEED, "ex", block.timestamp);
    }

    function settleSellerDefault(uint256 orderId, bool fullDefault) external override nonReentrant whenNotPaused {
        Order memory order = optionsCore.getOrder(orderId);
        if (order.orderId <= 0) revert InvalidOrder();
        if (order.status != OrderStatus.LIVE && order.status != OrderStatus.WAITING_FINAL_FEED && order.status != OrderStatus.PENDING_SETTLEMENT) revert OrderNotLive();
        if (fullDefault) {
            if (msg.sender != order.seller) revert NotSellerDefaultActor();
        } else {
            if (msg.sender != order.buyer) revert NotSellerDefaultActor();
        }

        (uint256 buyerPayout, uint256 sellerPayout) = _payoutSellerDefault(orderId, order, fullDefault);

        OrderStatus oldStatus = order.status;
        optionsCore.updateOrderStatus(orderId, OrderStatus.SETTLED);
        optionsCore.updateOrderSettledAt(orderId, block.timestamp);

        emit OrderSettled(orderId, buyerPayout, sellerPayout, block.timestamp);
        emit SellerDefaultSettled(orderId, fullDefault, buyerPayout, sellerPayout, block.timestamp);
        emit OrderStatusChanged(orderId, oldStatus, OrderStatus.SETTLED, fullDefault ? "sfd" : "sd", block.timestamp);
    }

    /**
     * @notice 鍒版湡缁撶畻
     * @dev 鏍规嵁鏈€缁堝杺浠蜂笌寮€浠撲环璁＄畻鐩堜簭锛屽垝杞祫閲?
     *      鏀寔鍒嗙孩璋冩暣 (搂7.2)
     */
    function settle(uint256 orderId) external override nonReentrant whenNotPaused {
        Order memory order = optionsCore.getOrder(orderId);
        if (order.status != OrderStatus.PENDING_SETTLEMENT) revert NotPendingSettlement();
        if (order.lastFeedPrice <= 0) revert NoFeedPrice();
        if (address(settlementConfirmation) != address(0) && !settlementConfirmation.canSettle(orderId)) {
            revert SettlementNotConfirmed();
        }

        // 浣跨敤棣栬疆鍠備环纭鐨勬寮忚鏉冧环锛堜笉鍐嶇敤 refPrice 瀛楃涓茶В鏋愶級
        (uint256 buyerProfit, uint256 sellerProfit) = _calculatePnL(order, order.lastFeedPrice);
        _requireSeatTopUpSatisfied(order, order.lastFeedPrice);

        (uint256 buyerPayout, uint256 sellerPayout) = _payoutSettlement(orderId, order, buyerProfit, sellerProfit);

        OrderStatus oldStatus = order.status;
        optionsCore.updateOrderStatus(orderId, OrderStatus.SETTLED);
        optionsCore.updateOrderSettledAt(orderId, block.timestamp);

        emit OrderSettled(orderId, buyerPayout, sellerPayout, block.timestamp);
        emit OrderStatusChanged(orderId, oldStatus, OrderStatus.SETTLED, "st", block.timestamp);
    }

    // ==================== 淇濊瘉閲戠鐞?====================

    /**
     * @notice 鍗栨柟杩藉姞淇濊瘉閲?
     */
    function getSeatSettlementTopUp(uint256 orderId) external view override returns (
        uint256 requiredAmount,
        uint256 paidAmount,
        uint256 remainingAmount,
        uint256 deadline,
        uint8 topUpStatus
    ) {
        Order memory order = optionsCore.getOrder(orderId);
        bool eligibleStatus = order.status == OrderStatus.PENDING_SETTLEMENT || order.status == OrderStatus.ARBITRATION;
        if (!_isSeatSeller(order) || !eligibleStatus || order.lastFeedPrice == 0) {
            return (0, order.currentMargin, 0, 0, 5);
        }

        (requiredAmount, paidAmount, remainingAmount) = _seatTopUpForPrice(order, order.lastFeedPrice);
        deadline = order.settledAt > 0 && order.arbitrationWindow > 0 ? order.settledAt + order.arbitrationWindow : 0;
        if (remainingAmount == 0) {
            topUpStatus = 3;
        } else if (deadline > 0 && block.timestamp > deadline) {
            topUpStatus = 4;
        } else if (paidAmount > 0) {
            topUpStatus = 2;
        } else {
            topUpStatus = 1;
        }
    }

    function topUpSeatSettlement(uint256 orderId, uint256 amount) external override nonReentrant whenNotPaused {
        if (amount == 0) revert AmountMustBePositive();
        Order memory order = optionsCore.getOrder(orderId);
        if (!_isSeatSeller(order)) revert SeatTopUpNotAllowed();
        if (msg.sender != order.seller) revert NotSeller();
        if (order.status != OrderStatus.PENDING_SETTLEMENT && order.status != OrderStatus.ARBITRATION) revert SeatTopUpNotAllowed();
        if (order.lastFeedPrice == 0) revert NoFeedPrice();

        (, , uint256 remainingBefore) = _seatTopUpForPrice(order, order.lastFeedPrice);
        if (remainingBefore == 0) revert SeatTopUpNotAllowed();

        uint256 oldMargin = order.currentMargin;
        vaultManager.depositMargin(msg.sender, address(usdt), amount);
        uint256 newMargin = oldMargin + amount;
        optionsCore.updateOrderMargin(orderId, newMargin);
        order.currentMargin = newMargin;
        (, , uint256 remainingAfter) = _seatTopUpForPrice(order, order.lastFeedPrice);

        emit SeatSettlementTopUp(orderId, msg.sender, amount, newMargin, remainingAfter, block.timestamp);
        emit MarginChanged(orderId, msg.sender, oldMargin, newMargin, "seat_topup", block.timestamp);
    }

    function addMargin(uint256 orderId, uint256 amount) external override nonReentrant whenNotPaused {
        if (amount <= 0) revert AmountMustBePositive();
        Order memory order = optionsCore.getOrder(orderId);
        if (msg.sender != order.seller) revert NotSeller();
        if (order.status != OrderStatus.LIVE) revert OrderNotLive();

        uint256 minimumAmount = (order.notionalUSDT * order.sellerAdditionalMarginRate + 9999) / 10000;
        if (amount < minimumAmount) revert AdditionalMarginBelowMinimum();

        uint256 oldMargin = order.currentMargin;
        uint256 newMargin = order.currentMargin + amount;
        // Deposits must restore risk-adjusted collateral to the original
        // collateral amount, not merely meet the per-deposit minimum.
        order.currentMargin = newMargin;
        if (_calcSellerRiskMargin(order) < order.initialMargin) revert AdditionalMarginBelowMinimum();
        // 閫氳繃 VaultManager 姝ｅ紡鍏ヨ处锛堝崠鏂逛繚璇侀噾璐︽埛锛?
        vaultManager.depositMargin(msg.sender, address(usdt), amount);
        optionsCore.updateOrderMargin(orderId, newMargin);

        // 杩戒繚鎴愬姛鍚庯紝濡傛灉淇濊瘉閲戝凡鎭㈠鍒版渶浣庤姹備互涓婏紝鑷姩娓呴櫎杩戒繚鐘舵€?
        // Keep an active margin call until a later Dynamic feed confirms the
        // restored margin state. The UI derives "pending feed confirmation"
        // from marginCallDeadline > 0 and currentMargin >= restore target.

        emit MarginChanged(orderId, msg.sender, oldMargin, newMargin, "add", block.timestamp);
    }

    /**
     * @notice 鍗栨柟鎻愬彇瓒呴淇濊瘉閲?
     */
    function withdrawExcessMargin(uint256 orderId, uint256 amount) external override nonReentrant whenNotPaused {
        Order memory order = optionsCore.getOrder(orderId);
        if (msg.sender != order.seller) revert NotSeller();
        if (order.status != OrderStatus.LIVE) revert OrderNotLive();
        
        uint256 floor = _calcSellerWithdrawFloor(order);
        uint256 excess = order.currentMargin > floor ? order.currentMargin - floor : 0;
        if (amount > excess) revert CannotWithdrawBelowInitialMargin();

        uint256 oldMargin = order.currentMargin;
        optionsCore.updateOrderMargin(orderId, order.currentMargin - amount);
        vaultManager.withdrawMargin(msg.sender, address(usdt), amount);

        uint256 newMargin = order.currentMargin - amount;
        emit MarginChanged(orderId, msg.sender, oldMargin, newMargin, "withdraw", block.timestamp);
    }

    /**
     * @notice 买方追加保证金
     */
    function addBuyerMargin(uint256 orderId, uint256 amount) external override nonReentrant whenNotPaused {
        if (amount <= 0) revert AmountMustBePositive();
        Order memory order = optionsCore.getOrder(orderId);
        if (msg.sender != order.buyer) revert NotBuyer();
        if (order.status != OrderStatus.LIVE) revert OrderNotLive();

        uint256 oldMargin = order.buyerCurrentMargin;
        uint256 newMargin = order.buyerCurrentMargin + amount;
        vaultManager.depositMargin(msg.sender, address(usdt), amount);
        optionsCore.updateBuyerMargin(orderId, newMargin);

        emit MarginChanged(orderId, msg.sender, oldMargin, newMargin, "buyer_add", block.timestamp);
    }

    /**
     * @notice 买方提取超额保证金
     */
    function withdrawBuyerExcessMargin(uint256 orderId, uint256 amount) external override nonReentrant whenNotPaused {
        Order memory order = optionsCore.getOrder(orderId);
        if (msg.sender != order.buyer) revert NotBuyer();
        if (order.status != OrderStatus.LIVE) revert OrderNotLive();

        uint256 floor = _calcBuyerWithdrawFloor(order);
        uint256 excess = order.buyerCurrentMargin > floor ? order.buyerCurrentMargin - floor : 0;
        if (amount > excess) revert CannotWithdrawBelowInitialMargin();

        uint256 oldMargin = order.buyerCurrentMargin;
        optionsCore.updateBuyerMargin(orderId, order.buyerCurrentMargin - amount);
        vaultManager.withdrawMargin(msg.sender, address(usdt), amount);

        uint256 newMargin = order.buyerCurrentMargin - amount;
        emit MarginChanged(orderId, msg.sender, oldMargin, newMargin, "buyer_withdraw", block.timestamp);
    }

    /**
     * @notice 璁板綍鏍囩殑鍒嗙孩 (搂7.2)
     */
    function recordDividend(uint256 orderId, uint256 dividendPerShare) external override nonReentrant whenNotPaused {
        if (!(hasRole(DEFAULT_ADMIN_ROLE, msg.sender))) revert NotAuthorized();
        Order memory order = optionsCore.getOrder(orderId);
        if (order.status != OrderStatus.LIVE) revert OrderNotLive();
        if (!(order.dividendAdjustment)) revert DividendAdjustmentNotEnabled();
        if (dividendPerShare <= 0) revert DividendMustBePositive();

        optionsCore.updateOrderDividend(orderId, order.dividendAmount + dividendPerShare);

        emit DividendRecorded(orderId, dividendPerShare, order.dividendAmount + dividendPerShare, block.timestamp);
    }

    // ==================== 浠茶 ====================

    // 璁板綍浠茶鍙戣捣浜猴紙涔版柟鎴栧崠鏂癸級
    mapping(uint256 => address) public arbitrationInitiator;
    ISettlementConfirmationForSettlement public settlementConfirmation;
    ISeatManager public seatManager;

    /**
     * @notice 鍙戣捣浠茶
     * @dev 涔版柟鎴栧崠鏂瑰潎鍙彂璧凤紝闇€鏀粯浠茶璐?
     */
    function initiateArbitration(uint256 orderId) external payable override nonReentrant whenNotPaused {
        Order memory order = optionsCore.getOrder(orderId);
        if (order.status != OrderStatus.PENDING_SETTLEMENT) revert CannotInitiateArbitration();
        if (msg.sender != order.buyer && msg.sender != order.seller) revert NotPartyToOrder();
        if (block.timestamp > order.settledAt + order.arbitrationWindow) revert ArbitrationWindowClosed();
        if (address(settlementConfirmation) != address(0) && settlementConfirmation.hasConfirmed(orderId, msg.sender)) revert CannotInitiateArbitration();

        // 浠茶璐硅蛋 VaultManager 姝ｅ紡璁拌处
        vaultManager.collectFee(msg.sender, address(usdt), config.arbitrationFee(), "af");

        // 璁板綍浠茶鍙戣捣浜?
        arbitrationInitiator[orderId] = msg.sender;

        OrderStatus oldStatus = order.status;
        optionsCore.updateOrderStatus(orderId, OrderStatus.ARBITRATION);

        emit OrderStatusChanged(orderId, oldStatus, OrderStatus.ARBITRATION, "ai", block.timestamp);
    }

    /**
     * @notice 瑙ｅ喅浠茶 (搂15.4)
     * @dev 濡傛灉浠茶浠锋牸涓庡師浠蜂笉鍚岋紝蹇呴』鐢ㄦ柊浠锋牸閲嶆柊缁撶畻璧勯噾鍒嗛厤
     */
    function resolveArbitration(
        uint256 orderId,
        uint256 arbitrationPrice,
        address[] calldata arbitrators
    ) external override nonReentrant whenNotPaused {
        if (!(hasRole(DEFAULT_ADMIN_ROLE, msg.sender))) revert NotAuthorized();
        Order memory order = optionsCore.getOrder(orderId);
        if (order.status != OrderStatus.ARBITRATION) revert OrderNotInArbitration();
        if (arbitrators.length <= 0) revert NoArbitrators();

        uint256 originalPrice = order.lastFeedPrice;
        address initiator = arbitrationInitiator[orderId];
        if (initiator == address(0)) initiator = order.buyer; // 鍚戝悗鍏煎
        bool resultChanged = (arbitrationPrice != originalPrice);
        
        // 浠茶鎴愬姛濂栧姳鍙戣捣浜猴紙浠锋牸鏀瑰彉鏃讹級
        uint256 initiatorReward = 0;
        if (resultChanged) {
            initiatorReward = 11 * 1e18;
            vaultManager.transferReward(initiator, initiatorReward);
        }

        optionsCore.updateOrderPrice(orderId, arbitrationPrice);
        _settleWithPrice(orderId, order, arbitrationPrice);

        OrderStatus oldStatus = order.status;
        optionsCore.updateOrderStatus(orderId, OrderStatus.SETTLED);
        optionsCore.updateOrderSettledAt(orderId, block.timestamp);

        uint256 arbitrationId = uint256(keccak256(abi.encodePacked(orderId, block.timestamp)));

        emit ArbitrationResolved(
            orderId, arbitrationId, initiator,
            originalPrice, arbitrationPrice,
            resultChanged, initiatorReward, block.timestamp
        );
        emit OrderStatusChanged(orderId, oldStatus, OrderStatus.SETTLED, "ar", block.timestamp);
    }

    /**
     * @notice 鍐呴儴鍑芥暟锛氱敤鎸囧畾浠锋牸閲嶆柊缁撶畻锛堜徊瑁佺敤锛?
     * @dev 閲嶆柊璁＄畻涔板崠鍙屾柟 payout 骞惰浆璐?
     */
    function _settleWithPrice(uint256 orderId, Order memory order, uint256 finalPrice) internal {
        (uint256 buyerProfit, uint256 sellerProfit) = _calculatePnL(order, finalPrice);
        _requireSeatTopUpSatisfied(order, finalPrice);

        // 鍒嗙孩璋冩暣

        // 璁＄畻鐩堜簭


        (uint256 buyerPayout, uint256 sellerPayout) = _payoutSettlement(orderId, order, buyerProfit, sellerProfit);

        emit OrderSettled(orderId, buyerPayout, sellerPayout, block.timestamp);
    }

    // ==================== 娓呯畻 ====================

    /**
     * @notice 寮哄埗娓呯畻锛堣繛缁定鍋?鍗曟棩鏆存定瑙﹀彂锛?
     * @dev 浠?ADMIN 鍙Е鍙戯紝闇€婊¤冻璁㈠崟鐨?liquidationRule 鏉′欢
     */
    function forceLiquidate(uint256 orderId) external override nonReentrant whenNotPaused {
        if (!(hasRole(DEFAULT_ADMIN_ROLE, msg.sender))) revert NotAuthorized();
        Order memory order = optionsCore.getOrder(orderId);
        if (order.status != OrderStatus.LIVE) revert OrderNotLive();
        // 寮哄钩瑙勫垯鏍￠獙锛氬繀椤绘湁璁惧畾寮哄钩鏉′欢
        if (order.liquidationRule == LiquidationRule.NoLiquidation) revert NoLiquidationRuleSet();

        OrderStatus oldStatus = order.status;
        optionsCore.updateOrderStatus(orderId, OrderStatus.LIQUIDATED);
        optionsCore.updateOrderSettledAt(orderId, block.timestamp);

        // 娓呯畻鏃朵繚璇侀噾鍏ㄩ儴璧斾粯涔版柟锛堢湡瀹?USDT 杞处锛?
        uint256 payout = order.currentMargin;
        if (payout > 0) {
            vaultManager.transferMargin(
                order.seller, order.buyer, address(usdt), payout, "liq"
            );
            vaultManager.withdrawMargin(order.buyer, address(usdt), payout);
        }
        if (order.buyerCurrentMargin > 0) {
            vaultManager.withdrawMargin(order.buyer, address(usdt), order.buyerCurrentMargin);
        }
        _releasePremiumProRata(orderId, order);
        optionsCore.updateOrderMargin(orderId, 0);
        optionsCore.updateBuyerMargin(orderId, 0);
        _emitMarginCloseRecords(orderId, order, "liq", "bliq");

        // 娓呴櫎杩戒繚鐘舵€侊紙濡傛湁锛?
        if (order.marginCallDeadline > 0) {
            optionsCore.updateOrderMarginCallDeadline(orderId, 0);
        }
        _releaseSeatExposure(order);

        emit OrderLiquidated(orderId, order.buyer, payout, block.timestamp);
        emit OrderStatusChanged(orderId, oldStatus, OrderStatus.LIQUIDATED, "fl", block.timestamp);
    }

    /**
     * @notice 鍒濆鍠備环瓒呮椂鍙栨秷璁㈠崟 (搂8.2, 搂15.2)
     */
    function initialFeedTimeoutPenaltyRateBp() external pure returns (uint256) {
        return 0;
    }

    function cancelOrderDueToFeedTimeout(uint256 orderId) external override nonReentrant whenNotPaused {
        (uint256 feedDeadline, ) = optionsCore.getInitialWindowDeadlines(orderId);
        if (feedDeadline != 0) {
            optionsCore.cancelInitialWindowTimeout(orderId);
            return;
        }
        Order memory order = optionsCore.getOrder(orderId);
        if (order.status != OrderStatus.MATCHED && order.status != OrderStatus.WAITING_INITIAL_FEED) revert OrderNotAwaitingInitialFeed();
        // A returned initial price starts seller confirmation, not feed timeout.
        if (order.strikePrice != 0) revert OrderNotAwaitingInitialFeed();
        if (order.matchedAt <= 0) revert OrderNotMatchedYet();
        if (!(block.timestamp > order.matchedAt + config.initialFeedDeadline())) revert InitialFeedDeadlineNotReached();

        OrderStatus oldStatus = order.status;
        optionsCore.updateOrderStatus(orderId, OrderStatus.CANCELLED);
        optionsCore.updateOrderSettledAt(orderId, block.timestamp);

        // Missing initial price is not a seller rejection; refund all margin.
        uint256 sellerRefund = order.currentMargin;

        _refundPremiumToBuyer(orderId, order);
        if (order.buyerCurrentMargin > 0) {
            vaultManager.withdrawMargin(order.buyer, address(usdt), order.buyerCurrentMargin);
        }
        // 杩濈害閲戜粠鍗栨柟浣欓杞叆鍒╂鼎姹?
        // 鍗栨柟鍓╀綑淇濊瘉閲戞彁鐜?
        if (sellerRefund > 0) {
            _transferToSeller(order, sellerRefund, "ift");
        }
        optionsCore.updateOrderMargin(orderId, 0);
        optionsCore.updateBuyerMargin(orderId, 0);
        _releaseSeatExposure(order);

        emit OrderCancelled(orderId, "ift", block.timestamp);
        emit OrderStatusChanged(orderId, oldStatus, OrderStatus.CANCELLED, "ift", block.timestamp);
        _emitMarginCloseRecords(orderId, order, "ift", "binit");
    }

    /**
     * @notice 缁堣疆鍠備环瓒呮椂鍙栨秷璁㈠崟
     * @dev 缁堣疆鍠備环瓒呮椂鍚庡弻鏂瑰潎鏃犺繃閿欙細涔版柟鏉冨埄閲戦€€杩橈紝鍗栨柟淇濊瘉閲戝叏棰濋€€杩?
     *      杩濈害閲戠敱鍠備环鍛樻壙鎷咃紙鍦?FeedProtocol 涓墸璐ㄦ娂锛夛紝涓嶆墸鍗栨柟淇濊瘉閲?
     */
    function cancelOrderDueFinalFeedTimeout(uint256 orderId) external nonReentrant whenNotPaused {
        Order memory order = optionsCore.getOrder(orderId);
        if (order.status != OrderStatus.LIVE && order.status != OrderStatus.WAITING_FINAL_FEED) revert OrderNotAwaitingFinalFeed();
        if (order.expiryTimestamp <= 0) revert NoExpirySet();
        if (!(block.timestamp > order.expiryTimestamp + config.closingFeedDeadline())) revert FinalFeedDeadlineNotReached();

        OrderStatus oldStatus = order.status;
        optionsCore.updateOrderStatus(orderId, OrderStatus.CANCELLED);
        optionsCore.updateOrderSettledAt(orderId, block.timestamp);

        // 缁堣疆鍠備环瓒呮椂锛屽弻鏂规棤杩囬敊锛屽叏棰濋€€杩?
        // 閫€杩樹拱鏂规潈鍒╅噾
        _refundPremiumToBuyer(orderId, order);
        if (order.buyerCurrentMargin > 0) {
            vaultManager.withdrawMargin(order.buyer, address(usdt), order.buyerCurrentMargin);
        }
        // 閫€杩樺崠鏂瑰叏閮ㄤ繚璇侀噾锛堟棤杩濈害閲戯級
        if (order.currentMargin > 0) {
            _transferToSeller(order, order.currentMargin, "fft");
        }
        optionsCore.updateOrderMargin(orderId, 0);
        optionsCore.updateBuyerMargin(orderId, 0);
        _releaseSeatExposure(order);

        emit OrderCancelled(orderId, "fft", block.timestamp);
        emit OrderStatusChanged(orderId, oldStatus, OrderStatus.CANCELLED, "fft", block.timestamp);
        _emitMarginCloseRecords(orderId, order, "fto", "bfto");
    }

    function finalizeStaleExerciseToPendingSettlement(uint256 orderId) external nonReentrant whenNotPaused {
        Order memory order = optionsCore.getOrder(orderId);
        if (order.status != OrderStatus.WAITING_FINAL_FEED) revert OrderNotAwaitingFinalFeed();
        if (order.finalFeedRequestedAt <= 0) revert OrderNotAwaitingFinalFeed();
        if (order.lastFeedPrice <= 0) revert NoFeedPrice();
        if (!(block.timestamp > order.finalFeedRequestedAt + 1 days)) revert FinalFeedDeadlineNotReached();

        optionsCore.updateOrderStatus(orderId, OrderStatus.PENDING_SETTLEMENT);
        optionsCore.updateOrderSettledAt(orderId, block.timestamp);

        emit OrderStatusChanged(orderId, OrderStatus.WAITING_FINAL_FEED, OrderStatus.PENDING_SETTLEMENT, "sep", block.timestamp);
    }

    /**
     * @notice 杩戒繚瓒呮椂寮哄埗娓呯畻
     */
    function forceLiquidateMarginCall(uint256 orderId) external override nonReentrant whenNotPaused {
        Order memory order = optionsCore.getOrder(orderId);
        if (order.status != OrderStatus.LIVE) revert OrderNotLive();
        if (order.marginCallDeadline <= 0) revert NoMarginCallActive();
        if (order.marginCallSide == 2) revert NoMarginCallActive();
        if (block.timestamp <= order.marginCallDeadline) revert DeadlineNotReached();

        uint256 restoreTarget = _calcSellerRestoreTarget(order);
        if (_calcSellerRiskMargin(order) >= restoreTarget) revert MarginWasRestored();

        OrderStatus oldStatus = order.status;
        optionsCore.updateOrderStatus(orderId, OrderStatus.LIQUIDATED);
        optionsCore.updateOrderSettledAt(orderId, block.timestamp);

        uint256 buyerPayout = order.currentMargin;
        if (buyerPayout > 0) {
            // 浠庡崠鏂逛綑棰濊浆缁欎拱鏂癸紝鐒跺悗鎻愮幇缁欎拱鏂归挶鍖?
            vaultManager.transferMargin(
                order.seller, order.buyer, address(usdt), buyerPayout, "mcl"
            );
            vaultManager.withdrawMargin(order.buyer, address(usdt), buyerPayout);
        }
        if (order.buyerCurrentMargin > 0) {
            vaultManager.withdrawMargin(order.buyer, address(usdt), order.buyerCurrentMargin);
        }
        _releasePremiumProRata(orderId, order);
        optionsCore.updateOrderMargin(orderId, 0);
        optionsCore.updateBuyerMargin(orderId, 0);
        _emitMarginCloseRecords(orderId, order, "mliq", "bm");
        optionsCore.updateOrderMarginCallDeadline(orderId, 0);
        _releaseSeatExposure(order);

        emit OrderLiquidated(orderId, order.buyer, buyerPayout, block.timestamp);
        emit OrderStatusChanged(orderId, oldStatus, OrderStatus.LIQUIDATED, "mct", block.timestamp);
    }

    // ==================== 鍐呴儴杈呭姪 ====================

    /**
     * @dev 璁＄畻璁㈠崟鐨勬渶浣庝繚璇侀噾瑕佹眰
     *      鍏紡锛歯otionalUSDT * minMarginRate / 10000
     *      璇箟锛歮inMarginRate 鏄拡瀵瑰悕涔夋湰閲戠殑姣旂巼锛屼笉鏄拡瀵?initialMargin
     *      渚嬶細notional=10000, minMarginRate=500 鈫?minRequired=500 USDT
     */
    function _calcMinRequired(Order memory order) internal pure returns (uint256) {
        return (order.notionalUSDT * order.minMarginRate) / 10000;
    }

    function _calcSellerRestoreTarget(Order memory order) internal pure returns (uint256) {
        if (order.sellerMaintenanceMarginRate > 0) {
            return (order.notionalUSDT * order.sellerMaintenanceMarginRate) / 10000;
        }
        return _calcMinRequired(order);
    }
    function _calcSellerWithdrawFloor(Order memory order) internal pure returns (uint256) {
        if (order.sellerWithdrawableMarginRate > 0) {
            return (order.notionalUSDT * order.sellerWithdrawableMarginRate) / 10000;
        }
        return order.initialMargin;
    }

    function _calcBuyerWithdrawFloor(Order memory order) internal pure returns (uint256) {
        if (order.buyerWithdrawableMarginRate > 0) {
            return (order.notionalUSDT * order.buyerWithdrawableMarginRate) / 10000;
        }
        return order.buyerInitialMargin;
    }

    function _calcSellerRiskMargin(Order memory order) internal pure returns (uint256) {
        if (order.strikePrice == 0 || order.lastFeedPrice == 0 || order.notionalUSDT == 0) {
            return order.currentMargin;
        }
        (uint256 buyerProfit, uint256 sellerProfit) = _calculatePnL(order, order.lastFeedPrice);
        if (buyerProfit >= order.currentMargin) return 0;
        return order.currentMargin + sellerProfit - buyerProfit;
    }

    // ==================== 绠＄悊鍔熻兘 ====================

    function setOptionsCore(address _optionsCore) external onlyRole(DEFAULT_ADMIN_ROLE) {
        optionsCore = IOptionsCoreForSettlement(_optionsCore);
    }

    function setConfig(address _config) external onlyRole(DEFAULT_ADMIN_ROLE) {
        config = Config(_config);
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }
}
