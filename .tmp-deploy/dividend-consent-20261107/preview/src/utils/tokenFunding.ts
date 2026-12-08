import { formatUnits } from 'ethers';

function collectErrorText(error: any) {
  return [
    error?.reason,
    error?.shortMessage,
    error?.message,
    error?.info?.error?.message,
    error?.error?.message,
  ].filter(Boolean).join(' ');
}

export function formatTokenBalance(value: bigint, decimals: number | bigint) {
  const formatted = formatUnits(value, Number(decimals));
  const numeric = Number(formatted);
  if (!Number.isFinite(numeric)) return formatted;
  return numeric.toLocaleString(undefined, {
    minimumFractionDigits: numeric === 0 ? 2 : 0,
    maximumFractionDigits: 4,
  });
}

export async function assertSufficientTokenBalance(
  token: any,
  owner: string,
  requiredAmount: bigint,
  actionLabel: string,
  knownDecimals?: number | bigint,
) {
  if (!owner) throw new Error('钱包地址不可用，请重新连接钱包。');
  const [balance, decimals] = await Promise.all([
    token.balanceOf(owner),
    knownDecimals === undefined ? token.decimals() : Promise.resolve(knownDecimals),
  ]);
  if (balance < requiredAmount) {
    const shortfall = requiredAmount - balance;
    throw new Error(
      `${actionLabel}失败：USDT 余额不足。需要 ${formatTokenBalance(requiredAmount, decimals)} USDT，`
      + `当前余额 ${formatTokenBalance(balance, decimals)} USDT，还差 ${formatTokenBalance(shortfall, decimals)} USDT。请充值后重试。`
    );
  }
  return { balance, decimals: Number(decimals) };
}

export async function ensureReusableTokenAllowance(
  token: any,
  owner: string,
  spender: string,
  requiredAmount: bigint,
) {
  if (requiredAmount <= 0n) return { approvalSent: false, approvalAmount: 0n };
  if (!owner || !spender) throw new Error('钱包地址或授权合约地址不可用，请刷新后重试。');

  const currentAllowance = BigInt((await token.allowance(owner, spender)).toString());
  if (currentAllowance >= requiredAmount) {
    return { approvalSent: false, approvalAmount: currentAllowance };
  }

  // Keep allowance and balance aligned after transferFrom so later actions for
  // the same spender normally require only the business transaction.
  const currentBalance = BigInt((await token.balanceOf(owner)).toString());
  if (currentBalance < requiredAmount) {
    throw new Error('USDT 余额不足，无法完成本次资金操作。');
  }

  const approveTx = await token.approve(spender, currentBalance);
  await approveTx.wait();

  const confirmedAllowance = BigInt((await token.allowance(owner, spender)).toString());
  if (confirmedAllowance < requiredAmount) {
    throw new Error('USDT 授权额度不足，请重新确认钱包授权后重试。');
  }
  return { approvalSent: true, approvalAmount: confirmedAllowance };
}

export function getMoneyActionErrorMessage(error: any, fallback: string) {
  const text = collectErrorText(error);
  if (/USDT 余额不足|BNB 余额不足|授权不足|钱包地址不可用/.test(text)) {
    return error instanceof Error ? error.message : text;
  }
  if (/user rejected|ACTION_REJECTED|4001/i.test(text)) {
    return '你已取消钱包确认，交易没有提交。';
  }
  if (/insufficient funds for (?:gas|intrinsic transaction cost)|gas required exceeds allowance/i.test(text)) {
    return 'BNB 余额不足，无法支付链上 Gas 费。请充值少量 tBNB 后重试。';
  }
  if (/ERC20InsufficientBalance|transfer amount exceeds balance|insufficient token balance/i.test(text)) {
    return 'USDT 余额不足，无法完成本次资金操作。请充值后重试。';
  }
  if (/ERC20InsufficientAllowance|insufficient allowance/i.test(text)) {
    return 'USDT 授权额度不足，请重新确认钱包授权后重试。';
  }
  if (/TRANSFER_FROM_FAILED|transferFrom failed/i.test(text)) {
    return 'USDT 扣款失败，请确认钱包余额和授权额度后重试。';
  }
  if (/Internal JSON-RPC error|UNKNOWN_ERROR|could not coalesce error/i.test(text)) {
    return '链上请求失败。请确认 USDT 与 tBNB 余额、钱包网络和授权状态后重试。';
  }
  return error?.reason || error?.shortMessage || error?.message || fallback;
}
