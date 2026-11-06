export type FeedEngineOrderProfile = {
  id?: string;
  externalOrderId: string;
  externalRequestId?: string | null;
  feedType: string;
  quoteCurrency: string;
  finalPrice?: string | number | null;
  status?: string;
  expiresAt?: string | null;
  createdAt?: string;
};

type FeedEngineOrdersResponse = {
  success?: boolean;
  orders?: FeedEngineOrderProfile[];
  pagination?: { hasMore?: boolean };
};

const API_URL = (import.meta.env.VITE_FEED_ENGINE_API_URL || '').replace(/\/$/, '');
const API_KEY = import.meta.env.VITE_FEED_ENGINE_API_KEY || '';
const CACHE_TTL_MS = 10_000;

let cachedAt = 0;
let cachedProfiles: FeedEngineOrderProfile[] = [];

function normalizeProfile(value: FeedEngineOrderProfile): FeedEngineOrderProfile | null {
  const externalOrderId = String(value?.externalOrderId || '').trim();
  if (!externalOrderId) return null;
  return {
    ...value,
    externalOrderId,
    feedType: String(value.feedType || '').trim().toUpperCase(),
    quoteCurrency: String(value.quoteCurrency || '').trim().toUpperCase(),
  };
}

export async function getFeedEngineOrderProfiles(force = false): Promise<FeedEngineOrderProfile[]> {
  if (!API_URL) return [];
  if (!force && Date.now() - cachedAt < CACHE_TTL_MS) return cachedProfiles;

  const profiles: FeedEngineOrderProfile[] = [];
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8_000);

  try {
    for (let offset = 0; offset < 1_000; offset += 200) {
      const response = await fetch(`${API_URL}/api/nst/orders?limit=200&offset=${offset}`, {
        headers: API_KEY ? { 'x-api-key': API_KEY } : undefined,
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`FeedEngine orders request failed (${response.status})`);
      const body = await response.json() as FeedEngineOrdersResponse;
      const page = (body.orders || []).flatMap((item) => {
        const normalized = normalizeProfile(item);
        return normalized ? [normalized] : [];
      });
      profiles.push(...page);
      if (!body.pagination?.hasMore || page.length === 0) break;
    }
    cachedProfiles = profiles;
    cachedAt = Date.now();
    return profiles;
  } finally {
    window.clearTimeout(timeout);
  }
}

export function selectInitialFeedProfilesByOrder(profiles: FeedEngineOrderProfile[]) {
  const byOrder = new Map<number, FeedEngineOrderProfile>();
  profiles.forEach((profile) => {
    if (profile.feedType && profile.feedType !== 'INITIAL') return;
    const orderId = Number(profile.externalOrderId || 0);
    if (!orderId) return;
    const current = byOrder.get(orderId);
    const currentTime = current?.createdAt ? Date.parse(current.createdAt) : 0;
    const nextTime = profile.createdAt ? Date.parse(profile.createdAt) : 0;
    if (!current || nextTime >= currentTime) byOrder.set(orderId, profile);
  });
  return Object.fromEntries(byOrder);
}

const SUCCESSFUL_FEED_STATUSES = new Set(['SETTLED', 'CONSENSUS', 'CONSENSUS_REACHED', 'COMPLETED']);
const FAILED_FEED_STATUSES = new Set(['EXPIRED', 'FAILED', 'CANCELLED']);

export function isInitialFeedProfileExpired(profile?: FeedEngineOrderProfile | null, nowMs = Date.now()) {
  if (!profile) return false;

  const status = String(profile.status || '').trim().toUpperCase();
  if (SUCCESSFUL_FEED_STATUSES.has(status) || Number(profile.finalPrice || 0) > 0) return false;
  if (FAILED_FEED_STATUSES.has(status)) return true;

  const expiresAt = profile.expiresAt ? Date.parse(profile.expiresAt) : Number.NaN;
  return Number.isFinite(expiresAt) && expiresAt <= nowMs;
}
