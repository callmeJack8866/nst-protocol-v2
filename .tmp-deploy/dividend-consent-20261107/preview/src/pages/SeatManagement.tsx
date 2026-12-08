import { useEffect, useMemo, useState } from 'react';

import { ActionButton, FormField, PageHeader, SectionCard, StatCard, StatusBadge } from '../components/UI';
import { useWalletContext } from '../context/WalletContext';
import { type Seat, type SeatAccount, type SeatCapacity, useSeatManager } from '../hooks/useSeatManager';
import { formatUSDTAmount } from '../utils/transformers';

const shortAddress = (value?: string) => (value ? `${value.slice(0, 6)}...${value.slice(-4)}` : '-');
const toAmount = (value?: bigint) => formatUSDTAmount(value ?? 0n);

function WalletRow({ label, value }: { label: string; value?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-border/80 bg-secondary/25 px-3 py-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 truncate font-mono text-foreground" title={value}>{shortAddress(value)}</span>
    </div>
  );
}

function InfoRow({ label, value, highlight = false }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className={highlight ? 'font-semibold text-primary' : 'font-medium text-foreground'}>{value}</span>
    </div>
  );
}

function CapacityBar({ used, total }: { used: bigint; total: bigint }) {
  const percent = total > 0n ? Number((used * 10000n) / total) / 100 : 0;
  return (
    <div className="space-y-2">
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>额度占用</span>
        <span>{percent.toFixed(2)}%</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-secondary">
        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${Math.min(100, percent)}%` }} />
      </div>
    </div>
  );
}

export function SeatManagement() {
  const { account, isConnected, connect } = useWalletContext();
  const {
    isLoading,
    error,
    getSeat,
    getSeatAccount,
    getSeatCapacity,
    registerSeat,
    setReceivingWallet,
    addDeposit,
    withdrawDeposit,
  } = useSeatManager();

  const [seat, setSeat] = useState<Seat | null>(null);
  const [seatAccount, setSeatAccount] = useState<SeatAccount | null>(null);
  const [capacity, setCapacity] = useState<SeatCapacity | null>(null);
  const [depositAmount, setDepositAmount] = useState('1000');
  const [receivingWallet, setReceivingWalletValue] = useState('');
  const [addAmount, setAddAmount] = useState('');
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [message, setMessage] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  const registered = Boolean(seatAccount?.registered || seat?.owner);
  const canAccept = Boolean(capacity?.canAcceptOrder);
  const available = capacity?.availableNotionalLimit ?? 0n;
  const required = capacity?.seatMarginRequired ?? 0n;
  const paid = capacity?.seatMarginPaid ?? seat?.depositAmount ?? 0n;
  const total = capacity?.totalNotionalLimit ?? seat?.maxExposure ?? 0n;
  const used = capacity?.usedNotionalLimit ?? seat?.currentExposure ?? 0n;
  const singleLimit = capacity?.singleOrderLimit ?? 0n;

  const riskText = useMemo(() => {
    if (!registered) return '请先注册席位并缴纳席位保证金。';
    if (!capacity?.isActive) return '席位当前未激活，暂不能接单。';
    if (paid < required) return '席位保证金低于应缴金额，补足后才能接单。';
    if (!canAccept) return '席位额度不足或已被限制接单。';
    return '席位状态正常，可在买方大厅参与席位 RFQ 报价。';
  }, [canAccept, capacity?.isActive, paid, registered, required]);

  const refresh = () => setRefreshKey((value) => value + 1);

  useEffect(() => {
    if (!isConnected) return;
    Promise.all([getSeat(), getSeatAccount(), getSeatCapacity()])
      .then(([nextSeat, nextAccount, nextCapacity]) => {
        setSeat(nextSeat);
        setSeatAccount(nextAccount);
        setCapacity(nextCapacity);
        setReceivingWalletValue(nextAccount?.receivingWallet || account || '');
      })
      .catch(console.error);
  }, [account, getSeat, getSeatAccount, getSeatCapacity, isConnected, refreshKey]);

  const runAction = async (action: () => Promise<unknown>, success: string) => {
    await action();
    setMessage(success);
    refresh();
    window.setTimeout(() => setMessage(''), 3000);
  };

  if (!isConnected) {
    return (
      <div className="mx-auto max-w-3xl">
        <SectionCard>
          <div className="space-y-4 text-center">
            <div className="text-lg font-semibold text-foreground">请先连接钱包</div>
            <div className="text-sm leading-6 text-muted-foreground">连接后可以注册席位、绑定收款钱包，并查看可接单额度。</div>
            <ActionButton onClick={() => connect()}>连接钱包</ActionButton>
          </div>
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="席位卖方控制台"
        description="席位保证金决定可接额度；成交后占用额度，订单终态后释放额度。"
        action={<StatusBadge status={canAccept ? 'ACTIVE' : 'CANCELLED'} customLabel={canAccept ? '可接单' : registered ? '不可接单' : '未注册'} />}
      />

      {message ? <div className="rounded-lg border border-primary/20 bg-primary/10 px-4 py-3 text-sm text-primary">{message}</div> : null}
      {error ? <div className="rounded-lg border border-destructive/20 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</div> : null}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatCard label="保证金应缴" value={toAmount(required)} description="平台配置的席位准入保证金" />
        <StatCard label="保证金已缴" value={toAmount(paid)} description="当前席位保证金余额" />
        <StatCard label="已占用额度" value={toAmount(used)} description="已成交未终态订单占用" />
        <StatCard label="可用额度" value={toAmount(available)} description="当前还可承接的名义本金" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <SectionCard title="账户绑定">
          <div className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2">
              <WalletRow label="付款钱包" value={seatAccount?.paymentWallet || account || undefined} />
              <WalletRow label="收款钱包" value={seatAccount?.receivingWallet || account || undefined} />
            </div>
            <FormField label="收款钱包地址">
              <input className="nst-input" value={receivingWallet} onChange={(event) => setReceivingWalletValue(event.target.value)} placeholder="输入卖方收益接收地址" />
            </FormField>
            {!registered ? (
              <div className="grid gap-3 md:grid-cols-[1fr_auto]">
                <FormField label="初始席位保证金 (USDT)">
                  <input className="nst-input" value={depositAmount} onChange={(event) => setDepositAmount(event.target.value)} />
                </FormField>
                <div className="flex items-end">
                  <ActionButton disabled={isLoading || Number(depositAmount) <= 0} onClick={() => runAction(() => registerSeat(depositAmount, receivingWallet), '席位已注册')}>
                    注册席位
                  </ActionButton>
                </div>
              </div>
            ) : (
              <ActionButton disabled={isLoading || !receivingWallet} onClick={() => runAction(() => setReceivingWallet(receivingWallet), '收款钱包已更新')}>
                更新收款钱包
              </ActionButton>
            )}
          </div>
        </SectionCard>

        <SectionCard title="接单状态">
          <div className="space-y-4">
            <div className={canAccept ? 'rounded-lg border border-primary/20 bg-primary/10 p-4 text-sm text-primary' : 'rounded-lg border border-amber-400/20 bg-amber-400/10 p-4 text-sm text-amber-300'}>
              {riskText}
            </div>
            <InfoRow label="绑定状态" value={registered ? '已绑定' : '未注册'} />
            <InfoRow label="单笔额度" value={singleLimit > 0n ? toAmount(singleLimit) : '未单独限制'} />
            <InfoRow label="总额度" value={toAmount(total)} highlight />
            <InfoRow label="待补足订单" value="请在我的订单处理" />
          </div>
        </SectionCard>
      </div>

      <SectionCard title="席位额度">
        <div className="space-y-5">
          <CapacityBar used={used} total={total} />
          <div className="grid gap-4 md:grid-cols-3">
            <InfoRow label="应缴保证金" value={toAmount(required)} />
            <InfoRow label="已缴保证金" value={toAmount(paid)} />
            <InfoRow label="可用额度" value={toAmount(available)} highlight />
          </div>
          <div className="grid gap-3 md:grid-cols-[1fr_auto_1fr_auto]">
            <FormField label="追加保证金 (USDT)">
              <input className="nst-input" value={addAmount} onChange={(event) => setAddAmount(event.target.value)} placeholder="输入追加金额" />
            </FormField>
            <div className="flex items-end">
              <ActionButton disabled={isLoading || Number(addAmount) <= 0} onClick={() => runAction(() => addDeposit(addAmount), '保证金已追加')}>
                追加
              </ActionButton>
            </div>
            <FormField label="提取保证金 (USDT)">
              <input className="nst-input" value={withdrawAmount} onChange={(event) => setWithdrawAmount(event.target.value)} placeholder="无占用额度时可提取" />
            </FormField>
            <div className="flex items-end">
              <ActionButton variant="ghost" disabled={isLoading || Number(withdrawAmount) <= 0 || used > 0n} onClick={() => runAction(() => withdrawDeposit(withdrawAmount), '保证金已提取')}>
                提取
              </ActionButton>
            </div>
          </div>
        </div>
      </SectionCard>
    </div>
  );
}

export default SeatManagement;
