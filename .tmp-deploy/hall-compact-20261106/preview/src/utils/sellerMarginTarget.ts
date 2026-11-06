import { minimumAdditionalMargin } from './marginActions';

export function getSellerMarginTarget(order: any) {
  for (const field of ['notionalUSDT', 'initialMargin', 'currentMargin', 'strikePrice', 'lastFeedPrice', 'sellerAdditionalMarginRate', 'direction']) {
    if (order?.[field] === undefined || order[field] === null) throw new Error('保证金目标数据不完整，请重新读取订单。');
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
      // Solidity computes the absolute PnL first, then applies its sign.
      pnl = difference >= 0n ? difference * notional / strike : -((-difference) * notional / strike);
    }
  }
  const riskBefore = current + pnl; // Keep negative collateral; never clamp away a loss deficit.
  const restoreAmount = initial > riskBefore ? initial - riskBefore : 0n;
  const orderMinimum = minimumAdditionalMargin(notional, BigInt(order.sellerAdditionalMarginRate));
  const required = [restoreAmount, orderMinimum, 1n].reduce((a, b) => a > b ? a : b);
  return { initial, notional, riskBefore, pnl, restoreAmount, orderMinimum, required };
}
