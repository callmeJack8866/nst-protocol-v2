import { parseUnits } from 'ethers';

export function getPublicationNotionalError(value: string) {
  const amount = value.trim();
  if (!amount || !Number.isFinite(Number(amount)) || Number(amount) <= 0) {
    return '名义本金必须大于 0。';
  }
  try {
    if (parseUnits(amount, 18) <= 0n) return '名义本金必须大于 0。';
  } catch {
    return '请填写有效的名义本金，最多支持 18 位小数。';
  }
  return '';
}

// Match the timestamp used by both order-creation payloads (date-only UTC).
export function publicationExpiryTimestamp(endDate: string) {
  return Math.floor(new Date(endDate).getTime() / 1000);
}

export function getPublicationExpiryError(expiryTimestamp: number, nowMs = Date.now()) {
  if (!Number.isSafeInteger(expiryTimestamp) || expiryTimestamp <= 0) return '请选择有效的合约到期日期。';
  if (expiryTimestamp <= Math.floor(nowMs / 1000)) return '合约已到期，请选择晚于当前时间的到期日期。';
  return '';
}

export function validatePublicationDraft(input: { notionalUSDT: string; endDate: string }, nowMs = Date.now()) {
  return getPublicationNotionalError(input.notionalUSDT)
    || getPublicationExpiryError(publicationExpiryTimestamp(input.endDate), nowMs);
}

export function assertPublicationParams(params: { notionalUSDT: bigint; expiryTimestamp: number }, nowMs = Date.now()) {
  if (params.notionalUSDT <= 0n) throw new Error('名义本金必须大于 0。');
  const expiryError = getPublicationExpiryError(params.expiryTimestamp, nowMs);
  if (expiryError) throw new Error(expiryError);
}
