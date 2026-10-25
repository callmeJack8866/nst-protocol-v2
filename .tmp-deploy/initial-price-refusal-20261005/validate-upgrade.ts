import { artifacts, ethers, upgrades } from 'hardhat';
import fs from 'fs';
import path from 'path';
async function main() {
  if ((await ethers.provider.getNetwork()).chainId !== 97n) throw Error('Expected BSC Testnet');
  const addresses = JSON.parse(fs.readFileSync('deployed-addresses.bscTestnet.uups.json', 'utf8'));
  const rows = [];
  for (const [name, proxy] of [
    ['QuoteModule', addresses.QuoteModule], ['OptionsSettlementExerciseV2', addresses.OptionsSettlement],
  ]) {
    const implementation = await upgrades.erc1967.getImplementationAddress(proxy);
    const artifact = await artifacts.readArtifact(name);
    const runtimeBytes = (artifact.deployedBytecode.length - 2) / 2;
    if (runtimeBytes > 24576) throw Error(`${name} exceeds EIP-170`);
    await upgrades.validateUpgrade(proxy, await ethers.getContractFactory(name), { kind: 'uups' });
    if (await upgrades.erc1967.getImplementationAddress(proxy) !== implementation) throw Error('Proxy changed during validation');
    rows.push({ name, proxy, implementation, runtimeBytes, storageLayout: 'validated', broadcast: false });
  }
  fs.writeFileSync(path.join(__dirname, 'upgrade-validation.json'), JSON.stringify(rows, null, 2));
  console.log(JSON.stringify(rows, null, 2));
}
main().catch(error => { console.error(error.shortMessage || error.message); process.exitCode = 1; });
