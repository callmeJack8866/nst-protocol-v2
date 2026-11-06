import test from 'node:test';
import assert from 'node:assert/strict';
import { getMarginCountdown } from './marginCountdown.ts';
test('countdown ticks from a timestamp and clamps at zero', () => {
  const now = 1_800_000_000;
  assert.equal(getMarginCountdown('margin_call', now + 7122, now).text, '01:58:42');
  assert.equal(getMarginCountdown('margin_call', now + 7122, now + 1).text, '01:58:41');
  assert.deepEqual(getMarginCountdown('margin_call', now, now + 1), { text: '00:00:00', active: true, expired: true });
});
test('normal, missing deadline and pending-feed states stay distinct', () => {
  assert.equal(getMarginCountdown('normal', 1_800_000_000, 1_800_000_001).text, '未触发追保');
  assert.equal(getMarginCountdown('margin_call', 7200, 1_800_000_000).text, '截止时间同步中');
  assert.equal(getMarginCountdown('pending_feed_confirm', 1_800_000_010, 1_800_000_000).text, '00:00:10');
});
