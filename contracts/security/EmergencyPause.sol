// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";

/**
 * @title EmergencyPause
 * @notice Security layer - Emergency pause and circuit breaker
 * @dev Supports global pause or module-level pause (S2.2.4 / S14.4)
 *      Guardian can only pause, cannot withdraw funds or modify parameters
 *      Includes CircuitBreaker auto-fuse capability
 */
contract EmergencyPause is Initializable, AccessControlUpgradeable, UUPSUpgradeable {
    // ==================== Custom Errors ====================
    error AlreadyPaused();
    error ModuleAlreadyPaused();
    error ModuleNotPaused();
    error NotPaused();

    // ==================== Role Definitions ====================
    bytes32 public constant GUARDIAN_ROLE = keccak256("GUARDIAN_ROLE");
    bytes32 public constant DAO_ROLE = keccak256("DAO_ROLE");

    // ==================== State Variables ====================
    bool public globalPaused;

    // Module-level pause
    mapping(string => bool) public modulePaused;
    string[] public pausedModules;

    // ==================== CircuitBreaker Config ====================
    struct CircuitBreakerConfig {
        uint256 threshold;          // Trigger threshold (e.g. max single amount)
        uint256 windowDuration;     // Monitoring window duration
        uint256 maxOpsInWindow;     // Max operations in window
        bool enabled;               // Whether enabled
    }

    mapping(string => CircuitBreakerConfig) public circuitBreakers;

    // Operation counters (for frequency fuse)
    mapping(string => uint256) public opCount;
    mapping(string => uint256) public windowStart;

    // ==================== Events ====================
    event GlobalPaused(address indexed guardian, uint256 timestamp);
    event GlobalUnpaused(address indexed dao, uint256 timestamp);
    event ModulePaused(string indexed moduleName, address indexed guardian, uint256 timestamp);
    event ModuleUnpaused(string indexed moduleName, address indexed dao, uint256 timestamp);
    event CircuitBreakerTriggered(
        string indexed moduleName,
        string reason,
        uint256 currentValue,
        uint256 threshold,
        uint256 timestamp
    );
    event CircuitBreakerConfigured(
        string indexed moduleName,
        uint256 threshold,
        uint256 windowDuration,
        uint256 maxOpsInWindow,
        uint256 timestamp
    );

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    /**
     * @notice Initialize the emergency pause proxy
     * @param _admin Initial admin
     */
    function initialize(address _admin) public initializer {
        __AccessControl_init();
        __UUPSUpgradeable_init();

        _grantRole(DEFAULT_ADMIN_ROLE, _admin);
        _grantRole(DAO_ROLE, _admin);
        _grantRole(GUARDIAN_ROLE, _admin);
    }

    function _authorizeUpgrade(address) internal override onlyRole(DEFAULT_ADMIN_ROLE) {}

    // ==================== Global Pause ====================

    /**
     * @notice Global pause (Guardian can call)
     */
    function pauseGlobal() external onlyRole(GUARDIAN_ROLE) {
        if (globalPaused) revert AlreadyPaused();
        globalPaused = true;
        emit GlobalPaused(msg.sender, block.timestamp);
    }

    /**
     * @notice Global unpause (DAO only)
     */
    function unpauseGlobal() external onlyRole(DAO_ROLE) {
        if (!globalPaused) revert NotPaused();
        globalPaused = false;
        emit GlobalUnpaused(msg.sender, block.timestamp);
    }

    // ==================== Module-level Pause ====================

    /**
     * @notice Pause specified module (Guardian can call)
     * @param moduleName Module name (e.g. "feed", "settlement", "trading")
     */
    function pauseModule(string calldata moduleName) external onlyRole(GUARDIAN_ROLE) {
        if (modulePaused[moduleName]) revert ModuleAlreadyPaused();
        modulePaused[moduleName] = true;
        pausedModules.push(moduleName);
        emit ModulePaused(moduleName, msg.sender, block.timestamp);
    }

    /**
     * @notice Unpause specified module (DAO only)
     * @param moduleName Module name
     */
    function unpauseModule(string calldata moduleName) external onlyRole(DAO_ROLE) {
        if (!modulePaused[moduleName]) revert ModuleNotPaused();
        modulePaused[moduleName] = false;

        // Remove from list
        for (uint256 i = 0; i < pausedModules.length; i++) {
            if (keccak256(bytes(pausedModules[i])) == keccak256(bytes(moduleName))) {
                pausedModules[i] = pausedModules[pausedModules.length - 1];
                pausedModules.pop();
                break;
            }
        }

        emit ModuleUnpaused(moduleName, msg.sender, block.timestamp);
    }

    // ==================== CircuitBreaker ====================

    /**
     * @notice Configure circuit breaker (DAO only)
     * @param moduleName Module name
     * @param threshold Amount threshold
     * @param windowDuration Window duration
     * @param maxOpsInWindow Max operations in window
     */
    function configureCircuitBreaker(
        string calldata moduleName,
        uint256 threshold,
        uint256 windowDuration,
        uint256 maxOpsInWindow
    ) external onlyRole(DAO_ROLE) {
        circuitBreakers[moduleName] = CircuitBreakerConfig({
            threshold: threshold,
            windowDuration: windowDuration,
            maxOpsInWindow: maxOpsInWindow,
            enabled: true
        });

        emit CircuitBreakerConfigured(moduleName, threshold, windowDuration, maxOpsInWindow, block.timestamp);
    }

    /**
     * @notice Check if operation triggers circuit breaker (called by external contracts)
     * @param moduleName Module name
     * @param operationValue Operation amount
     * @return shouldPause Whether to pause
     */
    function checkCircuitBreaker(
        string calldata moduleName,
        uint256 operationValue
    ) external returns (bool shouldPause) {
        CircuitBreakerConfig storage cb = circuitBreakers[moduleName];
        if (!cb.enabled) return false;

        // Check amount threshold
        if (cb.threshold > 0 && operationValue > cb.threshold) {
            modulePaused[moduleName] = true;
            emit CircuitBreakerTriggered(moduleName, "amount_exceeded", operationValue, cb.threshold, block.timestamp);
            return true;
        }

        // Check operation frequency
        if (cb.maxOpsInWindow > 0) {
            if (block.timestamp > windowStart[moduleName] + cb.windowDuration) {
                // Reset window
                windowStart[moduleName] = block.timestamp;
                opCount[moduleName] = 0;
            }

            opCount[moduleName]++;

            if (opCount[moduleName] > cb.maxOpsInWindow) {
                modulePaused[moduleName] = true;
                emit CircuitBreakerTriggered(moduleName, "frequency_exceeded", opCount[moduleName], cb.maxOpsInWindow, block.timestamp);
                return true;
            }
        }

        return false;
    }

    // ==================== Queries ====================

    /**
     * @notice Check if operation is allowed (global + module level)
     */
    function isOperationAllowed(string calldata moduleName) external view returns (bool) {
        return !globalPaused && !modulePaused[moduleName];
    }

    /**
     * @notice Get all paused modules
     */
    function getPausedModules() external view returns (string[] memory) {
        return pausedModules;
    }
}
