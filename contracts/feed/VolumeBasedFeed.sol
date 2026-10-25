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
import "../interfaces/IOptionsCore.sol";

/**
 * @title VolumeBasedFeed
 * @notice 跟量成交喂价合约 - 需要真实市场成交量支持的喂价方�?
 * @dev 卖方提交建议价格，喂价员验证后确�?修正/拒绝
 */
contract VolumeBasedFeed is Initializable, AccessControlUpgradeable, ReentrancyGuardUpgradeable, PausableUpgradeable, UUPSUpgradeable {
    using SafeERC20 for IERC20;

    // ==================== Custom Errors ====================
    error CallerIsNotOrderSeller();
    error EvidenceRequired();
    error InvalidRequest();
    error InvalidTimeout();
    error NotAuthorizedFeeder();
    error NotAuthorizedProtocol();
    error NotExpiredYet();
    error NotOperator();
    error OptionsCoreNotSet();
    error OrderDoesNotExist();
    error OrderFeedRuleIsNotVolumeBasedFeed();
    error OrderMustBeLIVEForDynamicFeed();
    error OrderNotInCorrectStatusForFinalFeed();
    error OrderNotInCorrectStatusForInitialFeed();
    error MarginCallMustBeResolvedFirst();
    error SellerFinalFeedGraceActive(uint256 deadline);
    error PendingRequestAlreadyExistsForThisOrderAndFeedType();
    error PriceMustBePositive();
    error ReasonRequired();
    error RequestHasExpired();
    error RequestNotPending();

    // ==================== 角色定义 ====================
    bytes32 public constant FEED_OPERATOR_ROLE = keccak256("FEED_OPERATOR_ROLE");
    bytes32 public constant PROTOCOL_ROLE = keccak256("PROTOCOL_ROLE");
    bytes32 public constant FEEDER_ROLE = keccak256("FEEDER_ROLE");

    // ==================== 数据结构 ====================
    
    /// @notice 跟量成交喂价请求状�?
    enum VolumeBasedFeedStatus {
        Pending,        // 待验�?
        Approved,       // 验证通过，价格合�?
        Rejected,       // 验证拒绝，价格不合理或无成交�?
        Modified,       // 喂价员修正价�?
        Expired,        // 已过�?
        Finalized       // 已完�?
    }

    /// @notice 拒绝原因
    enum RejectReason {
        T_PLUS_X_NOT_MET,       // 不符合T+X行权条件
        NO_TRADING_VOLUME,      // 跟量成交无成交量
        MARKET_CLOSED,          // 市场休市
        PRICE_NOT_AVAILABLE,    // 无法获取价格
        PRICE_UNREASONABLE,     // 价格不合�?
        OTHER                   // 其他原因
    }

    /// @notice 跟量成交喂价请求
    struct VolumeBasedFeedRequest {
        uint256 requestId;
        uint256 orderId;
        address seller;                 // 卖方地址
        uint256 suggestedPrice;         // 卖方建议成交价格
        string priceEvidence;           // 价格依据说明
        uint256 submittedAt;            // 提交时间
        uint256 deadline;               // 验证截止时间
        
        // 验证结果
        bool isVerified;                // 是否已验�?
        address verifiedBy;             // 验证的喂价员地址
        uint256 finalPrice;             // 最终确认价�?
        VolumeBasedFeedStatus status;
        
        // 拒绝信息
        RejectReason rejectReason;
        string rejectDescription;       // 拒绝详细说明
        
        // 喂价类型
        FeedType feedType;              // 期初/期末/动�?
        bool isInitialFeed;             // 是否为期初喂价（拒绝则取消订单）
    }

    // ==================== 状态变�?====================
    Config public config;
    IERC20 public usdt;
    IOptionsCore public optionsCore;

    uint256 public nextRequestId;

    // 请求存储
    mapping(uint256 => VolumeBasedFeedRequest) public requests;
    
    // 订单关联的跟量成交请�?
    mapping(uint256 => uint256[]) public orderVolumeRequests;

    // 验证超时时间（默�?0分钟�?
    uint256 public verificationTimeout;
    // Appended after the original proxy layout so existing request mappings retain their slots.
    mapping(uint256 => uint256) public sellerFinalFeedGraceDeadline;

    // ==================== 事件 ====================
    
    /// @notice 卖方提交建议价格
    event SuggestedPriceSubmitted(
        uint256 indexed requestId,
        uint256 indexed orderId,
        address indexed seller,
        uint256 suggestedPrice,
        string priceEvidence,
        FeedType feedType,
        uint256 timestamp
    );

    event InitialFeedFeeCharged(uint256 indexed orderId, address indexed buyer, address indexed seller, uint256 amountPerParty);

    /// @notice OptionsCore 回调失败
    event CallbackFailed(
        uint256 indexed requestId,
        uint256 indexed orderId,
        string reason
    );

    /// @notice OptionsCore 地址更新
    event OptionsCoreUpdated(
        address indexed oldAddress,
        address indexed newAddress
    );

    /// @notice 喂价员验证通过
    event PriceApproved(
        uint256 indexed requestId,
        address indexed feeder,
        uint256 finalPrice,
        uint256 timestamp
    );

    /// @notice 喂价员修正价�?
    event PriceModified(
        uint256 indexed requestId,
        address indexed feeder,
        uint256 originalPrice,
        uint256 modifiedPrice,
        string reason,
        uint256 timestamp
    );

    /// @notice 喂价员拒�?
    event PriceRejected(
        uint256 indexed requestId,
        address indexed feeder,
        RejectReason reason,
        string description,
        uint256 timestamp
    );

    /// @notice 请求超时
    event RequestExpired(
        uint256 indexed requestId,
        uint256 timestamp
    );

    /// @notice 重新喂价（平仓订单拒绝后�?
    event RefeedRequired(
        uint256 indexed requestId,
        uint256 indexed orderId,
        string reason,
        uint256 timestamp
    );

    event VolumeBasedFeedRequestFailed(
        uint256 indexed requestId,
        uint256 indexed orderId,
        FeedType feedType,
        RejectReason reason,
        string description,
        uint256 timestamp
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
        verificationTimeout = 30 minutes;
        
        _grantRole(DEFAULT_ADMIN_ROLE, _admin);
        _grantRole(FEED_OPERATOR_ROLE, _admin);
    }

    function _authorizeUpgrade(address) internal override onlyRole(DEFAULT_ADMIN_ROLE) {}

    // ==================== 修改�?====================
    modifier onlyOperator() {
        if (!(hasRole(FEED_OPERATOR_ROLE, msg.sender))) revert NotOperator();
        _;
    }

    modifier onlyProtocol() {
        if (!(hasRole(PROTOCOL_ROLE, msg.sender))) revert NotAuthorizedProtocol();
        _;
    }

    modifier onlyFeeder() {
        if (!(hasRole(FEEDER_ROLE, msg.sender))) revert NotAuthorizedFeeder();
        _;
    }

    modifier validRequest(uint256 requestId) {
        if (!(requestId > 0 && requestId < nextRequestId)) revert InvalidRequest();
        _;
    }

    modifier requestPending(uint256 requestId) {
        if (requests[requestId].status != VolumeBasedFeedStatus.Pending) revert RequestNotPending();
        _;
    }

    // ==================== 卖方功能 ====================

    /**
     * @notice 卖方提交建议价格
     * @param orderId 订单ID
     * @param suggestedPrice 建议成交价格
     * @param priceEvidence 价格依据说明（如：上海黄金交易所实时成交价）
     * @param feedType 喂价类型
     * @param isInitialFeed 是否为期初喂�?
     */
    function submitSuggestedPrice(
        uint256 orderId,
        uint256 suggestedPrice,
        string calldata priceEvidence,
        FeedType feedType,
        bool isInitialFeed
    ) external nonReentrant whenNotPaused returns (uint256 requestId) {
        if (suggestedPrice <= 0) revert PriceMustBePositive();
        if (bytes(priceEvidence).length <= 0) revert EvidenceRequired();

        // ===== 业务校验 =====
        // �?订单必须存在�?orderId 有效
        if (address(optionsCore) == address(0)) revert OptionsCoreNotSet();
        Order memory order = optionsCore.getOrder(orderId);
        if (order.orderId <= 0) revert OrderDoesNotExist();

        // �?msg.sender 必须是订单的 seller（买方不得提交建议价格）
        bool buyerTimeoutFinalFeed = feedType == FeedType.Final &&
            msg.sender == order.buyer &&
            sellerFinalFeedGraceDeadline[orderId] > 0 &&
            block.timestamp > sellerFinalFeedGraceDeadline[orderId];
        if (feedType == FeedType.Final && msg.sender == order.buyer && sellerFinalFeedGraceDeadline[orderId] > 0 && block.timestamp <= sellerFinalFeedGraceDeadline[orderId]) {
            revert SellerFinalFeedGraceActive(sellerFinalFeedGraceDeadline[orderId]);
        }
        if (msg.sender != order.seller && !buyerTimeoutFinalFeed) revert CallerIsNotOrderSeller();

        // �?订单�?feedRule 必须�?VolumeBasedFeed
        if (order.feedRule != FeedRule.VolumeBasedFeed) revert OrderFeedRuleIsNotVolumeBasedFeed();

        // �?feedType 必须匹配订单当前状�?
        if (feedType == FeedType.Initial) {
            if (order.status != OrderStatus.MATCHED && order.status != OrderStatus.WAITING_INITIAL_FEED) revert OrderNotInCorrectStatusForInitialFeed();
        } else if (feedType == FeedType.Dynamic) {
            if (order.status != OrderStatus.LIVE) revert OrderMustBeLIVEForDynamicFeed();
        } else if (feedType == FeedType.Final) {
            if (order.status != OrderStatus.LIVE && order.status != OrderStatus.WAITING_FINAL_FEED) revert OrderNotInCorrectStatusForFinalFeed();
            if (order.marginCallDeadline > 0 && block.timestamp <= order.marginCallDeadline) revert MarginCallMustBeResolvedFirst();
        }

        // �?同一 orderId + feedType 不允许存在未完成（Pending）的请求
        if (_hasPendingRequest(orderId, feedType)) revert PendingRequestAlreadyExistsForThisOrderAndFeedType();

        if (feedType == FeedType.Initial) {
            optionsCore.onFeedRequested(orderId, feedType);
            uint256 amountPerParty = 1.5 ether;
            usdt.safeTransferFrom(order.buyer, address(this), amountPerParty);
            usdt.safeTransferFrom(order.seller, address(this), amountPerParty);
            emit InitialFeedFeeCharged(orderId, order.buyer, order.seller, amountPerParty);
        }

        if (feedType == FeedType.Final && msg.sender == order.seller) {
            uint256 requiredSellerMargin = _sellerFinalFeedRequiredMargin(order);
            if (order.currentMargin < requiredSellerMargin) {
                return _recordSellerFinalFeedMarginFailure(order, suggestedPrice, priceEvidence);
            }
        }

        requestId = nextRequestId++;

        requests[requestId] = VolumeBasedFeedRequest({
            requestId: requestId,
            orderId: orderId,
            seller: msg.sender,
            suggestedPrice: suggestedPrice,
            priceEvidence: priceEvidence,
            submittedAt: block.timestamp,
            deadline: block.timestamp + (feedType == FeedType.Initial ? 10 minutes : verificationTimeout),
            isVerified: false,
            verifiedBy: address(0),
            finalPrice: 0,
            status: VolumeBasedFeedStatus.Pending,
            rejectReason: RejectReason.OTHER,
            rejectDescription: "",
            feedType: feedType,
            isInitialFeed: isInitialFeed
        });

        orderVolumeRequests[orderId].push(requestId);

        emit SuggestedPriceSubmitted(
            requestId,
            orderId,
            msg.sender,
            suggestedPrice,
            priceEvidence,
            feedType,
            block.timestamp
        );

        if (feedType == FeedType.Final && sellerFinalFeedGraceDeadline[orderId] > 0) {
            delete sellerFinalFeedGraceDeadline[orderId];
        }

        return requestId;
    }

    // ==================== 喂价员功�?====================

    /**
     * @notice 喂价员验证通过，确认使用卖方建议价�?
     * @param requestId 请求ID
     */
    function _recordSellerFinalFeedMarginFailure(
        Order memory order,
        uint256 suggestedPrice,
        string calldata priceEvidence
    ) internal returns (uint256 requestId) {
        requestId = nextRequestId++;
        uint256 graceDeadline = sellerFinalFeedGraceDeadline[order.orderId];
        if (graceDeadline == 0 || block.timestamp > graceDeadline) {
            graceDeadline = block.timestamp + 1 hours;
            sellerFinalFeedGraceDeadline[order.orderId] = graceDeadline;
        }

        requests[requestId] = VolumeBasedFeedRequest({
            requestId: requestId,
            orderId: order.orderId,
            seller: order.seller,
            suggestedPrice: suggestedPrice,
            priceEvidence: priceEvidence,
            submittedAt: block.timestamp,
            deadline: block.timestamp,
            isVerified: true,
            verifiedBy: address(0),
            finalPrice: 0,
            status: VolumeBasedFeedStatus.Rejected,
            rejectReason: RejectReason.OTHER,
            rejectDescription: "seller_margin_insufficient",
            feedType: FeedType.Final,
            isInitialFeed: false
        });

        orderVolumeRequests[order.orderId].push(requestId);

        emit VolumeBasedFeedRequestFailed(
            requestId,
            order.orderId,
            FeedType.Final,
            RejectReason.OTHER,
            "seller_margin_insufficient",
            block.timestamp
        );
    }

    function _sellerFinalFeedRequiredMargin(Order memory order) internal pure returns (uint256) {
        uint256 rate = order.sellerMaintenanceMarginRate > 0 ? order.sellerMaintenanceMarginRate : order.minMarginRate;
        return (order.notionalUSDT * rate) / 10000;
    }

    function approvePrice(uint256 requestId) 
        external 
        validRequest(requestId) 
        requestPending(requestId)
        onlyFeeder 
        nonReentrant 
        whenNotPaused 
    {
        VolumeBasedFeedRequest storage request = requests[requestId];
        if (block.timestamp > request.deadline) revert RequestHasExpired();

        request.isVerified = true;
        request.verifiedBy = msg.sender;
        request.finalPrice = request.suggestedPrice;
        request.status = VolumeBasedFeedStatus.Approved;

        emit PriceApproved(requestId, msg.sender, request.finalPrice, block.timestamp);

        // 自动回调 OptionsCore
        _callbackOptionsCore(request);
    }

    /**
     * @notice 喂价员修正价�?
     * @param requestId 请求ID
     * @param modifiedPrice 修正后的价格
     * @param reason 修正原因
     */
    function modifyPrice(
        uint256 requestId,
        uint256 modifiedPrice,
        string calldata reason
    ) 
        external 
        validRequest(requestId) 
        requestPending(requestId)
        onlyFeeder 
        nonReentrant 
        whenNotPaused 
    {
        if (modifiedPrice <= 0) revert PriceMustBePositive();
        if (bytes(reason).length <= 0) revert ReasonRequired();

        VolumeBasedFeedRequest storage request = requests[requestId];
        if (block.timestamp > request.deadline) revert RequestHasExpired();

        uint256 originalPrice = request.suggestedPrice;

        request.isVerified = true;
        request.verifiedBy = msg.sender;
        request.finalPrice = modifiedPrice;
        request.status = VolumeBasedFeedStatus.Modified;

        emit PriceModified(
            requestId,
            msg.sender,
            originalPrice,
            modifiedPrice,
            reason,
            block.timestamp
        );

        // 自动回调 OptionsCore
        _callbackOptionsCore(request);
    }

    /**
     * @notice 喂价员拒绝喂�?
     * @param requestId 请求ID
     * @param reason 拒绝原因枚举
     * @param description 详细说明
     */
    function rejectPrice(
        uint256 requestId,
        RejectReason reason,
        string calldata description
    ) 
        external 
        validRequest(requestId) 
        requestPending(requestId)
        onlyFeeder 
        nonReentrant 
        whenNotPaused 
    {
        VolumeBasedFeedRequest storage request = requests[requestId];
        if (block.timestamp > request.deadline) revert RequestHasExpired();

        request.isVerified = true;
        request.verifiedBy = msg.sender;
        request.status = VolumeBasedFeedStatus.Rejected;
        request.rejectReason = reason;
        request.rejectDescription = description;

        emit PriceRejected(requestId, msg.sender, reason, description, block.timestamp);

        // 根据喂价类型处理拒绝后的逻辑
        if (request.isInitialFeed) {
            // 期初订单被拒�?-> 订单将被自动取消（由 OptionsCore 处理�?
        } else {
            // 平仓订单被拒�?-> 需要重新喂价（改为正常喂价�?
            emit RefeedRequired(
                requestId,
                request.orderId,
                "Volume-based feed rejected, requires normal feed",
                block.timestamp
            );
        }
    }


    /**
     * @notice Mark a volume-based feed request as failed by keeper/operator.
     * @dev Used for non-trading sessions or unavailable prices; rolls back OptionsCore when it was already waiting for feed.
     */
    function markRequestFailed(
        uint256 requestId,
        RejectReason reason,
        string calldata description
    )
        external
        validRequest(requestId)
        requestPending(requestId)
        onlyOperator
        nonReentrant
        whenNotPaused
    {
        VolumeBasedFeedRequest storage request = requests[requestId];

        request.isVerified = true;
        request.verifiedBy = msg.sender;
        request.status = VolumeBasedFeedStatus.Rejected;
        request.rejectReason = reason;
        request.rejectDescription = description;

        emit PriceRejected(requestId, msg.sender, reason, description, block.timestamp);
        emit VolumeBasedFeedRequestFailed(
            requestId,
            request.orderId,
            request.feedType,
            reason,
            description,
            block.timestamp
        );

        if (!request.isInitialFeed) {
            emit RefeedRequired(
                requestId,
                request.orderId,
                description,
                block.timestamp
            );
        }

        if (address(optionsCore) != address(0)) {
            try optionsCore.onFeedFailed(request.orderId, request.feedType, description) {
            } catch {
                // Some pending VBF requests have not advanced OptionsCore status yet.
            }
        }
    }

    // ==================== 超时处理 ====================

    /**
     * @notice 标记请求为超�?
     * @param requestId 请求ID
     */
    function markExpired(uint256 requestId) 
        external 
        validRequest(requestId) 
        requestPending(requestId)
    {
        VolumeBasedFeedRequest storage request = requests[requestId];
        if (block.timestamp <= request.deadline) revert NotExpiredYet();

        request.status = VolumeBasedFeedStatus.Expired;

        emit RequestExpired(requestId, block.timestamp);
    }

    // ==================== 查询功能 ====================

    /**
     * @notice 获取请求详情
     */
    function getRequest(uint256 requestId) external view returns (VolumeBasedFeedRequest memory) {
        return requests[requestId];
    }

    /**
     * @notice 获取订单的所有跟量成交请�?
     */
    function getOrderVolumeRequests(uint256 orderId) external view returns (uint256[] memory) {
        return orderVolumeRequests[orderId];
    }

    /**
     * @notice 获取请求的最终价格（如果已完成）
     */
    function getFinalPrice(uint256 requestId) external view returns (uint256, bool) {
        VolumeBasedFeedRequest storage request = requests[requestId];
        bool isValid = request.status == VolumeBasedFeedStatus.Approved ||
                       request.status == VolumeBasedFeedStatus.Modified;
        return (request.finalPrice, isValid);
    }

    /**
     * @notice 检查请求状�?
     */
    function getRequestStatus(uint256 requestId) external view returns (VolumeBasedFeedStatus) {
        return requests[requestId].status;
    }

    /**
     * @notice 检查请求是否已过期
     */
    function isExpired(uint256 requestId) external view returns (bool) {
        VolumeBasedFeedRequest storage request = requests[requestId];
        return block.timestamp > request.deadline && 
               request.status == VolumeBasedFeedStatus.Pending;
    }

    /**
     * @notice 获取拒绝原因的字符串描述
     */
    function getRejectReasonString(RejectReason reason) external pure returns (string memory) {
        if (reason == RejectReason.T_PLUS_X_NOT_MET) return "T+X condition not met";
        if (reason == RejectReason.NO_TRADING_VOLUME) return "No trading volume available";
        if (reason == RejectReason.MARKET_CLOSED) return "Market is closed";
        if (reason == RejectReason.PRICE_NOT_AVAILABLE) return "Price not available";
        if (reason == RejectReason.PRICE_UNREASONABLE) return "Price is unreasonable";
        return "Other reason";
    }

    // ==================== 内部函数 ====================

    /**
     * @dev 检查是否已有相�?orderId + feedType �?Pending 请求
     * @return true = 存在未完成请求，不允许重复提�?
     */
    function _hasPendingRequest(uint256 orderId, FeedType feedType) internal view returns (bool) {
        uint256[] storage reqIds = orderVolumeRequests[orderId];
        for (uint256 i = 0; i < reqIds.length; i++) {
            VolumeBasedFeedRequest storage req = requests[reqIds[i]];
            if (req.feedType == feedType && req.status == VolumeBasedFeedStatus.Pending) {
                return true;
            }
        }
        return false;
    }

    /**
     * @dev 回调 OptionsCore，将确认的价格写入订�?
     *      �?onFeedRequested 同步状态，�?processFeedCallback 写价�?
     *      任一步骤失败都会 revert，不静默吞掉错误
     */
    function _callbackOptionsCore(VolumeBasedFeedRequest storage request) internal {
        if (address(optionsCore) == address(0)) revert OptionsCoreNotSet();

        // �?同步订单状态（MATCHED �?WAITING_INITIAL_FEED 等）
        //    不再 try/catch 静默吞掉 �?失败则整�?approve/modify 回滚
        if (request.feedType != FeedType.Initial) optionsCore.onFeedRequested(request.orderId, request.feedType);

        // �?写入最终价格并推进状态（WAITING_INITIAL_FEED �?LIVE 等）
        //    同样不再 try/catch �?失败则回�?
        optionsCore.processFeedCallback(
            request.orderId,
            request.feedType,
            request.finalPrice
        );

        request.status = VolumeBasedFeedStatus.Finalized;
    }

    // ==================== 管理功能 ====================

    /**
     * @notice 设置 OptionsCore 合约地址
     * @dev VolumeBasedFeed 需�?FEED_PROTOCOL_ROLE 权限才能回调
     */
    function setOptionsCore(address _optionsCore) external onlyRole(DEFAULT_ADMIN_ROLE) {
        address old = address(optionsCore);
        optionsCore = IOptionsCore(_optionsCore);
        emit OptionsCoreUpdated(old, _optionsCore);
    }

    /**
     * @notice 设置验证超时时间
     */
    function setVerificationTimeout(uint256 timeout) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (timeout < 10 minutes || timeout > 2 hours) revert InvalidTimeout();
        verificationTimeout = timeout;
    }

    /**
     * @notice 授权协议角色
     */
    function grantProtocolRole(address protocol) external onlyRole(DEFAULT_ADMIN_ROLE) {
        grantRole(PROTOCOL_ROLE, protocol);
    }

    /**
     * @notice 授权喂价员角�?
     */
    function grantFeederRole(address feeder) external onlyRole(DEFAULT_ADMIN_ROLE) {
        grantRole(FEEDER_ROLE, feeder);
    }

    /**
     * @notice 批量授权喂价�?
     */
    function grantFeederRoleBatch(address[] calldata feeders) external onlyRole(DEFAULT_ADMIN_ROLE) {
        for (uint256 i = 0; i < feeders.length; i++) {
            grantRole(FEEDER_ROLE, feeders[i]);
        }
    }

    /**
     * @notice 撤销喂价员角�?
     */
    function revokeFeederRole(address feeder) external onlyRole(DEFAULT_ADMIN_ROLE) {
        revokeRole(FEEDER_ROLE, feeder);
    }

    function setConfig(address _config) external onlyRole(DEFAULT_ADMIN_ROLE) {
        config = Config(_config);
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }
}
