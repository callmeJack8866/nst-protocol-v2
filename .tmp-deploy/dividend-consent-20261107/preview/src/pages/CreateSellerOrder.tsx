import { useEffect, useMemo, useState } from 'react';
import { useCallback, useRef } from 'react';
import { type InputHTMLAttributes, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { ActionButton, FormField, PageHeader, SectionCard } from '../components/UI';
import AssetPresetPicker from '../components/AssetPresetPicker';
import ContractStructureSelect from '../components/ContractStructureSelect';
import { TransactionHashPanel } from '../components/TransactionHashPanel';
import NstSelect from '../components/NstSelect';
import DividendNoAdjustmentConsent from '../components/DividendNoAdjustmentConsent';
import { ASSET_PRESETS, CHINA_A_SHARE_MARKETS, resolveOrderAssetCategory, type AssetPreset } from '../constants/assetPresets';
import { getContractAddresses, TARGET_CHAIN_ID } from '../contracts/config';
import { useOptions, useWallet } from '../hooks';
import { useAlertDraft } from '../hooks/useAlertDraft';
import { validatePublicationDraft } from '../utils/publicationValidation';
import {
  buildSellerOrderCreateParams,
  calculateSellerOrderFinancials,
  formatSellerOrderMoney,
  formatTokenDisplayAmount,
  getSellerOrderDateRangeError,
  getSellerOrderCollectRows,
  MIN_SELLER_INITIAL_MARGIN_RATE,
  validateSellerOrderDraft,
} from '../utils/sellerOrderPresentation';
import {
  addDaysToDateInput,
  formatLocalDateInput,
  getRepublishDateRange,
} from '../utils/dateInput';

type Direction = 'sell_call' | 'sell_put';
type LiquidationRule = 'none' | 'strict';
type ContractStructure = 'option' | 'spread' | 'winwin';
type NumericLike = string | number | bigint;
type RepublishSourceOrder = {
  underlyingName?: string;
  underlyingCode?: string;
  market?: string;
  country?: string;
  refPrice?: string;
  assetCategory?: string;
  notionalUSDT?: NumericLike;
  premiumRate?: NumericLike;
  contractStructure?: NumericLike;
  direction?: NumericLike;
  expiryTimestamp?: NumericLike;
  createdAt?: NumericLike;
  exerciseDelay?: NumericLike;
  minMarginRate?: NumericLike;
  sellerAdditionalMarginRate?: NumericLike;
  sellerMaintenanceMarginRate?: NumericLike;
  sellerLiquidationMarginRate?: NumericLike;
  sellerWithdrawableMarginRate?: NumericLike;
  buyerMarginRate?: NumericLike;
  buyerAdditionalMarginRate?: NumericLike;
  buyerMaintenanceMarginRate?: NumericLike;
  buyerLiquidationMarginRate?: NumericLike;
  buyerMarginCallDeadline?: NumericLike;
  buyerWithdrawableMarginRate?: NumericLike;
  overnightRateBp?: NumericLike;
  profitShareRate?: NumericLike;
  sellerMarginCallDeadline?: NumericLike;
  marginCallDeadline?: NumericLike;
  arbitrationWindow?: NumericLike;
  liquidationRule?: NumericLike;
  consecutiveDays?: NumericLike;
  dailyLimitPercent?: NumericLike;
  feedRule?: NumericLike;
  dividendAdjustment?: boolean;
};
type RepublishLocationState = { mode?: string; sourceOrder?: RepublishSourceOrder };
type SellerOrderFieldErrors = {
  underlyingName?: string;
  underlyingCode?: string;
  initialMarginRate?: string;
  sellerAdditionalMarginRate?: string;
  sellerMaintenanceMarginRate?: string;
  sellerLiquidationMarginRate?: string;
  buyerMarginRate?: string;
  buyerMaintenanceMarginRate?: string;
  buyerLiquidationMarginRate?: string;
};

const DRAFT_STORAGE_KEY = 'nst-seller-order-draft';
const BUYER_MARGIN_LADDER_ERROR = '买方资金责任必须满足：强平触发线 < 追保触发线 < 初始保证金率。';
const BASE_ASSET_CATEGORIES = ['美股', '加密资产', '外汇', '大宗商品', '指数', '其他'];
const BASE_MARKETS = ['NASDAQ', 'NYSE', 'Binance', 'CME', 'COMEX'];
const BASE_REGIONS = ['中国', '美国', '欧洲', '全球'];
const uniqueValues = (values: string[]) => Array.from(new Set(values.filter(Boolean))).sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
const isStockAssetCategory = (value: string) => /股票|美股|A股|港股|中概股/i.test(value.trim());
const clampPercent = (value: string, min = 0, max = 100) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return min.toFixed(2);
  return Math.min(max, Math.max(min, parsed)).toFixed(2);
};
const sanitize = (value: string) => value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');
const FEED_RULE_OPTIONS = [
  { value: '0', label: '市价成交' },
  { value: '1', label: '跟量成交' },
  { value: '2', label: '5分钟均价' },
  { value: '3', label: '15分钟均价' },
  { value: '4', label: '30分钟均价' },
];

const contractStructureLabel = (value: ContractStructure) => {
  if (value === 'spread') return '差价结构';
  if (value === 'winwin') return '共赢结构';
  return '期权结构';
};
const moduleNumberLabel: Record<string, string> = {
  '1': '一',
  '2': '二',
  '3': '三',
  '4': '四',
  '5': '五',
  '6': '六',
};

const directionLabel = (value: Direction) => (value === 'sell_put' ? '卖出看跌' : '卖出看涨');
const feedRuleLabel = (value: string | number) => FEED_RULE_OPTIONS.find((option) => option.value === String(value))?.label || '市价成交';
const liquidationRuleLabel = (value: LiquidationRule) => (value === 'strict' ? '接受强平' : '不接受强平');

function ModuleCard({
  index,
  title,
  open,
  onToggle,
  children,
}: {
  index: string;
  title: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <SectionCard
      className="seller-order-section !overflow-visible"
      title={`模块${moduleNumberLabel[index] || index}：${title}`}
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

function InfoRow({ label, value, highlight = false }: { label: string; value: ReactNode; highlight?: boolean }) {
  return (
    <div className="flex min-h-[34px] items-center justify-between gap-4 border-b border-border/50 py-1.5 text-sm last:border-b-0">
      <span className="text-muted-foreground">{label}</span>
      <span className={`text-right font-semibold ${highlight ? 'text-primary' : 'text-foreground'}`}>{value || '--'}</span>
    </div>
  );
}

function SuffixInput({
  value,
  onChange,
  suffix,
  placeholder = '请输入',
  inputMode = 'decimal',
  error,
}: {
  value: string;
  onChange: (value: string) => void;
  suffix?: string;
  placeholder?: string;
  inputMode?: InputHTMLAttributes<HTMLInputElement>['inputMode'];
  error?: string;
}) {
  return (
    <div className={`flex overflow-hidden rounded-lg border bg-background/70 ${error ? 'border-destructive/60' : 'border-border'}`}>
      <input
        className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm text-foreground outline-none"
        value={value}
        inputMode={inputMode}
        placeholder={placeholder}
        aria-invalid={Boolean(error)}
        onChange={(event) => onChange(event.target.value)}
      />
      {suffix ? <span className="border-l border-border px-3 py-2 text-xs text-muted-foreground">{suffix}</span> : null}
    </div>
  );
}

function ReadonlyUnitField({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <FormField label={label}>
      <div className="flex overflow-hidden rounded-lg border border-border bg-background/45 text-sm text-muted-foreground">
        <div className="min-w-0 flex-1 px-3 py-2">{value}</div>
        {unit ? <span className="border-l border-border px-3 py-2 text-xs">{unit}</span> : null}
      </div>
    </FormField>
  );
}

function FormulaRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border/50 py-2 text-sm last:border-b-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="max-w-[62%] text-right font-medium text-foreground">{value}</span>
    </div>
  );
}

function SellerFeeConfirmation({
  structure,
  currency,
  notionalAmount,
  premiumRate,
  overnightRatePercent,
  profitShareRate,
  financials,
}: {
  structure: ContractStructure;
  currency: string;
  notionalAmount: number;
  premiumRate: string;
  overnightRatePercent: string;
  profitShareRate: string;
  financials: ReturnType<typeof calculateSellerOrderFinancials>;
}) {
  const overnightEnabled = structure === 'spread';
  const overnightDailyAmount = overnightEnabled ? (notionalAmount * Number(overnightRatePercent || 0)) / 100 : 0;
  const overnightRateText = overnightEnabled
    ? `${Number(overnightRatePercent || 0).toFixed(2)}%/天`
    : '0.00%/天（当前结构不适用）';

  return (
    <div className="seller-fee-confirm space-y-3">
      <div className="seller-fee-notice rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 text-sm leading-6 text-primary">
        你设置的是报价条件，最终成交费率需等待买方接受，成交后卖方按约定费用收取。
      </div>
      <div className="seller-fee-grid grid gap-3 sm:grid-cols-2">
        <FeeConfirmationCard label="卖方收取开仓费率" value={`${Number(premiumRate || 0).toFixed(2)}%`} synced />
        <FeeConfirmationCard label="卖方可收取开仓费" value={formatSellerOrderMoney(financials.openingFee, currency)} />
        <FeeConfirmationCard label="卖方收取隔夜利率" value={overnightRateText} synced={overnightEnabled} />
        <FeeConfirmationCard label="卖方可收取隔夜利息" value={`${formatSellerOrderMoney(overnightDailyAmount, currency)}/天${overnightEnabled ? '' : '（不适用）'}`} />
        {structure === 'winwin' ? (
          <>
            <FeeConfirmationCard label="卖方收取盈利分成" value={`${Number(profitShareRate || 0).toFixed(2)}%`} synced />
            <FeeConfirmationCard label="卖方可收取盈利分成" value="按最终成交收益计算" />
          </>
        ) : null}
        <FeeConfirmationCard label="报价费" value={`1 ${currency}`} />
        <FeeConfirmationCard label="协议费" value="名义本金 × 0.1%" />
      </div>
    </div>
  );
}

function FeeConfirmationCard({ label, value, synced = false }: { label: string; value: string; synced?: boolean }) {
  return (
    <div className={`seller-fee-card min-h-28 rounded-xl border p-4 ${synced ? 'border-primary/35 bg-primary/5' : 'border-border/80 bg-secondary/15'}`}>
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className={`mt-3 text-xl font-bold ${synced ? 'text-primary' : 'text-foreground'}`}>{value}</div>
      {synced ? <div className="mt-2 inline-flex rounded-full bg-primary/15 px-2 py-0.5 text-xs font-semibold text-primary">已同步</div> : null}
    </div>
  );
}

function SellerOrderConfirmation({
  form,
  notionalAmount,
  expiryDays,
  financials,
}: {
  form: {
    underlyingName: string;
    underlyingCode: string;
    settlementCurrency: string;
    contractStructure: ContractStructure;
    direction: Direction;
    premiumRate: string;
    overnightRateBp: string;
    profitShareRate: string;
    initialMarginRate: string;
    buyerMarginRate: string;
    exerciseDelay: string;
    feedRule: string;
    liquidationRule: LiquidationRule;
    startDate: string;
    endDate: string;
  };
  notionalAmount: number;
  expiryDays: number;
  financials: ReturnType<typeof calculateSellerOrderFinancials>;
}) {
  const isOption = form.contractStructure === 'option';
  const quoteRateLabel = form.contractStructure === 'winwin' ? '卖方报价盈利分成（可收取）' : '卖方报价开仓费率（可收取）';
  const quoteRateValue = form.contractStructure === 'winwin'
    ? `${Number(form.profitShareRate || 0).toFixed(2)}%（待买方接受）`
    : `${Number(form.premiumRate || 0).toFixed(2)}%（待买方接受）`;
  const confirmationFields = [
    ['标的名称', form.underlyingName || '--', false],
    ['标的代码', form.underlyingCode || '--', false],
    ['合约结构', contractStructureLabel(form.contractStructure), false],
    ['方向', directionLabel(form.direction), false],
    ['名义本金', `${formatTokenDisplayAmount(notionalAmount)} ${form.settlementCurrency}`, false],
    ['结算币种', form.settlementCurrency, false],
    ['合约期限', `${expiryDays}天（${form.startDate} ~ ${form.endDate}）`, false, true],
    [quoteRateLabel, quoteRateValue, true],
    [
      '卖方报价隔夜利率（可收取）',
      form.contractStructure === 'spread'
        ? `${Number(form.overnightRateBp || 0).toFixed(2)}%/天（待买方接受）`
        : '0.00%/天（当前结构不适用）',
      form.contractStructure === 'spread',
    ],
    ['卖方初始保证金率', `${Number(form.initialMarginRate || 0).toFixed(2)}%`, false],
    ['买方初始保证金率', isOption ? '无' : `${Number(form.buyerMarginRate || 0).toFixed(2)}%`, false],
    ['卖方类型', '开放 + 席位卖方', false],
    ['执行规则', `提前行权 T+${form.exerciseDelay} / ${feedRuleLabel(form.feedRule)} / ${liquidationRuleLabel(form.liquidationRule)}`, false],
  ] as const;

  const note = form.contractStructure === 'spread'
    ? '差价结构除收取开仓费外，还会按最终成交时间计算隔夜利息。'
    : form.contractStructure === 'winwin'
      ? '共赢结构除开仓费外，还将按最终成交条款计算盈利分成。'
      : '期权结构仅收取开仓费，卖方违约时开仓费优先补偿买方。';

  return (
    <div className="space-y-4">
      <div>
        <div className="mb-3 text-base font-semibold text-foreground">合约摘要</div>
        <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-border/70 bg-border/70">
          {confirmationFields.map(([label, value, highlight, full], index) => (
            <div key={`${label}-${index}`} className={`min-w-0 bg-card/95 px-4 py-3 ${full ? 'col-span-2' : ''} ${index < confirmationFields.length - 1 ? 'border-b border-border/70' : ''} ${!full && index % 2 === 1 ? 'border-l border-border/70' : ''}`}>
              <div className="text-xs text-muted-foreground">{label}</div>
              <div className={`mt-1 break-words text-sm font-semibold ${highlight ? 'text-primary' : 'text-foreground'}`}>{value}</div>
            </div>
          ))}
        </div>
      </div>

      <div>
        <div className="mb-3 text-base font-semibold text-foreground">费用总览</div>
        <div className="rounded-xl border border-border/70 bg-secondary/10 px-3">
          <FormulaRow label="卖方初始保证金" value={`${formatTokenDisplayAmount(notionalAmount)} × ${Number(form.initialMarginRate || 0).toFixed(2)}% = ${formatSellerOrderMoney(financials.sellerInitialMargin, form.settlementCurrency)}`} />
          <FormulaRow label="报价费" value={formatSellerOrderMoney(financials.platformFee, form.settlementCurrency)} />
        </div>
      </div>

      <div className="rounded-xl border border-primary/40 bg-primary/10 px-4 py-3">
        <div className="flex items-center justify-between gap-4">
          <span className="text-base font-semibold text-foreground">卖方需准备</span>
          <span className="text-2xl font-bold text-primary">{formatSellerOrderMoney(financials.modalLockedTotal, form.settlementCurrency)}</span>
        </div>
        <div className="mt-1 text-xs leading-5 text-muted-foreground">卖方初始保证金 {formatSellerOrderMoney(financials.sellerInitialMargin, form.settlementCurrency)} + 报价费 {formatSellerOrderMoney(financials.platformFee, form.settlementCurrency)}</div>
      </div>

      <div className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs leading-5 text-amber-100">{note}</div>
    </div>
  );
}

function SellerPublishConfirmModal({
  open,
  loading,
  structure,
  currency,
  notionalAmount,
  initialMarginRate,
  financials,
  onClose,
  onConfirm,
}: {
  open: boolean;
  loading: boolean;
  structure: ContractStructure;
  currency: string;
  notionalAmount: number;
  initialMarginRate: string;
  financials: ReturnType<typeof calculateSellerOrderFinancials>;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const [modalConfirmed, setModalConfirmed] = useState(false);

  if (!open) return null;

  const structureText = contractStructureLabel(structure);
  const sellerInitialFormula = `${formatTokenDisplayAmount(notionalAmount)} x ${initialMarginRate || '0.00'}% = ${formatSellerOrderMoney(financials.sellerInitialMargin, currency)}`;
  const platformFeeText = formatSellerOrderMoney(financials.platformFee, currency);
  const totalText = formatSellerOrderMoney(financials.modalLockedTotal, currency);

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/75 p-4 backdrop-blur-md sm:items-center" onClick={loading ? undefined : onClose}>
      <div
        className="relative w-full max-w-[520px] rounded-2xl border border-border/80 bg-card/95 p-5 shadow-2xl shadow-black/50 sm:p-6"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          className="absolute right-4 top-4 text-xl leading-none text-muted-foreground hover:text-foreground"
          onClick={onClose}
          disabled={loading}
          aria-label="关闭"
        >
          ×
        </button>

        <div className="text-center text-xl font-semibold text-foreground">确认发布卖方订单</div>
        <p className="mt-4 text-xs leading-5 text-muted-foreground">请确认已核对本次发布信息，发布后将按以下流程推进：</p>

        <div className="mt-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-xs leading-7 text-muted-foreground">
          <div className="flex gap-2"><span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-primary" /><span>提交后，订单将进入 <span className="font-semibold text-primary">卖方大厅</span> 公开展示；</span></div>
          <div className="flex gap-2"><span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-primary" /><span>发布后，您可在 <span className="font-semibold text-primary">我的订单 / 报价中</span> 查看该订单；</span></div>
          <div className="flex gap-2"><span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-primary" /><span>订单有效期为 <span className="font-semibold text-primary">60 分钟</span>；</span></div>
          <div className="flex gap-2"><span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-primary" /><span>在有买方选择成交前，您可随时 <span className="font-semibold text-amber-300">取消发布订单</span>；</span></div>
          <div className="flex gap-2"><span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-primary" /><span>买方选择成交后，系统自动发起初始喂价；喂价回传后，由卖方确认成交或拒绝成交；</span></div>
        </div>

        <div className="mt-5 flex items-center justify-between gap-3">
          <div className="text-base font-semibold text-foreground">预估冻结 / 扣除资金</div>
          <span className="rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">{structureText}</span>
        </div>

        <div className="mt-3 overflow-hidden rounded-xl border border-border/70 bg-background/40">
          <div className="grid grid-cols-[1fr_auto] gap-4 border-b border-border/60 px-4 py-3 text-sm">
            <span className="text-muted-foreground">卖方初始保证金</span>
            <span className="text-right font-semibold text-foreground">{sellerInitialFormula}</span>
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-4 border-b border-border/60 px-4 py-3 text-sm">
            <span className="text-muted-foreground">平台费</span>
            <span className="text-right font-semibold text-foreground">{platformFeeText}</span>
          </div>
          <div className="flex items-center justify-between gap-4 px-4 py-4">
            <span className="text-sm font-semibold text-muted-foreground">本次实际需准备</span>
            <span className="text-xl font-bold text-primary">{totalText}</span>
          </div>
        </div>

        <p className="mt-3 text-xs leading-5 text-muted-foreground">
          首次使用时钱包需先完成一次 USDT 可复用授权；授权额度不是支出。本次实际扣除或锁定仅为 {totalText}，后续对同一合约操作通常只需确认一笔交易。
        </p>

        <label className="mt-3 flex cursor-pointer items-start gap-2 text-xs leading-5 text-muted-foreground">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 rounded border-border bg-background accent-primary"
            checked={modalConfirmed}
            onChange={(event) => setModalConfirmed(event.target.checked)}
            disabled={loading}
          />
          <span>我已确认以上内容，并确认发布卖方订单。</span>
        </label>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <ActionButton variant="ghost" className="w-full" onClick={onClose} disabled={loading}>
            返回修改
          </ActionButton>
          <ActionButton className="w-full" onClick={onConfirm} disabled={loading || !modalConfirmed}>
            {loading ? '发布中...' : '确认发布'}
          </ActionButton>
        </div>
      </div>
    </div>
  );
}

function SellerOrderPreview({
  form,
  notionalAmount,
  expiryDays,
  financials,
}: {
  form: {
    underlyingName: string;
    underlyingCode: string;
    settlementCurrency: string;
    contractStructure: ContractStructure;
    direction: Direction;
    premiumRate: string;
    overnightRateBp: string;
    profitShareRate: string;
    initialMarginRate: string;
  };
  notionalAmount: number;
  expiryDays: number;
  financials: ReturnType<typeof calculateSellerOrderFinancials>;
}) {
  const collectRows = getSellerOrderCollectRows(form.contractStructure, {
    notionalAmount,
    premiumRate: Number(form.premiumRate || 0),
    openingFee: financials.openingFee,
    overnightRatePercent: Number(form.overnightRateBp || 0),
    overnightInterest: financials.overnightInterest,
    profitShareRate: Number(form.profitShareRate || 0),
    expiryDays,
    currency: form.settlementCurrency,
  });

  return (
    <SectionCard title="预览" className="h-fit lg:sticky lg:top-24">
      <div className="space-y-3 text-sm">
        <InfoRow label="标的" value={`${form.underlyingName || '--'} / ${form.underlyingCode || '--'}`} />
        <InfoRow label="结构" value={contractStructureLabel(form.contractStructure)} />
        <InfoRow label="方向" value={directionLabel(form.direction)} />
        <InfoRow label="名义本金" value={`${formatTokenDisplayAmount(notionalAmount)} ${form.settlementCurrency}`} />
        <InfoRow label="期限" value={`${expiryDays}天`} />
        <InfoRow label="开仓费率" value={`${form.premiumRate || '0.00'}%`} highlight />
        {form.contractStructure === 'spread' ? <InfoRow label="隔夜利息费率" value={`${form.overnightRateBp || '0.00'}%/天`} highlight /> : null}
        {form.contractStructure === 'winwin' ? <InfoRow label="分成比例" value={`${form.profitShareRate || '0.00'}%`} highlight /> : null}
      </div>

      <div className="mt-4 rounded-lg border border-border/70 bg-secondary/10 p-3">
        <div className="text-xs font-semibold text-muted-foreground">卖方需锁定</div>
        <div className="mt-1 text-xl font-bold text-emerald-300">{formatSellerOrderMoney(financials.sellerLockedTotal, form.settlementCurrency)}</div>
        <div className="mt-1 text-xs leading-5 text-muted-foreground">
          发布时仅锁定保证金；报价费另行立即扣除
        </div>
      </div>

      <div className="mt-4 space-y-2">
        <div className="text-xs font-semibold text-muted-foreground">卖方可收取</div>
        {collectRows.map((row) => (
          <div key={row.label} className="rounded-lg border border-border/60 bg-secondary/10 px-3 py-2">
            <div className="text-xs text-muted-foreground">{row.label}</div>
            <div className="mt-1 text-xs font-medium text-foreground">{row.value}</div>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}

export function CreateSellerOrder() {
  const navigate = useNavigate();
  const location = useLocation();
  const { isConnected, account, chainId } = useWallet();
  const walletDraftStorageKey = account && chainId ? `${DRAFT_STORAGE_KEY}:${chainId}:${account.toLowerCase()}` : '';
  const { createSellerOrder, loading, error } = useOptions();
  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitProgress, setSubmitProgress] = useState('');
  const [submitTxHash, setSubmitTxHash] = useState('');
  const submitLock = useRef(false);
  const [fieldErrors, setFieldErrors] = useState<SellerOrderFieldErrors>({});
  const [republishNotice, setRepublishNotice] = useState('');
  const [draftNotice, setDraftNotice] = useState('');
  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [form, setForm] = useState({
    underlyingName: 'Ethereum',
    underlyingCode: 'ETH',
    market: 'Crypto',
    country: 'Global',
    refPrice: '3500',
    assetCategory: '加密资产',
    notionalUSDT: '50000',
    premiumRate: '3.50',
    contractStructure: 'option' as ContractStructure,
    settlementCurrency: 'USDT',
    direction: 'sell_call' as Direction,
    startDate: formatLocalDateInput(new Date()),
    endDate: addDaysToDateInput(formatLocalDateInput(new Date()), 7),
    exerciseDelay: '1',
    initialMarginRate: '10.00',
    sellerAdditionalMarginRate: '3.00',
    sellerMaintenanceMarginRate: '5.00',
    sellerLiquidationMarginRate: '1.00',
    sellerWithdrawableMarginRate: '',
    buyerMarginRate: '10.00',
    buyerAdditionalMarginRate: '3.00',
    buyerMaintenanceMarginRate: '3.00',
    buyerLiquidationMarginRate: '1.00',
    buyerMarginCallHours: '',
    buyerWithdrawableMarginRate: '',
    overnightRateBp: '0.05',
    profitShareRate: '20.00',
    marginCallDeadline: '12',
    arbitrationWindow: '24',
    liquidationRule: 'none' as LiquidationRule,
    consecutiveDays: '1',
    dailyLimitPercent: '0',
    feedRule: '0',
    dividendAdjustment: false,
  });
  const [dividendNoAdjustmentConfirmed, setDividendNoAdjustmentConfirmed] = useState(true);
  const clearAlertsDraft = useAlertDraft('seller-order', account, chainId, form, saved => setForm({ ...saved, dividendAdjustment: false }));
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    '1': true,
    '2': true,
    '3': true,
    '4': true,
    '5': true,
  });
  const [confirmed, setConfirmed] = useState(false);

  useEffect(() => {
    const state = location.state as RepublishLocationState | null;
    if (state?.mode !== 'republish-seller-order' || !state.sourceOrder) return;
    const source = state.sourceOrder;
    const { startDate, endDate } = getRepublishDateRange(
      source.createdAt,
      source.expiryTimestamp
    );
    setForm((prev) => ({
      ...prev,
      underlyingName: source.underlyingName || prev.underlyingName,
      underlyingCode: source.underlyingCode || prev.underlyingCode,
      market: source.market || prev.market,
      country: source.country || prev.country,
      refPrice: source.refPrice || prev.refPrice,
      assetCategory: resolveOrderAssetCategory(source, prev.assetCategory),
      notionalUSDT: source.notionalUSDT ? String(source.notionalUSDT) : '',
      premiumRate: source.premiumRate ? (Number(source.premiumRate) / 100).toFixed(2) : prev.premiumRate,
      contractStructure: (Number(source.contractStructure || 0) === 2 ? 'winwin' : Number(source.contractStructure || 0) === 1 ? 'spread' : 'option') as ContractStructure,
      direction: (String(source.direction).toUpperCase() === 'PUT' || Number(source.direction) === 1 ? 'sell_put' : 'sell_call') as Direction,
      startDate,
      endDate,
      exerciseDelay: String(source.exerciseDelay ?? prev.exerciseDelay),
      initialMarginRate: source.minMarginRate ? (Number(source.minMarginRate) / 100).toFixed(2) : prev.initialMarginRate,
      sellerAdditionalMarginRate: source.sellerAdditionalMarginRate ? (Number(source.sellerAdditionalMarginRate) / 100).toFixed(2) : prev.sellerAdditionalMarginRate,
      sellerMaintenanceMarginRate: source.sellerMaintenanceMarginRate ? (Number(source.sellerMaintenanceMarginRate) / 100).toFixed(2) : prev.sellerMaintenanceMarginRate,
      sellerLiquidationMarginRate: source.sellerLiquidationMarginRate ? (Number(source.sellerLiquidationMarginRate) / 100).toFixed(2) : prev.sellerLiquidationMarginRate,
      sellerWithdrawableMarginRate: source.sellerWithdrawableMarginRate ? (Number(source.sellerWithdrawableMarginRate) / 100).toFixed(2) : prev.sellerWithdrawableMarginRate,
      buyerMarginRate: Number(source.contractStructure || 0) === 0 ? '0.00' : source.buyerMarginRate ? (Number(source.buyerMarginRate) / 100).toFixed(2) : '10.00',
      buyerAdditionalMarginRate: source.buyerAdditionalMarginRate ? (Number(source.buyerAdditionalMarginRate) / 100).toFixed(2) : prev.buyerAdditionalMarginRate,
      buyerMaintenanceMarginRate: Number(source.contractStructure || 0) === 0 ? '0.00' : source.buyerMaintenanceMarginRate ? (Number(source.buyerMaintenanceMarginRate) / 100).toFixed(2) : '3.00',
      buyerLiquidationMarginRate: Number(source.contractStructure || 0) === 0 ? '0.00' : source.buyerLiquidationMarginRate ? (Number(source.buyerLiquidationMarginRate) / 100).toFixed(2) : '1.00',
      buyerMarginCallHours: Number(source.contractStructure || 0) === 0
        ? ''
        : source.buyerMarginCallDeadline
          ? String(Math.max(1, Math.round(Number(source.buyerMarginCallDeadline) / 3600)))
          : '12',
      buyerWithdrawableMarginRate: source.buyerWithdrawableMarginRate ? (Number(source.buyerWithdrawableMarginRate) / 100).toFixed(2) : prev.buyerWithdrawableMarginRate,
      overnightRateBp: source.overnightRateBp ? (Number(source.overnightRateBp) / 100).toFixed(2) : prev.overnightRateBp,
      profitShareRate: source.profitShareRate ? (Number(source.profitShareRate) / 100).toFixed(2) : prev.profitShareRate,
      marginCallDeadline: source.sellerMarginCallDeadline || source.marginCallDeadline ? String(Math.max(1, Math.round(Number(source.sellerMarginCallDeadline || source.marginCallDeadline) / 3600))) : prev.marginCallDeadline,
      arbitrationWindow: String(Math.max(1, Math.round(Number(source.arbitrationWindow || 86400) / 3600))),
      liquidationRule: Number(source.liquidationRule || 0) === 0 ? 'none' : 'strict',
      consecutiveDays: String(source.consecutiveDays || 1),
      dailyLimitPercent: String(source.dailyLimitPercent || 0),
      feedRule: String(source.feedRule || 0),
      dividendAdjustment: false,
    }));
    setRepublishNotice('已继承原报价的基础信息，请重新确认保证金率、报价费率、隔夜利息、报价金额和追保时限等实时参数。');
  }, [location.state]);

  useEffect(() => {
    const state = location.state as RepublishLocationState | null;
    if (state?.mode === 'republish-seller-order') return;
    if (!walletDraftStorageKey) return;
    const rawDraft = localStorage.getItem(walletDraftStorageKey);
    if (!rawDraft) return;
    try {
      const draft = JSON.parse(rawDraft) as { form?: Partial<typeof form> };
      if (draft.form) {
        setForm((prev) => ({ ...prev, ...draft.form, dividendAdjustment: false }));
        setDraftNotice('已恢复上次保存的卖方报价草稿。');
      }
    } catch {
      localStorage.removeItem(walletDraftStorageKey);
    }
  }, [location.state, walletDraftStorageKey]);

  const expiryDays = useMemo(() => Math.max(1, Math.round((new Date(form.endDate).getTime() - new Date(form.startDate).getTime()) / 86400000)), [form.startDate, form.endDate]);
  const dateRangeError = useMemo(() => getSellerOrderDateRangeError(form.startDate, form.endDate), [form.startDate, form.endDate]);
  const notionalAmount = useMemo(() => Number(form.notionalUSDT || 0), [form.notionalUSDT]);
  const financials = useMemo(() => calculateSellerOrderFinancials({
    notionalAmount,
    initialMarginRate: Number(form.initialMarginRate || 0),
    premiumRate: Number(form.premiumRate || 0),
    overnightRatePercent: Number(form.overnightRateBp || 0),
    profitShareRate: Number(form.profitShareRate || 0),
    expiryDays,
  }), [expiryDays, form.initialMarginRate, form.overnightRateBp, form.premiumRate, form.profitShareRate, notionalAmount]);
  const marginAmount = financials.sellerInitialMargin;
  const isStockAsset = useMemo(() => isStockAssetCategory(form.assetCategory), [form.assetCategory]);
  const assetCategoryOptions = useMemo(() => uniqueValues([...BASE_ASSET_CATEGORIES, ...ASSET_PRESETS.map((preset) => preset.assetCategory)]), []);
  const marketOptions = useMemo(() => {
    const allMarkets = uniqueValues([...BASE_MARKETS, ...ASSET_PRESETS.map((preset) => preset.market)]);
    return [...CHINA_A_SHARE_MARKETS, ...allMarkets.filter((market) => !CHINA_A_SHARE_MARKETS.includes(market as typeof CHINA_A_SHARE_MARKETS[number]))];
  }, []);
  const regionOptions = useMemo(() => uniqueValues([...BASE_REGIONS, ...ASSET_PRESETS.map((preset) => preset.country)]), []);

  const clearFieldError = useCallback((key: keyof SellerOrderFieldErrors) => {
    setFieldErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  }, []);

  const setField = useCallback(<K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    const isSellerMarginLadderField = key === 'initialMarginRate' || key === 'sellerMaintenanceMarginRate' || key === 'sellerLiquidationMarginRate';
    if (isSellerMarginLadderField) {
      // These three values form one constraint. Do not leave stale errors on sibling fields after one is corrected.
      setFieldErrors((prev) => (
        prev.initialMarginRate || prev.sellerMaintenanceMarginRate || prev.sellerLiquidationMarginRate
          ? { ...prev, initialMarginRate: undefined, sellerMaintenanceMarginRate: undefined, sellerLiquidationMarginRate: undefined }
          : prev
      ));
    } else if (
      key === 'underlyingName' ||
      key === 'underlyingCode' ||
      key === 'sellerAdditionalMarginRate' ||
      key === 'buyerMarginRate' ||
      key === 'buyerMaintenanceMarginRate' ||
      key === 'buyerLiquidationMarginRate'
    ) {
      clearFieldError(key);
    }
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'contractStructure') {
        if (value === 'option') {
          next.buyerMarginRate = '0.00';
          next.buyerAdditionalMarginRate = '';
          next.buyerMaintenanceMarginRate = '0.00';
          next.buyerLiquidationMarginRate = '0.00';
          next.buyerMarginCallHours = '';
          next.buyerWithdrawableMarginRate = '';
          if (Number(prev.premiumRate || 0) <= 0) next.premiumRate = '3.50';
        } else if (prev.contractStructure === 'option') {
          next.buyerMarginRate = '10.00';
          next.buyerAdditionalMarginRate = '3.00';
          next.buyerMaintenanceMarginRate = '3.00';
          next.buyerLiquidationMarginRate = '1.00';
          next.buyerMarginCallHours = '12';
          next.buyerWithdrawableMarginRate = '';
          if (value === 'spread' && Number(prev.overnightRateBp || 0) <= 0) next.overnightRateBp = '0.05';
          if (value === 'winwin' && Number(prev.profitShareRate || 0) <= 0) next.profitShareRate = '20.00';
        } else if (value === 'spread') {
          if (Number(prev.overnightRateBp || 0) <= 0) next.overnightRateBp = '0.05';
        } else if (value === 'winwin' && Number(prev.profitShareRate) === 0) {
          next.profitShareRate = '20.00';
        }
      }
      return next;
    });
  }, [clearFieldError]);

  const structureFeeField = useMemo(() => {
    if (form.contractStructure === 'spread') {
      return {
        label: '收取隔夜利息费率（%/天）',
        value: form.overnightRateBp,
        helper: '卖方固定收取的每日隔夜利息费率',
        onChange: (value: string) => setField('overnightRateBp', sanitize(value)),
        onBlur: (value: string) => setField('overnightRateBp', clampPercent(value, 0, 100)),
      };
    }
    if (form.contractStructure === 'winwin') {
      return {
        label: '收取分成比例（%）',
        value: form.profitShareRate,
        helper: '卖方要求的盈利分成比例',
        onChange: (value: string) => setField('profitShareRate', sanitize(value)),
        onBlur: (value: string) => setField('profitShareRate', clampPercent(value)),
      };
    }
    return null;
  }, [form.contractStructure, form.overnightRateBp, form.profitShareRate, setField]);

  const setQuickExpiry = (days: number) => {
    setField('endDate', addDaysToDateInput(form.startDate, days));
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

  const validateFieldErrors = () => {
    const nextErrors: SellerOrderFieldErrors = {
      underlyingName: form.underlyingName.trim() ? undefined : '标的名称未填写',
      underlyingCode: form.underlyingCode.trim() ? undefined : '标的代码未填写',
      initialMarginRate: undefined,
      sellerAdditionalMarginRate: undefined,
      sellerMaintenanceMarginRate: undefined,
      sellerLiquidationMarginRate: undefined,
      buyerMarginRate: undefined,
      buyerMaintenanceMarginRate: undefined,
      buyerLiquidationMarginRate: undefined,
    };

    const sellerInitial = Number(form.initialMarginRate || 0);
    if (!form.initialMarginRate || sellerInitial <= 0) {
      nextErrors.initialMarginRate = '请重新填写卖方初始保证金率。';
    } else if (sellerInitial < MIN_SELLER_INITIAL_MARGIN_RATE) {
      nextErrors.initialMarginRate = `卖方初始保证金率不能低于 ${MIN_SELLER_INITIAL_MARGIN_RATE}%。`;
    }
    if (!form.sellerAdditionalMarginRate || Number(form.sellerAdditionalMarginRate) <= 0) {
      nextErrors.sellerAdditionalMarginRate = '请填写卖方单次最低追加保证金率。';
    }
    const sellerMarginTrigger = Number(form.sellerMaintenanceMarginRate || 0);
    const sellerLiquidationTrigger = Number(form.sellerLiquidationMarginRate || 0);
    if (sellerMarginTrigger <= 0) {
      nextErrors.sellerMaintenanceMarginRate = '请重新填写卖方追保触发线。';
    } else if (sellerLiquidationTrigger <= 0) {
      nextErrors.sellerLiquidationMarginRate = '请重新填写卖方强平触发线。';
    } else if (sellerInitial > 0 && sellerInitial <= sellerMarginTrigger) {
      nextErrors.initialMarginRate = '卖方初始保证金率必须高于追保触发线。';
    } else if (sellerMarginTrigger <= sellerLiquidationTrigger) {
      nextErrors.sellerMaintenanceMarginRate = '卖方追保触发线必须高于强平触发线。';
    }

    if (form.contractStructure !== 'option') {
      const buyerInitial = Number(form.buyerMarginRate);
      const buyerMarginTrigger = Number(form.buyerMaintenanceMarginRate);
      const buyerLiquidationTrigger = Number(form.buyerLiquidationMarginRate);
      if (buyerInitial < 5) nextErrors.buyerMarginRate = '买方初始保证金率不能低于 5%。';
      if (!(buyerLiquidationTrigger > 0 && buyerMarginTrigger > 0 && buyerInitial > 0 && buyerLiquidationTrigger < buyerMarginTrigger && buyerMarginTrigger < buyerInitial)) {
        nextErrors.buyerMaintenanceMarginRate = BUYER_MARGIN_LADDER_ERROR;
        nextErrors.buyerLiquidationMarginRate = BUYER_MARGIN_LADDER_ERROR;
      }
    }

    setFieldErrors(nextErrors);
    return nextErrors;
  };

  const getFirstMarginValidationError = (errors: SellerOrderFieldErrors) => (
    errors.initialMarginRate ||
    errors.sellerAdditionalMarginRate ||
    errors.sellerMaintenanceMarginRate ||
    errors.sellerLiquidationMarginRate ||
    errors.buyerMarginRate ||
    errors.buyerMaintenanceMarginRate ||
    errors.buyerLiquidationMarginRate ||
    ''
  );

  const getAssetRequiredError = () => {
    const missingFields = [
      !form.underlyingName.trim() ? '标的名称' : '',
      !form.underlyingCode.trim() ? '标的代码' : '',
    ].filter(Boolean);
    return missingFields.length ? `${missingFields.join('、')}未填写。` : '';
  };

  const validate = () => {
    const publicationError = validatePublicationDraft(form);
    if (publicationError) return publicationError;
    if (isStockAsset && !dividendNoAdjustmentConfirmed) return '请勾选“分红不调整（确认同意）”后继续。';
    const fieldErrors = validateFieldErrors();
    const fieldError = getAssetRequiredError() || getFirstMarginValidationError(fieldErrors);
    const draftError = validateSellerOrderDraft({
      underlyingName: form.underlyingName,
      underlyingCode: form.underlyingCode,
      notionalUSDT: form.notionalUSDT,
      premiumRate: form.premiumRate,
      contractStructure: form.contractStructure,
      settlementCurrency: form.settlementCurrency,
      overnightRatePercent: form.overnightRateBp,
      profitShareRate: form.profitShareRate,
      initialMarginRate: form.initialMarginRate,
      sellerAdditionalMarginRate: form.sellerAdditionalMarginRate,
      sellerMaintenanceMarginRate: form.sellerMaintenanceMarginRate,
      sellerLiquidationMarginRate: form.sellerLiquidationMarginRate,
      buyerMarginRate: form.buyerMarginRate,
      buyerMaintenanceMarginRate: form.buyerMaintenanceMarginRate,
      buyerLiquidationMarginRate: form.buyerLiquidationMarginRate,
      marginCallDeadline: form.marginCallDeadline,
      startDate: form.startDate,
      endDate: form.endDate,
    });
    return fieldError || draftError || '';
  };

  const getValidationSectionKey = () => {
    if (!form.underlyingName.trim() || !form.underlyingCode.trim()) return '1';
    if (dateRangeError || validatePublicationDraft(form)) return '2';
    return '4';
  };

  const saveDraft = () => {
    if (!walletDraftStorageKey) { setDraftNotice('请先连接钱包，以保存钱包隔离的订单草稿。'); return; }
    localStorage.setItem(walletDraftStorageKey, JSON.stringify({ form, savedAt: Date.now() }));
    setDraftNotice('草稿已保存到当前浏览器。');
  };

  const requestPublishConfirmation = () => {
    setSubmitError('');
    const validationError = validate();
    if (validationError) {
      setOpenSections((prev) => ({ ...prev, [getValidationSectionKey()]: true }));
      setPublishConfirmOpen(false);
      setSubmitError(validationError);
      return;
    }
    if (!confirmed) {
      setSubmitError('请先确认标的信息、合约参数、履约责任、卖方费用和报价订单确认信息。');
      return;
    }
    setPublishConfirmOpen(true);
  };

  const handleSubmit = async () => {
    if (submitLock.current) return;
    setSubmitError('');
    const validationError = validate();
    if (validationError) {
      setOpenSections((prev) => ({ ...prev, [getValidationSectionKey()]: true }));
      setPublishConfirmOpen(false);
      setSubmitError(validationError);
      return;
    }
    try {
      const settlementToken = getContractAddresses(TARGET_CHAIN_ID).USDT;
      submitLock.current = true;
      setSubmitTxHash('');
      setSubmitProgress('正在准备卖方报价订单');
      await createSellerOrder(buildSellerOrderCreateParams({
        form: { ...form, dividendAdjustment: false },
        marginAmount,
        isStockAsset,
        settlementToken,
      }), setSubmitProgress);
      localStorage.removeItem(walletDraftStorageKey);
      setSubmitted(true);
      clearAlertsDraft();
      navigate('/seller-hall');
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '发布卖方订单失败，请检查钱包和参数后重试。');
      setSubmitTxHash((err as { txHash?: string }).txHash || '');
      setSubmitProgress('');
    } finally {
      setPublishConfirmOpen(false);
      submitLock.current = false;
    }
  };

  const toggleSection = (key: string) => setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));

  if (!isConnected) {
    return <SectionCard><div className="text-center text-sm text-muted-foreground">请先连接钱包后再创建卖方挂单。</div></SectionCard>;
  }
  if (submitted) {
    return (
      <div className="mx-auto flex min-h-[calc(100vh-96px)] max-w-2xl items-start justify-center px-4 pb-10 pt-16 sm:pt-20">
        <SectionCard className="w-full border-primary/25 bg-card/95 shadow-[0_18px_48px_rgba(0,0,0,0.32)]">
          <div className="space-y-5 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-primary/35 bg-primary/12 text-xl font-bold text-primary">✓</div>
            <div className="space-y-2">
              <h2 className="text-2xl font-semibold text-foreground">卖方订单已发布</h2>
              <p className="text-sm text-muted-foreground">卖方挂单已提交到 NST 市场。</p>
            </div>
            <ActionButton className="min-w-40" onClick={() => navigate('/orders')}>查看我的订单</ActionButton>
          </div>
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="seller-order-page mx-auto max-w-5xl space-y-4">
      <PageHeader
        title="卖方 · 创建报价订单"
        sticky
        action={
          <div className="flex gap-2">
            <ActionButton variant="ghost" onClick={() => setHelpOpen((current) => !current)}>帮助中心</ActionButton>
            <ActionButton variant="ghost" onClick={() => navigate('/seller-hall')}>返回</ActionButton>
          </div>
        }
      />
      {helpOpen ? (
        <SectionCard className="border-blue-400/25 bg-blue-400/10 text-sm leading-6 text-blue-100">
          设置报价条件后，订单进入卖方大厅并等待买方匹配。差价结构会收取隔夜利息，共赢结构会按最终盈利收取分成；发布前请确认保证金风控线满足强平触发线小于追保触发线，小于初始保证金率。
        </SectionCard>
      ) : null}
      {republishNotice ? (
        <SectionCard className="border-amber-400/30 bg-amber-400/10 text-sm text-amber-100">{republishNotice}</SectionCard>
      ) : null}

      <SectionCard className="!overflow-visible border-primary/25 bg-primary/5">
        <div className="grid gap-3 md:grid-cols-[220px_minmax(0,1fr)] md:items-center">
          <div>
            <div className="text-sm font-semibold text-foreground">当前合约结构</div>
          </div>
          <ContractStructureSelect value={form.contractStructure} onChange={(value) => setField('contractStructure', value)} />
        </div>
      </SectionCard>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
      <ModuleCard index="1" title="标的信息" open={openSections['1']} onToggle={() => toggleSection('1')}>
        <div className="space-y-5">
          <div className="space-y-3">
            <AssetPresetPicker selectedCategory={form.assetCategory} onSelect={applyAssetPreset} />
          </div>

          <div className="space-y-3 border-t border-border/60 pt-5">
            <div className="seller-order-mobile-grid-2 grid gap-4 md:grid-cols-2">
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

          <div className="space-y-3 border-t border-border/60 pt-5">
            <div className="seller-order-mobile-grid-2 grid gap-4 md:grid-cols-2">
              <FormField label="交易市场">
                <DatalistInput
                  id="seller-order-market-options"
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
              <FormField label="资产类别">
                <DatalistInput
                  id="seller-order-asset-category-options"
                  value={form.assetCategory}
                  options={assetCategoryOptions}
                  placeholder="选择或输入资产类别"
                  onChange={(value) => setField('assetCategory', value)}
                />
              </FormField>
              <FormField label="所属区域">
                <DatalistInput
                  id="seller-order-region-options"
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
      </ModuleCard>

      <ModuleCard index="2" title="合约参数" open={openSections['2']} onToggle={() => toggleSection('2')}>
        <div className="space-y-5">
          <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
            <FormField label="方向">
              <NstSelect value={form.direction} onChange={(value) => setField('direction', value as Direction)} options={[{ value: 'sell_call', label: '卖出看涨' }, { value: 'sell_put', label: '卖出看跌' }]} />
            </FormField>
            <div className="seller-order-direction-grid grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setField('direction', 'sell_call')}
                className={`rounded-xl border px-4 py-3 text-left transition-colors ${form.direction === 'sell_call' ? 'border-primary/60 bg-primary/12 text-primary' : 'border-border bg-secondary/15 text-muted-foreground hover:text-foreground'}`}
              >
                <div className="text-sm font-semibold">卖出看涨</div>
                <div className="mt-1 text-xs opacity-80">Call · 绿色方向</div>
              </button>
              <button
                type="button"
                onClick={() => setField('direction', 'sell_put')}
                className={`rounded-xl border px-4 py-3 text-left transition-colors ${form.direction === 'sell_put' ? 'border-rose-400/60 bg-rose-500/12 text-rose-300' : 'border-border bg-secondary/15 text-muted-foreground hover:text-foreground'}`}
              >
                <div className="text-sm font-semibold">卖出看跌</div>
                <div className="mt-1 text-xs opacity-80">Put · 红色方向</div>
              </button>
            </div>
          </div>

          <div className="seller-order-contract-main-grid grid gap-4 md:grid-cols-[minmax(0,1fr)_180px_minmax(0,1fr)]">
            <FormField label={`名义本金 (${form.settlementCurrency || 'USDT'})`}>
              <input className="nst-input" inputMode="decimal" value={form.notionalUSDT} onChange={(e) => setField('notionalUSDT', sanitize(e.target.value))} />
            </FormField>
            <FormField label="结算币种">
              <NstSelect value={form.settlementCurrency} onChange={(value) => setField('settlementCurrency', value)} options={[{ value: 'USDT', label: 'USDT' }, { value: 'USDC', label: 'USDC（链上暂未接入）', disabled: true }]} />
            </FormField>
            <FormField label="收取开仓费率（%）">
              <div className="rounded-xl border border-emerald-400/35 bg-emerald-500/10 p-1">
                <input
                  className="nst-input border-emerald-400/40 bg-background/80 text-emerald-100 focus:border-emerald-300"
                  type="number"
                  step="0.01"
                  value={form.premiumRate}
                  onChange={(e) => setField('premiumRate', sanitize(e.target.value))}
                  onBlur={(e) => setField('premiumRate', clampPercent(e.target.value, 0.01))}
                />
                <div className="px-3 pb-2 pt-1 text-xs text-emerald-200">卖方固定收取的开仓费率</div>
              </div>
            </FormField>
          </div>

          {structureFeeField ? (
            <div className="seller-order-structure-fee-grid grid gap-4 md:grid-cols-[minmax(0,1fr)_180px_minmax(0,1fr)]">
              <div className="hidden md:block" />
              <div className="hidden md:block" />
              <FormField label={structureFeeField.label}>
                <div className="rounded-xl border border-blue-400/35 bg-blue-500/10 p-1">
                  <input
                    className="nst-input border-blue-400/40 bg-background/80 text-blue-100 focus:border-blue-300"
                    type="number"
                    step="0.01"
                    value={structureFeeField.value}
                    onChange={(e) => structureFeeField.onChange(e.target.value)}
                    onBlur={(e) => structureFeeField.onBlur(e.target.value)}
                  />
                  <div className="px-3 pb-2 pt-1 text-xs text-blue-200">{structureFeeField.helper}</div>
                </div>
              </FormField>
            </div>
          ) : null}

          <div className="seller-order-date-grid grid gap-4 md:grid-cols-[1fr_1fr_160px]">
            <FormField label="合约期限：起始日期" error={dateRangeError || undefined}>
              <input className={`nst-input ${dateRangeError ? 'border-destructive/60 focus:border-destructive' : ''}`} type="date" value={form.startDate} onChange={(e) => setField('startDate', e.target.value)} aria-invalid={Boolean(dateRangeError)} />
            </FormField>
            <FormField label="结束日期" error={dateRangeError ? '结束日期必须晚于起始日期。' : undefined}>
              <input className={`nst-input ${dateRangeError ? 'border-destructive/60 focus:border-destructive' : ''}`} type="date" value={form.endDate} onChange={(e) => setField('endDate', e.target.value)} aria-invalid={Boolean(dateRangeError)} />
            </FormField>
            <FormField label="快捷期限">
              <NstSelect value={expiryDays} onChange={(value) => setQuickExpiry(Number(value))} options={[7, 14, 30, 60, 90].map((days) => ({ value: days, label: `${days} 天` }))} />
            </FormField>
          </div>

          <div className="rounded-xl border border-border/70 bg-secondary/15 p-4 text-sm text-muted-foreground">
            <span className="font-semibold text-foreground">周期总结：</span>
            当前合约结构为 {contractStructureLabel(form.contractStructure)}，合约期限约 {expiryDays} 天。
          </div>
        </div>
      </ModuleCard>

      <ModuleCard index="3" title="卖方费用确认" open={openSections['3']} onToggle={() => toggleSection('3')}>
        <SellerFeeConfirmation
          structure={form.contractStructure}
          currency={form.settlementCurrency}
          notionalAmount={notionalAmount}
          premiumRate={form.premiumRate}
          overnightRatePercent={form.overnightRateBp}
          profitShareRate={form.profitShareRate}
          financials={financials}
        />
      </ModuleCard>

      <ModuleCard index="4" title="履约责任与协商规则" open={openSections['4']} onToggle={() => toggleSection('4')}>
        <div className="space-y-5">
          <div>
            <div className="mb-3 text-base font-semibold text-foreground">4.1 卖方资金责任</div>
            <div className="seller-order-mobile-grid-2 grid gap-3 sm:grid-cols-2">
              <FormField label="卖方初始保证金率" error={fieldErrors.initialMarginRate}><SuffixInput value={form.initialMarginRate} suffix="%" error={fieldErrors.initialMarginRate} onChange={(value) => setField('initialMarginRate', sanitize(value))} /></FormField>
              <FormField label="卖方追保时限"><SuffixInput value={form.marginCallDeadline} suffix="小时" inputMode="numeric" onChange={(value) => setField('marginCallDeadline', value.replace(/[^\d]/g, ''))} /></FormField>
              <FormField label="卖方单次最低追加保证金率" error={fieldErrors.sellerAdditionalMarginRate}><SuffixInput value={form.sellerAdditionalMarginRate} suffix="%" error={fieldErrors.sellerAdditionalMarginRate} onChange={(value) => setField('sellerAdditionalMarginRate', sanitize(value))} /></FormField>
              <FormField label="卖方追保触发线" error={fieldErrors.sellerMaintenanceMarginRate}><SuffixInput value={form.sellerMaintenanceMarginRate} suffix="%" error={fieldErrors.sellerMaintenanceMarginRate} onChange={(value) => setField('sellerMaintenanceMarginRate', sanitize(value))} /></FormField>
              <FormField label="卖方强平触发线" error={fieldErrors.sellerLiquidationMarginRate}><SuffixInput value={form.sellerLiquidationMarginRate} suffix="%" error={fieldErrors.sellerLiquidationMarginRate} onChange={(value) => setField('sellerLiquidationMarginRate', sanitize(value))} /></FormField>
            </div>
          </div>

          <div>
            <div className="mb-3 text-base font-semibold text-foreground">
              4.2 买方资金责任{form.contractStructure === 'option' ? '（买方固定）' : '（可协商）'}
            </div>
            {form.contractStructure === 'option' ? (
              <div className="seller-order-mobile-grid-2 grid gap-3 sm:grid-cols-2">
                <ReadonlyUnitField label="买方初始保证金率" value="无" unit="%" />
                <ReadonlyUnitField label="买方追保时限" value="无" unit="小时" />
                <ReadonlyUnitField label="买方单次最低追加保证金率" value="无" unit="%" />
                <ReadonlyUnitField label="买方追保触发线" value="无" unit="%" />
                <ReadonlyUnitField label="买方强平触发线" value="无" unit="%" />
              </div>
            ) : (
              <div className="seller-order-mobile-grid-2 grid gap-3 sm:grid-cols-2">
                <FormField label="最低买方初始保证金率" error={fieldErrors.buyerMarginRate}><SuffixInput value={form.buyerMarginRate} suffix="%" error={fieldErrors.buyerMarginRate} onChange={(value) => setField('buyerMarginRate', sanitize(value))} /></FormField>
                <FormField label="买方追保时限"><SuffixInput value={form.buyerMarginCallHours} suffix="小时" inputMode="numeric" onChange={(value) => setField('buyerMarginCallHours', value.replace(/[^\d]/g, ''))} /></FormField>
                <FormField label="买方单次最低追加保证金率"><SuffixInput value={form.buyerAdditionalMarginRate} suffix="%" onChange={(value) => setField('buyerAdditionalMarginRate', sanitize(value))} /></FormField>
                <FormField label="买方追保触发线" error={fieldErrors.buyerMaintenanceMarginRate}><SuffixInput value={form.buyerMaintenanceMarginRate} suffix="%" error={fieldErrors.buyerMaintenanceMarginRate} onChange={(value) => setField('buyerMaintenanceMarginRate', sanitize(value))} /></FormField>
                <FormField label="买方强平触发线" error={fieldErrors.buyerLiquidationMarginRate}><SuffixInput value={form.buyerLiquidationMarginRate} suffix="%" error={fieldErrors.buyerLiquidationMarginRate} onChange={(value) => setField('buyerLiquidationMarginRate', sanitize(value))} /></FormField>
              </div>
            )}
          </div>

          <div>
            <div className="mb-3 text-base font-semibold text-foreground">4.3 执行规则</div>
            <div className="seller-order-mobile-grid-2 grid gap-4 md:grid-cols-3">
              <FormField label="提前行权">
                <NstSelect value={form.exerciseDelay} onChange={(value) => setField('exerciseDelay', value)} options={[0, 1, 2, 3, 4, 5].map((day) => ({ value: String(day), label: `T+${day}` }))} />
              </FormField>
              <FormField label="喂价规则">
                <NstSelect value={form.feedRule} onChange={(value) => setField('feedRule', value)} options={FEED_RULE_OPTIONS} />
              </FormField>
              <FormField label="仲裁窗口（小时）"><SuffixInput value={form.arbitrationWindow} suffix="小时" inputMode="numeric" onChange={(value) => setField('arbitrationWindow', value.replace(/[^\d]/g, ''))} /></FormField>
              <FormField label="强平规则">
                <NstSelect value={form.liquidationRule} onChange={(value) => setField('liquidationRule', value as LiquidationRule)} options={[{ value: 'strict', label: '接受强平' }, { value: 'none', label: '不接受强平' }]} />
              </FormField>
              {form.liquidationRule === 'strict' ? (
                <>
                  <FormField label="连续天数">
                    <NstSelect value={form.consecutiveDays} onChange={(value) => setField('consecutiveDays', value)} options={[1, 2, 3, 4, 5].map((day) => ({ value: String(day), label: `${day}天` }))} />
                  </FormField>
                  <FormField label="浮动比例">
                    <NstSelect value={form.dailyLimitPercent} onChange={(value) => setField('dailyLimitPercent', value)} options={[0, 5, 10, 15, 20, 25, 30].map((pct) => ({ value: String(pct), label: `${pct}%` }))} />
                  </FormField>
                </>
              ) : null}
            </div>
          </div>
        </div>
      </ModuleCard>

      <ModuleCard index="5" title="报价订单确认" open={openSections['5']} onToggle={() => toggleSection('5')}>
        <SellerOrderConfirmation form={form} notionalAmount={notionalAmount} expiryDays={expiryDays} financials={financials} />
      </ModuleCard>

      {isStockAsset ? <DividendNoAdjustmentConsent checked={dividendNoAdjustmentConfirmed} onChange={setDividendNoAdjustmentConfirmed} /> : null}
      <label className="flex items-center gap-3 text-sm text-muted-foreground">
        <input type="checkbox" className="h-5 w-5 rounded border-border bg-background" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
        我已确认标的信息、合约参数、履约责任、卖方费用和报价订单确认信息。
      </label>

      {draftNotice ? <SectionCard><div className="rounded-xl border border-primary/25 bg-primary/10 px-4 py-3 text-sm text-primary">{draftNotice}</div></SectionCard> : null}
      {loading && submitProgress ? <SectionCard><div className="text-sm text-primary" role="status" aria-live="polite">{submitProgress}</div></SectionCard> : null}
      {(submitError || error) ? <SectionCard><div className="rounded-xl border border-destructive/25 bg-destructive/10 px-4 py-3 text-sm text-destructive" role="alert">{submitError || error}</div>{submitTxHash ? <div className="mt-3"><TransactionHashPanel txHash={submitTxHash} /></div> : null}</SectionCard> : null}
      <div className="grid gap-3 sm:grid-cols-[1fr_1.25fr]">
        <ActionButton className="w-full" variant="ghost" onClick={saveDraft}>保存草稿</ActionButton>
        <ActionButton className="w-full" onClick={requestPublishConfirmation} disabled={loading || !confirmed}>{loading ? '提交中...' : '发布报价'}</ActionButton>
      </div>
        </div>
        <SellerOrderPreview
          form={form}
          notionalAmount={notionalAmount}
          expiryDays={expiryDays}
          financials={financials}
        />
      </div>
      {publishConfirmOpen ? (
        <SellerPublishConfirmModal
          open={publishConfirmOpen}
          loading={loading}
          structure={form.contractStructure}
          currency={form.settlementCurrency}
          notionalAmount={notionalAmount}
          initialMarginRate={form.initialMarginRate}
          financials={financials}
          onClose={() => setPublishConfirmOpen(false)}
          onConfirm={handleSubmit}
        />
      ) : null}
    </div>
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

export default CreateSellerOrder;
