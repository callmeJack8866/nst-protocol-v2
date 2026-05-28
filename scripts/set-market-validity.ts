import { ethers } from "hardhat";
import addresses from "../deployed-addresses.bscTestnet.uups.json";

async function main() {
  const config = await ethers.getContractAt("Config", addresses.Config);
  const target = 60 * 60;

  const currentRfq = await config.rfqValidityPeriod();
  if (currentRfq !== BigInt(target)) {
    const tx = await config.setRfqValidityPeriod(target);
    await tx.wait();
    console.log(`rfqValidityPeriod set to ${target}`);
  } else {
    console.log(`rfqValidityPeriod already ${target}`);
  }

  const currentQuote = await config.quoteValidityPeriod();
  if (currentQuote !== BigInt(target)) {
    const tx = await config.setQuoteValidityPeriod(target);
    await tx.wait();
    console.log(`quoteValidityPeriod set to ${target}`);
  } else {
    console.log(`quoteValidityPeriod already ${target}`);
  }

  console.log("Config:", addresses.Config);
  console.log("rfqValidityPeriod:", (await config.rfqValidityPeriod()).toString());
  console.log("quoteValidityPeriod:", (await config.quoteValidityPeriod()).toString());
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
