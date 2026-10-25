// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "../core/Config.sol";
import "../interfaces/IOptionsCore.sol";
import "../libraries/NSTTypes.sol";

interface IOptionsCoreForMarginCall {
    function getOrder(uint256 orderId) external view returns (Order memory);
    function updateOrderMarginCallState(uint256 orderId, uint256 deadline, uint8 side) external;
}

contract MarginCallManager is AccessControl {
    bytes32 public constant OPERATOR_ROLE = keccak256("OPERATOR_ROLE");
    uint8 private constant MARGIN_CALL_SELLER = 1;
    uint8 private constant MARGIN_CALL_BUYER = 2;

    IOptionsCoreForMarginCall public optionsCore;
    Config public config;

    event MarginCallTriggered(
        uint256 indexed orderId,
        address indexed account,
        uint256 currentMargin,
        uint256 requiredMargin,
        uint256 deadline
    );

    error InvalidOrder();
    error MarginCallAlreadyTriggered();
    error MarginSufficient();
    error OrderNotLive();

    constructor(address _optionsCore, address _config, address admin) {
        optionsCore = IOptionsCoreForMarginCall(_optionsCore);
        config = Config(_config);
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(OPERATOR_ROLE, admin);
    }

    function triggerMarginCall(uint256 orderId, bool isCrypto) external onlyRole(OPERATOR_ROLE) {
        _trigger(orderId, isCrypto, false);
    }

    function triggerBuyerMarginCall(uint256 orderId, bool isCrypto) external onlyRole(OPERATOR_ROLE) {
        _trigger(orderId, isCrypto, true);
    }

    function _trigger(uint256 orderId, bool isCrypto, bool buyerSide) internal {
        Order memory order = optionsCore.getOrder(orderId);
        if (order.orderId == 0) revert InvalidOrder();
        if (order.status != OrderStatus.LIVE) revert OrderNotLive();
        if (order.marginCallDeadline != 0) revert MarginCallAlreadyTriggered();

        uint256 riskMargin = buyerSide ? _riskMargin(order, true) : _riskMargin(order, false);
        uint256 liquidationRate = buyerSide ? order.buyerLiquidationMarginRate : order.sellerLiquidationMarginRate;
        if (liquidationRate > 0 && riskMargin <= (order.notionalUSDT * liquidationRate) / 10000) return;

        uint256 triggerLine = buyerSide ? _buyerTriggerLine(order) : _sellerTriggerLine(order);
        if (triggerLine == 0 || riskMargin >= triggerLine) revert MarginSufficient();

        uint256 configuredDeadline = buyerSide ? order.buyerMarginCallDeadline : order.sellerMarginCallDeadline;
        if (configuredDeadline == 0) configuredDeadline = config.getMarginCallDeadline(isCrypto);
        uint256 deadline = block.timestamp + configuredDeadline;

        optionsCore.updateOrderMarginCallState(orderId, deadline, buyerSide ? MARGIN_CALL_BUYER : MARGIN_CALL_SELLER);
        emit MarginCallTriggered(orderId, buyerSide ? order.buyer : order.seller, riskMargin, triggerLine, deadline);
    }

    function _sellerTriggerLine(Order memory order) internal pure returns (uint256) {
        if (order.sellerMaintenanceMarginRate > 0) {
            return (order.notionalUSDT * order.sellerMaintenanceMarginRate) / 10000;
        }
        return (order.notionalUSDT * order.minMarginRate) / 10000;
    }

    function _buyerTriggerLine(Order memory order) internal pure returns (uint256) {
        return order.buyerMaintenanceMarginRate > 0 ? (order.notionalUSDT * order.buyerMaintenanceMarginRate) / 10000 : 0;
    }

    function _riskMargin(Order memory order, bool buyerSide) internal pure returns (uint256) {
        uint256 currentMargin = buyerSide ? order.buyerCurrentMargin : order.currentMargin;
        if (order.strikePrice == 0 || order.lastFeedPrice == 0 || order.notionalUSDT == 0) return currentMargin;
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
