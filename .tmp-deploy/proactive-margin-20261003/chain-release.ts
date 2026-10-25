import { ethers, upgrades, artifacts, network } from 'hardhat';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const dir = __dirname;
const addresses = JSON.parse(fs.readFileSync(path.resolve(dir, '../../deployed-addresses.bscTestnet.uups.json'), 'utf8'));
const proxy = addresses.OptionsSettlement;
const mode = process.env.MARGIN_RELEASE_MODE || 'inspect';
const recordPath = path.join(dir, 'chain-release.json');

async function main() {
  if (network.name !== 'bscTestnet' || (await ethers.provider.getNetwork()).chainId !== 97n) throw Error('Expected BSC Testnet 97');
  const [signer] = await ethers.getSigners();
  const instance = await ethers.getContractAt('OptionsSettlementExerciseV2', proxy);
  const implementation = await upgrades.erc1967.getImplementationAddress(proxy);
  const runtime = await ethers.provider.getCode(implementation);
  const refs = {
    optionsCore: await instance.optionsCore(), config: await instance.config(),
    vaultManager: await instance.vaultManager(), usdt: await instance.usdt(),
    settlementConfirmation: await instance.settlementConfirmation(), paused: await instance.paused(),
  };
  if (refs.optionsCore !== ethers.getAddress(addresses.OptionsCore) || refs.vaultManager !== ethers.getAddress(addresses.VaultManager)
    || refs.usdt !== ethers.getAddress(addresses.USDT)) throw Error('Proxy dependency mismatch');
  if (!await instance.hasRole(ethers.ZeroHash, signer.address)) throw Error('Configured signer has no upgrade role');
  const state = { chainId: 97, proxy, implementation, runtimeBytes: (runtime.length - 2) / 2,
    codeHash: ethers.keccak256(runtime), signer: signer.address, refs };
  console.log(JSON.stringify(state, null, 2));

  if (mode === 'probe-shanghai') {
    const result = await ethers.provider.call({ data: '0x5f60005260206000f3' });
    if (result !== '0x' + '00'.repeat(32)) throw Error('PUSH0 simulation failed');
    console.log(`PUSH0 creation eth_call passed: ${result}; no transaction sent.`);
    return;
  }

  if (mode === 'inspect') {
    const baseline = JSON.parse(execFileSync('git', ['show', 'HEAD:artifacts/contracts/core/OptionsSettlementExerciseV2.sol/OptionsSettlementExerciseV2.json'], { encoding: 'utf8' }));
    const normalized = runtime.toLowerCase().replaceAll(implementation.toLowerCase().slice(2), '0'.repeat(40));
    if (normalized !== baseline.deployedBytecode.toLowerCase()) throw Error('Live implementation differs from baseline V2 artifact; audit before upgrading');
    console.log('Live V2 implementation matches baseline bytecode (self-address normalized).');
    if (fs.existsSync(recordPath)) throw Error('Existing release record preserved; inspect it before rerunning');
    fs.writeFileSync(recordPath, JSON.stringify({ before: state }, null, 2));
    return;
  }
  const record = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
  if (mode === 'recover') {
    const artifact = await artifacts.readArtifact('OptionsSettlementExerciseV2');
    if (implementation === record.before.implementation) throw Error('Proxy still uses original implementation; no upgrade recovery');
    if (runtime.toLowerCase().replaceAll(implementation.toLowerCase().slice(2), '0'.repeat(40)) !== artifact.deployedBytecode.toLowerCase()) throw Error('Current runtime does not match this release');
    for (const field of Object.keys(refs)) if ((refs as any)[field] !== record.before.refs[field]) throw Error(`Dependency changed: ${field}`);
    const block = await ethers.provider.getBlockNumber();
    const events = await instance.queryFilter(instance.filters.Upgraded(implementation), Math.max(0, block - 300), block);
    if (!events.length) throw Error('Upgrade event missing in recent blocks');
    const receipt = await ethers.provider.getTransactionReceipt(events[events.length - 1].transactionHash);
    if (receipt?.status !== 1 || receipt.from !== signer.address) throw Error('Upgrade receipt mismatch');
    record.after = { implementation, txHash: receipt.hash, blockNumber: receipt.blockNumber,
      status: receipt.status, runtimeBytes: state.runtimeBytes, codeHash: state.codeHash };
    fs.writeFileSync(recordPath, JSON.stringify(record, null, 2));
    console.log('Upgrade reconciled from on-chain event and successful receipt; no new transaction sent.');
    console.log(JSON.stringify(record.after, null, 2));
    return;
  }
  if (mode === 'rollback-check' || mode === 'rollback') {
    if (!record.after || implementation !== record.after.implementation) throw Error('Current implementation changed since this release');
    if (ethers.keccak256(await ethers.provider.getCode(record.before.implementation)) !== record.before.codeHash) throw Error('Original implementation code changed');
    await instance.upgradeTo.staticCall(record.before.implementation);
    console.log('Rollback upgradeTo simulation passed; no transaction sent.');
    if (mode === 'rollback') {
      const tx = await instance.upgradeTo(record.before.implementation);
      const receipt = await tx.wait();
      if (receipt?.status !== 1 || await upgrades.erc1967.getImplementationAddress(proxy) !== record.before.implementation) throw Error('Rollback verification failed');
      console.log(`ROLLBACK_TX=${receipt.hash}`);
    }
    return;
  }
  if (implementation !== record.before.implementation || state.codeHash !== record.before.codeHash) throw Error('Live implementation changed before release');
  const factory = await ethers.getContractFactory('OptionsSettlementExerciseV2');
  const artifact = await artifacts.readArtifact('OptionsSettlementExerciseV2');
  const bytes = (artifact.deployedBytecode.length - 2) / 2;
  if (bytes > 24576) throw Error(`Runtime exceeds EIP-170: ${bytes}`);
  await upgrades.validateUpgrade(proxy, factory, { kind: 'uups' });
  console.log(`Storage layout validation passed; runtime ${bytes}/24576 bytes.`);
  if (mode === 'validate') return;
  if (mode !== 'deploy') throw Error(`Unknown release mode: ${mode}`);
  const upgraded = await upgrades.upgradeProxy(proxy, factory, { kind: 'uups' });
  const tx = upgraded.deploymentTransaction();
  let receipt = tx ? await tx.wait() : null;
  await upgraded.waitForDeployment();
  const next = await upgrades.erc1967.getImplementationAddress(proxy);
  if (next === implementation) throw Error('Implementation did not change');
  if (!receipt) {
    // upgradeProxy may return an attached contract without deploymentTransaction().
    const block = await ethers.provider.getBlockNumber();
    const events = await instance.queryFilter(instance.filters.Upgraded(next), Math.max(0, block - 300), block);
    if (events.length) receipt = await ethers.provider.getTransactionReceipt(events[events.length - 1].transactionHash);
  }
  if (receipt?.status !== 1 || receipt.from !== signer.address) throw Error('Upgrade receipt verification failed; reconcile without resending');
  const nextCode = await ethers.provider.getCode(next);
  if (nextCode.toLowerCase().replaceAll(next.toLowerCase().slice(2), '0'.repeat(40)) !== artifact.deployedBytecode.toLowerCase()) throw Error('Deployed runtime mismatch');
  for (const field of ['optionsCore', 'config', 'vaultManager', 'usdt', 'settlementConfirmation', 'paused'] as const) {
    if (await instance[field]() !== refs[field]) throw Error(`Dependency changed: ${field}`);
  }
  record.after = { implementation: next, txHash: receipt.hash, blockNumber: receipt.blockNumber,
    status: receipt.status, runtimeBytes: (nextCode.length - 2) / 2, codeHash: ethers.keccak256(nextCode) };
  fs.writeFileSync(recordPath, JSON.stringify(record, null, 2));
  console.log(JSON.stringify(record.after, null, 2));
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
