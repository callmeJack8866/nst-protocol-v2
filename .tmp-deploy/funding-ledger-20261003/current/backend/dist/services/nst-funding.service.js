"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getFundingLedger = getFundingLedger;
const ethers_1 = require("ethers");
const database_1 = __importDefault(require("../config/database"));
const nst_funding_parser_1 = require("./nst-funding-parser");
const nst_funding_abi_json_1 = __importDefault(require("./nst-funding-abi.json"));
// Generated from the deployed address manifest and the actual contract ABI.
const addresses = nst_funding_abi_json_1.default.addresses;
const interfaces = Object.fromEntries(Object.entries(nst_funding_abi_json_1.default.abi).map(([key, abi]) => [key, new ethers_1.ethers.Interface(abi)]));
const cache = new Map();
const queue = new Set();
let working = false;
let provider;
function rpc() {
    if (!provider) {
        if (!process.env.NST_OPTIONS_CORE_CONTRACT || process.env.NST_OPTIONS_CORE_CONTRACT.toLowerCase() !== addresses.core.toLowerCase())
            throw Error('Funding reader contract configuration mismatch');
        const request = new ethers_1.ethers.FetchRequest(process.env.BSC_TESTNET_RPC_URL || process.env.BSC_RPC_URL || 'https://bsc-testnet-rpc.publicnode.com');
        request.timeout = 8_000;
        provider = new ethers_1.ethers.JsonRpcProvider(request, 97, { staticNetwork: true, batchMaxCount: 1 });
    }
    return provider;
}
const key = (id) => `nst-funds-v1:97:${addresses.core.toLowerCase()}:${id}`;
const stringify = (v) => JSON.stringify(v, (_, value) => typeof value === 'bigint' ? value.toString() : value);
const snapshot = (order) => Object.fromEntries(['orderId', 'buyer', 'seller', 'sellerType', 'settlementToken', 'status',
    'premiumAmount', 'premiumEscrowAmount', 'premiumReleasedAmount', 'buyerPremiumReserve', 'buyerCurrentMargin', 'currentMargin',
    'createdAt', 'matchedAt', 'settledAt'].map(k => [k, typeof order[k] === 'bigint' ? order[k].toString() : order[k]]));
async function creationBlock(timestamp, tip) {
    let lo = 1, hi = tip;
    while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        const block = await rpc().getBlock(mid);
        if (!block)
            throw Error('Historical block unavailable');
        if (block.timestamp >= timestamp)
            hi = mid;
        else
            lo = mid + 1;
    }
    return Math.max(1, lo - 1);
}
async function persist(ledger) {
    await database_1.default.keyValue.upsert({ where: { key: key(ledger.orderId) },
        create: { key: key(ledger.orderId), value: stringify(ledger), updatedAt: new Date().toISOString() },
        update: { value: stringify(ledger), updatedAt: new Date().toISOString() } });
    cache.set(ledger.orderId, ledger);
}
async function syncBatch(orderId) {
    const p = rpc();
    if (Number(await p.send('eth_chainId', [])) !== 97)
        throw Error('Funding chain mismatch');
    const tip = Math.max(1, await p.getBlockNumber() - 12);
    const core = new ethers_1.ethers.Contract(addresses.core, nst_funding_abi_json_1.default.abi.core, p);
    const order = await core.getOrder(orderId, { blockTag: tip });
    if (Number(order.orderId) !== orderId || Number(order.createdAt) === 0 || order.settlementToken.toLowerCase() !== addresses.token.toLowerCase())
        throw Error('Invalid order or settlement token');
    let previous = cache.get(orderId);
    if (previous?.blockHash && (await p.getBlock(previous.toBlock))?.hash !== previous.blockHash)
        previous = undefined;
    const start = previous?.fromBlock ?? await creationBlock(Number(order.createdAt), tip);
    let ledger = previous ? JSON.parse(stringify(previous)) : {
        version: 1, chainId: 97, orderId, fromBlock: start, toBlock: start - 1, blockHash: '', complete: false,
        createdSeen: false, records: [], events: [], unresolved: [], updatedAt: 0
    };
    delete ledger.error;
    const topic = ethers_1.ethers.zeroPadValue(ethers_1.ethers.toBeHex(orderId), 32);
    // Eight bounded chunks per turn; the next API refresh resumes the persisted cursor.
    for (let count = 0; count < 8 && ledger.toBlock < tip; count++) {
        const fromBlock = ledger.toBlock + 1, toBlock = Math.min(tip, fromBlock + 49_999);
        const lists = await Promise.all([
            p.getLogs({ address: [addresses.core, addresses.settlement, addresses.volume], topics: [null, topic], fromBlock, toBlock }),
            p.getLogs({ address: [addresses.feed, addresses.volume], topics: [null, null, topic], fromBlock, toBlock }),
        ]);
        const hashes = [...new Set(lists.flat().map(log => log.transactionHash))];
        for (const hash of hashes) {
            // A receipt may appear under several lifecycle events or both query filters.
            if (ledger.events.some(event => event.transactionHash === hash))
                continue;
            const [receipt, transaction] = await Promise.all([p.getTransactionReceipt(hash), p.getTransaction(hash)]);
            if (!receipt || !transaction)
                throw Error('Receipt unavailable');
            const atOrder = await core.getOrder(orderId, { blockTag: receipt.blockNumber });
            const cancellation = receipt.logs.some(log => log.address.toLowerCase() === addresses.settlement.toLowerCase()
                && log.topics[0] === interfaces.settlement.getEvent('OrderCancelled').topicHash);
            const before = cancellation ? await core.getOrder(orderId, { blockTag: receipt.blockNumber - 1 }) : undefined;
            try {
                const parsed = (0, nst_funding_parser_1.parseFundingReceipt)({ orderId, receipt, transaction, order: atOrder, before, interfaces, addresses });
                ledger.records.push(...parsed.rows);
                ledger.events.push(...parsed.events);
                ledger.unresolved.push(...parsed.unresolved.map(issue => `${hash}:${issue}`));
                if (parsed.events.some(event => event.name === 'OrderCreated'))
                    ledger.createdSeen = true;
            }
            catch (error) {
                ledger.unresolved.push(`${hash}:${error.message}`);
            }
        }
        const block = await p.getBlock(toBlock);
        if (!block?.hash)
            throw Error('Cursor block unavailable');
        ledger.toBlock = toBlock;
        ledger.blockHash = block.hash;
        const at = await core.getOrder(orderId, { blockTag: toBlock });
        ledger.snapshot = snapshot(at);
        ledger.updatedAt = Date.now();
        ledger.complete = toBlock === tip && ledger.createdSeen && ledger.unresolved.length === 0;
        ledger.records = [...new Map(ledger.records.map(row => [`${row.txHash}:${row.logIndex}:${row.category}`, row])).values()];
        if (ledger.records.length > 10_000)
            throw Error('Order ledger size limit reached');
        await persist(ledger);
    }
    // At an unchanged tip, a previously verified snapshot remains complete.
    if (ledger.toBlock === tip) {
        ledger.snapshot = snapshot(order);
        ledger.updatedAt = Date.now();
        ledger.complete = ledger.createdSeen && ledger.unresolved.length === 0;
        await persist(ledger);
    }
}
async function drain() {
    if (working)
        return;
    working = true;
    try {
        for (const id of queue) {
            queue.delete(id);
            try {
                await syncBatch(id);
            }
            catch (error) {
                // Keep verified rows and cursor; an RPC outage is not zero fees.
                const ledger = cache.get(id);
                if (ledger) {
                    ledger.complete = false;
                    ledger.error = '链上流水同步暂未完成，请稍后刷新';
                    cache.set(id, ledger);
                }
                console.warn(`NST funding order ${id} sync: ${error.code || error.name || 'ERROR'}`);
            }
        }
    }
    finally {
        working = false;
    }
}
async function getFundingLedger(orderId, chainId) {
    if (chainId !== 97)
        throw Object.assign(Error('Funding reader supports configured BSC Testnet only'), { statusCode: 400 });
    if (!Number.isSafeInteger(orderId) || orderId < 1)
        throw Object.assign(Error('Invalid orderId'), { statusCode: 400 });
    let ledger = cache.get(orderId);
    if (!ledger) {
        const stored = await database_1.default.keyValue.findUnique({ where: { key: key(orderId) } });
        if (stored?.value) {
            ledger = JSON.parse(stored.value);
            if (ledger)
                cache.set(orderId, ledger);
        }
    }
    if (!ledger || !ledger.complete || Date.now() - ledger.updatedAt > 20_000) {
        queue.add(orderId);
        void drain();
    }
    return ledger ? { ...ledger, synchronizing: queue.has(orderId) || !ledger.complete, addresses }
        : { chainId, orderId, records: [], events: [], complete: false, synchronizing: true, addresses };
}
//# sourceMappingURL=nst-funding.service.js.map