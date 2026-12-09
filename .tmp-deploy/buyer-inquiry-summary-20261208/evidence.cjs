const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { Contract, FetchRequest, JsonRpcProvider, formatEther } = require('ethers');
const { OptionsCore } = require('../../deployed-addresses.bscTestnet.uups.json');
const { core } = require('../../services/trade-alerts/src/generated/abi.json');
const url = new FetchRequest('https://data-seed-prebsc-1-s1.bnbchain.org:8545/');
url.timeout = 6500;
url.setThrottleParams({ maxAttempts: 1 });
const rpc = new JsonRpcProvider(url, 97, { staticNetwork: true, batchMaxCount: 1 });
(async () => {
  const chainId = Number(await rpc.send('eth_chainId', [])); assert.equal(chainId, 97);
  const block = await rpc.getBlockNumber();
  const o = await new Contract(OptionsCore, core, rpc).getOrder(268, { blockTag: block });
  assert.equal(o.orderId, 268n);
  const record = { chainId, block, orderId: Number(o.orderId), status: Number(o.status), direction: Number(o.direction),
    notional: formatEther(o.notionalUSDT), createdAt: Number(o.createdAt), expiryTimestamp: Number(o.expiryTimestamp), chainWrites: 0 };
  fs.writeFileSync(path.join(__dirname, 'chain-evidence.json'), JSON.stringify(record, null, 2) + '\n');
  console.log(JSON.stringify(record));
})().catch(e => { console.error(e.shortMessage ?? e.message); process.exitCode = 1; }).finally(() => rpc.destroy());
