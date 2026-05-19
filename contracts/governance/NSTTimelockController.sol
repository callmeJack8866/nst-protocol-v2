// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";

/**
 * @title NSTTimelockController
 * @notice ????????? ??????? * @dev ?ï¿?????????????????MIN_DELAY (24h) ??????????? *      ??????????????ï¿???ï¿????????? Timelock
 */
contract NSTTimelockController is Initializable, AccessControlUpgradeable, UUPSUpgradeable {
    // ==================== Custom Errors ====================
    error AlreadyCancelled();
    error AlreadyExecuted();
    error CallerMustBeTimelockItself();
    error DelayBelowMinimum24h();
    error ExecutionFailed();
    error NotReadyYet();
    error OperationAlreadyScheduled();
    error OperationWasCancelled();
    error OperationNotScheduled();

    // ==================== Role Definitions ====================
    bytes32 public constant PROPOSER_ROLE = keccak256("PROPOSER_ROLE");
    bytes32 public constant EXECUTOR_ROLE = keccak256("EXECUTOR_ROLE");
    bytes32 public constant CANCELLER_ROLE = keccak256("CANCELLER_ROLE");

    // ==================== ??? ====================
    uint256 public constant MIN_DELAY = 24 hours;  // ?ï¿?????24h???.2.1??
    // ==================== ??ï¿????====================
    uint256 public delay;

    struct TimelockOp {
        address target;
        uint256 value;
        bytes data;
        uint256 readyTimestamp;
        bool executed;
        bool cancelled;
    }

    mapping(bytes32 => TimelockOp) public operations;
    uint256 public operationCount;

    // ==================== ??? ====================
    event OperationScheduled(
        bytes32 indexed operationId,
        address indexed target,
        uint256 value,
        bytes data,
        uint256 readyTimestamp,
        uint256 timestamp
    );

    event OperationExecuted(
        bytes32 indexed operationId,
        address indexed target,
        uint256 timestamp
    );

    event OperationCancelled(
        bytes32 indexed operationId,
        uint256 timestamp
    );

    event DelayUpdated(
        uint256 oldDelay,
        uint256 newDelay,
        uint256 timestamp
    );

    /**
     * @notice ??ï¿????     * @param _delay ??????????????>= MIN_DELAY??     * @param _admin ????$???     * @param _proposers ????????     * @param _executors ????????     */
    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    function initialize(
        uint256 _delay,
        address _admin,
        address[] memory _proposers,
        address[] memory _executors
    ) public initializer {
        __AccessControl_init();
        __UUPSUpgradeable_init();

        if (_delay < MIN_DELAY) revert DelayBelowMinimum24h();

        delay = _delay;

        _grantRole(DEFAULT_ADMIN_ROLE, _admin);
        _grantRole(CANCELLER_ROLE, _admin);

        for (uint256 i = 0; i < _proposers.length; i++) {
            _grantRole(PROPOSER_ROLE, _proposers[i]);
        }
        for (uint256 i = 0; i < _executors.length; i++) {
            _grantRole(EXECUTOR_ROLE, _executors[i]);
        }
    }

    function _authorizeUpgrade(address) internal override onlyRole(DEFAULT_ADMIN_ROLE) {}

    // ==================== ?????? ====================

    /**
     * @notice ?????? ID
     */
    function hashOperation(
        address target,
        uint256 value,
        bytes calldata data,
        uint256 salt
    ) public pure returns (bytes32) {
        return keccak256(abi.encode(target, value, data, salt));
    }

    /**
     * @notice ??????????????ï¿?????
     * @param target ?????????
     * @param value ETH ???
     * @param data ??????
     * @param salt ??ï¿????????
     */
    function schedule(
        address target,
        uint256 value,
        bytes calldata data,
        uint256 salt
    ) external onlyRole(PROPOSER_ROLE) returns (bytes32 operationId) {
        operationId = hashOperation(target, value, data, salt);
        if (operations[operationId].readyTimestamp != 0) revert OperationAlreadyScheduled();

        uint256 readyTimestamp = block.timestamp + delay;

        operations[operationId] = TimelockOp({
            target: target,
            value: value,
            data: data,
            readyTimestamp: readyTimestamp,
            executed: false,
            cancelled: false
        });

        operationCount++;

        emit OperationScheduled(operationId, target, value, data, readyTimestamp, block.timestamp);
    }

    /**
     * @notice ?????????????????ï¿?????
     * @param operationId ??? ID
     */
    function execute(bytes32 operationId) external payable onlyRole(EXECUTOR_ROLE) {
        TimelockOp storage op = operations[operationId];
        if (op.readyTimestamp <= 0) revert OperationNotScheduled();
        if (op.executed) revert AlreadyExecuted();
        if (op.cancelled) revert OperationWasCancelled();
        if (block.timestamp < op.readyTimestamp) revert NotReadyYet();

        op.executed = true;

        (bool success, bytes memory returnData) = op.target.call{value: op.value}(op.data);
        require(success, string(abi.encodePacked("Timelock: execution failed - ", returnData)));

        emit OperationExecuted(operationId, op.target, block.timestamp);
    }

    /**
     * @notice ?????????????????ï¿?????
     * @param operationId ??? ID
     */
    function cancel(bytes32 operationId) external onlyRole(CANCELLER_ROLE) {
        TimelockOp storage op = operations[operationId];
        if (op.readyTimestamp <= 0) revert OperationNotScheduled();
        if (op.executed) revert AlreadyExecuted();
        if (op.cancelled) revert AlreadyCancelled();

        op.cancelled = true;

        emit OperationCancelled(operationId, block.timestamp);
    }

    /**
     * @notice ??????????????? Timelock ????????     * @param _newDelay ?????????
     */
    function updateDelay(uint256 _newDelay) external {
        if (msg.sender != address(this)) revert CallerMustBeTimelockItself();
        if (_newDelay < MIN_DELAY) revert DelayBelowMinimum24h();

        uint256 oldDelay = delay;
        delay = _newDelay;

        emit DelayUpdated(oldDelay, _newDelay, block.timestamp);
    }

    // ==================== ??? ====================

    /**
     * @notice ??????????????     */
    function isOperationReady(bytes32 operationId) external view returns (bool) {
        TimelockOp storage op = operations[operationId];
        return op.readyTimestamp > 0 && !op.executed && !op.cancelled && block.timestamp >= op.readyTimestamp;
    }

    /**
     * @notice ??????????????     */
    function isOperationPending(bytes32 operationId) external view returns (bool) {
        TimelockOp storage op = operations[operationId];
        return op.readyTimestamp > 0 && !op.executed && !op.cancelled;
    }

    /**
     * @notice ??? ETH????????? ETH ??????
     */
    receive() external payable {}
}
