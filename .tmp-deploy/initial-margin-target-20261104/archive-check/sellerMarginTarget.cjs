var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// frontend/src/utils/sellerMarginTarget.ts
var sellerMarginTarget_exports = {};
__export(sellerMarginTarget_exports, {
  getSellerMarginTarget: () => getSellerMarginTarget
});
module.exports = __toCommonJS(sellerMarginTarget_exports);

// frontend/src/constants/orderStatus.ts
var ORDER_STATUS = {
  RFQ_CREATED: 0,
  QUOTING: 1,
  MATCHED: 2,
  WAITING_INITIAL_FEED: 3,
  LIVE: 4,
  WAITING_FINAL_FEED: 5,
  PENDING_SETTLEMENT: 6,
  ARBITRATION: 7,
  SETTLED: 8,
  LIQUIDATED: 9,
  CANCELLED: 10
};
var ORDER_STATUS_I18N_KEY = {
  [ORDER_STATUS.RFQ_CREATED]: "portfolio.status.rfq_created",
  [ORDER_STATUS.QUOTING]: "portfolio.status.quoting",
  [ORDER_STATUS.MATCHED]: "portfolio.status.matched",
  [ORDER_STATUS.WAITING_INITIAL_FEED]: "portfolio.status.waiting_initial_feed",
  [ORDER_STATUS.LIVE]: "portfolio.status.live",
  [ORDER_STATUS.WAITING_FINAL_FEED]: "portfolio.status.waiting_final_feed",
  [ORDER_STATUS.PENDING_SETTLEMENT]: "portfolio.status.pending_settlement",
  [ORDER_STATUS.ARBITRATION]: "portfolio.status.arbitration",
  [ORDER_STATUS.SETTLED]: "portfolio.status.settled",
  [ORDER_STATUS.LIQUIDATED]: "portfolio.status.liquidated",
  [ORDER_STATUS.CANCELLED]: "portfolio.status.cancelled"
};

// frontend/src/utils/marginActions.ts
function minimumAdditionalMargin(notional, rateBp) {
  return (notional * rateBp + 9999n) / 10000n;
}

// frontend/src/utils/sellerMarginTarget.ts
function getSellerMarginTarget(order) {
  for (const field of ["notionalUSDT", "initialMargin", "currentMargin", "strikePrice", "lastFeedPrice", "sellerAdditionalMarginRate", "direction"]) {
    if (order?.[field] === void 0 || order[field] === null) throw new Error("\u4FDD\u8BC1\u91D1\u76EE\u6807\u6570\u636E\u4E0D\u5B8C\u6574\uFF0C\u8BF7\u91CD\u65B0\u8BFB\u53D6\u8BA2\u5355\u3002");
  }
  const notional = BigInt(order.notionalUSDT), initial = BigInt(order.initialMargin), current = BigInt(order.currentMargin);
  let strike = BigInt(order.strikePrice), price = BigInt(order.lastFeedPrice), pnl = 0n;
  if (strike > 0n && price > 0n && notional > 0n) {
    if (order.dividendAdjustment && BigInt(order.dividendAmount || 0) > 0n) {
      const dividend = BigInt(order.dividendAmount);
      strike = dividend < strike ? strike - dividend : 0n;
    }
    if (strike > 0n) {
      const difference = BigInt(order.direction) === 0n ? strike - price : price - strike;
      pnl = difference >= 0n ? difference * notional / strike : -(-difference * notional / strike);
    }
  }
  const riskBefore = current + pnl;
  const restoreAmount = initial > riskBefore ? initial - riskBefore : 0n;
  const orderMinimum = minimumAdditionalMargin(notional, BigInt(order.sellerAdditionalMarginRate));
  const required = [restoreAmount, orderMinimum, 1n].reduce((a, b) => a > b ? a : b);
  return { initial, notional, riskBefore, pnl, restoreAmount, orderMinimum, required };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  getSellerMarginTarget
});
