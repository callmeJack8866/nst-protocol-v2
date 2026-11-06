type SellerOrderMethod = {
  (...args: unknown[]): Promise<{ hash?: string; wait: () => Promise<unknown> }>;
  staticCall: (...args: unknown[]) => Promise<unknown>;
  estimateGas?: (...args: unknown[]) => Promise<bigint>;
};

export const SELLER_ORDER_MAX_GAS_LIMIT = 15_000_000n;

export function getSellerOrderGasLimit(estimate: bigint, minimum: bigint) {
  if (estimate <= 0n || minimum <= 0n || minimum > SELLER_ORDER_MAX_GAS_LIMIT) throw new Error('建单 Gas 估算或最低额度异常');
  // Round up a 25% buffer. Historical order growth must not hit a fixed 5m cap.
  const buffered = (estimate * 125n + 99n) / 100n;
  const selected = buffered > minimum ? buffered : minimum;
  if (selected > SELLER_ORDER_MAX_GAS_LIMIT) {
    throw new Error(`建单所需 Gas 上限 ${selected} 超过 ${SELLER_ORDER_MAX_GAS_LIMIT}，未发送交易，请保留订单参数排查`);
  }
  return selected;
}

export async function submitSellerOrderTransaction(
  createSellerOrder: SellerOrderMethod,
  args: readonly unknown[],
  minimumGasLimit: bigint,
  onProgress?: (message: string) => void,
) {
  let stage = 'estimate';
  let gasLimit = minimumGasLimit;
  let txHash: string | undefined;
  try {
    onProgress?.('正在估算建单 Gas（不扣费）');
    if (typeof createSellerOrder.estimateGas !== 'function') throw new Error('钱包交易接口缺少 Gas 估算方法，请重新连接后重试');
    const estimate = await createSellerOrder.estimateGas(...args, { gasLimit: SELLER_ORDER_MAX_GAS_LIMIT });
    gasLimit = getSellerOrderGasLimit(BigInt(estimate), minimumGasLimit);
    stage = 'preflight';
    onProgress?.(`正在校验建单参数和 Gas 上限：估算 ${estimate}，上限 ${gasLimit}；网络 Gas 按实际消耗收取`);
    // Preflight must use the same budget as the transaction. An unlimited call
    // can succeed while the bounded real send runs out of gas.
    await createSellerOrder.staticCall(...args, { gasLimit });
    stage = 'wallet';
    onProgress?.('等待钱包确认发布报价');
    const tx = await createSellerOrder(...args, { gasLimit });
    txHash = tx.hash;
    stage = 'receipt';
    onProgress?.('链上处理中，请勿重复提交');
    const receipt = await tx.wait() as { status?: number; gasUsed?: bigint; hash?: string } | null;
    if (!receipt || Number(receipt.status) !== 1) throw Object.assign(new Error('交易回执未确认成功'), { receipt });
    onProgress?.('报价发布成功');
    return receipt;
  } catch (cause) {
    const error = cause as { shortMessage?: string; message?: string; data?: string; info?: { error?: { data?: string } }; receipt?: { hash?: string; gasUsed?: bigint; status?: number } };
    const hash = error.receipt?.hash || txHash;
    const detail = error.shortMessage || error.message || '未返回具体原因';
    const exhausted = error.receipt?.gasUsed !== undefined && BigInt(error.receipt.gasUsed) >= gasLimit;
    const message = stage === 'estimate' ? '发布前 Gas 估算失败，尚未发送建单交易：' + detail
      : stage === 'preflight' ? '发布前合约校验失败，尚未发送建单交易：' + detail
      : stage === 'wallet' ? '钱包确认或发送失败：' + detail
      : exhausted ? '卖方建单交易回滚，本次 Gas 已耗尽。请保留交易记录，勿按相同参数重复提交。'
      : error.receipt?.status === 0 ? '卖方建单交易已回滚，请查看交易记录核对原因：' + detail
      : '尚未确认建单结果，请先查看交易记录，勿重复发布：' + detail;
    throw Object.assign(new Error(message), { cause, txHash: hash, stage, receipt: error.receipt, data: error.data || error.info?.error?.data });
  }
}
