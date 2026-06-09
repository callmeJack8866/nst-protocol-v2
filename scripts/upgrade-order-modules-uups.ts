import { ethers, upgrades } from "hardhat";

const MODULES = [
  { name: "BuyerRFQModule", proxy: "0x9eFB50d8174d6A5AB1019014064F25AC8F78208a" },
  { name: "SellerOrderModule", proxy: "0x7A24feF8bcD2744E34B8982e7389Ad9F3a17aa7b" },
  { name: "QuoteModule", proxy: "0x3C09FFaEDe31Bd8D23c93c98098734cDD0b02716" },
  { name: "FeedModule", proxy: "0x12B64C1aD66aD1BE08306bAdB9A3E393F9D87b3e" },
];

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("Network:", process.env.HARDHAT_NETWORK || "hardhat");
  console.log("Deployer:", deployer.address);

  for (const item of MODULES) {
    console.log(`\n${item.name} proxy:`, item.proxy);
    const beforeImpl = await upgrades.erc1967.getImplementationAddress(item.proxy);
    console.log("Implementation before:", beforeImpl);

    const Factory = await ethers.getContractFactory(item.name);
    const upgraded = await upgrades.upgradeProxy(item.proxy, Factory, {
      kind: "uups",
    });
    await upgraded.waitForDeployment();

    const afterImpl = await upgrades.erc1967.getImplementationAddress(item.proxy);
    console.log("Implementation after:", afterImpl);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
