import { z } from 'zod';

export const RoleCodeSchema = z.enum([
  'OWNER',
  'FINANCE_ADMIN',
  'APPROVER',
  'EMPLOYEE',
  'AUDITOR',
]);

export const PaymentMethodSchema = z.enum([
  'CORPORATE_CARD',
  'OUT_OF_POCKET',
  'BANK_TRANSFER',
  'INVOICE',
]);

export const LoginSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(6).max(128),
});

export const RegisterSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(160),
  password: z.string().min(8).max(128),
  organizationName: z.string().trim().min(2).max(120),
  countryCode: z.string().trim().length(2).toUpperCase().default('US'),
  currency: z.string().trim().length(3).toUpperCase().default('USD'),
});

export const CreateOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(120),
  legalName: z.string().trim().min(2).max(160),
  countryCode: z.string().trim().length(2).toUpperCase(),
  currency: z.string().trim().length(3).toUpperCase(),
  locale: z.string().trim().min(2).max(16).default('en-US'),
  timezone: z.string().trim().min(2).max(64).default('America/New_York'),
});

export const CreateExpenseSchema = z.object({
  description: z.string().trim().min(3).max(240),
  notes: z.string().trim().max(1000).optional().default(''),
  category: z.string().trim().min(2).max(80),
  amountMinor: z.number().int().positive().max(10_000_000_00),
  transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  vendorId: z.string().nullable().optional(),
  vendorName: z.string().trim().min(1).max(120),
  paymentMethod: PaymentMethodSchema,
  departmentId: z.string().nullable().optional(),
  costCenterId: z.string().nullable().optional(),
  cardId: z.string().nullable().optional(),
  purchaseRequestId: z.string().nullable().optional(),
  submitImmediately: z.boolean().optional().default(true),
});

export const AmendExpenseSchema = z.object({
  reason: z.string().trim().min(5).max(500),
  newAmountMinor: z.number().int().positive().max(10_000_000_00),
  newCategory: z.string().trim().min(2).max(80),
});

export const ApprovalDecisionSchema = z.object({
  action: z.enum(['APPROVE', 'REJECT', 'REQUEST_INFO']),
  comments: z.string().trim().max(500).default(''),
});

export const IssueCardSchema = z.object({
  cardholderUserId: z.string().min(1),
  nickname: z.string().trim().min(2).max(80),
  cardType: z.enum(['VIRTUAL', 'PHYSICAL']),
  dailyLimitMinor: z.number().int().nonnegative().max(10_000_000_00),
  monthlyLimitMinor: z.number().int().positive().max(10_000_000_00),
  allowedCategories: z.array(z.string()).default([]),
});

export const UpdateCardControlsSchema = z.object({
  dailyLimitMinor: z.number().int().nonnegative().max(10_000_000_00),
  monthlyLimitMinor: z.number().int().positive().max(10_000_000_00),
  allowedCategories: z.array(z.string()).default([]),
  blockedMerchants: z.array(z.string()).default([]),
});

export const CreateReimbursementSchema = z.object({
  description: z.string().trim().min(3).max(240),
  amountMinor: z.number().int().positive().max(10_000_000_00),
  expenseId: z.string().nullable().optional(),
});

export const CreateBudgetSchema = z.object({
  name: z.string().trim().min(2).max(120),
  scopeType: z.enum(['DEPARTMENT', 'TEAM', 'COST_CENTER', 'CATEGORY', 'PROJECT']),
  scopeRefId: z.string().nullable().optional(),
  scopeLabel: z.string().trim().min(1).max(120),
  allocatedMinor: z.number().int().positive().max(100_000_000_00),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  alertThresholds: z.array(z.number().int().min(1).max(200)).min(1).default([75, 90, 100]),
});

export const CreatePurchaseRequestSchema = z.object({
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().min(3).max(500),
  businessJustification: z.string().trim().min(5).max(800),
  vendorId: z.string().nullable().optional(),
  vendorName: z.string().trim().min(1).max(120),
  category: z.string().trim().min(2).max(80),
  departmentId: z.string().nullable().optional(),
  estimatedMinor: z.number().int().positive().max(10_000_000_00),
  requiredDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const CreateVendorSchema = z.object({
  name: z.string().trim().min(2).max(120),
  category: z.string().trim().min(2).max(80),
  contactName: z.string().trim().max(120).default(''),
  contactEmail: z.string().trim().email().or(z.literal('')).default(''),
  website: z.string().trim().max(200).default(''),
  address: z.string().trim().max(240).default(''),
  taxIdMasked: z.string().trim().max(40).default(''),
  paymentTermsDays: z.number().int().min(0).max(180).default(30),
});

export const CreateBillSchema = z.object({
  vendorId: z.string().min(1),
  departmentId: z.string().nullable().optional(),
  description: z.string().trim().min(3).max(240),
  amountMinor: z.number().int().positive().max(10_000_000_00),
  billDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const CreatePolicySchema = z.object({
  name: z.string().trim().min(3).max(120),
  description: z.string().trim().min(3).max(300),
  ruleType: z.enum([
    'MAX_EXPENSE_AMOUNT',
    'RECEIPT_REQUIRED_ABOVE',
    'CATEGORY_LIMIT',
    'RESTRICTED_CATEGORY',
    'DEPARTMENT_LIMIT',
  ]),
  thresholdMinor: z.number().int().nonnegative().nullable().optional(),
  targetCategory: z.string().nullable().optional(),
  targetDepartmentId: z.string().nullable().optional(),
  enforcement: z.enum(['WARN', 'BLOCK']),
});

export const CreateWorkflowSchema = z.object({
  name: z.string().trim().min(3).max(120),
  targetType: z.enum(['EXPENSE', 'PURCHASE_REQUEST', 'REIMBURSEMENT', 'BILL']),
  departmentId: z.string().nullable().optional(),
  minAmountMinor: z.number().int().nonnegative().default(0),
  steps: z
    .array(
      z.object({
        stepOrder: z.number().int().positive(),
        approverRole: z.enum(['OWNER', 'FINANCE_ADMIN', 'APPROVER']),
        minAmountMinor: z.number().int().nonnegative().default(0),
        requiresReceipt: z.boolean().default(false),
        label: z.string().trim().min(2).max(80),
      })
    )
    .min(1)
    .max(5),
});

export const InviteMemberSchema = z.object({
  email: z.string().trim().email().max(160),
  role: RoleCodeSchema,
  departmentId: z.string().nullable().optional(),
});

export const UpdateOrgSettingsSchema = z.object({
  name: z.string().trim().min(2).max(120),
  legalName: z.string().trim().min(2).max(160),
  countryCode: z.string().trim().length(2).toUpperCase(),
  currency: z.string().trim().length(3).toUpperCase(),
  locale: z.string().trim().min(2).max(16),
  timezone: z.string().trim().min(2).max(64),
  fiscalYearStartMonth: z.number().int().min(1).max(12),
  allowSelfApproval: z.boolean(),
  requireReceiptAboveMinor: z.number().int().nonnegative(),
  defaultPaymentTermsDays: z.number().int().min(0).max(365),
  taxRegionCode: z.string().trim().min(2).max(32),
});
