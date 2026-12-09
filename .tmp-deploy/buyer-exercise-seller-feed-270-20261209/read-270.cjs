const assert = require('node:assert/strict');
const { Contract, FetchRequest, JsonRpcProvider } = require('ethers');
const addresses = require('../../deployed-addresses.bscTestnet.uups.json');
const abi = (group, name) => require(`../../artifacts/contracts/${group}/${name}.sol/${name}.json`).abi;
const endpoint = process.argv[2] || 'https://data-seed-prebsc-1-s1.bnbchain.org:8545/';
const request = new FetchRequest(endpoint);
request.timeout = 6500;
request.setThrottleParams({ maxAttempts: 1 });
const provider = new JsonRpcProvider(request, 97, { staticNetwork: true, batchMaxCount: 1 });
const print = value => console.log(JSON.stringify(value, (_, item) => typeof item === 'bigint' ? item.toString() : item));
const pick = (value, keys) => Object.fromEntries(keys.map(k => [k, value[k]]));
async function main() {
  const chain = await provider.send('eth_chainId', []);
  assert.equal(BigInt(chain), 97n);
  const block = await provider.getBlock('latest');
  const at = { blockTag: block.number };
  const core = new Contract(addresses.OptionsCore, abi('core', 'OptionsCore'), provider);
  const config = new Contract(addresses.Config, abi('core', 'Config'), provider);
  const feed = new Contract(addresses.FeedProtocol, abi('feed', 'FeedProtocol'), provider);
  const volume = new Contract(addresses.VolumeBasedFeed, abi('feed', 'VolumeBasedFeed'), provider);
  const [order, duration, tier, activeFeeders] = await Promise.all([core.getOrder(270, at), config.closingFeedDeadline(at), feed.tierConfigs(0, at), feed.getActiveFeeders(at)]);
  print({ chainId: 97, block: block.number, unixTime: block.timestamp, duration, activeFeederCount: activeFeeders.length,
    standardTier: pick(tier, ['totalFeeders', 'effectiveFeeds', 'totalFee']), order: pick(order, ['orderId', 'status', 'buyer', 'seller',
      'exerciseDelay', 'feedRule', 'contractStructure', 'finalFeedRequestedAt', 'lastFeedTime', 'lastFeedPrice', 'currentMargin', 'marginCallDeadline', 'settledAt']) });
  const isVolume = Number(order.feedRule) === 1;
  const ids = isVolume ? await volume.getOrderVolumeRequests(270, at) : await feed.getOrderFeedRequests(270, at);
  assert.ok(ids.length <= 12, 'increase evidence scope only if needed');
  for (const id of ids) {
    const task = isVolume ? await volume.getRequest(id, at) : await feed.getFeedRequest(id, at);
    print({ task: pick(task, ['orderId', 'requestId', 'feedType', 'createdAt', 'submittedAt', 'deadline', 'requester', 'seller', 'tier', 'finalized', 'status', 'finalPrice']) });
  }
}
main().catch(err => { console.error(err.shortMessage || err.message); process.exitCode = 1; }).finally(() => provider.destroy());
