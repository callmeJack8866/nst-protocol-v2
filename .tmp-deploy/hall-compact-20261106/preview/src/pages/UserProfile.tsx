import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { ActionButton, EmptyState, PageHeader, SectionCard, StatCard, StatusBadge } from '../components/UI';
import { useOptions, usePoints, useWallet } from '../hooks';
import { TradeAlertSettings } from '../components/TradeAlerts';

const Icon = ({ path, className = 'h-6 w-6 text-primary' }: { path: string; className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={path} />
  </svg>
);

const ACTIVE_STATUSES = [2, 3, 4, 5, 6, 7];

export function UserProfile() {
  const { isConnected, account, chainId, connect } = useWallet();
  const { getBuyerOrders, getSellerOrders, getOrder } = useOptions();
  const { userPoints, fetchUserPoints, calculateClaimableNST } = usePoints();

  const [buyerOrders, setBuyerOrders] = useState<any[]>([]);
  const [sellerOrders, setSellerOrders] = useState<any[]>([]);
  const [claimableNST, setClaimableNST] = useState('0');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      if (!isConnected || !account) {
        setLoading(false);
        return;
      }

      setLoading(true);
      try {
        await fetchUserPoints();
        const [claimable, buyerIds, sellerIds] = await Promise.all([calculateClaimableNST(), getBuyerOrders(), getSellerOrders()]);

        const [buyerData, sellerData] = await Promise.all([
          Promise.all(buyerIds.slice(0, 5).map((id: number) => getOrder(id))),
          Promise.all(sellerIds.slice(0, 5).map((id: number) => getOrder(id))),
        ]);

        setClaimableNST(claimable);
        setBuyerOrders(buyerData);
        setSellerOrders(sellerData);
      } catch (err) {
        console.error('Failed to load user profile', err);
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [account, calculateClaimableNST, fetchUserPoints, getBuyerOrders, getOrder, getSellerOrders, isConnected]);

  const formatAddress = (addr: string) => (addr ? `${addr.slice(0, 6)}...${addr.slice(-4)}` : '--');
  const totalOrders = buyerOrders.length + sellerOrders.length;
  const activeBuyer = buyerOrders.filter((order) => ACTIVE_STATUSES.includes(Number(order.status || 0))).length;
  const activeSeller = sellerOrders.filter((order) => ACTIVE_STATUSES.includes(Number(order.status || 0))).length;

  if (!isConnected) {
    return (
      <div className="mx-auto max-w-3xl">
        <SectionCard>
          <div className="space-y-4 text-center">
            <div className="text-lg font-semibold text-foreground">请先连接钱包</div>
            <div className="text-sm leading-6 text-muted-foreground">连接钱包后即可查看账户概览、订单状态与积分奖励。</div>
            <ActionButton onClick={() => connect()}>连接钱包</ActionButton>
          </div>
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <PageHeader title="账户概览" description="查看当前钱包的订单活跃度、积分奖励和账户状态。" action={<StatusBadge status="ACTIVE" customLabel="终端已连接" />} />

      <SectionCard>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-20 w-20 items-center justify-center rounded-xl border border-border/80 bg-secondary/30 text-primary">
              <Icon path="M3 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2H5a2 2 0 0 0-2 2V7Zm0 4a2 2 0 0 1 2-2h16v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-6Zm13 3h3" className="h-8 w-8 text-primary" />
            </div>
            <div className="space-y-2">
              <div className="text-[13px] text-muted-foreground">已连接账户</div>
              <div className="text-[18px] font-semibold text-foreground sm:text-[20px]">{formatAddress(account || '')}</div>
              <div className="inline-flex items-center rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-[12px] font-medium text-primary">
                网络: {chainId === 97 ? 'BSC Testnet' : 'BSC Mainnet'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:w-auto">
            <Link to="/create-rfq">
              <ActionButton className="w-full">发布询价</ActionButton>
            </Link>
            <Link to="/orders">
              <ActionButton className="w-full" variant="ghost">
                查看订单
              </ActionButton>
            </Link>
          </div>
        </div>
      </SectionCard>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="col-span-full"><TradeAlertSettings /></div>
        <StatCard label="订单总数" value={totalOrders} description="买卖双方订单合计" floatDelay="0s" icon={<Icon path="M4 5h16v14H4zM8 9h8M8 13h5" />} />
        <StatCard label="活跃买方订单" value={activeBuyer} description="仍在流转中的买方单" floatDelay="0.8s" icon={<Icon path="M4 5h16v14H4zM8 9h8M8 13h5" className="h-6 w-6 text-sky-400" />} />
        <StatCard label="活跃卖方订单" value={activeSeller} description="当前在市场中的卖方单" floatDelay="1.6s" icon={<Icon path="M4 5h16v14H4zM8 9h8M8 13h5" className="h-6 w-6 text-violet-400" />} />
        <StatCard label="可领取 NST" value={Number(claimableNST).toFixed(2)} description="当前空投可领取数量" floatDelay="2.4s" icon={<Icon path="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7H14.5a3.5 3.5 0 0 1 0 7H6" className="h-6 w-6 text-cyan-400" />} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <SectionCard title="账户明细">
          {loading ? (
            <div className="py-10 text-center text-sm text-muted-foreground">正在同步账户信息...</div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-lg border border-border/80 bg-secondary/30 p-4">
                <div className="text-[12px] text-muted-foreground">可用积分</div>
                <div className="mt-2 text-[28px] font-semibold leading-none text-foreground">{userPoints?.availablePoints?.toString() || '0'}</div>
              </div>
              <div className="rounded-lg border border-border/80 bg-secondary/30 p-4">
                <div className="text-[12px] text-muted-foreground">累计积分</div>
                <div className="mt-2 text-[28px] font-semibold leading-none text-foreground">{userPoints?.totalPoints?.toString() || '0'}</div>
              </div>
            </div>
          )}
        </SectionCard>

        <SectionCard title="快捷入口">
          <div className="space-y-3">
            <Link to="/points">
              <ActionButton className="w-full" variant="ghost">
                查看积分中心
              </ActionButton>
            </Link>
            <Link to="/seat">
              <ActionButton className="w-full" variant="ghost">
                管理做市席位
              </ActionButton>
            </Link>
          </div>
        </SectionCard>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard label="账户等级" value="普通用户" description="当前基础账户类型" icon={<Icon path="M12 17.5 5.8 21l1.6-6.9L2 9.3l7.1-.6L12 2l2.9 6.7 7.1.6-5.4 4.8 1.6 6.9z" />} />
        <StatCard label="积分资产" value={userPoints?.availablePoints?.toString() || '0'} description="当前可用积分余额" icon={<Icon path="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7H14.5a3.5 3.5 0 0 1 0 7H6" className="h-6 w-6 text-cyan-400" />} />
        <StatCard label="钱包状态" value="已连接" description="当前设备已连接钱包" icon={<Icon path="M3 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2H5a2 2 0 0 0-2 2V7Zm0 4a2 2 0 0 1 2-2h16v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-6Zm13 3h3" />} />
      </div>

      <SectionCard title="最近订单">
        {loading ? (
          <div className="py-10 text-center text-sm text-muted-foreground">正在加载订单...</div>
        ) : totalOrders === 0 ? (
          <EmptyState title="暂无订单记录" message="创建买方 RFQ 或卖方挂单后，最近订单会展示在这里。" />
        ) : (
          <div className="space-y-3">
            {[...buyerOrders, ...sellerOrders].slice(0, 6).map((order, index) => (
              <Link key={`${order.orderId ?? index}`} to={`/order/${Number(order.orderId || index)}`} className="block rounded-lg border border-border/80 bg-secondary/30 p-4 transition-colors hover:bg-secondary/40">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-foreground">
                      {order.underlyingName} ({order.underlyingCode})
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">订单 #{Number(order.orderId || index)}</div>
                  </div>
                  <StatusBadge status={String(order.status)} />
                </div>
              </Link>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  );
}

export default UserProfile;
