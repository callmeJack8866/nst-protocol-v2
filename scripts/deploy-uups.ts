import { ethers, network, upgrades } from "hardhat";
import fs from "fs";
import path from "path";

type DeployedContracts = {
  USDT: string;
  NST: string;
  Config: string;
  VaultManager: string;
  OrderBook: string;
  OptionsCore: string;
  BuyerRFQModule: string;
  SellerOrderModule: string;
  QuoteModule: string;
  FeedModule: string;
  OptionsSettlement: string;
  SettlementConfirmation: string;
  MarginRiskReader: string;
  FeedProtocol: string;
  VolumeBasedFeed: string;
  SeatManager: string;
  PointsManager: string;
};

const BSC_TESTNET_USDT = "0x6ae0833E637D1d99F3FCB6204860386f6a6713C0";
const BSC_MAINNET_USDT = "0x55d398326f99059fF775485246999027B3197955";

async function deployUUPS(name: string, args: unknown[]) {
  let libraries: Record<string, string> | undefined;
  if (name === 'QuoteModule') {
    const library = await (await ethers.getContractFactory('InitialTradeCancellation')).deploy();
    await library.waitForDeployment();
    libraries = {InitialTradeCancellation: await library.getAddress()};
    console.log(`InitialTradeCancellation: ${libraries.InitialTradeCancellation}`);
  }
  const factory = await ethers.getContractFactory(name, libraries ? {libraries} : {});
  const contract = await upgrades.deployProxy(factory, args, {
    initializer: "initialize",
    kind: "uups",
  });
  await contract.waitForDeployment();

  const proxy = await contract.getAddress();
  const implementation = await upgrades.erc1967.getImplementationAddress(proxy);
  console.log(`${name}: proxy=${proxy} implementation=${implementation}`);

  return contract;
}

async function deployPlain(name: string, args: unknown[]) {
  const factory = await ethers.getContractFactory(name);
  const contract = await factory.deploy(...args);
  await contract.waitForDeployment();
  const address = await contract.getAddress();
  console.log(`${name}: address=${address}`);
  return contract;
}

async function main() {
  const [deployer] = await ethers.getSigners();
  const isMainnet = network.name === "bscMainnet";

  console.log(`Network: ${network.name}`);
  console.log(`Deployer: ${deployer.address}`);
  console.log(`Balance: ${ethers.formatEther(await ethers.provider.getBalance(deployer.address))} BNB`);

  let usdtAddress = isMainnet ? BSC_MAINNET_USDT : BSC_TESTNET_USDT;
  let nstAddress = ethers.ZeroAddress;

  if (network.name === "hardhat" || network.name === "localhost") {
    const MockERC20 = await ethers.getContractFactory("MockERC20");

    const usdt = await MockERC20.deploy("USDT", "USDT", 18);
    await usdt.waitForDeployment();
    usdtAddress = await usdt.getAddress();

    const nst = await MockERC20.deploy("NST Token", "NST", 18);
    await nst.waitForDeployment();
    nstAddress = await nst.getAddress();

    const mintAmount = ethers.parseUnits("1000000", 18);
    await usdt.mint(deployer.address, mintAmount);
    await nst.mint(deployer.address, mintAmount);
  }

  const config = await deployUUPS("Config", [deployer.address]);
  const configAddress = await config.getAddress();

  const vaultManager = await deployUUPS("VaultManager", [configAddress, deployer.address]);
  const vaultManagerAddress = await vaultManager.getAddress();

  const seatManager = await deployUUPS("SeatManager", [
    configAddress,
    usdtAddress,
    nstAddress,
    deployer.address,
  ]);
  const seatManagerAddress = await seatManager.getAddress();

  const pointsManager = await deployUUPS("PointsManager", [
    configAddress,
    nstAddress,
    deployer.address,
  ]);
  const pointsManagerAddress = await pointsManager.getAddress();

  const orderBook = await deployUUPS("OrderBook", [deployer.address]);
  const orderBookAddress = await orderBook.getAddress();

  const buyerRFQModule = await deployUUPS("BuyerRFQModule", [
    configAddress,
    orderBookAddress,
    vaultManagerAddress,
    usdtAddress,
    deployer.address,
  ]);
  const buyerRFQModuleAddress = await buyerRFQModule.getAddress();

  const sellerOrderModule = await deployUUPS("SellerOrderModule", [
    configAddress,
    orderBookAddress,
    vaultManagerAddress,
    usdtAddress,
    deployer.address,
  ]);
  const sellerOrderModuleAddress = await sellerOrderModule.getAddress();

  const quoteModule = await deployUUPS("QuoteModule", [
    configAddress,
    orderBookAddress,
    vaultManagerAddress,
    seatManagerAddress,
    usdtAddress,
    deployer.address,
  ]);
  const quoteModuleAddress = await quoteModule.getAddress();
  // Fresh deployment has no historical orders to grandfather.
  await (await quoteModule.initializeInitialWindows()).wait();

  const feedModule = await deployUUPS("FeedModule", [
    orderBookAddress,
    deployer.address,
  ]);
  const feedModuleAddress = await feedModule.getAddress();

  const optionsCore = await deployUUPS("OptionsCore", [
    orderBookAddress,
    buyerRFQModuleAddress,
    sellerOrderModuleAddress,
    quoteModuleAddress,
    feedModuleAddress,
    deployer.address,
  ]);
  const optionsCoreAddress = await optionsCore.getAddress();

  const optionsSettlement = await deployUUPS("OptionsSettlement", [
    optionsCoreAddress,
    configAddress,
    vaultManagerAddress,
    usdtAddress,
    deployer.address,
  ]);
  const optionsSettlementAddress = await optionsSettlement.getAddress();

  const settlementConfirmation = await deployPlain("SettlementConfirmation", [optionsCoreAddress]);
  const settlementConfirmationAddress = await settlementConfirmation.getAddress();

  const feedProtocol = await deployUUPS("FeedProtocol", [
    configAddress,
    usdtAddress,
    deployer.address,
  ]);
  const feedProtocolAddress = await feedProtocol.getAddress();

  const volumeBasedFeed = await deployUUPS("VolumeBasedFeed", [
    configAddress,
    usdtAddress,
    deployer.address,
  ]);
  const volumeBasedFeedAddress = await volumeBasedFeed.getAddress();

  const marginRiskReader = await deployPlain("MarginRiskReader", [optionsCoreAddress, feedProtocolAddress, volumeBasedFeedAddress]);
  const marginRiskReaderAddress = await marginRiskReader.getAddress();

  console.log("Configuring protocol references...");
  await (await config.setUsdtAddress(usdtAddress)).wait();
  await (await config.setVaultManagerAddress(vaultManagerAddress)).wait();
  await (await config.setOptionsCoreAddress(optionsCoreAddress)).wait();
  await (await config.setFeedProtocolAddress(feedProtocolAddress)).wait();
  await (await config.setSeatManagerAddress(seatManagerAddress)).wait();
  await (await config.setPointsManagerAddress(pointsManagerAddress)).wait();

  await (await feedProtocol.setOptionsCore(optionsCoreAddress)).wait();
  await (await volumeBasedFeed.setOptionsCore(optionsCoreAddress)).wait();

  console.log("Granting protocol roles...");
  const VAULT_OPERATOR_ROLE = ethers.keccak256(ethers.toUtf8Bytes("VAULT_OPERATOR_ROLE"));
  const WRITER_ROLE = ethers.keccak256(ethers.toUtf8Bytes("WRITER_ROLE"));
  const CORE_ROLE = ethers.keccak256(ethers.toUtf8Bytes("CORE_ROLE"));
  const SETTLEMENT_ROLE = ethers.keccak256(ethers.toUtf8Bytes("SETTLEMENT_ROLE"));
  const FEED_PROTOCOL_ROLE = ethers.keccak256(ethers.toUtf8Bytes("FEED_PROTOCOL_ROLE"));
  const PROTOCOL_ROLE = ethers.keccak256(ethers.toUtf8Bytes("PROTOCOL_ROLE"));

  await (await orderBook.grantRole(WRITER_ROLE, buyerRFQModuleAddress)).wait();
  await (await orderBook.grantRole(WRITER_ROLE, sellerOrderModuleAddress)).wait();
  await (await orderBook.grantRole(WRITER_ROLE, quoteModuleAddress)).wait();
  await (await orderBook.grantRole(WRITER_ROLE, feedModuleAddress)).wait();
  await (await orderBook.grantRole(WRITER_ROLE, optionsCoreAddress)).wait();

  await (await buyerRFQModule.grantRole(CORE_ROLE, optionsCoreAddress)).wait();
  await (await sellerOrderModule.grantRole(CORE_ROLE, optionsCoreAddress)).wait();
  await (await quoteModule.grantRole(CORE_ROLE, optionsCoreAddress)).wait();
  await (await feedModule.grantRole(CORE_ROLE, optionsCoreAddress)).wait();

  await (await vaultManager.grantRole(VAULT_OPERATOR_ROLE, buyerRFQModuleAddress)).wait();
  await (await vaultManager.grantRole(VAULT_OPERATOR_ROLE, sellerOrderModuleAddress)).wait();
  await (await vaultManager.grantRole(VAULT_OPERATOR_ROLE, quoteModuleAddress)).wait();
  await (await vaultManager.grantRole(VAULT_OPERATOR_ROLE, optionsSettlementAddress)).wait();
  await (await optionsCore.grantRole(SETTLEMENT_ROLE, optionsSettlementAddress)).wait();
  await (await optionsSettlement.setSettlementConfirmation(settlementConfirmationAddress)).wait();
  await (await optionsSettlement.setSeatManager(seatManagerAddress)).wait();
  await (await seatManager.grantOptionsCoreRole(quoteModuleAddress)).wait();
  await (await seatManager.grantOptionsCoreRole(optionsSettlementAddress)).wait();
  await (await optionsCore.grantRole(FEED_PROTOCOL_ROLE, feedProtocolAddress)).wait();
  await (await optionsCore.grantRole(FEED_PROTOCOL_ROLE, volumeBasedFeedAddress)).wait();
  await (await feedProtocol.grantRole(PROTOCOL_ROLE, optionsCoreAddress)).wait();
  await (await volumeBasedFeed.grantRole(PROTOCOL_ROLE, optionsCoreAddress)).wait();

  const deployed: DeployedContracts = {
    USDT: usdtAddress,
    NST: nstAddress,
    Config: configAddress,
    VaultManager: vaultManagerAddress,
    OrderBook: orderBookAddress,
    BuyerRFQModule: buyerRFQModuleAddress,
    SellerOrderModule: sellerOrderModuleAddress,
    QuoteModule: quoteModuleAddress,
    FeedModule: feedModuleAddress,
    OptionsCore: optionsCoreAddress,
    OptionsSettlement: optionsSettlementAddress,
    SettlementConfirmation: settlementConfirmationAddress,
    MarginRiskReader: marginRiskReaderAddress,
    FeedProtocol: feedProtocolAddress,
    VolumeBasedFeed: volumeBasedFeedAddress,
    SeatManager: seatManagerAddress,
    PointsManager: pointsManagerAddress,
  };

  const out = path.join(process.cwd(), `deployed-addresses.${network.name}.uups.json`);
  fs.writeFileSync(out, JSON.stringify(deployed, null, 2));

  console.log("UUPS deployment completed.");
  console.log(JSON.stringify(deployed, null, 2));
  console.log(`Addresses written to ${out}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
