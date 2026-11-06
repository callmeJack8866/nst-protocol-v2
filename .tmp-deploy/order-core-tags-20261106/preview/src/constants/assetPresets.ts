export type AssetPreset = {
  assetCategory: string;
  market: string;
  country: string;
  underlyingName?: string;
  underlyingCode?: string;
};

export const CHINA_A_SHARE_MARKETS = ['上交所', '深交所', '北交所'] as const;

export type SearchableOrderAsset = {
  assetCategory?: string;
  underlyingName?: string;
  underlyingCode?: string;
  market?: string;
  country?: string;
};

export const ASSET_PRESETS: AssetPreset[] = [
  { assetCategory: '美股', market: 'NASDAQ / NYSE', country: '美国', underlyingName: 'TSLA', underlyingCode: 'TSLA' },
  { assetCategory: '港股', market: 'HKEX 香港交易所', country: '中国香港', underlyingName: 'Tencent', underlyingCode: '0700' },
  { assetCategory: 'A股', market: CHINA_A_SHARE_MARKETS[0], country: '中国大陆', underlyingName: '贵州茅台', underlyingCode: '600519' },
  { assetCategory: '日股', market: 'Tokyo Stock Exchange', country: '日本', underlyingName: 'Toyota', underlyingCode: '7203' },
  { assetCategory: '韩股', market: 'Korea Exchange', country: '韩国', underlyingName: 'Samsung Electronics', underlyingCode: '005930' },
  { assetCategory: '新加坡股票', market: 'SGX 新加坡交易所', country: '新加坡', underlyingName: 'DBS', underlyingCode: 'D05' },
  { assetCategory: '英国股票', market: 'London Stock Exchange', country: '英国', underlyingName: 'AstraZeneca', underlyingCode: 'AZN' },
  { assetCategory: '德国股票', market: 'Frankfurt Stock Exchange / Xetra', country: '德国', underlyingName: 'SAP', underlyingCode: 'SAP' },
  { assetCategory: '法国股票', market: 'Euronext Paris', country: '法国', underlyingName: 'LVMH', underlyingCode: 'MC' },
  { assetCategory: '欧洲股票', market: 'Euronext / Deutsche Borse / LSE', country: '欧洲', underlyingName: 'ASML', underlyingCode: 'ASML' },
  { assetCategory: '印度股票', market: 'NSE / BSE', country: '印度', underlyingName: 'Reliance', underlyingCode: 'RELIANCE' },
  { assetCategory: '澳洲股票', market: 'ASX 澳交所', country: '澳大利亚', underlyingName: 'BHP', underlyingCode: 'BHP' },
  { assetCategory: '加拿大股票', market: 'TSX 多伦多交易所', country: '加拿大', underlyingName: 'Shopify', underlyingCode: 'SHOP' },
  { assetCategory: '巴西股票', market: 'B3 Exchange', country: '巴西', underlyingName: 'Petrobras', underlyingCode: 'PETR4' },
  { assetCategory: '台湾股票', market: 'TWSE 台湾证券交易所', country: '中国台湾', underlyingName: 'TSMC', underlyingCode: '2330' },
  { assetCategory: '美股ETF', market: 'NASDAQ / NYSE Arca', country: '美国', underlyingName: 'SPY', underlyingCode: 'SPY' },
  { assetCategory: '港股ETF', market: 'HKEX', country: '中国香港', underlyingName: '盈富基金', underlyingCode: '2800' },
  { assetCategory: '全球ETF', market: 'NYSE Arca / NASDAQ / LSE / HKEX', country: '全球', underlyingName: 'VT', underlyingCode: 'VT' },
  { assetCategory: '股指', market: '标普500 / 纳斯达克100 / 道琼斯 / 恒生 / 日经225 / DAX', country: '全球', underlyingName: 'S&P 500', underlyingCode: 'SPX' },
  { assetCategory: '股指期货', market: 'CME / HKEX / SGX / Eurex / OSE', country: '全球', underlyingName: 'E-mini S&P 500', underlyingCode: 'ES' },
  { assetCategory: '外汇', market: '银行间市场 / FXCM / Bloomberg / OANDA', country: '全球', underlyingName: 'EUR/USD', underlyingCode: 'EURUSD' },
  { assetCategory: '离岸人民币', market: 'USD/CNH 市场', country: '中国香港 / 新加坡 / 全球', underlyingName: 'USD/CNH', underlyingCode: 'USDCNH' },
  { assetCategory: '加密货币', market: 'Binance / Coinbase / OKX / Bybit / Kraken', country: '全球', underlyingName: 'Bitcoin', underlyingCode: 'BTC' },
  { assetCategory: '贵金属', market: 'COMEX / LBMA / SHFE', country: '美国 / 英国 / 中国', underlyingName: 'Gold', underlyingCode: 'XAU' },
  { assetCategory: '黄金', market: 'COMEX / LBMA / 上海黄金交易所', country: '美国 / 英国 / 中国', underlyingName: 'Gold', underlyingCode: 'XAU' },
  { assetCategory: '白银', market: 'COMEX / LBMA / SHFE', country: '美国 / 英国 / 中国', underlyingName: 'Silver', underlyingCode: 'XAG' },
  { assetCategory: '原油', market: 'NYMEX / ICE', country: '美国 / 英国', underlyingName: 'WTI Crude Oil', underlyingCode: 'CL' },
  { assetCategory: '天然气', market: 'NYMEX / ICE', country: '美国 / 欧洲', underlyingName: 'Natural Gas', underlyingCode: 'NG' },
  { assetCategory: '工业金属', market: 'LME / COMEX / SHFE', country: '英国 / 美国 / 中国', underlyingName: 'Copper', underlyingCode: 'HG' },
  { assetCategory: '铜', market: 'LME / COMEX / SHFE', country: '英国 / 美国 / 中国', underlyingName: 'Copper', underlyingCode: 'HG' },
  { assetCategory: '铝', market: 'LME / SHFE', country: '英国 / 中国', underlyingName: 'Aluminum', underlyingCode: 'ALI' },
  { assetCategory: '镍', market: 'LME / SHFE', country: '英国 / 中国', underlyingName: 'Nickel', underlyingCode: 'NI' },
  { assetCategory: '农产品', market: 'CBOT / ICE / CME / DCE / CZCE', country: '美国 / 中国 / 全球', underlyingName: 'Soybeans', underlyingCode: 'ZS' },
  { assetCategory: '大豆', market: 'CBOT / DCE', country: '美国 / 中国', underlyingName: 'Soybeans', underlyingCode: 'ZS' },
  { assetCategory: '玉米', market: 'CBOT / DCE', country: '美国 / 中国', underlyingName: 'Corn', underlyingCode: 'ZC' },
  { assetCategory: '小麦', market: 'CBOT / Euronext', country: '美国 / 欧洲', underlyingName: 'Wheat', underlyingCode: 'ZW' },
  { assetCategory: '咖啡', market: 'ICE Futures', country: '美国 / 英国', underlyingName: 'Coffee', underlyingCode: 'KC' },
  { assetCategory: '可可', market: 'ICE Futures', country: '美国 / 英国', underlyingName: 'Cocoa', underlyingCode: 'CC' },
  { assetCategory: '棉花', market: 'ICE Futures / 郑商所', country: '美国 / 中国', underlyingName: 'Cotton', underlyingCode: 'CT' },
  { assetCategory: '棕榈油', market: 'Bursa Malaysia / DCE', country: '马来西亚 / 中国', underlyingName: 'Palm Oil', underlyingCode: 'FCPO' },
  { assetCategory: '国债', market: 'CME / 各国债券市场', country: '全球', underlyingName: 'US 10Y Treasury Note', underlyingCode: 'ZN' },
  { assetCategory: '美国国债收益率', market: 'CME / Treasury / Bloomberg', country: '美国', underlyingName: 'US 10Y Yield', underlyingCode: 'US10Y' },
  { assetCategory: '利率', market: 'SOFR / Fed Funds / HIBOR / EURIBOR / SONIA', country: '全球', underlyingName: 'SOFR', underlyingCode: 'SOFR' },
  { assetCategory: '波动率指数', market: 'CBOE VIX / Deribit Vol Index', country: '美国 / 加密市场', underlyingName: 'VIX', underlyingCode: 'VIX' },
  { assetCategory: '碳排放', market: 'ICE / EEX / 全国碳市场', country: '欧洲 / 中国', underlyingName: 'EU Carbon Allowance', underlyingCode: 'EUA' },
  { assetCategory: '电力价格', market: 'EEX / Nord Pool / PJM', country: '欧洲 / 美国', underlyingName: 'German Power Base', underlyingCode: 'DE-Power' },
  { assetCategory: '航运指数', market: 'Baltic Exchange / 上海航运交易所', country: '英国 / 中国', underlyingName: 'Baltic Dry Index', underlyingCode: 'BDI' },
  { assetCategory: 'REITs', market: 'NYSE / NASDAQ / SGX / HKEX / TSE', country: '全球', underlyingName: 'VNQ', underlyingCode: 'VNQ' },
  { assetCategory: '房地产指数', market: 'Case-Shiller / REIT指数', country: '美国 / 全球', underlyingName: 'Case-Shiller Home Price Index', underlyingCode: 'CSHPI' },
];

const normalize = (value: string) => value.trim().toLowerCase();

export function assetPresetSearchText(preset: AssetPreset) {
  return normalize(`${preset.assetCategory} ${preset.market} ${preset.country}`);
}

export function findAssetPresetMatches(query: string, limit?: number) {
  const normalizedQuery = normalize(query);
  const matches = normalizedQuery
    ? ASSET_PRESETS.filter((preset) => assetPresetSearchText(preset).includes(normalizedQuery))
    : ASSET_PRESETS;
  return typeof limit === 'number' ? matches.slice(0, limit) : matches;
}

export function resolveOrderAssetCategory(order: SearchableOrderAsset, fallback = '') {
  if (order.assetCategory?.trim()) return order.assetCategory.trim();

  const market = normalize(order.market || '');
  const country = normalize(order.country || '');
  const code = normalize(order.underlyingCode || '');
  const name = normalize(order.underlyingName || '');
  const preset = ASSET_PRESETS.find((item) => (
    code
    && name
    && normalize(item.underlyingCode || '') === code
    && normalize(item.underlyingName || '') === name
  )) || ASSET_PRESETS.find((item) => (
    market
    && country
    && normalize(item.market) === market
    && normalize(item.country) === country
  ));

  return preset?.assetCategory || fallback;
}

export function orderMatchesAssetPresetSearch(order: SearchableOrderAsset, query: string) {
  const normalizedQuery = normalize(query);
  if (!normalizedQuery) return true;

  const orderText = normalize(`${order.underlyingName || ''} ${order.underlyingCode || ''} ${order.market || ''} ${order.country || ''}`);
  if (orderText.includes(normalizedQuery)) return true;

  return ASSET_PRESETS.some((preset) => {
    if (!assetPresetSearchText(preset).includes(normalizedQuery)) return false;
    const market = normalize(order.market || '');
    const country = normalize(order.country || '');
    return Boolean(market && preset.market.toLowerCase().includes(market)) || Boolean(country && preset.country.toLowerCase().includes(country));
  });
}
