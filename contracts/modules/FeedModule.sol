// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "../libraries/NSTTypes.sol";
import "../storage/OrderBook.sol";

contract FeedModule is Initializable, AccessControlUpgradeable, UUPSUpgradeable {
    bytes32 public constant CORE_ROLE = keccak256("CORE_ROLE");

    OrderBook public orderBook;

    error InvalidPrice();
    error InvalidStatus();
    error NotInArbitration();

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    function initialize(address _orderBook, address admin) public initializer {
        __AccessControl_init();
        __UUPSUpgradeable_init();
        orderBook = OrderBook(_orderBook);
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function _authorizeUpgrade(address) internal override onlyRole(DEFAULT_ADMIN_ROLE) {}

    function processFeedCallback(uint256 orderId, FeedType feedType, uint256 finalPrice) external onlyRole(CORE_ROLE) {
        if (finalPrice == 0) revert InvalidPrice();
        Order memory order = orderBook.getOrder(orderId);

        if (feedType == FeedType.Initial) {
            if (order.status != OrderStatus.MATCHED && order.status != OrderStatus.WAITING_INITIAL_FEED) revert InvalidStatus();
            order.strikePrice = finalPrice;
            order.lastFeedPrice = finalPrice;
            // Initial feed only prepares the anchor price. The seller must
            // explicitly confirm before the order becomes a LIVE position.
            order.status = OrderStatus.MATCHED;
        } else if (feedType == FeedType.Dynamic) {
            if (order.status != OrderStatus.LIVE) revert InvalidStatus();
            order.lastFeedPrice = finalPrice;
            if (
                order.marginCallDeadline > 0 &&
                (
                    ((order.marginCallSide == 0 || order.marginCallSide == 1) && _calcSellerRiskMargin(order) >= _calcSellerRestoreTarget(order)) ||
                    (order.marginCallSide == 2 && _calcBuyerRiskMargin(order) >= _calcBuyerRestoreTarget(order))
                )
            ) {
                order.marginCallDeadline = 0;
                order.marginCallSide = 0;
            }
        } else if (feedType == FeedType.Final) {
            if (order.status != OrderStatus.LIVE && order.status != OrderStatus.WAITING_FINAL_FEED) revert InvalidStatus();
            order.lastFeedPrice = finalPrice;
            order.status = OrderStatus.PENDING_SETTLEMENT;
            order.settledAt = block.timestamp;
        } else if (feedType == FeedType.Arbitration) {
            if (order.status != OrderStatus.ARBITRATION) revert NotInArbitration();
            order.lastFeedPrice = finalPrice;
            order.status = OrderStatus.PENDING_SETTLEMENT;
            order.settledAt = block.timestamp;
        }

        orderBook.setOrder(orderId, order);
    }

    function _calcSellerRestoreTarget(Order memory order) internal pure returns (uint256) {
        if (order.sellerMaintenanceMarginRate > 0) {
            return (order.notionalUSDT * order.sellerMaintenanceMarginRate) / 10000;
        }
        return (order.notionalUSDT * order.minMarginRate) / 10000;
    }

    function _calcBuyerRestoreTarget(Order memory order) internal pure returns (uint256) {
        return order.buyerMaintenanceMarginRate > 0 ? (order.notionalUSDT * order.buyerMaintenanceMarginRate) / 10000 : 0;
    }

    function _calcSellerRiskMargin(Order memory order) internal pure returns (uint256) {
        if (order.strikePrice == 0 || order.lastFeedPrice == 0 || order.notionalUSDT == 0) {
            return order.currentMargin;
        }
        (uint256 buyerProfit, uint256 sellerProfit) = _calculatePnL(order, order.lastFeedPrice);
        if (buyerProfit >= order.currentMargin) return 0;
        return order.currentMargin + sellerProfit - buyerProfit;
    }

    function _calcBuyerRiskMargin(Order memory order) internal pure returns (uint256) {
        if (order.strikePrice == 0 || order.lastFeedPrice == 0 || order.notionalUSDT == 0) {
            return order.buyerCurrentMargin;
        }
        (uint256 buyerProfit, uint256 sellerProfit) = _calculatePnL(order, order.lastFeedPrice);
        if (sellerProfit >= order.buyerCurrentMargin) return 0;
        return order.buyerCurrentMargin + buyerProfit - sellerProfit;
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
