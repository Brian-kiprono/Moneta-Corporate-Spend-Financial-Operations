import type { Permission } from './rbac.ts';

export type NavRoute =
  | 'dashboard'
  | 'expenses'
  | 'cards'
  | 'reimbursements'
  | 'budgets'
  | 'procurement'
  | 'bills'
  | 'vendors'
  | 'approvals'
  | 'approval-history'
  | 'approval-workflows'
  | 'analytics'
  | 'reports'
  | 'transactions'
  | 'insights'
  | 'employees'
  | 'departments'
  | 'teams'
  | 'policies'
  | 'cost-centers'
  | 'settings'
  | 'integrations'
  | 'notifications'
  | 'security'
  | 'audit-logs'
  | 'billing';

export interface NavItemConfig {
  id: NavRoute;
  label: string;
  requiredPermission: Permission;
}

export interface NavGroupConfig {
  id: string;
  label: string;
  items: NavItemConfig[];
}

export const NAVIGATION_GROUPS: NavGroupConfig[] = [
  {
    id: 'overview',
    label: 'Overview',
    items: [
      { id: 'dashboard', label: 'Dashboard', requiredPermission: 'dashboard:view' },
    ],
  },
  {
    id: 'spend',
    label: 'Spend Management',
    items: [
      { id: 'expenses', label: 'Expenses', requiredPermission: 'expenses:view_own' },
      { id: 'cards', label: 'Corporate Cards', requiredPermission: 'cards:view_own' },
      { id: 'reimbursements', label: 'Reimbursements', requiredPermission: 'reimbursements:request' },
      { id: 'budgets', label: 'Budgets', requiredPermission: 'budgets:view' },
      { id: 'procurement', label: 'Purchase Requests', requiredPermission: 'procurement:create' },
      { id: 'bills', label: 'Bills', requiredPermission: 'bills:view' },
      { id: 'vendors', label: 'Vendors', requiredPermission: 'vendors:view' },
    ],
  },
  {
    id: 'approvals',
    label: 'Approvals',
    items: [
      { id: 'approvals', label: 'Pending Approvals', requiredPermission: 'approvals:view' },
      { id: 'approval-history', label: 'Approval History', requiredPermission: 'approvals:view' },
      { id: 'approval-workflows', label: 'Approval Workflows', requiredPermission: 'approvals:configure' },
    ],
  },
  {
    id: 'intelligence',
    label: 'Financial Intelligence',
    items: [
      { id: 'analytics', label: 'Analytics', requiredPermission: 'reports:view' },
      { id: 'reports', label: 'Reports', requiredPermission: 'reports:view' },
      { id: 'transactions', label: 'Transactions', requiredPermission: 'transactions:view' },
      { id: 'insights', label: 'Spending Insights', requiredPermission: 'reports:view' },
    ],
  },
  {
    id: 'organization',
    label: 'Organization',
    items: [
      { id: 'employees', label: 'Employees', requiredPermission: 'organization:view' },
      { id: 'departments', label: 'Departments', requiredPermission: 'organization:view' },
      { id: 'teams', label: 'Teams', requiredPermission: 'organization:view' },
      { id: 'policies', label: 'Policies', requiredPermission: 'policies:view' },
      { id: 'cost-centers', label: 'Cost Centers', requiredPermission: 'organization:view' },
    ],
  },
  {
    id: 'administration',
    label: 'Administration',
    items: [
      { id: 'settings', label: 'Organization Settings', requiredPermission: 'organization:manage' },
      { id: 'integrations', label: 'Integrations', requiredPermission: 'integrations:manage' },
      { id: 'notifications', label: 'Notifications', requiredPermission: 'dashboard:view' },
      { id: 'security', label: 'Security', requiredPermission: 'dashboard:view' },
      { id: 'audit-logs', label: 'Audit Logs', requiredPermission: 'audit:view' },
      { id: 'billing', label: 'Billing & Subscription', requiredPermission: 'billing:manage' },
    ],
  },
];
