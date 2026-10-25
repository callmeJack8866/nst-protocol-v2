// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "../libraries/NSTTypes.sol";

contract OrderBook is Initializable, AccessControlUpgradeable, UUPSUpgradeable {
    bytes32 public constant WRITER_ROLE = keccak256("WRITER_ROLE");

    uint256 public nextOrderId;
    uint256 public nextQuoteId;

    mapping(uint256 => Order) private orders;
    mapping(uint256 => Quote) private quotes;
    mapping(uint256 => Quote[]) private orderQuotes;
    mapping(address => uint256[]) private buyerOrders;
    mapping(address => uint256[]) private sellerOrders;
    mapping(uint256 => string) private orderAssetCategories;

    event OrderAssetCategorySet(uint256 indexed orderId, string assetCategory);

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    function initialize(address admin) public initializer {
        __AccessControl_init();
        __UUPSUpgradeable_init();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(WRITER_ROLE, admin);
        nextOrderId = 1;
        nextQuoteId = 1;
    }

    function _authorizeUpgrade(address) internal override onlyRole(DEFAULT_ADMIN_ROLE) {}

    modifier validOrder(uint256 orderId) {
        require(orderId > 0 && orderId < nextOrderId, "OrderBook: invalid order");
        _;
    }

    function createOrder(Order memory orderData, bool isBuyerOrder) external onlyRole(WRITER_ROLE) returns (uint256 orderId) {
        orderId = nextOrderId++;
        orderData.orderId = orderId;
        orders[orderId] = orderData;
        if (isBuyerOrder) {
            buyerOrders[orderData.buyer].push(orderId);
        } else {
            sellerOrders[orderData.seller].push(orderId);
        }
    }

    function createQuote(uint256 orderId, Quote calldata quoteData) external onlyRole(WRITER_ROLE) validOrder(orderId) returns (uint256 quoteId) {
        quoteId = nextQuoteId++;
        Quote memory quote = quoteData;
        quote.quoteId = quoteId;
        quote.orderId = orderId;
        quotes[quoteId] = quote;
        orderQuotes[orderId].push(quote);
    }

    function setOrder(uint256 orderId, Order memory orderData) external onlyRole(WRITER_ROLE) validOrder(orderId) {
        orderData.orderId = orderId;
        orders[orderId] = orderData;
    }

    function setQuote(uint256 quoteId, Quote calldata quoteData) external onlyRole(WRITER_ROLE) {
        require(quoteId > 0 && quoteId < nextQuoteId, "OrderBook: invalid quote");
        Quote memory quote = quoteData;
        quote.quoteId = quoteId;
        quotes[quoteId] = quote;
        Quote[] storage list = orderQuotes[quote.orderId];
        for (uint256 i = 0; i < list.length; i++) {
            if (list[i].quoteId == quoteId) {
                list[i] = quote;
                return;
            }
        }
        revert("OrderBook: quote not indexed");
    }

    function setOrderStatus(uint256 orderId, OrderStatus status) external onlyRole(WRITER_ROLE) validOrder(orderId) {
        orders[orderId].status = status;
    }

    function setOrderMargin(uint256 orderId, uint256 margin) external onlyRole(WRITER_ROLE) validOrder(orderId) {
        orders[orderId].currentMargin = margin;
    }

    function setBuyerMargin(uint256 orderId, uint256 margin) external onlyRole(WRITER_ROLE) validOrder(orderId) {
        orders[orderId].buyerCurrentMargin = margin;
    }

    function setOrderPrice(uint256 orderId, uint256 price) external onlyRole(WRITER_ROLE) validOrder(orderId) {
        orders[orderId].lastFeedPrice = price;
    }

    function setOrderSettledAt(uint256 orderId, uint256 timestamp) external onlyRole(WRITER_ROLE) validOrder(orderId) {
        orders[orderId].settledAt = timestamp;
    }

    function setOrderMarginCallDeadline(uint256 orderId, uint256 deadline) external onlyRole(WRITER_ROLE) validOrder(orderId) {
        orders[orderId].marginCallDeadline = deadline;
        orders[orderId].marginCallSide = deadline > 0 ? 1 : 0;
    }

    function setOrderMarginCallState(uint256 orderId, uint256 deadline, uint8 side) external onlyRole(WRITER_ROLE) validOrder(orderId) {
        orders[orderId].marginCallDeadline = deadline;
        orders[orderId].marginCallSide = deadline > 0 ? side : 0;
    }

    function setOrderDividend(uint256 orderId, uint256 amount) external onlyRole(WRITER_ROLE) validOrder(orderId) {
        orders[orderId].dividendAmount = amount;
    }

    function setOrderStrikePrice(uint256 orderId, uint256 price) external onlyRole(WRITER_ROLE) validOrder(orderId) {
        orders[orderId].strikePrice = price;
    }

    function setOrderFinalFeedRequestedAt(uint256 orderId, uint256 timestamp) external onlyRole(WRITER_ROLE) validOrder(orderId) {
        orders[orderId].finalFeedRequestedAt = timestamp;
    }

    function setOrderAssetCategory(uint256 orderId, string calldata assetCategory) external onlyRole(WRITER_ROLE) validOrder(orderId) {
        orderAssetCategories[orderId] = assetCategory;
        emit OrderAssetCategorySet(orderId, assetCategory);
    }

    function setOrderPremiumAccounting(
        uint256 orderId,
        uint256 escrowAmount,
        uint256 releasedAmount
    ) external onlyRole(WRITER_ROLE) validOrder(orderId) {
        orders[orderId].premiumEscrowAmount = escrowAmount;
        orders[orderId].premiumReleasedAmount = releasedAmount;
    }

    function addBuyerOrder(address buyer, uint256 orderId) external onlyRole(WRITER_ROLE) validOrder(orderId) {
        buyerOrders[buyer].push(orderId);
    }

    function addSellerOrder(address seller, uint256 orderId) external onlyRole(WRITER_ROLE) validOrder(orderId) {
        sellerOrders[seller].push(orderId);
    }

    function getOrder(uint256 orderId) external view validOrder(orderId) returns (Order memory) {
        return orders[orderId];
    }

    function getOrderAssetCategory(uint256 orderId) external view validOrder(orderId) returns (string memory) {
        return orderAssetCategories[orderId];
    }

    function getQuote(uint256 quoteId) external view returns (Quote memory) {
        require(quoteId > 0 && quoteId < nextQuoteId, "OrderBook: invalid quote");
        return quotes[quoteId];
    }

    function getQuotes(uint256 orderId) external view validOrder(orderId) returns (Quote[] memory) {
        return orderQuotes[orderId];
    }

    function getBuyerOrders(address buyer) external view returns (uint256[] memory) {
        return buyerOrders[buyer];
    }

    function getSellerOrders(address seller) external view returns (uint256[] memory) {
        return sellerOrders[seller];
    }

}
