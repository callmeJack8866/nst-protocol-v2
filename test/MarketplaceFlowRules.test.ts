import { expect } from "chai";
import { ethers, upgrades } from "hardhat";
import { time } from "@nomicfoundation/hardhat-toolbox/network-helpers";

describe("NST marketplace flow rules", function () {
  async function deployFixture() {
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

    for (const module of [buyerRFQModule, sellerOrderModule, quoteModule, feedModule, optionsCore]) {
      await orderBook.grantRole(WRITER_ROLE, await module.getAddress());
    }
    for (const module of [buyerRFQModule, sellerOrderModule, quoteModule, feedModule]) {
      await module.grantRole(CORE_ROLE, await optionsCore.getAddress());
    }
    for (const module of [buyerRFQModule, sellerOrderModule, quoteModule]) {
      await vaultManager.grantRole(VAULT_OPERATOR_ROLE, await module.getAddress());
    }

    const mintAmount = ethers.parseEther("1000000");
    for (const actor of [buyer, seller, seller2, seller3, seller4, seller5, seller6]) {
      await usdt.mint(actor.address, mintAmount);
      await usdt.connect(actor).approve(await vaultManager.getAddress(), mintAmount);
    }

    return { admin, buyer, seller, seller2, seller3, seller4, seller5, seller6, usdt, config, orderBook, optionsCore };
  }

  async function createBuyerRFQ(fixture: Awaited<ReturnType<typeof deployFixture>>) {
    const expiry = (await time.latest()) + 30 * 86400;
    await fixture.optionsCore.connect(fixture.buyer).createBuyerRFQ(
      "Bitcoin",
      "BTC",
      "Crypto",
      "Global",
      "65000",
      0,
      ethers.parseEther("10000"),
      expiry,
      500,
      0,
      0,
      0,
      1000,
      await fixture.usdt.getAddress(),
      0,
      0,
      ethers.ZeroAddress,
      86400,
      7200,
      false,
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
      false,
      1,
      0
    );
    return Number(await fixture.optionsCore.nextOrderId()) - 1;
  }

  it("defaults RFQ validity to 60 minutes", async function () {
    const { config } = await deployFixture();
    expect(await config.rfqValidityPeriod()).to.equal(60 * 60);
  });

  it("rejects new quotes after the buyer RFQ listing window expires", async function () {
    const fixture = await deployFixture();
    const orderId = await createBuyerRFQ(fixture);

    await time.increase(60 * 60 + 1);

    await expect(
      fixture.optionsCore.connect(fixture.seller).submitQuote(orderId, 400, 1500, 0, 0, 0, 3, 10)
    ).to.be.revertedWithCustomError(fixture.optionsCore, "OrderExpired");
  });

  it("keeps accepted quotes tradable until RFQ expiry and rejects acceptance after expiry", async function () {
    const fixture = await deployFixture();
    const orderId = await createBuyerRFQ(fixture);

    await fixture.optionsCore.connect(fixture.seller).submitQuote(orderId, 400, 1500, 0, 0, 0, 3, 10);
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
      await fixture.optionsCore.connect(signer).submitQuote(orderId, 400, 1500, 0, 0, 0, 3, 10);
    }

    await expect(
      fixture.optionsCore.connect(fixture.seller6).submitQuote(orderId, 400, 1500, 0, 0, 0, 3, 10)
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

    await fixture.optionsCore.connect(fixture.seller).submitQuote(orderId, 400, 1500, 0, 0, 0, 3, 10);

    await expect(
      fixture.optionsCore.connect(fixture.seller).submitQuote(orderId, 390, 1500, 0, 0, 0, 3, 10)
    ).to.be.revertedWithCustomError(fixture.optionsCore, "SellerAlreadyQuotedThisRFQ");
  });

  it("lets the buyer reject a quote and refunds the seller margin", async function () {
    const fixture = await deployFixture();
    const orderId = await createBuyerRFQ(fixture);

    await fixture.optionsCore.connect(fixture.seller).submitQuote(orderId, 400, 1500, 0, 0, 0, 3, 10);
    const before = await fixture.usdt.balanceOf(fixture.seller.address);

    await fixture.optionsCore.connect(fixture.buyer).rejectQuote(1);

    const quote = await fixture.orderBook.getQuote(1);
    expect(quote.status).to.equal(2);
    expect(await fixture.usdt.balanceOf(fixture.seller.address)).to.equal(before + ethers.parseEther("1500"));
  });

  it("auto cancels a buyer RFQ after five seller quotes are rejected", async function () {
    const fixture = await deployFixture();
    const orderId = await createBuyerRFQ(fixture);

    for (const signer of [fixture.seller, fixture.seller2, fixture.seller3, fixture.seller4, fixture.seller5]) {
      await fixture.optionsCore.connect(signer).submitQuote(orderId, 400, 1500, 0, 0, 0, 3, 10);
    }

    for (let quoteId = 1; quoteId <= 5; quoteId++) {
      await fixture.optionsCore.connect(fixture.buyer).rejectQuote(quoteId);
    }

    const order = await fixture.orderBook.getOrder(orderId);
    expect(order.status).to.equal(10);
    expect(order.buyerPremiumReserve).to.equal(0);
  });

  it("rejects accepting expired public seller orders", async function () {
    const fixture = await deployFixture();
    const orderId = await createSellerOrder(fixture);

    await time.increase(60 * 60 + 1);

    await expect(
      fixture.optionsCore.connect(fixture.buyer).acceptSellerOrder(orderId)
    ).to.be.revertedWithCustomError(fixture.optionsCore, "OrderExpired");
  });
});
