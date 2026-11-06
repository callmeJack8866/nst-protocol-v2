const DATE_INPUT_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

const padDatePart = (value: number) => String(value).padStart(2, '0');

export function formatLocalDateInput(date: Date) {
  return [
    date.getFullYear(),
    padDatePart(date.getMonth() + 1),
    padDatePart(date.getDate()),
  ].join('-');
}

export function addDaysToDateInput(value: string, days: number) {
  const match = DATE_INPUT_PATTERN.exec(value);
  if (!match) return value;
  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]) + Math.max(0, Math.round(days))
  );
  return formatLocalDateInput(date);
}

export function getRepublishDateRange(
  createdAt: string | number | bigint | undefined,
  expiryTimestamp: string | number | bigint | undefined,
  now = new Date()
) {
  const createdAtSeconds = Number(createdAt || 0);
  const expiryTimestampSeconds = Number(expiryTimestamp || 0);
  const durationDays = Math.max(
    1,
    Math.round((expiryTimestampSeconds - createdAtSeconds) / 86400) || 7
  );
  if (
    createdAtSeconds > 0 &&
    expiryTimestampSeconds > Math.floor(now.getTime() / 1000)
  ) {
    const originalStartDate = formatLocalDateInput(new Date(createdAtSeconds * 1000));
    const originalEndDate = formatLocalDateInput(new Date(expiryTimestampSeconds * 1000));
    if (originalStartDate < originalEndDate) {
      return {
        durationDays,
        startDate: originalStartDate,
        endDate: originalEndDate,
      };
    }
  }

  const startDate = formatLocalDateInput(now);
  return {
    durationDays,
    startDate,
    endDate: addDaysToDateInput(startDate, durationDays),
  };
}
