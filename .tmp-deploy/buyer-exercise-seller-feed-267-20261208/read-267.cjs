const assert = require('node:assert/strict');
const { Interface, FetchRequest, JsonRpcProvider, toBeHex } = require('ethers');
const addresses = require('../../deployed-addresses.bscTestnet.uups.json');
const abi = (dir, name) => new Interface(require(`../../artifacts/contracts/${dir}/${name}.sol/${name}.json`).abi);
const core = abi('core', 'OptionsCore');
const config = abi('core', 'Config');
const settlement = abi('core', 'OptionsSettlementExerciseV2');
const feed = abi('feed', 'FeedProtocol');
const orderId = 267;
const screenshotDeadline = Date.parse('2026-12-04T05:33:07+08:00') / 1000;
const fields = ['orderId', 'status', 'contractStructure', 'buyer', 'seller', 'feedRule', 'marginCallSide', 'marginCallDeadline', 'finalFeedRequestedAt', 'expiryTimestamp', 'lastFeedTime', 'lastFeedPrice', 'buyerCurrentMargin', 'buyerMaintenanceMarginRate', 'currentMargin', 'notionalUSDT', 'settledAt'];
const print = result => console.log(JSON.stringify(result, (_, value) => typeof value === 'bigint' ? value.toString() : value));

async function main() {
  const endpoint = process.argv.slice(2).find(value => value.startsWith('https://')) || 'https://data-seed-prebsc-1-s1.bnbchain.org:8545/';
  const http = new FetchRequest(endpoint);
  http.timeout = 6400;
  http.setThrottleParams({ maxAttempts: 1 });
  const p = new JsonRpcProvider(http, 97, { staticNetwork: true, batchMaxCount: 1 });
  try {
    assert.equal(BigInt(await p.send('eth_chainId', [])), 97n);
    const block = await p.getBlock('latest');
    const call = async (name, iface, method, args = [], height = block.number) => iface.decodeFunctionResult(method,
      await p.call({ to: addresses[name], data: iface.encodeFunctionData(method, args), blockTag: height }))[0];
    const [order, duration, ids] = await Promise.all([
      call('OptionsCore', core, 'getOrder', [orderId]), call('Config', config, 'closingFeedDeadline'),
      call('FeedProtocol', feed, 'getOrderFeedRequests', [orderId]),
    ]);
    print({ check: 'current', chainId: 97, block: block.number, blockTime: block.timestamp, order: Object.fromEntries(fields.map(key => [key, order[key]])), duration, ids });
    for (const id of ids) {
      const result = await call('FeedProtocol', feed, 'getFeedRequest', [id]);
      print({ check: 'request', ...Object.fromEntries(['requestId', 'feedType', 'createdAt', 'deadline', 'finalPrice', 'finalized', 'requester'].map(key => [key, result[key]])) });
    }
    if (process.argv.includes('--current-only')) return;
    const t = screenshotDeadline - Number(duration);
    // Locate a tiny order-indexed log range around the timestamp from the screenshot.
    let right = block, left = await p.getBlock(Math.max(1, block.number - 2_000_000));
    assert.ok(left.timestamp < t && t < right.timestamp);
    for (let reads = 0; right.number - left.number > 6 && reads < 34; reads++) {
      let n = Math.floor(left.number + (right.number - left.number) * (t - left.timestamp) / (right.timestamp - left.timestamp));
      if (n - left.number < 3 || right.number - n < 3 || reads > 10) n = Math.floor((left.number + right.number) / 2);
      const mid = await p.getBlock(n);
      if (mid.timestamp < t) left = mid;
      else right = mid;
    }
    assert.ok(right.number - left.number <= 6);
    const logs = await p.getLogs({ address: addresses.OptionsSettlement, fromBlock: left.number - 24, toBlock: right.number + 24,
      topics: [settlement.getEvent('OrderStatusChanged').topicHash, toBeHex(orderId, 32)] });
    print({ check: 'order-event-range', fromBlock: left.number - 24, toBlock: right.number + 24, total: logs.length });
    const parsed = logs.map(log => ({ log, args: settlement.parseLog(log).args }))
      .find(({ args }) => Number(args.newStatus) === 5 && args.reason === 'ex' && Number(args.timestamp) === t);
    assert.ok(parsed, 'no exact exercise application event found');
    const tx = await p.getTransaction(parsed.log.transactionHash);
    assert.equal(tx.from.toLowerCase(), String(order.buyer).toLowerCase());
    assert.equal(settlement.parseTransaction({ data: tx.data })?.name, 'earlyExercise');
    print({ check: 'buyer-application', block: parsed.log.blockNumber, hash: tx.hash, caller: tx.from, method: 'earlyExercise', oldStatus: Number(parsed.args.oldStatus), status: Number(parsed.args.newStatus), requestedAt: t, deadline: screenshotDeadline });
  } finally { p.destroy(); }
}
main().catch(e => { console.error(e.shortMessage || e.message); process.exitCode = 1; });
