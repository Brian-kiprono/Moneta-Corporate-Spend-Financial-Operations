import React from 'react';
import { AppShell } from './components/layout/AppShell.tsx';
import { TableSkeleton } from './components/ui/Primitives.tsx';
import {
  AuditLogsView,
  BillingSubscriptionView,
  IntegrationsView,
  NotificationsView,
  OrgSettingsView,
  SecurityView,
} from './features/admin/AdminModulesView.tsx';
import { ApprovalsView } from './features/approvals/ApprovalsView.tsx';
import { AuthProvider, useAuth } from './features/auth/AuthContext.tsx';
import { AuthScreen } from './features/auth/AuthScreen.tsx';
import { CardsView, TransactionsView } from './features/cards/CardsTransactionsView.tsx';
import { DashboardView } from './features/dashboard/DashboardView.tsx';
import { ExpensesView } from './features/expenses/ExpensesView.tsx';
import {
  EmployeesView,
  OrgStructureView,
  PoliciesView,
} from './features/organization/OrganizationModulesView.tsx';
import {
  BillsView,
  ProcurementView,
  VendorsView,
} from './features/procurement/ProcurementVendorsBillsView.tsx';
import {
  BudgetsView,
  ReimbursementsView,
} from './features/reimbursements/ReimbursementsBudgetsView.tsx';
import {
  AnalyticsView,
  InsightsView,
  ReportsView,
} from './features/reports/AnalyticsReportsInsightsView.tsx';

function WorkspaceRouter() {
  const { user, activeOrg, loading, activeRoute } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center p-8 bg-[#F7F8FA]">
        <div className="w-full max-w-2xl">
          <TableSkeleton rows={5} cols={4} />
        </div>
      </div>
    );
  }

  if (!user || !activeOrg) {
    return <AuthScreen />;
  }

  const renderPage = () => {
    switch (activeRoute) {
      case 'dashboard':
        return <DashboardView />;
      case 'expenses':
        return <ExpensesView />;
      case 'cards':
        return <CardsView />;
      case 'reimbursements':
        return <ReimbursementsView />;
      case 'budgets':
        return <BudgetsView />;
      case 'procurement':
        return <ProcurementView />;
      case 'bills':
        return <BillsView />;
      case 'vendors':
        return <VendorsView />;
      case 'approvals':
        return <ApprovalsView mode="pending" />;
      case 'approval-history':
        return <ApprovalsView mode="history" />;
      case 'approval-workflows':
        return <ApprovalsView mode="workflows" />;
      case 'analytics':
        return <AnalyticsView />;
      case 'reports':
        return <ReportsView />;
      case 'transactions':
        return <TransactionsView />;
      case 'insights':
        return <InsightsView />;
      case 'employees':
        return <EmployeesView />;
      case 'departments':
        return <OrgStructureView section="departments" />;
      case 'teams':
        return <OrgStructureView section="teams" />;
      case 'cost-centers':
        return <OrgStructureView section="cost-centers" />;
      case 'policies':
        return <PoliciesView />;
      case 'settings':
        return <OrgSettingsView />;
      case 'integrations':
        return <IntegrationsView />;
      case 'notifications':
        return <NotificationsView />;
      case 'security':
        return <SecurityView />;
      case 'audit-logs':
        return <AuditLogsView />;
      case 'billing':
        return <BillingSubscriptionView />;
      default:
        return <DashboardView />;
    }
  };

  return <AppShell key={activeOrg.id}>{renderPage()}</AppShell>;
}

export default function App() {
  return (
    <AuthProvider>
      <WorkspaceRouter />
    </AuthProvider>
  );
}
