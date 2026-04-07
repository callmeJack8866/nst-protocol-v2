import { useState, useEffect } from 'react';
import { usePoints } from '../hooks';
import { useWalletContext } from '../context/WalletContext';
import { formatUnits } from 'ethers';
import { PageHeader, SectionCard, ActionButton, StatusBadge } from '../components/UI';

export function PointsCenter() {
  const { isConnected, userPoints, fetchUserPoints, getCurrentAirdrop, calculateClaimableNST, claimAirdrop, isLoading, getPointsHistory } = usePoints();
  const { connect } = useWalletContext();
  const [claimableNST, setClaimableNST] = useState('0');
  const [airdropInfo, setAirdropInfo] = useState<any>(null);
  const [claimError, setClaimError] = useState('');
  const [claimSuccess, setClaimSuccess] = useState(false);
  const [pointsHistory, setPointsHistory] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  useEffect(() => {
    if (isConnected) {
      fetchUserPoints();
      loadAirdropInfo();
      loadPointsHistory();
    }
  }, [isConnected]);

  const loadPointsHistory = async () => {
    setHistoryLoading(true);
    try {
      const history = await getPointsHistory();
      setPointsHistory(history);
    } catch (e) {
      console.error('Failed to load points history:', e);
    } finally {
      setHistoryLoading(false);
    }
  };

  const loadAirdropInfo = async () => {
    try {
      const airdrop = await getCurrentAirdrop();
      setAirdropInfo(airdrop);
      const claimable = await calculateClaimableNST();
      setClaimableNST(claimable);
    } catch (e) {
      console.error("Failed to load airdrop info:", e);
    }
  };

  const handleClaim = async () => {
    setClaimError('');
    try {
      await claimAirdrop();
      setClaimSuccess(true);
      await loadAirdropInfo();
      setTimeout(() => setClaimSuccess(false), 3000);
    } catch (e) {
      setClaimError(e instanceof Error ? e.message : '提取命令被拒绝，请检查网络或稍后重试');
    }
  };

  const totalPoints = userPoints ? Number(formatUnits(userPoints.totalPoints, 0)) : 0;
  const claimedPoints = userPoints ? Number(formatUnits(userPoints.claimedPoints, 0)) : 0;
  const availablePoints = userPoints ? Number(formatUnits(userPoints.availablePoints, 0)) : 0;
  const formatPoints = (p: number) => new Intl.NumberFormat().format(p);

  if (!isConnected) {
    return (
      <div className="max-w-[1280px] mx-auto px-6 py-20 flex flex-col items-center justify-center animate-in fade-in duration-500">
        <SectionCard className="max-w-2xl w-full text-center p-12 border-white/5">
            <div className="w-20 h-20 rounded-2xl bg-white/5 border border-white/10 mx-auto mb-8 flex items-center justify-center">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-white/40">
                <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
                <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
                <path d="M4 22h16" />
                <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
                <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
                <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
              </svg>
            </div>
            <h3 className="text-2xl font-bold text-white tracking-widest uppercase mb-4">连接钱包以查看权益</h3>
            <p className="text-white/40 font-medium mb-10 tracking-widest text-xs leading-relaxed uppercase">
                您当前的连接环境为未授权状态。连接钱包以激活积分分发和空投认领权限。
            </p>
            <ActionButton onClick={() => connect()} className="h-12 px-12 rounded-xl text-xs">连接钱包</ActionButton>
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="max-w-[1280px] mx-auto px-6 py-12 pt-8 flex flex-col animate-in fade-in duration-500">
      <PageHeader 
          title="积分与奖励管理"
          description="在此查阅您的交互积分(PTS)，并在空投生效期间提取协议代币奖励。"
          action={
              <div className="flex items-center space-x-2 bg-white/[0.02] border border-white/5 px-4 py-2 rounded-lg">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shadow-[0_0_12px_rgba(16,185,129,0.8)]" />
                <span className="text-[10px] font-bold text-emerald-500 uppercase tracking-widest">积分系统在线</span>
              </div>
          }
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-8 mb-12">
        {/* Core Tracker */}
        <SectionCard className="xl:col-span-2 border border-white/[0.04]">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-8 mb-12">
                <div>
                    <p className="text-xs font-bold text-gray-500 uppercase tracking-widest mb-3">当前可用积分余额 (PTS)</p>
                    <div className="flex items-baseline space-x-3">
                        <h2 className="text-5xl md:text-6xl font-black text-white tracking-tighter leading-none">
                            {formatPoints(availablePoints)}
                        </h2>
                    </div>
                </div>
                <div className="bg-white/[0.02] border border-white/5 px-6 py-3 rounded-lg flex items-center gap-3">
                    <span className="text-xs font-bold text-gray-500 uppercase tracking-widest">基础权重乘数</span>
                    <span className="text-sm font-bold text-white tracking-widest uppercase bg-white/5 px-2 py-1 rounded">1.0x</span>
                </div>
            </div>

            <div className="grid grid-cols-2 gap-8 pt-8 border-t border-white/[0.04]">
                <div className="space-y-2">
                    <p className="text-[11px] font-bold text-gray-500 uppercase tracking-widest">累计获取积分</p>
                    <p className="text-xl font-bold text-white tracking-tighter">{formatPoints(totalPoints)}</p>
                </div>
                <div className="space-y-2">
                    <p className="text-[11px] font-bold text-gray-500 uppercase tracking-widest">已兑换积分</p>
                    <p className="text-xl font-bold text-white tracking-tighter">{formatPoints(claimedPoints)}</p>
                </div>
            </div>
        </SectionCard>

        {/* Action Pane */}
        <SectionCard className="border border-white/[0.04] bg-emerald-500/[0.01] flex flex-col justify-between">
           <div>
               <div className="flex items-center justify-between mb-8">
                   <h3 className="text-sm font-bold text-white tracking-widest uppercase">协议空投奖励</h3>
                   <StatusBadge status={airdropInfo?.isActive ? 'success' : 'default'} customLabel={airdropInfo?.isActive ? '进行中' : '未开启'} />
               </div>

               <div className="bg-white/[0.02] border border-white/5 rounded-2xl p-6 mb-8 text-center">
                   <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-widest mb-3">当前可领取代币 (NST)</p>
                   <p className={`text-4xl font-black tracking-tighter ${parseFloat(claimableNST) > 0 ? 'text-emerald-500' : 'text-gray-500'}`}>
                       {parseFloat(claimableNST).toFixed(2)}
                   </p>
               </div>

               {airdropInfo && airdropInfo.isActive && (
                   <div className="space-y-3 px-2 mb-6 text-xs border-t border-white/5 pt-4 mt-4">
                       <div className="flex justify-between items-center"><span className="text-gray-500 font-medium uppercase tracking-widest">空投轮次</span><span className="font-bold text-white">#{airdropInfo.airdropId}</span></div>
                       <div className="flex justify-between items-center"><span className="text-gray-500 font-medium uppercase tracking-widest">奖池总额</span><span className="font-bold text-white tracking-widest">{Number(formatUnits(airdropInfo.totalPool, 18)).toLocaleString()} NST</span></div>
                   </div>
               )}
           </div>

           <div>
               {claimError && <p className="text-xs font-bold text-red-400 uppercase tracking-widest text-center mb-4">{claimError}</p>}
               <ActionButton 
                  onClick={handleClaim} 
                  disabled={isLoading || parseFloat(claimableNST) === 0 || !airdropInfo?.isActive || claimSuccess} 
                  className={`w-full text-xs font-semibold ${claimSuccess ? '!bg-emerald-500 !text-obsidian-950' : ''}`}
               >
                   {isLoading ? '请求确认中...' : claimSuccess ? '提取成功' : '签发提取请求'}
               </ActionButton>
           </div>
        </SectionCard>
      </div>

      <div className="space-y-6 mb-12">
        <h4 className="text-sm font-bold text-white uppercase tracking-widest px-2">积分流转记录</h4>
        <SectionCard noPadding className="border-white/[0.04]">
            <div className="overflow-x-auto w-full">
                <table className="w-full text-left border-collapse min-w-[800px]">
                    <thead>
                        <tr className="border-b border-white/[0.04] bg-white/[0.01]">
                            <th className="px-6 py-4 text-[11px] font-bold text-gray-500 uppercase tracking-widest">行为类别</th>
                            <th className="px-6 py-4 text-[11px] font-bold text-gray-500 uppercase tracking-widest">区块链凭证 (TX)</th>
                            <th className="px-6 py-4 text-[11px] font-bold text-gray-500 uppercase tracking-widest">数额</th>
                            <th className="px-6 py-4 text-[11px] font-bold text-gray-500 uppercase tracking-widest">状态</th>
                            <th className="px-6 py-4 text-[11px] font-bold text-gray-500 uppercase tracking-widest">时间戳</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.04]">
                        {historyLoading ? (
                            <tr><td colSpan={5} className="px-6 py-12 text-center text-xs font-bold text-gray-500 uppercase tracking-widest animate-pulse">数据加载中 ...</td></tr>
                        ) : pointsHistory.length === 0 ? (
                            <tr><td colSpan={5} className="px-6 py-12 text-center text-xs font-bold text-gray-500 uppercase tracking-widest">暂无积分获取记录</td></tr>
                        ) : pointsHistory.map((log, i) => (
                            <tr key={i} className="hover:bg-white/[0.01] transition-colors">
                                <td className="px-6 py-4 text-xs font-bold text-white uppercase">{log.type}</td>
                                <td className="px-6 py-4 text-xs font-mono font-medium text-gray-500 hover:text-white"><a href={`https://testnet.bscscan.com/tx/${log.txHash}`} target="_blank" rel="noopener noreferrer">{log.source.slice(0, 8)}...{log.source.slice(-8)}</a></td>
                                <td className="px-6 py-4 text-sm font-bold text-emerald-500">+{log.points}</td>
                                <td className="px-6 py-4"><span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-400 uppercase tracking-widest">{log.status}</span></td>
                                <td className="px-6 py-4 text-[11px] font-medium text-gray-500 uppercase">{log.time}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </SectionCard>
      </div>

      <div className="space-y-6">
        <h4 className="text-sm font-bold text-white uppercase tracking-widest px-2">积分获取规则</h4>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[
            { title: '提供流动性报价', rate: '100 PTS / 笔', desc: '作为流动性提供者参与报价并被买方确认成交。' },
            { title: '发起买方询价', rate: '50 PTS / 笔', desc: '成功在市场发行期权订单并匹配成交。' },
            { title: '提供节点预言机服务', rate: '基于活跃度判定', desc: '预言机节点贡献准确喂价将获得额外计算积分。' },
          ].map((rule, i) => (
            <SectionCard key={i} className="border-white/[0.04] text-center p-8 bg-transparent hover:bg-white/[0.01] transition-all">
                <h5 className="text-[13px] font-bold text-white uppercase mb-3 tracking-widest">{rule.title}</h5>
                <p className="text-gray-500 font-medium text-[11px] leading-relaxed mb-6">{rule.desc}</p>
                <div className="bg-white/5 border border-white/10 px-4 py-2 rounded-lg inline-block">
                    <span className="text-[11px] font-bold text-white/50 tracking-widest uppercase">{rule.rate}</span>
                </div>
            </SectionCard>
          ))}
        </div>
      </div>
    </div>
  );
}

export default PointsCenter;
