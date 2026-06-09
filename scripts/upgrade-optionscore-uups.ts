import { ethers, upgrades } from "hardhat";

const OPTIONS_CORE_ADDRESS = "0x727EE51074cEC53123a7E1b10353A9ae98A4B4aB";

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("Network:", process.env.HARDHAT_NETWORK || "hardhat");
  console.log("Deployer:", deployer.address);
  console.log("OptionsCore proxy:", OPTIONS_CORE_ADDRESS);

  const beforeImpl = await upgrades.erc1967.getImplementationAddress(OPTIONS_CORE_ADDRESS);
  console.log("Implementation before:", beforeImpl);

  const OptionsCore = await ethers.getContractFactory("OptionsCore");
  const upgraded = await upgrades.upgradeProxy(OPTIONS_CORE_ADDRESS, OptionsCore, {
    kind: "uups",
  });
  await upgraded.waitForDeployment();

  const afterImpl = await upgrades.erc1967.getImplementationAddress(OPTIONS_CORE_ADDRESS);
  console.log("Implementation after:", afterImpl);
  console.log("OrderBook:", await upgraded.orderBook());
  console.log("BuyerRFQModule:", await upgraded.buyerRFQModule());
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
