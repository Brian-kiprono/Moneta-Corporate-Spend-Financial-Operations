import { hasPermission, type RoleCode } from '../../config/rbac.ts';
import { calculateUtilizationPct, escapeCsvCell, formatMoney } from '../../lib/formatting/money.ts';
import type {
  ApprovalDecisionAction,
  ApprovalRequest,
  AuditLog,
  Budget,
  Expense,
  NotificationItem,
  PolicyViolation,
} from '../../types/domain.ts';
import type { DatabaseState } from '../db/seed.ts';
import { generateId } from '../db/store.ts';

export function appendAuditLog(
  db: DatabaseState,
  params: {
    organizationId: string;
    actorUserId: string;
    actorName: string;
    action: string;
    resourceType: string;
    resourceId: string;
    isSimulated?: boolean;
    metadata?: Record<string, string | number | boolean | null>;
  }
): AuditLog {
  const entry: AuditLog = {
    id: generateId(),
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorName: params.actorName,
    action: params.action,
    resourceType: params.resourceType,
    resourceId: params.resourceId,
    isSimulated: Boolean(params.isSimulated),
    metadata: params.metadata ?? {},
    createdAt: new Date().toISOString(),
  };
  db.auditLogs.unshift(entry);
  return entry;
}

export function pushNotification(
  db: DatabaseState,
  params: {
    organizationId: string;
    userId: string;
    category: NotificationItem['category'];
    title: string;
    message: string;
    targetRoute: string;
  }
): void {
  db.notifications.unshift({
    id: generateId(),
    organizationId: params.organizationId,
    userId: params.userId,
    category: params.category,
    title: params.title,
    message: params.message,
    targetRoute: params.targetRoute,
    read: false,
    createdAt: new Date().toISOString(),
  });
}

export interface PolicyEvaluationResult {
  blocked: boolean;
  blockingReasons: string[];
  warnings: Array<{ policyId: string; policyName: string; message: string }>;
}

export function evaluateExpensePolicies(
  db: DatabaseState,
  organizationId: string,
  expense: {
    amountMinor: number;
    category: string;
    departmentId: string | null;
    hasReceipt: boolean;
  }
): PolicyEvaluationResult {
  const org = db.organizations.find((o) => o.id === organizationId);
  const currency = org?.currency ?? 'USD';
  const locale = org?.locale ?? 'en-US';
  const activePolicies = db.policies.filter((p) => p.organizationId === organizationId && p.active);

  const blockingReasons: string[] = [];
  const warnings: Array<{ policyId: string; policyName: string; message: string }> = [];

  for (const policy of activePolicies) {
    let violated = false;
    let message = '';

    if (
      policy.ruleType === 'MAX_EXPENSE_AMOUNT' &&
      policy.thresholdMinor !== null &&
      expense.amountMinor > policy.thresholdMinor
    ) {
      violated = true;
      message = `Amount ${formatMoney(expense.amountMinor, currency, locale)} exceeds maximum ceiling of ${formatMoney(policy.thresholdMinor, currency, locale)}.`;
    } else if (
      policy.ruleType === 'RECEIPT_REQUIRED_ABOVE' &&
      policy.thresholdMinor !== null &&
      expense.amountMinor > policy.thresholdMinor &&
      !expense.hasReceipt
    ) {
      violated = true;
      message = `Receipt attachment is required for expenses above ${formatMoney(policy.thresholdMinor, currency, locale)}.`;
    } else if (
      policy.ruleType === 'CATEGORY_LIMIT' &&
      policy.thresholdMinor !== null &&
      policy.targetCategory === expense.category &&
      expense.amountMinor > policy.thresholdMinor
    ) {
      violated = true;
      message = `${expense.category} expense (${formatMoney(expense.amountMinor, currency, locale)}) exceeds category threshold of ${formatMoney(policy.thresholdMinor, currency, locale)}.`;
    } else if (
      policy.ruleType === 'RESTRICTED_CATEGORY' &&
      policy.targetCategory === expense.category
    ) {
      violated = true;
      message = `Category "${expense.category}" is restricted by organization policy.`;
    } else if (
      policy.ruleType === 'DEPARTMENT_LIMIT' &&
      policy.thresholdMinor !== null &&
      policy.targetDepartmentId === expense.departmentId &&
      expense.amountMinor > policy.thresholdMinor
    ) {
      violated = true;
      message = `Expense exceeds single-item department limit of ${formatMoney(policy.thresholdMinor, currency, locale)}.`;
    }

    if (violated) {
      if (policy.enforcement === 'BLOCK') {
        blockingReasons.push(`${policy.name}: ${message}`);
      } else {
        warnings.push({ policyId: policy.id, policyName: policy.name, message });
      }
    }
  }

  return {
    blocked: blockingReasons.length > 0,
    blockingReasons,
    warnings,
  };
}

export function recordPolicyViolations(
  db: DatabaseState,
  organizationId: string,
  expense: Expense,
  warnings: Array<{ policyId: string; policyName: string; message: string }>
): void {
  for (const w of warnings) {
    const pv: PolicyViolation = {
      id: generateId(),
      organizationId,
      policyId: w.policyId,
      policyName: w.policyName,
      expenseId: expense.id,
      expenseRef: expense.referenceCode,
      userId: expense.submittedByUserId,
      severity: 'WARN',
      message: w.message,
      createdAt: new Date().toISOString(),
    };
    db.policyViolations.unshift(pv);
  }
}

export function computeBudgetMetrics(db: DatabaseState, organizationId: string, budget: Budget) {
  const validExpenseStatuses = new Set(['SUBMITTED', 'PENDING_APPROVAL', 'APPROVED', 'REIMBURSED', 'AMENDED']);
  const validBillStatuses = new Set(['APPROVED', 'SCHEDULED', 'PAID', 'OVERDUE', 'PENDING_APPROVAL']);

  const matchingExpenses = db.expenses.filter((e) => {
    if (e.organizationId !== organizationId) return false;
    if (!validExpenseStatuses.has(e.status)) return false;
    if (e.transactionDate < budget.startDate || e.transactionDate > budget.endDate) return false;
    if (budget.scopeType === 'DEPARTMENT') return e.departmentId === budget.scopeRefId;
    if (budget.scopeType === 'COST_CENTER') return e.costCenterId === budget.scopeRefId;
    if (budget.scopeType === 'CATEGORY') return e.category === budget.scopeLabel;
    return true;
  });

  const matchingBills = db.bills.filter((b) => {
    if (b.organizationId !== organizationId) return false;
    if (!validBillStatuses.has(b.status)) return false;
    if (b.billDate < budget.startDate || b.billDate > budget.endDate) return false;
    if (budget.scopeType === 'DEPARTMENT') return b.departmentId === budget.scopeRefId;
    return false;
  });

  const expenseMinor = matchingExpenses.reduce((acc, e) => acc + e.amountMinor, 0);
  const billMinor = matchingBills.reduce((acc, b) => acc + b.amountMinor, 0);
  const spentMinor = expenseMinor + billMinor;
  const remainingMinor = budget.allocatedMinor - spentMinor;
  const utilizationPct = calculateUtilizationPct(spentMinor, budget.allocatedMinor);

  return {
    spentMinor,
    remainingMinor,
    utilizationPct,
    expenseCount: matchingExpenses.length,
    billCount: matchingBills.length,
  };
}

export function checkBudgetAlerts(db: DatabaseState, organizationId: string): void {
  const orgBudgets = db.budgets.filter((b) => b.organizationId === organizationId && b.status === 'ACTIVE');
  for (const b of orgBudgets) {
    const metrics = computeBudgetMetrics(db, organizationId, b);
    const highestCrossed = [...b.alertThresholds]
      .sort((a, z) => z - a)
      .find((t) => metrics.utilizationPct >= t);

    if (highestCrossed !== undefined) {
      const markerTitle = `Budget Alert (${highestCrossed}%): ${b.name}`;
      const alreadySent = db.notifications.some(
        (n) => n.organizationId === organizationId && n.userId === b.ownerUserId && n.title === markerTitle
      );
      if (!alreadySent) {
        pushNotification(db, {
          organizationId,
          userId: b.ownerUserId,
          category: 'BUDGET',
          title: markerTitle,
          message: `${b.name} has reached ${metrics.utilizationPct}% utilization.`,
          targetRoute: 'budgets',
        });
      }
    }
  }
}

export function createApprovalRequestForTarget(
  db: DatabaseState,
  params: {
    organizationId: string;
    targetType: ApprovalRequest['targetType'];
    targetId: string;
    requesterUserId: string;
    title: string;
    amountMinor: number;
    currency: string;
  }
): ApprovalRequest {
  const existing = db.approvalRequests.find(
    (r) =>
      r.organizationId === params.organizationId &&
      r.targetType === params.targetType &&
      r.targetId === params.targetId &&
      r.status === 'PENDING'
  );
  if (existing) return existing;

  const wf = db.approvalWorkflows.find(
    (w) =>
      w.organizationId === params.organizationId &&
      w.active &&
      w.targetType === params.targetType &&
      params.amountMinor >= w.minAmountMinor
  );

  const activeSteps = wf
    ? wf.steps.filter((s) => params.amountMinor >= s.minAmountMinor).sort((a, b) => a.stepOrder - b.stepOrder)
    : [];

  const totalSteps = Math.max(1, activeSteps.length);
  const now = new Date().toISOString();

  const reqItem: ApprovalRequest = {
    id: generateId(),
    organizationId: params.organizationId,
    targetType: params.targetType,
    targetId: params.targetId,
    workflowId: wf?.id ?? null,
    requesterUserId: params.requesterUserId,
    currentStepOrder: 1,
    totalSteps,
    status: 'PENDING',
    title: params.title,
    amountMinor: params.amountMinor,
    currency: params.currency,
    createdAt: now,
    updatedAt: now,
  };
  db.approvalRequests.unshift(reqItem);

  // Notify eligible approvers in the same organization
  const approvers = db.organizationMembers.filter(
    (m) =>
      m.organizationId === params.organizationId &&
      m.status === 'ACTIVE' &&
      m.userId !== params.requesterUserId &&
      (m.role === 'OWNER' || m.role === 'FINANCE_ADMIN' || m.role === 'APPROVER')
  );
  for (const app of approvers) {
    pushNotification(db, {
      organizationId: params.organizationId,
      userId: app.userId,
      category: 'APPROVAL',
      title: `Approval Required: ${params.title}`,
      message: `A new ${params.targetType.toLowerCase().replace('_', ' ')} request awaits review.`,
      targetRoute: 'approvals',
    });
  }

  return reqItem;
}

export function processApprovalDecision(
  db: DatabaseState,
  params: {
    organizationId: string;
    approvalRequestId: string;
    actorUserId: string;
    actorName: string;
    actorRole: RoleCode;
    action: ApprovalDecisionAction;
    comments: string;
  }
): ApprovalRequest {
  if (!hasPermission(params.actorRole, 'approvals:decide')) {
    throw new Error('FORBIDDEN: Role is not authorized to make approval decisions.');
  }

  const reqItem = db.approvalRequests.find(
    (r) => r.id === params.approvalRequestId && r.organizationId === params.organizationId
  );
  if (!reqItem) {
    throw new Error('NOT_FOUND: Approval request not found in this organization.');
  }

  // Prevent duplicate or concurrent reprocessing of finalized requests
  if (reqItem.status !== 'PENDING' && reqItem.status !== 'INFO_REQUESTED') {
    throw new Error(`CONFLICT: Approval request has already been finalized (${reqItem.status}).`);
  }

  // Enforce self-approval guard unless explicitly permitted by organization settings
  const settings = db.organizationSettings.find((s) => s.organizationId === params.organizationId);
  if (reqItem.requesterUserId === params.actorUserId && !settings?.allowSelfApproval) {
    throw new Error('FORBIDDEN: Self-approval is prohibited by organization controls.');
  }

  if (params.action === 'REJECT' && params.comments.trim().length < 3) {
    throw new Error('VALIDATION: Rejection requires a clear comment explaining the reason.');
  }

  const previousStatus = reqItem.status;
  const now = new Date().toISOString();
  let newStatus: ApprovalRequest['status'] = reqItem.status;

  if (params.action === 'REJECT') {
    newStatus = 'REJECTED';
    reqItem.status = 'REJECTED';
  } else if (params.action === 'REQUEST_INFO') {
    newStatus = 'INFO_REQUESTED';
    reqItem.status = 'INFO_REQUESTED';
  } else {
    // APPROVE
    if (reqItem.currentStepOrder < reqItem.totalSteps) {
      reqItem.currentStepOrder += 1;
      reqItem.status = 'PENDING';
      newStatus = 'PENDING';
    } else {
      reqItem.status = 'APPROVED';
      newStatus = 'APPROVED';
    }
  }
  reqItem.updatedAt = now;

  db.approvalDecisions.unshift({
    id: generateId(),
    organizationId: params.organizationId,
    approvalRequestId: reqItem.id,
    stepOrder: reqItem.currentStepOrder,
    actorUserId: params.actorUserId,
    action: params.action,
    comments: params.comments,
    previousStatus,
    newStatus,
    createdAt: now,
  });

  // Synchronize target entity status on final decision
  if (reqItem.targetType === 'EXPENSE') {
    const exp = db.expenses.find((e) => e.id === reqItem.targetId && e.organizationId === params.organizationId);
    if (exp) {
      if (newStatus === 'APPROVED') exp.status = 'APPROVED';
      else if (newStatus === 'REJECTED') exp.status = 'REJECTED';
      exp.updatedAt = now;
    }
  } else if (reqItem.targetType === 'PURCHASE_REQUEST') {
    const pr = db.purchaseRequests.find((p) => p.id === reqItem.targetId && p.organizationId === params.organizationId);
    if (pr) {
      if (newStatus === 'APPROVED') pr.status = 'APPROVED';
      else if (newStatus === 'REJECTED') pr.status = 'REJECTED';
      pr.updatedAt = now;
    }
  } else if (reqItem.targetType === 'REIMBURSEMENT') {
    const reimb = db.reimbursements.find((r) => r.id === reqItem.targetId && r.organizationId === params.organizationId);
    if (reimb) {
      if (newStatus === 'APPROVED') reimb.status = 'APPROVED';
      else if (newStatus === 'REJECTED') reimb.status = 'CANCELLED';
      reimb.updatedAt = now;
    }
  } else if (reqItem.targetType === 'BILL') {
    const bill = db.bills.find((b) => b.id === reqItem.targetId && b.organizationId === params.organizationId);
    if (bill) {
      if (newStatus === 'APPROVED') bill.status = 'APPROVED';
      else if (newStatus === 'REJECTED') bill.status = 'CANCELLED';
      bill.updatedAt = now;
    }
  }

  pushNotification(db, {
    organizationId: params.organizationId,
    userId: reqItem.requesterUserId,
    category: 'APPROVAL',
    title: `Request ${params.action === 'APPROVE' ? (newStatus === 'APPROVED' ? 'Approved' : 'Advanced to Next Step') : params.action === 'REJECT' ? 'Rejected' : 'Needs Additional Info'}`,
    message: `${reqItem.title}${params.comments ? ` — "${params.comments}"` : ''}`,
    targetRoute:
      reqItem.targetType === 'EXPENSE'
        ? 'expenses'
        : reqItem.targetType === 'PURCHASE_REQUEST'
          ? 'procurement'
          : reqItem.targetType === 'BILL'
            ? 'bills'
            : 'reimbursements',
  });

  appendAuditLog(db, {
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorName: params.actorName,
    action: `APPROVAL_${params.action}`,
    resourceType: reqItem.targetType,
    resourceId: reqItem.targetId,
    metadata: {
      approvalRequestId: reqItem.id,
      previousStatus,
      newStatus,
      stepOrder: reqItem.currentStepOrder,
    },
  });

  checkBudgetAlerts(db, params.organizationId);
  return reqItem;
}

export function computeDashboardMetrics(
  db: DatabaseState,
  organizationId: string,
  period: '30d' | '90d' | 'ytd' | 'all' = '90d'
) {
  const now = new Date('2026-12-07T12:00:00Z');
  const cutoffDate = new Date(now);
  if (period === '30d') cutoffDate.setUTCDate(cutoffDate.getUTCDate() - 30);
  else if (period === '90d') cutoffDate.setUTCDate(cutoffDate.getUTCDate() - 90);
  else if (period === 'ytd') cutoffDate.setUTCMonth(0, 1);
  else cutoffDate.setUTCFullYear(2000);
  const cutoffIso = cutoffDate.toISOString().slice(0, 10);

  const orgExpenses = db.expenses.filter(
    (e) =>
      e.organizationId === organizationId &&
      e.status !== 'CANCELLED' &&
      e.status !== 'REJECTED' &&
      e.status !== 'DRAFT' &&
      e.transactionDate >= cutoffIso
  );

  const monthPrefix = '2026-12';
  const monthlySpendMinor = orgExpenses
    .filter((e) => e.transactionDate.startsWith(monthPrefix))
    .reduce((sum, e) => sum + e.amountMinor, 0);

  const totalSpendMinor = orgExpenses.reduce((sum, e) => sum + e.amountMinor, 0);

  const orgBudgets = db.budgets.filter((b) => b.organizationId === organizationId && b.status === 'ACTIVE');
  const budgetSummaries = orgBudgets.map((b) => {
    const m = computeBudgetMetrics(db, organizationId, b);
    return {
      id: b.id,
      name: b.name,
      scopeLabel: b.scopeLabel,
      allocatedMinor: b.allocatedMinor,
      spentMinor: m.spentMinor,
      remainingMinor: m.remainingMinor,
      utilizationPct: m.utilizationPct,
      currency: b.currency,
    };
  });

  const totalBudgetAllocatedMinor = budgetSummaries.reduce((s, b) => s + b.allocatedMinor, 0);
  const totalBudgetSpentMinor = budgetSummaries.reduce((s, b) => s + b.spentMinor, 0);
  const totalBudgetRemainingMinor = totalBudgetAllocatedMinor - totalBudgetSpentMinor;

  const pendingApprovals = db.approvalRequests.filter(
    (a) => a.organizationId === organizationId && (a.status === 'PENDING' || a.status === 'INFO_REQUESTED')
  );
  const pendingApprovalsMinor = pendingApprovals.reduce((s, a) => s + a.amountMinor, 0);

  const pendingReimbursements = db.reimbursements.filter(
    (r) =>
      r.organizationId === organizationId &&
      ['SUBMITTED', 'PENDING_APPROVAL', 'APPROVED', 'PROCESSING'].includes(r.status)
  );
  const pendingReimbursementsMinor = pendingReimbursements.reduce((s, r) => s + r.amountMinor, 0);

  const outstandingBills = db.bills.filter(
    (b) => b.organizationId === organizationId && ['PENDING_APPROVAL', 'APPROVED', 'SCHEDULED', 'OVERDUE'].includes(b.status)
  );
  const outstandingBillsMinor = outstandingBills.reduce((s, b) => s + b.amountMinor, 0);

  const activeCards = db.corporateCards.filter(
    (c) => c.organizationId === organizationId && c.status === 'ACTIVE'
  );

  // Spend over time (monthly)
  const monthlyMap = new Map<string, number>();
  for (const e of orgExpenses) {
    const ym = e.transactionDate.slice(0, 7);
    monthlyMap.set(ym, (monthlyMap.get(ym) ?? 0) + e.amountMinor);
  }
  const spendOverTime = [...monthlyMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, amountMinor]) => ({ month, amountMinor, amountMajor: amountMinor / 100 }));

  // Spend by department
  const deptMap = new Map<string, number>();
  for (const e of orgExpenses) {
    const dept = db.departments.find((d) => d.id === e.departmentId)?.name ?? 'Unassigned';
    deptMap.set(dept, (deptMap.get(dept) ?? 0) + e.amountMinor);
  }
  const spendByDepartment = [...deptMap.entries()]
    .map(([name, amountMinor]) => ({ name, amountMinor, amountMajor: amountMinor / 100 }))
    .sort((a, b) => b.amountMinor - a.amountMinor);

  // Spend by category
  const catMap = new Map<string, number>();
  for (const e of orgExpenses) {
    catMap.set(e.category, (catMap.get(e.category) ?? 0) + e.amountMinor);
  }
  const spendByCategory = [...catMap.entries()]
    .map(([name, amountMinor]) => ({ name, amountMinor, amountMajor: amountMinor / 100 }))
    .sort((a, b) => b.amountMinor - a.amountMinor);

  // Spend by vendor
  const vendorMap = new Map<string, number>();
  for (const e of orgExpenses) {
    vendorMap.set(e.vendorName, (vendorMap.get(e.vendorName) ?? 0) + e.amountMinor);
  }
  const spendByVendor = [...vendorMap.entries()]
    .map(([name, amountMinor]) => ({ name, amountMinor, amountMajor: amountMinor / 100 }))
    .sort((a, b) => b.amountMinor - a.amountMinor)
    .slice(0, 6);

  // Real data-driven alerts
  const alerts: Array<{ id: string; severity: 'HIGH' | 'MEDIUM' | 'INFO'; title: string; detail: string; route: string }> = [];

  for (const b of outstandingBills.filter((bill) => bill.status === 'OVERDUE')) {
    alerts.push({
      id: `alert-bill-${b.id}`,
      severity: 'HIGH',
      title: `Overdue Bill ${b.referenceCode}`,
      detail: `${b.vendorName} invoice due ${b.dueDate}.`,
      route: 'bills',
    });
  }
  for (const bs of budgetSummaries) {
    if (bs.utilizationPct >= 75) {
      alerts.push({
        id: `alert-budget-${bs.id}`,
        severity: bs.utilizationPct >= 90 ? 'HIGH' : 'MEDIUM',
        title: `${bs.name} at ${bs.utilizationPct}%`,
        detail: `${bs.scopeLabel} budget utilization approaching allocation cap.`,
        route: 'budgets',
      });
    }
  }
  if (pendingApprovals.length > 0) {
    alerts.push({
      id: 'alert-approvals',
      severity: 'MEDIUM',
      title: `${pendingApprovals.length} Pending Approval${pendingApprovals.length > 1 ? 's' : ''}`,
      detail: 'Items awaiting manager or finance sign-off.',
      route: 'approvals',
    });
  }
  for (const card of activeCards) {
    const pct = calculateUtilizationPct(card.monthlySpentMinor, card.controls.monthlyLimitMinor);
    if (pct >= 75) {
      alerts.push({
        id: `alert-card-${card.id}`,
        severity: pct >= 90 ? 'HIGH' : 'MEDIUM',
        title: `Card •••• ${card.fictitiousLast4} at ${pct}% limit`,
        detail: `${card.nickname} monthly allowance nearing configured cap.`,
        route: 'cards',
      });
    }
  }

  return {
    kpis: {
      totalSpendMinor,
      monthlySpendMinor,
      totalBudgetAllocatedMinor,
      totalBudgetRemainingMinor,
      pendingApprovalsCount: pendingApprovals.length,
      pendingApprovalsMinor,
      pendingReimbursementsCount: pendingReimbursements.length,
      pendingReimbursementsMinor,
      outstandingBillsCount: outstandingBills.length,
      outstandingBillsMinor,
      activeCardsCount: activeCards.length,
    },
    spendOverTime,
    spendByDepartment,
    spendByCategory,
    spendByVendor,
    budgetSummaries,
    alerts,
    recentExpenses: db.expenses
      .filter((e) => e.organizationId === organizationId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 6),
    recentTransactions: db.transactions
      .filter((t) => t.organizationId === organizationId)
      .sort((a, b) => b.transactionDate.localeCompare(a.transactionDate))
      .slice(0, 6),
  };
}

export function computeSpendingInsights(db: DatabaseState, organizationId: string) {
  const insights: Array<{
    id: string;
    type: string;
    severity: 'HIGH' | 'MEDIUM' | 'LOW';
    title: string;
    metric: string;
    explanation: string;
    route: string;
  }> = [];

  const org = db.organizations.find((o) => o.id === organizationId);
  const currency = org?.currency ?? 'USD';
  const locale = org?.locale ?? 'en-US';

  // 1. Unmatched card transactions
  const unmatchedTxns = db.transactions.filter(
    (t) => t.organizationId === organizationId && !t.linkedExpenseId && t.status === 'SETTLED'
  );
  if (unmatchedTxns.length > 0) {
    const sum = unmatchedTxns.reduce((s, t) => s + t.amountMinor, 0);
    insights.push({
      id: 'ins-unmatched-txns',
      type: 'Reconciliation',
      severity: 'MEDIUM',
      title: `${unmatchedTxns.length} Unmatched Card Transaction${unmatchedTxns.length > 1 ? 's' : ''}`,
      metric: formatMoney(sum, currency, locale),
      explanation: 'Settled card charges have not yet been matched to an expense record with coding & receipt.',
      route: 'transactions',
    });
  }

  // 2. Policy violation concentration
  const violations = db.policyViolations.filter((v) => v.organizationId === organizationId);
  if (violations.length > 0) {
    insights.push({
      id: 'ins-policy-violations',
      type: 'Compliance',
      severity: 'MEDIUM',
      title: `${violations.length} Recorded Policy Warning${violations.length > 1 ? 's' : ''}`,
      metric: `${violations.length} events`,
      explanation: 'Submissions triggered missing-receipt or soft category limit checks.',
      route: 'policies',
    });
  }

  // 3. Top vendor concentration
  const orgExpenses = db.expenses.filter(
    (e) => e.organizationId === organizationId && !['CANCELLED', 'REJECTED', 'DRAFT'].includes(e.status)
  );
  const totalMinor = orgExpenses.reduce((s, e) => s + e.amountMinor, 0);
  const vendorTotals = new Map<string, number>();
  for (const e of orgExpenses) {
    vendorTotals.set(e.vendorName, (vendorTotals.get(e.vendorName) ?? 0) + e.amountMinor);
  }
  const topVendor = [...vendorTotals.entries()].sort((a, b) => b[1] - a[1])[0];
  if (topVendor && totalMinor > 0) {
    const sharePct = Math.round((topVendor[1] * 1000) / totalMinor) / 10;
    insights.push({
      id: 'ins-vendor-conc',
      type: 'Vendor Concentration',
      severity: sharePct > 40 ? 'HIGH' : 'LOW',
      title: `Top Vendor: ${topVendor[0]}`,
      metric: `${sharePct}% of spend`,
      explanation: `${formatMoney(topVendor[1], currency, locale)} out of ${formatMoney(totalMinor, currency, locale)} total recorded spend.`,
      route: 'vendors',
    });
  }

  // 4. Overdue AP bills
  const overdueBills = db.bills.filter((b) => b.organizationId === organizationId && b.status === 'OVERDUE');
  if (overdueBills.length > 0) {
    const overdueSum = overdueBills.reduce((s, b) => s + b.amountMinor, 0);
    insights.push({
      id: 'ins-overdue-bills',
      type: 'Accounts Payable',
      severity: 'HIGH',
      title: `${overdueBills.length} Overdue Vendor Invoice${overdueBills.length > 1 ? 's' : ''}`,
      metric: formatMoney(overdueSum, currency, locale),
      explanation: 'Past-due vendor invoices require immediate review and payment scheduling.',
      route: 'bills',
    });
  }

  return insights;
}

export type ReportType =
  | 'company_spend'
  | 'employee_expense'
  | 'department_spend'
  | 'vendor_spend'
  | 'category_spend'
  | 'budget_utilization'
  | 'reimbursements'
  | 'card_spend'
  | 'approval_performance'
  | 'outstanding_bills';

export function generateReport(
  db: DatabaseState,
  organizationId: string,
  reportType: ReportType,
  filters: { startDate?: string; endDate?: string; departmentId?: string; category?: string }
) {
  const org = db.organizations.find((o) => o.id === organizationId);
  const currency = org?.currency ?? 'USD';
  const locale = org?.locale ?? 'en-US';

  const filterExpense = (e: Expense) => {
    if (e.organizationId !== organizationId) return false;
    if (['DRAFT', 'CANCELLED', 'REJECTED'].includes(e.status)) return false;
    if (filters.startDate && e.transactionDate < filters.startDate) return false;
    if (filters.endDate && e.transactionDate > filters.endDate) return false;
    if (filters.departmentId && e.departmentId !== filters.departmentId) return false;
    if (filters.category && e.category !== filters.category) return false;
    return true;
  };

  const expenses = db.expenses.filter(filterExpense);

  switch (reportType) {
    case 'company_spend':
      return {
        title: 'Company Spending Ledger Report',
        methodology: 'Includes all submitted, pending, approved, amended, and reimbursed expenses within the selected filter window.',
        columns: ['Reference', 'Date', 'Vendor', 'Category', 'Status', 'Amount'],
        rows: expenses.map((e) => [
          e.referenceCode,
          e.transactionDate,
          e.vendorName,
          e.category,
          e.status,
          formatMoney(e.amountMinor, currency, locale),
        ]),
        totalMinor: expenses.reduce((s, e) => s + e.amountMinor, 0),
        currency,
        locale,
      };
    case 'employee_expense': {
      const byUser = new Map<string, { count: number; totalMinor: number }>();
      for (const e of expenses) {
        const cur = byUser.get(e.submittedByUserId) ?? { count: 0, totalMinor: 0 };
        cur.count += 1;
        cur.totalMinor += e.amountMinor;
        byUser.set(e.submittedByUserId, cur);
      }
      const rows = [...byUser.entries()].map(([uid, val]) => {
        const user = db.profiles.find((p) => p.id === uid);
        return [
          user?.fullName ?? uid,
          user?.email ?? '',
          String(val.count),
          formatMoney(val.totalMinor, currency, locale),
        ];
      });
      return {
        title: 'Employee Expense Summary',
        methodology: 'Aggregates non-cancelled, non-rejected expenses grouped by submitting employee.',
        columns: ['Employee', 'Email', 'Expense Count', 'Total Spend'],
        rows,
        totalMinor: expenses.reduce((s, e) => s + e.amountMinor, 0),
        currency,
        locale,
      };
    }
    case 'department_spend': {
      const byDept = new Map<string, { count: number; totalMinor: number }>();
      for (const e of expenses) {
        const deptName = db.departments.find((d) => d.id === e.departmentId)?.name ?? 'Unassigned';
        const cur = byDept.get(deptName) ?? { count: 0, totalMinor: 0 };
        cur.count += 1;
        cur.totalMinor += e.amountMinor;
        byDept.set(deptName, cur);
      }
      return {
        title: 'Department Spending Breakdown',
        methodology: 'Aggregates authorized expenses by assigned department.',
        columns: ['Department', 'Expense Count', 'Total Spend'],
        rows: [...byDept.entries()].map(([name, val]) => [
          name,
          String(val.count),
          formatMoney(val.totalMinor, currency, locale),
        ]),
        totalMinor: expenses.reduce((s, e) => s + e.amountMinor, 0),
        currency,
        locale,
      };
    }
    case 'vendor_spend': {
      const byVendor = new Map<string, { count: number; totalMinor: number }>();
      for (const e of expenses) {
        const cur = byVendor.get(e.vendorName) ?? { count: 0, totalMinor: 0 };
        cur.count += 1;
        cur.totalMinor += e.amountMinor;
        byVendor.set(e.vendorName, cur);
      }
      return {
        title: 'Vendor Spend Concentration',
        methodology: 'Total expense volume grouped by merchant/vendor name.',
        columns: ['Vendor', 'Transactions', 'Total Spend'],
        rows: [...byVendor.entries()]
          .sort((a, b) => b[1].totalMinor - a[1].totalMinor)
          .map(([name, val]) => [name, String(val.count), formatMoney(val.totalMinor, currency, locale)]),
        totalMinor: expenses.reduce((s, e) => s + e.amountMinor, 0),
        currency,
        locale,
      };
    }
    case 'category_spend': {
      const byCat = new Map<string, { count: number; totalMinor: number }>();
      for (const e of expenses) {
        const cur = byCat.get(e.category) ?? { count: 0, totalMinor: 0 };
        cur.count += 1;
        cur.totalMinor += e.amountMinor;
        byCat.set(e.category, cur);
      }
      return {
        title: 'Category & GL Spending Report',
        methodology: 'Expense distribution across organization expense categories.',
        columns: ['Category', 'Count', 'Total Spend'],
        rows: [...byCat.entries()]
          .sort((a, b) => b[1].totalMinor - a[1].totalMinor)
          .map(([name, val]) => [name, String(val.count), formatMoney(val.totalMinor, currency, locale)]),
        totalMinor: expenses.reduce((s, e) => s + e.amountMinor, 0),
        currency,
        locale,
      };
    }
    case 'budget_utilization': {
      const budgets = db.budgets.filter((b) => b.organizationId === organizationId);
      const rows = budgets.map((b) => {
        const m = computeBudgetMetrics(db, organizationId, b);
        return [
          b.name,
          b.scopeLabel,
          formatMoney(b.allocatedMinor, currency, locale),
          formatMoney(m.spentMinor, currency, locale),
          formatMoney(m.remainingMinor, currency, locale),
          `${m.utilizationPct}%`,
        ];
      });
      return {
        title: 'Budget Utilization Report',
        methodology: 'Compares allocated budget caps against actual matching expenses and AP bills in the budget window.',
        columns: ['Budget Name', 'Scope', 'Allocated', 'Spent', 'Remaining', 'Utilization'],
        rows,
        totalMinor: budgets.reduce((s, b) => s + b.allocatedMinor, 0),
        currency,
        locale,
      };
    }
    case 'reimbursements': {
      const reimbs = db.reimbursements.filter((r) => r.organizationId === organizationId);
      return {
        title: 'Employee Reimbursement Ledger',
        methodology: 'All employee out-of-pocket reimbursement requests and payout references.',
        columns: ['Reference', 'Employee', 'Status', 'Payment Ref', 'Amount'],
        rows: reimbs.map((r) => [
          r.referenceCode,
          db.profiles.find((p) => p.id === r.employeeUserId)?.fullName ?? r.employeeUserId,
          r.status,
          r.paymentReference ?? 'Pending',
          formatMoney(r.amountMinor, currency, locale),
        ]),
        totalMinor: reimbs.reduce((s, r) => s + r.amountMinor, 0),
        currency,
        locale,
      };
    }
    case 'card_spend': {
      const cards = db.corporateCards.filter((c) => c.organizationId === organizationId);
      return {
        title: 'Corporate Card Allowance & Spend Report',
        methodology: 'Monthly spend vs configured monthly card controls (clearly labeled simulated card records).',
        columns: ['Card Nickname', 'Last 4', 'Cardholder', 'Status', 'Monthly Spend', 'Monthly Limit'],
        rows: cards.map((c) => [
          c.nickname,
          `•••• ${c.fictitiousLast4}`,
          db.profiles.find((p) => p.id === c.cardholderUserId)?.fullName ?? c.cardholderUserId,
          c.status,
          formatMoney(c.monthlySpentMinor, currency, locale),
          formatMoney(c.controls.monthlyLimitMinor, currency, locale),
        ]),
        totalMinor: cards.reduce((s, c) => s + c.monthlySpentMinor, 0),
        currency,
        locale,
      };
    }
    case 'approval_performance': {
      const reqs = db.approvalRequests.filter((a) => a.organizationId === organizationId);
      return {
        title: 'Approval Workflow Queue & Decisions Report',
        methodology: 'Tracks approval requests, workflow progress, and current review status.',
        columns: ['Type', 'Title', 'Step', 'Status', 'Amount'],
        rows: reqs.map((a) => [
          a.targetType,
          a.title,
          `${a.currentStepOrder} / ${a.totalSteps}`,
          a.status,
          formatMoney(a.amountMinor, currency, locale),
        ]),
        totalMinor: reqs.reduce((s, a) => s + a.amountMinor, 0),
        currency,
        locale,
      };
    }
    case 'outstanding_bills': {
      const bills = db.bills.filter(
        (b) => b.organizationId === organizationId && b.status !== 'PAID' && b.status !== 'CANCELLED'
      );
      return {
        title: 'Outstanding Accounts Payable Report',
        methodology: 'Unpaid vendor invoices awaiting approval, scheduling, or settlement.',
        columns: ['Invoice Ref', 'Vendor', 'Bill Date', 'Due Date', 'Status', 'Amount'],
        rows: bills.map((b) => [
          b.referenceCode,
          b.vendorName,
          b.billDate,
          b.dueDate,
          b.status,
          formatMoney(b.amountMinor, currency, locale),
        ]),
        totalMinor: bills.reduce((s, b) => s + b.amountMinor, 0),
        currency,
        locale,
      };
    }
  }
}

export function reportToCsv(report: ReturnType<typeof generateReport>): string {
  const header = report.columns.map(escapeCsvCell).join(',');
  const body = report.rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');
  return `${header}\n${body}`;
}
