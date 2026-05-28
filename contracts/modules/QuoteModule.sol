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

contract QuoteModule is Initializable, AccessControlUpgradeable, ReentrancyGuardUpgradeable, UUPSUpgradeable {
    bytes32 public constant CORE_ROLE = keccak256("CORE_ROLE");

    Config public config;
    OrderBook public orderBook;
    VaultManager public vaultManager;
    IERC20 public usdt;
    ISeatManager public seatManager;

    error ConsecutiveDaysExceedsConfigMaximum();
    error MarginRateBelowConfigMinimum();
    error MarginRateTooLow();
    error MaxActiveQuotesReachedForThisOrder();
    error NotBuyer();
    error NotSeller();
    error OrderNotAcceptingQuotes();
    error OrderExpired();
    error PremiumRateTooHigh();
    error QuoteExpired();
    error QuoteNotActive();
    error InvalidProfitShareRate();
    error SellerAlreadyQuotedThisRFQ();

    uint256 private constant MAX_PROFIT_SHARE_RATE = 10000;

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

    function submitQuote(
        address actor,
        uint256 orderId,
        uint256 premiumRate,
        uint256 marginRate,
        uint256 overnightRateBp,
        uint256 profitShareRate,
        LiquidationRule liquidationRule,
        uint8 consecutiveDays,
        uint8 dailyLimitPercent
    ) external onlyRole(CORE_ROLE) nonReentrant returns (uint256 quoteId) {
        Order memory order = orderBook.getOrder(orderId);
        if (order.status != OrderStatus.RFQ_CREATED && order.status != OrderStatus.QUOTING) revert OrderNotAcceptingQuotes();
        uint256 orderExpiresAt = order.createdAt + config.rfqValidityPeriod();
        if (block.timestamp > orderExpiresAt) revert OrderExpired();
        if (order.sellerType == SellerType.SeatSeller) {
            if (address(seatManager) == address(0) || !seatManager.isValidSeat(actor)) revert NotSeller();
        } else if (order.sellerType == SellerType.DesignatedSeller) {
            if (actor != order.designatedSeller) revert NotSeller();
        }

        Quote[] memory existingQuotes = orderBook.getQuotes(orderId);
        uint256 activeQuoteCount = 0;
        for (uint256 i = 0; i < existingQuotes.length; i++) {
            if (existingQuotes[i].status == QuoteStatus.Active) {
                if (existingQuotes[i].seller == actor && block.timestamp <= existingQuotes[i].expiresAt) {
                    revert SellerAlreadyQuotedThisRFQ();
                }
                activeQuoteCount++;
            }
        }
        if (activeQuoteCount >= config.maxQuotesPerBuyerOrder()) revert MaxActiveQuotesReachedForThisOrder();
        if (consecutiveDays > config.maxConsecutiveDays()) revert ConsecutiveDaysExceedsConfigMaximum();
        if (marginRate < config.minMarginRate()) revert MarginRateBelowConfigMinimum();
        if (premiumRate > order.maxPremiumRate) revert PremiumRateTooHigh();
        if (marginRate < order.minMarginRate) revert MarginRateTooLow();
        if (order.contractStructure != ContractStructure.WinWinStructure && profitShareRate != 0) revert InvalidProfitShareRate();
        if (profitShareRate > MAX_PROFIT_SHARE_RATE) revert InvalidProfitShareRate();

        uint256 premiumAmount = (order.notionalUSDT * premiumRate) / 10000;
        uint256 marginAmount = (order.notionalUSDT * marginRate) / 10000;
        vaultManager.depositMargin(actor, address(usdt), marginAmount);

        Quote memory quote;
        quote.seller = actor;
        quote.sellerType = order.sellerType;
        quote.premiumRate = premiumRate;
        quote.premiumAmount = premiumAmount;
        quote.marginRate = marginRate;
        quote.marginAmount = marginAmount;
        quote.overnightRateBp = overnightRateBp;
        quote.profitShareRate = profitShareRate;
        quote.liquidationRule = liquidationRule;
        quote.consecutiveDays = consecutiveDays;
        quote.dailyLimitPercent = dailyLimitPercent;
        quote.createdAt = block.timestamp;
        quote.expiresAt = orderExpiresAt;
        quote.status = QuoteStatus.Active;

        quoteId = orderBook.createQuote(orderId, quote);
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
        if (block.timestamp > order.createdAt + config.rfqValidityPeriod()) revert OrderExpired();
        if (block.timestamp > quote.expiresAt) revert QuoteExpired();

        order.status = OrderStatus.MATCHED;
        order.seller = quote.seller;
        order.premiumRate = quote.premiumRate;
        order.premiumAmount = quote.premiumAmount;
        order.initialMargin = quote.marginAmount;
        order.currentMargin = quote.marginAmount;
        order.overnightRateBp = quote.overnightRateBp;
        order.profitShareRate = quote.profitShareRate;
        order.liquidationRule = quote.liquidationRule;
        order.consecutiveDays = quote.consecutiveDays;
        order.dailyLimitPercent = quote.dailyLimitPercent;
        order.matchedAt = block.timestamp;

        order.premiumEscrowAmount = quote.premiumAmount;
        if (order.buyerPremiumReserve > quote.premiumAmount) {
            vaultManager.withdrawMargin(actor, address(usdt), order.buyerPremiumReserve - quote.premiumAmount);
        }
        order.buyerPremiumReserve = 0;

        uint256 tradingFee = (order.notionalUSDT * config.tradingFeeRate()) / 10000;
        vaultManager.collectFee(actor, address(usdt), tradingFee, "trading_fee");

        Quote[] memory allQuotes = orderBook.getQuotes(order.orderId);
        for (uint256 i = 0; i < allQuotes.length; i++) {
            if (allQuotes[i].quoteId == quoteId) {
                allQuotes[i].status = QuoteStatus.Accepted;
            } else if (allQuotes[i].status == QuoteStatus.Active) {
                allQuotes[i].status = QuoteStatus.Rejected;
                if (allQuotes[i].marginAmount > 0) {
                    vaultManager.withdrawMargin(allQuotes[i].seller, address(usdt), allQuotes[i].marginAmount);
                }
            }
            orderBook.setQuote(allQuotes[i].quoteId, allQuotes[i]);
        }

        orderBook.setOrder(order.orderId, order);
        orderBook.addSellerOrder(quote.seller, order.orderId);
        return (order.orderId, quote.seller);
    }

    function rejectQuote(address actor, uint256 quoteId) external onlyRole(CORE_ROLE) nonReentrant returns (uint256 orderId) {
        Quote memory quote = orderBook.getQuote(quoteId);
        if (quote.status != QuoteStatus.Active) revert QuoteNotActive();

        Order memory order = orderBook.getOrder(quote.orderId);
        if (actor != order.buyer) revert NotBuyer();
        if (order.status != OrderStatus.RFQ_CREATED && order.status != OrderStatus.QUOTING) revert OrderNotAcceptingQuotes();
        if (block.timestamp > order.createdAt + config.rfqValidityPeriod()) revert OrderExpired();
        if (block.timestamp > quote.expiresAt) revert QuoteExpired();

        quote.status = QuoteStatus.Rejected;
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
}
