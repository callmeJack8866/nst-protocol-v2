// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./NSTTypes.sol";

library NSTModuleTypes {
    struct BuyerRFQParams {
        string underlyingName;
        string underlyingCode;
        string market;
        string country;
        string refPrice;
        address settlementToken;
        ContractStructure contractStructure;
        Direction direction;
        uint256 notionalUSDT;
        uint256 expiryTimestamp;
        uint256 maxPremiumRate;
        uint256 buyerMarginRate;
        uint256 buyerMaintenanceMarginRate;
        uint256 buyerLiquidationMarginRate;
        uint256 minMarginRate;
        SellerType acceptedSellerType;
        address designatedSeller;
        uint256 arbitrationWindow;
        uint256 marginCallDeadline;
        bool dividendAdjustment;
        LiquidationRule liquidationRule;
        uint8 consecutiveDays;
        uint8 dailyLimitPercent;
        FeedRule feedRule;
    }

    struct SellerOrderParams {
        string underlyingName;
        string underlyingCode;
        string market;
        string country;
        string refPrice;
        address settlementToken;
        ContractStructure contractStructure;
        Direction direction;
        uint256 notionalUSDT;
        uint256 expiryTimestamp;
        uint256 premiumRate;
        uint256 marginAmount;
        uint256 buyerMarginRate;
        uint256 buyerMaintenanceMarginRate;
        uint256 buyerLiquidationMarginRate;
        uint256 overnightRateBp;
        uint256 profitShareRate;
        LiquidationRule liquidationRule;
        uint8 consecutiveDays;
        uint8 dailyLimitPercent;
        uint256 arbitrationWindow;
        bool dividendAdjustment;
        uint8 exerciseDelay;
        FeedRule feedRule;
    }
}
