import { expect } from "chai";
import { getQuoteModuleFactory } from './quoteModuleFactory';
import { ethers, upgrades } from "hardhat";
import { time } from "@nomicfoundation/hardhat-toolbox/network-helpers";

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

    const QuoteModule = await getQuoteModuleFactory();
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

  async function createBuyerRFQ(
    optionsCore: any,
    buyer: any,
    usdt: any,
    args: {
      underlyingName?: string;
      underlyingCode?: string;
      market?: string;
      country?: string;
      refPrice?: string;
      direction?: number;
      notional?: bigint;
      expiry?: number;
      maxPremiumRate?: number;
      buyerMarginRate?: number;
      buyerMaintenanceMarginRate?: number;
      buyerLiquidationMarginRate?: number;
      minMarginRate?: number;
      contractStructure?: number;
    } = {}
  ) {
    const expiry = args.expiry ?? Math.floor(Date.now() / 1000) + 86400 * 30;
    return optionsCore.connect(buyer).createBuyerRFQ(
      args.underlyingName ?? "Bitcoin",
      args.underlyingCode ?? "BTC",
      args.market ?? "Crypto",
      args.country ?? "Global",
      args.refPrice ?? "65000",
      args.direction ?? 0,
      args.notional ?? ethers.parseEther("10000"),
      expiry,
      args.maxPremiumRate ?? 500,
      args.buyerMarginRate ?? 0,
      args.buyerMaintenanceMarginRate ?? 0,
      args.buyerLiquidationMarginRate ?? 0,
      0,
      0,
      0,
      0,
      args.minMarginRate ?? 1000,
      0,
      7200,
      0,
      0,
      0,
      await usdt.getAddress(),
      args.contractStructure ?? 0,
      0,
      ethers.ZeroAddress,
      86400,
      7200,
      false,
      1,
      0,
      3,
      10,
      0
    );
  }

  it("creates a buyer RFQ, accepts a seller quote, and stores state in OrderBook", async function () {
    const { buyer, seller, usdt, vaultManager, orderBook, optionsCore } = await deployFixture();
    const expiry = (await time.latest()) + 86400 * 30;
    const notional = ethers.parseEther("10000");

    await expect(createBuyerRFQ(optionsCore, buyer, usdt, { notional, expiry })).to.emit(optionsCore, "OrderCreated");

    await expect(optionsCore.connect(seller).submitQuote(1, 400, 1500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10)).to.emit(optionsCore, "QuoteSubmitted");
    await expect(optionsCore.connect(buyer).acceptQuote(1)).to.emit(optionsCore, "InitialFeedRequired");

    const order = await orderBook.getOrder(1);
    expect(order.status).to.equal(3);
    expect(order.buyer).to.equal(buyer.address);
    expect(order.seller).to.equal(seller.address);
    expect(order.premiumAmount).to.equal(ethers.parseEther("400"));
    expect(order.premiumEscrowAmount).to.equal(ethers.parseEther("400"));
    expect(order.currentMargin).to.equal(ethers.parseEther("1500"));
    expect(order.buyerCurrentMargin).to.equal(0);

    expect(await vaultManager.userMarginBalance(seller.address, await usdt.getAddress())).to.equal(ethers.parseEther("1500"));
    expect(await vaultManager.userMarginBalance(buyer.address, await usdt.getAddress())).to.equal(ethers.parseEther("400"));
  });

  it("stores and returns the buyer RFQ asset category independently from market metadata", async function () {
    const { buyer, usdt, orderBook, optionsCore } = await deployFixture();
    const expiry = (await time.latest()) + 86400 * 30;
    const params = {
      underlyingName: "Codex Low 0805",
      underlyingCode: "CL0805",
      market: "TEST MARKET",
      country: "Global",
      refPrice: "1.23",
      settlementToken: await usdt.getAddress(),
      contractStructure: 0,
      direction: 0,
      notionalUSDT: ethers.parseEther("10000"),
      expiryTimestamp: expiry,
      maxPremiumRate: 500,
      buyerMarginRate: 0,
      buyerMaintenanceMarginRate: 0,
      buyerLiquidationMarginRate: 0,
      buyerAdditionalMarginRate: 0,
      buyerMarginCallDeadline: 0,
      buyerWithdrawableMarginRate: 0,
      buyerMaxOvernightRateBp: 0,
      minMarginRate: 1000,
      sellerAdditionalMarginRate: 0,
      sellerMarginCallDeadline: 7200,
      sellerMaintenanceMarginRate: 0,
      sellerLiquidationMarginRate: 0,
      sellerWithdrawableMarginRate: 0,
      acceptedSellerType: 0,
      designatedSeller: ethers.ZeroAddress,
      arbitrationWindow: 86400,
      marginCallDeadline: 7200,
      dividendAdjustment: false,
      exerciseDelay: 1,
      liquidationRule: 0,
      consecutiveDays: 3,
      dailyLimitPercent: 10,
      feedRule: 0,
    };

    await expect(optionsCore.connect(buyer).createBuyerRFQWithAssetCategory(params, "测试资产"))
      .to.emit(orderBook, "OrderAssetCategorySet")
      .withArgs(1, "测试资产");

    const [order, assetCategory] = await optionsCore.getOrderWithAssetCategory(1);
    expect(order.market).to.equal("TEST MARKET");
    expect(order.country).to.equal("Global");
    expect(assetCategory).to.equal("测试资产");

    await orderBook.setOrderAssetCategory(1, "修正后的测试资产");
    expect(await optionsCore.getOrderAssetCategory(1)).to.equal("修正后的测试资产");
  });

  it("rejects invalid buyer margin rules by contract structure", async function () {
    const { buyer, usdt, optionsCore } = await deployFixture();
    const expiry = (await time.latest()) + 86400 * 30;
    const notional = ethers.parseEther("10000");

    await expect(createBuyerRFQ(optionsCore, buyer, usdt, {
      notional,
      expiry,
      buyerMarginRate: 100,
      contractStructure: 0,
    })).to.be.reverted;

    await expect(createBuyerRFQ(optionsCore, buyer, usdt, {
      notional,
      expiry,
      buyerMarginRate: 499,
      buyerMaintenanceMarginRate: 300,
      buyerLiquidationMarginRate: 100,
      contractStructure: 1,
    })).to.be.reverted;

    await expect(createBuyerRFQ(optionsCore, buyer, usdt, {
      notional,
      expiry,
      buyerMarginRate: 500,
      buyerMaintenanceMarginRate: 500,
      buyerLiquidationMarginRate: 100,
      contractStructure: 2,
    })).to.be.reverted;
  });

  it("stores overnight rate and win-win profit share on quote acceptance", async function () {
    const { buyer, seller, usdt, orderBook, optionsCore } = await deployFixture();
    const expiry = (await time.latest()) + 86400 * 30;
    const notional = ethers.parseEther("10000");

    await createBuyerRFQ(optionsCore, buyer, usdt, {
      underlyingName: "Apple",
      underlyingCode: "AAPL",
      market: "Nasdaq",
      country: "US",
      refPrice: "200",
      notional,
      expiry,
      buyerMarginRate: 500,
      buyerMaintenanceMarginRate: 300,
      buyerLiquidationMarginRate: 100,
      contractStructure: 2,
    });
    await optionsCore.connect(seller).submitQuote(1, 450, 1500, 3, 2000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10);
    const quote = (await orderBook.getQuotes(1))[0];
    expect(quote.overnightRateBp).to.equal(3);
    expect(quote.profitShareRate).to.equal(2000);

    await optionsCore.connect(buyer).acceptQuote(1);
    const order = await orderBook.getOrder(1);
    expect(order.contractStructure).to.equal(2);
    expect(order.overnightRateBp).to.equal(3);
    expect(order.profitShareRate).to.equal(2000);
    expect(order.buyerCurrentMargin).to.equal(ethers.parseEther("500"));
  });
});

