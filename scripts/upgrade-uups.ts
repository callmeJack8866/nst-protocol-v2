import { ethers, upgrades } from "hardhat";

async function main() {
  const contractName = process.env.CONTRACT_NAME;
  const proxyAddress = process.env.PROXY_ADDRESS;

  if (!contractName || !proxyAddress) {
    throw new Error("Set CONTRACT_NAME and PROXY_ADDRESS before running this script.");
  }

  const factory = await ethers.getContractFactory(contractName);
  await upgrades.validateUpgrade(proxyAddress, factory, {
    kind: "uups",
  });
  console.log(`${contractName} storage layout validation passed.`);

  if (process.env.VALIDATE_ONLY === "true") {
    return;
  }

  const upgraded = await upgrades.upgradeProxy(proxyAddress, factory, {
    kind: "uups",
  });
  await upgraded.waitForDeployment();

  const implementation = await upgrades.erc1967.getImplementationAddress(proxyAddress);
  console.log(`${contractName} upgraded`);
  console.log(`Proxy: ${proxyAddress}`);
  console.log(`Implementation: ${implementation}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
