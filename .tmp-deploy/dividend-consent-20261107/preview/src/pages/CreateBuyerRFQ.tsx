import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { getRepublishSellerSelection } from '../utils/republishSeller';
import { isAddress, parseUnits, ZeroAddress } from 'ethers';

import { ActionButton, FormField, SectionCard } from '../components/UI';
import AssetPresetPicker from '../components/AssetPresetPicker';
import ContractStructureSelect from '../components/ContractStructureSelect';
import NstSelect from '../components/NstSelect';
import DividendNoAdjustmentConsent from '../components/DividendNoAdjustmentConsent';
import { TransactionHashPanel } from '../components/TransactionHashPanel';
import { ASSET_PRESETS, CHINA_A_SHARE_MARKETS, resolveOrderAssetCategory, type AssetPreset } from '../constants/assetPresets';
import { getContractAddresses, TARGET_CHAIN_ID } from '../contracts/config';
import { useOptions, useWallet } from '../hooks';
import { useAlertDraft } from '../hooks/useAlertDraft';
import {
  addDaysToDateInput,
  formatLocalDateInput,
  getRepublishDateRange,
} from '../utils/dateInput';
import { calculateBuyerRfqFundingDisplay } from '../utils/optionsCoreArgs';
import { getPublicationNotionalError, getPublicationExpiryError, publicationExpiryTimestamp } from '../utils/publicationValidation';
import {
  parseOrderCreationTransaction,
  saveOrderCreationTransaction,
  type OrderCreationTransaction,
} from '../utils/orderTransaction';

type SellerType = 'openSeat' | 'open' | 'seat' | 'designated';
type Direction = 'call' | 'put';
type ContractStructure = 'option' | 'spread' | 'winwin';
type LiquidationRule = 'none' | 'strict';
type BuyerRfqFieldErrors = {
  notionalUSDT?: string;
  endDate?: string;
  underlyingName?: string;
  underlyingCode?: string;
  assetCategory?: string;
  buyerMarginRate?: string;
  buyerMaintenanceMarginRate?: string;
  buyerLiquidationMarginRate?: string;
  sellerMarginBurnLine?: string;
  sellerStopLossLine?: string;
};

const sellerTypeMap: Record<SellerType, number> = { openSeat: 0, open: 0, seat: 1, designated: 2 };
const contractStructureMap: Record<ContractStructure, number> = { option: 0, spread: 1, winwin: 2 };
const structureLabel: Record<ContractStructure, string> = {
  option: '期权结构',
  spread: '差价结构',
  winwin: '共赢结构',
};

const MIN_MARGIN_RATE_BP = 1000;
const MAX_MARGIN_RATE_BP = 10000;
const MIN_SELLER_MARGIN_RATE_PERCENT = MIN_MARGIN_RATE_BP / 100;
const MAX_SELLER_MARGIN_RATE_PERCENT = MAX_MARGIN_RATE_BP / 100;
const MIN_ARBITRATION_WINDOW_HOURS = 1;
const MAX_ARBITRATION_WINDOW_HOURS = 48;
const MIN_MARGIN_CALL_DEADLINE_HOURS = 1;
const MAX_MARGIN_CALL_DEADLINE_HOURS = 24;

const BASE_ASSET_CATEGORIES = ['美股', '加密资产', '外汇', '大宗商品', '指数', '其他'];
const BASE_MARKETS = ['NASDAQ', 'NYSE', 'Binance', 'CME', 'COMEX'];
const BASE_REGIONS = ['中国', '美国', '欧洲', '全球'];
const SETTLEMENT_CURRENCIES = ['USDT', 'USDC'];
const UNSUPPORTED_SETTLEMENT_CURRENCY_ERROR = '当前链上合约仅支持 USDT 结算，USDC 暂未接入。';
const getSettlementCurrencyError = (currency: string) => (currency === 'USDT' ? '' : UNSUPPORTED_SETTLEMENT_CURRENCY_ERROR);
const FEED_RULE_OPTIONS = [
  { value: '0', label: '市价成交' },
  { value: '1', label: '跟量成交' },
  { value: '2', label: '5分钟均价' },
  { value: '3', label: '15分钟均价' },
  { value: '4', label: '30分钟均价' },
];
const getFeedRuleLabel = (value: string | number) => FEED_RULE_OPTIONS.find((option) => option.value === String(value))?.label || '市价成交';
const feedRuleToContractValue = (value: string | number) => (String(value) === '1' ? 1 : 0);

const uniqueValues = (values: string[]) => Array.from(new Set(values.filter(Boolean))).sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
const isStockAssetCategory = (value: string) => /股票|美股|A股|港股|中概股/i.test(value.trim());
const clampPercent = (value: string, min = 0, max = 100) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return min.toFixed(2);
  return Math.min(max, Math.max(min, parsed)).toFixed(2);
};
const clampInt = (value: string, min: number, max: number) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return String(min);
  return String(Math.min(max, Math.max(min, Math.round(parsed))));
};
const percentInputToBp = (value: string) => Math.round(Number(clampPercent(value || '0')) * 100);
const hoursInputToSeconds = (value: string, min: number, max: number) => Number(clampInt(value || String(min), min, max)) * 3600;
const dateValueToMs = (value: string) => new Date(`${value}T00:00:00`).getTime();

export function CreateBuyerRFQ() {
  const navigate = useNavigate();
  const location = useLocation();
  const { account, chainId, isConnected } = useWallet();
  const { createBuyerRFQ, loading, error } = useOptions();
  const [submitted, setSubmitted] = useState(false);
  const [publishedTransaction, setPublishedTransaction] = useState<OrderCreationTransaction | null>(null);
  const [submitError, setSubmitError] = useState('');
  const [republishNotice, setRepublishNotice] = useState('');
  const [draftNotice, setDraftNotice] = useState('');
  const [termsConfirmed, setTermsConfirmed] = useState(true);
  const [helpOpen, setHelpOpen] = useState(false);
  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<BuyerRfqFieldErrors>({});
  const [expanded, setExpanded] = useState({
    asset: true,
    contract: true,
    quoteTerms: true,
    responsibility: true,
    feeTerms: true,
    settlement: true,
  });
  const [quickDays, setQuickDays] = useState('7');
  const [draftTerms, setDraftTerms] = useState({
    buyerMaxOvernightRate: '0.05',
    buyerMaxProfitShareRate: '20.00',
    buyerAdditionalMarginRate: '3.00',
    buyerMarginBurnLine: '',
    buyerMarginCallHours: '',
    buyerStopLossLine: '',
    buyerWithdrawableRate: '',
    sellerAdditionalMarginRate: '3.00',
    sellerMarginBurnLine: '5.00',
    sellerMarginCallHours: '',
    sellerStopLossLine: '1.00',
    sellerWithdrawableRate: '',
  });
  const [form, setForm] = useState({
    underlyingName: 'Bitcoin',
    underlyingCode: 'BTC',
    market: 'Binance / Coinbase / OKX / Bybit / Kraken',
    country: '全球',
    refPrice: '65000',
    assetCategory: '加密资产',
    notionalUSDT: '10000',
    maxPremiumRate: '5.00',
    contractStructure: 'option' as ContractStructure,
    settlementCurrency: 'USDT',
    buyerMarginRate: '0.00',
    buyerMaintenanceMarginRate: '0.00',
    buyerLiquidationMarginRate: '0.00',
    direction: 'call' as Direction,
    sellerType: 'openSeat' as SellerType,
    designatedSeller: '',
    startDate: formatLocalDateInput(new Date()),
    endDate: addDaysToDateInput(formatLocalDateInput(new Date()), 7),
    exerciseDelay: '1',
    minMarginRate: '10.00',
    arbitrationWindow: '24',
    marginCallDeadline: '12',
    liquidationRule: 'none' as LiquidationRule,
    consecutiveDays: '1',
    dailyLimitPercent: '0',
    feedRule: '0',
    dividendAdjustment: false,
  });

  const [dividendNoAdjustmentConfirmed, setDividendNoAdjustmentConfirmed] = useState(true);
  const clearAlertsDraft = useAlertDraft('buyer-rfq', account, chainId, { form, draftTerms }, saved => { setForm({ ...saved.form, dividendAdjustment: false }); setDraftTerms(saved.draftTerms); });
  const assetCategoryOptions = useMemo(() => uniqueValues([...BASE_ASSET_CATEGORIES, ...ASSET_PRESETS.map((preset) => preset.assetCategory)]), []);
  const marketOptions = useMemo(() => {
    const allMarkets = uniqueValues([...BASE_MARKETS, ...ASSET_PRESETS.map((preset) => preset.market)]);
    return [...CHINA_A_SHARE_MARKETS, ...allMarkets.filter((market) => !CHINA_A_SHARE_MARKETS.includes(market as typeof CHINA_A_SHARE_MARKETS[number]))];
  }, []);
  const regionOptions = useMemo(() => uniqueValues([...BASE_REGIONS, ...ASSET_PRESETS.map((preset) => preset.country)]), []);

  useEffect(() => {
    const state = location.state as { mode?: string; sourceOrder?: any } | null;
    if (state?.mode !== 'republish-buyer-rfq' || !state.sourceOrder) return;
    const source = state.sourceOrder;
    const { durationDays, startDate, endDate } = getRepublishDateRange(
      source.createdAt,
      source.expiryTimestamp
    );
    setQuickDays(String([7, 14, 30, 60, 90].includes(durationDays) ? durationDays : 7));
    setForm((prev) => ({
      ...prev,
      underlyingName: source.underlyingName || prev.underlyingName,
      underlyingCode: source.underlyingCode || prev.underlyingCode,
      market: source.market || prev.market,
      country: source.country || prev.country,
      refPrice: source.refPrice || prev.refPrice,
      assetCategory: resolveOrderAssetCategory(source, prev.assetCategory),
      notionalUSDT: String(source.notionalUSDT || prev.notionalUSDT),
      maxPremiumRate: ((Number(source.maxPremiumRate || 0) || Number(prev.maxPremiumRate) * 100) / 100).toFixed(2),
      contractStructure: (Number(source.contractStructure || 0) === 2 ? 'winwin' : Number(source.contractStructure || 0) === 1 ? 'spread' : 'option') as ContractStructure,
      buyerMarginRate: (Number(source.buyerMarginRate || 0) / 100).toFixed(2),
      buyerMaintenanceMarginRate: (Number(source.buyerMaintenanceMarginRate || 0) / 100).toFixed(2),
      buyerLiquidationMarginRate: (Number(source.buyerLiquidationMarginRate || 0) / 100).toFixed(2),
      direction: (String(source.direction).toUpperCase() === 'PUT' || Number(source.direction) === 1 ? 'put' : 'call') as Direction,
      sellerType: getRepublishSellerSelection(source).sellerType,
      designatedSeller: getRepublishSellerSelection(source).designatedSeller,
      startDate,
      endDate,
      exerciseDelay: String(source.exerciseDelay ?? prev.exerciseDelay),
      minMarginRate: ((Number(source.minMarginRate || 0) || 1000) / 100).toFixed(2),
      arbitrationWindow: String(Math.max(1, Math.round(Number(source.arbitrationWindow || 86400) / 3600))),
      marginCallDeadline: String(Math.max(1, Math.round(Number(source.sellerMarginCallDeadline || source.marginCallDeadline || 43200) / 3600))),
      liquidationRule: Number(source.liquidationRule || 0) === 0 ? 'none' : 'strict',
      consecutiveDays: String(source.consecutiveDays || 1),
      dailyLimitPercent: String(source.dailyLimitPercent || 0),
      feedRule: String(source.feedRule || 0),
      dividendAdjustment: false,
    }));
    setDraftTerms((prev) => ({
      ...prev,
      buyerMaxOvernightRate: (Number(source.buyerMaxOvernightRateBp || 0) / 100).toFixed(2),
      buyerMaxProfitShareRate: source.profitShareRate ? (Number(source.profitShareRate) / 100).toFixed(2) : prev.buyerMaxProfitShareRate,
      buyerAdditionalMarginRate: source.buyerAdditionalMarginRate ? (Number(source.buyerAdditionalMarginRate) / 100).toFixed(2) : '',
      buyerMarginCallHours: source.buyerMarginCallDeadline ? String(Math.max(1, Math.round(Number(source.buyerMarginCallDeadline) / 3600))) : '',
      buyerWithdrawableRate: source.buyerWithdrawableMarginRate ? (Number(source.buyerWithdrawableMarginRate) / 100).toFixed(2) : '',
      sellerAdditionalMarginRate: source.sellerAdditionalMarginRate ? (Number(source.sellerAdditionalMarginRate) / 100).toFixed(2) : '',
      sellerMarginBurnLine: source.sellerMaintenanceMarginRate ? (Number(source.sellerMaintenanceMarginRate) / 100).toFixed(2) : '',
      sellerStopLossLine: source.sellerLiquidationMarginRate ? (Number(source.sellerLiquidationMarginRate) / 100).toFixed(2) : '',
      sellerWithdrawableRate: source.sellerWithdrawableMarginRate ? (Number(source.sellerWithdrawableMarginRate) / 100).toFixed(2) : '',
    }));
    setRepublishNotice(getRepublishSellerSelection(source).notice);
  }, [location.state]);

  const rawExpiryDays = useMemo(() => Math.round((dateValueToMs(form.endDate) - dateValueToMs(form.startDate)) / 86400000), [form.startDate, form.endDate]);
  const dateRangeError = useMemo(() => {
    const startMs = dateValueToMs(form.startDate);
    const endMs = dateValueToMs(form.endDate);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return '请选择有效的起始日期和结束日期。';
    if (startMs >= endMs) return '起始日期不能晚于结束日期。';
    return '';
  }, [form.startDate, form.endDate]);
  const expiryDays = rawExpiryDays > 0 ? rawExpiryDays : 0;
  const notionalAmount = useMemo(() => Number(form.notionalUSDT || 0), [form.notionalUSDT]);
  const publishFunding = useMemo(() => calculateBuyerRfqFundingDisplay({
    notional: notionalAmount,
    maxPremiumRatePercent: Number(form.maxPremiumRate || 0),
    buyerMarginRatePercent: form.contractStructure === 'option' ? 0 : Number(form.buyerMarginRate || 0),
  }), [form.contractStructure, form.buyerMarginRate, form.maxPremiumRate, notionalAmount]);
  const premiumCap = publishFunding.maxPremiumReserve;
  const buyerMarginAmount = publishFunding.buyerMarginReserve;
  const maxOvernightInterest = useMemo(
    () => form.contractStructure === 'spread'
      ? notionalAmount * Number(draftTerms.buyerMaxOvernightRate || 0) / 100 * expiryDays
      : 0,
    [form.contractStructure, notionalAmount, draftTerms.buyerMaxOvernightRate, expiryDays]
  );
  const protocolFee = publishFunding.tradingFeeReserve;
  const quoteFee = 1;
  const publishPaymentTotal = publishFunding.totalAuthorization;
  const previewTotalBudget = premiumCap + buyerMarginAmount + maxOvernightInterest + protocolFee + quoteFee;
  const isStockAsset = useMemo(() => isStockAssetCategory(form.assetCategory), [form.assetCategory]);
  const maxRateLabel = '最高开仓费率 (%)';

  const clearFieldError = (key: keyof BuyerRfqFieldErrors) => {
    setFieldErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  };

  const setField = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    if (key === 'notionalUSDT' || key === 'endDate') clearFieldError(key);
    if ((key === 'underlyingName' || key === 'underlyingCode' || key === 'assetCategory') && String(value).trim()) {
      clearFieldError(key);
    }
    if (key === 'buyerMarginRate' || key === 'buyerMaintenanceMarginRate' || key === 'buyerLiquidationMarginRate') {
      clearFieldError(key);
    }
    if (key === 'contractStructure') {
      setDraftTerms((prev) => ({
        ...prev,
        buyerAdditionalMarginRate: value === 'option' ? '' : (prev.buyerAdditionalMarginRate || '3.00'),
      }));
    }
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'contractStructure') {
        if (value === 'option') {
          next.buyerMarginRate = '0.00';
          next.buyerMaintenanceMarginRate = '0.00';
          next.buyerLiquidationMarginRate = '0.00';
        } else if (prev.contractStructure === 'option') {
          next.buyerMarginRate = '10.00';
          next.buyerMaintenanceMarginRate = '3.00';
          next.buyerLiquidationMarginRate = '1.00';
        }
      }
      return next;
    });
  };

  const setDraftTerm = <K extends keyof typeof draftTerms>(key: K, value: (typeof draftTerms)[K]) => {
    if (key === 'sellerMarginBurnLine' || key === 'sellerStopLossLine') {
      clearFieldError(key);
    }
    setDraftTerms((prev) => ({ ...prev, [key]: value }));
  };

  const setQuickExpiry = (days: number) => {
    setQuickDays(String(days));
    setField('endDate', addDaysToDateInput(form.startDate, days));
  };

  const saveDraft = () => {
    if (!account || !chainId) { setDraftNotice('请先连接钱包，以保存钱包隔离的订单草稿。'); return; }
    localStorage.setItem(`nst-buyer-rfq-draft:${chainId}:${account.toLowerCase()}`, JSON.stringify({ form, draftTerms, savedAt: Date.now() }));
    setDraftNotice('草稿已保存到当前浏览器。');
  };

  const applyAssetPreset = (preset: AssetPreset) => {
    setForm((prev) => ({
      ...prev,
      underlyingName: preset.underlyingName || prev.underlyingName,
      underlyingCode: preset.underlyingCode || prev.underlyingCode,
      assetCategory: preset.assetCategory,
      market: preset.market,
      country: preset.country,
    }));
  };

  const validateMarginFieldErrors = () => {
    const nextErrors: BuyerRfqFieldErrors = {
      buyerMarginRate: undefined,
      buyerMaintenanceMarginRate: undefined,
      buyerLiquidationMarginRate: undefined,
      sellerMarginBurnLine: undefined,
      sellerStopLossLine: undefined,
    };

    if (form.contractStructure !== 'option') {
      const initial = Number(form.buyerMarginRate);
      const maintenance = Number(form.buyerMaintenanceMarginRate);
      const liquidation = Number(form.buyerLiquidationMarginRate);

      if (initial < 5) nextErrors.buyerMarginRate = '买方初始保证金率不能低于 5%。';
      if (maintenance >= initial) nextErrors.buyerMaintenanceMarginRate = '追保触发线必须低于初始保证金率。';
      if (liquidation >= maintenance) nextErrors.buyerLiquidationMarginRate = '强平触发线必须低于追保触发线。';
    }

    if (form.sellerType !== 'seat') {
      const sellerInitial = Number(form.minMarginRate);
      const sellerMarginTrigger = Number(draftTerms.sellerMarginBurnLine || 0);
      const sellerLiquidationTrigger = Number(draftTerms.sellerStopLossLine || 0);

      if (sellerMarginTrigger > 0 && sellerMarginTrigger >= sellerInitial) nextErrors.sellerMarginBurnLine = '卖方追保触发线必须低于初始保证金率。';
      if (sellerLiquidationTrigger > 0 && sellerMarginTrigger > 0 && sellerLiquidationTrigger >= sellerMarginTrigger) nextErrors.sellerStopLossLine = '卖方强平触发线必须低于追保触发线。';
    }

    setFieldErrors((prev) => ({ ...prev, ...nextErrors }));
    return nextErrors;
  };

  const getFirstMarginValidationError = (errors: BuyerRfqFieldErrors) => (
    errors.buyerMarginRate ||
    errors.buyerMaintenanceMarginRate ||
    errors.buyerLiquidationMarginRate ||
    errors.sellerMarginBurnLine ||
    errors.sellerStopLossLine ||
    ''
  );

  const validate = () => {
    const notionalError = getPublicationNotionalError(form.notionalUSDT);
    const expiryError = getPublicationExpiryError(publicationExpiryTimestamp(form.endDate));
    setFieldErrors((prev) => ({ ...prev, notionalUSDT: notionalError || undefined, endDate: expiryError || undefined }));
    if (notionalError || expiryError) {
      setExpanded((prev) => ({ ...prev, contract: true }));
      return notionalError || expiryError;
    }
    if (isStockAsset && !dividendNoAdjustmentConfirmed) return '请勾选“分红不调整（确认同意）”后继续。';
    if (dateRangeError) return dateRangeError;
    if (!SETTLEMENT_CURRENCIES.includes(form.settlementCurrency)) return '结算币种请选择 USDT 或 USDC。';
    const settlementCurrencyError = getSettlementCurrencyError(form.settlementCurrency);
    if (settlementCurrencyError) return settlementCurrencyError;
    if (form.sellerType === 'designated') {
      const address = form.designatedSeller.trim();
      if (!address || !isAddress(address) || address.toLowerCase() === ZeroAddress.toLowerCase()) return '请填写有效的指定卖方 EVM 地址。';
      if (account && address.toLowerCase() === account.toLowerCase()) return '指定卖方不能是当前买方钱包地址。';
    }
    const marginErrors = validateMarginFieldErrors();
    const marginError = getFirstMarginValidationError(marginErrors);
    if (marginError) return marginError;
    return '';
  };

  const validateAssetRequiredFields = () => {
    const nextErrors = {
      underlyingName: form.underlyingName.trim() ? undefined : '标的名称未填写',
      underlyingCode: form.underlyingCode.trim() ? undefined : '标的代码未填写',
      assetCategory: form.assetCategory.trim() ? undefined : '资产类别未填写',
    };
    setFieldErrors(nextErrors);
    return !nextErrors.underlyingName && !nextErrors.underlyingCode && !nextErrors.assetCategory;
  };

  const getAssetRequiredError = () => {
    const missingFields = [
      !form.underlyingName.trim() ? '标的名称' : '',
      !form.underlyingCode.trim() ? '标的代码' : '',
      !form.assetCategory.trim() ? '资产类别' : '',
    ].filter(Boolean);
    return missingFields.length ? `${missingFields.join('、')}未填写。` : '';
  };

  const requestPublishConfirmation = () => {
    setSubmitError('');
    if (!validateAssetRequiredFields()) {
      setSubmitError(getAssetRequiredError());
      return;
    }
    const validationError = validate();
    if (validationError) {
      setExpanded((prev) => ({ ...prev, responsibility: true }));
      setSubmitError(validationError);
      return;
    }
    if (!termsConfirmed) {
      setSubmitError('请先确认标的信息、合约参数、履约责任、报价条款、费用与结算、风险与结算规则。');
      return;
    }
    setPublishConfirmOpen(true);
  };

  const handleSubmit = async () => {
    setSubmitError('');
    if (!validateAssetRequiredFields()) {
      setPublishConfirmOpen(false);
      setSubmitError(getAssetRequiredError());
      return;
    }
    const validationError = validate();
    if (validationError) {
      setExpanded((prev) => ({ ...prev, responsibility: true }));
      setPublishConfirmOpen(false);
      setSubmitError(validationError);
      return;
    }
    setPublishConfirmOpen(false);
    try {
      const receipt = await createBuyerRFQ({
        underlyingName: form.underlyingName.trim(),
        underlyingCode: form.underlyingCode.trim(),
        assetCategory: form.assetCategory.trim(),
        market: form.market,
        country: form.country,
        refPrice: form.refPrice,
        direction: form.direction === 'call' ? 0 : 1,
        notionalUSDT: parseUnits(form.notionalUSDT || '0', 18),
        expiryTimestamp: publicationExpiryTimestamp(form.endDate),
        maxPremiumRate: Math.round(Number(clampPercent(form.maxPremiumRate)) * 100),
        buyerMarginRate: form.contractStructure === 'option' ? 0 : Math.round(Number(clampPercent(form.buyerMarginRate)) * 100),
        buyerMaintenanceMarginRate: form.contractStructure === 'option' ? 0 : Math.round(Number(clampPercent(form.buyerMaintenanceMarginRate)) * 100),
        buyerLiquidationMarginRate: form.contractStructure === 'option' ? 0 : Math.round(Number(clampPercent(form.buyerLiquidationMarginRate)) * 100),
        buyerAdditionalMarginRate: form.contractStructure === 'option' ? 0 : percentInputToBp(draftTerms.buyerAdditionalMarginRate),
        buyerMarginCallDeadline: form.contractStructure === 'option'
          ? 0
          : draftTerms.buyerMarginCallHours
            ? hoursInputToSeconds(draftTerms.buyerMarginCallHours, MIN_MARGIN_CALL_DEADLINE_HOURS, MAX_MARGIN_CALL_DEADLINE_HOURS)
            : 0,
        buyerWithdrawableMarginRate: form.contractStructure === 'option' ? 0 : percentInputToBp(draftTerms.buyerWithdrawableRate),
        buyerMaxOvernightRateBp: Math.round(Number(clampPercent(draftTerms.buyerMaxOvernightRate || '0')) * 100),
        minMarginRate: Math.round(Number(clampPercent(form.minMarginRate, MIN_SELLER_MARGIN_RATE_PERCENT, MAX_SELLER_MARGIN_RATE_PERCENT)) * 100),
        sellerAdditionalMarginRate: form.sellerType === 'seat' ? 0 : percentInputToBp(draftTerms.sellerAdditionalMarginRate),
        sellerMarginCallDeadline: form.sellerType === 'seat' ? 0 : Number(clampInt(form.marginCallDeadline, MIN_MARGIN_CALL_DEADLINE_HOURS, MAX_MARGIN_CALL_DEADLINE_HOURS)) * 3600,
        sellerMaintenanceMarginRate: form.sellerType === 'seat' ? 0 : percentInputToBp(draftTerms.sellerMarginBurnLine),
        sellerLiquidationMarginRate: form.sellerType === 'seat' ? 0 : percentInputToBp(draftTerms.sellerStopLossLine),
        sellerWithdrawableMarginRate: form.sellerType === 'seat' ? 0 : percentInputToBp(draftTerms.sellerWithdrawableRate),
        settlementToken: getContractAddresses(TARGET_CHAIN_ID).USDT,
        contractStructure: contractStructureMap[form.contractStructure],
        sellerType: sellerTypeMap[form.sellerType],
        designatedSeller: form.sellerType === 'designated' ? form.designatedSeller.trim() : ZeroAddress,
        arbitrationWindow: Number(clampInt(form.arbitrationWindow, MIN_ARBITRATION_WINDOW_HOURS, MAX_ARBITRATION_WINDOW_HOURS)) * 3600,
        marginCallDeadline: Number(clampInt(form.marginCallDeadline, MIN_MARGIN_CALL_DEADLINE_HOURS, MAX_MARGIN_CALL_DEADLINE_HOURS)) * 3600,
        dividendAdjustment: false,
        exerciseDelay: Number(clampInt(form.exerciseDelay, 0, 5)),
        liquidationRule: form.liquidationRule === 'none' ? 0 : 1,
        consecutiveDays: Number(form.consecutiveDays),
        dailyLimitPercent: Number(form.dailyLimitPercent),
        feedRule: feedRuleToContractValue(form.feedRule),
      });
      const transaction = parseOrderCreationTransaction(receipt);
      const receiptHash = String(receipt?.hash || '');
      setPublishedTransaction(transaction || (receiptHash ? { orderId: 0, txHash: receiptHash } : null));
      if (transaction) saveOrderCreationTransaction(chainId || TARGET_CHAIN_ID, transaction);
      setSubmitted(true);
      clearAlertsDraft();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '发布买方 RFQ 失败，请检查钱包和参数后重试。');
    }
  };

  if (!isConnected) {
    return <SectionCard><div className="text-center text-sm text-muted-foreground">请先连接钱包后再发布买方询价。</div></SectionCard>;
  }
  if (submitted) {
    return (
      <div className="mx-auto flex min-h-[calc(100vh-96px)] max-w-2xl items-start justify-center px-4 pb-10 pt-16 sm:pt-20">
        <SectionCard className="w-full border-primary/25 bg-card/95 shadow-[0_18px_48px_rgba(0,0,0,0.32)]">
          <div className="space-y-5 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-primary/35 bg-primary/12 text-xl font-bold text-primary">✓</div>
            <div className="space-y-2">
              <h2 className="text-2xl font-semibold text-foreground">询价单已发布</h2>
              <p className="text-sm text-muted-foreground">买方询价已提交到 NST 市场。</p>
            </div>
            {publishedTransaction ? (
              <TransactionHashPanel txHash={publishedTransaction.txHash} chainId={chainId || TARGET_CHAIN_ID} />
            ) : null}
            <ActionButton className="min-w-40" onClick={() => navigate('/orders')}>查看我的订单</ActionButton>
          </div>
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="buyer-rfq-page mx-auto max-w-7xl space-y-5">
      <div className="buyer-rfq-page-header sticky top-0 z-30 rounded-2xl border border-border/80 bg-card/95 p-4 shadow-[0_14px_32px_rgba(0,0,0,0.28)] backdrop-blur sm:p-5">
        <div className="flex min-w-0 items-center justify-between gap-3">
          <h1 className="min-w-0 flex-1 truncate text-xl font-semibold leading-tight text-foreground sm:text-3xl">买方 · 创建询价订单</h1>
          <div className="flex shrink-0 items-center justify-end gap-2">
            <ActionButton variant="ghost" className="h-9 px-3 text-xs sm:h-10 sm:px-4 sm:text-sm" onClick={() => setHelpOpen(true)}>
              <span className="mr-1 inline-flex h-4 w-4 items-center justify-center rounded-full border border-current text-[10px] sm:h-5 sm:w-5 sm:text-xs">?</span>
              帮助中心
            </ActionButton>
            <ActionButton variant="ghost" className="h-9 px-3 text-xs sm:h-10 sm:px-4 sm:text-sm" onClick={() => navigate(-1)}>返回</ActionButton>
          </div>
        </div>
        <div className="min-w-0">
          <p className="mt-2 text-sm text-muted-foreground">提交询价后将进入买方大厅，等待卖方报价；可在「我的订单－询价中」查看。</p>
        </div>
      </div>

      {republishNotice ? (
        <SectionCard className="border-amber-400/30 bg-amber-400/10 text-sm text-amber-100">
          {republishNotice}
        </SectionCard>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start">
        <div className="space-y-5">
          <SectionCard className="!overflow-visible border-primary/25 bg-primary/5">
            <div className="grid gap-3 md:grid-cols-[220px_minmax(0,1fr)] md:items-center">
              <div>
                <div className="text-sm font-semibold text-foreground">当前合约结构</div>
              </div>
              <ContractStructureSelect value={form.contractStructure} onChange={(value) => setField('contractStructure', value)} />
            </div>
          </SectionCard>

      <div className="space-y-5">
          <CollapsibleSection
            title="模块一：标的信息"
            open={expanded.asset}
            onToggle={() => setExpanded((prev) => ({ ...prev, asset: !prev.asset }))}
          >
            <div className="space-y-5">
              <div className="space-y-3">
                <AssetPresetPicker selectedCategory={form.assetCategory} onSelect={applyAssetPreset} />
              </div>

              <div className="space-y-3">
                <div className="buyer-rfq-mobile-grid-2 grid gap-4 md:grid-cols-2">
                  <FormField label="标的名称" error={fieldErrors.underlyingName}>
                    <input
                      className={`nst-input ${fieldErrors.underlyingName ? 'border-destructive/60 focus:border-destructive' : ''}`}
                      value={form.underlyingName}
                      onChange={(e) => setField('underlyingName', e.target.value)}
                      placeholder="支持多语言输入"
                      aria-invalid={Boolean(fieldErrors.underlyingName)}
                    />
                  </FormField>
                  <FormField label="标的代码" error={fieldErrors.underlyingCode}>
                    <input
                      className={`nst-input ${fieldErrors.underlyingCode ? 'border-destructive/60 focus:border-destructive' : ''}`}
                      value={form.underlyingCode}
                      onChange={(e) => setField('underlyingCode', e.target.value)}
                      placeholder="TSLA / BTC / 00302 / ETH / AAPL"
                      aria-invalid={Boolean(fieldErrors.underlyingCode)}
                    />
                  </FormField>
                </div>
              </div>

              <div className="space-y-3">
                <div className="buyer-rfq-mobile-grid-2 grid gap-4 md:grid-cols-2">
                  <FormField label="交易市场">
                    <DatalistInput
                      id="buyer-rfq-market-options"
                      value={form.market}
                      options={marketOptions}
                      placeholder="选择或输入交易市场"
                      onChange={(value) => setField('market', value)}
                    />
                    {form.assetCategory === 'A股' ? (
                      <div className="mt-2 grid grid-cols-3 gap-2" role="group" aria-label="A股交易市场">
                        {CHINA_A_SHARE_MARKETS.map((market) => (
                          <button
                            key={market}
                            type="button"
                            aria-pressed={form.market === market}
                            className={`h-10 rounded-lg border px-2 text-sm font-semibold transition ${form.market === market ? 'border-primary bg-primary/15 text-primary' : 'border-border bg-secondary/20 text-muted-foreground hover:border-primary/50 hover:text-foreground'}`}
                            onClick={() => setField('market', market)}
                          >
                            {market}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </FormField>
                  <FormField label="资产类别" error={fieldErrors.assetCategory}>
                    <DatalistInput
                      id="buyer-rfq-asset-category-options"
                      value={form.assetCategory}
                      options={assetCategoryOptions}
                      placeholder="选择或输入资产类别"
                      onChange={(value) => setField('assetCategory', value)}
                    />
                  </FormField>
                  <FormField label="所属区域">
                    <DatalistInput
                      id="buyer-rfq-region-options"
                      value={form.country}
                      options={regionOptions}
                      placeholder="选择或输入所属区域"
                      onChange={(value) => setField('country', value)}
                    />
                  </FormField>
                  <FormField label="当前参考价格">
                    <input className="nst-input" inputMode="decimal" value={form.refPrice} onChange={(e) => setField('refPrice', e.target.value)} placeholder="输入当前参考价格" />
                  </FormField>
                </div>
              </div>
            </div>
          </CollapsibleSection>

          <CollapsibleSection
            title="模块二：合约参数"
            open={expanded.contract}
            onToggle={() => setExpanded((prev) => ({ ...prev, contract: !prev.contract }))}
          >
            <div className="space-y-5">
              <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
                <FormField label="方向">
                  <NstSelect value={form.direction} onChange={(value) => setField('direction', value as Direction)} options={[{ value: 'call', label: '买入看涨' }, { value: 'put', label: '买入看跌' }]} />
                </FormField>
                <div className="buyer-rfq-direction-grid grid gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setField('direction', 'call')}
                    className={`rounded-xl border px-4 py-3 text-left transition-colors ${form.direction === 'call' ? 'border-primary/60 bg-primary/12 text-primary' : 'border-border bg-secondary/15 text-muted-foreground hover:text-foreground'}`}
                  >
                    <div className="text-sm font-semibold">买入看涨</div>
                    <div className="mt-1 text-xs opacity-80">Call · 绿色方向</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setField('direction', 'put')}
                    className={`rounded-xl border px-4 py-3 text-left transition-colors ${form.direction === 'put' ? 'border-rose-400/60 bg-rose-500/12 text-rose-300' : 'border-border bg-secondary/15 text-muted-foreground hover:text-foreground'}`}
                  >
                    <div className="text-sm font-semibold">买入看跌</div>
                    <div className="mt-1 text-xs opacity-80">Put · 红色方向</div>
                  </button>
                </div>
              </div>

              <div className="buyer-rfq-contract-main-grid grid gap-4 md:grid-cols-[minmax(0,1fr)_180px_minmax(0,1fr)]">
                <FormField label={`名义本金 (${form.settlementCurrency || 'USDT'})`} error={fieldErrors.notionalUSDT}>
                  <input className="nst-input" inputMode="decimal" aria-invalid={Boolean(fieldErrors.notionalUSDT)} value={form.notionalUSDT} onChange={(e) => setField('notionalUSDT', e.target.value)} />
                </FormField>
                <FormField label="结算币种">
                  <NstSelect value={form.settlementCurrency} onChange={(value) => setField('settlementCurrency', value)} options={SETTLEMENT_CURRENCIES.map((value) => ({ value, disabled: value === 'USDC', label: value === 'USDC' ? 'USDC（链上暂未接入）' : value }))} />
                </FormField>
                <FormField label={maxRateLabel}>
                  <div className="rounded-xl border border-rose-400/35 bg-rose-500/10 p-1">
                    <input
                      className="nst-input border-rose-400/40 bg-background/80 text-rose-100 focus:border-rose-300"
                      type="number"
                      step="0.01"
                      value={form.maxPremiumRate}
                      onChange={(e) => setField('maxPremiumRate', e.target.value)}
                      onBlur={(e) => setField('maxPremiumRate', clampPercent(e.target.value))}
                    />
                    <div className="px-3 pb-2 pt-1 text-xs text-rose-200">买方可接受的最高费率</div>
                  </div>
                </FormField>
              </div>

              {form.contractStructure === 'winwin' ? (
                <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                  <FormField label="买方最高可接受分成比例 (%)">
                    <div className="rounded-xl border border-emerald-400/35 bg-emerald-500/10 p-1">
                      <input
                        className="nst-input border-emerald-400/40 bg-background/80 text-emerald-100 focus:border-emerald-300"
                        type="number"
                        step="0.01"
                        value={draftTerms.buyerMaxProfitShareRate}
                        onChange={(e) => setDraftTerm('buyerMaxProfitShareRate', e.target.value)}
                        onBlur={(e) => setDraftTerm('buyerMaxProfitShareRate', clampPercent(e.target.value))}
                      />
                      <div className="px-3 pb-2 pt-1 text-xs text-emerald-200">共赢结构买方可接受的最高分成比例</div>
                    </div>
                  </FormField>
                </div>
              ) : null}

              {form.contractStructure === 'spread' ? (
                <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                  <FormField label="买方最高隔夜利息费率 (%/天)">
                    <div className="rounded-xl border border-emerald-400/35 bg-emerald-500/10 p-1">
                      <input
                        className="nst-input border-emerald-400/40 bg-background/80 text-emerald-100 focus:border-emerald-300"
                        type="number"
                        step="0.01"
                        value={draftTerms.buyerMaxOvernightRate}
                        onChange={(e) => setDraftTerm('buyerMaxOvernightRate', e.target.value)}
                        onBlur={(e) => setDraftTerm('buyerMaxOvernightRate', clampPercent(e.target.value))}
                      />
                      <div className="px-3 pb-2 pt-1 text-xs text-emerald-200">差价结构买方可接受的最高隔夜利息</div>
                    </div>
                  </FormField>
                </div>
              ) : null}

              <div className="buyer-rfq-date-grid grid gap-4 md:grid-cols-[1fr_1fr_160px]">
                <FormField label="合约期限：起始日期" error={dateRangeError || undefined}>
                  <input
                    className={`nst-input ${dateRangeError ? 'border-destructive/60 focus:border-destructive' : ''}`}
                    type="date"
                    value={form.startDate}
                    onChange={(e) => setField('startDate', e.target.value)}
                    aria-invalid={Boolean(dateRangeError)}
                  />
                </FormField>
                <FormField label="结束日期" error={fieldErrors.endDate || (dateRangeError ? '结束日期必须晚于起始日期。' : undefined)}>
                  <input
                    className={`nst-input ${dateRangeError ? 'border-destructive/60 focus:border-destructive' : ''}`}
                    type="date"
                    value={form.endDate}
                    onChange={(e) => setField('endDate', e.target.value)}
                    aria-invalid={Boolean(dateRangeError)}
                  />
                </FormField>
                <FormField label="快捷期限">
                  <NstSelect value={quickDays} onChange={(value) => setQuickExpiry(Number(value))} options={[7, 14, 30, 60, 90].map((days) => ({ value: days, label: `${days} 天` }))} />
                </FormField>
              </div>

              <div className="rounded-xl border border-border/70 bg-secondary/15 p-4 text-sm text-muted-foreground">
                <span className="font-semibold text-foreground">周期总结：</span>
                {dateRangeError ? (
                  <span className="font-medium text-destructive">{dateRangeError}</span>
                ) : (
                  <>当前合约结构为 {structureLabel[form.contractStructure]}，合约期限约 {expiryDays} 天。</>
                )}
              </div>
            </div>
          </CollapsibleSection>

          <CollapsibleSection
            title="模块三：买方费用确认"
            open={expanded.quoteTerms}
            onToggle={() => setExpanded((prev) => ({ ...prev, quoteTerms: !prev.quoteTerms }))}
          >
            <BuyerFeeConfirmation
              contractStructure={form.contractStructure}
              maxPremiumRate={form.maxPremiumRate}
              buyerMaxProfitShareRate={draftTerms.buyerMaxProfitShareRate}
              buyerMaxOvernightRate={draftTerms.buyerMaxOvernightRate}
              settlementCurrency={form.settlementCurrency}
              quoteFee={quoteFee}
            />
          </CollapsibleSection>

          <CollapsibleSection
            title="模块四：履约责任与协商规则"
            open={expanded.responsibility}
            onToggle={() => setExpanded((prev) => ({ ...prev, responsibility: !prev.responsibility }))}
          >
            <div className="space-y-5">
              <div className="space-y-3 rounded-xl border border-border/70 bg-secondary/10 p-4">
                <div className="text-base font-semibold text-foreground">
                  4.1 买方资金责任{form.contractStructure === 'option' ? '（买方固定）' : '（可协商）'}
                </div>
                {form.contractStructure === 'option' ? (
                  <div className="buyer-rfq-mobile-grid-2 grid gap-4 md:grid-cols-2">
                    <ReadonlyUnitField label="买方初始保证金率" value="无" unit="%" />
                    <ReadonlyUnitField label="买方追保时限" value="无" unit="小时" />
                    <ReadonlyUnitField label="买方单次最低追加保证金率" value="无" unit="%" />
                    <ReadonlyUnitField label="买方追保触发线" value="无" unit="%" />
                    <ReadonlyUnitField label="买方强平触发线" value="无" unit="%" />
                  </div>
                ) : (
                  <div className="buyer-rfq-mobile-grid-2 grid gap-4 md:grid-cols-2">
                    <PercentInput label="买方初始保证金率" value={form.buyerMarginRate} error={fieldErrors.buyerMarginRate} onChange={(value) => setField('buyerMarginRate', value)} onBlur={(value) => setField('buyerMarginRate', clampPercent(value))} />
                    <NumberUnitInput label="买方追保时限" value={draftTerms.buyerMarginCallHours} unit="小时" onChange={(value) => setDraftTerm('buyerMarginCallHours', value)} />
                    <PercentInput label="买方单次最低追加保证金率" value={draftTerms.buyerAdditionalMarginRate} onChange={(value) => setDraftTerm('buyerAdditionalMarginRate', value)} />
                    <PercentInput label="买方追保触发线" value={form.buyerMaintenanceMarginRate} error={fieldErrors.buyerMaintenanceMarginRate} onChange={(value) => setField('buyerMaintenanceMarginRate', value)} onBlur={(value) => setField('buyerMaintenanceMarginRate', clampPercent(value))} />
                    <PercentInput label="买方强平触发线" value={form.buyerLiquidationMarginRate} error={fieldErrors.buyerLiquidationMarginRate} onChange={(value) => setField('buyerLiquidationMarginRate', value)} onBlur={(value) => setField('buyerLiquidationMarginRate', clampPercent(value))} />
                  </div>
                )}
              </div>

              <div className="space-y-3 rounded-xl border border-border/70 bg-secondary/10 p-4">
                <div className="text-base font-semibold text-foreground">4.2 卖方接单范围与履约要求（可协商）</div>
                <FormField label="卖方接单范围">
                  <NstSelect value={form.sellerType} onChange={(value) => setField('sellerType', value as SellerType)} options={[{ value: 'openSeat', label: '开放+席位' }, { value: 'open', label: '开放卖方' }, { value: 'seat', label: '席位卖方' }, { value: 'designated', label: '指定卖方' }]} />
                </FormField>
                {form.sellerType === 'seat' ? <SeatSellerNotice /> : null}
                {form.sellerType === 'designated' ? (
                  <div className="rounded-xl border border-primary/35 bg-primary/5 p-4">
                    <FormField label="指定卖方钱包地址">
                      <input className="nst-input" placeholder="0x..." value={form.designatedSeller} onChange={(e) => setField('designatedSeller', e.target.value)} />
                    </FormField>
                    <p className="mt-2 text-xs leading-5 text-primary">该询价仅向此地址展示，且只有此地址可以提交报价。</p>
                  </div>
                ) : null}
                {form.sellerType !== 'seat' ? (
                  <div className="buyer-rfq-mobile-grid-2 grid gap-4 md:grid-cols-2">
                    <PercentInput label="最低卖方初始保证金率" value={form.minMarginRate} onChange={(value) => setField('minMarginRate', value)} onBlur={(value) => setField('minMarginRate', clampPercent(value, MIN_SELLER_MARGIN_RATE_PERCENT, MAX_SELLER_MARGIN_RATE_PERCENT))} />
                    <NumberUnitInput label="卖方追保时限" value={form.marginCallDeadline} unit="小时" onChange={(value) => setField('marginCallDeadline', value)} onBlur={(value) => setField('marginCallDeadline', clampInt(value, MIN_MARGIN_CALL_DEADLINE_HOURS, MAX_MARGIN_CALL_DEADLINE_HOURS))} />
                    <PercentInput label="卖方单次最低追加保证金率" value={draftTerms.sellerAdditionalMarginRate} onChange={(value) => setDraftTerm('sellerAdditionalMarginRate', value)} />
                    <PercentInput label="卖方追保触发线" value={draftTerms.sellerMarginBurnLine} error={fieldErrors.sellerMarginBurnLine} onChange={(value) => setDraftTerm('sellerMarginBurnLine', value)} />
                    <PercentInput label="卖方强平触发线" value={draftTerms.sellerStopLossLine} error={fieldErrors.sellerStopLossLine} onChange={(value) => setDraftTerm('sellerStopLossLine', value)} />
                  </div>
                ) : null}
              </div>

              <div className="space-y-3 rounded-xl border border-border/70 bg-secondary/10 p-4">
                <div className="text-base font-semibold text-foreground">4.3 执行规则（可协商）</div>
                <div className="buyer-rfq-mobile-grid-2 grid gap-4 md:grid-cols-3">
                  <FormField label="提前行权">
                    <NstSelect value={form.exerciseDelay} onChange={(value) => setField('exerciseDelay', value)} options={[0, 1, 2, 3, 4, 5].map((day) => ({ value: day, label: `T+${day}` }))} />
                  </FormField>
                  <FormField label="喂价规则">
                    <NstSelect value={form.feedRule} onChange={(value) => setField('feedRule', value)} options={FEED_RULE_OPTIONS} />
                  </FormField>
                  <NumberUnitInput label="仲裁窗口" value={form.arbitrationWindow} unit="小时" onChange={(value) => setField('arbitrationWindow', value)} onBlur={(value) => setField('arbitrationWindow', clampInt(value, MIN_ARBITRATION_WINDOW_HOURS, MAX_ARBITRATION_WINDOW_HOURS))} />
                  <FormField label="强平规则">
                    <NstSelect value={form.liquidationRule} onChange={(value) => setField('liquidationRule', value as LiquidationRule)} options={[{ value: 'strict', label: '接受强平' }, { value: 'none', label: '不接受强平' }]} />
                  </FormField>
                  {form.liquidationRule === 'strict' ? (
                    <>
                      <FormField label="连续天数">
                        <NstSelect value={form.consecutiveDays} onChange={(value) => setField('consecutiveDays', value)} options={[1, 2, 3, 4, 5].map((day) => ({ value: day, label: `${day}天` }))} />
                      </FormField>
                      <FormField label="浮动比例">
                        <NstSelect value={form.dailyLimitPercent} onChange={(value) => setField('dailyLimitPercent', value)} options={[0, 10, 20, 30, 50].map((percent) => ({ value: percent, label: `${percent}%` }))} />
                      </FormField>
                    </>
                  ) : null}
                </div>
                {isStockAsset ? <DividendNoAdjustmentConsent checked={dividendNoAdjustmentConfirmed} onChange={setDividendNoAdjustmentConfirmed} /> : null}
              </div>
            </div>
          </CollapsibleSection>

          <CollapsibleSection
            title="模块五：询价订单确认"
            open={expanded.feeTerms}
            onToggle={() => setExpanded((prev) => ({ ...prev, feeTerms: !prev.feeTerms }))}
          >
            <RiskSettlementSummary
              form={form}
              buyerMaxProfitShareRate={draftTerms.buyerMaxProfitShareRate}
              buyerMaxOvernightRate={draftTerms.buyerMaxOvernightRate}
              expiryDays={expiryDays}
              premiumCap={premiumCap}
              buyerMarginAmount={buyerMarginAmount}
              maxOvernightInterest={maxOvernightInterest}
              protocolFee={protocolFee}
              quoteFee={quoteFee}
              previewTotalBudget={previewTotalBudget}
            />
          </CollapsibleSection>

          <CollapsibleSection
            title="模块六：提交确认"
            open={expanded.settlement}
            onToggle={() => setExpanded((prev) => ({ ...prev, settlement: !prev.settlement }))}
          >
            <div className="space-y-5">
              <label className="flex items-start gap-3 rounded-xl border border-border/70 bg-secondary/15 p-4 text-sm text-muted-foreground">
                <input type="checkbox" className="mt-1" checked={termsConfirmed} onChange={(event) => setTermsConfirmed(event.target.checked)} />
                <span>我已确认标的信息、合约参数、履约责任、报价条款、费用与结算、风险与结算规则。</span>
              </label>
              {draftNotice ? <div className="rounded-xl border border-primary/25 bg-primary/10 px-4 py-3 text-sm text-primary">{draftNotice}</div> : null}
              {(submitError || error) ? <div className="rounded-xl border border-destructive/25 bg-destructive/10 px-4 py-3 text-sm text-destructive">{submitError || error}</div> : null}
              <div className="grid gap-3 sm:grid-cols-2">
                <ActionButton className="w-full" variant="ghost" onClick={saveDraft}>保存草稿</ActionButton>
                <ActionButton className="w-full" onClick={requestPublishConfirmation} disabled={loading || !termsConfirmed}>{loading ? '提交中...' : '提交询价'}</ActionButton>
              </div>
            </div>
          </CollapsibleSection>
      </div>
        </div>

        <aside className="hidden xl:block">
          <InquiryOrderSummary
            form={form}
            draftTerms={draftTerms}
            expiryDays={expiryDays}
            premiumCap={premiumCap}
            buyerMarginAmount={buyerMarginAmount}
            maxOvernightInterest={maxOvernightInterest}
            protocolFee={protocolFee}
            quoteFee={quoteFee}
            previewTotalBudget={previewTotalBudget}
          />
        </aside>
      </div>

      <BuyerRfqHelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
      <PublishConfirmModal
        open={publishConfirmOpen}
        loading={loading}
        contractStructure={form.contractStructure}
        currency={form.settlementCurrency || 'USDT'}
        notionalAmount={notionalAmount}
        maxPremiumRate={Number(form.maxPremiumRate || 0)}
        premiumCap={premiumCap}
        buyerMarginAmount={buyerMarginAmount}
        maxOvernightInterest={maxOvernightInterest}
        protocolFee={protocolFee}
        quoteFee={quoteFee}
        totalPayment={publishPaymentTotal}
        sellerType={form.sellerType}
        designatedSeller={form.designatedSeller.trim()}
        onConfirm={handleSubmit}
        onClose={() => setPublishConfirmOpen(false)}
      />

    </div>
  );
}

function BuyerRfqHelpModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/70 p-4 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div
        className="custom-scrollbar max-h-[86vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-border/80 bg-card p-5 shadow-2xl shadow-black/40"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border/70 pb-4">
          <div>
            <div className="flex items-center gap-2 text-lg font-semibold text-foreground">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-primary/40 bg-primary/10 text-sm text-primary">?</span>
              帮助中心
            </div>
            <p className="mt-1 text-sm text-muted-foreground">买方创建询价订单的操作说明和注意事项。</p>
          </div>
          <button type="button" className="rounded-lg border border-border bg-secondary/25 px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground" onClick={onClose}>
            关闭
          </button>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <HelpSection
            title="填写顺序"
            items={[
              '先选择合约结构，再填写标的、交易市场、资产类别和所属区域。',
              '使用市场预设卡片可以快速回填标的分类、市场和区域。',
              '设置名义本金、方向、期限和最高开仓费率后，右侧摘要会实时更新。',
            ]}
          />
          <HelpSection
            title="费用和资金口径"
            items={[
              '询价费在发布成功时立即扣除；最高开仓费、协议费和买方初始保证金在发布时暂时锁定。',
              '取消询价或询价过期释放后，暂时锁定的资金原路退回，询价费不退。',
              '隔夜利息不在发布时锁定，成交后按实际条款和持有天数结算。',
            ]}
          />
          <HelpSection
            title="提交前检查"
            items={[
              '确认结算币种为 USDT，并检查名义本金单位是否一致。',
              '指定卖方模式下必须填写有效 EVM 地址，且不能是当前买方钱包。',
              '差价结构和共赢结构需要检查保证金风控线是否满足强平线 < 维持线 < 初始保证金率。',
            ]}
          />
          <HelpSection
            title="订单发布后"
            items={[
              '提交成功后订单进入买方大厅，等待卖方提交报价。',
              '卖方报价可能调整费率、保证金和部分履约条款，成交前请在订单页确认。',
              '保存草稿只保存在当前浏览器，不会上链，也不会同步到其他设备。',
            ]}
          />
        </div>

        <div className="mt-5 rounded-xl border border-amber-400/25 bg-amber-400/10 px-4 py-3 text-sm leading-6 text-amber-100">
          注意：页面金额为预估展示，钱包签名和链上交易才会产生真实订单；提交前请检查钱包网络、金额、期限和条款是否正确。
        </div>
      </div>
    </div>
  );
}

function HelpSection({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="rounded-xl border border-border/70 bg-secondary/15 p-4">
      <div className="text-sm font-semibold text-foreground">{title}</div>
      <ul className="mt-3 space-y-2 text-sm leading-6 text-muted-foreground">
        {items.map((item) => (
          <li key={item} className="flex gap-2">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PublishConfirmModal({
  open,
  loading,
  contractStructure,
  currency,
  notionalAmount,
  maxPremiumRate,
  premiumCap,
  buyerMarginAmount,
  maxOvernightInterest,
  protocolFee,
  quoteFee,
  totalPayment,
  sellerType,
  designatedSeller,
  onConfirm,
  onClose,
}: {
  open: boolean;
  loading: boolean;
  contractStructure: ContractStructure;
  currency: string;
  notionalAmount: number;
  maxPremiumRate: number;
  premiumCap: number;
  buyerMarginAmount: number;
  maxOvernightInterest: number;
  protocolFee: number;
  quoteFee: number;
  totalPayment: number;
  sellerType: SellerType;
  designatedSeller: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const [confirmed, setConfirmed] = useState(false);

  useEffect(() => {
    if (open) setConfirmed(false);
  }, [open]);

  if (!open) return null;
  const formatMoney = (value: number) => `${value.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${currency}`;
  const formatNumber = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 2 });
  const formatRate = (value: number) => `${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;
  const isOverviewConfirmStructure = contractStructure === 'option' || contractStructure === 'winwin' || contractStructure === 'spread';

  if (isOverviewConfirmStructure) {
    const marginLine = contractStructure === 'option'
      ? '无需支付'
      : `${formatNumber(notionalAmount)} × ${formatRate(Number.isFinite(buyerMarginAmount / notionalAmount * 100) ? buyerMarginAmount / notionalAmount * 100 : 0)} = ${formatMoney(buyerMarginAmount)}`;

    return (
      <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/70 p-4 backdrop-blur-sm sm:items-center" onClick={loading ? undefined : onClose}>
        <div
          className="custom-scrollbar relative max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl border border-border/80 bg-card p-5 shadow-2xl shadow-black/40"
          onClick={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            className="absolute right-4 top-4 text-lg leading-none text-muted-foreground hover:text-foreground"
            onClick={onClose}
            disabled={loading}
            aria-label="关闭"
          >
            ×
          </button>

          <div className="text-center text-lg font-semibold text-foreground">确认发布询价订单</div>
          <p className="mt-2 text-xs leading-5 text-muted-foreground">
            请确认已核对本次询价信息，发布后将按以下流程推进：
          </p>

          <div className="mt-3 rounded-lg border border-primary/25 bg-primary/5 px-4 py-3 text-xs leading-6 text-muted-foreground">
            <div className="flex gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
              <span>提交询价后将进入 <span className="text-blue-300">买方大厅</span>，等待卖方报价；可在「我的订单－询价中」查看。</span>
            </div>
            <div className="flex gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
              <span>询价有效期为 <span className="text-blue-300">60 分钟</span>；</span>
            </div>
            <div className="flex gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
              <span>有卖方报价后，您可在报价列表中查看并选择接受或拒绝；</span>
            </div>
            <div className="flex gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
              <span>接受报价后进入初始喂价，Feed 回传价格并由卖方确认后才正式成交；</span>
            </div>
            <div className="flex gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
              <span>在订单成交前，您可随时 <span className="text-amber-300">取消询价订单</span>。</span>
            </div>
            {sellerType === 'designated' ? (
              <div className="flex gap-2">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                <span className="break-all">本询价仅向指定卖方 <span className="text-primary">{designatedSeller}</span> 展示并开放报价。</span>
              </div>
            ) : null}
          </div>

          <div className="mt-4 flex items-center justify-between gap-3">
            <div className="text-sm font-semibold text-foreground">钱包授权与资金处理</div>
            <span className="rounded-md border border-primary/30 bg-primary/10 px-2 py-1 text-xs text-primary">{structureLabel[contractStructure]}</span>
          </div>

          <div className="mt-2 rounded-lg border border-border/80 bg-secondary/10 p-4 text-xs">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-amber-300">立即扣除</div>
              <ConfirmPaymentLine label="询价费（发布成功即扣除，不退）" value={formatMoney(quoteFee)} />
              <div className="border-t border-border/70 pt-2 text-xs font-semibold text-blue-300">暂时锁定</div>
              <ConfirmPaymentLine label="最高开仓费上限" value={`${formatNumber(notionalAmount)} × ${formatRate(maxPremiumRate)} = ${formatMoney(premiumCap)}`} />
              {contractStructure !== 'option' ? <ConfirmPaymentLine label="买方初始保证金" value={marginLine} /> : null}
              <ConfirmPaymentLine label="协议费预留" value={`${formatNumber(notionalAmount)} × 0.1% = ${formatMoney(protocolFee)}`} />
              {contractStructure === 'spread' ? <ConfirmPaymentLine label="隔夜利息（本次不锁定）" value={`预计上限 ${formatMoney(maxOvernightInterest)}，成交后按实际持有天数结算`} /> : null}
              <ConfirmPaymentLine label="接单范围" value={sellerType === 'designated' ? `指定卖方 ${designatedSeller}` : sellerType === 'seat' ? '席位卖方' : sellerType === 'open' ? '开放卖方' : '开放+席位'} />
              <div className="border-t border-border/70 pt-2">
                <ConfirmPaymentLine label="本次实际需准备" value={formatMoney(totalPayment)} strong />
              </div>
            </div>
          </div>

          <div className="mt-3 space-y-1 rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-xs leading-5 text-muted-foreground">
            <div><span className="font-semibold text-primary">发布：</span>首次使用时先完成一次 USDT 可复用授权；授权额度不是支出，本次仅按上方金额扣费和锁定。</div>
            <div><span className="font-semibold text-primary">取消或过期：</span>最高开仓费、协议费预留和买方初始保证金全部释放；询价费不退。</div>
            <div><span className="font-semibold text-primary">正式成交：</span>按卖方实际报价结转开仓费，多锁部分释放；协议费转为实际费用；买方保证金继续作为持仓保证金锁定。</div>
          </div>

          <label className="mt-3 flex cursor-pointer items-start gap-2 text-xs leading-5 text-muted-foreground">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 rounded border-border bg-background accent-primary"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
              disabled={loading}
            />
            <span>我已确认以上内容，并确认发布询价订单。</span>
          </label>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <ActionButton variant="ghost" className="w-full" onClick={onClose} disabled={loading}>
              返回修改
            </ActionButton>
            <ActionButton className="w-full" onClick={onConfirm} disabled={loading || !confirmed}>
              {loading ? '钱包确认中...' : '确认并发布'}
            </ActionButton>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/70 p-4 backdrop-blur-sm sm:items-center" onClick={loading ? undefined : onClose}>
      <div
        className="w-full max-w-lg rounded-2xl border border-border/80 bg-card p-5 shadow-2xl shadow-black/40"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="border-b border-border/70 pb-4">
          <div className="text-lg font-semibold text-foreground">确认发布询价订单</div>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            提交询价后将进入买方大厅，等待卖方报价；可在「我的订单－询价中」查看。请确认标的、金额、期限、费用和结算规则无误后再发布。
          </p>
        </div>

        <div className="mt-4 rounded-xl border border-amber-400/25 bg-amber-400/10 px-4 py-3 text-sm leading-6 text-amber-100">
          提交链上交易后不能像草稿一样直接修改；如发现参数不对，请选择“返回检查”。
        </div>

        <div className="mt-4 rounded-xl border border-primary/25 bg-primary/5 p-4 text-sm">
          <div className="font-semibold text-foreground">本次钱包将授权并扣除</div>
          <div className="mt-3 space-y-2">
            <ConfirmPaymentLine label="接单范围" value={sellerType === 'designated' ? `指定卖方 ${designatedSeller}` : sellerType === 'seat' ? '席位卖方' : sellerType === 'open' ? '开放卖方' : '开放+席位'} />
            <ConfirmPaymentLine label="最高开仓/持仓费锁定" value={formatMoney(premiumCap)} />
            <ConfirmPaymentLine label="买方保证金锁定" value={buyerMarginAmount > 0 ? formatMoney(buyerMarginAmount) : '无需支付'} />
            <ConfirmPaymentLine label="报价费" value={formatMoney(quoteFee)} />
            <div className="border-t border-border/70 pt-2">
              <ConfirmPaymentLine label="合计实际扣款" value={formatMoney(totalPayment)} strong />
            </div>
          </div>
          <p className="mt-3 text-xs leading-5 text-muted-foreground">
            首次使用时钱包会先弹出一次 USDT 可复用授权；授权额度不代表实际支出。本次实际扣除或锁定以上述合计金额为准，后续对同一合约操作通常只需确认一笔交易。
          </p>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <ActionButton variant="ghost" className="w-full" onClick={onClose} disabled={loading}>
            返回检查
          </ActionButton>
          <ActionButton className="w-full" onClick={onConfirm} disabled={loading}>
            {loading ? '发布中...' : '确认发布'}
          </ActionButton>
        </div>
      </div>
    </div>
  );
}

function ConfirmPaymentLine({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className={strong ? 'text-base font-semibold text-primary' : 'font-semibold text-foreground'}>{value}</span>
    </div>
  );
}

function InquiryOrderSummary({
  form,
  draftTerms,
  expiryDays,
  premiumCap,
  buyerMarginAmount,
  maxOvernightInterest,
  protocolFee,
  quoteFee,
  previewTotalBudget,
}: {
  form: {
    underlyingName: string;
    underlyingCode: string;
    assetCategory: string;
    market: string;
    country: string;
    settlementCurrency: string;
    notionalUSDT: string;
    contractStructure: ContractStructure;
    direction: Direction;
    startDate: string;
    endDate: string;
    maxPremiumRate: string;
    buyerMarginRate: string;
    buyerMaintenanceMarginRate: string;
    buyerLiquidationMarginRate: string;
  };
  draftTerms: {
    buyerAdditionalMarginRate: string;
    buyerMarginCallHours: string;
  };
  expiryDays: number;
  premiumCap: number;
  buyerMarginAmount: number;
  maxOvernightInterest: number;
  protocolFee: number;
  quoteFee: number;
  previewTotalBudget: number;
}) {
  const currency = form.settlementCurrency || 'USDT';
  const directionLabel = form.direction === 'call' ? '标的上涨受益' : '标的下跌受益';
  const formatMoney = (value: number) => `${value.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${currency}`;
  const buyerResponsibilityRows = form.contractStructure === 'option'
    ? [
        ['买方初始保证金率', '无'],
        ['买方追保时限', '无'],
        ['买方单次最低追加保证金率', '无'],
        ['买方追保触发线', '无'],
        ['买方强平触发线', '无'],
      ]
    : [
        ['买方初始保证金率', `${form.buyerMarginRate || '0.00'}%`],
        ['买方追保时限', draftTerms.buyerMarginCallHours ? `${draftTerms.buyerMarginCallHours} 小时` : '--'],
        ['买方单次最低追加保证金率', `${draftTerms.buyerAdditionalMarginRate || '0.00'}%`],
        ['买方追保触发线', `${form.buyerMaintenanceMarginRate || '0.00'}%`],
        ['买方强平触发线', `${form.buyerLiquidationMarginRate || '0.00'}%`],
      ];

  return (
    <div className="sticky top-24 space-y-3 rounded-2xl border border-border/80 bg-card/75 p-4 shadow-2xl shadow-black/20 backdrop-blur">
      <div className="border-b border-border/70 pb-3">
        <div className="text-base font-semibold text-foreground">询价订单摘要</div>
        <div className="mt-1 text-xs text-muted-foreground">随左侧参数实时更新</div>
      </div>

      <div className="space-y-2 rounded-xl border border-primary/25 bg-primary/5 p-3 text-sm">
        <SummaryLine label="合约结构" value={structureLabel[form.contractStructure]} strong />
        <SummaryLine label="标的" value={`${form.underlyingName || '--'} / ${form.underlyingCode || '--'}`} />
        <SummaryLine label="资产类别" value={form.assetCategory || '--'} />
        <SummaryLine label="交易市场" value={form.market || '--'} />
        <SummaryLine label="所属区域" value={form.country || '--'} />
        <SummaryLine label="名义本金" value={formatMoney(Number(form.notionalUSDT || 0))} strong />
        <SummaryLine label="合约期限" value={`${expiryDays} 天`} />
        <SummaryLine label="起止日期" value={`${form.startDate} ~ ${form.endDate}`} />
        <SummaryLine label="预收益方向" value={directionLabel} strong />
      </div>

      <div className="space-y-2 rounded-xl border border-border/70 bg-secondary/15 p-3 text-sm">
        <div className="mb-2 text-xs font-semibold text-muted-foreground">买方资金责任</div>
        {buyerResponsibilityRows.map(([label, value]) => (
          <SummaryLine key={label} label={label} value={value} />
        ))}
      </div>

      <div className="space-y-2 rounded-xl border border-border/70 bg-secondary/15 p-3 text-sm">
        <div className="mb-2 text-xs font-semibold text-muted-foreground">预估费用上限</div>
        <SummaryLine label="最高开仓/持仓费" value={formatMoney(premiumCap)} helper={`${form.maxPremiumRate || '0.00'}% 上限`} />
        <SummaryLine label="保证金" value={form.contractStructure === 'option' ? '无需支付' : formatMoney(buyerMarginAmount)} helper={form.contractStructure === 'option' ? '期权结构买方固定' : `${form.buyerMarginRate || '0.00'}%`} />
        <SummaryLine
          label="最高隔夜利息"
          value={formatMoney(maxOvernightInterest)}
          helper={form.contractStructure === 'spread' ? '按最高日费率 × 天数预估' : '当前结构不计隔夜利息'}
        />
        <SummaryLine label="协议收费" value={formatMoney(protocolFee)} helper="名义本金 × 0.1%" />
        <SummaryLine label="报价费" value={formatMoney(quoteFee)} helper="平台报价费用" />
        <div className="mt-3 border-t border-border/70 pt-3">
          <SummaryLine label="最高需准备" value={formatMoney(previewTotalBudget)} strong />
        </div>
      </div>

      <div className="rounded-xl border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-xs leading-5 text-amber-100">
        当前为前端预估口径，最终扣款与结算以链上成交和结算执行结果为准。
      </div>
    </div>
  );
}

function SummaryLine({ label, value, helper, strong = false }: { label: string; value: string; helper?: string; strong?: boolean }) {
  return (
    <div className="grid gap-1 border-b border-border/50 py-2 last:border-b-0">
      <div className="flex items-start justify-between gap-3">
        <span className="shrink-0 text-muted-foreground">{label}</span>
        <span className={['min-w-0 text-right leading-5 break-words', strong ? 'font-semibold text-primary' : 'font-medium text-foreground'].join(' ')}>
          {value}
        </span>
      </div>
      {helper ? <div className="text-right text-[11px] leading-4 text-muted-foreground">{helper}</div> : null}
    </div>
  );
}

function SeatSellerNotice() {
  return (
    <div className="rounded-xl border border-cyan-400/25 bg-cyan-400/10 p-4 text-sm leading-6 text-cyan-100">
      席位卖方为信用卖方，本询价不要求填写卖方保证金参数。席位卖方需满足平台席位准入、信用额度和协议履约规则。
    </div>
  );
}

function BuyerFeeConfirmation({
  contractStructure,
  maxPremiumRate,
  buyerMaxProfitShareRate,
  buyerMaxOvernightRate,
  settlementCurrency,
  quoteFee,
}: {
  contractStructure: ContractStructure;
  maxPremiumRate: string;
  buyerMaxProfitShareRate: string;
  buyerMaxOvernightRate: string;
  settlementCurrency: string;
  quoteFee: number;
}) {
  const feeCards = [
    { label: '买方最高接受开仓费率', value: `${maxPremiumRate || '0.00'}%`, synced: true },
    { label: '最终成交开仓费率', value: '待卖方报价' },
  ];

  if (contractStructure === 'winwin') {
    feeCards.push(
      { label: '买方最高接受盈利分成', value: `${buyerMaxProfitShareRate || '0.00'}%`, synced: true },
      { label: '最终成交盈利分成', value: '待卖方报价' },
    );
  } else if (contractStructure === 'spread') {
    feeCards.push(
      { label: '买方最高接受隔夜利率', value: `${buyerMaxOvernightRate || '0.00'}%/天`, synced: true },
      { label: '最终成交隔夜利率', value: '待卖方报价' },
    );
  }

  feeCards.push(
    { label: '询价费', value: `${quoteFee.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${settlementCurrency || 'USDT'}` },
    { label: '协议费', value: '名义本金 × 0.1%' },
  );

  const note = contractStructure === 'option'
    ? '期权结构仅收取开仓费率，不涉及隔夜利息和盈利分成。'
    : contractStructure === 'winwin'
      ? '共赢结构除开仓费外，还会按照最终成交条款计算盈利分成。'
      : '差价结构除开仓费外，还会按最终成交时间计算隔夜利息。';

  return (
    <div className="buyer-fee-confirm space-y-4">
      <div className="buyer-fee-notice rounded-xl border border-primary/25 bg-primary/10 px-4 py-3 text-sm leading-6 text-primary">
        你设置的是最高可接受条件，最终成交费率需等待卖方报价，并由你确认后生效。
      </div>
      <div className="buyer-fee-grid grid gap-3 sm:grid-cols-2">
        {feeCards.map((card) => (
          <BuyerFeeCard key={card.label} label={card.label} value={card.value} synced={card.synced} />
        ))}
      </div>
      <div className="buyer-fee-note rounded-xl border border-primary/25 bg-primary/10 px-4 py-3 text-sm font-medium leading-6 text-primary">
        {note}
      </div>
    </div>
  );
}

function BuyerFeeCard({ label, value, synced = false }: { label: string; value: string; synced?: boolean }) {
  return (
    <div className={`buyer-fee-card rounded-xl border p-4 ${synced ? 'border-primary/25 bg-primary/8' : 'border-border/70 bg-secondary/15'}`}>
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className={`mt-4 text-2xl font-bold leading-tight ${synced ? 'text-primary' : 'text-foreground'}`}>{value}</div>
      {synced ? <div className="mt-4 inline-flex rounded-full border border-primary/25 bg-primary/15 px-3 py-1 text-xs font-semibold text-primary">已同步</div> : null}
    </div>
  );
}

function ReadonlyUnitField({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <FormField label={label}>
      <div className="flex overflow-hidden rounded-xl border border-input bg-background">
        <div className="min-w-0 flex-1 px-4 py-2 text-sm font-semibold text-foreground">{value}</div>
        <span className="flex h-11 w-14 items-center justify-center border-l border-border/70 text-sm text-muted-foreground">{unit}</span>
      </div>
    </FormField>
  );
}

function PercentInput({
  label,
  value,
  onChange,
  onBlur,
  disabled = false,
  error,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: (value: string) => void;
  disabled?: boolean;
  error?: string;
}) {
  return (
    <FormField label={label} error={error}>
      <div className={`flex overflow-hidden rounded-xl border bg-background ${error ? 'border-destructive/60' : 'border-input'}`}>
        <input
          className="min-w-0 flex-1 bg-transparent px-4 py-2 text-sm text-foreground outline-none disabled:opacity-50"
          inputMode="decimal"
          value={value}
          disabled={disabled}
          placeholder="请输入"
          aria-invalid={Boolean(error)}
          onChange={(event) => onChange(event.target.value)}
          onBlur={(event) => onBlur?.(event.target.value)}
        />
        <span className="flex h-11 w-12 items-center justify-center border-l border-border/70 text-sm text-muted-foreground">%</span>
      </div>
    </FormField>
  );
}

function NumberUnitInput({
  label,
  value,
  unit,
  onChange,
  onBlur,
}: {
  label: string;
  value: string;
  unit: string;
  onChange: (value: string) => void;
  onBlur?: (value: string) => void;
}) {
  return (
    <FormField label={label}>
      <div className="flex overflow-hidden rounded-xl border border-input bg-background">
        <input
          className="min-w-0 flex-1 bg-transparent px-4 py-2 text-sm text-foreground outline-none"
          inputMode="numeric"
          value={value}
          placeholder="请输入"
          onChange={(event) => onChange(event.target.value)}
          onBlur={(event) => onBlur?.(event.target.value)}
        />
        <span className="flex h-11 w-14 items-center justify-center border-l border-border/70 text-sm text-muted-foreground">{unit}</span>
      </div>
    </FormField>
  );
}

function RiskSettlementSummary({
  form,
  buyerMaxProfitShareRate,
  buyerMaxOvernightRate,
  expiryDays,
  premiumCap,
  buyerMarginAmount,
  maxOvernightInterest,
  protocolFee,
  quoteFee,
  previewTotalBudget,
}: {
  form: {
    underlyingName: string;
    underlyingCode: string;
    settlementCurrency: string;
    notionalUSDT: string;
    contractStructure: ContractStructure;
    direction: Direction;
    sellerType: SellerType;
    designatedSeller: string;
    startDate: string;
    endDate: string;
    maxPremiumRate: string;
    buyerMarginRate: string;
    minMarginRate: string;
    exerciseDelay: string;
    feedRule: string;
    liquidationRule: LiquidationRule;
  };
  buyerMaxProfitShareRate: string;
  buyerMaxOvernightRate: string;
  expiryDays: number;
  premiumCap: number;
  buyerMarginAmount: number;
  maxOvernightInterest: number;
  protocolFee: number;
  quoteFee: number;
  previewTotalBudget: number;
}) {
  const sellerLabel = form.sellerType === 'seat' ? '席位卖方' : form.sellerType === 'designated' ? '指定卖方' : form.sellerType === 'open' ? '开放卖方' : '开放+席位';
  const directionLabel = form.direction === 'call' ? '买入看涨' : '买入看跌';
  const ruleLabel = form.liquidationRule === 'strict' ? '接受强平' : '不接受强平';
  const feedLabel = getFeedRuleLabel(form.feedRule);
  const currency = form.settlementCurrency || 'USDT';
  const formatMoney = (value: number) => `${value.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${currency}`;
  const formatNumber = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 2 });
  const optionRequiredAmount = premiumCap + protocolFee + quoteFee;
  const winwinRequiredAmount = premiumCap + buyerMarginAmount + protocolFee + quoteFee;
  const spreadRequiredAmount = premiumCap + buyerMarginAmount + protocolFee + quoteFee;

  if (form.contractStructure === 'option') {
    return (
      <div className="buyer-rfq-order-summary rounded-xl border border-border/70 bg-[#0b1420] p-4 text-sm">
        <div className="buyer-rfq-summary-grid grid grid-cols-2 overflow-hidden rounded-lg border border-border/70 sm:grid-cols-2">
          <ModuleSixField label="标的名称" value={form.underlyingName || '--'} />
          <ModuleSixField label="标的代码" value={form.underlyingCode || '--'} />
          <ModuleSixField label="合约结构" value={structureLabel[form.contractStructure]} />
          <ModuleSixField label="方向" value={directionLabel} />
          <ModuleSixField label="名义本金" value={`${Number(form.notionalUSDT || 0).toLocaleString()} ${currency}`} />
          <ModuleSixField label="结算币种" value={currency} />
          <ModuleSixField label="合约期限" value={`${expiryDays}天（${form.startDate} ~ ${form.endDate}）`} className="col-span-2" />
          <ModuleSixField label="买方最高开仓费率" value={`${form.maxPremiumRate || '0.00'}%（已同步）`} highlight />
          <ModuleSixField label="卖方初始保证金率" value={`${form.minMarginRate || '0.00'}%`} />
          <ModuleSixField label="卖方类型" value={sellerLabel} />
          {form.sellerType === 'designated' ? <ModuleSixField label="指定卖方地址" value={form.designatedSeller || '--'} className="col-span-2" /> : null}
          <ModuleSixField label="执行规则" value={`提前行权 T+${form.exerciseDelay} / ${feedLabel} / ${ruleLabel}`} />
        </div>

        <div className="mt-3 text-sm font-semibold text-blue-300">费用总览</div>
        <div className="mt-2 overflow-hidden rounded-lg border border-border/70 bg-secondary/10">
          <ModuleSixFeeRow label="最高开仓费（暂时锁定）" value={`${formatNumber(Number(form.notionalUSDT || 0))} × ${form.maxPremiumRate || '0.00'}% = ${formatMoney(premiumCap)}`} />
          <ModuleSixFeeRow label="买方初始保证金" value="无需支付" />
          <ModuleSixFeeRow label="协议费（暂时锁定）" value={`${formatNumber(Number(form.notionalUSDT || 0))} × 0.1% = ${formatMoney(protocolFee)}`} />
          <ModuleSixFeeRow label="询价费（立即扣除）" value={formatMoney(quoteFee)} />
        </div>

        <div className="mt-3 rounded-lg border border-primary/40 bg-primary/10 p-4">
          <div className="flex items-center justify-between gap-4">
            <div className="text-base font-semibold text-foreground">发布资金上限</div>
            <div className="text-2xl font-bold text-primary">{formatMoney(optionRequiredAmount)}</div>
          </div>
          <div className="mt-2 text-xs leading-5 text-muted-foreground">
            最高开仓费 {formatMoney(premiumCap)} + 协议费 {formatMoney(protocolFee)} + 询价费 {formatMoney(quoteFee)}
          </div>
        </div>
        <BuyerFundingNotice />
      </div>
    );
  }

  if (form.contractStructure === 'winwin') {
    return (
      <div className="buyer-rfq-order-summary rounded-xl border border-border/70 bg-[#0b1420] p-4 text-sm">
        <div className="buyer-rfq-summary-grid grid grid-cols-2 overflow-hidden rounded-lg border border-border/70 sm:grid-cols-2">
          <ModuleSixField label="标的名称" value={form.underlyingName || '--'} />
          <ModuleSixField label="标的代码" value={form.underlyingCode || '--'} />
          <ModuleSixField label="合约结构" value={structureLabel[form.contractStructure]} />
          <ModuleSixField label="方向" value={directionLabel} />
          <ModuleSixField label="名义本金" value={`${Number(form.notionalUSDT || 0).toLocaleString()} ${currency}`} />
          <ModuleSixField label="结算币种" value={currency} />
          <ModuleSixField label="合约期限" value={`${expiryDays}天（${form.startDate} ~ ${form.endDate}）`} className="col-span-2" />
          <ModuleSixField label="买方最高开仓费率" value={`${form.maxPremiumRate || '0.00'}%（已同步）`} highlight />
          <ModuleSixField label="买方最高可接受分成比例" value={`${buyerMaxProfitShareRate || '0.00'}%（已同步）`} highlight />
          <ModuleSixField label="买方初始保证金率" value={`${form.buyerMarginRate || '0.00'}%`} />
          <ModuleSixField label="卖方初始保证金率" value={`${form.minMarginRate || '0.00'}%`} />
          <ModuleSixField label="卖方类型" value={sellerLabel} />
          {form.sellerType === 'designated' ? <ModuleSixField label="指定卖方地址" value={form.designatedSeller || '--'} className="col-span-2" /> : null}
          <ModuleSixField label="执行规则" value={`提前行权 T+${form.exerciseDelay} / ${feedLabel} / ${ruleLabel}`} />
        </div>

        <div className="mt-3 text-sm font-semibold text-blue-300">费用总览</div>
        <div className="mt-2 overflow-hidden rounded-lg border border-border/70 bg-secondary/10">
          <ModuleSixFeeRow label="最高开仓费（暂时锁定）" value={`${formatNumber(Number(form.notionalUSDT || 0))} × ${form.maxPremiumRate || '0.00'}% = ${formatMoney(premiumCap)}`} />
          <ModuleSixFeeRow label="买方初始保证金（暂时锁定）" value={`${formatNumber(Number(form.notionalUSDT || 0))} × ${form.buyerMarginRate || '0.00'}% = ${formatMoney(buyerMarginAmount)}`} />
          <ModuleSixFeeRow label="协议费（暂时锁定）" value={`${formatNumber(Number(form.notionalUSDT || 0))} × 0.1% = ${formatMoney(protocolFee)}`} />
          <ModuleSixFeeRow label="询价费（立即扣除）" value={formatMoney(quoteFee)} />
        </div>

        <div className="mt-3 rounded-lg border border-primary/40 bg-primary/10 p-4">
          <div className="flex items-center justify-between gap-4">
            <div className="text-base font-semibold text-foreground">发布资金上限</div>
            <div className="text-2xl font-bold text-primary">{formatMoney(winwinRequiredAmount)}</div>
          </div>
          <div className="mt-2 text-xs leading-5 text-muted-foreground">
            最高开仓费 {formatMoney(premiumCap)} + 买方初始保证金 {formatMoney(buyerMarginAmount)} + 协议费 {formatMoney(protocolFee)} + 询价费 {formatMoney(quoteFee)}
          </div>
        </div>
        <BuyerFundingNotice />
      </div>
    );
  }

  if (form.contractStructure === 'spread') {
    return (
      <div className="buyer-rfq-order-summary rounded-xl border border-border/70 bg-[#0b1420] p-4 text-sm">
        <div className="buyer-rfq-summary-grid grid grid-cols-2 overflow-hidden rounded-lg border border-border/70 sm:grid-cols-2">
          <ModuleSixField label="标的名称" value={form.underlyingName || '--'} />
          <ModuleSixField label="标的代码" value={form.underlyingCode || '--'} />
          <ModuleSixField label="合约结构" value={structureLabel[form.contractStructure]} />
          <ModuleSixField label="方向" value={directionLabel} />
          <ModuleSixField label="名义本金" value={`${Number(form.notionalUSDT || 0).toLocaleString()} ${currency}`} />
          <ModuleSixField label="结算币种" value={currency} />
          <ModuleSixField label="合约期限" value={`${expiryDays}天（${form.startDate} ~ ${form.endDate}）`} className="col-span-2" />
          <ModuleSixField label="买方最高开仓费率" value={`${form.maxPremiumRate || '0.00'}%（已同步）`} highlight />
          <ModuleSixField label="买方最高可接受隔夜利率" value={`${buyerMaxOvernightRate || '0.00'}%/天（已同步）`} highlight />
          <ModuleSixField label="买方初始保证金率" value={`${form.buyerMarginRate || '0.00'}%`} />
          <ModuleSixField label="卖方初始保证金率" value={`${form.minMarginRate || '0.00'}%`} />
          <ModuleSixField label="卖方类型" value={sellerLabel} />
          {form.sellerType === 'designated' ? <ModuleSixField label="指定卖方地址" value={form.designatedSeller || '--'} className="col-span-2" /> : null}
          <ModuleSixField label="执行规则" value={`提前行权 T+${form.exerciseDelay} / ${feedLabel} / ${ruleLabel}`} />
        </div>

        <div className="mt-3 text-sm font-semibold text-blue-300">费用总览</div>
        <div className="mt-2 overflow-hidden rounded-lg border border-border/70 bg-secondary/10">
          <ModuleSixFeeRow label="最高开仓费（暂时锁定）" value={`${formatNumber(Number(form.notionalUSDT || 0))} × ${form.maxPremiumRate || '0.00'}% = ${formatMoney(premiumCap)}`} />
          <ModuleSixFeeRow label="买方初始保证金（暂时锁定）" value={`${formatNumber(Number(form.notionalUSDT || 0))} × ${form.buyerMarginRate || '0.00'}% = ${formatMoney(buyerMarginAmount)}`} />
          <ModuleSixFeeRow label="隔夜利息（成交后结算，本次不锁定）" value={`${formatNumber(Number(form.notionalUSDT || 0))} × ${buyerMaxOvernightRate || '0.00'}% × ${expiryDays}天，预计上限 ${formatMoney(maxOvernightInterest)}`} />
          <ModuleSixFeeRow label="协议费（暂时锁定）" value={`${formatNumber(Number(form.notionalUSDT || 0))} × 0.1% = ${formatMoney(protocolFee)}`} />
          <ModuleSixFeeRow label="询价费（立即扣除）" value={formatMoney(quoteFee)} />
        </div>

        <div className="mt-3 rounded-lg border border-primary/40 bg-primary/10 p-4">
          <div className="flex items-center justify-between gap-4">
            <div className="text-base font-semibold text-foreground">发布资金上限</div>
            <div className="text-2xl font-bold text-primary">{formatMoney(spreadRequiredAmount)}</div>
          </div>
          <div className="mt-2 text-xs leading-5 text-muted-foreground">
            最高开仓费 {formatMoney(premiumCap)} + 买方初始保证金 {formatMoney(buyerMarginAmount)} + 协议费 {formatMoney(protocolFee)} + 询价费 {formatMoney(quoteFee)}
          </div>
        </div>
        <BuyerFundingNotice />
      </div>
    );
  }

  return (
    <div className="grid gap-4 rounded-xl border border-border/70 bg-secondary/10 p-4 md:grid-cols-2">
      <div className="space-y-2 text-sm">
        <Row label="合约结构" value={structureLabel[form.contractStructure]} />
        <Row label="方向" value={directionLabel} />
        <Row label="名义本金" value={`${Number(form.notionalUSDT || 0).toLocaleString()} ${form.settlementCurrency || 'USDT'}`} />
        <Row label="结算币种" value={form.settlementCurrency || 'USDT'} />
        <Row label="合约期限" value={`${expiryDays}天（${form.startDate} ~ ${form.endDate}）`} />
        <Row label="买方最高开仓费率" value={`${form.maxPremiumRate || '0.00'}%（已同步）`} />
      </div>
      <div className="space-y-2 text-sm">
        <Row label="卖方类型" value={sellerLabel} />
        {form.sellerType === 'designated' ? <Row label="指定卖方地址" value={form.designatedSeller || '--'} /> : null}
        <Row label="卖方保证金规则" value={form.sellerType === 'seat' ? '按平台信用规则参与' : `最低 ${form.minMarginRate}%`} />
        <Row label="执行规则" value={`提前行权 T+${form.exerciseDelay} / ${feedLabel} / ${ruleLabel}`} />
        <Row label="预计费率预算" value={formatMoney(premiumCap)} />
        <Row
          label="费用总览"
          value={`最高需准备 ${formatMoney(previewTotalBudget)}（开仓费 ${formatMoney(premiumCap)} + 保证金 ${formatMoney(buyerMarginAmount)} + 隔夜利息 ${formatMoney(maxOvernightInterest)} + 协议费 ${formatMoney(protocolFee)} + 平台费 ${formatMoney(quoteFee)}）`}
        />
      </div>
    </div>
  );
}

function BuyerFundingNotice() {
  return (
    <div className="mt-3 rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-xs leading-5 text-muted-foreground">
      询价费发布成功后立即扣除且不退；其余金额暂时锁定。取消或询价过期释放后，锁定资金原路退回；正式成交时，实际开仓费和协议费从锁定资金结转，多余开仓费释放，买方保证金继续锁定。
    </div>
  );
}

function ModuleSixField({ label, value, highlight = false, className = '' }: { label: string; value: string; highlight?: boolean; className?: string }) {
  return (
    <div className={`border-b border-r border-border/50 p-3 last:border-b-0 ${className}`}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={`mt-1 break-words text-sm font-semibold ${highlight ? 'text-primary' : 'text-foreground'}`}>{value}</div>
    </div>
  );
}

function ModuleSixFeeRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-border/50 px-3 py-2 last:border-b-0">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-right text-xs font-medium text-foreground">{value}</span>
    </div>
  );
}

function CollapsibleSection({
  title,
  open,
  onToggle,
  children,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <SectionCard
      className="buyer-rfq-section !overflow-visible"
      title={title}
      action={
        <button type="button" onClick={onToggle} className="rounded-md border border-border bg-secondary/25 px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground">
          {open ? '收起 ↑' : '展开 ↓'}
        </button>
      }
    >
      {open ? children : <div className="pt-5 text-sm text-muted-foreground">已收起，点击右上角展开。</div>}
    </SectionCard>
  );
}

function DatalistInput({
  id,
  value,
  options,
  placeholder,
  onChange,
}: {
  id: string;
  value: string;
  options: string[];
  placeholder?: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const filteredOptions = useMemo(() => {
    const keyword = value.trim().toLowerCase();
    if (!keyword) return options;
    const matched = options.filter((option) => option.toLowerCase().includes(keyword));
    return matched.length ? matched : options;
  }, [options, value]);

  return (
    <div className="relative">
      <input
        className="nst-input datalist-input pr-14"
        value={value}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
        }}
        placeholder={placeholder}
        aria-controls={id}
        aria-expanded={open}
        aria-autocomplete="list"
      />
      <button
        type="button"
        className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition hover:bg-secondary/50 hover:text-foreground"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setOpen((current) => !current)}
        aria-label="展开选项"
      >
        <svg
          className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <path d="M5 7.5 10 12.5 15 7.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open ? (
        <div
          id={id}
          role="listbox"
          className="custom-scrollbar absolute left-0 right-0 top-[calc(100%+6px)] z-40 max-h-56 overflow-y-auto rounded-xl border border-border/80 bg-[#080d16] p-1 shadow-2xl shadow-black/40"
        >
          {filteredOptions.map((option) => (
            <button
              key={option}
              type="button"
              role="option"
              aria-selected={option === value}
              className={[
                'block w-full rounded-lg px-3 py-2 text-left text-sm transition',
                option === value
                  ? 'bg-primary/15 text-primary'
                  : 'text-foreground hover:bg-secondary/60',
              ].join(' ')}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                onChange(option);
                setOpen(false);
              }}
            >
              {option}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return <div className="flex items-center justify-between gap-4"><span className="text-muted-foreground">{label}</span><span className={strong ? 'text-lg font-semibold text-primary' : 'font-medium text-foreground'}>{value}</span></div>;
}

export default CreateBuyerRFQ;
