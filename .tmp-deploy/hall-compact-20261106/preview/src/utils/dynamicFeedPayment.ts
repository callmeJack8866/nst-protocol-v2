import { Contract, Interface, formatUnits, keccak256 } from 'ethers';

export type FeedPaymentStage = 'reading' | 'ready' | 'preparing' | 'approval_wallet' | 'approval_pending' | 'wallet' | 'pending' | 'success' | 'error';
export interface DynamicFeedQuote {
  orderId: number; chainId: number; payer: string; role: string; token: string; spender: string;
  core: string; volume: boolean; tier: number; amount: bigint; decimals: number; codeHash: string; blockNumber: number;
  totalFeeders?: number; effectiveFeeds?: number;
}
export interface FeedPaymentProgress { stage: FeedPaymentStage; txHash?: string; error?: string; result?: FeedPaymentResult }
export interface FeedPaymentResult { orderId: number; chainId: number; payer: string; receiver: string; amount: string; gas: string; txHash: string; requestId: string; blockNumber: number }
export interface DynamicFeedChoice { tier: number; totalFeeders: number; effectiveFeeds: number; amount?: bigint; available: boolean; testOnly?: boolean; error?: string; configuredDifferently?: boolean; nominalLabel?: string }
export const dynamicTierDefinitions = (chainId: number) => [
  { tier: 0, totalFeeders: 5, effectiveFeeds: 3 }, { tier: 1, totalFeeders: 7, effectiveFeeds: 5 }, { tier: 2, totalFeeders: 10, effectiveFeeds: 7 },
  ...(chainId === 97 ? [{ tier: 3, totalFeeders: 1, effectiveFeeds: 1, testOnly: true }] : []),
];
export async function readDynamicFeedChoices(provider: any, chainId: number, spender: string): Promise<DynamicFeedChoice[]> {
  if (Number((await provider.getNetwork()).chainId) !== chainId) throw Error('钱包网络已变化，请重新读取档位。');
  const contract = new Contract(spender, ['function tierConfigs(uint8) view returns(uint8 totalFeeders,uint8 effectiveFeeds,uint256 platformFee,uint256 feederReward,uint256 totalFee)'], provider);
  const blockTag = Number(BigInt(await provider.send('eth_blockNumber', [])));
  return Promise.all(dynamicTierDefinitions(chainId).map(async definition => {
    try {
      const config = await contract.tierConfigs(definition.tier, { blockTag });
      const totalFeeders = Number(config.totalFeeders), effectiveFeeds = Number(config.effectiveFeeds);
      if (totalFeeders < 1 || effectiveFeeds < 1 || effectiveFeeds > totalFeeders || BigInt(config.totalFee) <= 0n || (definition.tier === 3 && (totalFeeders !== 1 || effectiveFeeds !== 1))) throw Error('该档位链上尚未配置或人数无效');
      return { ...definition, totalFeeders, effectiveFeeds, nominalLabel: `${definition.totalFeeders}/${definition.effectiveFeeds} 档`, configuredDifferently: totalFeeders !== definition.totalFeeders || effectiveFeeds !== definition.effectiveFeeds, available: true, amount: BigInt(config.totalFee) };
    } catch (error: any) { return { ...definition, available: false, error: error?.message || '档位读取失败' }; }
  }));
}
const proxySlot = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
// Audited deployed VolumeBasedFeed implementation: dynamic branch has no USDT collection.
// Unknown upgrades must be checked again, never presented as free by a failed fee read.
export const VERIFIED_VOLUME_DYNAMIC_RULE = '0x714fc2508cadb2e22e84ad290fe8260f3b9e32822856cba527841a2c7ae91cf2';
const tokenABI = ['function decimals() view returns(uint8)', 'function balanceOf(address) view returns(uint256)', 'function allowance(address,address) view returns(uint256)', 'function approve(address,uint256) returns(bool)', 'event Transfer(address indexed from,address indexed to,uint256 value)'];
const feedABI = ['function tierConfigs(uint8) view returns(uint8 totalFeeders,uint8 effectiveFeeds,uint256 platformFee,uint256 feederReward,uint256 totalFee)', 'function usdt() view returns(address)', 'function optionsCore() view returns(address)', 'function getFeedFee(uint8) view returns(uint256)', 'function requestFeedPublic(uint256,uint8,uint8) returns(uint256)', 'event FeedRequested(uint256 indexed requestId,uint256 indexed orderId,string underlyingName,string underlyingCode,string market,string country,uint8 feedType,uint8 liquidationRule,uint8 consecutiveDays,uint8 exerciseDelay,uint256 timestamp)'];
const volumeABI = ['function usdt() view returns(address)', 'function optionsCore() view returns(address)', 'function submitSuggestedPrice(uint256,uint256,string,uint8,bool) returns(uint256)', 'event SuggestedPriceSubmitted(uint256 indexed requestId,uint256 indexed orderId,address indexed seller,uint256 suggestedPrice,string priceEvidence,uint8 feedType,uint256 timestamp)'];
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const paymentAmount = (quote: DynamicFeedQuote) => formatUnits(quote.amount, quote.decimals);
export async function withFeedReadTimeout<T>(operation: Promise<T>, timeoutMs = 15000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([operation, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(Error('费用或交易结果读取超时，请重试；不要重复提交已广播的交易。')), timeoutMs); })]); }
  finally { if (timer !== undefined) clearTimeout(timer); }
}
async function implementationHash(provider: any, address: string, block: number) {
  const slot = await provider.getStorage(address, proxySlot, block);
  const implementation = BigInt(slot) === 0n ? address : '0x' + slot.slice(-40);
  return keccak256(await provider.getCode(implementation, block));
}
export async function readDynamicFeedQuote(provider: any, input: Omit<DynamicFeedQuote, 'amount' | 'decimals' | 'codeHash' | 'blockNumber'>): Promise<DynamicFeedQuote> {
  if (input.tier === 3 && (input.chainId !== 97 || input.volume)) throw Error('1人参与／1人共识仅用于 BSC Testnet 市价动态喂价。');
  if (Number((await provider.getNetwork()).chainId) !== input.chainId) throw Error('钱包网络已变化，请重新读取费用。');
  const blockNumber = Number(BigInt(await provider.send('eth_blockNumber', [])));
  const contract = new Contract(input.spender, input.volume ? volumeABI : feedABI, provider);
  const token = new Contract(input.token, tokenABI, provider);
  const [linkedToken, linkedCore, decimals, codeHash] = await Promise.all([
    contract.usdt({ blockTag: blockNumber }), contract.optionsCore({ blockTag: blockNumber }),
    token.decimals({ blockTag: blockNumber }), implementationHash(provider, input.spender, blockNumber),
  ]);
  if (!same(linkedToken, input.token) || !same(linkedCore, input.core)) throw Error('喂价合约与当前订单/USDT 配置不一致，请刷新后核对。');
  if (input.volume && codeHash !== VERIFIED_VOLUME_DYNAMIC_RULE) throw Error('跟量成交合约已变化，动态喂价费用规则待核验，请勿提交。');
  const amount = input.volume ? 0n : BigInt(await contract.getFeedFee(input.tier, { blockTag: blockNumber }));
  const config = input.volume ? undefined : await contract.tierConfigs(input.tier, { blockTag: blockNumber });
  const totalFeeders = config ? Number(config.totalFeeders) : undefined, effectiveFeeds = config ? Number(config.effectiveFeeds) : undefined;
  if (config && (!totalFeeders || !effectiveFeeds || effectiveFeeds > totalFeeders || BigInt(config.totalFee) !== amount)) throw Error('链上档位人数或费用不一致，请重新读取。');
  return { ...input, amount, decimals: Number(decimals), codeHash, blockNumber, totalFeeders, effectiveFeeds };
}
export function assertSameQuote(previous: DynamicFeedQuote, current: DynamicFeedQuote) {
  if (previous.amount !== current.amount || previous.decimals !== current.decimals || previous.codeHash !== current.codeHash
    || previous.chainId !== current.chainId || previous.orderId !== current.orderId || previous.volume !== current.volume || previous.tier !== current.tier
    || (previous.totalFeeders !== undefined && previous.totalFeeders !== current.totalFeeders) || (previous.effectiveFeeds !== undefined && previous.effectiveFeeds !== current.effectiveFeeds)
    || !same(previous.payer, current.payer) || !same(previous.spender, current.spender) || !same(previous.token, current.token)) {
    throw Error('动态喂价费用或钱包已变化，请重新读取并确认费用。');
  }
}
export function parseDynamicFeedPayment(receipt: any, quote: DynamicFeedQuote): FeedPaymentResult {
  if (Number(receipt.status) !== 1) throw Error('喂价交易执行失败，USDT 服务费未扣除（网络 Gas 仍可能产生）。');
  const tokenInterface = new Interface(tokenABI), feedInterface = new Interface(quote.volume ? volumeABI : feedABI);
  let amount = 0n, requestId = '';
  for (const log of receipt.logs) {
    try {
      if (same(log.address, quote.token)) {
        const event = tokenInterface.parseLog(log);
        if (event?.name === 'Transfer' && same(event.args.from, quote.payer) && same(event.args.to, quote.spender)) amount += BigInt(event.args.value);
      }
      if (same(log.address, quote.spender)) {
        const event = feedInterface.parseLog(log);
        if (event && Number(event.args.orderId) === quote.orderId && Number(event.args.feedType) === 1) requestId = event.args.requestId.toString();
      }
    } catch { /* unrelated receipt log */ }
  }
  if (!requestId) throw Error('交易已上链，但未核实本订单动态喂价事件；请查看交易记录，勿重复提交。');
  return { orderId: quote.orderId, chainId: quote.chainId, payer: quote.payer, receiver: quote.spender,
    amount: formatUnits(amount, quote.decimals), gas: formatUnits(BigInt(receipt.gasUsed) * BigInt(receipt.gasPrice ?? 0n), 18),
    txHash: receipt.hash, requestId, blockNumber: Number(receipt.blockNumber) };
}
export async function submitDynamicFeedPayment(provider: any, quote: DynamicFeedQuote, suggested: { price: bigint; evidence: string } | undefined,
  progress: (state: FeedPaymentProgress) => void, assertSession: () => void) {
  progress({ stage: 'preparing' }); assertSession();
  assertSameQuote(quote, await withFeedReadTimeout(readDynamicFeedQuote(provider, quote))); assertSession();
  const signer = await provider.getSigner();
  if (!same(await signer.getAddress(), quote.payer)) throw Error('钱包账户已变化，请重新发起。');
  const check = async () => {
    assertSession();
    const [chain, accounts] = await withFeedReadTimeout(Promise.all([provider.send('eth_chainId', []), provider.send('eth_accounts', [])]));
    if (Number(BigInt(chain)) !== quote.chainId || !same(accounts[0] || '', quote.payer)) throw Error('钱包账户或网络已变化，本次操作已停止。');
  };
  const wait = async (tx: any, stage: 'approval_pending' | 'pending') => {
    try { return await tx.wait(1, 90000); }
    catch (error: any) {
      if (error.code !== 'TRANSACTION_REPLACED') throw error;
      if (error.cancelled) {
        progress({ stage: 'error' });
        throw Error(`交易已被取消或替换，请重新核对费用。原交易 ${tx.hash}；替换交易 ${error.receipt?.hash || error.replacement?.hash || ''}`);
      }
      progress({ stage, txHash: error.receipt?.hash || error.replacement?.hash });
      return error.receipt;
    }
  };
  const token = new Contract(quote.token, tokenABI, signer);
  const [balance, allowance] = await withFeedReadTimeout(Promise.all([token.balanceOf(quote.payer), token.allowance(quote.payer, quote.spender)]));
  if (BigInt(balance) < quote.amount) throw Error(`USDT 余额不足，本次需要 ${paymentAmount(quote)} USDT。`);
  if (BigInt(allowance) < quote.amount) {
    await check(); progress({ stage: 'approval_wallet' });
    const approval = await token.approve(quote.spender, quote.amount);
    progress({ stage: 'approval_pending', txHash: approval.hash });
    const approved = await wait(approval, 'approval_pending');
    if (!approved || Number(approved.status) !== 1) throw Error('授权交易待确认或失败，请查询交易结果。');
  }
  // Recheck after approval too: approval is not a fee payment.
  await check(); assertSameQuote(quote, await withFeedReadTimeout(readDynamicFeedQuote(provider, quote))); await check();
  if (quote.volume && (!suggested || suggested.price <= 0n || !suggested.evidence.trim())) throw Error('请填写有效建议价格和成交依据。');
  progress({ stage: 'wallet' });
  const contract = new Contract(quote.spender, quote.volume ? volumeABI : feedABI, signer);
  const tx = quote.volume
    ? await contract.submitSuggestedPrice(quote.orderId, suggested!.price, suggested!.evidence, 1, false)
    : await contract.requestFeedPublic(quote.orderId, 1, quote.tier);
  progress({ stage: 'pending', txHash: tx.hash });
  const receipt = await wait(tx, 'pending');
  if (!receipt) throw Error('交易仍在处理中，请查询交易结果，勿重复提交。');
  return parseDynamicFeedPayment(receipt, quote);
}
