import { ORDER_STATUS } from '../frontend/src/constants/orderStatus.ts';

export type BuyerQuoteLifecycle = {
  quoteStatus: '待买方处理' | '已接受 / 待初始喂价' | '已接受 / 待卖方确认' | '已接受 / 已成交' | '等待已选报价处理' | '未选中' | '已拒绝' | '已过期' | '已取消' | '订单已取消';
  feedStatus: '未开始' | '等待喂价' | '喂价已完成';
  canBuyerAct: boolean;
  selected: boolean;
  locked: boolean;
};

export type BuyerAcceptedPhaseLabel = '报价已接受，待初始喂价' | '待卖方确认标的价格';

function toNumeric(value: unknown) {
  if (typeof value === 'bigint') return Number(value);
  const numeric = Number(value ?? 0);
  return Number.isFinite(numeric) ? numeric : 0;
}

function isFinalTradeStatus(status: number) {
  return status >= ORDER_STATUS.LIVE && status < ORDER_STATUS.CANCELLED;
}

export function isActiveQuote(
  quote: Record<string, unknown>,
  nowTimestamp = Math.floor(Date.now() / 1000)
) {
  const quoteStatus = toNumeric(quote.status);
  const expiresAt = toNumeric(quote.expiresAt);
  return quoteStatus === 0 && (!expiresAt || nowTimestamp < expiresAt);
}

export function countActiveQuotes(
  quotes: Array<Record<string, unknown>>,
  nowTimestamp = Math.floor(Date.now() / 1000)
) {
  return quotes.filter((quote) => isActiveQuote(quote, nowTimestamp)).length;
}

export function getBuyerAcceptedPhaseLabel(
  order: Record<string, unknown>
): BuyerAcceptedPhaseLabel | null {
  const orderStatus = toNumeric(order.status);
  if (orderStatus === ORDER_STATUS.WAITING_INITIAL_FEED) return '报价已接受，待初始喂价';
  if (orderStatus === ORDER_STATUS.MATCHED) return '待卖方确认标的价格';
  return null;
}

export function hasAcceptedQuoteTerms(order: Record<string, unknown>) {
  const orderStatus = toNumeric(order.status);
  return getBuyerAcceptedPhaseLabel(order) !== null || isFinalTradeStatus(orderStatus);
}

export function getBuyerQuoteLifecycle(
  order: Record<string, unknown>,
  quote: Record<string, unknown>,
  nowTimestamp = Math.floor(Date.now() / 1000)
): BuyerQuoteLifecycle {
  const orderStatus = toNumeric(order.status);
  const quoteStatus = toNumeric(quote.status);
  const expiresAt = toNumeric(quote.expiresAt);
  const selected = quoteStatus === 1;
  const waitingInitialFeed = orderStatus === ORDER_STATUS.WAITING_INITIAL_FEED;
  const waitingSellerConfirmation = orderStatus === ORDER_STATUS.MATCHED;
  const finalTrade = isFinalTradeStatus(orderStatus);
  const openOrder = orderStatus === ORDER_STATUS.RFQ_CREATED || orderStatus === ORDER_STATUS.QUOTING;

  // A quote's recorded terminal state must not be overwritten by its parent
  // order's selected-quote phase (notably cancel -> requote -> accept).
  const inactive = (label: BuyerQuoteLifecycle['quoteStatus']): BuyerQuoteLifecycle => ({
    quoteStatus: label, feedStatus: '未开始', canBuyerAct: false, selected: false, locked: false,
  });
  if (quoteStatus === 4) return inactive('已取消');
  if (quoteStatus === 2) return inactive('已拒绝');
  if (quoteStatus === 3 || (!selected && expiresAt > 0 && nowTimestamp >= expiresAt)) return inactive('已过期');
  if (orderStatus === ORDER_STATUS.CANCELLED) return inactive('订单已取消');

  if (waitingInitialFeed) {
    return {
      quoteStatus: selected ? '已接受 / 待初始喂价' : '等待已选报价处理',
      feedStatus: selected ? '等待喂价' : '未开始',
      canBuyerAct: false,
      selected,
      locked: !selected,
    };
  }

  if (waitingSellerConfirmation) {
    return {
      quoteStatus: selected ? '已接受 / 待卖方确认' : '等待已选报价处理',
      feedStatus: selected ? '喂价已完成' : '未开始',
      canBuyerAct: false,
      selected,
      locked: !selected,
    };
  }

  if (finalTrade) {
    return {
      quoteStatus: selected ? '已接受 / 已成交' : '未选中',
      feedStatus: selected ? '喂价已完成' : '未开始',
      canBuyerAct: false,
      selected,
      locked: !selected,
    };
  }

  return {
    quoteStatus: '待买方处理',
    feedStatus: '未开始',
    canBuyerAct: openOrder && quoteStatus === 0,
    selected: false,
    locked: false,
  };
}
