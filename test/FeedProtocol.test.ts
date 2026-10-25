/**
 * FeedProtocol Unit Tests
 *
 * 覆盖：注册、质押、喂价提交、中位数聚合、finalize 回调、拒绝、档位配置
 */
import { expect } from "chai";
import { getQuoteModuleFactory } from './quoteModuleFactory';
import { ethers, upgrades } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-toolbox/network-helpers";
import type { SignerWithAddress } from "@nomicfoundation/hardhat-ethers/signers";

describe("FeedProtocol", function () {
    let currentUsdtAddress = ethers.ZeroAddress;

    // ==================== Fixture ====================
    async function deployFeedProtocolFixture(enableWindows = true) {
        const [owner, feeder1, feeder2, feeder3, feeder4, feeder5, buyer, seller, admin] =
            await ethers.getSigners();

        // Mock USDT
        const MockERC20 = await ethers.getContractFactory("MockERC20");
        const usdt = await MockERC20.deploy("USDT", "USDT", 18);
        await usdt.waitForDeployment();
        currentUsdtAddress = await usdt.getAddress();

        const AMOUNT = ethers.parseUnits("100000", 18);
        for (const s of [feeder1, feeder2, feeder3, feeder4, feeder5, buyer, seller]) {
            await usdt.mint(s.address, AMOUNT);
        }

        // Config
        const Config = await ethers.getContractFactory("Config");
        const config = await upgrades.deployProxy(Config, [admin.address], { kind: "uups" });

        await config.waitForDeployment();

        // VaultManager (needed for OptionsCore)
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
        if (enableWindows) await quoteModule.connect(admin).initializeInitialWindows();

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

        // FeedProtocol
        const FeedProtocol = await ethers.getContractFactory("FeedProtocol");
        const feedProtocol = await upgrades.deployProxy(FeedProtocol, [
            await config.getAddress(), await usdt.getAddress(), admin.address
        ], { kind: "uups" });

        await feedProtocol.waitForDeployment();

        const MarginCallManager = await ethers.getContractFactory("MarginCallManager");
        const marginCallManager = await MarginCallManager.deploy(await optionsCore.getAddress(), await config.getAddress(), admin.address);
        await marginCallManager.waitForDeployment();

        // Roles
        const WRITER_ROLE = ethers.keccak256(ethers.toUtf8Bytes("WRITER_ROLE"));
        const CORE_ROLE = ethers.keccak256(ethers.toUtf8Bytes("CORE_ROLE"));
        const VAULT_OP = ethers.keccak256(ethers.toUtf8Bytes("VAULT_OPERATOR_ROLE"));
        const FEED_PROTOCOL = ethers.keccak256(ethers.toUtf8Bytes("FEED_PROTOCOL_ROLE"));
        const SETTLEMENT_ROLE = ethers.keccak256(ethers.toUtf8Bytes("SETTLEMENT_ROLE"));
        for (const module of [buyerRFQModule, sellerOrderModule, quoteModule, feedModule, optionsCore]) {
            await orderBook.connect(admin).grantRole(WRITER_ROLE, await module.getAddress());
        }
        for (const module of [buyerRFQModule, sellerOrderModule, quoteModule, feedModule]) {
            await module.connect(admin).grantRole(CORE_ROLE, await optionsCore.getAddress());
        }
        for (const module of [buyerRFQModule, sellerOrderModule, quoteModule]) {
            await vaultManager.connect(admin).grantRole(VAULT_OP, await module.getAddress());
        }
        await optionsCore.connect(admin).grantRole(FEED_PROTOCOL, await feedProtocol.getAddress());
        await optionsCore.connect(admin).grantRole(SETTLEMENT_ROLE, await marginCallManager.getAddress());
        await feedProtocol.connect(admin).setOptionsCore(await optionsCore.getAddress());

        // Approvals
        const fp = await feedProtocol.getAddress();
        const vm = await vaultManager.getAddress();
        for (const f of [feeder1, feeder2, feeder3, feeder4, feeder5]) {
            await usdt.connect(f).approve(fp, AMOUNT);
        }
        await usdt.connect(buyer).approve(vm, AMOUNT);
        await usdt.connect(buyer).approve(fp, AMOUNT);
        await usdt.connect(seller).approve(vm, AMOUNT);
        await usdt.connect(seller).approve(fp, AMOUNT);

        return {
            feedProtocol, config, usdt, optionsCore, quoteModule, vaultManager, marginCallManager,
            owner, feeder1, feeder2, feeder3, feeder4, feeder5,
            buyer, seller, admin,
        };
    }

    // ==================== Helpers ====================
    async function registerFeeders(fp: any, feeders: SignerWithAddress[]) {
        const stake = ethers.parseUnits("100", 18);
        for (const f of feeders) {
            await fp.connect(f).registerFeeder(stake);
        }
    }

    /** Create a matched order and return orderId */
    async function createMatchedOrder(
        oc: any,
        buyer: SignerWithAddress,
        seller: SignerWithAddress,
        sellerMarginRate = 1500,
        minMarginRate = 1000,
        sellerMaintenanceMarginRate = 0
    ) {
        const exp = (await time.latest()) + 86400 * 30;
        // A JS global is not rewound by loadFixture snapshots after a legacy fixture.
        const taskToken = await (await ethers.getContractAt('QuoteModule', await oc.quoteModule())).usdt();
        await oc.connect(buyer).createBuyerRFQ(
            "Gold", "XAU", "CN", "CN", "2000.00", 0,
            ethers.parseUnits("10000", 18), exp,
            800,
            0, 0, 0,
            0, 0, 0, 0,
            minMarginRate,
            0, 7200, 0, 0, 0,
            taskToken,
            0, 0, ethers.ZeroAddress, 86400, 7200, false, 1, 0, 0, 0, 0
        );
        const oid = Number(await oc.nextOrderId()) - 1;
        await oc.connect(seller).submitQuote(oid, 700, sellerMarginRate, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, sellerMaintenanceMarginRate, 0, 0, 0, 0, 0);
        await oc.connect(buyer).acceptQuote(1);
        return oid;
    }

    async function makeOrderLiveThroughInitialFeed(
        feedProtocol: any,
        optionsCore: any,
        buyer: SignerWithAddress,
        seller: SignerWithAddress,
        feeders: SignerWithAddress[],
        sellerMarginRate = 1500,
        minMarginRate = 1000,
        sellerMaintenanceMarginRate = 0
    ) {
        await registerFeeders(feedProtocol, feeders);
        const orderId = await createMatchedOrder(optionsCore, buyer, seller, sellerMarginRate, minMarginRate, sellerMaintenanceMarginRate);
        await feedProtocol.connect(buyer).requestFeedPublic(orderId, 0, 0);
        const requestId = Number(await feedProtocol.nextRequestId()) - 1;
        for (let i = 0; i < feeders.length; i++) {
            await feedProtocol.connect(feeders[i]).submitFeed(requestId, ethers.parseUnits("2000", 18));
        }
        await optionsCore.connect(seller).confirmTradeAfterInitialFeed(orderId);
        const order = await optionsCore.getOrder(orderId);
        expect(order.status).to.equal(4);
        return orderId;
    }

    // ======================================================================
    // 部署
    // ======================================================================
    describe("部署", function () {
        it("protocol-only initial creation starts the same deadline and rejects duplicate fees", async function () {
            const {feedProtocol,optionsCore,usdt,buyer,seller,admin} = await loadFixture(deployFeedProtocolFixture);
            const id = await createMatchedOrder(optionsCore,buyer,seller);
            await feedProtocol.connect(admin).grantRole(await feedProtocol.PROTOCOL_ROLE(),buyer.address);
            await feedProtocol.connect(buyer).createFeedRequest(id,0,0);
            const request = await feedProtocol.getFeedRequest(1);
            expect(request.deadline-request.createdAt).to.equal(600);
            expect((await optionsCore.getInitialWindowDeadlines(id))[0]).to.equal(request.deadline);
            const balance = await usdt.balanceOf(buyer.address);
            await expect(feedProtocol.connect(buyer).createFeedRequest(id,0,0)).to.be.reverted;
            expect(await usdt.balanceOf(buyer.address)).to.equal(balance);
            await time.increaseTo(Number(request.deadline));
            await expect(feedProtocol.connect(admin).submitExternalConsensus(1,100)).to.be.reverted;
            await optionsCore.cancelInitialWindowTimeout(id);
            expect((await optionsCore.getOrder(id)).status).to.equal(10);
        });
        it("dynamic service fee is charged to the initiator only, receipt matches fee and duplicate request cannot charge twice", async function () {
            for (const sellerInitiates of [false, true]) {
                const { feedProtocol, optionsCore, usdt, buyer, seller, feeder1, feeder2, feeder3, feeder4, feeder5 } = await loadFixture(deployFeedProtocolFixture);
                const orderId = await makeOrderLiveThroughInitialFeed(feedProtocol, optionsCore, buyer, seller, [feeder1, feeder2, feeder3, feeder4, feeder5]);
                const initiator = sellerInitiates ? seller : buyer;
                const other = sellerInitiates ? buyer : seller;
                const receiver = await feedProtocol.getAddress();
                const fee = await feedProtocol.getFeedFee(0);
                const before = await usdt.balanceOf(initiator.address), otherBefore = await usdt.balanceOf(other.address), receivedBefore = await usdt.balanceOf(receiver);
                const tx = await feedProtocol.connect(initiator).requestFeedPublic(orderId, 1, 0);
                const receipt = await tx.wait();
                expect(await usdt.balanceOf(initiator.address)).to.equal(before - fee);
                expect(await usdt.balanceOf(other.address)).to.equal(otherBefore);
                expect(await usdt.balanceOf(receiver)).to.equal(receivedBefore + fee);
                const transfers = receipt!.logs.filter(log => log.address.toLowerCase() === (currentUsdtAddress.toLowerCase())).map(log => usdt.interface.parseLog(log)).filter(event => event?.name === 'Transfer' && event.args.from === initiator.address && event.args.to === receiver);
                expect(transfers.reduce((sum, event) => sum + event!.args.value, 0n)).to.equal(fee);
                await expect(feedProtocol.connect(initiator).requestFeedPublic(orderId, 1, 0)).to.be.reverted;
                expect(await usdt.balanceOf(initiator.address)).to.equal(before - fee);
                console.log(`DYNAMIC_FEE_CONTRACT_OK payer=${sellerInitiates ? 'seller' : 'buyer'} fee=${ethers.formatUnits(fee,18)} receiptTransfers=1 duplicateFee=0`);
            }
        });

        it("charges buyer and seller 1.5 USDT each exactly once when initial feed is requested", async function () {
            const { feedProtocol, optionsCore, usdt, buyer, seller, feeder1, feeder2, feeder3, feeder4, feeder5 } = await loadFixture(deployFeedProtocolFixture);
            await registerFeeders(feedProtocol, [feeder1, feeder2, feeder3, feeder4, feeder5]);
            const orderId = await createMatchedOrder(optionsCore, buyer, seller);
            const beforeBuyer = await usdt.balanceOf(buyer.address);
            const beforeSeller = await usdt.balanceOf(seller.address);
            await feedProtocol.connect(buyer).requestFeedPublic(orderId, 0, 0);
            expect(beforeBuyer - await usdt.balanceOf(buyer.address)).to.equal(ethers.parseEther("1.5"));
            expect(beforeSeller - await usdt.balanceOf(seller.address)).to.equal(ethers.parseEther("1.5"));
            await expect(feedProtocol.connect(buyer).requestFeedPublic(orderId, 0, 0)).to.be.reverted;
            expect(beforeBuyer - await usdt.balanceOf(buyer.address)).to.equal(ethers.parseEther("1.5"));
        });
        it("does not charge either party when the seller has not authorized the initial feed fee", async function () {
            const { feedProtocol, optionsCore, usdt, buyer, seller, feeder1, feeder2, feeder3, feeder4, feeder5 } = await loadFixture(deployFeedProtocolFixture);
            await registerFeeders(feedProtocol, [feeder1, feeder2, feeder3, feeder4, feeder5]);
            const orderId = await createMatchedOrder(optionsCore, buyer, seller);
            await usdt.connect(seller).approve(await feedProtocol.getAddress(), 0);
            const buyerBalance = await usdt.balanceOf(buyer.address);
            const sellerBalance = await usdt.balanceOf(seller.address);
            await expect(feedProtocol.connect(buyer).requestFeedPublic(orderId, 0, 0)).to.be.reverted;
            expect(await usdt.balanceOf(buyer.address)).to.equal(buyerBalance);
            expect(await usdt.balanceOf(seller.address)).to.equal(sellerBalance);
            expect(await feedProtocol.nextRequestId()).to.equal(1);
        });
        it("Config 地址正确", async function () {
            const { feedProtocol, config } = await loadFixture(deployFeedProtocolFixture);
            expect(await feedProtocol.config()).to.equal(await config.getAddress());
        });

        it("nextRequestId 初始为 1", async function () {
            const { feedProtocol } = await loadFixture(deployFeedProtocolFixture);
            expect(await feedProtocol.nextRequestId()).to.equal(1);
        });
    });

    // ======================================================================
    // 喂价员注册
    // ======================================================================
    describe("喂价员注册", function () {
        it("满足最低质押可注册", async function () {
            const { feedProtocol, feeder1 } = await loadFixture(deployFeedProtocolFixture);
            const stake = ethers.parseUnits("100", 18);

            await expect(feedProtocol.connect(feeder1).registerFeeder(stake))
                .to.emit(feedProtocol, "FeederRegistered");

            const f = await feedProtocol.feeders(feeder1.address);
            expect(f.isActive).to.equal(true);
            expect(f.stakedAmount).to.equal(stake);
        });

        it("低于最低质押 revert", async function () {
            const { feedProtocol, feeder1 } = await loadFixture(deployFeedProtocolFixture);
            await expect(
                feedProtocol.connect(feeder1).registerFeeder(ethers.parseUnits("10", 18))
            ).to.be.revertedWithCustomError(feedProtocol, "InsufficientStake");
        });

        it("重复注册 revert", async function () {
            const { feedProtocol, feeder1 } = await loadFixture(deployFeedProtocolFixture);
            const stake = ethers.parseUnits("100", 18);
            await feedProtocol.connect(feeder1).registerFeeder(stake);

            await expect(
                feedProtocol.connect(feeder1).registerFeeder(stake)
            ).to.be.revertedWithCustomError(feedProtocol, "AlreadyRegistered");
        });

        it("追加质押", async function () {
            const { feedProtocol, feeder1 } = await loadFixture(deployFeedProtocolFixture);
            const initial = ethers.parseUnits("100", 18);
            const add = ethers.parseUnits("50", 18);
            await feedProtocol.connect(feeder1).registerFeeder(initial);
            await feedProtocol.connect(feeder1).addStake(add);

            const f = await feedProtocol.feeders(feeder1.address);
            expect(f.stakedAmount).to.equal(initial + add);
        });
    });

    // ======================================================================
    // 档位配置
    // ======================================================================
    describe("档位配置", function () {
        it("Tier 5-3 正确", async function () {
            const { feedProtocol } = await loadFixture(deployFeedProtocolFixture);
            const t = await feedProtocol.tierConfigs(0);
            expect(t.totalFeeders).to.equal(5);
            expect(t.effectiveFeeds).to.equal(3);
            expect(t.totalFee).to.equal(ethers.parseUnits("3", 18));
        });

        it("Tier 7-5 正确", async function () {
            const { feedProtocol } = await loadFixture(deployFeedProtocolFixture);
            const t = await feedProtocol.tierConfigs(1);
            expect(t.totalFeeders).to.equal(7);
            expect(t.effectiveFeeds).to.equal(5);
            expect(t.totalFee).to.equal(ethers.parseUnits("5", 18));
        });

        it("Tier 10-7 正确", async function () {
            const { feedProtocol } = await loadFixture(deployFeedProtocolFixture);
            const t = await feedProtocol.tierConfigs(2);
            expect(t.totalFeeders).to.equal(10);
            expect(t.effectiveFeeds).to.equal(7);
            expect(t.totalFee).to.equal(ethers.parseUnits("8", 18));
        });
    });

    // ======================================================================
    // 喂价提交 + 中位数聚合 + Finalize + Callback
    // ======================================================================
    describe("喂价提交→聚合→Finalize→回调", function () {
        it("5 个喂价员提交后自动 finalize，中位数正确", async function () {
            const { feedProtocol, optionsCore, feeder1, feeder2, feeder3, feeder4, feeder5, buyer, seller } =
                await loadFixture(deployFeedProtocolFixture);

            const feeders = [feeder1, feeder2, feeder3, feeder4, feeder5];
            await registerFeeders(feedProtocol, feeders);

            // Create matched order
            const orderId = await createMatchedOrder(optionsCore, buyer, seller);

            // requestFeedPublic → creates request
            await feedProtocol.connect(buyer).requestFeedPublic(orderId, 0, 0);
            const reqId = Number(await feedProtocol.nextRequestId()) - 1;

            // Submit 5 different prices [1980, 1990, 2000, 2010, 2020]
            // Sorted: [1980, 1990, 2000, 2010, 2020] → median = 2000
            const prices = [1980, 2020, 1990, 2010, 2000].map(p => ethers.parseUnits(String(p), 18));
            for (let i = 0; i < 5; i++) {
                await feedProtocol.connect(feeders[i]).submitFeed(reqId, prices[i]);
            }

            // Verify finalized
            const request = await feedProtocol.getFeedRequest(reqId);
            expect(request.finalized).to.equal(true);
            expect(request.finalPrice).to.equal(ethers.parseUnits("2000", 18));
            expect(request.requester).to.equal(buyer.address);
        });

        it("历史订单保留偶数个提交取平均中位数及原截止规则", async function () {
            const { feedProtocol, optionsCore, feeder1, feeder2, feeder3, feeder4, feeder5, buyer, seller, admin } =
                await deployFeedProtocolFixture(false);

            const feeders = [feeder1, feeder2, feeder3, feeder4, feeder5];
            await registerFeeders(feedProtocol, feeders);
            const orderId = await createMatchedOrder(optionsCore, buyer, seller);

            const quoteModule = await ethers.getContractAt('QuoteModule', await optionsCore.quoteModule());
            await quoteModule.connect(admin).initializeInitialWindows();

            await feedProtocol.connect(buyer).requestFeedPublic(orderId, 0, 0);
            const reqId = Number(await feedProtocol.nextRequestId()) - 1;

            // Submit only 4 prices then manually finalize
            const prices = [1980, 1990, 2010, 2020].map(p => ethers.parseUnits(String(p), 18));
            for (let i = 0; i < 4; i++) {
                await feedProtocol.connect(feeders[i]).submitFeed(reqId, prices[i]);
            }

            // 需要先推进时间到 deadline 之后才能外部调用 finalizeFeed
            const request = await feedProtocol.getFeedRequest(reqId);
            await time.increaseTo(Number(request.deadline) + 1);

            // Manually finalize (4 >= 3 effectiveFeeds for Tier_5_3)
            await feedProtocol.finalizeFeed(reqId);

            const finalizedReq = await feedProtocol.getFeedRequest(reqId);
            expect(finalizedReq.finalized).to.equal(true);
            // [1980, 1990, 2010, 2020] → median = (1990+2010)/2 = 2000
            expect(finalizedReq.finalPrice).to.equal(ethers.parseUnits("2000", 18));
        });

        it("emit FeedSubmitted 和 FeedFinalized 事件", async function () {
            const { feedProtocol, optionsCore, feeder1, feeder2, feeder3, feeder4, feeder5, buyer, seller } =
                await loadFixture(deployFeedProtocolFixture);

            const feeders = [feeder1, feeder2, feeder3, feeder4, feeder5];
            await registerFeeders(feedProtocol, feeders);
            const orderId = await createMatchedOrder(optionsCore, buyer, seller);

            await feedProtocol.connect(buyer).requestFeedPublic(orderId, 0, 0);
            const reqId = Number(await feedProtocol.nextRequestId()) - 1;

            // First 4 submissions
            for (let i = 0; i < 4; i++) {
                await expect(
                    feedProtocol.connect(feeders[i]).submitFeed(reqId, ethers.parseUnits("2000", 18))
                ).to.emit(feedProtocol, "FeedSubmitted");
            }

            // 5th triggers finalize
            await expect(
                feedProtocol.connect(feeders[4]).submitFeed(reqId, ethers.parseUnits("2000", 18))
            ).to.emit(feedProtocol, "FeedFinalized");
        });

        it("重复提交 revert", async function () {
            const { feedProtocol, optionsCore, feeder1, feeder2, feeder3, feeder4, feeder5, buyer, seller } =
                await loadFixture(deployFeedProtocolFixture);

            const feeders = [feeder1, feeder2, feeder3, feeder4, feeder5];
            await registerFeeders(feedProtocol, feeders);
            const orderId = await createMatchedOrder(optionsCore, buyer, seller);

            await feedProtocol.connect(buyer).requestFeedPublic(orderId, 0, 0);
            const reqId = Number(await feedProtocol.nextRequestId()) - 1;

            await feedProtocol.connect(feeder1).submitFeed(reqId, ethers.parseUnits("2000", 18));

            await expect(
                feedProtocol.connect(feeder1).submitFeed(reqId, ethers.parseUnits("2000", 18))
            ).to.be.revertedWithCustomError(feedProtocol, "AlreadySubmitted");
        });

        it("price=0 revert", async function () {
            const { feedProtocol, optionsCore, feeder1, feeder2, feeder3, feeder4, feeder5, buyer, seller } =
                await loadFixture(deployFeedProtocolFixture);

            const feeders = [feeder1, feeder2, feeder3, feeder4, feeder5];
            await registerFeeders(feedProtocol, feeders);
            const orderId = await createMatchedOrder(optionsCore, buyer, seller);

            await feedProtocol.connect(buyer).requestFeedPublic(orderId, 0, 0);
            const reqId = Number(await feedProtocol.nextRequestId()) - 1;

            await expect(
                feedProtocol.connect(feeder1).submitFeed(reqId, 0)
            ).to.be.revertedWithCustomError(feedProtocol, "PriceMustBePositive");
        });
    });

    // ======================================================================
    // 喂价拒绝
    // ======================================================================
    describe("喂价拒绝", function () {
        it("活跃喂价员可以拒绝，计入 rejectedFeeds", async function () {
            const { feedProtocol, optionsCore, feeder1, feeder2, feeder3, feeder4, feeder5, buyer, seller } =
                await loadFixture(deployFeedProtocolFixture);

            const feeders = [feeder1, feeder2, feeder3, feeder4, feeder5];
            await registerFeeders(feedProtocol, feeders);
            const orderId = await createMatchedOrder(optionsCore, buyer, seller);

            await feedProtocol.connect(buyer).requestFeedPublic(orderId, 0, 0);
            const reqId = Number(await feedProtocol.nextRequestId()) - 1;

            await expect(
                feedProtocol.connect(feeder1).rejectFeed(reqId, "price not verifiable")
            ).to.emit(feedProtocol, "FeedRejected");

            const f = await feedProtocol.feeders(feeder1.address);
            expect(f.rejectedFeeds).to.equal(1);
        });

        it("3 提交 + 2 拒绝 → 所有人响应后自动 finalize（满足 effectiveFeeds=3）", async function () {
            const { feedProtocol, optionsCore, feeder1, feeder2, feeder3, feeder4, feeder5, buyer, seller } =
                await loadFixture(deployFeedProtocolFixture);

            const feeders = [feeder1, feeder2, feeder3, feeder4, feeder5];
            await registerFeeders(feedProtocol, feeders);
            const orderId = await createMatchedOrder(optionsCore, buyer, seller);

            await feedProtocol.connect(buyer).requestFeedPublic(orderId, 0, 0);
            const reqId = Number(await feedProtocol.nextRequestId()) - 1;

            // 3 个有效报价
            await feedProtocol.connect(feeder1).submitFeed(reqId, ethers.parseUnits("1990", 18));
            await feedProtocol.connect(feeder2).submitFeed(reqId, ethers.parseUnits("2000", 18));
            await feedProtocol.connect(feeder3).submitFeed(reqId, ethers.parseUnits("2010", 18));

            // 1 拒绝（此时 submittedCount=4, 还没到 totalFeeders=5）
            await feedProtocol.connect(feeder4).rejectFeed(reqId, "unavailable");

            // 第 5 个拒绝 → submittedCount=5 >= totalFeeders=5 → 自动 finalize（validCount=3 >= effectiveFeeds=3 ✓）
            await expect(
                feedProtocol.connect(feeder5).rejectFeed(reqId, "cannot verify")
            ).to.emit(feedProtocol, "FeedFinalized");

            const request = await feedProtocol.getFeedRequest(reqId);
            expect(request.finalized).to.equal(true);
            // median of [1990, 2000, 2010] = 2000
            expect(request.finalPrice).to.equal(ethers.parseUnits("2000", 18));
        });

        it("2 提交 + 3 拒绝 → 有效报价不足 → emit FeedFinalizeSkipped，请求保持 un-finalized", async function () {
            const { feedProtocol, optionsCore, feeder1, feeder2, feeder3, feeder4, feeder5, buyer, seller } =
                await loadFixture(deployFeedProtocolFixture);

            const feeders = [feeder1, feeder2, feeder3, feeder4, feeder5];
            await registerFeeders(feedProtocol, feeders);
            const orderId = await createMatchedOrder(optionsCore, buyer, seller);

            await feedProtocol.connect(buyer).requestFeedPublic(orderId, 0, 0);
            const reqId = Number(await feedProtocol.nextRequestId()) - 1;

            // 2 个有效报价
            await feedProtocol.connect(feeder1).submitFeed(reqId, ethers.parseUnits("2000", 18));
            await feedProtocol.connect(feeder2).submitFeed(reqId, ethers.parseUnits("2010", 18));

            // 3 个拒绝
            await feedProtocol.connect(feeder3).rejectFeed(reqId, "no");
            await feedProtocol.connect(feeder4).rejectFeed(reqId, "no");

            // 第 5 个拒绝 → submittedCount=5 >= totalFeeders=5 → 检查门槛 → validCount=2 < effectiveFeeds=3 → 跳过
            await expect(
                feedProtocol.connect(feeder5).rejectFeed(reqId, "no")
            ).to.emit(feedProtocol, "FeedFinalizeSkipped");

            const request = await feedProtocol.getFeedRequest(reqId);
            expect(request.finalized).to.equal(false); // 保持 un-finalized
        });

        it("reject 也计入 submittedCount", async function () {
            const { feedProtocol, optionsCore, feeder1, feeder2, feeder3, feeder4, feeder5, buyer, seller } =
                await loadFixture(deployFeedProtocolFixture);

            const feeders = [feeder1, feeder2, feeder3, feeder4, feeder5];
            await registerFeeders(feedProtocol, feeders);
            const orderId = await createMatchedOrder(optionsCore, buyer, seller);

            await feedProtocol.connect(buyer).requestFeedPublic(orderId, 0, 0);
            const reqId = Number(await feedProtocol.nextRequestId()) - 1;

            await feedProtocol.connect(feeder1).rejectFeed(reqId, "no");
            await feedProtocol.connect(feeder2).submitFeed(reqId, ethers.parseUnits("2000", 18));

            const request = await feedProtocol.getFeedRequest(reqId);
            expect(request.submittedCount).to.equal(2); // reject + submit both counted
        });
    });

    // ======================================================================
    // finalizeFeed 安全加固
    // ======================================================================
    describe("finalizeFeed 安全加固", function () {
        it("deadline 前外部调用 finalizeFeed 被拒绝", async function () {
            const { feedProtocol, optionsCore, feeder1, feeder2, feeder3, feeder4, feeder5, buyer, seller } =
                await loadFixture(deployFeedProtocolFixture);

            const feeders = [feeder1, feeder2, feeder3, feeder4, feeder5];
            await registerFeeders(feedProtocol, feeders);
            const orderId = await createMatchedOrder(optionsCore, buyer, seller);

            await feedProtocol.connect(buyer).requestFeedPublic(orderId, 0, 0);
            const reqId = Number(await feedProtocol.nextRequestId()) - 1;

            // 3 个有效报价（满足 effectiveFeeds=3），但 deadline 未到
            for (let i = 0; i < 3; i++) {
                await feedProtocol.connect(feeders[i]).submitFeed(reqId, ethers.parseUnits("2000", 18));
            }

            // 外部调用 finalizeFeed → 应被拒绝（deadline not reached）
            await expect(
                feedProtocol.finalizeFeed(reqId)
            ).to.be.revertedWithCustomError(feedProtocol, "DeadlineNotReached");
        });

        it("有效报价数不足 effectiveFeeds 时 finalize 被拒绝", async function () {
            const { feedProtocol, optionsCore, feeder1, feeder2, feeder3, feeder4, feeder5, buyer, seller } =
                await loadFixture(deployFeedProtocolFixture);

            const feeders = [feeder1, feeder2, feeder3, feeder4, feeder5];
            await registerFeeders(feedProtocol, feeders);
            const orderId = await createMatchedOrder(optionsCore, buyer, seller);

            await feedProtocol.connect(buyer).requestFeedPublic(orderId, 0, 0);
            const reqId = Number(await feedProtocol.nextRequestId()) - 1;

            // 只提交 2 个（Tier_5_3 需 effectiveFeeds=3）
            for (let i = 0; i < 2; i++) {
                await feedProtocol.connect(feeders[i]).submitFeed(reqId, ethers.parseUnits("2000", 18));
            }

            // 推进时间到 deadline 之后
            const request = await feedProtocol.getFeedRequest(reqId);
            await time.increaseTo(Number(request.deadline) + 1);

            // 外部调用 finalizeFeed → 应被拒绝（insufficient valid feeds）
            await expect(
                feedProtocol.finalizeFeed(reqId)
            ).to.be.revertedWithCustomError(feedProtocol, "InsufficientValidFeedsForTier");
        });

        it("新初始请求即使满足门槛也禁止截止后回传", async function () {
            const { feedProtocol, optionsCore, feeder1, feeder2, feeder3, feeder4, feeder5, buyer, seller } =
                await loadFixture(deployFeedProtocolFixture);

            const feeders = [feeder1, feeder2, feeder3, feeder4, feeder5];
            await registerFeeders(feedProtocol, feeders);
            const orderId = await createMatchedOrder(optionsCore, buyer, seller);

            await feedProtocol.connect(buyer).requestFeedPublic(orderId, 0, 0);
            const reqId = Number(await feedProtocol.nextRequestId()) - 1;

            // 提交 3 个（= effectiveFeeds Tier_5_3）
            for (let i = 0; i < 3; i++) {
                await feedProtocol.connect(feeders[i]).submitFeed(reqId, ethers.parseUnits("2000", 18));
            }

            // 推进时间到 deadline 之后
            const request = await feedProtocol.getFeedRequest(reqId);
            await time.increaseTo(Number(request.deadline) + 1);

            // Initial requests must reach NST before the deadline, not merely collect prices.
            await expect(feedProtocol.finalizeFeed(reqId))
                .to.be.reverted;

            const finalized = await feedProtocol.getFeedRequest(reqId);
            expect(finalized.finalized).to.equal(false);
        });
    });

    // ======================================================================
    // Finalize 回调 OptionsCore
    // ======================================================================
    describe("Finalize → OptionsCore 回调", function () {
        it("rejects expired initial external consensus even from the official operator", async function () {
            const {
                feedProtocol,
                optionsCore,
                feeder1,
                feeder2,
                feeder3,
                feeder4,
                feeder5,
                buyer,
                seller,
                admin,
            } = await loadFixture(deployFeedProtocolFixture);

            await registerFeeders(feedProtocol, [feeder1, feeder2, feeder3, feeder4, feeder5]);
            const orderId = await createMatchedOrder(optionsCore, buyer, seller);
            await feedProtocol.connect(buyer).requestFeedPublic(orderId, 0, 0);
            const requestId = Number(await feedProtocol.nextRequestId()) - 1;
            const request = await feedProtocol.getFeedRequest(requestId);
            await time.increaseTo(Number(request.deadline) + 1);

            const finalPrice = ethers.parseUnits("2050", 18);
            await expect(feedProtocol.connect(admin).submitExternalConsensus(requestId, finalPrice))
                .to.be.reverted;

            const finalized = await feedProtocol.getFeedRequest(requestId);
            expect(finalized.finalized).to.equal(false);
            expect((await optionsCore.getOrder(orderId)).strikePrice).to.equal(0);
            await optionsCore.cancelInitialWindowTimeout(orderId);
            expect((await optionsCore.getOrder(orderId)).status).to.equal(10);
        });

        it("finalizes active feeder consensus and updates the order", async function () {
            const { feedProtocol, optionsCore, feeder1, feeder2, feeder3, feeder4, feeder5, buyer, seller } =
                await loadFixture(deployFeedProtocolFixture);

            const feeders = [feeder1, feeder2, feeder3, feeder4, feeder5];
            await registerFeeders(feedProtocol, feeders);
            const orderId = await createMatchedOrder(optionsCore, buyer, seller);
            await feedProtocol.connect(buyer).requestFeedPublic(orderId, 0, 0);
            const requestId = Number(await feedProtocol.nextRequestId()) - 1;

            const finalPrice = ethers.parseUnits("2050", 18);
            for (const feeder of feeders) {
                await feedProtocol.connect(feeder).submitFeed(requestId, finalPrice);
            }

            const finalized = await feedProtocol.getFeedRequest(requestId);
            let order = await optionsCore.getOrder(orderId);
            expect(finalized.finalized).to.equal(true);
            expect(finalized.finalPrice).to.equal(finalPrice);
            expect(order.status).to.equal(2);
            await optionsCore.connect(seller).confirmTradeAfterInitialFeed(orderId);
            order = await optionsCore.getOrder(orderId);
            expect(order.status).to.equal(4);
            expect(order.lastFeedPrice).to.equal(finalPrice);
        });

        it("初始喂价完成后 OptionsCore 订单状态变为 LIVE", async function () {
            const { feedProtocol, optionsCore, feeder1, feeder2, feeder3, feeder4, feeder5, buyer, seller } =
                await loadFixture(deployFeedProtocolFixture);

            const feeders = [feeder1, feeder2, feeder3, feeder4, feeder5];
            await registerFeeders(feedProtocol, feeders);
            const orderId = await createMatchedOrder(optionsCore, buyer, seller);

            // Request initial feed
            await feedProtocol.connect(buyer).requestFeedPublic(orderId, 0, 0);
            const reqId = Number(await feedProtocol.nextRequestId()) - 1;

            // Submit all 5
            for (let i = 0; i < 5; i++) {
                await feedProtocol.connect(feeders[i]).submitFeed(reqId, ethers.parseUnits("2000", 18));
            }

            // Verify callback effect
            let order = await optionsCore.getOrder(orderId);
            expect(order.status).to.equal(2); // MATCHED, waiting for seller confirmation
            expect(order.strikePrice).to.equal(ethers.parseUnits("2000", 18));
            await optionsCore.connect(seller).confirmTradeAfterInitialFeed(orderId);
            order = await optionsCore.getOrder(orderId);
            expect(order.status).to.equal(4); // LIVE
        });
    });

    describe("Seller final feed margin grace", function () {
        it("records a charged failed final feed when seller margin is insufficient", async function () {
            const { feedProtocol, optionsCore, feeder1, feeder2, feeder3, feeder4, feeder5, buyer, seller, usdt } =
                await loadFixture(deployFeedProtocolFixture);

            const feeders = [feeder1, feeder2, feeder3, feeder4, feeder5];
            const orderId = await makeOrderLiveThroughInitialFeed(
                feedProtocol,
                optionsCore,
                buyer,
                seller,
                feeders,
                1000,
                1000,
                1500
            );

            const fee = (await feedProtocol.tierConfigs(0)).totalFee;
            const beforeSeller = await usdt.balanceOf(seller.address);
            await expect(feedProtocol.connect(seller).requestFeedPublic(orderId, 2, 0))
                .to.emit(feedProtocol, "SellerFinalFeedRequestFailed");

            const afterSeller = await usdt.balanceOf(seller.address);
            expect(beforeSeller - afterSeller).to.equal(fee);

            const failedRequestId = Number(await feedProtocol.nextRequestId()) - 1;
            const failedRequest = await feedProtocol.getFeedRequest(failedRequestId);
            expect(failedRequest.orderId).to.equal(orderId);
            expect(failedRequest.feedType).to.equal(2);
            expect(failedRequest.finalized).to.equal(true);
            expect(failedRequest.requester).to.equal(seller.address);
            expect(await feedProtocol.feedRequestFailureReason(failedRequestId)).to.equal("seller_margin_insufficient");
            expect(await feedProtocol.sellerFinalFeedGraceDeadline(orderId)).to.be.gt(0);

            const order = await optionsCore.getOrder(orderId);
            expect(order.status).to.equal(4);
        });

        it("blocks buyer final feed during seller top-up grace and allows it after timeout", async function () {
            const { feedProtocol, optionsCore, feeder1, feeder2, feeder3, feeder4, feeder5, buyer, seller, admin } =
                await loadFixture(deployFeedProtocolFixture);

            const feeders = [feeder1, feeder2, feeder3, feeder4, feeder5];
            const orderId = await makeOrderLiveThroughInitialFeed(
                feedProtocol,
                optionsCore,
                buyer,
                seller,
                feeders,
                1000,
                1000,
                1500
            );

            await feedProtocol.connect(seller).requestFeedPublic(orderId, 2, 0);
            const deadline = await feedProtocol.sellerFinalFeedGraceDeadline(orderId);
            expect(deadline).to.be.gt(0);

            await expect(
                feedProtocol.connect(buyer).requestFeedPublic(orderId, 2, 0)
            ).to.be.revertedWithCustomError(feedProtocol, "SellerFinalFeedGraceActive");

            await time.increaseTo(Number(deadline) + 1);
            await feedProtocol.connect(buyer).requestFeedPublic(orderId, 2, 0);

            const order = await optionsCore.getOrder(orderId);
            expect(order.status).to.equal(5);
        });

        it("blocks final feed requests while a margin-call countdown is active", async function () {
            const { feedProtocol, optionsCore, marginCallManager, feeder1, feeder2, feeder3, feeder4, feeder5, buyer, seller, admin } =
                await loadFixture(deployFeedProtocolFixture);

            const feeders = [feeder1, feeder2, feeder3, feeder4, feeder5];
            const orderId = await makeOrderLiveThroughInitialFeed(
                feedProtocol,
                optionsCore,
                buyer,
                seller,
                feeders,
                1500,
                1000,
                2000
            );

            await marginCallManager.connect(admin).triggerMarginCall(orderId, true);

            await expect(
                feedProtocol.connect(seller).requestFeedPublic(orderId, 2, 0)
            ).to.be.revertedWithCustomError(feedProtocol, "MarginCallMustBeResolvedFirst");

            const order = await optionsCore.getOrder(orderId);
            expect(order.status).to.equal(4);
        });
    });

    describe("Feed failure rollback", function () {
        it("marks a final feed as failed and rolls the order back to LIVE", async function () {
            const { feedProtocol, optionsCore, feeder1, feeder2, feeder3, feeder4, feeder5, buyer, seller, admin } =
                await loadFixture(deployFeedProtocolFixture);

            const feeders = [feeder1, feeder2, feeder3, feeder4, feeder5];
            const orderId = await makeOrderLiveThroughInitialFeed(feedProtocol, optionsCore, buyer, seller, feeders);

            await feedProtocol.connect(seller).requestFeedPublic(orderId, 2, 0);
            const requestId = Number(await feedProtocol.nextRequestId()) - 1;

            let order = await optionsCore.getOrder(orderId);
            expect(order.status).to.equal(5);
            expect(order.finalFeedRequestedAt).to.be.gt(0);

            await expect(feedProtocol.connect(admin).markFeedRequestFailed(requestId, "non_trading_session"))
                .to.emit(feedProtocol, "FeedRequestFailed");

            const request = await feedProtocol.getFeedRequest(requestId);
            expect(request.finalized).to.equal(true);
            expect(request.finalPrice).to.equal(0);
            expect(await feedProtocol.feedRequestFailureReason(requestId)).to.equal("non_trading_session");

            order = await optionsCore.getOrder(orderId);
            expect(order.status).to.equal(4);
            expect(order.finalFeedRequestedAt).to.equal(0);
        });

        it("marks a new initial feed failed and cancels instead of relocking the RFQ", async function () {
            const { feedProtocol, optionsCore, feeder1, feeder2, feeder3, feeder4, feeder5, buyer, seller, admin } =
                await loadFixture(deployFeedProtocolFixture);

            await registerFeeders(feedProtocol, [feeder1, feeder2, feeder3, feeder4, feeder5]);
            const orderId = await createMatchedOrder(optionsCore, buyer, seller);

            await feedProtocol.connect(buyer).requestFeedPublic(orderId, 0, 0);
            const requestId = Number(await feedProtocol.nextRequestId()) - 1;
            let order = await optionsCore.getOrder(orderId);
            expect(order.status).to.equal(3);

            await feedProtocol.connect(admin).markFeedRequestFailed(requestId, "non_trading_session");

            const request = await feedProtocol.getFeedRequest(requestId);
            expect(request.finalized).to.equal(true);
            expect(await feedProtocol.feedRequestFailureReason(requestId)).to.equal("non_trading_session");

            order = await optionsCore.getOrder(orderId);
            expect(order.status).to.equal(10);
        });
    });
});
