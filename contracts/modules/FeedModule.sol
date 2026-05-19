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
            order.status = OrderStatus.LIVE;
        } else if (feedType == FeedType.Dynamic) {
            if (order.status != OrderStatus.LIVE) revert InvalidStatus();
            order.lastFeedPrice = finalPrice;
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
}
