import { ORDER_STATUS } from '../constants/orderStatus.ts';

export type OrderProgress = {
  phase: number;
  title: string;
  next: string;
  action: string;
  detail: string;
  deadline: number | null;
  terminal: boolean;
};

export function getOrderProgress(order: Record<string, any>, side: 'buyer' | 'seller', initialFeedDeadlineSeconds: number | null): OrderProgress {
  const status = Number(order.status);
  const selectedSeller = !order.sellerQuotePending || Number(order.quoteStatus) === 1;
  const priceReady = Number(order.strikePrice || 0) > 0;
  const base = { deadline: null, terminal: false };
  if (status === ORDER_STATUS.CANCELLED) return { ...base, phase: -1, terminal: true, title: '订单已取消', next: '查看取消及资金记录', action: '核对实际退款与扣费', detail: '订单已结束，不再等待喂价或确认；历史报价记录保留。' };
  if (side === 'seller' && order.sellerQuotePending && !selectedSeller) {
    const quoteStatus = Number(order.quoteStatus);
    const closedQuote = [2, 3, 4].includes(quoteStatus);
    const openOrder = status === ORDER_STATUS.RFQ_CREATED || status === ORDER_STATUS.QUOTING;
    const label = quoteStatus === 4 ? '我的报价已取消' : quoteStatus === 3 ? '我的报价已过期' : quoteStatus === 2 ? '我的报价已被拒绝' : openOrder ? '我的报价等待买方处理' : '我的报价未被选中';
    return { ...base, phase: closedQuote ? -1 : 1, terminal: closedQuote, title: label,
      next: openOrder ? closedQuote ? '按询价规则重新报价' : '等待买方选择报价' : '查看询价当前成交进度',
      action: openOrder && closedQuote ? '可在订单卡片重新报价；先核对询价是否仍有效' : '无需为已选报价喂价，也不参与其成交确认',
      detail: closedQuote ? '此条报价仅保留历史记录，不占报价容量；询价是否继续以父订单链上状态为准。' : '买方处理已选报价期间，本报价暂停选择，不代表已取消；请等待询价最新状态。' };
  }
  if (status === ORDER_STATUS.SETTLED || status === ORDER_STATUS.LIQUIDATED) return { ...base, phase: 4, terminal: true, title: status === ORDER_STATUS.SETTLED ? '订单已结算' : '订单已清算', next: '核对资金明细', action: '查看结算与到账记录', detail: '金额和到账状态以链上资金记录为准。' };
  if (status === ORDER_STATUS.ARBITRATION) return { ...base, phase: 4, title: '仲裁处理中', next: '等待仲裁结果', action: '查看仲裁进度', detail: '按仲裁流程处理，不重复发起结算。' };
  if (status === ORDER_STATUS.WAITING_FINAL_FEED || status === ORDER_STATUS.PENDING_SETTLEMENT) return { ...base, phase: 4, title: status === ORDER_STATUS.WAITING_FINAL_FEED ? '等待终期喂价' : '等待结算确认', next: status === ORDER_STATUS.WAITING_FINAL_FEED ? '终期价格回传' : '双方确认结算', action: status === ORDER_STATUS.WAITING_FINAL_FEED ? '等待价格回传' : '核对并确认结算结果', detail: '请使用下方行权及结算入口，结算完成前仍保留订单。' };
  if (status === ORDER_STATUS.LIVE) return { ...base, phase: 3, title: '合约已生效 / 持仓中', next: '持仓管理与行权 / 结算', action: side === 'seller' ? '关注风险，按需动态喂价或追加保证金' : '关注标的价格与行权条件', detail: '卖方已确认初始价格；保证金、喂价记录与资金明细见下方。' };
  if (status === ORDER_STATUS.MATCHED && priceReady) {
    const confirmationDeadline = Number(order.sellerConfirmationExpiresAt || 0);
    return { ...base, phase: 2, title: '等待卖方确认初始价格', next: '卖方确认或拒绝初始价格', action: side === 'seller' && selectedSeller ? '核对价格，在下方确认成交或拒绝' : '等待已选卖方处理，当前无需提交交易',
      detail: confirmationDeadline > 0
        ? '初始 Feed 已回传，卖方确认从有效回传起独立计时十分钟；超时取消并退回锁定资金，不扣超时罚金。'
        : '历史订单的链上记录未设置独立确认期限；是否成交以卖方链上确认为准。',
      deadline: confirmationDeadline > 0 ? confirmationDeadline : null };
  }
  if (status === ORDER_STATUS.WAITING_INITIAL_FEED || status === ORDER_STATUS.MATCHED) {
    const start = Number(order.matchedAt || 0);
    const feedDeadline = Number(order.initialFeedExpiresAt || 0);
    return { ...base, phase: 2, title: '报价已接受，等待初始喂价', next: '初始 Feed 回传，再由卖方确认', action: '等待 Feed；仅在提示授权不足时检查喂价费授权',
      detail: feedDeadline > 0 ? '初始喂价从链上请求生效起计时十分钟；有效回传后，卖方确认另起十分钟。喂价成功不等于已正式成交。' : '历史订单的初始喂价期限从买方接受报价的链上时间起算，喂价成功不等于已正式成交。',
      deadline: feedDeadline > 0 ? feedDeadline : start > 0 && initialFeedDeadlineSeconds !== null ? start + initialFeedDeadlineSeconds : null };
  }
  const publicSellerOrder = String(order.buyer || '').toLowerCase() === '0x0000000000000000000000000000000000000000';
  if (publicSellerOrder && status === ORDER_STATUS.RFQ_CREATED) return { ...base, phase: 1,
    title: '卖方公开报价已发布，等待买方接受', next: '买方核对并接受报价',
    action: side === 'seller' ? '等待买方接受，可管理自己的公开报价' : '核对报价条件，决定是否接受',
    detail: '这是卖方主动发布的报价，不是买方询价；买方接受后进入初始喂价流程。' };
  const hasQuotes = status === ORDER_STATUS.QUOTING || order.sellerQuotePending;
  return { ...base, phase: hasQuotes ? 1 : 0, title: hasQuotes ? '等待买方选择报价' : '询价已发布，等待卖方报价', next: hasQuotes ? '买方选择并接受有效报价' : '卖方提交报价', action: side === 'buyer' ? hasQuotes ? '比较有效报价，选择接受或拒绝' : '等待报价，可查看或取消询价' : hasQuotes ? '等待买方处理，可管理自己的有效报价' : '查看询价并提交报价', detail: '接受前可以选择其他有效报价；已取消报价仅作历史记录，不占报价容量。' };
}
