const fs = require('fs');
const path = require('path');

function inspect(phase) {
  const source = fs.readFileSync(path.join(__dirname, phase, 'frontend/src/pages/MyOrders.tsx'), 'utf8');
  const headerStart = source.indexOf('order.sellerQuotePending ? (', source.indexOf('key={orderId}'));
  const headerEnd = source.indexOf(') : isBuyerInquiryOrder ? (', headerStart);
  const bodyStart = source.indexOf('{order.sellerQuotePending ? (', headerEnd);
  const bodyEnd = source.indexOf('{sellerQuoteExpanded ? (', bodyStart);
  if ([headerStart, headerEnd, bodyStart, bodyEnd].some((index) => index < 0)) {
    throw new Error(`${phase}: seller quote layout markers missing`);
  }
  const header = source.slice(headerStart, headerEnd);
  const body = source.slice(bodyStart, bodyEnd);
  return {
    phase,
    headerDetail: header.includes('查看订单详情'),
    headerCancel: header.includes('取消报价'),
    headerArchive: header.includes('归档历史'),
    bodyCancel: body.includes('取消报价'),
    bodyArchive: body.includes('归档历史'),
  };
}

const before = inspect('original');
const after = inspect('current');
console.log(JSON.stringify(before));
console.log(JSON.stringify(after));
if (!before.headerDetail || before.headerCancel || before.headerArchive || !before.bodyCancel || !before.bodyArchive ||
    !after.headerDetail || !after.headerCancel || !after.headerArchive || after.bodyCancel || after.bodyArchive) {
  process.exitCode = 1;
}
