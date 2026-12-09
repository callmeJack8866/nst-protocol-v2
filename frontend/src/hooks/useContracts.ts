import { useState, useCallback } from 'react';
import { Contract, JsonRpcProvider, formatUnits, parseUnits, type ContractRunner } from 'ethers';
import { createRpcOrderListRunner } from '../services/orderListRpc';
import { prepareQuoteStep } from '../utils/quoteTransaction';
import { requestWalletSignature, WalletSignatureCancelledError } from '../utils/walletSignature';
import type { QuoteProgress } from '../utils/quoteTransaction';
import { useWalletContext } from '../context/WalletContext';
import { requireTradingChannel } from '../services/tradeAlerts';
import { getContractAddresses, getTargetChainConfig, TARGET_CHAIN_ID } from '../contracts/config';
import { ERC20ABI, OptionsCoreABI, OptionsSettlementABI, SettlementConfirmationABI } from '../contracts/abis';
import { isBuyerRfqOpenForMarket, isBuyerRfqVisibleInMarket, isSellerOrderOpenForMarket } from '../utils/marketLifecycle';
import { buildCreateSellerOrderArgs } from '../utils/optionsCoreArgs';
import { submitSellerOrderTransaction } from '../utils/sellerOrderTransaction';
import { assertSufficientTokenBalance, ensureReusableTokenAllowance, getMoneyActionErrorMessage } from '../utils/tokenFunding';
import { getEarlierSellerQuotes, selectLatestSellerQuote, selectSellerQuotedOrderIds } from '../../../shared/sellerQuoteHistory.mts';
import { getSellerMarginTarget } from '../utils/sellerMarginTarget';
import { assertPublicationParams, assertPublicationReferencePrice } from '../utils/publicationValidation';
import { submitBuyerExercise } from '../utils/exerciseRequest';
import { readPublicationFunding, publicationTokenShortfallMessage, withPublicationFundingTimeout, type PublicationFundingParams } from '../utils/publicationFunding';
import { readPublicationGas, assertPublicationBalances, assertPublicationNativeTransaction, preparePublicationApproval } from '../utils/publicationGas';
import { assertInitialTradeDecision } from '../../../shared/initialTradeWindow.mts';

const readResultField = (value: any, key: string, index: number) => {
    if (value?.[key] !== undefined && value?.[key] !== null) return value[key];
    if (typeof value?.getValue === 'function') {
        try {
            const named = value.getValue(key);
            if (named !== undefined && named !== null) return named;
        } catch {
            // Some ethers Results only expose tuple indexes for older ABI names.
        }
    }
    return value?.[index];
};

const readResultNumber = (value: any, key: string, index: number) => Number(readResultField(value, key, index) || 0);
const readResultBigInt = (value: any, key: string, index: number) => BigInt((readResultField(value, key, index) || 0n).toString());
const readResultAddress = (value: any, key: string, index: number) => String(readResultField(value, key, index) || '');
const readResultText = (value: any, key: string, index: number) => String(readResultField(value, key, index) || '');

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const targetReadProvider = new JsonRpcProvider(
    getTargetChainConfig().rpcUrl,
    TARGET_CHAIN_ID,
    { batchMaxCount: 1, staticNetwork: true },
);
const targetOptionsCoreAddress = getContractAddresses(TARGET_CHAIN_ID).OptionsCore;

async function ensureInitialFeedFeeAllowance(usdt: Contract, owner: string, feedRule: number, beforeApprove?: (spender: string, amount: bigint) => Promise<{ gasLimit: bigint; gasPrice: bigint }>) {
    const addresses = getContractAddresses(TARGET_CHAIN_ID);
    const spender = feedRule === 1 ? addresses.VolumeBasedFeed : addresses.FeedProtocol;
    if (!spender) throw new Error('初始喂价合约地址未配置。');
    const decimals = await usdt.decimals();
    const perPartyFee = parseUnits('1.5', decimals);
    await assertSufficientTokenBalance(usdt, owner, perPartyFee, '初始喂价授权', decimals);
    return ensureReusableTokenAllowance(usdt, owner, spender, perPartyFee, beforeApprove ? amount => beforeApprove(spender, amount) : undefined);
}
const targetReadOptionsCore = targetOptionsCoreAddress
    ? new Contract(targetOptionsCoreAddress.toLowerCase(), OptionsCoreABI, targetReadProvider)
    : null;
const listReadChain = getTargetChainConfig();
const readRpcUrls = [listReadChain.rpcUrl, ...listReadChain.rpcFallbackUrls];
const orderListRunner = createRpcOrderListRunner(TARGET_CHAIN_ID, readRpcUrls);
const orderListCore = targetOptionsCoreAddress ? new Contract(targetOptionsCoreAddress.toLowerCase(), OptionsCoreABI, orderListRunner) : null;
// A timeout during a base order scan must not open the quote display circuit.
const buyerQuoteReadCore = targetOptionsCoreAddress
    ? new Contract(targetOptionsCoreAddress.toLowerCase(), OptionsCoreABI, createRpcOrderListRunner(TARGET_CHAIN_ID, readRpcUrls))
    : null;
const ORDER_READ_BATCH_SIZE = 12;
const QUOTE_INDEX_READ_BATCH_SIZE = 8;
const OrderBookQuoteIndexABI = [
    'function nextQuoteId() view returns (uint256)',
    'function getQuote(uint256 quoteId) view returns (tuple(uint256 quoteId, uint256 orderId, address seller, uint8 sellerType, uint256 premiumRate, uint256 premiumAmount, uint256 marginRate, uint256 marginAmount, uint256 overnightRateBp, uint256 profitShareRate, uint256 sellerAdditionalMarginRate, uint256 sellerMarginCallDeadline, uint256 sellerMaintenanceMarginRate, uint256 sellerLiquidationMarginRate, uint256 sellerWithdrawableMarginRate, uint8 liquidationRule, uint8 consecutiveDays, uint8 dailyLimitPercent, uint256 createdAt, uint256 expiresAt, uint8 status, uint256 buyerMarginRate, uint256 buyerMaintenanceMarginRate, uint256 buyerLiquidationMarginRate, uint256 buyerAdditionalMarginRate, uint256 buyerMarginCallDeadline, uint256 buyerWithdrawableMarginRate))',
] as const;
const ACTIVE_BUYER_RFQ_EXISTS_MESSAGE = '当前钱包已有同标的、同合约结构、同方向的有效询价单。请先到“我的订单 - 询价中”取消原询价单，或等待该询价单过期后再发布。';
const LEGACY_RFQ_SELLER_DEFAULTS = {
    sellerAdditionalMarginRate: 300,
    sellerMarginCallDeadline: 12 * 60 * 60,
    sellerMaintenanceMarginRate: 500,
    sellerLiquidationMarginRate: 100,
    sellerWithdrawableMarginRate: 0,
} as const;

const normalizeLegacyBuyerRfq = (order: any) => {
    const buyer = readResultAddress(order, 'buyer', 1).toLowerCase();
    const seller = readResultAddress(order, 'seller', 2).toLowerCase();
    const createdAt = readResultNumber(order, 'createdAt', 50);
    const sellerAdditionalMarginRate = readResultNumber(order, 'sellerAdditionalMarginRate', 34);
    const sellerMarginCallDeadline = readResultNumber(order, 'sellerMarginCallDeadline', 35);
    const isBuyerRfq = buyer !== ZERO_ADDRESS && seller === ZERO_ADDRESS;
    const hasCorruptedLegacyTerms =
        sellerAdditionalMarginRate > 10000
        || sellerMarginCallDeadline > 24 * 60 * 60;

    if (!isBuyerRfq || createdAt !== 0 || !hasCorruptedLegacyTerms) return order;

    const overrides: Record<string, number> = {
        ...LEGACY_RFQ_SELLER_DEFAULTS,
        34: LEGACY_RFQ_SELLER_DEFAULTS.sellerAdditionalMarginRate,
        35: LEGACY_RFQ_SELLER_DEFAULTS.sellerMarginCallDeadline,
        36: LEGACY_RFQ_SELLER_DEFAULTS.sellerMaintenanceMarginRate,
        37: LEGACY_RFQ_SELLER_DEFAULTS.sellerLiquidationMarginRate,
        38: LEGACY_RFQ_SELLER_DEFAULTS.sellerWithdrawableMarginRate,
    };

    const indexedFields = Object.fromEntries(
        Array.from(order as ArrayLike<unknown>, (value, index) => [String(index), value])
    );
    const namedFields = typeof order?.toObject === 'function' ? order.toObject() : {};
    return { ...indexedFields, ...namedFields, ...overrides };
};

// Ethers tuple Results are dynamic proxies; keep the enriched return compatible with existing consumers.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const withAssetCategory = (order: unknown, assetCategory: unknown): any => {
    const normalizedOrder = normalizeLegacyBuyerRfq(order);
    const result = normalizedOrder as ArrayLike<unknown> & {
        toObject?: () => Record<string, unknown>;
        [key: string]: unknown;
    };
    const indexedFields = Object.fromEntries(
        Array.from(result, (value, index) => [String(index), value])
    );
    const namedFields = typeof result.toObject === 'function' ? result.toObject() : result;
    return { ...indexedFields, ...namedFields, assetCategory: String(assetCategory || '') };
};

const readOrderWithAssetCategory = async (readOptionsCore: Contract, orderId: number, blockTag?: number, windows: 'strict' | 'display' | 'base' = 'strict') => {
    const overrides = blockTag === undefined ? {} : { blockTag };
    const withInitialWindows = async (order: ReturnType<typeof withAssetCategory>) => {
        if (Number(order.status) !== 2 && Number(order.status) !== 3) return order;
        const unverified = { ...order, initialFeedExpiresAt:undefined, sellerConfirmationExpiresAt:undefined, initialWindowsRead:false };
        if (windows === 'base') return unverified;
        try {
            const [initialFeedExpiresAt, sellerConfirmationExpiresAt] = await readOptionsCore.getInitialWindowDeadlines(orderId, overrides);
            return { ...order, initialFeedExpiresAt, sellerConfirmationExpiresAt, initialWindowsRead:true };
        } catch (error) {
            if (windows === 'display') return unverified;
            throw error;
        }
    };
    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            const result = await readOptionsCore.getOrderWithAssetCategory(orderId, overrides);
            return await withInitialWindows(withAssetCategory(result.order ?? result[0], result.assetCategory ?? result[1]));
        } catch (err) {
            if (!isTransientRpcReadError(err) || attempt === 2) break;
            await new Promise((resolve) => window.setTimeout(resolve, 150 * (attempt + 1)));
        }
    }

    // Legacy orders may predate the asset-category extension. Preserve the
    // base order instead of failing the entire active-order refresh.
    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            const order = await readOptionsCore.getOrder(orderId, overrides);
            return await withInitialWindows(withAssetCategory(order, ''));
        } catch (err) {
            if (!isTransientRpcReadError(err) || attempt === 2) throw err;
            await new Promise((resolve) => window.setTimeout(resolve, 150 * (attempt + 1)));
        }
    }

    throw new Error(`Unable to read order #${orderId}`);
};

const readOrdersInBatches = async (readOptionsCore: Contract, totalOrders: number) => {
    const orders: any[] = [];
    for (let start = 1; start < totalOrders; start += ORDER_READ_BATCH_SIZE) {
        const end = Math.min(totalOrders, start + ORDER_READ_BATCH_SIZE);
        const batch = await Promise.all(
            Array.from({ length: end - start }, async (_, offset) => {
                try {
                    return await readOrderWithAssetCategory(readOptionsCore, start + offset);
                } catch {
                    return null;
                }
            })
        );
        orders.push(...batch.filter((order) => order !== null));
    }
    return orders;
};

const readSellerQuotedOrderIds = async (
    readOptionsCore: Contract,
    sellerAddress: string,
    onBatch: (orderIds: number[]) => Promise<void>,
    isCurrent: () => boolean,
    runner: ContractRunner = targetReadProvider,
) => {
    const orderBookAddress = await readOptionsCore.orderBook();
    if (!isCurrent()) return;
    const orderBook = new Contract(orderBookAddress, OrderBookQuoteIndexABI, runner);
    const nextQuoteId = Number(await orderBook.nextQuoteId());
    if (!Number.isSafeInteger(nextQuoteId) || nextQuoteId < 1) throw Error('ORDER_LIST_QUOTE_INDEX_INVALID');
    let complete = true;
    // Resolve this wallet's newest quotes before reading older global entries.
    for (let end = nextQuoteId - 1; end > 0 && isCurrent(); end -= QUOTE_INDEX_READ_BATCH_SIZE) {
        const ids = Array.from({ length: Math.min(end, QUOTE_INDEX_READ_BATCH_SIZE) }, (_, index) => end - index);
        const quotes = await Promise.all(ids.map(async (quoteId) => {
            try {
                return await orderBook.getQuote(quoteId);
            } catch {
                return null;
            }
        }));
        if (!isCurrent()) return;
        if (quotes.every(quote => quote === null)) return false;
        if (quotes.some(quote => quote === null)) complete = false;
        const orderIds = selectSellerQuotedOrderIds(
            quotes.filter((quote): quote is Record<string, unknown> => quote !== null),
            sellerAddress,
        );
        if (orderIds.length > 0) await onBatch(orderIds);
    }
    return complete;
};

const formatTokenAmount = (value: bigint, decimals: number | bigint) => {
    const formatted = formatUnits(value, Number(decimals));
    const numeric = Number(formatted);
    if (!Number.isFinite(numeric)) return formatted;
    return numeric.toLocaleString(undefined, {
        minimumFractionDigits: numeric === 0 ? 2 : 0,
        maximumFractionDigits: 2,
    });
};

const toTokenUnits = (value: bigint | number | string | undefined, decimals: number | bigint) => {
    if (typeof value === 'bigint') return value;
    return parseUnits(String(value ?? 0), decimals);
};

const errorText = (err: any) => [
    err?.reason,
    err?.shortMessage,
    err?.message,
    err?.data,
    err?.info?.error?.data,
    err?.info?.error?.message,
].filter(Boolean).join(' ');

const LEGACY_QUOTE_ENUM_PANIC_DATA = '0x4e487b710000000000000000000000000000000000000000000000000000000000000021';
const QUOTE_TIMESTAMP_MIN = 1_577_836_800; // 2020-01-01
const QUOTE_TIMESTAMP_MAX = 4_102_444_800; // 2100-01-01
const QUOTE_RATE_MAX = 10_000;
const QUOTE_MARGIN_CALL_DEADLINE_MAX = 30 * 24 * 60 * 60;

const isLegacyQuoteDecodeError = (err: any) => {
    const text = errorText(err);
    return /ENUM_RANGE_ERROR\(33\)|Panic due to ENUM_RANGE_ERROR|panic code 0x21/i.test(text)
        || [
            err?.data,
            err?.error?.data,
            err?.info?.error?.data,
            err?.revert?.data,
        ].some((value) => String(value || '').toLowerCase() === LEGACY_QUOTE_ENUM_PANIC_DATA);
};

const isTransientRpcReadError = (err: any) => {
    const text = errorText(err);
    return /timeout|network error|failed to fetch|missing response|rate limit|too many requests|\b429\b|\b502\b|\b503\b|SERVER_ERROR|NETWORK_ERROR/i.test(text);
};

const isSaneQuoteResult = (quote: any, expectedOrderId: number) => {
    const quoteId = readResultNumber(quote, 'quoteId', 0);
    const orderId = readResultNumber(quote, 'orderId', 1);
    const seller = readResultAddress(quote, 'seller', 2).toLowerCase();
    const sellerType = readResultNumber(quote, 'sellerType', 3);
    const premiumRate = readResultNumber(quote, 'premiumRate', 4);
    const marginRate = readResultNumber(quote, 'marginRate', 6);
    const sellerAdditionalMarginRate = readResultNumber(quote, 'sellerAdditionalMarginRate', 10);
    const sellerMarginCallDeadline = readResultNumber(quote, 'sellerMarginCallDeadline', 11);
    const sellerMaintenanceMarginRate = readResultNumber(quote, 'sellerMaintenanceMarginRate', 12);
    const sellerLiquidationMarginRate = readResultNumber(quote, 'sellerLiquidationMarginRate', 13);
    const sellerWithdrawableMarginRate = readResultNumber(quote, 'sellerWithdrawableMarginRate', 14);
    const liquidationRule = readResultNumber(quote, 'liquidationRule', 15);
    const createdAt = readResultNumber(quote, 'createdAt', 18);
    const expiresAt = readResultNumber(quote, 'expiresAt', 19);
    const status = readResultNumber(quote, 'status', 20);
    const buyerRates = [
        readResultNumber(quote, 'buyerMarginRate', 21),
        readResultNumber(quote, 'buyerMaintenanceMarginRate', 22),
        readResultNumber(quote, 'buyerLiquidationMarginRate', 23),
        readResultNumber(quote, 'buyerAdditionalMarginRate', 24),
        readResultNumber(quote, 'buyerWithdrawableMarginRate', 26),
    ];
    const buyerMarginCallDeadline = readResultNumber(quote, 'buyerMarginCallDeadline', 25);

    return quoteId > 0
        && orderId === expectedOrderId
        && seller !== ZERO_ADDRESS
        && /^0x[0-9a-f]{40}$/.test(seller)
        && sellerType >= 0
        && sellerType <= 2
        && premiumRate >= 0
        && premiumRate <= QUOTE_RATE_MAX
        && marginRate >= 0
        && marginRate <= QUOTE_RATE_MAX
        && [
            sellerAdditionalMarginRate,
            sellerMaintenanceMarginRate,
            sellerLiquidationMarginRate,
            sellerWithdrawableMarginRate,
            ...buyerRates,
        ].every((rate) => rate >= 0 && rate <= QUOTE_RATE_MAX)
        && sellerMarginCallDeadline >= 0
        && sellerMarginCallDeadline <= QUOTE_MARGIN_CALL_DEADLINE_MAX
        && buyerMarginCallDeadline >= 0
        && buyerMarginCallDeadline <= QUOTE_MARGIN_CALL_DEADLINE_MAX
        && liquidationRule >= 0
        && liquidationRule <= 2
        && status >= 0
        && status <= 4
        && createdAt >= QUOTE_TIMESTAMP_MIN
        && createdAt <= QUOTE_TIMESTAMP_MAX
        && expiresAt >= createdAt
        && expiresAt <= QUOTE_TIMESTAMP_MAX;
};

const readQuotesSafely = async (activeOptionsCore: Contract, orderId: number) => {
    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            const quotes = await activeOptionsCore.getQuotes(orderId);
            return quotes.filter((quote: any) => isSaneQuoteResult(quote, orderId));
        } catch (err) {
            if (isLegacyQuoteDecodeError(err)) return [];
            if (!isTransientRpcReadError(err) || attempt === 2) throw err;
            await new Promise((resolve) => window.setTimeout(resolve, 150 * (attempt + 1)));
        }
    }
    return [];
};

const getReadableContractError = (err: any) => {
    const text = errorText(err);
    if (/InitialWindowExpired|0x27247a5e/i.test(text)) return '卖方确认期限已到，等待链上取消与退款；请刷新订单，不再提交成交或拒绝交易。';
    if (/AdditionalMarginBelowMinimum/i.test(text)) return '追加金额未同时满足订单单次最低值及恢复初始风险保证金率，请重新计算本次补足金额。';
    if (/CannotQuoteOwnOrder/i.test(text)) return '不能给自己创建的买方询价单报价。';
    if (/CannotAcceptOwnOrder/i.test(text)) return '不能承接自己发布的卖方挂单。';
    if (/ActiveBuyerRFQAlreadyExists|0x001ffc0e/i.test(text)) return ACTIVE_BUYER_RFQ_EXISTS_MESSAGE;
    if (/ActiveSellerOrderAlreadyExists|0x3f9ca604/i.test(text)) return '你已经有同标的、同结构、同方向的有效卖方挂单。请先到“卖方大厅 / 我的订单”处理原挂单，再重新提交。';
    if (/MarginAmountBelowConfigMinimum|0x746f9f38/i.test(text)) return '卖方初始保证金率不能低于当前链上最低要求 10%。请提高保证金率后重新发布。';
    if (/OrderNotAcceptingQuotes|0x45ce87ab/i.test(text)) return '原买方询价已成交、取消或状态已变化，当前不能重新报价。请刷新订单后确认最新状态。';
    if (/MaxActiveQuotesReachedForThisOrder|0xc117fda1/i.test(text)) return '该询价的有效报价容量已满，当前不能继续报价。';
    if (/MarginCallDeadlineOutOfConfigRange|0x04cd0dab/i.test(text)) return '卖方追保时限超出链上允许范围，请返回修改后重试。';
    if (/MarginRateBelowConfigMinimum|MarginRateTooLow|0x2ef5492f|0xddfc04e1/i.test(text)) return '卖方初始保证金率低于链上或买方要求的最低值，请提高后重试。';
    if (/PremiumRateTooHigh|premium rate too high|0x778fe0d2/i.test(text)) return '卖方报价开仓费率超过买方最高接受费率，请调低后再提交。';
    if (/OvernightRateTooHigh|0x24ff7293/i.test(text)) return '卖方报价隔夜利率超过买方最高接受值，请调低后再提交。';
    if (/SellerAlreadyQuotedThisRFQ|0x3f612302/i.test(text)) return '同一卖方对同一询价单只能保留一条有效报价。请到“我的订单 - 报价中”查看或取消原报价后再重新提交。';
    if (/SeatCannotTakeOrder|0x9caa71be/i.test(text)) return '当前席位额度或席位状态不满足报价要求。';
    if (/BuyerExecutionRulesAreImmutable|0x01351d73/i.test(text)) return '执行规则必须与买方询价保持一致，请刷新订单后重新报价。';
    if (/InvalidProfitShareRate|0x54dfa9ed/i.test(text)) return '盈利分成参数不符合当前合约结构要求，请返回修改后重试。';
    if (/OrderNotAvailable|InvalidStatus|0xcd1fbe44|0xf525e320/i.test(text)) return '该挂单已成交、取消或状态已变化。请刷新卖方大厅后重新选择。';
    if (/OrderExpired|0xc56873ba/i.test(text)) return '该挂单已过期，不能继续成交。';
    if (/NotSeller|0x5ec82351/i.test(text)) return '当前钱包没有执行该操作的卖方权限；若为指定卖方询价，请切换到指定卖方钱包。';
    return getMoneyActionErrorMessage(err, '链上交易失败，请稍后重试。');
};

// BSC testnet nodes currently cap or fail eth_estimateGas for the legacy buyer
// RFQ path. A successful static preflight plus an explicit limit avoids that
// RPC-only failure while still surfacing real contract reverts before sending.
const BUYER_RFQ_CREATE_GAS_LIMIT = 5_000_000n;
const SELLER_ORDER_CREATE_GAS_FLOOR = 5_000_000n;
const QUOTE_SUBMIT_GAS_LIMIT = 1_500_000n;

const buyerRfqAssetKey = (code: string, name: string) => (code.trim() || name.trim()).toLowerCase();

const assertNoActiveSameClassBuyerRFQ = async (
    activeOptionsCore: Contract,
    buyer: string,
    params: { underlyingCode: string; underlyingName: string; contractStructure?: number; direction: number },
) => {
    if (typeof activeOptionsCore.getBuyerOrders !== 'function' || typeof activeOptionsCore.getOrder !== 'function') return;
    const targetAssetKey = buyerRfqAssetKey(params.underlyingCode, params.underlyingName);
    if (!targetAssetKey) return;
    try {
        const orderIds = await activeOptionsCore.getBuyerOrders(buyer);
        for (const rawId of orderIds) {
            const order = await activeOptionsCore.getOrder(rawId);
            const orderBuyer = readResultAddress(order, 'buyer', 1).toLowerCase();
            const orderSeller = readResultAddress(order, 'seller', 2).toLowerCase();
            const orderAssetKey = buyerRfqAssetKey(readResultText(order, 'underlyingCode', 4), readResultText(order, 'underlyingName', 3));
            const sameClass =
                orderBuyer === buyer.toLowerCase() &&
                orderSeller === ZERO_ADDRESS &&
                Number(readResultNumber(order, 'contractStructure', 7)) === Number(params.contractStructure ?? 0) &&
                Number(readResultNumber(order, 'direction', 8)) === Number(params.direction) &&
                orderAssetKey === targetAssetKey;
            if (sameClass && isBuyerRfqOpenForMarket(order)) {
                throw new Error(ACTIVE_BUYER_RFQ_EXISTS_MESSAGE);
            }
        }
    } catch (err) {
        if (errorText(err).includes(ACTIVE_BUYER_RFQ_EXISTS_MESSAGE)) throw err;
        console.warn('Buyer RFQ duplicate precheck skipped:', err);
    }
};

const emptyQuoteMeta = {
    changedFieldsCount: 0,
    cancelledAt: 0,
    buyerProcessedAt: 0,
    archivedBySeller: false,
    archivedAt: 0,
    version: 0,
    changedFieldsMask: 0,
};

const readQuoteMeta = async (activeOptionsCore: Contract, quoteId: number) => {
    if (!quoteId || typeof activeOptionsCore.getQuoteMeta !== 'function') return emptyQuoteMeta;
    try {
        const meta = await activeOptionsCore.getQuoteMeta(quoteId);
        let changedFieldsMask = 0;
        if (typeof activeOptionsCore.getQuoteChangedFieldsMask === 'function') {
            try {
                changedFieldsMask = Number(await activeOptionsCore.getQuoteChangedFieldsMask(quoteId));
            } catch {
                changedFieldsMask = 0;
            }
        }
        return {
            changedFieldsCount: readResultNumber(meta, 'changedFieldsCount', 0),
            cancelledAt: readResultNumber(meta, 'cancelledAt', 1),
            buyerProcessedAt: readResultNumber(meta, 'buyerProcessedAt', 2),
            archivedBySeller: Boolean(readResultField(meta, 'archivedBySeller', 3)),
            archivedAt: readResultNumber(meta, 'archivedAt', 4),
            version: readResultNumber(meta, 'version', 5),
            changedFieldsMask,
        };
    } catch {
        return emptyQuoteMeta;
    }
};

// Re-export the wallet context hook for backwards compatibility
export { useWalletContext as useWallet } from '../context/WalletContext';

// USDT Operations Hook
export function useUSDT() {
    const { account, usdt } = useWalletContext();
    const [balance, setBalance] = useState<bigint>(0n);
    const [allowance, setAllowance] = useState<bigint>(0n);
    const [loading, setLoading] = useState(false);

    const fetchBalance = useCallback(async () => {
        if (!usdt || !account) return;
        try {
            const bal = await usdt.balanceOf(account);
            setBalance(bal);
        } catch (err) {
            console.error('Fetch balance error:', err);
        }
    }, [usdt, account]);

    const fetchAllowance = useCallback(async (spender: string) => {
        if (!usdt || !account) return 0n;
        try {
            const allow = await usdt.allowance(account, spender);
            setAllowance(allow);
            return allow;
        } catch (err) {
            console.error('Fetch allowance error:', err);
            return 0n;
        }
    }, [usdt, account]);

    const approve = useCallback(async (spender: string, amount: bigint) => {
        if (!usdt) throw new Error('USDT contract not initialized');
        setLoading(true);
        try {
            const tx = await usdt.approve(spender, amount);
            await tx.wait();
            await fetchAllowance(spender);
        } finally {
            setLoading(false);
        }
    }, [usdt, fetchAllowance]);

    return { balance, allowance, approve, fetchBalance, fetchAllowance, loading };
}

// Options Core Operations Hook
export function useOptions() {
    const { account, chainId, provider, optionsCore, optionsSettlement, usdt, isConnected } = useWalletContext();
    const readCore = targetReadOptionsCore ?? optionsCore;
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const checkPublicationFunding = useCallback(async (params: PublicationFundingParams) => {
        assertPublicationParams(params);
        if (!account || !chainId) throw new Error('钱包未连接，请先连接钱包。');
        if (chainId !== TARGET_CHAIN_ID) throw new Error(`请切换至目标链 ID ${TARGET_CHAIN_ID} 后检查发布资金。`);
        return withPublicationFundingTimeout(async () => {
            const [height, actualChain] = await Promise.all([targetReadProvider.getBlockNumber(), targetReadProvider.send('eth_chainId', [])]);
            if (Number(actualChain) !== TARGET_CHAIN_ID || !targetReadOptionsCore) throw new Error('发布资金读取链 ID 不匹配，请重试。');
            const core = new Contract(targetOptionsCoreAddress, ['function buyerRFQModule() view returns(address)', 'function sellerOrderModule() view returns(address)'], targetReadProvider);
            const moduleAddress = params.kind === 'buyer' ? await core.buyerRFQModule({ blockTag: height }) : await core.sellerOrderModule({ blockTag: height });
            const module = new Contract(moduleAddress, ['function config() view returns(address)', 'function usdt() view returns(address)'], targetReadProvider);
            const [configAddress, tokenAddress] = await Promise.all([module.config({ blockTag: height }), module.usdt({ blockTag: height })]);
            if (String(tokenAddress).toLowerCase() !== getContractAddresses(TARGET_CHAIN_ID).USDT.toLowerCase()) throw new Error('发布模块的 USDT 配置不一致，请刷新后重试。');
            const config = new Contract(configAddress, ['function creationFee() view returns(uint256)', 'function tradingFeeRate() view returns(uint256)'], targetReadProvider);
            const token = new Contract(tokenAddress, ERC20ABI, targetReadProvider);
            const quote = await readPublicationFunding(token, config, account, params, height, false);
            const addresses = getContractAddresses(TARGET_CHAIN_ID), symbol = getTargetChainConfig().nativeCurrency.symbol;
            const requirements = [{ spender: addresses.VaultManager, amount: quote.publicationRequired }];
            if (params.kind === 'seller') requirements.push({ spender: params.feedRule === 1 ? addresses.VolumeBasedFeed : addresses.FeedProtocol, amount: quote.additionalReserve });
            try {
                const nativeGas = await readPublicationGas({ provider: targetReadProvider, token, owner: account, symbol,
                    creationGasLimit: params.kind === 'buyer' ? BUYER_RFQ_CREATE_GAS_LIMIT : SELLER_ORDER_CREATE_GAS_FLOOR,
                    tokenBalance: quote.balance, requirements, blockTag: height, minimumBudget: params.kind === 'seller' });
                return assertPublicationBalances(quote, nativeGas);
            } catch (error) {
                if ((error as {code?:string})?.code === 'PUBLICATION_BALANCE_SHORTFALL') throw error;
                const knownShortfall = publicationTokenShortfallMessage(quote);
                throw new Error([knownShortfall, `${symbol} 余额或 Gas 预算读取失败，所需金额及差额待核验，请重试；尚未授权或提交交易。`].filter(Boolean).join('\n'));
            }
        });
    }, [account, chainId]);

    const getOptionsCoreAddress = useCallback(() => {
        if (!chainId) return '';
        const rawAddress = getContractAddresses(chainId).OptionsCore;
        return rawAddress ? rawAddress.toLowerCase() : '';
    }, [chainId]);

    /**
     * 获取 VaultManager 合约地址
     * @dev 资金操作（创建/报价/接单）需要 approve 给 VaultManager
     */
    const getVaultManagerAddress = useCallback(() => {
        if (!chainId) return '';
        const rawAddress = getContractAddresses(chainId).VaultManager;
        return rawAddress ? rawAddress.toLowerCase() : '';
    }, [chainId]);

    const getRuntimeContracts = useCallback(async () => {
        if (!provider || !chainId || !account) {
            throw new Error('钱包已连接但合约还未初始化，请刷新页面或重新连接钱包。');
        }
        if (chainId !== TARGET_CHAIN_ID) {
            const targetChain = getTargetChainConfig();
            throw new Error(`当前钱包链 ID 为 ${chainId}，NST 当前部署在 ${targetChain.name} (${TARGET_CHAIN_ID})，请切换钱包网络后重试。`);
        }

        const signer = await provider.getSigner(account);
        const addresses = getContractAddresses(TARGET_CHAIN_ID);
        const activeOptionsCore = addresses.OptionsCore
            ? new Contract(addresses.OptionsCore.toLowerCase(), OptionsCoreABI, signer)
            : optionsCore;
        const activeOptionsSettlement = addresses.OptionsSettlement
            ? new Contract(addresses.OptionsSettlement.toLowerCase(), OptionsSettlementABI, signer)
            : optionsSettlement;
        const activeSettlementConfirmation = addresses.SettlementConfirmation
            ? new Contract(addresses.SettlementConfirmation.toLowerCase(), SettlementConfirmationABI, signer)
            : null;
        const activeUsdt = addresses.USDT
            ? new Contract(addresses.USDT.toLowerCase(), ERC20ABI, signer)
            : usdt;

        if (!activeOptionsCore || !activeUsdt) {
            throw new Error(`当前目标链 ${TARGET_CHAIN_ID} 没有配置完整的合约地址，请检查前端合约配置。`);
        }

        return {
            optionsCore: activeOptionsCore,
            optionsSettlement: activeOptionsSettlement,
            settlementConfirmation: activeSettlementConfirmation,
            usdt: activeUsdt,
        };
    }, [provider, chainId, account, optionsCore, optionsSettlement, usdt]);

    const createBuyerRFQ = useCallback(async (params: {
        underlyingName: string;
        underlyingCode: string;
        assetCategory: string;
        market: string;
        country: string;
        refPrice: string;
        direction: number;
        notionalUSDT: bigint;
        expiryTimestamp: number;
        maxPremiumRate: number;
        buyerMarginRate?: number;
        buyerMaintenanceMarginRate?: number;
        buyerLiquidationMarginRate?: number;
        buyerAdditionalMarginRate?: number;
        buyerMarginCallDeadline?: number;
        buyerWithdrawableMarginRate?: number;
        buyerMaxOvernightRateBp?: number;
        minMarginRate: number;
        sellerAdditionalMarginRate?: number;
        sellerMarginCallDeadline?: number;
        sellerMaintenanceMarginRate?: number;
        sellerLiquidationMarginRate?: number;
        sellerWithdrawableMarginRate?: number;
        settlementToken?: string;
        contractStructure?: number;
        sellerType: number;
        designatedSeller: string;
        arbitrationWindow: number;
        marginCallDeadline: number;
        dividendAdjustment: boolean;
        exerciseDelay?: number;
        // 新增：平仓规则和喂价规则
        liquidationRule: number;
        consecutiveDays: number;
        dailyLimitPercent: number;
        feedRule: number;
    }) => {
        setLoading(true);
        setError(null);
        try {
            assertPublicationParams(params);
            assertPublicationReferencePrice(params.refPrice);
            await requireTradingChannel(account, chainId, provider, 'createBuyerRFQ');
            const { optionsCore: activeOptionsCore, usdt: activeUsdt } = await getRuntimeContracts();
            await assertNoActiveSameClassBuyerRFQ(activeOptionsCore, account as string, params);
            const funding = await checkPublicationFunding({ ...params, kind: 'buyer' });
            const totalRequired = funding.publicationRequired;
            // VaultManager 执行 safeTransferFrom，需要 approve 给 VaultManager
            const vaultAddr = getVaultManagerAddress();
            assertPublicationReferencePrice(params.refPrice);
            assertPublicationParams(params);
            await ensureReusableTokenAllowance(activeUsdt, account as string, vaultAddr, totalRequired,
                amount => preparePublicationApproval(targetReadProvider, activeUsdt, account as string, getTargetChainConfig().nativeCurrency.symbol, vaultAddr, amount));

            const rfqParams = {
                underlyingName: params.underlyingName,
                underlyingCode: params.underlyingCode,
                market: params.market,
                country: params.country,
                refPrice: params.refPrice,
                settlementToken: params.settlementToken || getContractAddresses(TARGET_CHAIN_ID).USDT,
                contractStructure: params.contractStructure ?? 0,
                direction: params.direction,
                notionalUSDT: params.notionalUSDT,
                expiryTimestamp: params.expiryTimestamp,
                maxPremiumRate: params.maxPremiumRate,
                buyerMarginRate: params.buyerMarginRate ?? 0,
                buyerMaintenanceMarginRate: params.buyerMaintenanceMarginRate ?? 0,
                buyerLiquidationMarginRate: params.buyerLiquidationMarginRate ?? 0,
                buyerAdditionalMarginRate: params.buyerAdditionalMarginRate ?? 0,
                buyerMarginCallDeadline: params.buyerMarginCallDeadline ?? 0,
                buyerWithdrawableMarginRate: params.buyerWithdrawableMarginRate ?? 0,
                buyerMaxOvernightRateBp: params.buyerMaxOvernightRateBp ?? 0,
                minMarginRate: params.minMarginRate,
                sellerAdditionalMarginRate: params.sellerAdditionalMarginRate ?? 0,
                sellerMarginCallDeadline: params.sellerMarginCallDeadline ?? params.marginCallDeadline,
                sellerMaintenanceMarginRate: params.sellerMaintenanceMarginRate ?? 0,
                sellerLiquidationMarginRate: params.sellerLiquidationMarginRate ?? 0,
                sellerWithdrawableMarginRate: params.sellerWithdrawableMarginRate ?? 0,
                acceptedSellerType: params.sellerType,
                designatedSeller: params.designatedSeller,
                arbitrationWindow: params.arbitrationWindow,
                marginCallDeadline: params.marginCallDeadline,
                dividendAdjustment: params.dividendAdjustment,
                exerciseDelay: params.exerciseDelay ?? 1,
                liquidationRule: params.liquidationRule,
                consecutiveDays: params.consecutiveDays,
                dailyLimitPercent: params.dailyLimitPercent,
                feedRule: params.feedRule,
            };

            assertPublicationReferencePrice(params.refPrice);
            assertPublicationParams(params);
            await activeOptionsCore.createBuyerRFQWithAssetCategory.staticCall(rfqParams, params.assetCategory);
            assertPublicationReferencePrice(params.refPrice);
            assertPublicationParams(params);
            const nativeOverrides = await assertPublicationNativeTransaction(targetReadProvider, account as string, getTargetChainConfig().nativeCurrency.symbol, BUYER_RFQ_CREATE_GAS_LIMIT);
            const tx = await activeOptionsCore.createBuyerRFQWithAssetCategory(rfqParams, params.assetCategory, {
                gasLimit: BUYER_RFQ_CREATE_GAS_LIMIT,
                gasPrice: nativeOverrides.gasPrice,
            });

            return await tx.wait();
        } catch (err) {
            const message = getReadableContractError(err);
            setError(message);
            throw new Error(message);
        } finally {
            setLoading(false);
        }
    }, [account, getRuntimeContracts, getVaultManagerAddress, checkPublicationFunding]);

    const cancelBuyerRFQ = useCallback(async (orderId: number) => {
        if (!optionsCore) {
            throw new Error('OptionsCore contract not initialized. Please connect your wallet first.');
        }

        setLoading(true);
        setError(null);
        try {
            const tx = await requestWalletSignature(() => optionsCore.cancelRFQ(orderId));
            return await tx.wait();
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Cancel RFQ failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [optionsCore]);

    const cancelSellerOrder = useCallback(async (orderId: number) => {
        if (!optionsCore) {
            throw new Error('OptionsCore contract not initialized. Please connect your wallet first.');
        }

        setLoading(true);
        setError(null);
        try {
            const tx = await requestWalletSignature(() => optionsCore.cancelSellerOrder(orderId));
            return await tx.wait();
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Cancel seller order failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [optionsCore]);

    const createSellerOrder = useCallback(async (params: {
        underlyingName: string;
        underlyingCode: string;
        market: string;
        country: string;
        refPrice: string;
        direction: number;
        notionalUSDT: bigint;
        expiryTimestamp: number;
        premiumRate: number;
        marginAmount: bigint;
        sellerAdditionalMarginRate?: number;
        sellerMaintenanceMarginRate?: number;
        sellerLiquidationMarginRate?: number;
        sellerWithdrawableMarginRate?: number;
        buyerMarginRate?: number;
        buyerMaintenanceMarginRate?: number;
        buyerLiquidationMarginRate?: number;
        buyerAdditionalMarginRate?: number;
        buyerMarginCallDeadline?: number;
        buyerWithdrawableMarginRate?: number;
        overnightRateBp?: number;
        profitShareRate?: number;
        settlementToken?: string;
        contractStructure?: number;
        liquidationRule: number;
        consecutiveDays: number;
        dailyLimitPercent: number;
        exerciseDelay: number;       // T+X 行权延迟
        feedRule: number;            // 喂价规则: 0=正常, 1=跟量成交
        arbitrationWindow: number;
        marginCallDeadline?: number;
        dividendAdjustment: boolean;
    }, onProgress?: (message: string) => void) => {
        setLoading(true);
        setError(null);
        try {
            onProgress?.('正在检查钱包网络和资金');
            assertPublicationParams(params);
            assertPublicationReferencePrice(params.refPrice);
            await requireTradingChannel(account, chainId, provider, 'createSellerOrder');
            const { optionsCore: activeOptionsCore, usdt: activeUsdt } = await getRuntimeContracts();
            const funding = await checkPublicationFunding({ ...params, kind: 'seller' });
            const totalRequired = funding.publicationRequired;
            // VaultManager 执行 safeTransferFrom，需要 approve 给 VaultManager
            const vaultAddr = getVaultManagerAddress();


            onProgress?.('正在检查建单资金授权；若需授权，请在钱包确认');
            assertPublicationReferencePrice(params.refPrice);
            assertPublicationParams(params);
            await ensureReusableTokenAllowance(activeUsdt, account as string, vaultAddr, totalRequired,
                amount => preparePublicationApproval(targetReadProvider, activeUsdt, account as string, getTargetChainConfig().nativeCurrency.symbol, vaultAddr, amount));

            onProgress?.('正在检查初始喂价费授权；本次尚未扣取喂价费');
            assertPublicationReferencePrice(params.refPrice);
            assertPublicationParams(params);
            await ensureInitialFeedFeeAllowance(activeUsdt, account as string, params.feedRule,
                (spender, amount) => preparePublicationApproval(targetReadProvider, activeUsdt, account as string, getTargetChainConfig().nativeCurrency.symbol, spender, amount));

            // Estimate with a bounded ceiling, add headroom, then use exactly
            // the same selected budget for static preflight and the real send.
            const args = buildCreateSellerOrderArgs(params, getContractAddresses(TARGET_CHAIN_ID).USDT);
            assertPublicationReferencePrice(params.refPrice);
            assertPublicationParams(params);
            return await submitSellerOrderTransaction(activeOptionsCore.getFunction('createSellerOrder'), args, SELLER_ORDER_CREATE_GAS_FLOOR, onProgress,
                gasLimit => assertPublicationNativeTransaction(targetReadProvider, account as string, getTargetChainConfig().nativeCurrency.symbol, gasLimit));
        } catch (err) {
            const message = getReadableContractError(err);
            setError(message);
            throw Object.assign(new Error(message), { cause: err, txHash: (err as { txHash?: string }).txHash });
        } finally {
            setLoading(false);
        }
    }, [account, getRuntimeContracts, getVaultManagerAddress, checkPublicationFunding]);

    const getOrder = useCallback(async (orderId: number, blockTag?: number, listRead = false, windows: 'strict' | 'display' | 'base' = 'strict') => {
        const readOptionsCore = listRead ? orderListCore : readCore;
        if (!readOptionsCore) throw new Error('Contract not initialized');
        return readOrderWithAssetCategory(readOptionsCore, orderId, blockTag, windows);
    }, [readCore]);

    const getBuyerOrders = useCallback(async (listRead = false): Promise<number[]> => {
        const readOptionsCore = listRead ? orderListCore : readCore;
        if (listRead && !readOptionsCore) throw Error('ORDER_LIST_UNCONFIGURED');
        if (!readOptionsCore || !account) return [];
        try {
            const orderIds = await readOptionsCore.getBuyerOrders(account);
            return orderIds.map((id: bigint) => Number(id));
        } catch (err) {
            console.error('Fetch buyer orders error:', err);
            throw err;
        }
    }, [readCore, account]);

    const getSellerOrders = useCallback(async (listRead = false): Promise<number[]> => {
        const readOptionsCore = listRead ? orderListCore : readCore;
        if (listRead && !readOptionsCore) throw Error('ORDER_LIST_UNCONFIGURED');
        if (!readOptionsCore || !account) return [];
        try {
            const orderIds = await readOptionsCore.getSellerOrders(account);
            return orderIds.map((id: bigint) => Number(id));
        } catch (err) {
            console.error('Fetch seller orders error:', err);
            throw err;
        }
    }, [readCore, account]);

    // Fetch public buyer RFQs. RFQ_CREATED and QUOTING remain public until the
    // quote capacity is full; MATCHED orders are excluded by status.
    const getAllActiveRFQs = useCallback(async () => {
        const readOptionsCore = targetReadOptionsCore ?? optionsCore;
        if (!readOptionsCore) return [];
        try {
            const nextId = await readOptionsCore.nextOrderId();
            const totalOrders = Number(nextId);
            const activeRFQs = [];
            const orders = await readOrdersInBatches(readOptionsCore, totalOrders);

            for (const order of orders) {
                try {
                    // Status 0 = RFQ_CREATED, 1 = QUOTING.
                    // Also check if buyer address exists (buyer orders have buyer != 0x0)
                    if (order.buyer !== '0x0000000000000000000000000000000000000000' &&
                        isBuyerRfqVisibleInMarket(order)) {
                        const sellerType = Number(order.sellerType);
                        const buyer = String(order.buyer || ZERO_ADDRESS).toLowerCase();
                        const designatedSeller = String(order.designatedSeller || ZERO_ADDRESS).toLowerCase();
                        const viewer = String(account || '').toLowerCase();
                        // A designated RFQ is private to the designated seller, but its
                        // buyer must still be able to inspect the order in Buyer Hall.
                        if (sellerType === 2 && (!viewer || (designatedSeller !== viewer && buyer !== viewer))) continue;
                        const maxPremiumRate = Number(order.maxPremiumRate);
                        const minMarginRate = Number(order.minMarginRate);
                        const notionalUSDT = BigInt(order.notionalUSDT.toString());
                        const rawPremiumAmount = BigInt((order.premiumAmount || 0n).toString());
                        const rawMarginAmount = BigInt((order.marginAmount || 0n).toString());
                        const quotedPremiumCap = (notionalUSDT * BigInt(maxPremiumRate)) / 10000n;
                        const quotedMinMargin = (notionalUSDT * BigInt(minMarginRate)) / 10000n;

                        activeRFQs.push({
                            orderId: Number(order.orderId),
                            buyer: order.buyer,
                            seller: order.seller,
                            underlyingName: order.underlyingName,
                            underlyingCode: order.underlyingCode,
                            assetCategory: order.assetCategory,
                            market: order.market,
                            country: order.country,
                            refPrice: order.refPrice,
                            settlementToken: order.settlementToken,
                            contractStructure: Number(order.contractStructure),
                            direction: Number(order.direction) === 0 ? 'Call' : 'Put',
                            notionalUSDT,
                            premiumRate: Number(order.premiumRate),
                            premiumAmount: rawPremiumAmount > 0n ? rawPremiumAmount : quotedPremiumCap,
                            premiumEscrowAmount: order.premiumEscrowAmount || 0n,
                            premiumReleasedAmount: order.premiumReleasedAmount || 0n,
                            marginAmount: rawMarginAmount > 0n ? rawMarginAmount : quotedMinMargin,
                            initialMargin: order.initialMargin || 0n,
                            currentMargin: order.currentMargin || 0n,
                            buyerInitialMargin: order.buyerInitialMargin || 0n,
                            buyerCurrentMargin: order.buyerCurrentMargin || 0n,
                            buyerMarginRate: Number(order.buyerMarginRate),
                            buyerMaintenanceMarginRate: Number(order.buyerMaintenanceMarginRate),
                            buyerLiquidationMarginRate: Number(order.buyerLiquidationMarginRate),
                            maxPremiumRate,
                            minMarginRate,
                            overnightRateBp: Number(order.overnightRateBp),
                            profitShareRate: Number(order.profitShareRate),
                            buyerAdditionalMarginRate: Number(order.buyerAdditionalMarginRate || 0),
                            buyerMarginCallDeadline: Number(order.buyerMarginCallDeadline || 0),
                            buyerWithdrawableMarginRate: Number(order.buyerWithdrawableMarginRate || 0),
                            buyerMaxOvernightRateBp: Number(order.buyerMaxOvernightRateBp || 0),
                            sellerAdditionalMarginRate: Number(order.sellerAdditionalMarginRate || 0),
                            sellerMarginCallDeadline: Number(order.sellerMarginCallDeadline || 0),
                            sellerMaintenanceMarginRate: Number(order.sellerMaintenanceMarginRate || 0),
                            sellerLiquidationMarginRate: Number(order.sellerLiquidationMarginRate || 0),
                            sellerWithdrawableMarginRate: Number(order.sellerWithdrawableMarginRate || 0),
                            liquidationRule: Number(order.liquidationRule),
                            consecutiveDays: Number(order.consecutiveDays),
                            dailyLimitPercent: Number(order.dailyLimitPercent),
                            exerciseDelay: Number(order.exerciseDelay),
                            sellerType: Number(order.sellerType),
                            designatedSeller: order.designatedSeller,
                            arbitrationWindow: Number(order.arbitrationWindow),
                            marginCallDeadline: Number(order.marginCallDeadline),
                            marginCallSide: Number(order.marginCallSide || 0),

                            dividendAdjustment: Boolean(order.dividendAdjustment),
                            feedRule: Number(order.feedRule),
                            expiryTimestamp: Number(order.expiryTimestamp),
                            status: Number(order.status) === 0 ? 'RFQ_CREATED' : 'QUOTING',
                            createdAt: Number(order.createdAt || order[50] || 0),
                            matchedAt: Number(order.matchedAt || order[51] || 0),
                            settledAt: Number(order.settledAt || order[52] || 0),
                            finalFeedRequestedAt: Number(order.finalFeedRequestedAt),
                            lastFeedPrice: order.lastFeedPrice || 0n,
                            dividendAmount: order.dividendAmount || 0n,
                        });
                    }
                } catch {
                    // Skip invalid orders
                }
            }
            return activeRFQs;
        } catch (err) {
            console.error('Fetch all active RFQs error:', err);
            return [];
        }
    }, [account, optionsCore]);

    // Fetch all active seller orders (orders created by sellers, pending buyer acceptance)
    const getAllActiveSellerOrders = useCallback(async () => {
        const readOptionsCore = targetReadOptionsCore ?? optionsCore;
        if (!readOptionsCore) return [];
        try {
            const nextId = await readOptionsCore.nextOrderId();
            const totalOrders = Number(nextId);
            const activeSellerOrders = [];
            const orders = await readOrdersInBatches(readOptionsCore, totalOrders);

            for (const order of orders) {
                try {
                    // Seller orders have seller != 0x0 and buyer == 0x0 (pending acceptance)
                    // Status should be SELLER_ORDER_CREATED (status code TBD, assuming 10)
                    const isSellerOrder = order.seller !== '0x0000000000000000000000000000000000000000' &&
                        order.buyer === '0x0000000000000000000000000000000000000000';

                    // Check if status indicates pending seller order
                    // Note: Actual status code depends on contract implementation
                    if (isSellerOrder && isSellerOrderOpenForMarket(order)) {
                        activeSellerOrders.push({
                            orderId: Number(order.orderId),
                            seller: order.seller,
                            buyer: order.buyer,
                            underlyingName: order.underlyingName,
                            underlyingCode: order.underlyingCode,
                            assetCategory: order.assetCategory,
                            market: order.market,
                            country: order.country,
                            refPrice: order.refPrice,
                            settlementToken: order.settlementToken,
                            contractStructure: Number(order.contractStructure),
                            direction: Number(order.direction) === 0 ? 'Call' : 'Put',
                            notionalUSDT: order.notionalUSDT,
                            premiumRate: Number(order.premiumRate),
                            premiumAmount: order.premiumAmount || 0n,
                            premiumEscrowAmount: order.premiumEscrowAmount || 0n,
                            premiumReleasedAmount: order.premiumReleasedAmount || 0n,
                            expiryTimestamp: Number(order.expiryTimestamp),
                            marginAmount: order.marginAmount || 0n,
                            initialMargin: order.initialMargin || 0n,
                            currentMargin: order.currentMargin || 0n,
                            buyerInitialMargin: order.buyerInitialMargin || 0n,
                            buyerCurrentMargin: order.buyerCurrentMargin || 0n,
                            buyerMarginRate: Number(order.buyerMarginRate),
                            buyerMaintenanceMarginRate: Number(order.buyerMaintenanceMarginRate),
                            buyerLiquidationMarginRate: Number(order.buyerLiquidationMarginRate),
                            overnightRateBp: Number(order.overnightRateBp),
                            profitShareRate: Number(order.profitShareRate),
                            buyerAdditionalMarginRate: Number(order.buyerAdditionalMarginRate || 0),
                            buyerMarginCallDeadline: Number(order.buyerMarginCallDeadline || 0),
                            buyerWithdrawableMarginRate: Number(order.buyerWithdrawableMarginRate || 0),
                            buyerMaxOvernightRateBp: Number(order.buyerMaxOvernightRateBp || 0),
                            sellerAdditionalMarginRate: Number(order.sellerAdditionalMarginRate || 0),
                            sellerMarginCallDeadline: Number(order.sellerMarginCallDeadline || 0),
                            sellerMaintenanceMarginRate: Number(order.sellerMaintenanceMarginRate || 0),
                            sellerLiquidationMarginRate: Number(order.sellerLiquidationMarginRate || 0),
                            sellerWithdrawableMarginRate: Number(order.sellerWithdrawableMarginRate || 0),
                            status: 'PENDING',
                            createdAt: Number(order.createdAt || order[50] || 0),
                            // Extended fields for P2
                            liquidationRule: Number(order.liquidationRule),
                            consecutiveDays: Number(order.consecutiveDays),
                            dailyLimitPercent: Number(order.dailyLimitPercent),
                            exerciseDelay: Number(order.exerciseDelay ?? 1),
                            feedRule: order.feedRule ? Number(order.feedRule) : 0,
                            arbitrationWindow: Number(order.arbitrationWindow),
                            marginCallDeadline: Number(order.marginCallDeadline),
                            marginCallSide: Number(order.marginCallSide || 0),

                            dividendAdjustment: Boolean(order.dividendAdjustment),
                            matchedAt: Number(order.matchedAt || order[51] || 0),
                            settledAt: Number(order.settledAt || order[52] || 0),
                            finalFeedRequestedAt: Number(order.finalFeedRequestedAt),
                            lastFeedPrice: order.lastFeedPrice || 0n,
                            dividendAmount: order.dividendAmount || 0n,
                        });
                    }
                } catch {
                    // Skip invalid orders
                }
            }
            return activeSellerOrders;
        } catch (err) {
            console.error('Fetch all active seller orders error:', err);
            return [];
        }
    }, [optionsCore]);

    // Accept a seller order (buyer action)
    const acceptSellerOrder = useCallback(async (params: {
        orderId: number;
        premiumAmount: bigint;
        notionalUSDT: bigint;
        buyerMarginRate?: number;
    }) => {
        setLoading(true);
        setError(null);
        try {
            await requireTradingChannel(account, chainId, provider, 'acceptSellerOrder');
            const { optionsCore: activeOptionsCore, usdt: activeUsdt } = await getRuntimeContracts();
            const order = await activeOptionsCore.getOrder(params.orderId);
            if (String(order.seller || '').toLowerCase() === String(account || '').toLowerCase()) {
                throw new Error('不能承接自己发布的卖方挂单。');
            }
            // VaultManager 执行 safeTransferFrom，需要 approve 给 VaultManager
            const vaultAddr = getVaultManagerAddress();

            const tradingFee = (params.notionalUSDT * 10n) / 10000n;
            const buyerMarginAmount = (params.notionalUSDT * BigInt(params.buyerMarginRate ?? 0)) / 10000n;
            const totalRequired = params.premiumAmount + buyerMarginAmount + tradingFee;
            const decimals = await activeUsdt.decimals();
            const balance = await activeUsdt.balanceOf(account);
            const initialFeedFee = parseUnits('1.5', decimals);
            if (balance < totalRequired + initialFeedFee) {
                throw new Error(`USDT 余额不足。接单及预留初始喂价费需要 ${formatTokenAmount(totalRequired + initialFeedFee, decimals)} USDT，当前余额 ${formatTokenAmount(balance, decimals)} USDT。`);
            }

            // The contract separately collects premium, buyer margin, and the trading fee.
            await ensureReusableTokenAllowance(activeUsdt, account as string, vaultAddr, totalRequired);

            await ensureInitialFeedFeeAllowance(activeUsdt, account as string, Number(order.feedRule || 0));

            // Accept the seller order
            // Note: Contract method name may vary (acceptSellerOrder or similar)
            const tx = await activeOptionsCore.acceptSellerOrder(params.orderId);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = getReadableContractError(err);
            setError(message);
            throw new Error(message);
        } finally {
            setLoading(false);
        }
    }, [account, getRuntimeContracts, getVaultManagerAddress]);

    // Submit a quote for a buyer RFQ
    const submitQuote = useCallback(async (params: {
        orderId: number;
        premiumRate: number;      // In basis points (e.g., 650 = 6.5%)
        marginRate: number;       // In basis points (e.g., 1000 = 10%)
        overnightRateBp?: number;
        profitShareRate?: number;
        buyerMarginRate?: number;
        buyerMaintenanceMarginRate?: number;
        buyerLiquidationMarginRate?: number;
        buyerAdditionalMarginRate?: number;
        buyerMarginCallDeadline?: number;
        buyerWithdrawableMarginRate?: number;
        sellerAdditionalMarginRate?: number;
        sellerMarginCallDeadline?: number;
        sellerMaintenanceMarginRate?: number;
        sellerLiquidationMarginRate?: number;
        sellerWithdrawableMarginRate?: number;
        liquidationRule: number;  // 0 = Consecutive, 1 = Single
        consecutiveDays: number;
        dailyLimitPercent: number;
        notionalUSDT: bigint;     // For calculating margin amount
    }) => {
        setLoading(true);
        setError(null);
        try {
            await requireTradingChannel(account, chainId, provider, 'submitQuote');
            const { optionsCore: activeOptionsCore, usdt: activeUsdt } = await getRuntimeContracts();
            const order = await activeOptionsCore.getOrder(params.orderId);
            if (String(order.buyer || '').toLowerCase() === String(account || '').toLowerCase()) {
                throw new Error('不能给自己创建的买方询价单报价。');
            }
            const maxPremiumRate = Number(readResultField(order, 'maxPremiumRate', 25) || 0);
            if (maxPremiumRate > 0 && params.premiumRate > maxPremiumRate) {
                throw new Error(
                    `卖方报价开仓费率 ${(params.premiumRate / 100).toFixed(2)}% 超过买方最高接受费率 ${(maxPremiumRate / 100).toFixed(2)}%，请调低后再提交。`
                );
            }
            // Calculate margin amount (notional * marginRate / 10000)
            const isSeatSeller = Number(readResultField(order, 'sellerType', 44) || 0) === 1;
            const marginAmount = isSeatSeller ? 0n : (params.notionalUSDT * BigInt(params.marginRate)) / 10000n;
            const decimals = await activeUsdt.decimals();
            const quoteServiceFee = parseUnits('1', decimals);
            const totalRequired = marginAmount + quoteServiceFee;
            // VaultManager 执行 safeTransferFrom，需要 approve 给 VaultManager
            const vaultAddr = getVaultManagerAddress();

            await assertSufficientTokenBalance(activeUsdt, account as string, totalRequired + parseUnits('1.5', decimals), '提交报价及预留初始喂价费', decimals);
            await ensureReusableTokenAllowance(activeUsdt, account as string, vaultAddr, totalRequired);
            await ensureInitialFeedFeeAllowance(activeUsdt, account as string, Number(order.feedRule || 0));

            const quoteArgs = [
                params.orderId,
                params.premiumRate,
                params.marginRate,
                params.overnightRateBp ?? 0,
                params.profitShareRate ?? 0,
                params.buyerMarginRate ?? 0,
                params.buyerMaintenanceMarginRate ?? 0,
                params.buyerLiquidationMarginRate ?? 0,
                params.buyerAdditionalMarginRate ?? 0,
                params.buyerMarginCallDeadline ?? 0,
                params.buyerWithdrawableMarginRate ?? 0,
                params.sellerAdditionalMarginRate ?? 0,
                params.sellerMarginCallDeadline ?? 0,
                params.sellerMaintenanceMarginRate ?? 0,
                params.sellerLiquidationMarginRate ?? 0,
                params.sellerWithdrawableMarginRate ?? 0,
                params.liquidationRule,
                params.consecutiveDays,
                params.dailyLimitPercent
            ] as const;

            // Validate the latest order and quote state without sending funds.
            // BSC testnet intermittently fails eth_estimateGas for this large call,
            // so a successful preflight is followed by an explicit bounded limit.
            await activeOptionsCore.submitQuote.staticCall(...quoteArgs);
            const tx = await activeOptionsCore.submitQuote(...quoteArgs, {
                gasLimit: QUOTE_SUBMIT_GAS_LIMIT,
            });

            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = getReadableContractError(err);
            setError(message);
            throw new Error(message);
        } finally {
            setLoading(false);
        }
    }, [account, getRuntimeContracts, getVaultManagerAddress]);

    // Get all quotes for a specific order
    const getQuotesForOrder = useCallback(async (orderId: number, buyerDisplay = false) => {
        const readOptionsCore = buyerDisplay ? buyerQuoteReadCore : readCore;
        if (buyerDisplay && !readOptionsCore) throw Error('BUYER_QUOTE_READ_UNCONFIGURED');
        if (!readOptionsCore) return [];
        try {
            const quotes = await readQuotesSafely(readOptionsCore, orderId);
            return Promise.all(quotes.map(async (quote: any) => {
                    const quoteId = readResultNumber(quote, 'quoteId', 0);
                    const meta = await readQuoteMeta(readOptionsCore, quoteId);
                    return ({
	                quoteId,
	                orderId: readResultNumber(quote, 'orderId', 1),
	                seller: readResultAddress(quote, 'seller', 2),
	                sellerType: readResultNumber(quote, 'sellerType', 3),
	                premiumRate: readResultNumber(quote, 'premiumRate', 4),
	                premiumAmount: readResultBigInt(quote, 'premiumAmount', 5),
	                marginRate: readResultNumber(quote, 'marginRate', 6),
	                marginAmount: readResultBigInt(quote, 'marginAmount', 7),
	                overnightRateBp: readResultNumber(quote, 'overnightRateBp', 8),
	                profitShareRate: readResultNumber(quote, 'profitShareRate', 9),
	                sellerAdditionalMarginRate: readResultNumber(quote, 'sellerAdditionalMarginRate', 10),
	                sellerMarginCallDeadline: readResultNumber(quote, 'sellerMarginCallDeadline', 11),
	                sellerMaintenanceMarginRate: readResultNumber(quote, 'sellerMaintenanceMarginRate', 12),
	                sellerLiquidationMarginRate: readResultNumber(quote, 'sellerLiquidationMarginRate', 13),
	                sellerWithdrawableMarginRate: readResultNumber(quote, 'sellerWithdrawableMarginRate', 14),
	                liquidationRule: readResultNumber(quote, 'liquidationRule', 15),
	                consecutiveDays: readResultNumber(quote, 'consecutiveDays', 16),
	                dailyLimitPercent: readResultNumber(quote, 'dailyLimitPercent', 17),
	                createdAt: readResultNumber(quote, 'createdAt', 18),
	                expiresAt: readResultNumber(quote, 'expiresAt', 19),
	                status: readResultNumber(quote, 'status', 20), // 0=Active, 1=Accepted, 2=Rejected, 3=Expired, 4=Cancelled
	                buyerMarginRate: readResultNumber(quote, 'buyerMarginRate', 21),
	                buyerMaintenanceMarginRate: readResultNumber(quote, 'buyerMaintenanceMarginRate', 22),
	                buyerLiquidationMarginRate: readResultNumber(quote, 'buyerLiquidationMarginRate', 23),
	                buyerAdditionalMarginRate: readResultNumber(quote, 'buyerAdditionalMarginRate', 24),
	                buyerMarginCallDeadline: readResultNumber(quote, 'buyerMarginCallDeadline', 25),
	                buyerWithdrawableMarginRate: readResultNumber(quote, 'buyerWithdrawableMarginRate', 26),
	                ...meta,
	            });
            }));
        } catch (err) {
            console.error('Fetch quotes error:', err);
            throw err;
        }
    }, [readCore]);

    const getSellerQuotedOrders = useCallback(async (
        candidateOrderIds: Promise<number[]>,
        onBatch: (orders: Record<string, unknown>[]) => void,
        isCurrent: () => boolean,
    ) => {
        const readOptionsCore = orderListCore;
        if (!readOptionsCore) throw Error('ORDER_LIST_UNCONFIGURED');
        if (!account || !isCurrent()) return;
        try {
            const sellerAddress = account.toLowerCase();
            const readQuotedOrder = async (orderId: number) => {
                try {
	                    const quotes = await readQuotesSafely(readOptionsCore, orderId);
	                    const ownQuote = selectLatestSellerQuote(quotes, sellerAddress);
	                    if (!ownQuote) return null;
	                    const ownQuoteId = readResultNumber(ownQuote, 'quoteId', 0);
                        const [ownQuoteMeta, rawOrder] = await Promise.all([
                            readQuoteMeta(readOptionsCore, ownQuoteId),
                            readOrderWithAssetCategory(readOptionsCore, orderId, undefined, 'display'),
                        ]);
	                    const order = normalizeLegacyBuyerRfq(rawOrder);

	                    return {
	                        orderId: readResultNumber(order, 'orderId', 0),
	                        buyer: readResultAddress(order, 'buyer', 1),
	                        seller: readResultAddress(ownQuote, 'seller', 2),
                            onChainSeller: readResultAddress(order, 'seller', 2),
	                        underlyingName: readResultText(order, 'underlyingName', 3),
	                        underlyingCode: readResultText(order, 'underlyingCode', 4),
	                        assetCategory: String(order.assetCategory || ''),
	                        market: readResultText(order, 'market', 5),
	                        country: readResultText(order, 'country', 6),
	                        refPrice: readResultText(order, 'refPrice', 7),
	                        settlementToken: readResultAddress(order, 'settlementToken', 8),
	                        contractStructure: readResultNumber(order, 'contractStructure', 9),
	                        direction: readResultNumber(order, 'direction', 10),
	                        notionalUSDT: readResultBigInt(order, 'notionalUSDT', 11),
	                        strikePrice: readResultBigInt(order, 'strikePrice', 12),
	                        expiryTimestamp: readResultNumber(order, 'expiryTimestamp', 13),
	                        premiumRate: readResultNumber(ownQuote, 'premiumRate', 4),
	                        premiumAmount: readResultBigInt(ownQuote, 'premiumAmount', 5),
	                        premiumEscrowAmount: readResultBigInt(order, 'premiumEscrowAmount', 26),
	                        premiumReleasedAmount: readResultBigInt(order, 'premiumReleasedAmount', 27),
	                        marginAmount: readResultBigInt(ownQuote, 'marginAmount', 7),
	                        initialMargin: readResultBigInt(ownQuote, 'marginAmount', 7),
	                        currentMargin: readResultBigInt(ownQuote, 'marginAmount', 7),
	                        marginRate: readResultNumber(ownQuote, 'marginRate', 6),
	                        buyerMarginRate: readResultNumber(order, 'buyerMarginRate', 21),
	                        buyerMaintenanceMarginRate: readResultNumber(order, 'buyerMaintenanceMarginRate', 22),
	                        buyerLiquidationMarginRate: readResultNumber(order, 'buyerLiquidationMarginRate', 23),
	                        minMarginRate: readResultNumber(order, 'minMarginRate', 24),
	                        maxPremiumRate: readResultNumber(order, 'maxPremiumRate', 25),
	                        overnightRateBp: readResultNumber(ownQuote, 'overnightRateBp', 8),
	                        profitShareRate: readResultNumber(ownQuote, 'profitShareRate', 9),
	                        buyerAdditionalMarginRate: readResultNumber(order, 'buyerAdditionalMarginRate', 30),
	                        buyerMarginCallDeadline: readResultNumber(order, 'buyerMarginCallDeadline', 31),
	                        buyerWithdrawableMarginRate: readResultNumber(order, 'buyerWithdrawableMarginRate', 32),
	                        buyerMaxOvernightRateBp: readResultNumber(order, 'buyerMaxOvernightRateBp', 33),
	                        originalOvernightRateBp: readResultNumber(order, 'overnightRateBp', 28),
	                        originalProfitShareRate: readResultNumber(order, 'profitShareRate', 29),
	                        originalSellerAdditionalMarginRate: readResultNumber(order, 'sellerAdditionalMarginRate', 34),
	                        originalSellerMarginCallDeadline: readResultNumber(order, 'sellerMarginCallDeadline', 35),
	                        originalSellerMaintenanceMarginRate: readResultNumber(order, 'sellerMaintenanceMarginRate', 36),
	                        originalSellerLiquidationMarginRate: readResultNumber(order, 'sellerLiquidationMarginRate', 37),
	                        originalSellerWithdrawableMarginRate: readResultNumber(order, 'sellerWithdrawableMarginRate', 38),
	                        originalLiquidationRule: readResultNumber(order, 'liquidationRule', 39),
	                        originalConsecutiveDays: readResultNumber(order, 'consecutiveDays', 40),
	                        originalDailyLimitPercent: readResultNumber(order, 'dailyLimitPercent', 41),
	                        sellerAdditionalMarginRate: readResultNumber(ownQuote, 'sellerAdditionalMarginRate', 10) || readResultNumber(order, 'sellerAdditionalMarginRate', 34),
	                        sellerMarginCallDeadline: readResultNumber(ownQuote, 'sellerMarginCallDeadline', 11) || readResultNumber(order, 'sellerMarginCallDeadline', 35),
	                        sellerMaintenanceMarginRate: readResultNumber(ownQuote, 'sellerMaintenanceMarginRate', 12) || readResultNumber(order, 'sellerMaintenanceMarginRate', 36),
	                        sellerLiquidationMarginRate: readResultNumber(ownQuote, 'sellerLiquidationMarginRate', 13) || readResultNumber(order, 'sellerLiquidationMarginRate', 37),
	                        sellerWithdrawableMarginRate: readResultNumber(ownQuote, 'sellerWithdrawableMarginRate', 14) || readResultNumber(order, 'sellerWithdrawableMarginRate', 38),
	                        liquidationRule: readResultNumber(ownQuote, 'liquidationRule', 15),
	                        consecutiveDays: readResultNumber(ownQuote, 'consecutiveDays', 16),
	                        dailyLimitPercent: readResultNumber(ownQuote, 'dailyLimitPercent', 17),
	                        exerciseDelay: readResultNumber(order, 'exerciseDelay', 42),
	                        sellerType: readResultNumber(order, 'sellerType', 43),
	                        designatedSeller: readResultAddress(order, 'designatedSeller', 44),
	                        arbitrationWindow: readResultNumber(order, 'arbitrationWindow', 45),
	                        marginCallDeadline: readResultNumber(order, 'marginCallDeadline', 46),
	                        marginCallSide: readResultNumber(order, 'marginCallSide', 56),
	                        dividendAdjustment: Boolean(readResultField(order, 'dividendAdjustment', 47)),
	                        feedRule: readResultNumber(order, 'feedRule', 48),
	                        status: readResultNumber(order, 'status', 49),
	                        createdAt: readResultNumber(order, 'createdAt', 50) || readResultNumber(ownQuote, 'createdAt', 18),
	                        matchedAt: readResultNumber(order, 'matchedAt', 51),
                            initialFeedExpiresAt:order.initialFeedExpiresAt,
                            sellerConfirmationExpiresAt:order.sellerConfirmationExpiresAt,
                            initialWindowsRead:order.initialWindowsRead,
	                        settledAt: readResultNumber(order, 'settledAt', 52),
	                        finalFeedRequestedAt: readResultNumber(order, 'finalFeedRequestedAt', 53),
	                        lastFeedPrice: readResultBigInt(order, 'lastFeedPrice', 54),
	                        dividendAmount: readResultBigInt(order, 'dividendAmount', 55),
	                        quoteId: ownQuoteId,
	                        quoteStatus: readResultNumber(ownQuote, 'status', 20),
	                        quoteSellerType: readResultNumber(ownQuote, 'sellerType', 3),
	                        quoteBuyerMarginRate: readResultNumber(ownQuote, 'buyerMarginRate', 21),
	                        quoteBuyerMaintenanceMarginRate: readResultNumber(ownQuote, 'buyerMaintenanceMarginRate', 22),
	                        quoteBuyerLiquidationMarginRate: readResultNumber(ownQuote, 'buyerLiquidationMarginRate', 23),
	                        quoteBuyerAdditionalMarginRate: readResultNumber(ownQuote, 'buyerAdditionalMarginRate', 24),
	                        quoteBuyerMarginCallDeadline: readResultNumber(ownQuote, 'buyerMarginCallDeadline', 25),
	                        quoteBuyerWithdrawableMarginRate: readResultNumber(ownQuote, 'buyerWithdrawableMarginRate', 26),
	                        changedFieldsCount: ownQuoteMeta.changedFieldsCount,
	                        changedFieldsMask: ownQuoteMeta.changedFieldsMask,
	                        cancelledAt: ownQuoteMeta.cancelledAt,
	                        buyerProcessedAt: ownQuoteMeta.buyerProcessedAt,
	                        archivedBySeller: ownQuoteMeta.archivedBySeller,
	                        archivedAt: ownQuoteMeta.archivedAt,
	                        quoteVersion: ownQuoteMeta.version,
	                        quoteCreatedAt: readResultNumber(ownQuote, 'createdAt', 18),
	                        quoteExpiresAt: readResultNumber(ownQuote, 'expiresAt', 19),
	                        sellerQuoteHistory: getEarlierSellerQuotes(quotes, sellerAddress, orderId, ownQuoteId),
	                        sellerQuotePending: true,
	                    };
                } catch {
                    return undefined; // Unverified is distinct from a confirmed absent quote.
                }
            };

            const seen = new Set<number>();
            const failed = new Set<number>();
            const publishQuotedOrders = async (orderIds: number[]) => {
                const unread = [...new Set(orderIds)].filter((id) => !seen.has(id));
                for (let start = 0; start < unread.length && isCurrent(); start += 4) {
                    const batch = unread.slice(start, start + 4);
                    const results = await Promise.all(batch.map(readQuotedOrder));
                    if (!isCurrent()) return;
                    const orders = results.filter((order) => order != null);
                    results.forEach((order, i) => {
                        const id = batch[i];
                        if (order === undefined) failed.add(id);
                        else { failed.delete(id); seen.add(id); }
                    });
                    if (orders.length > 0) onBatch(orders);
                }
            };

            let complete = false;
            try {
                complete = (await readSellerQuotedOrderIds(readOptionsCore, sellerAddress, publishQuotedOrders, isCurrent, orderListRunner)) === true;
            } catch (err) {
                console.warn('Seller quote index read incomplete:', err);
            }
            if (!isCurrent()) return;
            if (!complete || failed.size > 0) {
                const candidateIds = await candidateOrderIds;
                if (!isCurrent()) return;
                await publishQuotedOrders([...failed, ...(!complete ? candidateIds : [])]);
            }
            return complete && failed.size === 0;
        } catch (err) {
            console.error('Fetch seller quoted orders error:', err);
            throw err;
        }
    }, [account]);

    const getUserOrdersByScan = useCallback(async () => {
        const readOptionsCore = targetReadOptionsCore ?? optionsCore;
        if (!readOptionsCore || !account) return { buyerOrders: [], sellerOrders: [] };
        try {
            const nextId = await readOptionsCore.nextOrderId();
            const totalOrders = Number(nextId);
            const userAddress = account.toLowerCase();
            const buyerOrders = [];
            const sellerOrders = [];

            const orders = await readOrdersInBatches(readOptionsCore, totalOrders);
            for (const order of orders) {
                const orderId = readResultNumber(order, 'orderId', 0);
                if (!orderId) continue;
                const buyer = readResultAddress(order, 'buyer', 1).toLowerCase();
                const seller = readResultAddress(order, 'seller', 2).toLowerCase();
                if (buyer === userAddress) buyerOrders.push(order);
                if (seller === userAddress) sellerOrders.push(order);
            }

            return { buyerOrders, sellerOrders };
        } catch (err) {
            console.error('Scan user orders error:', err);
            return { buyerOrders: [], sellerOrders: [] };
        }
    }, [account, optionsCore]);

    // Accept a quote (buyer action)
    const acceptQuote = useCallback(async (
        quoteId: number,
        premiumAmount: bigint | number | string,
        notionalUSDT: bigint | number | string,
        buyerPremiumReserve: bigint | number | string = 0n,
        progress: QuoteProgress = () => {},
        orderId?: number,
    ) => {
        setLoading(true);
        setError(null);
        let walletRequestOutstanding = false;
        try {
            progress('正在准备交易：连接钱包');
            const { optionsCore: activeOptionsCore, usdt: activeUsdt } = await prepareQuoteStep(getRuntimeContracts(), '连接钱包');
            progress('正在准备交易：读取 USDT 精度');
            const decimals = await prepareQuoteStep(activeUsdt.decimals(), '读取 USDT 精度') as number;
            const premiumAmountWei = toTokenUnits(premiumAmount, decimals);
            const notionalUSDTWei = toTokenUnits(notionalUSDT, decimals);
            const buyerPremiumReserveWei = toTokenUnits(buyerPremiumReserve, decimals);
            // Calculate trading fee (0.1% of notional)
            const tradingFee = (notionalUSDTWei * 10n) / 10000n;
            const totalPayment = premiumAmountWei + tradingFee;
            // VaultManager 执行 safeTransferFrom，需要 approve 给 VaultManager
            const vaultAddr = getVaultManagerAddress();

            if (orderId) {
                progress('正在准备交易：授权初始喂价费 1.5 USDT（此时不扣费）');
                const order = await prepareQuoteStep(activeOptionsCore.getOrder(orderId), '读取订单喂价规则');
                await ensureInitialFeedFeeAllowance(activeUsdt, account as string, Number(order.feedRule || 0));
            }

            // New RFQs already lock premium and trading fee at publication.
            // Legacy RFQs may still collect the trading fee from the wallet here.
            if (buyerPremiumReserveWei < totalPayment && tradingFee > 0n) {
                const [balance, allowance] = await prepareQuoteStep(Promise.all([
                    activeUsdt.balanceOf(account), activeUsdt.allowance(account, vaultAddr),
                ]), '读取余额及授权额度');
                if (balance < tradingFee) throw new Error('接受报价所需 USDT 余额不足。');
                if (allowance < tradingFee) {
                    progress('等待钱包确认：USDT 授权（不是扣费）');
                    walletRequestOutstanding = true;
                    const approval = await activeUsdt.approve(vaultAddr, balance);
                    progress('链上处理中：等待 USDT 授权确认');
                    await approval.wait();
                    walletRequestOutstanding = false;
                }
            }

            // Accept the quote
            progress('正在准备交易：校验接受报价并估算 Gas');
            const gas = await prepareQuoteStep(activeOptionsCore.acceptQuote.estimateGas(quoteId), '交易预检') as bigint;
            progress('等待钱包确认：请在 MetaMask 核对并确认接受报价');
            walletRequestOutstanding = true;
            const tx = await activeOptionsCore.acceptQuote(quoteId, { gasLimit: gas * 120n / 100n });
            progress(`链上处理中：${tx.hash}`);
            const receipt = await tx.wait();
            return receipt;
        } catch (err: any) {
            const message = getReadableContractError(err);
            setError(message);
            const definiteFailure = err?.code === 'ACTION_REJECTED' || err?.code === 4001 || err?.receipt?.status === 0;
            throw Object.assign(new Error(message), { outcomeUnknown: walletRequestOutstanding && !definiteFailure });
        } finally {
            setLoading(false);
        }
    }, [account, getRuntimeContracts, getVaultManagerAddress]);

    const confirmTradeAfterInitialFeed = useCallback(async (orderId: number) => {
        setLoading(true);
        setError(null);
        try {
            const block=await targetReadProvider.getBlock('latest');
            if(!block||!targetReadOptionsCore)throw Error('确认期限读取失败，请刷新订单后重试。');
            assertInitialTradeDecision(await readOrderWithAssetCategory(targetReadOptionsCore,orderId,block.number),block.timestamp);
            const { optionsCore: activeOptionsCore } = await getRuntimeContracts();
            await activeOptionsCore.confirmTradeAfterInitialFeed.staticCall(orderId);
            const tx = await activeOptionsCore.confirmTradeAfterInitialFeed(orderId);
            return await tx.wait();
        } catch (err) {
            const message = getReadableContractError(err);
            setError(message);
            throw new Error(message);
        } finally {
            setLoading(false);
        }
    }, [getRuntimeContracts]);

    const rejectTradeAfterInitialFeed = useCallback(async (orderId: number) => {
        setLoading(true);
        setError(null);
        try {
            const block=await targetReadProvider.getBlock('latest');
            if(!block||!targetReadOptionsCore)throw Error('确认期限读取失败，请刷新订单后重试。');
            assertInitialTradeDecision(await readOrderWithAssetCategory(targetReadOptionsCore,orderId,block.number),block.timestamp);
            const { optionsCore: activeOptionsCore } = await getRuntimeContracts();
            await activeOptionsCore.rejectTradeAfterInitialFeed.staticCall(orderId);
            const tx = await activeOptionsCore.rejectTradeAfterInitialFeed(orderId);
            return await tx.wait();
        } catch (err) {
            const message = getReadableContractError(err);
            setError(message);
            throw new Error(message);
        } finally {
            setLoading(false);
        }
    }, [getRuntimeContracts]);

    const cancelOrderDueToFeedTimeout = useCallback(async (orderId: number) => {
        setLoading(true);
        setError(null);
        try {
            const { optionsCore: activeOptionsCore, optionsSettlement: activeOptionsSettlement } = await getRuntimeContracts();
            if (!activeOptionsSettlement) {
                throw new Error('超时退款合约尚未配置，请联系管理员处理。');
            }

            const before = await activeOptionsCore.getOrder(orderId);
            const beforeStatus = readResultNumber(before, 'status', 49);
            if (beforeStatus === 10) {
                return { alreadyCancelled: true };
            }
            if (beforeStatus !== 2 && beforeStatus !== 3) {
                throw new Error('订单状态已经变化，请刷新后查看最新结果。');
            }

            const tx = await requestWalletSignature(() => activeOptionsSettlement.cancelOrderDueToFeedTimeout(orderId));
            return await tx.wait();
        } catch (err) {
            if (err instanceof WalletSignatureCancelledError) {
                setError(err.message);
                throw err;
            }
            const rawMessage = errorText(err);
            let message = getReadableContractError(err);
            if (/InitialFeedDeadlineNotReached/i.test(rawMessage)) {
                message = '链上初始喂价超时窗口尚未结束，请稍后重试。';
            } else if (/OrderNotAwaitingInitialFeed/i.test(rawMessage)) {
                try {
                    const { optionsCore: activeOptionsCore } = await getRuntimeContracts();
                    const latest = await activeOptionsCore.getOrder(orderId);
                    if (readResultNumber(latest, 'status', 49) === 10) {
                        return { alreadyCancelled: true };
                    }
                } catch {
                    // Preserve the original contract error when the latest state cannot be read.
                }
                message = '订单状态已经变化，请刷新后查看最新结果。';
            }
            setError(message);
            throw new Error(message);
        } finally {
            setLoading(false);
        }
    }, [getRuntimeContracts]);

    const rejectQuote = useCallback(async (quoteId: number) => {
        setLoading(true);
        setError(null);
        try {
            const { optionsCore: activeOptionsCore } = await getRuntimeContracts();
            const tx = await activeOptionsCore.rejectQuote(quoteId);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Reject quote failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [getRuntimeContracts]);

    const cancelQuote = useCallback(async (quoteId: number) => {
        setLoading(true);
        setError(null);
        try {
            const { optionsCore: activeOptionsCore } = await getRuntimeContracts();
            const tx = await requestWalletSignature(() => activeOptionsCore.cancelQuote(quoteId));
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Cancel quote failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [getRuntimeContracts]);

    const archiveQuote = useCallback(async (quoteId: number) => {
        setLoading(true);
        setError(null);
        try {
            const { optionsCore: activeOptionsCore } = await getRuntimeContracts();
            const tx = await activeOptionsCore.archiveQuote(quoteId);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Archive quote failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [getRuntimeContracts]);

    /**
     * 卖方追加保证金
     * @param orderId 订单 ID
     * @param amountUSDT 追加金额（USDT，6位小数）
     */
    const addMargin = useCallback(async (orderId: number, amountUSDT: string) => {
        if (!optionsCore || !optionsSettlement || !usdt) {
            throw new Error('Contracts not initialized. Please connect your wallet first.');
        }

        setLoading(true);
        setError(null);
        try {
            const [decimals, order] = await Promise.all([usdt.decimals(), optionsCore.getOrder(orderId)]);
            if (Number(order.status) !== 4) throw new Error('订单已不在持仓状态，请刷新后查看，当前不追加保证金。');
            if (!account || String(order.seller).toLowerCase() !== account.toLowerCase()) throw new Error('请切换到该订单的卖方钱包追加保证金。');
            const amount = parseUnits(amountUSDT, decimals);
            if (amount <= 0n) throw new Error('请输入大于 0 的追加金额。');
            const target = getSellerMarginTarget(order);
            if (amount < target.required) throw new Error(`按最新链上价格，本次追加至少 ${formatUnits(target.required, decimals)} USDT；追加后风险保证金率须恢复至初始水平，且满足订单单次最低值。请重新计算补足金额。`);

            const vaultAddr = getVaultManagerAddress();

            await assertSufficientTokenBalance(usdt, account as string, amount, '追加卖方保证金', decimals);
            await ensureReusableTokenAllowance(usdt, account as string, vaultAddr, amount);

            // Call addMargin
            await optionsSettlement.addMargin.staticCall(orderId, amount);
            const tx = await optionsSettlement.addMargin(orderId, amount);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = getReadableContractError(err);
            setError(message);
            throw new Error(message);
        } finally {
            setLoading(false);
        }
    }, [optionsCore, usdt, account, getVaultManagerAddress, optionsSettlement]);

    /**
     * 卖方提取超额保证金
     * @param orderId 订单 ID
     * @param amountUSDT 提取金额（USDT，6位小数）
     */
    const withdrawExcessMargin = useCallback(async (orderId: number, amountUSDT: string) => {
        if (!optionsCore || !optionsSettlement || !usdt) {
            throw new Error('Contract not initialized. Please connect your wallet first.');
        }

        setLoading(true);
        setError(null);
        try {
            const decimals = await usdt.decimals();
            const amount = parseUnits(amountUSDT, decimals);

            // 前置检查：读取链上订单，计算可提取超额保证金
            const order = normalizeLegacyBuyerRfq(await optionsCore.getOrder(orderId));
            const currentMargin = BigInt(order.currentMargin.toString());
            const withdrawFloor = order.sellerWithdrawableMarginRate && Number(order.sellerWithdrawableMarginRate) > 0
                ? (BigInt(order.notionalUSDT.toString()) * BigInt(order.sellerWithdrawableMarginRate.toString())) / 10000n
                : BigInt(order.initialMargin.toString());

            if (currentMargin <= withdrawFloor) {
                throw new Error('当前保证金未超出可提取底线，无法提取。请先追加保证金后再提取超额部分。');
            }

            const excess = currentMargin - withdrawFloor;
            if (amount > excess) {
                throw new Error('提取金额超出可提取上限。可提取超额保证金 ' + formatUnits(excess, decimals) + ' USDT');
            }

            // Call withdrawExcessMargin
            const tx = await optionsSettlement.withdrawExcessMargin(orderId, amount);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Withdraw margin failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [optionsCore, optionsSettlement, usdt]);

    const addBuyerMargin = useCallback(async (orderId: number, amountUSDT: string) => {
        if (!optionsSettlement || !usdt) {
            throw new Error('Contracts not initialized. Please connect your wallet first.');
        }

        setLoading(true);
        setError(null);
        try {
            const decimals = await usdt.decimals();
            const amount = parseUnits(amountUSDT, decimals);
            const vaultAddr = getVaultManagerAddress();
            await assertSufficientTokenBalance(usdt, account as string, amount, '追加买方保证金', decimals);
            await ensureReusableTokenAllowance(usdt, account as string, vaultAddr, amount);

            const tx = await optionsSettlement.addBuyerMargin(orderId, amount);
            return await tx.wait();
        } catch (err) {
            const message = getReadableContractError(err);
            setError(message);
            throw new Error(message);
        } finally {
            setLoading(false);
        }
    }, [usdt, account, getVaultManagerAddress, optionsSettlement]);

    const withdrawBuyerExcessMargin = useCallback(async (orderId: number, amountUSDT: string) => {
        if (!optionsCore || !optionsSettlement || !usdt) {
            throw new Error('Contract not initialized. Please connect your wallet first.');
        }

        setLoading(true);
        setError(null);
        try {
            const decimals = await usdt.decimals();
            const amount = parseUnits(amountUSDT, decimals);
            const order = normalizeLegacyBuyerRfq(await optionsCore.getOrder(orderId));
            const currentMargin = BigInt(order.buyerCurrentMargin.toString());
            const withdrawFloor = order.buyerWithdrawableMarginRate && Number(order.buyerWithdrawableMarginRate) > 0
                ? (BigInt(order.notionalUSDT.toString()) * BigInt(order.buyerWithdrawableMarginRate.toString())) / 10000n
                : BigInt(order.buyerInitialMargin.toString());

            if (currentMargin <= withdrawFloor) {
                throw new Error('买方保证金未超出可提取底线，无法提取。');
            }

            const excess = currentMargin - withdrawFloor;
            if (amount > excess) {
                throw new Error('提取金额超出可提取上限。可提取买方超额保证金 ' + formatUnits(excess, decimals) + ' USDT');
            }

            const tx = await optionsSettlement.withdrawBuyerExcessMargin(orderId, amount);
            return await tx.wait();
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Withdraw buyer margin failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [optionsCore, optionsSettlement, usdt]);

    /**
     * 买方提前行权
     * @param orderId 订单 ID
     */
    const earlyExercise = useCallback(async (orderId: number) => {
        if (!optionsCore || !optionsSettlement) {
            throw new Error('Contract not initialized. Please connect your wallet first.');
        }

        setLoading(true);
        setError(null);
        try {
            return await submitBuyerExercise(optionsSettlement, orderId);
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Early exercise failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [optionsCore, optionsSettlement]);

    /**
     * 结算订单
     * @param orderId 订单 ID
     * @param finalPrice 最终价格（由喂价提供）
     */
    const settleOrder = useCallback(async (orderId: number) => {
        if (!optionsCore || !optionsSettlement) {
            throw new Error('Contract not initialized. Please connect your wallet first.');
        }

        setLoading(true);
        setError(null);
        try {
            const tx = await optionsSettlement.settle(orderId);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Settlement failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [optionsCore]);

    const exerciseAfterBuyerMarginTimeout = useCallback(async (orderId: number) => {
        if (!optionsSettlement) {
            throw new Error('Contract not initialized. Please connect your wallet first.');
        }

        setLoading(true);
        setError(null);
        try {
            const tx = await optionsSettlement.forceLiquidateMarginCall(orderId);
            return await tx.wait();
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Seller exercise request failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [optionsSettlement]);

    const confirmSettlement = useCallback(async (orderId: number) => {
        const { optionsSettlement: activeOptionsSettlement, settlementConfirmation } = await getRuntimeContracts();
        if (!activeOptionsSettlement || !settlementConfirmation) {
            throw new Error('SettlementConfirmation contract is not configured.');
        }

        setLoading(true);
        setError(null);
        try {
            const configuredAddress = await activeOptionsSettlement.settlementConfirmation();
            if (configuredAddress.toLowerCase() !== String(await settlementConfirmation.getAddress()).toLowerCase()) {
                throw new Error('OptionsSettlement has not been linked to the configured SettlementConfirmation contract.');
            }
            const tx = await settlementConfirmation.confirmSettlement(orderId);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Settlement confirmation failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [getRuntimeContracts]);

    const getSettlementConfirmation = useCallback(async (orderId: number) => {
        const { optionsSettlement: activeOptionsSettlement, settlementConfirmation } = await getRuntimeContracts();
        if (!activeOptionsSettlement || !settlementConfirmation) {
            return {
                buyerConfirmed: false,
                sellerConfirmed: false,
                buyerConfirmedAt: 0,
                sellerConfirmedAt: 0,
                bothConfirmed: false,
                configured: false,
            };
        }

        try {
            const configuredAddress = await activeOptionsSettlement.settlementConfirmation();
            if (configuredAddress.toLowerCase() !== String(await settlementConfirmation.getAddress()).toLowerCase()) {
                return {
                    buyerConfirmed: false,
                    sellerConfirmed: false,
                    buyerConfirmedAt: 0,
                    sellerConfirmedAt: 0,
                    bothConfirmed: false,
                    configured: false,
                };
            }
        } catch {
            return {
                buyerConfirmed: false,
                sellerConfirmed: false,
                buyerConfirmedAt: 0,
                sellerConfirmedAt: 0,
                bothConfirmed: false,
                configured: false,
            };
        }

        const result = await settlementConfirmation.getConfirmation(orderId);
        return {
            buyerConfirmed: Boolean(readResultField(result, 'buyerConfirmed', 0)),
            sellerConfirmed: Boolean(readResultField(result, 'sellerConfirmed', 1)),
            buyerConfirmedAt: Number(readResultField(result, 'buyerConfirmedAt', 2) || 0),
            sellerConfirmedAt: Number(readResultField(result, 'sellerConfirmedAt', 3) || 0),
            bothConfirmed: Boolean(readResultField(result, 'bothConfirmed', 4)),
            configured: true,
        };
    }, [getRuntimeContracts]);

    const settleSellerDefault = useCallback(async (orderId: number, fullDefault: boolean) => {
        if (!optionsCore || !optionsSettlement) {
            throw new Error('Contract not initialized. Please connect your wallet first.');
        }

        setLoading(true);
        setError(null);
        try {
            const tx = await optionsSettlement.settleSellerDefault(orderId, fullDefault);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Seller default settlement failed';
            setError(message);
            throw err;
        } finally {
            setLoading(false);
        }
    }, [optionsCore, optionsSettlement]);

    const getSeatSettlementTopUp = useCallback(async (orderId: number) => {
        const { optionsSettlement: activeOptionsSettlement } = await getRuntimeContracts();
        if (!activeOptionsSettlement) {
            return {
                requiredAmount: 0n,
                paidAmount: 0n,
                remainingAmount: 0n,
                deadline: 0,
                topUpStatus: 5,
                configured: false,
            };
        }

        const result = await activeOptionsSettlement.getSeatSettlementTopUp(orderId);
        return {
            requiredAmount: readResultBigInt(result, 'requiredAmount', 0),
            paidAmount: readResultBigInt(result, 'paidAmount', 1),
            remainingAmount: readResultBigInt(result, 'remainingAmount', 2),
            deadline: readResultNumber(result, 'deadline', 3),
            topUpStatus: readResultNumber(result, 'topUpStatus', 4),
            configured: true,
        };
    }, [getRuntimeContracts]);

    const topUpSeatSettlement = useCallback(async (orderId: number, amount: string) => {
        if (!optionsSettlement || !usdt || !account) {
            throw new Error('Contract not initialized. Please connect your wallet first.');
        }

        setLoading(true);
        setError(null);
        try {
            const settlementAddr = getContractAddresses(chainId || TARGET_CHAIN_ID).OptionsSettlement?.toLowerCase() || '';
            const decimals = await usdt.decimals();
            const amountWei = parseUnits(amount, decimals);
            await assertSufficientTokenBalance(usdt, account, amountWei, '补足席位结算资金', decimals);
            await ensureReusableTokenAllowance(usdt, account, settlementAddr, amountWei);
            const tx = await optionsSettlement.topUpSeatSettlement(orderId, amountWei);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = getReadableContractError(err);
            setError(message);
            throw new Error(message);
        } finally {
            setLoading(false);
        }
    }, [account, chainId, optionsSettlement, usdt]);

    /**
     * 发起仲裁
     * @param orderId 订单 ID
     * @description 仅在 PENDING_SETTLEMENT 状态可发起，收取 30 USDT 仲裁费
     */
    const initiateArbitration = useCallback(async (orderId: number) => {
        if (!optionsCore || !optionsSettlement || !usdt) {
            throw new Error('Contract not initialized. Please connect your wallet first.');
        }

        setLoading(true);
        setError(null);
        try {
            const decimals = await usdt.decimals();
            const arbitrationFee = parseUnits('30', decimals);
            // OptionsSettlement.initiateArbitration 璋冪敤 usdt.safeTransferFrom
            // approve 对象必须是 OptionsSettlement 地址
            const settlementAddr = getContractAddresses(chainId || 97).OptionsSettlement?.toLowerCase() || '';

            await assertSufficientTokenBalance(usdt, account as string, arbitrationFee, '发起仲裁', decimals);
            await ensureReusableTokenAllowance(usdt, account as string, settlementAddr, arbitrationFee);

            // Call initiateArbitration
            const tx = await optionsSettlement.initiateArbitration(orderId);
            const receipt = await tx.wait();
            return receipt;
        } catch (err) {
            const message = getReadableContractError(err);
            setError(message);
            throw new Error(message);
        } finally {
            setLoading(false);
        }
    }, [account, chainId, optionsCore, optionsSettlement, usdt]);

    return {
        loading,
        error,
        isConnected,
        createBuyerRFQ,
        createSellerOrder,
        checkPublicationFunding,
        cancelBuyerRFQ,
        cancelSellerOrder,
        submitQuote,
        acceptQuote,
        confirmTradeAfterInitialFeed,
        rejectTradeAfterInitialFeed,
        cancelOrderDueToFeedTimeout,
        rejectQuote,
        cancelQuote,
        archiveQuote,
        addMargin,
        withdrawExcessMargin,
        addBuyerMargin,
        withdrawBuyerExcessMargin,
        earlyExercise,
        exerciseAfterBuyerMarginTimeout,
        settleOrder,
        confirmSettlement,
        getSettlementConfirmation,
        getSeatSettlementTopUp,
        topUpSeatSettlement,
        settleSellerDefault,
        initiateArbitration,
        getOrder,
        getBuyerOrders,
        getSellerOrders,
        getSellerQuotedOrders,
        getUserOrdersByScan,
        getAllActiveRFQs,
        getAllActiveSellerOrders,
        acceptSellerOrder,
        getQuotesForOrder,
        getOptionsCoreAddress,
        getVaultManagerAddress
    };
}
