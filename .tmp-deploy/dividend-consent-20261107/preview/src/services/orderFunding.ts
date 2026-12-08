import { getContractAddresses } from '../contracts/config';
import { createFundingReadScheduler, FundingRateLimitError, fundingRetryAt } from '../utils/fundingReads';

export type OrderFundingLedger = {
  chainId: number; orderId: number; complete: boolean; synchronizing: boolean;
  fromBlock?: number; toBlock?: number; blockHash?: string; updatedAt?: number; error?: string;
  snapshot?: Record<string, string>;
  addresses: { core: string; settlement: string; vault: string; token: string; feed: string; volume: string };
  records: { orderId: number; category: string; feeName: string; feeType: string; amount: string;
    payer: string; receiver: string; beneficiary?: string; relatedAction: string; txHash: string; logIndex: number; timestamp: number }[];
  events: { name: string; source: string; args: Record<string, string>; transactionHash: string; blockNumber: number; index: number }[];
};
const API_URL = (import.meta.env.VITE_FEED_ENGINE_API_URL || '').replace(/\/$/, '');
const API_KEY = import.meta.env.VITE_FEED_ENGINE_API_KEY || '';
const reads = createFundingReadScheduler();
export function invalidateOrderFunding(orderId: number, chainId: number) { reads.invalidate(`${chainId}:${orderId}`); }

export async function getOrderFunding(orderId: number, chainId: number, signal: AbortSignal, maxAgeMs = 0): Promise<OrderFundingLedger> {
  if (!API_URL) throw Error('资金流水服务未配置');
  return reads.request(`${chainId}:${orderId}`, async requestSignal => {
  const response = await fetch(`${API_URL}/api/nst/order/${orderId}/funding?chainId=${chainId}`, {
    headers: API_KEY ? { 'x-api-key': API_KEY } : undefined, signal: requestSignal,
  });
  if (response.status === 429) throw new FundingRateLimitError(fundingRetryAt(response.headers.get('Retry-After')));
  if (!response.ok) throw Error(`资金流水读取失败 (${response.status})`);
  const body = await response.json();
  const ledger = body.ledger as OrderFundingLedger;
  const addresses = getContractAddresses(chainId);
  if (!body.success || ledger?.orderId !== orderId || ledger.chainId !== chainId
    || !Array.isArray(ledger.records) || !Array.isArray(ledger.events)) throw Error('资金流水响应不匹配');
  if (ledger.addresses?.core?.toLowerCase() !== addresses.OptionsCore.toLowerCase()
    || ledger.addresses?.settlement?.toLowerCase() !== addresses.OptionsSettlement?.toLowerCase()
    || ledger.addresses?.vault?.toLowerCase() !== addresses.VaultManager?.toLowerCase()
    || ledger.addresses?.token?.toLowerCase() !== addresses.USDT?.toLowerCase()) throw Error('资金流水合约地址不匹配');
  return ledger;
  }, signal, maxAgeMs);
}
