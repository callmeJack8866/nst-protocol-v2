const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const { Contract, FetchRequest, JsonRpcProvider } = require('ethers');
const { OptionsCore } = require('../../deployed-addresses.bscTestnet.uups.json');
const { abi } = require('../../artifacts/contracts/core/OptionsCore.sol/OptionsCore.json');
const endpoint = process.argv.slice(2).find(arg => arg.startsWith('https://')) || 'https://data-seed-prebsc-1-s1.bnbchain.org:8545/';
const request = new FetchRequest(endpoint);
request.timeout = 6500;
request.setThrottleParams({ maxAttempts: 1 });
const provider = new JsonRpcProvider(request, 97, { staticNetwork: true, batchMaxCount: 1 });
const pick = (row, fields) => Object.fromEntries(fields.map(field => [field, row[field]]));
async function main() {
  if (process.argv.includes('--new-reader')) {
    const req = createRequire(path.resolve(__dirname, '../../frontend/package.json'));
    const bundle = req('esbuild').buildSync({ entryPoints: [path.resolve(__dirname, '../../frontend/src/services/sellerRequoteRead.ts')],
      bundle: true, write: false, platform: 'node', format: 'cjs', external: ['ethers'] }).outputFiles[0].text;
    const m = { exports: {} };
    new Function('require', 'module', 'exports', bundle)(req, m, m.exports);
    const read = m.exports.createRpcSellerRequoteReader(97, [endpoint, 'https://bsc-testnet-rpc.publicnode.com', 'https://data-seed-prebsc-2-s1.bnbchain.org:8545/'], OptionsCore);
    const { order, quotes, block } = await read(272, 174);
    const quote = quotes.find(row => row.quoteId === 174);
    assert.equal(quote?.orderId, 272);
    console.log(JSON.stringify({ chainId: 97, block: block.number, blockTime: block.timestamp, orderId: order.orderId, orderStatus: order.status,
      quoteId: quote.quoteId, quoteStatus: quote.status, expiresAt: quote.expiresAt, archivedBySeller: quote.archivedBySeller, sellerSuffix: String(quote.seller).slice(-4) }));
    return;
  }
  assert.equal(BigInt(await provider.send('eth_chainId', [])), 97n);
  const head = await provider.getBlock('latest');
  const core = new Contract(OptionsCore, abi, provider);
  const at = { blockTag: head.number };
  const [order, quotes, meta] = await Promise.all([core.getOrder(272, at), core.getQuotes(272, at), core.getQuoteMeta(174, at)]);
  assert.equal(Number(order.orderId), 272);
  const original = quotes.find(row => Number(row.quoteId) === 174);
  assert.ok(original && Number(original.orderId) === 272);
  console.log(JSON.stringify({ chainId: 97, block: head.number, blockTime: head.timestamp,
    order: pick(order, ['orderId', 'status', 'underlyingCode', 'sellerType', 'createdAt', 'expiryTimestamp']),
    quote: { ...pick(original, ['quoteId', 'orderId', 'status', 'premiumRate', 'marginRate', 'createdAt', 'expiresAt']), sellerSuffix: original.seller.slice(-4) },
    archivedBySeller: Boolean(meta.archivedBySeller ?? meta[3]), quoteCount: quotes.length,
    stillInQuoteWindow: head.timestamp < Number(original.expiresAt) }, (_, value) => typeof value === 'bigint' ? value.toString() : value));
}
main().catch(e => { console.error(e.shortMessage || e.message); process.exitCode = 1; }).finally(() => provider.destroy());
