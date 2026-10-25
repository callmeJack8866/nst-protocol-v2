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

contract SellerOrderModule is Initializable, AccessControlUpgradeable, ReentrancyGuardUpgradeable, UUPSUpgradeable {
    bytes32 public constant CORE_ROLE = keccak256("CORE_ROLE");

    Config public config;
    OrderBook public orderBook;
    VaultManager public vaultManager;
    IERC20 public usdt;

    error ArbitrationWindowOutOfConfigRange();
    error CannotCancelAfterMatch();
    error ConsecutiveDaysExceedsConfigMaximum();
    error ExerciseDelayOutOfConfigRange();
    error ExpiryMustBeInFuture();
    error MarginAmountBelowConfigMinimum();
    error NotSeller();
    error NotionalMustBePositive();
    error OrderExpired();
    error OrderNotAvailable();
    error UnsupportedSettlementToken();
    error InvalidOptionBuyerMargin();
    error BuyerMarginRateOutOfRange();
    error InvalidBuyerMarginLadder();
    error InvalidProfitShareRate();
    error ActiveSellerOrderAlreadyExists();
    error BuyerMarginCallDeadlineOutOfConfigRange();

    uint256 private constant MIN_STRUCTURED_BUYER_MARGIN_RATE = 500;
    uint256 private constant MAX_BUYER_MARGIN_RATE = 10000;
    uint256 private constant MAX_PROFIT_SHARE_RATE = 10000;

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

    function createSellerOrder(
        address actor,
        NSTModuleTypes.SellerOrderParams calldata p
    ) external onlyRole(CORE_ROLE) nonReentrant returns (uint256 orderId) {
        if (p.notionalUSDT == 0) revert NotionalMustBePositive();
        if (p.settlementToken != address(usdt)) revert UnsupportedSettlementToken();
        if (p.expiryTimestamp <= block.timestamp) revert ExpiryMustBeInFuture();
        uint256 sellerMarginRate = (p.marginAmount * 10000) / p.notionalUSDT;
        if (sellerMarginRate < config.minMarginRate()) revert MarginAmountBelowConfigMinimum();
        if (
            p.exerciseDelay != 0 &&
            (p.exerciseDelay < config.minExerciseDelay() || p.exerciseDelay > config.maxExerciseDelay())
        ) revert ExerciseDelayOutOfConfigRange();
        if (p.consecutiveDays > config.maxConsecutiveDays()) revert ConsecutiveDaysExceedsConfigMaximum();
        if (p.arbitrationWindow < config.minArbitrationWindow() || p.arbitrationWindow > config.maxArbitrationWindow()) revert ArbitrationWindowOutOfConfigRange();
        if (p.contractStructure == ContractStructure.OptionStructure) {
            if (p.buyerMarginRate != 0 || p.buyerMaintenanceMarginRate != 0 || p.buyerLiquidationMarginRate != 0) revert InvalidOptionBuyerMargin();
        } else {
            if (p.buyerMarginRate < MIN_STRUCTURED_BUYER_MARGIN_RATE || p.buyerMarginRate > MAX_BUYER_MARGIN_RATE) revert BuyerMarginRateOutOfRange();
            if (!(p.buyerLiquidationMarginRate < p.buyerMaintenanceMarginRate && p.buyerMaintenanceMarginRate < p.buyerMarginRate)) revert InvalidBuyerMarginLadder();
            if (p.buyerMarginCallDeadline != 0 && (p.buyerMarginCallDeadline < config.minMarginCallDeadline() || p.buyerMarginCallDeadline > config.maxMarginCallDeadline())) revert BuyerMarginCallDeadlineOutOfConfigRange();
        }
        if (p.contractStructure != ContractStructure.WinWinStructure && p.profitShareRate != 0) revert InvalidProfitShareRate();
        if (p.profitShareRate > MAX_PROFIT_SHARE_RATE) revert InvalidProfitShareRate();
        if (_hasActiveSameClassSellerOrder(actor, p)) revert ActiveSellerOrderAlreadyExists();

        vaultManager.collectFee(actor, address(usdt), config.creationFee(), "creation_fee");
        vaultManager.depositMargin(actor, address(usdt), p.marginAmount);

        Order memory order;
        order.seller = actor;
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
        order.premiumRate = p.premiumRate;
        order.premiumAmount = (p.notionalUSDT * p.premiumRate) / 10000;
        order.initialMargin = p.marginAmount;
        order.currentMargin = p.marginAmount;
        order.sellerAdditionalMarginRate = p.sellerAdditionalMarginRate;
        order.sellerMaintenanceMarginRate = p.sellerMaintenanceMarginRate;
        order.sellerLiquidationMarginRate = p.sellerLiquidationMarginRate;
        order.sellerWithdrawableMarginRate = p.sellerWithdrawableMarginRate;
        order.buyerMarginRate = p.buyerMarginRate;
        order.buyerMaintenanceMarginRate = p.buyerMaintenanceMarginRate;
        order.buyerLiquidationMarginRate = p.buyerLiquidationMarginRate;
        order.buyerAdditionalMarginRate = p.buyerAdditionalMarginRate;
        order.buyerMarginCallDeadline = p.buyerMarginCallDeadline;
        order.buyerWithdrawableMarginRate = p.buyerWithdrawableMarginRate;
        order.minMarginRate = sellerMarginRate;
        order.overnightRateBp = p.overnightRateBp;
        order.profitShareRate = p.profitShareRate;
        order.sellerMarginCallDeadline = p.marginCallDeadline;
        order.liquidationRule = p.liquidationRule;
        order.consecutiveDays = p.consecutiveDays;
        order.dailyLimitPercent = p.dailyLimitPercent;
        order.arbitrationWindow = p.arbitrationWindow;
        order.dividendAdjustment = p.dividendAdjustment;
        order.exerciseDelay = p.exerciseDelay;
        order.feedRule = p.feedRule;
        order.status = OrderStatus.RFQ_CREATED;
        order.createdAt = block.timestamp;

        orderId = orderBook.createOrder(order, false);
    }

    function cancelSellerOrder(address actor, uint256 orderId) external onlyRole(CORE_ROLE) nonReentrant {
        Order memory order = orderBook.getOrder(orderId);
        if (order.seller != actor) revert NotSeller();
        if (order.buyer != address(0) || order.status != OrderStatus.RFQ_CREATED) revert CannotCancelAfterMatch();

        uint256 refundAmount = order.currentMargin;
        order.currentMargin = 0;
        order.status = OrderStatus.CANCELLED;
        orderBook.setOrder(orderId, order);
        if (refundAmount > 0) {
            vaultManager.withdrawMargin(actor, address(usdt), refundAmount);
        }
    }

    function acceptSellerOrder(address actor, uint256 orderId) external onlyRole(CORE_ROLE) nonReentrant {
        Order memory order = orderBook.getOrder(orderId);
        if (order.status != OrderStatus.RFQ_CREATED || order.seller == address(0)) revert OrderNotAvailable();
        if (block.timestamp > order.createdAt + config.rfqValidityPeriod()) revert OrderExpired();
        if (actor == order.seller) revert NotSeller();

        order.buyer = actor;
        order.status = OrderStatus.WAITING_INITIAL_FEED;
        // Needed by the initial-feed timeout/refund path. The official trade
        // timestamp is written only after the seller confirms the feed price.
        order.matchedAt = block.timestamp;

        uint256 tradingFee = (order.notionalUSDT * config.tradingFeeRate()) / 10000;
        uint256 buyerMarginAmount = (order.notionalUSDT * order.buyerMarginRate) / 10000;
        if (order.premiumAmount > 0) {
            vaultManager.depositMargin(actor, address(usdt), order.premiumAmount);
            order.premiumEscrowAmount = order.premiumAmount;
        }
        if (buyerMarginAmount > 0) {
            vaultManager.depositMargin(actor, address(usdt), buyerMarginAmount);
            order.buyerInitialMargin = buyerMarginAmount;
            order.buyerCurrentMargin = buyerMarginAmount;
        }
        vaultManager.collectFee(actor, address(usdt), tradingFee, "trading_fee");
        orderBook.setOrder(orderId, order);
        orderBook.addBuyerOrder(actor, orderId);
    }

    function _hasActiveSameClassSellerOrder(address actor, NSTModuleTypes.SellerOrderParams calldata p) internal view returns (bool) {
        bytes32 newAssetKey = _assetKey(p.underlyingCode, p.underlyingName);
        uint256[] memory sellerOrderIds = orderBook.getSellerOrders(actor);
        uint256 validityPeriod = config.rfqValidityPeriod();
        // The index also includes accepted RFQs, appended when they are matched.
        // Do not stop on an expired entry: createdAt is not monotonic here.
        for (uint256 i = 0; i < sellerOrderIds.length; i++) {
            Order memory existing = orderBook.getOrder(sellerOrderIds[i]);
            if (
                existing.seller == actor &&
                existing.buyer == address(0) &&
                existing.status == OrderStatus.RFQ_CREATED &&
                block.timestamp <= existing.createdAt + validityPeriod &&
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
