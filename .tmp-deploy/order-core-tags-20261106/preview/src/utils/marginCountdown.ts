export function getMarginCountdown(status: string, deadline: number, now: number) {
  if (status === 'liquidation' && (!Number.isFinite(deadline) || deadline < 1_000_000_000)) {
    return { text: '链上未设置补款截止时间', active: false, expired: false };
  }
  if (!['margin_call', 'margin_call_timeout', 'pending_feed_confirm', 'liquidation'].includes(status)) {
    return { text: '未触发追保', active: false, expired: false };
  }
  // Deadline must be a timestamp, not the configured duration in seconds.
  if (!Number.isFinite(deadline) || deadline < 1_000_000_000) {
    return { text: '截止时间同步中', active: true, expired: false };
  }
  const seconds = Math.max(0, Math.floor(deadline - now));
  const text = [Math.floor(seconds / 3600), Math.floor(seconds % 3600 / 60), seconds % 60]
    .map(value => String(value).padStart(2, '0')).join(':');
  return { text, active: true, expired: seconds === 0 };
}
