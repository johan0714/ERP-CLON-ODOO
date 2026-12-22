import React, { useState, useEffect } from 'react';
import api, { clearApiCache } from './api/client';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import DashboardView from './modules/dashboard/DashboardView';
import SalesView from './modules/sales/SalesView';
import InventoryView from './modules/inventory/InventoryView';
import InvoicingView from './modules/invoicing/InvoicingView';
import ContactsView from './modules/contacts/ContactsView';
import SettingsView from './modules/settings/SettingsView';
import LoginView from './modules/auth/LoginView';

export default function App() {
  const [currentUser, setCurrentUser] = useState(() => {
    const saved = localStorage.getItem('erp_user');
    if (!saved) return null;
    try {
      const parsed = JSON.parse(saved);
      if (parsed.role === 'admin' || parsed.email === 'admin@empresa.com') {
        parsed.name = 'Administrador';
        parsed.city = parsed.city || 'Bucaramanga (Sede Principal)';
        localStorage.setItem('erp_user', JSON.stringify(parsed));
      } else {
        parsed.name = 'Usuario';
        parsed.city = parsed.city || 'El Centro, Barrancabermeja';
        localStorage.setItem('erp_user', JSON.stringify(parsed));
      }
      return parsed;
    } catch {
      return null;
    }
  });

  // Sincronizar y validar con el backend en cada recarga
  useEffect(() => {
    const token = localStorage.getItem('erp_token');
    if (token) {
      api.get('/auth/me')
        .then((res) => {
          if (res.data) {
            const u = res.data;
            u.name = u.role === 'admin' || u.email === 'admin@empresa.com' ? 'Administrador' : 'Usuario';
            setCurrentUser(u);
            localStorage.setItem('erp_user', JSON.stringify(u));
          }
        })
        .catch(() => {
          // Token expirado o inválido
        });
    }
  }, []);

  const [activeApp, setActiveApp] = useState('dashboard');
  const [activeSubView, setActiveSubView] = useState('main');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState(null);
  const [inventoryStockFilter, setInventoryStockFilter] = useState('all');
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('erp_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('erp_theme', theme);
    } catch {}
  }, [theme]);
  const [sidebarStats, setSidebarStats] = useState({
    dianPendingCount: 0,
    overdueCount: 0,
    operationMode: 'simulation',
  });

  const refreshSidebarStats = async () => {
    try {
      const [invRes, cfgRes] = await Promise.allSettled([
        api.get('/invoicing/', { params: { move_type: 'all' } }),
        api.get('/invoicing/dian/config'),
      ]);

      let dianPendingCount = 0;
      let overdueCount = 0;
      if (invRes.status === 'fulfilled' && Array.isArray(invRes.value.data)) {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        invRes.value.data.forEach((inv) => {
          const isAccepted = inv.dian_stamp?.status === 'accepted';
          if (!isAccepted) {
            dianPendingCount += 1;
          }
          if (
            inv.move_type !== 'out_refund' &&
            inv.state === 'posted' &&
            inv.payment_state !== 'paid' &&
            Number(inv.amount_residual || 0) > 0.01
          ) {
            const dueStr = inv.invoice_date_due || inv.invoice_date;
            if (dueStr) {
              const due = new Date(`${dueStr}T00:00:00`);
              if (due < today) overdueCount += 1;
            }
          }
        });
      }

      const operationMode =
        cfgRes.status === 'fulfilled' && cfgRes.value.data?.operation_mode
          ? cfgRes.value.data.operation_mode
          : 'simulation';

      setSidebarStats({ dianPendingCount, overdueCount, operationMode });
    } catch {
      // Silently ignore background badge refresh errors
    }
  };

  useEffect(() => {
    if (!currentUser) return;
    refreshSidebarStats();
    const onSynced = () => refreshSidebarStats();
    window.addEventListener('erp:synced', onSynced);
    window.addEventListener('erp:invoices-updated', onSynced);
    const onUnauthorized = () => setCurrentUser(null);
    window.addEventListener('erp:unauthorized', onUnauthorized);
    return () => {
      window.removeEventListener('erp:synced', onSynced);
      window.removeEventListener('erp:invoices-updated', onSynced);
      window.removeEventListener('erp:unauthorized', onUnauthorized);
    };
  }, [currentUser]);

  const handleChangeCity = async (selectedCity) => {
    try {
      const res = await api.put('/auth/me/city', { city: selectedCity });
      if (res.data && res.data.user) {
        const u = res.data.user;
        u.name = u.role === 'admin' || u.email === 'admin@empresa.com' ? 'Administrador' : 'Usuario';
        handleUpdateUser(u);
      } else {
        handleUpdateUser({ ...currentUser, city: selectedCity });
      }
    } catch {
      handleUpdateUser({ ...currentUser, city: selectedCity });
    }
  };

  const handleLoginSuccess = (user) => {
    setCurrentUser(user);
    setActiveApp('dashboard');
    setActiveSubView('main');
  };

  const handleLogout = () => {
    clearApiCache();
    localStorage.removeItem('erp_token');
    localStorage.removeItem('erp_user');
    setCurrentUser(null);
  };

  const handleUpdateUser = (updatedUser) => {
    setCurrentUser(updatedUser);
    localStorage.setItem('erp_user', JSON.stringify(updatedUser));
  };

  const handleSelectApp = (appId, subView = null, options = {}) => {
    setActiveApp(appId);
    setMobileMenuOpen(false); // Auto close mobile drawer on navigation
    if (appId === 'inventory') {
      setInventoryStockFilter(options?.stockFilter || 'all');
    }
    if (subView) {
      setActiveSubView(subView);
    } else {
      if (appId === 'dashboard') setActiveSubView('main');
      if (appId === 'sales') setActiveSubView('orders');
      if (appId === 'inventory') setActiveSubView('pickings');
      if (appId === 'invoicing') {
        setActiveSubView('invoices');
        setSelectedInvoiceId(null);
      }
      if (appId === 'contacts') setActiveSubView('all');
    }
  };

  const handleOpenDelivery = () => {
    setActiveApp('inventory');
    setActiveSubView('pickings');
    setMobileMenuOpen(false);
  };

  const handleOpenInvoice = () => {
    setActiveApp('invoicing');
    setActiveSubView('invoices');
    setSelectedInvoiceId(null);
    setMobileMenuOpen(false);
  };

  // Login view if unauthenticated
  if (!currentUser) {
    return <LoginView onLoginSuccess={handleLoginSuccess} />;
  }

  return (
    <div className="h-screen w-screen flex overflow-hidden font-sans antialiased text-slate-800 relative bg-[#f7f9fb]">
      {/* Professional Responsive Collapsible Sidebar & Mobile Drawer */}
      <Sidebar
        activeApp={activeApp}
        activeSubView={activeSubView}
        onSelectApp={handleSelectApp}
        collapsed={sidebarCollapsed}
        setCollapsed={setSidebarCollapsed}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        currentUser={currentUser}
        onChangeCity={handleChangeCity}
        sidebarStats={sidebarStats}
      />

      {/* Main Workspace Frame */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Modern Top Header */}
        <Header
          activeApp={activeApp}
          activeSubView={activeSubView}
          onNavigateHome={() => handleSelectApp('dashboard', 'main')}
          onToggleSidebar={() => setMobileMenuOpen(!mobileMenuOpen)}
          currentUser={currentUser}
          onUpdateUser={handleUpdateUser}
          onLogout={handleLogout}
        />

        {/* Dynamic Module Content View */}
        <main className="flex-1 overflow-y-auto bg-slate-50">
          {activeApp === 'dashboard' && (
            <DashboardView
              currentUser={currentUser}
              onNavigateApp={handleSelectApp}
              onNewOrder={() => handleSelectApp('sales', 'quotations')}
              onNewContact={() => handleSelectApp('contacts', 'all')}
              onNewProduct={() => handleSelectApp('inventory', 'products')}
            />
          )}

          {activeApp === 'sales' && (
            <SalesView
              subView={activeSubView}
              currentUser={currentUser}
              onOpenDelivery={handleOpenDelivery}
              onOpenInvoice={handleOpenInvoice}
              onSwitchToOrders={() => handleSelectApp('sales', 'orders')}
              onHome={() => handleSelectApp('dashboard', 'main')}
            />
          )}

          {activeApp === 'inventory' && (
            <InventoryView
              subView={activeSubView}
              initialStockFilter={inventoryStockFilter}
              currentUser={currentUser}
              onHome={() => handleSelectApp('dashboard', 'main')}
            />
          )}

          {activeApp === 'invoicing' && (
            <InvoicingView
              subView={activeSubView}
              defaultInvoiceId={selectedInvoiceId}
              currentUser={currentUser}
              onHome={() => handleSelectApp('dashboard', 'main')}
            />
          )}

          {activeApp === 'contacts' && (
            <ContactsView
              subView={activeSubView}
              currentUser={currentUser}
              onHome={() => handleSelectApp('dashboard', 'main')}
            />
          )}

          {activeApp === 'settings' && (
            <SettingsView
              subView={activeSubView}
              currentUser={currentUser}
              theme={theme}
              onChangeTheme={setTheme}
              onHome={() => handleSelectApp('dashboard', 'main')}
            />
          )}
        </main>
      </div>
    </div>
  );
}
