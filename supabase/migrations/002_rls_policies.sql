-- Moneta Corporate Spend & Financial Operations Platform
-- Migration 002: Multi-Tenant Row Level Security (RLS) & Private Storage Policies

-- Helper: Verify current authenticated user belongs to the organization
CREATE OR REPLACE FUNCTION public.is_org_member(target_org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_members m
    WHERE m.organization_id = target_org_id
      AND m.user_id = auth.uid()
      AND m.status = 'ACTIVE'
  );
$$;

-- Helper: Verify current user holds one of the specified roles in the organization
CREATE OR REPLACE FUNCTION public.has_org_role(target_org_id UUID, allowed_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_members m
    WHERE m.organization_id = target_org_id
      AND m.user_id = auth.uid()
      AND m.status = 'ACTIVE'
      AND m.role = ANY(allowed_roles)
  );
$$;

-- Enable RLS across all tenant-scoped tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cost_centers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.corporate_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.card_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_amendments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reimbursements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approval_workflows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approval_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approval_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approval_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.policy_violations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.integration_connections ENABLE ROW LEVEL SECURITY;

-- Profiles: users can view own profile or profiles of co-members in shared organizations
CREATE POLICY profiles_select ON public.profiles FOR SELECT
  USING (
    id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.organization_members m1
      JOIN public.organization_members m2 ON m1.organization_id = m2.organization_id
      WHERE m1.user_id = auth.uid() AND m2.user_id = profiles.id
        AND m1.status = 'ACTIVE' AND m2.status = 'ACTIVE'
    )
  );

CREATE POLICY profiles_update_self ON public.profiles FOR UPDATE
  USING (id = auth.uid()) WITH CHECK (id = auth.uid());

-- Organizations: visible only to active members
CREATE POLICY org_select ON public.organizations FOR SELECT
  USING (public.is_org_member(id));

CREATE POLICY org_update_owner ON public.organizations FOR UPDATE
  USING (public.has_org_role(id, ARRAY['OWNER']))
  WITH CHECK (public.has_org_role(id, ARRAY['OWNER']));

-- Organization settings & members
CREATE POLICY org_settings_select ON public.organization_settings FOR SELECT
  USING (public.is_org_member(organization_id));

CREATE POLICY org_settings_manage ON public.organization_settings FOR ALL
  USING (public.has_org_role(organization_id, ARRAY['OWNER']))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['OWNER']));

CREATE POLICY org_members_select ON public.organization_members FOR SELECT
  USING (public.is_org_member(organization_id));

CREATE POLICY org_members_manage ON public.organization_members FOR ALL
  USING (public.has_org_role(organization_id, ARRAY['OWNER']))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['OWNER']));

-- Expenses: employees view own; finance/approvers/auditors/owners view all in org
CREATE POLICY expenses_select ON public.expenses FOR SELECT
  USING (
    public.is_org_member(organization_id)
    AND (
      submitted_by_user_id = auth.uid()
      OR public.has_org_role(organization_id, ARRAY['OWNER', 'FINANCE_ADMIN', 'APPROVER', 'AUDITOR'])
    )
  );

CREATE POLICY expenses_insert ON public.expenses FOR INSERT
  WITH CHECK (
    public.is_org_member(organization_id)
    AND submitted_by_user_id = auth.uid()
  );

CREATE POLICY expenses_update ON public.expenses FOR UPDATE
  USING (
    public.is_org_member(organization_id)
    AND (
      (submitted_by_user_id = auth.uid() AND status IN ('DRAFT', 'REJECTED'))
      OR public.has_org_role(organization_id, ARRAY['OWNER', 'FINANCE_ADMIN'])
    )
  );

-- Expense Attachments: strictly scoped to authorized viewers of parent expense
CREATE POLICY attachments_select ON public.expense_attachments FOR SELECT
  USING (
    public.is_org_member(organization_id)
    AND EXISTS (
      SELECT 1 FROM public.expenses e
      WHERE e.id = expense_attachments.expense_id
        AND e.organization_id = expense_attachments.organization_id
        AND (
          e.submitted_by_user_id = auth.uid()
          OR public.has_org_role(e.organization_id, ARRAY['OWNER', 'FINANCE_ADMIN', 'APPROVER', 'AUDITOR'])
        )
    )
  );

-- Audit Logs: immutable (SELECT only for authorized roles, INSERT by service role/trigger)
CREATE POLICY audit_logs_select ON public.audit_logs FOR SELECT
  USING (public.has_org_role(organization_id, ARRAY['OWNER', 'FINANCE_ADMIN', 'AUDITOR']));

-- Tenant-scoped read/manage policies for operational tables
CREATE POLICY departments_select ON public.departments FOR SELECT USING (public.is_org_member(organization_id));
CREATE POLICY departments_manage ON public.departments FOR ALL
  USING (public.has_org_role(organization_id, ARRAY['OWNER']))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['OWNER']));

CREATE POLICY budgets_select ON public.budgets FOR SELECT
  USING (public.has_org_role(organization_id, ARRAY['OWNER', 'FINANCE_ADMIN', 'APPROVER', 'AUDITOR']));
CREATE POLICY budgets_manage ON public.budgets FOR ALL
  USING (public.has_org_role(organization_id, ARRAY['OWNER', 'FINANCE_ADMIN']))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['OWNER', 'FINANCE_ADMIN']));

CREATE POLICY vendors_select ON public.vendors FOR SELECT USING (public.is_org_member(organization_id));
CREATE POLICY vendors_manage ON public.vendors FOR ALL
  USING (public.has_org_role(organization_id, ARRAY['OWNER', 'FINANCE_ADMIN']))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['OWNER', 'FINANCE_ADMIN']));

CREATE POLICY bills_select ON public.bills FOR SELECT
  USING (public.has_org_role(organization_id, ARRAY['OWNER', 'FINANCE_ADMIN', 'APPROVER', 'AUDITOR']));
CREATE POLICY bills_manage ON public.bills FOR ALL
  USING (public.has_org_role(organization_id, ARRAY['OWNER', 'FINANCE_ADMIN']))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['OWNER', 'FINANCE_ADMIN']));

CREATE POLICY cards_select ON public.corporate_cards FOR SELECT
  USING (
    public.is_org_member(organization_id)
    AND (
      cardholder_user_id = auth.uid()
      OR public.has_org_role(organization_id, ARRAY['OWNER', 'FINANCE_ADMIN', 'AUDITOR'])
    )
  );
CREATE POLICY cards_manage ON public.corporate_cards FOR ALL
  USING (public.has_org_role(organization_id, ARRAY['OWNER', 'FINANCE_ADMIN']))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['OWNER', 'FINANCE_ADMIN']));

CREATE POLICY notifications_select ON public.notifications FOR SELECT
  USING (public.is_org_member(organization_id) AND user_id = auth.uid());
CREATE POLICY notifications_update ON public.notifications FOR UPDATE
  USING (public.is_org_member(organization_id) AND user_id = auth.uid());

-- Private Receipt Storage Bucket Policy (Supabase Storage)
INSERT INTO storage.buckets (id, name, public)
VALUES ('receipts', 'receipts', FALSE)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY receipts_bucket_select ON storage.objects FOR SELECT
  USING (
    bucket_id = 'receipts'
    AND public.is_org_member((string_to_array(name, '/'))[1]::uuid)
  );

CREATE POLICY receipts_bucket_insert ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'receipts'
    AND public.is_org_member((string_to_array(name, '/'))[1]::uuid)
  );
