// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";

/**
 * @title AccessController
 * @notice ??????????$???? ??????? * @dev DAO / Operator / Guardian ?????????
 *      ?ï¿?????????????????DAO_ROLE?????Timelock?? *      ???????????OPERATOR_ROLE
 *      ??ï¿????? GUARDIAN_ROLE
 */
contract AccessController is Initializable, AccessControlUpgradeable, UUPSUpgradeable {
    // ==================== Custom Errors ====================
    error AlreadyRegistered();
    error NotRegistered();
    error ZeroAddress();

    // ==================== ?????? ====================
    bytes32 public constant DAO_ROLE = keccak256("DAO_ROLE");
    bytes32 public constant OPERATOR_ROLE = keccak256("OPERATOR_ROLE");
    bytes32 public constant GUARDIAN_ROLE = keccak256("GUARDIAN_ROLE");

    // ==================== ????????? ====================
    mapping(address => bool) public managedContracts;
    address[] public managedContractList;

    // ==================== ??? ====================
    event RoleGrantedToContract(
        bytes32 indexed role,
        address indexed account,
        address indexed managedContract,
        uint256 timestamp
    );

    event RoleRevokedFromContract(
        bytes32 indexed role,
        address indexed account,
        address indexed managedContract,
        uint256 timestamp
    );

    event ManagedContractRegistered(address indexed contractAddress, uint256 timestamp);
    event ManagedContractRemoved(address indexed contractAddress, uint256 timestamp);

    /**
     * @notice ??ï¿????     * @param _admin ????$???????????????Timelock??     */
    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    function initialize(address _admin) public initializer {
        __AccessControl_init();
        __UUPSUpgradeable_init();

        _grantRole(DEFAULT_ADMIN_ROLE, _admin);
        _grantRole(DAO_ROLE, _admin);
        _grantRole(OPERATOR_ROLE, _admin);
        _grantRole(GUARDIAN_ROLE, _admin);
    }

    function _authorizeUpgrade(address) internal override onlyRole(DEFAULT_ADMIN_ROLE) {}

    // ==================== ?????? ====================

    /**
     * @notice ?????????
     * @param _contract ??????
     */
    function registerManagedContract(address _contract) external onlyRole(DAO_ROLE) {
        if (_contract == address(0)) revert ZeroAddress();
        if (managedContracts[_contract]) revert AlreadyRegistered();

        managedContracts[_contract] = true;
        managedContractList.push(_contract);

        emit ManagedContractRegistered(_contract, block.timestamp);
    }

    /**
     * @notice ?????????
     * @param _contract ??????
     */
    function removeManagedContract(address _contract) external onlyRole(DAO_ROLE) {
        if (!(managedContracts[_contract])) revert NotRegistered();

        managedContracts[_contract] = false;

        // ?????????
        for (uint256 i = 0; i < managedContractList.length; i++) {
            if (managedContractList[i] == _contract) {
                managedContractList[i] = managedContractList[managedContractList.length - 1];
                managedContractList.pop();
                break;
            }
        }

        emit ManagedContractRemoved(_contract, block.timestamp);
    }

    // ==================== ?????? ====================

    /**
     * @notice ?ï¿?????????????????     * @param role ???
     * @param account ???
     * @return ???????????     */
    function checkRole(bytes32 role, address account) external view returns (bool) {
        return hasRole(role, account);
    }

    /**
     * @notice ????ï¿????????     * @return ?????????
     */
    function getManagedContracts() external view returns (address[] memory) {
        return managedContractList;
    }

    /**
     * @notice ??? admin ?????Timelock????????????
     * @param _timelock Timelock ??????
     */
    function transferAdminToTimelock(address _timelock) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (_timelock == address(0)) revert ZeroAddress();

        _grantRole(DEFAULT_ADMIN_ROLE, _timelock);
        _grantRole(DAO_ROLE, _timelock);

        _revokeRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _revokeRole(DAO_ROLE, msg.sender);
    }
}
