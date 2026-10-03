const fs = require('fs');
const path = require('path');

function inspect(phase) {
  const source = fs.readFileSync(path.join(__dirname, phase, 'frontend/src/pages/MyOrders.tsx'), 'utf8');
  const headerStart = source.indexOf('order.sellerQuotePending ? (', source.indexOf('key={orderId}'));
  const headerEnd = source.indexOf(') : isBuyerInquiryOrder ? (', headerStart);
  const bodyStart = source.indexOf('{order.sellerQuotePending ? (', headerEnd);
  const bodyEnd = source.indexOf(') : isBuyerInquiryOrder ? (', bodyStart);
  if ([headerStart, headerEnd, bodyStart, bodyEnd].some((value) => value < 0)) throw new Error(`${phase}: branch markers missing`);
  const header = source.slice(headerStart, headerEnd);
  const body = source.slice(bodyStart, bodyEnd);
  return {
    phase,
    headerDetail: header.includes('查看订单详情'),
    headerCancel: header.includes('取消报价'),
    headerArchive: header.includes('归档历史'),
    bodyDetailButtons: (body.match(/openOrderDetails\(/g) || []).length,
    bodyExpandControls: (body.match(/setExpandedSellerQuoteIds\(/g) || []).length,
    parameterDetailControl: body.includes('setSellerQuoteDetailOpenIds('),
    parameterComparisonVisible: body.includes('>参数对比</div>'),
    tradeDecisionControls: body.includes('handleConfirmTradeAfterInitialFeed(order)') && body.includes('handleRejectTradeAfterInitialFeed(order)'),
  };
}

const before = inspect('original');
const after = inspect('current');
console.log(JSON.stringify(before));
console.log(JSON.stringify(after));
if (!before.headerDetail || !before.headerCancel || !before.headerArchive || before.bodyDetailButtons !== 1 || before.bodyExpandControls !== 2 ||
    !after.headerDetail || !after.headerCancel || !after.headerArchive || after.bodyDetailButtons !== 0 || after.bodyExpandControls !== 1 ||
    !after.parameterDetailControl || !after.parameterComparisonVisible || !after.tradeDecisionControls) process.exitCode = 1;
