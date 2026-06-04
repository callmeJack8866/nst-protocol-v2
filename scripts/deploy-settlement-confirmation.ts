import * as fs from 'fs';
import * as path from 'path';
import { ethers, network } from 'hardhat';

type AddressBook = Record<string, string>;

async function main() {
  const networkName = network.name;
  const addressFile = process.env.DEPLOYED_ADDRESSES_PATH
    || path.resolve(process.cwd(), `deployed-addresses.${networkName}.uups.json`);
  if (!fs.existsSync(addressFile)) {
    throw new Error(`Address file not found: ${addressFile}`);
  }

  const addresses = JSON.parse(fs.readFileSync(addressFile, 'utf8')) as AddressBook;
  if (!addresses.OptionsCore) throw new Error('OptionsCore address is missing from address file.');
  if (!addresses.OptionsSettlement) throw new Error('OptionsSettlement address is missing from address file.');

  const [deployer] = await ethers.getSigners();
  console.log(`Deploying SettlementConfirmation with ${deployer.address}`);
  console.log(`OptionsCore: ${addresses.OptionsCore}`);
  console.log(`OptionsSettlement: ${addresses.OptionsSettlement}`);

  let confirmationAddress = process.env.SETTLEMENT_CONFIRMATION_ADDRESS || addresses.SettlementConfirmation || '';
  if (confirmationAddress) {
    console.log(`Using existing SettlementConfirmation: ${confirmationAddress}`);
  } else {
    const SettlementConfirmation = await ethers.getContractFactory('SettlementConfirmation');
    const confirmation = await SettlementConfirmation.deploy(addresses.OptionsCore);
    await confirmation.waitForDeployment();
    confirmationAddress = await confirmation.getAddress();
    console.log(`SettlementConfirmation deployed: ${confirmationAddress}`);
  }

  const settlement = await ethers.getContractAt('OptionsSettlement', addresses.OptionsSettlement);
  try {
    const tx = await settlement.setSettlementConfirmation(confirmationAddress);
    await tx.wait();
    console.log(`OptionsSettlement.setSettlementConfirmation tx: ${tx.hash}`);
  } catch (error) {
    throw new Error(`Failed to configure OptionsSettlement. Upgrade the OptionsSettlement proxy to the current implementation first, then rerun with SETTLEMENT_CONFIRMATION_ADDRESS=${confirmationAddress}. Original error: ${error instanceof Error ? error.message : String(error)}`);
  }

  addresses.SettlementConfirmation = confirmationAddress;
  fs.writeFileSync(addressFile, `${JSON.stringify(addresses, null, 2)}\n`);
  console.log(`Updated address file: ${addressFile}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
