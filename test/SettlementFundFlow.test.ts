/**
 * @title 结算与资金流验证测试
 * @notice 覆盖取消/退款/结算/仲裁场景的真实 USDT 余额变化
 * @dev 对照实施方案 §6.3, §6.4, §6.5, §12.4, §15.2, §15.4
 */
import { expect } from "chai";
import { ethers, upgrades } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";

describe("SettlementFundFlow", function () {

  let config: any, vaultManager: any, optionsCore: any, settlement: any;
  let usdt: any;
  let admin: any, buyer: any, seller: any, feeder: any;

  const NOTIONAL = ethers.parseEther("10000");
  const PREMIUM_RATE = 200;  // 2% => premiumAmount = 200U
  const MARGIN_RATE = 1000;  // 10% => marginAmount = 1000U
  const MIN_MARGIN_RATE = 1000; // 10% (must >= config.minMarginRate=1000)
  const CREATION_FEE = ethers.parseEther("1");
  const HUGE = ethers.parseEther("1000000");

  async function deployFixture() {
    [admin, buyer, seller, feeder] = await ethers.getSigners();

    const Config = await ethers.getContractFactory("Config");
    config = await upgrades.deployProxy(Config, [admin.address], { kind: "uups" });

    await config.waitForDeployment();

    const MockERC20 = await ethers.getContractFactory("MockERC20");
    usdt = await MockERC20.deploy("USDT", "USDT", 18);
    await usdt.waitForDeployment();

    await usdt.mint(buyer.address, HUGE);
    await usdt.mint(seller.address, HUGE);
    await usdt.mint(admin.address, HUGE);

    const VaultManager = await ethers.getContractFactory("VaultManager");
    vaultManager = await upgrades.deployProxy(VaultManager, [await config.getAddress(), admin.address], { kind: "uups" });

    await vaultManager.waitForDeployment();

    const OptionsCore = await ethers.getContractFactory("OptionsCore");
    optionsCore = await upgrades.deployProxy(OptionsCore, [
      await config.getAddress(),
      await vaultManager.getAddress(),
      ethers.ZeroAddress,
      await usdt.getAddress(),
      admin.address
    ], { kind: "uups" });

    await optionsCore.waitForDeployment();

    const OptionsSettlement = await ethers.getContractFactory("OptionsSettlement");
    settlement = await upgrades.deployProxy(OptionsSettlement, [
      await optionsCore.getAddress(),
      await config.getAddress(),
      await vaultManager.getAddress(),
      await usdt.getAddress(),
      admin.address
    ], { kind: "uups" });

    await settlement.waitForDeployment();

    const SETTLEMENT_ROLE = ethers.keccak256(ethers.toUtf8Bytes("SETTLEMENT_ROLE"));
    await optionsCore.grantRole(SETTLEMENT_ROLE, await settlement.getAddress());

    const VAULT_OP = ethers.keccak256(ethers.toUtf8Bytes("VAULT_OPERATOR_ROLE"));
    await vaultManager.grantRole(VAULT_OP, await optionsCore.getAddress());
    await vaultManager.grantRole(VAULT_OP, await settlement.getAddress());

    // 设置 Config 中 USDT 地址（transferReward 需要）
    await config.setUsdtAddress(await usdt.getAddress());

    const vm = await vaultManager.getAddress();
    const oc = await optionsCore.getAddress();
    const st = await settlement.getAddress();
    await usdt.connect(buyer).approve(vm, HUGE);
    await usdt.connect(seller).approve(vm, HUGE);
    await usdt.connect(buyer).approve(oc, HUGE);
    await usdt.connect(seller).approve(oc, HUGE);
    await usdt.connect(buyer).approve(st, HUGE);
    await usdt.connect(seller).approve(st, HUGE);
    await usdt.connect(admin).approve(vm, HUGE);

    return { config, vaultManager, optionsCore, settlement, usdt, admin, buyer, seller };
  }

  /** 创建 BuyerRFQ → submitQuote → acceptQuote 完整链路 */
  async function createMatchedOrder() {
    await deployFixture();

    const expiryTs = (await time.latest()) + 86400 * 30;

    // createBuyerRFQ(
    //   underlyingName, underlyingCode, market, country, refPrice,
    //   direction, notionalUSDT, expiryTimestamp, maxPremiumRate,
            0,
    //   minMarginRate, acceptedSellerType, designatedSeller,
    //   arbitrationWindow, marginCallDeadline, dividendAdjustment,
    //   liquidationRule, consecutiveDays, dailyLimitPercent, feedRule
    // )
    await optionsCore.connect(buyer).createBuyerRFQ(
      "Gold",          // underlyingName
      "XAUUSD",        // underlyingCode
      "Commodity",     // market
      "Global",        // country
      "2000",          // refPrice
      0,               // direction: Call
      NOTIONAL,        // notionalUSDT: 10000U
      expiryTs,        // expiryTimestamp
      200,
            0,             // maxPremiumRate: 2%
      MIN_MARGIN_RATE, // minMarginRate: 10%
      0,               // sellerType: Free
      ethers.ZeroAddress, // designatedSeller
      86400,           // arbitrationWindow: 24h
      43200,           // marginCallDeadline: 12h
      false,           // dividendAdjustment
      0,               // liquidationRule: NoLiquidation
      3,               // consecutiveDays
      0,               // dailyLimitPercent
      0                // feedRule: NormalFeed
    );

    // submitQuote(orderId, premiumRate, marginRate, liquidationRule, consecutiveDays, dailyLimitPercent)
    // marginRate=1000 => marginAmount = 10000 * 1000 / 10000 = 1000U
    await optionsCore.connect(seller).submitQuote(
      1,              // orderId
      PREMIUM_RATE,   // premiumRate: 2%
      MARGIN_RATE,    // marginRate: 10% (basis points)
      0,              // liquidationRule
      3,              // consecutiveDays
      0               // dailyLimitPercent
    );

    // acceptQuote(quoteId)
    await optionsCore.connect(buyer).acceptQuote(1);

    return 1; // orderId
  }

  // ==================== 取消场景 ====================

  describe("RFQ 超时取消", function () {
    it("RFQ 超时后取消，建仓费不退还", async function () {
      await deployFixture();
      const buyerBefore = await usdt.balanceOf(buyer.address);

      await optionsCore.connect(buyer).createBuyerRFQ(
        "Gold", "XAUUSD", "Commodity", "Global", "2000",
        0, NOTIONAL, (await time.latest()) + 86400 * 30, 200,
            0,
        MIN_MARGIN_RATE, 0, ethers.ZeroAddress, 86400, 43200, false, 0, 3, 0, 0
      );

      const buyerAfterCreate = await usdt.balanceOf(buyer.address);
      expect(buyerBefore - buyerAfterCreate).to.equal(CREATION_FEE);

      await time.increase(2 * 3600 + 1);
      await optionsCore.cancelRFQDueToTimeout(1);

      const order = await optionsCore.getOrder(1);
      expect(order.status).to.equal(10); // CANCELLED (enum index 10)

      const buyerAfterCancel = await usdt.balanceOf(buyer.address);
      expect(buyerAfterCancel).to.equal(buyerAfterCreate);
    });
  });

  describe("买方主动取消 RFQ", function () {
    it("QUOTING 状态下取消，退还卖方报价保证金", async function () {
      await deployFixture();

      await optionsCore.connect(buyer).createBuyerRFQ(
        "Gold", "XAUUSD", "Commodity", "Global", "2000",
        0, NOTIONAL, (await time.latest()) + 86400 * 30, 200,
            0,
        MIN_MARGIN_RATE, 0, ethers.ZeroAddress, 86400, 43200, false, 0, 3, 0, 0
      );

      const sellerBefore = await usdt.balanceOf(seller.address);
      // marginRate=1000 => marginAmount = 10000 * 1000 / 10000 = 1000U
      await optionsCore.connect(seller).submitQuote(1, 200, MARGIN_RATE, 0, 3, 0);
      const marginAmount = ethers.parseEther("1000");
      const sellerAfterQuote = await usdt.balanceOf(seller.address);
      expect(sellerBefore - sellerAfterQuote).to.equal(marginAmount);

      await optionsCore.connect(buyer).cancelRFQ(1);
      const sellerAfterCancel = await usdt.balanceOf(seller.address);
      expect(sellerAfterCancel).to.equal(sellerBefore);
    });
  });

  describe("初始喂价超时取消", function () {
    it("10 分钟超时：卖方扣违约金 5%，买方退权利金", async function () {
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

      // 买方收回权利金
      expect(buyerAfter - buyerBefore).to.equal(premiumAmount);

      // 卖方：保证金 - 5% 违约金
      const penaltyAmount = currentMargin * BigInt(500) / BigInt(10000);
      const sellerRefund = currentMargin - penaltyAmount;
      expect(sellerAfter - sellerBefore).to.equal(sellerRefund);
    });
  });

  // ==================== 结算场景 ====================

  describe("正常结算 — 买方盈利（不穿仓上限）", function () {
    it("买方盈利 = min(计算盈利, 卖方保证金)", async function () {
      const orderId = await createMatchedOrder();

      const FEED_PROTOCOL_ROLE = ethers.keccak256(ethers.toUtf8Bytes("FEED_PROTOCOL_ROLE"));
      await optionsCore.grantRole(FEED_PROTOCOL_ROLE, admin.address);

      const strikePrice = ethers.parseEther("2000");
      await optionsCore.connect(admin).processFeedCallback(orderId, 0, strikePrice);

      let order = await optionsCore.getOrder(orderId);
      expect(order.status).to.equal(4); // LIVE

      await time.increase(86400 + 1);
      await settlement.connect(buyer).earlyExercise(orderId);

      // 终轮喂价：2200U → 涨10%
      const finalPrice = ethers.parseEther("2200");
      await optionsCore.connect(admin).processFeedCallback(orderId, 2, finalPrice);

      order = await optionsCore.getOrder(orderId);
      expect(order.status).to.equal(6); // PENDING_SETTLEMENT

      const buyerBefore = await usdt.balanceOf(buyer.address);
      const sellerBefore = await usdt.balanceOf(seller.address);

      await settlement.settle(orderId);

      const buyerAfter = await usdt.balanceOf(buyer.address);
      const sellerAfter = await usdt.balanceOf(seller.address);

      // buyerProfit = (2200-2000)*10000/2000 = 1000U
      // min(1000, 1000) = 1000U → 卖方得 0
      const expectedBuyerProfit = ethers.parseEther("1000");
      expect(buyerAfter - buyerBefore).to.equal(expectedBuyerProfit);
      expect(sellerAfter - sellerBefore).to.equal(BigInt(0));
    });
  });

  describe("正常结算 — 买方亏损不追加", function () {
    it("价格下跌，买方 payout=0，卖方拿全部保证金", async function () {
      const orderId = await createMatchedOrder();

      const FEED_PROTOCOL_ROLE = ethers.keccak256(ethers.toUtf8Bytes("FEED_PROTOCOL_ROLE"));
      await optionsCore.grantRole(FEED_PROTOCOL_ROLE, admin.address);

      await optionsCore.connect(admin).processFeedCallback(orderId, 0, ethers.parseEther("2000"));

      await time.increase(86400 + 1);
      await settlement.connect(buyer).earlyExercise(orderId);

      await optionsCore.connect(admin).processFeedCallback(orderId, 2, ethers.parseEther("1800"));

      const order = await optionsCore.getOrder(orderId);
      const currentMargin = order.currentMargin;

      const buyerBefore = await usdt.balanceOf(buyer.address);
      const sellerBefore = await usdt.balanceOf(seller.address);

      await settlement.settle(orderId);

      const buyerAfter = await usdt.balanceOf(buyer.address);
      const sellerAfter = await usdt.balanceOf(seller.address);

      expect(buyerAfter - buyerBefore).to.equal(BigInt(0));
      expect(sellerAfter - sellerBefore).to.equal(currentMargin);
    });
  });

  // ==================== 仲裁场景 ====================

  describe("仲裁 — 30U 费用 + 一次定论", function () {
    it("发起(30U) → 解决 → SETTLED，不可再次仲裁", async function () {
      const orderId = await createMatchedOrder();

      const FEED_PROTOCOL_ROLE = ethers.keccak256(ethers.toUtf8Bytes("FEED_PROTOCOL_ROLE"));
      await optionsCore.grantRole(FEED_PROTOCOL_ROLE, admin.address);

      await optionsCore.connect(admin).processFeedCallback(orderId, 0, ethers.parseEther("2000"));

      await time.increase(86400 + 1);
      await settlement.connect(buyer).earlyExercise(orderId);

      await optionsCore.connect(admin).processFeedCallback(orderId, 2, ethers.parseEther("2100"));

      const buyerBefore = await usdt.balanceOf(buyer.address);

      // 发起仲裁 — 30U
      await settlement.connect(buyer).initiateArbitration(orderId);

      const buyerAfterArb = await usdt.balanceOf(buyer.address);
      expect(buyerBefore - buyerAfterArb).to.equal(ethers.parseEther("30"));

      let order = await optionsCore.getOrder(orderId);
      expect(order.status).to.equal(7); // ARBITRATION

      // 解决仲裁（改判 2150U — H1 硬编码已修复，现在可以验证完整改判+奖励路径）
      // 需要利润池有余额来发放 11U 奖励（仲裁费 30U 已进入利润池）
      const buyerBeforeResolve = await usdt.balanceOf(buyer.address);
      await settlement.connect(admin).resolveArbitration(orderId, ethers.parseEther("2150"), [feeder.address]);
      // 仲裁成功奖励 11U 已发放给 buyer（仲裁发起人）
      const buyerAfterResolve = await usdt.balanceOf(buyer.address);
      // buyer 应该收到 11U 奖励 + 结算 payout
      expect(buyerAfterResolve).to.be.gt(buyerBeforeResolve);

      order = await optionsCore.getOrder(orderId);
      expect(order.status).to.equal(8); // SETTLED

      // 不可再次仲裁
      await expect(
        settlement.connect(buyer).initiateArbitration(orderId)
      ).to.be.revertedWithCustomError(settlement, "CannotInitiateArbitration");
    });
  });

  describe("仲裁窗口校验", function () {
    it("仲裁窗口过期后不可发起", async function () {
      const orderId = await createMatchedOrder();

      const FEED_PROTOCOL_ROLE = ethers.keccak256(ethers.toUtf8Bytes("FEED_PROTOCOL_ROLE"));
      await optionsCore.grantRole(FEED_PROTOCOL_ROLE, admin.address);

      await optionsCore.connect(admin).processFeedCallback(orderId, 0, ethers.parseEther("2000"));
      await time.increase(86400 + 1);
      await settlement.connect(buyer).earlyExercise(orderId);
      await optionsCore.connect(admin).processFeedCallback(orderId, 2, ethers.parseEther("2100"));

      // 超过 24h 仲裁窗口
      await time.increase(86401);

      await expect(
        settlement.connect(buyer).initiateArbitration(orderId)
      ).to.be.revertedWithCustomError(settlement, "ArbitrationWindowClosed");
    });
  });

  // ==================== 终轮喂价超时 ====================

  describe("终轮喂价超时 — 全额退还", function () {
    it("终轮超时：买方退权利金，卖方退全部保证金", async function () {
      const orderId = await createMatchedOrder();

      const FEED_PROTOCOL_ROLE = ethers.keccak256(ethers.toUtf8Bytes("FEED_PROTOCOL_ROLE"));
      await optionsCore.grantRole(FEED_PROTOCOL_ROLE, admin.address);

      await optionsCore.connect(admin).processFeedCallback(orderId, 0, ethers.parseEther("2000"));

      let order = await optionsCore.getOrder(orderId);
      const premiumAmount = order.premiumAmount;
      const currentMargin = order.currentMargin;

      // 跳到 expiry + closingFeedDeadline(10min) + 1s
      const expiryTs = Number(order.expiryTimestamp);
      await time.increaseTo(expiryTs + 601);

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
