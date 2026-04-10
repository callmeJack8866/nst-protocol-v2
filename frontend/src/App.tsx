import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

import { WalletProvider } from './context/WalletContext';
import { PerspectiveProvider } from './context/PerspectiveContext';
import Header from './components/Header';
import { ToastProvider } from './components/Toast';

import FeederPanel from './pages/FeederPanel';
import MyOrders from './pages/MyOrders';
import OrderDetail from './pages/OrderDetail';
import { PointsCenter } from './pages/PointsCenter';
import { SeatManagement } from './pages/SeatManagement';
import SubmitQuotePage from './pages/SubmitQuotePage';
import { UserProfile } from './pages/UserProfile';
import OrderMarket from './pages/OrderMarket';
import { SellerHall } from './pages/SellerHall';
import { BuyerHall } from './pages/BuyerHall';
import CreateBuyerRFQ from './pages/CreateBuyerRFQ';
import CreateSellerOrder from './pages/CreateSellerOrder';
import Leaderboard from './pages/Leaderboard';

function App() {
  const { t } = useTranslation();

  return (
    <ToastProvider>
      <WalletProvider>
        <PerspectiveProvider>
          <BrowserRouter>
            <div className="relative flex min-h-screen flex-col bg-background font-sans text-foreground">
              <Header />

              <main className="custom-scrollbar flex-1 overflow-y-auto overflow-x-hidden">
                <div className="mx-auto min-h-full max-w-7xl px-4 pb-10 pt-6 sm:px-6 sm:pt-8 lg:px-8 lg:pt-10">
                  <Routes>
                    <Route path="/" element={<Navigate to="/market" replace />} />
                    <Route path="/market" element={<OrderMarket />} />
                    <Route path="/orders" element={<MyOrders />} />
                    <Route path="/feeder" element={<FeederPanel />} />
                    <Route path="/points" element={<PointsCenter />} />
                    <Route path="/leaderboard" element={<Leaderboard />} />
                    <Route path="/order/:orderId" element={<OrderDetail />} />
                    <Route path="/seat" element={<SeatManagement />} />
                    <Route path="/quote/:orderId" element={<SubmitQuotePage />} />
                    <Route path="/profile" element={<UserProfile />} />
                    <Route path="/seller-hall" element={<SellerHall />} />
                    <Route path="/buyer-hall" element={<BuyerHall />} />
                    <Route path="/create-rfq" element={<CreateBuyerRFQ />} />
                    <Route path="/create-seller-order" element={<CreateSellerOrder />} />
                  </Routes>
                </div>

                <footer className="mt-6 border-t border-border/70 py-8">
                  <div className="px-4 text-center sm:px-6 lg:px-8">
                    <p className="text-xs font-medium text-muted-foreground">{t('rfq.common.footer_copyright', '© 2026 NST Options Protocol. All rights reserved.')}</p>
                  </div>
                </footer>
              </main>
            </div>
          </BrowserRouter>
        </PerspectiveProvider>
      </WalletProvider>
    </ToastProvider>
  );
}

export default App;
