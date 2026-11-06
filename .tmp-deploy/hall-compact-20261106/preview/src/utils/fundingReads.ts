export class FundingRateLimitError extends Error {
  code = 'FUNDING_RATE_LIMIT';
  retryAt: number;
  constructor(retryAt: number) { super('资金流水请求较频繁，正在等待限流恢复；不影响链上风险核验。'); this.retryAt = retryAt; }
}
export function fundingRetryAt(value: string | null, now = Date.now()) {
  const seconds = Number(value), date = value ? Date.parse(value) : NaN;
  return Math.max(now + 15000, value && Number.isFinite(seconds) ? now + seconds * 1000 : Number.isFinite(date) ? date : now + 30000);
}
export function createFundingReadScheduler(options: { now?: () => number; sleep?: (ms: number) => Promise<void>; intervalMs?: number } = {}) {
  const now = options.now || Date.now, sleep = options.sleep || (ms => new Promise(resolve => setTimeout(resolve, ms)));
  let tail = Promise.resolve(), nextStart = 0, cooldown = 0;
  const cache = new Map<string, { at: number; value: unknown }>(), pending = new Map<string, Promise<unknown>>();
  function withAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
    if (signal.aborted) return Promise.reject(signal.reason || new DOMException('Aborted', 'AbortError'));
    return new Promise((resolve, reject) => {
      const abort = () => { cleanup(); reject(signal.reason || new DOMException('Aborted', 'AbortError')); };
      const cleanup = () => signal.removeEventListener('abort', abort);
      signal.addEventListener('abort', abort, { once: true });
      promise.then(value => { cleanup(); resolve(value); }, error => { cleanup(); reject(error); });
    });
  }
  return {
    request<T>(key: string, load: (signal: AbortSignal) => Promise<T>, signal: AbortSignal, maxAgeMs = 0): Promise<T> {
      if (signal.aborted) return Promise.reject(signal.reason || new DOMException('Aborted', 'AbortError'));
      const saved = cache.get(key);
      if (maxAgeMs > 0 && saved && now() - saved.at < maxAgeMs) return Promise.resolve(saved.value as T);
      const existing = pending.get(key);
      if (existing) return withAbort(existing as Promise<T>, signal);
      const work = tail.then(async () => {
        if (cooldown > now()) throw new FundingRateLimitError(cooldown);
        if (nextStart > now()) await sleep(nextStart - now());
        if (cooldown > now()) throw new FundingRateLimitError(cooldown);
        nextStart = now() + (options.intervalMs ?? 350);
        const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 10000);
        try {
          const value = await load(controller.signal);
          cache.set(key, { at: now(), value });
          if (cache.size > 128) cache.delete(cache.keys().next().value!);
          return value;
        } catch (error) {
          if (error instanceof FundingRateLimitError) cooldown = Math.max(cooldown, error.retryAt);
          throw error;
        } finally { clearTimeout(timer); }
      });
      pending.set(key, work); tail = work.then(() => {}, () => {});
      void work.finally(() => { if (pending.get(key) === work) pending.delete(key); }).catch(() => {});
      return withAbort(work, signal);
    },
    invalidate(key: string) { cache.delete(key); },
  };
}
