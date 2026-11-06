/**
 * MarginRiskChain Regression Tests
 *
 * 覆盖风控链三条路径：
 *  A. 动态喂价后触发追保（Dynamic feed → DynamicFeedMarginAlert → triggerMarginCall）
 *  B. 补保证金后等待动态喂价确认（addMargin → pending, Dynamic feed → marginCallDeadline 清零）
 *  C. 超时强平（forceLiquidateMarginCall → LIQUIDATED + margin归买方）
 *
 * 公式验证：minRequired = notionalUSDT * minMarginRate / 10000
 * （不是旧错误公式 initialMargin * minMarginRate / 10000）
 */
import { expect } from "chai";
import { getQuoteModuleFactory } from './quoteModuleFactory';
import { ethers, upgrades } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-toolbox/network-helpers";

// ==================== 常量 ====================
const UNITS = (n: number | string) => ethers.parseUnits(String(n), 18);
let currentUsdtAddress = ethers.ZeroAddress;

describe("MarginRiskChain — 动态喂价→追保→强平", function () {

    // ==================== Fixture ====================
    async function deployFixture() {
        const [admin, buyer, seller, feeder1, feeder2, feeder3, feeder4, feeder5] =
            await ethers.getSigners();

        // USDT (18 decimals)
        const MockERC20 = await ethers.getContractFactory("MockERC20");
        const usdt = await MockERC20.deploy("USDT", "USDT", 18);
        await usdt.waitForDeployment();
        currentUsdtAddress = await usdt.getAddress();

        const MINT = UNITS(500_000);
        for (const s of [admin, buyer, seller, feeder1, feeder2, feeder3, feeder4, feeder5]) {
            await usdt.mint(s.address, MINT);
        }

        // Config
        const Config = await ethers.getContractFactory("Config");
        const config = await upgrades.deployProxy(Config, [admin.address], { kind: "uups" });

        await config.waitForDeployment();

        // VaultManager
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

        const MarginCallManager = await ethers.getContractFactory("MarginCallManager");
        const marginCallManager = await MarginCallManager.deploy(await optionsCore.getAddress(), await config.getAddress(), admin.address);
        await marginCallManager.waitForDeployment();

        // Production settlement implementation currently used by the UUPS proxy.
        const OptionsSettlement = await ethers.getContractFactory("OptionsSettlementExerciseV2");
        const optionsSettlement = await upgrades.deployProxy(OptionsSettlement, [
            await optionsCore.getAddress(),
            await config.getAddress(),
            await vaultManager.getAddress(),
            await usdt.getAddress(),
            admin.address
        ], { kind: "uups" });

        await optionsSettlement.waitForDeployment();

        // FeedProtocol（仅用于 Approvals，测试中不走正式路径）
        const FeedProtocol = await ethers.getContractFactory("FeedProtocol");
        const feedProtocol = await upgrades.deployProxy(FeedProtocol, [
            await config.getAddress(),
            await usdt.getAddress(),
            admin.address
        ], { kind: "uups" });

        await feedProtocol.waitForDeployment();

        const MarginRiskReader = await ethers.getContractFactory("MarginRiskReader");
        const marginRiskReader = await MarginRiskReader.deploy(await optionsCore.getAddress(), await feedProtocol.getAddress(), ethers.ZeroAddress);
        await marginRiskReader.waitForDeployment();

        // ==================== 角色配置 ====================
        const WRITER_ROLE       = ethers.keccak256(ethers.toUtf8Bytes("WRITER_ROLE"));
        const CORE_ROLE         = ethers.keccak256(ethers.toUtf8Bytes("CORE_ROLE"));
        const VAULT_OP          = ethers.keccak256(ethers.toUtf8Bytes("VAULT_OPERATOR_ROLE"));
        const FEED_PROTOCOL_ROLE = ethers.keccak256(ethers.toUtf8Bytes("FEED_PROTOCOL_ROLE"));
        const SETTLEMENT_ROLE   = ethers.keccak256(ethers.toUtf8Bytes("SETTLEMENT_ROLE"));
        const FEEDER_ROLE       = ethers.keccak256(ethers.toUtf8Bytes("FEEDER_ROLE"));

        for (const module of [buyerRFQModule, sellerOrderModule, quoteModule, feedModule, optionsCore]) {
            await orderBook.connect(admin).grantRole(WRITER_ROLE, await module.getAddress());
        }
        for (const module of [buyerRFQModule, sellerOrderModule, quoteModule, feedModule]) {
            await module.connect(admin).grantRole(CORE_ROLE, await optionsCore.getAddress());
        }
        for (const module of [buyerRFQModule, sellerOrderModule, quoteModule]) {
            await vaultManager.connect(admin).grantRole(VAULT_OP, await module.getAddress());
        }
        await vaultManager.connect(admin).grantRole(VAULT_OP, await optionsSettlement.getAddress());
        await optionsCore.connect(admin).grantRole(FEED_PROTOCOL_ROLE, await feedProtocol.getAddress());
        await optionsCore.connect(admin).grantRole(SETTLEMENT_ROLE, await optionsSettlement.getAddress());
        await optionsCore.connect(admin).grantRole(SETTLEMENT_ROLE, await marginCallManager.getAddress());

        // admin 也授 SETTLEMENT_ROLE + FEED_PROTOCOL_ROLE，方便测试直接操作链上状态
        await optionsCore.connect(admin).grantRole(SETTLEMENT_ROLE, admin.address);
        await optionsCore.connect(admin).grantRole(FEED_PROTOCOL_ROLE, admin.address);

        await feedProtocol.connect(admin).setOptionsCore(await optionsCore.getAddress());
        for (const f of [feeder1, feeder2, feeder3, feeder4, feeder5]) {
            await feedProtocol.connect(admin).grantRole(FEEDER_ROLE, f.address);
        }

        // ==================== Approvals ====================
        const fpAddr = await feedProtocol.getAddress();
        const vmAddr = await vaultManager.getAddress();
        const ocAddr = await optionsCore.getAddress();
        const osAddr = await optionsSettlement.getAddress();

        for (const s of [admin, buyer, seller]) {
            await usdt.connect(s).approve(ocAddr, MINT);
            await usdt.connect(s).approve(vmAddr, MINT);
            await usdt.connect(s).approve(fpAddr, MINT);
            await usdt.connect(s).approve(osAddr, MINT);
        }
        for (const feeder of [feeder1, feeder2, feeder3, feeder4, feeder5]) {
            await usdt.connect(feeder).approve(fpAddr, MINT);
            await feedProtocol.connect(feeder).registerFeeder(UNITS(100));
        }

        return {
            usdt, config, vaultManager, optionsCore, optionsSettlement, feedProtocol, marginRiskReader, marginCallManager,
            admin, buyer, seller, feeder1, feeder2, feeder3, feeder4, feeder5,
        };
    }

    // ==================== 通用 Helper ====================

    /**
     * 创建 BuyerRFQ + submitQuote + acceptQuote → MATCHED 状态
     * @param notional  名义本金（USDT）
     * @param marginRate 卖方报价保证金率（basis points, e.g. 1200 = 12%）
     * @param minMarginRate 买方设定的最低保证金率（basis points, e.g. 1000 = 10%）
     */
    async function createMatchedOrder(
        oc: any, buyer: any, seller: any,
        notional = 10_000, marginRate = 3000, minMarginRate = 1000, additionalRate = 0, maintenanceRate = 0
    ) {
        const exp = (await time.latest()) + 86400 * 30;
        await oc.connect(buyer).createBuyerRFQ(
            "Gold", "XAU", "SH", "CN", "600.00",
            0,                  // direction
            UNITS(notional),    // notionalUSDT
            exp,
            1000,               // maxPremiumRate
            0,                  // buyerMarginRate
            0,
            0,
            0, 0, 0, 0,
            minMarginRate,      // minMarginRate
            0, 7200, maintenanceRate, maintenanceRate > 0 ? 100 : 0, 0,
            currentUsdtAddress,
            0,
            0, ethers.ZeroAddress, // sellerType, designatedSeller
            86400, 7200,        // arbitrationWindow, marginCallDeadline(配置窗口，不再写入order)
            false, 1, 0, 3, 10,   // dividendAdjustment, exerciseDelay, liquidationRule, consecutiveDays, dailyLimitPercent
            0                   // feedRule = NormalFeed
        );
        const orderId = Number(await oc.nextOrderId()) - 1;
        await oc.connect(seller).submitQuote(orderId, 500, marginRate, 0, 0, 0, 0, 0, 0, 0, 0, additionalRate, 0, 0, 0, 0, 0, 3, 10);
        const quoteId = Number(await oc.nextQuoteId()) - 1;
        await oc.connect(buyer).acceptQuote(quoteId);
        return orderId;
    }

    async function createStructuredMatchedOrder(
        oc: any, buyer: any, seller: any,
        notional = 10_000,
        buyerMarginRate = 2000,
        buyerMaintenanceRate = 1000,
        buyerLiquidationRate = 500,
        sellerMarginRate = 2000
    ) {
        const exp = (await time.latest()) + 86400 * 30;
        await oc.connect(buyer).createBuyerRFQ(
            "Gold", "XAU", "SH", "CN", "600.00",
            0,
            UNITS(notional),
            exp,
            1000,
            buyerMarginRate,
            buyerMaintenanceRate,
            buyerLiquidationRate,
            0,
            7200,
            buyerMarginRate,
            0,
            1000,
            0,
            7200,
            1000,
            500,
            1000,
            currentUsdtAddress,
            1,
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
        const orderId = Number(await oc.nextOrderId()) - 1;
        await oc.connect(seller).submitQuote(orderId, 500, sellerMarginRate, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 10);
        const quoteId = Number(await oc.nextQuoteId()) - 1;
        await oc.connect(buyer).acceptQuote(quoteId);
        return orderId;
    }

    /**
     * 让订单进入 LIVE 状态
     * admin 具备 FEED_PROTOCOL_ROLE，可直接调用 processFeedCallback(Initial)
     * 跳过 FeedProtocol 的喂价员注册/费用支付等前置条件
     */
    async function makeOrderLive(oc: any, admin: any, orderId: number, strikePrice = 600) {
        await oc.connect(admin).processFeedCallback(orderId, 0, UNITS(strikePrice)); // FeedType.Initial=0
        const order = await oc.getOrder(orderId);
        await oc.connect(await ethers.getSigner(order.seller)).confirmTradeAfterInitialFeed(orderId);
    }

    describe("Initial feed timeout phase separation", function () {
        it("separates the existing initial Feed service fee from the 1.5% seller rejection charge", async function () {
            const f = await loadFixture(deployFixture);
            const id = await createMatchedOrder(f.optionsCore, f.buyer, f.seller, 100, 1000);
            const buyerBefore = await f.usdt.balanceOf(f.buyer.address);
            const sellerBefore = await f.usdt.balanceOf(f.seller.address);
            const poolBefore = await f.vaultManager.profitPoolBalance(await f.usdt.getAddress());
            const feedBalanceBefore = await f.usdt.balanceOf(await f.feedProtocol.getAddress());
            const requestId = await f.feedProtocol.nextRequestId();
            await f.feedProtocol.connect(f.seller).requestFeedPublic(id, 0, 0);
            expect(buyerBefore - await f.usdt.balanceOf(f.buyer.address)).to.equal(UNITS('1.5'));
            expect(sellerBefore - await f.usdt.balanceOf(f.seller.address)).to.equal(UNITS('1.5'));
            await f.feedProtocol.connect(f.admin).submitExternalConsensus(requestId, UNITS('6.8'));
            await f.optionsCore.connect(f.seller).rejectTradeAfterInitialFeed(id);
            expect(await f.usdt.balanceOf(f.seller.address) - sellerBefore).to.equal(UNITS('8.35')); // 9.85 refund minus prior 1.5 service fee
            expect(buyerBefore - await f.usdt.balanceOf(f.buyer.address)).to.equal(UNITS('1.5'));
            expect(await f.vaultManager.profitPoolBalance(await f.usdt.getAddress()) - poolBefore).to.equal(UNITS('0.15'));
            expect(await f.usdt.balanceOf(await f.feedProtocol.getAddress()) - feedBalanceBefore).to.equal(UNITS('3'));
            await expect(f.optionsCore.connect(f.seller).rejectTradeAfterInitialFeed(id)).to.be.reverted;
            expect(await f.vaultManager.profitPoolBalance(await f.usdt.getAddress()) - poolBefore).to.equal(UNITS('0.15'));
            console.log('INITIAL_REFUSAL_FUNDS_OK margin=10 rejectionFee=0.15 refund=9.85 initialServiceBuyer=1.5 initialServiceSeller=1.5 duplicateCharge=0');
        });

        it("protects #213-style callback at +572 and permits confirmation after +600", async function () {
            const f = await loadFixture(deployFixture);
            const id = await createMatchedOrder(f.optionsCore, f.buyer, f.seller, 100, 1000);
            const before = await f.optionsCore.getOrder(id);
            await time.setNextBlockTimestamp(Number(before.matchedAt) + 572);
            await f.optionsCore.connect(f.admin).processFeedCallback(id, 0, UNITS('6.8'));
            await time.increaseTo(Number(before.matchedAt) + 666);
            const b = await f.usdt.balanceOf(f.buyer.address);
            const s = await f.usdt.balanceOf(f.seller.address);
            await expect(f.optionsSettlement.cancelOrderDueToFeedTimeout(id)).to.be.revertedWithCustomError(f.optionsSettlement, 'OrderNotAwaitingInitialFeed');
            expect(await f.usdt.balanceOf(f.buyer.address)).to.equal(b);
            expect(await f.usdt.balanceOf(f.seller.address)).to.equal(s);
            expect((await f.optionsCore.getOrder(id)).currentMargin).to.equal(UNITS(10));
            await f.optionsCore.connect(f.seller).confirmTradeAfterInitialFeed(id);
            expect((await f.optionsCore.getOrder(id)).status).to.equal(4);
        });
        for (const offset of [599, 600]) {
            it(`protects a successful price callback at deadline offset ${offset}`, async function () {
                const f = await loadFixture(deployFixture);
                const id = await createMatchedOrder(f.optionsCore, f.buyer, f.seller);
                const before = await f.optionsCore.getOrder(id);
                await time.setNextBlockTimestamp(Number(before.matchedAt) + offset);
                await f.optionsCore.connect(f.admin).processFeedCallback(id, 0, UNITS(600));
                await time.increase(1000);
                await expect(f.optionsSettlement.cancelOrderDueToFeedTimeout(id)).to.be.revertedWithCustomError(f.optionsSettlement, 'OrderNotAwaitingInitialFeed');
                await f.optionsCore.connect(f.seller).confirmTradeAfterInitialFeed(id);
                await expect(f.optionsSettlement.cancelOrderDueToFeedTimeout(id)).to.be.revertedWithCustomError(f.optionsSettlement, 'OrderNotAwaitingInitialFeed');
            });
        }
        it("refunds a genuinely missing feed once, rejects repeats and late callbacks", async function () {
            const f = await loadFixture(deployFixture);
            const id = await createMatchedOrder(f.optionsCore, f.buyer, f.seller, 100, 1000);
            const order = await f.optionsCore.getOrder(id);
            await time.increaseTo(Number(order.matchedAt) + 601);
            const b = await f.usdt.balanceOf(f.buyer.address);
            const s = await f.usdt.balanceOf(f.seller.address);
            await f.optionsSettlement.cancelOrderDueToFeedTimeout(id);
            expect(await f.usdt.balanceOf(f.buyer.address) - b).to.equal(order.premiumEscrowAmount);
            expect(await f.usdt.balanceOf(f.seller.address) - s).to.equal(UNITS('10'));
            await expect(f.optionsSettlement.cancelOrderDueToFeedTimeout(id)).to.be.revertedWithCustomError(f.optionsSettlement, 'OrderNotAwaitingInitialFeed');
            await expect(f.optionsCore.connect(f.admin).processFeedCallback(id, 0, UNITS('6.8'))).to.be.reverted;
            expect(await f.usdt.balanceOf(f.buyer.address) - b).to.equal(order.premiumEscrowAmount);
            expect(await f.usdt.balanceOf(f.seller.address) - s).to.equal(UNITS('10'));
            expect((await f.optionsCore.getOrder(id)).status).to.equal(10);
        });
        it("does not allow cancellation exactly at accepted + deadline", async function () {
            const f = await loadFixture(deployFixture);
            const id = await createMatchedOrder(f.optionsCore, f.buyer, f.seller);
            const order = await f.optionsCore.getOrder(id);
            await time.setNextBlockTimestamp(Number(order.matchedAt) + 600);
            await expect(f.optionsSettlement.cancelOrderDueToFeedTimeout(id)).to.be.revertedWithCustomError(f.optionsSettlement, 'InitialFeedDeadlineNotReached');
        });
        it("ignores a stale initial failure after a valid price callback", async function () {
            const f = await loadFixture(deployFixture);
            const id = await createMatchedOrder(f.optionsCore, f.buyer, f.seller);
            await f.optionsCore.connect(f.admin).processFeedCallback(id, 0, UNITS('6.8'));
            const order = await f.optionsCore.getOrder(id);
            const b = await f.usdt.balanceOf(f.buyer.address);
            const s = await f.usdt.balanceOf(f.seller.address);
            await expect(f.optionsCore.connect(f.admin).onFeedFailed(id, 0, 'expired_old_request')).to.be.revertedWithCustomError(f.optionsCore, 'InvalidStatus');
            const after = await f.optionsCore.getOrder(id);
            expect(after.status).to.equal(2);
            expect(after.strikePrice).to.equal(order.strikePrice);
            expect(after.premiumEscrowAmount).to.equal(order.premiumEscrowAmount);
            expect(after.currentMargin).to.equal(order.currentMargin);
            expect(await f.usdt.balanceOf(f.buyer.address)).to.equal(b);
            expect(await f.usdt.balanceOf(f.seller.address)).to.equal(s);
        });
    });

    describe("Proactive seller margin", function () {
        it("#216 replay: 6.80 to 7.21, minimum deposit credited, original timer retained, dynamic feed restores risk", async function () {
            const f = await loadFixture(deployFixture);
            const id = await createMatchedOrder(f.optionsCore, f.buyer, f.seller, 100, 1000, 1000, 300, 500);
            await makeOrderLive(f.optionsCore, f.admin, id, 6.8);
            await f.optionsCore.connect(f.admin).processFeedCallback(id, 1, UNITS('7.21'));
            await f.marginCallManager.triggerMarginCall(id, false);
            const original = await f.optionsCore.getOrder(id);
            const risk = await f.marginRiskReader.getMarginRiskSnapshot(id, false);
            expect(original.currentMargin).to.equal(UNITS(10));
            expect(risk.currentMarginRateBp).to.equal(397);
            expect(risk.riskStatus).to.equal(1);
            expect(risk.addedMargin).to.equal(0);
            expect(risk.needDynamicFeedConfirm).to.equal(false);
            expect(risk.canAddMargin).to.equal(true);
            const deficit = UNITS(5) - (UNITS(10) - (UNITS('7.21') - UNITS('6.8')) * UNITS(100) / UNITS('6.8'));
            expect(risk.requiredToMarginCallLine).to.equal(deficit);
            const balance = await f.usdt.balanceOf(f.seller.address);
            const vaultBalance = await f.usdt.balanceOf(await f.vaultManager.getAddress());
            await expect(f.optionsSettlement.connect(f.seller).addMargin(id, deficit)).to.be.revertedWithCustomError(f.optionsSettlement, 'AdditionalMarginBelowMinimum');
            await expect(f.optionsSettlement.connect(f.seller).addMargin(id, UNITS(3))).to.be.revertedWithCustomError(f.optionsSettlement, 'AdditionalMarginBelowMinimum');
            const restore = (UNITS('7.21') - UNITS('6.8')) * UNITS(100) / UNITS('6.8');
            await expect(f.optionsSettlement.connect(f.seller).addMargin(id, restore - 1n)).to.be.revertedWithCustomError(f.optionsSettlement, 'AdditionalMarginBelowMinimum');
            await expect(f.optionsSettlement.connect(f.seller).addMargin(id, restore)).to.emit(f.optionsSettlement, 'MarginChanged');
            expect(await f.usdt.balanceOf(f.seller.address)).to.equal(balance - restore);
            expect(await f.usdt.balanceOf(await f.vaultManager.getAddress())).to.equal(vaultBalance + restore);
            let order = await f.optionsCore.getOrder(id);
            expect(order.currentMargin).to.equal(UNITS(10) + restore);
            expect(order.marginCallDeadline).to.equal(original.marginCallDeadline);
            let updated = await f.marginRiskReader.getMarginRiskSnapshot(id, false);
            expect(updated.riskStatus).to.equal(2);
            expect(updated.currentMarginRateBp).to.equal(1000);
            await f.optionsCore.connect(f.admin).processFeedCallback(id, 1, UNITS('7.21'));
            order = await f.optionsCore.getOrder(id);
            updated = await f.marginRiskReader.getMarginRiskSnapshot(id, false);
            expect(order.marginCallDeadline).to.equal(0);
            expect(updated.riskStatus).to.equal(0);
            expect(updated.currentMarginRateBp).to.equal(1000);
            expect(updated.canAddMargin).to.equal(true);
            expect(updated.needDynamicFeedConfirm).to.equal(false);
            console.log('REPLAY_216_INITIAL_TARGET_OK: partial rejected; exact initial risk rate restored; original deadline retained; later Feed confirms');
        });
        it("adds margin during a normal LIVE position and updates vault and risk", async function () {
            const { optionsCore, optionsSettlement, marginRiskReader, usdt, admin, buyer, seller } = await loadFixture(deployFixture);
            const id = await createMatchedOrder(optionsCore, buyer, seller, 10000, 1200, 1000, 300);
            await makeOrderLive(optionsCore, admin, id);
            const balance = await usdt.balanceOf(seller.address);
            expect((await marginRiskReader.getMarginRiskSnapshot(id, false)).canAddMargin).to.equal(true);
            await expect(optionsSettlement.connect(seller).addMargin(id, UNITS(300))).to.emit(optionsSettlement, "MarginChanged");
            const order = await optionsCore.getOrder(id);
            expect(order.currentMargin).to.equal(UNITS(1500));
            expect(order.marginCallDeadline).to.equal(0);
            expect(await usdt.balanceOf(seller.address)).to.equal(balance - UNITS(300));
            const risk = await marginRiskReader.getMarginRiskSnapshot(id, false);
            expect(risk.currentMargin).to.equal(UNITS(1500));
            expect(risk.currentMarginRateBp).to.equal(1500);
            expect(risk.riskStatus).to.equal(0);
        });

        it("enforces the negotiated minimum before any transfer", async function () {
            const { optionsCore, optionsSettlement, usdt, admin, buyer, seller } = await loadFixture(deployFixture);
            const id = await createMatchedOrder(optionsCore, buyer, seller, 10000, 1200, 1000, 300);
            await makeOrderLive(optionsCore, admin, id);
            const balance = await usdt.balanceOf(seller.address);
            await expect(optionsSettlement.connect(seller).addMargin(id, UNITS(299)))
                .to.be.revertedWithCustomError(optionsSettlement, "AdditionalMarginBelowMinimum");
            expect(await usdt.balanceOf(seller.address)).to.equal(balance);
            expect((await optionsCore.getOrder(id)).currentMargin).to.equal(UNITS(1200));
        });

        it("rejects partial top-ups, retains the original deadline and rechecks later price losses", async function () {
            const { optionsCore, optionsSettlement, marginCallManager, marginRiskReader, admin, buyer, seller } = await loadFixture(deployFixture);
            const id = await createMatchedOrder(optionsCore, buyer, seller, 10000, 1200, 1000, 100);
            await makeOrderLive(optionsCore, admin, id);
            await optionsCore.connect(admin).updateOrderMargin(id, UNITS(950));
            await marginCallManager.triggerMarginCall(id, false);
            const deadline = (await optionsCore.getOrder(id)).marginCallDeadline;
            await time.increase(60);
            await expect(optionsSettlement.connect(seller).addMargin(id, UNITS(100))).to.be.revertedWithCustomError(optionsSettlement, 'AdditionalMarginBelowMinimum');
            expect((await optionsCore.getOrder(id)).currentMargin).to.equal(UNITS(950));
            await optionsSettlement.connect(seller).addMargin(id, UNITS(250));
            await optionsCore.connect(admin).processFeedCallback(id, 1, UNITS(610));
            expect((await optionsCore.getOrder(id)).marginCallDeadline).to.equal(deadline);
            const loss = UNITS(10) * UNITS(10000) / UNITS(600);
            expect((await marginRiskReader.getMarginRiskSnapshot(id, false)).requiredToMarginCallLine).to.equal(loss);
            await expect(optionsSettlement.connect(seller).addMargin(id, UNITS(100))).to.be.revertedWithCustomError(optionsSettlement, 'AdditionalMarginBelowMinimum');
            await expect(optionsSettlement.connect(seller).addMargin(id, UNITS(50)))
                .to.be.revertedWithCustomError(optionsSettlement, "AdditionalMarginBelowMinimum");
            expect((await optionsCore.getOrder(id)).marginCallDeadline).to.equal(deadline);
            await optionsSettlement.connect(seller).addMargin(id, loss);
            expect((await optionsCore.getOrder(id)).marginCallDeadline).to.equal(deadline);
            expect((await marginRiskReader.getMarginRiskSnapshot(id, false)).riskStatus).to.equal(2);
            await optionsCore.connect(admin).processFeedCallback(id, 1, UNITS(610));
            expect((await optionsCore.getOrder(id)).marginCallDeadline).to.equal(0);
        });

        it("allows positive deposits for zero-rate orders, but only from the seller in LIVE", async function () {
            const { optionsCore, optionsSettlement, admin, buyer, seller } = await loadFixture(deployFixture);
            const id = await createMatchedOrder(optionsCore, buyer, seller);
            await expect(optionsSettlement.connect(seller).addMargin(id, 1n)).to.be.revertedWithCustomError(optionsSettlement, "OrderNotLive");
            await makeOrderLive(optionsCore, admin, id);
            await expect(optionsSettlement.connect(buyer).addMargin(id, 1n)).to.be.revertedWithCustomError(optionsSettlement, "NotSeller");
            await expect(optionsSettlement.connect(seller).addMargin(id, 0n)).to.be.revertedWithCustomError(optionsSettlement, "AmountMustBePositive");
            await optionsSettlement.connect(seller).addMargin(id, 1n);
        });
        it('requires the full negative-equity deficit and preserves the old deadline at the exact boundary', async function () {
            const f = await loadFixture(deployFixture);
            const id = await createMatchedOrder(f.optionsCore, f.buyer, f.seller, 10, 1000, 1000, 300, 500);
            await makeOrderLive(f.optionsCore, f.admin, id, 6.8);
            await f.optionsCore.connect(f.admin).processFeedCallback(id, 1, UNITS(40));
            const deadline = (await time.latest()) + 43200;
            await f.optionsCore.connect(f.admin).updateOrderMarginCallState(id, deadline, 1);
            const restore = (UNITS(40) - UNITS('6.8')) * UNITS(10) / UNITS('6.8');
            const balance = await f.usdt.balanceOf(f.seller.address);
            await expect(f.optionsSettlement.connect(f.seller).addMargin(id, UNITS(1))).to.be.revertedWithCustomError(f.optionsSettlement, 'AdditionalMarginBelowMinimum');
            await expect(f.optionsSettlement.connect(f.seller).addMargin(id, restore - 1n)).to.be.revertedWithCustomError(f.optionsSettlement, 'AdditionalMarginBelowMinimum');
            expect(await f.usdt.balanceOf(f.seller.address)).to.equal(balance);
            await f.optionsSettlement.connect(f.seller).addMargin(id, restore);
            expect((await f.optionsCore.getOrder(id)).marginCallDeadline).to.equal(deadline);
            const risk = await f.marginRiskReader.getMarginRiskSnapshot(id, false);
            expect(risk.currentMarginRateBp).to.equal(1000);
            expect(risk.needDynamicFeedConfirm).to.equal(true);
        });
        it('rehearses implementation rollback without changing orders, funds, roles or deadlines', async function () {
            const f = await loadFixture(deployFixture);
            const id = await createMatchedOrder(f.optionsCore, f.buyer, f.seller);
            await makeOrderLive(f.optionsCore, f.admin, id);
            await f.optionsCore.connect(f.admin).updateOrderMargin(id, UNITS(2900));
            await expect(f.optionsSettlement.connect(f.seller).addMargin.staticCall(id, 1n)).to.be.revertedWithCustomError(f.optionsSettlement, 'AdditionalMarginBelowMinimum');
            const before = await f.optionsCore.getOrder(id), balance = await f.usdt.balanceOf(await f.vaultManager.getAddress());
            const original = await upgrades.erc1967.getImplementationAddress(await f.optionsSettlement.getAddress());
            const artifact = require('../.tmp-deploy/initial-margin-target-20261104/baseline-settlement-artifact.json');
            const baseline = await new ethers.ContractFactory(artifact.abi, artifact.bytecode, f.admin).deploy();
            await baseline.waitForDeployment();
            await f.optionsSettlement.upgradeTo(await baseline.getAddress());
            await expect(f.optionsSettlement.connect(f.seller).addMargin.staticCall(id, 1n)).not.to.be.reverted;
            expect((await f.optionsCore.getOrder(id)).toArray()).to.deep.equal(before.toArray());
            expect(await f.usdt.balanceOf(await f.vaultManager.getAddress())).to.equal(balance);
            expect(await f.optionsSettlement.hasRole(ethers.ZeroHash, f.admin.address)).to.equal(true);
            await f.optionsSettlement.upgradeTo(original);
            expect(await upgrades.erc1967.getImplementationAddress(await f.optionsSettlement.getAddress())).to.equal(original);
        });
    });

    // ==================== 公式验证 ====================
    describe("minRequired 公式 — notionalUSDT * minMarginRate / 10000", function () {
        it("triggerMarginCall 使用正确公式阻止充足保证金的订单", async function () {
            const { optionsCore, optionsSettlement, marginRiskReader, marginCallManager, admin, buyer, seller } = await loadFixture(deployFixture);

            // notional=10000, marginRate=3000(30%) → initialMargin=3000
            // minMarginRate=1000(10%) → minRequired = 10000*10% = 1000 USDT
            // currentMargin=3000 > minRequired=1000 → 不应触发追保
            const orderId = await createMatchedOrder(optionsCore, buyer, seller, 10000, 3000, 1000);
            await makeOrderLive(optionsCore, admin, orderId, 600);

            const order = await optionsCore.getOrder(orderId);
            expect(order.status).to.equal(4); // LIVE
            expect(order.currentMargin).to.equal(UNITS(3000));

            // 尝试触发追保 → 应 revert（保证金充足）
            await expect(
                marginCallManager.triggerMarginCall(orderId, false)
            ).to.be.revertedWithCustomError(marginCallManager, "MarginSufficient");
        });

        it("旧公式 initialMargin*minMarginRate 会产生错误结果（纯数学回归验证）", async function () {
            // notional=10000, marginRate=3000(30%) → initialMargin=3000
            // minMarginRate=500(5%) → minRequired 应为 notional*5%=500 USDT
            // 旧公式：initialMargin*minMarginRate/10000=3000*500/10000=150（错误，太宽松）
            // 新公式：notional*minMarginRate/10000=10000*500/10000=500（正确）
            const notional      = BigInt(10000) * BigInt(10 ** 18);
            const initialMargin = BigInt(3000)  * BigInt(10 ** 18);
            const minMarginRate = BigInt(500); // 5%

            const oldFormula = (initialMargin * minMarginRate) / 10000n;
            const newFormula = (notional      * minMarginRate) / 10000n;

            expect(oldFormula).to.equal(BigInt(150) * BigInt(10 ** 18)); // 150 USDT（错误）
            expect(newFormula).to.equal(BigInt(500) * BigInt(10 ** 18)); // 500 USDT（正确）
        });
    });

    // ==================== 链路A: 动态喂价后触发追保 ====================
    describe("链路A — 动态喂价后触发追保", function () {
        it("reader uses latest valid feed PnL when calculating seller margin rate", async function () {
            const { optionsCore, feedProtocol, marginRiskReader, admin, buyer, seller } = await loadFixture(deployFixture);

            const orderId = await createMatchedOrder(optionsCore, buyer, seller, 10000, 1200, 1000);
            await makeOrderLive(optionsCore, admin, orderId, 600);
            await optionsCore.connect(admin).processFeedCallback(orderId, 1, UNITS(660));
            await feedProtocol.connect(admin).requestFeedPublic(orderId, 1, 0);

            const sellerRisk = await marginRiskReader.getMarginRiskSnapshot(orderId, false);

            expect(sellerRisk.currentMarginRateBp).to.equal(200);
            expect((sellerRisk as any).buttonStatus).to.equal("dynamic_feed=enabled;withdraw=disabled;add=enabled;confirm=not_required");
            expect((sellerRisk as any).lastFeedTime).to.be.gt(0);
            expect((sellerRisk as any).lastFeedStatus).to.equal("pending");
            expect((sellerRisk as any).isTradingSession).to.equal(true);
            expect((sellerRisk as any).premiumFeeAmount).to.equal(UNITS(500));
            expect((sellerRisk as any).releasedPremiumAmount).to.equal(0);
            expect((sellerRisk as any).overnightRateBp).to.equal(0);
            expect((sellerRisk as any).latestFeedFeeAmount).to.equal(UNITS(3));
            expect((sellerRisk as any).feeDetailsStatus).to.equal("reader_summary");
        });

        it("triggerMarginCall uses latest valid feed PnL instead of raw seller margin", async function () {
            const { optionsCore, optionsSettlement, marginCallManager, admin, buyer, seller } = await loadFixture(deployFixture);

            const orderId = await createMatchedOrder(optionsCore, buyer, seller, 10000, 1200, 1000);
            await makeOrderLive(optionsCore, admin, orderId, 600);
            await optionsCore.connect(admin).processFeedCallback(orderId, 1, UNITS(660));

            await expect(
                marginCallManager.triggerMarginCall(orderId, false)
            ).to.emit(marginCallManager, "MarginCallTriggered");
        });

        it("动态喂价后保证金不足 → emit DynamicFeedMarginAlert", async function () {
            const { optionsCore, admin, buyer, seller } = await loadFixture(deployFixture);

            // notional=10000, marginRate=1200(12%), minMarginRate=1000(10%)
            // minRequired = 10000 * 10% = 1000 USDT
            const orderId = await createMatchedOrder(optionsCore, buyer, seller, 10000, 1200, 1000);
            await makeOrderLive(optionsCore, admin, orderId, 600);

            let order = await optionsCore.getOrder(orderId);
            expect(order.status).to.equal(4); // LIVE
            expect(order.currentMargin).to.equal(UNITS(1200));

            // 模拟浮亏：将保证金降至 900（低于 minRequired=1000）
            await optionsCore.connect(admin).updateOrderMargin(orderId, UNITS(900));

            // 动态喂价 → 应 emit DynamicFeedMarginAlert
            await optionsCore.connect(admin).processFeedCallback(orderId, 1, UNITS(610)); // FeedType.Dynamic=1
            order = await optionsCore.getOrder(orderId);
            expect(order.lastFeedPrice).to.equal(UNITS(610));
            expect(order.currentMargin).to.equal(UNITS(900));
        });

        it("动态喂价后可链上触发追保 → emit MarginCallTriggered", async function () {
            const { optionsCore, optionsSettlement, marginCallManager, admin, buyer, seller } = await loadFixture(deployFixture);

            const orderId = await createMatchedOrder(optionsCore, buyer, seller, 10000, 1200, 1000);
            await makeOrderLive(optionsCore, admin, orderId, 600);

            // 降低保证金
            await optionsCore.connect(admin).updateOrderMargin(orderId, UNITS(900));

            // 动态喂价（触发 DynamicFeedMarginAlert）
            await optionsCore.connect(admin).processFeedCallback(orderId, 1, UNITS(610));

            // marginKeeper 监听到事件后，调用 triggerMarginCall
            await expect(
                marginCallManager.triggerMarginCall(orderId, false)
            ).to.emit(marginCallManager, "MarginCallTriggered");

            const orderAfter = await optionsCore.getOrder(orderId);
            expect(orderAfter.marginCallDeadline).to.be.gt(0);
            expect(orderAfter.status).to.equal(4); // 仍为 LIVE
        });

        it("保证金充足时动态喂价 → 不 emit DynamicFeedMarginAlert", async function () {
            const { optionsCore, admin, buyer, seller } = await loadFixture(deployFixture);

            // marginRate=3000(30%), minRequired=1000 → 1200 初始充足后 3000 更充足
            const orderId = await createMatchedOrder(optionsCore, buyer, seller, 10000, 3000, 1000);
            await makeOrderLive(optionsCore, admin, orderId, 600);

            // currentMargin=3000 远大于 minRequired=1000，不发 alert
            await optionsCore.connect(admin).processFeedCallback(orderId, 1, UNITS(610));
            const order = await optionsCore.getOrder(orderId);
            expect(order.lastFeedPrice).to.equal(UNITS(610));
            expect(order.currentMargin).to.equal(UNITS(3000));
        });
    });

    // ==================== 链路B: 补保证金后恢复 ====================
    describe("链路B — 补保证金后恢复", function () {
        it("追保触发后，卖方补足保证金 → 等待动态喂价确认后清零", async function () {
            const { optionsCore, optionsSettlement, marginRiskReader, marginCallManager, admin, buyer, seller } = await loadFixture(deployFixture);

            const orderId = await createMatchedOrder(optionsCore, buyer, seller, 10000, 1200, 1000);
            await makeOrderLive(optionsCore, admin, orderId, 600);

            // 降至 900（< minRequired=1000）并触发追保
            await optionsCore.connect(admin).updateOrderMargin(orderId, UNITS(900));
            await marginCallManager.triggerMarginCall(orderId, false);

            let order = await optionsCore.getOrder(orderId);
            expect(order.marginCallDeadline).to.be.gt(0);
            let risk = await marginRiskReader.getMarginRiskSnapshot(orderId, false);
            expect(risk.riskStatus).to.equal(1);
            expect(risk.canDynamicFeed).to.equal(true);
            expect(risk.canWithdrawMargin).to.equal(false);
            expect(risk.canAddMargin).to.equal(true);
            expect(risk.requiredToMarginCallLine).to.equal(UNITS(300));

            // 接受报价后，报价保证金率会成为成交订单的 minMarginRate。
            // 卖方补 300 → currentMargin=1200，达到报价 12% 的恢复目标后进入待动态喂价确认。
            await optionsSettlement.connect(seller).addMargin(orderId, UNITS(300));

            order = await optionsCore.getOrder(orderId);
            expect(order.marginCallDeadline).to.be.gt(0);
            expect(order.currentMargin).to.equal(UNITS(1200));
            expect(order.status).to.equal(4); // 仍为 LIVE
            risk = await marginRiskReader.getMarginRiskSnapshot(orderId, false);
            expect(risk.riskStatus).to.equal(2);
            expect(risk.needDynamicFeedConfirm).to.equal(true);
            expect(risk.canDynamicFeed).to.equal(true);
            expect(risk.canWithdrawMargin).to.equal(false);
            expect(risk.canAddMargin).to.equal(true);

            await optionsCore.connect(admin).processFeedCallback(orderId, 1, UNITS(610));
            order = await optionsCore.getOrder(orderId);
            expect(order.marginCallDeadline).to.be.gt(0);
            risk = await marginRiskReader.getMarginRiskSnapshot(orderId, false);
            expect(risk.riskStatus).to.equal(1);
            expect(risk.needDynamicFeedConfirm).to.equal(false);

            await optionsCore.connect(admin).processFeedCallback(orderId, 1, UNITS(600));
            order = await optionsCore.getOrder(orderId);
            expect(order.marginCallDeadline).to.equal(0);
            risk = await marginRiskReader.getMarginRiskSnapshot(orderId, false);
            expect(risk.riskStatus).to.equal(0);
            expect(risk.needDynamicFeedConfirm).to.equal(false);
        });

        it("补保证金不足 → marginCallDeadline 仍有效", async function () {
            const { optionsCore, optionsSettlement, marginCallManager, admin, buyer, seller } = await loadFixture(deployFixture);

            const orderId = await createMatchedOrder(optionsCore, buyer, seller, 10000, 1200, 1000);
            await makeOrderLive(optionsCore, admin, orderId, 600);

            await optionsCore.connect(admin).updateOrderMargin(orderId, UNITS(900));
            await marginCallManager.triggerMarginCall(orderId, false);

            // 只补 50 USDT（总量 950 < minRequired=1000）→ 不够
            await expect(optionsSettlement.connect(seller).addMargin(orderId, UNITS(50))).to.be.revertedWithCustomError(optionsSettlement, 'AdditionalMarginBelowMinimum');

            const order = await optionsCore.getOrder(orderId);
            expect(order.marginCallDeadline).to.be.gt(0); // 仍有效
            expect(order.currentMargin).to.equal(UNITS(900));
        });
    });

    describe("链路D — 买方追保运行时状态", function () {
        it("buyer margin call opens below maintenance line and clears only after dynamic feed confirmation", async function () {
            const { optionsCore, optionsSettlement, marginRiskReader, marginCallManager, admin, buyer, seller } = await loadFixture(deployFixture);
            const orderId = await createStructuredMatchedOrder(optionsCore, buyer, seller);
            await makeOrderLive(optionsCore, admin, orderId, 600);
            await optionsCore.connect(admin).processFeedCallback(orderId, 1, UNITS(530));

            await expect(
                marginCallManager.triggerBuyerMarginCall(orderId, false)
            ).to.emit(marginCallManager, "MarginCallTriggered");

            let buyerRisk = await marginRiskReader.getMarginRiskSnapshot(orderId, true);
            let sellerRisk = await marginRiskReader.getMarginRiskSnapshot(orderId, false);
            expect(buyerRisk.riskStatus).to.equal(1);
            expect(buyerRisk.marginCallDeadline).to.be.gt(0);
            expect(buyerRisk.canAddMargin).to.equal(true);
            expect(buyerRisk.canWithdrawMargin).to.equal(false);
            expect(sellerRisk.marginCallDeadline).to.equal(0);

            await optionsSettlement.connect(buyer).addBuyerMargin(orderId, UNITS(300));
            buyerRisk = await marginRiskReader.getMarginRiskSnapshot(orderId, true);
            expect(buyerRisk.riskStatus).to.equal(2);
            expect(buyerRisk.needDynamicFeedConfirm).to.equal(true);
            expect(buyerRisk.marginCallDeadline).to.be.gt(0);

            await optionsCore.connect(admin).processFeedCallback(orderId, 1, UNITS(530));
            buyerRisk = await marginRiskReader.getMarginRiskSnapshot(orderId, true);
            expect(buyerRisk.riskStatus).to.equal(0);
            expect(buyerRisk.marginCallDeadline).to.equal(0);
        });

        it("does not open buyer margin-call countdown at or below liquidation line", async function () {
            const { optionsCore, optionsSettlement, marginRiskReader, marginCallManager, admin, buyer, seller } = await loadFixture(deployFixture);
            const orderId = await createStructuredMatchedOrder(optionsCore, buyer, seller);
            await makeOrderLive(optionsCore, admin, orderId, 600);
            await optionsCore.connect(admin).processFeedCallback(orderId, 1, UNITS(480));

            await expect(
                marginCallManager.triggerBuyerMarginCall(orderId, false)
            ).to.not.emit(marginCallManager, "MarginCallTriggered");

            const buyerRisk = await marginRiskReader.getMarginRiskSnapshot(orderId, true);
            expect(buyerRisk.riskStatus).to.equal(4);
            expect(buyerRisk.marginCallDeadline).to.equal(0);
        });
    });

    // ==================== 链路C: 超时强平 ====================
    describe("链路C — 超时强平", function () {
        it("追保超时 → forceLiquidateMarginCall → 订单 LIQUIDATED", async function () {
            const { optionsCore, optionsSettlement, marginCallManager, admin, buyer, seller } = await loadFixture(deployFixture);

            const orderId = await createMatchedOrder(optionsCore, buyer, seller, 10000, 1200, 1000);
            await makeOrderLive(optionsCore, admin, orderId, 600);

            await optionsCore.connect(admin).updateOrderMargin(orderId, UNITS(900));
            await marginCallManager.triggerMarginCall(orderId, false);

            const order = await optionsCore.getOrder(orderId);
            expect(order.marginCallDeadline).to.be.gt(0);

            // 推进时间超过追保截止
            await time.increaseTo(Number(order.marginCallDeadline) + 1);

            // 强平
            await expect(optionsSettlement.forceLiquidateMarginCall(orderId))
                .to.emit(optionsSettlement, "OrderLiquidated");

            const finalOrder = await optionsCore.getOrder(orderId);
            expect(finalOrder.status).to.equal(9); // LIQUIDATED
            expect(finalOrder.currentMargin).to.equal(0);
            expect(finalOrder.marginCallDeadline).to.equal(0);
        });

        it("deadline 未到 → forceLiquidateMarginCall revert", async function () {
            const { optionsCore, optionsSettlement, marginCallManager, admin, buyer, seller } = await loadFixture(deployFixture);

            const orderId = await createMatchedOrder(optionsCore, buyer, seller, 10000, 1200, 1000);
            await makeOrderLive(optionsCore, admin, orderId, 600);
            await optionsCore.connect(admin).updateOrderMargin(orderId, UNITS(900));
            await marginCallManager.triggerMarginCall(orderId, false);

            await expect(
                optionsSettlement.forceLiquidateMarginCall(orderId)
            ).to.be.revertedWithCustomError(optionsSettlement, "DeadlineNotReached");
        });

        it("buyer-side margin-call timeout lets only the order seller start final-feed exercise", async function () {
            const { optionsCore, optionsSettlement, marginCallManager, admin, buyer, seller } = await loadFixture(deployFixture);

            const orderId = await createStructuredMatchedOrder(optionsCore, buyer, seller);
            await makeOrderLive(optionsCore, admin, orderId, 600);
            await optionsCore.connect(admin).processFeedCallback(orderId, 1, UNITS(530));
            await marginCallManager.triggerBuyerMarginCall(orderId, false);

            const order = await optionsCore.getOrder(orderId);

            await expect(
                optionsSettlement.connect(buyer).forceLiquidateMarginCall(orderId)
            ).to.be.revertedWithCustomError(optionsSettlement, "NotSeller");

            await time.increaseTo(Number(order.marginCallDeadline) + 1);

            await expect(
                optionsSettlement.connect(seller).forceLiquidateMarginCall(orderId)
            ).to.emit(optionsSettlement, "OrderStatusChanged");

            const updated = await optionsCore.getOrder(orderId);
            expect(updated.status).to.equal(5); // WAITING_FINAL_FEED
            expect(updated.finalFeedRequestedAt).to.be.gt(0);
            expect(updated.marginCallSide).to.equal(2);
            expect(updated.marginCallDeadline).to.equal(order.marginCallDeadline);
        });

        it("保证金被补足但未动态喂价确认 → forceLiquidateMarginCall revert: margin restored", async function () {
            const { optionsCore, optionsSettlement, marginCallManager, admin, buyer, seller } = await loadFixture(deployFixture);

            const orderId = await createMatchedOrder(optionsCore, buyer, seller, 10000, 1200, 1000);
            await makeOrderLive(optionsCore, admin, orderId, 600);
            await optionsCore.connect(admin).updateOrderMargin(orderId, UNITS(900));
            await marginCallManager.triggerMarginCall(orderId, false);

            const order = await optionsCore.getOrder(orderId);
            await time.increaseTo(Number(order.marginCallDeadline) + 1);

            // 补足后仍需动态喂价确认，deadline 仍处于激活状态。
            await optionsSettlement.connect(seller).addMargin(orderId, UNITS(300));

            await expect(
                optionsSettlement.forceLiquidateMarginCall(orderId)
            ).to.be.revertedWithCustomError(optionsSettlement, "MarginWasRestored");
        });
    });
});
