import type { RoleCode } from '../config/rbac.ts';
import type { SubscriptionTier } from '../config/plans.ts';

export type RuntimeMode = 'demo' | 'connected_dev' | 'production';

export type ExpenseStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'REIMBURSED'
  | 'CANCELLED'
  | 'AMENDED';

export type PaymentMethod =
  | 'CORPORATE_CARD'
  | 'OUT_OF_POCKET'
  | 'BANK_TRANSFER'
  | 'INVOICE';

export type ApprovalTargetType = 'EXPENSE' | 'PURCHASE_REQUEST' | 'REIMBURSEMENT' | 'BILL';
export type ApprovalDecisionAction = 'APPROVE' | 'REJECT' | 'REQUEST_INFO';

export type CardStatus = 'ACTIVE' | 'SUSPENDED' | 'TERMINATED' | 'PENDING_ISSUANCE';
export type CardType = 'VIRTUAL' | 'PHYSICAL';

export type ReimbursementStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'PROCESSING'
  | 'PAID'
  | 'FAILED'
  | 'CANCELLED';

export type PurchaseRequestStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'CONVERTED';

export type BillStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'SCHEDULED'
  | 'PAID'
  | 'OVERDUE'
  | 'CANCELLED';

export type IntegrationStatus =
  | 'NOT_CONFIGURED'
  | 'SIMULATED_DEV'
  | 'CONNECTED'
  | 'CONNECTION_ERROR'
  | 'DISABLED'
  | 'PENDING_AUTHORIZATION';

export interface Profile {
  id: string;
  email: string;
  fullName: string;
  title: string;
  emailVerified: boolean;
  mfaEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  legalName: string;
  countryCode: string;
  currency: string;
  locale: string;
  timezone: string;
  fiscalYearStartMonth: number;
  subscriptionTier: SubscriptionTier;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationSettings {
  organizationId: string;
  allowSelfApproval: boolean;
  requireReceiptAboveMinor: number;
  defaultPaymentTermsDays: number;
  taxRegionCode: string;
  updatedAt: string;
}

export interface OrganizationMember {
  id: string;
  organizationId: string;
  userId: string;
  role: RoleCode;
  departmentId: string | null;
  teamId: string | null;
  costCenterId: string | null;
  status: 'ACTIVE' | 'SUSPENDED';
  joinedAt: string;
}

export interface MemberWithProfile extends OrganizationMember {
  email: string;
  fullName: string;
  title: string;
}

export interface Invitation {
  id: string;
  organizationId: string;
  email: string;
  role: RoleCode;
  departmentId: string | null;
  invitedByUserId: string;
  token: string;
  status: 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';
  expiresAt: string;
  createdAt: string;
}

export interface Department {
  id: string;
  organizationId: string;
  name: string;
  code: string;
  headUserId: string | null;
  createdAt: string;
}

export interface Team {
  id: string;
  organizationId: string;
  departmentId: string;
  name: string;
  leadUserId: string | null;
  createdAt: string;
}

export interface CostCenter {
  id: string;
  organizationId: string;
  code: string;
  name: string;
  description: string;
  createdAt: string;
}

export interface ExpenseCategory {
  id: string;
  organizationId: string;
  name: string;
  glCode: string;
  isRestricted: boolean;
  active: boolean;
}

export interface ExpenseAttachment {
  id: string;
  organizationId: string;
  expenseId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  uploadedByUserId: string;
  createdAt: string;
}

export interface ExpenseAmendment {
  id: string;
  organizationId: string;
  expenseId: string;
  reason: string;
  previousAmountMinor: number;
  newAmountMinor: number;
  previousCategory: string;
  newCategory: string;
  amendedByUserId: string;
  createdAt: string;
}

export interface Expense {
  id: string;
  organizationId: string;
  referenceCode: string;
  submittedByUserId: string;
  departmentId: string | null;
  costCenterId: string | null;
  vendorId: string | null;
  vendorName: string;
  category: string;
  description: string;
  notes: string;
  amountMinor: number;
  currency: string;
  transactionDate: string;
  paymentMethod: PaymentMethod;
  cardId: string | null;
  purchaseRequestId: string | null;
  status: ExpenseStatus;
  policyWarningCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ApprovalStep {
  stepOrder: number;
  approverRole: RoleCode;
  minAmountMinor: number;
  requiresReceipt: boolean;
  label: string;
}

export interface ApprovalWorkflow {
  id: string;
  organizationId: string;
  name: string;
  targetType: ApprovalTargetType;
  departmentId: string | null;
  minAmountMinor: number;
  active: boolean;
  steps: ApprovalStep[];
  createdAt: string;
}

export interface ApprovalRequest {
  id: string;
  organizationId: string;
  targetType: ApprovalTargetType;
  targetId: string;
  workflowId: string | null;
  requesterUserId: string;
  currentStepOrder: number;
  totalSteps: number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'INFO_REQUESTED' | 'CANCELLED';
  title: string;
  amountMinor: number;
  currency: string;
  createdAt: string;
  updatedAt: string;
}

export interface ApprovalDecision {
  id: string;
  organizationId: string;
  approvalRequestId: string;
  stepOrder: number;
  actorUserId: string;
  action: ApprovalDecisionAction;
  comments: string;
  previousStatus: string;
  newStatus: string;
  createdAt: string;
}

export interface CardControl {
  dailyLimitMinor: number;
  monthlyLimitMinor: number;
  allowedCategories: string[];
  blockedMerchants: string[];
  enforcedByProvider: boolean;
}

export interface CorporateCard {
  id: string;
  organizationId: string;
  cardholderUserId: string;
  departmentId: string | null;
  nickname: string;
  fictitiousLast4: string;
  cardType: CardType;
  status: CardStatus;
  currency: string;
  monthlySpentMinor: number;
  isSimulated: boolean;
  issuingProvider: string;
  controls: CardControl;
  createdAt: string;
  updatedAt: string;
}

export interface Transaction {
  id: string;
  organizationId: string;
  referenceCode: string;
  merchant: string;
  amountMinor: number;
  currency: string;
  transactionDate: string;
  cardholderUserId: string | null;
  cardId: string | null;
  category: string;
  status: 'SETTLED' | 'PENDING' | 'DECLINED' | 'REVERSED';
  linkedExpenseId: string | null;
  isSimulated: boolean;
  createdAt: string;
}

export interface Reimbursement {
  id: string;
  organizationId: string;
  referenceCode: string;
  employeeUserId: string;
  expenseId: string | null;
  amountMinor: number;
  currency: string;
  description: string;
  status: ReimbursementStatus;
  paymentReference: string | null;
  isSimulatedPayout: boolean;
  submittedAt: string;
  paidAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Budget {
  id: string;
  organizationId: string;
  name: string;
  scopeType: 'DEPARTMENT' | 'TEAM' | 'COST_CENTER' | 'CATEGORY' | 'PROJECT';
  scopeRefId: string | null;
  scopeLabel: string;
  allocatedMinor: number;
  currency: string;
  startDate: string;
  endDate: string;
  ownerUserId: string;
  alertThresholds: number[];
  status: 'ACTIVE' | 'ARCHIVED';
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseRequest {
  id: string;
  organizationId: string;
  referenceCode: string;
  requesterUserId: string;
  departmentId: string | null;
  vendorId: string | null;
  vendorName: string;
  title: string;
  description: string;
  businessJustification: string;
  category: string;
  estimatedMinor: number;
  currency: string;
  requiredDate: string;
  status: PurchaseRequestStatus;
  linkedExpenseId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Vendor {
  id: string;
  organizationId: string;
  name: string;
  category: string;
  contactEmail: string;
  contactName: string;
  website: string;
  address: string;
  taxIdMasked: string;
  paymentTermsDays: number;
  status: 'ACTIVE' | 'ARCHIVED';
  createdAt: string;
  updatedAt: string;
}

export interface Bill {
  id: string;
  organizationId: string;
  referenceCode: string;
  vendorId: string;
  vendorName: string;
  departmentId: string | null;
  description: string;
  amountMinor: number;
  currency: string;
  billDate: string;
  dueDate: string;
  status: BillStatus;
  paymentReference: string | null;
  isSimulatedPayment: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Policy {
  id: string;
  organizationId: string;
  name: string;
  description: string;
  ruleType:
    | 'MAX_EXPENSE_AMOUNT'
    | 'RECEIPT_REQUIRED_ABOVE'
    | 'CATEGORY_LIMIT'
    | 'RESTRICTED_CATEGORY'
    | 'DEPARTMENT_LIMIT';
  thresholdMinor: number | null;
  targetCategory: string | null;
  targetDepartmentId: string | null;
  enforcement: 'WARN' | 'BLOCK';
  active: boolean;
  createdAt: string;
}

export interface PolicyViolation {
  id: string;
  organizationId: string;
  policyId: string;
  policyName: string;
  expenseId: string;
  expenseRef: string;
  userId: string;
  severity: 'WARN' | 'BLOCK';
  message: string;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  organizationId: string;
  userId: string;
  category: 'EXPENSE' | 'APPROVAL' | 'REIMBURSEMENT' | 'BUDGET' | 'BILL' | 'SECURITY' | 'INVITATION';
  title: string;
  message: string;
  targetRoute: string;
  read: boolean;
  createdAt: string;
}

export interface NotificationPreference {
  userId: string;
  organizationId: string;
  inAppApprovals: boolean;
  inAppBudgets: boolean;
  inAppBills: boolean;
  inAppSecurity: boolean;
  emailDigestEnabled: boolean;
}

export interface AuditLog {
  id: string;
  organizationId: string;
  actorUserId: string;
  actorName: string;
  action: string;
  resourceType: string;
  resourceId: string;
  isSimulated: boolean;
  metadata: Record<string, string | number | boolean | null>;
  createdAt: string;
}

export interface IntegrationConnection {
  id: string;
  organizationId: string;
  providerKey:
    | 'supabase'
    | 'stripe_issuing'
    | 'payment_rail'
    | 'resend_email'
    | 'receipt_ocr'
    | 'accounting_sync'
    | 'fx_rates';
  displayName: string;
  category: string;
  status: IntegrationStatus;
  description: string;
  requiredEnvVars: string[];
  lastCheckedAt: string;
}
