import { expect } from "chai";
import { ethers, upgrades } from "hardhat";

describe("OrderBook module architecture", function () {
  async function deployFixture() {
    const [admin, buyer, seller] = await ethers.getSigners();

    const MockERC20 = await ethers.getContractFactory("MockERC20");
    const usdt = await MockERC20.deploy("USDT", "USDT", 18);
    await usdt.waitForDeployment();

    const Config = await ethers.getContractFactory("Config");
    const config = await upgrades.deployProxy(Config, [admin.address], { kind: "uups" });
    await config.waitForDeployment();

    const VaultManager = await ethers.getContractFactory("VaultManager");
    const vaultManager = await upgrades.deployProxy(VaultManager, [await config.getAddress(), admin.address], { kind: "uups" });
    await vaultManager.waitForDeployment();

    const OrderBook = await ethers.getContractFactory("OrderBook");
    const orderBook = await upgrades.deployProxy(OrderBook, [admin.address], { kind: "uups" });
    await orderBook.waitForDeployment();

    const BuyerRFQModule = await ethers.getContractFactory("BuyerRFQModule");
    const buyerRFQModule = await upgrades.deployProxy(BuyerRFQModule, [
      await config.getAddress(),
      await orderBook.getAddress(),
      await vaultManager.getAddress(),
      await usdt.getAddress(),
      admin.address,
    ], { kind: "uups" });
    await buyerRFQModule.waitForDeployment();

    const SellerOrderModule = await ethers.getContractFactory("SellerOrderModule");
    const sellerOrderModule = await upgrades.deployProxy(SellerOrderModule, [
      await config.getAddress(),
      await orderBook.getAddress(),
      await vaultManager.getAddress(),
      await usdt.getAddress(),
      admin.address,
    ], { kind: "uups" });
    await sellerOrderModule.waitForDeployment();

    const QuoteModule = await ethers.getContractFactory("QuoteModule");
    const quoteModule = await upgrades.deployProxy(QuoteModule, [
      await config.getAddress(),
      await orderBook.getAddress(),
      await vaultManager.getAddress(),
      ethers.ZeroAddress,
      await usdt.getAddress(),
      admin.address,
    ], { kind: "uups" });
    await quoteModule.waitForDeployment();

    const FeedModule = await ethers.getContractFactory("FeedModule");
    const feedModule = await upgrades.deployProxy(FeedModule, [await orderBook.getAddress(), admin.address], { kind: "uups" });
    await feedModule.waitForDeployment();

    const OptionsCore = await ethers.getContractFactory("OptionsCore");
    const optionsCore = await upgrades.deployProxy(OptionsCore, [
      await orderBook.getAddress(),
      await buyerRFQModule.getAddress(),
      await sellerOrderModule.getAddress(),
      await quoteModule.getAddress(),
      await feedModule.getAddress(),
      admin.address,
    ], { kind: "uups" });
    await optionsCore.waitForDeployment();

    const WRITER_ROLE = ethers.keccak256(ethers.toUtf8Bytes("WRITER_ROLE"));
    const CORE_ROLE = ethers.keccak256(ethers.toUtf8Bytes("CORE_ROLE"));
    const VAULT_OPERATOR_ROLE = ethers.keccak256(ethers.toUtf8Bytes("VAULT_OPERATOR_ROLE"));

    await orderBook.grantRole(WRITER_ROLE, await buyerRFQModule.getAddress());
    await orderBook.grantRole(WRITER_ROLE, await sellerOrderModule.getAddress());
    await orderBook.grantRole(WRITER_ROLE, await quoteModule.getAddress());
    await orderBook.grantRole(WRITER_ROLE, await feedModule.getAddress());
    await orderBook.grantRole(WRITER_ROLE, await optionsCore.getAddress());
    await buyerRFQModule.grantRole(CORE_ROLE, await optionsCore.getAddress());
    await sellerOrderModule.grantRole(CORE_ROLE, await optionsCore.getAddress());
    await quoteModule.grantRole(CORE_ROLE, await optionsCore.getAddress());
    await feedModule.grantRole(CORE_ROLE, await optionsCore.getAddress());
    await vaultManager.grantRole(VAULT_OPERATOR_ROLE, await buyerRFQModule.getAddress());
    await vaultManager.grantRole(VAULT_OPERATOR_ROLE, await sellerOrderModule.getAddress());
    await vaultManager.grantRole(VAULT_OPERATOR_ROLE, await quoteModule.getAddress());

    const mintAmount = ethers.parseEther("100000");
    await usdt.mint(buyer.address, mintAmount);
    await usdt.mint(seller.address, mintAmount);
    await usdt.connect(buyer).approve(await vaultManager.getAddress(), mintAmount);
    await usdt.connect(seller).approve(await vaultManager.getAddress(), mintAmount);

    return { buyer, seller, usdt, vaultManager, orderBook, optionsCore };
  }

  it("creates a buyer RFQ, accepts a seller quote, and stores state in OrderBook", async function () {
    const { buyer, seller, usdt, vaultManager, orderBook, optionsCore } = await deployFixture();
    const expiry = Math.floor(Date.now() / 1000) + 86400 * 30;
    const notional = ethers.parseEther("10000");

    await expect(optionsCore.connect(buyer).createBuyerRFQ(
      "Bitcoin",
      "BTC",
      "Crypto",
      "Global",
      "65000",
      0,
      notional,
      expiry,
      500,
      100,
      1000,
      0,
      ethers.ZeroAddress,
      86400,
      7200,
      false,
      0,
      3,
      10,
      0
    )).to.emit(optionsCore, "OrderCreated");

    await expect(optionsCore.connect(seller).submitQuote(1, 400, 1500, 0, 3, 10)).to.emit(optionsCore, "QuoteSubmitted");
    await expect(optionsCore.connect(buyer).acceptQuote(1)).to.emit(optionsCore, "OrderMatched");

    const order = await orderBook.getOrder(1);
    expect(order.status).to.equal(2);
    expect(order.buyer).to.equal(buyer.address);
    expect(order.seller).to.equal(seller.address);
    expect(order.premiumAmount).to.equal(ethers.parseEther("400"));
    expect(order.currentMargin).to.equal(ethers.parseEther("1500"));
    expect(order.buyerCurrentMargin).to.equal(ethers.parseEther("100"));

    expect(await vaultManager.userMarginBalance(seller.address, await usdt.getAddress())).to.equal(ethers.parseEther("1900"));
  });
});
