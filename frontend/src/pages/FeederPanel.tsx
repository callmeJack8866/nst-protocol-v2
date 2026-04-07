
import { useWalletContext } from '../context/WalletContext';

/**
 * FeedEngine 喂价平台跳转引导页
 *
 * 喂价功能已迁移到独立的 FeedEngine 开放平台
 * 本页面为跳转入口，引导用户前往 FeedEngine 前端
 */

// FeedEngine 前端 URL（可通过环境变量配置）
const FEED_ENGINE_URL = import.meta.env.VITE_FEED_ENGINE_URL || 'http://localhost:5173';

export function FeederPanel() {
  const { isConnected, connect } = useWalletContext();

  /** 打开 FeedEngine 前端 */
  const openFeedEngine = () => {
    window.open(FEED_ENGINE_URL, '_blank', 'noopener,noreferrer');
  };

  if (!isConnected) {
    return (
      <div className="w-full flex-1 flex flex-col items-center justify-center p-12">
        <div className="obsidian-glass p-16 rounded-3xl border-t border-white/5 text-center max-w-xl">
          <div className="w-16 h-16 rounded-2xl bg-white/5 border border-white/10 mx-auto mb-8 flex items-center justify-center">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-white/40">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            </svg>
          </div>
          <h3 className="text-2xl font-black text-white tracking-widest uppercase mb-4">节点链接未建立</h3>
          <p className="text-white/30 font-bold mb-10 text-[11px] tracking-widest leading-relaxed">需要获取链上身份的授权签名，以建立与节点引擎的底层 RPC 链路连接。</p>
          <button onClick={() => connect()} className="w-full h-14 rounded-xl bg-white text-obsidian-950 font-black tracking-widest uppercase text-xs hover:bg-white/90 transition-all">连接钱包以完成鉴权</button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1500px] mx-auto pt-12 pb-20 px-6 animate-in fade-in duration-500">
      {/* Header */}
      <div className="flex flex-col 2xl:flex-row 2xl:items-end justify-between gap-12 mb-16">
        <div className="space-y-4">
          <div className="flex items-center space-x-3">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shadow-[0_0_12px_#10b981]" />
            <span className="text-[10px] font-black text-emerald-500 uppercase tracking-[0.4em]">独立协议组件</span>
          </div>
          <h1 className="text-3xl lg:text-4xl font-black text-white tracking-tighter uppercase">
            喂价引擎集成门户
          </h1>
          <p className="text-gray-500 text-sm max-w-2xl font-bold leading-relaxed">
            协议的核心喂价与清算驱动层已被剥离为独立的模块化组件。Feed Engine 为协议提供双向数据防篡改共识，以及针对机构节点的奖惩分配机制。
          </p>
        </div>
      </div>

      {/* 功能介绍卡片 */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-16">
        {[
          { label: '二阶段安全共识', desc: 'Commit / Reveal 执行机制以避免 MEV 与数据抄袭。', icon: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' },
          { label: '核心代币激励', desc: '参与喂价与清算节点即可分享系统手续费与代币权重池。', icon: 'M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6' },
          { label: '链上信誉执照', desc: '基于准确率动态分配的五档执照（铜牌至最高级钻石评级）。', icon: 'M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z' },
          { label: '作恶惩罚机制', desc: '严格偏差检查架构，针对恶意偏差进行自动化资金清退。', icon: 'M12 2 L22 20 H2 L12 2 Z' },
        ].map((item, i) => (
          <div key={i} className="obsidian-glass p-8 rounded-3xl border-t border-white/5 transition-colors hover:bg-white/[0.02]">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-white/20 mb-6 font-bold">
              <path d={item.icon} />
            </svg>
            <p className="text-xs font-black uppercase tracking-widest text-white mb-3">{item.label}</p>
            <p className="text-white/40 text-[11px] font-bold leading-relaxed">{item.desc}</p>
          </div>
        ))}
      </div>

      {/* 跳转动作板块 */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-8 mb-16">
        <div className="xl:col-span-2 obsidian-glass rounded-3xl p-12 relative overflow-hidden bg-white/[0.01] border-white/5 flex flex-col justify-center">
            <h2 className="text-3xl font-black text-white tracking-widest uppercase mb-4">
                接入节点终端
            </h2>
            <p className="text-gray-500 text-xs font-bold max-w-lg mb-10 leading-relaxed uppercase tracking-widest">
                使用独立的界面注册为法定喂价员。在 FeedEngine 中，您将能够质押 FEED 代币、接收主协议的待响应任务并获取收益。
            </p>
            <div className="flex items-center gap-4">
                <button
                    onClick={openFeedEngine}
                    className="h-14 px-8 rounded-xl bg-white text-obsidian-950 font-black text-[11px] tracking-widest uppercase hover:bg-white/90 transition-all inline-flex items-center gap-3"
                >
                    前往喂价引擎
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <path d="M5 12h14M12 5l7 7-7 7" />
                    </svg>
                </button>
            </div>
            
            {/* Debug URL hidden from UI */}
        </div>

        {/* 数据流说明并入同一行 */}
        <div className="obsidian-glass rounded-3xl p-10 border-white/5 flex flex-col justify-center">
            <h3 className="text-[10px] font-black text-white/30 uppercase tracking-widest mb-8">协议数据流转模型</h3>
            <div className="flex flex-col space-y-6 relative">
                <div className="absolute left-1 top-4 bottom-4 w-px bg-white/5"></div>
                {[
                    { step: 'A', text: '主体清算任务广播' },
                    { step: 'B', text: '节点网关接收事件' },
                    { step: 'C', text: '多重共识机制聚合' },
                    { step: 'D', text: '数据最终回写生效' }
                ].map((item, i) => (
                    <div key={i} className="flex items-center gap-4 relative z-10">
                        <div className="w-2 h-2 rounded-full bg-white/20"></div>
                        <span className="text-[10px] font-black text-white/50">{item.text}</span>
                    </div>
                ))}
            </div>
        </div>
      </div>
    </div>
  );
}

export default FeederPanel;
