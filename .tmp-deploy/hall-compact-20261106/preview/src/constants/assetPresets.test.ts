import assert from 'node:assert/strict';

import {
  ASSET_PRESETS,
  CHINA_A_SHARE_MARKETS,
  findAssetPresetMatches,
  orderMatchesAssetPresetSearch,
  resolveOrderAssetCategory,
} from './assetPresets.ts';

const gold = ASSET_PRESETS.find((item) => item.assetCategory === '黄金');
const aShare = ASSET_PRESETS.find((item) => item.assetCategory === 'A股');

assert.ok(gold, '黄金 preset should exist');
assert.equal(gold?.market, 'COMEX / LBMA / 上海黄金交易所');
assert.equal(gold?.country, '美国 / 英国 / 中国');
assert.deepEqual(CHINA_A_SHARE_MARKETS, ['上交所', '深交所', '北交所']);
assert.equal(aShare?.market, '上交所');

assert.ok(findAssetPresetMatches('黄金').some((item) => item.assetCategory === '黄金'));
assert.ok(findAssetPresetMatches('COMEX').some((item) => item.assetCategory === '黄金'));
assert.ok(findAssetPresetMatches('美国').some((item) => item.assetCategory === '美股'));
assert.equal(findAssetPresetMatches('').length, ASSET_PRESETS.length);
assert.ok(findAssetPresetMatches('').some((item) => item.market.includes('CBOT / DCE')));

assert.equal(
  orderMatchesAssetPresetSearch(
    {
      underlyingName: 'Gold',
      underlyingCode: 'XAU',
      market: 'COMEX / LBMA / 上海黄金交易所',
      country: '美国 / 英国 / 中国',
    },
    '黄金'
  ),
  true
);

assert.equal(
  orderMatchesAssetPresetSearch(
    {
      underlyingName: 'BTC',
      underlyingCode: 'BTC',
      market: 'Binance',
      country: '全球',
    },
    '黄金'
  ),
  false
);

assert.equal(
  resolveOrderAssetCategory({
    underlyingName: 'TSLA',
    underlyingCode: 'TSLA',
    market: 'NASDAQ / NYSE',
    country: '\u7f8e\u56fd',
  }),
  '\u7f8e\u80a1'
);

console.log('assetPresets tests passed');
