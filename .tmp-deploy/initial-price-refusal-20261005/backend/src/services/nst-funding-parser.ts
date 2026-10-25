import { ethers } from 'ethers';

export type FundingContracts = { core: string; settlement: string; vault: string; token: string; feed: string; volume: string };
export type FundingRow = {
    orderId: number; category: string; feeName: string; feeType: string;
    amount: string; payer: string; receiver: string; relatedAction: string;
    txHash: string; logIndex: number; blockNumber: number; timestamp: number; derived: boolean; beneficiary?: string;
};
const same = (a: string, b: string) => a?.toLowerCase() === b?.toLowerCase();
const text = (s: string) => s?.startsWith('0x') ? ethers.decodeBytes32String(s) : s;
const rejectionCall = new ethers.Interface(['function rejectTradeAfterInitialFeed(uint256 orderId)']);

// Receipt attribution is separate from lifecycle state. No fee-rate estimates.
export function parseFundingReceipt({ orderId, receipt, transaction, order, before, interfaces, addresses }: {
    orderId: number; receipt: any; transaction: any; order: any; before?: any;
    interfaces: Record<string, ethers.Interface>; addresses: FundingContracts;
}) {
    if (Number(receipt.status) !== 1) throw Error('Unconfirmed receipt');
    const allowed = new Map(Object.entries(addresses).map(([key, value]) => [value.toLowerCase(), key]));
    const decoded = receipt.logs.flatMap((log: any) => {
        const source = allowed.get(log.address.toLowerCase());
        if (!source) return [];
        try { const event = interfaces[source].parseLog(log); return event ? [{ event, log, source }] : []; }
        catch { return []; }
    }) as { event: ethers.LogDescription; log: any; source: string }[];
    const linked = new Set(decoded.filter(x => x.event.args.orderId !== undefined).map(x => Number(x.event.args.orderId)));
    if (!linked.has(orderId) || linked.size !== 1) throw Error('Ambiguous order receipt');
    const rows: FundingRow[] = [];
    const unresolved: string[] = [];
    const events: any[] = [];
    const timestamp = Number(decoded.find(item => item.event.args.timestamp !== undefined)?.event.args.timestamp || 0);
    const transfers = decoded.filter(x => x.source === 'token' && x.event.name === 'Transfer');
    const incoming = (receiver: string) => transfers.filter(x => same(x.event.args.from, addresses.vault) && same(x.event.args.to, receiver))
        .reduce((n, x) => n + x.event.args.value, 0n);
    const add = (item: typeof decoded[number], category: string, feeName: string, feeType: string,
        amount: bigint, payer: string, receiver: string, action = item.event.name, suffix = 0) => {
        rows.push({ orderId, category, feeName, feeType, amount: amount.toString(), payer, receiver,
            relatedAction: action, txHash: receipt.hash || receipt.transactionHash,
            logIndex: Number(item.log.index ?? item.log.logIndex), derived: suffix !== 0,
            blockNumber: receipt.blockNumber, timestamp });
    };
    const created = decoded.find(x => x.source === 'core' && x.event.name === 'OrderCreated');
    const quote = decoded.find(x => x.source === 'core' && x.event.name === 'QuoteSubmitted');
    const cancelled = decoded.find(x => x.source === 'settlement' && x.event.name === 'OrderCancelled');
    const rejected = decoded.find(x => x.source === 'core' && x.event.name === 'TradeRejectedAfterInitialFeed');
    let sellerRejectedPrice = false;
    try {
        // The ledger ABI intentionally contains events, not every core function.
        const call = rejectionCall.parseTransaction({ data: transaction.data });
        sellerRejectedPrice = !!rejected && same(transaction.to, addresses.core)
            && same(transaction.from, rejected.event.args.seller)
            && call?.name === 'rejectTradeAfterInitialFeed' && Number(call.args[0]) === orderId;
    } catch { /* Missing or different transaction data is not evidence of refusal. */ }
    const feedRequested = decoded.some(x => ['feed', 'volume'].includes(x.source)
        && ['FeedRequested', 'SuggestedPriceSubmitted', 'InitialFeedFeeCharged'].includes(x.event.name));
    for (const item of decoded) {
        const { event, source, log } = item;
        if (['core', 'settlement'].includes(source) && Number(event.args.orderId) === orderId) {
            events.push({ name: event.name, source, args: Object.fromEntries(event.fragment.inputs.map((i, n) => [i.name,
                typeof event.args[n] === 'bigint' ? event.args[n].toString() : event.args[n]])),
                transactionHash: receipt.hash || receipt.transactionHash, blockNumber: receipt.blockNumber, index: log.index ?? log.logIndex });
        }
        if (source === 'vault' && event.name === 'FeeCollected') {
            if (!same(event.args.token, addresses.token)) { unresolved.push('Non-USDT fee'); continue; }
            const type = event.args.feeType;
            let payer = '';
            if (type === 'creation_fee' && created) payer = created.event.args.creator;
            if (type === 'quote_service_fee' && quote) payer = quote.event.args.seller;
            if (type === 'trading_fee') payer = order.buyer;
            if (type === 'penalty' && cancelled && before) payer = before.seller;
            if (type === 'penalty' && sellerRejectedPrice) payer = rejected!.event.args.seller;
            if (type === 'af' && same(transaction.to, addresses.settlement)
                && [order.buyer, order.seller].some(x => same(x, transaction.from))) payer = transaction.from;
            if (!payer || same(payer, ethers.ZeroAddress)) { unresolved.push(`Unattributed ${type}`); continue; }
            add(item, type === 'penalty' ? 'penalty' : 'fee',
                type === 'penalty' && sellerRejectedPrice ? 'initial_price_rejection' : type,
                type, event.args.amount, payer, addresses.vault);
        }
        if (source === 'settlement' && event.name === 'OrderFeeDetailRecorded') {
            const name = text(event.args.feeName), type = text(event.args.feeType), amount = event.args.amount;
            if (name === 'p' && ['pr', 'prp'].includes(type)) {
                const release = decoded.some(x => x.source === 'vault' && x.event.name === 'MarginTransferred'
                    && x.event.args.reason === type && x.event.args.amount === amount
                    && same(x.event.args.from, event.args.payer) && same(x.event.args.to, event.args.receiver));
                if (!release) { unresolved.push('Premium release missing matching vault record'); continue; }
                add(item, 'premium_release', 'premium_release', type, amount, event.args.payer, event.args.receiver);
                // The payout also contains collateral; allocate only the explicitly released premium.
                if (incoming(event.args.receiver) >= amount)
                    add(item, 'premium_receipt', 'premium_receipt', type, amount, addresses.vault, event.args.receiver, 'wallet_receipt', 1);
                else {
                    const redirect = decoded.find(x => x.source === 'vault' && x.event.name === 'MarginTransferred'
                        && same(x.event.args.from, event.args.receiver) && ['stp', 'prp'].includes(x.event.args.reason)
                        && x.event.args.amount >= amount && incoming(x.event.args.to) >= x.event.args.amount);
                    if (redirect) {
                        add(item, 'premium_receipt', 'premium_receipt', type, amount, addresses.vault, redirect.event.args.to, 'designated_wallet_receipt', 1);
                        rows[rows.length - 1].beneficiary = event.args.receiver;
                    }
                }
            } else if (name === 'p' && type === 'prr') {
                if (incoming(event.args.receiver) >= amount) add(item, 'premium_refund', 'premium_refund', type, amount, addresses.vault, event.args.receiver);
                else unresolved.push('Premium refund missing wallet transfer');
            } else if (name === 'sf' && type === 'sfl') {
                add(item, 'fee', 'seller_fee', type, amount, event.args.payer, event.args.receiver);
            } else unresolved.push(`Unknown fee detail ${name}:${type}`);
        }
        if (source === 'token' && event.name === 'Transfer') {
            if (feedRequested && [addresses.feed, addresses.volume].some(x => same(x, event.args.to)))
                add(item, 'feed', 'feed_service_fee', 'feed', event.args.value, event.args.from, event.args.to);
            if ([event.args.from, event.args.to].some(x => same(x, addresses.vault))) {
                add(item, 'cash', 'wallet_transfer', 'cash', event.args.value, event.args.from, event.args.to);
                if (same(event.args.from, addresses.vault)) {
                    const redirect = decoded.find(x => x.source === 'vault' && x.event.name === 'MarginTransferred'
                        && same(x.event.args.from, order.seller) && same(x.event.args.to, event.args.to)
                        && ['stp', 'prp'].includes(x.event.args.reason) && x.event.args.amount === event.args.value);
                    if (redirect) rows[rows.length - 1].beneficiary = order.seller;
                }
            }
        }
    }
    if (cancelled && before && BigInt(before.premiumEscrowAmount || 0) > 0n) {
        const amount = BigInt(before.premiumEscrowAmount);
        if (incoming(before.buyer) >= amount && BigInt(order.premiumEscrowAmount || 0) === 0n)
            add(cancelled, 'premium_refund', 'premium_refund', 'refund', amount, addresses.vault, before.buyer, 'cancel_refund', 2);
        else unresolved.push('Cancellation premium refund unverified');
    }
    return { rows, events, unresolved };
}
