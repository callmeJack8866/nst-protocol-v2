var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// frontend/src/utils/sellerOrderPresentation.test.ts
var import_strict = __toESM(require("node:assert/strict"), 1);
var import_node_test = __toESM(require("node:test"), 1);
var import_ethers2 = require("ethers");

// frontend/src/contracts/abis.ts
var OptionsCoreABI = [
  // Errors
  "error CannotQuoteOwnOrder()",
  "error CannotAcceptOwnOrder()",
  "error OrderNotAcceptingQuotes()",
  "error OrderExpired()",
  "error MaxActiveQuotesReachedForThisOrder()",
  "error MarginCallDeadlineOutOfConfigRange()",
  "error MarginRateBelowConfigMinimum()",
  "error MarginRateTooLow()",
  "error PremiumRateTooHigh()",
  "error OvernightRateTooHigh()",
  "error SellerAlreadyQuotedThisRFQ()",
  "error NotSeller()",
  "error SeatCannotTakeOrder()",
  "error BuyerExecutionRulesAreImmutable()",
  "error InvalidProfitShareRate()",
  // Functions
  "function DEFAULT_ADMIN_ROLE() view returns (bytes32)",
  "function FEED_PROTOCOL_ROLE() view returns (bytes32)",
  "function SETTLEMENT_ROLE() view returns (bytes32)",
  "function acceptQuote(uint256 quoteId)",
  "function acceptSellerOrder(uint256 orderId)",
  "function confirmTradeAfterInitialFeed(uint256 orderId)",
  "function rejectTradeAfterInitialFeed(uint256 orderId)",
  "function buyerRFQModule() view returns (address)",
  "function cancelRFQ(uint256 orderId)",
  "function cancelQuote(uint256 quoteId)",
  "function cancelSellerOrder(uint256 orderId)",
  "function archiveQuote(uint256 quoteId)",
  "function createBuyerRFQ(string underlyingName, string underlyingCode, string market, string country, string refPrice, uint8 direction, uint256 notionalUSDT, uint256 expiryTimestamp, uint256 maxPremiumRate, uint256 buyerMarginRate, uint256 buyerMaintenanceMarginRate, uint256 buyerLiquidationMarginRate, uint256 buyerAdditionalMarginRate, uint256 buyerMarginCallDeadline, uint256 buyerWithdrawableMarginRate, uint256 buyerMaxOvernightRateBp, uint256 minMarginRate, uint256 sellerAdditionalMarginRate, uint256 sellerMarginCallDeadline, uint256 sellerMaintenanceMarginRate, uint256 sellerLiquidationMarginRate, uint256 sellerWithdrawableMarginRate, address settlementToken, uint8 contractStructure, uint8 acceptedSellerType, address designatedSeller, uint256 arbitrationWindow, uint256 marginCallDeadline, bool dividendAdjustment, uint8 exerciseDelay, uint8 liquidationRule, uint8 consecutiveDays, uint8 dailyLimitPercent, uint8 feedRule) returns (uint256 orderId)",
  "function createBuyerRFQWithAssetCategory((string underlyingName, string underlyingCode, string market, string country, string refPrice, address settlementToken, uint8 contractStructure, uint8 direction, uint256 notionalUSDT, uint256 expiryTimestamp, uint256 maxPremiumRate, uint256 buyerMarginRate, uint256 buyerMaintenanceMarginRate, uint256 buyerLiquidationMarginRate, uint256 buyerAdditionalMarginRate, uint256 buyerMarginCallDeadline, uint256 buyerWithdrawableMarginRate, uint256 buyerMaxOvernightRateBp, uint256 minMarginRate, uint256 sellerAdditionalMarginRate, uint256 sellerMarginCallDeadline, uint256 sellerMaintenanceMarginRate, uint256 sellerLiquidationMarginRate, uint256 sellerWithdrawableMarginRate, uint8 acceptedSellerType, address designatedSeller, uint256 arbitrationWindow, uint256 marginCallDeadline, bool dividendAdjustment, uint8 exerciseDelay, uint8 liquidationRule, uint8 consecutiveDays, uint8 dailyLimitPercent, uint8 feedRule) p, string assetCategory) returns (uint256 orderId)",
  "function createSellerOrder(string underlyingName, string underlyingCode, string market, string country, string refPrice, uint8 direction, uint256 notionalUSDT, uint256 expiryTimestamp, uint256 premiumRate, uint256 marginAmount, uint256 sellerAdditionalMarginRate, uint256 sellerMaintenanceMarginRate, uint256 sellerLiquidationMarginRate, uint256 sellerWithdrawableMarginRate, uint256 buyerMarginRate, uint256 buyerMaintenanceMarginRate, uint256 buyerLiquidationMarginRate, uint256 buyerAdditionalMarginRate, uint256 buyerMarginCallDeadline, uint256 buyerWithdrawableMarginRate, uint256 overnightRateBp, uint256 profitShareRate, address settlementToken, uint8 contractStructure, uint8 liquidationRule, uint8 consecutiveDays, uint8 dailyLimitPercent, uint256 arbitrationWindow, uint256 marginCallDeadline, bool dividendAdjustment, uint8 exerciseDelay, uint8 feedRule) returns (uint256 orderId)",
  "function feedModule() view returns (address)",
  "function getBuyerOrders(address buyer) view returns (uint256[])",
  "function getOrder(uint256 orderId) view returns (tuple(uint256 orderId, address buyer, address seller, string underlyingName, string underlyingCode, string market, string country, string refPrice, address settlementToken, uint8 contractStructure, uint8 direction, uint256 notionalUSDT, uint256 strikePrice, uint256 expiryTimestamp, uint256 premiumRate, uint256 premiumAmount, uint256 buyerPremiumReserve, uint256 initialMargin, uint256 currentMargin, uint256 buyerInitialMargin, uint256 buyerCurrentMargin, uint256 buyerMarginRate, uint256 buyerMaintenanceMarginRate, uint256 buyerLiquidationMarginRate, uint256 minMarginRate, uint256 maxPremiumRate, uint256 premiumEscrowAmount, uint256 premiumReleasedAmount, uint256 overnightRateBp, uint256 profitShareRate, uint256 buyerAdditionalMarginRate, uint256 buyerMarginCallDeadline, uint256 buyerWithdrawableMarginRate, uint256 buyerMaxOvernightRateBp, uint256 sellerAdditionalMarginRate, uint256 sellerMarginCallDeadline, uint256 sellerMaintenanceMarginRate, uint256 sellerLiquidationMarginRate, uint256 sellerWithdrawableMarginRate, uint8 liquidationRule, uint8 consecutiveDays, uint8 dailyLimitPercent, uint8 exerciseDelay, uint8 sellerType, address designatedSeller, uint256 arbitrationWindow, uint256 marginCallDeadline, bool dividendAdjustment, uint8 feedRule, uint8 status, uint256 createdAt, uint256 matchedAt, uint256 settledAt, uint256 finalFeedRequestedAt, uint256 lastFeedPrice, uint256 dividendAmount, uint8 marginCallSide))",
  "function getOrderWithAssetCategory(uint256 orderId) view returns (tuple(uint256 orderId, address buyer, address seller, string underlyingName, string underlyingCode, string market, string country, string refPrice, address settlementToken, uint8 contractStructure, uint8 direction, uint256 notionalUSDT, uint256 strikePrice, uint256 expiryTimestamp, uint256 premiumRate, uint256 premiumAmount, uint256 buyerPremiumReserve, uint256 initialMargin, uint256 currentMargin, uint256 buyerInitialMargin, uint256 buyerCurrentMargin, uint256 buyerMarginRate, uint256 buyerMaintenanceMarginRate, uint256 buyerLiquidationMarginRate, uint256 minMarginRate, uint256 maxPremiumRate, uint256 premiumEscrowAmount, uint256 premiumReleasedAmount, uint256 overnightRateBp, uint256 profitShareRate, uint256 buyerAdditionalMarginRate, uint256 buyerMarginCallDeadline, uint256 buyerWithdrawableMarginRate, uint256 buyerMaxOvernightRateBp, uint256 sellerAdditionalMarginRate, uint256 sellerMarginCallDeadline, uint256 sellerMaintenanceMarginRate, uint256 sellerLiquidationMarginRate, uint256 sellerWithdrawableMarginRate, uint8 liquidationRule, uint8 consecutiveDays, uint8 dailyLimitPercent, uint8 exerciseDelay, uint8 sellerType, address designatedSeller, uint256 arbitrationWindow, uint256 marginCallDeadline, bool dividendAdjustment, uint8 feedRule, uint8 status, uint256 createdAt, uint256 matchedAt, uint256 settledAt, uint256 finalFeedRequestedAt, uint256 lastFeedPrice, uint256 dividendAmount, uint8 marginCallSide) order, string assetCategory)",
  "function getOrderAssetCategory(uint256 orderId) view returns (string)",
  "function getQuotes(uint256 orderId) view returns (tuple(uint256 quoteId, uint256 orderId, address seller, uint8 sellerType, uint256 premiumRate, uint256 premiumAmount, uint256 marginRate, uint256 marginAmount, uint256 overnightRateBp, uint256 profitShareRate, uint256 sellerAdditionalMarginRate, uint256 sellerMarginCallDeadline, uint256 sellerMaintenanceMarginRate, uint256 sellerLiquidationMarginRate, uint256 sellerWithdrawableMarginRate, uint8 liquidationRule, uint8 consecutiveDays, uint8 dailyLimitPercent, uint256 createdAt, uint256 expiresAt, uint8 status, uint256 buyerMarginRate, uint256 buyerMaintenanceMarginRate, uint256 buyerLiquidationMarginRate, uint256 buyerAdditionalMarginRate, uint256 buyerMarginCallDeadline, uint256 buyerWithdrawableMarginRate)[])",
  "function getQuoteMeta(uint256 quoteId) view returns (uint256 changedFieldsCount, uint256 cancelledAt, uint256 buyerProcessedAt, bool archivedBySeller, uint256 archivedAt, uint256 version)",
  "function getQuoteChangedFieldsMask(uint256 quoteId) view returns (uint256)",
  "function getRoleAdmin(bytes32 role) view returns (bytes32)",
  "function getSellerOrders(address seller) view returns (uint256[])",
  "function grantRole(bytes32 role, address account)",
  "function hasRole(bytes32 role, address account) view returns (bool)",
  "function initialize(address _orderBook, address _buyerRFQModule, address _sellerOrderModule, address _quoteModule, address _feedModule, address admin)",
  "function nextOrderId() view returns (uint256)",
  "function nextQuoteId() view returns (uint256)",
  "function onFeedRequested(uint256 orderId, uint8 feedType)",
  "function orderBook() view returns (address)",
  "function processFeedCallback(uint256 orderId, uint8 feedType, uint256 finalPrice)",
  "function quoteModule() view returns (address)",
  "function renounceRole(bytes32 role, address callerConfirmation)",
  "function revokeRole(bytes32 role, address account)",
  "function rejectQuote(uint256 quoteId)",
  "function sellerOrderModule() view returns (address)",
  "function setModules(address _buyerRFQModule, address _sellerOrderModule, address _quoteModule, address _feedModule)",
  "function submitQuote(uint256 orderId, uint256 premiumRate, uint256 marginRate, uint256 overnightRateBp, uint256 profitShareRate, uint256 buyerMarginRate, uint256 buyerMaintenanceMarginRate, uint256 buyerLiquidationMarginRate, uint256 buyerAdditionalMarginRate, uint256 buyerMarginCallDeadline, uint256 buyerWithdrawableMarginRate, uint256 sellerAdditionalMarginRate, uint256 sellerMarginCallDeadline, uint256 sellerMaintenanceMarginRate, uint256 sellerLiquidationMarginRate, uint256 sellerWithdrawableMarginRate, uint8 liquidationRule, uint8 consecutiveDays, uint8 dailyLimitPercent) returns (uint256 quoteId)",
  "function supportsInterface(bytes4 interfaceId) view returns (bool)",
  "function updateBuyerMargin(uint256 orderId, uint256 newMargin)",
  "function updateOrderDividend(uint256 orderId, uint256 amount)",
  "function updateOrderFinalFeedRequestedAt(uint256 orderId, uint256 timestamp)",
  "function updateOrderMargin(uint256 orderId, uint256 newMargin)",
  "function updateOrderMarginCallDeadline(uint256 orderId, uint256 deadline)",
  "function updateOrderPremiumAccounting(uint256 orderId, uint256 escrowAmount, uint256 releasedAmount)",
  "function updateOrderPrice(uint256 orderId, uint256 newPrice)",
  "function updateOrderSettledAt(uint256 orderId, uint256 timestamp)",
  "function updateOrderStatus(uint256 orderId, uint8 newStatus)",
  "function updateOrderStrikePrice(uint256 orderId, uint256 price)",
  // Events
  "event OrderCancelled(uint256 indexed orderId, uint256 timestamp)",
  "event OrderCreated(uint256 indexed orderId, address indexed creator, bool isBuyerOrder, uint256 timestamp)",
  "event OrderMatched(uint256 indexed orderId, address indexed buyer, address indexed seller, uint256 timestamp)",
  "event InitialFeedRequired(uint256 indexed orderId, address indexed buyer, address indexed seller, uint256 timestamp)",
  "event InitialFeedPriceReady(uint256 indexed orderId, uint256 price, uint256 timestamp)",
  "event TradeRejectedAfterInitialFeed(uint256 indexed orderId, address indexed buyer, address indexed seller, uint256 buyerRefund, uint256 sellerRefund, uint256 timestamp)",
  "event OrderStatusChanged(uint256 indexed orderId, uint8 oldStatus, uint8 newStatus, uint256 timestamp)",
  "event QuoteRejected(uint256 indexed orderId, uint256 indexed quoteId, address indexed buyer, uint256 timestamp)",
  "event QuoteCancelled(uint256 indexed orderId, uint256 indexed quoteId, address indexed seller, uint256 timestamp)",
  "event QuoteArchived(uint256 indexed orderId, uint256 indexed quoteId, address indexed seller, uint256 timestamp)",
  "event QuoteSubmitted(uint256 indexed orderId, uint256 indexed quoteId, address indexed seller, uint256 premiumRate, uint256 timestamp)",
  "event RoleAdminChanged(bytes32 indexed role, bytes32 indexed previousAdminRole, bytes32 indexed newAdminRole)",
  "event RoleGranted(bytes32 indexed role, address indexed account, address indexed sender)",
  "event RoleRevoked(bytes32 indexed role, address indexed account, address indexed sender)"
];

// frontend/src/utils/optionsCoreArgs.ts
function buildCreateSellerOrderArgs(params, fallbackSettlementToken = "") {
  return [
    params.underlyingName,
    params.underlyingCode,
    params.market,
    params.country,
    params.refPrice,
    params.direction,
    params.notionalUSDT,
    params.expiryTimestamp,
    params.premiumRate,
    params.marginAmount,
    params.sellerAdditionalMarginRate ?? 0,
    params.sellerMaintenanceMarginRate ?? 0,
    params.sellerLiquidationMarginRate ?? 0,
    params.sellerWithdrawableMarginRate ?? 0,
    params.buyerMarginRate ?? 0,
    params.buyerMaintenanceMarginRate ?? 0,
    params.buyerLiquidationMarginRate ?? 0,
    params.buyerAdditionalMarginRate ?? 0,
    params.buyerMarginCallDeadline ?? 0,
    params.buyerWithdrawableMarginRate ?? 0,
    params.overnightRateBp ?? 0,
    params.profitShareRate ?? 0,
    params.settlementToken || fallbackSettlementToken,
    params.contractStructure ?? 0,
    params.liquidationRule,
    params.consecutiveDays,
    params.dailyLimitPercent,
    params.arbitrationWindow,
    params.marginCallDeadline ?? 0,
    params.dividendAdjustment,
    params.exerciseDelay,
    params.feedRule
  ];
}

// frontend/src/utils/sellerOrderPresentation.ts
var import_ethers = require("ethers");
var safeNumber = (value) => Number.isFinite(value) ? value : 0;
var clampPercentNumber = (value, min = 0, max = 100) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return min;
  return Math.min(max, Math.max(min, parsed));
};
var percentInputToBp = (value, min = 0, max = 100) => Math.round(clampPercentNumber(value || "0", min, max) * 100);
var dateValueToMs = (value) => (/* @__PURE__ */ new Date(`${value}T00:00:00`)).getTime();
var clampIntNumber = (value, min, max) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return min;
  return Math.min(max, Math.max(min, Math.round(parsed)));
};
var contractStructureToValue = { option: 0, spread: 1, winwin: 2 };
var feedRuleToContractValue = (value) => String(value) === "1" ? 1 : 0;
var MIN_MARGIN_CALL_DEADLINE_HOURS = 1;
var MAX_MARGIN_CALL_DEADLINE_HOURS = 24;
var MIN_ARBITRATION_WINDOW_HOURS = 1;
var MAX_ARBITRATION_WINDOW_HOURS = 48;
var MIN_SELLER_INITIAL_MARGIN_RATE = 10;
function getSellerOrderSettlementCurrencyError(currency) {
  if (currency === "USDT") return "";
  return "\u5F53\u524D\u94FE\u4E0A\u5408\u7EA6\u4EC5\u652F\u6301 USDT \u7ED3\u7B97\uFF0CUSDC \u6682\u672A\u63A5\u5165\u3002";
}
function getSellerOrderDateRangeError(startDate, endDate) {
  const startMs = dateValueToMs(startDate);
  const endMs = dateValueToMs(endDate);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return "\u8BF7\u9009\u62E9\u6709\u6548\u7684\u8D77\u59CB\u65E5\u671F\u548C\u7ED3\u675F\u65E5\u671F\u3002";
  if (startMs >= endMs) return "\u7ED3\u675F\u65E5\u671F\u5FC5\u987B\u665A\u4E8E\u8D77\u59CB\u65E5\u671F\u3002";
  return "";
}
function buildSellerOrderSubmissionRates(input) {
  return {
    premiumRateBp: percentInputToBp(input.premiumRate, 0.01),
    overnightRateBp: input.contractStructure === "spread" ? percentInputToBp(input.overnightRatePercent) : 0,
    profitShareRateBp: input.contractStructure === "winwin" ? percentInputToBp(input.profitShareRate) : 0
  };
}
function buildSellerOrderCreateParams(input) {
  const { form, isStockAsset, marginAmount, settlementToken } = input;
  const contractStructure = form.contractStructure;
  const submissionRates = buildSellerOrderSubmissionRates({
    contractStructure,
    premiumRate: form.premiumRate,
    overnightRatePercent: form.overnightRateBp,
    profitShareRate: form.profitShareRate
  });
  return {
    underlyingName: form.underlyingName.trim(),
    underlyingCode: form.underlyingCode.trim(),
    market: form.market,
    country: form.country,
    refPrice: form.refPrice,
    direction: form.direction === "sell_call" ? 0 : 1,
    notionalUSDT: (0, import_ethers.parseUnits)(form.notionalUSDT || "0", 18),
    expiryTimestamp: Math.floor(new Date(form.endDate).getTime() / 1e3),
    premiumRate: submissionRates.premiumRateBp,
    marginAmount: (0, import_ethers.parseUnits)(marginAmount.toFixed(2), 18),
    sellerAdditionalMarginRate: percentInputToBp(form.sellerAdditionalMarginRate || "0"),
    sellerMaintenanceMarginRate: percentInputToBp(form.sellerMaintenanceMarginRate || "0"),
    sellerLiquidationMarginRate: percentInputToBp(form.sellerLiquidationMarginRate || "0"),
    sellerWithdrawableMarginRate: 0,
    buyerMarginRate: contractStructure === "option" ? 0 : percentInputToBp(form.buyerMarginRate),
    buyerMaintenanceMarginRate: contractStructure === "option" ? 0 : percentInputToBp(form.buyerMaintenanceMarginRate),
    buyerLiquidationMarginRate: contractStructure === "option" ? 0 : percentInputToBp(form.buyerLiquidationMarginRate),
    buyerAdditionalMarginRate: contractStructure === "option" ? 0 : percentInputToBp(form.buyerAdditionalMarginRate || "0"),
    buyerMarginCallDeadline: contractStructure === "option" ? 0 : clampIntNumber(form.buyerMarginCallHours || "0", 0, MAX_MARGIN_CALL_DEADLINE_HOURS) * 3600,
    buyerWithdrawableMarginRate: 0,
    overnightRateBp: submissionRates.overnightRateBp,
    profitShareRate: submissionRates.profitShareRateBp,
    settlementToken,
    contractStructure: contractStructureToValue[contractStructure],
    liquidationRule: form.liquidationRule === "none" ? 0 : 1,
    consecutiveDays: Number(form.consecutiveDays),
    dailyLimitPercent: Number(form.dailyLimitPercent),
    exerciseDelay: Number(form.exerciseDelay),
    feedRule: feedRuleToContractValue(form.feedRule),
    arbitrationWindow: clampIntNumber(form.arbitrationWindow, MIN_ARBITRATION_WINDOW_HOURS, MAX_ARBITRATION_WINDOW_HOURS) * 3600,
    marginCallDeadline: clampIntNumber(form.marginCallDeadline, MIN_MARGIN_CALL_DEADLINE_HOURS, MAX_MARGIN_CALL_DEADLINE_HOURS) * 3600,
    dividendAdjustment: isStockAsset ? form.dividendAdjustment : false
  };
}
function validateSellerOrderDraft(input) {
  const settlementCurrencyError = getSellerOrderSettlementCurrencyError(input.settlementCurrency || "USDT");
  if (settlementCurrencyError) return settlementCurrencyError;
  if (!input.underlyingName?.trim() || !input.underlyingCode?.trim()) return "\u6807\u7684\u540D\u79F0/\u4EE3\u7801\u4E3A\u5FC5\u586B\u9879\u3002";
  if (!input.notionalUSDT || Number(input.notionalUSDT) <= 0) return "\u8BF7\u586B\u5199\u6709\u6548\u7684\u540D\u4E49\u672C\u91D1\u3002";
  if (!input.premiumRate || Number(input.premiumRate) <= 0) return "\u8BF7\u91CD\u65B0\u586B\u5199\u6536\u53D6\u5F00\u4ED3\u8D39\u7387\u3002";
  if (input.contractStructure === "spread" && (input.overnightRatePercent === "" || Number(input.overnightRatePercent) < 0)) return "\u8BF7\u91CD\u65B0\u586B\u5199\u6536\u53D6\u9694\u591C\u5229\u606F\u8D39\u7387\u3002";
  if (input.contractStructure === "winwin" && (!input.profitShareRate || Number(input.profitShareRate) <= 0)) return "\u8BF7\u91CD\u65B0\u586B\u5199\u6536\u53D6\u5206\u6210\u6BD4\u4F8B\u3002";
  if (input.contractStructure === "winwin" && Number(input.profitShareRate) > 100) return "\u76C8\u5229\u5206\u6210\u4E0D\u80FD\u8D85\u8FC7 100%\u3002";
  if (!input.initialMarginRate || Number(input.initialMarginRate) <= 0) return "\u8BF7\u91CD\u65B0\u586B\u5199\u5356\u65B9\u521D\u59CB\u4FDD\u8BC1\u91D1\u7387\u3002";
  if (Number(input.initialMarginRate) < MIN_SELLER_INITIAL_MARGIN_RATE) return `\u5356\u65B9\u521D\u59CB\u4FDD\u8BC1\u91D1\u7387\u4E0D\u80FD\u4F4E\u4E8E ${MIN_SELLER_INITIAL_MARGIN_RATE}%\u3002`;
  if (!input.sellerAdditionalMarginRate || Number(input.sellerAdditionalMarginRate) <= 0) return "\u8BF7\u586B\u5199\u5356\u65B9\u5355\u6B21\u6700\u4F4E\u8FFD\u52A0\u4FDD\u8BC1\u91D1\u7387\u3002";
  if (!input.marginCallDeadline || Number(input.marginCallDeadline) <= 0) return "\u8BF7\u91CD\u65B0\u586B\u5199\u8FFD\u4FDD\u65F6\u9650\u3002";
  const dateRangeError = getSellerOrderDateRangeError(input.startDate, input.endDate);
  if (dateRangeError) return dateRangeError;
  const sellerInitial = Number(input.initialMarginRate || 0);
  const sellerMarginTrigger = Number(input.sellerMaintenanceMarginRate || 0);
  const sellerLiquidationTrigger = Number(input.sellerLiquidationMarginRate || 0);
  if (!(sellerLiquidationTrigger > 0 && sellerMarginTrigger > 0 && sellerInitial > 0 && sellerLiquidationTrigger < sellerMarginTrigger && sellerMarginTrigger < sellerInitial)) {
    return "\u4FDD\u8BC1\u91D1\u98CE\u63A7\u7EBF\u5FC5\u987B\u6EE1\u8DB3\uFF1A\u5F3A\u5E73\u89E6\u53D1\u7EBF < \u8FFD\u4FDD\u89E6\u53D1\u7EBF < \u521D\u59CB\u4FDD\u8BC1\u91D1\u7387\u3002";
  }
  if (input.contractStructure !== "option") {
    const buyerInitial = Number(input.buyerMarginRate);
    const buyerMarginTrigger = Number(input.buyerMaintenanceMarginRate);
    const buyerLiquidationTrigger = Number(input.buyerLiquidationMarginRate);
    if (buyerInitial < 5) return "\u4E70\u65B9\u521D\u59CB\u4FDD\u8BC1\u91D1\u7387\u4E0D\u80FD\u4F4E\u4E8E 5%\u3002";
    if (!(buyerLiquidationTrigger > 0 && buyerMarginTrigger > 0 && buyerInitial > 0 && buyerLiquidationTrigger < buyerMarginTrigger && buyerMarginTrigger < buyerInitial)) {
      return "\u4E70\u65B9\u8D44\u91D1\u8D23\u4EFB\u5FC5\u987B\u6EE1\u8DB3\uFF1A\u5F3A\u5E73\u89E6\u53D1\u7EBF < \u8FFD\u4FDD\u89E6\u53D1\u7EBF < \u521D\u59CB\u4FDD\u8BC1\u91D1\u7387\u3002";
    }
  }
  return "";
}
function calculateSellerOrderFinancials(input) {
  const notionalAmount = Math.max(0, safeNumber(input.notionalAmount));
  const initialMarginRate = Math.max(0, safeNumber(input.initialMarginRate));
  const premiumRate = Math.max(0, safeNumber(input.premiumRate));
  const overnightRatePercent = Math.max(0, safeNumber(input.overnightRatePercent));
  const expiryDays = Math.max(0, safeNumber(input.expiryDays));
  const platformFee = input.platformFee ?? 1;
  const sellerInitialMargin = notionalAmount * initialMarginRate / 100;
  const protocolFee = notionalAmount * 1e-3;
  const openingFee = notionalAmount * premiumRate / 100;
  const overnightInterest = notionalAmount * overnightRatePercent / 100 * expiryDays;
  const sellerLockedTotal = sellerInitialMargin;
  return {
    sellerInitialMargin,
    protocolFee,
    openingFee,
    overnightInterest,
    sellerLockedTotal,
    modalLockedTotal: sellerInitialMargin + platformFee,
    platformFee
  };
}
function formatTokenDisplayAmount(value) {
  return safeNumber(value).toLocaleString(void 0, {
    maximumFractionDigits: 2
  });
}
function formatSellerOrderMoney(value, currency) {
  return `${formatTokenDisplayAmount(value)} ${currency}`;
}
function getSellerOrderCollectRows(structure, input) {
  const rows = [
    {
      label: "\u5F00\u4ED3\u8D39",
      value: `${formatTokenDisplayAmount(input.notionalAmount)} x ${formatTokenDisplayAmount(input.premiumRate)}% = ${formatSellerOrderMoney(input.openingFee, input.currency)}`
    }
  ];
  if (structure === "spread") {
    rows.push({
      label: "\u9694\u591C\u5229\u606F",
      value: `${formatTokenDisplayAmount(input.notionalAmount)} x ${formatTokenDisplayAmount(input.overnightRatePercent)}% x ${input.expiryDays}\u5929 = ${formatSellerOrderMoney(input.overnightInterest, input.currency)}`
    });
  }
  if (structure === "winwin") {
    rows.push({
      label: "\u76C8\u5229\u5206\u6210",
      value: `\u6700\u7EC8\u76C8\u5229 x ${formatTokenDisplayAmount(input.profitShareRate)}%\uFF08\u5F85\u7ED3\u7B97\uFF09`
    });
  }
  return rows;
}

// frontend/src/utils/sellerOrderPresentation.test.ts
(0, import_node_test.default)("calculates spread seller-order fees with overnight rate in percent per day", () => {
  const financials = calculateSellerOrderFinancials({
    notionalAmount: 1e4,
    initialMarginRate: 15,
    premiumRate: 3.5,
    overnightRatePercent: 0.05,
    profitShareRate: 20,
    expiryDays: 7
  });
  import_strict.default.equal(financials.sellerInitialMargin, 1500);
  import_strict.default.equal(financials.protocolFee, 10);
  import_strict.default.equal(financials.openingFee, 350);
  import_strict.default.equal(financials.overnightInterest, 35);
  import_strict.default.equal(financials.sellerLockedTotal, 1500);
  import_strict.default.equal(financials.modalLockedTotal, 1501);
});
(0, import_node_test.default)("shows only the actual seller creation funding requirement", () => {
  const financials = calculateSellerOrderFinancials({
    notionalAmount: 1e3,
    initialMarginRate: 10,
    premiumRate: 5,
    overnightRatePercent: 0,
    profitShareRate: 0,
    expiryDays: 7
  });
  import_strict.default.equal(financials.sellerInitialMargin, 100);
  import_strict.default.equal(financials.modalLockedTotal, 101);
});
(0, import_node_test.default)("builds structure-specific seller collection rows", () => {
  const spreadRows = getSellerOrderCollectRows("spread", {
    notionalAmount: 1e4,
    premiumRate: 3.5,
    openingFee: 350,
    overnightRatePercent: 0.05,
    overnightInterest: 35,
    profitShareRate: 20,
    expiryDays: 7,
    currency: "USDT"
  });
  const winwinRows = getSellerOrderCollectRows("winwin", {
    notionalAmount: 1e4,
    premiumRate: 3.5,
    openingFee: 350,
    overnightRatePercent: 0.05,
    overnightInterest: 35,
    profitShareRate: 20,
    expiryDays: 7,
    currency: "USDT"
  });
  import_strict.default.match(spreadRows[1].value, /0\.05% x 7天 = 35 USDT/);
  import_strict.default.match(winwinRows[1].value, /最终盈利 x 20%/);
});
(0, import_node_test.default)("formats token display amounts with thousands separators", () => {
  import_strict.default.equal(formatTokenDisplayAmount(1511), "1,511");
  import_strict.default.equal(formatTokenDisplayAmount(1511.5), "1,511.5");
});
(0, import_node_test.default)("keeps opening fee rate for every seller-order structure submission", () => {
  import_strict.default.deepEqual(
    buildSellerOrderSubmissionRates({
      contractStructure: "spread",
      premiumRate: "3.50",
      overnightRatePercent: "0.05",
      profitShareRate: "20.00"
    }),
    {
      premiumRateBp: 350,
      overnightRateBp: 5,
      profitShareRateBp: 0
    }
  );
  import_strict.default.deepEqual(
    buildSellerOrderSubmissionRates({
      contractStructure: "winwin",
      premiumRate: "3.50",
      overnightRatePercent: "0.05",
      profitShareRate: "20.00"
    }),
    {
      premiumRateBp: 350,
      overnightRateBp: 0,
      profitShareRateBp: 2e3
    }
  );
});
(0, import_node_test.default)("validates required seller margin and date order before publishing", () => {
  const baseDraft = {
    underlyingName: "Ethereum",
    underlyingCode: "ETH",
    notionalUSDT: "10000",
    premiumRate: "3.50",
    contractStructure: "spread",
    overnightRatePercent: "0.05",
    profitShareRate: "20.00",
    initialMarginRate: "15.00",
    sellerAdditionalMarginRate: "",
    sellerMaintenanceMarginRate: "3.00",
    sellerLiquidationMarginRate: "1.00",
    buyerMarginRate: "10.00",
    buyerMaintenanceMarginRate: "3.00",
    buyerLiquidationMarginRate: "1.00",
    marginCallDeadline: "12",
    startDate: "2026-07-10",
    endDate: "2026-07-17"
  };
  import_strict.default.equal(
    validateSellerOrderDraft({
      ...baseDraft,
      underlyingName: " ",
      underlyingCode: ""
    }),
    "\u6807\u7684\u540D\u79F0/\u4EE3\u7801\u4E3A\u5FC5\u586B\u9879\u3002"
  );
  import_strict.default.equal(validateSellerOrderDraft(baseDraft), "\u8BF7\u586B\u5199\u5356\u65B9\u5355\u6B21\u6700\u4F4E\u8FFD\u52A0\u4FDD\u8BC1\u91D1\u7387\u3002");
  import_strict.default.equal(
    validateSellerOrderDraft({
      ...baseDraft,
      sellerAdditionalMarginRate: "3.00",
      endDate: "2026-07-09"
    }),
    "\u7ED3\u675F\u65E5\u671F\u5FC5\u987B\u665A\u4E8E\u8D77\u59CB\u65E5\u671F\u3002"
  );
});
(0, import_node_test.default)("validates seller maintenance line above liquidation line", () => {
  const baseDraft = {
    underlyingName: "\u6D4B\u8BD5\u6807\u7684",
    underlyingCode: "TEST001",
    notionalUSDT: "10000",
    premiumRate: "3.50",
    contractStructure: "spread",
    overnightRatePercent: "0.05",
    profitShareRate: "20.00",
    initialMarginRate: "15.00",
    sellerAdditionalMarginRate: "3.00",
    sellerMaintenanceMarginRate: "3.00",
    sellerLiquidationMarginRate: "1.00",
    buyerMarginRate: "10.00",
    buyerMaintenanceMarginRate: "3.00",
    buyerLiquidationMarginRate: "1.00",
    marginCallDeadline: "12",
    startDate: "2026-07-10",
    endDate: "2026-07-17"
  };
  import_strict.default.equal(validateSellerOrderDraft(baseDraft), "");
  import_strict.default.equal(
    validateSellerOrderDraft({
      ...baseDraft,
      sellerMaintenanceMarginRate: "1.00",
      sellerLiquidationMarginRate: "3.00"
    }),
    "\u4FDD\u8BC1\u91D1\u98CE\u63A7\u7EBF\u5FC5\u987B\u6EE1\u8DB3\uFF1A\u5F3A\u5E73\u89E6\u53D1\u7EBF < \u8FFD\u4FDD\u89E6\u53D1\u7EBF < \u521D\u59CB\u4FDD\u8BC1\u91D1\u7387\u3002"
  );
});
(0, import_node_test.default)("builds createSellerOrder params from seller form controls", () => {
  const settlementToken = "0x00000000000000000000000000000000000000aa";
  const params = buildSellerOrderCreateParams({
    form: {
      underlyingName: " Ethereum ",
      underlyingCode: " ETH ",
      market: "Crypto",
      country: "Global",
      refPrice: "3500",
      assetCategory: "\u52A0\u5BC6\u8D44\u4EA7",
      notionalUSDT: "10000",
      premiumRate: "3.50",
      contractStructure: "spread",
      settlementCurrency: "USDT",
      direction: "sell_put",
      endDate: "2026-07-17",
      exerciseDelay: "2",
      initialMarginRate: "15.00",
      sellerAdditionalMarginRate: "3.00",
      sellerMaintenanceMarginRate: "3.00",
      sellerLiquidationMarginRate: "1.00",
      buyerMarginRate: "10.00",
      buyerAdditionalMarginRate: "3.00",
      buyerMaintenanceMarginRate: "3.00",
      buyerLiquidationMarginRate: "1.00",
      buyerMarginCallHours: "4",
      overnightRateBp: "0.05",
      profitShareRate: "20.00",
      marginCallDeadline: "12",
      arbitrationWindow: "24",
      liquidationRule: "strict",
      consecutiveDays: "2",
      dailyLimitPercent: "10",
      feedRule: "3",
      dividendAdjustment: true
    },
    marginAmount: 1500,
    isStockAsset: false,
    settlementToken
  });
  import_strict.default.equal(params.direction, 1);
  import_strict.default.equal(params.underlyingName, "Ethereum");
  import_strict.default.equal(params.underlyingCode, "ETH");
  import_strict.default.equal(params.notionalUSDT, 10000000000000000000000n);
  import_strict.default.equal(params.premiumRate, 350);
  import_strict.default.equal(params.marginAmount, 1500000000000000000000n);
  import_strict.default.equal(params.sellerAdditionalMarginRate, 300);
  import_strict.default.equal(params.sellerMaintenanceMarginRate, 300);
  import_strict.default.equal(params.sellerLiquidationMarginRate, 100);
  import_strict.default.equal(params.buyerMarginRate, 1e3);
  import_strict.default.equal(params.buyerMaintenanceMarginRate, 300);
  import_strict.default.equal(params.buyerLiquidationMarginRate, 100);
  import_strict.default.equal(params.buyerMarginCallDeadline, 4 * 3600);
  import_strict.default.equal(params.overnightRateBp, 5);
  import_strict.default.equal(params.contractStructure, 1);
  import_strict.default.equal(params.liquidationRule, 1);
  import_strict.default.equal(params.feedRule, 0);
  import_strict.default.equal(params.settlementToken, settlementToken);
  import_strict.default.equal(params.dividendAdjustment, false);
});
(0, import_node_test.default)("rejects seller USDC settlement before unsupported backend call", () => {
  import_strict.default.equal(getSellerOrderSettlementCurrencyError("USDT"), "");
  import_strict.default.equal(
    getSellerOrderSettlementCurrencyError("USDC"),
    "\u5F53\u524D\u94FE\u4E0A\u5408\u7EA6\u4EC5\u652F\u6301 USDT \u7ED3\u7B97\uFF0CUSDC \u6682\u672A\u63A5\u5165\u3002"
  );
});
(0, import_node_test.default)("orders createSellerOrder args to match OptionsCore ABI", () => {
  const params = buildSellerOrderCreateParams({
    form: {
      underlyingName: "Ethereum",
      underlyingCode: "ETH",
      market: "Crypto",
      country: "Global",
      refPrice: "3500",
      assetCategory: "\u52A0\u5BC6\u8D44\u4EA7",
      notionalUSDT: "10000",
      premiumRate: "3.50",
      contractStructure: "spread",
      settlementCurrency: "USDT",
      direction: "sell_put",
      endDate: "2026-07-17",
      exerciseDelay: "2",
      initialMarginRate: "15.00",
      sellerAdditionalMarginRate: "3.00",
      sellerMaintenanceMarginRate: "3.00",
      sellerLiquidationMarginRate: "1.00",
      buyerMarginRate: "10.00",
      buyerAdditionalMarginRate: "3.00",
      buyerMaintenanceMarginRate: "3.00",
      buyerLiquidationMarginRate: "1.00",
      buyerMarginCallHours: "4",
      overnightRateBp: "0.05",
      profitShareRate: "20.00",
      marginCallDeadline: "12",
      arbitrationWindow: "24",
      liquidationRule: "strict",
      consecutiveDays: "2",
      dailyLimitPercent: "10",
      feedRule: "3",
      dividendAdjustment: true
    },
    marginAmount: 1500,
    isStockAsset: false,
    settlementToken: "0x00000000000000000000000000000000000000aa"
  });
  const args = buildCreateSellerOrderArgs(params);
  const abiInputs = new import_ethers2.Interface(OptionsCoreABI).getFunction("createSellerOrder").inputs.map((input) => input.name);
  import_strict.default.deepEqual(abiInputs, [
    "underlyingName",
    "underlyingCode",
    "market",
    "country",
    "refPrice",
    "direction",
    "notionalUSDT",
    "expiryTimestamp",
    "premiumRate",
    "marginAmount",
    "sellerAdditionalMarginRate",
    "sellerMaintenanceMarginRate",
    "sellerLiquidationMarginRate",
    "sellerWithdrawableMarginRate",
    "buyerMarginRate",
    "buyerMaintenanceMarginRate",
    "buyerLiquidationMarginRate",
    "buyerAdditionalMarginRate",
    "buyerMarginCallDeadline",
    "buyerWithdrawableMarginRate",
    "overnightRateBp",
    "profitShareRate",
    "settlementToken",
    "contractStructure",
    "liquidationRule",
    "consecutiveDays",
    "dailyLimitPercent",
    "arbitrationWindow",
    "marginCallDeadline",
    "dividendAdjustment",
    "exerciseDelay",
    "feedRule"
  ]);
  import_strict.default.equal(args.length, abiInputs.length);
  import_strict.default.equal(args[10], 300);
  import_strict.default.equal(args[11], 300);
  import_strict.default.equal(args[12], 100);
  import_strict.default.equal(args[22], "0x00000000000000000000000000000000000000aa");
  import_strict.default.equal(args[23], 1);
  import_strict.default.equal(args[24], 1);
  import_strict.default.equal(args[31], 0);
});
