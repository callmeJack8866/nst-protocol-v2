import { formatUnits } from 'ethers';

const FEED_ENGINE_API_URL = (import.meta.env.VITE_FEED_ENGINE_API_URL || 'http://127.0.0.1:3001').replace(/\/$/, '');
const RAW_FEED_ENGINE_API_KEY = import.meta.env.VITE_FEED_ENGINE_API_KEY;
const FEED_ENGINE_API_KEY = RAW_FEED_ENGINE_API_KEY === undefined ? 'dev-key-nst-2026' : RAW_FEED_ENGINE_API_KEY;

type FieldValue = string | number | bigint | boolean | null | undefined;

export interface RegisterNstArbitrationParams {
  order: Record<string, FieldValue>;
  txHash?: string;
  arbitrationType?: string;
  arbitrationReason?: string;
  supplementalEvidence?: string;
}

export type NstArbitrationCaseStatus = {
  externalOrderId: string;
  status: string;
  caseId?: string;
  externalCaseId?: string;
  arbitrationPrice?: string | number | null;
  updatedAt?: string;
  raw?: any;
};

const toNumber = (value: FieldValue) => {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'bigint') return Number(formatUnits(value, 18));
  if (typeof value === 'boolean') return value ? 1 : 0;
  const next = Number(value);
  return Number.isFinite(next) ? next : 0;
};

const toPlainValue = (value: FieldValue) => {
  if (typeof value === 'bigint') return value.toString();
  return value ?? null;
};

const compactOrderSnapshot = (order: Record<string, FieldValue>) =>
  Object.fromEntries(
    Object.entries(order).map(([key, value]) => [key, toPlainValue(value)]),
  );

export async function registerNstArbitrationCase({ order, txHash, arbitrationType, arbitrationReason, supplementalEvidence }: RegisterNstArbitrationParams) {
  const orderId = String(order.orderId ?? '');
  if (!orderId) throw new Error('Missing NST orderId for FeedEngine arbitration registration');
  const caseId = txHash || `NST-ORDER-${orderId}-ARBITRATION`;
  const disputeReason = arbitrationType || 'NST_ORDER_ARBITRATION';
  const description = arbitrationReason || 'NST order entered arbitration on-chain.';

  const payload = {
    externalOrderId: orderId,
    externalCaseId: caseId,
    feedType: 'SETTLEMENT',
    disputeReason,
    description,
    supplementalEvidence: supplementalEvidence || undefined,
    txHash: txHash || undefined,
    symbol: String(order.underlyingCode || order.underlyingName || 'UNKNOWN'),
    market: String(order.market || 'UNKNOWN'),
    country: String(order.country || 'GLOBAL').toUpperCase(),
    exchange: String(order.exchange || order.market || 'NST'),
    notionalAmount: toNumber(order.notionalUSDT),
    depositAmount: toNumber(order.currentMargin || order.marginAmount || order.initialMargin),
    referenceSource: 'NST OptionsSettlement.initiateArbitration',
    orderSnapshot: {
      ...compactOrderSnapshot(order),
      arbitrationType: disputeReason,
      arbitrationReason: description,
      supplementalEvidence: supplementalEvidence || null,
    },
  };

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (FEED_ENGINE_API_KEY) headers['x-api-key'] = FEED_ENGINE_API_KEY;

  const response = await fetch(`${FEED_ENGINE_API_URL}/api/nst/arbitration/cases`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  let data: any = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok || data?.success === false) {
    const message = data?.message || data?.error || `FeedEngine arbitration API failed with ${response.status}`;
    throw new Error(message);
  }

  return data;
}

export async function getNstArbitrationCaseStatus(orderId: string | number): Promise<NstArbitrationCaseStatus | null> {
  const id = String(orderId || '');
  if (!id) return null;

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (FEED_ENGINE_API_KEY) headers['x-api-key'] = FEED_ENGINE_API_KEY;

  const response = await fetch(`${FEED_ENGINE_API_URL}/api/nst/arbitration/cases/${encodeURIComponent(id)}`, {
    method: 'GET',
    headers,
  });

  if (response.status === 404) return null;

  let data: any = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok || data?.success === false) {
    const message = data?.message || data?.error || `FeedEngine arbitration status API failed with ${response.status}`;
    throw new Error(message);
  }

  const record = data?.case || data?.data || data;
  if (!record) return null;

  return {
    externalOrderId: String(record.externalOrderId || id),
    status: String(record.status || record.caseStatus || 'registered'),
    caseId: record.caseId ? String(record.caseId) : undefined,
    externalCaseId: record.externalCaseId ? String(record.externalCaseId) : undefined,
    arbitrationPrice: record.arbitrationPrice ?? record.finalPrice ?? null,
    updatedAt: record.updatedAt ? String(record.updatedAt) : undefined,
    raw: record,
  };
}
