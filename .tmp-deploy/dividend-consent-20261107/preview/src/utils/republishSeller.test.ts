import test from 'node:test';
import assert from 'node:assert/strict';
import { getRepublishSellerSelection } from './republishSeller.ts';

test('republishing designated RFQ requires a fresh counterparty selection', () => {
  const source = { sellerType: 2, designatedSeller: '0x27ACB338cdA60B3C164365239b2eBc01001340D8' };
  const next = getRepublishSellerSelection(source);
  assert.equal(next.sellerType, 'designated');
  assert.equal(next.designatedSeller, '');
  assert.ok(next.notice.includes(source.designatedSeller));
  assert.equal(source.designatedSeller, '0x27ACB338cdA60B3C164365239b2eBc01001340D8');
});
test('open and seat RFQs preserve scope without carrying stale private addresses', () => {
  assert.equal(getRepublishSellerSelection({ sellerType: 0 }).sellerType, 'openSeat');
  assert.equal(getRepublishSellerSelection({ sellerType: 1 }).sellerType, 'seat');
  assert.equal(getRepublishSellerSelection({ sellerType: 0, designatedSeller: 'old' }).designatedSeller, '');
});
