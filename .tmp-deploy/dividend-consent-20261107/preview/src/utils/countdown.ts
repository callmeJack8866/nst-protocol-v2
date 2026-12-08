export function formatCountdownFromSeconds(totalSeconds: number, expiredText = '已到期') {
  const remaining = Math.max(0, Math.floor(totalSeconds));
  if (remaining <= 0) return expiredText;

  const displayRemaining = Math.min(remaining, 3600);
  const minutes = Math.floor(displayRemaining / 60);
  const seconds = displayRemaining % 60;

  return `${String(minutes).padStart(2, '0')}分${String(seconds).padStart(2, '0')}秒`;
}

export function formatCountdownToTimestamp(targetTimestamp: number, nowTimestamp: number, expiredText = '已到期') {
  return formatCountdownFromSeconds(Number(targetTimestamp || 0) - nowTimestamp, expiredText);
}
