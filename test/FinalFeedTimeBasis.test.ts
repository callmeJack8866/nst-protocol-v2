/**
 * FinalFeedTimeBasis — 终轮喂价时间基准测试
 *
 * 验证：
 *  1. earlyExercise 后 order.finalFeedRequestedAt = block.timestamp
 *  2. onFeedRequested(Final) 后 order.finalFeedRequestedAt = block.timestamp
 *  3. updateOrderFinalFeedRequestedAt 权限检查（非 SETTLEMENT_ROLE revert）
 */
import { expect } from "chai";
import { getQuoteModuleFactory } from './quoteModuleFactory';
import { ethers, upgrades } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-toolbox/network-helpers";
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';

const UNITS = (n: number | string) => ethers.parseUnits(String(n), 18);
let currentUsdtAddress = ethers.ZeroAddress;

const frontendRequire = createRequire(resolve('frontend/package.json'));
const loadFrontend = (file: string) => {
    const mod = { exports: {} };
    const code = frontendRequire('esbuild').buildSync({ entryPoints: [file], bundle: true, write: false,
        platform: 'node', format: 'cjs', external: ['ethers'] }).outputFiles[0].text;
    new Function('require', 'module', 'exports', code)(require, mod, mod.exports);
    return mod.exports as any;
};

function frontendAction(file: string, name: string, deps: Record<string, unknown>) {
    const tree = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.ES2022, true);
    let declaration: ts.VariableDeclaration | undefined;
    const visit = (node: ts.Node) => {
        if (ts.isVariableDeclaration(node) && node.name.getText(tree) === name) declaration = node;
        else if (!declaration) ts.forEachChild(node, visit);
    };
    visit(tree);
    const initializer = declaration?.initializer;
    if (!initializer) throw Error(`Missing frontend action ${name}`);
    const expression = ts.isCallExpression(initializer) && initializer.expression.getText(tree) === 'useCallback'
        ? initializer.arguments[0] : initializer;
    const js = ts.transpileModule(`return (${expression.getText(tree)});`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    return new Function(...Object.keys(deps), js)(...Object.values(deps));
}

async function bindMyOrdersExercise(fixture: any, signer: any) {
    const page = 'frontend/src/pages/MyOrders.tsx';
    const utilities = loadFrontend('frontend/src/utils/exerciseSellerFeed.ts');
    const funding = loadFrontend('frontend/src/utils/tokenFunding.ts');
    const { FeedProtocolABI, ERC20ABI } = loadFrontend('frontend/src/contracts/abis.ts');
    const { ORDER_STATUS, FEED_TYPE, FEED_TIER } = loadFrontend('frontend/src/constants/orderStatus.ts');
    const chainId = Number((await ethers.provider.getNetwork()).chainId);
    expect(chainId).to.equal(31337); // A triggered acceptance must never use a remote wallet.
    const provider = { getSigner: (payer: string) => {
        expect(payer.toLowerCase()).to.equal(signer.address.toLowerCase());
        return signer;
    }, send: (method: string, args: any[]) => method === 'eth_accounts' ? [signer.address] : ethers.provider.send(method, args) };
    const account = signer.address;
    const getContractAddresses = () => fixture.addresses;
    const noop = () => {};
    const messages: string[] = [];
    let confirmed: Record<number, any> = {};
    let sends = 0;
    const requestFeed = frontendAction('frontend/src/hooks/useFeedAndPoints.ts', 'requestFeed', {
        provider, chainId, getContractAddresses, FeedProtocolABI, ERC20ABI,
        Contract: ethers.Contract, parseUnits: ethers.parseUnits, ...funding, ...utilities,
        setIsLoading: noop, setError: noop,
    });
    const deps = { ...utilities, FEED_TIER, FEED_TYPE, ORDER_STATUS, provider, chainId, account, getContractAddresses,
        isSameAddress: (a: string, b: string) => a.toLowerCase() === b.toLowerCase(),
        targetChain: { chainId }, readProvider: ethers.provider, withFeedReadTimeout: (work: Promise<unknown>) => work,
        dynamicWalletSession: { current: { provider, chainId, account } },
        setConfirmedExerciseFeeds: (next: (value: Record<number, any>) => Record<number, any>) => { confirmed = next(confirmed); },
        setWorkingOrderId: noop, refreshOrders: noop, showToast: (_: string, message: string) => messages.push(message),
        exerciseFeedInFlight: { current: false }, getStatusValue: (o: any) => Number(o.status),
        openVbfModal: () => { throw Error('Normal-feed acceptance must not use the VBF route'); },
        requestFeed: (...args: any[]) => { sends++; return requestFeed(...args); },
    };
    const startExerciseFeed = frontendAction(page, 'startExerciseFeed', { ...deps,
        verifyExerciseFeed: frontendAction(page, 'verifyExerciseFeed', deps),
        handleStandardFeed: frontendAction(page, 'handleStandardFeed', deps),
        applyExerciseFeedReceipt: frontendAction(page, 'applyExerciseFeedReceipt', deps),
    });
    return { chainId, messages, result: (orderId: number) => confirmed[orderId], sends: () => sends,
        sellerClick: frontendAction(page, 'handleSellerExerciseFeed', { ...deps, startExerciseFeed }),
        buyerClick: frontendAction(page, 'handleTimeoutFinalFeed', { ...deps, startExerciseFeed }) };
}

describe("FinalFeedTimeBasis — 终轮喂价时间基准", function () {

    async function deployFixture() {
        const [admin, buyer, seller, feeder1, feeder2, feeder3, feeder4, feeder5] =
            await ethers.getSigners();

        const MockERC20 = await ethers.getContractFactory("MockERC20");
        const usdt = await MockERC20.deploy("USDT", "USDT", 18);
        await usdt.waitForDeployment();
        currentUsdtAddress = await usdt.getAddress();

        const MINT = UNITS(500_000);
        for (const s of [admin, buyer, seller, feeder1, feeder2, feeder3, feeder4, feeder5]) {
            await usdt.mint(s.address, MINT);
        }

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

        const OptionsSettlement = await ethers.getContractFactory("OptionsSettlement");
        const optionsSettlement = await upgrades.deployProxy(OptionsSettlement, [
            await optionsCore.getAddress(), await config.getAddress(),
            await vaultManager.getAddress(), await usdt.getAddress(), admin.address
        ], { kind: "uups" });

        await optionsSettlement.waitForDeployment();

        const FeedProtocol = await ethers.getContractFactory("FeedProtocol");
        const feedProtocol = await upgrades.deployProxy(FeedProtocol, [
            await config.getAddress(), await usdt.getAddress(), admin.address
        ], { kind: "uups" });

        await feedProtocol.waitForDeployment();

        // 角色配置
        const WRITER_ROLE = ethers.keccak256(ethers.toUtf8Bytes("WRITER_ROLE"));
        const CORE_ROLE = ethers.keccak256(ethers.toUtf8Bytes("CORE_ROLE"));
        const VAULT_OP = ethers.keccak256(ethers.toUtf8Bytes("VAULT_OPERATOR_ROLE"));
        const FEED_PROTOCOL_ROLE = ethers.keccak256(ethers.toUtf8Bytes("FEED_PROTOCOL_ROLE"));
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
        await vaultManager.connect(admin).grantRole(VAULT_OP, await optionsSettlement.getAddress());
        await optionsCore.connect(admin).grantRole(FEED_PROTOCOL_ROLE, await feedProtocol.getAddress());
        await optionsCore.connect(admin).grantRole(SETTLEMENT_ROLE, await optionsSettlement.getAddress());
        // admin 也授 SETTLEMENT_ROLE + FEED_PROTOCOL_ROLE 方便测试
        await optionsCore.connect(admin).grantRole(SETTLEMENT_ROLE, admin.address);
        await optionsCore.connect(admin).grantRole(FEED_PROTOCOL_ROLE, admin.address);
        await feedProtocol.connect(admin).setOptionsCore(await optionsCore.getAddress());

        // Approvals
        const ocAddr = await optionsCore.getAddress();
        const vmAddr = await vaultManager.getAddress();
        const osAddr = await optionsSettlement.getAddress();
        for (const s of [buyer, seller]) {
            await usdt.connect(s).approve(ocAddr, MINT);
            await usdt.connect(s).approve(vmAddr, MINT);
            await usdt.connect(s).approve(osAddr, MINT);
        }

        return {
            usdt, config, vaultManager, optionsCore, optionsSettlement, feedProtocol,
            admin, buyer, seller, feeder1,
        };
    }

    /** 创建已匹配订单；可按 #270 的条件指定 T+0。 */
    async function createMatchedOrder(oc: any, buyer: any, seller: any, exerciseDelay = 1) {
        const exp = (await time.latest()) + 86400 * 30;
        await oc.connect(buyer).createBuyerRFQ(
            "Gold", "XAU", "SH", "CN", "600.00",
            0, UNITS(10000), exp,
            1000,
            0, 0, 0,
            0, 0, 0, 0,
            1000,
            0, 7200, 0, 0, 0,
            currentUsdtAddress,
            0, 0, ethers.ZeroAddress,
            86400, 7200,
            false, exerciseDelay, 0, 0, 0,
            0
        );
        const orderId = Number(await oc.nextOrderId()) - 1;
        await oc.connect(seller).submitQuote(orderId, 500, 1200, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
        const quoteId = Number(await oc.nextQuoteId()) - 1;
        await oc.connect(buyer).acceptQuote(quoteId);
        return orderId;
    }

    /** admin 直接调 processFeedCallback(Initial) 进入 LIVE */
    async function makeOrderLive(oc: any, admin: any, orderId: number) {
        await oc.connect(admin).processFeedCallback(orderId, 0, UNITS(600));
        const order = await oc.getOrder(orderId);
        await oc.connect(await ethers.getSigner(order.seller)).confirmTradeAfterInitialFeed(orderId);
    }

    async function deployExerciseAcceptanceFixture() {
        const data = await deployFixture();
        const { config, usdt, feedProtocol, optionsCore, feeder1 } = data;
        const addresses = { Config: await config.getAddress(), USDT: await usdt.getAddress(),
            FeedProtocol: await feedProtocol.getAddress(), OptionsCore: await optionsCore.getAddress() };
        // Match the current testnet standard tier, configured as 1/1 for 3 USDT.
        await feedProtocol.setTierConfig(0, 1, 1, UNITS(1), UNITS(2), UNITS(3));
        const stake = await config.minFeederStake();
        await usdt.connect(feeder1).approve(addresses.FeedProtocol, stake);
        await feedProtocol.connect(feeder1).registerFeeder(stake);
        return { ...data, addresses };
    }

    describe('#270 seller My Orders acceptance — actual local EVM receipt', function () {
        it('the T+0 seller click creates one final Feed within ten minutes, pays once, and removes buyer takeover', async function () {
            const data = await loadFixture(deployExerciseAcceptanceFixture);
            const { optionsCore, optionsSettlement, config, usdt, feedProtocol, admin, buyer, seller } = data;
            const orderId = await createMatchedOrder(optionsCore, buyer, seller, 0);
            await makeOrderLive(optionsCore, admin, orderId);
            expect((await optionsCore.getOrder(orderId)).exerciseDelay).to.equal(0);
            await optionsSettlement.connect(buyer).earlyExercise(orderId);
            const round = await optionsCore.getOrder(orderId);
            expect(round.status).to.equal(5);
            expect(round.marginCallDeadline).to.equal(0);
            const deadline = Number(round.finalFeedRequestedAt + await config.closingFeedDeadline());
            const buyerUi = await bindMyOrdersExercise(data, buyer);
            const sellerUi = await bindMyOrdersExercise(data, seller);
            await buyerUi.buyerClick(round);
            expect(buyerUi.sends()).to.equal(0);
            expect(buyerUi.messages.at(-1)).to.contain('仍在卖方发起行权喂价的期限内');

            await time.increase(120);
            const before = await usdt.balanceOf(seller.address);
            await sellerUi.sellerClick(round);
            const created = sellerUi.result(orderId);
            expect(created, sellerUi.messages.join(' | ')).to.exist;
            expect(created.createdAt).to.be.lessThan(deadline);
            const onchain = await feedProtocol.getFeedRequest(created.requestId);
            expect(onchain.orderId).to.equal(orderId);
            expect(onchain.feedType).to.equal(2);
            expect(onchain.requester).to.equal(seller.address);
            expect(onchain.finalized).to.equal(false);
            const receipt = await ethers.provider.getTransactionReceipt(created.txHash);
            expect(receipt?.status).to.equal(1);
            const fee = before - await usdt.balanceOf(seller.address);
            expect(fee).to.equal(UNITS(3));
            expect(sellerUi.messages.at(-1)).to.contain('等待第三方喂价');

            const newRound = await optionsCore.getOrder(orderId);
            await sellerUi.sellerClick(newRound);
            expect(sellerUi.sends()).to.equal(1);
            expect(sellerUi.messages.at(-1)).to.contain('已有行权喂价');
            expect(before - await usdt.balanceOf(seller.address)).to.equal(fee);
            await time.increaseTo(Number(onchain.deadline) + 1);
            await buyerUi.buyerClick(await optionsCore.getOrder(orderId));
            expect(buyerUi.sends()).to.equal(0);
            expect(buyerUi.messages.at(-1)).to.contain('已有行权喂价');
            expect(await feedProtocol.getOrderFeedRequests(orderId)).to.deep.equal([BigInt(created.requestId)]);
            console.log('SELLER_WINDOW_EVIDENCE ' + JSON.stringify({ chainId: sellerUi.chainId, orderId, requestId: created.requestId,
                receiptStatus: receipt?.status, txHash: created.txHash, payer: 'seller', createdAt: created.createdAt, deadline,
                feeUSDT: ethers.formatEther(fee), sellerRequestCount: sellerUi.sends(), buyerRequestCount: buyerUi.sends() }));
        });

        it('an untouched round can only be started by the buyer after the seller window', async function () {
            const data = await loadFixture(deployExerciseAcceptanceFixture);
            const { optionsCore, optionsSettlement, config, feedProtocol, admin, buyer, seller } = data;
            const orderId = await createMatchedOrder(optionsCore, buyer, seller, 0);
            await makeOrderLive(optionsCore, admin, orderId);
            await optionsSettlement.connect(buyer).earlyExercise(orderId);
            const round = await optionsCore.getOrder(orderId);
            const deadline = Number(round.finalFeedRequestedAt + await config.closingFeedDeadline());
            await time.increaseTo(deadline);
            const sellerUi = await bindMyOrdersExercise(data, seller);
            const buyerUi = await bindMyOrdersExercise(data, buyer);
            await sellerUi.sellerClick(round);
            expect(sellerUi.sends()).to.equal(0);
            expect(sellerUi.messages.at(-1)).to.contain('期限已过');
            await buyerUi.buyerClick(round);
            const created = buyerUi.result(orderId);
            expect(created, buyerUi.messages.join(' | ')).to.exist;
            expect(created.createdAt).to.be.greaterThanOrEqual(deadline);
            expect((await feedProtocol.getFeedRequest(created.requestId)).requester).to.equal(buyer.address);
            expect(await feedProtocol.getOrderFeedRequests(orderId)).to.deep.equal([BigInt(created.requestId)]);
            console.log('BUYER_TAKEOVER_EVIDENCE ' + JSON.stringify({ chainId: buyerUi.chainId, orderId, requestId: created.requestId,
                txHash: created.txHash, payer: 'buyer', createdAt: created.createdAt, deadline, buyerRequestCount: buyerUi.sends() }));
        });
    });

    // ==================== 测试 ====================

    describe("earlyExercise 写入 finalFeedRequestedAt", function () {
        it("earlyExercise 后 finalFeedRequestedAt 等于 block.timestamp", async function () {
            const { optionsCore, optionsSettlement, admin, buyer, seller } = await loadFixture(deployFixture);

            const orderId = await createMatchedOrder(optionsCore, buyer, seller);
            await makeOrderLive(optionsCore, admin, orderId);

            // 确认初始状态 finalFeedRequestedAt = 0
            let order = await optionsCore.getOrder(orderId);
            expect(order.status).to.equal(4); // LIVE
            expect(order.finalFeedRequestedAt).to.equal(0);

            // 买方提前行权
            await time.increase(86400 + 1);
            await optionsSettlement.connect(buyer).earlyExercise(orderId);

            // 验证
            order = await optionsCore.getOrder(orderId);
            expect(order.status).to.equal(5); // WAITING_FINAL_FEED
            expect(order.finalFeedRequestedAt).to.be.gt(0);

            // finalFeedRequestedAt 应接近当前 block.timestamp
            const latestTime = await time.latest();
            expect(order.finalFeedRequestedAt).to.equal(latestTime);
        });
    });

    describe("onFeedRequested(Final) 写入 finalFeedRequestedAt", function () {
        it("FeedProtocol 路径请求终轮喂价后 finalFeedRequestedAt 被写入", async function () {
            const { optionsCore, admin, buyer, seller } = await loadFixture(deployFixture);

            const orderId = await createMatchedOrder(optionsCore, buyer, seller);
            await makeOrderLive(optionsCore, admin, orderId);

            // 确认初始
            let order = await optionsCore.getOrder(orderId);
            expect(order.finalFeedRequestedAt).to.equal(0);

            // admin 具备 FEED_PROTOCOL_ROLE，模拟 FeedProtocol 调用 onFeedRequested
            await optionsCore.connect(admin).onFeedRequested(orderId, 2); // FeedType.Final=2

            order = await optionsCore.getOrder(orderId);
            expect(order.status).to.equal(5); // WAITING_FINAL_FEED
            expect(order.finalFeedRequestedAt).to.be.gt(0);

            const latestTime = await time.latest();
            expect(order.finalFeedRequestedAt).to.equal(latestTime);
        });
    });

    describe("权限控制", function () {
        it("非 SETTLEMENT_ROLE 不能调用 updateOrderFinalFeedRequestedAt", async function () {
            const { optionsCore, buyer, seller } = await loadFixture(deployFixture);

            const orderId = await createMatchedOrder(optionsCore, buyer, seller);

            // buyer 无 SETTLEMENT_ROLE → 应 revert
            await expect(
                optionsCore.connect(buyer).updateOrderFinalFeedRequestedAt(orderId, 12345)
            ).to.be.reverted;
        });
    });

    describe("字段不被其他操作意外覆盖", function () {
        it("processFeedCallback(Final) 不会覆盖已写入的 finalFeedRequestedAt", async function () {
            const { optionsCore, optionsSettlement, admin, buyer, seller } = await loadFixture(deployFixture);

            const orderId = await createMatchedOrder(optionsCore, buyer, seller);
            await makeOrderLive(optionsCore, admin, orderId);

            // earlyExercise 写入 finalFeedRequestedAt
            await time.increase(86400 + 1);
            await optionsSettlement.connect(buyer).earlyExercise(orderId);
            let order = await optionsCore.getOrder(orderId);
            const originalRequestedAt = order.finalFeedRequestedAt;
            expect(originalRequestedAt).to.be.gt(0);

            // 推进 5 秒后 processFeedCallback(Final) → PENDING_SETTLEMENT
            await time.increase(5);
            await optionsCore.connect(admin).processFeedCallback(orderId, 2, UNITS(650)); // FeedType.Final=2

            // finalFeedRequestedAt 应保持不变（喂价完成不覆盖请求发起时间）
            order = await optionsCore.getOrder(orderId);
            expect(order.status).to.equal(6); // PENDING_SETTLEMENT
            expect(order.finalFeedRequestedAt).to.equal(originalRequestedAt);
        });
    });
});
