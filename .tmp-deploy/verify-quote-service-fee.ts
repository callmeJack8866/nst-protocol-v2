import { ethers, upgrades } from 'hardhat';

async function main() {
  const proxy = '0x3C09FFaEDe31Bd8D23c93c98098734cDD0b02716';
  const implementation = await upgrades.erc1967.getImplementationAddress(proxy);
  const quoteModule = await ethers.getContractAt('QuoteModule', proxy);
  const configAddress = await quoteModule.config();
  const vaultAddress = await quoteModule.vaultManager();
  const usdtAddress = await quoteModule.usdt();
  const config = await ethers.getContractAt('Config', configAddress);
  const vault = await ethers.getContractAt('VaultManager', vaultAddress);
  const operatorRole = ethers.keccak256(ethers.toUtf8Bytes('VAULT_OPERATOR_ROLE'));

  console.log(JSON.stringify({
    proxy,
    implementation,
    config: configAddress,
    vault: vaultAddress,
    usdt: usdtAddress,
    creationFee: (await config.creationFee()).toString(),
    quoteModuleIsVaultOperator: await vault.hasRole(operatorRole, proxy),
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
