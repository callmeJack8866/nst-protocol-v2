"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.Indexer = exports.ChainReader = exports.PacedRpcProvider = void 0;
exports.decodeInitialWindowCancellation = decodeInitialWindowCancellation;
const ethers_1 = require("ethers");
const domain_1 = require("./domain");
const abi_json_1 = __importDefault(require("./generated/abi.json"));
const crypto_1 = require("./crypto");
const json = (v) => JSON.stringify(v, (_, x) => typeof x === 'bigint' ? x.toString() : x);
const permits = new Map();
const initialWindowEvents = new ethers_1.Interface(['event InitialWindowTimeout(uint256 indexed orderId,bool confirmationTimeout,uint256 buyerRefund,uint256 sellerRefund,uint256 timestamp)']);
const exerciseCall = new ethers_1.Interface(['function earlyExercise(uint256 orderId)']);
function decodeInitialWindowCancellation(receipt, module, orderId, blockNumber, decimals) {
    if (receipt?.status !== 1 || receipt.blockNumber !== blockNumber)
        return null;
    for (const log of receipt.logs || []) {
        if (String(log.address).toLowerCase() !== module.toLowerCase())
            continue;
        let event;
        try {
            event = initialWindowEvents.parseLog(log);
        }
        catch {
            continue;
        }
        if (event?.name !== 'InitialWindowTimeout' || Number(event.args.orderId) !== orderId)
            continue;
        return { cancellationReason: event.args.confirmationTimeout ? 'initial_confirmation_timeout' : 'initial_feed_timeout', cancellationTransaction: String(receipt.hash), outcomes: `取消退款记录（服务费另计）：买方 ${(0, ethers_1.formatUnits)(event.args.buyerRefund, decimals)} USDT，卖方 ${(0, ethers_1.formatUnits)(event.args.sellerRefund, decimals)} USDT；以链上回执为准，不等同于当前钱包到账` };
    }
    return null;
}
class PacedRpcProvider extends ethers_1.JsonRpcProvider {
    endpoint;
    intervalMs;
    constructor(request, chainId, endpoint, intervalMs) {
        super(request, chainId, { staticNetwork: true, cacheTimeout: -1, batchMaxCount: 1 });
        this.endpoint = endpoint;
        this.intervalMs = intervalMs;
    }
    async send(method, params) {
        if (this.intervalMs > 0) {
            let channel = permits.get(this.endpoint);
            if (!channel) {
                channel = { tail: Promise.resolve(), next: 0 };
                permits.set(this.endpoint, channel);
            }
            const shared = channel;
            const permit = shared.tail.then(async () => { const delay = shared.next - Date.now(); if (delay > 0)
                await new Promise(resolve => setTimeout(resolve, delay)); shared.next = Date.now() + this.intervalMs; });
            shared.tail = permit.catch(() => { });
            await permit;
        }
        return super.send(method, params);
    }
}
exports.PacedRpcProvider = PacedRpcProvider;
class ChainReader {
    db;
    config;
    provider;
    stateProvider;
    core;
    feed;
    risk;
    constructor(db, config) {
        this.db = db;
        this.config = config;
        const request = new ethers_1.FetchRequest(config.chain.rpc);
        request.timeout = 10000;
        request.setThrottleParams({ maxAttempts: 2, slotInterval: 1000 });
        // Public endpoints may reject JSON-RPC batches even when individual methods work.
        this.provider = new PacedRpcProvider(request, config.chain.id, config.chain.rpc, config.chain.intervalMs || 0);
        if (config.chain.stateRpc && config.chain.stateRpc !== config.chain.rpc) {
            const state = new ethers_1.FetchRequest(config.chain.stateRpc);
            state.timeout = 10000;
            state.setThrottleParams({ maxAttempts: 2, slotInterval: 1000 });
            this.stateProvider = new PacedRpcProvider(state, config.chain.id, config.chain.stateRpc, config.chain.intervalMs || 0);
        }
        else
            this.stateProvider = this.provider;
        this.core = new ethers_1.Contract(config.chain.core, abi_json_1.default.core, this.stateProvider);
        this.feed = new ethers_1.Contract(config.chain.feed, abi_json_1.default.feed, this.stateProvider);
        this.risk = (0, ethers_1.isAddress)(config.chain.marginReader) ? new ethers_1.Contract(config.chain.marginReader, abi_json_1.default.risk, this.stateProvider) : null;
    }
    destroy() { this.provider.destroy(); if (this.stateProvider !== this.provider)
        this.stateProvider.destroy(); }
    async finalizedBlock() { const heights = await Promise.all(this.stateProvider === this.provider ? [this.provider.getBlockNumber()] : [this.provider.getBlockNumber(), this.stateProvider.getBlockNumber()]); const block = Math.min(...heights) - this.config.chain.confirmations; if (block < 0)
        throw Error('CHAIN_NOT_READY'); return block; }
    async read(orderId, blockTag, options = {}) {
        const ids = await Promise.all(this.stateProvider === this.provider ? [this.provider.send('eth_chainId', [])] : [this.provider.send('eth_chainId', []), this.stateProvider.send('eth_chainId', [])]);
        if (ids.some(id => Number(id) !== this.config.chain.id))
            throw Error('RPC_CHAIN_MISMATCH');
        const height = blockTag ?? await this.finalizedBlock(), overrides = { blockTag: height };
        const [raw, block, stateBlock] = await Promise.all([this.core.getOrder(orderId, overrides), this.provider.getBlock(height), this.stateProvider.getBlock(height)]);
        if (!block || !stateBlock)
            throw Error('BLOCK_MISSING');
        if (block.hash !== stateBlock.hash)
            throw Error('RPC_BLOCK_MISMATCH');
        const order = raw.toObject(), id = `${this.config.chain.id}:${this.config.chain.core.toLowerCase()}:${orderId}`;
        if (Number(order.orderId) !== orderId)
            throw Error('ORDER_STATE_MISMATCH');
        const [old, category, windows] = await Promise.all([this.db.orderSnapshot.findUnique({ where: { id } }), this.core.getOrderAssetCategory(orderId, overrides).catch(() => ''), this.readWindows(orderId, height)]);
        const prior = old ? JSON.parse(old.data) : null;
        const quotes = await this.core.getQuotes(orderId, overrides);
        const quoteSellers = Array.from(quotes).map((q) => String(q.seller).toLowerCase());
        const cancelledQuotes = Array.from(quotes).filter((q) => Number(q.status) === 4).map((q) => ({ quoteId: Number(q.quoteId), wallet: String(q.seller).toLowerCase() }));
        const acceptedQuoteId = Math.max(0, ...Array.from(quotes).filter((q) => Number(q.status) === 1).map((q) => Number(q.quoteId)));
        // Pending confirmation / completed results do not require a margin view.
        // A broken risk reader must not prevent their task and receipt ingestion.
        // For live risk-dependent states, failures still block instead of inventing normal status.
        const marginState = [4, 5, 6, 7].includes(Number(order.status));
        let risk = null;
        if (options.includeRisk !== false && this.risk && marginState)
            risk = await this.risk.getMarginRiskSnapshot(orderId, false, overrides);
        const unchangedPrice = prior?.price === String(order.lastFeedPrice);
        let feedCycle = unchangedPrice ? prior?.feedCycle || '' : '';
        if ([4, 5, 6, 7].includes(Number(order.status)) && !unchangedPrice) {
            const ids = await this.feed.getOrderFeedRequests(orderId, overrides);
            for (const requestId of Array.from(ids).slice(-20).reverse()) {
                const request = await this.feed.getFeedRequest(requestId, overrides);
                if (request.finalized && [1, 2].includes(Number(request.feedType)) && BigInt(request.finalPrice) === BigInt(order.lastFeedPrice)) {
                    feedCycle = `normal:${requestId}`;
                    break;
                }
            }
            if (this.config.chain.volume && (0, ethers_1.isAddress)(this.config.chain.volume)) {
                const volume = new ethers_1.Contract(this.config.chain.volume, abi_json_1.default.volume, this.stateProvider), ids = await volume.getOrderVolumeRequests(orderId, overrides);
                const candidates = Array.from(ids).slice(-10).reverse();
                for (const requestId of candidates) {
                    const request = await volume.getRequest(requestId, overrides);
                    if (Number(request.status) === 5 && Number(request.feedType) !== 0 && BigInt(request.finalPrice) === BigInt(order.lastFeedPrice)) {
                        if (!feedCycle || Number(request.submittedAt) > Number(risk?.lastFeedTime || 0))
                            feedCycle = `volume:${requestId}`;
                        break;
                    }
                }
            }
        }
        const market = String(order.market || ''), quoteCurrency = /上交所|深交所|北交所/.test(market) || category === 'A股' ? 'CNY' : '--';
        // Monetary amounts are read from chain, never inferred from a notification.
        const settlementToken = String(order.settlementToken), tokenAddress = (0, ethers_1.isAddress)(settlementToken) && !/^0x0{40}$/i.test(settlementToken) ? settlementToken : null;
        if (!tokenAddress)
            throw Error('ORDER_SETTLEMENT_TOKEN_UNKNOWN');
        const decimals = Number(await new ethers_1.Contract(tokenAddress, ['function decimals() view returns(uint8)'], this.stateProvider).decimals(overrides));
        const marginDeadline = Number(order.marginCallDeadline || 0), initialDeadline = windows ? Number(windows[1]) : 0;
        const marginWindowSeconds = Number(order.sellerMarginCallDeadline || 0);
        // The Reader's requiredToMarginCallLine is only the maintenance shortfall.
        // Deposit validation now requires restoration to the original risk margin.
        const initialMarginRequired = marginState ? (0, domain_1.sellerInitialMarginRequirement)(order) : undefined;
        const status = Number(order.status), exercise = options.buyerExercise;
        let exerciseRequested = status === 5 && prior?.status === 5 && prior.exerciseRequested === true;
        let exerciseRequestAt = exerciseRequested ? prior?.exerciseRequestAt : undefined, exerciseDeadline = exerciseRequested ? prior?.exerciseDeadline : undefined;
        let finalDeadline = 0, closingWindow = 0;
        if (status === 5 || exercise) {
            const settlement = new ethers_1.Contract(this.config.chain.settlement, ['function config() view returns(address)'], this.stateProvider);
            const address = await settlement.config(overrides), contract = new ethers_1.Contract(address, ['function closingFeedDeadline() view returns(uint256)'], this.stateProvider);
            closingWindow = Number(await contract.closingFeedDeadline(overrides));
            finalDeadline = (0, domain_1.exerciseFeedDeadline)(Number(order.expiryTimestamp), closingWindow) || 0;
        }
        if (exercise) {
            // The same "ex" event is also used by a seller exercising after margin timeout.
            const tx = await this.provider.getTransaction(exercise.txHash);
            if (!tx || tx.blockHash !== block.hash || exercise.timestamp !== block.timestamp)
                throw Error('EXERCISE_SOURCE_UNVERIFIED');
            const isBuyerExercise = tx.to?.toLowerCase() === this.config.chain.settlement.toLowerCase() && tx.from.toLowerCase() === String(order.buyer).toLowerCase() && tx.data === exerciseCall.encodeFunctionData('earlyExercise', [orderId]);
            if (isBuyerExercise) {
                exerciseRequested = true;
                exerciseRequestAt = exercise.timestamp;
                exerciseDeadline = (0, domain_1.exerciseFeedDeadline)(exerciseRequestAt, closingWindow) ?? undefined;
                if (!exerciseDeadline)
                    throw Error('EXERCISE_WINDOW_UNVERIFIED');
            }
        }
        const startedAt = Number(order.matchedAt || order.createdAt || block.timestamp);
        const exerciseFeedStarted = !!exerciseRequestAt && (Number(order.finalFeedRequestedAt) > exerciseRequestAt || prior?.exerciseRequestAt === exerciseRequestAt && prior.exerciseFeedStarted === true);
        return { id, chainId: this.config.chain.id, contract: this.config.chain.core.toLowerCase(), orderId, buyer: String(order.buyer).toLowerCase(), seller: String(order.seller).toLowerCase(), quoteSellers, cancelledQuotes, status, name: String(order.underlyingName), code: String(order.underlyingCode), quoteCurrency, price: String(order.lastFeedPrice || 0), strike: String(order.strikePrice || 0), feedCycle, exerciseRequested, exerciseRequestAt, exerciseDeadline, exerciseFeedStarted, finalDeadline, initialCycle: `${order.seller}:${acceptedQuoteId}:${order.matchedAt}:${initialDeadline}`, initialDeadline, startedAt: marginDeadline ? Math.max(Number(order.matchedAt || order.createdAt), marginDeadline - Number(order.sellerMarginCallDeadline || 0)) : initialDeadline ? initialDeadline - 600 : Number(order.finalFeedRequestedAt || 0) || startedAt, marginDeadline, marginWindowSeconds, marginSide: Number(order.marginCallSide || 0), requiredMargin: initialMarginRequired, minimumMargin: (BigInt(order.notionalUSDT) * BigInt(order.sellerAdditionalMarginRate || 0) / 10000n).toString(), marginRate: risk ? String(risk.currentMarginRateBp) : undefined, decimals, outcomes: '实际资金情况待核验', blockNumber: height, observedAt: block.timestamp };
    }
    async readWindows(orderId, height) {
        try {
            return await this.core.getInitialWindowDeadlines(orderId, { blockTag: height });
        }
        catch (error) {
            if (error.code !== 'CALL_EXCEPTION')
                throw error;
            const provider = this.stateProvider || this.provider, slot = await provider.getStorage(this.config.chain.core, '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc', height);
            const implementation = BigInt(slot) === 0n ? this.config.chain.core : '0x' + slot.slice(-40), code = await provider.getCode(implementation, height), selector = this.core.interface.getFunction('getInitialWindowDeadlines').selector.slice(2);
            if (code === '0x' || code.toLowerCase().includes(selector.toLowerCase()))
                throw Error('INITIAL_WINDOW_READ_FAILED');
            return null;
        }
    }
}
exports.ChainReader = ChainReader;
class Indexer {
    db;
    reader;
    jobs;
    bootPosition = 0;
    bootFingerprint = '';
    bootIds = [];
    reconcileCursor = '';
    constructor(db, reader, jobs) {
        this.db = db;
        this.reader = reader;
        this.jobs = jobs;
    }
    async tick() {
        const config = this.reader.config, provider = this.reader.provider, height = await this.reader.finalizedBlock(), cursorId = `nst:${config.chain.id}:${config.chain.core.toLowerCase()}`;
        let cursor = await this.db.chainCursor.findUnique({ where: { id: cursorId } });
        if (cursor) {
            const actual = await provider.getBlock(cursor.blockNumber);
            if (actual?.hash !== cursor.blockHash) {
                const rewind = Math.max(config.chain.startBlock, cursor.blockNumber - 32), events = await this.db.chainEvent.findMany({ where: { blockNumber: { gte: rewind }, canonical: true } });
                await this.db.$transaction(async (tx) => { await tx.chainEvent.updateMany({ where: { id: { in: events.map(e => e.id) } }, data: { canonical: false } }); await tx.task.updateMany({ where: { sourceEventId: { in: events.map(e => e.id) } }, data: { state: 'orphaned' } }); for (const snapshotId of new Set(events.map(e => e.snapshotId))) {
                    const previous = await tx.chainEvent.findFirst({ where: { snapshotId, canonical: true, blockNumber: { lt: rewind } }, orderBy: { blockNumber: 'desc' } });
                    if (previous)
                        await tx.orderSnapshot.updateMany({ where: { id: snapshotId }, data: { data: previous.data, blockNumber: previous.blockNumber } });
                    else
                        await tx.orderSnapshot.deleteMany({ where: { id: snapshotId } });
                } await tx.chainCursor.delete({ where: { id: cursorId } }); });
                const block = await provider.getBlock(Math.max(0, rewind - 1));
                if (!block?.hash)
                    throw Error('REORG_BLOCK_UNAVAILABLE');
                cursor = { id: cursorId, blockNumber: block.number, blockHash: block.hash };
                this.bootFingerprint = '';
            }
        }
        const from = Math.max(config.chain.startBlock, cursor ? cursor.blockNumber + 1 : config.chain.startBlock), to = Math.min(height, from + config.chain.batch - 1);
        if (from <= to) {
            const entries = [{ address: config.chain.core, iface: new ethers_1.Interface(abi_json_1.default.core) }, { address: config.chain.settlement, iface: new ethers_1.Interface(abi_json_1.default.settlement) }, { address: config.chain.feed, iface: new ethers_1.Interface(abi_json_1.default.feed) }, ...((0, ethers_1.isAddress)(config.chain.volume) ? [{ address: config.chain.volume, iface: new ethers_1.Interface(abi_json_1.default.volume) }] : [])];
            const logs = (await provider.getLogs({ address: entries.map(e => e.address), fromBlock: from, toBlock: to })).sort((a, b) => a.blockNumber - b.blockNumber || a.index - b.index);
            const failures = new Set();
            for (const log of logs) {
                const entry = entries.find(e => e.address.toLowerCase() === log.address.toLowerCase());
                try {
                    const p = entry.iface.parseLog(log);
                    if (p && ['CallbackFailed', 'FeedRequestStatusSyncFailed'].includes(p.name))
                        failures.add(log.transactionHash);
                }
                catch { }
            }
            const groups = new Map();
            for (const log of logs) {
                const source = entries.find(e => e.address.toLowerCase() === log.address.toLowerCase());
                let parsed;
                try {
                    parsed = source.iface.parseLog(log);
                }
                catch {
                    continue;
                }
                if (!parsed)
                    continue;
                let orderId = Number(parsed.args.orderId || 0);
                if (!orderId && parsed.name === 'FeedFinalized') {
                    orderId = Number((await this.reader.feed.getFeedRequest(parsed.args.requestId, { blockTag: log.blockNumber })).orderId);
                }
                if (!orderId)
                    continue;
                const key = `${log.blockNumber}:${orderId}`, group = groups.get(key) || { orderId, block: log.blockNumber, hash: log.blockHash, ids: [], outcomes: [] };
                group.ids.push(`${log.transactionHash}:${log.index}`);
                // Only explicit order-bound transfer/accounting events are evidence of funds.
                if (parsed.name === 'OrderSettled')
                    group.outcomes.push({ label: '结算记录', buyer: String(parsed.args.buyerPayout), seller: String(parsed.args.sellerPayout) });
                if (parsed.name === 'TradeRejectedAfterInitialFeed')
                    group.outcomes.push({ label: '取消退款记录（服务费另计）', buyer: String(parsed.args.buyerRefund), seller: String(parsed.args.sellerRefund) });
                if (source.address.toLowerCase() === config.chain.core.toLowerCase() && parsed.name === 'OrderStatusChanged' && Number(parsed.args.newStatus) === 10)
                    group.cancellationTx = log.transactionHash;
                if (source.address.toLowerCase() === config.chain.settlement.toLowerCase() && parsed.name === 'OrderStatusChanged' && parsed.args.reason === 'ex' && Number(parsed.args.newStatus) === 5)
                    group.buyerExercise = { txHash: log.transactionHash, timestamp: Number(parsed.args.timestamp) };
                if (['FeedRequested', 'SuggestedPriceSubmitted'].includes(parsed.name) && Number(parsed.args.feedType) === 2)
                    group.finalFeedStarted = true;
                if (!failures.has(log.transactionHash) && parsed.name === 'FeedFinalized' && source.address.toLowerCase() === config.chain.feed.toLowerCase()) {
                    const request = await this.reader.feed.getFeedRequest(parsed.args.requestId, { blockTag: log.blockNumber });
                    if ([1, 2].includes(Number(request.feedType)) && request.finalized)
                        group.feedProof = { cycle: `normal:${parsed.args.requestId}`, price: String(request.finalPrice) };
                }
                if (!failures.has(log.transactionHash) && ['PriceApproved', 'PriceModified'].includes(parsed.name) && source.address.toLowerCase() === config.chain.volume.toLowerCase()) {
                    const volume = new ethers_1.Contract(config.chain.volume, abi_json_1.default.volume, this.reader.stateProvider || provider), request = await volume.getRequest(parsed.args.requestId, { blockTag: log.blockNumber });
                    if (Number(request.status) === 5 && Number(request.feedType) !== 0)
                        group.feedProof = { cycle: `volume:${parsed.args.requestId}`, price: String(request.finalPrice) };
                }
                groups.set(key, group);
            }
            for (const group of groups.values()) {
                try {
                    // Read historical facts from the order itself, not a risk reader that
                    // may have been deployed after this block. Dispatch rechecks current risk.
                    const snapshot = await this.reader.read(group.orderId, group.block, { includeRisk: false, ...(group.buyerExercise ? { buyerExercise: group.buyerExercise } : {}) });
                    if (group.finalFeedStarted && snapshot.exerciseRequested)
                        snapshot.exerciseFeedStarted = true;
                    if (group.feedProof && group.feedProof.price === snapshot.price) {
                        snapshot.feedCycle = group.feedProof.cycle;
                        snapshot.feedVerified = true;
                    }
                    if (group.outcomes.length)
                        snapshot.outcomes = group.outcomes.map(o => `${o.label}：买方 ${(0, ethers_1.formatUnits)(o.buyer, snapshot.decimals)} USDT，卖方 ${(0, ethers_1.formatUnits)(o.seller, snapshot.decimals)} USDT；不等同于当前钱包到账`).join('；');
                    if (snapshot.status === 10 && group.cancellationTx) {
                        const [module, receipt] = await Promise.all([this.reader.core.quoteModule({ blockTag: group.block }), provider.getTransactionReceipt(group.cancellationTx)]);
                        if (!receipt || receipt.status !== 1 || receipt.blockHash !== group.hash)
                            throw Error('CANCELLATION_RECEIPT_UNVERIFIED');
                        const evidence = decodeInitialWindowCancellation(receipt, module, group.orderId, group.block, snapshot.decimals);
                        if (evidence)
                            Object.assign(snapshot, evidence);
                    }
                    await this.jobs.record(snapshot, `${cursorId}:${(0, crypto_1.hash)(group.ids.join('|'))}`, group.hash);
                }
                catch (error) {
                    throw Object.assign(error instanceof Error ? error : Error('ORDER_SYNC_FAILED'), { orderId: group.orderId, blockNumber: group.block });
                }
            }
            const block = await provider.getBlock(to);
            if (!block?.hash)
                throw Error('CHAIN_BLOCK_UNAVAILABLE');
            await this.db.chainCursor.upsert({ where: { id: cursorId }, create: { id: cursorId, blockNumber: to, blockHash: block.hash }, update: { blockNumber: to, blockHash: block.hash } });
        }
        // Current-state bootstrap/reconciliation belongs after ordered historic replay.
        // Repeating its full read set in every catchup batch exhausts public RPC quotas.
        if (to >= height) {
            await this.bootstrap(height);
            await this.reconcile(height);
        }
        return { scannedTo: from <= to ? to : cursor?.blockNumber ?? height, finalizedBlock: height, behind: to < height, lag: Math.max(0, height - (from <= to ? to : cursor?.blockNumber ?? height)) };
    }
    async reconcile(height) {
        const rows = await this.db.orderSnapshot.findMany({ where: { id: { gt: this.reconcileCursor } }, orderBy: { id: 'asc' }, take: 2 });
        this.reconcileCursor = rows.at(-1)?.id || '';
        for (const row of rows) {
            const before = JSON.parse(row.data);
            if (![2, 3, 4, 5, 6, 7].includes(before.status))
                continue;
            const next = await this.reader.read(row.orderId, height);
            const stable = (s) => json({ ...s, blockNumber: 0, observedAt: 0, feedVerified: false, outcomes: '实际资金情况待核验' });
            if (stable(next) === stable(before))
                continue;
            const block = await this.reader.provider.getBlock(height);
            await this.jobs.record(next, `${next.id}:state:${(0, crypto_1.hash)(stable(next))}`, block.hash);
        }
    }
    async bootstrap(height) {
        const channels = await this.db.channel.findMany({ where: { state: 'active' }, select: { wallet: true, version: true } });
        if (!channels.length)
            return;
        const fingerprint = (0, crypto_1.hash)(json(channels)), wallets = new Set(channels.map(c => c.wallet));
        if (fingerprint !== this.bootFingerprint) {
            const book = new ethers_1.Contract(await this.reader.core.orderBook({ blockTag: height }), abi_json_1.default.book, this.reader.stateProvider || this.reader.provider);
            const ids = new Set();
            for (const wallet of wallets) {
                for (const list of await Promise.all([book.getBuyerOrders(wallet, { blockTag: height }), book.getSellerOrders(wallet, { blockTag: height })]))
                    for (const id of list)
                        ids.add(Number(id));
            }
            this.bootIds = [...ids].sort((a, b) => a - b);
            this.bootPosition = 0;
            this.bootFingerprint = fingerprint;
        }
        let fullReads = 0;
        for (let i = 0; i < 10 && fullReads < 2 && this.bootPosition < this.bootIds.length; i++, this.bootPosition++) {
            const raw = await this.reader.core.getOrder(this.bootIds[this.bootPosition], { blockTag: height });
            if (![2, 4, 5].includes(Number(raw.status)))
                continue;
            fullReads++;
            const snapshot = await this.reader.read(this.bootIds[this.bootPosition], height);
            if (!wallets.has(snapshot.buyer) && !wallets.has(snapshot.seller) || ![2, 4, 5].includes(snapshot.status))
                continue;
            const block = await this.reader.provider.getBlock(height);
            await this.jobs.record(snapshot, `${snapshot.id}:bootstrap:${snapshot.initialCycle}:${snapshot.marginDeadline}:${snapshot.status}`, block.hash, true);
        }
    }
}
exports.Indexer = Indexer;
