import { ethers, upgrades, artifacts } from 'hardhat';
import fs from 'node:fs';
import path from 'node:path';

async function main() {
  if ((await ethers.provider.getNetwork()).chainId !== 97n) throw Error('Expected BSC Testnet');
  const addresses = JSON.parse(fs.readFileSync('deployed-addresses.bscTestnet.uups.json', 'utf8'));
  const [signer] = await ethers.getSigners();
  const checks: any[] = [];
  for (const [key, name] of [
    ['QuoteModule', 'QuoteModule'], ['OptionsCore', 'OptionsCore'],
    ['OptionsSettlement', 'OptionsSettlementExerciseV2'],
    ['FeedProtocol', 'FeedProtocol'], ['VolumeBasedFeed', 'VolumeBasedFeed'],
  ]) {
    const artifact = await artifacts.readArtifact(name);
    const size = (artifact.deployedBytecode.length - 2) / 2;
    if (size > 24576) throw Error(`${name} runtime ${size} exceeds EIP-170`);
    // Factory-only linkage for storage validation. This script never deploys code.
    const factory = await ethers.getContractFactory(name, name === 'QuoteModule'
      ? { libraries: { InitialTradeCancellation: '0x0000000000000000000000000000000000000001' } } : {});
    const proxy = addresses[key];
    const implementation = await upgrades.erc1967.getImplementationAddress(proxy);
    const deployed = new ethers.Contract(proxy, ['function hasRole(bytes32,address) view returns(bool)'], ethers.provider);
    if (!await deployed.hasRole(ethers.ZeroHash, signer.address)) throw Error(`${name}: signer not admin`);
    await upgrades.validateUpgrade(proxy, factory, {kind: 'uups'});
    checks.push({name, proxy, implementation, size, storageLayoutValidated: true,
      implementationHash: ethers.keccak256(await ethers.provider.getCode(implementation))});
    console.log(JSON.stringify(checks[checks.length - 1]));
  }
  const book = await ethers.getContractAt('OrderBook', addresses.OrderBook);
  const result = {at: new Date().toISOString(), chainId: 97, signer: signer.address,
    nextOrderId: String(await book.nextOrderId()), checks, broadcast: false};
  fs.writeFileSync(path.join(__dirname, 'preflight.json'), JSON.stringify(result, null, 2));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
