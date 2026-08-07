import { ethers } from "hardhat";

const FEED_PROTOCOL_PROXY = "0xB6aF3ED86D1eC09A1724CfffB464bF1CBFb5E498";
const OPTIONS_CORE_PROXY = "0x727EE51074cEC53123a7E1b10353A9ae98A4B4aB";

async function main() {
  const requestId = BigInt(process.env.REQUEST_ID || "8");
  const [admin] = await ethers.getSigners();
  const adminAddress = await admin.getAddress();

  const feedProtocol = await ethers.getContractAt("FeedProtocol", FEED_PROTOCOL_PROXY, admin);
  const optionsCore = await ethers.getContractAt("OptionsCore", OPTIONS_CORE_PROXY, admin);
  const request = await feedProtocol.getFeedRequest(requestId);

  if (!request.finalized || request.finalPrice === 0n) {
    throw new Error(`Feed request ${requestId} is not finalized with a positive price.`);
  }

  const before = await optionsCore.getOrder(request.orderId);
  let temporaryRoleRevoked = false;

  if (before.lastFeedPrice !== request.finalPrice) {
    const role = ethers.keccak256(ethers.toUtf8Bytes("FEED_PROTOCOL_ROLE"));
    const alreadyAuthorized = await optionsCore.hasRole(role, adminAddress);

    if (!alreadyAuthorized) {
      await (await optionsCore.grantRole(role, adminAddress)).wait();
    }

    try {
      await (
        await optionsCore.processFeedCallback(
          request.orderId,
          request.feedType,
          request.finalPrice
        )
      ).wait();
    } finally {
      if (!alreadyAuthorized) {
        await (await optionsCore.revokeRole(role, adminAddress)).wait();
        temporaryRoleRevoked = true;
      }
    }
  }

  const order = await optionsCore.getOrder(request.orderId);
  console.log(`Request: ${requestId}`);
  console.log(`Order: ${request.orderId}`);
  console.log(`Status: ${order.status}`);
  console.log(`Strike price: ${order.strikePrice}`);
  console.log(`Last feed price: ${order.lastFeedPrice}`);
  console.log(`Callback already applied: ${before.lastFeedPrice === request.finalPrice}`);
  console.log(`Temporary role revoked: ${temporaryRoleRevoked}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
