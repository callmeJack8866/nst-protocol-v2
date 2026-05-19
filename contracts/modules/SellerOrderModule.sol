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
    error NotSeller();
    error NotionalMustBePositive();
    error OrderNotAvailable();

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
        if (p.expiryTimestamp <= block.timestamp) revert ExpiryMustBeInFuture();
        if (p.exerciseDelay < config.minExerciseDelay() || p.exerciseDelay > config.maxExerciseDelay()) revert ExerciseDelayOutOfConfigRange();
        if (p.consecutiveDays > config.maxConsecutiveDays()) revert ConsecutiveDaysExceedsConfigMaximum();
        if (p.arbitrationWindow < config.minArbitrationWindow() || p.arbitrationWindow > config.maxArbitrationWindow()) revert ArbitrationWindowOutOfConfigRange();

        vaultManager.collectFee(actor, address(usdt), config.creationFee(), "creation_fee");
        vaultManager.depositMargin(actor, address(usdt), p.marginAmount);

        Order memory order;
        order.seller = actor;
        order.underlyingName = p.underlyingName;
        order.underlyingCode = p.underlyingCode;
        order.market = p.market;
        order.country = p.country;
        order.refPrice = p.refPrice;
        order.direction = p.direction;
        order.notionalUSDT = p.notionalUSDT;
        order.expiryTimestamp = p.expiryTimestamp;
        order.premiumRate = p.premiumRate;
        order.premiumAmount = (p.notionalUSDT * p.premiumRate) / 10000;
        order.initialMargin = p.marginAmount;
        order.currentMargin = p.marginAmount;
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
        if (actor == order.seller) revert NotSeller();

        order.buyer = actor;
        order.status = OrderStatus.MATCHED;
        order.matchedAt = block.timestamp;

        uint256 tradingFee = (order.notionalUSDT * config.tradingFeeRate()) / 10000;
        if (order.premiumAmount > 0) {
            vaultManager.depositMargin(actor, address(usdt), order.premiumAmount);
            vaultManager.transferMargin(actor, order.seller, address(usdt), order.premiumAmount, "premium_payment");
        }
        vaultManager.collectFee(actor, address(usdt), tradingFee, "trading_fee");
        orderBook.setOrder(orderId, order);
        orderBook.addBuyerOrder(actor, orderId);
    }
}
