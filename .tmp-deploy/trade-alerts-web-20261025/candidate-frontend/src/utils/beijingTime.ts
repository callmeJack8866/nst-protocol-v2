export type UnixTimestampValue = string | number | bigint | null | undefined;

export const BEIJING_TIME_ZONE = 'Asia/Shanghai';

const beijingDateTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: BEIJING_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function toTimestamp(value: UnixTimestampValue) {
  const timestamp = typeof value === 'bigint' ? Number(value) : Number(value || 0);
  return Number.isFinite(timestamp) && timestamp > 0 ? timestamp : 0;
}

export function formatBeijingDateTime(value: UnixTimestampValue) {
  const timestamp = toTimestamp(value);
  if (!timestamp) return '--';

  const parts = Object.fromEntries(
    beijingDateTimeFormatter
      .formatToParts(new Date(timestamp * 1000))
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, part.value])
  );

  return `${parts.year}/${parts.month}/${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}
