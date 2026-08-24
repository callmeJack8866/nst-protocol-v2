import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { formatBeijingDateTime } from '../frontend/src/utils/beijingTime.ts';

describe('Beijing time formatting', () => {
  it('formats a Unix timestamp in UTC+8 independently of the device time zone', () => {
    const timestamp = Date.UTC(2026, 7, 6, 3, 31, 55) / 1000;
    assert.equal(formatBeijingDateTime(timestamp), '2026/08/06 11:31:55');
  });

  it('keeps bigint timestamps and empty values stable', () => {
    const timestamp = BigInt(Date.UTC(2026, 7, 6, 2, 31, 55) / 1000);
    assert.equal(formatBeijingDateTime(timestamp), '2026/08/06 10:31:55');
    assert.equal(formatBeijingDateTime(0), '--');
  });
});
