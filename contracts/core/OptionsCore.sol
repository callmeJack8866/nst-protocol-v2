// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "../libraries/NSTTypes.sol";
import "../interfaces/IOptionsCore.sol";
import "../interfaces/ISeatManager.sol";
import "../vault/VaultManager.sol";
import "./Config.sol";

/**
 * @title OptionsCore
 * @notice 期权核心合约 - 订单创建、撮合、喂价
 * @dev 结算/保证金/仲裁功能已拆分到 OptionsSettlement 合约
 */
contract OptionsCore is IOptionsCore, AccessControl, ReentrancyGuard, Pausable {
    using SafeERC20 for IERC20;

    // ==================== Custom Errors ====================
    error ArbitrationWindowOutOfConfigRange();
    error CannotAcceptOwnOrder();
    error CannotCancelAfterMatch();
    error ConsecutiveDaysExceedsConfigMaximum();
    error DynamicFeedOnlyForLIVEOrders();
    error ExerciseDelayOutOfConfigRange();
    error ExpiryMustBeInFuture();
    error InvalidOrderId();
    error InvalidPrice();
    error InvalidQuote();
    error InvalidStatus();
    error MarginCallDeadlineOutOfConfigRange();
    error MarginRateBelowConfigMinimum();
    error MarginRateTooLow();
    error MaxActiveQuotesReachedForThisOrder();
    error MinMarginRateBelowConfigMinimum();
    error NotASellerOrder();
    error NotAwaitingFinalFeed();
    error NotAwaitingInitialFeed();
    error NotBuyer();
    error NotInArbitration();
    error NotInRFQPhase();
    error NotionalMustBePositive();
    error NotQuoteOwner();
    error NotSeller();
    error OrderNotAcceptingQuotes();
    error OrderNotAvailable();
    error PremiumRateTooHigh();
    error QuoteExpired();
    error QuoteNotActive();
    error RFQNotExpiredYet();

    // ==================== 角色定义 ====================
    bytes32 public constant FEED_PROTOCOL_ROLE = keccak256("FEED_PROTOCOL_ROLE");
    bytes32 public constant SETTLEMENT_ROLE = keccak256("SETTLEMENT_ROLE");

    // ==================== 状态变量 ====================
    Config public config;
    VaultManager public vaultManager;
    IERC20 public usdt;
    ISeatManager public seatManager;

    uint256 public nextOrderId = 1;
    uint256 public nextQuoteId = 1;

    // 订单存储
    mapping(uint256 => Order) public orders;
    mapping(uint256 => Quote[]) public orderQuotes;
    mapping(uint256 => Quote) public quotes;

    // 用户订单索引
    mapping(address => uint256[]) public buyerOrders;
    mapping(address => uint256[]) public sellerOrders;

    // 订单检索索引
    mapping(string => uint256[]) private ordersByCountry;
    mapping(string => uint256[]) private ordersByMarket;
    mapping(string => uint256[]) private ordersByCode;

    // ==================== 事件 ====================

    /// @notice 动态喂价后发现保证金不足，需追保（由 marginKeeper 监听并触发链上 triggerMarginCall）
    event DynamicFeedMarginAlert(
        uint256 indexed orderId,
        address indexed seller,
        uint256 currentMargin,
        uint256 minRequired,
        uint256 lastFeedPrice
    );

    // ==================== 构造函数 ====================
    constructor(
        address _config,
        address _vaultManager,
        address _seatManager,
        address _usdt,
        address _admin
    ) {
        config = Config(_config);
        vaultManager = VaultManager(_vaultManager);
        if (_seatManager != address(0)) {
            seatManager = ISeatManager(_seatManager);
        }
        usdt = IERC20(_usdt);
        
        _grantRole(DEFAULT_ADMIN_ROLE, _admin);
    }

    // ==================== 修改器 ====================
    modifier validOrder(uint256 orderId) {
        if (!(orderId > 0 && orderId < nextOrderId)) revert InvalidOrderId();
        _;
    }

    modifier onlyBuyer(uint256 orderId) {
        if (msg.sender != orders[orderId].buyer) revert NotBuyer();
        _;
    }

    modifier onlySeller(uint256 orderId) {
        if (msg.sender != orders[orderId].seller) revert NotSeller();
        _;
    }

    modifier inStatus(uint256 orderId, OrderStatus status) {
        if (orders[orderId].status != status) revert InvalidStatus();
        _;
    }

    // ==================== 买方功能 ====================

    /**
     * @notice 买方创建询价订单
     */
    function createBuyerRFQ(
        string calldata underlyingName,
        string calldata underlyingCode,
        string calldata market,
        string calldata country,
        string calldata refPrice,
        Direction direction,
        uint256 notionalUSDT,
        uint256 expiryTimestamp,
        uint256 maxPremiumRate,
        uint256 minMarginRate,
        SellerType acceptedSellerType,
        address designatedSeller,
        uint256 arbitrationWindow,
        uint256 marginCallDeadline,
        bool dividendAdjustment,
        LiquidationRule liquidationRule,
        uint8 consecutiveDays,
        uint8 dailyLimitPercent,
        FeedRule feedRule
    ) external override nonReentrant whenNotPaused returns (uint256 orderId) {
        if (notionalUSDT <= 0) revert NotionalMustBePositive();
        if (expiryTimestamp <= block.timestamp) revert ExpiryMustBeInFuture();

        // Config 约束校验
        if (minMarginRate < config.minMarginRate()) revert MinMarginRateBelowConfigMinimum();
        if (arbitrationWindow < config.minArbitrationWindow() || arbitrationWindow > config.maxArbitrationWindow()) revert ArbitrationWindowOutOfConfigRange();
        if (marginCallDeadline < config.minMarginCallDeadline() || marginCallDeadline > config.maxMarginCallDeadline()) revert MarginCallDeadlineOutOfConfigRange();
        if (consecutiveDays > config.maxConsecutiveDays()) revert ConsecutiveDaysExceedsConfigMaximum();

        // 收取建仓手续费 1U（通过 VaultManager 正式入账到利润池）
        vaultManager.collectFee(msg.sender, address(usdt), config.creationFee(), "creation_fee");

        orderId = nextOrderId++;
        Order storage order = orders[orderId];
        order.orderId = orderId;
        order.buyer = msg.sender;
        order.underlyingName = underlyingName;
        order.underlyingCode = underlyingCode;
        order.market = market;
        order.country = country;
        order.refPrice = refPrice;
        order.direction = direction;
        order.notionalUSDT = notionalUSDT;
        order.expiryTimestamp = expiryTimestamp;
        order.maxPremiumRate = maxPremiumRate;
        order.minMarginRate = minMarginRate;
        order.sellerType = acceptedSellerType;
        order.designatedSeller = designatedSeller;
        order.arbitrationWindow = arbitrationWindow;
        // NOTE: marginCallDeadline 参数在 createBuyerRFQ 中用于配置/范围校验，
        //       但不直接赋值给 order.marginCallDeadline（该字段初始为 0，
        //       仅由 triggerMarginCall 在追保触发时写入实际截止时间戳）
        order.dividendAdjustment = dividendAdjustment;
        order.exerciseDelay = 0;
        // 新增：平仓规则和喂价规则
        order.liquidationRule = liquidationRule;
        order.consecutiveDays = consecutiveDays;
        order.dailyLimitPercent = dailyLimitPercent;
        order.feedRule = feedRule;
        order.status = OrderStatus.RFQ_CREATED;
        order.createdAt = block.timestamp;

        buyerOrders[msg.sender].push(orderId);
        ordersByCountry[country].push(orderId);
        ordersByMarket[market].push(orderId);
        ordersByCode[underlyingCode].push(orderId);

        emit OrderCreated(orderId, msg.sender, true, block.timestamp);
        emit OrderStatusChanged(orderId, OrderStatus.RFQ_CREATED, OrderStatus.RFQ_CREATED, "created", block.timestamp);

        return orderId;
    }

    /**
     * @notice 买方选择卖方报价成交
     */
    function acceptQuote(uint256 quoteId) external override nonReentrant whenNotPaused {
        Quote storage quote = quotes[quoteId];
        if (quote.status != QuoteStatus.Active) revert QuoteNotActive();
        if (block.timestamp > quote.expiresAt) revert QuoteExpired();

        Order storage order = orders[quote.orderId];
        if (msg.sender != order.buyer) revert NotBuyer();

        OrderStatus oldStatus = order.status;
        order.status = OrderStatus.MATCHED;
        order.seller = quote.seller;
        order.premiumAmount = quote.premiumAmount;
        order.initialMargin = quote.marginAmount;
        order.currentMargin = quote.marginAmount;
        order.liquidationRule = quote.liquidationRule;
        order.consecutiveDays = quote.consecutiveDays;
        order.dailyLimitPercent = quote.dailyLimitPercent;
        order.matchedAt = block.timestamp;

        uint256 tradingFee = (order.notionalUSDT * config.tradingFeeRate()) / 10000;
        // 权利金存入买方保证金账户（结算时由 transferMargin 划给卖方）
        vaultManager.depositMargin(msg.sender, address(usdt), quote.premiumAmount);
        // 交易手续费入利润池
        vaultManager.collectFee(msg.sender, address(usdt), tradingFee, "trading_fee");

        sellerOrders[quote.seller].push(order.orderId);

        // 将其他报价设为拒绝
        Quote[] storage allQuotes = orderQuotes[order.orderId];
        for (uint256 i = 0; i < allQuotes.length; i++) {
            if (allQuotes[i].quoteId != quoteId && allQuotes[i].status == QuoteStatus.Active) {
                allQuotes[i].status = QuoteStatus.Rejected;
            }
        }

        // H4: Update seat exposure for seat-based sellers
        if (address(seatManager) != address(0)) {
            try seatManager.updateExposure(order.seller, order.notionalUSDT, true) {} catch {}
        }

        emit OrderMatched(order.orderId, order.buyer, order.seller, block.timestamp);
        emit OrderStatusChanged(order.orderId, oldStatus, OrderStatus.MATCHED, "quote accepted", block.timestamp);
    }

    /**
     * @notice 买方直接承接卖方挂单
     */
    function acceptSellerOrder(uint256 orderId) external 
        validOrder(orderId) 
        nonReentrant 
        whenNotPaused 
    {
        Order storage order = orders[orderId];
        if (order.status != OrderStatus.RFQ_CREATED) revert OrderNotAvailable();
        if (order.seller == address(0)) revert NotASellerOrder();
        if (msg.sender == order.seller) revert CannotAcceptOwnOrder();

        order.buyer = msg.sender;
        OrderStatus oldStatus = order.status;
        order.status = OrderStatus.MATCHED;
        order.matchedAt = block.timestamp;

        uint256 tradingFee = (order.notionalUSDT * config.tradingFeeRate()) / 10000;
        // 权利金存入买方保证金账户（结算时由 transferMargin 划给卖方）
        vaultManager.depositMargin(msg.sender, address(usdt), order.premiumAmount);
        // 交易手续费入利润池
        vaultManager.collectFee(msg.sender, address(usdt), tradingFee, "trading_fee");

        buyerOrders[msg.sender].push(orderId);
        
        // H4: Update seat exposure for seat-based sellers
        if (address(seatManager) != address(0)) {
            try seatManager.updateExposure(order.seller, order.notionalUSDT, true) {} catch {}
        }

        emit OrderMatched(order.orderId, order.buyer, order.seller, block.timestamp);
        emit OrderStatusChanged(order.orderId, oldStatus, OrderStatus.MATCHED, "seller order accepted", block.timestamp);
    }

    /**
     * @notice 买方发起喂价请求（发射事件供 FeedEngine 监听）
     */
    function requestFeed(uint256 orderId, FeedTier tier) external payable override 
        validOrder(orderId) 
        onlyBuyer(orderId) 
        nonReentrant 
        whenNotPaused 
    {
        Order storage order = orders[orderId];

        FeedType feedType;
        if (order.status == OrderStatus.MATCHED) {
            feedType = FeedType.Initial;
            OrderStatus oldStatus = order.status;
            order.status = OrderStatus.WAITING_INITIAL_FEED;
            emit OrderStatusChanged(orderId, oldStatus, OrderStatus.WAITING_INITIAL_FEED, "initial feed requested", block.timestamp);
        } else if (order.status == OrderStatus.WAITING_FINAL_FEED) {
            feedType = FeedType.Final;
        } else if (order.status == OrderStatus.LIVE) {
            feedType = FeedType.Dynamic;
        } else {
            revert("OptionsCore: invalid status for feed request");
        }

        emit FeedRequestEmitted(
            orderId,
            order.underlyingCode,
            order.market,
            order.country,
            feedType,
            tier,
            msg.sender,
            order.notionalUSDT,
            block.timestamp
        );
    }

    /**
     * @notice 买方取消未成交的RFQ
     * @dev QUOTING 状态下需退还所有卖方报价保证金
     */
    function cancelRFQ(uint256 orderId) external override 
        validOrder(orderId) 
        onlyBuyer(orderId) 
        nonReentrant 
        whenNotPaused 
    {
        Order storage order = orders[orderId];
        if (order.status != OrderStatus.RFQ_CREATED && order.status != OrderStatus.QUOTING) revert CannotCancelAfterMatch();

        // QUOTING 状态下退还所有卖方报价保证金
        if (order.status == OrderStatus.QUOTING) {
            _refundAllQuoteMargins(orderId);
        }

        OrderStatus oldStatus = order.status;
        order.status = OrderStatus.CANCELLED;

        emit OrderCancelled(orderId, "buyer cancelled", block.timestamp);
        emit OrderStatusChanged(orderId, oldStatus, OrderStatus.CANCELLED, "buyer cancelled", block.timestamp);
    }

    /**
     * @notice RFQ 超时未成交自动取消
     * @dev 超过 rfqValidityPeriod 后任何人可触发
     */
    function cancelRFQDueToTimeout(uint256 orderId) external 
        validOrder(orderId)
        nonReentrant 
        whenNotPaused 
    {
        Order storage order = orders[orderId];
        if (order.status != OrderStatus.RFQ_CREATED && order.status != OrderStatus.QUOTING) revert NotInRFQPhase();
        if (!(block.timestamp > order.createdAt + config.rfqValidityPeriod())) revert RFQNotExpiredYet();

        // 退还所有卖方报价保证金
        if (order.status == OrderStatus.QUOTING) {
            _refundAllQuoteMargins(orderId);
        }

        OrderStatus oldStatus = order.status;
        order.status = OrderStatus.CANCELLED;

        emit OrderCancelled(orderId, "rfq timeout", block.timestamp);
        emit OrderStatusChanged(orderId, oldStatus, OrderStatus.CANCELLED, "rfq timeout", block.timestamp);
    }

    /**
     * @notice 内部函数：退还订单所有报价的卖方保证金
     */
    /**
     * @notice 卖方取消未成交的卖方挂单
     * @dev 仅限尚未被买方承接的卖方订单，取消后退还卖方初始保证金
     */
    function cancelSellerOrder(uint256 orderId) external override
        validOrder(orderId)
        nonReentrant
        whenNotPaused
    {
        Order storage order = orders[orderId];
        if (order.seller != msg.sender) revert NotSeller();
        if (order.buyer != address(0)) revert CannotCancelAfterMatch();
        if (order.status != OrderStatus.RFQ_CREATED) revert CannotCancelAfterMatch();

        uint256 refundAmount = order.currentMargin;
        OrderStatus oldStatus = order.status;
        order.currentMargin = 0;
        order.status = OrderStatus.CANCELLED;

        if (refundAmount > 0) {
            vaultManager.withdrawMargin(msg.sender, address(usdt), refundAmount);
        }

        emit OrderCancelled(orderId, "seller cancelled", block.timestamp);
        emit OrderStatusChanged(orderId, oldStatus, OrderStatus.CANCELLED, "seller cancelled", block.timestamp);
    }

    function _refundAllQuoteMargins(uint256 orderId) internal {
        Quote[] storage allQuotes = orderQuotes[orderId];
        for (uint256 i = 0; i < allQuotes.length; i++) {
            Quote storage q = allQuotes[i];
            if (q.status == QuoteStatus.Active && q.marginAmount > 0) {
                q.status = QuoteStatus.Expired;
                vaultManager.withdrawMargin(q.seller, address(usdt), q.marginAmount);
                emit QuoteMarginRefunded(orderId, q.quoteId, q.seller, q.marginAmount, block.timestamp);
            }
        }
    }

    // ==================== 卖方功能 ====================

    /**
     * @notice 卖方创建卖单
     */
    function createSellerOrder(
        string calldata underlyingName,
        string calldata underlyingCode,
        string calldata market,
        string calldata country,
        string calldata refPrice,
        Direction direction,
        uint256 notionalUSDT,
        uint256 expiryTimestamp,
        uint256 premiumRate,
        uint256 marginAmount,
        LiquidationRule liquidationRule,
        uint8 consecutiveDays,
        uint8 dailyLimitPercent,
        uint256 arbitrationWindow,
        bool dividendAdjustment,
        uint8 exerciseDelay,
        FeedRule feedRule
    ) external override nonReentrant whenNotPaused returns (uint256 orderId) {
        if (notionalUSDT <= 0) revert NotionalMustBePositive();
        if (expiryTimestamp <= block.timestamp) revert ExpiryMustBeInFuture();

        // Config 约束校验
        if (exerciseDelay < config.minExerciseDelay() || exerciseDelay > config.maxExerciseDelay()) revert ExerciseDelayOutOfConfigRange();
        if (consecutiveDays > config.maxConsecutiveDays()) revert ConsecutiveDaysExceedsConfigMaximum();
        if (arbitrationWindow < config.minArbitrationWindow() || arbitrationWindow > config.maxArbitrationWindow()) revert ArbitrationWindowOutOfConfigRange();

        // 手续费入利润池，保证金入卖方保证金账户
        vaultManager.collectFee(msg.sender, address(usdt), config.creationFee(), "creation_fee");
        vaultManager.depositMargin(msg.sender, address(usdt), marginAmount);

        orderId = nextOrderId++;
        Order storage order = orders[orderId];
        order.orderId = orderId;
        order.seller = msg.sender;
        order.underlyingName = underlyingName;
        order.underlyingCode = underlyingCode;
        order.market = market;
        order.country = country;
        order.refPrice = refPrice;
        order.direction = direction;
        order.notionalUSDT = notionalUSDT;
        order.expiryTimestamp = expiryTimestamp;
        order.premiumAmount = (notionalUSDT * premiumRate) / 10000;
        order.initialMargin = marginAmount;
        order.currentMargin = marginAmount;
        order.liquidationRule = liquidationRule;
        order.consecutiveDays = consecutiveDays;
        order.dailyLimitPercent = dailyLimitPercent;
        order.arbitrationWindow = arbitrationWindow;
        order.dividendAdjustment = dividendAdjustment;
        order.exerciseDelay = exerciseDelay;
        order.feedRule = feedRule;
        order.status = OrderStatus.RFQ_CREATED;
        order.createdAt = block.timestamp;

        sellerOrders[msg.sender].push(orderId);
        ordersByCountry[country].push(orderId);
        ordersByMarket[market].push(orderId);
        ordersByCode[underlyingCode].push(orderId);

        emit OrderCreated(orderId, msg.sender, false, block.timestamp);
        emit OrderStatusChanged(orderId, OrderStatus.RFQ_CREATED, OrderStatus.RFQ_CREATED, "seller order created", block.timestamp);

        return orderId;
    }

    /**
     * @notice 卖方对买方RFQ报价
     */
    function submitQuote(
        uint256 orderId,
        uint256 premiumRate,
        uint256 marginRate,
        LiquidationRule liquidationRule,
        uint8 consecutiveDays,
        uint8 dailyLimitPercent
    ) external override validOrder(orderId) nonReentrant whenNotPaused returns (uint256 quoteId) {
        Order storage order = orders[orderId];
        if (order.status != OrderStatus.RFQ_CREATED && order.status != OrderStatus.QUOTING) revert OrderNotAcceptingQuotes();

        // 报价数量限制
        uint256 activeQuoteCount = 0;
        Quote[] storage existingQuotes = orderQuotes[orderId];
        for (uint256 i = 0; i < existingQuotes.length; i++) {
            if (existingQuotes[i].status == QuoteStatus.Active) {
                activeQuoteCount++;
            }
        }
        if (activeQuoteCount >= config.maxQuotesPerBuyerOrder()) revert MaxActiveQuotesReachedForThisOrder();

        // consecutiveDays 校验
        if (consecutiveDays > config.maxConsecutiveDays()) revert ConsecutiveDaysExceedsConfigMaximum();

        // marginRate 必须 >= Config 最低保证金率
        if (marginRate < config.minMarginRate()) revert MarginRateBelowConfigMinimum();

        uint256 premiumAmount = (order.notionalUSDT * premiumRate) / 10000;
        uint256 marginAmount = (order.notionalUSDT * marginRate) / 10000;

        if (order.maxPremiumRate > 0) {
            if (premiumRate > order.maxPremiumRate) revert PremiumRateTooHigh();
        }
        if (marginRate < order.minMarginRate) revert MarginRateTooLow();

        // 报价保证金入卖方保证金账户
        vaultManager.depositMargin(msg.sender, address(usdt), marginAmount);

        quoteId = nextQuoteId++;

        Quote memory quote = Quote({
            quoteId: quoteId,
            orderId: orderId,
            seller: msg.sender,
            sellerType: SellerType.FreeSeller,
            premiumRate: premiumRate,
            premiumAmount: premiumAmount,
            marginRate: marginRate,
            marginAmount: marginAmount,
            createdAt: block.timestamp,
            expiresAt: block.timestamp + config.quoteValidityPeriod(),
            status: QuoteStatus.Active,
            liquidationRule: liquidationRule,
            consecutiveDays: consecutiveDays,
            dailyLimitPercent: dailyLimitPercent
        });

        quotes[quoteId] = quote;
        orderQuotes[orderId].push(quote);

        if (order.status == OrderStatus.RFQ_CREATED) {
            order.status = OrderStatus.QUOTING;
        }

        emit QuoteSubmitted(orderId, quoteId, msg.sender, premiumRate, block.timestamp);

        return quoteId;
    }

    /**
     * @notice Cancel a quote (only quote owner)
     */
    function cancelQuote(uint256 quoteId) external override nonReentrant whenNotPaused {
        Quote storage quote = quotes[quoteId];
        if (quote.quoteId <= 0) revert InvalidQuote();
        if (msg.sender != quote.seller) revert NotQuoteOwner();
        if (quote.status != QuoteStatus.Active) revert QuoteNotActive();

        quote.status = QuoteStatus.Rejected;

        // Refund margin
        if (quote.marginAmount > 0) {
            vaultManager.withdrawMargin(quote.seller, address(usdt), quote.marginAmount);
        }
    }

    // ==================== Settlement Cross-Contract Write Interface ====================

    /**
     * @notice 更新订单状态（仅 Settlement 合约可调用）
     */
    function updateOrderStatus(uint256 orderId, OrderStatus newStatus) external 
        validOrder(orderId) onlyRole(SETTLEMENT_ROLE) 
    {
        orders[orderId].status = newStatus;
    }

    /**
     * @notice 更新订单保证金（仅 Settlement 合约可调用）
     */
    function updateOrderMargin(uint256 orderId, uint256 newMargin) external 
        validOrder(orderId) onlyRole(SETTLEMENT_ROLE) 
    {
        orders[orderId].currentMargin = newMargin;
    }

    /**
     * @notice 更新订单价格（仅 Settlement 合约可调用）
     */
    function updateOrderPrice(uint256 orderId, uint256 newPrice) external 
        validOrder(orderId) onlyRole(SETTLEMENT_ROLE) 
    {
        orders[orderId].lastFeedPrice = newPrice;
    }

    /**
     * @notice 更新订单结算时间（仅 Settlement 合约可调用）
     */
    function updateOrderSettledAt(uint256 orderId, uint256 timestamp) external 
        validOrder(orderId) onlyRole(SETTLEMENT_ROLE) 
    {
        orders[orderId].settledAt = timestamp;
    }

    /**
     * @notice 更新追保截止时间（仅 Settlement 合约可调用）
     */
    function updateOrderMarginCallDeadline(uint256 orderId, uint256 deadline) external 
        validOrder(orderId) onlyRole(SETTLEMENT_ROLE) 
    {
        orders[orderId].marginCallDeadline = deadline;
    }

    /**
     * @notice 更新订单累计分红（仅 Settlement 合约可调用）
     */
    function updateOrderDividend(uint256 orderId, uint256 amount) external 
        validOrder(orderId) onlyRole(SETTLEMENT_ROLE) 
    {
        orders[orderId].dividendAmount = amount;
    }

    /**
     * @notice 更新订单行权价（仅 Settlement 合约可调用）
     */
    function updateOrderStrikePrice(uint256 orderId, uint256 price) external 
        validOrder(orderId) onlyRole(SETTLEMENT_ROLE) 
    {
        orders[orderId].strikePrice = price;
    }

    /**
     * @notice 更新终轮喂价请求发起时间（仅 Settlement 合约可调用）
     */
    function updateOrderFinalFeedRequestedAt(uint256 orderId, uint256 timestamp) external 
        validOrder(orderId) onlyRole(SETTLEMENT_ROLE) 
    {
        orders[orderId].finalFeedRequestedAt = timestamp;
    }

    // ==================== 查询功能 ====================

    function getOrder(uint256 orderId) external view override returns (Order memory) {
        return orders[orderId];
    }

    function getQuotes(uint256 orderId) external view override returns (Quote[] memory) {
        return orderQuotes[orderId];
    }

    function getBuyerOrders(address buyer) external view override returns (uint256[] memory) {
        return buyerOrders[buyer];
    }

    function getSellerOrders(address seller) external view override returns (uint256[] memory) {
        return sellerOrders[seller];
    }

    function getOrdersByCountry(string calldata country) external view returns (uint256[] memory) {
        return ordersByCountry[country];
    }

    function getOrdersByMarket(string calldata market) external view returns (uint256[] memory) {
        return ordersByMarket[market];
    }

    // ==================== 管理功能 ====================

    function setConfig(address _config) external onlyRole(DEFAULT_ADMIN_ROLE) {
        config = Config(_config);
    }

    function setVaultManager(address _vaultManager) external onlyRole(DEFAULT_ADMIN_ROLE) {
        vaultManager = VaultManager(_vaultManager);
    }

    function setSeatManager(address _seatManager) external onlyRole(DEFAULT_ADMIN_ROLE) {
        seatManager = ISeatManager(_seatManager);
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    // ==================== 喂价回调 ====================

    /**
     * @notice [DEPRECATED] 处理期初喂价结果 — admin 紧急/手动使用
     * @dev 内部转发到 _processFeedCallbackInternal，逻辑与 processFeedCallback(Initial) 一致
     *      正式路径请使用 FeedProtocol 自动回调 processFeedCallback
     */
    function processInitialFeedResult(
        uint256 orderId, 
        uint256 initialPrice
    ) external validOrder(orderId) onlyRole(DEFAULT_ADMIN_ROLE) {
        _processFeedCallbackInternal(orderId, FeedType.Initial, initialPrice);
    }

    /**
     * @notice [DEPRECATED] 处理期末喂价结果 — admin 紧急/手动使用
     * @dev 内部转发到 _processFeedCallbackInternal，逻辑与 processFeedCallback(Final) 一致
     *      正式路径请使用 FeedProtocol 自动回调 processFeedCallback
     */
    function processFinalFeedResult(
        uint256 orderId, 
        uint256 finalPrice
    ) external validOrder(orderId) onlyRole(DEFAULT_ADMIN_ROLE) {
        _processFeedCallbackInternal(orderId, FeedType.Final, finalPrice);
    }

    /**
     * @notice FeedProtocol 通知：已创建喂价请求，同步更新订单状态
     * @dev 当前端通过 FeedProtocol.requestFeedPublic 发起喂价时，
     *      FeedProtocol 调用此函数同步 OptionsCore 订单状态，
     *      确保链上状态与 UI 状态一致
     *      Initial  → MATCHED → WAITING_INITIAL_FEED
     *      Dynamic  → LIVE（不变）
     *      Final    → LIVE → WAITING_FINAL_FEED（如当前是 LIVE）
     */
    function onFeedRequested(
        uint256 orderId,
        FeedType feedType
    ) external override validOrder(orderId) onlyRole(FEED_PROTOCOL_ROLE) {
        Order storage order = orders[orderId];

        if (feedType == FeedType.Initial) {
            if (order.status == OrderStatus.MATCHED) {
                OrderStatus oldStatus = order.status;
                order.status = OrderStatus.WAITING_INITIAL_FEED;
                emit OrderStatusChanged(orderId, oldStatus, OrderStatus.WAITING_INITIAL_FEED, "feed requested via FeedProtocol", block.timestamp);
            }
            // 已经是 WAITING_INITIAL_FEED 则不重复变更
        } else if (feedType == FeedType.Final) {
            if (order.status == OrderStatus.LIVE) {
                OrderStatus oldStatus = order.status;
                order.status = OrderStatus.WAITING_FINAL_FEED;
                order.finalFeedRequestedAt = block.timestamp;
                emit OrderStatusChanged(orderId, oldStatus, OrderStatus.WAITING_FINAL_FEED, "final feed requested via FeedProtocol", block.timestamp);
            }
        }
        // Dynamic 和 Arbitration 不需要状态变更
    }

    /**
     * @notice FeedEngine 喂价完成后自动回调（正式路径）
     * @dev 处理四种喂价类型：
     *      Initial  → 设置行权价 + lastFeedPrice，状态 → LIVE
     *      Dynamic  → 仅更新 lastFeedPrice，状态保持 LIVE（用于保证金风控）
     *      Final    → 更新 lastFeedPrice，状态 → PENDING_SETTLEMENT
     *      Arbitration → 更新 lastFeedPrice，状态 → PENDING_SETTLEMENT
     */
    function processFeedCallback(
        uint256 orderId, 
        FeedType feedType, 
        uint256 finalPrice
    ) external override validOrder(orderId) onlyRole(FEED_PROTOCOL_ROLE) {
        _processFeedCallbackInternal(orderId, feedType, finalPrice);
    }

    /**
     * @dev 统一的喂价结果处理内部函数
     *      所有外部入口（processFeedCallback / processInitialFeedResult / processFinalFeedResult）
     *      都转发到此函数，确保状态变更逻辑唯一
     */
    function _processFeedCallbackInternal(
        uint256 orderId,
        FeedType feedType,
        uint256 finalPrice
    ) internal {
        Order storage order = orders[orderId];
        if (finalPrice <= 0) revert InvalidPrice();

        if (feedType == FeedType.Initial) {
            if (order.status != OrderStatus.MATCHED && order.status != OrderStatus.WAITING_INITIAL_FEED) revert NotAwaitingInitialFeed();
            order.strikePrice = finalPrice;
            order.lastFeedPrice = finalPrice;
            OrderStatus oldStatus = order.status;
            order.status = OrderStatus.LIVE;
            emit OrderStatusChanged(orderId, oldStatus, OrderStatus.LIVE, "initial feed callback", block.timestamp);

        } else if (feedType == FeedType.Dynamic) {
            if (order.status != OrderStatus.LIVE) revert DynamicFeedOnlyForLIVEOrders();
            order.lastFeedPrice = finalPrice;

            // ==============================
            // 动态喂价后驱动风险状态
            // 计算当前最低保证金要求：notionalUSDT * minMarginRate / 10000
            // 如果当前保证金不足，发出追保预警事件（由 marginKeeper 监听后链上触发 triggerMarginCall）
            // ==============================
            if (order.minMarginRate > 0 && order.notionalUSDT > 0) {
                uint256 minRequired = (order.notionalUSDT * order.minMarginRate) / 10000;
                if (order.currentMargin < minRequired && order.marginCallDeadline == 0) {
                    emit DynamicFeedMarginAlert(
                        orderId,
                        order.seller,
                        order.currentMargin,
                        minRequired,
                        finalPrice
                    );
                }
            }

            emit OrderStatusChanged(orderId, OrderStatus.LIVE, OrderStatus.LIVE, "dynamic feed callback", block.timestamp);


        } else if (feedType == FeedType.Final) {
            if (order.status != OrderStatus.LIVE && order.status != OrderStatus.WAITING_FINAL_FEED) revert NotAwaitingFinalFeed();
            order.lastFeedPrice = finalPrice;
            OrderStatus oldStatus = order.status;
            order.status = OrderStatus.PENDING_SETTLEMENT;
            order.settledAt = block.timestamp;
            emit OrderStatusChanged(orderId, oldStatus, OrderStatus.PENDING_SETTLEMENT, "final feed callback", block.timestamp);

        } else if (feedType == FeedType.Arbitration) {
            if (order.status != OrderStatus.ARBITRATION) revert NotInArbitration();
            order.lastFeedPrice = finalPrice;
            OrderStatus oldStatus = order.status;
            order.status = OrderStatus.PENDING_SETTLEMENT;
            order.settledAt = block.timestamp;
            emit OrderStatusChanged(orderId, oldStatus, OrderStatus.PENDING_SETTLEMENT, "arbitration feed callback", block.timestamp);
        }
    }

    /**
     * @notice 将 uint256 转换为字符串
     */
    function _uintToString(uint256 value) internal pure returns (string memory) {
        if (value == 0) {
            return "0";
        }
        uint256 temp = value;
        uint256 digits;
        while (temp != 0) {
            digits++;
            temp /= 10;
        }
        bytes memory buffer = new bytes(digits);
        while (value != 0) {
            digits -= 1;
            buffer[digits] = bytes1(uint8(48 + uint256(value % 10)));
            value /= 10;
        }
        return string(buffer);
    }
}
