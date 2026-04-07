import { useState } from 'react';
import { useLocation, Link } from 'react-router-dom';
import { useWalletContext } from '../context/WalletContext';
import { useTranslation } from 'react-i18next';

const Header: React.FC = () => {
  const { isConnected, account, connect } = useWalletContext();
  const { t } = useTranslation();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const location = useLocation();

  const formatAddress = (addr: string) => `${addr.slice(0, 6)}...${addr.slice(-4)}`;
  const getPageTitle = (path: string) => {
    const titles: Record<string, string> = {
      '/market': '全网看板',
      '/buyer-hall': '买方大厅',
      '/seller-hall': '卖方大厅',
      '/orders': '我的订单',
      '/feeder': '喂价节点',
      '/points': '账户权益中心',
      '/seat': '席位管理',
      '/profile': '个人面板',
      '/create-rfq': '创建买方询价',
      '/create-seller-order': '创建卖方订单'
    };
    if (path.startsWith('/order/')) return '订单详情';
    if (path.startsWith('/quote/')) return '提交报价';
    return titles[path] || 'NST Options';
  };

  const navLinks = [
    { name: t('sidebar.market_overview', '全网看板'), path: '/market' },
    { name: t('sidebar.buyer_hall', '买方大厅'), path: '/buyer-hall' },
    { name: t('sidebar.seller_hall', '卖方大厅'), path: '/seller-hall' },
    { name: t('nav.portfolio', '我的订单'), path: '/orders' },
    { name: t('nav.oracle_node', '喂价节点'), path: '/feeder' },
    { name: t('nav.rewards_hub', '资金管理'), path: '/points' },
    { name: t('nav.seat_management', '席位设置'), path: '/seat' },
    { name: t('nav.my_account', '个人面板'), path: '/profile' }
  ];

  return (
    <header className="h-[72px] shrink-0 px-6 lg:px-8 flex items-center justify-between border-b border-white/[0.04] bg-[#050505] relative z-[100]">
      <div className="flex items-center space-x-4">
        {/* Mobile menu toggle */}
        <button
          onClick={() => setIsMenuOpen(!isMenuOpen)}
          className="lg:hidden w-10 h-10 rounded-xl bg-white/[0.03] border border-white/5 flex items-center justify-center text-white"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            {isMenuOpen ? <path d="M18 6L6 18M6 6l12 12" /> : <path d="M4 6h16M4 12h16M4 18h16" />}
          </svg>
        </button>

        <div className="hidden sm:block w-1.5 h-6 bg-gold-500 rounded-full shadow-[0_0_10px_rgba(234,179,8,0.3)]" />
        <h1 className="text-sm md:text-[15px] font-black tracking-widest text-white/90 truncate">
          {getPageTitle(location.pathname)}
        </h1>
      </div>

      <div className="flex items-center space-x-4 md:space-x-6">
        {isConnected && (
          <div className="hidden md:flex items-center space-x-2">
            <span className="text-[10px] font-bold text-emerald-500 uppercase tracking-widest">安全连结</span>
            <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shadow-[0_0_8px_rgba(16,185,129,0.8)]" />
          </div>
        )}

        {!isConnected ? (
          <button
            onClick={connect}
            className="btn-gold px-6 py-2 md:py-2.5 text-[11px] md:text-xs font-black tracking-widest"
          >
            授权连接钱包
          </button>
        ) : (
          <div className="flex items-center px-4 py-2 bg-white/[0.03] border border-white/5 rounded-xl hover:bg-white/[0.05] transition-colors cursor-pointer">
            <div className="w-5 h-5 bg-gold-500 rounded-md flex items-center justify-center mr-3 hidden sm:flex">
                <span className="text-obsidian-950 font-black text-[10px]">0x</span>
            </div>
            <span className="text-xs font-bold text-gray-300 font-mono tracking-wider">
              {formatAddress(account!)}
            </span>
          </div>
        )}
      </div>

      {/* Mobile Navigation Dropdown */}
      {isMenuOpen && (
        <div className="lg:hidden fixed inset-0 top-[72px] bg-obsidian-950/98 backdrop-blur-3xl z-[90] p-6 animate-in fade-in slide-in-from-top-4 duration-300">
          <nav className="flex flex-col space-y-3">
            {navLinks.map((link) => (
              <Link
                key={link.path}
                to={link.path}
                onClick={() => setIsMenuOpen(false)}
                className={`px-6 py-4 rounded-xl border transition-all duration-300 ${
                  location.pathname.startsWith(link.path) 
                    ? 'bg-gold-500/10 border-gold-500/30 text-gold-500' 
                    : 'bg-white/[0.02] border-white/5 text-gray-400 hover:text-white'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-black tracking-widest">{link.name}</span>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className={location.pathname.startsWith(link.path) ? 'opacity-100' : 'opacity-0'}>
                    <path d="M5 12h14M12 5l7 7-7 7"/>
                  </svg>
                </div>
              </Link>
            ))}
          </nav>
        </div>
      )}
    </header>
  );
};

export default Header;
