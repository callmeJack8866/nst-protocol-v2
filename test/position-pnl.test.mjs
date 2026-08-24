import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { calculatePositionPnl } from '../shared/positionPnl.mts';

describe('position PnL calculation', () => {
  it('keeps seller settlement PnL consistent after current margin is released', () => {
    const pnl = calculatePositionPnl({
      side: 'seller',
      notionalAmount: 100,
      strikePrice: 100,
      marketPrice: 100.18,
      direction: 0,
      premiumAmount: 4.8,
    });

    assert.ok(Math.abs(pnl.floating - (-0.18)) < 1e-9);
    assert.ok(Math.abs(pnl.net - 4.62) < 1e-9);
    assert.equal(pnl.positive, true);
  });

  it('subtracts attributable platform fees when they are supplied', () => {
    const pnl = calculatePositionPnl({
      side: 'seller',
      notionalAmount: 100,
      strikePrice: 100,
      marketPrice: 100.18,
      direction: 0,
      premiumAmount: 4.8,
      platformFees: 1,
    });

    assert.ok(Math.abs(pnl.net - 3.62) < 1e-9);
  });
});
