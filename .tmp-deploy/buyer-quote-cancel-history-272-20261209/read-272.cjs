const assert = require('node:assert/strict');
const { Contract, FetchRequest, JsonRpcProvider } = require('ethers');
const { OptionsCore } = require('../../deployed-addresses.bscTestnet.uups.json');
const { abi } = require('../../artifacts/contracts/core/OptionsCore.sol/OptionsCore.json');
const url = process.argv[2] || 'https://data-seed-prebsc-1-s1.bnbchain.org:8545/';
const http = new FetchRequest(url);
http.timeout = 6500;
http.setThrottleParams({ maxAttempts: 1 });
const rpc = new JsonRpcProvider(http, 97, { staticNetwork: true, batchMaxCount: 1 });
async function main() {
  assert.equal(BigInt(await rpc.send('eth_chainId', [])), 97n);
  const head = await rpc.getBlock('latest');
  const at = { blockTag: head.number };
  const core = new Contract(OptionsCore, abi, rpc);
  const [order, quotes] = await Promise.all([core.getOrder(272, at), core.getQuotes(272, at)]);
  assert.equal(Number(order.orderId), 272);
  assert.ok(quotes.length <= 8);
  const records = await Promise.all(quotes.map(async row => {
    const meta = await core.getQuoteMeta(row.quoteId, at);
    return { quoteId: Number(row.quoteId), orderId: Number(row.orderId), status: Number(row.status), sellerSuffix: row.seller.slice(-4),
      createdAt: Number(row.createdAt), expiresAt: Number(row.expiresAt), cancelledAt: Number(meta.cancelledAt), buyerProcessedAt: Number(meta.buyerProcessedAt), archivedBySeller: meta.archivedBySeller };
  }));
  console.log(JSON.stringify({ chainId: 97, block: head.number, blockTime: head.timestamp, orderId: 272, orderStatus: Number(order.status), records }));
}
main().catch(err => { console.error(err.shortMessage || err.message); process.exitCode = 1; }).finally(() => rpc.destroy());
