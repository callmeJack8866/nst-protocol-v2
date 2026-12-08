const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const original=path.join(__dirname,'original'),page=fs.readFileSync(path.join(original,'frontend/src/pages/MyOrders.tsx'),'utf8'),feed=fs.readFileSync(path.join(original,'contracts/feed/FeedProtocol.sol'),'utf8');
const quote=page.slice(page.indexOf('const loadDynamicPaymentQuote ='),page.indexOf('const completeDynamicPayment ='));
assert.ok(quote.includes('readDynamicFeedQuote'));assert.ok(!quote.includes('readDynamicFeedGate'));
const callback=feed.slice(feed.indexOf('function _completeFeed('),feed.indexOf('function _distributeRewards('));
assert.ok(!callback.includes('request.deadline'));assert.ok(feed.includes('revert ActiveFeedRequestExists()'));
console.log(JSON.stringify({oldUI:'no pre-payment chain task check',oldPublicCreation:'duplicate rejected before fee',oldDynamicCallback:'no deadline in original completion path',orderId:254,writes:0}));
