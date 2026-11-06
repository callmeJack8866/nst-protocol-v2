import assert from 'node:assert/strict';
import test from 'node:test';

import {
  addDaysToDateInput,
  formatLocalDateInput,
  getRepublishDateRange,
} from './dateInput';

test('formats date input from local calendar fields without shifting to UTC', () => {
  const localEarlyMorning = new Date(2026, 6, 22, 0, 30);
  assert.equal(formatLocalDateInput(localEarlyMorning), '2026-07-22');
});

test('keeps the original duration when republishing an order', () => {
  const range = getRepublishDateRange(
    100,
    100 + 6 * 86400,
    new Date(2026, 6, 22, 0, 30)
  );
  assert.deepEqual(range, {
    durationDays: 6,
    startDate: '2026-07-22',
    endDate: '2026-07-28',
  });
});

test('keeps the original dates when the source order has not expired', () => {
  const createdAt = Math.floor(new Date(2026, 6, 22, 2, 13).getTime() / 1000);
  const expiryTimestamp = Math.floor(new Date(2026, 6, 28, 7).getTime() / 1000);
  const range = getRepublishDateRange(
    createdAt,
    expiryTimestamp,
    new Date(2026, 6, 26, 15)
  );
  assert.deepEqual(range, {
    durationDays: 6,
    startDate: '2026-07-22',
    endDate: '2026-07-28',
  });
});

test('adds days as calendar days', () => {
  assert.equal(addDaysToDateInput('2026-07-22', 6), '2026-07-28');
});
