// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
import "../libraries/NSTTypes.sol";

contract RiskReaderCoreMock {
    Order private order;
    function configure() external {
        order.orderId = 242;
        order.status = OrderStatus.LIVE;
        order.notionalUSDT = 100 ether;
        order.initialMargin = 10 ether;
        order.currentMargin = 10 ether;
        order.strikePrice = 7.28 ether;
        order.lastFeedPrice = 7.99 ether;
        order.sellerMaintenanceMarginRate = 500;
        order.sellerLiquidationMarginRate = 100;
    }
    function getOrder(uint256) external view returns (Order memory) { return order; }
}

contract RiskReaderFeedMock {
    uint8 public tier;
    uint256 public fee = 1 ether;
    struct WireRequest {
        uint256 requestId; uint256 orderId; uint8 feedType; uint8 tier;
        uint256 deadline; uint256 createdAt; uint256 totalFeeders; uint256 submittedCount;
        uint256 finalPrice; bool finalized; address requester;
    }
    function setTier(uint8 value) external { tier = value; }
    function setFee(uint256 value) external { fee = value; }
    function getOrderFeedRequests(uint256) external pure returns (uint256[] memory ids) {
        ids = new uint256[](1); ids[0] = 1848;
    }
    function getFeedRequest(uint256) external view returns (WireRequest memory) {
        return WireRequest(1848, 242, 1, tier, block.timestamp + 60, block.timestamp, 1, 1, 7.99 ether, true, address(1));
    }
    function feedRequestFailureReason(uint256) external pure returns (string memory) { return ""; }
    function getFeedFee(uint8) external view returns (uint256) { return fee; }
    function getOrderVolumeRequests(uint256) external pure returns (uint256[] memory) { return new uint256[](0); }
}
