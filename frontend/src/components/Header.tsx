import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { createPortal } from 'react-dom';

import { getTargetChainConfig } from '../contracts/config';
import { useWalletContext } from '../context/WalletContext';

type NavItem = {
  name: string;
  path: string;
  icon: React.ReactNode;
};

const NAV_ITEMS: NavItem[] = [
  {
    name: '全网看板',
    path: '/market',
    icon: (
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="3" y="4" width="7" height="7" rx="1.5" />
        <rect x="14" y="4" width="7" height="7" rx="1.5" />
        <rect x="3" y="15" width="7" height="7" rx="1.5" />
        <rect x="14" y="15" width="7" height="7" rx="1.5" />
      </svg>
    ),
  },
  {
    name: '买方大厅',
    path: '/buyer-hall',
    icon: (
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M12 5v14M5 12h14" />
      </svg>
    ),
  },
  {
    name: '卖方大厅',
    path: '/seller-hall',
    icon: (
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M5 12h14M12 5l7 7-7 7" />
      </svg>
    ),
  },
  {
    name: '我的订单',
    path: '/orders',
    icon: (
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M6 4h12a2 2 0 0 1 2 2v12H4V6a2 2 0 0 1 2-2Z" />
        <path d="M8 9h8M8 13h5" />
      </svg>
    ),
  },
  {
    name: '积分奖励',
    path: '/points',
    icon: (
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="m12 3 2.9 5.87 6.48.94-4.69 4.57 1.11 6.47L12 17.77 6.2 20.85l1.11-6.47L2.62 9.8l6.48-.94L12 3Z" />
      </svg>
    ),
  },
  {
    name: '席位管理',
    path: '/seat',
    icon: (
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="m12 3 8 4v5c0 5-3.5 8.74-8 10-4.5-1.26-8-5-8-10V7l8-4Z" />
      </svg>
    ),
  },
  {
    name: '我的账户',
    path: '/profile',
    icon: (
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="12" cy="8" r="4" />
        <path d="M5 20a7 7 0 0 1 14 0" />
      </svg>
    ),
  },
];

const Header = () => {
  const { isConnected, isConnecting, account, connect, disconnect, switchAccount } = useWalletContext();
  const location = useLocation();
  const navigate = useNavigate();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [walletMenuOpen, setWalletMenuOpen] = useState(false);
  const targetChain = getTargetChainConfig();

  const formattedAddress = useMemo(() => {
    if (!account) return '';
    return `${account.slice(0, 6)}...${account.slice(-4)}`;
  }, [account]);

  useEffect(() => {
    setIsMenuOpen(false);
    setWalletMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => { setWalletMenuOpen(false); }, [account, isConnected]);
  useEffect(() => {
    if (!walletMenuOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setWalletMenuOpen(false);
        document.getElementById('wallet-menu-trigger')?.focus();
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [walletMenuOpen]);

  useEffect(() => {
    document.body.style.overflow = isMenuOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [isMenuOpen]);

  const renderNavLink = (item: NavItem, mobile = false) => {
    const active = location.pathname.startsWith(item.path);

    return (
      <Link
        key={item.path}
        to={item.path}
        onClick={(event) => {
          setIsMenuOpen(false);
          if (item.path === '/orders') {
            event.preventDefault();
            navigate('/orders', {
              state: { resetStatusFilter: 'all', requestedAt: Date.now() },
            });
          }
        }}
        className={[
          'flex items-center transition-all duration-200',
          mobile
            ? active
              ? 'gap-3 rounded-xl bg-primary/20 px-4 py-3 text-primary'
              : 'gap-3 rounded-xl px-4 py-3 text-muted-foreground hover:bg-secondary/50 hover:text-foreground'
            : active
              ? 'gap-1.5 rounded-lg bg-primary/20 px-2 py-1.5 text-primary lg:px-3 lg:py-2'
              : 'gap-1.5 rounded-lg px-2 py-1.5 text-muted-foreground hover:bg-secondary/50 hover:text-foreground lg:px-3 lg:py-2',
        ].join(' ')}
      >
        <span className="shrink-0">{item.icon}</span>
        <span className={mobile ? 'text-base font-medium' : 'hidden whitespace-nowrap text-xs font-medium lg:inline lg:text-sm'}>
          {item.name}
        </span>
      </Link>
    );
  };

  return (
    <>
      <header className="glass-strong sticky top-0 z-50 border-b border-white/10">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-3 sm:px-4 lg:h-16 lg:px-8">
          <Link to="/market" className="group flex shrink-0 items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-linear-to-br from-primary to-accent text-sm font-bold text-primary-foreground shadow-[0_0_18px_rgba(16,185,129,0.18)] lg:h-10 lg:w-10 lg:text-xl">
              N
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2">
              <span className="text-[15px] font-semibold leading-tight text-foreground lg:text-lg">NST Finance</span>
              <span className="inline-flex whitespace-nowrap rounded-full border border-primary/20 bg-primary/10 px-1.5 py-0.5 text-[9px] font-medium text-primary lg:text-[10px]">
                测试阶段
              </span>
            </div>
          </Link>

          <nav className="hidden items-center gap-0.5 md:flex lg:gap-1">
            {NAV_ITEMS.map((item) => renderNavLink(item))}
          </nav>

          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              className="glass hidden h-9 w-9 items-center justify-center rounded-full bg-transparent text-muted-foreground sm:flex"
              aria-label="语言切换"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <path d="M2 12h20" />
                <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10Z" />
              </svg>
            </button>

            <div className="glass inline-flex h-9 shrink-0 items-center rounded-full bg-transparent px-2 sm:px-3">
              <span className="text-xs font-semibold text-foreground">{targetChain.name}</span>
            </div>

            {!isConnected ? (
              <button
                type="button"
                onClick={() => void connect()}
                disabled={isConnecting}
                className="glass inline-flex h-9 items-center gap-1.5 rounded-full bg-transparent px-3 text-[12px] font-medium text-foreground transition-colors hover:bg-white/8"
              >
                <span className="h-2 w-2 rounded-full bg-muted-foreground" />
                {isConnecting ? '等待钱包确认…' : '连接钱包'}
              </button>
            ) : (
              <button
                type="button"
                className="glass inline-flex h-9 w-9 shrink-0 items-center justify-center gap-1.5 rounded-full bg-transparent px-0 text-[12px] font-medium text-foreground transition-colors hover:bg-white/8 sm:w-auto sm:px-3"
                id="wallet-menu-trigger"
                aria-label="管理钱包连接"
                aria-expanded={walletMenuOpen}
                aria-controls="wallet-connection-panel"
                onClick={() => { setIsMenuOpen(false); setWalletMenuOpen(value => !value); }}
                title={formattedAddress}
              >
                <span className="h-2 w-2 rounded-full bg-primary shadow-[0_0_10px_rgba(16,185,129,0.45)]" />
                <span className="hidden font-mono sm:inline">{formattedAddress}</span>
              </button>
            )}

            <button
              type="button"
              className="glass inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-transparent text-foreground md:hidden"
              onClick={() => setIsMenuOpen((value) => !value)}
              aria-label="打开菜单"
            >
              {isMenuOpen ? (
                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              ) : (
                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M4 7h16M4 12h16M4 17h16" />
                </svg>
              )}
            </button>
          </div>
        </div>
      </header>

      {walletMenuOpen && isConnected && createPortal(
        <div className="fixed inset-0 z-[100]" onClick={() => setWalletMenuOpen(false)}>
          <section id="wallet-connection-panel" aria-label="钱包连接管理"
            className="absolute right-3 top-16 w-[min(340px,calc(100vw-24px))] rounded-xl border border-border bg-card p-4 text-foreground shadow-2xl sm:right-6 lg:top-20"
            onClick={event => event.stopPropagation()}>
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold">钱包连接管理</h2>
              <button type="button" autoFocus aria-label="关闭钱包菜单" onClick={() => setWalletMenuOpen(false)} className="rounded px-2 py-1 text-muted-foreground">✕</button>
            </div>
            <p className="mt-3 break-all rounded-lg bg-secondary/40 p-3 font-mono text-xs">{account}</p>
            <button type="button" disabled={isConnecting} onClick={() => { setWalletMenuOpen(false); void switchAccount(); }}
              className="mt-3 w-full rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">切换钱包账号</button>
            <button type="button" onClick={() => { setWalletMenuOpen(false); disconnect(); }}
              className="mt-2 w-full rounded-lg border border-border px-4 py-2.5 text-sm text-rose-400">断开连接</button>
            <p className="mt-3 text-xs leading-5 text-muted-foreground">断开仅退出本站连接，不会撤销代币授权或取消已提交交易。切换账号请在钱包弹窗中选择。</p>
          </section>
        </div>, document.body
      )}

      {isMenuOpen ? (
        <div className="fixed inset-0 z-40 bg-background/80 backdrop-blur-sm md:hidden" onClick={() => setIsMenuOpen(false)}>
          <div
            className="absolute left-0 right-0 top-14 border-b border-border bg-background px-4 py-4 shadow-xl sm:top-16"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="space-y-1">{NAV_ITEMS.map((item) => renderNavLink(item, true))}</div>
          </div>
        </div>
      ) : null}
    </>
  );
};

export default Header;
