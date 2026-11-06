import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';

import { ActionButton, EmptyState, FormField, LoadingState, PageHeader, SectionCard, StatusBadge } from '../components/UI';
import QuoteSubmissionConfirmModal from '../components/QuoteSubmissionConfirmModal';
import { useOptions, useWallet } from '../hooks';
import { useAlertDraft } from '../hooks/useAlertDraft';
import { usdtToNumber } from '../utils/transformers';
import { getPremiumRateLimitError, getQuoteSubmissionRoute } from '../utils/quoteRouting';
import { getMarketListingExpiresAt, isMarketListingExpired, MAX_QUOTES_PER_BUYER_RFQ } from '../utils/marketLifecycle';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const MAX_QUOTES_PER_RFQ = MAX_QUOTES_PER_BUYER_RFQ;

type RequoteFormState = Partial<{
  premiumRate: string;
  marginRate: string;
  overnightRateBp: string;
  profitShareRate: string;
  sellerAdditionalMarginRate: string;
  sellerMarginCallHours: string;
  sellerMaintenanceMarginRate: string;
  sellerLiquidationMarginRate: string;
}>;

const formatAddress = (address?: string) => {
  if (!address || address === ZERO_ADDRESS) return '--';
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
};

const structureName = (value?: number) => {
  if (Number(value) === 1) return '差价结构';
  if (Number(value) === 2) return '共赢结构';
  return '期权结构';
};

const directionName = (value?: string | number) => {
  const normalized = String(value ?? '').toUpperCase();
  if (normalized === '1' || normalized === 'PUT') return '看跌 Put';
  return '看涨 Call';
};

const formatRate = (bp?: number) => {
  const value = Number(bp || 0);
  if (!value) return '--';
  return `${(value / 100).toFixed(2)}%`;
};

const formatMoney = (value: number, suffix = 'USDT') =>
  `${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}${suffix ? ` ${suffix}` : ''}`;

const formatTokenAmount = (value: any) => `${usdtToNumber(value || 0n).toLocaleString(undefined, { maximumFractionDigits: 2 })} USDT`;

const formatDate = (timestamp?: number) =>
  timestamp ? new Date(timestamp * 1000).toLocaleDateString('zh-CN', { year: 'numeric', month: 'numeric', day: 'numeric' }) : '--';

const formatCountdown = (targetTimestamp?: number, nowTimestamp?: number) => {
  const remaining = Math.max(0, Number(targetTimestamp || 0) - Number(nowTimestamp || 0));
  if (!targetTimestamp || remaining <= 0) return '已到期';
  const displayRemaining = Math.min(remaining, 3600);
  const minutes = Math.floor(displayRemaining / 60);
  const seconds = Math.floor(displayRemaining % 60);
  return `${String(minutes).padStart(2, '0')}分${String(seconds).padStart(2, '0')}秒`;
};

const getPeriodDays = (order: any) => {
  const createdAt = Number(order?.createdAt || 0);
  const expiryTimestamp = Number(order?.expiryTimestamp || 0);
  if (!createdAt || !expiryTimestamp || expiryTimestamp <= createdAt) return undefined;
  return Math.ceil((expiryTimestamp - createdAt) / 86400);
};

const sanitizePercentInput = (value: string, decimals = 2) => {
  const normalized = value.replace(/[^\d.]/g, '');
  const [integer = '', ...fractionParts] = normalized.split('.');
  const fraction = fractionParts.join('').slice(0, decimals);
  if (normalized.includes('.')) return `${integer || '0'}.${fraction}`;
  return integer || '';
};

const clampPercentInput = (value: string, min = 0, max = 100) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return min.toFixed(2);
  return Math.min(max, Math.max(min, parsed)).toFixed(2);
};

const clampHoursInput = (value: string, min = 1, max = 24) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return String(min);
  return String(Math.min(max, Math.max(min, Math.round(parsed))));
};

const bpToPercentInput = (value?: number) => {
  const next = Number(value || 0);
  return next > 0 ? (next / 100).toFixed(2) : '';
};

const secondsToHoursInput = (value?: number, fallback = 12) => {
  const seconds = Number(value || 0);
  return String(Math.max(1, Math.round((seconds || fallback * 3600) / 3600)));
};

const feedRuleName = (value?: number | string) => (Number(value || 0) === 1 ? '跟量成交' : '市价成交');

const sellerTypeName = (value?: number | string) => {
  const next = Number(value || 0);
  if (next === 1) return '席位卖方';
  if (next === 2) return '指定卖方';
  return '开放+席位';
};

const quoteStatusText = (premiumRate: string, maxPremiumRate?: number) => {
  const premiumBp = Math.round(Number(premiumRate || 0) * 100);
  if (!premiumBp) return '编辑中';
  return premiumBp <= Number(maxPremiumRate || 0) ? '已同步' : '将转公开报价';
};

function hasActiveQuoteFromAccount(quotes: any[], account?: string | null, nowTimestamp = Math.floor(Date.now() / 1000)) {
  const seller = String(account || '').toLowerCase();
  if (!seller) return false;
  return quotes.some((quote) => {
    const quoteSeller = String(quote?.seller || '').toLowerCase();
    const expiresAt = Number(quote?.expiresAt || 0);
    return quoteSeller === seller && Number(quote?.status || 0) === 0 && (!expiresAt || nowTimestamp <= expiresAt);
  });
}

function getQuoteErrorMessage(err: any, order?: any) {
  const text = [err?.reason, err?.shortMessage, err?.message, err?.info?.error?.message].filter(Boolean).join(' ');
  if (/SellerAlreadyQuotedThisRFQ|0x3f612302/i.test(text)) {
    return '同一卖方对同一询价单只能保留一条有效报价。你已经提交过报价，请到“我的订单 - 报价中”查看、取消或等待该报价失效后再重新报价。';
  }
  if (/ActiveSellerOrderAlreadyExists|0x3f9ca604/i.test(text)) {
    return '你已经有同标的、同结构、同方向的有效卖方挂单。请先到“卖方大厅 / 我的订单”处理原挂单，再重新提交。';
  }
  if (/premium rate too high|PremiumRateTooHigh/i.test(text)) {
    const maxRate = order?.maxPremiumRate ? (Number(order.maxPremiumRate) / 100).toFixed(2) : undefined;
    return maxRate ? `期权费率不能超过买方设置的最高费率 ${maxRate}%。请调低后再提交。` : '期权费率不能超过买方设置的最高费率。';
  }
  if (/OvernightRateTooHigh|overnight rate/i.test(text)) {
    const maxRate = order?.buyerMaxOvernightRateBp ? (Number(order.buyerMaxOvernightRateBp) / 100).toFixed(2) : undefined;
    return maxRate ? `隔夜利息不能超过买方设置的最高隔夜利息 ${maxRate}%/天。` : '隔夜利息不能超过买方设置的最高隔夜利息。';
  }
  if (/MarginRateTooLow|margin rate/i.test(text)) {
    const minRate = order?.minMarginRate ? (Number(order.minMarginRate) / 100).toFixed(2) : undefined;
    return minRate ? `保证金率不能低于买方要求的最低保证金率 ${minRate}%。` : '保证金率低于买方要求，请调高后再提交。';
  }
  if (/user rejected|ACTION_REJECTED|4001/i.test(text)) return '你已取消钱包确认，报价没有提交。';
  if (/insufficient funds|USDT 余额不足/i.test(text)) return text.includes('USDT 余额不足') ? text : '钱包余额不足，请确认 USDT 和测试币余额后再提交。';
  return err?.reason || err?.shortMessage || err?.message || '报价提交失败，请检查参数后重试。';
}

function QuoteMetric({ label, value, emphasize = false }: { label: string; value: string; emphasize?: boolean }) {
  return (
    <div className="rounded-xl border border-border bg-secondary/20 p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={`mt-2 break-words text-base font-semibold ${emphasize ? 'text-primary' : 'text-foreground'}`}>{value}</div>
    </div>
  );
}

function OrderOverview({ order, nowTimestamp }: { order: any; nowTimestamp: number }) {
  const periodDays = getPeriodDays(order);
  const marketExpiresAt = getMarketListingExpiresAt(order);
  return (
    <SectionCard title="买方 RFQ">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <QuoteMetric label="标的名称" value={order.underlyingName || '--'} emphasize />
        <QuoteMetric label="标的代码" value={order.underlyingCode || '--'} emphasize />
        <QuoteMetric label="市场 / 国家" value={`${order.market || '--'} / ${order.country || '--'}`} />
        <QuoteMetric label="合约结构" value={structureName(order.contractStructure)} />
        <QuoteMetric label="方向" value={directionName(order.direction)} />
        <QuoteMetric label="名义本金" value={formatTokenAmount(order.notionalUSDT)} />
        <QuoteMetric label="标的当前价格" value={order.refPrice || '--'} />
        <QuoteMetric label="最高期权费率" value={formatRate(order.maxPremiumRate)} />
        <QuoteMetric label="最高隔夜利息" value={Number(order.buyerMaxOvernightRateBp || 0) > 0 ? `${(Number(order.buyerMaxOvernightRateBp) / 100).toFixed(2)}%/天` : '--'} />
        <QuoteMetric label="最低保证金率" value={formatRate(order.minMarginRate)} />
        <QuoteMetric label="周期" value={periodDays ? `${periodDays} 天` : '--'} emphasize />
        <QuoteMetric label="到期日期" value={formatDate(order.expiryTimestamp)} />
        <QuoteMetric label="剩余时间" value={formatCountdown(marketExpiresAt, nowTimestamp)} emphasize />
      </div>
    </SectionCard>
  );
}

function ModuleCard({
  index,
  title,
  locked,
  open,
  onToggle,
  children,
}: {
  index: string;
  title: string;
  locked?: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <SectionCard noPadding>
      <button type="button" onClick={onToggle} className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="inline-flex h-6 w-1 rounded-full bg-primary" />
          <span className="text-base font-semibold text-foreground">{index}. {title}</span>
          {locked ? <span className="text-xs text-muted-foreground">（{locked}）</span> : null}
        </div>
        <span className="text-lg text-muted-foreground">{open ? '⌃' : '⌄'}</span>
      </button>
      {open ? <div className="border-t border-border/60 p-4 sm:p-5">{children}</div> : null}
    </SectionCard>
  );
}

function StaticRow({ label, value, highlight = false }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className="flex min-h-[34px] items-center justify-between gap-4 border-b border-border/50 py-1.5 text-sm last:border-b-0">
      <span className="text-muted-foreground">{label}</span>
      <span className={`text-right font-semibold ${highlight ? 'text-primary' : 'text-foreground'}`}>{value || '--'}</span>
    </div>
  );
}

function EditableTermRow({
  label,
  current,
  value,
  displayCurrent,
  displayValue,
  editing,
  changed,
  suffix = '',
  onEdit,
  onCancel,
  onChange,
  inputMode = 'decimal',
}: {
  label: string;
  current: string;
  value: string;
  displayCurrent?: string;
  displayValue?: string;
  editing: boolean;
  changed: boolean;
  suffix?: string;
  onEdit: () => void;
  onCancel: () => void;
  onChange: (value: string) => void;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
}) {
  const currentText = displayCurrent ?? `${current || '--'}${suffix}`;
  const changedText = displayValue ?? `${value || '--'}${suffix}`;

  return (
    <div className="grid gap-2 border-b border-border/50 py-2 text-sm last:border-b-0 sm:grid-cols-[1fr_1.3fr_auto] sm:items-center">
      <div className="text-muted-foreground">{label}</div>
      <div className="min-w-0">
        {editing ? (
          <div className="flex items-center overflow-hidden rounded-md border border-border bg-background/80">
            <input className="min-w-0 flex-1 bg-transparent px-3 py-1.5 text-sm font-semibold text-foreground outline-none" inputMode={inputMode} value={value} onChange={(event) => onChange(event.target.value)} />
            {suffix ? <span className="border-l border-border px-2 text-xs text-muted-foreground">{suffix}</span> : null}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-foreground">当前：{currentText}</span>
            {changed ? <span className="text-primary">修改为：{changedText}</span> : null}
          </div>
        )}
      </div>
      <div className="flex justify-end">
        <ActionButton size="sm" variant="ghost" onClick={editing ? onEdit : changed ? onCancel : onEdit}>
          {editing ? '完成' : changed ? '取消修改' : '修改'}
        </ActionButton>
      </div>
    </div>
  );
}

export function SubmitQuotePage() {
  const { orderId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const requoteForm = useMemo(() => {
    const state = location.state as { requote?: RequoteFormState } | null;
    return state?.requote || null;
  }, [location.state]);
  const { isConnected, account, chainId } = useWallet();
  const { getOrder, getQuotesForOrder, acceptQuote, submitQuote, createSellerOrder, loading, error } = useOptions();

  const [order, setOrder] = useState<any>(null);
  const [quotes, setQuotes] = useState<any[]>([]);
  const [quotesLoading, setQuotesLoading] = useState(false);
  const [acceptingQuoteId, setAcceptingQuoteId] = useState<number | null>(null);
  const [acceptError, setAcceptError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [quoteConfirmOpen, setQuoteConfirmOpen] = useState(false);
  const [quoteConfirmed, setQuoteConfirmed] = useState(false);
  const [nowTimestamp, setNowTimestamp] = useState(() => Math.floor(Date.now() / 1000));
  const [form, setForm] = useState({
    premiumRate: '5.00',
    marginRate: '15.00',
    liquidationRule: '0',
    consecutiveDays: '1',
    dailyLimitPercent: '0',
    overnightRateBp: '0',
    profitShareRate: '20.00',
    buyerMarginRate: '',
    buyerAdditionalMarginRate: '',
    buyerLiquidationMarginRate: '',
    buyerMarginCallHours: '',
    buyerMaintenanceMarginRate: '',
    buyerWithdrawableMarginRate: '',
    sellerAdditionalMarginRate: '',
    sellerMarginCallHours: '12',
    sellerMaintenanceMarginRate: '',
    sellerLiquidationMarginRate: '',
    sellerWithdrawableMarginRate: '',
    exerciseDelay: '1',
    feedRule: '0',
    arbitrationWindowHours: '24',
  });
  const clearAlertsDraft = useAlertDraft(`quote:${location.pathname}`, account, chainId, form, saved => setForm(saved));
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    '1': false,
    '2': false,
    '3': true,
    '4': true,
    '5': true,
    '6': true,
  });
  const [editingTerms, setEditingTerms] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const timer = window.setInterval(() => setNowTimestamp(Math.floor(Date.now() / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!orderId) return;
    let active = true;
    const load = async () => {
      const nextOrder = await getOrder(Number(orderId));
      if (!active) return;
      setOrder(nextOrder);
      setForm((prev) => ({
        ...prev,
        premiumRate: requoteForm?.premiumRate ?? (Number(nextOrder.maxPremiumRate || 0) > 0 ? (Number(nextOrder.maxPremiumRate) / 100).toFixed(2) : '5.00'),
        marginRate: requoteForm?.marginRate ?? (Math.max(Number(nextOrder.minMarginRate || 0), 1000) / 100).toFixed(2),
        profitShareRate: requoteForm?.profitShareRate ?? (Number(nextOrder.contractStructure || 0) === 2 ? '20.00' : '0.00'),
        buyerMarginRate: bpToPercentInput(nextOrder.buyerMarginRate),
        buyerAdditionalMarginRate: bpToPercentInput(nextOrder.buyerAdditionalMarginRate),
        buyerLiquidationMarginRate: bpToPercentInput(nextOrder.buyerLiquidationMarginRate),
        buyerMarginCallHours: Number(nextOrder.buyerMarginCallDeadline || 0) ? secondsToHoursInput(nextOrder.buyerMarginCallDeadline) : '',
        buyerMaintenanceMarginRate: bpToPercentInput(nextOrder.buyerMaintenanceMarginRate),
        buyerWithdrawableMarginRate: bpToPercentInput(nextOrder.buyerWithdrawableMarginRate),
        overnightRateBp: requoteForm?.overnightRateBp ?? prev.overnightRateBp,
        sellerAdditionalMarginRate: requoteForm?.sellerAdditionalMarginRate ?? (Number(nextOrder.sellerAdditionalMarginRate || 0) ? (Number(nextOrder.sellerAdditionalMarginRate) / 100).toFixed(2) : ''),
        sellerMarginCallHours: requoteForm?.sellerMarginCallHours ?? String(Math.max(1, Math.round(Number(nextOrder.sellerMarginCallDeadline || nextOrder.marginCallDeadline || 12 * 3600) / 3600))),
        sellerMaintenanceMarginRate: requoteForm?.sellerMaintenanceMarginRate ?? (Number(nextOrder.sellerMaintenanceMarginRate || 0) ? (Number(nextOrder.sellerMaintenanceMarginRate) / 100).toFixed(2) : ''),
        sellerLiquidationMarginRate: requoteForm?.sellerLiquidationMarginRate ?? (Number(nextOrder.sellerLiquidationMarginRate || 0) ? (Number(nextOrder.sellerLiquidationMarginRate) / 100).toFixed(2) : ''),
        sellerWithdrawableMarginRate: Number(nextOrder.sellerWithdrawableMarginRate || 0) ? (Number(nextOrder.sellerWithdrawableMarginRate) / 100).toFixed(2) : '',
        exerciseDelay: String(nextOrder.exerciseDelay ?? 1),
        feedRule: String(nextOrder.feedRule || 0),
        arbitrationWindowHours: secondsToHoursInput(nextOrder.arbitrationWindow, 24),
      }));
      setQuotesLoading(true);
      try {
        const nextQuotes = await getQuotesForOrder(Number(orderId));
        if (active) setQuotes(nextQuotes.filter((quote: any) => Number(quote.status) === 0 && Number(quote.expiresAt || 0) > Math.floor(Date.now() / 1000)));
      } finally {
        if (active) setQuotesLoading(false);
      }
    };
    load().catch(console.error);
    return () => {
      active = false;
    };
  }, [getOrder, getQuotesForOrder, orderId, requoteForm]);

  const contractStructure = Number(order?.contractStructure || 0);
  const minAllowedMarginRateBp = order ? Math.max(Number(order.minMarginRate || 0), 1000) : 1000;
  const periodDays = getPeriodDays(order);
  const marketExpired = isMarketListingExpired(order, nowTimestamp);
  const originalTerms = useMemo(() => ({
    buyerMarginRate: bpToPercentInput(order?.buyerMarginRate),
    buyerAdditionalMarginRate: bpToPercentInput(order?.buyerAdditionalMarginRate),
    buyerLiquidationMarginRate: bpToPercentInput(order?.buyerLiquidationMarginRate),
    buyerMarginCallHours: Number(order?.buyerMarginCallDeadline || 0) ? secondsToHoursInput(order?.buyerMarginCallDeadline) : '',
    buyerMaintenanceMarginRate: bpToPercentInput(order?.buyerMaintenanceMarginRate),
    buyerWithdrawableMarginRate: bpToPercentInput(order?.buyerWithdrawableMarginRate),
    sellerAdditionalMarginRate: bpToPercentInput(order?.sellerAdditionalMarginRate),
    sellerMarginCallHours: secondsToHoursInput(order?.sellerMarginCallDeadline || order?.marginCallDeadline, 12),
    sellerMaintenanceMarginRate: bpToPercentInput(order?.sellerMaintenanceMarginRate),
    sellerLiquidationMarginRate: bpToPercentInput(order?.sellerLiquidationMarginRate),
    sellerWithdrawableMarginRate: bpToPercentInput(order?.sellerWithdrawableMarginRate),
    exerciseDelay: String(order?.exerciseDelay ?? 1),
    feedRule: String(order?.feedRule || 0),
    arbitrationWindowHours: secondsToHoursInput(order?.arbitrationWindow, 24),
    liquidationRule: String(order?.liquidationRule || '0'),
    consecutiveDays: String(order?.consecutiveDays || '1'),
    dailyLimitPercent: String(order?.dailyLimitPercent || '0'),
  }), [order]);

  const toggleSection = (key: string) => setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  const setFormField = (key: keyof typeof form, value: string) => setForm((prev) => ({ ...prev, [key]: value }));
  const beginEdit = (key: keyof typeof form) => setEditingTerms((prev) => ({ ...prev, [key]: !prev[key] }));
  const cancelEdit = (key: keyof typeof form) => {
    setEditingTerms((prev) => ({ ...prev, [key]: false }));
    setForm((prev) => ({ ...prev, [key]: originalTerms[key as keyof typeof originalTerms] ?? '' }));
  };
  const isChanged = (key: keyof typeof form) => String(form[key] ?? '') !== String(originalTerms[key as keyof typeof originalTerms] ?? '');

  const premiumEstimate = useMemo(() => {
    if (!order) return 0;
    return (usdtToNumber(order.notionalUSDT) * Number(form.premiumRate || 0)) / 100;
  }, [form.premiumRate, order]);

  const marginEstimate = useMemo(() => {
    if (!order) return 0;
    return (usdtToNumber(order.notionalUSDT) * Number(form.marginRate || 0)) / 100;
  }, [form.marginRate, order]);

  const handleSubmit = async (confirmedSubmission = false) => {
    if (!order || !orderId) return;
    if (Number(order.sellerType || 0) === 2 && String(order.designatedSeller || ZERO_ADDRESS).toLowerCase() !== String(account || '').toLowerCase()) {
      setSubmitError('该询价仅允许指定卖方地址提交报价。');
      return;
    }
    const premiumRatePercent = Number(form.premiumRate);
    const marginRatePercent = Number(form.marginRate);
    const premiumRate = Math.round(premiumRatePercent * 100);
    const marginRate = Math.round(marginRatePercent * 100);
    const maxPremiumRate = Number(order.maxPremiumRate || 0);
    const profitSharePercent = Number(form.profitShareRate || 0);
    const sellerMaintenance = Number(form.sellerMaintenanceMarginRate || 0);
    const sellerLiquidation = Number(form.sellerLiquidationMarginRate || 0);

    setSubmitError('');
    if (!Number.isFinite(premiumRatePercent) || premiumRatePercent <= 0) {
      setSubmitError('请输入有效的期权费率。');
      return;
    }
    if (!Number.isFinite(marginRatePercent) || marginRate < minAllowedMarginRateBp) {
      setSubmitError(`保证金率不能低于 ${(minAllowedMarginRateBp / 100).toFixed(2)}%。`);
      return;
    }
    if (contractStructure === 2 && (!Number.isFinite(profitSharePercent) || profitSharePercent < 0 || profitSharePercent > 100)) {
      setSubmitError('盈利分成必须在 0% 到 100% 之间。');
      return;
    }
    if (sellerMaintenance > 0 && sellerMaintenance > marginRatePercent) {
      setSubmitError('卖方追保触发线不能高于本次报价保证金率。');
      return;
    }
    if (sellerLiquidation > 0 && sellerMaintenance > 0 && sellerLiquidation >= sellerMaintenance) {
      setSubmitError('卖方强平触发线必须低于追保触发线。');
      return;
    }
    if (marketExpired) {
      setSubmitError('该买方询价已过期，不可继续报价。');
      return;
    }
    const premiumRateLimitError = getPremiumRateLimitError(premiumRate, maxPremiumRate);
    if (premiumRateLimitError) {
      setSubmitError(premiumRateLimitError);
      return;
    }
    if (hasActiveQuoteFromAccount(quotes, account, nowTimestamp)) {
      setSubmitError('同一卖方对同一询价单只能保留一条有效报价。你已经提交过报价，请到“我的订单 - 报价中”查看、取消或等待该报价失效后再重新报价。');
      return;
    }
    const activeQuoteCount = quotes.filter((quote: any) => {
      const expiresAt = Number(quote.expiresAt || 0);
      return Number(quote.status || 0) === 0 && (!expiresAt || nowTimestamp < expiresAt);
    }).length;
    if (activeQuoteCount >= MAX_QUOTES_PER_RFQ) {
      setSubmitError('该买方询价单已收到 5 个有效报价，不能继续提交报价。');
      return;
    }
    if (!confirmedSubmission) {
      setQuoteConfirmOpen(true);
      return;
    }
    if (!quoteConfirmed) {
      setSubmitError('请先确认本次报价信息。');
      return;
    }

    try {
      const route = getQuoteSubmissionRoute(premiumRate, maxPremiumRate);
      const overnightRateBp = contractStructure === 0 ? 0 : Math.round(Number(form.overnightRateBp || 0) * 100);
      const maxOvernightRateBp = Number(order.buyerMaxOvernightRateBp || 0);
      const fixedBuyerTerms = {
        buyerMarginRate: Number(order.buyerMarginRate || 0),
        buyerMaintenanceMarginRate: Number(order.buyerMaintenanceMarginRate || 0),
        buyerLiquidationMarginRate: Number(order.buyerLiquidationMarginRate || 0),
        buyerAdditionalMarginRate: Number(order.buyerAdditionalMarginRate || 0),
        buyerMarginCallDeadline: Number(order.buyerMarginCallDeadline || 0),
        buyerWithdrawableMarginRate: Number(order.buyerWithdrawableMarginRate || 0),
      };
      if (route.kind === 'seller-order') {
        const notionalUSDT = BigInt(order.notionalUSDT.toString());
        const marginAmount = (notionalUSDT * BigInt(marginRate)) / 10000n;

        const direction = String(order.direction ?? '').toUpperCase() === 'PUT' || String(order.direction) === '1' ? 1 : 0;

        await createSellerOrder({
          underlyingName: order.underlyingName,
          underlyingCode: order.underlyingCode,
          market: order.market,
          country: order.country,
          refPrice: order.refPrice,
          direction,
          notionalUSDT,
          expiryTimestamp: Number(order.expiryTimestamp),
          premiumRate,
          marginAmount,
          sellerAdditionalMarginRate: Math.round(Number(form.sellerAdditionalMarginRate || 0) * 100),
          sellerMaintenanceMarginRate: Math.round(Number(form.sellerMaintenanceMarginRate || 0) * 100),
          sellerLiquidationMarginRate: Math.round(Number(form.sellerLiquidationMarginRate || 0) * 100),
          sellerWithdrawableMarginRate: 0,
          buyerMarginRate: fixedBuyerTerms.buyerMarginRate,
          buyerMaintenanceMarginRate: fixedBuyerTerms.buyerMaintenanceMarginRate,
          buyerLiquidationMarginRate: fixedBuyerTerms.buyerLiquidationMarginRate,
          buyerAdditionalMarginRate: fixedBuyerTerms.buyerAdditionalMarginRate,
          buyerMarginCallDeadline: fixedBuyerTerms.buyerMarginCallDeadline,
          buyerWithdrawableMarginRate: fixedBuyerTerms.buyerWithdrawableMarginRate,
          overnightRateBp,
          profitShareRate: contractStructure === 2 ? Math.round(profitSharePercent * 100) : 0,
          contractStructure,
          liquidationRule: Number(order.liquidationRule || 0),
          consecutiveDays: Number(order.consecutiveDays || 1),
          dailyLimitPercent: Number(order.dailyLimitPercent || 0),
          exerciseDelay: Math.min(5, Math.max(0, Number(order.exerciseDelay ?? 1))),
          feedRule: Number(order.feedRule || 0),
          arbitrationWindow: Number(order.arbitrationWindow || 24 * 3600),
          marginCallDeadline: Number(clampHoursInput(form.sellerMarginCallHours)) * 3600,
          dividendAdjustment: Boolean(order.dividendAdjustment),
        });
        setQuoteConfirmOpen(false);
        clearAlertsDraft();
        navigate('/seller-hall');
        return;
      }
      if (maxOvernightRateBp > 0 && overnightRateBp > maxOvernightRateBp) {
        setSubmitError(`隔夜利息不能超过买方设置的最高隔夜利息 ${(maxOvernightRateBp / 100).toFixed(2)}%/天。`);
        return;
      }

      await submitQuote({
        orderId: Number(orderId),
        premiumRate,
        marginRate,
        overnightRateBp,
        profitShareRate: contractStructure === 2 ? Math.round(profitSharePercent * 100) : 0,
        buyerMarginRate: fixedBuyerTerms.buyerMarginRate,
        buyerMaintenanceMarginRate: fixedBuyerTerms.buyerMaintenanceMarginRate,
        buyerLiquidationMarginRate: fixedBuyerTerms.buyerLiquidationMarginRate,
        buyerAdditionalMarginRate: fixedBuyerTerms.buyerAdditionalMarginRate,
        buyerMarginCallDeadline: fixedBuyerTerms.buyerMarginCallDeadline,
        buyerWithdrawableMarginRate: fixedBuyerTerms.buyerWithdrawableMarginRate,
        sellerAdditionalMarginRate: Math.round(Number(form.sellerAdditionalMarginRate || 0) * 100),
        sellerMarginCallDeadline: Number(clampHoursInput(form.sellerMarginCallHours)) * 3600,
        sellerMaintenanceMarginRate: Math.round(Number(form.sellerMaintenanceMarginRate || 0) * 100),
        sellerLiquidationMarginRate: Math.round(Number(form.sellerLiquidationMarginRate || 0) * 100),
        sellerWithdrawableMarginRate: 0,
        liquidationRule: Number(order.liquidationRule || 0),
        consecutiveDays: Number(order.consecutiveDays || 1),
        dailyLimitPercent: Number(order.dailyLimitPercent || 0),
        notionalUSDT: order.notionalUSDT,
      });
      setQuoteConfirmOpen(false);
      clearAlertsDraft();
      navigate(`/order/${orderId}`);
    } catch (err: any) {
      setSubmitError(getQuoteErrorMessage(err, order));
    }
  };

  const handleAcceptQuote = async (quote: any) => {
    if (!order || !orderId) return;
    if (marketExpired) {
      setAcceptError('该买方询价已过期，报价不可成交。');
      return;
    }
    setAcceptingQuoteId(Number(quote.quoteId));
    setAcceptError('');
    try {
      await acceptQuote(Number(quote.quoteId), quote.premiumAmount, order.notionalUSDT, order.buyerPremiumReserve, undefined, Number(order.orderId));
      navigate(`/order/${orderId}`);
    } catch (err: any) {
      setAcceptError(err?.reason || err?.shortMessage || err?.message || '接受报价失败，请检查钱包状态后重试。');
    } finally {
      setAcceptingQuoteId(null);
    }
  };

  if (!isConnected) {
    return (
      <div className="mx-auto max-w-3xl">
        <SectionCard>
          <div className="space-y-4 text-center">
            <div className="text-lg font-semibold text-foreground">请先连接钱包</div>
            <div className="text-sm text-muted-foreground">连接钱包后即可向买方 RFQ 提交报价。</div>
          </div>
        </SectionCard>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="mx-auto max-w-3xl">
        <SectionCard>
          <div className="py-10 text-center text-sm text-muted-foreground">正在加载订单信息...</div>
        </SectionCard>
      </div>
    );
  }

  const isBuyer = account?.toLowerCase() === order.buyer?.toLowerCase();
  const designatedSellerAddress = String(order.designatedSeller || ZERO_ADDRESS).toLowerCase();
  const isUnauthorizedDesignatedSeller = Number(order.sellerType || 0) === 2
    && account?.toLowerCase() !== designatedSellerAddress
    && !isBuyer;

  if (isUnauthorizedDesignatedSeller) {
    return (
      <div className="mx-auto max-w-3xl">
        <SectionCard>
          <EmptyState
            title="该询价仅对指定卖方开放"
            message="当前钱包不是买方指定的卖方地址，无法查看详情或提交报价。"
            action={<ActionButton onClick={() => navigate('/buyer-hall')}>返回买方大厅</ActionButton>}
          />
        </SectionCard>
      </div>
    );
  }

  if (isBuyer) {
    return (
      <div className="mx-auto max-w-6xl space-y-6">
        <PageHeader
          title="选择卖方报价"
          description="当前钱包是该 RFQ 的买方，不能再次提交卖方报价。你可以从卖方已提交的报价中选择成交。"
          action={<ActionButton variant="ghost" onClick={() => navigate(`/order/${orderId}`)}>查看订单详情</ActionButton>}
        />

        <OrderOverview order={order} nowTimestamp={nowTimestamp} />

        {acceptError ? <div className="rounded-2xl border border-destructive/20 bg-destructive/10 px-4 py-3 text-sm text-destructive">{acceptError}</div> : null}

        <SectionCard title="卖方报价">
          {quotesLoading ? (
            <LoadingState text="正在加载卖方报价..." />
          ) : quotes.length === 0 ? (
            <EmptyState title="暂无可成交报价" message="当前还没有卖方提交有效报价，请稍后刷新或返回市场。" />
          ) : (
            <div className="space-y-3">
              {quotes.map((quote) => (
                <div key={Number(quote.quoteId)} className="rounded-xl border border-border bg-secondary/20 p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <div className="text-sm font-semibold text-foreground">报价 #{Number(quote.quoteId)}</div>
                      <div className="mt-1 text-xs text-muted-foreground">{formatAddress(quote.seller)}</div>
                    </div>
                    <StatusBadge status="ACTIVE" customLabel="有效报价" />
                  </div>
                  <div className="mt-4 grid gap-3 sm:grid-cols-5">
                    <QuoteMetric label="期权费率" value={formatRate(quote.premiumRate)} />
                    <QuoteMetric label="期权费" value={formatTokenAmount(quote.premiumAmount)} />
                    <QuoteMetric label="保证金率" value={formatRate(quote.marginRate)} />
                    <QuoteMetric label="隔夜利息" value={contractStructure === 0 ? '--' : `${(Number(quote.overnightRateBp || 0) / 100).toFixed(2)}%/天`} />
                    <QuoteMetric label="盈利分成" value={contractStructure === 2 ? formatRate(quote.profitShareRate) : '--'} />
                    <QuoteMetric label="追保时限" value={quote.sellerMarginCallDeadline ? `${Math.round(Number(quote.sellerMarginCallDeadline) / 3600)} 小时` : '--'} />
                    <QuoteMetric label="追保触发线" value={formatRate(quote.sellerMaintenanceMarginRate)} />
                    <QuoteMetric label="强平触发线" value={formatRate(quote.sellerLiquidationMarginRate)} />
                  </div>
                  <div className="mt-4">
                    <ActionButton onClick={() => handleAcceptQuote(quote)} disabled={acceptingQuoteId === Number(quote.quoteId) || marketExpired}>
                      {acceptingQuoteId === Number(quote.quoteId) ? '确认中...' : '选择该报价成交'}
                    </ActionButton>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader title="卖方 · 提交报价" sticky action={<ActionButton variant="ghost" onClick={() => navigate(-1)}>返回</ActionButton>} />

      <SectionCard className="border-primary/25 bg-primary/5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-lg font-semibold text-foreground">当前合约结构</div>
            <div className="mt-1 text-sm text-muted-foreground">本次报价基于买方询价订单，标的与合约参数不可修改</div>
          </div>
          <div className="min-w-[220px] rounded-lg border border-border bg-background/70 px-4 py-2 text-sm font-semibold text-foreground">
            {structureName(order.contractStructure)}
          </div>
        </div>
      </SectionCard>

      <ModuleCard index="1" title="标的信息" locked="买方定义，不可修改" open={openSections['1']} onToggle={() => toggleSection('1')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <StaticRow label="标的名称" value={order.underlyingName || '--'} />
          <StaticRow label="标的代码" value={order.underlyingCode || '--'} />
          <StaticRow label="交易市场" value={order.market || '--'} />
          <StaticRow label="所属区域" value={order.country || '--'} />
          <StaticRow label="当前参考价格" value={order.refPrice || '--'} />
          <StaticRow label="结算币种" value="USDT" />
        </div>
      </ModuleCard>

      <ModuleCard index="2" title="合约参数" locked="买方定义，不可修改" open={openSections['2']} onToggle={() => toggleSection('2')}>
        <div className="grid gap-3 sm:grid-cols-2">
          <StaticRow label="方向" value={directionName(order.direction)} />
          <StaticRow label="名义本金" value={formatTokenAmount(order.notionalUSDT)} />
          <StaticRow label="合约期限" value={periodDays ? `${periodDays} 天` : '--'} />
          <StaticRow label="到期日期" value={formatDate(order.expiryTimestamp)} />
          <StaticRow label="剩余报价窗口" value={formatCountdown(getMarketListingExpiresAt(order), nowTimestamp)} highlight />
        </div>
      </ModuleCard>

      <ModuleCard index="3" title="报价条款" open={openSections['3']} onToggle={() => toggleSection('3')}>
        <div className="space-y-3">
          <StaticRow label="卖方最高开仓费率" value={formatRate(order.maxPremiumRate)} highlight />
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="卖方报价开仓费率">
              <input className="nst-input" inputMode="decimal" value={form.premiumRate} onChange={(e) => setFormField('premiumRate', sanitizePercentInput(e.target.value))} onBlur={(e) => setFormField('premiumRate', clampPercentInput(e.target.value, 0.01, 100))} />
            </FormField>
            <FormField label="卖方报价隔夜利息费率">
              <input className="nst-input" inputMode="numeric" value={form.overnightRateBp} onChange={(e) => setFormField('overnightRateBp', e.target.value.replace(/[^\d]/g, ''))} />
            </FormField>
          </div>
          <StaticRow label="买方最高隔夜利息费率" value={Number(order.buyerMaxOvernightRateBp || 0) > 0 ? `${(Number(order.buyerMaxOvernightRateBp) / 100).toFixed(2)}%/天` : '--'} highlight />
          <StaticRow label="结算币种" value="USDT" />
          <StaticRow label="报价状态" value={quoteStatusText(form.premiumRate, order.maxPremiumRate)} highlight />
        </div>
      </ModuleCard>

      <ModuleCard index="4" title="履约责任与协商规则" open={openSections['4']} onToggle={() => toggleSection('4')}>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-border/70 bg-secondary/10 p-4">
            <div className="mb-2 text-sm font-semibold text-foreground">4.1 买方资金责任（买方固定，只读）</div>
            <StaticRow label="买方初始保证金率" value={Number(order.contractStructure || 0) === 0 ? '无' : `${originalTerms.buyerMarginRate || '0.00'}%`} />
            <StaticRow label="买方追保时限" value={Number(order.contractStructure || 0) === 0 ? '无' : `${originalTerms.buyerMarginCallHours || '--'}小时`} />
            <StaticRow label="买方单次最低追加保证金率" value={Number(order.contractStructure || 0) === 0 ? '无' : `${originalTerms.buyerAdditionalMarginRate || '0.00'}%`} />
            <StaticRow label="买方追保触发线" value={Number(order.contractStructure || 0) === 0 ? '无' : `${originalTerms.buyerMaintenanceMarginRate || '0.00'}%`} />
            <StaticRow label="买方强平触发线" value={Number(order.contractStructure || 0) === 0 ? '无' : `${originalTerms.buyerLiquidationMarginRate || '0.00'}%`} />
          </div>

          <div className="space-y-4">
            <div className="rounded-xl border border-border/70 bg-secondary/10 p-4">
              <div className="mb-2 text-sm font-semibold text-foreground">4.2 卖方履约要求（可协商）</div>
              <StaticRow label="买方指定卖方范围" value={sellerTypeName(order.sellerType)} />
              <StaticRow label="最低卖方初始保证金率" value={`${(minAllowedMarginRateBp / 100).toFixed(2)}%`} />
              <EditableTermRow label="卖方单次最低追加保证金率" current={originalTerms.sellerAdditionalMarginRate || '0.00'} value={form.sellerAdditionalMarginRate} editing={Boolean(editingTerms.sellerAdditionalMarginRate)} changed={isChanged('sellerAdditionalMarginRate')} suffix="%" onEdit={() => beginEdit('sellerAdditionalMarginRate')} onCancel={() => cancelEdit('sellerAdditionalMarginRate')} onChange={(value) => setFormField('sellerAdditionalMarginRate', sanitizePercentInput(value))} />
              <EditableTermRow label="卖方追保触发线" current={originalTerms.sellerMaintenanceMarginRate || '0.00'} value={form.sellerMaintenanceMarginRate} editing={Boolean(editingTerms.sellerMaintenanceMarginRate)} changed={isChanged('sellerMaintenanceMarginRate')} suffix="%" onEdit={() => beginEdit('sellerMaintenanceMarginRate')} onCancel={() => cancelEdit('sellerMaintenanceMarginRate')} onChange={(value) => setFormField('sellerMaintenanceMarginRate', sanitizePercentInput(value))} />
              <EditableTermRow label="卖方追保时限" current={originalTerms.sellerMarginCallHours || '12'} value={form.sellerMarginCallHours} editing={Boolean(editingTerms.sellerMarginCallHours)} changed={isChanged('sellerMarginCallHours')} suffix="小时" inputMode="numeric" onEdit={() => beginEdit('sellerMarginCallHours')} onCancel={() => cancelEdit('sellerMarginCallHours')} onChange={(value) => setFormField('sellerMarginCallHours', value.replace(/[^\d]/g, ''))} />
              <EditableTermRow label="卖方强平触发线" current={originalTerms.sellerLiquidationMarginRate || '0.00'} value={form.sellerLiquidationMarginRate} editing={Boolean(editingTerms.sellerLiquidationMarginRate)} changed={isChanged('sellerLiquidationMarginRate')} suffix="%" onEdit={() => beginEdit('sellerLiquidationMarginRate')} onCancel={() => cancelEdit('sellerLiquidationMarginRate')} onChange={(value) => setFormField('sellerLiquidationMarginRate', sanitizePercentInput(value))} />
            </div>
            <div className="rounded-xl border border-border/70 bg-secondary/10 p-4">
              <div className="mb-2 text-sm font-semibold text-foreground">4.3 执行规则（买方固定，只读）</div>
              <StaticRow label="提前行权" value={`T+${Number(order.exerciseDelay ?? 1)}`} />
              <StaticRow label="喂价规则" value={feedRuleName(order.feedRule)} />
              <StaticRow label="仲裁窗口" value={`${secondsToHoursInput(order.arbitrationWindow, 24)}小时`} />
              <StaticRow label="强平规则" value={Number(order.liquidationRule || 0) === 0 ? '不接受强平' : '接受强平'} />
              {Number(order.liquidationRule || 0) !== 0 ? (
                <>
                  <StaticRow label="连续天数" value={`${Number(order.consecutiveDays || 1)}天`} />
                  <StaticRow label="浮动比例" value={`${Number(order.dailyLimitPercent || 0)}%`} />
                </>
              ) : null}
            </div>
          </div>
        </div>
      </ModuleCard>

      <ModuleCard index="5" title="收益与费用条款" open={openSections['5']} onToggle={() => toggleSection('5')}>
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <QuoteMetric label="最高开仓费率" value={formatRate(order.maxPremiumRate)} emphasize />
          <QuoteMetric label="卖方报价开仓费" value={`${form.premiumRate || '--'}%`} />
          <QuoteMetric label="最高隔夜利息费率" value={Number(order.buyerMaxOvernightRateBp || 0) > 0 ? `${(Number(order.buyerMaxOvernightRateBp) / 100).toFixed(2)}%/天` : '--'} emphasize />
          <QuoteMetric label="卖方报价隔夜利息" value={`${form.overnightRateBp || '0'}%/天`} />
          <QuoteMetric label="报价服务费" value="1 USDT（立即支付，不退）" />
          <QuoteMetric label="履约保证金" value={`${formatMoney(marginEstimate)}（暂时锁定）`} />
        </div>
        <div className="mt-4 rounded-xl border border-amber-400/25 bg-amber-400/10 px-4 py-3 text-sm font-medium text-amber-200">
          卖方违约强平时，未结算开仓费与未发生隔夜利息不归卖方，优先用于买方补偿。
        </div>
      </ModuleCard>

      <ModuleCard index="6" title="风险与结算确认" open={openSections['6']} onToggle={() => toggleSection('6')}>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-2">
            <StaticRow label="合约结构" value={structureName(order.contractStructure)} />
            <StaticRow label="方向" value={directionName(order.direction)} />
            <StaticRow label="名义本金" value={formatTokenAmount(order.notionalUSDT)} />
            <StaticRow label="结算币种" value="USDT" />
            <StaticRow label="卖方报价开仓费率" value={`${form.premiumRate || '--'}%`} />
            <StaticRow label="卖方报价隔夜利息费率" value={`${form.overnightRateBp || '0'}%/天`} />
          </div>
          <div className="space-y-2">
            <StaticRow label="买方指定卖方范围" value={sellerTypeName(order.sellerType)} />
            <StaticRow label="卖方保证金规则" value="按本次协商条款执行" />
            <StaticRow label="执行规则" value={`提前行权 T+${form.exerciseDelay ?? '1'} / ${feedRuleName(form.feedRule)}`} />
            <StaticRow label="费用总览" value="报价服务费 1 USDT（立即支付，不退）" />
            <StaticRow label="履约保证金" value={`${formatMoney(marginEstimate)}（暂时锁定）`} highlight />
            <StaticRow label="目标期权费" value={formatMoney(premiumEstimate)} highlight />
          </div>
        </div>
      </ModuleCard>

      {(submitError || error) ? (
        <SectionCard>
          <div className="rounded-xl border border-destructive/25 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {submitError || getQuoteErrorMessage({ message: error }, order)}
          </div>
        </SectionCard>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-[1fr_1.25fr]">
        <ActionButton className="w-full" variant="ghost" onClick={() => navigate(-1)}>取消</ActionButton>
        <ActionButton className="w-full" onClick={() => void handleSubmit()} disabled={loading || marketExpired}>
          {loading ? '提交中...' : '提交报价'}
        </ActionButton>
      </div>

      <QuoteSubmissionConfirmModal
        open={quoteConfirmOpen}
        submitting={loading}
        confirmed={quoteConfirmed}
        onConfirmedChange={setQuoteConfirmed}
        onClose={() => {
          setQuoteConfirmOpen(false);
          setQuoteConfirmed(false);
        }}
        onConfirm={() => void handleSubmit(true)}
        structure={structureName(order.contractStructure)}
        underlyingName={order.underlyingName}
        underlyingCode={order.underlyingCode}
        direction={directionName(order.direction)}
        notionalAmount={usdtToNumber(order.notionalUSDT)}
        premiumRate={Number(form.premiumRate || 0)}
        marginRate={Number(form.marginRate || 0)}
        overnightRate={contractStructure === 1 ? Number(form.overnightRateBp || 0) : 0}
        overnightDays={Math.max(1, Math.ceil((Number(order.expiryTimestamp || 0) - Number(order.createdAt || 0)) / 86400))}
        profitShareRate={contractStructure === 2 ? Number(form.profitShareRate || 0) : 0}
      />
    </div>
  );
}

export default SubmitQuotePage;
