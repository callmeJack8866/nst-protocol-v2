import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  calculateMarginRiskMetrics,
  normalizeBasisPoints,
} from '../frontend/src/utils/marginRisk.ts';

describe('holding margin risk calculation', () => {
  it('keeps reader basis points as raw integers instead of 18-decimal token amounts', () => {
    assert.equal(normalizeBasisPoints(500n), 500);
    assert.equal(normalizeBasisPoints(100n), 100);
  });

  it('calculates all thresholds from the same fixed 1,000/100/5%/1% case', () => {
    const metrics = calculateMarginRiskMetrics({
      notionalAmount: 1_000,
      initialMarginAmount: 100,
      currentMarginAmount: 100,
      currentMarginRateBp: 1_000n,
      marginCallRateBp: 500n,
      liquidationRateBp: 100n,
    });

    assert.equal(metrics.currentMarginRateBp, 1_000);
    assert.equal(metrics.initialMarginRateBp, 1_000);
    assert.equal(metrics.marginCallRateBp, 500);
    assert.equal(metrics.liquidationRateBp, 100);
    assert.equal(metrics.marginCallAmount, 50);
    assert.equal(metrics.liquidationAmount, 10);
    assert.equal(metrics.distanceToLiquidationAmount, 90);
  });
});
