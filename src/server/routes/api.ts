import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { checkMemberEntitlement, checkWorkflowEntitlement, SUBSCRIPTION_PLANS, type SubscriptionTier } from '../../config/plans.ts';
import { hasPermission, type Permission, type RoleCode } from '../../config/rbac.ts';
import { escapeCsvCell } from '../../lib/formatting/money.ts';
import {
  AmendExpenseSchema,
  ApprovalDecisionSchema,
  CreateBillSchema,
  CreateBudgetSchema,
  CreateExpenseSchema,
  CreateOrganizationSchema,
  CreatePolicySchema,
  CreatePurchaseRequestSchema,
  CreateReimbursementSchema,
  CreateVendorSchema,
  CreateWorkflowSchema,
  InviteMemberSchema,
  IssueCardSchema,
  LoginSchema,
  RegisterSchema,
  RoleCodeSchema,
  UpdateCardControlsSchema,
  UpdateOrgSettingsSchema,
} from '../../lib/validation/schemas.ts';
import type { Organization, OrganizationMember } from '../../types/domain.ts';
import {
  deleteReceiptBinary,
  executeReimbursementPayout,
  getProviderStatuses,
  getRuntimeMode,
  readReceiptBinary,
  saveReceiptBinary,
} from '../adapters/providers.ts';
import { DEFAULT_CATEGORY_NAMES, type StoredProfile } from '../db/seed.ts';
import { generateId, getDb, nextReferenceCode, resetDemoDatabase, withTransaction } from '../db/store.ts';
import {
  hashPassword,
  signReceiptAccessToken,
  signSessionToken,
  validateReceiptMagicBytes,
  verifyPassword,
  verifyReceiptAccessToken,
  verifySessionToken,
} from '../security/crypto.ts';
import {
  appendAuditLog,
  checkBudgetAlerts,
  computeBudgetMetrics,
  computeDashboardMetrics,
  computeSpendingInsights,
  createApprovalRequestForTarget,
  evaluateExpensePolicies,
  generateReport,
  processApprovalDecision,
  pushNotification,
  recordPolicyViolations,
  reportToCsv,
  type ReportType,
} from '../services/financeEngine.ts';

interface AuthContext {
  user: StoredProfile;
  organization: Organization;
  member: OrganizationMember;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: StoredProfile;
      orgCtx?: AuthContext;
    }
  }
}

// Simple in-memory rate limiter for auth endpoints
const authRateBuckets = new Map<string, { count: number; resetAt: number }>();
function checkAuthRateLimit(req: Request, res: Response, next: NextFunction): void {
  const key = req.ip || 'unknown';
  const now = Date.now();
  const entry = authRateBuckets.get(key);
  if (!entry || entry.resetAt < now) {
    authRateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
    next();
    return;
  }
  if (entry.count >= 30) {
    res.status(429).json({ error: 'Too many authentication attempts. Please wait a minute.' });
    return;
  }
  entry.count += 1;
  next();
}

function sanitizeProfile(p: StoredProfile) {
  const { passwordHash: _ph, ...safe } = p;
  return safe;
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const verified = verifySessionToken(token);
  if (!verified) {
    res.status(401).json({ error: 'Invalid or expired session token.' });
    return;
  }
  const db = getDb();
  const user = db.profiles.find((p) => p.id === verified.userId);
  if (!user) {
    res.status(401).json({ error: 'User profile no longer exists.' });
    return;
  }
  req.authUser = user;
  next();
}

function requireOrgMembership(req: Request, res: Response, next: NextFunction): void {
  const user = req.authUser;
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const db = getDb();
  const requestedOrgId = (req.headers['x-organization-id'] as string | undefined)?.trim();

  const userMemberships = db.organizationMembers.filter(
    (m) => m.userId === user.id && m.status === 'ACTIVE'
  );
  if (userMemberships.length === 0) {
    res.status(403).json({ error: 'No active organization membership found.' });
    return;
  }

  let member: OrganizationMember | undefined;
  if (requestedOrgId) {
    member = userMemberships.find((m) => m.organizationId === requestedOrgId);
    if (!member) {
      // Cross-tenant access attempt blocked on server
      res.status(403).json({ error: 'Forbidden: You are not an active member of the requested organization.' });
      return;
    }
  } else {
    member = userMemberships[0];
  }

  const organization = db.organizations.find((o) => o.id === member!.organizationId);
  if (!organization) {
    res.status(404).json({ error: 'Organization not found.' });
    return;
  }

  req.orgCtx = { user, organization, member };
  next();
}

function requirePerm(permission: Permission) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ctx = req.orgCtx;
    if (!ctx) {
      res.status(403).json({ error: 'Organization context missing.' });
      return;
    }
    if (!hasPermission(ctx.member.role, permission)) {
      res.status(403).json({ error: `Forbidden: Missing permission "${permission}".` });
      return;
    }
    next();
  };
}

export function createApiRouter() {
  const router = express.Router();

  // ============================================================================
  // 1. SYSTEM & CONFIGURATION
  // ============================================================================
  router.get('/system/config', (_req, res) => {
    const mode = getRuntimeMode();
    const db = getDb();
    const demoAccounts =
      mode === 'production'
        ? []
        : db.profiles.map((p) => {
            const memberships = db.organizationMembers
              .filter((m) => m.userId === p.id && m.status === 'ACTIVE')
              .map((m) => ({
                organizationId: m.organizationId,
                organizationName: db.organizations.find((o) => o.id === m.organizationId)?.name ?? '',
                role: m.role,
              }));
            return {
              id: p.id,
              email: p.email,
              fullName: p.fullName,
              title: p.title,
              memberships,
            };
          });

    res.json({
      mode,
      providers: getProviderStatuses(),
      demoAccounts,
    });
  });

  router.post('/system/reset-demo', requireAuth, async (_req, res) => {
    if (getRuntimeMode() === 'production') {
      res.status(403).json({ error: 'Demo reset is disabled in production mode.' });
      return;
    }
    await resetDemoDatabase();
    res.json({ ok: true, message: 'Demonstration workspace reset to clean initial state.' });
  });

  // ============================================================================
  // 2. AUTHENTICATION & PROFILE
  // ============================================================================
  router.post('/auth/login', checkAuthRateLimit, (req, res) => {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid login input.' });
      return;
    }
    const db = getDb();
    const user = db.profiles.find((p) => p.email.toLowerCase() === parsed.data.email.toLowerCase());
    if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    const token = signSessionToken(user.id, user.email);
    res.json({ token, user: sanitizeProfile(user) });
  });

  router.post('/auth/demo-login', checkAuthRateLimit, (req, res) => {
    if (getRuntimeMode() === 'production') {
      res.status(403).json({ error: 'Quick demo sign-in is disabled in production mode.' });
      return;
    }
    const email = String(req.body?.email || '').trim().toLowerCase();
    const db = getDb();
    const user = db.profiles.find((p) => p.email.toLowerCase() === email);
    if (!user) {
      res.status(404).json({ error: 'Demo profile not found.' });
      return;
    }
    const token = signSessionToken(user.id, user.email);
    res.json({ token, user: sanitizeProfile(user) });
  });

  router.post('/auth/register', checkAuthRateLimit, async (req, res) => {
    const parsed = RegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid registration data.' });
      return;
    }
    const { fullName, email, password, organizationName, countryCode, currency } = parsed.data;

    try {
      const created = await withTransaction((db) => {
        const exists = db.profiles.some((p) => p.email.toLowerCase() === email.toLowerCase());
        if (exists) {
          throw new Error('CONFLICT: An account with this email already exists.');
        }
        const now = new Date().toISOString();
        const userId = generateId();
        const orgId = generateId();
        const deptId = generateId();

        const profile: StoredProfile = {
          id: userId,
          email: email.toLowerCase(),
          fullName,
          title: 'Founder / Owner',
          emailVerified: getRuntimeMode() !== 'production',
          mfaEnabled: false,
          passwordHash: hashPassword(password),
          createdAt: now,
          updatedAt: now,
        };
        db.profiles.push(profile);

        const slug = `${organizationName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${orgId.slice(0, 6)}`;
        const org: Organization = {
          id: orgId,
          name: organizationName,
          slug,
          legalName: organizationName,
          countryCode,
          currency,
          locale: countryCode === 'DE' ? 'de-DE' : countryCode === 'GB' ? 'en-GB' : 'en-US',
          timezone: countryCode === 'DE' ? 'Europe/Berlin' : 'America/New_York',
          fiscalYearStartMonth: 1,
          subscriptionTier: 'FREE',
          isDemo: getRuntimeMode() === 'demo',
          createdAt: now,
          updatedAt: now,
        };
        db.organizations.push(org);

        db.organizationSettings.push({
          organizationId: orgId,
          allowSelfApproval: false,
          requireReceiptAboveMinor: 2500,
          defaultPaymentTermsDays: 30,
          taxRegionCode: `${countryCode}-STD`,
          updatedAt: now,
        });

        db.departments.push({
          id: deptId,
          organizationId: orgId,
          name: 'General & Administration',
          code: 'GNA',
          headUserId: userId,
          createdAt: now,
        });

        db.organizationMembers.push({
          id: generateId(),
          organizationId: orgId,
          userId,
          role: 'OWNER',
          departmentId: deptId,
          teamId: null,
          costCenterId: null,
          status: 'ACTIVE',
          joinedAt: now,
        });

        for (const cat of DEFAULT_CATEGORY_NAMES) {
          db.expenseCategories.push({
            id: generateId(),
            organizationId: orgId,
            name: cat.name,
            glCode: cat.glCode,
            isRestricted: false,
            active: true,
          });
        }

        appendAuditLog(db, {
          organizationId: orgId,
          actorUserId: userId,
          actorName: fullName,
          action: 'ORGANIZATION_CREATED',
          resourceType: 'ORGANIZATION',
          resourceId: orgId,
          metadata: { currency, countryCode },
        });

        return { profile, org };
      });

      const token = signSessionToken(created.profile.id, created.profile.email);
      res.status(201).json({
        token,
        user: sanitizeProfile(created.profile),
        organization: created.org,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Registration failed';
      res.status(msg.startsWith('CONFLICT') ? 409 : 400).json({ error: msg.replace(/^CONFLICT:\s*/, '') });
    }
  });

  router.post('/auth/password-reset', checkAuthRateLimit, (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email) {
      res.status(400).json({ error: 'Email is required.' });
      return;
    }
    const emailConfigured = Boolean(process.env.RESEND_API_KEY?.trim());
    // Never reveal whether account exists and never pretend external email was sent when unconfigured
    res.json({
      ok: true,
      emailDispatched: emailConfigured,
      message: emailConfigured
        ? 'If an account matches that email, a password reset link has been dispatched.'
        : 'Password reset recorded. External email delivery is not configured in this environment (RESEND_API_KEY unset).',
    });
  });

  router.get('/auth/session', requireAuth, (req, res) => {
    const db = getDb();
    const user = req.authUser!;
    const memberships = db.organizationMembers
      .filter((m) => m.userId === user.id && m.status === 'ACTIVE')
      .map((m) => {
        const org = db.organizations.find((o) => o.id === m.organizationId);
        return org ? { member: m, organization: org } : null;
      })
      .filter((x): x is { member: OrganizationMember; organization: Organization } => Boolean(x));

    res.json({
      user: sanitizeProfile(user),
      memberships,
    });
  });

  router.patch('/auth/profile', requireAuth, async (req, res) => {
    const fullName = String(req.body?.fullName || '').trim();
    const title = String(req.body?.title || '').trim();
    const mfaEnabled = typeof req.body?.mfaEnabled === 'boolean' ? req.body.mfaEnabled : undefined;
    if (fullName.length < 2) {
      res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      return;
    }

    const updated = await withTransaction((db) => {
      const u = db.profiles.find((p) => p.id === req.authUser!.id);
      if (!u) throw new Error('User not found');
      u.fullName = fullName;
      u.title = title;
      if (mfaEnabled !== undefined) u.mfaEnabled = mfaEnabled;
      u.updatedAt = new Date().toISOString();
      return sanitizeProfile(u);
    });
    res.json({ user: updated });
  });

  router.post('/auth/change-password', requireAuth, async (req, res) => {
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters.' });
      return;
    }
    try {
      await withTransaction((db) => {
        const u = db.profiles.find((p) => p.id === req.authUser!.id);
        if (!u || !verifyPassword(currentPassword, u.passwordHash)) {
          throw new Error('INVALID: Current password is incorrect.');
        }
        u.passwordHash = hashPassword(newPassword);
        u.updatedAt = new Date().toISOString();
      });
      res.json({ ok: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update password';
      res.status(400).json({ error: msg.replace(/^INVALID:\s*/, '') });
    }
  });

  router.post('/auth/invitations/accept', requireAuth, async (req, res) => {
    const token = String(req.body?.token || '').trim();
    if (!token) {
      res.status(400).json({ error: 'Invitation token is required.' });
      return;
    }
    try {
      const result = await withTransaction((db) => {
        const inv = db.invitations.find((i) => i.token === token && i.status === 'PENDING');
        if (!inv) throw new Error('Invitation token is invalid or has already been used.');
        if (inv.email.toLowerCase() !== req.authUser!.email.toLowerCase()) {
          throw new Error('FORBIDDEN: This invitation belongs to a different email address.');
        }
        const now = new Date().toISOString();
        inv.status = 'ACCEPTED';

        const existingMember = db.organizationMembers.find(
          (m) => m.organizationId === inv.organizationId && m.userId === req.authUser!.id
        );
        if (!existingMember) {
          db.organizationMembers.push({
            id: generateId(),
            organizationId: inv.organizationId,
            userId: req.authUser!.id,
            role: inv.role,
            departmentId: inv.departmentId,
            teamId: null,
            costCenterId: null,
            status: 'ACTIVE',
            joinedAt: now,
          });
        }
        appendAuditLog(db, {
          organizationId: inv.organizationId,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName,
          action: 'INVITATION_ACCEPTED',
          resourceType: 'INVITATION',
          resourceId: inv.id,
          metadata: { role: inv.role },
        });
        return inv;
      });
      res.json({ invitation: result });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to accept invitation';
      res.status(msg.startsWith('FORBIDDEN') ? 403 : 400).json({ error: msg.replace(/^FORBIDDEN:\s*/, '') });
    }
  });

  // ============================================================================
  // All routes below require authenticated user + verified org membership
  // ============================================================================
  router.use(requireAuth, requireOrgMembership);

  // ============================================================================
  // 3. ORGANIZATIONS, SETTINGS, CATEGORIES, MEMBERS, DEPARTMENTS
  // ============================================================================
  router.post('/organizations', async (req, res) => {
    const parsed = CreateOrganizationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid organization payload.' });
      return;
    }
    const org = await withTransaction((db) => {
      const now = new Date().toISOString();
      const orgId = generateId();
      const deptId = generateId();
      const created: Organization = {
        id: orgId,
        name: parsed.data.name,
        slug: `${parsed.data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${orgId.slice(0, 6)}`,
        legalName: parsed.data.legalName,
        countryCode: parsed.data.countryCode,
        currency: parsed.data.currency,
        locale: parsed.data.locale,
        timezone: parsed.data.timezone,
        fiscalYearStartMonth: 1,
        subscriptionTier: 'FREE',
        isDemo: getRuntimeMode() === 'demo',
        createdAt: now,
        updatedAt: now,
      };
      db.organizations.push(created);
      db.organizationSettings.push({
        organizationId: orgId,
        allowSelfApproval: false,
        requireReceiptAboveMinor: 2500,
        defaultPaymentTermsDays: 30,
        taxRegionCode: `${parsed.data.countryCode}-STD`,
        updatedAt: now,
      });
      db.departments.push({
        id: deptId,
        organizationId: orgId,
        name: 'General & Operations',
        code: 'GEN',
        headUserId: req.authUser!.id,
        createdAt: now,
      });
      db.organizationMembers.push({
        id: generateId(),
        organizationId: orgId,
        userId: req.authUser!.id,
        role: 'OWNER',
        departmentId: deptId,
        teamId: null,
        costCenterId: null,
        status: 'ACTIVE',
        joinedAt: now,
      });
      for (const cat of DEFAULT_CATEGORY_NAMES) {
        db.expenseCategories.push({
          id: generateId(),
          organizationId: orgId,
          name: cat.name,
          glCode: cat.glCode,
          isRestricted: false,
          active: true,
        });
      }
      appendAuditLog(db, {
        organizationId: orgId,
        actorUserId: req.authUser!.id,
        actorName: req.authUser!.fullName,
        action: 'ORGANIZATION_CREATED',
        resourceType: 'ORGANIZATION',
        resourceId: orgId,
        metadata: { name: created.name, currency: created.currency },
      });
      return created;
    });
    res.status(201).json({ organization: org });
  });

  router.get('/organizations/current', (req, res) => {
    const db = getDb();
    const { organization, member } = req.orgCtx!;
    const settings = db.organizationSettings.find((s) => s.organizationId === organization.id);
    const categories = db.expenseCategories.filter((c) => c.organizationId === organization.id);
    res.json({ organization, member, settings, categories });
  });

  router.patch('/organizations/settings', requirePerm('organization:manage'), async (req, res) => {
    const parsed = UpdateOrgSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid settings.' });
      return;
    }
    const { organization, user } = req.orgCtx!;
    const updated = await withTransaction((db) => {
      const org = db.organizations.find((o) => o.id === organization.id)!;
      const settings = db.organizationSettings.find((s) => s.organizationId === organization.id)!;
      const now = new Date().toISOString();

      org.name = parsed.data.name;
      org.legalName = parsed.data.legalName;
      org.countryCode = parsed.data.countryCode;
      org.currency = parsed.data.currency;
      org.locale = parsed.data.locale;
      org.timezone = parsed.data.timezone;
      org.fiscalYearStartMonth = parsed.data.fiscalYearStartMonth;
      org.updatedAt = now;

      settings.allowSelfApproval = parsed.data.allowSelfApproval;
      settings.requireReceiptAboveMinor = parsed.data.requireReceiptAboveMinor;
      settings.defaultPaymentTermsDays = parsed.data.defaultPaymentTermsDays;
      settings.taxRegionCode = parsed.data.taxRegionCode;
      settings.updatedAt = now;

      appendAuditLog(db, {
        organizationId: organization.id,
        actorUserId: user.id,
        actorName: user.fullName,
        action: 'ORGANIZATION_SETTINGS_UPDATED',
        resourceType: 'ORGANIZATION',
        resourceId: organization.id,
        metadata: { currency: org.currency, allowSelfApproval: settings.allowSelfApproval },
      });
      return { organization: org, settings };
    });
    res.json(updated);
  });

  router.post('/organizations/categories', requirePerm('organization:manage'), async (req, res) => {
    const name = String(req.body?.name || '').trim();
    const glCode = String(req.body?.glCode || '6900').trim();
    if (name.length < 2) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }
    const { organization } = req.orgCtx!;
    const category = await withTransaction((db) => {
      const cat = {
        id: generateId(),
        organizationId: organization.id,
        name,
        glCode,
        isRestricted: Boolean(req.body?.isRestricted),
        active: true,
      };
      db.expenseCategories.push(cat);
      return cat;
    });
    res.status(201).json({ category });
  });

  router.get('/members', requirePerm('organization:view'), (req, res) => {
    const db = getDb();
    const orgId = req.orgCtx!.organization.id;
    const members = db.organizationMembers
      .filter((m) => m.organizationId === orgId)
      .map((m) => {
        const p = db.profiles.find((u) => u.id === m.userId);
        return {
          ...m,
          email: p?.email ?? '',
          fullName: p?.fullName ?? 'Unknown',
          title: p?.title ?? '',
        };
      });
    const invitations = db.invitations.filter((i) => i.organizationId === orgId);
    res.json({ members, invitations });
  });

  router.patch('/members/:id/role', requirePerm('members:manage'), async (req, res) => {
    const roleParsed = RoleCodeSchema.safeParse(req.body?.role);
    if (!roleParsed.success) {
      res.status(400).json({ error: 'Invalid role code.' });
      return;
    }
    const { organization, user } = req.orgCtx!;
    try {
      const updated = await withTransaction((db) => {
        const target = db.organizationMembers.find(
          (m) => m.id === req.params.id && m.organizationId === organization.id
        );
        if (!target) throw new Error('NOT_FOUND: Member not found in organization.');

        // Prevent demoting the last active OWNER
        if (target.role === 'OWNER' && roleParsed.data !== 'OWNER') {
          const ownerCount = db.organizationMembers.filter(
            (m) => m.organizationId === organization.id && m.role === 'OWNER' && m.status === 'ACTIVE'
          ).length;
          if (ownerCount <= 1) {
            throw new Error('CONFLICT: Cannot demote the sole organization owner.');
          }
        }
        const prevRole = target.role;
        target.role = roleParsed.data as RoleCode;
        appendAuditLog(db, {
          organizationId: organization.id,
          actorUserId: user.id,
          actorName: user.fullName,
          action: 'MEMBER_ROLE_CHANGED',
          resourceType: 'ORGANIZATION_MEMBER',
          resourceId: target.id,
          metadata: { previousRole: prevRole, newRole: target.role },
        });
        return target;
      });
      res.json({ member: updated });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update role';
      res.status(400).json({ error: msg.replace(/^[A-Z_]+:\s*/, '') });
    }
  });

  router.post('/invitations', requirePerm('members:manage'), async (req, res) => {
    const parsed = InviteMemberSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid invitation.' });
      return;
    }
    const { organization, user } = req.orgCtx!;
    try {
      const invitation = await withTransaction((db) => {
        const activeCount = db.organizationMembers.filter(
          (m) => m.organizationId === organization.id && m.status === 'ACTIVE'
        ).length;
        const entitlement = checkMemberEntitlement(organization.subscriptionTier, activeCount);
        if (!entitlement.allowed) {
          throw new Error(`LIMIT: Subscription tier (${organization.subscriptionTier}) allows up to ${entitlement.limit} members.`);
        }
        const token = `inv_${crypto.randomBytes(16).toString('hex')}`;
        const inv = {
          id: generateId(),
          organizationId: organization.id,
          email: parsed.data.email.toLowerCase(),
          role: parsed.data.role,
          departmentId: parsed.data.departmentId ?? null,
          invitedByUserId: user.id,
          token,
          status: 'PENDING' as const,
          expiresAt: new Date(Date.now() + 7 * 86400_000).toISOString(),
          createdAt: new Date().toISOString(),
        };
        db.invitations.unshift(inv);
        appendAuditLog(db, {
          organizationId: organization.id,
          actorUserId: user.id,
          actorName: user.fullName,
          action: 'MEMBER_INVITED',
          resourceType: 'INVITATION',
          resourceId: inv.id,
          metadata: { email: inv.email, role: inv.role },
        });
        return inv;
      });
      res.status(201).json({ invitation });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create invitation';
      res.status(400).json({ error: msg.replace(/^LIMIT:\s*/, '') });
    }
  });

  router.post('/invitations/:id/revoke', requirePerm('members:manage'), async (req, res) => {
    const { organization, user } = req.orgCtx!;
    const inv = await withTransaction((db) => {
      const target = db.invitations.find((i) => i.id === req.params.id && i.organizationId === organization.id);
      if (!target) return null;
      target.status = 'REVOKED';
      appendAuditLog(db, {
        organizationId: organization.id,
        actorUserId: user.id,
        actorName: user.fullName,
        action: 'INVITATION_REVOKED',
        resourceType: 'INVITATION',
        resourceId: target.id,
      });
      return target;
    });
    if (!inv) {
      res.status(404).json({ error: 'Invitation not found.' });
      return;
    }
    res.json({ invitation: inv });
  });

  router.get('/departments', requirePerm('organization:view'), (req, res) => {
    const db = getDb();
    const orgId = req.orgCtx!.organization.id;
    res.json({
      departments: db.departments.filter((d) => d.organizationId === orgId),
      teams: db.teams.filter((t) => t.organizationId === orgId),
      costCenters: db.costCenters.filter((c) => c.organizationId === orgId),
    });
  });

  router.post('/departments', requirePerm('organization:manage'), async (req, res) => {
    const name = String(req.body?.name || '').trim();
    const code = String(req.body?.code || '').trim().toUpperCase();
    if (name.length < 2 || code.length < 2) {
      res.status(400).json({ error: 'Department name and code are required.' });
      return;
    }
    const { organization, user } = req.orgCtx!;
    const department = await withTransaction((db) => {
      const created = {
        id: generateId(),
        organizationId: organization.id,
        name,
        code,
        headUserId: req.body?.headUserId || null,
        createdAt: new Date().toISOString(),
      };
      db.departments.push(created);
      appendAuditLog(db, {
        organizationId: organization.id,
        actorUserId: user.id,
        actorName: user.fullName,
        action: 'DEPARTMENT_CREATED',
        resourceType: 'DEPARTMENT',
        resourceId: created.id,
        metadata: { name, code },
      });
      return created;
    });
    res.status(201).json({ department });
  });

  router.post('/teams', requirePerm('organization:manage'), async (req, res) => {
    const name = String(req.body?.name || '').trim();
    const departmentId = String(req.body?.departmentId || '').trim();
    if (name.length < 2 || !departmentId) {
      res.status(400).json({ error: 'Team name and departmentId are required.' });
      return;
    }
    const { organization } = req.orgCtx!;
    const team = await withTransaction((db) => {
      const dept = db.departments.find((d) => d.id === departmentId && d.organizationId === organization.id);
      if (!dept) throw new Error('Department not found in organization.');
      const created = {
        id: generateId(),
        organizationId: organization.id,
        departmentId,
        name,
        leadUserId: req.body?.leadUserId || null,
        createdAt: new Date().toISOString(),
      };
      db.teams.push(created);
      return created;
    });
    res.status(201).json({ team });
  });

  router.post('/cost-centers', requirePerm('organization:manage'), async (req, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase();
    const name = String(req.body?.name || '').trim();
    const description = String(req.body?.description || '').trim();
    if (code.length < 2 || name.length < 2) {
      res.status(400).json({ error: 'Cost center code and name are required.' });
      return;
    }
    const { organization } = req.orgCtx!;
    const costCenter = await withTransaction((db) => {
      const created = {
        id: generateId(),
        organizationId: organization.id,
        code,
        name,
        description,
        createdAt: new Date().toISOString(),
      };
      db.costCenters.push(created);
      return created;
    });
    res.status(201).json({ costCenter });
  });

  // ============================================================================
  // 4. DASHBOARD & GLOBAL SEARCH
  // ============================================================================
  router.get('/dashboard', requirePerm('dashboard:view'), (req, res) => {
    const period = (req.query.period as '30d' | '90d' | 'ytd' | 'all') || '90d';
    const db = getDb();
    const metrics = computeDashboardMetrics(db, req.orgCtx!.organization.id, period);
    res.json(metrics);
  });

  router.get('/search', requirePerm('dashboard:view'), (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    if (q.length < 2) {
      res.json({ results: [] });
      return;
    }
    const db = getDb();
    const { organization, member, user } = req.orgCtx!;
    const orgId = organization.id;
    const canViewAllExpenses = hasPermission(member.role, 'expenses:view_all');

    const results: Array<{ type: string; id: string; title: string; subtitle: string; route: string }> = [];

    for (const e of db.expenses) {
      if (e.organizationId !== orgId) continue;
      if (!canViewAllExpenses && e.submittedByUserId !== user.id) continue;
      if (
        e.referenceCode.toLowerCase().includes(q) ||
        e.description.toLowerCase().includes(q) ||
        e.vendorName.toLowerCase().includes(q)
      ) {
        results.push({ type: 'Expense', id: e.id, title: `${e.referenceCode} — ${e.vendorName}`, subtitle: e.description, route: 'expenses' });
      }
    }
    for (const v of db.vendors) {
      if (v.organizationId !== orgId) continue;
      if (v.name.toLowerCase().includes(q) || v.category.toLowerCase().includes(q)) {
        results.push({ type: 'Vendor', id: v.id, title: v.name, subtitle: v.category, route: 'vendors' });
      }
    }
    if (hasPermission(member.role, 'transactions:view')) {
      for (const t of db.transactions) {
        if (t.organizationId !== orgId) continue;
        if (t.merchant.toLowerCase().includes(q) || t.referenceCode.toLowerCase().includes(q)) {
          results.push({ type: 'Transaction', id: t.id, title: `${t.referenceCode} — ${t.merchant}`, subtitle: t.category, route: 'transactions' });
        }
      }
    }
    if (hasPermission(member.role, 'bills:view')) {
      for (const b of db.bills) {
        if (b.organizationId !== orgId) continue;
        if (b.referenceCode.toLowerCase().includes(q) || b.vendorName.toLowerCase().includes(q)) {
          results.push({ type: 'Bill', id: b.id, title: `${b.referenceCode} — ${b.vendorName}`, subtitle: b.status, route: 'bills' });
        }
      }
    }
    for (const m of db.organizationMembers) {
      if (m.organizationId !== orgId) continue;
      const p = db.profiles.find((u) => u.id === m.userId);
      if (p && (p.fullName.toLowerCase().includes(q) || p.email.toLowerCase().includes(q))) {
        results.push({ type: 'Employee', id: m.id, title: p.fullName, subtitle: `${p.email} · ${m.role}`, route: 'employees' });
      }
    }

    res.json({ results: results.slice(0, 20) });
  });

  // ============================================================================
  // 5. EXPENSES, RECEIPTS (PRIVATE STORAGE + SIGNED URL), AMENDMENTS
  // ============================================================================
  router.get('/expenses', (req, res) => {
    const db = getDb();
    const { organization, member, user } = req.orgCtx!;
    const canViewAll = hasPermission(member.role, 'expenses:view_all');

    const statusFilter = String(req.query.status || 'ALL');
    const categoryFilter = String(req.query.category || 'ALL');
    const search = String(req.query.search || '').trim().toLowerCase();

    const items = db.expenses
      .filter((e) => e.organizationId === organization.id)
      .filter((e) => canViewAll || e.submittedByUserId === user.id)
      .filter((e) => statusFilter === 'ALL' || e.status === statusFilter)
      .filter((e) => categoryFilter === 'ALL' || e.category === categoryFilter)
      .filter(
        (e) =>
          !search ||
          e.referenceCode.toLowerCase().includes(search) ||
          e.vendorName.toLowerCase().includes(search) ||
          e.description.toLowerCase().includes(search)
      )
      .sort((a, b) => b.transactionDate.localeCompare(a.transactionDate))
      .map((e) => ({
        ...e,
        submitterName: db.profiles.find((p) => p.id === e.submittedByUserId)?.fullName ?? 'Unknown',
        departmentName: db.departments.find((d) => d.id === e.departmentId)?.name ?? 'Unassigned',
        attachments: db.expenseAttachments.filter((a) => a.expenseId === e.id && a.organizationId === organization.id),
      }));

    res.json({ expenses: items });
  });

  router.get('/expenses/:id', (req, res) => {
    const db = getDb();
    const { organization, member, user } = req.orgCtx!;
    const expense = db.expenses.find((e) => e.id === req.params.id && e.organizationId === organization.id);
    if (!expense) {
      res.status(404).json({ error: 'Expense not found.' });
      return;
    }
    if (!hasPermission(member.role, 'expenses:view_all') && expense.submittedByUserId !== user.id) {
      res.status(403).json({ error: 'Forbidden: You can only view your own expenses.' });
      return;
    }

    const attachments = db.expenseAttachments.filter((a) => a.expenseId === expense.id && a.organizationId === organization.id);
    const amendments = db.expenseAmendments.filter((am) => am.expenseId === expense.id && am.organizationId === organization.id);
    const approvalRequest = db.approvalRequests.find(
      (r) => r.targetType === 'EXPENSE' && r.targetId === expense.id && r.organizationId === organization.id
    );
    const decisions = approvalRequest
      ? db.approvalDecisions
          .filter((d) => d.approvalRequestId === approvalRequest.id)
          .map((d) => ({
            ...d,
            actorName: db.profiles.find((p) => p.id === d.actorUserId)?.fullName ?? 'Unknown',
          }))
      : [];
    const violations = db.policyViolations.filter((v) => v.expenseId === expense.id && v.organizationId === organization.id);

    res.json({
      expense: {
        ...expense,
        submitterName: db.profiles.find((p) => p.id === expense.submittedByUserId)?.fullName ?? 'Unknown',
        departmentName: db.departments.find((d) => d.id === expense.departmentId)?.name ?? 'Unassigned',
      },
      attachments,
      amendments,
      approvalRequest,
      decisions,
      violations,
    });
  });

  router.post('/expenses/evaluate-policy', requirePerm('expenses:create'), (req, res) => {
    const db = getDb();
    const { organization } = req.orgCtx!;
    const evaluation = evaluateExpensePolicies(db, organization.id, {
      amountMinor: Number(req.body?.amountMinor || 0),
      category: String(req.body?.category || ''),
      departmentId: req.body?.departmentId || null,
      hasReceipt: Boolean(req.body?.hasReceipt),
    });
    res.json(evaluation);
  });

  router.post('/expenses', requirePerm('expenses:create'), async (req, res) => {
    const parsed = CreateExpenseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid expense fields.' });
      return;
    }
    const { organization, user, member } = req.orgCtx!;
    const data = parsed.data;

    try {
      const created = await withTransaction((db) => {
        const hasReceiptPayload = Boolean(req.body?.receiptAttachment?.base64);
        const policyEval = evaluateExpensePolicies(db, organization.id, {
          amountMinor: data.amountMinor,
          category: data.category,
          departmentId: data.departmentId ?? member.departmentId ?? null,
          hasReceipt: hasReceiptPayload,
        });

        if (data.submitImmediately && policyEval.blocked) {
          throw new Error(`POLICY_BLOCK: ${policyEval.blockingReasons.join(' | ')}`);
        }

        const now = new Date().toISOString();
        const expenseId = generateId();
        const refCode = nextReferenceCode(
          'EXP',
          db.expenses.filter((e) => e.organizationId === organization.id).map((e) => e.referenceCode)
        );

        const expense = {
          id: expenseId,
          organizationId: organization.id,
          referenceCode: refCode,
          submittedByUserId: user.id,
          departmentId: data.departmentId ?? member.departmentId ?? null,
          costCenterId: data.costCenterId ?? member.costCenterId ?? null,
          vendorId: data.vendorId ?? null,
          vendorName: data.vendorName,
          category: data.category,
          description: data.description,
          notes: data.notes ?? '',
          amountMinor: data.amountMinor,
          currency: organization.currency,
          transactionDate: data.transactionDate,
          paymentMethod: data.paymentMethod,
          cardId: data.cardId ?? null,
          purchaseRequestId: data.purchaseRequestId ?? null,
          status: (data.submitImmediately ? 'PENDING_APPROVAL' : 'DRAFT') as 'PENDING_APPROVAL' | 'DRAFT',
          policyWarningCount: policyEval.warnings.length,
          createdAt: now,
          updatedAt: now,
        };
        db.expenses.unshift(expense);

        // Optional atomic receipt attachment on create
        if (hasReceiptPayload) {
          const att = req.body.receiptAttachment as { fileName: string; mimeType: string; base64: string };
          const buf = Buffer.from(att.base64, 'base64');
          if (buf.length === 0 || buf.length > 5 * 1024 * 1024) {
            throw new Error('Receipt file must be between 1 byte and 5 MB.');
          }
          if (!validateReceiptMagicBytes(buf, att.mimeType)) {
            throw new Error('Receipt file binary signature does not match an allowed PDF/JPEG/PNG/WebP format.');
          }
          const attId = generateId();
          const safeFileName = att.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
          const storageKey = `${organization.id}/${attId}-${safeFileName}`;
          saveReceiptBinary(storageKey, buf);
          db.expenseAttachments.push({
            id: attId,
            organizationId: organization.id,
            expenseId,
            fileName: safeFileName,
            mimeType: att.mimeType,
            sizeBytes: buf.length,
            storageKey,
            uploadedByUserId: user.id,
            createdAt: now,
          });
        }

        if (data.submitImmediately) {
          if (policyEval.warnings.length > 0) {
            recordPolicyViolations(db, organization.id, expense, policyEval.warnings);
          }
          createApprovalRequestForTarget(db, {
            organizationId: organization.id,
            targetType: 'EXPENSE',
            targetId: expenseId,
            requesterUserId: user.id,
            title: `${expense.vendorName} — ${expense.description} (${expense.referenceCode})`,
            amountMinor: expense.amountMinor,
            currency: expense.currency,
          });
          if (expense.paymentMethod === 'OUT_OF_POCKET') {
            const reimbRef = nextReferenceCode(
              'REIMB',
              db.reimbursements.filter((r) => r.organizationId === organization.id).map((r) => r.referenceCode)
            );
            db.reimbursements.unshift({
              id: generateId(),
              organizationId: organization.id,
              referenceCode: reimbRef,
              employeeUserId: user.id,
              expenseId,
              amountMinor: expense.amountMinor,
              currency: expense.currency,
              description: `${expense.description} (${expense.referenceCode})`,
              status: 'PENDING_APPROVAL',
              paymentReference: null,
              isSimulatedPayout: getRuntimeMode() !== 'production',
              submittedAt: now,
              paidAt: null,
              createdAt: now,
              updatedAt: now,
            });
          }
        }

        appendAuditLog(db, {
          organizationId: organization.id,
          actorUserId: user.id,
          actorName: user.fullName,
          action: data.submitImmediately ? 'EXPENSE_SUBMITTED' : 'EXPENSE_DRAFT_CREATED',
          resourceType: 'EXPENSE',
          resourceId: expenseId,
          metadata: { referenceCode: refCode, amountMinor: expense.amountMinor, currency: expense.currency },
        });
        checkBudgetAlerts(db, organization.id);
        return { expense, policyEval };
      });
      res.status(201).json(created);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to create expense.';
      res.status(400).json({ error: msg.replace(/^POLICY_BLOCK:\s*/, '') });
    }
  });

  router.post('/expenses/:id/submit', requirePerm('expenses:create'), async (req, res) => {
    const { organization, user } = req.orgCtx!;
    try {
      const updated = await withTransaction((db) => {
        const exp = db.expenses.find((e) => e.id === req.params.id && e.organizationId === organization.id);
        if (!exp) throw new Error('NOT_FOUND: Expense not found.');
        if (exp.submittedByUserId !== user.id && !hasPermission(req.orgCtx!.member.role, 'expenses:view_all')) {
          throw new Error('FORBIDDEN: Cannot submit another user’s draft.');
        }
        if (exp.status !== 'DRAFT' && exp.status !== 'REJECTED') {
          throw new Error(`CONFLICT: Cannot submit expense in status ${exp.status}.`);
        }
        const hasReceipt = db.expenseAttachments.some((a) => a.expenseId === exp.id);
        const policyEval = evaluateExpensePolicies(db, organization.id, {
          amountMinor: exp.amountMinor,
          category: exp.category,
          departmentId: exp.departmentId,
          hasReceipt,
        });
        if (policyEval.blocked) {
          throw new Error(`POLICY_BLOCK: ${policyEval.blockingReasons.join(' | ')}`);
        }
        exp.status = 'PENDING_APPROVAL';
        exp.policyWarningCount = policyEval.warnings.length;
        exp.updatedAt = new Date().toISOString();
        if (policyEval.warnings.length > 0) {
          recordPolicyViolations(db, organization.id, exp, policyEval.warnings);
        }
        createApprovalRequestForTarget(db, {
          organizationId: organization.id,
          targetType: 'EXPENSE',
          targetId: exp.id,
          requesterUserId: exp.submittedByUserId,
          title: `${exp.vendorName} — ${exp.description} (${exp.referenceCode})`,
          amountMinor: exp.amountMinor,
          currency: exp.currency,
        });
        appendAuditLog(db, {
          organizationId: organization.id,
          actorUserId: user.id,
          actorName: user.fullName,
          action: 'EXPENSE_SUBMITTED',
          resourceType: 'EXPENSE',
          resourceId: exp.id,
        });
        return exp;
      });
      res.json({ expense: updated });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to submit expense.';
      res.status(400).json({ error: msg.replace(/^[A-Z_]+:\s*/, '') });
    }
  });

  router.post('/expenses/:id/cancel', requirePerm('expenses:edit_own'), async (req, res) => {
    const { organization, user, member } = req.orgCtx!;
    try {
      const cancelled = await withTransaction((db) => {
        const exp = db.expenses.find((e) => e.id === req.params.id && e.organizationId === organization.id);
        if (!exp) throw new Error('Expense not found.');
        if (exp.submittedByUserId !== user.id && !hasPermission(member.role, 'expenses:amend')) {
          throw new Error('Forbidden.');
        }
        if (!['DRAFT', 'SUBMITTED', 'PENDING_APPROVAL', 'REJECTED'].includes(exp.status)) {
          throw new Error('Approved or reimbursed expenses cannot be cancelled; create an amendment instead.');
        }
        exp.status = 'CANCELLED';
        exp.updatedAt = new Date().toISOString();
        const apr = db.approvalRequests.find(
          (r) => r.targetType === 'EXPENSE' && r.targetId === exp.id && r.status === 'PENDING'
        );
        if (apr) apr.status = 'CANCELLED';
        appendAuditLog(db, {
          organizationId: organization.id,
          actorUserId: user.id,
          actorName: user.fullName,
          action: 'EXPENSE_CANCELLED',
          resourceType: 'EXPENSE',
          resourceId: exp.id,
        });
        return exp;
      });
      res.json({ expense: cancelled });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to cancel expense.' });
    }
  });

  // Auditable amendment workflow for already-approved expenses (never silently rewritten)
  router.post('/expenses/:id/amend', requirePerm('expenses:amend'), async (req, res) => {
    const parsed = AmendExpenseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid amendment payload.' });
      return;
    }
    const { organization, user } = req.orgCtx!;
    try {
      const result = await withTransaction((db) => {
        const exp = db.expenses.find((e) => e.id === req.params.id && e.organizationId === organization.id);
        if (!exp) throw new Error('Expense not found.');
        if (exp.status !== 'APPROVED' && exp.status !== 'AMENDED') {
          throw new Error('Only approved expenses require an auditable amendment.');
        }
        const now = new Date().toISOString();
        const amendment = {
          id: generateId(),
          organizationId: organization.id,
          expenseId: exp.id,
          reason: parsed.data.reason,
          previousAmountMinor: exp.amountMinor,
          newAmountMinor: parsed.data.newAmountMinor,
          previousCategory: exp.category,
          newCategory: parsed.data.newCategory,
          amendedByUserId: user.id,
          createdAt: now,
        };
        db.expenseAmendments.unshift(amendment);
        exp.amountMinor = parsed.data.newAmountMinor;
        exp.category = parsed.data.newCategory;
        exp.status = 'AMENDED';
        exp.updatedAt = now;

        appendAuditLog(db, {
          organizationId: organization.id,
          actorUserId: user.id,
          actorName: user.fullName,
          action: 'EXPENSE_AMENDED',
          resourceType: 'EXPENSE',
          resourceId: exp.id,
          metadata: {
            reason: parsed.data.reason,
            previousAmountMinor: amendment.previousAmountMinor,
            newAmountMinor: amendment.newAmountMinor,
          },
        });
        return { expense: exp, amendment };
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Amendment failed.' });
    }
  });

  // Receipt upload with strict MIME + magic-byte validation
  router.post('/expenses/:id/receipts', requirePerm('expenses:create'), async (req, res) => {
    const fileName = String(req.body?.fileName || 'receipt.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
    const mimeType = String(req.body?.mimeType || '');
    const base64 = String(req.body?.base64 || '');

    const { organization, user, member } = req.orgCtx!;
    const buffer = Buffer.from(base64, 'base64');
    if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
      res.status(400).json({ error: 'Receipt file must be between 1 byte and 5 MB.' });
      return;
    }
    if (!validateReceiptMagicBytes(buffer, mimeType)) {
      res.status(400).json({ error: 'Unsupported or corrupted file. Allowed formats: PDF, JPEG, PNG, WebP.' });
      return;
    }

    try {
      const attachment = await withTransaction((db) => {
        const exp = db.expenses.find((e) => e.id === req.params.id && e.organizationId === organization.id);
        if (!exp) throw new Error('NOT_FOUND: Expense not found.');
        if (exp.submittedByUserId !== user.id && !hasPermission(member.role, 'expenses:amend')) {
          throw new Error('FORBIDDEN: Not authorized to attach receipts to this expense.');
        }
        const attId = generateId();
        const storageKey = `${organization.id}/${attId}-${fileName}`;
        saveReceiptBinary(storageKey, buffer);
        const created = {
          id: attId,
          organizationId: organization.id,
          expenseId: exp.id,
          fileName,
          mimeType,
          sizeBytes: buffer.length,
          storageKey,
          uploadedByUserId: user.id,
          createdAt: new Date().toISOString(),
        };
        db.expenseAttachments.push(created);
        appendAuditLog(db, {
          organizationId: organization.id,
          actorUserId: user.id,
          actorName: user.fullName,
          action: 'RECEIPT_UPLOADED',
          resourceType: 'EXPENSE_ATTACHMENT',
          resourceId: attId,
          metadata: { expenseId: exp.id, mimeType, sizeBytes: buffer.length },
        });
        return created;
      });
      res.status(201).json({ attachment });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Receipt upload failed.';
      res.status(msg.startsWith('FORBIDDEN') ? 403 : 400).json({ error: msg.replace(/^[A-Z_]+:\s*/, '') });
    }
  });

  router.delete('/receipts/:id', async (req, res) => {
    const { organization, user, member } = req.orgCtx!;
    try {
      await withTransaction((db) => {
        const att = db.expenseAttachments.find((a) => a.id === req.params.id && a.organizationId === organization.id);
        if (!att) throw new Error('Receipt not found.');
        const exp = db.expenses.find((e) => e.id === att.expenseId && e.organizationId === organization.id);
        if (!exp) throw new Error('Parent expense not found.');
        if (att.uploadedByUserId !== user.id && !hasPermission(member.role, 'expenses:amend')) {
          throw new Error('Forbidden.');
        }
        if (exp.status === 'APPROVED' || exp.status === 'REIMBURSED') {
          throw new Error('Receipts on approved or reimbursed expenses cannot be deleted.');
        }
        db.expenseAttachments = db.expenseAttachments.filter((a) => a.id !== att.id);
        deleteReceiptBinary(att.storageKey);
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to delete receipt.' });
    }
  });

  router.get('/receipts/:id/signed-url', (req, res) => {
    const db = getDb();
    const { organization, user, member } = req.orgCtx!;
    const att = db.expenseAttachments.find((a) => a.id === req.params.id && a.organizationId === organization.id);
    if (!att) {
      res.status(404).json({ error: 'Receipt not found.' });
      return;
    }
    const exp = db.expenses.find((e) => e.id === att.expenseId && e.organizationId === organization.id);
    if (!exp) {
      res.status(404).json({ error: 'Expense not found.' });
      return;
    }
    if (!hasPermission(member.role, 'expenses:view_all') && exp.submittedByUserId !== user.id) {
      res.status(403).json({ error: 'Forbidden: Not authorized to access this receipt.' });
      return;
    }
    const token = signReceiptAccessToken(att.id, organization.id, user.id, 300);
    res.json({
      signedUrl: `/api/public/receipt-file/${att.id}?token=${encodeURIComponent(token)}`,
      expiresInSeconds: 300,
    });
  });

  // ============================================================================
  // 6. APPROVALS & WORKFLOWS
  // ============================================================================
  router.get('/approvals', requirePerm('approvals:view'), (req, res) => {
    const db = getDb();
    const orgId = req.orgCtx!.organization.id;
    const pending = db.approvalRequests
      .filter((r) => r.organizationId === orgId && (r.status === 'PENDING' || r.status === 'INFO_REQUESTED'))
      .map((r) => ({
        ...r,
        requesterName: db.profiles.find((p) => p.id === r.requesterUserId)?.fullName ?? 'Unknown',
        decisions: db.approvalDecisions
          .filter((d) => d.approvalRequestId === r.id)
          .map((d) => ({
            ...d,
            actorName: db.profiles.find((p) => p.id === d.actorUserId)?.fullName ?? 'Unknown',
          })),
      }));
    res.json({ approvals: pending });
  });

  router.get('/approvals/history', requirePerm('approvals:view'), (req, res) => {
    const db = getDb();
    const orgId = req.orgCtx!.organization.id;
    const requests = db.approvalRequests
      .filter((r) => r.organizationId === orgId)
      .map((r) => ({
        ...r,
        requesterName: db.profiles.find((p) => p.id === r.requesterUserId)?.fullName ?? 'Unknown',
        decisions: db.approvalDecisions
          .filter((d) => d.approvalRequestId === r.id)
          .map((d) => ({
            ...d,
            actorName: db.profiles.find((p) => p.id === d.actorUserId)?.fullName ?? 'Unknown',
          })),
      }));
    res.json({ requests });
  });

  router.post('/approvals/:id/decide', requirePerm('approvals:decide'), async (req, res) => {
    const parsed = ApprovalDecisionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid approval decision.' });
      return;
    }
    const { organization, user, member } = req.orgCtx!;
    try {
      const updated = await withTransaction((db) =>
        processApprovalDecision(db, {
          organizationId: organization.id,
          approvalRequestId: req.params.id,
          actorUserId: user.id,
          actorName: user.fullName,
          actorRole: member.role,
          action: parsed.data.action,
          comments: parsed.data.comments,
        })
      );
      res.json({ approvalRequest: updated });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Approval decision failed.';
      const code = msg.startsWith('FORBIDDEN') ? 403 : msg.startsWith('NOT_FOUND') ? 404 : msg.startsWith('CONFLICT') ? 409 : 400;
      res.status(code).json({ error: msg.replace(/^[A-Z_]+:\s*/, '') });
    }
  });

  router.get('/approvals/workflows', requirePerm('approvals:view'), (req, res) => {
    const db = getDb();
    res.json({
      workflows: db.approvalWorkflows.filter((w) => w.organizationId === req.orgCtx!.organization.id),
    });
  });

  router.post('/approvals/workflows', requirePerm('approvals:configure'), async (req, res) => {
    const parsed = CreateWorkflowSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid workflow configuration.' });
      return;
    }
    const { organization, user } = req.orgCtx!;
    try {
      const workflow = await withTransaction((db) => {
        const count = db.approvalWorkflows.filter((w) => w.organizationId === organization.id && w.active).length;
        const ent = checkWorkflowEntitlement(organization.subscriptionTier, count);
        if (!ent.allowed) {
          throw new Error(`Subscription tier allows up to ${ent.limit} active approval workflows.`);
        }
        const wf = {
          id: generateId(),
          organizationId: organization.id,
          name: parsed.data.name,
          targetType: parsed.data.targetType,
          departmentId: parsed.data.departmentId ?? null,
          minAmountMinor: parsed.data.minAmountMinor,
          active: true,
          steps: parsed.data.steps,
          createdAt: new Date().toISOString(),
        };
        db.approvalWorkflows.push(wf);
        appendAuditLog(db, {
          organizationId: organization.id,
          actorUserId: user.id,
          actorName: user.fullName,
          action: 'WORKFLOW_CREATED',
          resourceType: 'APPROVAL_WORKFLOW',
          resourceId: wf.id,
          metadata: { name: wf.name, steps: wf.steps.length },
        });
        return wf;
      });
      res.status(201).json({ workflow });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create workflow.' });
    }
  });

  // ============================================================================
  // 7. CORPORATE CARDS (SIMULATED MODE LABELED EXPLICITLY)
  // ============================================================================
  router.get('/cards', (req, res) => {
    const db = getDb();
    const { organization, member, user } = req.orgCtx!;
    const canViewAll = hasPermission(member.role, 'cards:view_all');
    const cards = db.corporateCards
      .filter((c) => c.organizationId === organization.id)
      .filter((c) => canViewAll || c.cardholderUserId === user.id)
      .map((c) => ({
        ...c,
        cardholderName: db.profiles.find((p) => p.id === c.cardholderUserId)?.fullName ?? 'Unknown',
        departmentName: db.departments.find((d) => d.id === c.departmentId)?.name ?? 'General',
      }));
    res.json({ cards });
  });

  router.post('/cards', requirePerm('cards:manage'), async (req, res) => {
    const parsed = IssueCardSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid card request.' });
      return;
    }
    const { organization, user } = req.orgCtx!;
    const mode = getRuntimeMode();
    const hasIssuingKey = Boolean(process.env.STRIPE_ISSUING_SECRET_KEY?.trim());
    if (mode === 'production' && !hasIssuingKey) {
      res.status(503).json({ error: 'Card issuing provider credentials are not configured for production.' });
      return;
    }

    try {
      const card = await withTransaction((db) => {
        const targetMember = db.organizationMembers.find(
          (m) => m.organizationId === organization.id && m.userId === parsed.data.cardholderUserId && m.status === 'ACTIVE'
        );
        if (!targetMember) throw new Error('Cardholder must be an active member of this organization.');

        const now = new Date().toISOString();
        const last4 = String(Math.floor(1000 + Math.random() * 9000));
        const created = {
          id: generateId(),
          organizationId: organization.id,
          cardholderUserId: parsed.data.cardholderUserId,
          departmentId: targetMember.departmentId,
          nickname: parsed.data.nickname,
          fictitiousLast4: last4,
          cardType: parsed.data.cardType,
          status: 'ACTIVE' as const,
          currency: organization.currency,
          monthlySpentMinor: 0,
          isSimulated: !hasIssuingKey,
          issuingProvider: hasIssuingKey ? 'STRIPE_ISSUING' : 'SIMULATED_LOCAL',
          controls: {
            dailyLimitMinor: parsed.data.dailyLimitMinor,
            monthlyLimitMinor: parsed.data.monthlyLimitMinor,
            allowedCategories: parsed.data.allowedCategories,
            blockedMerchants: [],
            enforcedByProvider: hasIssuingKey,
          },
          createdAt: now,
          updatedAt: now,
        };
        db.corporateCards.unshift(created);
        appendAuditLog(db, {
          organizationId: organization.id,
          actorUserId: user.id,
          actorName: user.fullName,
          action: 'CARD_ISSUED',
          resourceType: 'CORPORATE_CARD',
          resourceId: created.id,
          isSimulated: created.isSimulated,
          metadata: { last4, monthlyLimitMinor: parsed.data.monthlyLimitMinor },
        });
        return created;
      });
      res.status(201).json({ card });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to issue card.' });
    }
  });

  router.patch('/cards/:id/controls', requirePerm('cards:manage'), async (req, res) => {
    const parsed = UpdateCardControlsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid card controls.' });
      return;
    }
    const { organization, user } = req.orgCtx!;
    const card = await withTransaction((db) => {
      const target = db.corporateCards.find((c) => c.id === req.params.id && c.organizationId === organization.id);
      if (!target) return null;
      if (target.status === 'TERMINATED') throw new Error('Terminated cards cannot be modified.');
      target.controls = {
        ...target.controls,
        dailyLimitMinor: parsed.data.dailyLimitMinor,
        monthlyLimitMinor: parsed.data.monthlyLimitMinor,
        allowedCategories: parsed.data.allowedCategories,
        blockedMerchants: parsed.data.blockedMerchants,
      };
      target.updatedAt = new Date().toISOString();
      appendAuditLog(db, {
        organizationId: organization.id,
        actorUserId: user.id,
        actorName: user.fullName,
        action: 'CARD_CONTROLS_UPDATED',
        resourceType: 'CORPORATE_CARD',
        resourceId: target.id,
        isSimulated: target.isSimulated,
        metadata: { monthlyLimitMinor: parsed.data.monthlyLimitMinor },
      });
      return target;
    });
    if (!card) {
      res.status(404).json({ error: 'Card not found.' });
      return;
    }
    res.json({ card });
  });

  router.patch('/cards/:id/status', requirePerm('cards:manage'), async (req, res) => {
    const status = String(req.body?.status || '') as 'ACTIVE' | 'SUSPENDED' | 'TERMINATED';
    if (!['ACTIVE', 'SUSPENDED', 'TERMINATED'].includes(status)) {
      res.status(400).json({ error: 'Invalid card status.' });
      return;
    }
    const { organization, user } = req.orgCtx!;
    try {
      const card = await withTransaction((db) => {
        const target = db.corporateCards.find((c) => c.id === req.params.id && c.organizationId === organization.id);
        if (!target) throw new Error('NOT_FOUND');
        if (target.status === 'TERMINATED') throw new Error('Terminated cards cannot be reactivated.');
        target.status = status;
        target.updatedAt = new Date().toISOString();
        appendAuditLog(db, {
          organizationId: organization.id,
          actorUserId: user.id,
          actorName: user.fullName,
          action: `CARD_${status}`,
          resourceType: 'CORPORATE_CARD',
          resourceId: target.id,
          isSimulated: target.isSimulated,
        });
        return target;
      });
      res.json({ card });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update card status.';
      res.status(msg === 'NOT_FOUND' ? 404 : 400).json({ error: msg });
    }
  });

  // ============================================================================
  // 8. TRANSACTIONS & RECONCILIATION
  // ============================================================================
  router.get('/transactions', requirePerm('transactions:view'), (req, res) => {
    const db = getDb();
    const orgId = req.orgCtx!.organization.id;
    const items = db.transactions
      .filter((t) => t.organizationId === orgId)
      .sort((a, b) => b.transactionDate.localeCompare(a.transactionDate))
      .map((t) => ({
        ...t,
        cardholderName: db.profiles.find((p) => p.id === t.cardholderUserId)?.fullName ?? '—',
        cardLast4: db.corporateCards.find((c) => c.id === t.cardId)?.fictitiousLast4 ?? '—',
        linkedExpenseRef: db.expenses.find((e) => e.id === t.linkedExpenseId)?.referenceCode ?? null,
      }));
    res.json({ transactions: items });
  });

  router.post('/transactions/:id/match', requirePerm('transactions:match'), async (req, res) => {
    const expenseId = String(req.body?.expenseId || '').trim();
    const { organization, user } = req.orgCtx!;
    try {
      const txn = await withTransaction((db) => {
        const target = db.transactions.find((t) => t.id === req.params.id && t.organizationId === organization.id);
        if (!target) throw new Error('Transaction not found.');
        const exp = db.expenses.find((e) => e.id === expenseId && e.organizationId === organization.id);
        if (!exp) throw new Error('Expense not found in organization.');
        target.linkedExpenseId = exp.id;
        appendAuditLog(db, {
          organizationId: organization.id,
          actorUserId: user.id,
          actorName: user.fullName,
          action: 'TRANSACTION_MATCHED',
          resourceType: 'TRANSACTION',
          resourceId: target.id,
          isSimulated: target.isSimulated,
          metadata: { expenseId: exp.id, expenseRef: exp.referenceCode },
        });
        return target;
      });
      res.json({ transaction: txn });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to match transaction.' });
    }
  });

  // ============================================================================
  // 9. REIMBURSEMENTS
  // ============================================================================
  router.get('/reimbursements', (req, res) => {
    const db = getDb();
    const { organization, member, user } = req.orgCtx!;
    const viewAll = hasPermission(member.role, 'reimbursements:view_all');
    const items = db.reimbursements
      .filter((r) => r.organizationId === organization.id)
      .filter((r) => viewAll || r.employeeUserId === user.id)
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
      .map((r) => ({
        ...r,
        employeeName: db.profiles.find((p) => p.id === r.employeeUserId)?.fullName ?? 'Unknown',
      }));
    res.json({ reimbursements: items });
  });

  router.post('/reimbursements', requirePerm('reimbursements:request'), async (req, res) => {
    const parsed = CreateReimbursementSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid reimbursement request.' });
      return;
    }
    const { organization, user } = req.orgCtx!;
    const created = await withTransaction((db) => {
      const now = new Date().toISOString();
      const refCode = nextReferenceCode(
        'REIMB',
        db.reimbursements.filter((r) => r.organizationId === organization.id).map((r) => r.referenceCode)
      );
      const item = {
        id: generateId(),
        organizationId: organization.id,
        referenceCode: refCode,
        employeeUserId: user.id,
        expenseId: parsed.data.expenseId ?? null,
        amountMinor: parsed.data.amountMinor,
        currency: organization.currency,
        description: parsed.data.description,
        status: 'PENDING_APPROVAL' as const,
        paymentReference: null,
        isSimulatedPayout: getRuntimeMode() !== 'production',
        submittedAt: now,
        paidAt: null,
        createdAt: now,
        updatedAt: now,
      };
      db.reimbursements.unshift(item);
      createApprovalRequestForTarget(db, {
        organizationId: organization.id,
        targetType: 'REIMBURSEMENT',
        targetId: item.id,
        requesterUserId: user.id,
        title: `Reimbursement ${refCode} — ${item.description}`,
        amountMinor: item.amountMinor,
        currency: item.currency,
      });
      appendAuditLog(db, {
        organizationId: organization.id,
        actorUserId: user.id,
        actorName: user.fullName,
        action: 'REIMBURSEMENT_REQUESTED',
        resourceType: 'REIMBURSEMENT',
        resourceId: item.id,
        metadata: { referenceCode: refCode, amountMinor: item.amountMinor },
      });
      return item;
    });
    res.status(201).json({ reimbursement: created });
  });

  router.post('/reimbursements/:id/advance', requirePerm('reimbursements:process'), async (req, res) => {
    const { organization, user } = req.orgCtx!;
    try {
      const updated = await withTransaction((db) => {
        const reimb = db.reimbursements.find((r) => r.id === req.params.id && r.organizationId === organization.id);
        if (!reimb) throw new Error('Reimbursement not found.');
        if (reimb.status !== 'APPROVED' && reimb.status !== 'PROCESSING') {
          throw new Error(`Reimbursement must be APPROVED before processing payout (current: ${reimb.status}).`);
        }
        const payout = executeReimbursementPayout(reimb.referenceCode, reimb.amountMinor, reimb.currency);
        const now = new Date().toISOString();
        reimb.status = 'PAID';
        reimb.paymentReference = payout.paymentReference;
        reimb.isSimulatedPayout = payout.isSimulated;
        reimb.paidAt = now;
        reimb.updatedAt = now;

        if (reimb.expenseId) {
          const exp = db.expenses.find((e) => e.id === reimb.expenseId && e.organizationId === organization.id);
          if (exp) exp.status = 'REIMBURSED';
        }

        pushNotification(db, {
          organizationId: organization.id,
          userId: reimb.employeeUserId,
          category: 'REIMBURSEMENT',
          title: `Reimbursement ${reimb.referenceCode} ${payout.isSimulated ? 'Simulated Payout Recorded' : 'Paid'}`,
          message: payout.providerMessage,
          targetRoute: 'reimbursements',
        });

        appendAuditLog(db, {
          organizationId: organization.id,
          actorUserId: user.id,
          actorName: user.fullName,
          action: payout.isSimulated ? 'REIMBURSEMENT_PAID_SIMULATED' : 'REIMBURSEMENT_PAID',
          resourceType: 'REIMBURSEMENT',
          resourceId: reimb.id,
          isSimulated: payout.isSimulated,
          metadata: { paymentReference: payout.paymentReference, amountMinor: reimb.amountMinor },
        });
        return reimb;
      });
      res.json({ reimbursement: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to process reimbursement.' });
    }
  });

  // ============================================================================
  // 10. BUDGETS
  // ============================================================================
  router.get('/budgets', requirePerm('budgets:view'), (req, res) => {
    const db = getDb();
    const orgId = req.orgCtx!.organization.id;
    const budgets = db.budgets
      .filter((b) => b.organizationId === orgId)
      .map((b) => ({
        ...b,
        ownerName: db.profiles.find((p) => p.id === b.ownerUserId)?.fullName ?? 'Unknown',
        ...computeBudgetMetrics(db, orgId, b),
      }));
    res.json({ budgets });
  });

  router.post('/budgets', requirePerm('budgets:manage'), async (req, res) => {
    const parsed = CreateBudgetSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid budget.' });
      return;
    }
    const { organization, user } = req.orgCtx!;
    try {
      const budget = await withTransaction((db) => {
        const dup = db.budgets.some(
          (b) =>
            b.organizationId === organization.id &&
            b.status === 'ACTIVE' &&
            b.scopeType === parsed.data.scopeType &&
            b.scopeLabel.toLowerCase() === parsed.data.scopeLabel.toLowerCase() &&
            b.startDate === parsed.data.startDate &&
            b.endDate === parsed.data.endDate
        );
        if (dup) {
          throw new Error('An active budget with the same scope and date window already exists.');
        }
        const now = new Date().toISOString();
        const created = {
          id: generateId(),
          organizationId: organization.id,
          name: parsed.data.name,
          scopeType: parsed.data.scopeType,
          scopeRefId: parsed.data.scopeRefId ?? null,
          scopeLabel: parsed.data.scopeLabel,
          allocatedMinor: parsed.data.allocatedMinor,
          currency: organization.currency,
          startDate: parsed.data.startDate,
          endDate: parsed.data.endDate,
          ownerUserId: user.id,
          alertThresholds: parsed.data.alertThresholds,
          status: 'ACTIVE' as const,
          createdAt: now,
          updatedAt: now,
        };
        db.budgets.unshift(created);
        appendAuditLog(db, {
          organizationId: organization.id,
          actorUserId: user.id,
          actorName: user.fullName,
          action: 'BUDGET_CREATED',
          resourceType: 'BUDGET',
          resourceId: created.id,
          metadata: { name: created.name, allocatedMinor: created.allocatedMinor },
        });
        return created;
      });
      res.status(201).json({ budget });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create budget.' });
    }
  });

  // ============================================================================
  // 11. PURCHASE REQUESTS (PROCUREMENT)
  // ============================================================================
  router.get('/procurement', (req, res) => {
    const db = getDb();
    const { organization, member, user } = req.orgCtx!;
    const viewAll = hasPermission(member.role, 'procurement:view_all');
    const items = db.purchaseRequests
      .filter((p) => p.organizationId === organization.id)
      .filter((p) => viewAll || p.requesterUserId === user.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((p) => ({
        ...p,
        requesterName: db.profiles.find((u) => u.id === p.requesterUserId)?.fullName ?? 'Unknown',
        departmentName: db.departments.find((d) => d.id === p.departmentId)?.name ?? 'General',
      }));
    res.json({ purchaseRequests: items });
  });

  router.post('/procurement', requirePerm('procurement:create'), async (req, res) => {
    const parsed = CreatePurchaseRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid purchase request.' });
      return;
    }
    const { organization, user, member } = req.orgCtx!;
    const created = await withTransaction((db) => {
      const now = new Date().toISOString();
      const refCode = nextReferenceCode(
        'PR',
        db.purchaseRequests.filter((p) => p.organizationId === organization.id).map((p) => p.referenceCode)
      );
      const item = {
        id: generateId(),
        organizationId: organization.id,
        referenceCode: refCode,
        requesterUserId: user.id,
        departmentId: parsed.data.departmentId ?? member.departmentId ?? null,
        vendorId: parsed.data.vendorId ?? null,
        vendorName: parsed.data.vendorName,
        title: parsed.data.title,
        description: parsed.data.description,
        businessJustification: parsed.data.businessJustification,
        category: parsed.data.category,
        estimatedMinor: parsed.data.estimatedMinor,
        currency: organization.currency,
        requiredDate: parsed.data.requiredDate,
        status: 'SUBMITTED' as const,
        linkedExpenseId: null,
        createdAt: now,
        updatedAt: now,
      };
      db.purchaseRequests.unshift(item);
      createApprovalRequestForTarget(db, {
        organizationId: organization.id,
        targetType: 'PURCHASE_REQUEST',
        targetId: item.id,
        requesterUserId: user.id,
        title: `${item.title} (${refCode})`,
        amountMinor: item.estimatedMinor,
        currency: item.currency,
      });
      appendAuditLog(db, {
        organizationId: organization.id,
        actorUserId: user.id,
        actorName: user.fullName,
        action: 'PURCHASE_REQUEST_SUBMITTED',
        resourceType: 'PURCHASE_REQUEST',
        resourceId: item.id,
        metadata: { referenceCode: refCode, estimatedMinor: item.estimatedMinor },
      });
      return item;
    });
    res.status(201).json({ purchaseRequest: created });
  });

  // ============================================================================
  // 12. VENDORS & BILLS (ACCOUNTS PAYABLE)
  // ============================================================================
  router.get('/vendors', requirePerm('vendors:view'), (req, res) => {
    const db = getDb();
    const { organization, member } = req.orgCtx!;
    const canSeeTax = hasPermission(member.role, 'vendors:view_sensitive');
    const vendors = db.vendors
      .filter((v) => v.organizationId === organization.id)
      .map((v) => {
        const expSpend = db.expenses
          .filter((e) => e.organizationId === organization.id && e.vendorName === v.name && !['CANCELLED', 'REJECTED', 'DRAFT'].includes(e.status))
          .reduce((s, e) => s + e.amountMinor, 0);
        const billSpend = db.bills
          .filter((b) => b.organizationId === organization.id && b.vendorId === v.id && b.status !== 'CANCELLED')
          .reduce((s, b) => s + b.amountMinor, 0);
        return {
          ...v,
          taxIdMasked: canSeeTax ? v.taxIdMasked : 'Restricted',
          totalSpendMinor: expSpend + billSpend,
        };
      });
    res.json({ vendors });
  });

  router.post('/vendors', requirePerm('vendors:manage'), async (req, res) => {
    const parsed = CreateVendorSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid vendor data.' });
      return;
    }
    const { organization, user } = req.orgCtx!;
    const vendor = await withTransaction((db) => {
      const now = new Date().toISOString();
      const created = {
        id: generateId(),
        organizationId: organization.id,
        name: parsed.data.name,
        category: parsed.data.category,
        contactName: parsed.data.contactName,
        contactEmail: parsed.data.contactEmail,
        website: parsed.data.website,
        address: parsed.data.address,
        taxIdMasked: parsed.data.taxIdMasked,
        paymentTermsDays: parsed.data.paymentTermsDays,
        status: 'ACTIVE' as const,
        createdAt: now,
        updatedAt: now,
      };
      db.vendors.unshift(created);
      appendAuditLog(db, {
        organizationId: organization.id,
        actorUserId: user.id,
        actorName: user.fullName,
        action: 'VENDOR_CREATED',
        resourceType: 'VENDOR',
        resourceId: created.id,
        metadata: { name: created.name },
      });
      return created;
    });
    res.status(201).json({ vendor });
  });

  router.patch('/vendors/:id/archive', requirePerm('vendors:manage'), async (req, res) => {
    const { organization, user } = req.orgCtx!;
    const vendor = await withTransaction((db) => {
      const v = db.vendors.find((x) => x.id === req.params.id && x.organizationId === organization.id);
      if (!v) return null;
      v.status = v.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE';
      v.updatedAt = new Date().toISOString();
      appendAuditLog(db, {
        organizationId: organization.id,
        actorUserId: user.id,
        actorName: user.fullName,
        action: v.status === 'ARCHIVED' ? 'VENDOR_ARCHIVED' : 'VENDOR_RESTORED',
        resourceType: 'VENDOR',
        resourceId: v.id,
      });
      return v;
    });
    if (!vendor) {
      res.status(404).json({ error: 'Vendor not found.' });
      return;
    }
    res.json({ vendor });
  });

  router.get('/bills', requirePerm('bills:view'), (req, res) => {
    const db = getDb();
    const orgId = req.orgCtx!.organization.id;
    const bills = db.bills
      .filter((b) => b.organizationId === orgId)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .map((b) => ({
        ...b,
        departmentName: db.departments.find((d) => d.id === b.departmentId)?.name ?? 'General',
      }));
    res.json({ bills });
  });

  router.post('/bills', requirePerm('bills:manage'), async (req, res) => {
    const parsed = CreateBillSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid bill.' });
      return;
    }
    const { organization, user } = req.orgCtx!;
    try {
      const bill = await withTransaction((db) => {
        const vendor = db.vendors.find((v) => v.id === parsed.data.vendorId && v.organizationId === organization.id);
        if (!vendor) throw new Error('Vendor not found in organization.');
        const now = new Date().toISOString();
        const refCode = nextReferenceCode(
          'INV',
          db.bills.filter((b) => b.organizationId === organization.id).map((b) => b.referenceCode)
        );
        const created = {
          id: generateId(),
          organizationId: organization.id,
          referenceCode: refCode,
          vendorId: vendor.id,
          vendorName: vendor.name,
          departmentId: parsed.data.departmentId ?? null,
          description: parsed.data.description,
          amountMinor: parsed.data.amountMinor,
          currency: organization.currency,
          billDate: parsed.data.billDate,
          dueDate: parsed.data.dueDate,
          status: 'PENDING_APPROVAL' as const,
          paymentReference: null,
          isSimulatedPayment: getRuntimeMode() !== 'production',
          createdAt: now,
          updatedAt: now,
        };
        db.bills.unshift(created);
        createApprovalRequestForTarget(db, {
          organizationId: organization.id,
          targetType: 'BILL',
          targetId: created.id,
          requesterUserId: user.id,
          title: `${vendor.name} Bill ${refCode}`,
          amountMinor: created.amountMinor,
          currency: created.currency,
        });
        appendAuditLog(db, {
          organizationId: organization.id,
          actorUserId: user.id,
          actorName: user.fullName,
          action: 'BILL_RECORDED',
          resourceType: 'BILL',
          resourceId: created.id,
          metadata: { referenceCode: refCode, amountMinor: created.amountMinor },
        });
        return created;
      });
      res.status(201).json({ bill });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to record bill.' });
    }
  });

  router.post('/bills/:id/pay', requirePerm('bills:pay'), async (req, res) => {
    const { organization, user } = req.orgCtx!;
    try {
      const bill = await withTransaction((db) => {
        const target = db.bills.find((b) => b.id === req.params.id && b.organizationId === organization.id);
        if (!target) throw new Error('Bill not found.');
        if (!['APPROVED', 'SCHEDULED', 'OVERDUE'].includes(target.status)) {
          throw new Error(`Bill must be approved before payment confirmation (current: ${target.status}).`);
        }
        const payout = executeReimbursementPayout(target.referenceCode, target.amountMinor, target.currency);
        target.status = 'PAID';
        target.paymentReference = payout.paymentReference;
        target.isSimulatedPayment = payout.isSimulated;
        target.updatedAt = new Date().toISOString();
        appendAuditLog(db, {
          organizationId: organization.id,
          actorUserId: user.id,
          actorName: user.fullName,
          action: payout.isSimulated ? 'BILL_PAID_SIMULATED' : 'BILL_PAID',
          resourceType: 'BILL',
          resourceId: target.id,
          isSimulated: payout.isSimulated,
          metadata: { paymentReference: payout.paymentReference, amountMinor: target.amountMinor },
        });
        return target;
      });
      res.json({ bill });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to settle bill.' });
    }
  });

  // ============================================================================
  // 13. POLICIES, ANALYTICS, REPORTS, INSIGHTS
  // ============================================================================
  router.get('/policies', requirePerm('policies:view'), (req, res) => {
    const db = getDb();
    const orgId = req.orgCtx!.organization.id;
    res.json({
      policies: db.policies.filter((p) => p.organizationId === orgId),
      violations: db.policyViolations
        .filter((v) => v.organizationId === orgId)
        .map((v) => ({
          ...v,
          userName: db.profiles.find((p) => p.id === v.userId)?.fullName ?? 'Unknown',
        })),
    });
  });

  router.post('/policies', requirePerm('policies:manage'), async (req, res) => {
    const parsed = CreatePolicySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid policy.' });
      return;
    }
    const { organization, user } = req.orgCtx!;
    const policy = await withTransaction((db) => {
      const created = {
        id: generateId(),
        organizationId: organization.id,
        name: parsed.data.name,
        description: parsed.data.description,
        ruleType: parsed.data.ruleType,
        thresholdMinor: parsed.data.thresholdMinor ?? null,
        targetCategory: parsed.data.targetCategory ?? null,
        targetDepartmentId: parsed.data.targetDepartmentId ?? null,
        enforcement: parsed.data.enforcement,
        active: true,
        createdAt: new Date().toISOString(),
      };
      db.policies.unshift(created);
      appendAuditLog(db, {
        organizationId: organization.id,
        actorUserId: user.id,
        actorName: user.fullName,
        action: 'POLICY_CREATED',
        resourceType: 'POLICY',
        resourceId: created.id,
        metadata: { name: created.name, enforcement: created.enforcement },
      });
      return created;
    });
    res.status(201).json({ policy });
  });

  router.patch('/policies/:id/toggle', requirePerm('policies:manage'), async (req, res) => {
    const { organization, user } = req.orgCtx!;
    const policy = await withTransaction((db) => {
      const target = db.policies.find((p) => p.id === req.params.id && p.organizationId === organization.id);
      if (!target) return null;
      target.active = !target.active;
      appendAuditLog(db, {
        organizationId: organization.id,
        actorUserId: user.id,
        actorName: user.fullName,
        action: target.active ? 'POLICY_ENABLED' : 'POLICY_DISABLED',
        resourceType: 'POLICY',
        resourceId: target.id,
      });
      return target;
    });
    if (!policy) {
      res.status(404).json({ error: 'Policy not found.' });
      return;
    }
    res.json({ policy });
  });

  router.get('/analytics', requirePerm('reports:view'), (req, res) => {
    const db = getDb();
    const period = (req.query.period as '30d' | '90d' | 'ytd' | 'all') || 'all';
    const metrics = computeDashboardMetrics(db, req.orgCtx!.organization.id, period);
    res.json(metrics);
  });

  router.get('/insights', requirePerm('reports:view'), (req, res) => {
    const db = getDb();
    const insights = computeSpendingInsights(db, req.orgCtx!.organization.id);
    res.json({ insights });
  });

  router.get('/reports', requirePerm('reports:view'), (req, res) => {
    const db = getDb();
    const type = (req.query.type as ReportType) || 'company_spend';
    const report = generateReport(db, req.orgCtx!.organization.id, type, {
      startDate: req.query.startDate as string | undefined,
      endDate: req.query.endDate as string | undefined,
      departmentId: req.query.departmentId as string | undefined,
      category: req.query.category as string | undefined,
    });
    res.json({ report });
  });

  router.get('/reports/export', requirePerm('reports:export'), (req, res) => {
    const db = getDb();
    const type = (req.query.type as ReportType) || 'company_spend';
    const report = generateReport(db, req.orgCtx!.organization.id, type, {
      startDate: req.query.startDate as string | undefined,
      endDate: req.query.endDate as string | undefined,
      departmentId: req.query.departmentId as string | undefined,
      category: req.query.category as string | undefined,
    });
    const csv = reportToCsv(report);
    const safeSlug = `${req.orgCtx!.organization.slug}-${escapeCsvCell(type).replace(/[^a-z0-9_-]/gi, '')}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}"`);
    res.send(csv);
  });

  // ============================================================================
  // 14. NOTIFICATIONS, AUDIT LOGS, INTEGRATIONS, BILLING
  // ============================================================================
  router.get('/notifications', (req, res) => {
    const db = getDb();
    const { organization, user } = req.orgCtx!;
    const items = db.notifications
      .filter((n) => n.organizationId === organization.id && n.userId === user.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const prefs = db.notificationPreferences.find(
      (p) => p.organizationId === organization.id && p.userId === user.id
    ) ?? {
      userId: user.id,
      organizationId: organization.id,
      inAppApprovals: true,
      inAppBudgets: true,
      inAppBills: true,
      inAppSecurity: true,
      emailDigestEnabled: false,
    };
    res.json({ notifications: items, preferences: prefs });
  });

  router.post('/notifications/:id/read', async (req, res) => {
    const { organization, user } = req.orgCtx!;
    await withTransaction((db) => {
      const n = db.notifications.find(
        (x) => x.id === req.params.id && x.organizationId === organization.id && x.userId === user.id
      );
      if (n) n.read = true;
    });
    res.json({ ok: true });
  });

  router.post('/notifications/read-all', async (req, res) => {
    const { organization, user } = req.orgCtx!;
    await withTransaction((db) => {
      for (const n of db.notifications) {
        if (n.organizationId === organization.id && n.userId === user.id) {
          n.read = true;
        }
      }
    });
    res.json({ ok: true });
  });

  router.put('/notifications/preferences', async (req, res) => {
    const { organization, user } = req.orgCtx!;
    const updated = await withTransaction((db) => {
      let pref = db.notificationPreferences.find(
        (p) => p.organizationId === organization.id && p.userId === user.id
      );
      if (!pref) {
        pref = {
          userId: user.id,
          organizationId: organization.id,
          inAppApprovals: true,
          inAppBudgets: true,
          inAppBills: true,
          inAppSecurity: true,
          emailDigestEnabled: false,
        };
        db.notificationPreferences.push(pref);
      }
      pref.inAppApprovals = Boolean(req.body?.inAppApprovals ?? pref.inAppApprovals);
      pref.inAppBudgets = Boolean(req.body?.inAppBudgets ?? pref.inAppBudgets);
      pref.inAppBills = Boolean(req.body?.inAppBills ?? pref.inAppBills);
      pref.inAppSecurity = Boolean(req.body?.inAppSecurity ?? pref.inAppSecurity);
      pref.emailDigestEnabled = Boolean(req.body?.emailDigestEnabled ?? pref.emailDigestEnabled);
      return pref;
    });
    res.json({ preferences: updated });
  });

  router.get('/audit-logs', requirePerm('audit:view'), (req, res) => {
    const db = getDb();
    const orgId = req.orgCtx!.organization.id;
    const actionFilter = String(req.query.action || 'ALL');
    const logs = db.auditLogs
      .filter((a) => a.organizationId === orgId)
      .filter((a) => actionFilter === 'ALL' || a.action.includes(actionFilter))
      .slice(0, 200);
    res.json({ auditLogs: logs });
  });

  router.get('/integrations', requirePerm('integrations:manage'), (_req, res) => {
    res.json({ providers: getProviderStatuses() });
  });

  router.get('/billing/plan', requirePerm('billing:manage'), (req, res) => {
    const db = getDb();
    const { organization } = req.orgCtx!;
    const activeMembers = db.organizationMembers.filter(
      (m) => m.organizationId === organization.id && m.status === 'ACTIVE'
    ).length;
    const activeWorkflows = db.approvalWorkflows.filter(
      (w) => w.organizationId === organization.id && w.active
    ).length;
    const storageBytes = db.expenseAttachments
      .filter((a) => a.organizationId === organization.id)
      .reduce((s, a) => s + a.sizeBytes, 0);

    res.json({
      currentTier: organization.subscriptionTier,
      plans: Object.values(SUBSCRIPTION_PLANS),
      usage: {
        activeMembers,
        activeWorkflows,
        storageMb: Math.round((storageBytes / (1024 * 1024)) * 100) / 100,
      },
      billingProviderConfigured: Boolean(process.env.PAYMENT_PROVIDER_API_KEY?.trim()),
    });
  });

  router.patch('/billing/plan', requirePerm('billing:manage'), async (req, res) => {
    const tier = String(req.body?.tier || '') as SubscriptionTier;
    if (!SUBSCRIPTION_PLANS[tier]) {
      res.status(400).json({ error: 'Invalid subscription tier.' });
      return;
    }
    if (getRuntimeMode() === 'production' && !process.env.PAYMENT_PROVIDER_API_KEY?.trim()) {
      res.status(503).json({ error: 'Billing provider required to change subscription in production.' });
      return;
    }
    const { organization, user } = req.orgCtx!;
    const updated = await withTransaction((db) => {
      const org = db.organizations.find((o) => o.id === organization.id)!;
      const prevTier = org.subscriptionTier;
      org.subscriptionTier = tier;
      org.updatedAt = new Date().toISOString();
      appendAuditLog(db, {
        organizationId: organization.id,
        actorUserId: user.id,
        actorName: user.fullName,
        action: 'SUBSCRIPTION_TIER_UPDATED_SIMULATED',
        resourceType: 'ORGANIZATION',
        resourceId: organization.id,
        isSimulated: true,
        metadata: { previousTier: prevTier, newTier: tier },
      });
      return org;
    });
    res.json({ organization: updated });
  });

  return router;
}

// Separate public-facing signed-token endpoint for short-lived receipt preview/download
export function createSignedReceiptRouter() {
  const router = express.Router();
  router.get('/receipt-file/:id', (req, res) => {
    const token = String(req.query.token || '');
    const payload = verifyReceiptAccessToken(token);
    if (!payload || payload.attachmentId !== req.params.id) {
      res.status(403).json({ error: 'Invalid or expired signed receipt URL.' });
      return;
    }
    const db = getDb();
    const att = db.expenseAttachments.find(
      (a) => a.id === payload.attachmentId && a.organizationId === payload.organizationId
    );
    if (!att) {
      res.status(404).json({ error: 'Receipt not found.' });
      return;
    }
    const fileBuf = readReceiptBinary(att.storageKey);
    if (!fileBuf) {
      res.status(404).json({ error: 'Receipt binary missing from private vault.' });
      return;
    }
    res.setHeader('Content-Type', att.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${att.fileName}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(fileBuf);
  });
  return router;
}
