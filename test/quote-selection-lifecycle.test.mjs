import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { ORDER_STATUS } from '../frontend/src/constants/orderStatus.ts';
import {
  countActiveQuotes,
  getBuyerAcceptedPhaseLabel,
  getBuyerQuoteLifecycle,
  hasAcceptedQuoteTerms,
  isActiveQuote,
} from '../shared/quoteSelectionLifecycle.mts';

describe('buyer quote selection lifecycle', () => {
  it('does not count cancelled, rejected, or expired quotes against capacity', () => {
    const now = 1_000;
    const quotes = [
      { status: 0, expiresAt: 2_000 },
      { status: 4, expiresAt: 2_000 },
      { status: 2, expiresAt: 2_000 },
      { status: 0, expiresAt: 999 },
    ];

    assert.equal(isActiveQuote(quotes[0], now), true);
    assert.equal(countActiveQuotes(quotes, now), 1);
  });

  it('keeps all active quotes actionable before selection', () => {
    const view = getBuyerQuoteLifecycle({ status: ORDER_STATUS.QUOTING }, { status: 0, expiresAt: 2_000 }, 1_000);
    assert.equal(view.quoteStatus, '待买方处理');
    assert.equal(view.canBuyerAct, true);
  });

  it('locks non-selected quotes while the selected quote waits for initial Feed', () => {
    const selected = getBuyerQuoteLifecycle({ status: ORDER_STATUS.WAITING_INITIAL_FEED }, { status: 1 });
    const other = getBuyerQuoteLifecycle({ status: ORDER_STATUS.WAITING_INITIAL_FEED }, { status: 0 });
    assert.equal(selected.quoteStatus, '已接受 / 待初始喂价');
    assert.equal(selected.feedStatus, '等待喂价');
    assert.equal(other.quoteStatus, '暂时锁定');
    assert.equal(other.locked, true);
    assert.equal(other.canBuyerAct, false);
  });

  it('restores an active alternative when the order returns to quoting', () => {
    const view = getBuyerQuoteLifecycle({ status: ORDER_STATUS.QUOTING }, { status: 0, expiresAt: 2_000 }, 1_000);
    assert.equal(view.quoteStatus, '待买方处理');
    assert.equal(view.canBuyerAct, true);
  });

  it('marks non-selected quotes after the selected quote becomes a live holding', () => {
    const selected = getBuyerQuoteLifecycle({ status: ORDER_STATUS.LIVE }, { status: 1 });
    const other = getBuyerQuoteLifecycle({ status: ORDER_STATUS.LIVE }, { status: 2 });
    assert.equal(selected.quoteStatus, '已接受 / 已成交');
    assert.equal(other.quoteStatus, '未选中');
    assert.equal(other.canBuyerAct, false);
  });

  it('uses the accepted quote phase for the parent buyer order card', () => {
    assert.equal(
      getBuyerAcceptedPhaseLabel({ status: ORDER_STATUS.WAITING_INITIAL_FEED }),
      '报价已接受，待初始喂价'
    );
    assert.equal(
      getBuyerAcceptedPhaseLabel({ status: ORDER_STATUS.MATCHED, lastFeedPrice: 99.5 }),
      '待卖方确认标的价格'
    );
  });

  it('exposes accepted quote terms from Feed waiting through the live trade', () => {
    assert.equal(hasAcceptedQuoteTerms({ status: ORDER_STATUS.QUOTING }), false);
    assert.equal(hasAcceptedQuoteTerms({ status: ORDER_STATUS.WAITING_INITIAL_FEED }), true);
    assert.equal(hasAcceptedQuoteTerms({ status: ORDER_STATUS.MATCHED }), true);
    assert.equal(hasAcceptedQuoteTerms({ status: ORDER_STATUS.LIVE }), true);
  });
});
