import assert from 'node:assert/strict';
import test from 'node:test';

import { getPremiumRateLimitError, getQuoteSubmissionRoute } from './quoteRouting';

test('rejects a seller quote above the buyer maximum rate with a precise message', () => {
  assert.equal(getPremiumRateLimitError(500, 500), null);
  assert.equal(getPremiumRateLimitError(450, 500), null);
  assert.equal(
    getPremiumRateLimitError(598, 500),
    '卖方报价开仓费率 5.98% 超过买方最高接受费率 5.00%，请调低后再提交。',
  );
});

test('routes quotes at or below buyer cap to the buyer RFQ', () => {
  assert.equal(getQuoteSubmissionRoute(500, 500).kind, 'quote');
  assert.equal(getQuoteSubmissionRoute(450, 500).kind, 'quote');
});

test('routes quotes above buyer cap to seller hall listing with confirmation copy', () => {
  const route = getQuoteSubmissionRoute(650, 500);

  assert.equal(route.kind, 'seller-order');
  assert.match(route.confirmTitle, /高于买方最高接受价/);
  assert.match(route.confirmMessage, /无法进入买方报价列表/);
  assert.match(route.confirmMessage, /自动转入卖方订单大厅公开展示/);
  assert.match(route.confirmMessage, /你的报价 6\.50%/);
});
