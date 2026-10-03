const fs = require('fs');
const path = require('path');

function inspect(phase) {
  const source = fs.readFileSync(path.join(__dirname, phase, 'frontend/src/pages/MyOrders.tsx'), 'utf8');
  const headerStart = source.indexOf(') : isPublicSellerQuoteCard ? (', source.indexOf('key={orderId}'));
  const headerEnd = source.indexOf(') : (\n                    <div className="relative w-full pr-0 md:pr-36">', headerStart);
  const bodyStart = source.indexOf(') : isPublicSellerQuoteCard ? (', headerEnd + 1);
  const bodyEnd = source.indexOf(') : (\n                    <>\n                  {!holdingSnapshot', bodyStart);
  return {
    phase,
    quoteTabScoped: source.includes("isSellerOrder && !order.sellerQuotePending && statusFilter === 'quote'"),
    compactHeader: headerStart >= 0 && headerEnd > headerStart && source.slice(headerStart, headerEnd).includes('查看订单详情'),
    headerCancel: headerStart >= 0 && headerEnd > headerStart && source.slice(headerStart, headerEnd).includes('取消报价'),
    headerArchive: headerStart >= 0 && headerEnd > headerStart && source.slice(headerStart, headerEnd).includes('归档历史'),
    expandableBody: bodyStart >= 0 && bodyEnd > bodyStart && source.slice(bodyStart, bodyEnd).includes('aria-expanded={publicSellerQuoteExpanded}'),
    republishActions: bodyStart >= 0 && bodyEnd > bodyStart && source.slice(bodyStart, bodyEnd).includes('quickRepublishSellerOrder(order)') && source.slice(bodyStart, bodyEnd).includes('republishSellerOrder(order)'),
  };
}

const before = inspect('original');
const after = inspect('current');
console.log(JSON.stringify(before));
console.log(JSON.stringify(after));
if (before.quoteTabScoped || before.compactHeader || before.expandableBody ||
    !after.quoteTabScoped || !after.compactHeader || !after.headerCancel || !after.headerArchive ||
    !after.expandableBody || !after.republishActions) process.exitCode = 1;
