const fs = require('fs'), path = require('path'), Module = require('module');
const { Contract, FetchRequest, JsonRpcProvider } = require('ethers');
const file = path.resolve('frontend/src/utils/sellerOrderTransaction.ts');
const built = require('../../frontend/node_modules/esbuild').buildSync({ entryPoints: [file], bundle: true, platform: 'node', format: 'cjs', write: false });
const loaded = new Module(file, module); loaded.filename = file; loaded.paths = Module._nodeModulePaths(path.dirname(file)); loaded._compile(built.outputFiles[0].text, file);
const request = new FetchRequest('https://bsc-testnet-rpc.publicnode.com'); request.timeout = 20000;
const provider = new JsonRpcProvider(request, 97, { staticNetwork: true, batchMaxCount: 1 });
async function main() {
  const diagnosis = JSON.parse(fs.readFileSync(path.join(__dirname, 'diagnosis.json')));
  const artifact = JSON.parse(fs.readFileSync('artifacts/contracts/core/OptionsCore.sol/OptionsCore.json'));
  const core = new Contract('0x727EE51074cEC53123a7E1b10353A9ae98A4B4aB', artifact.abi, provider);
  const token = new Contract('0x6ae0833E637D1d99F3FCB6204860386f6a6713C0', ['function balanceOf(address) view returns(uint256)'], provider);
  const fn = core.getFunction('createSellerOrder'), steps = [], report = { actor: diagnosis.actor, args: diagnosis.args, broadcast: false };
  const balanceBefore = await token.balanceOf(diagnosis.actor);
  let captured = false;
  const method = Object.assign(async (...args) => {
    report.preparedGasLimit = String(args.at(-1).gasLimit); captured = true;
    // Block the actual send at the transport boundary; never sign for the user.
    throw Object.assign(new Error('DRY_RUN_NO_BROADCAST'), { code: 'DRY_RUN_NO_BROADCAST' });
  }, {
    estimateGas: async (...args) => { const options = args.pop(); const value = await fn.estimateGas(...args, { ...options, from: diagnosis.actor }); report.estimatedGas = String(value); return value; },
    staticCall: async (...args) => { const options = args.pop(); const value = await fn.staticCall(...args, { ...options, from: diagnosis.actor }); report.preflightOrderId = String(value); report.preflightGasLimit = String(options.gasLimit); return value; },
  });
  try { await loaded.exports.submitSellerOrderTransaction(method, diagnosis.args, 5_000_000n, step => steps.push(step)); }
  catch (error) { if (error.cause?.code !== 'DRY_RUN_NO_BROADCAST') throw error; }
  if (!captured || report.preflightGasLimit !== report.preparedGasLimit || !report.preflightOrderId) throw Error('Preflight or same-budget preparation failed');
  report.balanceBefore = String(balanceBefore); report.balanceAfter = String(await token.balanceOf(diagnosis.actor));
  report.steps = steps; report.successfulChainPreflight = true; report.transactionSendIntercepted = true;
  fs.writeFileSync(path.join(__dirname, 'live-preflight.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
main().catch(error => { console.error(error.shortMessage || error.message); process.exitCode = 1; }).finally(() => provider.destroy());
