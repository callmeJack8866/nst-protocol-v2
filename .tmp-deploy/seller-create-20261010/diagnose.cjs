const fs = require('fs');
const { Contract, FetchRequest, JsonRpcProvider, parseEther, formatUnits } = require('ethers');
const root = '.tmp-deploy/seller-create-20261010';
const abi = name => JSON.parse(fs.readFileSync(`artifacts/contracts/${name}.sol/${name.split('/').pop()}.json`)).abi;
const request = new FetchRequest('https://bsc-testnet-rpc.publicnode.com'); request.timeout = 20000;
const provider = new JsonRpcProvider(request, 97, { staticNetwork: true, batchMaxCount: 1 });
const slot = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
async function main() {
  const core = new Contract('0x727EE51074cEC53123a7E1b10353A9ae98A4B4aB', abi('core/OptionsCore'), provider);
  const config = new Contract('0x680F9a83e9BD7DD395c64BB486aBAF4521DcCf7D', abi('core/Config'), provider);
  const token = new Contract('0x6ae0833E637D1d99F3FCB6204860386f6a6713C0', ['function balanceOf(address) view returns(uint256)', 'function allowance(address,address) view returns(uint256)'], provider);
  const vault = '0xC8bf6480251b0D0aA7E5FbE427cE07d3Fa910223';
  const sellerModule = await core.sellerOrderModule();
  const block = await provider.getBlock('latest');
  const cfg = {};
  for (const name of ['creationFee','minMarginRate','minExerciseDelay','maxExerciseDelay','maxConsecutiveDays','minArbitrationWindow','maxArbitrationWindow']) cfg[name] = String(await config[name]());
  const actor = '0x32EbcC7e4404e4a277AE983F29ECA94BbFFF10F4';
  const ids = Array.from(await core.getSellerOrders(actor), Number);
  const report = { network: String((await provider.getNetwork()).chainId), block: block.number, timestamp: block.timestamp,
    blockTime: new Date(block.timestamp * 1000).toISOString(), actor, sellerModule,
    implementation: '0x' + (await provider.getStorage(sellerModule, slot)).slice(-40),
    balanceUSDT: formatUnits(await token.balanceOf(actor), 18), allowanceUSDT: formatUnits(await token.allowance(actor, vault), 18),
    sellerOrderIds: ids, config: cfg, calls: [], broadcast: false };
  // Screenshot: option, call, ETH, nominal 50, margin 5, premium 3.5%, T+1.
  const args = ['Ethereum','ETH','Binance / Coinbase / OKX / Bybit / Kraken','全球','',0,parseEther('50'),
    Math.floor(Date.parse('2026-10-13T00:00:00Z') / 1000),350,parseEther('5'),100,500,100,0,
    0,0,0,0,0,0,0,0,await token.getAddress(),0,0,3,10,Number(cfg.minArbitrationWindow),43200,false,1,0];
  const tx = { from: actor, to: await core.getAddress(), data: core.interface.encodeFunctionData('createSellerOrder', args) };
  report.args = args.map(x => typeof x === 'bigint' ? x.toString() : x);
  for (const gas of [5000000,12000000,30000000]) {
    try { report.calls.push({ gas, success: true, result: await provider.send('eth_call', [{ ...tx, gas: '0x' + gas.toString(16) }, 'latest']) }); }
    catch (error) { report.calls.push({ gas, success: false, code: error.code, data: error.data,
      message: error.shortMessage || error.message, rpcError: error.info?.error }); }
  }
  try { report.estimate = String(BigInt(await provider.send('eth_estimateGas', [{ ...tx, gas: '0x1c9c380' }]))); }
  catch (error) { report.estimateError = { message: error.shortMessage || error.message, data: error.data, rpcError: error.info?.error }; }
  report.orders = [];
  for (const id of ids) {
    const order = await core.getOrder(id);
    report.orders.push({ id, seller: order.seller, buyer: order.buyer, status: Number(order.status), structure: Number(order.contractStructure),
      direction: Number(order.direction), code: order.underlyingCode, name: order.underlyingName, market: order.market,
      createdAt: String(order.createdAt), expiry: String(order.expiryTimestamp) });
  }
  fs.writeFileSync(root + '/diagnosis.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ...report, orders: undefined, sellerOrderIds: undefined, args: undefined, sellerOrderCount: ids.length }, null, 2));
}
main().catch(error => { console.error(error.shortMessage || error.message); process.exitCode = 1; }).finally(() => provider.destroy());
