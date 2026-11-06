export async function prepareQuoteStep<T>(work: Promise<T>, label: string, timeoutMs = 15000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label}超时，尚未发送本次交易，请重试。`)), timeoutMs);
    })]);
  } finally { if (timer) clearTimeout(timer); }
}

// Retain the lock across component remounts in this tab.
const active = new Set<string>();
export function lockQuoteOperation(key: string) {
  if (active.has(key)) return false;
  active.add(key);
  return true;
}
export function unlockQuoteOperation(key: string) { active.delete(key); }
export type QuoteProgress = (message: string) => void;
