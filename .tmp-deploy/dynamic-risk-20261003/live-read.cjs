const fs = require('fs');
const { JsonRpcProvider, Contract, Interface, FetchRequest, formatUnits } = require('ethers');
const base = '.tmp-deploy/dynamic-risk-20261003';
async function main() {
  const request = new FetchRequest('https://bsc-testnet-rpc.publicnode.com'); request.timeout = 18000;
  const provider = new JsonRpcProvider(request, 97, { staticNetwork: true });
  const addresses = JSON.parse(fs.readFileSync('deployed-addresses.bscTestnet.uups.json', 'utf8'));
  const artifact = name => JSON.parse(fs.readFileSync(name, 'utf8')).abi;
  const core = new Contract(addresses.OptionsCore, artifact('artifacts/contracts/core/OptionsCore.sol/OptionsCore.json'), provider);
  const good = new Interface(artifact('artifacts/contracts/readers/MarginRiskReader.sol/MarginRiskReader.json'));
  const oldText = fs.readFileSync('.tmp-deploy/option-buyer-margin-20261003/stage/frontend/src/contracts/abis.ts', 'utf8');
  const bad = new Interface([oldText.match(/'(function getMarginRiskSnapshot[^']+)'/)[1]]);
  const block = await provider.getBlock('latest');
  const order = await core.getOrder(216, { blockTag: block.number });
  const risks = {};
  const rawResults = {};
  for (const buyerSide of [true, false]) {
    const raw = await provider.call({ to: addresses.MarginRiskReader, data: good.encodeFunctionData('getMarginRiskSnapshot', [216, buyerSide]), blockTag: block.number });
    rawResults[buyerSide ? 'buyer' : 'seller'] = raw;
    const value = good.decodeFunctionResult('getMarginRiskSnapshot', raw)[0];
    let oldDecode;
    try { const decoded = bad.decodeFunctionResult('getMarginRiskSnapshot', raw); oldDecode = String(decoded.riskStatus); } catch (e) { oldDecode = e.code || e.message; }
    risks[buyerSide ? 'buyer' : 'seller'] = {
      riskStatus: Number(value.riskStatus), currentMargin: formatUnits(value.currentMargin, 18), currentMarginRateBp: Number(value.currentMarginRateBp),
      addedMargin: formatUnits(value.addedMargin, 18), required: formatUnits(value.requiredToMarginCallLine, 18),
      marginCallDeadline: Number(value.marginCallDeadline), canAddMargin: value.canAddMargin, needDynamicFeedConfirm: value.needDynamicFeedConfirm, oldDecode,
    };
  }
  const result = { blockNumber: block.number, timestamp: block.timestamp, reader: addresses.MarginRiskReader, broadcast: false,
    order: Object.fromEntries(['orderId','status','contractStructure','strikePrice','lastFeedPrice','notionalUSDT','currentMargin','buyerCurrentMargin','initialMargin','marginCallDeadline','marginCallSide','sellerAdditionalMarginRate','sellerMaintenanceMarginRate','minMarginRate','sellerLiquidationMarginRate','buyer','seller'].map(key => [key, typeof order[key] === 'bigint' ? order[key].toString() : order[key]])), risks };
  fs.writeFileSync(`${base}/live-read.json`, JSON.stringify(result, null, 2));
  fs.writeFileSync(`${base}/raw-risk.json`, JSON.stringify(rawResults, null, 2));
  console.log(JSON.stringify(result, null, 2));
  provider.destroy();
}
main().catch(e => { console.error(e.shortMessage || e.message); process.exitCode = 1; });
