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
    <header className="h-[76px] shrink-0 px-6 lg:px-8 flex items-center justify-between border-b border-white/[0.04] bg-[#0A0E17]/80 backdrop-blur-xl relative z-[100]">
      <div className="flex items-center">
        {/* Mobile menu toggle */}
        <button
          onClick={() => setIsMenuOpen(!isMenuOpen)}
          className="lg:hidden w-10 h-10 rounded-xl bg-white/[0.03] border border-white/5 flex items-center justify-center text-white mr-4"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            {isMenuOpen ? <path d="M18 6L6 18M6 6l12 12" /> : <path d="M4 6h16M4 12h16M4 18h16" />}
          </svg>
        </button>

        <div className="flex items-center space-x-3 mr-4 sm:mr-8 cursor-pointer" onClick={() => window.location.href = '/market'}>
          <div className="w-8 h-8 rounded-full bg-emerald-500 flex items-center justify-center text-[#0A0E17] font-black text-lg">N</div>
          <h1 className="text-lg font-bold tracking-wide text-white whitespace-nowrap hidden sm:block">
            NST Finance
          </h1>
          <span className="text-[10px] text-emerald-500 border border-emerald-500/20 bg-emerald-500/5 px-1.5 py-0.5 rounded ml-1 font-semibold hidden md:inline-block">Mainnet</span>
        </div>

        <div className="hidden lg:flex items-center space-x-1 mr-auto">
          {navLinks.map(link => {
            const isActive = location.pathname.startsWith(link.path);
            return (
              <Link
                key={link.path}
                to={link.path}
                className={`px-4 py-2 rounded-full text-[14px] font-bold transition-colors ${
                  isActive 
                    ? 'bg-white/[0.04] text-emerald-400' 
                    : 'text-gray-400 hover:text-white hover:bg-white/[0.02]'
                }`}
              >
                {link.name}
              </Link>
            );
          })}
        </div>

        <div className="flex items-center space-x-2 md:space-x-3">
          {/* Language Toggle (Mock) */}
          <button className="hidden sm:flex items-center justify-center w-9 h-9 rounded-full bg-white/[0.03] border border-white/5 text-gray-400 hover:text-white hover:bg-white/[0.06] transition-colors">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"></circle><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path><path d="M2 12h20"></path></svg>
          </button>

          {/* Network Pill */}
          <div className="hidden sm:flex items-center px-3 py-1.5 rounded-full bg-white/[0.03] border border-white/5">
            <span className="text-xs font-bold text-gray-300">BSC</span>
          </div>

          {/* Wallet Pill */}
          {!isConnected ? (
            <button
              onClick={connect}
              className="flex items-center px-4 md:px-5 py-2 rounded-full bg-white/[0.04] border border-white/10 hover:bg-white/[0.08] transition-colors group"
            >
              <div className="w-1.5 h-1.5 rounded-full bg-gray-500 mr-2 group-hover:bg-emerald-500 transition-colors" />
              <span className="text-[12px] md:text-[13px] font-bold text-gray-200">
                连接钱包
              </span>
            </button>
          ) : (
            <div className="flex items-center px-4 py-2 bg-white/[0.04] border border-white/10 rounded-full hover:bg-white/[0.08] transition-colors cursor-pointer">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shadow-[0_0_8px_rgba(16,185,129,0.8)] mr-2" />
              <span className="text-[13px] font-bold text-gray-200 font-mono tracking-wide">
                {formatAddress(account!)}
              </span>
            </div>
          )}
        </div>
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
                className={`px-5 py-4 rounded-2xl border transition-all duration-300 ${
                  location.pathname.startsWith(link.path) 
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400' 
                    : 'bg-transparent border-transparent text-gray-400 hover:text-white'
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
