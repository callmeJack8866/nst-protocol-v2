const assert = require('node:assert/strict');
const { Contract, FetchRequest, JsonRpcProvider } = require('ethers');
const addresses = require('../../deployed-addresses.bscTestnet.uups.json');
const { abi } = require('../../artifacts/contracts/core/OptionsCore.sol/OptionsCore.json');
const prior = require('../buyer-quote-cancel-history-272-20261209/verification.json').chainEvidence;
const request = new FetchRequest(process.argv.slice(2).find(value => !value.startsWith('--')) || 'https://data-seed-prebsc-1-s1.bnbchain.org:8545/');
request.timeout = 6500;
request.setThrottleParams({ maxAttempts: 1 });
const rpc = new JsonRpcProvider(request, 97, { staticNetwork: true, batchMaxCount: 1 });

async function main() {
  const at = process.argv.includes('--latest') ? await rpc.getBlock('latest') : { number: prior.block, timestamp: prior.blockTime };
  const read = (label, result) => result.catch(error => { throw Error(`${label}: ${error.shortMessage || error.message}`); });
  const [chain, order, validity] = await Promise.all([
    rpc.send('eth_chainId', []),
    read('getOrder', new Contract(addresses.OptionsCore, abi, rpc).getOrder(272, { blockTag: at.number })),
    read('rfqValidityPeriod', new Contract(addresses.Config, ['function rfqValidityPeriod() view returns (uint256)'], rpc).rfqValidityPeriod({ blockTag: at.number })),
  ]);
  assert.equal(BigInt(chain), 97n);
  assert.equal(Number(order.orderId), 272);
  assert.equal(Number(order.status), prior.orderStatus);
  const createdAt = Number(order.createdAt), contractExpiry = Number(order.expiryTimestamp);
  const inquiryDeadline = Math.min(createdAt + Number(validity), contractExpiry);
  const quote = prior.records.find(row => row.quoteId === 175);
  assert.equal(quote.status, 2);
  assert.ok(quote.buyerProcessedAt < inquiryDeadline);
  console.log(JSON.stringify({ chainId: 97, block: at.number, blockTime: at.timestamp, quoteEvidenceBlock: prior.block, orderId: 272,
    orderStatus: prior.orderStatus, createdAt, contractExpiry, validity: Number(validity), inquiryDeadline,
    quoteId: quote.quoteId, quoteStatus: quote.status, quoteExpiry: quote.expiresAt, buyerRejectedAt: quote.buyerProcessedAt }));
}

main().catch(error => { console.error(error.shortMessage || error.message); process.exitCode = 1; }).finally(() => rpc.destroy());
