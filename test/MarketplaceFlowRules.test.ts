import { expect } from "chai";
import { getQuoteModuleFactory } from './quoteModuleFactory';
import { ethers, upgrades } from "hardhat";
import { anyValue } from "@nomicfoundation/hardhat-chai-matchers/withArgs";
import { time } from "@nomicfoundation/hardhat-toolbox/network-helpers";

describe("NST marketplace flow rules", function () {
  async function deployFixture(enableWindows = true) {
    const [admin, buyer, seller, seller2, seller3, seller4, seller5, seller6] = await ethers.getSigners();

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
    if (enableWindows) await quoteModule.initializeInitialWindows();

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

    const OptionsSettlement = await ethers.getContractFactory("OptionsSettlementExerciseV2");
    const settlement = await upgrades.deployProxy(OptionsSettlement, [
      await optionsCore.getAddress(),
      await config.getAddress(),
      await vaultManager.getAddress(),
      await usdt.getAddress(),
      admin.address,
    ], { kind: "uups" });
    await settlement.waitForDeployment();

    const MarginCallManager = await ethers.getContractFactory("MarginCallManager");
    const marginCallManager = await MarginCallManager.deploy(await optionsCore.getAddress(), await config.getAddress(), admin.address);
    await marginCallManager.waitForDeployment();

    const WRITER_ROLE = ethers.keccak256(ethers.toUtf8Bytes("WRITER_ROLE"));
    const CORE_ROLE = ethers.keccak256(ethers.toUtf8Bytes("CORE_ROLE"));
    const VAULT_OPERATOR_ROLE = ethers.keccak256(ethers.toUtf8Bytes("VAULT_OPERATOR_ROLE"));
    const FEED_PROTOCOL_ROLE = ethers.keccak256(ethers.toUtf8Bytes("FEED_PROTOCOL_ROLE"));
    const SETTLEMENT_ROLE = ethers.keccak256(ethers.toUtf8Bytes("SETTLEMENT_ROLE"));

    for (const module of [buyerRFQModule, sellerOrderModule, quoteModule, feedModule, optionsCore]) {
      await orderBook.grantRole(WRITER_ROLE, await module.getAddress());
    }
    for (const module of [buyerRFQModule, sellerOrderModule, quoteModule, feedModule]) {
      await module.grantRole(CORE_ROLE, await optionsCore.getAddress());
    }
    for (const module of [buyerRFQModule, sellerOrderModule, quoteModule, settlement]) {
      await vaultManager.grantRole(VAULT_OPERATOR_ROLE, await module.getAddress());
    }
    await optionsCore.grantRole(FEED_PROTOCOL_ROLE, admin.address);
    await optionsCore.grantRole(SETTLEMENT_ROLE, await settlement.getAddress());
    await optionsCore.grantRole(SETTLEMENT_ROLE, await marginCallManager.getAddress());

    const mintAmount = ethers.parseEther("1000000");
    for (const actor of [buyer, seller, seller2, seller3, seller4, seller5, seller6]) {
      await usdt.mint(actor.address, mintAmount);
      await usdt.connect(actor).approve(await vaultManager.getAddress(), mintAmount);
    }

    return { admin, buyer, seller, seller2, seller3, seller4, seller5, seller6, usdt, config, vaultManager, orderBook, optionsCore, quoteModule, settlement, marginCallManager };
  }

  async function createBuyerRFQ(
    fixture: Awaited<ReturnType<typeof deployFixture>>,
    overrides: Partial<{
      underlyingName: string;
      underlyingCode: string;
      contractStructure: number;
      maxPremiumRate: number;
      buyerMarginRate: number;
      buyerMaintenanceMarginRate: number;
      buyerLiquidationMarginRate: number;
      buyerAdditionalMarginRate: number;
      buyerMarginCallDeadline: number;
      buyerWithdrawableMarginRate: number;
      buyerMaxOvernightRateBp: number;
      minMarginRate: number;
      sellerAdditionalMarginRate: number;
      sellerMarginCallDeadline: number;
      sellerMaintenanceMarginRate: number;
      sellerLiquidationMarginRate: number;
      sellerWithdrawableMarginRate: number;
      exerciseDelay: number;
      expirySeconds: number;
    }> = {}
  ) {
    const params = {
      underlyingName: "Bitcoin",
      underlyingCode: "BTC",
      contractStructure: 0,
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
      exerciseDelay: 1,
      expirySeconds: 30 * 86400,
      ...overrides,
    };
    const expiry = (await time.latest()) + params.expirySeconds;
    await fixture.optionsCore.connect(fixture.buyer).createBuyerRFQ(
      params.underlyingName,
      params.underlyingCode,
      "Crypto",
      "Global",
      "65000",
      0,
      ethers.parseEther("10000"),
      expiry,
      params.maxPremiumRate,
      params.buyerMarginRate,
      params.buyerMaintenanceMarginRate,
      params.buyerLiquidationMarginRate,
      params.buyerAdditionalMarginRate,
      params.buyerMarginCallDeadline,
      params.buyerWithdrawableMarginRate,
      params.buyerMaxOvernightRateBp,
      params.minMarginRate,
      params.sellerAdditionalMarginRate,
      params.sellerMarginCallDeadline,
      params.sellerMaintenanceMarginRate,
      params.sellerLiquidationMarginRate,
      params.sellerWithdrawableMarginRate,
      await fixture.usdt.getAddress(),
      params.contractStructure,
      0,
      ethers.ZeroAddress,
      86400,
      7200,
      false,
      params.exerciseDelay,
      0,
      3,
      10,
      0
    );
    return Number(await fixture.optionsCore.nextOrderId()) - 1;
  }

  async function createSellerOrder(fixture: Awaited<ReturnType<typeof deployFixture>>) {
    const expiry = (await time.latest()) + 30 * 86400;
    await fixture.optionsCore.connect(fixture.seller).createSellerOrder(
      "Ethereum",
      "ETH",
      "Crypto",
      "Global",
      "3500",
      0,
      ethers.parseEther("50000"),
      expiry,
      350,
      ethers.parseEther("7500"),
      250,
      2000,
      1200,
      1500,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      await fixture.usdt.getAddress(),
      0,
      0,
      3,
      10,
      86400,
      7200,
      false,
      1,
      0
    );
    return Number(await fixture.optionsCore.nextOrderId()) - 1;
  }

  async function createLiveOrder(
    fixture: Awaited<ReturnType<typeof deployFixture>>,
    rfqOverrides: Parameters<typeof createBuyerRFQ>[1] = {},
    quoteOverrides: Partial<{
      premiumRate: number;
      marginRate: number;
      overnightRateBp: number;
      profitShareRate: number;
      buyerMarginRate: number;
      buyerMaintenanceMarginRate: number;
      buyerLiquidationMarginRate: number;
      buyerAdditionalMarginRate: number;
      buyerMarginCallDeadline: number;
      buyerWithdrawableMarginRate: number;
      sellerAdditionalMarginRate: number;
      sellerMarginCallDeadline: number;
      sellerMaintenanceMarginRate: number;
      sellerLiquidationMarginRate: number;
      sellerWithdrawableMarginRate: number;
      liquidationRule: number;
      consecutiveDays: number;
      dailyLimitPercent: number;
    }> = {}
  ) {
    const orderId = await createBuyerRFQ(fixture, rfqOverrides);
    const quote = {
      premiumRate: 400,
      marginRate: 1500,
      overnightRateBp: 0,
      profitShareRate: 0,
      buyerMarginRate: 0,
      buyerMaintenanceMarginRate: 0,
      buyerLiquidationMarginRate: 0,
      buyerAdditionalMarginRate: 0,
      buyerMarginCallDeadline: 0,
      buyerWithdrawableMarginRate: 0,
      sellerAdditionalMarginRate: 0,
      sellerMarginCallDeadline: 0,
      sellerMaintenanceMarginRate: 0,
      sellerLiquidationMarginRate: 0,
      sellerWithdrawableMarginRate: 0,
      liquidationRule: 0,
      consecutiveDays: 3,
      dailyLimitPercent: 10,
      ...quoteOverrides,
    };
    await fixture.optionsCore.connect(fixture.seller).submitQuote(
      orderId,
      quote.premiumRate,
      quote.marginRate,
      quote.overnightRateBp,
      quote.profitShareRate,
      quote.buyerMarginRate,
      quote.buyerMaintenanceMarginRate,
      quote.buyerLiquidationMarginRate,
      quote.buyerAdditionalMarginRate,
      quote.buyerMarginCallDeadline,
      quote.buyerWithdrawableMarginRate,
      quote.sellerAdditionalMarginRate,
      quote.sellerMarginCallDeadline,
      quote.sellerMaintenanceMarginRate,
      quote.sellerLiquidationMarginRate,
      quote.sellerWithdrawableMarginRate,
      quote.liquidationRule,
      quote.consecutiveDays,
      quote.dailyLimitPercent
    );
    await fixture.optionsCore.connect(fixture.buyer).acceptQuote(1);
    await fixture.optionsCore.connect(fixture.admin).processFeedCallback(orderId, 0, ethers.parseEther("65000"));
    await fixture.optionsCore.connect(fixture.seller).confirmTradeAfterInitialFeed(orderId);
    return orderId;
  }

  it("enforces two independent ten-minute windows and refunds only once", async function () {
    const fixture = await deployFixture();
    const orderId = await createBuyerRFQ(fixture);
    await fixture.optionsCore.connect(fixture.seller).submitQuote(orderId, 400, 1500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10);
    await fixture.optionsCore.connect(fixture.buyer).acceptQuote(1);
    await fixture.optionsCore.onFeedRequested(orderId, 0);
    const [feedDeadline] = await fixture.optionsCore.getInitialWindowDeadlines(orderId);
    await time.setNextBlockTimestamp(Number(feedDeadline) - 1);
    await fixture.optionsCore.processFeedCallback(orderId, 0, ethers.parseEther('65000'));
    const [, confirmDeadline] = await fixture.optionsCore.getInitialWindowDeadlines(orderId);
    expect(confirmDeadline).to.equal(feedDeadline + 599n);
    await expect(fixture.optionsCore.cancelInitialWindowTimeout(orderId)).to.be.revertedWithCustomError(fixture.quoteModule, 'InitialWindowNotExpired');
    await time.setNextBlockTimestamp(Number(confirmDeadline));
    await expect(fixture.optionsCore.connect(fixture.seller).confirmTradeAfterInitialFeed(orderId)).to.be.revertedWithCustomError(fixture.quoteModule, 'InitialWindowExpired');
    await expect(fixture.optionsCore.connect(fixture.seller).rejectTradeAfterInitialFeed(orderId)).to.be.revertedWithCustomError(fixture.quoteModule, 'InitialWindowExpired');
    const order = await fixture.optionsCore.getOrder(orderId);
    const buyerBefore = await fixture.usdt.balanceOf(fixture.buyer.address);
    const sellerBefore = await fixture.usdt.balanceOf(fixture.seller.address);
    await fixture.optionsCore.cancelInitialWindowTimeout(orderId);
    const cancelled = await fixture.optionsCore.getOrder(orderId);
    expect(cancelled.status).to.equal(10);
    expect(cancelled.currentMargin).to.equal(0);
    expect(cancelled.premiumEscrowAmount).to.equal(0);
    expect(await fixture.usdt.balanceOf(fixture.buyer.address)).to.equal(buyerBefore + order.premiumEscrowAmount + order.buyerCurrentMargin + order.buyerPremiumReserve);
    expect(await fixture.usdt.balanceOf(fixture.seller.address)).to.equal(sellerBefore + order.currentMargin);
    await expect(fixture.optionsCore.cancelInitialWindowTimeout(orderId)).to.be.reverted;
    await expect(fixture.optionsCore.processFeedCallback(orderId, 0, 1)).to.be.reverted;
  });

  it("freezes rollout boundary without modifying any existing order or escrow", async function () {
    const f = await deployFixture(false);
    const id = await createBuyerRFQ(f);
    await f.optionsCore.connect(f.seller).submitQuote(id, 400, 1500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10);
    await f.optionsCore.connect(f.buyer).acceptQuote(1);
    const before = await f.optionsCore.getOrder(id);
    const balance = await f.usdt.balanceOf(await f.vaultManager.getAddress());
    await expect(f.quoteModule.connect(f.buyer).initializeInitialWindows()).to.be.reverted;
    await f.optionsCore.onFeedRequested(id, 0);
    expect(await f.optionsCore.getInitialWindowDeadlines(id)).to.deep.equal([0n, 0n]);
    const pending = await f.optionsCore.getOrder(id);
    await f.quoteModule.initializeInitialWindows();
    expect(await f.optionsCore.getOrder(id)).to.deep.equal(pending);
    expect(await f.usdt.balanceOf(await f.vaultManager.getAddress())).to.equal(balance);
    await expect(f.quoteModule.initializeInitialWindows()).to.be.reverted;
    await f.optionsCore.onFeedRequested(id, 0);
    expect(await f.optionsCore.getInitialWindowDeadlines(id)).to.deep.equal([0n, 0n]);
    await time.increase(601);
    await f.optionsCore.processFeedCallback(id, 0, ethers.parseEther('65000'));
    expect(await f.optionsCore.getInitialWindowDeadlines(id)).to.deep.equal([0n, 0n]);
    await time.increase(601);
    await f.optionsCore.connect(f.seller).confirmTradeAfterInitialFeed(id);
    expect((await f.optionsCore.getOrder(id)).status).to.equal(4);
  });

  it("rejects initial prices at deadline and cancels through the existing timeout entry", async function () {
    const fixture = await deployFixture();
    const id = await createBuyerRFQ(fixture);
    await fixture.optionsCore.connect(fixture.seller).submitQuote(id, 400, 1500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10);
    await fixture.optionsCore.connect(fixture.buyer).acceptQuote(1);
    await fixture.optionsCore.onFeedRequested(id, 0);
    const [deadline] = await fixture.optionsCore.getInitialWindowDeadlines(id);
    await time.setNextBlockTimestamp(Number(deadline));
    await expect(fixture.optionsCore.processFeedCallback(id, 0, 100)).to.be.revertedWithCustomError(fixture.quoteModule, 'InitialWindowExpired');
    await fixture.settlement.cancelOrderDueToFeedTimeout(id);
    expect((await fixture.optionsCore.getOrder(id)).status).to.equal(10);
  });

  it("keeps a timely seller confirmation LIVE and unlocks alternate quotes on timeout", async function () {
    const fixture = await deployFixture();
    const id = await createBuyerRFQ(fixture);
    for (const seller of [fixture.seller, fixture.seller2]) {
      await fixture.optionsCore.connect(seller).submitQuote(id, 400, 1500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10);
    }
    await fixture.optionsCore.connect(fixture.buyer).acceptQuote(1);
    await fixture.optionsCore.onFeedRequested(id, 0);
    const [deadline] = await fixture.optionsCore.getInitialWindowDeadlines(id);
    const alternate = await fixture.orderBook.getQuote(2);
    const before = await fixture.usdt.balanceOf(fixture.seller2.address);
    await time.setNextBlockTimestamp(Number(deadline));
    await fixture.settlement.cancelOrderDueToFeedTimeout(id);
    expect(await fixture.usdt.balanceOf(fixture.seller2.address)).to.equal(before + alternate.marginAmount);
    expect((await fixture.orderBook.getQuote(1)).status).to.equal(2);
    expect((await fixture.orderBook.getQuote(2)).status).to.equal(2);
    await expect(fixture.settlement.cancelOrderDueToFeedTimeout(id)).to.be.reverted;

    const next = await createBuyerRFQ(fixture);
    await fixture.optionsCore.connect(fixture.seller).submitQuote(next, 400, 1500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10);
    await fixture.optionsCore.connect(fixture.buyer).acceptQuote(3);
    await fixture.optionsCore.onFeedRequested(next, 0);
    await fixture.optionsCore.processFeedCallback(next, 0, ethers.parseEther('65000'));
    const [, confirmationDeadline] = await fixture.optionsCore.getInitialWindowDeadlines(next);
    await time.setNextBlockTimestamp(Number(confirmationDeadline) - 1);
    await fixture.optionsCore.connect(fixture.seller).confirmTradeAfterInitialFeed(next);
    await time.increase(2);
    await expect(fixture.settlement.cancelOrderDueToFeedTimeout(next)).to.be.reverted;
    expect((await fixture.optionsCore.getOrder(next)).status).to.equal(4);
  });

  it("requires initial feed and seller confirmation before a buyer RFQ becomes LIVE", async function () {
    const fixture = await deployFixture();
    const orderId = await createBuyerRFQ(fixture);

    await fixture.optionsCore.connect(fixture.seller).submitQuote(
      orderId, 400, 1500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10
    );

    await expect(fixture.optionsCore.connect(fixture.buyer).acceptQuote(1))
      .to.emit(fixture.optionsCore, "InitialFeedRequired")
      .withArgs(orderId, fixture.buyer.address, fixture.seller.address, anyValue);

    let order = await fixture.orderBook.getOrder(orderId);
    expect(order.status).to.equal(3); // WAITING_INITIAL_FEED
    const acceptedAt = order.matchedAt;
    expect(acceptedAt).to.be.gt(0); // provisional timestamp for feed timeout

    await fixture.optionsCore.connect(fixture.admin).processFeedCallback(orderId, 0, ethers.parseEther("65000"));
    order = await fixture.orderBook.getOrder(orderId);
    expect(order.status).to.equal(2); // MATCHED, pending seller confirmation
    expect(order.lastFeedPrice).to.equal(ethers.parseEther("65000"));

    await expect(fixture.optionsCore.connect(fixture.buyer).confirmTradeAfterInitialFeed(orderId))
      .to.be.revertedWithCustomError(fixture.quoteModule, "NotSeller");

    await expect(fixture.optionsCore.connect(fixture.seller).confirmTradeAfterInitialFeed(orderId))
      .to.emit(fixture.optionsCore, "OrderMatched")
      .withArgs(orderId, fixture.buyer.address, fixture.seller.address, anyValue);

    order = await fixture.orderBook.getOrder(orderId);
    expect(order.status).to.equal(4); // LIVE
    expect(order.matchedAt).to.be.gte(acceptedAt); // official trade timestamp
  });

  it("restores the RFQ when the initial feed fails", async function () {
    const fixture = await deployFixture();
    const orderId = await createBuyerRFQ(fixture);

    await fixture.optionsCore.connect(fixture.seller).submitQuote(
      orderId, 400, 1500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10
    );
    await fixture.optionsCore.connect(fixture.buyer).acceptQuote(1);
    await fixture.optionsCore.connect(fixture.admin).onFeedFailed(orderId, 0, "initial feed timeout");

    const order = await fixture.orderBook.getOrder(orderId);
    expect(order.status).to.equal(0); // RFQ_CREATED, ready for a new quote
    expect(order.strikePrice).to.equal(0);
    expect(order.lastFeedPrice).to.equal(0);
    expect((await fixture.orderBook.getQuote(1)).status).to.equal(2);
    expect(order.buyerPremiumReserve).to.equal(ethers.parseEther("400"));
  });

  it("keeps alternative quotes locked until the selected trade is finally confirmed", async function () {
    const fixture = await deployFixture();
    const orderId = await createBuyerRFQ(fixture);

    await fixture.optionsCore.connect(fixture.seller).submitQuote(
      orderId, 400, 1500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10
    );
    await fixture.optionsCore.connect(fixture.seller2).submitQuote(
      orderId, 450, 1600, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10
    );

    const seller2BeforeAccept = await fixture.usdt.balanceOf(fixture.seller2.address);
    await fixture.optionsCore.connect(fixture.buyer).acceptQuote(1);
    expect((await fixture.orderBook.getQuote(2)).status).to.equal(0);
    expect(await fixture.usdt.balanceOf(fixture.seller2.address)).to.equal(seller2BeforeAccept);

    await fixture.optionsCore.connect(fixture.admin).processFeedCallback(orderId, 0, ethers.parseEther("65000"));
    await fixture.optionsCore.connect(fixture.seller).confirmTradeAfterInitialFeed(orderId);

    expect((await fixture.orderBook.getQuote(1)).status).to.equal(1);
    expect((await fixture.orderBook.getQuote(2)).status).to.equal(2);
    expect((await fixture.usdt.balanceOf(fixture.seller2.address)) - seller2BeforeAccept).to.equal(ethers.parseEther("1600"));
  });

  it("restores unselected quotes when the selected seller rejects the returned initial price", async function () {
    const fixture = await deployFixture();
    const orderId = await createBuyerRFQ(fixture, {
      contractStructure: 1,
      buyerMarginRate: 900,
      buyerMaintenanceMarginRate: 700,
      buyerLiquidationMarginRate: 500,
    });

    await fixture.optionsCore.connect(fixture.seller).submitQuote(
      orderId, 400, 1500, 0, 0, 900, 700, 500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10
    );
    await fixture.optionsCore.connect(fixture.seller2).submitQuote(
      orderId, 450, 1600, 0, 0, 900, 700, 500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10
    );
    await fixture.optionsCore.connect(fixture.buyer).acceptQuote(1);
    expect((await fixture.orderBook.getQuote(2)).status).to.equal(0); // temporarily locked, still Active
    await fixture.optionsCore.connect(fixture.admin).processFeedCallback(orderId, 0, ethers.parseEther("65000"));

    const buyerBefore = await fixture.usdt.balanceOf(fixture.buyer.address);
    const sellerBefore = await fixture.usdt.balanceOf(fixture.seller.address);

    await expect(fixture.optionsCore.connect(fixture.seller).rejectTradeAfterInitialFeed(orderId))
      .to.emit(fixture.optionsCore, "TradeRejectedAfterInitialFeed")
      .withArgs(
        orderId,
        fixture.buyer.address,
        fixture.seller.address,
        0,
        ethers.parseEther("1477.5"),
        anyValue
      );

    let order = await fixture.orderBook.getOrder(orderId);
    expect(order.status).to.equal(1); // QUOTING
    expect(order.premiumEscrowAmount).to.equal(0);
    expect(order.buyerPremiumReserve).to.equal(ethers.parseEther("400"));
    expect(order.buyerCurrentMargin).to.equal(ethers.parseEther("900"));
    expect(order.currentMargin).to.equal(0);
    expect((await fixture.orderBook.getQuote(1)).status).to.equal(2); // selected quote rejected
    expect((await fixture.orderBook.getQuote(2)).status).to.equal(0); // alternative restored
    expect((await fixture.usdt.balanceOf(fixture.buyer.address)) - buyerBefore).to.equal(0);
    expect((await fixture.usdt.balanceOf(fixture.seller.address)) - sellerBefore).to.equal(ethers.parseEther("1477.5"));

    await fixture.optionsCore.connect(fixture.buyer).acceptQuote(2);
    await fixture.optionsCore.connect(fixture.admin).processFeedCallback(orderId, 0, ethers.parseEther("65100"));
    await fixture.optionsCore.connect(fixture.seller2).confirmTradeAfterInitialFeed(orderId);
    order = await fixture.orderBook.getOrder(orderId);
    expect(order.status).to.equal(4); // LIVE
    expect((await fixture.orderBook.getQuote(2)).status).to.equal(1); // accepted and completed
  });

  it("keeps an accepted public seller order pending until feed return and seller confirmation", async function () {
    const fixture = await deployFixture();
    const orderId = await createSellerOrder(fixture);

    await expect(fixture.optionsCore.connect(fixture.buyer).acceptSellerOrder(orderId))
      .to.emit(fixture.optionsCore, "InitialFeedRequired")
      .withArgs(orderId, fixture.buyer.address, fixture.seller.address, anyValue);

    let order = await fixture.orderBook.getOrder(orderId);
    expect(order.status).to.equal(3); // WAITING_INITIAL_FEED
    expect(order.matchedAt).to.be.gt(0);

    await fixture.optionsCore.connect(fixture.admin).processFeedCallback(orderId, 0, ethers.parseEther("3500"));
    order = await fixture.orderBook.getOrder(orderId);
    expect(order.status).to.equal(2); // MATCHED, pending seller confirmation
    expect(order.lastFeedPrice).to.equal(ethers.parseEther("3500"));

    const buyerBefore = await fixture.usdt.balanceOf(fixture.buyer.address);
    const sellerBefore = await fixture.usdt.balanceOf(fixture.seller.address);
    await fixture.optionsCore.connect(fixture.seller).rejectTradeAfterInitialFeed(orderId);

    order = await fixture.orderBook.getOrder(orderId);
    expect(order.status).to.equal(10); // CANCELLED
    expect((await fixture.usdt.balanceOf(fixture.buyer.address)) - buyerBefore).to.equal(ethers.parseEther("1750"));
    expect((await fixture.usdt.balanceOf(fixture.seller.address)) - sellerBefore).to.equal(ethers.parseEther("7387.5"));
  });

  it("defaults RFQ validity to 60 minutes", async function () {
    const { config } = await deployFixture();
    expect(await config.rfqValidityPeriod()).to.equal(60 * 60);
  });

  it("stores buyer and seller negotiation terms on buyer RFQs", async function () {
    const fixture = await deployFixture();
    const orderId = await createBuyerRFQ(fixture, {
      contractStructure: 1,
      buyerMarginRate: 900,
      buyerMaintenanceMarginRate: 700,
      buyerLiquidationMarginRate: 500,
      buyerAdditionalMarginRate: 250,
      buyerMarginCallDeadline: 4 * 60 * 60,
      buyerWithdrawableMarginRate: 450,
      buyerMaxOvernightRateBp: 8,
      sellerAdditionalMarginRate: 300,
      sellerMarginCallDeadline: 5 * 60 * 60,
      sellerMaintenanceMarginRate: 2000,
      sellerLiquidationMarginRate: 1200,
      sellerWithdrawableMarginRate: 1500,
      exerciseDelay: 3,
    });

    const order = await fixture.orderBook.getOrder(orderId);
    expect(order.buyerAdditionalMarginRate).to.equal(250);
    expect(order.buyerMarginCallDeadline).to.equal(4 * 60 * 60);
    expect(order.buyerWithdrawableMarginRate).to.equal(450);
    expect(order.buyerMaxOvernightRateBp).to.equal(8);
    expect(order.sellerAdditionalMarginRate).to.equal(300);
    expect(order.sellerMarginCallDeadline).to.equal(5 * 60 * 60);
    expect(order.sellerMaintenanceMarginRate).to.equal(2000);
    expect(order.sellerLiquidationMarginRate).to.equal(1200);
    expect(order.sellerWithdrawableMarginRate).to.equal(1500);
    expect(order.exerciseDelay).to.equal(3);
    expect(order.marginCallDeadline).to.equal(0);
  });

  it("stores public seller order margin-call terms separately from runtime deadlines", async function () {
    const fixture = await deployFixture();
    const orderId = await createSellerOrder(fixture);

    const order = await fixture.orderBook.getOrder(orderId);
    expect(order.sellerMarginCallDeadline).to.equal(7200);
    expect(order.minMarginRate).to.equal(1500);
    expect(order.sellerAdditionalMarginRate).to.equal(250);
    expect(order.sellerMaintenanceMarginRate).to.equal(2000);
    expect(order.sellerLiquidationMarginRate).to.equal(1200);
    expect(order.sellerWithdrawableMarginRate).to.equal(1500);
    expect(order.marginCallDeadline).to.equal(0);
  });

  it("applies accepted quote seller terms to the matched order", async function () {
    const fixture = await deployFixture();
    const orderId = await createLiveOrder(
      fixture,
      {
        sellerMarginCallDeadline: 2 * 60 * 60,
        sellerMaintenanceMarginRate: 1400,
        sellerLiquidationMarginRate: 900,
        sellerWithdrawableMarginRate: 1200,
      },
      {
        marginRate: 1800,
        sellerAdditionalMarginRate: 300,
        sellerMarginCallDeadline: 6 * 60 * 60,
        sellerMaintenanceMarginRate: 2200,
        sellerLiquidationMarginRate: 1300,
        sellerWithdrawableMarginRate: 1600,
      }
    );

    const order = await fixture.orderBook.getOrder(orderId);
    expect(order.initialMargin).to.equal(ethers.parseEther("1800"));
    expect(order.minMarginRate).to.equal(1800);
    expect(order.sellerAdditionalMarginRate).to.equal(300);
    expect(order.sellerMarginCallDeadline).to.equal(6 * 60 * 60);
    expect(order.sellerMaintenanceMarginRate).to.equal(2200);
    expect(order.sellerLiquidationMarginRate).to.equal(1300);
    expect(order.sellerWithdrawableMarginRate).to.equal(1600);
  });

  it("rejects new quotes after the buyer RFQ listing window expires", async function () {
    const fixture = await deployFixture();
    const orderId = await createBuyerRFQ(fixture);

    await time.increase(60 * 60 + 1);

    await expect(
      fixture.optionsCore.connect(fixture.seller).submitQuote(orderId, 400, 1500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10)
    ).to.be.revertedWithCustomError(fixture.optionsCore, "OrderExpired");
  });

  it("rejects a buyer quoting their own RFQ", async function () {
    const fixture = await deployFixture();
    const orderId = await createBuyerRFQ(fixture);

    await expect(
      fixture.optionsCore.connect(fixture.buyer).submitQuote(orderId, 400, 1500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10)
    ).to.be.revertedWithCustomError(fixture.optionsCore, "CannotQuoteOwnOrder");
  });

  it("rejects new quotes after contract expiry even while the RFQ window is open", async function () {
    const fixture = await deployFixture();
    const orderId = await createBuyerRFQ(fixture, { expirySeconds: 30 * 60 });

    await time.increase(30 * 60 + 1);

    await expect(
      fixture.optionsCore.connect(fixture.seller).submitQuote(orderId, 400, 1500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10)
    ).to.be.revertedWithCustomError(fixture.optionsCore, "OrderExpired");
  });

  it("caps quote validity at contract expiry and rejects late acceptance", async function () {
    const fixture = await deployFixture();
    const orderId = await createBuyerRFQ(fixture, { expirySeconds: 30 * 60 });

    await fixture.optionsCore.connect(fixture.seller).submitQuote(orderId, 400, 1500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10);
    const quote = await fixture.orderBook.getQuote(1);
    const order = await fixture.orderBook.getOrder(orderId);
    expect(quote.expiresAt).to.equal(order.expiryTimestamp);

    await time.increase(30 * 60 + 1);

    await expect(
      fixture.optionsCore.connect(fixture.buyer).acceptQuote(1)
    ).to.be.revertedWithCustomError(fixture.optionsCore, "OrderExpired");
  });

  it("keeps accepted quotes tradable until RFQ expiry and rejects acceptance after expiry", async function () {
    const fixture = await deployFixture();
    const orderId = await createBuyerRFQ(fixture);

    await fixture.optionsCore.connect(fixture.seller).submitQuote(orderId, 400, 1500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10);
    const quote = await fixture.orderBook.getQuote(1);
    const order = await fixture.orderBook.getOrder(orderId);
    expect(quote.expiresAt).to.equal(order.createdAt + 60n * 60n);

    await time.increase(60 * 60 + 1);

    await expect(
      fixture.optionsCore.connect(fixture.buyer).acceptQuote(1)
    ).to.be.revertedWithCustomError(fixture.optionsCore, "OrderExpired");
  });

  it("rejects the sixth active seller quote for one buyer RFQ", async function () {
    const fixture = await deployFixture();
    const orderId = await createBuyerRFQ(fixture);

    for (const signer of [fixture.seller, fixture.seller2, fixture.seller3, fixture.seller4, fixture.seller5]) {
      await fixture.optionsCore.connect(signer).submitQuote(orderId, 400, 1500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10);
    }

    await expect(
      fixture.optionsCore.connect(fixture.seller6).submitQuote(orderId, 400, 1500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10)
    ).to.be.revertedWithCustomError(fixture.optionsCore, "MaxActiveQuotesReachedForThisOrder");
  });

  it("rejects a second active buyer RFQ with the same class", async function () {
    const fixture = await deployFixture();
    await createBuyerRFQ(fixture);

    await expect(createBuyerRFQ(fixture)).to.be.revertedWithCustomError(fixture.optionsCore, "ActiveBuyerRFQAlreadyExists");
  });

  it("allows a same-class buyer RFQ after the previous one expires", async function () {
    const fixture = await deployFixture();
    await createBuyerRFQ(fixture);

    await time.increase(60 * 60 + 1);

    await expect(createBuyerRFQ(fixture)).to.not.be.reverted;
  });

  it("rejects a second active public seller order with the same class", async function () {
    const fixture = await deployFixture();
    await createSellerOrder(fixture);

    await expect(createSellerOrder(fixture)).to.be.revertedWithCustomError(fixture.optionsCore, "ActiveSellerOrderAlreadyExists");
  });

  it("rejects a second active quote from the same seller for one buyer RFQ", async function () {
    const fixture = await deployFixture();
    const orderId = await createBuyerRFQ(fixture);

    await fixture.optionsCore.connect(fixture.seller).submitQuote(orderId, 400, 1500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10);

    await expect(
      fixture.optionsCore.connect(fixture.seller).submitQuote(orderId, 390, 1500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10)
    ).to.be.revertedWithCustomError(fixture.optionsCore, "SellerAlreadyQuotedThisRFQ");
  });

  it("rejects quotes above the buyer overnight-rate ceiling", async function () {
    const fixture = await deployFixture();
    const orderId = await createBuyerRFQ(fixture, { buyerMaxOvernightRateBp: 5 });

    await expect(
      fixture.optionsCore.connect(fixture.seller).submitQuote(orderId, 400, 1500, 6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10)
    ).to.be.revertedWithCustomError(fixture.quoteModule, "OvernightRateTooHigh");
  });

  it("keeps buyer execution rules immutable in seller quotes", async function () {
    const fixture = await deployFixture();
    const orderId = await createBuyerRFQ(fixture);

    await expect(
      fixture.optionsCore.connect(fixture.seller).submitQuote(
        orderId,
        400,
        1500,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        1,
        1,
        5
      )
    ).to.be.revertedWithCustomError(fixture.quoteModule, "BuyerExecutionRulesAreImmutable");

    await fixture.optionsCore.connect(fixture.seller).submitQuote(
      orderId,
      400,
      1500,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      3,
      10
    );

    const quote = await fixture.orderBook.getQuote(1);
    expect(quote.liquidationRule).to.equal(0);
    expect(quote.consecutiveDays).to.equal(3);
    expect(quote.dailyLimitPercent).to.equal(10);
  });

  it("lets the buyer reject a quote and refunds the seller margin", async function () {
    const fixture = await deployFixture();
    const orderId = await createBuyerRFQ(fixture);

    await fixture.optionsCore.connect(fixture.seller).submitQuote(orderId, 400, 1500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10);
    const before = await fixture.usdt.balanceOf(fixture.seller.address);

    await fixture.optionsCore.connect(fixture.buyer).rejectQuote(1);

    const quote = await fixture.orderBook.getQuote(1);
    expect(quote.status).to.equal(2);
    expect(await fixture.usdt.balanceOf(fixture.seller.address)).to.equal(before + ethers.parseEther("1500"));
    expect(await fixture.vaultManager.userMarginBalance(fixture.seller.address, await fixture.usdt.getAddress())).to.equal(0);

    const order = await fixture.orderBook.getOrder(orderId);
    expect(order.status).to.equal(0); // RFQ_CREATED, still visible in the buyer inquiry tab
  });

  it("keeps a losing quote margin locked until final confirmation and keeps its service fee", async function () {
    const fixture = await deployFixture();
    const orderId = await createBuyerRFQ(fixture);
    const losingSellerBefore = await fixture.usdt.balanceOf(fixture.seller2.address);

    await fixture.optionsCore.connect(fixture.seller).submitQuote(orderId, 400, 1500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10);
    await fixture.optionsCore.connect(fixture.seller2).submitQuote(orderId, 390, 1500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10);
    await fixture.optionsCore.connect(fixture.buyer).acceptQuote(1);

    expect(await fixture.usdt.balanceOf(fixture.seller2.address)).to.equal(losingSellerBefore - ethers.parseEther("1501"));
    expect(await fixture.vaultManager.userMarginBalance(fixture.seller2.address, await fixture.usdt.getAddress())).to.equal(ethers.parseEther("1500"));
    expect(await fixture.vaultManager.userMarginBalance(fixture.seller.address, await fixture.usdt.getAddress())).to.equal(ethers.parseEther("1500"));

    await fixture.optionsCore.connect(fixture.admin).processFeedCallback(orderId, 0, ethers.parseEther("65000"));
    await fixture.optionsCore.connect(fixture.seller).confirmTradeAfterInitialFeed(orderId);
    expect(await fixture.usdt.balanceOf(fixture.seller2.address)).to.equal(losingSellerBefore - ethers.parseEther("1"));
    expect(await fixture.vaultManager.userMarginBalance(fixture.seller2.address, await fixture.usdt.getAddress())).to.equal(0);
  });

  it("keeps the buyer RFQ active after all five quotes are rejected and frees quote capacity", async function () {
    const fixture = await deployFixture();
    const orderId = await createBuyerRFQ(fixture);
    const reserveBefore = (await fixture.orderBook.getOrder(orderId)).buyerPremiumReserve;

    for (const signer of [fixture.seller, fixture.seller2, fixture.seller3, fixture.seller4, fixture.seller5]) {
      await fixture.optionsCore.connect(signer).submitQuote(orderId, 400, 1500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10);
    }

    for (let quoteId = 1; quoteId <= 5; quoteId++) {
      await fixture.optionsCore.connect(fixture.buyer).rejectQuote(quoteId);
    }

    let order = await fixture.orderBook.getOrder(orderId);
    expect(order.status).to.equal(0); // RFQ_CREATED
    expect(order.buyerPremiumReserve).to.equal(reserveBefore);

    await fixture.optionsCore.connect(fixture.seller).submitQuote(
      orderId, 390, 1500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10
    );
    order = await fixture.orderBook.getOrder(orderId);
    expect(order.status).to.equal(1); // QUOTING
    expect((await fixture.orderBook.getQuote(6)).status).to.equal(0); // Active
  });

  it("rejects accepting expired public seller orders", async function () {
    const fixture = await deployFixture();
    const orderId = await createSellerOrder(fixture);

    await time.increase(60 * 60 + 1);

    await expect(
      fixture.optionsCore.connect(fixture.buyer).acceptSellerOrder(orderId)
    ).to.be.revertedWithCustomError(fixture.optionsCore, "OrderExpired");
  });

  it("rejects a seller accepting their own public order", async function () {
    const fixture = await deployFixture();
    const orderId = await createSellerOrder(fixture);

    await expect(
      fixture.optionsCore.connect(fixture.seller).acceptSellerOrder(orderId)
    ).to.be.revertedWithCustomError(fixture.optionsCore, "CannotAcceptOwnOrder");
  });

  it("uses seller negotiation terms for margin-call trigger, deadline, and restore target", async function () {
    const fixture = await deployFixture();
    const orderId = await createLiveOrder(
      fixture,
      {
        sellerMarginCallDeadline: 5 * 60 * 60,
        sellerMaintenanceMarginRate: 2000,
        sellerLiquidationMarginRate: 1200,
      },
      {
        marginRate: 1500,
        sellerMarginCallDeadline: 5 * 60 * 60,
        sellerMaintenanceMarginRate: 2000,
        sellerLiquidationMarginRate: 1200,
      }
    );

    await fixture.marginCallManager.connect(fixture.admin).triggerMarginCall(orderId, true);
    const triggeredAt = await time.latest();
    let order = await fixture.orderBook.getOrder(orderId);
    expect(order.marginCallDeadline).to.equal(BigInt(triggeredAt + 5 * 60 * 60));

    await fixture.settlement.connect(fixture.seller).addMargin(orderId, ethers.parseEther("400"));
    order = await fixture.orderBook.getOrder(orderId);
    expect(order.currentMargin).to.equal(ethers.parseEther("1900"));
    expect(order.marginCallDeadline).to.equal(BigInt(triggeredAt + 5 * 60 * 60));

    await fixture.settlement.connect(fixture.seller).addMargin(orderId, ethers.parseEther("100"));
    order = await fixture.orderBook.getOrder(orderId);
    expect(order.currentMargin).to.equal(ethers.parseEther("2000"));
    expect(order.marginCallDeadline).to.equal(BigInt(triggeredAt + 5 * 60 * 60));

    await fixture.optionsCore.connect(fixture.admin).processFeedCallback(orderId, 1, ethers.parseEther("65000"));
    order = await fixture.orderBook.getOrder(orderId);
    expect(order.marginCallDeadline).to.equal(0);
  });

  it("triggers seller margin call below maintenance line before liquidation line", async function () {
    const fixture = await deployFixture();
    const orderId = await createLiveOrder(
      fixture,
      {
        sellerMarginCallDeadline: 5 * 60 * 60,
        sellerMaintenanceMarginRate: 2000,
        sellerLiquidationMarginRate: 1200,
      },
      {
        marginRate: 1500,
        sellerMarginCallDeadline: 5 * 60 * 60,
        sellerMaintenanceMarginRate: 2000,
        sellerLiquidationMarginRate: 1200,
      }
    );

    await expect(
      fixture.marginCallManager.connect(fixture.admin).triggerMarginCall(orderId, true)
    ).to.emit(fixture.marginCallManager, "MarginCallTriggered");
  });

  it("does not open seller margin-call countdown at or below liquidation line", async function () {
    const fixture = await deployFixture();
    const orderId = await createLiveOrder(
      fixture,
      {
        sellerMarginCallDeadline: 5 * 60 * 60,
        sellerMaintenanceMarginRate: 2000,
        sellerLiquidationMarginRate: 1200,
      },
      {
        marginRate: 1100,
        sellerMarginCallDeadline: 5 * 60 * 60,
        sellerMaintenanceMarginRate: 2000,
        sellerLiquidationMarginRate: 1200,
      }
    );

    await expect(
      fixture.marginCallManager.connect(fixture.admin).triggerMarginCall(orderId, true)
    ).to.not.emit(fixture.marginCallManager, "MarginCallTriggered");

    const order = await fixture.orderBook.getOrder(orderId);
    expect(order.marginCallDeadline).to.equal(0);
  });

  it("blocks buyer exercise while seller margin call is active", async function () {
    const fixture = await deployFixture();
    const orderId = await createLiveOrder(
      fixture,
      {
        exerciseDelay: 1,
        sellerMarginCallDeadline: 5 * 60 * 60,
        sellerMaintenanceMarginRate: 2000,
        sellerLiquidationMarginRate: 1200,
      },
      {
        marginRate: 1500,
        sellerMarginCallDeadline: 5 * 60 * 60,
        sellerMaintenanceMarginRate: 2000,
        sellerLiquidationMarginRate: 1200,
      }
    );

    const beforeTrigger = await fixture.orderBook.getOrder(orderId);
    await time.increaseTo(Number(beforeTrigger.matchedAt) + 24 * 60 * 60);
    await fixture.marginCallManager.connect(fixture.admin).triggerMarginCall(orderId, true);
    const order = await fixture.orderBook.getOrder(orderId);
    expect(order.marginCallDeadline).to.be.gt(await time.latest());

    await expect(
      fixture.settlement.connect(fixture.buyer).earlyExercise(orderId)
    ).to.be.revertedWithCustomError(fixture.settlement, "MarginCallMustBeResolvedFirst");
  });

  it("allows buyer exercise after seller margin-call timeout even before T plus N", async function () {
    const fixture = await deployFixture();
    const orderId = await createLiveOrder(
      fixture,
      {
        exerciseDelay: 3,
        sellerMarginCallDeadline: 5 * 60 * 60,
        sellerMaintenanceMarginRate: 2000,
        sellerLiquidationMarginRate: 1200,
      },
      {
        marginRate: 1500,
        sellerMarginCallDeadline: 5 * 60 * 60,
        sellerMaintenanceMarginRate: 2000,
        sellerLiquidationMarginRate: 1200,
      }
    );

    await fixture.marginCallManager.connect(fixture.admin).triggerMarginCall(orderId, true);
    const order = await fixture.orderBook.getOrder(orderId);
    await time.increaseTo(Number(order.marginCallDeadline) + 1);

    await fixture.settlement.connect(fixture.buyer).earlyExercise(orderId);

    const updated = await fixture.orderBook.getOrder(orderId);
    expect(updated.status).to.equal(5);
    expect(updated.finalFeedRequestedAt).to.be.gt(0);
  });

  it("allows only the seller to exercise after an unresolved buyer margin-call timeout", async function () {
    const fixture = await deployFixture();
    const orderId = await createLiveOrder(
      fixture,
      {
        contractStructure: 1,
        buyerMarginRate: 1000,
        buyerMaintenanceMarginRate: 800,
        buyerLiquidationMarginRate: 500,
        buyerMarginCallDeadline: 2 * 60 * 60,
      },
      {
        buyerMarginRate: 1000,
        buyerMaintenanceMarginRate: 800,
        buyerLiquidationMarginRate: 500,
        buyerMarginCallDeadline: 2 * 60 * 60,
      }
    );

    await fixture.optionsCore.connect(fixture.admin).processFeedCallback(orderId, 1, ethers.parseEther("63050"));
    await fixture.marginCallManager.connect(fixture.admin).triggerBuyerMarginCall(orderId, true);

    await expect(
      fixture.settlement.connect(fixture.seller2).forceLiquidateMarginCall(orderId)
    ).to.be.revertedWithCustomError(fixture.settlement, "NotSeller");
    await expect(
      fixture.settlement.connect(fixture.seller).forceLiquidateMarginCall(orderId)
    ).to.be.revertedWithCustomError(fixture.settlement, "DeadlineNotReached");

    const order = await fixture.orderBook.getOrder(orderId);
    await time.increaseTo(Number(order.marginCallDeadline) + 1);

    await expect(fixture.settlement.connect(fixture.seller).forceLiquidateMarginCall(orderId))
      .to.emit(fixture.settlement, "OrderStatusChanged");

    const updated = await fixture.orderBook.getOrder(orderId);
    expect(updated.status).to.equal(5);
    expect(updated.finalFeedRequestedAt).to.be.gt(0);
    expect(updated.marginCallSide).to.equal(2);
    expect(updated.marginCallDeadline).to.equal(order.marginCallDeadline);
  });

  it("allows buyer exercise when seller margin reaches liquidation line even before T plus N", async function () {
    const fixture = await deployFixture();
    const orderId = await createLiveOrder(
      fixture,
      {
        exerciseDelay: 3,
        sellerMarginCallDeadline: 5 * 60 * 60,
        sellerMaintenanceMarginRate: 2000,
        sellerLiquidationMarginRate: 1200,
      },
      {
        marginRate: 1100,
        sellerMarginCallDeadline: 5 * 60 * 60,
        sellerMaintenanceMarginRate: 2000,
        sellerLiquidationMarginRate: 1200,
      }
    );

    await expect(
      fixture.marginCallManager.connect(fixture.admin).triggerMarginCall(orderId, true)
    ).to.not.emit(fixture.marginCallManager, "MarginCallTriggered");

    await fixture.settlement.connect(fixture.buyer).earlyExercise(orderId);

    const updated = await fixture.orderBook.getOrder(orderId);
    expect(updated.status).to.equal(5);
    expect(updated.finalFeedRequestedAt).to.be.gt(0);
  });

  it("liquidates after the custom seller margin-call deadline if margin is not restored", async function () {
    const fixture = await deployFixture();
    const orderId = await createLiveOrder(
      fixture,
      {
        sellerMarginCallDeadline: 5 * 60 * 60,
        sellerMaintenanceMarginRate: 2000,
        sellerLiquidationMarginRate: 1200,
      },
      {
        marginRate: 1500,
        sellerMarginCallDeadline: 5 * 60 * 60,
        sellerMaintenanceMarginRate: 2000,
        sellerLiquidationMarginRate: 1200,
      }
    );

    await fixture.marginCallManager.connect(fixture.admin).triggerMarginCall(orderId, true);
    await time.increase(5 * 60 * 60 + 1);
    await fixture.settlement.connect(fixture.admin).forceLiquidateMarginCall(orderId);

    const order = await fixture.orderBook.getOrder(orderId);
    expect(order.status).to.equal(9);
    expect(order.currentMargin).to.equal(0);
    expect(order.marginCallDeadline).to.equal(0);
  });

  it("uses seller withdrawable margin as the seller excess-withdraw floor", async function () {
    const fixture = await deployFixture();
    const orderId = await createLiveOrder(
      fixture,
      { sellerWithdrawableMarginRate: 1500 },
      { marginRate: 2000 }
    );

    await expect(
      fixture.settlement.connect(fixture.seller).withdrawExcessMargin(orderId, ethers.parseEther("501"))
    ).to.be.revertedWithCustomError(fixture.settlement, "CannotWithdrawBelowInitialMargin");

    await fixture.settlement.connect(fixture.seller).withdrawExcessMargin(orderId, ethers.parseEther("500"));
    const order = await fixture.orderBook.getOrder(orderId);
    expect(order.currentMargin).to.equal(ethers.parseEther("1500"));
  });

  it("lets the buyer add margin and uses buyer withdrawable margin as the buyer floor", async function () {
    const fixture = await deployFixture();
    const orderId = await createLiveOrder(
      fixture,
      {
        underlyingCode: "BTC-SPREAD",
        contractStructure: 1,
        buyerMarginRate: 500,
        buyerMaintenanceMarginRate: 400,
        buyerLiquidationMarginRate: 300,
        buyerWithdrawableMarginRate: 300,
      },
      { marginRate: 1500 }
    );

    await fixture.settlement.connect(fixture.buyer).addBuyerMargin(orderId, ethers.parseEther("100"));
    let order = await fixture.orderBook.getOrder(orderId);
    expect(order.buyerCurrentMargin).to.equal(ethers.parseEther("600"));

    await expect(
      fixture.settlement.connect(fixture.buyer).withdrawBuyerExcessMargin(orderId, ethers.parseEther("301"))
    ).to.be.revertedWithCustomError(fixture.settlement, "CannotWithdrawBelowInitialMargin");

    await fixture.settlement.connect(fixture.buyer).withdrawBuyerExcessMargin(orderId, ethers.parseEther("300"));
    order = await fixture.orderBook.getOrder(orderId);
    expect(order.buyerCurrentMargin).to.equal(ethers.parseEther("300"));
  });
});


