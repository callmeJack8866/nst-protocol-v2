import { ActionButton } from './UI';

type QuoteSubmissionConfirmModalProps = {
  open: boolean;
  submitting?: boolean;
  error?: string;
  confirmed: boolean;
  onConfirmedChange: (value: boolean) => void;
  onClose: () => void;
  onCloseAll?: () => void;
  onRetry?: () => void;
  onConfirm: () => void;
  replaceExistingQuote?: boolean;
  submittingLabel?: string;
  structure: string;
  underlyingName: string;
  underlyingCode: string;
  direction: string;
  notionalAmount: number;
  settlementCurrency?: string;
  premiumRate: number;
  marginRate: number;
  overnightRate?: number;
  overnightDays?: number;
  profitShareRate?: number;
};

const formatAmount = (value: number, currency: string) =>
  `${value.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${currency}`;

export default function QuoteSubmissionConfirmModal({
  open,
  submitting = false,
  error = '',
  confirmed,
  onConfirmedChange,
  onClose,
  onCloseAll,
  onRetry,
  onConfirm,
  replaceExistingQuote = false,
  submittingLabel,
  structure,
  underlyingName,
  underlyingCode,
  direction,
  notionalAmount,
  settlementCurrency = 'USDT',
  premiumRate,
  marginRate,
  overnightRate = 0,
  overnightDays = 0,
  profitShareRate = 0,
}: QuoteSubmissionConfirmModalProps) {
  if (!open) return null;

  const premiumAmount = (notionalAmount * premiumRate) / 100;
  const marginAmount = (notionalAmount * marginRate) / 100;
  const overnightAmount = overnightRate > 0 && overnightDays > 0
    ? (notionalAmount * overnightRate * overnightDays) / 100
    : 0;
  const quoteServiceFee = 1;
  const totalRequired = marginAmount + quoteServiceFee;
  const handleCloseAll = onCloseAll || onClose;
  const handleRetry = onRetry || onConfirm;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="确认提交报价">
      <div className="w-full max-w-md overflow-hidden rounded-xl border border-border/90 bg-card shadow-2xl shadow-black/60">
        <div className="flex items-center justify-between border-b border-border/70 px-5 py-4">
          <div className="text-base font-semibold text-foreground">{replaceExistingQuote ? '确认重新报价' : '确认提交报价'}</div>
          <button type="button" className="text-muted-foreground transition hover:text-foreground" onClick={handleCloseAll} disabled={submitting} aria-label="关闭">x</button>
        </div>

        <div className="custom-scrollbar max-h-[calc(100vh-9rem)] space-y-3 overflow-y-auto px-5 py-4">
          <p className="text-xs leading-5 text-muted-foreground">请确认已核对本次报价信息，提交后将按以下流程推进：</p>

          {replaceExistingQuote ? (
            <div className="rounded-lg border border-amber-400/30 bg-amber-400/10 p-3 text-xs leading-5 text-amber-100">
              系统将先发起“取消当前报价”交易，链上确认后再发起“提交新报价”交易，共需完成两次钱包确认。原报价服务费不退，原履约保证金按合约规则释放。
            </div>
          ) : null}

          <div className="grid grid-cols-2 overflow-hidden rounded-lg border border-border/70 text-xs">
            <SummaryItem label="合约结构" value={structure} accent />
            <SummaryItem label="卖出方向" value={direction} />
            <SummaryItem label="标的名称" value={underlyingName || '--'} />
            <SummaryItem label="标的代码" value={underlyingCode || '--'} />
            <SummaryItem label="名义本金" value={formatAmount(notionalAmount, settlementCurrency)} />
            <SummaryItem label="本次报价开仓费率" value={`${premiumRate.toFixed(2)}%`} accent />
            {overnightRate > 0 ? <SummaryItem label="隔夜利息（每日）" value={`${overnightRate.toFixed(2)}%/天`} accent /> : null}
            {profitShareRate > 0 ? <SummaryItem label="盈利分成" value={`${profitShareRate.toFixed(2)}%`} accent /> : null}
            <SummaryItem label="卖方初始保证金率" value={`${marginRate.toFixed(2)}%`} />
            <SummaryItem label="开仓费金额" value={`${formatAmount(premiumAmount, settlementCurrency)}`} />
            {overnightAmount > 0 ? <SummaryItem label={`预估隔夜利息（${overnightDays}天）`} value={`${formatAmount(overnightAmount, settlementCurrency)}`} /> : null}
          </div>

          <div className="rounded-lg border border-primary/25 bg-primary/5 p-3 text-xs leading-5 text-muted-foreground">
            <div className="space-y-1.5">
              <div><span className="font-semibold text-primary">立即支付：</span>提交报价时收取 {formatAmount(quoteServiceFee, settlementCurrency)} 报价服务费，支付后不退。</div>
              <div><span className="font-semibold text-primary">暂时锁定：</span>履约保证金 {formatAmount(marginAmount, settlementCurrency)} 由资金库锁定。</div>
              <div><span className="font-semibold text-primary">取消、过期或未成交：</span>履约保证金原路释放，已支付的报价服务费不退。</div>
              <div><span className="font-semibold text-primary">买方接受后：</span>履约保证金继续锁定，订单进入初始喂价及卖方最终确认流程。</div>
            </div>
          </div>

          <div className="rounded-lg border border-border/70 bg-secondary/15 p-3">
            <div className="mb-2 text-sm font-semibold text-foreground">本次资金占用</div>
            <FeeRow label="报价服务费（立即支付，不退）" value={formatAmount(quoteServiceFee, settlementCurrency)} />
            <FeeRow label="履约保证金（暂时锁定）" value={formatAmount(marginAmount, settlementCurrency)} />
            <div className="mt-2 flex items-center justify-between border-t border-border/70 pt-2 text-sm font-semibold">
              <span className="text-foreground">钱包需准备</span>
              <span className="text-primary">{formatAmount(totalRequired, settlementCurrency)}</span>
            </div>
          </div>

          {error ? (
            <div className="rounded-lg border border-destructive/35 bg-destructive/10 p-3" role="alert">
              <div className="text-sm font-semibold text-destructive">报价提交失败</div>
              <div className="mt-1 break-words text-xs leading-5 text-destructive/90">{error}</div>
              <div className="mt-2 text-xs leading-5 text-muted-foreground">本次失败未切换订单。你可以重试当前报价、返回修改参数，或关闭并选择其他订单。</div>
            </div>
          ) : (
            <label className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
              <input className="mt-0.5 h-4 w-4 accent-primary" type="checkbox" checked={confirmed} onChange={(event) => onConfirmedChange(event.target.checked)} />
              <span>{replaceExistingQuote ? '我已确认先取消当前报价，再提交本次新报价；两次报价服务费均按规则不退。' : '我已确认报价服务费支付后不退，履约保证金按报价状态锁定或释放，并确认提交本次报价。'}</span>
            </label>
          )}
        </div>

        {error ? (
          <div className="grid grid-cols-3 gap-2 border-t border-border/70 px-5 py-4">
            <ActionButton variant="ghost" onClick={handleCloseAll} disabled={submitting}>关闭</ActionButton>
            <ActionButton variant="ghost" onClick={onClose} disabled={submitting}>返回修改</ActionButton>
            <ActionButton onClick={handleRetry} disabled={submitting}>{submitting ? (submittingLabel || '重试中...') : '重试'}</ActionButton>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 border-t border-border/70 px-5 py-4">
            <ActionButton variant="ghost" onClick={onClose} disabled={submitting}>返回修改</ActionButton>
            <ActionButton onClick={onConfirm} disabled={submitting || !confirmed}>{submitting ? (submittingLabel || '提交中...') : replaceExistingQuote ? '确认重新报价' : '提交报价'}</ActionButton>
          </div>
        )}
      </div>
    </div>
  );
}

function SummaryItem({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="min-w-0 border-b border-border/60 px-3 py-2 last:border-b-0 even:border-l even:border-border/60">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className={`mt-1 truncate text-xs font-semibold ${accent ? 'text-primary' : 'text-foreground'}`} title={value}>{value}</div>
    </div>
  );
}

function FeeRow({ label, value }: { label: string; value: string }) {
  return <div className="flex items-center justify-between gap-4 py-1 text-xs text-muted-foreground"><span>{label}</span><span className="shrink-0 text-foreground">{value}</span></div>;
}
