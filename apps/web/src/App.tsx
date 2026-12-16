import { Navigate, Route, Routes } from 'react-router';
import { CopilotPage } from './pages/merchant/Copilot';
import { AnalyticsPage } from './pages/merchant/Analytics';
import { useMe } from './lib/auth';
import { Login } from './pages/Login';
import { MerchantShell } from './components/MerchantShell';
import { SupplierShell } from './components/SupplierShell';
import { HomePage } from './pages/merchant/Home';
import { UdhaarPage } from './pages/merchant/Udhaar';
import { CustomerPage } from './pages/merchant/Customer';
import { StockPage } from './pages/merchant/Stock';
import { PoolsPage } from './pages/merchant/Pools';
import { SettingsPage } from './pages/merchant/Settings';
import { OrdersPage } from './pages/supplier/Orders';
import { CataloguePage } from './pages/supplier/Catalogue';

export function App() {
  const { data: me, isLoading } = useMe();
  if (isLoading) return <div className="shell"><div className="page"><div className="skeleton" style={{ height: 140 }} /></div></div>;

  const home = !me ? '/login' : me.role === 'merchant' ? '/m' : '/s';
  return (
    <Routes>
      <Route path="/login" element={me ? <Navigate to={home} replace /> : <Login />} />
      <Route path="/m" element={me?.role === 'merchant' ? <MerchantShell me={me} /> : <Navigate to={home} replace />}>
        <Route index element={<HomePage />} />
        <Route path="bill" element={<CopilotPage />} />
        <Route path="udhaar" element={<UdhaarPage />} />
        <Route path="udhaar/:id" element={<CustomerPage />} />
        <Route path="stock" element={<StockPage />} />
        <Route path="pools" element={<PoolsPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="ask" element={<CopilotPage />} />
        <Route path="copilot" element={<CopilotPage />} />
        <Route path="analytics" element={<AnalyticsPage />} />
      </Route>
      <Route path="/s" element={me?.role === 'supplier' ? <SupplierShell me={me} /> : <Navigate to={home} replace />}>
        <Route index element={<OrdersPage />} />
        <Route path="products" element={<CataloguePage />} />
      </Route>
      <Route path="*" element={<Navigate to={home} replace />} />
    </Routes>
  );
}
