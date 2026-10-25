// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
import "../libraries/NSTTypes.sol";
contract FeedTierCoreMock {
    Order private order;
    constructor(address buyer, address seller) {
        order.orderId = 1; order.buyer = buyer; order.seller = seller;
        order.feedRule = FeedRule.NormalFeed; order.status = OrderStatus.LIVE;
        order.notionalUSDT = 100 ether; order.currentMargin = 10 ether;
    }
    function getOrder(uint256) external view returns (Order memory) { return order; }
    function onFeedRequested(uint256, FeedType) external {}
    function processFeedCallback(uint256, FeedType, uint256 price) external { order.lastFeedPrice = price; }
}
