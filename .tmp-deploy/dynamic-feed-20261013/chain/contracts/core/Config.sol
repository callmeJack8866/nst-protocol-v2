// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/security/PausableUpgradeable.sol";

/**
 * @title Config
 * @notice 参数配置管理合约 - 所有可调参数唯一存储
 * @dev 所有修改必须通过 Timelock，并 emit 新旧�?
 */
contract Config is Initializable, AccessControlUpgradeable, PausableUpgradeable, UUPSUpgradeable {
    // ==================== Custom Errors ====================
    error CallerIsNotDAO();
    error CallerIsNotGuardian();
    error CallerIsNotOperator();
    error InvalidDiscountRate();

    // ==================== 角色定义 ====================
    bytes32 public constant DAO_ROLE = keccak256("DAO_ROLE");
    bytes32 public constant OPERATOR_ROLE = keccak256("OPERATOR_ROLE");
    bytes32 public constant GUARDIAN_ROLE = keccak256("GUARDIAN_ROLE");

    // ==================== 时间常量 ====================
    uint256 public rfqValidityPeriod;              // RFQ有效�?
    uint256 public quoteValidityPeriod;         // 报价有效�?
    uint256 public initialFeedDeadline;         // 初始喂价时限
    uint256 public closingFeedDeadline;         // 平仓喂价时限
    uint256 public defaultMarginCallDeadline;     // 默认追保截止时间
    uint256 public cryptoMarginCallDeadline;       // 加密货币追保截止时间
    uint256 public settlementArbitrationWindow;   // 平仓结算仲裁窗口
    uint256 public defaultArbitrationWindow;      // 其他场景仲裁窗口

    // ==================== 费率常量 (基点 1 = 0.01%) ====================
    uint256 public creationFee;                    // 建仓手续费：1U
    uint256 public tradingFeeRate;                      // 交易手续费：0.1%
    uint256 public arbitrationFee;                // 仲裁费：30U
    uint256 public nstDiscount;                         // NST折扣�?0%

    // ==================== 喂价费用 ====================
    uint256 public feedFee_5_3;                    // 5-3档：3U
    uint256 public feedFee_7_5;                    // 7-5档：5U
    uint256 public feedFee_10_7;                   // 10-7档：8U
    uint256 public feedPlatformShare;                   // 平台抽成�?0%
    uint256 public feedFeederShare;                     // 喂价员分配：90%

    // ==================== 保证金参�?====================
    uint256 public minMarginRate;                     // 最低保证金率：10%（自由卖方）
    uint256 public seatSellerInitialMargin;              // 席位卖方初始保证金：0

    // ==================== 喂价员参�?====================
    uint256 public minFeederStake;               // 喂价员最低质押：100U

    // ==================== 限制参数 ====================
    uint256 public maxQuotesPerBuyerOrder;               // 买方单最大报价数
    uint256 public maxQuotesPerSellerOrder;              // 卖方单报价即成交
    uint256 public maxConsecutiveDays;                  // 最大连续天�?
    uint256 public defaultDailyLimitPercent;            // 默认单日涨幅阈�?
    uint256 public minExerciseDelay;                     // 最小行权延迟T+1
    uint256 public maxExerciseDelay;                     // 最大行权延迟T+5
    uint256 public minArbitrationWindow;           // 仲裁窗口下限
    uint256 public maxArbitrationWindow;          // 仲裁窗口上限
    uint256 public minMarginCallDeadline;          // 追保截止下限
    uint256 public maxMarginCallDeadline;         // 追保截止上限

    // ==================== 积分参数 ====================
    uint256 public pointsMultiplier;                   // 积分倍率�?U = 100�?

    // ==================== 违约金参�?====================
    uint256 public initialFeedPenaltyRate;             // 初始喂价超时违约金：5% (基点)
    uint256 public closingFeedPenaltyRate;             // 平仓喂价超时违约金：5% (基点)

    // ==================== 资金池分配比�?(基点 100 = 1%) ====================
    uint256 public nodeRewardShare;                    // 节点奖励�?%
    uint256 public tokenBuybackShare;                 // 代币回购�?0%
    uint256 public lpPoolShare;                       // LP池：10%
    uint256 public teamFundShare;                     // 团队�?0%
    uint256 public foundationShare;                   // 基金会：25%
    uint256 public daoShare;                          // DAO�?0%
    uint256 public growthNodeShare;                   // 成长节点�?0%

    // ==================== NST 代币折扣 (P1) ====================
    uint256 public nstDiscountRate;                   // NST支付折扣�?0% (8000基点 = 80%)
    bool public nstDiscountEnabled;                   // 启用NST折扣


    // ==================== 合约地址 ====================
    address public usdtAddress;
    address public usdcAddress;
    address public nstTokenAddress;
    address public vaultManagerAddress;
    address public optionsCoreAddress;
    address public feedProtocolAddress;
    address public seatManagerAddress;
    address public pointsManagerAddress;

    // ==================== Profit Distribution Wallets ====================
    address public teamWallet;
    address public foundationWallet;
    address public daoTreasury;
    address public buybackWallet;
    address public growthNodeWallet;

    // ==================== 事件 ====================
    event ParameterUpdated(
        string indexed paramName,
        uint256 oldValue,
        uint256 newValue,
        uint256 timestamp
    );

    event AddressUpdated(
        string indexed paramName,
        address oldAddress,
        address newAddress,
        uint256 timestamp
    );

    // ==================== 构造函�?====================
    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    function initialize(address _admin) public initializer {
        __AccessControl_init();
        __Pausable_init();
        __UUPSUpgradeable_init();

        rfqValidityPeriod = 60 minutes;
        quoteValidityPeriod = 60 minutes;
        initialFeedDeadline = 10 minutes;
        closingFeedDeadline = 10 minutes;
        defaultMarginCallDeadline = 12 hours;
        cryptoMarginCallDeadline = 2 hours;
        settlementArbitrationWindow = 24 hours;
        defaultArbitrationWindow = 12 hours;

        creationFee = 1 ether;
        tradingFeeRate = 10;
        arbitrationFee = 30 ether;
        nstDiscount = 80;

        feedFee_5_3 = 3 ether;
        feedFee_7_5 = 5 ether;
        feedFee_10_7 = 8 ether;
        feedPlatformShare = 10;
        feedFeederShare = 90;

        minMarginRate = 1000;
        seatSellerInitialMargin = 0;
        minFeederStake = 100 ether;

        maxQuotesPerBuyerOrder = 5;
        maxQuotesPerSellerOrder = 1;
        maxConsecutiveDays = 10;
        defaultDailyLimitPercent = 30;
        minExerciseDelay = 1;
        maxExerciseDelay = 5;
        minArbitrationWindow = 1 hours;
        maxArbitrationWindow = 48 hours;
        minMarginCallDeadline = 1 hours;
        maxMarginCallDeadline = 24 hours;

        pointsMultiplier = 100;
        initialFeedPenaltyRate = 500;
        closingFeedPenaltyRate = 500;

        nodeRewardShare = 500;
        tokenBuybackShare = 1000;
        lpPoolShare = 1000;
        teamFundShare = 3000;
        foundationShare = 2500;
        daoShare = 1000;
        growthNodeShare = 1000;

        nstDiscountRate = 8000;
        nstDiscountEnabled = true;

        _grantRole(DEFAULT_ADMIN_ROLE, _admin);
        _grantRole(DAO_ROLE, _admin);
        _grantRole(OPERATOR_ROLE, _admin);
        _grantRole(GUARDIAN_ROLE, _admin);
    }

    function _authorizeUpgrade(address) internal override onlyRole(DEFAULT_ADMIN_ROLE) {}

    // ==================== 修改�?====================
    modifier onlyDAO() {
        if (!(hasRole(DAO_ROLE, msg.sender))) revert CallerIsNotDAO();
        _;
    }

    modifier onlyOperator() {
        if (!(hasRole(OPERATOR_ROLE, msg.sender))) revert CallerIsNotOperator();
        _;
    }

    modifier onlyGuardian() {
        if (!(hasRole(GUARDIAN_ROLE, msg.sender))) revert CallerIsNotGuardian();
        _;
    }

    // ==================== 暂停功能 ====================
    function pause() external onlyGuardian {
        _pause();
    }

    function unpause() external onlyDAO {
        _unpause();
    }

    // ==================== 参数设置函数 ====================
    
    /**
     * @notice 设置 RFQ 有效�?
     */
    function setRfqValidityPeriod(uint256 _value) external onlyDAO {
        uint256 oldValue = rfqValidityPeriod;
        rfqValidityPeriod = _value;
        emit ParameterUpdated("rfqValidityPeriod", oldValue, _value, block.timestamp);
    }

    /**
     * @notice 设置报价有效�?
     */
    function setQuoteValidityPeriod(uint256 _value) external onlyDAO {
        uint256 oldValue = quoteValidityPeriod;
        quoteValidityPeriod = _value;
        emit ParameterUpdated("quoteValidityPeriod", oldValue, _value, block.timestamp);
    }

    /**
     * @notice 设置建仓手续�?
     */
    function setCreationFee(uint256 _value) external onlyDAO {
        uint256 oldValue = creationFee;
        creationFee = _value;
        emit ParameterUpdated("creationFee", oldValue, _value, block.timestamp);
    }

    /**
     * @notice 设置交易手续费率
     */
    function setTradingFeeRate(uint256 _value) external onlyDAO {
        uint256 oldValue = tradingFeeRate;
        tradingFeeRate = _value;
        emit ParameterUpdated("tradingFeeRate", oldValue, _value, block.timestamp);
    }

    /**
     * @notice 设置仲裁�?
     */
    function setArbitrationFee(uint256 _value) external onlyDAO {
        uint256 oldValue = arbitrationFee;
        arbitrationFee = _value;
        emit ParameterUpdated("arbitrationFee", oldValue, _value, block.timestamp);
    }

    /**
     * @notice 设置最低保证金�?
     */
    function setMinMarginRate(uint256 _value) external onlyDAO {
        uint256 oldValue = minMarginRate;
        minMarginRate = _value;
        emit ParameterUpdated("minMarginRate", oldValue, _value, block.timestamp);
    }

    /**
     * @notice 设置喂价员最低质�?
     */
    function setMinFeederStake(uint256 _value) external onlyDAO {
        uint256 oldValue = minFeederStake;
        minFeederStake = _value;
        emit ParameterUpdated("minFeederStake", oldValue, _value, block.timestamp);
    }

    // ==================== 地址设置函数 ====================

    /**
     * @notice 设置 USDT 地址
     */
    function setUsdtAddress(address _address) external onlyDAO {
        address oldAddress = usdtAddress;
        usdtAddress = _address;
        emit AddressUpdated("usdtAddress", oldAddress, _address, block.timestamp);
    }

    /**
     * @notice 设置 VaultManager 地址
     */
    function setVaultManagerAddress(address _address) external onlyDAO {
        address oldAddress = vaultManagerAddress;
        vaultManagerAddress = _address;
        emit AddressUpdated("vaultManagerAddress", oldAddress, _address, block.timestamp);
    }

    /**
     * @notice 设置 OptionsCore 地址
     */
    function setOptionsCoreAddress(address _address) external onlyDAO {
        address oldAddress = optionsCoreAddress;
        optionsCoreAddress = _address;
        emit AddressUpdated("optionsCoreAddress", oldAddress, _address, block.timestamp);
    }

    /**
     * @notice 设置 FeedProtocol 地址
     */
    function setFeedProtocolAddress(address _address) external onlyDAO {
        address oldAddress = feedProtocolAddress;
        feedProtocolAddress = _address;
        emit AddressUpdated("feedProtocolAddress", oldAddress, _address, block.timestamp);
    }

    /**
     * @notice 设置 SeatManager 地址
     */
    function setSeatManagerAddress(address _address) external onlyDAO {
        address oldAddress = seatManagerAddress;
        seatManagerAddress = _address;
        emit AddressUpdated("seatManagerAddress", oldAddress, _address, block.timestamp);
    }

    /**
     * @notice 设置 PointsManager 地址
     */
    function setPointsManagerAddress(address _address) external onlyDAO {
        address oldAddress = pointsManagerAddress;
        pointsManagerAddress = _address;
        emit AddressUpdated("pointsManagerAddress", oldAddress, _address, block.timestamp);
    }

    // ==================== 查询函数 ====================

    /**
     * @notice 获取喂价费用
     * @param tier 喂价档位 (0=5-3, 1=7-5, 2=10-7)
     */
    function getFeedFee(uint8 tier) external view returns (uint256) {
        if (tier == 0) return feedFee_5_3;
        if (tier == 1) return feedFee_7_5;
        if (tier == 2) return feedFee_10_7;
        revert("Config: invalid feed tier");
    }

    /**
     * @notice 获取追保截止时间
     * @param isCrypto 是否为加密货�?外汇
     */
    function getMarginCallDeadline(bool isCrypto) external view returns (uint256) {
        return isCrypto ? cryptoMarginCallDeadline : defaultMarginCallDeadline;
    }

    /**
     * @notice 获取仲裁窗口
     * @param isSettlement 是否为平仓结�?
     */
    function getArbitrationWindow(bool isSettlement) external view returns (uint256) {
        return isSettlement ? settlementArbitrationWindow : defaultArbitrationWindow;
    }

    // ==================== NST 折扣函数 (P1) ====================

    /**
     * @notice 计算 NST 折扣后的费用
     * @param originalFee 原始费用
     * @return 折扣后的费用（使�?NST 支付时为 80%�?
     */
    function getDiscountedFee(uint256 originalFee) external view returns (uint256) {
        if (!nstDiscountEnabled) {
            return originalFee;
        }
        // nstDiscountRate = 8000 表示 80%
        return (originalFee * nstDiscountRate) / 10000;
    }

    /**
     * @notice 设置 NST 折扣�?
     * @param _rate 折扣率（基点�?000 = 80%�?
     */
    function setNstDiscountRate(uint256 _rate) external onlyDAO {
        if (_rate > 0 && _rate > 10000) revert InvalidDiscountRate();
        uint256 oldValue = nstDiscountRate;
        nstDiscountRate = _rate;
        emit ParameterUpdated("nstDiscountRate", oldValue, _rate, block.timestamp);
    }

    /**
     * @notice 启用/禁用 NST 折扣
     */
    function setNstDiscountEnabled(bool _enabled) external onlyDAO {
        nstDiscountEnabled = _enabled;
    }

    // ==================== Profit Distribution Wallet Setters ====================

    function setTeamWallet(address _wallet) external onlyDAO {
        address old = teamWallet;
        teamWallet = _wallet;
        emit AddressUpdated("teamWallet", old, _wallet, block.timestamp);
    }

    function setFoundationWallet(address _wallet) external onlyDAO {
        address old = foundationWallet;
        foundationWallet = _wallet;
        emit AddressUpdated("foundationWallet", old, _wallet, block.timestamp);
    }

    function setDaoTreasury(address _wallet) external onlyDAO {
        address old = daoTreasury;
        daoTreasury = _wallet;
        emit AddressUpdated("daoTreasury", old, _wallet, block.timestamp);
    }

    function setBuybackWallet(address _wallet) external onlyDAO {
        address old = buybackWallet;
        buybackWallet = _wallet;
        emit AddressUpdated("buybackWallet", old, _wallet, block.timestamp);
    }

    function setGrowthNodeWallet(address _wallet) external onlyDAO {
        address old = growthNodeWallet;
        growthNodeWallet = _wallet;
        emit AddressUpdated("growthNodeWallet", old, _wallet, block.timestamp);
    }
}
