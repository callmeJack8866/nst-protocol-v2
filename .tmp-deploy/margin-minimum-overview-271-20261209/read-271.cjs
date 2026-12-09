const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const path = require('node:path');
const { Contract, FetchRequest, JsonRpcProvider, formatUnits } = require('ethers');
const addresses = require('../../deployed-addresses.bscTestnet.uups.json');
const req = createRequire(path.resolve(__dirname, '../../frontend/package.json'));
const code = req('esbuild').buildSync({ entryPoints: [path.resolve(__dirname, '../../frontend/src/utils/sellerMarginTarget.ts')],
  bundle: true, write: false, platform: 'node', format: 'cjs' }).outputFiles[0].text;
const m = { exports: {} };
new Function('require', 'module', 'exports', code)(req, m, m.exports);
const coreABI = require('../../artifacts/contracts/core/OptionsCore.sol/OptionsCore.json').abi;
const riskABI = require('../../artifacts/contracts/readers/MarginRiskReader.sol/MarginRiskReader.json').abi;
const endpoint = process.argv[2] || 'https://data-seed-prebsc-1-s1.bnbchain.org:8545/';
const request = new FetchRequest(endpoint);
request.timeout = 6500;
request.setThrottleParams({ maxAttempts: 1 });
const provider = new JsonRpcProvider(request, 97, { staticNetwork: true, batchMaxCount: 1 });
async function main() {
  assert.equal(BigInt(await provider.send('eth_chainId', [])), 97n);
  const block = await provider.getBlock('latest');
  const at = { blockTag: block.number }, id = 271;
  const [order, risk] = await Promise.all([
    new Contract(addresses.OptionsCore, coreABI, provider).getOrder(id, at),
    new Contract(addresses.MarginRiskReader, riskABI, provider).getMarginRiskSnapshot(id, false, at),
  ]);
  assert.equal(Number(order.orderId), id);
  const target = m.exports.getSellerMarginTarget(order);
  console.log(JSON.stringify({ chainId: 97, block: block.number, blockTime: block.timestamp, orderId: id,
    status: Number(order.status), sellerSuffix: String(order.seller).slice(-4), name: order.underlyingName,
    riskStatus: Number(risk.riskStatus), riskRateBp: Number(risk.currentMarginRateBp), maintenanceRateBp: Number(risk.marginCallRateBp),
    marginCallDeadline: Number(risk.marginCallDeadline), notionalUSDT: formatUnits(order.notionalUSDT, 18),
    initialMarginUSDT: formatUnits(order.initialMargin, 18), lockedUSDT: formatUnits(order.currentMargin, 18),
    strike: formatUnits(order.strikePrice, 18), latestFeed: formatUnits(order.lastFeedPrice, 18),
    lineShortfallUSDT: formatUnits(risk.requiredToMarginCallLine, 18), initialRestoreUSDT: formatUnits(target.restoreAmount, 18),
    singleOrderMinimumUSDT: formatUnits(target.orderMinimum, 18), submitMinimumUSDT: formatUnits(target.required, 18) }));
}
main().catch(err => { console.error(err.shortMessage || err.message); process.exitCode = 1; }).finally(() => provider.destroy());
