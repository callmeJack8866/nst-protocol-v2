import { ethers, upgrades, artifacts, network } from 'hardhat';
import fs from 'fs';
import path from 'path';
const dir = __dirname, mode = process.env.INITIAL_MARGIN_MODE || 'validate';
const addresses = JSON.parse(fs.readFileSync(path.resolve(dir, '../../deployed-addresses.bscTestnet.uups.json'), 'utf8'));
const proxy = addresses.OptionsSettlement, file = path.join(dir, 'chain-release.json');
const baseline = JSON.parse(fs.readFileSync(path.join(dir, 'baseline-settlement-artifact.json'), 'utf8'));
const { getSellerMarginTarget } = require('./sellerMarginTarget.cjs');
const normalize = (code: string, implementation: string) => code.toLowerCase().replaceAll(implementation.toLowerCase().slice(2), '0'.repeat(40));
const save = (data: any) => fs.writeFileSync(file, JSON.stringify(data, null, 2));
async function receiptFor(hash: string) {
  // HardhatEthersProvider does not implement waitForTransaction. Reconcile the
  // already-journaled hash; never rebroadcast a deployment or upgrade on retry.
  for (let attempt = 0; attempt < 60; attempt++) {
    const receipt = await ethers.provider.getTransactionReceipt(hash);
    if (receipt) return receipt;
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
  throw Error('RECEIPT_UNCERTAIN_DO_NOT_REBROADCAST');
}
async function main() {
  if (network.name !== 'bscTestnet' || (await ethers.provider.getNetwork()).chainId !== 97n) throw Error('BSC_TESTNET_ONLY');
  const [signer] = await ethers.getSigners(), instance = await ethers.getContractAt('OptionsSettlementExerciseV2', proxy);
  const implementation = await upgrades.erc1967.getImplementationAddress(proxy), code = await ethers.provider.getCode(implementation);
  if (!await instance.hasRole(ethers.ZeroHash, signer.address)) throw Error('UPGRADE_ADMIN_REQUIRED');
  const refs = { optionsCore: await instance.optionsCore(), config: await instance.config(), vaultManager: await instance.vaultManager(), usdt: await instance.usdt(), settlementConfirmation: await instance.settlementConfirmation(), paused: await instance.paused() };
  for (const [key, expected] of Object.entries({ optionsCore: addresses.OptionsCore, vaultManager: addresses.VaultManager, usdt: addresses.USDT })) if ((refs as any)[key].toLowerCase() !== String(expected).toLowerCase()) throw Error('DEPENDENCY_MISMATCH_'+key);
  let record: any = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  const factory = await ethers.getContractFactory('OptionsSettlementExerciseV2'), artifact = await artifacts.readArtifact('OptionsSettlementExerciseV2');
  const bytes = (artifact.deployedBytecode.length - 2) / 2;
  if (bytes > 24576) throw Error('EIP170_SIZE_LIMIT');
  if (!record) {
    if (normalize(code, implementation) !== baseline.deployedBytecode.toLowerCase()) throw Error('LIVE_BASELINE_BYTECODE_MISMATCH');
    const core = await ethers.getContractAt('OptionsCore', refs.optionsCore), token = await ethers.getContractAt('IERC20', refs.usdt);
    const hashes: Record<string,string> = {};
    for (const id of [216,239]) hashes[id] = ethers.keccak256(ethers.toUtf8Bytes(JSON.stringify((await core.getOrder(id)).toArray(), (_,v)=>typeof v==='bigint'?v.toString():v)));
    record = { chainId: 97, proxy, before: { implementation, codeHash: ethers.keccak256(code), refs, signer: signer.address, orderHashes: hashes, vaultBalance: (await token.balanceOf(refs.vaultManager)).toString() }, phase: 'inspected' }; save(record);
  }
  if (mode.startsWith('rollback')) {
    if (implementation !== record.after?.implementation) throw Error('ROLLBACK_CURRENT_IMPLEMENTATION_MISMATCH');
    if (ethers.keccak256(await ethers.provider.getCode(record.before.implementation)) !== record.before.codeHash) throw Error('ROLLBACK_BASELINE_CODE_MISMATCH');
    for (const key of Object.keys(refs)) if ((refs as any)[key] !== record.before.refs[key]) throw Error('ROLLBACK_DEPENDENCIES_CHANGED');
    if (mode === 'rollback-check') { console.log('INITIAL_MARGIN_ROLLBACK_READY no transaction'); return; }
    if (mode !== 'rollback') throw Error('INVALID_ROLLBACK_MODE');
    const tx = await instance.upgradeTo(record.before.implementation, { gasLimit: 500000 });
    record.rollbackTx = tx.hash; save(record);
    const receipt = await tx.wait();
    if (receipt?.status !== 1 || await upgrades.erc1967.getImplementationAddress(proxy) !== record.before.implementation) throw Error('ROLLBACK_UNCONFIRMED_DO_NOT_REBROADCAST');
    record.rollbackReceipt = { hash: receipt.hash, blockNumber: receipt.blockNumber, status: receipt.status }; save(record);
    console.log(JSON.stringify(record.rollbackReceipt)); return;
  }
  if (!record.after) {
    if (implementation !== record.before.implementation || ethers.keccak256(code) !== record.before.codeHash) {
      if (!record.upgradeTx || !record.nextImplementation || implementation !== record.nextImplementation) throw Error('BASELINE_CHANGED_NO_REBROADCAST');
    } else {
      await upgrades.validateUpgrade(proxy, factory, { kind: 'uups' });
      record.validation = { storageLayout: true, runtimeBytes: bytes }; save(record);
      if (mode === 'validate') { console.log(JSON.stringify({ proxy, implementation, storageLayout: true, runtimeBytes: bytes, transactions: 0 })); return; }
      if (mode !== 'deploy' && mode !== 'recover') throw Error('INVALID_RELEASE_MODE');
      if (!record.deploymentTx) {
        if (mode === 'recover') throw Error('NO_DEPLOYMENT_TO_RECOVER');
        const deployed = await factory.deploy({ gasLimit: 8000000 });
        record.nextImplementation = await deployed.getAddress(); record.deploymentTx = deployed.deploymentTransaction()!.hash; record.phase = 'implementation_broadcast'; save(record);
      }
      const receipt = await receiptFor(record.deploymentTx);
      if (receipt?.status !== 1) throw Error('IMPLEMENTATION_RECEIPT_UNCONFIRMED_DO_NOT_REBROADCAST');
      const runtime = await ethers.provider.getCode(record.nextImplementation);
      if (normalize(runtime, record.nextImplementation) !== artifact.deployedBytecode.toLowerCase()) throw Error('IMPLEMENTATION_CODE_MISMATCH');
      record.deploymentReceipt = { hash: receipt.hash, blockNumber: receipt.blockNumber, status: receipt.status }; save(record);
      if (!record.upgradeTx) {
        if (await upgrades.erc1967.getImplementationAddress(proxy) !== record.before.implementation) throw Error('PROXY_CHANGED_BEFORE_UPGRADE');
        const tx = await instance.upgradeTo(record.nextImplementation, { gasLimit: 500000 });
        record.upgradeTx = tx.hash; record.phase = 'upgrade_broadcast'; save(record);
      }
    }
    const receipt = await receiptFor(record.upgradeTx);
    const next = await upgrades.erc1967.getImplementationAddress(proxy);
    if (receipt?.status !== 1 || next !== record.nextImplementation) throw Error('UPGRADE_UNCONFIRMED_DO_NOT_REBROADCAST');
    if (normalize(await ethers.provider.getCode(next), next) !== artifact.deployedBytecode.toLowerCase()) throw Error('UPGRADED_CODE_MISMATCH');
    record.after = { implementation: next, transactionHash: receipt.hash, blockNumber: receipt.blockNumber, status: receipt.status, runtimeBytes: bytes }; record.phase = 'upgraded'; save(record);
  }
  for (const key of Object.keys(refs)) if (await instance[key]() !== record.before.refs[key]) throw Error('DEPENDENCY_CHANGED_'+key);
  const core = await ethers.getContractAt('OptionsCore', refs.optionsCore), token = await ethers.getContractAt('IERC20', refs.usdt);
  for (const id of [216,239]) {
    const hash = ethers.keccak256(ethers.toUtf8Bytes(JSON.stringify((await core.getOrder(id)).toArray(), (_,v)=>typeof v==='bigint'?v.toString():v)));
    if (hash !== record.before.orderHashes[id]) throw Error('ORDER_CHANGED_REVIEW_CONCURRENT_ACTIVITY_'+id);
  }
  if ((await token.balanceOf(refs.vaultManager)).toString() !== record.before.vaultBalance) throw Error('VAULT_BALANCE_CHANGED_REVIEW_CONCURRENT_ACTIVITY');
  const order = await core.getOrder(239), target = getSellerMarginTarget(order), readOnly = instance.connect(ethers.provider);
  let rejected = false;
  try { await readOnly.addMargin.staticCall(239, target.required - 1n, { from: order.seller }); } catch (error: any) {
    rejected = typeof error.data === 'string' && error.data.slice(0,10) === ethers.id('AdditionalMarginBelowMinimum()').slice(0,10);
  }
  if (!rejected) throw Error('UNDER_TARGET_NOT_REJECTED');
  let exactTargetAccepted = false, exactTargetError = '';
  try { await readOnly.addMargin.staticCall(239, target.required, { from: order.seller }); exactTargetAccepted = true; } catch (error: any) { exactTargetError = error.reason || error.code || 'FUNDING_OR_STATE_CHECK'; }
  record.acceptance = { order239: { required: target.required.toString(), negativeEquity: target.riskBefore.toString(), belowByOneRejected: true, exactTargetAccepted, exactTargetError }, refsPreserved: true, ordersPreserved: true, vaultPreserved: true, noCustomerTransfers: true }; save(record);
  await upgrades.forceImport(proxy, factory, { kind: 'uups' });
  console.log(JSON.stringify({ ...record.after, acceptance: record.acceptance }));
}
main().catch(error => { console.error(error.shortMessage || error.message); process.exitCode = 1; });
