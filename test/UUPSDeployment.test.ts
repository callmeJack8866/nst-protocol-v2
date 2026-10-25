import { expect } from "chai";
import { getQuoteModuleFactory } from './quoteModuleFactory';
import { ethers, upgrades } from "hardhat";

describe("UUPS deployment", function () {
  it("deploys core modules behind ERC1967 UUPS proxies", async function () {
    const [admin, other] = await ethers.getSigners();

    const MockERC20 = await ethers.getContractFactory("MockERC20");
    const usdt = await MockERC20.deploy("USDT", "USDT", 18);
    await usdt.waitForDeployment();

    const Config = await ethers.getContractFactory("Config");
    const config = await upgrades.deployProxy(Config, [admin.address], { kind: "uups" });
    await config.waitForDeployment();

    const VaultManager = await ethers.getContractFactory("VaultManager");
    const vaultManager = await upgrades.deployProxy(
      VaultManager,
      [await config.getAddress(), admin.address],
      { kind: "uups" }
    );
    await vaultManager.waitForDeployment();

    const OrderBook = await ethers.getContractFactory("OrderBook");
    const orderBook = await upgrades.deployProxy(OrderBook, [admin.address], { kind: "uups" });
    await orderBook.waitForDeployment();

    const BuyerRFQModule = await ethers.getContractFactory("BuyerRFQModule");
    const buyerRFQModule = await upgrades.deployProxy(
      BuyerRFQModule,
      [await config.getAddress(), await orderBook.getAddress(), await vaultManager.getAddress(), await usdt.getAddress(), admin.address],
      { kind: "uups" }
    );
    await buyerRFQModule.waitForDeployment();

    const SellerOrderModule = await ethers.getContractFactory("SellerOrderModule");
    const sellerOrderModule = await upgrades.deployProxy(
      SellerOrderModule,
      [await config.getAddress(), await orderBook.getAddress(), await vaultManager.getAddress(), await usdt.getAddress(), admin.address],
      { kind: "uups" }
    );
    await sellerOrderModule.waitForDeployment();

    const QuoteModule = await getQuoteModuleFactory();
    const quoteModule = await upgrades.deployProxy(
      QuoteModule,
      [await config.getAddress(), await orderBook.getAddress(), await vaultManager.getAddress(), ethers.ZeroAddress, await usdt.getAddress(), admin.address],
      { kind: "uups" }
    );
    await quoteModule.waitForDeployment();

    const FeedModule = await ethers.getContractFactory("FeedModule");
    const feedModule = await upgrades.deployProxy(
      FeedModule,
      [await orderBook.getAddress(), admin.address],
      { kind: "uups" }
    );
    await feedModule.waitForDeployment();

    const OptionsCore = await ethers.getContractFactory("OptionsCore");
    const optionsCore = await upgrades.deployProxy(
      OptionsCore,
      [
        await orderBook.getAddress(),
        await buyerRFQModule.getAddress(),
        await sellerOrderModule.getAddress(),
        await quoteModule.getAddress(),
        await feedModule.getAddress(),
        admin.address,
      ],
      { kind: "uups" }
    );
    await optionsCore.waitForDeployment();

    const FeedProtocol = await ethers.getContractFactory("FeedProtocol");
    const feedProtocol = await upgrades.deployProxy(
      FeedProtocol,
      [await config.getAddress(), await usdt.getAddress(), admin.address],
      { kind: "uups" }
    );
    await feedProtocol.waitForDeployment();

    const configProxy = await config.getAddress();
    const configImplementation = await upgrades.erc1967.getImplementationAddress(configProxy);
    expect(configImplementation).to.not.equal(configProxy);
    expect(await upgrades.erc1967.getImplementationAddress(await orderBook.getAddress())).to.not.equal(await orderBook.getAddress());
    expect(await upgrades.erc1967.getImplementationAddress(await buyerRFQModule.getAddress())).to.not.equal(await buyerRFQModule.getAddress());
    expect(await upgrades.erc1967.getImplementationAddress(await sellerOrderModule.getAddress())).to.not.equal(await sellerOrderModule.getAddress());
    expect(await upgrades.erc1967.getImplementationAddress(await quoteModule.getAddress())).to.not.equal(await quoteModule.getAddress());
    expect(await upgrades.erc1967.getImplementationAddress(await feedModule.getAddress())).to.not.equal(await feedModule.getAddress());

    expect(await config.hasRole(await config.DEFAULT_ADMIN_ROLE(), admin.address)).to.equal(true);
    expect(await orderBook.nextOrderId()).to.equal(1);
    expect(await optionsCore.nextOrderId()).to.equal(1);
    expect(await optionsCore.nextQuoteId()).to.equal(1);
    expect(await feedProtocol.nextRequestId()).to.equal(1);

    await expect(
      config.connect(other).upgradeTo(configImplementation)
    ).to.be.reverted;
  });
});
