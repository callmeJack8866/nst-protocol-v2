import { ethers } from 'hardhat';

// A fresh library per fixture: never cache addresses across snapshot/revert.
export async function getQuoteModuleFactory() {
  const library = await (await ethers.getContractFactory('InitialTradeCancellation')).deploy();
  await library.waitForDeployment();
  return ethers.getContractFactory('QuoteModule', {
    libraries: { InitialTradeCancellation: await library.getAddress() },
  });
}
