const fs = require('fs');
const { JsonRpcProvider, Contract, Interface, FetchRequest, formatUnits } = require('ethers');
async function main() {
  const request = new FetchRequest('https://bsc-testnet-rpc.publicnode.com'); request.timeout = 15000;
  const provider = new JsonRpcProvider(request, 97, { staticNetwork: true });
  const a = JSON.parse(fs.readFileSync('deployed-addresses.bscTestnet.uups.json', 'utf8'));
  const core = new Contract(a.OptionsCore, JSON.parse(fs.readFileSync('artifacts/contracts/core/OptionsCore.sol/OptionsCore.json', 'utf8')).abi, provider);
  const iface = new Interface(JSON.parse(fs.readFileSync('artifacts/contracts/core/OptionsSettlementExerciseV2.sol/OptionsSettlementExerciseV2.json', 'utf8')).abi);
  const before = await core.getOrder(216);
  const minimum = (before.notionalUSDT * before.sellerAdditionalMarginRate + 9999n) / 10000n;
  if (minimum <= 0n) throw Error('No positive minimum to verify');
  let errorName = '';
  try { await provider.call({ from: before.seller, to: a.OptionsSettlement, data: iface.encodeFunctionData('addMargin', [216, minimum - 1n]) }); }
  catch (e) {
    const data = e.data || e.info?.error?.data;
    errorName = typeof data === 'string' ? iface.parseError(data)?.name : '';
  }
  if (errorName !== 'AdditionalMarginBelowMinimum') throw Error(`Unexpected live validation ${errorName}`);
  const after = await core.getOrder(216);
  const result = { orderId: 216, minimumUsdt: formatUnits(minimum, 18), testedAmount: (minimum - 1n).toString(), errorName, broadcast: false, marginUnchanged: before.currentMargin === after.currentMargin, deadlineUnchanged: before.marginCallDeadline === after.marginCallDeadline };
  fs.writeFileSync('.tmp-deploy/dynamic-risk-20261003/live-minimum.json', JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2)); provider.destroy();
}
main().catch(e => { console.error(e.shortMessage || e.message); process.exitCode = 1; });
