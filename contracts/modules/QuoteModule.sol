// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/security/ReentrancyGuardUpgradeable.sol";
import "../interfaces/ISeatManager.sol";
import "../libraries/NSTTypes.sol";
import "../storage/OrderBook.sol";
import "../vault/VaultManager.sol";
import "../core/Config.sol";

interface ILockedFeeVault {
    function collectLockedFee(address user, address token, uint256 amount, string calldata feeType) external;
}

contract QuoteModule is Initializable, AccessControlUpgradeable, ReentrancyGuardUpgradeable, UUPSUpgradeable {
    bytes32 public constant CORE_ROLE = keccak256("CORE_ROLE");

    struct QuoteMeta {
        uint256 changedFieldsCount;
        uint256 cancelledAt;
        uint256 buyerProcessedAt;
        bool archivedBySeller;
        uint256 archivedAt;
        uint256 version;
        uint256 changedFieldsMask;
    }

    Config public config;
    OrderBook public orderBook;
    VaultManager public vaultManager;
    IERC20 public usdt;
    ISeatManager public seatManager;
    mapping(uint256 => QuoteMeta) private quoteMeta;

    error ConsecutiveDaysExceedsConfigMaximum();
    error MarginRateBelowConfigMinimum();
    error MarginRateTooLow();
    error MarginCallDeadlineOutOfConfigRange();
    error MaxActiveQuotesReachedForThisOrder();
    error NotBuyer();
    error NotSeller();
    error OrderNotAcceptingQuotes();
    error OrderExpired();
    error PremiumRateTooHigh();
    error OvernightRateTooHigh();
    error QuoteExpired();
    error QuoteNotActive();
    error QuoteStillActive();
    error InvalidProfitShareRate();
    error SellerAlreadyQuotedThisRFQ();
    error SeatCannotTakeOrder();
    error BuyerExecutionRulesAreImmutable();
    error InsufficientBuyerReserve();
    error InitialFeedPriceNotReady();
    error OrderNotPendingSellerConfirmation();

    uint256 private constant MAX_PROFIT_SHARE_RATE = 10000;
    uint256 private constant CHANGED_PREMIUM_RATE = 1 << 0;
    uint256 private constant CHANGED_MARGIN_RATE = 1 << 1;
    uint256 private constant CHANGED_OVERNIGHT_RATE = 1 << 2;
    uint256 private constant CHANGED_PROFIT_SHARE_RATE = 1 << 3;
    uint256 private constant CHANGED_SELLER_ADDITIONAL_MARGIN_RATE = 1 << 4;
    uint256 private constant CHANGED_SELLER_MARGIN_CALL_DEADLINE = 1 << 5;
    uint256 private constant CHANGED_SELLER_MAINTENANCE_MARGIN_RATE = 1 << 6;
    uint256 private constant CHANGED_SELLER_LIQUIDATION_MARGIN_RATE = 1 << 7;
    uint256 private constant CHANGED_SELLER_WITHDRAWABLE_MARGIN_RATE = 1 << 8;
    uint256 private constant CHANGED_LIQUIDATION_RULE = 1 << 9;
    uint256 private constant CHANGED_CONSECUTIVE_DAYS = 1 << 10;
    uint256 private constant CHANGED_DAILY_LIMIT_PERCENT = 1 << 11;

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    function initialize(address _config, address _orderBook, address _vaultManager, address _seatManager, address _usdt, address admin) public initializer {
        __AccessControl_init();
        __ReentrancyGuard_init();
        __UUPSUpgradeable_init();
        config = Config(_config);
        orderBook = OrderBook(_orderBook);
        vaultManager = VaultManager(_vaultManager);
        seatManager = ISeatManager(_seatManager);
        usdt = IERC20(_usdt);
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function _authorizeUpgrade(address) internal override onlyRole(DEFAULT_ADMIN_ROLE) {}

    function _orderExpiresAt(Order memory order) private view returns (uint256) {
        if (order.createdAt == 0) {
            return order.expiryTimestamp;
        }
        uint256 rfqExpiresAt = order.createdAt + config.rfqValidityPeriod();
        if (order.expiryTimestamp > 0 && order.expiryTimestamp < rfqExpiresAt) {
            return order.expiryTimestamp;
        }
        return rfqExpiresAt;
    }

    function _refreshOrderQuoteState(uint256 orderId) private {
        Order memory order = orderBook.getOrder(orderId);
        if (order.status != OrderStatus.QUOTING) return;

        Quote[] memory quotes = orderBook.getQuotes(orderId);
        for (uint256 i = 0; i < quotes.length; i++) {
            if (quotes[i].status == QuoteStatus.Active && block.timestamp <= quotes[i].expiresAt) {
                return;
            }
        }

        order.status = OrderStatus.RFQ_CREATED;
        orderBook.setOrder(orderId, order);
    }

    function submitQuote(
        address actor,
        uint256 orderId,
        uint256 premiumRate,
        uint256 marginRate,
        uint256 overnightRateBp,
        uint256 profitShareRate,
        uint256 /* buyerMarginRate */,
        uint256 /* buyerMaintenanceMarginRate */,
        uint256 /* buyerLiquidationMarginRate */,
        uint256 /* buyerAdditionalMarginRate */,
        uint256 buyerMarginCallDeadline,
        uint256 /* buyerWithdrawableMarginRate */,
        uint256 sellerAdditionalMarginRate,
        uint256 sellerMarginCallDeadline,
        uint256 sellerMaintenanceMarginRate,
        uint256 sellerLiquidationMarginRate,
        uint256 sellerWithdrawableMarginRate,
        LiquidationRule liquidationRule,
        uint8 consecutiveDays,
        uint8 dailyLimitPercent
    ) external onlyRole(CORE_ROLE) nonReentrant returns (uint256 quoteId) {
        Order memory order = orderBook.getOrder(orderId);
        if (order.status != OrderStatus.RFQ_CREATED && order.status != OrderStatus.QUOTING) revert OrderNotAcceptingQuotes();
        uint256 orderExpiresAt = _orderExpiresAt(order);
        uint256 quoteExpiresAt = block.timestamp + config.quoteValidityPeriod();
        if (quoteExpiresAt > orderExpiresAt) quoteExpiresAt = orderExpiresAt;
        if (block.timestamp > orderExpiresAt) revert OrderExpired();
        bool isSeatSeller = order.sellerType == SellerType.SeatSeller;
        if (isSeatSeller) {
            if (address(seatManager) == address(0) || !seatManager.isValidSeat(actor)) revert NotSeller();
            if (!seatManager.canTakeOrder(actor, order.notionalUSDT)) revert SeatCannotTakeOrder();
        } else if (order.sellerType == SellerType.DesignatedSeller) {
            if (actor != order.designatedSeller) revert NotSeller();
        }

        Quote[] memory existingQuotes = orderBook.getQuotes(orderId);
        uint256 activeQuoteCount = 0;
        for (uint256 i = 0; i < existingQuotes.length; i++) {
            if (existingQuotes[i].status == QuoteStatus.Active && block.timestamp <= existingQuotes[i].expiresAt) {
                if (existingQuotes[i].seller == actor) {
                    revert SellerAlreadyQuotedThisRFQ();
                }
                activeQuoteCount++;
            }
        }
        if (activeQuoteCount >= config.maxQuotesPerBuyerOrder()) revert MaxActiveQuotesReachedForThisOrder();
        if (consecutiveDays > config.maxConsecutiveDays()) revert ConsecutiveDaysExceedsConfigMaximum();
        if (!isSeatSeller && sellerMarginCallDeadline != 0 && (sellerMarginCallDeadline < config.minMarginCallDeadline() || sellerMarginCallDeadline > config.maxMarginCallDeadline())) revert MarginCallDeadlineOutOfConfigRange();
        if (!isSeatSeller && marginRate < config.minMarginRate()) revert MarginRateBelowConfigMinimum();
        if (premiumRate > order.maxPremiumRate) revert PremiumRateTooHigh();
        if (order.buyerMaxOvernightRateBp > 0 && overnightRateBp > order.buyerMaxOvernightRateBp) revert OvernightRateTooHigh();
        if (
            liquidationRule != order.liquidationRule ||
            consecutiveDays != order.consecutiveDays ||
            dailyLimitPercent != order.dailyLimitPercent
        ) revert BuyerExecutionRulesAreImmutable();
        if (!isSeatSeller && marginRate < order.minMarginRate) revert MarginRateTooLow();
        if (order.contractStructure != ContractStructure.WinWinStructure && profitShareRate != 0) revert InvalidProfitShareRate();
        if (profitShareRate > MAX_PROFIT_SHARE_RATE) revert InvalidProfitShareRate();
        if (buyerMarginCallDeadline != 0 && (buyerMarginCallDeadline < config.minMarginCallDeadline() || buyerMarginCallDeadline > config.maxMarginCallDeadline())) revert MarginCallDeadlineOutOfConfigRange();

        uint256 premiumAmount = (order.notionalUSDT * premiumRate) / 10000;
        uint256 effectiveMarginRate = isSeatSeller ? 0 : marginRate;
        uint256 marginAmount = isSeatSeller ? 0 : (order.notionalUSDT * marginRate) / 10000;
        uint256 effectiveSellerAdditionalMarginRate = isSeatSeller ? 0 : (sellerAdditionalMarginRate == 0 ? order.sellerAdditionalMarginRate : sellerAdditionalMarginRate);
        uint256 effectiveSellerMarginCallDeadline = isSeatSeller ? 0 : (sellerMarginCallDeadline == 0 ? order.sellerMarginCallDeadline : sellerMarginCallDeadline);
        uint256 effectiveSellerMaintenanceMarginRate = isSeatSeller ? 0 : (sellerMaintenanceMarginRate == 0 ? order.sellerMaintenanceMarginRate : sellerMaintenanceMarginRate);
        uint256 effectiveSellerLiquidationMarginRate = isSeatSeller ? 0 : (sellerLiquidationMarginRate == 0 ? order.sellerLiquidationMarginRate : sellerLiquidationMarginRate);
        uint256 effectiveSellerWithdrawableMarginRate = isSeatSeller ? 0 : (sellerWithdrawableMarginRate == 0 ? order.sellerWithdrawableMarginRate : sellerWithdrawableMarginRate);

        // The quote service fee is paid when the quote is submitted and is
        // intentionally not part of quote.marginAmount. Cancellation, expiry,
        // rejection, or losing to another quote therefore releases only the
        // performance margin while the service fee remains collected.
        vaultManager.collectFee(actor, address(usdt), config.creationFee(), "quote_service_fee");
        if (marginAmount > 0) {
            vaultManager.depositMargin(actor, address(usdt), marginAmount);
        }

        Quote memory quote;
        quote.seller = actor;
        quote.sellerType = order.sellerType;
        quote.premiumRate = premiumRate;
        quote.premiumAmount = premiumAmount;
        quote.marginRate = effectiveMarginRate;
        quote.marginAmount = marginAmount;
        quote.overnightRateBp = overnightRateBp;
        quote.profitShareRate = profitShareRate;
        quote.buyerMarginRate = order.buyerMarginRate;
        quote.buyerMaintenanceMarginRate = order.buyerMaintenanceMarginRate;
        quote.buyerLiquidationMarginRate = order.buyerLiquidationMarginRate;
        quote.buyerAdditionalMarginRate = order.buyerAdditionalMarginRate;
        quote.buyerMarginCallDeadline = order.buyerMarginCallDeadline;
        quote.buyerWithdrawableMarginRate = order.buyerWithdrawableMarginRate;
        quote.sellerAdditionalMarginRate = effectiveSellerAdditionalMarginRate;
        quote.sellerMarginCallDeadline = effectiveSellerMarginCallDeadline;
        quote.sellerMaintenanceMarginRate = effectiveSellerMaintenanceMarginRate;
        quote.sellerLiquidationMarginRate = effectiveSellerLiquidationMarginRate;
        quote.sellerWithdrawableMarginRate = effectiveSellerWithdrawableMarginRate;
        quote.liquidationRule = order.liquidationRule;
        quote.consecutiveDays = order.consecutiveDays;
        quote.dailyLimitPercent = order.dailyLimitPercent;
        quote.createdAt = block.timestamp;
        quote.expiresAt = quoteExpiresAt;
        quote.status = QuoteStatus.Active;

        quoteId = orderBook.createQuote(orderId, quote);
        uint256 changedFieldsMask = _getChangedFieldsMask(
            order,
            premiumRate,
            effectiveMarginRate,
            overnightRateBp,
            profitShareRate,
            effectiveSellerAdditionalMarginRate,
            effectiveSellerMarginCallDeadline,
            effectiveSellerMaintenanceMarginRate,
            effectiveSellerLiquidationMarginRate,
            effectiveSellerWithdrawableMarginRate,
            liquidationRule,
            consecutiveDays,
            dailyLimitPercent
        );
        quoteMeta[quoteId] = QuoteMeta({
            changedFieldsCount: _countChangedBits(changedFieldsMask),
            cancelledAt: 0,
            buyerProcessedAt: 0,
            archivedBySeller: false,
            archivedAt: 0,
            version: 1,
            changedFieldsMask: changedFieldsMask
        });

        if (order.status == OrderStatus.RFQ_CREATED) {
            order.status = OrderStatus.QUOTING;
            orderBook.setOrder(orderId, order);
        }
    }

    function acceptQuote(address actor, uint256 quoteId) external onlyRole(CORE_ROLE) nonReentrant returns (uint256 orderId, address seller) {
        Quote memory quote = orderBook.getQuote(quoteId);
        if (quote.status != QuoteStatus.Active) revert QuoteNotActive();

        Order memory order = orderBook.getOrder(quote.orderId);
        if (actor != order.buyer) revert NotBuyer();
        if (block.timestamp > _orderExpiresAt(order)) revert OrderExpired();
        if (block.timestamp > quote.expiresAt) revert QuoteExpired();

        // Buyer acceptance locks the selected quote and immediately enters the
        // initial-feed phase. The order is not LIVE until the seller confirms
        // the returned anchor price.
        order.status = OrderStatus.WAITING_INITIAL_FEED;
        order.seller = quote.seller;
        order.premiumRate = quote.premiumRate;
        order.premiumAmount = quote.premiumAmount;
        order.initialMargin = quote.marginAmount;
        order.currentMargin = quote.marginAmount;
        order.minMarginRate = quote.marginRate;
        order.overnightRateBp = quote.overnightRateBp;
        order.profitShareRate = quote.profitShareRate;
        order.buyerMarginRate = quote.buyerMarginRate;
        order.buyerMaintenanceMarginRate = quote.buyerMaintenanceMarginRate;
        order.buyerLiquidationMarginRate = quote.buyerLiquidationMarginRate;
        order.buyerAdditionalMarginRate = quote.buyerAdditionalMarginRate;
        order.buyerMarginCallDeadline = quote.buyerMarginCallDeadline;
        order.buyerWithdrawableMarginRate = quote.buyerWithdrawableMarginRate;
        order.sellerAdditionalMarginRate = quote.sellerAdditionalMarginRate;
        order.sellerMarginCallDeadline = quote.sellerMarginCallDeadline;
        order.sellerMaintenanceMarginRate = quote.sellerMaintenanceMarginRate;
        order.sellerLiquidationMarginRate = quote.sellerLiquidationMarginRate;
        order.sellerWithdrawableMarginRate = quote.sellerWithdrawableMarginRate;
        // Reuse matchedAt as the provisional acceptance timestamp until the
        // seller confirms the feed price. The confirmation path overwrites it
        // with the official trade timestamp.
        order.matchedAt = block.timestamp;

        uint256 tradingFee = (order.notionalUSDT * config.tradingFeeRate()) / 10000;
        order.premiumEscrowAmount = quote.premiumAmount;

        // New RFQs reserve both the maximum premium and the trading fee at
        // publication. Legacy RFQs reserved only the maximum premium, so keep
        // the transferFrom fallback for orders created before this upgrade.
        uint256 requiredLockedFunds = quote.premiumAmount + tradingFee;
        if (order.buyerPremiumReserve >= requiredLockedFunds) {
            uint256 reserveRefund = order.buyerPremiumReserve - requiredLockedFunds;
            if (tradingFee > 0) {
                try ILockedFeeVault(address(vaultManager)).collectLockedFee(actor, address(usdt), tradingFee, "trading_fee") {
                } catch {
                    // Compatibility for a VaultManager implementation that has
                    // not yet been upgraded: release and immediately collect
                    // the same amount so the buyer's net debit stays unchanged.
                    vaultManager.withdrawMargin(actor, address(usdt), tradingFee);
                    vaultManager.collectFee(actor, address(usdt), tradingFee, "trading_fee");
                }
            }
            if (reserveRefund > 0) {
                vaultManager.withdrawMargin(actor, address(usdt), reserveRefund);
            }
        } else {
            if (order.buyerPremiumReserve < quote.premiumAmount) revert InsufficientBuyerReserve();
            uint256 premiumRefund = order.buyerPremiumReserve - quote.premiumAmount;
            if (premiumRefund > 0) {
                vaultManager.withdrawMargin(actor, address(usdt), premiumRefund);
            }
            vaultManager.collectFee(actor, address(usdt), tradingFee, "trading_fee");
        }
        order.buyerPremiumReserve = 0;

        Quote[] memory allQuotes = orderBook.getQuotes(order.orderId);
        for (uint256 i = 0; i < allQuotes.length; i++) {
            if (allQuotes[i].quoteId == quoteId) {
                allQuotes[i].status = QuoteStatus.Accepted;
                quoteMeta[allQuotes[i].quoteId].buyerProcessedAt = block.timestamp;
                quoteMeta[allQuotes[i].quoteId].version++;
            } else if (allQuotes[i].status == QuoteStatus.Active) {
                allQuotes[i].status = QuoteStatus.Rejected;
                quoteMeta[allQuotes[i].quoteId].buyerProcessedAt = block.timestamp;
                quoteMeta[allQuotes[i].quoteId].version++;
                if (allQuotes[i].marginAmount > 0) {
                    vaultManager.withdrawMargin(allQuotes[i].seller, address(usdt), allQuotes[i].marginAmount);
                }
            }
            orderBook.setQuote(allQuotes[i].quoteId, allQuotes[i]);
        }

        orderBook.setOrder(order.orderId, order);
        orderBook.addSellerOrder(quote.seller, order.orderId);
        if (quote.sellerType == SellerType.SeatSeller) {
            seatManager.updateExposure(quote.seller, order.notionalUSDT, true);
        }
        return (order.orderId, quote.seller);
    }

    function confirmTradeAfterInitialFeed(address actor, uint256 orderId)
        external
        onlyRole(CORE_ROLE)
        nonReentrant
        returns (address buyer, address seller)
    {
        Order memory order = orderBook.getOrder(orderId);
        if (actor != order.seller) revert NotSeller();
        if (order.status != OrderStatus.MATCHED) revert OrderNotPendingSellerConfirmation();
        if (order.strikePrice == 0 || order.lastFeedPrice == 0) revert InitialFeedPriceNotReady();

        order.status = OrderStatus.LIVE;
        order.matchedAt = block.timestamp;
        orderBook.setOrder(orderId, order);
        return (order.buyer, order.seller);
    }

    function rejectTradeAfterInitialFeed(address actor, uint256 orderId)
        external
        onlyRole(CORE_ROLE)
        nonReentrant
        returns (address buyer, address seller, uint256 buyerRefund, uint256 sellerRefund)
    {
        Order memory order = orderBook.getOrder(orderId);
        if (actor != order.seller) revert NotSeller();
        if (order.status != OrderStatus.MATCHED) revert OrderNotPendingSellerConfirmation();
        if (order.strikePrice == 0 || order.lastFeedPrice == 0) revert InitialFeedPriceNotReady();

        buyer = order.buyer;
        seller = order.seller;
        buyerRefund = order.premiumEscrowAmount + order.buyerCurrentMargin;
        sellerRefund = order.currentMargin;

        order.premiumEscrowAmount = 0;
        order.buyerCurrentMargin = 0;
        order.currentMargin = 0;
        order.status = OrderStatus.CANCELLED;
        order.settledAt = block.timestamp;
        orderBook.setOrder(orderId, order);

        if (buyerRefund > 0) {
            vaultManager.withdrawMargin(buyer, address(usdt), buyerRefund);
        }
        if (sellerRefund > 0) {
            vaultManager.withdrawMargin(seller, address(usdt), sellerRefund);
        }
        if (order.sellerType == SellerType.SeatSeller) {
            seatManager.updateExposure(seller, order.notionalUSDT, false);
        }
    }

    function rejectQuote(address actor, uint256 quoteId) external onlyRole(CORE_ROLE) nonReentrant returns (uint256 orderId) {
        Quote memory quote = orderBook.getQuote(quoteId);
        if (quote.status != QuoteStatus.Active) revert QuoteNotActive();

        Order memory order = orderBook.getOrder(quote.orderId);
        if (actor != order.buyer) revert NotBuyer();
        if (order.status != OrderStatus.RFQ_CREATED && order.status != OrderStatus.QUOTING) revert OrderNotAcceptingQuotes();
        if (block.timestamp > _orderExpiresAt(order)) revert OrderExpired();
        if (block.timestamp > quote.expiresAt) revert QuoteExpired();

        quote.status = QuoteStatus.Rejected;
        quoteMeta[quoteId].buyerProcessedAt = block.timestamp;
        quoteMeta[quoteId].version++;
        orderBook.setQuote(quoteId, quote);
        if (quote.marginAmount > 0) {
            vaultManager.withdrawMargin(quote.seller, address(usdt), quote.marginAmount);
        }

        Quote[] memory allQuotes = orderBook.getQuotes(order.orderId);
        uint256 activeQuoteCount = 0;
        uint256 rejectedQuoteCount = 0;
        for (uint256 i = 0; i < allQuotes.length; i++) {
            if (allQuotes[i].status == QuoteStatus.Active) {
                activeQuoteCount++;
            } else if (allQuotes[i].status == QuoteStatus.Rejected) {
                rejectedQuoteCount++;
            }
        }

        if (activeQuoteCount == 0 && rejectedQuoteCount >= config.maxQuotesPerBuyerOrder()) {
            uint256 buyerRefund = order.buyerPremiumReserve + order.buyerCurrentMargin;
            order.buyerPremiumReserve = 0;
            order.buyerCurrentMargin = 0;
            order.status = OrderStatus.CANCELLED;
            orderBook.setOrder(order.orderId, order);
            if (buyerRefund > 0) {
                vaultManager.withdrawMargin(order.buyer, address(usdt), buyerRefund);
            }
        }

        return order.orderId;
    }

    function cancelQuote(address actor, uint256 quoteId) external onlyRole(CORE_ROLE) nonReentrant returns (uint256 orderId) {
        Quote memory quote = orderBook.getQuote(quoteId);
        if (quote.seller != actor) revert NotSeller();
        if (quote.status != QuoteStatus.Active) revert QuoteNotActive();
        if (block.timestamp > quote.expiresAt) revert QuoteExpired();

        quote.status = QuoteStatus.Cancelled;
        quoteMeta[quoteId].cancelledAt = block.timestamp;
        quoteMeta[quoteId].version++;
        orderBook.setQuote(quoteId, quote);

        if (quote.marginAmount > 0) {
            vaultManager.withdrawMargin(quote.seller, address(usdt), quote.marginAmount);
        }

        _refreshOrderQuoteState(quote.orderId);
        return quote.orderId;
    }

    function archiveQuote(address actor, uint256 quoteId) external onlyRole(CORE_ROLE) nonReentrant returns (uint256 orderId) {
        Quote memory quote = orderBook.getQuote(quoteId);
        if (quote.seller != actor) revert NotSeller();
        if (quoteMeta[quoteId].archivedBySeller) return quote.orderId;

        if (quote.status == QuoteStatus.Active) {
            if (block.timestamp <= quote.expiresAt) revert QuoteStillActive();
            quote.status = QuoteStatus.Expired;
            quoteMeta[quoteId].version++;
            if (quote.marginAmount > 0) {
                vaultManager.withdrawMargin(quote.seller, address(usdt), quote.marginAmount);
            }
        }

        quoteMeta[quoteId].archivedBySeller = true;
        quoteMeta[quoteId].archivedAt = block.timestamp;
        quoteMeta[quoteId].version++;
        orderBook.setQuote(quoteId, quote);
        _refreshOrderQuoteState(quote.orderId);
        return quote.orderId;
    }

    function getQuoteMeta(uint256 quoteId) external view returns (
        uint256 changedFieldsCount,
        uint256 cancelledAt,
        uint256 buyerProcessedAt,
        bool archivedBySeller,
        uint256 archivedAt,
        uint256 version
    ) {
        QuoteMeta memory meta = quoteMeta[quoteId];
        return (
            meta.changedFieldsCount,
            meta.cancelledAt,
            meta.buyerProcessedAt,
            meta.archivedBySeller,
            meta.archivedAt,
            meta.version
        );
    }

    function getQuoteChangedFieldsMask(uint256 quoteId) external view returns (uint256) {
        return quoteMeta[quoteId].changedFieldsMask;
    }

    function _countChangedBits(uint256 mask) private pure returns (uint256 count) {
        while (mask != 0) {
            count += mask & 1;
            mask >>= 1;
        }
    }

    function _getChangedFieldsMask(
        Order memory order,
        uint256 premiumRate,
        uint256 marginRate,
        uint256 overnightRateBp,
        uint256 profitShareRate,
        uint256 sellerAdditionalMarginRate,
        uint256 sellerMarginCallDeadline,
        uint256 sellerMaintenanceMarginRate,
        uint256 sellerLiquidationMarginRate,
        uint256 sellerWithdrawableMarginRate,
        LiquidationRule liquidationRule,
        uint8 consecutiveDays,
        uint8 dailyLimitPercent
    ) private pure returns (uint256 mask) {
        if (order.maxPremiumRate != premiumRate) mask |= CHANGED_PREMIUM_RATE;
        if (order.minMarginRate != marginRate) mask |= CHANGED_MARGIN_RATE;
        if (order.contractStructure == ContractStructure.SpreadStructure && order.buyerMaxOvernightRateBp != overnightRateBp) mask |= CHANGED_OVERNIGHT_RATE;
        if (order.contractStructure == ContractStructure.WinWinStructure && order.profitShareRate != profitShareRate) mask |= CHANGED_PROFIT_SHARE_RATE;
        if (order.sellerAdditionalMarginRate != sellerAdditionalMarginRate) mask |= CHANGED_SELLER_ADDITIONAL_MARGIN_RATE;
        if (order.sellerMarginCallDeadline != sellerMarginCallDeadline) mask |= CHANGED_SELLER_MARGIN_CALL_DEADLINE;
        if (order.sellerMaintenanceMarginRate != sellerMaintenanceMarginRate) mask |= CHANGED_SELLER_MAINTENANCE_MARGIN_RATE;
        if (order.sellerLiquidationMarginRate != sellerLiquidationMarginRate) mask |= CHANGED_SELLER_LIQUIDATION_MARGIN_RATE;
        if (order.sellerWithdrawableMarginRate != sellerWithdrawableMarginRate) mask |= CHANGED_SELLER_WITHDRAWABLE_MARGIN_RATE;
        if (order.liquidationRule != liquidationRule) mask |= CHANGED_LIQUIDATION_RULE;
        if (order.consecutiveDays != consecutiveDays) mask |= CHANGED_CONSECUTIVE_DAYS;
        if (order.dailyLimitPercent != dailyLimitPercent) mask |= CHANGED_DAILY_LIMIT_PERCENT;
    }
}
