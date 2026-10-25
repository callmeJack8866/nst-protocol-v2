import { expect } from "chai";
import { getQuoteModuleFactory } from './quoteModuleFactory';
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

    const VaultManager = await ethers.getContractFactory("VaultManagerV2");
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

    const QuoteModule = await getQuoteModuleFactory();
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
    await optionsCore.connect(seller).submitQuote(orderId, PREMIUM_RATE, MARGIN_RATE, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0);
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
    await optionsCore.connect(seller).confirmTradeAfterInitialFeed(orderId);
  }

  async function requestFinalSettlement(orderId: number, finalPrice: string) {
    await time.increase(86400 + 1);
    await settlement.connect(buyer).earlyExercise(orderId);
    await optionsCore.connect(admin).processFeedCallback(orderId, 2, ethers.parseEther(finalPrice));
  }

  async function attachSettlementConfirmation() {
    const SettlementConfirmation = await ethers.getContractFactory("SettlementConfirmation");
    const confirmation = await SettlementConfirmation.deploy(await optionsCore.getAddress());
    await confirmation.waitForDeployment();
    await settlement.connect(admin).setSettlementConfirmation(await confirmation.getAddress());
    return confirmation;
  }

  describe("RFQ timeout cancellation", function () {
    it("does not refund the creation fee after RFQ timeout", async function () {
      await deployFixture();
      const buyerBefore = await usdt.balanceOf(buyer.address);

      await createRFQ();

      const buyerAfterCreate = await usdt.balanceOf(buyer.address);
      expect(buyerBefore - buyerAfterCreate).to.equal(CREATION_FEE + ethers.parseEther("210"));

      await time.increase(2 * 3600 + 1);
      await optionsCore.connect(buyer).cancelRFQ(1);

      const order = await optionsCore.getOrder(1);
      expect(order.status).to.equal(10);

      const buyerAfterCancel = await usdt.balanceOf(buyer.address);
      expect(buyerAfterCancel - buyerAfterCreate).to.equal(ethers.parseEther("210"));
    });
  });

  describe("Buyer RFQ publication reserve", function () {
    it("locks the maximum premium and trading fee, then converts the fee without a second allowance", async function () {
      await deployFixture();
      const buyerBefore = await usdt.balanceOf(buyer.address);

      await createRFQ();

      const buyerAfterCreate = await usdt.balanceOf(buyer.address);
      const orderAfterCreate = await optionsCore.getOrder(1);
      expect(orderAfterCreate.buyerPremiumReserve).to.equal(ethers.parseEther("210"));
      expect(await vaultManager.userMarginBalance(buyer.address, await usdt.getAddress())).to.equal(ethers.parseEther("210"));
      expect(buyerBefore - buyerAfterCreate).to.equal(CREATION_FEE + ethers.parseEther("210"));

      await submitQuote(1);
      await usdt.connect(buyer).approve(await vaultManager.getAddress(), 0);
      await optionsCore.connect(buyer).acceptQuote(1);

      const buyerAfterAccept = await usdt.balanceOf(buyer.address);
      const orderAfterAccept = await optionsCore.getOrder(1);
      expect(buyerAfterAccept).to.equal(buyerAfterCreate);
      expect(orderAfterAccept.buyerPremiumReserve).to.equal(0);
      expect(orderAfterAccept.premiumEscrowAmount).to.equal(ethers.parseEther("200"));
      expect(await vaultManager.userMarginBalance(buyer.address, await usdt.getAddress())).to.equal(ethers.parseEther("200"));
      expect(await vaultManager.profitPoolBalance(await usdt.getAddress())).to.equal(CREATION_FEE * 2n + ethers.parseEther("10"));
    });
  });

  describe("Buyer RFQ cancellation", function () {
    it("refunds only active seller quote margin when buyer cancels a quoting RFQ", async function () {
      await deployFixture();
      await createRFQ();

      const sellerBefore = await usdt.balanceOf(seller.address);
      await submitQuote(1);

      const marginAmount = ethers.parseEther("1000");
      const sellerAfterQuote = await usdt.balanceOf(seller.address);
      expect(sellerBefore - sellerAfterQuote).to.equal(marginAmount + CREATION_FEE);

      await optionsCore.connect(buyer).cancelRFQ(1);
      const sellerAfterCancel = await usdt.balanceOf(seller.address);
      expect(sellerAfterCancel).to.equal(sellerBefore - CREATION_FEE);
    });

    it("keeps the quote service fee after buyer rejection", async function () {
      await deployFixture();
      await createRFQ();

      const sellerBefore = await usdt.balanceOf(seller.address);
      await submitQuote(1);
      await optionsCore.connect(buyer).rejectQuote(1);

      expect(await usdt.balanceOf(seller.address)).to.equal(sellerBefore - CREATION_FEE);
    });

    it("keeps the quote service fee and releases margin after quote expiry", async function () {
      await deployFixture();
      await createRFQ();

      const sellerBefore = await usdt.balanceOf(seller.address);
      await submitQuote(1);
      await time.increase(60 * 60 + 1);
      await optionsCore.connect(seller).archiveQuote(1);

      expect(await usdt.balanceOf(seller.address)).to.equal(sellerBefore - CREATION_FEE);
    });

    it("keeps the accepted quote margin locked through the initial-feed phase", async function () {
      await deployFixture();
      await createRFQ();

      const sellerBefore = await usdt.balanceOf(seller.address);
      await submitQuote(1);
      const sellerAfterQuote = await usdt.balanceOf(seller.address);
      await optionsCore.connect(buyer).acceptQuote(1);

      expect(sellerBefore - sellerAfterQuote).to.equal(ethers.parseEther("1000") + CREATION_FEE);
      expect(await usdt.balanceOf(seller.address)).to.equal(sellerAfterQuote);
      expect(await vaultManager.userMarginBalance(seller.address, await usdt.getAddress())).to.equal(ethers.parseEther("1000"));
    });
  });

  describe("Initial feed timeout cancellation", function () {
    it("does not cancel after timely price, even before seller confirmation", async function () {
      const id = await createMatchedOrder();
      const order = await optionsCore.getOrder(id);
      await time.setNextBlockTimestamp(Number(order.matchedAt) + 599);
      await optionsCore.connect(admin).processFeedCallback(id, 0, ethers.parseEther('6.8'));
      await time.increase(600);
      await expect(settlement.cancelOrderDueToFeedTimeout(id)).to.be.revertedWithCustomError(settlement, 'OrderNotAwaitingInitialFeed');
      await optionsCore.connect(seller).confirmTradeAfterInitialFeed(id);
      expect((await optionsCore.getOrder(id)).status).to.equal(4);
    });

    it("refunds buyer premium and full seller margin without any timeout penalty", async function () {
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

      expect(sellerAfter - sellerBefore).to.equal(currentMargin);
      expect(await settlement.initialFeedTimeoutPenaltyRateBp()).to.equal(0);
      // The obsolete configuration must not cause a deduction.
      expect(await config.initialFeedPenaltyRate()).to.equal(500);
    });
  });

  describe("Initial price seller rejection charge", function () {
    it("charges 1.5% of current margin only on explicit seller rejection and preserves buyer RFQ funds", async function () {
      const id = await createMatchedOrder();
      await optionsCore.connect(admin).processFeedCallback(id, 0, ethers.parseEther('6.8'));
      const before = await optionsCore.getOrder(id);
      const sellerBalance = await usdt.balanceOf(seller.address);
      const buyerBalance = await usdt.balanceOf(buyer.address);
      const pool = await vaultManager.profitPoolBalance(await usdt.getAddress());
      const charge = before.currentMargin * 150n / 10000n;
      await expect(optionsCore.connect(seller).rejectTradeAfterInitialFeed(id))
        .to.emit(quoteModule, 'InitialPriceRejectionFeeCollected')
        .withArgs(id, seller.address, before.currentMargin, 150, charge, (value: bigint) => value > 0n);
      expect(await usdt.balanceOf(seller.address) - sellerBalance).to.equal(before.currentMargin - charge);
      expect(await usdt.balanceOf(buyer.address)).to.equal(buyerBalance);
      expect(await vaultManager.profitPoolBalance(await usdt.getAddress()) - pool).to.equal(charge);
      const restored = await optionsCore.getOrder(id);
      expect(restored.currentMargin).to.equal(0);
      expect(restored.buyerPremiumReserve).to.equal(before.premiumEscrowAmount);
      expect(restored.status).to.equal(0);
      await expect(optionsCore.connect(seller).rejectTradeAfterInitialFeed(id)).to.be.reverted;
      expect(await vaultManager.profitPoolBalance(await usdt.getAddress()) - pool).to.equal(charge);
      expect(await usdt.balanceOf(seller.address) - sellerBalance).to.equal(before.currentMargin - charge);
    });

    it("rejects buyer or pre-price rejection without charging funds", async function () {
      const id = await createMatchedOrder();
      const pool = await vaultManager.profitPoolBalance(await usdt.getAddress());
      await expect(optionsCore.connect(seller).rejectTradeAfterInitialFeed(id)).to.be.reverted;
      await optionsCore.connect(admin).processFeedCallback(id, 0, ethers.parseEther('6.8'));
      await expect(optionsCore.connect(buyer).rejectTradeAfterInitialFeed(id)).to.be.reverted;
      expect(await vaultManager.profitPoolBalance(await usdt.getAddress())).to.equal(pool);
    });

    it("returns full seller margin on failed initial feed and charges no refusal fee", async function () {
      const id = await createMatchedOrder();
      const before = await optionsCore.getOrder(id);
      const balance = await usdt.balanceOf(seller.address);
      const pool = await vaultManager.profitPoolBalance(await usdt.getAddress());
      await optionsCore.connect(admin).onFeedFailed(id, 0, 'no_feeders');
      expect(await usdt.balanceOf(seller.address) - balance).to.equal(before.currentMargin);
      expect(await vaultManager.profitPoolBalance(await usdt.getAddress())).to.equal(pool);
      await expect(optionsCore.connect(admin).onFeedFailed(id, 0, 'duplicate')).to.be.reverted;
      expect(await usdt.balanceOf(seller.address) - balance).to.equal(before.currentMargin);
    });

    it("does not charge on confirmation, even long after a timely price return", async function () {
      const id = await createMatchedOrder();
      const before = await optionsCore.getOrder(id);
      await time.setNextBlockTimestamp(Number(before.matchedAt) + 599);
      await optionsCore.connect(admin).processFeedCallback(id, 0, ethers.parseEther('6.8'));
      await time.increase(86400);
      const pool = await vaultManager.profitPoolBalance(await usdt.getAddress());
      await optionsCore.connect(seller).confirmTradeAfterInitialFeed(id);
      expect(await vaultManager.profitPoolBalance(await usdt.getAddress())).to.equal(pool);
      expect((await optionsCore.getOrder(id)).currentMargin).to.equal(before.currentMargin);
    });

    it("rejects stale feed failures at the quote module boundary, including an older core caller", async function () {
      const id = await createMatchedOrder();
      await optionsCore.connect(admin).processFeedCallback(id, 0, ethers.parseEther('6.8'));
      await quoteModule.connect(admin).grantRole(await quoteModule.CORE_ROLE(), admin.address);
      const before = await optionsCore.getOrder(id);
      const sellerBalance = await usdt.balanceOf(seller.address);
      await expect(quoteModule.connect(admin).failTradeAfterInitialFeed(id))
        .to.be.revertedWithCustomError(quoteModule, 'InitialFeedAlreadyCompleted');
      expect((await optionsCore.getOrder(id)).currentMargin).to.equal(before.currentMargin);
      expect(await usdt.balanceOf(seller.address)).to.equal(sellerBalance);
    });
  });

  describe("Normal settlement - buyer profit capped by seller margin", function () {
    it("pays buyer up to seller margin and releases premium to seller", async function () {
      const orderId = await createMatchedOrder();
      await moveToLive(orderId);
      await requestFinalSettlement(orderId, "2200");

      const buyerBefore = await usdt.balanceOf(buyer.address);
      const sellerBefore = await usdt.balanceOf(seller.address);

      await expect(settlement.settle(orderId))
        .to.emit(settlement, "OrderFeeDetailRecorded")
        .withArgs(
          orderId,
          ethers.encodeBytes32String("p"),
          ethers.encodeBytes32String("pr"),
          ethers.parseEther("200"),
          buyer.address,
          seller.address,
          ethers.encodeBytes32String("st")
        );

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

  describe("Seller default settlement", function () {
    it("pays buyer profit from seller margin and releases fees pro rata on seller default", async function () {
      const orderId = await createMatchedOrder();
      await moveToLive(orderId);

      const orderBeforeDefault = await optionsCore.getOrder(orderId);
      await time.increase(15 * 86400);
      await optionsCore.connect(admin).processFeedCallback(orderId, 1, ethers.parseEther("2200"));

      const buyerBefore = await usdt.balanceOf(buyer.address);
      const sellerBefore = await usdt.balanceOf(seller.address);

      await settlement.connect(buyer).settleSellerDefault(orderId, false);

      const buyerAfter = await usdt.balanceOf(buyer.address);
      const sellerAfter = await usdt.balanceOf(seller.address);
      const orderAfter = await optionsCore.getOrder(orderId);

      const settleBlock = await time.latest();
      const totalDuration = orderBeforeDefault.expiryTimestamp - orderBeforeDefault.matchedAt;
      const elapsed = BigInt(settleBlock) - orderBeforeDefault.matchedAt;
      const sellerEarned = (orderBeforeDefault.premiumEscrowAmount * elapsed) / totalDuration;
      const buyerRefund = orderBeforeDefault.premiumEscrowAmount - sellerEarned;

      expect(buyerAfter - buyerBefore).to.equal(ethers.parseEther("1000") + buyerRefund);
      expect(sellerAfter - sellerBefore).to.equal(sellerEarned);
      expect(orderAfter.status).to.equal(8);
      expect(orderAfter.currentMargin).to.equal(0);
      expect(orderAfter.premiumEscrowAmount).to.equal(0);
      expect(orderAfter.premiumReleasedAmount).to.equal(sellerEarned);
    });

    it("refunds all fees to buyer on seller full default", async function () {
      const orderId = await createMatchedOrder();
      await moveToLive(orderId);
      await optionsCore.connect(admin).processFeedCallback(orderId, 1, ethers.parseEther("2200"));

      const orderBeforeDefault = await optionsCore.getOrder(orderId);
      const buyerBefore = await usdt.balanceOf(buyer.address);
      const sellerBefore = await usdt.balanceOf(seller.address);

      await settlement.connect(seller).settleSellerDefault(orderId, true);

      const buyerAfter = await usdt.balanceOf(buyer.address);
      const sellerAfter = await usdt.balanceOf(seller.address);
      const orderAfter = await optionsCore.getOrder(orderId);

      expect(buyerAfter - buyerBefore).to.equal(ethers.parseEther("1000") + orderBeforeDefault.premiumEscrowAmount);
      expect(sellerAfter - sellerBefore).to.equal(0n);
      expect(orderAfter.status).to.equal(8);
      expect(orderAfter.currentMargin).to.equal(0);
      expect(orderAfter.premiumEscrowAmount).to.equal(0);
      expect(orderAfter.premiumReleasedAmount).to.equal(0);
    });

    it("enforces seller-default caller roles", async function () {
      const orderId = await createMatchedOrder();
      await moveToLive(orderId);
      await optionsCore.connect(admin).processFeedCallback(orderId, 1, ethers.parseEther("2200"));

      await expect(
        settlement.connect(seller).settleSellerDefault(orderId, false)
      ).to.be.revertedWithCustomError(settlement, "NotSellerDefaultActor");

      await expect(
        settlement.connect(buyer).settleSellerDefault(orderId, true)
      ).to.be.revertedWithCustomError(settlement, "NotSellerDefaultActor");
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

    it("settles funds when arbitration keeps the original final price", async function () {
      const orderId = await createMatchedOrder();
      await moveToLive(orderId);
      await requestFinalSettlement(orderId, "2100");

      await settlement.connect(buyer).initiateArbitration(orderId);
      const buyerBeforeResolve = await usdt.balanceOf(buyer.address);

      await expect(
        settlement.connect(admin).resolveArbitration(orderId, ethers.parseEther("2100"), [feeder.address])
      ).to.emit(settlement, "OrderSettled");

      const buyerAfterResolve = await usdt.balanceOf(buyer.address);
      expect(buyerAfterResolve).to.be.gt(buyerBeforeResolve);

      const order = await optionsCore.getOrder(orderId);
      expect(order.status).to.equal(8);
      expect(order.currentMargin).to.equal(0);
      expect(order.buyerCurrentMargin).to.equal(0);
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

  describe("Settlement confirmation", function () {
    it("blocks early settlement after only one party confirms", async function () {
      const orderId = await createMatchedOrder();
      const confirmation = await attachSettlementConfirmation();
      await moveToLive(orderId);
      await requestFinalSettlement(orderId, "2100");

      await confirmation.connect(buyer).confirmSettlement(orderId);

      const snapshot = await confirmation.getConfirmation(orderId);
      expect(snapshot.buyerConfirmed).to.equal(true);
      expect(snapshot.sellerConfirmed).to.equal(false);
      expect(snapshot.bothConfirmed).to.equal(false);

      await expect(settlement.settle(orderId)).to.be.revertedWithCustomError(settlement, "SettlementNotConfirmed");
    });

    it("settles immediately after both parties confirm", async function () {
      const orderId = await createMatchedOrder();
      const confirmation = await attachSettlementConfirmation();
      await moveToLive(orderId);
      await requestFinalSettlement(orderId, "2100");

      await confirmation.connect(buyer).confirmSettlement(orderId);
      await confirmation.connect(seller).confirmSettlement(orderId);

      await settlement.settle(orderId);

      const order = await optionsCore.getOrder(orderId);
      expect(order.status).to.equal(8);
    });

    it("prevents a confirmed party from initiating arbitration while the other party can still arbitrate", async function () {
      const orderId = await createMatchedOrder();
      const confirmation = await attachSettlementConfirmation();
      await moveToLive(orderId);
      await requestFinalSettlement(orderId, "2100");

      await confirmation.connect(buyer).confirmSettlement(orderId);

      await expect(
        settlement.connect(buyer).initiateArbitration(orderId)
      ).to.be.revertedWithCustomError(settlement, "CannotInitiateArbitration");

      await settlement.connect(seller).initiateArbitration(orderId);
      const order = await optionsCore.getOrder(orderId);
      expect(order.status).to.equal(7);
    });

    it("allows settlement after arbitration window expires even without confirmations", async function () {
      const orderId = await createMatchedOrder();
      await attachSettlementConfirmation();
      await moveToLive(orderId);
      await requestFinalSettlement(orderId, "2100");

      await time.increase(86401);

      await settlement.settle(orderId);
      const order = await optionsCore.getOrder(orderId);
      expect(order.status).to.equal(8);
    });

    it("rejects confirmation from non-parties and outside pending settlement", async function () {
      const orderId = await createMatchedOrder();
      const confirmation = await attachSettlementConfirmation();

      await expect(
        confirmation.connect(buyer).confirmSettlement(orderId)
      ).to.be.revertedWithCustomError(confirmation, "OrderNotPendingSettlement");

      await moveToLive(orderId);
      await requestFinalSettlement(orderId, "2100");

      await expect(
        confirmation.connect(feeder).confirmSettlement(orderId)
      ).to.be.revertedWithCustomError(confirmation, "NotSettlementParty");
    });
  });

  describe("Final feed timeout cancellation", function () {
    it("moves stale exercise orders to pending settlement using the last feed price", async function () {
      const orderId = await createMatchedOrder();
      await moveToLive(orderId);

      const liveOrder = await optionsCore.getOrder(orderId);
      await time.increaseTo(Number(liveOrder.matchedAt) + 24 * 60 * 60 + 1);
      await settlement.connect(buyer).earlyExercise(orderId);
      const exercisedOrder = await optionsCore.getOrder(orderId);
      expect(exercisedOrder.status).to.equal(5); // WAITING_FINAL_FEED

      await time.increaseTo(Number(exercisedOrder.finalFeedRequestedAt) + 24 * 60 * 60 + 1);

      await settlement.finalizeStaleExerciseToPendingSettlement(orderId);

      const updated = await optionsCore.getOrder(orderId);
      expect(updated.status).to.equal(6); // PENDING_SETTLEMENT
      expect(updated.lastFeedPrice).to.equal(exercisedOrder.lastFeedPrice);
      expect(updated.settledAt).to.be.gt(0);
    });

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

    it("emits margin records for both sides on final feed timeout", async function () {
      const orderId = await createMatchedOrder();
      await moveToLive(orderId);

      const buyerExtraMargin = ethers.parseEther("300");
      await settlement.connect(buyer).addBuyerMargin(orderId, buyerExtraMargin);
      const order = await optionsCore.getOrder(orderId);

      await time.increaseTo(Number(order.expiryTimestamp) + 601);

      const tx = await settlement.cancelOrderDueFinalFeedTimeout(orderId);
      const receipt = await tx.wait();
      const marginEvents = receipt.logs
        .map((log: any) => {
          try {
            return settlement.interface.parseLog(log);
          } catch {
            return null;
          }
        })
        .filter((event: any) => event?.name === "MarginChanged");

      const hasSellerRecord = marginEvents.some((event: any) =>
        event.args.orderId === BigInt(orderId) &&
        event.args.seller === seller.address &&
        event.args.oldAmount === order.currentMargin &&
        event.args.newAmount === 0n &&
        event.args.changeType === "fto"
      );
      const hasBuyerRecord = marginEvents.some((event: any) =>
        event.args.orderId === BigInt(orderId) &&
        event.args.seller === buyer.address &&
        event.args.oldAmount === order.buyerCurrentMargin &&
        event.args.newAmount === 0n &&
        event.args.changeType === "bfto"
      );

      expect(hasSellerRecord).to.equal(true);
      expect(hasBuyerRecord).to.equal(true);
    });
  });
});
