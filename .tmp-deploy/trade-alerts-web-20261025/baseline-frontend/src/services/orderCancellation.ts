import { Interface, zeroPadValue, toBeHex, type Provider, type TransactionReceipt } from 'ethers';

const settlementInterface = new Interface([
  'event OrderCancelled(uint256 indexed orderId, string reason, uint256 timestamp)',
  'function cancelOrderDueToFeedTimeout(uint256 orderId)',
  'function cancelOrderDueFinalFeedTimeout(uint256 orderId)',
]);
const vaultInterface = new Interface(['event FeeCollected(address indexed token, uint256 amount, string feeType, uint256 timestamp)']);
const tokenInterface = new Interface(['event Transfer(address indexed from, address indexed to, uint256 value)']);
const windowInterface = new Interface(['event InitialWindowTimeout(uint256 indexed orderId, bool confirmationTimeout, uint256 buyerRefund, uint256 sellerRefund, uint256 timestamp)']);
const coreInterface = new Interface(['function cancelInitialWindowTimeout(uint256 orderId)']);

export type CancellationFunds = { txHash: string; reason: string; buyerRefund: bigint; sellerRefund: bigint; sellerPenalty: bigint };
type Parties = { orderId: number; buyer: string; seller: string; settlement: string; vault: string; token: string; core?: string; quoteModule?: string };
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function parseCancellationFunds(receipt: Pick<TransactionReceipt, 'status' | 'hash' | 'to' | 'logs'>, transactionData: string, parties: Parties): CancellationFunds {
  const viaCore = !!parties.core && !!receipt.to && same(receipt.to, parties.core);
  const call = (viaCore ? coreInterface : settlementInterface).parseTransaction({ data: transactionData });
  if (receipt.status !== 1 || !receipt.to || (!viaCore && !same(receipt.to, parties.settlement)) || !call || Number(call.args[0]) !== parties.orderId) {
    throw new Error('取消交易与订单不匹配');
  }
  let reason = '';
  let buyerRefund = 0n, sellerRefund = 0n, sellerPenalty = 0n;
  let windowRefunds: [bigint, bigint] | undefined;
  for (const log of receipt.logs) {
    if (same(log.address, parties.settlement)) {
      const event = settlementInterface.parseLog(log);
      if (event?.name === 'OrderCancelled' && Number(event.args.orderId) === parties.orderId) reason = String(event.args.reason);
    } else if (parties.quoteModule && same(log.address, parties.quoteModule)) {
      const event = windowInterface.parseLog(log);
      if (event?.name === 'InitialWindowTimeout' && Number(event.args.orderId) === parties.orderId) {
        reason = event.args.confirmationTimeout ? 'sct' : 'ift';
        windowRefunds = [event.args.buyerRefund, event.args.sellerRefund];
      }
    } else if (same(log.address, parties.token)) {
      const event = tokenInterface.parseLog(log);
      if (event?.name === 'Transfer' && same(event.args.from, parties.vault)) {
        if (same(event.args.to, parties.buyer)) buyerRefund += event.args.value;
        if (same(event.args.to, parties.seller)) sellerRefund += event.args.value;
      }
    } else if (same(log.address, parties.vault)) {
      const event = vaultInterface.parseLog(log);
      if (event?.name === 'FeeCollected' && same(event.args.token, parties.token) && event.args.feeType === 'penalty') sellerPenalty += event.args.amount;
    }
  }
  if (!reason) throw new Error('交易缺少订单取消事件');
  if (windowRefunds && (windowRefunds[0] !== buyerRefund || windowRefunds[1] !== sellerRefund || sellerPenalty !== 0n)) throw new Error('超时退款事件与实际转账不一致，请核验交易');
  return { txHash: receipt.hash, reason, buyerRefund, sellerRefund, sellerPenalty };
}

// On-demand only. Locate settledAt by block timestamps, then query at most 33
// blocks instead of scanning chain history on every orders refresh.
export async function readCancellationFunds(provider: Provider, settledAt: number, parties: Parties): Promise<CancellationFunds> {
  if (!Number.isSafeInteger(settledAt) || settledAt <= 0) throw new Error('取消时间待链上同步');
  const latest = await provider.getBlockNumber();
  let low = 0, high = latest;
  let reads = 0;
  while (low < high) {
    if (++reads > 32) throw new Error('取消区块定位超出读取限额，请重试');
    const mid = Math.floor((low + high) / 2);
    const block = await provider.getBlock(mid);
    if (!block) throw new Error('取消区块读取失败，请重试');
    if (block.timestamp < settledAt) low = mid + 1; else high = mid;
  }
  const logs = await provider.getLogs({ address: parties.settlement, fromBlock: low, toBlock: Math.min(latest, low + 32),
    topics: [settlementInterface.getEvent('OrderCancelled')!.topicHash, zeroPadValue(toBeHex(parties.orderId), 32)] });
  const windowLogs = parties.quoteModule ? await provider.getLogs({ address: parties.quoteModule, fromBlock: low, toBlock: Math.min(latest, low + 32),
    topics: [windowInterface.getEvent('InitialWindowTimeout')!.topicHash, zeroPadValue(toBeHex(parties.orderId), 32)] }) : [];
  const event = windowLogs.find(log => Number(windowInterface.parseLog(log)?.args.timestamp) === settledAt)
    || logs.find(log => Number(settlementInterface.parseLog(log)?.args.timestamp) === settledAt);
  if (!event) throw new Error('未读取到结算合约取消记录；其他取消路径需资金索引核验');
  const [receipt, tx] = await Promise.all([provider.getTransactionReceipt(event.transactionHash), provider.getTransaction(event.transactionHash)]);
  if (!receipt || !tx) throw new Error('取消交易回执读取失败，请重试');
  return parseCancellationFunds(receipt, tx.data, parties);
}
