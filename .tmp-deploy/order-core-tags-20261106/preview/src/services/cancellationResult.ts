import { Interface, formatUnits, toBeHex, zeroPadValue, type Provider, type TransactionReceipt } from 'ethers';

const core = new Interface([
  'event QuoteCancelled(uint256 indexed orderId,uint256 indexed quoteId,address indexed seller,uint256 timestamp)',
  'event OrderCancelled(uint256 indexed orderId,uint256 timestamp)',
  'event QuoteSubmitted(uint256 indexed orderId,uint256 indexed quoteId,address indexed seller,uint256 premiumRate,uint256 timestamp)',
  'event OrderCreated(uint256 indexed orderId,address indexed creator,bool isBuyerOrder,uint256 timestamp)',
]);
const vault = new Interface([
  'event MarginWithdrawn(address indexed user,address indexed token,uint256 amount,uint256 timestamp)',
  'event FeeCollected(address indexed token,uint256 amount,string feeType,uint256 timestamp)',
]);
const token = new Interface(['event Transfer(address indexed from,address indexed to,uint256 value)']);
type Receipt = Pick<TransactionReceipt, 'status' | 'hash' | 'to' | 'logs'>;
export type CancellationContext = {
  orderId: number; quoteId?: number; kind: 'quote' | 'seller-order' | 'buyer-rfq';
  chainId: number; wallet: string; core: string; vault: string; token: string;
  expectedMargin: bigint; premiumReserve: bigint; createdAt: number;
};
export type CancellationRefund = { margin: bigint; premium: bigint; total: bigint };
export type CancellationServiceFee = { amount: bigint; txHash: string };
export type CancellationOutcome = {
  context: CancellationContext; terms: Record<string, any>; receipt: Receipt;
  refund?: CancellationRefund; decimals?: number; serviceFee?: CancellationServiceFee;
  loading: boolean; refundError?: string; feeError?: string;
};
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const isCancellationHash = (hash: string) => /^0x[0-9a-f]{64}$/i.test(hash);
export const cancellationAmount = (value: bigint, decimals: number) => formatUnits(value, decimals).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
function events(receipt: Receipt, address: string, iface: Interface) {
  return receipt.logs.filter(log => same(log.address, address)).flatMap(log => {
    try { const event = iface.parseLog(log); return event ? [event] : []; } catch { return []; }
  });
}
function validate(receipt: Receipt, c: CancellationContext) {
  if (receipt.status !== 1 || !isCancellationHash(receipt.hash) || !receipt.to || !same(receipt.to, c.core)) throw Error('取消交易尚未成功或合约不匹配');
}
export function parseCancellationResult(receipt: Receipt, c: CancellationContext): CancellationRefund {
  validate(receipt, c);
  if (c.expectedMargin < 0n || c.premiumReserve < 0n) throw Error('取消前保证金或锁定期权费记录缺失，待核验');
  const decisions = events(receipt, c.core, core).filter(e => ['QuoteCancelled', 'OrderCancelled'].includes(e.name));
  const event = decisions[0];
  if (decisions.length !== 1 || Number(event.args.orderId) !== c.orderId
    || (c.kind === 'quote' ? event.name !== 'QuoteCancelled' || Number(event.args.quoteId) !== c.quoteId || !same(event.args.seller, c.wallet) : event.name !== 'OrderCancelled')) throw Error('取消事件与订单或报价不匹配');
  const withdrawn = events(receipt, c.vault, vault).filter(e => e.name === 'MarginWithdrawn' && same(e.args.user, c.wallet) && same(e.args.token, c.token)).reduce((n, e) => n + BigInt(e.args.amount), 0n);
  const transferred = events(receipt, c.token, token).filter(e => same(e.args.from, c.vault) && same(e.args.to, c.wallet)).reduce((n, e) => n + BigInt(e.args.value), 0n);
  if (events(receipt, c.vault, vault).some(e => e.name === 'FeeCollected' && same(e.args.token, c.token) && BigInt(e.args.amount) > 0n)) throw Error('取消回执存在额外扣费，待核验');
  if (withdrawn !== transferred || transferred !== c.expectedMargin + c.premiumReserve) throw Error('保证金退款金额与转账记录不一致，待核验');
  return { margin: c.expectedMargin, premium: c.premiumReserve, total: transferred };
}
function isCreation(event: any, c: CancellationContext) {
  return Number(event.args.orderId) === c.orderId && (c.kind === 'quote'
    ? event.name === 'QuoteSubmitted' && Number(event.args.quoteId) === c.quoteId && same(event.args.seller, c.wallet)
    : event.name === 'OrderCreated' && same(event.args.creator, c.wallet) && Boolean(event.args.isBuyerOrder) === (c.kind === 'buyer-rfq'));
}
export function parsePaidCancellationServiceFee(receipt: Receipt, c: CancellationContext): CancellationServiceFee {
  validate(receipt, c);
  const creations = events(receipt, c.core, core).filter(e => ['OrderCreated', 'QuoteSubmitted'].includes(e.name));
  if (creations.length !== 1 || !isCreation(creations[0], c)) throw Error('服务费交易与原报价或挂单不匹配');
  const feeType = c.kind === 'quote' ? 'quote_service_fee' : 'creation_fee';
  const fees = events(receipt, c.vault, vault).filter(e => e.name === 'FeeCollected' && same(e.args.token, c.token) && e.args.feeType === feeType);
  const paid = events(receipt, c.token, token).filter(e => same(e.args.from, c.wallet) && same(e.args.to, c.vault)).reduce((n, e) => n + BigInt(e.args.value), 0n);
  if (fees.length !== 1 || BigInt(fees[0].args.amount) <= 0n || paid < BigInt(fees[0].args.amount)) throw Error('原服务费实际扣款记录待核验');
  return { amount: BigInt(fees[0].args.amount), txHash: receipt.hash };
}
// Prefer an existing validated index entry. Otherwise locate only the creation
// timestamp's bounded 33-block window, never scan the full log history.
export async function readPaidCancellationServiceFee(provider: Provider, c: CancellationContext, ledger?: { events: { name: string; source: string; args: Record<string, string>; transactionHash: string }[] }): Promise<CancellationServiceFee> {
  if (Number((await provider.getNetwork()).chainId) !== c.chainId) throw Error('网络已变化，请重新核验');
  const indexed = ledger?.events.find(e => e.source === 'core' && isCreation({ ...e, args: { ...e.args, isBuyerOrder: e.args.isBuyerOrder === 'true' } }, c));
  let hash = indexed?.transactionHash;
  if (!hash) {
    if (!Number.isSafeInteger(c.createdAt) || c.createdAt <= 0) throw Error('原报价或挂单创建时间待核验');
    const latest = await provider.getBlockNumber(); let low = 0, high = latest, reads = 0;
    while (low < high) {
      if (++reads > 32) throw Error('原服务费区块定位超出读取限额，请重试');
      const mid = Math.floor((low + high) / 2), block = await provider.getBlock(mid);
      if (!block) throw Error('原服务费区块读取失败，请重试');
      if (block.timestamp < c.createdAt) low = mid + 1; else high = mid;
    }
    const name = c.kind === 'quote' ? 'QuoteSubmitted' : 'OrderCreated';
    const topics = [core.getEvent(name)!.topicHash, zeroPadValue(toBeHex(c.orderId), 32)];
    if (c.kind === 'quote') topics.push(zeroPadValue(toBeHex(c.quoteId!), 32));
    const logs = await provider.getLogs({ address: c.core, fromBlock: low, toBlock: Math.min(latest, low + 32), topics });
    hash = logs.find(log => { try { const e = core.parseLog(log); return e && isCreation(e, c) && Number(e.args.timestamp) === c.createdAt; } catch { return false; } })?.transactionHash;
  }
  if (!hash || !isCancellationHash(hash)) throw Error('未读取到原服务费交易，请重试核验');
  const receipt = await provider.getTransactionReceipt(hash);
  if (!receipt) throw Error('原服务费交易回执读取失败，请重试');
  return parsePaidCancellationServiceFee(receipt, c);
}
