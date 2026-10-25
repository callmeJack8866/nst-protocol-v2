// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "../libraries/NSTTypes.sol";
import "../libraries/NSTModuleTypes.sol";
import "../storage/OrderBook.sol";
import "../modules/BuyerRFQModule.sol";
import "../modules/SellerOrderModule.sol";
import "../modules/QuoteModule.sol";
import "../modules/FeedModule.sol";

contract OptionsCore is Initializable, AccessControlUpgradeable, UUPSUpgradeable {
    bytes32 public constant FEED_PROTOCOL_ROLE = keccak256("FEED_PROTOCOL_ROLE");
    bytes32 public constant SETTLEMENT_ROLE = keccak256("SETTLEMENT_ROLE");

    OrderBook public orderBook;
    BuyerRFQModule public buyerRFQModule;
    SellerOrderModule public sellerOrderModule;
    QuoteModule public quoteModule;
    FeedModule public feedModule;

    event OrderCreated(uint256 indexed orderId, address indexed creator, bool isBuyerOrder, uint256 timestamp);
    event QuoteSubmitted(uint256 indexed orderId, uint256 indexed quoteId, address indexed seller, uint256 premiumRate, uint256 timestamp);
    event QuoteRejected(uint256 indexed orderId, uint256 indexed quoteId, address indexed buyer, uint256 timestamp);
    event QuoteCancelled(uint256 indexed orderId, uint256 indexed quoteId, address indexed seller, uint256 timestamp);
    event QuoteArchived(uint256 indexed orderId, uint256 indexed quoteId, address indexed seller, uint256 timestamp);
    event OrderMatched(uint256 indexed orderId, address indexed buyer, address indexed seller, uint256 timestamp);
    event InitialFeedRequired(uint256 indexed orderId, address indexed buyer, address indexed seller, uint256 timestamp);
    event InitialFeedPriceReady(uint256 indexed orderId, uint256 anchorPrice, uint256 timestamp);
    event TradeRejectedAfterInitialFeed(
        uint256 indexed orderId,
        address indexed buyer,
        address indexed seller,
        uint256 buyerRefund,
        uint256 sellerRefund,
        uint256 timestamp
    );
    event OrderCancelled(uint256 indexed orderId, uint256 timestamp);
    event OrderStatusChanged(uint256 indexed orderId, OrderStatus oldStatus, OrderStatus newStatus, uint256 timestamp);

    error InvalidOrderId();
    error InvalidStatus();
    error MaxActiveQuotesReachedForThisOrder();
    error OrderExpired();
    error ActiveBuyerRFQAlreadyExists();
    error ActiveSellerOrderAlreadyExists();
    error SellerAlreadyQuotedThisRFQ();
    error CannotQuoteOwnOrder();
    error CannotAcceptOwnOrder();
    error EmptyAssetCategory();

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    function initialize(
        address _orderBook,
        address _buyerRFQModule,
        address _sellerOrderModule,
        address _quoteModule,
        address _feedModule,
        address admin
    ) public initializer {
        __AccessControl_init();
        __UUPSUpgradeable_init();
        orderBook = OrderBook(_orderBook);
        buyerRFQModule = BuyerRFQModule(_buyerRFQModule);
        sellerOrderModule = SellerOrderModule(_sellerOrderModule);
        quoteModule = QuoteModule(_quoteModule);
        feedModule = FeedModule(_feedModule);
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function _authorizeUpgrade(address) internal override onlyRole(DEFAULT_ADMIN_ROLE) {}

    modifier validOrder(uint256 orderId) {
        if (!(orderId > 0 && orderId < orderBook.nextOrderId())) revert InvalidOrderId();
        _;
    }

    function setModules(
        address _buyerRFQModule,
        address _sellerOrderModule,
        address _quoteModule,
        address _feedModule
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        buyerRFQModule = BuyerRFQModule(_buyerRFQModule);
        sellerOrderModule = SellerOrderModule(_sellerOrderModule);
        quoteModule = QuoteModule(_quoteModule);
        feedModule = FeedModule(_feedModule);
    }

    function createBuyerRFQ(
        string calldata underlyingName,
        string calldata underlyingCode,
        string calldata market,
        string calldata country,
        string calldata refPrice,
        Direction direction,
        uint256 notionalUSDT,
        uint256 expiryTimestamp,
        uint256 maxPremiumRate,
        uint256 buyerMarginRate,
        uint256 buyerMaintenanceMarginRate,
        uint256 buyerLiquidationMarginRate,
        uint256 buyerAdditionalMarginRate,
        uint256 buyerMarginCallDeadline,
        uint256 buyerWithdrawableMarginRate,
        uint256 buyerMaxOvernightRateBp,
        uint256 minMarginRate,
        uint256 sellerAdditionalMarginRate,
        uint256 sellerMarginCallDeadline,
        uint256 sellerMaintenanceMarginRate,
        uint256 sellerLiquidationMarginRate,
        uint256 sellerWithdrawableMarginRate,
        address settlementToken,
        ContractStructure contractStructure,
        SellerType acceptedSellerType,
        address designatedSeller,
        uint256 arbitrationWindow,
        uint256 marginCallDeadline,
        bool dividendAdjustment,
        uint8 exerciseDelay,
        LiquidationRule liquidationRule,
        uint8 consecutiveDays,
        uint8 dailyLimitPercent,
        FeedRule feedRule
    ) external returns (uint256 orderId) {
        NSTModuleTypes.BuyerRFQParams memory p = NSTModuleTypes.BuyerRFQParams({
            underlyingName: underlyingName,
            underlyingCode: underlyingCode,
            market: market,
            country: country,
            refPrice: refPrice,
            settlementToken: settlementToken,
            contractStructure: contractStructure,
            direction: direction,
            notionalUSDT: notionalUSDT,
            expiryTimestamp: expiryTimestamp,
            maxPremiumRate: maxPremiumRate,
            buyerMarginRate: buyerMarginRate,
            buyerMaintenanceMarginRate: buyerMaintenanceMarginRate,
            buyerLiquidationMarginRate: buyerLiquidationMarginRate,
            buyerAdditionalMarginRate: buyerAdditionalMarginRate,
            buyerMarginCallDeadline: buyerMarginCallDeadline,
            buyerWithdrawableMarginRate: buyerWithdrawableMarginRate,
            buyerMaxOvernightRateBp: buyerMaxOvernightRateBp,
            minMarginRate: minMarginRate,
            sellerAdditionalMarginRate: sellerAdditionalMarginRate,
            sellerMarginCallDeadline: sellerMarginCallDeadline,
            sellerMaintenanceMarginRate: sellerMaintenanceMarginRate,
            sellerLiquidationMarginRate: sellerLiquidationMarginRate,
            sellerWithdrawableMarginRate: sellerWithdrawableMarginRate,
            acceptedSellerType: acceptedSellerType,
            designatedSeller: designatedSeller,
            arbitrationWindow: arbitrationWindow,
            marginCallDeadline: marginCallDeadline,
            dividendAdjustment: dividendAdjustment,
            exerciseDelay: exerciseDelay,
            liquidationRule: liquidationRule,
            consecutiveDays: consecutiveDays,
            dailyLimitPercent: dailyLimitPercent,
            feedRule: feedRule
        });
        orderId = buyerRFQModule.createBuyerRFQ(msg.sender, p);
        emit OrderCreated(orderId, msg.sender, true, block.timestamp);
    }

    function createBuyerRFQWithAssetCategory(
        NSTModuleTypes.BuyerRFQParams calldata p,
        string calldata assetCategory
    ) external returns (uint256 orderId) {
        if (bytes(assetCategory).length == 0) revert EmptyAssetCategory();
        orderId = buyerRFQModule.createBuyerRFQ(msg.sender, p);
        orderBook.setOrderAssetCategory(orderId, assetCategory);
        emit OrderCreated(orderId, msg.sender, true, block.timestamp);
    }

    function cancelRFQ(uint256 orderId) external validOrder(orderId) {
        buyerRFQModule.cancelRFQ(msg.sender, orderId);
        emit OrderCancelled(orderId, block.timestamp);
    }

    function createSellerOrder(
        string calldata underlyingName,
        string calldata underlyingCode,
        string calldata market,
        string calldata country,
        string calldata refPrice,
        Direction direction,
        uint256 notionalUSDT,
        uint256 expiryTimestamp,
        uint256 premiumRate,
        uint256 marginAmount,
        uint256 sellerAdditionalMarginRate,
        uint256 sellerMaintenanceMarginRate,
        uint256 sellerLiquidationMarginRate,
        uint256 sellerWithdrawableMarginRate,
        uint256 buyerMarginRate,
        uint256 buyerMaintenanceMarginRate,
        uint256 buyerLiquidationMarginRate,
        uint256 buyerAdditionalMarginRate,
        uint256 buyerMarginCallDeadline,
        uint256 buyerWithdrawableMarginRate,
        uint256 overnightRateBp,
        uint256 profitShareRate,
        address settlementToken,
        ContractStructure contractStructure,
        LiquidationRule liquidationRule,
        uint8 consecutiveDays,
        uint8 dailyLimitPercent,
        uint256 arbitrationWindow,
        uint256 marginCallDeadline,
        bool dividendAdjustment,
        uint8 exerciseDelay,
        FeedRule feedRule
    ) external returns (uint256 orderId) {
        NSTModuleTypes.SellerOrderParams memory p = NSTModuleTypes.SellerOrderParams({
            underlyingName: underlyingName,
            underlyingCode: underlyingCode,
            market: market,
            country: country,
            refPrice: refPrice,
            settlementToken: settlementToken,
            contractStructure: contractStructure,
            direction: direction,
            notionalUSDT: notionalUSDT,
            expiryTimestamp: expiryTimestamp,
            premiumRate: premiumRate,
            marginAmount: marginAmount,
            sellerAdditionalMarginRate: sellerAdditionalMarginRate,
            sellerMaintenanceMarginRate: sellerMaintenanceMarginRate,
            sellerLiquidationMarginRate: sellerLiquidationMarginRate,
            sellerWithdrawableMarginRate: sellerWithdrawableMarginRate,
            buyerMarginRate: buyerMarginRate,
            buyerMaintenanceMarginRate: buyerMaintenanceMarginRate,
            buyerLiquidationMarginRate: buyerLiquidationMarginRate,
            buyerAdditionalMarginRate: buyerAdditionalMarginRate,
            buyerMarginCallDeadline: buyerMarginCallDeadline,
            buyerWithdrawableMarginRate: buyerWithdrawableMarginRate,
            overnightRateBp: overnightRateBp,
            profitShareRate: profitShareRate,
            liquidationRule: liquidationRule,
            consecutiveDays: consecutiveDays,
            dailyLimitPercent: dailyLimitPercent,
            arbitrationWindow: arbitrationWindow,
            marginCallDeadline: marginCallDeadline,
            dividendAdjustment: dividendAdjustment,
            exerciseDelay: exerciseDelay,
            feedRule: feedRule
        });
        orderId = sellerOrderModule.createSellerOrder(msg.sender, p);
        emit OrderCreated(orderId, msg.sender, false, block.timestamp);
    }

    function cancelSellerOrder(uint256 orderId) external validOrder(orderId) {
        sellerOrderModule.cancelSellerOrder(msg.sender, orderId);
        emit OrderCancelled(orderId, block.timestamp);
    }

    function submitQuote(
        uint256 orderId,
        uint256 premiumRate,
        uint256 marginRate,
        uint256 overnightRateBp,
        uint256 profitShareRate,
        uint256 buyerMarginRate,
        uint256 buyerMaintenanceMarginRate,
        uint256 buyerLiquidationMarginRate,
        uint256 buyerAdditionalMarginRate,
        uint256 buyerMarginCallDeadline,
        uint256 buyerWithdrawableMarginRate,
        uint256 sellerAdditionalMarginRate,
        uint256 sellerMarginCallDeadline,
        uint256 sellerMaintenanceMarginRate,
        uint256 sellerLiquidationMarginRate,
        uint256 sellerWithdrawableMarginRate,
        LiquidationRule liquidationRule,
        uint8 consecutiveDays,
        uint8 dailyLimitPercent
    ) external validOrder(orderId) returns (uint256 quoteId) {
        Order memory order = orderBook.getOrder(orderId);
        if (msg.sender == order.buyer) revert CannotQuoteOwnOrder();

        quoteId = quoteModule.submitQuote(
            msg.sender,
            orderId,
            premiumRate,
            marginRate,
            overnightRateBp,
            profitShareRate,
            buyerMarginRate,
            buyerMaintenanceMarginRate,
            buyerLiquidationMarginRate,
            buyerAdditionalMarginRate,
            buyerMarginCallDeadline,
            buyerWithdrawableMarginRate,
            sellerAdditionalMarginRate,
            sellerMarginCallDeadline,
            sellerMaintenanceMarginRate,
            sellerLiquidationMarginRate,
            sellerWithdrawableMarginRate,
            liquidationRule,
            consecutiveDays,
            dailyLimitPercent
        );
        emit QuoteSubmitted(orderId, quoteId, msg.sender, premiumRate, block.timestamp);
    }

    function acceptQuote(uint256 quoteId) external {
        (uint256 orderId, address seller) = quoteModule.acceptQuote(msg.sender, quoteId);
        emit InitialFeedRequired(orderId, msg.sender, seller, block.timestamp);
    }

    function rejectQuote(uint256 quoteId) external {
        uint256 orderId = quoteModule.rejectQuote(msg.sender, quoteId);
        emit QuoteRejected(orderId, quoteId, msg.sender, block.timestamp);
    }

    function cancelQuote(uint256 quoteId) external {
        uint256 orderId = quoteModule.cancelQuote(msg.sender, quoteId);
        emit QuoteCancelled(orderId, quoteId, msg.sender, block.timestamp);
    }

    function archiveQuote(uint256 quoteId) external {
        uint256 orderId = quoteModule.archiveQuote(msg.sender, quoteId);
        emit QuoteArchived(orderId, quoteId, msg.sender, block.timestamp);
    }

    function acceptSellerOrder(uint256 orderId) external validOrder(orderId) {
        Order memory orderBefore = orderBook.getOrder(orderId);
        if (msg.sender == orderBefore.seller) revert CannotAcceptOwnOrder();

        sellerOrderModule.acceptSellerOrder(msg.sender, orderId);
        emit InitialFeedRequired(orderId, msg.sender, orderBefore.seller, block.timestamp);
    }

    function confirmTradeAfterInitialFeed(uint256 orderId) external validOrder(orderId) {
        OrderStatus oldStatus = orderBook.getOrder(orderId).status;
        (address buyer, address seller) = quoteModule.confirmTradeAfterInitialFeed(msg.sender, orderId);
        emit OrderStatusChanged(orderId, oldStatus, OrderStatus.LIVE, block.timestamp);
        emit OrderMatched(orderId, buyer, seller, block.timestamp);
    }

    function getInitialWindowDeadlines(uint256 orderId) external view returns (uint256 feedDeadline, uint256 confirmationDeadline) {
        return quoteModule.getInitialWindowDeadlines(orderId);
    }

    function cancelInitialWindowTimeout(uint256 orderId) external {
        // QuoteModule rejects every non-pending order, including missing IDs.
        OrderStatus oldStatus = quoteModule.cancelInitialWindowTimeout(orderId);
        emit OrderStatusChanged(orderId, oldStatus, OrderStatus.CANCELLED, block.timestamp);
    }

    function rejectTradeAfterInitialFeed(uint256 orderId) external validOrder(orderId) {
        OrderStatus oldStatus = orderBook.getOrder(orderId).status;
        (address buyer, address seller, uint256 buyerRefund, uint256 sellerRefund, OrderStatus newStatus) =
            quoteModule.rejectTradeAfterInitialFeed(msg.sender, orderId);
        emit OrderStatusChanged(orderId, oldStatus, newStatus, block.timestamp);
        emit TradeRejectedAfterInitialFeed(
            orderId,
            buyer,
            seller,
            buyerRefund,
            sellerRefund,
            block.timestamp
        );
    }

    function processFeedCallback(uint256 orderId, FeedType feedType, uint256 finalPrice) external validOrder(orderId) onlyRole(FEED_PROTOCOL_ROLE) {
        OrderStatus oldStatus = orderBook.getOrder(orderId).status;
        if (feedType == FeedType.Initial) quoteModule.advanceInitialWindow(orderId, true);
        feedModule.processFeedCallback(orderId, feedType, finalPrice);
        OrderStatus newStatus = orderBook.getOrder(orderId).status;
        if (oldStatus != newStatus) {
            emit OrderStatusChanged(orderId, oldStatus, newStatus, block.timestamp);
        }
        if (feedType == FeedType.Initial && newStatus == OrderStatus.MATCHED) {
            emit InitialFeedPriceReady(orderId, finalPrice, block.timestamp);
        }
    }

    function onFeedRequested(uint256 orderId, FeedType feedType) external validOrder(orderId) onlyRole(FEED_PROTOCOL_ROLE) {
        Order memory order = orderBook.getOrder(orderId);
        OrderStatus oldStatus = order.status;
        if (feedType == FeedType.Initial) {
            if (order.status != OrderStatus.MATCHED && order.status != OrderStatus.WAITING_INITIAL_FEED) revert InvalidStatus();
            quoteModule.advanceInitialWindow(orderId, false);
            order.status = OrderStatus.WAITING_INITIAL_FEED;
        } else if (feedType == FeedType.Final) {
            if (order.status != OrderStatus.LIVE && order.status != OrderStatus.WAITING_FINAL_FEED) revert InvalidStatus();
            order.status = OrderStatus.WAITING_FINAL_FEED;
            order.finalFeedRequestedAt = block.timestamp;
        } else if (feedType == FeedType.Dynamic) {
            if (order.status != OrderStatus.LIVE) revert InvalidStatus();
        } else if (feedType == FeedType.Arbitration) {
            if (order.status != OrderStatus.ARBITRATION) revert InvalidStatus();
        }
        orderBook.setOrder(orderId, order);
        if (oldStatus != order.status) {
            emit OrderStatusChanged(orderId, oldStatus, order.status, block.timestamp);
        }
    }

    function onFeedFailed(uint256 orderId, FeedType feedType, string calldata) external validOrder(orderId) onlyRole(FEED_PROTOCOL_ROLE) {
        Order memory order = orderBook.getOrder(orderId);
        OrderStatus oldStatus = order.status;

        if (feedType == FeedType.Initial) {
            if (order.status != OrderStatus.WAITING_INITIAL_FEED && order.status != OrderStatus.MATCHED) revert InvalidStatus();
            // A delayed failure from another request must not undo a ready price.
            if (order.strikePrice != 0) revert InvalidStatus();
            (address buyer, address seller, uint256 buyerRefund, uint256 sellerRefund, OrderStatus newStatus) =
                quoteModule.failTradeAfterInitialFeed(orderId);
            emit OrderStatusChanged(orderId, oldStatus, newStatus, block.timestamp);
            emit TradeRejectedAfterInitialFeed(orderId, buyer, seller, buyerRefund, sellerRefund, block.timestamp);
            return;
        } else if (feedType == FeedType.Final) {
            if (order.status == OrderStatus.WAITING_FINAL_FEED) {
                order.status = OrderStatus.LIVE;
                order.finalFeedRequestedAt = 0;
            }
        } else if (feedType == FeedType.Dynamic) {
            if (order.status != OrderStatus.LIVE) revert InvalidStatus();
        } else if (feedType == FeedType.Arbitration) {
            if (order.status != OrderStatus.ARBITRATION) revert InvalidStatus();
        }

        if (oldStatus != order.status) {
            orderBook.setOrder(orderId, order);
            emit OrderStatusChanged(orderId, oldStatus, order.status, block.timestamp);
        }
    }

    function updateOrderStatus(uint256 orderId, OrderStatus newStatus) external validOrder(orderId) onlyRole(SETTLEMENT_ROLE) {
        orderBook.setOrderStatus(orderId, newStatus);
    }

    function updateOrderMargin(uint256 orderId, uint256 newMargin) external validOrder(orderId) onlyRole(SETTLEMENT_ROLE) {
        orderBook.setOrderMargin(orderId, newMargin);
    }

    function updateBuyerMargin(uint256 orderId, uint256 newMargin) external validOrder(orderId) onlyRole(SETTLEMENT_ROLE) {
        orderBook.setBuyerMargin(orderId, newMargin);
    }

    function updateOrderPrice(uint256 orderId, uint256 newPrice) external validOrder(orderId) onlyRole(SETTLEMENT_ROLE) {
        orderBook.setOrderPrice(orderId, newPrice);
    }

    function updateOrderSettledAt(uint256 orderId, uint256 timestamp) external validOrder(orderId) onlyRole(SETTLEMENT_ROLE) {
        orderBook.setOrderSettledAt(orderId, timestamp);
    }

    function updateOrderMarginCallDeadline(uint256 orderId, uint256 deadline) external validOrder(orderId) onlyRole(SETTLEMENT_ROLE) {
        orderBook.setOrderMarginCallDeadline(orderId, deadline);
    }

    function updateOrderMarginCallState(uint256 orderId, uint256 deadline, uint8 side) external validOrder(orderId) onlyRole(SETTLEMENT_ROLE) {
        orderBook.setOrderMarginCallState(orderId, deadline, side);
    }

    function updateOrderDividend(uint256 orderId, uint256 amount) external validOrder(orderId) onlyRole(SETTLEMENT_ROLE) {
        orderBook.setOrderDividend(orderId, amount);
    }

    function updateOrderStrikePrice(uint256 orderId, uint256 price) external validOrder(orderId) onlyRole(SETTLEMENT_ROLE) {
        orderBook.setOrderStrikePrice(orderId, price);
    }

    function updateOrderFinalFeedRequestedAt(uint256 orderId, uint256 timestamp) external validOrder(orderId) onlyRole(SETTLEMENT_ROLE) {
        orderBook.setOrderFinalFeedRequestedAt(orderId, timestamp);
    }

    function updateOrderPremiumAccounting(
        uint256 orderId,
        uint256 escrowAmount,
        uint256 releasedAmount
    ) external validOrder(orderId) onlyRole(SETTLEMENT_ROLE) {
        orderBook.setOrderPremiumAccounting(orderId, escrowAmount, releasedAmount);
    }

    function getOrder(uint256 orderId) external view returns (Order memory) {
        return orderBook.getOrder(orderId);
    }

    function getOrderWithAssetCategory(uint256 orderId) external view returns (Order memory order, string memory assetCategory) {
        order = orderBook.getOrder(orderId);
        assetCategory = orderBook.getOrderAssetCategory(orderId);
    }

    function getOrderAssetCategory(uint256 orderId) external view returns (string memory) {
        return orderBook.getOrderAssetCategory(orderId);
    }

    function getQuotes(uint256 orderId) external view returns (Quote[] memory) {
        return orderBook.getQuotes(orderId);
    }

    function getQuoteMeta(uint256 quoteId) external view returns (
        uint256 changedFieldsCount,
        uint256 cancelledAt,
        uint256 buyerProcessedAt,
        bool archivedBySeller,
        uint256 archivedAt,
        uint256 version
    ) {
        return quoteModule.getQuoteMeta(quoteId);
    }

    function getQuoteChangedFieldsMask(uint256 quoteId) external view returns (uint256) {
        return quoteModule.getQuoteChangedFieldsMask(quoteId);
    }

    function getBuyerOrders(address buyer) external view returns (uint256[] memory) {
        return orderBook.getBuyerOrders(buyer);
    }

    function getSellerOrders(address seller) external view returns (uint256[] memory) {
        return orderBook.getSellerOrders(seller);
    }

    function nextOrderId() external view returns (uint256) {
        return orderBook.nextOrderId();
    }

    function nextQuoteId() external view returns (uint256) {
        return orderBook.nextQuoteId();
    }
}
