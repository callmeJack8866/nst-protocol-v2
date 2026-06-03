import { ethers, network } from "hardhat";
import fs from "fs";
import path from "path";

type AddressBook = {
  OptionsCore?: string;
  Config?: string;
  FeedProtocol?: string;
  VolumeBasedFeed?: string;
  MarginRiskReader?: string;
  MarginCallManager?: string;
  [key: string]: string | undefined;
};

function loadAddressBook(): { file: string; addresses: AddressBook } {
  const candidates = [
    `deployed-addresses.${network.name}.uups.json`,
    "deployed-addresses.json",
  ];

  for (const file of candidates) {
    const fullPath = path.join(process.cwd(), file);
    if (fs.existsSync(fullPath)) {
      return {
        file: fullPath,
        addresses: JSON.parse(fs.readFileSync(fullPath, "utf8")),
      };
    }
  }

  throw new Error(`No deployed address file found for ${network.name}. Expected ${candidates.join(" or ")}.`);
}

function upsertEnvVar(file: string, key: string, value: string) {
  const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const nextLine = `${key}=${value}`;
  const lines = current.split(/\r?\n/);
  const index = lines.findIndex((line) => line.startsWith(`${key}=`));

  if (index >= 0) {
    lines[index] = nextLine;
  } else {
    if (lines.length > 0 && lines[lines.length - 1] !== "") lines.push("");
    lines.push(nextLine);
  }

  fs.writeFileSync(file, lines.join("\n"));
}

async function main() {
  const [deployer] = await ethers.getSigners();
  const { file, addresses } = loadAddressBook();

  if (!addresses.OptionsCore) {
    throw new Error(`OptionsCore missing in ${file}`);
  }
  if (!addresses.Config) {
    throw new Error(`Config missing in ${file}`);
  }
  if (!addresses.FeedProtocol) {
    throw new Error(`FeedProtocol missing in ${file}`);
  }
  if (!addresses.VolumeBasedFeed) {
    throw new Error(`VolumeBasedFeed missing in ${file}`);
  }

  console.log(`Network: ${network.name}`);
  console.log(`Deployer: ${deployer.address}`);
  console.log(`Address file: ${file}`);
  console.log(`OptionsCore: ${addresses.OptionsCore}`);
  console.log(`Config: ${addresses.Config}`);
  console.log(`FeedProtocol: ${addresses.FeedProtocol}`);
  console.log(`VolumeBasedFeed: ${addresses.VolumeBasedFeed}`);

  const MarginRiskReader = await ethers.getContractFactory("MarginRiskReader");
  const reader = await MarginRiskReader.deploy(addresses.OptionsCore, addresses.FeedProtocol, addresses.VolumeBasedFeed);
  await reader.waitForDeployment();

  const readerAddress = await reader.getAddress();
  addresses.MarginRiskReader = readerAddress;

  const MarginCallManager = await ethers.getContractFactory("MarginCallManager");
  const manager = await MarginCallManager.deploy(addresses.OptionsCore, addresses.Config, deployer.address);
  await manager.waitForDeployment();

  const managerAddress = await manager.getAddress();
  addresses.MarginCallManager = managerAddress;

  const optionsCore = await ethers.getContractAt("OptionsCore", addresses.OptionsCore);
  const SETTLEMENT_ROLE = ethers.keccak256(ethers.toUtf8Bytes("SETTLEMENT_ROLE"));
  const hasRole = await optionsCore.hasRole(SETTLEMENT_ROLE, managerAddress);
  if (!hasRole) {
    const tx = await optionsCore.grantRole(SETTLEMENT_ROLE, managerAddress);
    await tx.wait();
  }

  fs.writeFileSync(file, JSON.stringify(addresses, null, 2));

  const frontendEnvFile = path.join(
    process.cwd(),
    "frontend",
    network.name === "bscMainnet" ? ".env.production" : ".env"
  );
  const keeperEnvFile = path.join(process.cwd(), ".env");
  upsertEnvVar(keeperEnvFile, "MARGIN_RISK_READER_ADDRESS", readerAddress);
  upsertEnvVar(keeperEnvFile, "MARGIN_CALL_MANAGER_ADDRESS", managerAddress);
  upsertEnvVar(frontendEnvFile, "VITE_MARGIN_RISK_READER_ADDRESS", readerAddress);
  upsertEnvVar(frontendEnvFile, "VITE_MARGIN_CALL_MANAGER_ADDRESS", managerAddress);

  console.log(`MarginRiskReader deployed: ${readerAddress}`);
  console.log(`MarginCallManager deployed: ${managerAddress}`);
  console.log(`OptionsCore SETTLEMENT_ROLE granted to manager: ${managerAddress}`);
  console.log(`Updated ${file}`);
  console.log(`Updated ${keeperEnvFile}`);
  console.log(`Updated ${frontendEnvFile}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
