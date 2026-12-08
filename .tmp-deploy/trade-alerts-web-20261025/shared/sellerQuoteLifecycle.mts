import { ORDER_STATUS } from '../frontend/src/constants/orderStatus.ts';
import { getInitialTradeWindow } from './initialTradeWindow.mts';

export type SellerQuoteLifecycle = {
  tradeStatus: '待买方处理' | '暂时锁定' | '买方已选择成交' | '买方已拒绝成交' | '报价已过期' | '报价已取消' | '合约已生效';
  feedStatus: '未开始' | '等待喂价' | '喂价已完成';
  initialPriceReady: boolean;
  sellerDecisionReady: boolean;
  tradeCompleted: boolean;
};

export function canRequoteSellerQuote(
  order: Record<string, unknown>,
  options: { quoteExpired?: boolean; orderExpired?: boolean } = {},
) {
  const quoteStatus = toNumeric(order.quoteStatus);
  const orderStatus = toNumeric(order.status);
  const quoteCanBeReplaced = quoteStatus === 2 || quoteStatus === 3 || quoteStatus === 4
    || (quoteStatus === 0 && Boolean(options.quoteExpired));
  const buyerInquiryStillOpen = orderStatus === ORDER_STATUS.RFQ_CREATED || orderStatus === ORDER_STATUS.QUOTING;
  return quoteCanBeReplaced && buyerInquiryStillOpen && !options.orderExpired;
}

function toNumeric(value: unknown) {
  if (typeof value === 'bigint') return Number(value);
  const numeric = Number(value || 0);
  return Number.isFinite(numeric) ? numeric : 0;
}

export function getSellerQuoteLifecycle(order: Record<string, unknown>, now=Math.floor(Date.now()/1000)): SellerQuoteLifecycle {
  const quoteStatus = toNumeric(order.quoteStatus);
  const orderStatus = toNumeric(order.status);
  const initialPrice = toNumeric(order.lastFeedPrice || order.strikePrice);
  const initialPriceReady = (
    quoteStatus === 1
    && (orderStatus === ORDER_STATUS.MATCHED || orderStatus >= ORDER_STATUS.LIVE)
    && orderStatus < ORDER_STATUS.CANCELLED
    && initialPrice > 0
  );
  const sellerDecisionReady = orderStatus === ORDER_STATUS.MATCHED && initialPriceReady&&getInitialTradeWindow(order,now).canDecide;
  const tradeCompleted = quoteStatus === 1 && orderStatus >= ORDER_STATUS.LIVE && orderStatus < ORDER_STATUS.CANCELLED;

  let tradeStatus: SellerQuoteLifecycle['tradeStatus'] = '待买方处理';
  if (
    quoteStatus === 0
    && (orderStatus === ORDER_STATUS.WAITING_INITIAL_FEED || orderStatus === ORDER_STATUS.MATCHED)
  ) tradeStatus = '暂时锁定';
  if (quoteStatus === 1) tradeStatus = '买方已选择成交';
  if (quoteStatus === 2) tradeStatus = '买方已拒绝成交';
  if (quoteStatus === 3) tradeStatus = '报价已过期';
  if (quoteStatus === 4) tradeStatus = '报价已取消';
  if (tradeCompleted) tradeStatus = '合约已生效';

  let feedStatus: SellerQuoteLifecycle['feedStatus'] = '未开始';
  if (quoteStatus === 1) {
    feedStatus = initialPriceReady ? '喂价已完成' : '等待喂价';
  }

  return { tradeStatus, feedStatus, initialPriceReady, sellerDecisionReady, tradeCompleted };
}
