// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/security/ReentrancyGuardUpgradeable.sol";
import "../libraries/NSTTypes.sol";
import "../libraries/NSTModuleTypes.sol";
import "../storage/OrderBook.sol";
import "../vault/VaultManager.sol";
import "../core/Config.sol";

contract BuyerRFQModule is Initializable, AccessControlUpgradeable, ReentrancyGuardUpgradeable, UUPSUpgradeable {
    bytes32 public constant CORE_ROLE = keccak256("CORE_ROLE");

    Config public config;
    OrderBook public orderBook;
    VaultManager public vaultManager;
    IERC20 public usdt;

    error ArbitrationWindowOutOfConfigRange();
    error CannotCancelAfterMatch();
    error ConsecutiveDaysExceedsConfigMaximum();
    error ExpiryMustBeInFuture();
    error ExerciseDelayOutOfConfigRange();
    error MarginCallDeadlineOutOfConfigRange();
    error MinMarginRateBelowConfigMinimum();
    error NotBuyer();
    error NotionalMustBePositive();
    error UnsupportedSettlementToken();
    error InvalidOptionBuyerMargin();
    error BuyerMarginRateOutOfRange();
    error InvalidBuyerMarginLadder();
    error ActiveBuyerRFQAlreadyExists();

    uint256 private constant MIN_STRUCTURED_BUYER_MARGIN_RATE = 500;
    uint256 private constant MAX_BUYER_MARGIN_RATE = 10000;

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    function initialize(address _config, address _orderBook, address _vaultManager, address _usdt, address admin) public initializer {
        __AccessControl_init();
        __ReentrancyGuard_init();
        __UUPSUpgradeable_init();
        config = Config(_config);
        orderBook = OrderBook(_orderBook);
        vaultManager = VaultManager(_vaultManager);
        usdt = IERC20(_usdt);
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function _authorizeUpgrade(address) internal override onlyRole(DEFAULT_ADMIN_ROLE) {}

    function createBuyerRFQ(
        address actor,
        NSTModuleTypes.BuyerRFQParams calldata p
    ) external onlyRole(CORE_ROLE) nonReentrant returns (uint256 orderId) {
        if (p.notionalUSDT == 0) revert NotionalMustBePositive();
        if (p.settlementToken != address(usdt)) revert UnsupportedSettlementToken();
        if (p.expiryTimestamp <= block.timestamp) revert ExpiryMustBeInFuture();
        if (p.minMarginRate < config.minMarginRate()) revert MinMarginRateBelowConfigMinimum();
        if (p.arbitrationWindow < config.minArbitrationWindow() || p.arbitrationWindow > config.maxArbitrationWindow()) revert ArbitrationWindowOutOfConfigRange();
        if (p.marginCallDeadline < config.minMarginCallDeadline() || p.marginCallDeadline > config.maxMarginCallDeadline()) revert MarginCallDeadlineOutOfConfigRange();
        if (
            p.exerciseDelay != 0 &&
            (p.exerciseDelay < config.minExerciseDelay() || p.exerciseDelay > config.maxExerciseDelay())
        ) revert ExerciseDelayOutOfConfigRange();
        if (p.consecutiveDays > config.maxConsecutiveDays()) revert ConsecutiveDaysExceedsConfigMaximum();
        if (p.contractStructure == ContractStructure.OptionStructure) {
            if (p.buyerMarginRate != 0 || p.buyerMaintenanceMarginRate != 0 || p.buyerLiquidationMarginRate != 0) revert InvalidOptionBuyerMargin();
        } else {
            if (p.buyerMarginRate < MIN_STRUCTURED_BUYER_MARGIN_RATE || p.buyerMarginRate > MAX_BUYER_MARGIN_RATE) revert BuyerMarginRateOutOfRange();
            if (!(p.buyerLiquidationMarginRate < p.buyerMaintenanceMarginRate && p.buyerMaintenanceMarginRate < p.buyerMarginRate)) revert InvalidBuyerMarginLadder();
        }
        if (_hasActiveSameClassRFQ(actor, p)) revert ActiveBuyerRFQAlreadyExists();

        uint256 maxPremiumAmount = (p.notionalUSDT * p.maxPremiumRate) / 10000;
        uint256 tradingFeeReserve = (p.notionalUSDT * config.tradingFeeRate()) / 10000;
        uint256 buyerPremiumReserve = maxPremiumAmount + tradingFeeReserve;
        uint256 buyerMarginAmount = (p.notionalUSDT * p.buyerMarginRate) / 10000;

        vaultManager.collectFee(actor, address(usdt), config.creationFee(), "creation_fee");
        if (buyerPremiumReserve > 0) {
            vaultManager.depositMargin(actor, address(usdt), buyerPremiumReserve);
        }
        if (buyerMarginAmount > 0) {
            vaultManager.depositMargin(actor, address(usdt), buyerMarginAmount);
        }

        Order memory order;
        order.buyer = actor;
        order.underlyingName = p.underlyingName;
        order.underlyingCode = p.underlyingCode;
        order.market = p.market;
        order.country = p.country;
        order.refPrice = p.refPrice;
        order.settlementToken = p.settlementToken;
        order.contractStructure = p.contractStructure;
        order.direction = p.direction;
        order.notionalUSDT = p.notionalUSDT;
        order.expiryTimestamp = p.expiryTimestamp;
        order.maxPremiumRate = p.maxPremiumRate;
        order.buyerMarginRate = p.buyerMarginRate;
        order.buyerPremiumReserve = buyerPremiumReserve;
        order.buyerInitialMargin = buyerMarginAmount;
        order.buyerCurrentMargin = buyerMarginAmount;
        order.buyerMaintenanceMarginRate = p.buyerMaintenanceMarginRate;
        order.buyerLiquidationMarginRate = p.buyerLiquidationMarginRate;
        order.buyerAdditionalMarginRate = p.buyerAdditionalMarginRate;
        order.buyerMarginCallDeadline = p.buyerMarginCallDeadline;
        order.buyerWithdrawableMarginRate = p.buyerWithdrawableMarginRate;
        order.buyerMaxOvernightRateBp = p.buyerMaxOvernightRateBp;
        order.minMarginRate = p.minMarginRate;
        order.sellerAdditionalMarginRate = p.sellerAdditionalMarginRate;
        order.sellerMarginCallDeadline = p.sellerMarginCallDeadline;
        order.sellerMaintenanceMarginRate = p.sellerMaintenanceMarginRate;
        order.sellerLiquidationMarginRate = p.sellerLiquidationMarginRate;
        order.sellerWithdrawableMarginRate = p.sellerWithdrawableMarginRate;
        order.sellerType = p.acceptedSellerType;
        order.designatedSeller = p.designatedSeller;
        order.arbitrationWindow = p.arbitrationWindow;
        order.marginCallDeadline = 0;
        order.dividendAdjustment = p.dividendAdjustment;
        order.exerciseDelay = p.exerciseDelay;
        order.liquidationRule = p.liquidationRule;
        order.consecutiveDays = p.consecutiveDays;
        order.dailyLimitPercent = p.dailyLimitPercent;
        order.feedRule = p.feedRule;
        order.status = OrderStatus.RFQ_CREATED;
        order.createdAt = block.timestamp;

        orderId = orderBook.createOrder(order, true);
    }

    function cancelRFQ(address actor, uint256 orderId) external onlyRole(CORE_ROLE) nonReentrant {
        Order memory order = orderBook.getOrder(orderId);
        if (actor != order.buyer) revert NotBuyer();
        if (order.status != OrderStatus.RFQ_CREATED && order.status != OrderStatus.QUOTING) revert CannotCancelAfterMatch();

        if (order.status == OrderStatus.QUOTING) {
            Quote[] memory allQuotes = orderBook.getQuotes(orderId);
            for (uint256 i = 0; i < allQuotes.length; i++) {
                if (allQuotes[i].status == QuoteStatus.Active && allQuotes[i].marginAmount > 0) {
                    Quote memory quote = allQuotes[i];
                    quote.status = QuoteStatus.Expired;
                    orderBook.setQuote(quote.quoteId, quote);
                    vaultManager.withdrawMargin(quote.seller, address(usdt), quote.marginAmount);
                }
            }
        }

        uint256 buyerRefund = order.buyerPremiumReserve + order.buyerCurrentMargin;
        order.buyerPremiumReserve = 0;
        order.buyerCurrentMargin = 0;
        order.status = OrderStatus.CANCELLED;
        orderBook.setOrder(orderId, order);
        if (buyerRefund > 0) {
            vaultManager.withdrawMargin(order.buyer, address(usdt), buyerRefund);
        }
    }

    function _hasActiveSameClassRFQ(address actor, NSTModuleTypes.BuyerRFQParams calldata p) internal view returns (bool) {
        bytes32 newAssetKey = _assetKey(p.underlyingCode, p.underlyingName);
        uint256[] memory buyerOrderIds = orderBook.getBuyerOrders(actor);
        uint256 validityPeriod = config.rfqValidityPeriod();

        // Buyer order ids are appended chronologically. Checking only this buyer's
        // recent orders avoids an unbounded scan of the entire global order book.
        for (uint256 i = buyerOrderIds.length; i > 0; i--) {
            Order memory existing = orderBook.getOrder(buyerOrderIds[i - 1]);
            if (existing.createdAt == 0 || block.timestamp > existing.createdAt + validityPeriod) {
                break;
            }
            if (
                existing.buyer == actor &&
                existing.seller == address(0) &&
                (existing.status == OrderStatus.RFQ_CREATED || existing.status == OrderStatus.QUOTING) &&
                existing.contractStructure == p.contractStructure &&
                existing.direction == p.direction &&
                _assetKey(existing.underlyingCode, existing.underlyingName) == newAssetKey
            ) {
                return true;
            }
        }
        return false;
    }

    function _assetKey(string memory code, string memory name) internal pure returns (bytes32) {
        return bytes(code).length > 0 ? keccak256(bytes(code)) : keccak256(bytes(name));
    }
}
