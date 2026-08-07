import fs from "node:fs";
import path from "node:path";
import { ethers } from "hardhat";

type DeploymentAddresses = {
  OrderBook?: string;
};

async function main() {
  const orderId = BigInt(process.env.ORDER_ID || "0");
  const assetCategory = (process.env.ASSET_CATEGORY || "").trim();
  if (orderId <= 0n || !assetCategory) {
    throw new Error("Set ORDER_ID and ASSET_CATEGORY before running this script.");
  }

  const addressFile = path.resolve(process.env.ADDRESS_FILE || "deployed-addresses.bscTestnet.uups.json");
  const addresses = JSON.parse(fs.readFileSync(addressFile, "utf8")) as DeploymentAddresses;
  if (!addresses.OrderBook) throw new Error(`OrderBook address missing in ${addressFile}`);

  const orderBook = await ethers.getContractAt("OrderBook", addresses.OrderBook);
  const tx = await orderBook.setOrderAssetCategory(orderId, assetCategory);
  await tx.wait();

  const storedCategory = await orderBook.getOrderAssetCategory(orderId);
  if (storedCategory !== assetCategory) {
    throw new Error(`Asset category verification failed: expected ${assetCategory}, got ${storedCategory}`);
  }

  console.log(`Order ${orderId} asset category updated to ${storedCategory}.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
