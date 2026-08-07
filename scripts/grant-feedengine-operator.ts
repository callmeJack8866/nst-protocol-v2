import { ethers } from "hardhat";

const FEED_PROTOCOL_PROXY = "0xB6aF3ED86D1eC09A1724CfffB464bF1CBFb5E498";
const FEEDENGINE_OPERATOR = process.env.FEEDENGINE_OPERATOR_ADDRESS;

async function main() {
  const network = await ethers.provider.getNetwork();
  if (network.chainId !== 97n) {
    throw new Error(`Refusing to grant FeedEngine role on chain ${network.chainId}`);
  }
  if (!FEEDENGINE_OPERATOR || !ethers.isAddress(FEEDENGINE_OPERATOR)) {
    throw new Error("FEEDENGINE_OPERATOR_ADDRESS must be a valid address");
  }

  const [admin] = await ethers.getSigners();
  const feedProtocol = await ethers.getContractAt("FeedProtocol", FEED_PROTOCOL_PROXY, admin);
  const role = await feedProtocol.FEED_OPERATOR_ROLE();

  if (await feedProtocol.hasRole(role, FEEDENGINE_OPERATOR)) {
    console.log(`FeedEngine operator already authorized: ${FEEDENGINE_OPERATOR}`);
    return;
  }

  const tx = await feedProtocol.grantRole(role, FEEDENGINE_OPERATOR);
  console.log(`Role grant transaction: ${tx.hash}`);
  await tx.wait();

  if (!(await feedProtocol.hasRole(role, FEEDENGINE_OPERATOR))) {
    throw new Error("FeedEngine operator role verification failed");
  }
  console.log(`FeedEngine operator authorized: ${FEEDENGINE_OPERATOR}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
