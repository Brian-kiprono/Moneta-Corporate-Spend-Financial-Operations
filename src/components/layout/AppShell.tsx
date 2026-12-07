import React, { useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  Building2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  CreditCard,
  FileSpreadsheet,
  FileText,
  FolderTree,
  GitBranch,
  History,
  KeyRound,
  Layers,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  Menu,
  PieChart,
  Plug,
  Receipt,
  RefreshCw,
  Search,
  Settings,
  Shield,
  ShoppingBag,
  Store,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { BRANDING } from '../../config/branding.ts';
import { NAVIGATION_GROUPS, type NavRoute } from '../../config/navigation.ts';
import { ROLE_LABELS } from '../../config/rbac.ts';
import type { NotificationItem } from '../../types/domain.ts';
import { useAuth } from '../../features/auth/AuthContext.tsx';
import { Modal } from '../ui/Primitives.tsx';

const ROUTE_ICONS: Record<NavRoute, React.ComponentType<{ className?: string }>> = {
  dashboard: LayoutDashboard,
  expenses: Receipt,
  cards: CreditCard,
  reimbursements: Wallet,
  budgets: PieChart,
  procurement: ShoppingBag,
  bills: FileText,
  vendors: Store,
  approvals: CheckSquare,
  'approval-history': History,
  'approval-workflows': GitBranch,
  analytics: BarChart3,
  reports: FileSpreadsheet,
  transactions: Activity,
  insights: Lightbulb,
  employees: Users,
  departments: Building2,
  teams: Layers,
  policies: Shield,
  'cost-centers': FolderTree,
  settings: Settings,
  integrations: Plug,
  notifications: Bell,
  security: KeyRound,
  'audit-logs': FileText,
  billing: CreditCard,
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    mode,
    user,
    memberships,
    activeOrg,
    activeMember,
    activeRoute,
    setActiveRoute,
    can,
    api,
    logout,
    switchOrganization,
    toasts,
    dismissToast,
  } = useAuth();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [orgMenuOpen, setOrgMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<
    Array<{ type: string; id: string; title: string; subtitle: string; route: string }>
  >([]);
  const [unreadCount, setUnreadCount] = useState(0);

  // Keyboard shortcut Cmd+K / Ctrl+K for global search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Load notification count for active tenant
  useEffect(() => {
    if (!activeOrg) return;
    let mounted = true;
    api
      .get<{ notifications: NotificationItem[] }>('/notifications')
      .then((res) => {
        if (mounted) setUnreadCount(res.notifications.filter((n) => !n.read).length);
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, [activeOrg, activeRoute, api]);

  // Execute live global search
  useEffect(() => {
    if (!searchOpen || searchQuery.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(() => {
      api
        .get<{ results: Array<{ type: string; id: string; title: string; subtitle: string; route: string }> }>(
          `/search?q=${encodeURIComponent(searchQuery.trim())}`
        )
        .then((res) => setSearchResults(res.results))
        .catch(() => setSearchResults([]));
    }, 180);
    return () => clearTimeout(timer);
  }, [searchOpen, searchQuery, api]);

  const currentNavMeta = NAVIGATION_GROUPS.flatMap((g) =>
    g.items.map((item) => ({ group: g.label, ...item }))
  ).find((x) => x.id === activeRoute);

  function toggleGroup(id: string) {
    setCollapsedGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function navigateTo(route: NavRoute) {
    setActiveRoute(route);
    setMobileNavOpen(false);
  }

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200 w-[256px]">
      {/* Brand Header */}
      <div className="px-4 py-4 border-b border-slate-200 flex items-center justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-md bg-[#0F5132] text-white font-display font-bold text-xs flex items-center justify-center shrink-0">
            M
          </div>
          <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            {BRANDING.productName}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          className="lg:hidden p-1 text-slate-500 hover:text-slate-900"
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tenant / Organization Switcher */}
      <div className="px-3 py-3 border-b border-slate-100 relative">
        <button
          type="button"
          onClick={() => setOrgMenuOpen((o) => !o)}
          className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-slate-100 transition-colors text-left cursor-pointer"
        >
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 truncate">{activeOrg?.name}</div>
            <div className="text-[11px] text-slate-500 truncate">
              {activeOrg?.currency} · {activeMember ? ROLE_LABELS[activeMember.role] : ''}
            </div>
          </div>
          <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
        </button>

        {orgMenuOpen && (
          <div className="absolute left-3 right-3 top-full mt-1 z-30 bg-white border border-slate-200 rounded-lg shadow-md py-1">
            <div className="px-3 py-1.5 text-[11px] font-medium text-slate-500 border-b border-slate-100">
              Authorized Organizations
            </div>
            {memberships.map((m) => (
              <button
                key={m.organization.id}
                type="button"
                onClick={() => {
                  switchOrganization(m.organization.id);
                  setOrgMenuOpen(false);
                }}
                className={`w-full text-left px-3 py-2 text-xs hover:bg-slate-50 flex items-center justify-between cursor-pointer ${
                  m.organization.id === activeOrg?.id ? 'bg-emerald-50/60 text-[#0F5132] font-medium' : 'text-slate-700'
                }`}
              >
                <span className="truncate">{m.organization.name}</span>
                <span className="text-[11px] text-slate-500 shrink-0 ml-2">{m.organization.currency}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Navigation Groups */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4" aria-label="Primary Sidebar Navigation">
        {NAVIGATION_GROUPS.map((group) => {
          const visibleItems = group.items.filter((item) => can(item.requiredPermission));
          if (visibleItems.length === 0) return null;
          const isCollapsed = Boolean(collapsedGroups[group.id]);

          return (
            <div key={group.id}>
              <button
                type="button"
                onClick={() => toggleGroup(group.id)}
                className="w-full flex items-center justify-between px-2 py-1 text-[11px] font-semibold tracking-wide text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <span>{group.label}</span>
                {isCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
              {!isCollapsed && (
                <div className="mt-1 space-y-0.5">
                  {visibleItems.map((item) => {
                    const Icon = ROUTE_ICONS[item.id];
                    const active = activeRoute === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => navigateTo(item.id)}
                        className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[13px] transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#0F5132]/10 text-[#0F5132] font-semibold'
                            : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900 font-medium'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon className="w-4 h-4 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.id === 'notifications' && unreadCount > 0 && (
                          <span className="text-[11px] font-mono tabular-nums text-[#0F5132] font-semibold">
                            {unreadCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* Profile Footer */}
      <div className="p-3 border-t border-slate-200 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-slate-900 truncate">{user?.fullName}</div>
          <div className="text-[11px] text-slate-500 truncate">{user?.email}</div>
        </div>
        <button
          type="button"
          onClick={logout}
          title="Sign out"
          aria-label="Sign out"
          className="p-2 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-lg cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F7F8FA]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block shrink-0 sticky top-0 h-screen">{sidebarContent}</aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/40" onClick={() => setMobileNavOpen(false)} />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumbs on left, Search + Notifications + Quick Action on right */}
        <header className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 truncate">
              <span className="truncate">{activeOrg?.name}</span>
              <span aria-hidden="true">/</span>
              <span className="hidden sm:inline truncate">{currentNavMeta?.group}</span>
              <span className="hidden sm:inline" aria-hidden="true">/</span>
              <span className="font-semibold text-slate-900 truncate">{currentNavMeta?.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {mode !== 'production' && (
              <span className="hidden md:inline-flex items-center text-xs text-slate-600 pr-2 border-r border-slate-200">
                Demo Mode · Simulated Transfers
              </span>
            )}
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Search</span>
              <kbd className="hidden sm:inline font-mono text-[10px] text-slate-400">⌘K</kbd>
            </button>
            <button
              type="button"
              onClick={() => navigateTo('notifications')}
              aria-label="Notifications"
              className="relative p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#0F5132] text-white text-[10px] font-mono flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
            </button>
            {can('expenses:create') && (
              <button
                type="button"
                onClick={() => navigateTo('expenses')}
                className="px-3 py-1.5 text-xs font-medium bg-[#0F5132] text-white rounded-lg hover:bg-[#0B3D26] whitespace-nowrap cursor-pointer"
              >
                New Expense
              </button>
            )}
          </div>
        </header>

        {/* Page Viewport */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1400px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Global Search Modal */}
      <Modal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        title="Global Workspace Search"
        subtitle={`Searching authorized records in ${activeOrg?.name ?? ''}`}
      >
        <div className="space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search expenses, vendors, employees, bills, transactions..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:border-[#0F5132] focus:outline-none"
            />
          </div>
          {searchQuery.trim().length < 2 ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              Type at least 2 characters to search across authorized tenant records.
            </p>
          ) : searchResults.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">No matching records found.</p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
              {searchResults.map((item) => (
                <button
                  key={`${item.type}-${item.id}`}
                  type="button"
                  onClick={() => {
                    navigateTo(item.route as NavRoute);
                    setSearchOpen(false);
                    setSearchQuery('');
                  }}
                  className="w-full text-left px-3.5 py-2.5 hover:bg-slate-50 flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 truncate">{item.title}</div>
                    <div className="text-xs text-slate-500 truncate">{item.subtitle}</div>
                  </div>
                  <span className="text-xs font-medium text-[#0F5132] shrink-0">{item.type}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </Modal>

      {/* Toast Stack */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`px-4 py-3 rounded-lg border shadow-md text-xs font-medium flex items-center justify-between gap-3 ${
              t.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-900'
                : t.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  : 'bg-white border-slate-200 text-slate-800'
            }`}
          >
            <span>{t.message}</span>
            <button type="button" onClick={() => dismissToast(t.id)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
