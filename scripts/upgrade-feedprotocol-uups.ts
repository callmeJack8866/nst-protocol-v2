import { ethers, upgrades } from "hardhat";

const FEED_PROTOCOL_PROXY = "0xB6aF3ED86D1eC09A1724CfffB464bF1CBFb5E498";

async function main() {
  const network = await ethers.provider.getNetwork();
  if (network.chainId !== 97n) {
    throw new Error(`Refusing to upgrade FeedProtocol on chain ${network.chainId}`);
  }

  const [deployer] = await ethers.getSigners();
  const factory = await ethers.getContractFactory("FeedProtocol");
  const currentImplementation =
    await upgrades.erc1967.getImplementationAddress(FEED_PROTOCOL_PROXY);

  console.log(`Deployer: ${deployer.address}`);
  console.log(`Proxy: ${FEED_PROTOCOL_PROXY}`);
  console.log(`Current implementation: ${currentImplementation}`);

  await upgrades.validateUpgrade(FEED_PROTOCOL_PROXY, factory, {
    kind: "uups",
  });
  console.log("Storage layout validation passed.");

  if (process.env.VALIDATE_ONLY === "true") {
    return;
  }

  const upgraded = await upgrades.upgradeProxy(FEED_PROTOCOL_PROXY, factory, {
    kind: "uups",
  });
  await upgraded.waitForDeployment();

  const implementation =
    await upgrades.erc1967.getImplementationAddress(FEED_PROTOCOL_PROXY);
  console.log(`New implementation: ${implementation}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
