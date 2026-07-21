import { ethers, upgrades } from "hardhat";

const DEFAULT_PROXY = "0x3C6756ba03F6aA554557EB8F2E3B227bEc124C60";
const EXPECTED_CHAIN_ID = 97n;

async function snapshot(proxyAddress: string, signerAddress: string) {
  const settlement = await ethers.getContractAt("OptionsSettlementExerciseV2", proxyAddress);
  const adminRole = await settlement.DEFAULT_ADMIN_ROLE();
  return {
    optionsCore: await settlement.optionsCore(),
    config: await settlement.config(),
    vaultManager: await settlement.vaultManager(),
    usdt: await settlement.usdt(),
    signerIsAdmin: await settlement.hasRole(adminRole, signerAddress),
  };
}

async function main() {
  const proxyAddress = ethers.getAddress(process.env.PROXY_ADDRESS || DEFAULT_PROXY);
  const [signer] = await ethers.getSigners();
  const network = await ethers.provider.getNetwork();
  if (network.chainId !== EXPECTED_CHAIN_ID) {
    throw new Error(`Wrong chain: expected ${EXPECTED_CHAIN_ID}, got ${network.chainId}`);
  }
  if ((await ethers.provider.getCode(proxyAddress)) === "0x") {
    throw new Error(`No proxy code at ${proxyAddress}`);
  }

  const beforeImplementation = await upgrades.erc1967.getImplementationAddress(proxyAddress);
  const before = await snapshot(proxyAddress, signer.address);
  if (!before.signerIsAdmin) {
    throw new Error(`Signer ${signer.address} is not the proxy upgrade admin`);
  }

  const factory = await ethers.getContractFactory("OptionsSettlementExerciseV2");
  await upgrades.validateUpgrade(proxyAddress, factory, { kind: "uups", unsafeAllowRenames: true });

  console.log(JSON.stringify({
    mode: process.env.DRY_RUN === "true" ? "dry-run" : "upgrade",
    chainId: Number(network.chainId),
    signer: signer.address,
    proxy: proxyAddress,
    implementationBefore: beforeImplementation,
    dependencies: before,
    storageLayout: "valid",
  }, null, 2));

  if (process.env.DRY_RUN === "true") return;

  const upgraded = await upgrades.upgradeProxy(proxyAddress, factory, { kind: "uups", unsafeAllowRenames: true });
  await upgraded.waitForDeployment();
  const deploymentTx = upgraded.deploymentTransaction();
  if (deploymentTx) await deploymentTx.wait();

  const afterImplementation = await upgrades.erc1967.getImplementationAddress(proxyAddress);
  const after = await snapshot(proxyAddress, signer.address);
  for (const key of ["optionsCore", "config", "vaultManager", "usdt"] as const) {
    if (before[key].toLowerCase() !== after[key].toLowerCase()) {
      throw new Error(`${key} changed during upgrade`);
    }
  }
  if (!after.signerIsAdmin) throw new Error("Upgrade admin role was lost");
  if (afterImplementation.toLowerCase() === beforeImplementation.toLowerCase()) {
    throw new Error("Implementation address did not change");
  }

  console.log(JSON.stringify({
    proxy: proxyAddress,
    implementationBefore: beforeImplementation,
    implementationAfter: afterImplementation,
    transactionHash: deploymentTx?.hash || null,
    dependenciesPreserved: true,
    adminPreserved: true,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
