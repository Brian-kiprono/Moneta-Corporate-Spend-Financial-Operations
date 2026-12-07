export type RoleCode =
  | 'OWNER'
  | 'FINANCE_ADMIN'
  | 'APPROVER'
  | 'EMPLOYEE'
  | 'AUDITOR';

export type Permission =
  | 'dashboard:view'
  | 'expenses:view_all'
  | 'expenses:view_own'
  | 'expenses:create'
  | 'expenses:edit_own'
  | 'expenses:amend'
  | 'approvals:view'
  | 'approvals:decide'
  | 'approvals:configure'
  | 'cards:view_all'
  | 'cards:view_own'
  | 'cards:manage'
  | 'transactions:view'
  | 'transactions:match'
  | 'reimbursements:view_all'
  | 'reimbursements:request'
  | 'reimbursements:process'
  | 'budgets:view'
  | 'budgets:manage'
  | 'procurement:view_all'
  | 'procurement:create'
  | 'procurement:approve'
  | 'vendors:view'
  | 'vendors:view_sensitive'
  | 'vendors:manage'
  | 'bills:view'
  | 'bills:manage'
  | 'bills:pay'
  | 'reports:view'
  | 'reports:export'
  | 'policies:view'
  | 'policies:manage'
  | 'organization:view'
  | 'organization:manage'
  | 'members:manage'
  | 'integrations:manage'
  | 'audit:view'
  | 'billing:manage';

export const ROLE_LABELS: Record<RoleCode, string> = {
  OWNER: 'Owner',
  FINANCE_ADMIN: 'Finance Admin',
  APPROVER: 'Approver / Manager',
  EMPLOYEE: 'Employee',
  AUDITOR: 'Auditor',
};

export const ROLE_DESCRIPTIONS: Record<RoleCode, string> = {
  OWNER: 'Full organization control, settings, user roles, policies, billing, and audit logs.',
  FINANCE_ADMIN: 'Manage expenses, budgets, reimbursements, corporate cards, vendors, bills, and exports.',
  APPROVER: 'Review and decide department spending approvals, monitor team budgets and requests.',
  EMPLOYEE: 'Submit personal expenses, upload receipts, request purchases and reimbursements, view assigned card.',
  AUDITOR: 'Read-only access to financial ledgers, approval histories, audit logs, and authorized report exports.',
};

export const ROLE_PERMISSIONS: Record<RoleCode, readonly Permission[]> = {
  OWNER: [
    'dashboard:view',
    'expenses:view_all',
    'expenses:view_own',
    'expenses:create',
    'expenses:edit_own',
    'expenses:amend',
    'approvals:view',
    'approvals:decide',
    'approvals:configure',
    'cards:view_all',
    'cards:view_own',
    'cards:manage',
    'transactions:view',
    'transactions:match',
    'reimbursements:view_all',
    'reimbursements:request',
    'reimbursements:process',
    'budgets:view',
    'budgets:manage',
    'procurement:view_all',
    'procurement:create',
    'procurement:approve',
    'vendors:view',
    'vendors:view_sensitive',
    'vendors:manage',
    'bills:view',
    'bills:manage',
    'bills:pay',
    'reports:view',
    'reports:export',
    'policies:view',
    'policies:manage',
    'organization:view',
    'organization:manage',
    'members:manage',
    'integrations:manage',
    'audit:view',
    'billing:manage',
  ],
  FINANCE_ADMIN: [
    'dashboard:view',
    'expenses:view_all',
    'expenses:view_own',
    'expenses:create',
    'expenses:edit_own',
    'expenses:amend',
    'approvals:view',
    'approvals:decide',
    'approvals:configure',
    'cards:view_all',
    'cards:view_own',
    'cards:manage',
    'transactions:view',
    'transactions:match',
    'reimbursements:view_all',
    'reimbursements:request',
    'reimbursements:process',
    'budgets:view',
    'budgets:manage',
    'procurement:view_all',
    'procurement:create',
    'procurement:approve',
    'vendors:view',
    'vendors:view_sensitive',
    'vendors:manage',
    'bills:view',
    'bills:manage',
    'bills:pay',
    'reports:view',
    'reports:export',
    'policies:view',
    'policies:manage',
    'organization:view',
    'audit:view',
  ],
  APPROVER: [
    'dashboard:view',
    'expenses:view_all',
    'expenses:view_own',
    'expenses:create',
    'expenses:edit_own',
    'approvals:view',
    'approvals:decide',
    'cards:view_own',
    'transactions:view',
    'reimbursements:view_all',
    'reimbursements:request',
    'budgets:view',
    'procurement:view_all',
    'procurement:create',
    'procurement:approve',
    'vendors:view',
    'bills:view',
    'reports:view',
    'policies:view',
    'organization:view',
  ],
  EMPLOYEE: [
    'dashboard:view',
    'expenses:view_own',
    'expenses:create',
    'expenses:edit_own',
    'cards:view_own',
    'reimbursements:request',
    'procurement:create',
    'vendors:view',
    'policies:view',
    'organization:view',
  ],
  AUDITOR: [
    'dashboard:view',
    'expenses:view_all',
    'approvals:view',
    'cards:view_all',
    'transactions:view',
    'reimbursements:view_all',
    'budgets:view',
    'procurement:view_all',
    'vendors:view',
    'bills:view',
    'reports:view',
    'reports:export',
    'policies:view',
    'organization:view',
    'audit:view',
  ],
};

export function hasPermission(role: RoleCode | undefined | null, permission: Permission): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role].includes(permission);
}
