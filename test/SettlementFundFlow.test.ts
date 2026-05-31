import { expect } from "chai";
import { ethers, upgrades } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";

describe("SettlementFundFlow", function () {
  let config: any;
  let vaultManager: any;
  let orderBook: any;
  let buyerRFQModule: any;
  let sellerOrderModule: any;
  let quoteModule: any;
  let feedModule: any;
  let optionsCore: any;
  let settlement: any;
  let usdt: any;
  let admin: any;
  let buyer: any;
  let seller: any;
  let feeder: any;

  const NOTIONAL = ethers.parseEther("10000");
  const PREMIUM_RATE = 200;
  const MARGIN_RATE = 1000;
  const MIN_MARGIN_RATE = 1000;
  const CREATION_FEE = ethers.parseEther("1");
  const HUGE = ethers.parseEther("1000000");

  async function deployFixture() {
    [admin, buyer, seller, feeder] = await ethers.getSigners();

    const MockERC20 = await ethers.getContractFactory("MockERC20");
    usdt = await MockERC20.deploy("USDT", "USDT", 18);
    await usdt.waitForDeployment();

    for (const account of [admin, buyer, seller, feeder]) {
      await usdt.mint(account.address, HUGE);
    }

    const Config = await ethers.getContractFactory("Config");
    config = await upgrades.deployProxy(Config, [admin.address], { kind: "uups" });
    await config.waitForDeployment();
    await config.connect(admin).setUsdtAddress(await usdt.getAddress());

    const VaultManager = await ethers.getContractFactory("VaultManager");
    vaultManager = await upgrades.deployProxy(VaultManager, [await config.getAddress(), admin.address], { kind: "uups" });
    await vaultManager.waitForDeployment();

    const OrderBook = await ethers.getContractFactory("OrderBook");
    orderBook = await upgrades.deployProxy(OrderBook, [admin.address], { kind: "uups" });
    await orderBook.waitForDeployment();

    const BuyerRFQModule = await ethers.getContractFactory("BuyerRFQModule");
    buyerRFQModule = await upgrades.deployProxy(BuyerRFQModule, [
      await config.getAddress(),
      await orderBook.getAddress(),
      await vaultManager.getAddress(),
      await usdt.getAddress(),
      admin.address,
    ], { kind: "uups" });
    await buyerRFQModule.waitForDeployment();

    const SellerOrderModule = await ethers.getContractFactory("SellerOrderModule");
    sellerOrderModule = await upgrades.deployProxy(SellerOrderModule, [
      await config.getAddress(),
      await orderBook.getAddress(),
      await vaultManager.getAddress(),
      await usdt.getAddress(),
      admin.address,
    ], { kind: "uups" });
    await sellerOrderModule.waitForDeployment();

    const QuoteModule = await ethers.getContractFactory("QuoteModule");
    quoteModule = await upgrades.deployProxy(QuoteModule, [
      await config.getAddress(),
      await orderBook.getAddress(),
      await vaultManager.getAddress(),
      ethers.ZeroAddress,
      await usdt.getAddress(),
      admin.address,
    ], { kind: "uups" });
    await quoteModule.waitForDeployment();

    const FeedModule = await ethers.getContractFactory("FeedModule");
    feedModule = await upgrades.deployProxy(FeedModule, [await orderBook.getAddress(), admin.address], { kind: "uups" });
    await feedModule.waitForDeployment();

    const OptionsCore = await ethers.getContractFactory("OptionsCore");
    optionsCore = await upgrades.deployProxy(OptionsCore, [
      await orderBook.getAddress(),
      await buyerRFQModule.getAddress(),
      await sellerOrderModule.getAddress(),
      await quoteModule.getAddress(),
      await feedModule.getAddress(),
      admin.address,
    ], { kind: "uups" });
    await optionsCore.waitForDeployment();

    const OptionsSettlement = await ethers.getContractFactory("OptionsSettlement");
    settlement = await upgrades.deployProxy(OptionsSettlement, [
      await optionsCore.getAddress(),
      await config.getAddress(),
      await vaultManager.getAddress(),
      await usdt.getAddress(),
      admin.address,
    ], { kind: "uups" });
    await settlement.waitForDeployment();

    const WRITER_ROLE = ethers.keccak256(ethers.toUtf8Bytes("WRITER_ROLE"));
    const CORE_ROLE = ethers.keccak256(ethers.toUtf8Bytes("CORE_ROLE"));
    const VAULT_OP = ethers.keccak256(ethers.toUtf8Bytes("VAULT_OPERATOR_ROLE"));
    const SETTLEMENT_ROLE = ethers.keccak256(ethers.toUtf8Bytes("SETTLEMENT_ROLE"));
    const FEED_PROTOCOL_ROLE = ethers.keccak256(ethers.toUtf8Bytes("FEED_PROTOCOL_ROLE"));

    for (const module of [buyerRFQModule, sellerOrderModule, quoteModule, feedModule, optionsCore]) {
      await orderBook.connect(admin).grantRole(WRITER_ROLE, await module.getAddress());
    }
    for (const module of [buyerRFQModule, sellerOrderModule, quoteModule, feedModule]) {
      await module.connect(admin).grantRole(CORE_ROLE, await optionsCore.getAddress());
    }
    for (const module of [buyerRFQModule, sellerOrderModule, quoteModule]) {
      await vaultManager.connect(admin).grantRole(VAULT_OP, await module.getAddress());
    }
    await vaultManager.connect(admin).grantRole(VAULT_OP, await settlement.getAddress());
    await optionsCore.connect(admin).grantRole(SETTLEMENT_ROLE, await settlement.getAddress());
    await optionsCore.connect(admin).grantRole(FEED_PROTOCOL_ROLE, admin.address);

    const vm = await vaultManager.getAddress();
    for (const account of [admin, buyer, seller, feeder]) {
      await usdt.connect(account).approve(vm, HUGE);
    }

    return { config, vaultManager, orderBook, optionsCore, settlement, usdt, admin, buyer, seller, feeder };
  }

  async function createRFQ() {
    const expiryTs = (await time.latest()) + 86400 * 30;
    await optionsCore.connect(buyer).createBuyerRFQ(
      "Gold",
      "XAUUSD",
      "Commodity",
      "Global",
      "2000",
      0,
      NOTIONAL,
      expiryTs,
      PREMIUM_RATE,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      MIN_MARGIN_RATE,
      0,
      43200,
      0,
      0,
      0,
      await usdt.getAddress(),
      0,
      0,
      ethers.ZeroAddress,
      86400,
      43200,
      false,
      1,
      0,
      3,
      0,
      0
    );
    return 1;
  }

  async function submitQuote(orderId = 1) {
    await optionsCore.connect(seller).submitQuote(
      orderId,
      PREMIUM_RATE,
      MARGIN_RATE,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      3,
      0
    );
  }

  async function createMatchedOrder() {
    await deployFixture();
    const orderId = await createRFQ();
    await submitQuote(orderId);
    await optionsCore.connect(buyer).acceptQuote(1);
    return orderId;
  }

  async function moveToLive(orderId: number, price = "2000") {
    await optionsCore.connect(admin).processFeedCallback(orderId, 0, ethers.parseEther(price));
  }

  async function requestFinalSettlement(orderId: number, finalPrice: string) {
    await time.increase(86400 + 1);
    await settlement.connect(buyer).earlyExercise(orderId);
    await optionsCore.connect(admin).processFeedCallback(orderId, 2, ethers.parseEther(finalPrice));
  }

  describe("RFQ timeout cancellation", function () {
    it("does not refund the creation fee after RFQ timeout", async function () {
      await deployFixture();
      const buyerBefore = await usdt.balanceOf(buyer.address);

      await createRFQ();

      const buyerAfterCreate = await usdt.balanceOf(buyer.address);
      expect(buyerBefore - buyerAfterCreate).to.equal(CREATION_FEE + ethers.parseEther("200"));

      await time.increase(2 * 3600 + 1);
      await optionsCore.connect(buyer).cancelRFQ(1);

      const order = await optionsCore.getOrder(1);
      expect(order.status).to.equal(10);

      const buyerAfterCancel = await usdt.balanceOf(buyer.address);
      expect(buyerAfterCancel - buyerAfterCreate).to.equal(ethers.parseEther("200"));
    });
  });

  describe("Buyer RFQ cancellation", function () {
    it("refunds active seller quote margin when buyer cancels a quoting RFQ", async function () {
      await deployFixture();
      await createRFQ();

      const sellerBefore = await usdt.balanceOf(seller.address);
      await submitQuote(1);

      const marginAmount = ethers.parseEther("1000");
      const sellerAfterQuote = await usdt.balanceOf(seller.address);
      expect(sellerBefore - sellerAfterQuote).to.equal(marginAmount);

      await optionsCore.connect(buyer).cancelRFQ(1);
      const sellerAfterCancel = await usdt.balanceOf(seller.address);
      expect(sellerAfterCancel).to.equal(sellerBefore);
    });
  });

  describe("Initial feed timeout cancellation", function () {
    it("refunds buyer premium and seller margin minus penalty", async function () {
      const orderId = await createMatchedOrder();

      const order = await optionsCore.getOrder(orderId);
      const premiumAmount = order.premiumAmount;
      const currentMargin = order.currentMargin;

      await time.increase(11 * 60);

      const buyerBefore = await usdt.balanceOf(buyer.address);
      const sellerBefore = await usdt.balanceOf(seller.address);

      await settlement.cancelOrderDueToFeedTimeout(orderId);

      const buyerAfter = await usdt.balanceOf(buyer.address);
      const sellerAfter = await usdt.balanceOf(seller.address);

      expect(buyerAfter - buyerBefore).to.equal(premiumAmount);

      const penaltyAmount = (currentMargin * 500n) / 10000n;
      expect(sellerAfter - sellerBefore).to.equal(currentMargin - penaltyAmount);
    });
  });

  describe("Normal settlement - buyer profit capped by seller margin", function () {
    it("pays buyer up to seller margin and releases premium to seller", async function () {
      const orderId = await createMatchedOrder();
      await moveToLive(orderId);
      await requestFinalSettlement(orderId, "2200");

      const buyerBefore = await usdt.balanceOf(buyer.address);
      const sellerBefore = await usdt.balanceOf(seller.address);

      await settlement.settle(orderId);

      const buyerAfter = await usdt.balanceOf(buyer.address);
      const sellerAfter = await usdt.balanceOf(seller.address);

      expect(buyerAfter - buyerBefore).to.equal(ethers.parseEther("1000"));
      expect(sellerAfter - sellerBefore).to.equal(ethers.parseEther("200"));
    });
  });

  describe("Normal settlement - buyer loss does not create extra liability", function () {
    it("pays seller margin plus premium when call expires out of the money", async function () {
      const orderId = await createMatchedOrder();
      await moveToLive(orderId);
      await requestFinalSettlement(orderId, "1800");

      const order = await optionsCore.getOrder(orderId);
      const currentMargin = order.currentMargin;
      const premiumAmount = order.premiumAmount;

      const buyerBefore = await usdt.balanceOf(buyer.address);
      const sellerBefore = await usdt.balanceOf(seller.address);

      await settlement.settle(orderId);

      const buyerAfter = await usdt.balanceOf(buyer.address);
      const sellerAfter = await usdt.balanceOf(seller.address);

      expect(buyerAfter - buyerBefore).to.equal(0n);
      expect(sellerAfter - sellerBefore).to.equal(currentMargin + premiumAmount);
    });
  });

  describe("Arbitration", function () {
    it("charges fee, resolves once, and prevents repeated arbitration", async function () {
      const orderId = await createMatchedOrder();
      await moveToLive(orderId);
      await requestFinalSettlement(orderId, "2100");

      const buyerBefore = await usdt.balanceOf(buyer.address);
      await settlement.connect(buyer).initiateArbitration(orderId);

      const buyerAfterArb = await usdt.balanceOf(buyer.address);
      expect(buyerBefore - buyerAfterArb).to.equal(ethers.parseEther("30"));

      let order = await optionsCore.getOrder(orderId);
      expect(order.status).to.equal(7);

      const buyerBeforeResolve = await usdt.balanceOf(buyer.address);
      await settlement.connect(admin).resolveArbitration(orderId, ethers.parseEther("2150"), [feeder.address]);
      const buyerAfterResolve = await usdt.balanceOf(buyer.address);
      expect(buyerAfterResolve).to.be.gt(buyerBeforeResolve);

      order = await optionsCore.getOrder(orderId);
      expect(order.status).to.equal(8);

      await expect(
        settlement.connect(buyer).initiateArbitration(orderId)
      ).to.be.revertedWithCustomError(settlement, "CannotInitiateArbitration");
    });
  });

  describe("Arbitration window", function () {
    it("rejects arbitration after the window closes", async function () {
      const orderId = await createMatchedOrder();
      await moveToLive(orderId);
      await requestFinalSettlement(orderId, "2100");

      await time.increase(86401);

      await expect(
        settlement.connect(buyer).initiateArbitration(orderId)
      ).to.be.revertedWithCustomError(settlement, "ArbitrationWindowClosed");
    });
  });

  describe("Final feed timeout cancellation", function () {
    it("refunds buyer premium and seller margin", async function () {
      const orderId = await createMatchedOrder();
      await moveToLive(orderId);

      const order = await optionsCore.getOrder(orderId);
      const premiumAmount = order.premiumAmount;
      const currentMargin = order.currentMargin;

      await time.increaseTo(Number(order.expiryTimestamp) + 601);

      const buyerBefore = await usdt.balanceOf(buyer.address);
      const sellerBefore = await usdt.balanceOf(seller.address);

      await settlement.cancelOrderDueFinalFeedTimeout(orderId);

      const buyerAfter = await usdt.balanceOf(buyer.address);
      const sellerAfter = await usdt.balanceOf(seller.address);

      expect(buyerAfter - buyerBefore).to.equal(premiumAmount);
      expect(sellerAfter - sellerBefore).to.equal(currentMargin);
    });
  });
});
