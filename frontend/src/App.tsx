import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { AppShell } from './components/layout/AppShell';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { Suppliers } from './pages/Suppliers';
import { SupplierDetail } from './pages/SupplierDetail';
import { Orders } from './pages/Orders';
import { Inventory } from './pages/Inventory';
import { Customers } from './pages/Customers';
import { CustomerPortal } from './pages/CustomerPortal';
import { Deliveries } from './pages/Deliveries';
import { Analytics } from './pages/Analytics';
import { Forecasting } from './pages/Forecasting';
import { RiskAssessment } from './pages/RiskAssessment';
import { Copilot } from './pages/Copilot';
import { Settings } from './pages/Settings';
import { DesignSystemShowcase } from './pages/DesignSystemShowcase';
import { useAuthStore } from './store/authStore';
import { canAccessRoute, getHomePathForRole } from './utils/permissions';

const ProtectedRoute: React.FC<{ children: React.ReactElement }> = ({ children }) => {
  const { isAuthenticated } = useAuthStore();
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  return children;
};

const RoleRoute: React.FC<{ path: string; children: React.ReactElement }> = ({ path, children }) => {
  const { user } = useAuthStore();
  if (!canAccessRoute(user, path)) {
    return <Navigate to={getHomePathForRole(user?.role)} replace />;
  }
  return children;
};

const HomeRedirect: React.FC = () => {
  const { user } = useAuthStore();
  return <Navigate to={getHomePathForRole(user?.role)} replace />;
};

const App: React.FC = () => {
  const refreshMe = useAuthStore((s) => s.refreshMe);

  useEffect(() => {
    refreshMe();
  }, [refreshMe]);

  return (
    <BrowserRouter>
      <Toaster position="top-right" toastOptions={{ duration: 3500 }} />
      <Routes>
        <Route path="/login" element={<Login />} />

        <Route
          element={
            <ProtectedRoute>
              <AppShell />
            </ProtectedRoute>
          }
        >
          <Route path="/" element={<HomeRedirect />} />
          <Route path="/dashboard" element={<RoleRoute path="/dashboard"><Dashboard /></RoleRoute>} />
          <Route path="/suppliers" element={<RoleRoute path="/suppliers"><Suppliers /></RoleRoute>} />
          <Route path="/suppliers/:id" element={<RoleRoute path="/suppliers"><SupplierDetail /></RoleRoute>} />
          <Route path="/orders" element={<RoleRoute path="/orders"><Orders /></RoleRoute>} />
          <Route path="/inventory" element={<RoleRoute path="/inventory"><Inventory /></RoleRoute>} />
          <Route path="/customers" element={<RoleRoute path="/customers"><Customers /></RoleRoute>} />
          <Route path="/customer-portal" element={<RoleRoute path="/customer-portal"><CustomerPortal /></RoleRoute>} />
          <Route path="/deliveries" element={<RoleRoute path="/deliveries"><Deliveries /></RoleRoute>} />
          <Route path="/analytics" element={<RoleRoute path="/analytics"><Analytics /></RoleRoute>} />
          <Route path="/forecasting" element={<RoleRoute path="/forecasting"><Forecasting /></RoleRoute>} />
          <Route path="/risk" element={<RoleRoute path="/risk"><RiskAssessment /></RoleRoute>} />
          <Route path="/copilot" element={<RoleRoute path="/copilot"><Copilot /></RoleRoute>} />
          <Route path="/settings" element={<RoleRoute path="/settings"><Settings /></RoleRoute>} />
          <Route path="/design-system" element={<RoleRoute path="/design-system"><DesignSystemShowcase /></RoleRoute>} />
        </Route>

        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </BrowserRouter>
  );
};

export default App;
