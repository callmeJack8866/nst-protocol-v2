import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getOrderProgress } from '../frontend/src/utils/orderProgress.ts';
import { ORDER_STATUS } from '../frontend/src/constants/orderStatus.ts';

describe('order progress and wallet-specific next action', () => {
  it('keeps the buyer-acceptance deadline for historical orders without new chain deadlines', () => {
    const value = getOrderProgress({ status: 3, matchedAt: 1000, feedCreatedAt: 1200, initialFeedExpiresAt: 0, sellerConfirmationExpiresAt: 0, initialWindowsRead: true }, 'buyer', 600);
    assert.equal(value.deadline, 1600);
    assert.equal(value.phase, 2);
  });
  it('does not invent a fallback countdown when chain configuration is missing', () => {
    assert.equal(getOrderProgress({ status: 3, matchedAt: 1000 }, 'buyer', null).deadline, null);
  });
  it('does not treat an unverified read as the historical zero deadline', () => {
    const order = { status: 3, matchedAt: 1000, initialFeedExpiresAt: 0, sellerConfirmationExpiresAt: 0, initialWindowsRead: false };
    const progress = getOrderProgress(order, 'buyer', 600, 1500);
    assert.equal(progress.deadline, null);
    assert.equal(progress.phase, 2);
    assert.match(progress.detail, /期限正在核验/);
    assert.doesNotMatch(progress.detail, /历史订单/);
  });
  it('does not invent seller-confirmation deadlines for historical orders', () => {
    const order = { status: 2, matchedAt: 1000, strikePrice: 6.8,initialWindowsRead:true,initialFeedExpiresAt:0,sellerConfirmationExpiresAt:0 };
    const buyer = getOrderProgress(order, 'buyer', 600);
    const seller = getOrderProgress(order, 'seller', 600);
    assert.equal(buyer.deadline, null);
    assert.equal(seller.deadline, null);
    assert.match(buyer.action, /等待已选卖方/);
    assert.match(seller.action, /确认成交或拒绝/);
    assert.match(seller.detail, /历史订单/);
  });
  it('uses the actual initial request deadline instead of the old acceptance deadline', () => {
    for (const side of ['buyer', 'seller']) {
      const value = getOrderProgress({status: 3, matchedAt: 1000, initialFeedExpiresAt: 1800}, side, 600);
      assert.equal(value.deadline, 1800);
      assert.match(value.detail, /请求生效/);
    }
  });
  it('uses the independent confirmation deadline after the initial price returns', () => {
    for (const side of ['buyer', 'seller']) {
      const value = getOrderProgress({status: 2, matchedAt: 1000, strikePrice: 6.8, initialFeedExpiresAt: 1600, sellerConfirmationExpiresAt: 2190}, side, 600);
      assert.equal(value.deadline, 2190);
      assert.match(value.detail, /独立计时十分钟/);
      assert.doesNotMatch(value.detail, /没有独立确认/);
    }
  });
  it('does not offer confirmation to an unselected seller quote', () => {
    const value = getOrderProgress({ status: 2, strikePrice: 6.8, sellerQuotePending: true, quoteStatus: 4 }, 'seller', 600);
    assert.doesNotMatch(value.action, /在下方确认/);
    assert.equal(value.title, '我的报价已取消');
    assert.equal(value.deadline, null);
  });
  it('does not call a MATCHED order with no price ready for seller confirmation', () => {
    assert.equal(getOrderProgress({ status: 2, matchedAt: 1000, strikePrice: 0 }, 'seller', 600).title, '报价已接受，等待初始喂价');
  });
  it('never carries a countdown into cancelled or settled orders', () => {
    for (const status of [8, 9, 10]) {
      const value = getOrderProgress({ status, matchedAt: 1000, strikePrice: 6.8 }, 'buyer', 600);
      assert.equal(value.deadline, null);
      assert.equal(value.terminal, true);
    }
  });
  it('uses the buyer-acceptance step for a public seller listing', () => {
    const value = getOrderProgress({ status: 0, buyer: '0x0000000000000000000000000000000000000000' }, 'seller', 600);
    assert.match(value.title, /等待买方接受/);
    assert.equal(value.phase, 1);
  });
  it('does not show cancelled parent orders as still waiting on an alternative quote', () => {
    const value = getOrderProgress({ status: 10, sellerQuotePending: true, quoteStatus: 0 }, 'seller', 600);
    assert.equal(value.title, '订单已取消');
    assert.equal(value.terminal, true);
  });
  it('covers every actual chain status for both wallets', () => {
    for (const status of Object.values(ORDER_STATUS)) for (const side of ['buyer', 'seller']) {
      const value = getOrderProgress({ status, strikePrice: 6.8 }, side, 600);
      assert.ok(value.title && value.next && value.action && value.detail);
    }
  });
});
