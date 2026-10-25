// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/security/ReentrancyGuardUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/security/PausableUpgradeable.sol";
import "../libraries/NSTTypes.sol";

/**
 * @title IOptionsCoreForArbitration
 * @notice OptionsCore interface for ArbitrationModule
 */
interface IOptionsCoreForArbitration {
    function getOrder(uint256 orderId) external view returns (Order memory);
    function updateOrderStatus(uint256 orderId, OrderStatus newStatus) external;
    function updateOrderPrice(uint256 orderId, uint256 newPrice) external;
    function updateOrderSettledAt(uint256 orderId, uint256 timestamp) external;
}

/**
 * @title ArbitrationModule
 * @notice Independent arbitration module - handles price dispute resolution
 * @dev Complements OptionsSettlement dispute workflow (S2.2 / S6.4)
 *      - Fixed arbitration fee 30U, non-refundable, one-time only
 *      - Arbitrators submit independent prices
 *      - Median price determines final result
 */
contract ArbitrationModule is Initializable, AccessControlUpgradeable, ReentrancyGuardUpgradeable, PausableUpgradeable, UUPSUpgradeable {
    // ==================== Custom Errors ====================
    error AlreadyArbitratedOnetimeOnly();
    error AlreadyCompleted();
    error InvalidOrder();
    error NoPricesSubmitted();
    error NotBuyerOrSeller();
    error NotInitiated();
    error OrderNotInPendingSettlement();
    error PriceMustBePositive();
    error WindowClosed();

    // ==================== Role Definitions ====================
    bytes32 public constant ARBITRATOR_ROLE = keccak256("ARBITRATOR_ROLE");
    bytes32 public constant FEED_PROTOCOL_ROLE = keccak256("FEED_PROTOCOL_ROLE");

    // ==================== State Variables ====================
    IOptionsCoreForArbitration public optionsCore;
    address public config;
    address public usdt;

    uint256 public arbitrationFee;   // 30U fixed
    // Arbitration record
    struct ArbitrationRecord {
        uint256 orderId;
        address initiator;
        uint256 fee;
        uint256 originalPrice;
        uint256 newPrice;
        address[] arbitrators;
        uint256[] arbitratorPrices;
        uint256 finalPrice;
        bool completed;
        bool resultChanged;
        uint256 initiatorReward;
        uint256 timestamp;
    }

    mapping(uint256 => ArbitrationRecord) public arbitrations; // orderId => record
    mapping(uint256 => bool) public hasArbitrated;             // orderId => already arbitrated
    uint256 public totalArbitrations;

    // ==================== Events ====================
    event ArbitrationInitiated(
        uint256 indexed orderId,
        address indexed initiator,
        uint256 fee,
        uint256 originalPrice,
        uint256 timestamp
    );

    event ArbitrationResolved(
        uint256 indexed orderId,
        uint256 indexed arbitrationId,
        address initiator,
        uint256 originalPrice,
        uint256 arbitrationPrice,
        bool resultChanged,
        uint256 initiatorReward,
        uint256 timestamp
    );

    event ArbitrationPriceSubmitted(
        uint256 indexed orderId,
        address indexed arbitrator,
        uint256 price,
        uint256 timestamp
    );

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    /**
     * @notice Initialize the arbitration module proxy
     * @param _optionsCore OptionsCore address
     * @param _config Config address
     * @param _usdt USDT address
     * @param _admin Admin address
     */
    function initialize(
        address _optionsCore,
        address _config,
        address _usdt,
        address _admin
    ) public initializer {
        __AccessControl_init();
        __ReentrancyGuard_init();
        __Pausable_init();
        __UUPSUpgradeable_init();

        optionsCore = IOptionsCoreForArbitration(_optionsCore);
        config = _config;
        usdt = _usdt;
        arbitrationFee = 30 ether;

        _grantRole(DEFAULT_ADMIN_ROLE, _admin);
    }

    function _authorizeUpgrade(address) internal override onlyRole(DEFAULT_ADMIN_ROLE) {}

    // ==================== Core Functions ====================

    /**
     * @notice Initiate arbitration for a pending settlement order
     * @dev Requires 30U fee, non-refundable, one-time only per order (S6.4)
     * @param orderId Order ID
     */
    function initiateArbitration(uint256 orderId) external nonReentrant whenNotPaused {
        Order memory order = optionsCore.getOrder(orderId);
        if (order.orderId <= 0) revert InvalidOrder();
        if (order.status != OrderStatus.PENDING_SETTLEMENT) revert OrderNotInPendingSettlement();
        if (msg.sender != order.buyer && msg.sender != order.seller) revert NotBuyerOrSeller();
        if (hasArbitrated[orderId]) revert AlreadyArbitratedOnetimeOnly();

        // Check arbitration window
        if (block.timestamp > order.settledAt + order.arbitrationWindow) revert WindowClosed();

        // Mark as arbitrated (one-time only)
        hasArbitrated[orderId] = true;

        // Create record
        totalArbitrations++;
        ArbitrationRecord storage record = arbitrations[orderId];
        record.orderId = orderId;
        record.initiator = msg.sender;
        record.fee = arbitrationFee;
        record.originalPrice = order.lastFeedPrice;
        record.completed = false;
        record.timestamp = block.timestamp;

        // Update order status to ARBITRATION
        optionsCore.updateOrderStatus(orderId, OrderStatus.ARBITRATION);

        emit ArbitrationInitiated(orderId, msg.sender, arbitrationFee, order.lastFeedPrice, block.timestamp);
    }

    /**
     * @notice Arbitrator submits independent price
     * @param orderId Order ID
     * @param price Arbitrator's price
     */
    function submitArbitrationPrice(uint256 orderId, uint256 price) external onlyRole(ARBITRATOR_ROLE) {
        if (!(hasArbitrated[orderId])) revert NotInitiated();
        ArbitrationRecord storage record = arbitrations[orderId];
        if (record.completed) revert AlreadyCompleted();
        if (price <= 0) revert PriceMustBePositive();

        record.arbitrators.push(msg.sender);
        record.arbitratorPrices.push(price);

        emit ArbitrationPriceSubmitted(orderId, msg.sender, price, block.timestamp);
    }

    /**
     * @notice Resolve arbitration - calculate median price from submitted prices
     * @param orderId Order ID
     */
    function resolveArbitration(uint256 orderId) external onlyRole(DEFAULT_ADMIN_ROLE) nonReentrant {
        ArbitrationRecord storage record = arbitrations[orderId];
        if (!(hasArbitrated[orderId])) revert NotInitiated();
        if (record.completed) revert AlreadyCompleted();
        if (record.arbitratorPrices.length <= 0) revert NoPricesSubmitted();

        // Calculate median price
        uint256 finalPrice = _calculateMedian(record.arbitratorPrices);
        record.finalPrice = finalPrice;
        record.newPrice = finalPrice;
        record.completed = true;

        // Check if result changed
        record.resultChanged = (finalPrice != record.originalPrice);

        // If result changed, initiator gets 50% reward
        if (record.resultChanged) {
            // 30U - platform fee (8U) = 22U remaining
            // 50% to initiator = 11U
            record.initiatorReward = 11 ether;
        }

        // Update order with new price
        optionsCore.updateOrderPrice(orderId, finalPrice);
        optionsCore.updateOrderStatus(orderId, OrderStatus.PENDING_SETTLEMENT);
        optionsCore.updateOrderSettledAt(orderId, block.timestamp);

        emit ArbitrationResolved(
            orderId,
            totalArbitrations,
            record.initiator,
            record.originalPrice,
            finalPrice,
            record.resultChanged,
            record.initiatorReward,
            block.timestamp
        );
    }

    // ==================== Internal Functions ====================

    /**
     * @notice Calculate median price
     * @dev Uses bubble sort for simplicity (small array sizes expected)
     */
    function _calculateMedian(uint256[] storage prices) internal view returns (uint256) {
        uint256 len = prices.length;
        if (len == 1) return prices[0];

        // Copy to memory for sorting
        uint256[] memory sorted = new uint256[](len);
        for (uint256 i = 0; i < len; i++) {
            sorted[i] = prices[i];
        }

        // Bubble sort (suitable for small arrays, gas efficient for <10 elements)
        for (uint256 i = 0; i < len - 1; i++) {
            for (uint256 j = 0; j < len - i - 1; j++) {
                if (sorted[j] > sorted[j + 1]) {
                    uint256 temp = sorted[j];
                    sorted[j] = sorted[j + 1];
                    sorted[j + 1] = temp;
                }
            }
        }

        // Return median
        if (len % 2 == 1) {
            return sorted[len / 2];
        } else {
            return (sorted[len / 2 - 1] + sorted[len / 2]) / 2;
        }
    }

    // ==================== Queries ====================

    /**
     * @notice Get arbitration record
     */
    function getArbitration(uint256 orderId) external view returns (
        address initiator,
        uint256 fee,
        uint256 originalPrice,
        uint256 newPrice,
        bool completed,
        bool resultChanged,
        uint256 initiatorReward,
        uint256 timestamp
    ) {
        ArbitrationRecord storage record = arbitrations[orderId];
        return (
            record.initiator,
            record.fee,
            record.originalPrice,
            record.newPrice,
            record.completed,
            record.resultChanged,
            record.initiatorReward,
            record.timestamp
        );
    }

    /**
     * @notice Get submitted arbitration prices
     */
    function getArbitrationPrices(uint256 orderId) external view returns (
        address[] memory arbitrators,
        uint256[] memory prices
    ) {
        ArbitrationRecord storage record = arbitrations[orderId];
        return (record.arbitrators, record.arbitratorPrices);
    }

    // ==================== Admin ====================

    function setArbitrationFee(uint256 _fee) external onlyRole(DEFAULT_ADMIN_ROLE) {
        arbitrationFee = _fee;
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }
}
