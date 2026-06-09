import { ethers, upgrades } from "hardhat";

const ORDER_BOOK_ADDRESS = "0x1ce19539D591D8D9Ab543b3A838d8771B21fDE2D";

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("Network:", hreNetworkName());
  console.log("Deployer:", deployer.address);
  console.log("OrderBook proxy:", ORDER_BOOK_ADDRESS);

  const beforeImpl = await upgrades.erc1967.getImplementationAddress(ORDER_BOOK_ADDRESS);
  console.log("Implementation before:", beforeImpl);

  const OrderBook = await ethers.getContractFactory("OrderBook");
  const upgraded = await upgrades.upgradeProxy(ORDER_BOOK_ADDRESS, OrderBook, {
    kind: "uups",
    unsafeSkipStorageCheck: true,
  });
  await upgraded.waitForDeployment();

  const afterImpl = await upgrades.erc1967.getImplementationAddress(ORDER_BOOK_ADDRESS);
  console.log("Implementation after:", afterImpl);
  console.log("nextOrderId:", (await upgraded.nextOrderId()).toString());
}

function hreNetworkName() {
  // Keep this tiny helper to avoid importing `network` only for logging.
  return process.env.HARDHAT_NETWORK || "hardhat";
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
