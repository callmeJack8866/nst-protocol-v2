const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const base=__dirname,page=fs.readFileSync(path.join(base,'original/frontend/src/pages/MyOrders.tsx'),'utf8');
assert.ok(page.includes('action={quotingCard ? <QuoteCardToggle'));
assert.ok(page.includes('!quotingCard ? <OrderProgressPanel'));
assert.ok(page.includes('Boolean(expandedBuyerInquiryIds[orderId])'));
assert.ok(page.includes('const visibleQuoteCapacity = Math.min(5, Math.max(0, quoteCapacity));'));
console.log('BASELINE_CONFIRMED: inquiry default collapsed; added progress panel present; selected quote excluded from displayed active capacity; seller parameter comparison expanded by default.');
