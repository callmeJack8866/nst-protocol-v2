// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/security/ReentrancyGuardUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/security/PausableUpgradeable.sol";
import "../libraries/NSTTypes.sol";
import "../core/Config.sol";

contract SeatManager is Initializable, AccessControlUpgradeable, ReentrancyGuardUpgradeable, PausableUpgradeable, UUPSUpgradeable {
    using SafeERC20 for IERC20;

    error AmountMustBePositive();
    error CallerIsNotOperator();
    error CallerIsNotOptionsCore();
    error DepositMustBePositive();
    error ExceedsMaxExposure();
    error HasActiveExposure();
    error InsufficientDeposit();
    error InsufficientExposure();
    error InsufficientStakedAmount();
    error InvalidReceivingWallet();
    error NSTTokenNotSet();
    error SeatAlreadyRegistered();
    error SeatCannotAcceptOrder();
    error SeatNotRegistered();
    error SingleOrderLimitExceeded();

    bytes32 public constant SEAT_OPERATOR_ROLE = keccak256("SEAT_OPERATOR_ROLE");
    bytes32 public constant OPTIONS_CORE_ROLE = keccak256("OPTIONS_CORE_ROLE");

    Config public config;
    IERC20 public usdt;
    IERC20 public nstToken;

    mapping(address => Seat) public seats;
    address[] public seatOwners;

    struct SeatRiskConfig {
        address receivingWallet;
        uint256 requiredDeposit;
        uint256 singleOrderLimit;
        bool canAcceptOrder;
    }

    mapping(address => SeatRiskConfig) private seatRiskConfigs;

    event SeatRegistered(address indexed owner, uint256 depositAmount, uint256 maxExposure, uint256 timestamp);
    event SeatRegisteredWithWallet(address indexed owner, address indexed receivingWallet, uint256 depositAmount, uint256 maxExposure, uint256 timestamp);
    event SeatDeactivated(address indexed owner, string reason, uint256 timestamp);
    event SeatReactivated(address indexed owner, uint256 timestamp);
    event DepositUpdated(address indexed owner, uint256 oldAmount, uint256 newAmount, uint256 timestamp);
    event ExposureUpdated(address indexed owner, uint256 oldExposure, uint256 newExposure, bool isIncrease, uint256 timestamp);
    event NSTStaked(address indexed owner, uint256 amount, uint256 timestamp);
    event NSTUnstaked(address indexed owner, uint256 amount, uint256 timestamp);
    event SeatParamsUpdated(address indexed owner, uint256 depositAmount, uint256 maxExposure, uint256 timestamp);
    event SeatRiskParamsUpdated(address indexed owner, uint256 requiredDeposit, uint256 maxExposure, uint256 singleOrderLimit, bool canAcceptOrder, uint256 timestamp);
    event ReceivingWalletUpdated(address indexed owner, address indexed oldReceivingWallet, address indexed newReceivingWallet, uint256 timestamp);

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    function initialize(address _config, address _usdt, address _nstToken, address _admin) public initializer {
        __AccessControl_init();
        __ReentrancyGuard_init();
        __Pausable_init();
        __UUPSUpgradeable_init();

        config = Config(_config);
        usdt = IERC20(_usdt);
        nstToken = IERC20(_nstToken);

        _grantRole(DEFAULT_ADMIN_ROLE, _admin);
        _grantRole(SEAT_OPERATOR_ROLE, _admin);
    }

    function _authorizeUpgrade(address) internal override onlyRole(DEFAULT_ADMIN_ROLE) {}

    modifier onlyOperator() {
        if (!hasRole(SEAT_OPERATOR_ROLE, msg.sender)) revert CallerIsNotOperator();
        _;
    }

    modifier onlyOptionsCore() {
        if (!hasRole(OPTIONS_CORE_ROLE, msg.sender)) revert CallerIsNotOptionsCore();
        _;
    }

    modifier validSeatOwner(address owner) {
        if (seats[owner].owner == address(0)) revert SeatNotRegistered();
        _;
    }

    function registerSeat(uint256 depositAmount) external nonReentrant whenNotPaused {
        _registerSeat(msg.sender, msg.sender, depositAmount);
    }

    function registerSeatWithWallet(address receivingWallet, uint256 depositAmount) external nonReentrant whenNotPaused {
        _registerSeat(msg.sender, receivingWallet, depositAmount);
    }

    function _registerSeat(address owner, address receivingWallet, uint256 depositAmount) internal {
        if (receivingWallet == address(0)) revert InvalidReceivingWallet();
        if (seats[owner].owner != address(0)) revert SeatAlreadyRegistered();
        if (depositAmount == 0) revert DepositMustBePositive();

        usdt.safeTransferFrom(owner, address(this), depositAmount);

        seats[owner] = Seat({
            owner: owner,
            depositAmount: depositAmount,
            nstStaked: 0,
            stakeStartTime: 0,
            currentExposure: 0,
            maxExposure: 0,
            isActive: true
        });

        seatRiskConfigs[owner] = SeatRiskConfig({
            receivingWallet: receivingWallet,
            requiredDeposit: depositAmount,
            singleOrderLimit: 0,
            canAcceptOrder: true
        });

        seatOwners.push(owner);
        emit SeatRegistered(owner, depositAmount, 0, block.timestamp);
        emit SeatRegisteredWithWallet(owner, receivingWallet, depositAmount, 0, block.timestamp);
    }

    function setSeatParams(address seller, uint256 depositAmount, uint256 maxExposure) external onlyOperator validSeatOwner(seller) {
        Seat storage seat = seats[seller];
        SeatRiskConfig storage risk = seatRiskConfigs[seller];
        seat.depositAmount = depositAmount;
        seat.maxExposure = maxExposure;
        risk.requiredDeposit = depositAmount;
        if (risk.receivingWallet == address(0)) {
            risk.receivingWallet = seller;
        }
        if (!risk.canAcceptOrder) {
            risk.canAcceptOrder = true;
        }
        emit SeatParamsUpdated(seller, depositAmount, maxExposure, block.timestamp);
    }

    function setSeatRiskParams(
        address seller,
        uint256 requiredDeposit,
        uint256 maxExposure,
        uint256 singleOrderLimit,
        bool canAcceptOrder
    ) external onlyOperator validSeatOwner(seller) {
        seats[seller].maxExposure = maxExposure;
        SeatRiskConfig storage risk = seatRiskConfigs[seller];
        risk.requiredDeposit = requiredDeposit;
        risk.singleOrderLimit = singleOrderLimit;
        risk.canAcceptOrder = canAcceptOrder;
        if (risk.receivingWallet == address(0)) {
            risk.receivingWallet = seller;
        }
        emit SeatRiskParamsUpdated(seller, requiredDeposit, maxExposure, singleOrderLimit, canAcceptOrder, block.timestamp);
    }

    function setReceivingWallet(address receivingWallet) external validSeatOwner(msg.sender) {
        if (receivingWallet == address(0)) revert InvalidReceivingWallet();
        SeatRiskConfig storage risk = seatRiskConfigs[msg.sender];
        address oldReceivingWallet = risk.receivingWallet == address(0) ? msg.sender : risk.receivingWallet;
        risk.receivingWallet = receivingWallet;
        emit ReceivingWalletUpdated(msg.sender, oldReceivingWallet, receivingWallet, block.timestamp);
    }

    function addDeposit(uint256 amount) external nonReentrant whenNotPaused validSeatOwner(msg.sender) {
        if (amount == 0) revert AmountMustBePositive();
        Seat storage seat = seats[msg.sender];
        uint256 oldAmount = seat.depositAmount;
        usdt.safeTransferFrom(msg.sender, address(this), amount);
        seat.depositAmount += amount;
        emit DepositUpdated(msg.sender, oldAmount, seat.depositAmount, block.timestamp);
    }

    function withdrawDeposit(uint256 amount) external nonReentrant whenNotPaused validSeatOwner(msg.sender) {
        Seat storage seat = seats[msg.sender];
        if (seat.currentExposure != 0) revert HasActiveExposure();
        if (seat.depositAmount < amount) revert InsufficientDeposit();
        uint256 oldAmount = seat.depositAmount;
        seat.depositAmount -= amount;
        usdt.safeTransfer(msg.sender, amount);
        emit DepositUpdated(msg.sender, oldAmount, seat.depositAmount, block.timestamp);
    }

    function updateExposure(address seller, uint256 notional, bool isAdd) external onlyOptionsCore validSeatOwner(seller) {
        Seat storage seat = seats[seller];
        uint256 oldExposure = seat.currentExposure;
        if (isAdd) {
            _requireCanTakeOrder(seller, notional);
            seat.currentExposure += notional;
        } else {
            if (seat.currentExposure < notional) revert InsufficientExposure();
            seat.currentExposure -= notional;
        }
        emit ExposureUpdated(seller, oldExposure, seat.currentExposure, isAdd, block.timestamp);
    }

    function stakeNST(uint256 amount) external nonReentrant whenNotPaused validSeatOwner(msg.sender) {
        if (amount == 0) revert AmountMustBePositive();
        if (address(nstToken) == address(0)) revert NSTTokenNotSet();
        Seat storage seat = seats[msg.sender];
        nstToken.safeTransferFrom(msg.sender, address(this), amount);
        if (seat.nstStaked == 0) {
            seat.stakeStartTime = block.timestamp;
        }
        seat.nstStaked += amount;
        emit NSTStaked(msg.sender, amount, block.timestamp);
    }

    function unstakeNST(uint256 amount) external nonReentrant whenNotPaused validSeatOwner(msg.sender) {
        Seat storage seat = seats[msg.sender];
        if (seat.nstStaked < amount) revert InsufficientStakedAmount();
        if (seat.currentExposure != 0) revert HasActiveExposure();
        seat.nstStaked -= amount;
        if (seat.nstStaked == 0) {
            seat.stakeStartTime = 0;
        }
        nstToken.safeTransfer(msg.sender, amount);
        emit NSTUnstaked(msg.sender, amount, block.timestamp);
    }

    function deactivateSeat(address owner, string calldata reason) external onlyOperator validSeatOwner(owner) {
        seats[owner].isActive = false;
        emit SeatDeactivated(owner, reason, block.timestamp);
    }

    function reactivateSeat(address owner) external onlyOperator validSeatOwner(owner) {
        seats[owner].isActive = true;
        emit SeatReactivated(owner, block.timestamp);
    }

    function isValidSeat(address seller) external view returns (bool) {
        return _isValidSeat(seller);
    }

    function getSeat(address owner) external view returns (Seat memory) {
        return seats[owner];
    }

    function getAllSeatOwners() external view returns (address[] memory) {
        return seatOwners;
    }

    function getSeatCount() external view returns (uint256) {
        return seatOwners.length;
    }

    function canTakeOrder(address seller, uint256 notional) external view returns (bool) {
        return _canTakeOrder(seller, notional);
    }

    function receivingWalletOf(address seller) external view returns (address) {
        SeatRiskConfig storage risk = seatRiskConfigs[seller];
        return risk.receivingWallet == address(0) ? seller : risk.receivingWallet;
    }

    function getSeatAccount(address owner) external view returns (address paymentWallet, address receivingWallet, bool registered, bool isActive) {
        Seat storage seat = seats[owner];
        SeatRiskConfig storage risk = seatRiskConfigs[owner];
        paymentWallet = owner;
        receivingWallet = risk.receivingWallet == address(0) ? owner : risk.receivingWallet;
        registered = seat.owner != address(0);
        isActive = seat.isActive;
    }

    function getSeatCapacity(address owner) external view returns (
        uint256 seatMarginRequired,
        uint256 seatMarginPaid,
        uint256 usedNotionalLimit,
        uint256 totalNotionalLimit,
        uint256 singleOrderLimit,
        uint256 availableNotionalLimit,
        bool canAcceptOrder,
        bool isActive
    ) {
        Seat storage seat = seats[owner];
        SeatRiskConfig storage risk = seatRiskConfigs[owner];
        seatMarginRequired = risk.requiredDeposit;
        seatMarginPaid = seat.depositAmount;
        usedNotionalLimit = seat.currentExposure;
        totalNotionalLimit = seat.maxExposure;
        singleOrderLimit = risk.singleOrderLimit;
        availableNotionalLimit = seat.maxExposure > seat.currentExposure ? seat.maxExposure - seat.currentExposure : 0;
        isActive = seat.isActive;
        canAcceptOrder = _isValidSeat(owner) && availableNotionalLimit > 0;
    }

    function _isValidSeat(address seller) internal view returns (bool) {
        Seat storage seat = seats[seller];
        SeatRiskConfig storage risk = seatRiskConfigs[seller];
        if (seat.owner == address(0) || !seat.isActive) return false;
        if (!risk.canAcceptOrder) return false;
        if (seat.depositAmount < risk.requiredDeposit) return false;
        return true;
    }

    function _canTakeOrder(address seller, uint256 notional) internal view returns (bool) {
        if (!_isValidSeat(seller) || notional == 0) return false;
        Seat storage seat = seats[seller];
        SeatRiskConfig storage risk = seatRiskConfigs[seller];
        if (risk.singleOrderLimit > 0 && notional > risk.singleOrderLimit) return false;
        if (seat.maxExposure == 0 || seat.currentExposure + notional > seat.maxExposure) return false;
        return true;
    }

    function _requireCanTakeOrder(address seller, uint256 notional) internal view {
        Seat storage seat = seats[seller];
        SeatRiskConfig storage risk = seatRiskConfigs[seller];
        if (!_isValidSeat(seller)) revert SeatCannotAcceptOrder();
        if (risk.singleOrderLimit > 0 && notional > risk.singleOrderLimit) revert SingleOrderLimitExceeded();
        if (seat.maxExposure == 0 || seat.currentExposure + notional > seat.maxExposure) revert ExceedsMaxExposure();
    }

    function setConfig(address _config) external onlyRole(DEFAULT_ADMIN_ROLE) {
        config = Config(_config);
    }

    function setNSTToken(address _nstToken) external onlyRole(DEFAULT_ADMIN_ROLE) {
        nstToken = IERC20(_nstToken);
    }

    function grantOptionsCoreRole(address _optionsCore) external onlyRole(DEFAULT_ADMIN_ROLE) {
        grantRole(OPTIONS_CORE_ROLE, _optionsCore);
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }
}
