import React, { useEffect, useState } from 'react';
import { formatUnits } from 'ethers';

import { useFeedProtocol, usePoints } from '../hooks';
import { useWalletContext } from '../context/WalletContext';
import { DataTable, EmptyState, PageHeader, SectionCard, StatCard, StatusBadge } from '../components/UI';

const Icon = ({ path, className = 'h-6 w-6 text-primary' }: { path: string; className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={path} />
  </svg>
);

interface Leader {
  address: string;
  points: string;
  rank: number;
  activity: string;
  isCurrentUser?: boolean;
}

const Leaderboard: React.FC = () => {
  const { isConnected, account } = useWalletContext();
  const { getFeederInfo } = useFeedProtocol();
  const { fetchUserPoints, userPoints } = usePoints();
  const [leaders, setLeaders] = useState<Leader[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    const fetchLeaderboard = async () => {
      setLoading(true);
      try {
        const mockLeaders: Leader[] = [
          { address: '0x1A2b...3C4d', points: '145200', rank: 1, activity: 'ACTIVE' },
          { address: '0x5E6f...7G8h', points: '128500', rank: 2, activity: 'ACTIVE' },
          { address: '0x9I0j...1K2l', points: '112000', rank: 3, activity: 'IDLE' },
          { address: '0x3M4n...5O6p', points: '98500', rank: 4, activity: 'ACTIVE' },
          { address: '0x7Q8r...9S0t', points: '86400', rank: 5, activity: 'IDLE' },
          { address: '0x1U2v...3W4x', points: '75200', rank: 6, activity: 'ACTIVE' },
          { address: '0x5Y6z...7A8b', points: '64000', rank: 7, activity: 'ACTIVE' },
          { address: '0x9C0d...1E2f', points: '52100', rank: 8, activity: 'IDLE' },
          { address: '0x3G4h...5I6j', points: '41800', rank: 9, activity: 'ACTIVE' },
          { address: '0x7K8l...9M0n', points: '30500', rank: 10, activity: 'ACTIVE' },
        ];

        if (isConnected && account) {
          await fetchUserPoints();
          const feederInfo = await getFeederInfo(account);
          const currentUserPointsStr = userPoints?.availablePoints ? formatUnits(userPoints.availablePoints, 0) : '0';

          const currentUser: Leader = {
            address: `${account.substring(0, 6)}...${account.substring(account.length - 4)}`,
            points: currentUserPointsStr,
            rank: 0,
            activity: feederInfo?.isActive ? 'ACTIVE' : 'IDLE',
            isCurrentUser: true,
          };

          const combined = [...mockLeaders, currentUser].sort((a, b) => Number(b.points) - Number(a.points));
          combined.forEach((leader, index) => {
            leader.rank = index + 1;
          });
          setLeaders(combined);
        } else {
          setLeaders(mockLeaders);
        }
      } catch (error) {
        console.error('Failed to fetch leaderboard data:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchLeaderboard();
  }, [account, fetchUserPoints, getFeederInfo, isConnected, userPoints?.availablePoints]);

  const currentUser = leaders.find((leader) => leader.isCurrentUser);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="全网排行榜"
        description="查看网络中活跃地址的积分表现与当前排名情况。"
        action={<StatusBadge status="ACTIVE" customLabel="榜单同步中" />}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="榜单覆盖范围" value="Top 100" icon={<Icon path="M8 21h8M12 17v4M7 4h10v3a5 5 0 0 1-10 0V4Zm10 1h3v2a4 4 0 0 1-4 4h-1M7 5H4v2a4 4 0 0 0 4 4h1" />} />
        <StatCard label="本轮奖励池估值" value="250,000" trend="NST" icon={<Icon path="M12 2 9 8l-7 1 5 5-1 8 6-4 6 4-1-8 5-5-7-1-3-6Z" className="h-6 w-6 text-sky-400" />} />
        <StatCard label="我的当前排名" value={currentUser?.rank || '--'} highlight icon={<Icon path="M17 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M10 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm11 14v-2a4 4 0 0 0-3-3.87M14 3.13A4 4 0 0 1 14 10.87" className="h-6 w-6 text-violet-400" />} />
        <StatCard label="我的积分" value={currentUser ? Number(currentUser.points).toLocaleString() : '--'} trend="PTS" icon={<Icon path="M12 8v5l3 3M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" className="h-6 w-6 text-cyan-400" />} />
      </div>

      <SectionCard title="排名明细">
        {loading ? (
          <div className="py-10 text-center text-sm text-muted-foreground">正在同步排行榜数据...</div>
        ) : leaders.length === 0 ? (
          <EmptyState title="暂无排行榜数据" message="当前阶段还没有可展示的有效排名记录。" />
        ) : (
          <DataTable headers={['排名', '地址', '积分', '状态']}>
            {leaders.map((leader) => (
              <tr key={`${leader.address}-${leader.rank}`} className={leader.isCurrentUser ? 'bg-primary/5' : ''}>
                <td className="px-4 py-4">
                  <div className="text-sm font-semibold text-foreground">#{leader.rank}</div>
                </td>
                <td className="px-4 py-4">
                  <div className="flex items-center gap-2">
                    <span className={`font-mono text-sm ${leader.isCurrentUser ? 'text-primary' : 'text-foreground'}`}>{leader.address}</span>
                    {leader.isCurrentUser ? (
                      <span className="rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">当前地址</span>
                    ) : null}
                  </div>
                </td>
                <td className="px-4 py-4 text-sm font-semibold text-foreground">{Number(leader.points).toLocaleString()}</td>
                <td className="px-4 py-4">
                  <StatusBadge status={leader.activity} customLabel={leader.activity === 'ACTIVE' ? '在线' : '空闲'} />
                </td>
              </tr>
            ))}
          </DataTable>
        )}
      </SectionCard>
    </div>
  );
};

export default Leaderboard;
