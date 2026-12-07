import React, { useEffect, useState } from 'react';
import { Bell, Building2, Check, KeyRound, Plug, RefreshCw, ShieldCheck } from 'lucide-react';
import type { NavRoute } from '../../config/navigation.ts';
import type { PlanEntitlements, SubscriptionTier } from '../../config/plans.ts';
import { ROLE_DESCRIPTIONS, ROLE_LABELS, type RoleCode } from '../../config/rbac.ts';
import { formatDateTime, minorToMajorInput, parseMajorToMinor } from '../../lib/formatting/money.ts';
import type {
  AuditLog,
  ExpenseCategory,
  IntegrationConnection,
  NotificationItem,
  NotificationPreference,
  OrganizationSettings,
} from '../../types/domain.ts';
import {
  Button,
  EmptyState,
  FormField,
  Modal,
  PageHeader,
  StatusLabel,
  Surface,
  TableSkeleton,
  inputClass,
} from '../../components/ui/Primitives.tsx';
import { useAuth } from '../auth/AuthContext.tsx';

export function OrgSettingsView() {
  const { activeOrg, api, notify, refreshSession } = useAuth();
  const [settings, setSettings] = useState<OrganizationSettings | null>(null);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [name, setName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [countryCode, setCountryCode] = useState('US');
  const [currency, setCurrency] = useState('USD');
  const [locale, setLocale] = useState('en-US');
  const [timezone, setTimezone] = useState('America/New_York');
  const [fiscalMonth, setFiscalMonth] = useState('1');
  const [allowSelfApproval, setAllowSelfApproval] = useState(false);
  const [receiptThreshold, setReceiptThreshold] = useState('25.00');
  const [termsDays, setTermsDays] = useState('30');
  const [taxRegion, setTaxRegion] = useState('US-NY');

  const [newCatName, setNewCatName] = useState('');
  const [newCatGl, setNewCatGl] = useState('6800');
  const [createOrgOpen, setCreateOrgOpen] = useState(false);
  const [childOrgName, setChildOrgName] = useState('');
  const [childOrgLegal, setChildOrgLegal] = useState('');
  const [childOrgCountry, setChildOrgCountry] = useState('GB');
  const [childOrgCurrency, setChildOrgCurrency] = useState('GBP');

  async function loadCurrent() {
    const res = await api.get<{
      organization: NonNullable<typeof activeOrg>;
      settings: OrganizationSettings;
      categories: ExpenseCategory[];
    }>('/organizations/current');
    setSettings(res.settings);
    setCategories(res.categories);
    setName(res.organization.name);
    setLegalName(res.organization.legalName);
    setCountryCode(res.organization.countryCode);
    setCurrency(res.organization.currency);
    setLocale(res.organization.locale);
    setTimezone(res.organization.timezone);
    setFiscalMonth(String(res.organization.fiscalYearStartMonth));
    setAllowSelfApproval(res.settings.allowSelfApproval);
    setReceiptThreshold(minorToMajorInput(res.settings.requireReceiptAboveMinor, res.organization.currency));
    setTermsDays(String(res.settings.defaultPaymentTermsDays));
    setTaxRegion(res.settings.taxRegionCode);
  }

  useEffect(() => {
    if (activeOrg) loadCurrent().catch(() => undefined);
  }, [activeOrg]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.patch('/organizations/settings', {
        name,
        legalName,
        countryCode,
        currency,
        locale,
        timezone,
        fiscalYearStartMonth: Number(fiscalMonth),
        allowSelfApproval,
        requireReceiptAboveMinor: parseMajorToMinor(receiptThreshold, currency),
        defaultPaymentTermsDays: Number(termsDays),
        taxRegionCode: taxRegion,
      });
      notify('success', 'Organization settings saved.');
      await refreshSession();
      await loadCurrent();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Save failed.');
    }
  }

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.post('/organizations/categories', { name: newCatName, glCode: newCatGl });
      setNewCatName('');
      notify('success', 'Expense category added.');
      await loadCurrent();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to add category.');
    }
  }

  async function handleCreateOrg(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.post('/organizations', {
        name: childOrgName,
        legalName: childOrgLegal || childOrgName,
        countryCode: childOrgCountry,
        currency: childOrgCurrency,
        locale: childOrgCountry === 'DE' ? 'de-DE' : childOrgCountry === 'GB' ? 'en-GB' : 'en-US',
        timezone: childOrgCountry === 'DE' ? 'Europe/Berlin' : childOrgCountry === 'GB' ? 'Europe/London' : 'America/New_York',
      });
      notify('success', 'New isolated tenant organization created. Use the switcher in the sidebar to open it.');
      setCreateOrgOpen(false);
      setChildOrgName('');
      setChildOrgLegal('');
      await refreshSession();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create organization.');
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Organization Settings"
        subtitle="Entity localization, fiscal calendar, financial controls, and GL categories"
        actions={
          <Button variant="secondary" onClick={() => setCreateOrgOpen(true)}>
            <Building2 className="w-4 h-4" />
            <span>New Tenant Entity</span>
          </Button>
        }
      />

      {!settings ? (
        <TableSkeleton rows={5} cols={2} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <Surface className="lg:col-span-7 p-6">
            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label="Display Name">
                  <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
                </FormField>
                <FormField label="Registered Legal Name">
                  <input type="text" required value={legalName} onChange={(e) => setLegalName(e.target.value)} className={inputClass} />
                </FormField>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <FormField label="Country (ISO)">
                  <input type="text" maxLength={2} required value={countryCode} onChange={(e) => setCountryCode(e.target.value.toUpperCase())} className={inputClass} />
                </FormField>
                <FormField label="Currency (ISO)">
                  <select value={currency} onChange={(e) => setCurrency(e.target.value)} className={inputClass}>
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                    <option value="GBP">GBP</option>
                    <option value="CAD">CAD</option>
                    <option value="CHF">CHF</option>
                  </select>
                </FormField>
                <FormField label="Locale">
                  <input type="text" required value={locale} onChange={(e) => setLocale(e.target.value)} className={inputClass} />
                </FormField>
                <FormField label="Fiscal Start Month">
                  <input type="number" min={1} max={12} required value={fiscalMonth} onChange={(e) => setFiscalMonth(e.target.value)} className={inputClass} />
                </FormField>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <FormField label="Timezone">
                  <input type="text" required value={timezone} onChange={(e) => setTimezone(e.target.value)} className={inputClass} />
                </FormField>
                <FormField label={`Receipt Threshold (${currency})`}>
                  <input type="number" step="0.01" min="0" value={receiptThreshold} onChange={(e) => setReceiptThreshold(e.target.value)} className={inputClass} />
                </FormField>
                <FormField label="Tax Region Code">
                  <input type="text" required value={taxRegion} onChange={(e) => setTaxRegion(e.target.value)} className={inputClass} />
                </FormField>
              </div>
              <div className="flex items-center justify-between p-3 border border-slate-200 rounded-lg bg-slate-50/70">
                <div>
                  <div className="text-xs font-semibold text-slate-900">Allow Self-Approval</div>
                  <div className="text-[11px] text-slate-500">Recommended OFF for segregation of duties</div>
                </div>
                <input type="checkbox" checked={allowSelfApproval} onChange={(e) => setAllowSelfApproval(e.target.checked)} />
              </div>
              <div className="flex justify-end">
                <Button type="submit">Save Organization Settings</Button>
              </div>
            </form>
          </Surface>

          <Surface className="lg:col-span-5 p-6 space-y-4">
            <h2 className="font-display text-sm font-semibold text-slate-900">GL Expense Categories</h2>
            <form onSubmit={handleAddCategory} className="flex gap-2">
              <input
                type="text"
                required
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="New category"
                className={inputClass}
              />
              <input
                type="text"
                required
                value={newCatGl}
                onChange={(e) => setNewCatGl(e.target.value)}
                placeholder="GL"
                className="w-20 px-2.5 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
              <Button type="submit" size="sm">Add</Button>
            </form>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-72 overflow-y-auto text-xs">
              {categories.map((c) => (
                <div key={c.id} className="px-3 py-2 flex items-center justify-between">
                  <span className="font-medium text-slate-800">{c.name}</span>
                  <span className="font-mono text-slate-500">GL {c.glCode}</span>
                </div>
              ))}
            </div>
          </Surface>
        </div>
      )}

      <Modal open={createOrgOpen} onClose={() => setCreateOrgOpen(false)} title="Create Additional Tenant Entity">
        <form onSubmit={handleCreateOrg} className="space-y-4">
          <FormField label="Entity Display Name">
            <input type="text" required value={childOrgName} onChange={(e) => setChildOrgName(e.target.value)} className={inputClass} placeholder="e.g. Acme UK Holdings Ltd" />
          </FormField>
          <FormField label="Registered Legal Name">
            <input type="text" value={childOrgLegal} onChange={(e) => setChildOrgLegal(e.target.value)} className={inputClass} />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Country">
              <select value={childOrgCountry} onChange={(e) => setChildOrgCountry(e.target.value)} className={inputClass}>
                <option value="GB">United Kingdom (GB)</option>
                <option value="US">United States (US)</option>
                <option value="DE">Germany (DE)</option>
              </select>
            </FormField>
            <FormField label="Currency">
              <select value={childOrgCurrency} onChange={(e) => setChildOrgCurrency(e.target.value)} className={inputClass}>
                <option value="GBP">GBP</option>
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
              </select>
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setCreateOrgOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create Entity</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function IntegrationsView() {
  const { api, notify } = useAuth();
  const [providers, setProviders] = useState<IntegrationConnection[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .get<{ providers: IntegrationConnection[] }>('/integrations')
      .then((res) => setProviders(res.providers))
      .catch((err) => notify('error', err instanceof Error ? err.message : 'Failed to load integrations.'))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Integrations & External Adapters"
        subtitle="Honest connection status for database, card issuing, payouts, ERP, OCR, and email providers"
      />
      {loading ? (
        <TableSkeleton rows={5} cols={3} />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {providers.map((p) => (
            <Surface key={p.providerKey} className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Plug className="w-4 h-4 text-[#0F5132]" />
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900">{p.displayName}</h3>
                    <div className="text-[11px] text-slate-500">{p.category}</div>
                  </div>
                </div>
                <StatusLabel status={p.status} />
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">{p.description}</p>
              <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                Required env vars: <span className="font-mono text-slate-700">{p.requiredEnvVars.join(', ')}</span>
              </div>
            </Surface>
          ))}
        </div>
      )}
    </div>
  );
}

export function NotificationsView() {
  const { activeOrg, api, notify, setActiveRoute } = useAuth();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [prefs, setPrefs] = useState<NotificationPreference | null>(null);
  const [loading, setLoading] = useState(true);

  const locale = activeOrg?.locale ?? 'en-US';

  async function loadData() {
    if (!activeOrg) return;
    setLoading(true);
    try {
      const res = await api.get<{ notifications: NotificationItem[]; preferences: NotificationPreference }>('/notifications');
      setNotifications(res.notifications);
      setPrefs(res.preferences);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load notifications.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [activeOrg]);

  async function markRead(id: string) {
    await api.post(`/notifications/${id}/read`);
    await loadData();
  }

  async function markAllRead() {
    await api.post('/notifications/read-all');
    notify('success', 'All notifications marked as read.');
    await loadData();
  }

  async function togglePref(key: keyof Omit<NotificationPreference, 'userId' | 'organizationId'>) {
    if (!prefs) return;
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    await api.put('/notifications/preferences', next);
    notify('success', 'Notification preference saved.');
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        subtitle="Real-time operational alerts for approvals, budget thresholds, bills, and reimbursements"
        actions={
          notifications.some((n) => !n.read) && (
            <Button variant="secondary" onClick={markAllRead}>
              <Check className="w-4 h-4" />
              <span>Mark All Read</span>
            </Button>
          )
        }
      />

      {loading ? (
        <TableSkeleton rows={4} cols={2} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <Surface className="lg:col-span-8 divide-y divide-slate-100 overflow-hidden">
            {notifications.length === 0 ? (
              <div className="p-8">
                <EmptyState title="No notifications" description="Alerts about approvals, budgets, and overdue bills appear here." />
              </div>
            ) : (
              notifications.map((n) => (
                <div key={n.id} className={`p-4 flex items-start justify-between gap-4 ${n.read ? 'bg-white' : 'bg-emerald-50/40'}`}>
                  <div>
                    <div className="flex items-center gap-2 text-xs">
                      <Bell className="w-3.5 h-3.5 text-[#0F5132]" />
                      <span className="font-semibold text-slate-900">{n.title}</span>
                      {!n.read && <span className="text-[11px] font-semibold text-[#0F5132]">· Unread</span>}
                    </div>
                    <p className="mt-1 text-xs text-slate-600">{n.message}</p>
                    <div className="mt-1.5 text-[11px] text-slate-400">{formatDateTime(n.createdAt, locale)}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button size="sm" variant="secondary" onClick={() => setActiveRoute(n.targetRoute as NavRoute)}>
                      Open
                    </Button>
                    {!n.read && (
                      <Button size="sm" variant="ghost" onClick={() => markRead(n.id)}>
                        Mark Read
                      </Button>
                    )}
                  </div>
                </div>
              ))
            )}
          </Surface>

          {prefs && (
            <Surface className="lg:col-span-4 p-5 space-y-3 h-fit">
              <h2 className="font-display text-sm font-semibold text-slate-900">Alert Preferences</h2>
              {(
                [
                  ['inAppApprovals', 'Approval Decisions & Requests'],
                  ['inAppBudgets', 'Budget Threshold Alerts (75/90/100%)'],
                  ['inAppBills', 'Accounts Payable Due Dates'],
                  ['inAppSecurity', 'Security & Role Events'],
                  ['emailDigestEnabled', 'Email Digest (requires Resend)'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center justify-between py-2 border-b border-slate-100 last:border-0 text-xs cursor-pointer">
                  <span className="text-slate-700">{label}</span>
                  <input type="checkbox" checked={prefs[key]} onChange={() => togglePref(key)} />
                </label>
              ))}
            </Surface>
          )}
        </div>
      )}
    </div>
  );
}

export function SecurityView() {
  const { mode, user, activeMember, api, notify, refreshSession } = useAuth();
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [title, setTitle] = useState(user?.title ?? '');
  const [mfaEnabled, setMfaEnabled] = useState(Boolean(user?.mfaEnabled));
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.patch('/auth/profile', { fullName, title, mfaEnabled });
      notify('success', 'Security profile updated.');
      await refreshSession();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Update failed.');
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.post('/auth/change-password', { currentPassword, newPassword });
      notify('success', 'Password rotated successfully.');
      setCurrentPassword('');
      setNewPassword('');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Password change failed.');
    }
  }

  async function handleResetDemo() {
    try {
      await api.post('/system/reset-demo');
      notify('success', 'Demo dataset reset to clean baseline.');
      await refreshSession();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Reset failed.');
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Security & Access Controls"
        subtitle="Session security, password rotation, MFA readiness, and RBAC permission boundaries"
        actions={
          mode !== 'production' && (
            <Button variant="secondary" onClick={handleResetDemo}>
              <RefreshCw className="w-4 h-4" />
              <span>Reset Demo Data</span>
            </Button>
          )
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Surface className="lg:col-span-6 p-6 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#0F5132]" />
            <h2 className="font-display text-sm font-semibold text-slate-900">Profile & Multi-Factor Readiness</h2>
          </div>
          <form onSubmit={saveProfile} className="space-y-3">
            <FormField label="Full Name">
              <input type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} className={inputClass} />
            </FormField>
            <FormField label="Role Title">
              <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} />
            </FormField>
            <label className="flex items-center justify-between p-3 border border-slate-200 rounded-lg text-xs cursor-pointer">
              <div>
                <div className="font-semibold text-slate-900">Enforce TOTP MFA Policy Flag</div>
                <div className="text-slate-500">Enforced via Supabase Auth MFA factors when connected</div>
              </div>
              <input type="checkbox" checked={mfaEnabled} onChange={(e) => setMfaEnabled(e.target.checked)} />
            </label>
            <Button type="submit">Update Profile</Button>
          </form>
        </Surface>

        <Surface className="lg:col-span-6 p-6 space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#0F5132]" />
            <h2 className="font-display text-sm font-semibold text-slate-900">Rotate Account Password</h2>
          </div>
          <form onSubmit={changePassword} className="space-y-3">
            <FormField label="Current Password">
              <input type="password" required value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className={inputClass} />
            </FormField>
            <FormField label="New Password (min 8 chars)">
              <input type="password" required minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className={inputClass} />
            </FormField>
            <Button type="submit" variant="secondary">Update Password</Button>
          </form>
        </Surface>
      </div>

      <Surface className="p-6">
        <h2 className="font-display text-sm font-semibold text-slate-900 mb-3">
          Tenant Role Matrix (Active Role: {activeMember ? ROLE_LABELS[activeMember.role] : '—'})
        </h2>
        <div className="divide-y divide-slate-100 text-xs">
          {(Object.keys(ROLE_LABELS) as RoleCode[]).map((r) => (
            <div key={r} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="font-semibold text-slate-900 w-44 shrink-0">{ROLE_LABELS[r]}</span>
              <span className="text-slate-600 flex-1">{ROLE_DESCRIPTIONS[r]}</span>
            </div>
          ))}
        </div>
      </Surface>
    </div>
  );
}

export function AuditLogsView() {
  const { activeOrg, api, notify } = useAuth();
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [filter, setFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);

  const locale = activeOrg?.locale ?? 'en-US';

  useEffect(() => {
    if (!activeOrg) return;
    setLoading(true);
    api
      .get<{ auditLogs: AuditLog[] }>(`/audit-logs?action=${encodeURIComponent(filter)}`)
      .then((res) => setLogs(res.auditLogs))
      .catch((err) => notify('error', err instanceof Error ? err.message : 'Failed to load audit logs.'))
      .finally(() => setLoading(false));
  }, [activeOrg, filter]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Audit Logs"
        subtitle="Immutable chronological record of sensitive financial, approval, and security actions"
        actions={
          <select value={filter} onChange={(e) => setFilter(e.target.value)} className={inputClass} aria-label="Filter action">
            <option value="ALL">All Actions</option>
            <option value="EXPENSE">Expense Actions</option>
            <option value="APPROVAL">Approval Decisions</option>
            <option value="REIMBURSEMENT">Reimbursements</option>
            <option value="CARD">Card Controls</option>
            <option value="POLICY">Policy Changes</option>
            <option value="MEMBER">Role & Member Changes</option>
          </select>
        }
      />
      {loading ? (
        <TableSkeleton rows={6} cols={5} />
      ) : logs.length === 0 ? (
        <EmptyState title="No audit events" description="Actions within this organization will be recorded here." />
      ) : (
        <Surface className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Actor</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Resource</th>
                  <th className="py-3 px-4">Metadata</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-slate-500 whitespace-nowrap">
                      {formatDateTime(log.createdAt, locale)}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">{log.actorName}</td>
                    <td className="py-3 px-4 font-mono text-slate-800 whitespace-nowrap">
                      {log.action}
                      {log.isSimulated && <span className="block text-[10px] text-amber-700 font-sans">Simulated Action</span>}
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                      {log.resourceType} · <span className="font-mono">{log.resourceId.slice(0, 8)}</span>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-500 max-w-xs truncate">
                      {JSON.stringify(log.metadata)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Surface>
      )}
    </div>
  );
}

export function BillingSubscriptionView() {
  const { activeOrg, mode, api, notify, refreshSession } = useAuth();
  const [data, setData] = useState<{
    currentTier: SubscriptionTier;
    plans: PlanEntitlements[];
    usage: { activeMembers: number; activeWorkflows: number; storageMb: number };
    billingProviderConfigured: boolean;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  async function loadPlan() {
    if (!activeOrg) return;
    setLoading(true);
    try {
      const res = await api.get<typeof data>('/billing/plan');
      setData(res);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load billing details.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPlan();
  }, [activeOrg]);

  async function switchTier(tier: SubscriptionTier) {
    try {
      await api.patch('/billing/plan', { tier });
      notify('success', `Subscription tier switched to ${tier} (dev preview).`);
      await refreshSession();
      await loadPlan();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to switch tier.');
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Billing & Subscription"
        subtitle="Centralized SaaS entitlements, seat utilization, and plan tiers"
      />

      {loading || !data ? (
        <TableSkeleton rows={4} cols={4} />
      ) : (
        <>
          <Surface className="p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="flex flex-wrap items-center gap-6">
              <div>
                <span className="text-slate-500">Current Tier:</span>{' '}
                <strong className="text-slate-900">{data.currentTier}</strong>
              </div>
              <div className="font-mono tabular-nums">
                Active Members: <strong>{data.usage.activeMembers}</strong>
              </div>
              <div className="font-mono tabular-nums">
                Active Workflows: <strong>{data.usage.activeWorkflows}</strong>
              </div>
              <div className="font-mono tabular-nums">
                Receipt Storage: <strong>{data.usage.storageMb} MB</strong>
              </div>
            </div>
            <span className="text-slate-500">
              {data.billingProviderConfigured
                ? 'Billing provider connected'
                : mode === 'production'
                  ? 'Billing provider unconfigured'
                  : 'Simulated billing preview (no real charges)'}
            </span>
          </Surface>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {data.plans.map((plan) => {
              const isCurrent = plan.tier === data.currentTier;
              return (
                <Surface
                  key={plan.tier}
                  className={`p-5 flex flex-col justify-between gap-4 ${
                    isCurrent ? 'border-[#0F5132] ring-1 ring-[#0F5132]/20' : ''
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-base font-semibold text-slate-900">{plan.name}</h3>
                      {isCurrent && <StatusLabel status="ACTIVE" />}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">{plan.audience}</p>
                    <div className="mt-3 font-mono tabular-nums text-2xl font-semibold text-slate-900">
                      {plan.monthlyPriceUsd === null ? 'Custom' : `$${plan.monthlyPriceUsd}`}
                      {plan.monthlyPriceUsd !== null && <span className="text-xs font-sans font-normal text-slate-500"> / mo</span>}
                    </div>
                    <div className="mt-4 pt-3 border-t border-slate-100 space-y-1.5 text-xs text-slate-600">
                      <div className="flex justify-between">
                        <span>Max Members</span>
                        <span className="font-mono tabular-nums font-medium text-slate-900">{plan.maxMembers}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Approval Workflows</span>
                        <span className="font-mono tabular-nums font-medium text-slate-900">{plan.maxWorkflows}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Storage Limit</span>
                        <span className="font-mono tabular-nums font-medium text-slate-900">{plan.storageLimitMb} MB</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Audit Retention</span>
                        <span className="font-mono tabular-nums font-medium text-slate-900">{plan.auditRetentionDays}d</span>
                      </div>
                    </div>
                  </div>
                  <Button
                    variant={isCurrent ? 'secondary' : 'primary'}
                    disabled={isCurrent}
                    onClick={() => switchTier(plan.tier)}
                  >
                    {isCurrent ? 'Current Plan' : mode === 'production' ? 'Select Plan' : 'Preview Tier (Dev)'}
                  </Button>
                </Surface>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
