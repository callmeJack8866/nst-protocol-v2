import { expect } from "chai";
import { getQuoteModuleFactory } from './quoteModuleFactory';
import { ethers, upgrades } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";

describe("SeatSellerFundFlow", function () {
  const HUGE = ethers.parseEther("1000000");
  const NOTIONAL = ethers.parseEther("10000");
  const SEAT_DEPOSIT = ethers.parseEther("5000");

  async function deployFixture() {
    const [admin, buyer, seller, receivingWallet] = await ethers.getSigners();

    const MockERC20 = await ethers.getContractFactory("MockERC20");
    const usdt = await MockERC20.deploy("USDT", "USDT", 18);
    await usdt.waitForDeployment();

    for (const account of [admin, buyer, seller, receivingWallet]) {
      await usdt.mint(account.address, HUGE);
    }

    const Config = await ethers.getContractFactory("Config");
    const config = await upgrades.deployProxy(Config, [admin.address], { kind: "uups" });
    await config.waitForDeployment();
    await config.connect(admin).setUsdtAddress(await usdt.getAddress());

    const VaultManager = await ethers.getContractFactory("VaultManager");
    const vaultManager = await upgrades.deployProxy(VaultManager, [await config.getAddress(), admin.address], { kind: "uups" });
    await vaultManager.waitForDeployment();

    const OrderBook = await ethers.getContractFactory("OrderBook");
    const orderBook = await upgrades.deployProxy(OrderBook, [admin.address], { kind: "uups" });
    await orderBook.waitForDeployment();

    const SeatManager = await ethers.getContractFactory("SeatManager");
    const seatManager = await upgrades.deployProxy(SeatManager, [
      await config.getAddress(),
      await usdt.getAddress(),
      ethers.ZeroAddress,
      admin.address,
    ], { kind: "uups" });
    await seatManager.waitForDeployment();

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
      await seatManager.getAddress(),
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

    const OptionsSettlement = await ethers.getContractFactory("OptionsSettlement");
    const settlement = await upgrades.deployProxy(OptionsSettlement, [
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
    await settlement.connect(admin).setSeatManager(await seatManager.getAddress());
    await seatManager.connect(admin).grantOptionsCoreRole(await quoteModule.getAddress());
    await seatManager.connect(admin).grantOptionsCoreRole(await settlement.getAddress());

    const vm = await vaultManager.getAddress();
    const seatManagerAddress = await seatManager.getAddress();
    for (const account of [admin, buyer, seller, receivingWallet]) {
      await usdt.connect(account).approve(vm, HUGE);
    }
    await usdt.connect(seller).approve(seatManagerAddress, HUGE);

    return { usdt, config, vaultManager, orderBook, optionsCore, settlement, seatManager, admin, buyer, seller, receivingWallet };
  }

  async function createSeatRfq(fixture: Awaited<ReturnType<typeof deployFixture>>, notional = NOTIONAL) {
    const expiryTs = (await time.latest()) + 86400 * 30;
    await fixture.optionsCore.connect(fixture.buyer).createBuyerRFQ(
      "Gold",
      "XAUUSD",
      "Commodity",
      "Global",
      "2000",
      0,
      notional,
      expiryTs,
      200,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      1000,
      0,
      43200,
      0,
      0,
      0,
      await fixture.usdt.getAddress(),
      0,
      1,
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
    return Number(await fixture.optionsCore.nextOrderId()) - 1;
  }

  async function registerSeat(fixture: Awaited<ReturnType<typeof deployFixture>>) {
    await fixture.seatManager.connect(fixture.seller).registerSeatWithWallet(fixture.receivingWallet.address, SEAT_DEPOSIT);
    await fixture.seatManager.connect(fixture.admin).setSeatRiskParams(
      fixture.seller.address,
      SEAT_DEPOSIT,
      NOTIONAL * 2n,
      NOTIONAL,
      true
    );
  }

  it("blocks seat quotes until capacity is configured and enforces single order limit", async function () {
    const fixture = await deployFixture();
    const orderId = await createSeatRfq(fixture);

    await expect(
      fixture.optionsCore.connect(fixture.seller).submitQuote(orderId, 100, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0)
    ).to.be.reverted;

    await registerSeat(fixture);
    expect(await fixture.seatManager.canTakeOrder(fixture.seller.address, NOTIONAL)).to.equal(true);
    expect(await fixture.seatManager.canTakeOrder(fixture.seller.address, NOTIONAL + 1n)).to.equal(false);
  });

  it("occupies seat exposure only after acceptance and releases it after topped-up settlement", async function () {
    const fixture = await deployFixture();
    await registerSeat(fixture);
    const orderId = await createSeatRfq(fixture);

    const sellerBeforeQuote = await fixture.usdt.balanceOf(fixture.seller.address);
    await fixture.optionsCore.connect(fixture.seller).submitQuote(orderId, 100, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0);
    expect(await fixture.usdt.balanceOf(fixture.seller.address)).to.equal(sellerBeforeQuote - ethers.parseEther("1"));
    expect((await fixture.seatManager.getSeat(fixture.seller.address)).currentExposure).to.equal(0n);

    await fixture.optionsCore.connect(fixture.buyer).acceptQuote(1);
    expect((await fixture.seatManager.getSeat(fixture.seller.address)).currentExposure).to.equal(NOTIONAL);

    await fixture.optionsCore.connect(fixture.admin).processFeedCallback(orderId, 0, ethers.parseEther("2000"));
    await fixture.optionsCore.connect(fixture.seller).confirmTradeAfterInitialFeed(orderId);
    await time.increase(86400 + 1);
    await fixture.settlement.connect(fixture.buyer).earlyExercise(orderId);
    await fixture.optionsCore.connect(fixture.admin).processFeedCallback(orderId, 2, ethers.parseEther("2200"));

    const topUp = await fixture.settlement.getSeatSettlementTopUp(orderId);
    expect(topUp.remainingAmount).to.equal(ethers.parseEther("1000"));
    await expect(fixture.settlement.settle(orderId)).to.be.revertedWithCustomError(fixture.settlement, "SeatSettlementTopUpRequired");

    await fixture.settlement.connect(fixture.seller).topUpSeatSettlement(orderId, topUp.remainingAmount);
    expect((await fixture.settlement.getSeatSettlementTopUp(orderId)).remainingAmount).to.equal(0n);

    await fixture.settlement.settle(orderId);
    const seat = await fixture.seatManager.getSeat(fixture.seller.address);
    expect(seat.currentExposure).to.equal(0n);
  });
});
