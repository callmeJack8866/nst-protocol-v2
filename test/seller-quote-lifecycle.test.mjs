import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { ORDER_STATUS } from '../frontend/src/constants/orderStatus.ts';
import { canRequoteSellerQuote, getSellerQuoteLifecycle } from '../shared/sellerQuoteLifecycle.mts';

describe('seller quote transaction and feed lifecycle', () => {
  it('has not started feeding before the buyer chooses the quote', () => {
    assert.deepEqual(
      getSellerQuoteLifecycle({ quoteStatus: 0, status: ORDER_STATUS.QUOTING }),
      { tradeStatus: '待买方处理', feedStatus: '未开始', initialPriceReady: false, sellerDecisionReady: false, tradeCompleted: false }
    );
  });

  it('waits for Feed after the buyer chooses the quote', () => {
    assert.deepEqual(
      getSellerQuoteLifecycle({
        quoteStatus: 1,
        status: ORDER_STATUS.WAITING_INITIAL_FEED,
        strikePrice: 65000,
      }),
      { tradeStatus: '买方已选择成交', feedStatus: '等待喂价', initialPriceReady: false, sellerDecisionReady: false, tradeCompleted: false }
    );
  });

  it('enables the seller decision only after Feed writes a valid initial price', () => {
    assert.deepEqual(
      getSellerQuoteLifecycle({
        quoteStatus: 1,
        status: ORDER_STATUS.MATCHED,
        lastFeedPrice: 65123,
        initialWindowsRead:true, initialFeedExpiresAt:0, sellerConfirmationExpiresAt:0,
      }),
      { tradeStatus: '买方已选择成交', feedStatus: '喂价已完成', initialPriceReady: true, sellerDecisionReady: true, tradeCompleted: false }
    );
  });

  it('marks an unselected seller quote as temporarily locked during another quote feed flow', () => {
    assert.equal(
      getSellerQuoteLifecycle({ quoteStatus: 0, status: ORDER_STATUS.WAITING_INITIAL_FEED }).tradeStatus,
      '暂时锁定'
    );
  });

  it('does not treat a matched order without a written price as feed-complete', () => {
    assert.equal(
      getSellerQuoteLifecycle({ quoteStatus: 1, status: ORDER_STATUS.MATCHED }).initialPriceReady,
      false
    );
  });

  it('keeps a rejected quote out of the feed flow', () => {
    assert.deepEqual(
      getSellerQuoteLifecycle({ quoteStatus: 2, status: ORDER_STATUS.QUOTING }),
      { tradeStatus: '买方已拒绝成交', feedStatus: '未开始', initialPriceReady: false, sellerDecisionReady: false, tradeCompleted: false }
    );
  });

  it('keeps the completed initial price visible but disables seller decisions after LIVE', () => {
    assert.deepEqual(
      getSellerQuoteLifecycle({
        quoteStatus: 1,
        status: ORDER_STATUS.LIVE,
        lastFeedPrice: 65123,
      }),
      { tradeStatus: '合约已生效', feedStatus: '喂价已完成', initialPriceReady: true, sellerDecisionReady: false, tradeCompleted: true }
    );
  });

  it('allows a cancelled, rejected, or expired seller quote to be replaced while the buyer inquiry is open', () => {
    assert.equal(canRequoteSellerQuote({ quoteStatus: 4, status: ORDER_STATUS.QUOTING }), true);
    assert.equal(canRequoteSellerQuote({ quoteStatus: 2, status: ORDER_STATUS.RFQ_CREATED }), true);
    assert.equal(canRequoteSellerQuote({ quoteStatus: 3, status: ORDER_STATUS.QUOTING }), true);
    assert.equal(
      canRequoteSellerQuote(
        { quoteStatus: 0, status: ORDER_STATUS.QUOTING },
        { quoteExpired: true },
      ),
      true,
    );
  });

  it('does not allow re-quoting an active quote or a closed buyer inquiry', () => {
    assert.equal(canRequoteSellerQuote({ quoteStatus: 0, status: ORDER_STATUS.QUOTING }), false);
    assert.equal(canRequoteSellerQuote({ quoteStatus: 1, status: ORDER_STATUS.WAITING_INITIAL_FEED }), false);
    assert.equal(canRequoteSellerQuote({ quoteStatus: 4, status: ORDER_STATUS.LIVE }), false);
    assert.equal(
      canRequoteSellerQuote(
        { quoteStatus: 4, status: ORDER_STATUS.QUOTING },
        { orderExpired: true },
      ),
      false,
    );
  });
});
