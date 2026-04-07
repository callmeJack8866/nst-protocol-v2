import { useState, useEffect } from 'react';
import { usePoints } from '../hooks';
import { useWalletContext } from '../context/WalletContext';
import { formatUnits } from 'ethers';
import { useTranslation } from 'react-i18next';

export function PointsCenter() {
  const { isConnected, userPoints, fetchUserPoints, getCurrentAirdrop, calculateClaimableNST, claimAirdrop, isLoading, getPointsHistory } = usePoints();
  const { connect } = useWalletContext();
  const { t } = useTranslation();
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
      setClaimError(e instanceof Error ? e.message : '领取失败，请检查网络或稍后重试');
    }
  };

  const totalPoints = userPoints ? Number(formatUnits(userPoints.totalPoints, 0)) : 0;
  const claimedPoints = userPoints ? Number(formatUnits(userPoints.claimedPoints, 0)) : 0;
  const availablePoints = userPoints ? Number(formatUnits(userPoints.availablePoints, 0)) : 0;
  const formatPoints = (p: number) => new Intl.NumberFormat().format(p);

  if (!isConnected) {
    return (
      <div className="max-w-[1200px] mx-auto px-10 py-40 animate-in fade-in duration-500">
        <div className="obsidian-glass p-16 rounded-3xl border-white/5 text-center relative overflow-hidden">
          <div className="absolute top-0 right-0 w-80 h-80 bg-emerald-500/5 blur-[100px] pointer-events-none" />
          <div className="w-24 h-24 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 mx-auto mb-10 flex items-center justify-center animate-pulse">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="text-emerald-500">
              <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
              <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
              <path d="M4 22h16" />
              <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
              <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
              <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
            </svg>
          </div>
          <h3 className="text-3xl font-black text-white italic tracking-tighter uppercase mb-4">{t('points.loyalty_restricted')}</h3>
          <p className="text-gray-500 font-bold italic mb-12 max-w-sm mx-auto uppercase text-xs tracking-[0.2em]">{t('points.connect_wallet_access')}</p>
          <button onClick={() => connect()} className="btn-gold h-14 px-12 rounded-2xl text-[10px] tracking-widest italic font-black">{t('points.establish_elite_link')}</button>
        </div>
      </div>
    );
  }


  return (
    <div className="max-w-[1500px] mx-auto pt-12 pb-20 px-6 animate-in fade-in duration-500">
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-12 mb-16">
        <div className="space-y-4">
          <div className="flex items-center space-x-3">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shadow-[0_0_12px_rgba(16,185,129,0.8)]" />
            <span className="text-[10px] font-black text-emerald-500 uppercase tracking-[0.4em]">{t('points.protocol_value_matrix') || '协议激励网络'}</span>
          </div>
          <h1 className="text-3xl lg:text-4xl font-black text-white tracking-tighter uppercase">账户权益与奖励中心</h1>
          <p className="text-gray-500 text-sm max-w-2xl font-bold leading-relaxed">
            协议会持续记录您的资金贡献与交互活跃度。累积积分将作为空投权重，允许您在活跃的结算周期内按比例兑换代币分红。
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-8 mb-16">
        <div className="xl:col-span-2 obsidian-glass grid-bg rounded-3xl p-10 lg:p-14 relative overflow-hidden border-t border-white/5">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-12 mb-16 relative z-10">
            <div>
              <p className="text-[10px] font-black text-gray-500 uppercase tracking-widest mb-4">当前持有可用积分</p>
              <div className="flex items-baseline space-x-3">
                <h2 className="text-5xl md:text-6xl font-black text-white tracking-tighter leading-none">{formatPoints(availablePoints)}</h2>
                <span className="text-lg font-black text-emerald-500 uppercase tracking-widest opacity-60">PTS</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 pt-8 border-t border-white/5 relative z-10">
            <div className="grid grid-cols-2 gap-8">
              <div className="space-y-2">
                <p className="text-[10px] font-black text-gray-500 uppercase tracking-widest">历史累计获取</p>
                <p className="text-xl font-black text-white tracking-tighter">{formatPoints(totalPoints)} <span className="text-[10px] opacity-40">PTS</span></p>
              </div>
              <div className="space-y-2">
                <p className="text-[10px] font-black text-gray-500 uppercase tracking-widest">已兑换提取</p>
                <p className="text-xl font-black text-white tracking-tighter">{formatPoints(claimedPoints)} <span className="text-[10px] opacity-40">PTS</span></p>
              </div>
            </div>
            <div className="flex flex-col justify-center md:items-end">
              <p className="text-[10px] font-black text-gray-500 uppercase tracking-widest mb-3">当前激励评估费率</p>
              <div className="bg-white/[0.02] border border-white/10 px-6 py-2 rounded-lg">
                <span className="text-[11px] font-black text-white tracking-widest uppercase">基准积分产出 1x</span>
              </div>
            </div>
          </div>
        </div>

        <div className="obsidian-glass border-t border-white/5 rounded-3xl p-10 lg:p-14 relative overflow-hidden flex flex-col justify-between">
          <div className="absolute inset-0 bg-white/[0.01]" />
          <div>
            <div className="flex items-center justify-between mb-12">
              <h3 className="text-[12px] font-black text-white tracking-widest uppercase">可提取代币空投</h3>
              <span className={`text-[9px] font-black px-3 py-1 rounded-full uppercase tracking-widest border ${airdropInfo?.isActive ? 'text-emerald-500 bg-emerald-500/10 border-emerald-500/20 animate-pulse' : 'text-gray-500 bg-white/5 border-white/10'}`}>
                {airdropInfo?.isActive ? '开放结算中' : '等待周期开启'}
              </span>
            </div>

            <div className="space-y-8">
              <div className="bg-white/[0.02] border border-white/5 rounded-2xl p-8 flex flex-col items-center">
                <p className="text-[10px] font-bold text-gray-500 uppercase tracking-widest mb-4">当前可索取 (NST)</p>
                <div className="flex items-baseline space-x-2">
                  <p className={`text-4xl md:text-5xl font-black tracking-tighter ${parseFloat(claimableNST) > 0 ? 'text-emerald-500' : 'text-white/40'}`}>{parseFloat(claimableNST).toFixed(2)}</p>
                </div>
              </div>

              {airdropInfo && airdropInfo.isActive && (
                <div className="space-y-4 px-2">
                  <div className="flex justify-between items-center"><span className="text-[10px] font-bold text-gray-500 uppercase tracking-widest">当前分发轮次</span><span className="text-xs font-black text-white uppercase">#{airdropInfo.airdropId}</span></div>
                  <div className="flex justify-between items-center"><span className="text-[10px] font-bold text-gray-500 uppercase tracking-widest">剩余池子总量</span><span className="text-xs font-black text-white tracking-widest">{Number(formatUnits(airdropInfo.totalPool, 18)).toLocaleString()} NST</span></div>
                </div>
              )}
            </div>
          </div>

          <div className="pt-10">
            {claimError && <p className="text-[10px] font-bold text-red-500 uppercase tracking-widest text-center mb-4">{claimError}</p>}
            <button onClick={handleClaim} disabled={isLoading || parseFloat(claimableNST) === 0 || !airdropInfo?.isActive || claimSuccess} className={`w-full h-16 rounded-xl text-[12px] tracking-widest font-black uppercase transition-all ${isLoading || parseFloat(claimableNST) === 0 || !airdropInfo?.isActive ? 'bg-white/5 text-white/20 cursor-not-allowed' : claimSuccess ? 'bg-emerald-500 text-obsidian-950' : 'bg-white text-obsidian-950 hover:bg-white/90'}`}>
              {isLoading ? '核准中...' : claimSuccess ? '提取成功' : '签名提取分红'}
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-8 mb-16">
        <div className="flex items-center justify-between pb-4 border-b border-white/5 px-2">
          <h4 className="text-[12px] font-black text-white uppercase tracking-widest">奖励分发流水</h4>
          <span className="text-[10px] font-bold text-gray-500">仅展示近期 20 条事件记录</span>
        </div>

        <div className="obsidian-glass rounded-3xl overflow-hidden border-t border-white/5">
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="bg-white/5 border-b border-white/5">
                  <th className="px-8 py-5 text-[10px] font-black text-gray-500 uppercase tracking-widest">奖励事由</th>
                  <th className="px-8 py-5 text-[10px] font-black text-gray-500 uppercase tracking-widest">链上依据 (Tx Hash)</th>
                  <th className="px-8 py-5 text-[10px] font-black text-gray-500 uppercase tracking-widest">变动额度</th>
                  <th className="px-8 py-5 text-[10px] font-black text-gray-500 uppercase tracking-widest">状态</th>
                  <th className="px-8 py-5 text-[10px] font-black text-gray-500 uppercase tracking-widest">时间截点</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {historyLoading ? (
                  <tr><td colSpan={5} className="px-8 py-20 text-center"><span className="text-[10px] font-bold text-gray-500 tracking-widest uppercase">拉取链上数据中...</span></td></tr>
                ) : pointsHistory.length === 0 ? (
                  <tr><td colSpan={5} className="px-8 py-20 text-center"><span className="text-[10px] font-bold text-gray-500 tracking-widest uppercase">当前账户无流水记录</span></td></tr>
                ) : pointsHistory.map((log, i) => (
                  <tr key={i} className="group hover:bg-white/[0.02] transition-colors">
                    <td className="px-8 py-6"><span className="text-[11px] font-bold text-white uppercase">{log.type}</span></td>
                    <td className="px-8 py-6"><a href={`https://testnet.bscscan.com/tx/${log.txHash}`} target="_blank" rel="noopener noreferrer" className="text-[10px] font-mono font-bold text-gray-500 hover:text-white transition-colors">{log.source}</a></td>
                    <td className="px-8 py-6"><span className="text-sm font-black text-emerald-500">+{log.points}</span></td>
                    <td className="px-8 py-6"><span className="px-3 py-1.5 rounded-lg bg-emerald-500/10 text-[9px] font-bold text-emerald-500 uppercase tracking-widest">{log.status}</span></td>
                    <td className="px-8 py-6 text-[11px] font-bold text-gray-500 uppercase">{log.time}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="space-y-12">
        <h4 className="text-[12px] font-black text-white uppercase tracking-widest text-center">标准行动奖励基准</h4>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[
            { title: '提供流动性承销 (LP)', rate: '100 PTS / 操作', desc: '作为做市商向市场注入流动性池深度' },
            { title: '发起独立看跌意向 (RFQ)', rate: '50 PTS / 操作', desc: '提交针对市场报价缺口的买方锁定期报价池' },
            { title: '提交专业喂价判定 (Oracle)', rate: '未知 / 后续上线', desc: '部署作为 Feed 节点的定价权重判断' },
          ].map((rule, i) => (
            <div key={i} className="obsidian-glass rounded-3xl p-10 text-center border-t border-white/5 transition-all">
              <h5 className="text-[12px] font-black text-white uppercase mb-3">{rule.title}</h5>
              <p className="text-gray-500 font-bold text-[10px] leading-relaxed mb-8">{rule.desc}</p>
              <div className="bg-white/5 px-4 py-2 rounded-lg inline-block">
                <span className="text-[10px] font-black text-white/60 tracking-widest uppercase">{rule.rate}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default PointsCenter;
