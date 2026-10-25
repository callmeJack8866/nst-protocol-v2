import { ethers, artifacts, upgrades } from 'hardhat';
import fs from 'fs';
import path from 'path';
async function main() {
  if ((await ethers.provider.getNetwork()).chainId !== 97n) throw Error('Expected chain 97');
  const addresses = JSON.parse(fs.readFileSync('deployed-addresses.bscTestnet.uups.json', 'utf8'));
  const result: any[] = [];
  for (const [name, proxy] of [['OptionsCore', addresses.OptionsCore], ['OptionsSettlementExerciseV2', addresses.OptionsSettlement]]) {
    const artifact = await artifacts.readArtifact(name);
    const bytes = (artifact.deployedBytecode.length - 2) / 2;
    if (bytes > 24576) throw Error(`${name} exceeds EIP-170: ${bytes}`);
    const factory = await ethers.getContractFactory(name);
    await upgrades.validateUpgrade(proxy, factory, { kind: 'uups' });
    result.push({ name, proxy, currentImplementation: await upgrades.erc1967.getImplementationAddress(proxy), runtimeBytes: bytes, storageLayout: 'validated', broadcast: false });
  }
  fs.writeFileSync(path.join(__dirname, 'upgrade-validation.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
}
main().catch(e => { console.error(e.shortMessage || e.message); process.exitCode = 1; });
