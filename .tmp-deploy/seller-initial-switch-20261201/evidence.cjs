const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { Contract, FetchRequest, JsonRpcProvider } = require('ethers');
const abi = require('../../services/trade-alerts/src/generated/abi.json');
const addresses = require('../../deployed-addresses.bscTestnet.uups.json');
const request = new FetchRequest('https://bsc-testnet-rpc.publicnode.com');
request.timeout = 6000;
request.setThrottleParams({ maxAttempts: 1 });
const provider = new JsonRpcProvider(request, 97, { staticNetwork: true, batchMaxCount: 1 });

(async () => {
  const chainId = Number(await provider.send('eth_chainId', []));
  assert.equal(chainId, 97);
  const core = new Contract(addresses.OptionsCore, abi.core, provider);
  const feed = new Contract(addresses.FeedProtocol, abi.feed, provider);
  const id = 259n;
  const head = await provider.getBlock('latest');
  const at = { blockTag: head.number };
  const [order, quotes, deadlines, feedIds] = await Promise.all([
    core.getOrder(id, at), core.getQuotes(id, at), core.getInitialWindowDeadlines(id, at), feed.getOrderFeedRequests(id, at),
  ]);
  const quote = quotes.find(row => row.quoteId === 162n);
  assert.ok(quote && order.seller.toLowerCase() === quote.seller.toLowerCase());
  assert.ok(feedIds.includes(1877n));
  const [sellerOrderIds, initial] = await Promise.all([
    core.getSellerOrders(quote.seller, at), feed.getFeedRequest(1877n, at),
  ]);
  assert.ok(sellerOrderIds.includes(id));
  assert.equal(order.orderId, id);
  assert.equal(initial.orderId, id);
  assert.equal(initial.feedType, 0n);
  assert.ok(initial.finalized && initial.finalPrice > 0n);
  const record = {
    chainId, orderId: Number(id), readBlock: head.number, statusNow: Number(order.status),
    quoteId: Number(quote.quoteId), quoteStatus: Number(quote.status), sellerInSellerIndex: true, sellerIndexCount: sellerOrderIds.length,
    initialFeedId: Number(initial.requestId), feedFinalized: initial.finalized, feedPriceRaw: initial.finalPrice.toString(),
    initialFeedDeadline: Number(deadlines.feedDeadline), sellerConfirmationDeadline: Number(deadlines.confirmationDeadline), chainWrites: 0,
  };
  fs.writeFileSync(path.join(__dirname, 'chain-evidence.json'), JSON.stringify(record, null, 2) + '\n');
  console.log(JSON.stringify(record));
})().catch(error => { console.error(error.shortMessage ?? error.message); process.exitCode = 1; }).finally(() => provider.destroy());
