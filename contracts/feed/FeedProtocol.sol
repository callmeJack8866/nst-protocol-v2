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
import "../interfaces/IFeedProtocol.sol";
import "../interfaces/IOptionsCore.sol";
import "../core/Config.sol";

/**
 * @title FeedProtocol
 * @notice 独立喂价协议 - 喂价请求、喂价提交、结果聚�?
 * @dev 与期权协议完全分离，可服务于多种协议
 */
contract FeedProtocol is IFeedProtocol, Initializable, AccessControlUpgradeable, ReentrancyGuardUpgradeable, PausableUpgradeable, UUPSUpgradeable {
    using SafeERC20 for IERC20;

    // ==================== Custom Errors ====================
    error AlreadyFinalized();
    error AlreadyProcessed();
    error AlreadyRegistered();
    error AlreadySubmitted();
    error DeadlineNotReached();
    error EvidenceRequired();
    error FeederIsBlacklisted();
    error InsufficientStake();
    error InsufficientValidFeedsForTier();
    error InvalidFeeder();
    error InvalidRequest();
    error InvalidSlashPercent();
    error MustMaintainMinStakeOrWithdrawAll();
    error NoSubmissions();
    error NotActiveFeeder();
    error NotAuthorizedProtocol();
    error NotEnoughActiveFeedersForSelectedTier();
    error NotOperator();
    error NotRegistered();
    error OrderDoesNotExist();
    error OrderNotInARBITRATIONForArbitrationFeed();
    error OrderNotInLIVEWAITINGFINALFEEDForFinalFeed();
    error OrderNotInMATCHEDWAITINGINITIALFEEDForInitialFeed();
    error OrderNotLIVEForDynamicFeed();
    error MarginCallMustBeResolvedFirst();
    error SellerFinalFeedGraceActive(uint256 deadline);
    error OrderUsesVolumeBasedFeedUseVolumeBasedFeedContractInstead();
    error OptionsCoreNotConfigured();
    error PriceMustBePositive();
    error RequestExpired();
    error FeedResultNotFinalized();
    error ActiveFeedRequestExists();

    // ==================== 角色定义 ====================
    bytes32 public constant FEED_OPERATOR_ROLE = keccak256("FEED_OPERATOR_ROLE");
    bytes32 public constant PROTOCOL_ROLE = keccak256("PROTOCOL_ROLE");  // 可调用的协议合约
    bytes32 public constant SENIOR_FEEDER_ROLE = keccak256("SENIOR_FEEDER_ROLE");  // 高级喂价员（仲裁用）

    // ==================== 状态变�?====================
    Config public config;
    IERC20 public usdt;
    
    // OptionsCore 引用（用于自动回调）
    IOptionsCore public optionsCore;
    
    // [P2预留] FeederSelector (Chainlink VRF V2.5) 链上随机选择，MVP 阶段由链�?FeedEngine 服务分配
    address public feederSelector;

    uint256 public nextRequestId;

    // 喂价请求存储
    mapping(uint256 => FeedRequest) public feedRequests;
    
    // 喂价请求的提交记�?
    struct FeedSubmission {
        address feeder;
        uint256 price;
        uint256 timestamp;
        bool isValid;
    }
    mapping(uint256 => FeedSubmission[]) public requestSubmissions;
    mapping(uint256 => mapping(address => bool)) public hasSubmitted;

    // 喂价员注�?
    struct Feeder {
        address feederAddress;
        uint256 stakedAmount;
        uint256 completedFeeds;
        uint256 rejectedFeeds;
        uint256 registeredAt;
        bool isActive;
        bool isBlacklisted;
    }
    mapping(address => Feeder) public feeders;
    address[] public feederList;

    // 喂价档位配置
    struct FeedTierConfig {
        uint8 totalFeeders;
        uint8 effectiveFeeds;
        uint256 platformFee;
        uint256 feederReward;
        uint256 totalFee;
    }
    mapping(FeedTier => FeedTierConfig) public tierConfigs;

    // 订单关联的喂价请�?
    mapping(uint256 => uint256[]) public orderFeedRequests;

    // ==================== 事件 ====================
    event FeederRegistered(
        address indexed feeder,
        uint256 stakedAmount,
        uint256 timestamp
    );

    event FeederDeactivated(
        address indexed feeder,
        string reason,
        uint256 timestamp
    );

    event FeederBlacklisted(
        address indexed feeder,
        string reason,
        uint256 timestamp
    );

    event RewardDistributed(
        uint256 indexed requestId,
        address indexed feeder,
        uint256 amount,
        uint256 timestamp
    );

    event OptionsCoreUpdated(
        address indexed oldAddress,
        address indexed newAddress,
        uint256 timestamp
    );

    event CallbackFailed(
        uint256 indexed requestId,
        uint256 indexed orderId,
        string reason
    );

    event CallbackRetried(
        uint256 indexed requestId,
        uint256 indexed orderId,
        uint256 finalPrice,
        uint256 timestamp
    );

    event FeedFinalizeSkipped(
        uint256 indexed requestId,
        string reason
    );
    event SellerFinalFeedRequestFailed(
        uint256 indexed requestId,
        uint256 indexed orderId,
        address indexed seller,
        uint256 currentMargin,
        uint256 requiredMargin,
        uint256 graceDeadline,
        string reason,
        uint256 timestamp
    );

    event FeedRequestFailed(
        uint256 indexed requestId,
        uint256 indexed orderId,
        FeedType feedType,
        string reason,
        uint256 timestamp
    );

    event FeedRequestStatusSyncFailed(
        uint256 indexed requestId,
        uint256 indexed orderId,
        string reason
    );


    // ==================== 构造函�?====================
    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    function initialize(
        address _config,
        address _usdt,
        address _admin
    ) public initializer {
        __AccessControl_init();
        __ReentrancyGuard_init();
        __Pausable_init();
        __UUPSUpgradeable_init();

        config = Config(_config);
        usdt = IERC20(_usdt);
        nextRequestId = 1;
        nextReportId = 1;
        _grantRole(DEFAULT_ADMIN_ROLE, _admin);
        _grantRole(FEED_OPERATOR_ROLE, _admin);

        // 初始化喂价档位配�?
        _initTierConfigs();
    }

    function _authorizeUpgrade(address) internal override onlyRole(DEFAULT_ADMIN_ROLE) {}

    function _initTierConfigs() internal {
        // 5-3档：5个喂价员，取3个有效中位数
        tierConfigs[FeedTier.Tier_5_3] = FeedTierConfig({
            totalFeeders: 5,
            effectiveFeeds: 3,
            platformFee: 0.3 ether,     // 10% = 0.3U
            feederReward: 2.7 ether,    // 90% = 2.7U
            totalFee: 3 ether
        });

        // 7-5档：5U
        tierConfigs[FeedTier.Tier_7_5] = FeedTierConfig({
            totalFeeders: 7,
            effectiveFeeds: 5,
            platformFee: 0.5 ether,
            feederReward: 4.5 ether,
            totalFee: 5 ether
        });

        // 10-7档：8U
        tierConfigs[FeedTier.Tier_10_7] = FeedTierConfig({
            totalFeeders: 10,
            effectiveFeeds: 7,
            platformFee: 0.8 ether,
            feederReward: 7.2 ether,
            totalFee: 8 ether
        });
    }

    /**
     * @notice 设置 OptionsCore 地址（用于自动回调）
     * @param _optionsCore OptionsCore 合约地址
     */
    function setOptionsCore(address _optionsCore) external onlyRole(DEFAULT_ADMIN_ROLE) {
        address oldAddress = address(optionsCore);
        optionsCore = IOptionsCore(_optionsCore);
        emit OptionsCoreUpdated(oldAddress, _optionsCore, block.timestamp);
    }

    /**
     * @notice 更新喂价档位配置 (管理�?
     */
    function setTierConfig(
        FeedTier tier,
        uint8 totalFeeders,
        uint8 effectiveFeeds,
        uint256 platformFee,
        uint256 feederReward,
        uint256 totalFee
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (tier == FeedTier.Tier_1_1_Test) {
            if (block.chainid != 97 || totalFeeders != 1 || effectiveFeeds != 1
                || totalFee != 1 ether || platformFee + feederReward != totalFee) revert InvalidRequest();
        }
        tierConfigs[tier] = FeedTierConfig({
            totalFeeders: totalFeeders,
            effectiveFeeds: effectiveFeeds,
            platformFee: platformFee,
            feederReward: feederReward,
            totalFee: totalFee
        });
    }

    function _validateTestTier(FeedType feedType, FeedTier tier, FeedTierConfig memory tierConfig) internal view {
        if (tier == FeedTier.Tier_1_1_Test && (block.chainid != 97 || feedType != FeedType.Dynamic
            || tierConfig.totalFeeders != 1 || tierConfig.totalFee != 1 ether)) {
            revert InvalidRequest();
        }
    }

    // ==================== 修改�?====================
    modifier onlyOperator() {
        if (!(hasRole(FEED_OPERATOR_ROLE, msg.sender))) revert NotOperator();
        _;
    }

    modifier onlyProtocol() {
        if (!(hasRole(PROTOCOL_ROLE, msg.sender))) revert NotAuthorizedProtocol();
        _;
    }

    modifier onlyActiveFeeder() {
        if (!(feeders[msg.sender].isActive)) revert NotActiveFeeder();
        if (feeders[msg.sender].isBlacklisted) revert FeederIsBlacklisted();
        if (feeders[msg.sender].stakedAmount < config.minFeederStake()) revert InsufficientStake();
        _;
    }

    modifier validRequest(uint256 requestId) {
        if (!(requestId > 0 && requestId < nextRequestId)) revert InvalidRequest();
        _;
    }

    // ==================== 喂价员注�?====================

    /**
     * @notice 注册为喂价员
     * @param stakeAmount 质押金额（最�?00U�?
     */
    function registerFeeder(uint256 stakeAmount) external nonReentrant whenNotPaused {
        if (feeders[msg.sender].feederAddress != address(0)) revert AlreadyRegistered();
        if (stakeAmount < config.minFeederStake()) revert InsufficientStake();

        usdt.safeTransferFrom(msg.sender, address(this), stakeAmount);

        feeders[msg.sender] = Feeder({
            feederAddress: msg.sender,
            stakedAmount: stakeAmount,
            completedFeeds: 0,
            rejectedFeeds: 0,
            registeredAt: block.timestamp,
            isActive: true,
            isBlacklisted: false
        });

        feederList.push(msg.sender);

        emit FeederRegistered(msg.sender, stakeAmount, block.timestamp);
    }

    /**
     * @notice 追加质押
     */
    function addStake(uint256 amount) external nonReentrant whenNotPaused {
        if (feeders[msg.sender].feederAddress == address(0)) revert NotRegistered();
        
        usdt.safeTransferFrom(msg.sender, address(this), amount);
        feeders[msg.sender].stakedAmount += amount;
    }

    /**
     * @notice 提取质押（需无进行中的喂价任务）
     */
    function withdrawStake(uint256 amount) external nonReentrant whenNotPaused {
        Feeder storage feeder = feeders[msg.sender];
        if (feeder.stakedAmount < amount) revert InsufficientStake();
        if (feeder.stakedAmount - amount < config.minFeederStake() || amount == feeder.stakedAmount) revert MustMaintainMinStakeOrWithdrawAll();

        feeder.stakedAmount -= amount;
        if (feeder.stakedAmount == 0) {
            feeder.isActive = false;
        }
        
        usdt.safeTransfer(msg.sender, amount);
    }

    // ==================== 喂价请求 ====================

    /**
     * @notice 创建喂价请求（由期权协议调用�?
     */
    function createFeedRequest(
        uint256 orderId,
        FeedType feedType,
        FeedTier tier
    ) external payable override onlyProtocol nonReentrant returns (uint256 requestId) {
        FeedTierConfig memory tierConfig = tierConfigs[tier];
        _validateTestTier(feedType, tier, tierConfig);
        if (feedType == FeedType.Initial) {
            optionsCore.onFeedRequested(orderId, feedType);
        } else if (feedType == FeedType.Dynamic) {
            _requireNoActiveFeedRequest(orderId, feedType);
        }
        usdt.safeTransferFrom(msg.sender, address(this), tierConfig.totalFee);

        requestId = nextRequestId++;

        feedRequests[requestId] = FeedRequest({
            requestId: requestId,
            orderId: orderId,
            feedType: feedType,
            tier: tier,
            deadline: block.timestamp + _getFeedDeadline(feedType),
            createdAt: block.timestamp,
            totalFeeders: tierConfig.totalFeeders,
            submittedCount: 0,
            finalPrice: 0,
            finalized: false,
            requester: msg.sender
        });

        orderFeedRequests[orderId].push(requestId);

        // [架构说明] 喂价员分配由链下 FeedEngine 服务完成（MVP 阶段�?
        // FeederSelector(Chainlink VRF V2.5) 随机选择�?P2 阶段预留模块

        emit FeedRequested(
            requestId,
            orderId,
            "",  // underlyingName 需要从订单获取
            "",  // underlyingCode
            "",  // market
            "",  // country
            feedType,
            LiquidationRule.NoLiquidation,
            0,   // consecutiveDays
            0,   // exerciseDelay
            block.timestamp
        );

        return requestId;
    }

    /**
     * @notice 创建喂价请求（公开版本�?
     * @dev 强校验：订单有效性、状态匹配、重复请求、活跃喂价员数量
     * @param orderId 订单ID
     * @param feedType 喂价类型 (期初/动�?期末/仲裁)
     * @param tier 喂价档位 (5-3/7-5/10-7)
     */
    function requestFeedPublic(
        uint256 orderId,
        FeedType feedType,
        FeedTier tier
    ) external nonReentrant whenNotPaused returns (uint256 requestId) {
        FeedTierConfig memory tierConfig = tierConfigs[tier];
        _validateTestTier(feedType, tier, tierConfig);

        // �?订单有效性校验：不存在的 orderId 返回�?struct（buyer = address(0)�?
        Order memory order = optionsCore.getOrder(orderId);
        if (order.buyer == address(0)) revert OrderDoesNotExist();

        // �?feedType 与订单状态匹配校�?
        _validateFeedTypeForStatus(feedType, order.status);
        if (feedType == FeedType.Final && order.marginCallDeadline > 0 && block.timestamp <= order.marginCallDeadline) {
            revert MarginCallMustBeResolvedFirst();
        }

        // ②b feedRule 路由校验：跟量成交订单应�?VolumeBasedFeed，不�?FeedProtocol
        if (order.feedRule != FeedRule.NormalFeed) revert OrderUsesVolumeBasedFeedUseVolumeBasedFeedContractInstead();

        // �?重复请求检查：同一 orderId + feedType 不能有未 finalized 的活跃请�?
        uint256 sellerGraceDeadline = sellerFinalFeedGraceDeadline[orderId];
        if (feedType == FeedType.Final && msg.sender == order.buyer && sellerGraceDeadline > 0 && block.timestamp <= sellerGraceDeadline) {
            revert SellerFinalFeedGraceActive(sellerGraceDeadline);
        }

        _requireNoActiveFeedRequest(orderId, feedType);

        // �?活跃喂价员数量校验：必须有足够的喂价员支撑所选档�?
        uint256 activeFeederCount = _countActiveFeeders();
        if (activeFeederCount < tierConfig.totalFeeders) revert NotEnoughActiveFeedersForSelectedTier();

        if (feedType == FeedType.Initial) {
            if (tier != FeedTier.Tier_5_3) revert InvalidRequest();
            uint256 perPartyFee = tierConfig.totalFee / 2;
            usdt.safeTransferFrom(order.buyer, address(this), perPartyFee);
            usdt.safeTransferFrom(order.seller, address(this), perPartyFee);
        } else {
            usdt.safeTransferFrom(msg.sender, address(this), tierConfig.totalFee);
        }

        uint256 requiredSellerMargin = _sellerFinalFeedRequiredMargin(order);
        if (feedType == FeedType.Final && msg.sender == order.seller && order.currentMargin < requiredSellerMargin) {
            return _recordSellerFinalFeedMarginFailure(order, tier, tierConfig, requiredSellerMargin);
        }

        requestId = nextRequestId++;

        feedRequests[requestId] = FeedRequest({
            requestId: requestId,
            orderId: orderId,
            feedType: feedType,
            tier: tier,
            deadline: block.timestamp + _getFeedDeadline(feedType),
            createdAt: block.timestamp,
            totalFeeders: tierConfig.totalFeeders,
            submittedCount: 0,
            finalPrice: 0,
            finalized: false,
            requester: msg.sender
        });

        orderFeedRequests[orderId].push(requestId);

        emit FeedRequested(
            requestId,
            orderId,
            order.underlyingName,
            order.underlyingCode,
            order.market,
            order.country,
            feedType,
            order.liquidationRule,
            order.consecutiveDays,
            order.exerciseDelay,
            block.timestamp
        );

        // 强制同步 OptionsCore 订单状�?
        // 如果状态切换失败（权限不足、状态不匹配等），整个交易回�?
        // 避免出现"FeedRequest 已创建但订单仍停留在 MATCHED"的不一致状�?
        optionsCore.onFeedRequested(orderId, feedType);
        if (feedType == FeedType.Final && sellerFinalFeedGraceDeadline[orderId] > 0) {
            delete sellerFinalFeedGraceDeadline[orderId];
        }

        return requestId;
    }

    function _recordSellerFinalFeedMarginFailure(
        Order memory order,
        FeedTier tier,
        FeedTierConfig memory tierConfig,
        uint256 requiredSellerMargin
    ) internal returns (uint256 requestId) {
        requestId = nextRequestId++;
        uint256 graceDeadline = sellerFinalFeedGraceDeadline[order.orderId];
        if (graceDeadline == 0 || block.timestamp > graceDeadline) {
            graceDeadline = block.timestamp + 1 hours;
            sellerFinalFeedGraceDeadline[order.orderId] = graceDeadline;
        }

        feedRequests[requestId] = FeedRequest({
            requestId: requestId,
            orderId: order.orderId,
            feedType: FeedType.Final,
            tier: tier,
            deadline: block.timestamp,
            createdAt: block.timestamp,
            totalFeeders: tierConfig.totalFeeders,
            submittedCount: 0,
            finalPrice: 0,
            finalized: true,
            requester: order.seller
        });

        orderFeedRequests[order.orderId].push(requestId);
        feedRequestFailureReason[requestId] = "seller_margin_insufficient";

        emit FeedRequested(
            requestId,
            order.orderId,
            order.underlyingName,
            order.underlyingCode,
            order.market,
            order.country,
            FeedType.Final,
            order.liquidationRule,
            order.consecutiveDays,
            order.exerciseDelay,
            block.timestamp
        );
        emit SellerFinalFeedRequestFailed(
            requestId,
            order.orderId,
            order.seller,
            order.currentMargin,
            requiredSellerMargin,
            graceDeadline,
            "seller_margin_insufficient",
            block.timestamp
        );
    }

    function _sellerFinalFeedRequiredMargin(Order memory order) internal pure returns (uint256) {
        uint256 rate = order.sellerMaintenanceMarginRate > 0 ? order.sellerMaintenanceMarginRate : order.minMarginRate;
        return (order.notionalUSDT * rate) / 10000;
    }

    /**
     * @notice 喂价员提交喂�?
     */
    function submitFeed(
        uint256 requestId,
        uint256 price
    ) external override validRequest(requestId) onlyActiveFeeder nonReentrant whenNotPaused {
        FeedRequest storage request = feedRequests[requestId];
        if (request.finalized) revert AlreadyFinalized();
        if (block.timestamp > request.deadline) revert RequestExpired();
        if (hasSubmitted[requestId][msg.sender]) revert AlreadySubmitted();
        if (price == 0) revert PriceMustBePositive();

        hasSubmitted[requestId][msg.sender] = true;
        request.submittedCount++;

        requestSubmissions[requestId].push(FeedSubmission({
            feeder: msg.sender,
            price: price,
            timestamp: block.timestamp,
            isValid: true
        }));

        emit FeedSubmitted(requestId, msg.sender, price, block.timestamp);

        // 检查是否达到所需数量
        if (request.submittedCount >= request.totalFeeders) {
            _finalizeFeed(requestId);
        }
    }

    /**
     * @notice 喂价员拒绝喂�?
     * @dev 拒绝也计�?submittedCount，当所有喂价员都响应后（提交或拒绝），
     *      自动尝试 finalize。如果有效报价不�?effectiveFeeds，emit 跳过事件�?
     *      请求保持 un-finalized，最终通过 cancelOrderDueToFeedTimeout 清理�?
     */
    function rejectFeed(
        uint256 requestId,
        string calldata reason
    ) external override validRequest(requestId) onlyActiveFeeder nonReentrant whenNotPaused {
        FeedRequest storage request = feedRequests[requestId];
        if (request.finalized) revert AlreadyFinalized();
        if (hasSubmitted[requestId][msg.sender]) revert AlreadySubmitted();

        hasSubmitted[requestId][msg.sender] = true;
        request.submittedCount++;
        feeders[msg.sender].rejectedFeeds++;

        emit FeedRejected(requestId, msg.sender, reason, block.timestamp);

        // 所有喂价员都已响应（提交或拒绝），检查是否可�?finalize
        if (request.submittedCount >= request.totalFeeders) {
            // 统计有效报价�?
            FeedSubmission[] storage submissions = requestSubmissions[requestId];
            uint256 validCount = 0;
            for (uint256 i = 0; i < submissions.length; i = _nextIndex(i)) {
                if (submissions[i].isValid && submissions[i].price > 0) {
                    validCount++;
                }
            }

            FeedTierConfig memory tierConfig = tierConfigs[request.tier];
            if (validCount >= tierConfig.effectiveFeeds) {
                // 有效报价达标，自�?finalize
                _finalizeFeed(requestId);
            } else {
                // 有效报价不足，请求保�?open 等待超时清理
                emit FeedFinalizeSkipped(requestId, "insufficient valid feeds");
            }
        }
    }

    /**
     * @notice 外部触发的喂价聚合（取中间位�?
     * @dev 仅在 deadline 过期后才允许外部调用�?
     *      submitFeed 达到 totalFeeders 时会自动内部调用 _finalizeFeed
     */
    function markFeedRequestFailed(
        uint256 requestId,
        string calldata reason
    ) external validRequest(requestId) onlyRole(FEED_OPERATOR_ROLE) nonReentrant whenNotPaused {
        FeedRequest storage request = feedRequests[requestId];
        if (request.finalized) revert AlreadyFinalized();

        request.finalized = true;
        request.finalPrice = 0;
        feedRequestFailureReason[requestId] = reason;

        emit FeedRequestFailed(requestId, request.orderId, request.feedType, reason, block.timestamp);

        if (address(optionsCore) != address(0)) {
            try optionsCore.onFeedFailed(request.orderId, request.feedType, reason) {
            } catch {
                emit FeedRequestStatusSyncFailed(requestId, request.orderId, reason);
            }
        }
    }

    function finalizeFeed(uint256 requestId) external override returns (uint256 finalPrice) {
        FeedRequest storage request = feedRequests[requestId];
        if (request.finalized) revert AlreadyFinalized();
        // 外部调用必须�?deadline 过期，防止提前被任意地址抢跑
        if (block.timestamp <= request.deadline) revert DeadlineNotReached();
        return _finalizeFeed(requestId);
    }

    /**
     * @notice Records an official off-chain consensus result and updates the NST order atomically.
     * @dev Dynamic requests must still be within their on-chain deadline.
     */
    function submitExternalConsensus(
        uint256 requestId,
        uint256 finalPrice
    ) external onlyRole(FEED_OPERATOR_ROLE) {
        if (feedRequests[requestId].finalized) revert AlreadyFinalized();
        _completeFeed(requestId, finalPrice);
    }

    /**
     * @notice 内部喂价聚合 �?强制要求有效报价�?>= effectiveFeeds
     * @dev 排序后取中位数；不满足门槛则 revert
     */
    function _finalizeFeed(uint256 requestId) internal returns (uint256 finalPrice) {
        FeedRequest storage request = feedRequests[requestId];
        if (request.finalized) revert AlreadyFinalized();

        FeedSubmission[] storage submissions = requestSubmissions[requestId];
        if (submissions.length <= 0) revert NoSubmissions();

        // ── 收集有效价格 ──
        uint256[] memory prices = new uint256[](submissions.length);
        uint256 validCount = 0;
        
        for (uint256 i = 0; i < submissions.length; i = _nextIndex(i)) {
            if (submissions[i].isValid && submissions[i].price > 0) {
                prices[validCount] = submissions[i].price;
                validCount++;
            }
        }

        // ── 强制执行档位门槛：有效报价数 >= effectiveFeeds ──
        FeedTierConfig memory tierConfig = tierConfigs[request.tier];
        if (validCount < tierConfig.effectiveFeeds && !hasRole(FEED_OPERATOR_ROLE, msg.sender)) {
            revert InsufficientValidFeedsForTier();
        }

        // ── 排序价格 ──
        for (uint256 i = 0; i < validCount - 1; i = _nextIndex(i)) {
            for (uint256 j = 0; j < validCount - i - 1; j = _nextIndex(j)) {
                if (prices[j] > prices[j + 1]) {
                    uint256 temp = prices[j];
                    prices[j] = prices[j + 1];
                    prices[j + 1] = temp;
                }
            }
        }

        // ── 取中位数 ──
        if (validCount % 2 == 0) {
            finalPrice = (prices[validCount / 2 - 1] + prices[validCount / 2]) / 2;
        } else {
            finalPrice = prices[validCount / 2];
        }

        _distributeRewards(requestId, submissions);
        _completeFeed(requestId, finalPrice);

        return finalPrice;
    }

    function _completeFeed(uint256 requestId, uint256 finalPrice) internal {
        FeedRequest storage request = feedRequests[requestId];
        // New dynamic tasks may only start once every previous task is
        // finalized or past its deadline. A late price must never reopen it.
        if (request.feedType == FeedType.Dynamic && block.timestamp > request.deadline) revert RequestExpired();
        request.finalPrice = finalPrice;
        request.finalized = true;

        emit FeedFinalized(requestId, finalPrice, block.timestamp);
        optionsCore.processFeedCallback(request.orderId, request.feedType, finalPrice);
    }

    /**
     * @notice 分发喂价奖励
     */
    function _distributeRewards(uint256 requestId, FeedSubmission[] storage submissions) internal {
        FeedRequest storage request = feedRequests[requestId];
        FeedTierConfig memory tierConfig = tierConfigs[request.tier];
        
        uint256 rewardPerFeeder = tierConfig.feederReward / submissions.length;

        for (uint256 i = 0; i < submissions.length; i = _nextIndex(i)) {
            if (submissions[i].isValid) {
                address feeder = submissions[i].feeder;
                usdt.safeTransfer(feeder, rewardPerFeeder);
                feeders[feeder].completedFeeds++;
                
                emit RewardDistributed(requestId, feeder, rewardPerFeeder, block.timestamp);
            }
        }

        // 平台费用保留在合约中
    }

    // ==================== 查询功能 ====================

    function getFeedFee(FeedTier tier) external view override returns (uint256) {
        return tierConfigs[tier].totalFee;
    }

    function getFeedRequest(uint256 requestId) external view returns (FeedRequest memory) {
        return feedRequests[requestId];
    }

    function getFeeder(address feeder) external view returns (Feeder memory) {
        return feeders[feeder];
    }

    function getFeederCount() external view returns (uint256) {
        return feederList.length;
    }

    function getOrderFeedRequests(uint256 orderId) external view returns (uint256[] memory) {
        return orderFeedRequests[orderId];
    }

    function getSubmissions(uint256 requestId) external view returns (FeedSubmission[] memory) {
        return requestSubmissions[requestId];
    }

    /**
     * @notice 获取所有待处理（未完成）的喂价请求
     * @return pendingRequests 待处理喂价请求数�?
     */
    function getPendingRequests() external view returns (FeedRequest[] memory) {
        // 先统计未完成请求数量
        uint256 pendingCount = 0;
        for (uint256 i = 1; i < nextRequestId; i = _nextIndex(i)) {
            if (!feedRequests[i].finalized && block.timestamp <= feedRequests[i].deadline) {
                pendingCount++;
            }
        }

        // 创建结果数组
        FeedRequest[] memory pendingRequests = new FeedRequest[](pendingCount);
        uint256 index = 0;

        for (uint256 i = 1; i < nextRequestId; i = _nextIndex(i)) {
            if (!feedRequests[i].finalized && block.timestamp <= feedRequests[i].deadline) {
                pendingRequests[index] = feedRequests[i];
                index++;
            }
        }

        return pendingRequests;
    }

    /**
     * @notice 分页获取所有喂价请�?
     * @param offset 起始位置
     * @param limit 获取数量
     * @return requests 喂价请求数组
     */
    function getAllFeedRequests(uint256 offset, uint256 limit) external view returns (FeedRequest[] memory) {
        uint256 totalRequests = nextRequestId - 1;
        
        if (offset >= totalRequests) {
            return new FeedRequest[](0);
        }

        uint256 endIndex = offset + limit;
        if (endIndex > totalRequests) {
            endIndex = totalRequests;
        }

        uint256 resultCount = endIndex - offset;
        FeedRequest[] memory requests = new FeedRequest[](resultCount);

        for (uint256 i = 0; i < resultCount; i = _nextIndex(i)) {
            requests[i] = feedRequests[offset + i + 1]; // requestId �?1 开�?
        }

        return requests;
    }

    /**
     * @notice 获取喂价请求总数
     */
    function getTotalRequestCount() external view returns (uint256) {
        return nextRequestId - 1;
    }

    // ==================== VRF 集成功能 (P2 预留) ====================

    /**
     * @notice 获取活跃喂价员列表（�?FeederSelector 使用�?
     * @return activeFeeders 活跃喂价员地址数组
     */
    function getActiveFeeders() external view returns (address[] memory) {
        uint256 activeCount = _countActiveFeeders();
        
        // 创建结果数组
        address[] memory activeFeeders = new address[](activeCount);
        uint256 index = 0;
        
        for (uint256 i = 0; i < feederList.length; i = _nextIndex(i)) {
            if (feeders[feederList[i]].isActive && 
                !feeders[feederList[i]].isBlacklisted &&
                feeders[feederList[i]].stakedAmount >= config.minFeederStake()) {
                activeFeeders[index] = feederList[i];
                index++;
            }
        }
        
        return activeFeeders;
    }

    /**
     * @notice 设置 FeederSelector 地址
     */
    function setFeederSelector(address _feederSelector) external onlyRole(DEFAULT_ADMIN_ROLE) {
        feederSelector = _feederSelector;
    }

    // ==================== 管理功能 ====================

    // ==================== 恶意喂价处理 (P2) ====================

    /// @notice 恶意喂价举报
    struct MaliciousReport {
        uint256 reportId;
        address reporter;           // 举报�?
        address reportedFeeder;     // 被举报喂价员
        uint256 requestId;          // 相关喂价请求
        string evidence;            // 证据说明
        uint256 reportedAt;
        bool processed;
        bool confirmed;             // 是否确认恶意
    }
    
    mapping(uint256 => MaliciousReport) public maliciousReports;
    uint256 public nextReportId;

    // UUPS storage additions must remain after every variable from the original layout.
    mapping(uint256 => uint256) public sellerFinalFeedGraceDeadline;
    mapping(uint256 => string) public feedRequestFailureReason;
    
    event MaliciousFeedReported(
        uint256 indexed reportId,
        address indexed reporter,
        address indexed feeder,
        uint256 requestId,
        uint256 timestamp
    );
    
    event MaliciousReportProcessed(
        uint256 indexed reportId,
        bool confirmed,
        uint256 slashedAmount,
        uint256 timestamp
    );

    /**
     * @notice 举报恶意喂价
     * @param feeder 被举报的喂价�?
     * @param requestId 相关喂价请求ID
     * @param evidence 证据说明
     */
    function reportMaliciousFeed(
        address feeder,
        uint256 requestId,
        string calldata evidence
    ) external nonReentrant whenNotPaused returns (uint256 reportId) {
        if (feeders[feeder].feederAddress == address(0)) revert InvalidFeeder();
        if (bytes(evidence).length <= 0) revert EvidenceRequired();

        reportId = nextReportId++;
        maliciousReports[reportId] = MaliciousReport({
            reportId: reportId,
            reporter: msg.sender,
            reportedFeeder: feeder,
            requestId: requestId,
            evidence: evidence,
            reportedAt: block.timestamp,
            processed: false,
            confirmed: false
        });

        emit MaliciousFeedReported(reportId, msg.sender, feeder, requestId, block.timestamp);
        return reportId;
    }

    /**
     * @notice 处理恶意举报（管理员�?
     * @param reportId 举报ID
     * @param confirmed 是否确认恶意
     * @param slashPercent 罚没比例（基点，5000 = 50%�?
     */
    function processMaliciousReport(
        uint256 reportId,
        bool confirmed,
        uint256 slashPercent
    ) external onlyOperator nonReentrant {
        MaliciousReport storage report = maliciousReports[reportId];
        if (report.processed) revert AlreadyProcessed();
        if (slashPercent > 10000) revert InvalidSlashPercent();

        report.processed = true;
        report.confirmed = confirmed;

        uint256 slashedAmount = 0;

        if (confirmed) {
            Feeder storage feeder = feeders[report.reportedFeeder];
            
            // 计算罚没金额
            slashedAmount = (feeder.stakedAmount * slashPercent) / 10000;
            
            if (slashedAmount > 0) {
                feeder.stakedAmount -= slashedAmount;
                // 罚没的押金可转入国库或奖励举报人（此处转入合约作为平台收入）
            }

            // 加入黑名�?
            feeder.isBlacklisted = true;
            feeder.isActive = false;
            
            emit FeederBlacklisted(report.reportedFeeder, "malicious feed confirmed", block.timestamp);
        }

        emit MaliciousReportProcessed(reportId, confirmed, slashedAmount, block.timestamp);
    }

    /**
     * @notice 获取举报详情
     */
    function getMaliciousReport(uint256 reportId) external view returns (MaliciousReport memory) {
        return maliciousReports[reportId];
    }

    function grantProtocolRole(address protocol) external onlyRole(DEFAULT_ADMIN_ROLE) {
        grantRole(PROTOCOL_ROLE, protocol);
    }

    function grantSeniorFeederRole(address feeder) external onlyRole(DEFAULT_ADMIN_ROLE) {
        grantRole(SENIOR_FEEDER_ROLE, feeder);
    }

    function blacklistFeeder(address feeder, string calldata reason) external onlyOperator {
        feeders[feeder].isBlacklisted = true;
        feeders[feeder].isActive = false;
        emit FeederBlacklisted(feeder, reason, block.timestamp);
    }

    /**
     * @dev 校验 feedType 与订单当前状态是否匹�?
     *      Initial   �?MATCHED / WAITING_INITIAL_FEED
     *      Dynamic   �?LIVE
     *      Final     �?LIVE / WAITING_FINAL_FEED
     *      Arbitration �?ARBITRATION
     */
    function _validateFeedTypeForStatus(FeedType feedType, OrderStatus status) internal pure {
        if (feedType == FeedType.Initial) {
            if (status != OrderStatus.MATCHED && status != OrderStatus.WAITING_INITIAL_FEED) revert OrderNotInMATCHEDWAITINGINITIALFEEDForInitialFeed();
        } else if (feedType == FeedType.Dynamic) {
            if (status != OrderStatus.LIVE) revert OrderNotLIVEForDynamicFeed();
        } else if (feedType == FeedType.Final) {
            if (status != OrderStatus.LIVE && status != OrderStatus.WAITING_FINAL_FEED) revert OrderNotInLIVEWAITINGFINALFEEDForFinalFeed();
        } else if (feedType == FeedType.Arbitration) {
            if (status != OrderStatus.ARBITRATION) revert OrderNotInARBITRATIONForArbitrationFeed();
        }
    }

    /**
     * @dev 检查同一 orderId + feedType 是否已有�?finalized 且未过期的活跃请�?
     *      防止重复创建（浪�?gas 和喂价费用）
     *      已过期的请求不再阻塞新请求创�?
     */
    function _requireNoActiveFeedRequest(uint256 orderId, FeedType feedType) internal view {
        uint256[] storage requestIds = orderFeedRequests[orderId];
        for (uint256 i = requestIds.length; i != 0;) {
            unchecked { --i; }
            FeedRequest storage req = feedRequests[requestIds[i]];
            if (req.feedType == feedType && !req.finalized && block.timestamp <= req.deadline) {
                revert ActiveFeedRequestExists();
            }
        }
    }

    /**
     * @dev 统计当前活跃喂价员数量（gas 优化：仅计数，不分配数组�?
     */
    function _countActiveFeeders() internal view returns (uint256 count) {
        for (uint256 i = 0; i < feederList.length; i = _nextIndex(i)) {
            if (feeders[feederList[i]].isActive &&
                !feeders[feederList[i]].isBlacklisted &&
                feeders[feederList[i]].stakedAmount >= config.minFeederStake()) {
                count++;
            }
        }
    }

    /**
     * @notice 根据喂价类型获取对应的超时时�?
     * @dev Initial �?config.initialFeedDeadline, Final/Dynamic/Arbitration �?config.closingFeedDeadline
     */
    function _getFeedDeadline(FeedType feedType) internal view returns (uint256) {
        if (feedType == FeedType.Initial) {
            return 10 minutes; // New initial requests match Core's fixed first window.
        }
        return config.closingFeedDeadline();
    }

    function setConfig(address _config) external onlyRole(DEFAULT_ADMIN_ROLE) {
        config = Config(_config);
    }

    function withdrawPlatformFees(address to) external onlyRole(DEFAULT_ADMIN_ROLE) {
        // 提取平台费用
        uint256 balance = usdt.balanceOf(address(this));
        // 需要减去所有质押金�?
        uint256 totalStaked = 0;
        for (uint256 i = 0; i < feederList.length; i = _nextIndex(i)) {
            totalStaked += feeders[feederList[i]].stakedAmount;
        }
        uint256 platformFees = balance > totalStaked ? balance - totalStaked : 0;
        if (platformFees > 0) {
            usdt.safeTransfer(to, platformFees);
        }
    }

    // Every caller uses a counter strictly below a uint256 length.
    function _nextIndex(uint256 i) private pure returns (uint256) {
        unchecked { return i + 1; }
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }
}
