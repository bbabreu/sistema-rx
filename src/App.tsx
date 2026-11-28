import { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  ScanLine,
  Users,
  Receipt,
  CreditCard,
  History,
  Activity,
  BarChart3,
  UserCog,
  Settings,
  ShieldAlert,
  LogOut,
  Menu,
  X,
  ShieldCheck,
} from 'lucide-react';
import { apiRequest, setAuthToken, setOnUnauthorized } from './lib/api';
import { ToastContainer, type ToastMessage } from './components/ui/Toast';
import { LoginView, type LoggedUser } from './components/LoginView';
import { DashboardView } from './components/DashboardView';
import { ReceptionView } from './components/ReceptionView';
import { PatientsView } from './components/PatientsView';
import { BillingsView } from './components/BillingsView';
import { PaymentsView } from './components/PaymentsView';
import { HistoryView } from './components/HistoryView';
import { ReportsView } from './components/ReportsView';
import { UsersView } from './components/UsersView';
import { SettingsView, AuditView } from './components/SettingsAuditView';

type TabId =
  | 'dashboard'
  | 'reception'
  | 'patients'
  | 'billings'
  | 'payments'
  | 'queries'
  | 'usages'
  | 'reports'
  | 'users'
  | 'settings'
  | 'audit';

interface NavItem {
  id: TabId;
  label: string;
  icon: typeof LayoutDashboard;
  roles: Array<'ADMINISTRADOR' | 'ATENDENTE' | 'FINANCEIRO'>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['ADMINISTRADOR', 'FINANCEIRO'] },
  { id: 'reception', label: 'Consulta CPF (Raio-X)', icon: ScanLine, roles: ['ADMINISTRADOR', 'ATENDENTE', 'FINANCEIRO'] },
  { id: 'patients', label: 'Pacientes', icon: Users, roles: ['ADMINISTRADOR', 'FINANCEIRO'] },
  { id: 'billings', label: 'Mensalidades', icon: Receipt, roles: ['ADMINISTRADOR', 'FINANCEIRO'] },
  { id: 'payments', label: 'Pagamentos', icon: CreditCard, roles: ['ADMINISTRADOR', 'FINANCEIRO'] },
  { id: 'queries', label: 'Histórico de Consultas', icon: History, roles: ['ADMINISTRADOR', 'ATENDENTE', 'FINANCEIRO'] },
  { id: 'usages', label: 'Utilizações Raio-X', icon: Activity, roles: ['ADMINISTRADOR', 'ATENDENTE', 'FINANCEIRO'] },
  { id: 'reports', label: 'Relatórios', icon: BarChart3, roles: ['ADMINISTRADOR', 'FINANCEIRO'] },
  { id: 'users', label: 'Usuários', icon: UserCog, roles: ['ADMINISTRADOR'] },
  { id: 'settings', label: 'Configurações', icon: Settings, roles: ['ADMINISTRADOR'] },
  { id: 'audit', label: 'Auditoria', icon: ShieldAlert, roles: ['ADMINISTRADOR', 'FINANCEIRO'] },
];

export default function App() {
  const [user, setUser] = useState<LoggedUser | null>(null);
  const [institutionName, setInstitutionName] = useState('RadioControl');
  const [activeTab, setActiveTab] = useState<TabId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [preselectedBilling, setPreselectedBilling] = useState<any | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback((type: 'success' | 'error', text: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // ignore if already expired
    }
    setAuthToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    setOnUnauthorized(() => {
      setAuthToken(null);
      setUser(null);
      notify('error', 'Sua sessão expirou. Faça login novamente.');
    });
  }, [notify]);

  async function refreshInstitution() {
    try {
      const res = await apiRequest<{ institution: { name: string } }>('/auth/me');
      if (res.institution?.name) {
        setInstitutionName(res.institution.name);
      }
    } catch {
      // ignore
    }
  }

  function handleLoginSuccess(token: string, loggedUser: LoggedUser) {
    setAuthToken(token);
    setUser(loggedUser);
    if (loggedUser.role === 'ATENDENTE') {
      setActiveTab('reception');
    } else {
      setActiveTab('dashboard');
    }
    refreshInstitution();
  }

  if (!user) {
    return (
      <>
        <LoginView onLoginSuccess={handleLoginSuccess} onNotify={notify} />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const allowedNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));
  const currentNavItem = allowedNav.find((n) => n.id === activeTab) || allowedNav[0];
  const resolvedTab = currentNavItem.id;

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex lg:flex-col w-64 bg-slate-900 text-slate-100 shrink-0 no-print">
        <div className="h-14 px-5 flex items-center gap-2.5 border-b border-slate-800">
          <div className="w-8 h-8 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <span className="font-bold text-sm tracking-tight text-white whitespace-nowrap">
            RadioControl
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Menu principal">
          {allowedNav.map((item) => {
            const Icon = item.icon;
            const active = resolvedTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-xs font-medium rounded-lg transition-colors text-left ${
                  active
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 text-xs">
          <p className="font-medium text-white truncate">{user.name}</p>
          <p className="text-slate-400 mt-0.5">{user.role}</p>
          <button
            type="button"
            onClick={handleLogout}
            className="mt-3 w-full inline-flex items-center justify-center gap-2 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sair
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-900/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-slate-900 text-slate-100 flex flex-col h-full">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-800">
              <span className="font-bold text-sm text-white truncate">{institutionName}</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Fechar menu"
                className="p-1 text-slate-300 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {allowedNav.map((item) => {
                const Icon = item.icon;
                const active = resolvedTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-xs font-medium rounded-lg text-left ${
                      active
                        ? 'bg-blue-700 text-white'
                        : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-800">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs bg-slate-800 text-slate-200 rounded-lg"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sair
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 shrink-0 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menu"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm text-slate-500 truncate">
              <span className="hidden sm:inline font-medium text-slate-700">RadioControl</span>
              <span className="hidden sm:inline">/</span>
              <span className="font-semibold text-slate-900 truncate">{currentNavItem.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <div className="hidden sm:block text-right">
              <span className="text-xs font-medium text-slate-900 block whitespace-nowrap">
                {user.name}
              </span>
              <span className="text-[11px] text-slate-500 block">{user.role}</span>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sair
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {resolvedTab === 'dashboard' && (
            <DashboardView
              onNavigate={(tab) => setActiveTab(tab as TabId)}
              onNotify={notify}
            />
          )}
          {resolvedTab === 'reception' && <ReceptionView onNotify={notify} />}
          {resolvedTab === 'patients' && (
            <PatientsView userRole={user.role} onNotify={notify} />
          )}
          {resolvedTab === 'billings' && (
            <BillingsView
              onSelectForPayment={(billing) => {
                setPreselectedBilling(billing);
                setActiveTab('payments');
              }}
              onNotify={notify}
            />
          )}
          {resolvedTab === 'payments' && (
            <PaymentsView
              preselectedBilling={preselectedBilling}
              onClearPreselected={() => setPreselectedBilling(null)}
              onNotify={notify}
            />
          )}
          {resolvedTab === 'queries' && <HistoryView initialMode="queries" onNotify={notify} />}
          {resolvedTab === 'usages' && <HistoryView initialMode="usages" onNotify={notify} />}
          {resolvedTab === 'reports' && <ReportsView onNotify={notify} />}
          {resolvedTab === 'users' && (
            <UsersView currentUserId={user.id} onNotify={notify} />
          )}
          {resolvedTab === 'settings' && (
            <SettingsView onSettingsUpdated={refreshInstitution} onNotify={notify} />
          )}
          {resolvedTab === 'audit' && <AuditView onNotify={notify} />}
        </main>
      </div>

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
