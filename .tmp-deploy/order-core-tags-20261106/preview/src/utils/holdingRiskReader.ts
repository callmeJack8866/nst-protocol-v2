import { Contract, FetchRequest, JsonRpcProvider } from 'ethers';
import { OptionsCoreABI, MarginRiskReaderABI } from '../contracts/abis';
import { getHoldingRiskReadKey, normalizeRiskSnapshot, withRiskReadTimeout, type HoldingRiskRead } from './holdingRiskSnapshot';

type Source = {
  chainId(): Promise<unknown>; height(): Promise<unknown>;
  order(id: number, block: number): Promise<any>;
  risk(id: number, buyer: boolean, block: number): Promise<any>;
  destroy?(): void;
};
export function createHoldingRiskReader(chainId: number, sources: Source[], timeoutMs = 12000) {
  let preferred = 0, active = 0;
  const queue: (() => void)[] = [], pending = new Map<string, Promise<{ freshOrder: any; read: HoldingRiskRead }>>();
  const pump = () => { while (active < 2 && queue.length) { active++; queue.shift()!(); } };
  async function perform(orderId: number, minimumBlock: number) {
    let lastError: unknown = Error('未配置链上风险读取节点');
    for (const index of [preferred, ...sources.map((_, i) => i).filter(i => i !== preferred)]) {
      const source = sources[index];
      if (!source) continue;
      try {
        const result = await withRiskReadTimeout((async () => {
          if (Number(await source.chainId()) !== chainId) throw Error('RPC_CHAIN_MISMATCH');
          const blockTag = Number(BigInt(await source.height() as string));
          if (!Number.isSafeInteger(blockTag) || blockTag < minimumBlock) throw Error('RPC_BEHIND_CONFIRMED_MARGIN');
          const [raw, buyer, seller] = await Promise.all([source.order(orderId, blockTag), source.risk(orderId, true, blockTag), source.risk(orderId, false, blockTag)]);
          const freshOrder = typeof raw?.toObject === 'function' ? raw.toObject() : raw;
          if (Number(freshOrder?.orderId) !== orderId) throw Error('ORDER_STATE_MISMATCH');
          return { freshOrder, read: { buyer: normalizeRiskSnapshot(buyer, true), seller: normalizeRiskSnapshot(seller, false), orderKey: getHoldingRiskReadKey(freshOrder), blockNumber: blockTag } as HoldingRiskRead };
        })(), timeoutMs);
        preferred = index;
        return result;
      } catch (error) { lastError = error; }
    }
    throw lastError;
  }
  return {
    read(orderId: number, minimumBlock = 0, priority = false) {
      const key = `${orderId}:${minimumBlock}`;
      const existing = pending.get(key); if (existing) return existing;
      const promise = new Promise<{ freshOrder: any; read: HoldingRiskRead }>((resolve, reject) => {
        const job = () => { void perform(orderId, minimumBlock).then(resolve, reject).finally(() => { active--; pump(); }); };
        if (priority) queue.unshift(job); else queue.push(job);
      });
      pending.set(key, promise);
      void promise.finally(() => { if (pending.get(key) === promise) pending.delete(key); }).catch(() => {});
      pump(); return promise;
    },
    destroy() { sources.forEach(source => source.destroy?.()); },
  };
}

export function createRpcHoldingRiskReader(chainId: number, urls: string[], coreAddress: string, riskAddress: string) {
  if (!coreAddress || !riskAddress) return createHoldingRiskReader(chainId, []);
  const sources = [...new Set(urls.filter(Boolean))].map(url => {
    const request = new FetchRequest(url); request.timeout = 10000;
    const provider = new JsonRpcProvider(request, chainId, { staticNetwork: true, batchMaxCount: 1 });
    const core = new Contract(coreAddress, OptionsCoreABI, provider), risk = new Contract(riskAddress, MarginRiskReaderABI, provider);
    return {
      chainId: () => provider.send('eth_chainId', []), height: () => provider.send('eth_blockNumber', []),
      order: (id: number, blockTag: number) => core.getOrder(id, { blockTag }),
      risk: (id: number, buyer: boolean, blockTag: number) => risk.getMarginRiskSnapshot(id, buyer, { blockTag }),
      destroy: () => provider.destroy(),
    };
  });
  return createHoldingRiskReader(chainId, sources);
}
