import { Contract, type Provider } from 'ethers';

export type InitialFeedFinancialRules = {
  deadlineSeconds: number; timeoutPenaltyRateBp: number; rejectionPenaltyRateBp: number;
};

export function calculateInitialPriceRejection(margin: bigint, rateBp: bigint) {
  if (margin < 0n || rateBp < 0n || rateBp > 10000n) throw Error('初始价格拒绝扣费参数异常');
  const fee = margin * rateBp / 10000n;
  return { margin, fee, refund: margin - fee };
}

export async function readInitialFeedFinancialRules(
  addresses: { OptionsCore: string; OptionsSettlement: string; Config: string }, provider: Provider,
): Promise<InitialFeedFinancialRules> {
  const block = await provider.getBlock('latest');
  if (!block) throw Error('链上区块读取失败，请重试');
  const overrides = { blockTag: block.number };
  const core = new Contract(addresses.OptionsCore, ['function quoteModule() view returns(address)'], provider);
  const settlement = new Contract(addresses.OptionsSettlement, ['function initialFeedTimeoutPenaltyRateBp() view returns(uint256)'], provider);
  const config = new Contract(addresses.Config, ['function initialFeedDeadline() view returns(uint256)'], provider);
  const [quoteAddress, deadline, timeoutRate] = await Promise.all([
    core.quoteModule(overrides), config.initialFeedDeadline(overrides), settlement.initialFeedTimeoutPenaltyRateBp(overrides),
  ]);
  if (BigInt(timeoutRate) !== 0n) throw Error('链上仍为旧超时扣罚规则，暂停操作');
  const quote = new Contract(quoteAddress, ['function initialPriceRejectionPenaltyRateBp() view returns(uint256)'], provider);
  const rejectionRate = BigInt(await quote.initialPriceRejectionPenaltyRateBp(overrides));
  calculateInitialPriceRejection(0n, rejectionRate);
  const deadlineSeconds = Number(deadline);
  if (!Number.isSafeInteger(deadlineSeconds) || deadlineSeconds <= 0) throw Error('链上初始喂价期限异常');
  return { deadlineSeconds, timeoutPenaltyRateBp: Number(timeoutRate), rejectionPenaltyRateBp: Number(rejectionRate) };
}
