import assert from 'node:assert/strict';
import test from 'node:test';
import { Interface } from 'ethers';

import { OptionsCoreABI } from '../contracts/abis.ts';
import { buildCreateSellerOrderArgs } from './optionsCoreArgs.ts';
import {
  buildSellerOrderCreateParams,
  buildSellerOrderSubmissionRates,
  calculateSellerOrderFinancials,
  formatTokenDisplayAmount,
  getSellerOrderSettlementCurrencyError,
  getSellerOrderCollectRows,
  validateSellerOrderDraft,
} from './sellerOrderPresentation.ts';

test('calculates spread seller-order fees with overnight rate in percent per day', () => {
  const financials = calculateSellerOrderFinancials({
    notionalAmount: 10000,
    initialMarginRate: 15,
    premiumRate: 3.5,
    overnightRatePercent: 0.05,
    profitShareRate: 20,
    expiryDays: 7,
  });

  assert.equal(financials.sellerInitialMargin, 1500);
  assert.equal(financials.protocolFee, 10);
  assert.equal(financials.openingFee, 350);
  assert.equal(financials.overnightInterest, 35);
  assert.equal(financials.sellerLockedTotal, 1500);
  assert.equal(financials.modalLockedTotal, 1501);
});

test('shows only the actual seller creation funding requirement', () => {
  const financials = calculateSellerOrderFinancials({
    notionalAmount: 1000,
    initialMarginRate: 10,
    premiumRate: 5,
    overnightRatePercent: 0,
    profitShareRate: 0,
    expiryDays: 7,
  });

  assert.equal(financials.sellerInitialMargin, 100);
  assert.equal(financials.modalLockedTotal, 101);
});

test('builds structure-specific seller collection rows', () => {
  const spreadRows = getSellerOrderCollectRows('spread', {
    notionalAmount: 10000,
    premiumRate: 3.5,
    openingFee: 350,
    overnightRatePercent: 0.05,
    overnightInterest: 35,
    profitShareRate: 20,
    expiryDays: 7,
    currency: 'USDT',
  });
  const winwinRows = getSellerOrderCollectRows('winwin', {
    notionalAmount: 10000,
    premiumRate: 3.5,
    openingFee: 350,
    overnightRatePercent: 0.05,
    overnightInterest: 35,
    profitShareRate: 20,
    expiryDays: 7,
    currency: 'USDT',
  });

  assert.match(spreadRows[1].value, /0\.05% x 7天 = 35 USDT/);
  assert.match(winwinRows[1].value, /最终盈利 x 20%/);
});

test('formats token display amounts with thousands separators', () => {
  assert.equal(formatTokenDisplayAmount(1511), '1,511');
  assert.equal(formatTokenDisplayAmount(1511.5), '1,511.5');
});

test('keeps opening fee rate for every seller-order structure submission', () => {
  assert.deepEqual(
    buildSellerOrderSubmissionRates({
      contractStructure: 'spread',
      premiumRate: '3.50',
      overnightRatePercent: '0.05',
      profitShareRate: '20.00',
    }),
    {
      premiumRateBp: 350,
      overnightRateBp: 5,
      profitShareRateBp: 0,
    },
  );

  assert.deepEqual(
    buildSellerOrderSubmissionRates({
      contractStructure: 'winwin',
      premiumRate: '3.50',
      overnightRatePercent: '0.05',
      profitShareRate: '20.00',
    }),
    {
      premiumRateBp: 350,
      overnightRateBp: 0,
      profitShareRateBp: 2000,
    },
  );
});

test('validates required seller margin and date order before publishing', () => {
  const baseDraft = {
    underlyingName: 'Ethereum',
    underlyingCode: 'ETH',
    notionalUSDT: '10000',
    premiumRate: '3.50',
    contractStructure: 'spread' as const,
    overnightRatePercent: '0.05',
    profitShareRate: '20.00',
    initialMarginRate: '15.00',
    sellerAdditionalMarginRate: '',
    sellerMaintenanceMarginRate: '3.00',
    sellerLiquidationMarginRate: '1.00',
    buyerMarginRate: '10.00',
    buyerMaintenanceMarginRate: '3.00',
    buyerLiquidationMarginRate: '1.00',
    marginCallDeadline: '12',
    startDate: '2026-07-10',
    endDate: '2026-07-17',
  };

  assert.equal(
    validateSellerOrderDraft({
      ...baseDraft,
      underlyingName: ' ',
      underlyingCode: '',
    }),
    '标的名称/代码为必填项。',
  );

  assert.equal(validateSellerOrderDraft(baseDraft), '请填写卖方单次最低追加保证金率。');
  assert.equal(
    validateSellerOrderDraft({
      ...baseDraft,
      sellerAdditionalMarginRate: '3.00',
      endDate: '2026-07-09',
    }),
    '结束日期必须晚于起始日期。',
  );
});

test('validates seller maintenance line above liquidation line', () => {
  const baseDraft = {
    underlyingName: '测试标的',
    underlyingCode: 'TEST001',
    notionalUSDT: '10000',
    premiumRate: '3.50',
    contractStructure: 'spread' as const,
    overnightRatePercent: '0.05',
    profitShareRate: '20.00',
    initialMarginRate: '15.00',
    sellerAdditionalMarginRate: '3.00',
    sellerMaintenanceMarginRate: '3.00',
    sellerLiquidationMarginRate: '1.00',
    buyerMarginRate: '10.00',
    buyerMaintenanceMarginRate: '3.00',
    buyerLiquidationMarginRate: '1.00',
    marginCallDeadline: '12',
    startDate: '2026-07-10',
    endDate: '2026-07-17',
  };

  assert.equal(validateSellerOrderDraft(baseDraft), '');
  assert.equal(
    validateSellerOrderDraft({
      ...baseDraft,
      sellerMaintenanceMarginRate: '1.00',
      sellerLiquidationMarginRate: '3.00',
    }),
    '保证金风控线必须满足：强平触发线 < 追保触发线 < 初始保证金率。',
  );
});

test('builds createSellerOrder params from seller form controls', () => {
  const settlementToken = '0x00000000000000000000000000000000000000aa';
  const params = buildSellerOrderCreateParams({
    form: {
      underlyingName: ' Ethereum ',
      underlyingCode: ' ETH ',
      market: 'Crypto',
      country: 'Global',
      refPrice: '3500',
      assetCategory: '加密资产',
      notionalUSDT: '10000',
      premiumRate: '3.50',
      contractStructure: 'spread',
      settlementCurrency: 'USDT',
      direction: 'sell_put',
      endDate: '2026-07-17',
      exerciseDelay: '2',
      initialMarginRate: '15.00',
      sellerAdditionalMarginRate: '3.00',
      sellerMaintenanceMarginRate: '3.00',
      sellerLiquidationMarginRate: '1.00',
      buyerMarginRate: '10.00',
      buyerAdditionalMarginRate: '3.00',
      buyerMaintenanceMarginRate: '3.00',
      buyerLiquidationMarginRate: '1.00',
      buyerMarginCallHours: '4',
      overnightRateBp: '0.05',
      profitShareRate: '20.00',
      marginCallDeadline: '12',
      arbitrationWindow: '24',
      liquidationRule: 'strict',
      consecutiveDays: '2',
      dailyLimitPercent: '10',
      feedRule: '3',
      dividendAdjustment: true,
    },
    marginAmount: 1500,
    isStockAsset: false,
    settlementToken,
  });

  assert.equal(params.direction, 1);
  assert.equal(params.underlyingName, 'Ethereum');
  assert.equal(params.underlyingCode, 'ETH');
  assert.equal(params.notionalUSDT, 10_000_000000000000000000n);
  assert.equal(params.premiumRate, 350);
  assert.equal(params.marginAmount, 1_500_000000000000000000n);
  assert.equal(params.sellerAdditionalMarginRate, 300);
  assert.equal(params.sellerMaintenanceMarginRate, 300);
  assert.equal(params.sellerLiquidationMarginRate, 100);
  assert.equal(params.buyerMarginRate, 1000);
  assert.equal(params.buyerMaintenanceMarginRate, 300);
  assert.equal(params.buyerLiquidationMarginRate, 100);
  assert.equal(params.buyerMarginCallDeadline, 4 * 3600);
  assert.equal(params.overnightRateBp, 5);
  assert.equal(params.contractStructure, 1);
  assert.equal(params.liquidationRule, 1);
  assert.equal(params.feedRule, 0);
  assert.equal(params.settlementToken, settlementToken);
  assert.equal(params.dividendAdjustment, false);
});

test('rejects seller USDC settlement before unsupported backend call', () => {
  assert.equal(getSellerOrderSettlementCurrencyError('USDT'), '');
  assert.equal(
    getSellerOrderSettlementCurrencyError('USDC'),
    '当前链上合约仅支持 USDT 结算，USDC 暂未接入。',
  );
});

test('orders createSellerOrder args to match OptionsCore ABI', () => {
  const params = buildSellerOrderCreateParams({
    form: {
      underlyingName: 'Ethereum',
      underlyingCode: 'ETH',
      market: 'Crypto',
      country: 'Global',
      refPrice: '3500',
      assetCategory: '加密资产',
      notionalUSDT: '10000',
      premiumRate: '3.50',
      contractStructure: 'spread',
      settlementCurrency: 'USDT',
      direction: 'sell_put',
      endDate: '2026-07-17',
      exerciseDelay: '2',
      initialMarginRate: '15.00',
      sellerAdditionalMarginRate: '3.00',
      sellerMaintenanceMarginRate: '3.00',
      sellerLiquidationMarginRate: '1.00',
      buyerMarginRate: '10.00',
      buyerAdditionalMarginRate: '3.00',
      buyerMaintenanceMarginRate: '3.00',
      buyerLiquidationMarginRate: '1.00',
      buyerMarginCallHours: '4',
      overnightRateBp: '0.05',
      profitShareRate: '20.00',
      marginCallDeadline: '12',
      arbitrationWindow: '24',
      liquidationRule: 'strict',
      consecutiveDays: '2',
      dailyLimitPercent: '10',
      feedRule: '3',
      dividendAdjustment: true,
    },
    marginAmount: 1500,
    isStockAsset: false,
    settlementToken: '0x00000000000000000000000000000000000000aa',
  });
  const args = buildCreateSellerOrderArgs(params);
  const abiInputs = new Interface(OptionsCoreABI)
    .getFunction('createSellerOrder')!
    .inputs
    .map((input) => input.name);

  assert.deepEqual(abiInputs, [
    'underlyingName',
    'underlyingCode',
    'market',
    'country',
    'refPrice',
    'direction',
    'notionalUSDT',
    'expiryTimestamp',
    'premiumRate',
    'marginAmount',
    'sellerAdditionalMarginRate',
    'sellerMaintenanceMarginRate',
    'sellerLiquidationMarginRate',
    'sellerWithdrawableMarginRate',
    'buyerMarginRate',
    'buyerMaintenanceMarginRate',
    'buyerLiquidationMarginRate',
    'buyerAdditionalMarginRate',
    'buyerMarginCallDeadline',
    'buyerWithdrawableMarginRate',
    'overnightRateBp',
    'profitShareRate',
    'settlementToken',
    'contractStructure',
    'liquidationRule',
    'consecutiveDays',
    'dailyLimitPercent',
    'arbitrationWindow',
    'marginCallDeadline',
    'dividendAdjustment',
    'exerciseDelay',
    'feedRule',
  ]);
  assert.equal(args.length, abiInputs.length);
  assert.equal(args[10], 300);
  assert.equal(args[11], 300);
  assert.equal(args[12], 100);
  assert.equal(args[22], '0x00000000000000000000000000000000000000aa');
  assert.equal(args[23], 1);
  assert.equal(args[24], 1);
  assert.equal(args[31], 0);
});
