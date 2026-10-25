// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/security/ReentrancyGuardUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/security/PausableUpgradeable.sol";
import "../core/Config.sol";

/**
 * @title IPointsManager
 * @notice 积分管理器轻量接口（仅供 VaultManager 调用积分记录�?
 */
interface IPointsManager {
    function recordPoints(address user, uint256 feeAmount, string calldata feeType) external;
}

/**
 * @title VaultManager
 * @notice 资金池管理合�?- 资金调度与状态执行中�?
 * @dev 只接受授权的合约调用，不直接与用户交�?
 */
contract VaultManager is Initializable, AccessControlUpgradeable, ReentrancyGuardUpgradeable, PausableUpgradeable, UUPSUpgradeable {
    using SafeERC20 for IERC20;

    // ==================== Custom Errors ====================
    error AmountMustBeGreaterThanZero();
    error CallerIsNotOperator();
    error CallerIsNotAdminOrGuardian();
    error DiscountedAmountIsZero();
    error InsufficientBalance();
    error InsufficientDonationPool();
    error InsufficientInteractPool();
    error InsufficientLPPool();
    error InsufficientMarginPool();
    error InsufficientProfitPool();
    error InsufficientUserBalance();
    error InvalidBuyerAddress();
    error InvalidRecipient();
    error InvalidSellerAddress();
    error LengthMismatch();
    error NstDiscountNotEnabled();


    // ==================== 角色定义 ====================
    bytes32 public constant VAULT_OPERATOR_ROLE = keccak256("VAULT_OPERATOR_ROLE");
    bytes32 public constant GUARDIAN_ROLE = keccak256("GUARDIAN_ROLE");

    // ==================== 状态变�?====================
    Config public config;
    
    // 资金池余�?
    mapping(address => uint256) public marginPoolBalance;       // 保证金池
    mapping(address => uint256) public profitPoolBalance;       // 生态利润池
    mapping(address => uint256) public lpPoolBalance;           // 代币LP�?
    mapping(address => uint256) public interactPoolBalance;     // 合约交互�?
    mapping(address => uint256) public donationPoolBalance;     // 捐赠节点�?

    // 用户保证金余�?
    mapping(address => mapping(address => uint256)) public userMarginBalance;  // user => token => balance

    // ==================== 事件 ====================
    event MarginDeposited(
        address indexed user,
        address indexed token,
        uint256 amount,
        uint256 timestamp
    );

    event MarginWithdrawn(
        address indexed user,
        address indexed token,
        uint256 amount,
        uint256 timestamp
    );

    event MarginTransferred(
        address indexed from,
        address indexed to,
        address indexed token,
        uint256 amount,
        string reason,
        uint256 timestamp
    );

    event FeeCollected(
        address indexed token,
        uint256 amount,
        string feeType,
        uint256 timestamp
    );

    event ProfitDistributed(
        address indexed token,
        uint256 amount,
        string poolType,
        uint256 timestamp
    );

    // ==================== 构造函�?====================
    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    function initialize(address _config, address _admin) public initializer {
        __AccessControl_init();
        __ReentrancyGuard_init();
        __Pausable_init();
        __UUPSUpgradeable_init();

        config = Config(_config);
        _grantRole(DEFAULT_ADMIN_ROLE, _admin);
        _grantRole(VAULT_OPERATOR_ROLE, _admin);
    }

    function _authorizeUpgrade(address) internal override onlyRole(DEFAULT_ADMIN_ROLE) {}

    // ==================== 修改�?====================
    modifier onlyOperator() {
        if (!hasRole(VAULT_OPERATOR_ROLE, msg.sender)) revert CallerIsNotOperator();
        _;
    }

    // ==================== 保证金操�?====================

    /**
     * @notice 存入保证�?
     * @param _user 用户地址
     * @param _token 代币地址
     * @param _amount 金额
     */
    function depositMargin(
        address _user,
        address _token,
        uint256 _amount
    ) external onlyOperator nonReentrant whenNotPaused {
        if (_amount == 0) revert AmountMustBeGreaterThanZero();
        
        IERC20(_token).safeTransferFrom(_user, address(this), _amount);
        userMarginBalance[_user][_token] += _amount;
        marginPoolBalance[_token] += _amount;

        emit MarginDeposited(_user, _token, _amount, block.timestamp);
    }

    /**
     * @notice 提取保证�?
     * @param _user 用户地址
     * @param _token 代币地址
     * @param _amount 金额
     */
    function withdrawMargin(
        address _user,
        address _token,
        uint256 _amount
    ) external onlyOperator nonReentrant whenNotPaused {
        if (_amount == 0) revert AmountMustBeGreaterThanZero();
        if (userMarginBalance[_user][_token] < _amount) revert InsufficientBalance();

        userMarginBalance[_user][_token] -= _amount;
        marginPoolBalance[_token] -= _amount;
        IERC20(_token).safeTransfer(_user, _amount);

        emit MarginWithdrawn(_user, _token, _amount, block.timestamp);
    }

    /**
     * @notice 内部转移保证金（订单结算时使用）
     * @param _from 发送方
     * @param _to 接收�?
     * @param _token 代币地址
     * @param _amount 金额
     * @param _reason 转移原因
     */
    function transferMargin(
        address _from,
        address _to,
        address _token,
        uint256 _amount,
        string calldata _reason
    ) external onlyOperator nonReentrant whenNotPaused {
        if (userMarginBalance[_from][_token] < _amount) revert InsufficientBalance();

        userMarginBalance[_from][_token] -= _amount;
        userMarginBalance[_to][_token] += _amount;

        emit MarginTransferred(_from, _to, _token, _amount, _reason, block.timestamp);
    }

    // ==================== 手续费操�?====================

    /**
     * @notice 收取手续费（自动累积积分�?
     * @param _user 用户地址
     * @param _token 代币地址
     * @param _amount 金额
     * @param _feeType 费用类型
     */
    function collectFee(
        address _user,
        address _token,
        uint256 _amount,
        string calldata _feeType
    ) external onlyOperator nonReentrant whenNotPaused {
        if (_amount == 0) revert AmountMustBeGreaterThanZero();

        IERC20(_token).safeTransferFrom(_user, address(this), _amount);
        profitPoolBalance[_token] += _amount;

        // H3 修复：自动累积积分（如果 PointsManager 已配置）
        address pointsAddr = config.pointsManagerAddress();
        if (pointsAddr != address(0)) {
            try IPointsManager(pointsAddr).recordPoints(_user, _amount, _feeType) {
                // 积分累积成功
            } catch {
                // 积分累积失败不应阻塞主流�?
            }
        }

        emit FeeCollected(_token, _amount, _feeType, block.timestamp);
    }

    /**
     * @notice 收取手续费（NST 折扣路径�?
     * @param _user 用户地址
     * @param _nstToken NST 代币地址
     * @param _originalUsdtAmount 原始 USDT 等价金额（用于积分计算）
     * @param _feeType 费用类型
     * @dev 用户使用 NST 支付手续费可享受 80% 折扣（Config.getDiscountedFee�?
     *      积分按原始未折扣金额累积，确保公平�?
     */
    function collectFeeWithNstDiscount(
        address _user,
        address _nstToken,
        uint256 _originalUsdtAmount,
        string calldata _feeType
    ) external onlyOperator nonReentrant whenNotPaused {
        if (_originalUsdtAmount == 0) revert AmountMustBeGreaterThanZero();
        if (!config.nstDiscountEnabled()) revert NstDiscountNotEnabled();

        // 计算折扣后的 NST 支付金额
        uint256 discountedAmount = config.getDiscountedFee(_originalUsdtAmount);
        if (discountedAmount == 0) revert DiscountedAmountIsZero();

        // 使用 NST 支付折扣后金�?
        IERC20(_nstToken).safeTransferFrom(_user, address(this), discountedAmount);
        profitPoolBalance[_nstToken] += discountedAmount;

        // 积分按原�?USDT 金额累积（不因折扣减少）
        address pointsAddr = config.pointsManagerAddress();
        if (pointsAddr != address(0)) {
            try IPointsManager(pointsAddr).recordPoints(_user, _originalUsdtAmount, _feeType) {
            } catch {
            }
        }

        emit FeeCollected(_nstToken, discountedAmount, _feeType, block.timestamp);
    }

    // ==================== 退款操�?(§15.2) ====================

    /**
     * @notice 退还期权费给买�?
     * @param _buyer 买方地址
     * @param _amount 期权费金�?
     * @dev 用于初始喂价超时等场�?
     */
    function refundPremium(
        address _buyer,
        uint256 _amount
    ) external onlyOperator nonReentrant whenNotPaused {
        if (_buyer == address(0)) revert InvalidBuyerAddress();
        if (_amount == 0) revert AmountMustBeGreaterThanZero();
        
        address token = config.usdtAddress();
        if (IERC20(token).balanceOf(address(this)) < _amount) revert InsufficientBalance();
        
        IERC20(token).safeTransfer(_buyer, _amount);
        
        emit MarginTransferred(address(this), _buyer, token, _amount, "premium_refund", block.timestamp);
    }

    /**
     * @notice 退还保证金给卖�?
     * @param _seller 卖方地址
     * @param _amount 保证金金�?
     * @dev 用于超时取消等场�?
     */
    function refundMargin(
        address _seller,
        uint256 _amount
    ) external onlyOperator nonReentrant whenNotPaused {
        if (_seller == address(0)) revert InvalidSellerAddress();
        if (_amount == 0) revert AmountMustBeGreaterThanZero();
        
        address token = config.usdtAddress();
        if (marginPoolBalance[token] < _amount) revert InsufficientMarginPool();
        
        marginPoolBalance[token] -= _amount;
        IERC20(token).safeTransfer(_seller, _amount);
        
        emit MarginTransferred(address(this), _seller, token, _amount, "margin_refund", block.timestamp);
    }

    /**
     * @notice 将违约金转入国库（利润池�?
     * @param _amount 违约金金�?
     * @dev 用于卖方违约场景
     */
    function transferToTreasury(
        uint256 _amount
    ) external onlyOperator nonReentrant whenNotPaused {
        if (_amount == 0) revert AmountMustBeGreaterThanZero();
        
        address token = config.usdtAddress();
        if (marginPoolBalance[token] < _amount) revert InsufficientMarginPool();
        
        marginPoolBalance[token] -= _amount;
        profitPoolBalance[token] += _amount;
        
        emit ProfitDistributed(token, _amount, "penalty_to_treasury", block.timestamp);
    }

    /**
     * @notice 从用户保证金余额中扣除违约金到利润池
     * @param _user 被扣款用�?
     * @param _token 代币地址
     * @param _amount 违约金金�?
     * @dev 用于超时取消等违约场景，从用户余额扣减并转入利润�?
     */
    function penaltyToTreasury(
        address _user,
        address _token,
        uint256 _amount
    ) external onlyOperator nonReentrant whenNotPaused {
        if (_amount == 0) revert AmountMustBeGreaterThanZero();
        if (userMarginBalance[_user][_token] < _amount) revert InsufficientUserBalance();

        userMarginBalance[_user][_token] -= _amount;
        marginPoolBalance[_token] -= _amount;
        profitPoolBalance[_token] += _amount;

        emit FeeCollected(_token, _amount, "penalty", block.timestamp);
    }

    /**
     * @notice 分配利润到各池子/钱包（完�?7 向分配）
     * @param _token 代币地址
     * @param _amount 总金�?
     */
    function distributeProfits(
        address _token,
        uint256 _amount
    ) external onlyOperator nonReentrant whenNotPaused {
        if (profitPoolBalance[_token] < _amount) revert InsufficientProfitPool();

        profitPoolBalance[_token] -= _amount;

        // 7 向分配（单位：基�?10000 = 100%�?
        uint256 nodeReward  = (_amount * config.nodeRewardShare())   / 10000; // 5%
        uint256 buyback     = (_amount * config.tokenBuybackShare()) / 10000; // 10%
        uint256 lp          = (_amount * config.lpPoolShare())       / 10000; // 10%
        uint256 team        = (_amount * config.teamFundShare())     / 10000; // 30%
        uint256 foundation  = (_amount * config.foundationShare())   / 10000; // 25%
        uint256 dao         = (_amount * config.daoShare())          / 10000; // 10%
        uint256 growth      = (_amount * config.growthNodeShare())   / 10000; // 10%

        // 子池分配（合约内部账本）
        lpPoolBalance[_token]       += lp;
        donationPoolBalance[_token] += nodeReward;

        // 外部钱包转账（从合约余额转出�?
        if (buyback > 0 && config.buybackWallet() != address(0)) {
            IERC20(_token).safeTransfer(config.buybackWallet(), buyback);
        }
        if (team > 0 && config.teamWallet() != address(0)) {
            IERC20(_token).safeTransfer(config.teamWallet(), team);
        }
        if (foundation > 0 && config.foundationWallet() != address(0)) {
            IERC20(_token).safeTransfer(config.foundationWallet(), foundation);
        }
        if (dao > 0 && config.daoTreasury() != address(0)) {
            IERC20(_token).safeTransfer(config.daoTreasury(), dao);
        }
        if (growth > 0 && config.growthNodeWallet() != address(0)) {
            IERC20(_token).safeTransfer(config.growthNodeWallet(), growth);
        }

        emit ProfitDistributed(_token, _amount, "all", block.timestamp);
    }

    /**
     * @notice 转移喂价费用到喂价生�?
     * @param _token 代币地址
     * @param _amount 金额
     * @param _feedProtocol 喂价协议地址
     */
    function transferToFeedProtocol(
        address _token,
        uint256 _amount,
        address _feedProtocol
    ) external onlyOperator nonReentrant whenNotPaused {
        if (interactPoolBalance[_token] < _amount) revert InsufficientInteractPool();
        interactPoolBalance[_token] -= _amount;
        IERC20(_token).safeTransfer(_feedProtocol, _amount);
    }

    // ==================== LP池操�?====================

    /**
     * @notice 存入LP�?
     */
    function depositToLPPool(
        address _token,
        uint256 _amount
    ) external onlyOperator nonReentrant whenNotPaused {
        if (_amount == 0) revert AmountMustBeGreaterThanZero();
        IERC20(_token).safeTransferFrom(msg.sender, address(this), _amount);
        lpPoolBalance[_token] += _amount;
        
        emit ProfitDistributed(_token, _amount, "lp_deposit", block.timestamp);
    }

    /**
     * @notice 从LP池提�?
     */
    function withdrawFromLPPool(
        address _token,
        uint256 _amount,
        address _recipient
    ) external onlyOperator nonReentrant whenNotPaused {
        if (lpPoolBalance[_token] < _amount) revert InsufficientLPPool();
        lpPoolBalance[_token] -= _amount;
        IERC20(_token).safeTransfer(_recipient, _amount);
        
        emit ProfitDistributed(_token, _amount, "lp_withdraw", block.timestamp);
    }

    // ==================== 交互池操�?====================

    /**
     * @notice 存入交互池（用于支付合约交互费用�?
     */
    function depositToInteractPool(
        address _token,
        uint256 _amount
    ) external onlyOperator nonReentrant whenNotPaused {
        if (_amount == 0) revert AmountMustBeGreaterThanZero();
        IERC20(_token).safeTransferFrom(msg.sender, address(this), _amount);
        interactPoolBalance[_token] += _amount;
        
        emit ProfitDistributed(_token, _amount, "interact_deposit", block.timestamp);
    }

    /**
     * @notice 从交互池提取
     */
    function withdrawFromInteractPool(
        address _token,
        uint256 _amount,
        address _recipient
    ) external onlyOperator nonReentrant whenNotPaused {
        if (interactPoolBalance[_token] < _amount) revert InsufficientInteractPool();
        interactPoolBalance[_token] -= _amount;
        IERC20(_token).safeTransfer(_recipient, _amount);
        
        emit ProfitDistributed(_token, _amount, "interact_withdraw", block.timestamp);
    }

    // ==================== 捐赠节点池操�?====================

    /**
     * @notice 存入捐赠节点�?
     */
    function depositToDonationPool(
        address _token,
        uint256 _amount
    ) external onlyOperator nonReentrant whenNotPaused {
        if (_amount == 0) revert AmountMustBeGreaterThanZero();
        IERC20(_token).safeTransferFrom(msg.sender, address(this), _amount);
        donationPoolBalance[_token] += _amount;
        
        emit ProfitDistributed(_token, _amount, "donation_deposit", block.timestamp);
    }

    /**
     * @notice 从捐赠节点池提取（用于节点奖励分配）
     */
    function withdrawFromDonationPool(
        address _token,
        uint256 _amount,
        address _recipient
    ) external onlyOperator nonReentrant whenNotPaused {
        if (donationPoolBalance[_token] < _amount) revert InsufficientDonationPool();
        donationPoolBalance[_token] -= _amount;
        IERC20(_token).safeTransfer(_recipient, _amount);
        
        emit ProfitDistributed(_token, _amount, "donation_withdraw", block.timestamp);
    }

    /**
     * @notice 批量分配节点奖励
     * @param _token 代币地址
     * @param _recipients 接收者列�?
     * @param _amounts 金额列表
     */
    function batchDistributeNodeRewards(
        address _token,
        address[] calldata _recipients,
        uint256[] calldata _amounts
    ) external onlyOperator nonReentrant whenNotPaused {
        if (_recipients.length != _amounts.length) revert LengthMismatch();
        
        uint256 totalAmount = 0;
        for (uint256 i = 0; i < _amounts.length; i++) {
            totalAmount += _amounts[i];
        }
        if (donationPoolBalance[_token] < totalAmount) revert InsufficientDonationPool();
        
        donationPoolBalance[_token] -= totalAmount;
        
        for (uint256 i = 0; i < _recipients.length; i++) {
            IERC20(_token).safeTransfer(_recipients[i], _amounts[i]);
        }
        
        emit ProfitDistributed(_token, totalAmount, "node_rewards_batch", block.timestamp);
    }

    // ==================== 利润池高级操�?====================

    /**
     * @notice 从利润池转入其他子池
     * @param _token 代币地址
     * @param _lpAmount LP池金�?
     * @param _interactAmount 交互池金�?
     * @param _donationAmount 捐赠池金�?
     */
    function allocateProfitToSubPools(
        address _token,
        uint256 _lpAmount,
        uint256 _interactAmount,
        uint256 _donationAmount
    ) external onlyOperator nonReentrant whenNotPaused {
        uint256 totalAmount = _lpAmount + _interactAmount + _donationAmount;
        if (profitPoolBalance[_token] < totalAmount) revert InsufficientProfitPool();
        
        profitPoolBalance[_token] -= totalAmount;
        lpPoolBalance[_token] += _lpAmount;
        interactPoolBalance[_token] += _interactAmount;
        donationPoolBalance[_token] += _donationAmount;
        
        emit ProfitDistributed(_token, totalAmount, "profit_allocation", block.timestamp);
    }

    // ==================== 仲裁奖励操作 ====================

    /**
     * @notice 发放仲裁奖励 (§15.4)
     * @param _recipient 奖励接收�?
     * @param _amount 奖励金额
     * @dev 从利润池中发放仲裁奖励给成功的仲裁发起方
     */
    function transferReward(
        address _recipient,
        uint256 _amount
    ) external onlyOperator nonReentrant whenNotPaused {
        if (_recipient == address(0)) revert InvalidRecipient();
        if (_amount == 0) revert AmountMustBeGreaterThanZero();
        
        // 从利润池扣除奖励金额（使�?Config 中配置的 USDT 地址�?
        address usdtAddress = config.usdtAddress();
            
        if (profitPoolBalance[usdtAddress] < _amount) revert InsufficientProfitPool();
        
        profitPoolBalance[usdtAddress] -= _amount;
        IERC20(usdtAddress).safeTransfer(_recipient, _amount);
        
        emit ProfitDistributed(usdtAddress, _amount, "arbitration_reward", block.timestamp);
    }

    // ==================== 查询函数 ====================

    /**
     * @notice 查询用户保证金余�?
     */
    function getUserMarginBalance(
        address _user,
        address _token
    ) external view returns (uint256) {
        return userMarginBalance[_user][_token];
    }

    /**
     * @notice 查询总保证金池余�?
     */
    function getTotalMarginPool(address _token) external view returns (uint256) {
        return marginPoolBalance[_token];
    }

    /**
     * @notice 查询利润池余�?
     */
    function getProfitPoolBalance(address _token) external view returns (uint256) {
        return profitPoolBalance[_token];
    }

    // ==================== 管理函数 ====================

    /**
     * @notice 更新 Config 地址
     */
    function setConfig(address _config) external onlyRole(DEFAULT_ADMIN_ROLE) {
        config = Config(_config);
    }

    /**
     * @notice 授权操作者角�?
     */
    function grantOperatorRole(address _operator) external onlyRole(DEFAULT_ADMIN_ROLE) {
        grantRole(VAULT_OPERATOR_ROLE, _operator);
    }

    /**
     * @notice 暂停合约（Guardian �?Admin 可调用）
     * @dev §14.4 Guardian 只能 pause，不能提取资�?修改参数
     */
    function pause() external {
        if (!hasRole(DEFAULT_ADMIN_ROLE, msg.sender) && !hasRole(GUARDIAN_ROLE, msg.sender)) {
            revert CallerIsNotAdminOrGuardian();
        }
        _pause();
    }

    /**
     * @notice 恢复合约（仅 Admin 可调用）
     */
    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    /**
     * @notice 管理员直接设置用户保证金余额（用于迁�?测试场景�?
     * @dev 仅限 DEFAULT_ADMIN_ROLE + 合约暂停状态，防止运行中越权篡�?
     * @param _user 用户地址
     * @param _token 代币地址
     * @param _amount 设置的余额金�?
     */
    function adminSetMarginBalance(
        address _user,
        address _token,
        uint256 _amount
    ) external onlyRole(DEFAULT_ADMIN_ROLE) whenPaused {
        uint256 currentBalance = userMarginBalance[_user][_token];
        
        if (_amount > currentBalance) {
            // 增加余额
            uint256 diff = _amount - currentBalance;
            marginPoolBalance[_token] += diff;
        } else if (_amount < currentBalance) {
            // 减少余额
            uint256 diff = currentBalance - _amount;
            marginPoolBalance[_token] -= diff;
        }
        
        userMarginBalance[_user][_token] = _amount;
        
        emit MarginDeposited(_user, _token, _amount, block.timestamp);
    }
}
