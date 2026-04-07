import { useWalletContext } from '../context/WalletContext';
import { PageHeader, SectionCard, ActionButton } from '../components/UI';

const FEED_ENGINE_URL = import.meta.env.VITE_FEED_ENGINE_URL || 'http://localhost:5173';

export function FeederPanel() {
  const { isConnected, connect } = useWalletContext();

  const openFeedEngine = () => {
    window.open(FEED_ENGINE_URL, '_blank', 'noopener,noreferrer');
  };

  if (!isConnected) {
    return (
      <div className="max-w-[1280px] mx-auto px-6 py-20 flex flex-col items-center justify-center animate-in fade-in duration-500">
        <SectionCard className="max-w-2xl w-full text-center p-12 border-white/5">
            <div className="w-16 h-16 rounded-2xl bg-white/5 border border-white/10 mx-auto mb-8 flex items-center justify-center">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-white/40">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              </svg>
            </div>
            <h3 className="text-2xl font-bold text-white tracking-widest uppercase mb-4">连接钱包以访问预言机</h3>
            <p className="text-white/40 font-medium mb-10 tracking-widest text-xs leading-relaxed uppercase">
                节点注册授权需在验证以太坊地址身份后进行。
            </p>
            <ActionButton onClick={() => connect()} className="h-12 px-12 rounded-xl text-xs">连接钱包</ActionButton>
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="max-w-[1280px] mx-auto px-6 py-12 pt-8 flex flex-col animate-in fade-in duration-500">
      <PageHeader 
          title="预言机节点控制台"
          description="部署、质押并授权接入 NST 底层预言机网络的主管理路由。我们在生产环境中采用隔离的 Node Engine 处理链外价格捕捉与验证任务。"
          action={
              <div className="flex items-center space-x-2 bg-white/[0.02] border border-white/5 px-4 py-2 rounded-lg">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shadow-[0_0_12px_rgba(16,185,129,0.8)]" />
                <span className="text-[10px] font-bold text-emerald-500 uppercase tracking-widest">节点服务正常</span>
              </div>
          }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-12">
        {[
          { label: '防篡改验证', desc: '基于 Commit-Reveal 标准设计，旨在阻断 MEV 机器人和抢跑者的价格劫持。', icon: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' },
          { label: '双重激励池', desc: '执行报价单据后可分配主网清算佣金及代币双重节点奖励。', icon: 'M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6' },
          { label: '信誉分级机制', desc: '依靠自动健康包(Heartbeat)检测积累连续记录，颁发高级认证执照。', icon: 'M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z' },
          { label: '严格惩戒风控', desc: '内置节点纠察能力。若产生针对性虚假恶意报价，社区将罚没涉及质押资产。', icon: 'M12 2 L22 20 H2 L12 2 Z' },
        ].map((item, i) => (
          <SectionCard key={i} className="border-white/[0.04] p-8 hover:bg-white/[0.02] transition-colors bg-transparent">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-white/40 mb-6 flex-shrink-0">
              <path d={item.icon} />
            </svg>
            <p className="text-sm font-bold uppercase tracking-widest text-white mb-3">{item.label}</p>
            <p className="text-gray-500 text-xs font-medium leading-relaxed">{item.desc}</p>
          </SectionCard>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-8 mb-12">
        {/* Call To Action Board */}
        <SectionCard className="xl:col-span-2 border border-emerald-500/10 bg-emerald-500/[0.02] flex flex-col justify-center py-16">
            <div className="max-w-xl">
                <h2 className="text-2xl font-bold text-white tracking-widest uppercase mb-4">
                    授权预言机节点
                </h2>
                <p className="text-gray-400 text-sm font-medium mb-10 leading-relaxed tracking-wide">
                    在外部运行的独立 Feed Engine 前端中，质押治理代币以激活节点执照，实时接取网络协议发布的计算任务并赚取差价套利收益。
                </p>
                <ActionButton
                    onClick={openFeedEngine}
                    className="h-12 px-8 text-sm"
                >
                    <div className="flex items-center gap-3 font-semibold">
                        打开节点操作面板
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M5 12h14M12 5l7 7-7 7" />
                        </svg>
                    </div>
                </ActionButton>
            </div>
        </SectionCard>

        {/* Info Board */}
        <SectionCard className="border-white/[0.04] bg-white/[0.01] flex flex-col justify-center px-8">
            <h3 className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-8 border-b border-white/5 pb-4">主链网络交互机制</h3>
            <div className="flex flex-col space-y-6 relative ml-2">
                <div className="absolute left-[3px] top-2 bottom-2 w-px bg-white/[0.04] z-0"></div>
                {[
                    { text: '主体结算网发布事件' },
                    { text: '独立网关节点拦截捕获' },
                    { text: '多维安全源比对' },
                    { text: '底层智能合约生效' }
                ].map((item, i) => (
                    <div key={i} className="flex items-center gap-6 relative z-10">
                        <div className={`w-2 h-2 rounded-full ${i === 3 ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]' : 'bg-white/20'}`}></div>
                        <span className={`text-[11px] font-bold tracking-widest ${i === 3 ? 'text-white' : 'text-gray-400'}`}>{item.text}</span>
                    </div>
                ))}
            </div>
        </SectionCard>
      </div>
    </div>
  );
}

export default FeederPanel;
