import { Interface } from 'ethers';

type ReceiptLogLike = {
  topics?: readonly string[];
  data?: string;
};

type ReceiptLike = {
  hash?: string | null;
  transactionHash?: string | null;
  logs?: readonly ReceiptLogLike[];
};

export type OrderCreationTransaction = {
  orderId: number;
  txHash: string;
};

export type OrderTradeTransaction = OrderCreationTransaction;

const CREATION_STORAGE_PREFIX = 'nst:order-creation-tx';
const TRADE_STORAGE_PREFIX = 'nst:order-trade-tx';
const orderCreatedInterface = new Interface([
  'event OrderCreated(uint256 indexed orderId, address indexed creator, bool isBuyerOrder, uint256 timestamp)',
]);
const orderMatchedInterface = new Interface([
  'event OrderMatched(uint256 indexed orderId, address indexed buyer, address indexed seller, uint256 timestamp)',
]);

export function parseOrderCreationTransaction(receipt: ReceiptLike | null | undefined): OrderCreationTransaction | null {
  const txHash = String(receipt?.hash || receipt?.transactionHash || '');
  if (!txHash || !receipt?.logs?.length) return null;

  for (const log of receipt.logs) {
    if (!log.topics?.length || !log.data) continue;
    try {
      const parsed = orderCreatedInterface.parseLog({ topics: [...log.topics], data: log.data });
      if (parsed?.name !== 'OrderCreated') continue;
      const orderId = Number(parsed.args.orderId ?? parsed.args[0]);
      if (Number.isSafeInteger(orderId) && orderId > 0) return { orderId, txHash };
    } catch {
      // Ignore unrelated logs in the same transaction receipt.
    }
  }

  return null;
}

export function getOrderTransactionStorageKey(chainId: number, orderId: number) {
  return `${CREATION_STORAGE_PREFIX}:${chainId}:${orderId}`;
}

export function saveOrderCreationTransaction(chainId: number, transaction: OrderCreationTransaction) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(
    getOrderTransactionStorageKey(chainId, transaction.orderId),
    transaction.txHash
  );
}

export function readOrderCreationTransaction(chainId: number, orderId: number) {
  if (typeof window === 'undefined' || !orderId) return '';
  return window.localStorage.getItem(getOrderTransactionStorageKey(chainId, orderId)) || '';
}

export function parseOrderTradeTransaction(receipt: ReceiptLike | null | undefined): OrderTradeTransaction | null {
  const txHash = String(receipt?.hash || receipt?.transactionHash || '');
  if (!txHash || !receipt?.logs?.length) return null;

  for (const log of receipt.logs) {
    if (!log.topics?.length || !log.data) continue;
    try {
      const parsed = orderMatchedInterface.parseLog({ topics: [...log.topics], data: log.data });
      if (parsed?.name !== 'OrderMatched') continue;
      const orderId = Number(parsed.args.orderId ?? parsed.args[0]);
      if (Number.isSafeInteger(orderId) && orderId > 0) return { orderId, txHash };
    } catch {
      // Ignore unrelated logs in the same transaction receipt.
    }
  }

  return null;
}

export function getOrderTradeTransactionStorageKey(chainId: number, orderId: number) {
  return `${TRADE_STORAGE_PREFIX}:${chainId}:${orderId}`;
}

export function saveOrderTradeTransaction(chainId: number, transaction: OrderTradeTransaction) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(
    getOrderTradeTransactionStorageKey(chainId, transaction.orderId),
    transaction.txHash
  );
}

export function readOrderTradeTransaction(chainId: number, orderId: number) {
  if (typeof window === 'undefined' || !orderId) return '';
  return window.localStorage.getItem(getOrderTradeTransactionStorageKey(chainId, orderId)) || '';
}

export function isTradeSuccessfulStatus(status: unknown) {
  const normalized = Number(status);
  // LIVE through LIQUIDATED are post-confirmation states. CANCELLED is 10 and
  // must remain excluded because seller rejection never creates a trade.
  return normalized >= 4 && normalized <= 9;
}
