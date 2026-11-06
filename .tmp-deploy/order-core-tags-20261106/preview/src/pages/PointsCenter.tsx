import { useEffect, useState } from 'react';
import { formatUnits } from 'ethers';

import { ActionButton, EmptyState, PageHeader, SectionCard, StatCard, StatusBadge } from '../components/UI';
import { usePoints } from '../hooks';
import { useWalletContext } from '../context/WalletContext';

const Icon = ({ path, className = 'h-6 w-6 text-primary' }: { path: string; className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={path} />
  </svg>
);

export function PointsCenter() {
  const { connect } = useWalletContext();
  const { isConnected, userPoints, fetchUserPoints, getCurrentAirdrop, calculateClaimableNST, claimAirdrop, isLoading, getPointsHistory } = usePoints();

  const [claimableNST, setClaimableNST] = useState('0');
  const [airdropInfo, setAirdropInfo] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [claimError, setClaimError] = useState('');
  const [claimSuccess, setClaimSuccess] = useState(false);

  useEffect(() => {
    if (!isConnected) return;

    const load = async () => {
      await fetchUserPoints();
      const [airdrop, claimable, logs] = await Promise.all([getCurrentAirdrop(), calculateClaimableNST(), getPointsHistory()]);
      setAirdropInfo(airdrop);
      setClaimableNST(claimable);
      setHistory(logs);
    };

    setHistoryLoading(true);
    load()
      .catch((err) => console.error(err))
      .finally(() => setHistoryLoading(false));
  }, [calculateClaimableNST, fetchUserPoints, getCurrentAirdrop, getPointsHistory, isConnected]);

  const totalPoints = userPoints ? Number(formatUnits(userPoints.totalPoints, 0)) : 0;
  const claimedPoints = userPoints ? Number(formatUnits(userPoints.claimedPoints, 0)) : 0;
  const availablePoints = userPoints ? Number(formatUnits(userPoints.availablePoints, 0)) : 0;

  const handleClaim = async () => {
    setClaimError('');
    try {
      await claimAirdrop();
      setClaimSuccess(true);
      const [airdrop, claimable] = await Promise.all([getCurrentAirdrop(), calculateClaimableNST()]);
      setAirdropInfo(airdrop);
      setClaimableNST(claimable);
      await fetchUserPoints();
      setTimeout(() => setClaimSuccess(false), 3000);
    } catch (err: any) {
      setClaimError(err?.message || '领取失败，请稍后重试');
    }
  };

  if (!isConnected) {
    return (
      <div className="mx-auto max-w-3xl">
        <SectionCard>
          <div className="space-y-4 text-center">
            <div className="text-lg font-semibold text-foreground">请先连接钱包</div>
            <div className="text-sm leading-6 text-muted-foreground">连接钱包后即可查看积分、空投资格与链上积分流水记录。</div>
            <ActionButton onClick={() => connect()}>连接钱包</ActionButton>
          </div>
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <PageHeader
        title="积分与奖励"
        description="查看可用积分、空投奖励和最近的积分流水。"
        action={<StatusBadge status={airdropInfo?.isActive ? 'ACTIVE' : 'CANCELLED'} customLabel={airdropInfo?.isActive ? '空投开启中' : '空投未开启'} />}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="可用积分"
          value={availablePoints.toLocaleString()}
          description="当前可参与空投计算"
          floatDelay="0s"
          icon={<Icon path="M12 17.5 5.8 21l1.6-6.9L2 9.3l7.1-.6L12 2l2.9 6.7 7.1.6-5.4 4.8 1.6 6.9z" />}
        />
        <StatCard
          label="累计积分"
          value={totalPoints.toLocaleString()}
          description="历史累计获得积分"
          floatDelay="0.8s"
          icon={<Icon path="M12 8v5l3 3M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" className="h-6 w-6 text-sky-400" />}
        />
        <StatCard
          label="已消耗积分"
          value={claimedPoints.toLocaleString()}
          description="已用于奖励结算"
          floatDelay="1.6s"
          icon={<Icon path="M20 12v7a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-7M12 3l4 4-4 4-4-4 4-4Zm0 8v10" className="h-6 w-6 text-violet-400" />}
        />
        <StatCard
          label="可领取 NST"
          value={Number(claimableNST).toFixed(2)}
          description="本轮空投可领取数量"
          floatDelay="2.4s"
          icon={<Icon path="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7H14.5a3.5 3.5 0 0 1 0 7H6" className="h-6 w-6 text-cyan-400" />}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <SectionCard title="积分流水">
          {historyLoading ? (
            <div className="py-10 text-center text-sm text-muted-foreground">正在同步积分记录...</div>
          ) : history.length === 0 ? (
            <EmptyState title="暂无积分流水" message="完成下单、成交、仲裁或喂价后，这里会出现新的积分记录。" />
          ) : (
            <div className="space-y-3">
              {history.map((item, index) => (
                <div key={`${item.txHash}-${index}`} className="rounded-lg border border-border/80 bg-secondary/30 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-foreground">{item.type}</div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        {item.source.slice(0, 10)}...{item.source.slice(-6)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-semibold text-primary">{item.points}</div>
                      <div className="mt-1 text-xs text-muted-foreground">{item.time}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        <div className="space-y-6 lg:sticky lg:top-20 lg:self-start">
          <SectionCard title="空投奖励">
            <div className="space-y-4">
              <div className="rounded-lg border border-border/80 bg-secondary/30 p-4">
                <div className="text-[12px] text-muted-foreground">当前可领取</div>
                <div className="mt-2 text-[36px] font-semibold leading-none text-primary">{Number(claimableNST).toFixed(2)}</div>
                <div className="mt-2 text-[12px] text-muted-foreground">NST</div>
              </div>

              {airdropInfo ? (
                <div className="space-y-3 rounded-lg border border-border/80 bg-secondary/30 p-4 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">空投轮次</span>
                    <span className="font-medium text-foreground">#{airdropInfo.airdropId}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">奖励池</span>
                    <span className="font-medium text-foreground">{Number(formatUnits(airdropInfo.totalPool, 18)).toLocaleString()} NST</span>
                  </div>
                </div>
              ) : null}

              {claimError ? <div className="rounded-lg border border-destructive/25 bg-destructive/10 px-4 py-3 text-sm text-destructive">{claimError}</div> : null}

              <ActionButton className="w-full" onClick={handleClaim} disabled={isLoading || Number(claimableNST) <= 0 || !airdropInfo?.isActive || claimSuccess}>
                {claimSuccess ? '领取成功' : isLoading ? '处理中...' : '领取空投'}
              </ActionButton>
            </div>
          </SectionCard>

          <SectionCard title="积分规则">
            <div className="space-y-3 text-sm text-muted-foreground">
              <div className="rounded-lg border border-border/80 bg-secondary/30 p-4">建仓费、交易手续费和仲裁费都会累计积分。</div>
              <div className="rounded-lg border border-border/80 bg-secondary/30 p-4">当前积分倍率为 1 USDT = 100 PTS。</div>
              <div className="rounded-lg border border-border/80 bg-secondary/30 p-4">空投开启后，可按可用积分比例领取 NST 奖励。</div>
            </div>
          </SectionCard>
        </div>
      </div>
    </div>
  );
}

export default PointsCenter;
