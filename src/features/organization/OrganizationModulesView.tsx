import React, { useEffect, useState } from 'react';
import { Plus, ShieldAlert, UserPlus } from 'lucide-react';
import { ROLE_LABELS, type RoleCode } from '../../config/rbac.ts';
import { formatDate, formatMoney, parseMajorToMinor } from '../../lib/formatting/money.ts';
import type { CostCenter, Department, Invitation, MemberWithProfile, Policy, PolicyViolation, Team } from '../../types/domain.ts';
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

export function EmployeesView() {
  const { activeOrg, can, api, notify } = useAuth();
  const [members, setMembers] = useState<MemberWithProfile[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<RoleCode>('EMPLOYEE');
  const [inviteDept, setInviteDept] = useState('');

  const locale = activeOrg?.locale ?? 'en-US';

  async function loadData() {
    if (!activeOrg) return;
    setLoading(true);
    try {
      const [memRes, deptRes] = await Promise.all([
        api.get<{ members: MemberWithProfile[]; invitations: Invitation[] }>('/members'),
        api.get<{ departments: Department[] }>('/departments'),
      ]);
      setMembers(memRes.members);
      setInvitations(memRes.invitations);
      setDepartments(deptRes.departments);
      if (deptRes.departments[0] && !inviteDept) setInviteDept(deptRes.departments[0].id);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load members.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [activeOrg]);

  async function handleRoleChange(memberId: string, role: RoleCode) {
    try {
      await api.patch(`/members/${memberId}/role`, { role });
      notify('success', 'Member role updated.');
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Role update failed.');
    }
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.post('/invitations', {
        email: inviteEmail,
        role: inviteRole,
        departmentId: inviteDept || null,
      });
      notify('success', `Invitation token created for ${inviteEmail}.`);
      setInviteOpen(false);
      setInviteEmail('');
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to send invitation.');
    }
  }

  async function handleRevoke(id: string) {
    try {
      await api.post(`/invitations/${id}/revoke`);
      notify('info', 'Invitation revoked.');
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Revoke failed.');
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Employees & Roles"
        subtitle="Manage organization members, RBAC roles, and onboarding invitations"
        actions={
          can('members:manage') && (
            <Button onClick={() => setInviteOpen(true)}>
              <UserPlus className="w-4 h-4" />
              <span>Invite Employee</span>
            </Button>
          )
        }
      />

      {loading ? (
        <TableSkeleton rows={5} cols={4} />
      ) : (
        <>
          <Surface className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                    <th className="py-3 px-4">Employee</th>
                    <th className="py-3 px-4">Title & Department</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Joined</th>
                    <th className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {members.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{m.fullName}</div>
                        <div className="text-slate-500">{m.email}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-700">
                        <div>{m.title || '—'}</div>
                        <div className="text-slate-500">
                          {departments.find((d) => d.id === m.departmentId)?.name ?? 'General'}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        {can('members:manage') ? (
                          <select
                            value={m.role}
                            onChange={(e) => handleRoleChange(m.id, e.target.value as RoleCode)}
                            className="px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-md"
                            aria-label={`Role for ${m.fullName}`}
                          >
                            {(Object.keys(ROLE_LABELS) as RoleCode[]).map((r) => (
                              <option key={r} value={r}>
                                {ROLE_LABELS[r]}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="font-medium text-slate-800">{ROLE_LABELS[m.role]}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-500 whitespace-nowrap">{formatDate(m.joinedAt, locale)}</td>
                      <td className="py-3 px-4">
                        <StatusLabel status={m.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Surface>

          {invitations.length > 0 && (
            <Surface className="overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200">
                <h2 className="font-display text-sm font-semibold text-slate-900">Onboarding Invitations</h2>
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {invitations.map((inv) => (
                  <div key={inv.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <span className="font-medium text-slate-900">{inv.email}</span> · {ROLE_LABELS[inv.role]}
                      <div className="font-mono text-[11px] text-slate-500 mt-0.5">Token: {inv.token}</div>
                    </div>
                    <div className="flex items-center gap-3">
                      <StatusLabel status={inv.status} />
                      {inv.status === 'PENDING' && can('members:manage') && (
                        <Button size="sm" variant="secondary" onClick={() => handleRevoke(inv.id)}>
                          Revoke
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </Surface>
          )}
        </>
      )}

      <Modal open={inviteOpen} onClose={() => setInviteOpen(false)} title="Invite Employee">
        <form onSubmit={handleInvite} className="space-y-4">
          <FormField label="Work Email">
            <input type="email" required value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} className={inputClass} placeholder="colleague@company.com" />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Assigned Role">
              <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as RoleCode)} className={inputClass}>
                {(Object.keys(ROLE_LABELS) as RoleCode[]).map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Department">
              <select value={inviteDept} onChange={(e) => setInviteDept(e.target.value)} className={inputClass}>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setInviteOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Generate Invitation</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function OrgStructureView({ section }: { section: 'departments' | 'teams' | 'cost-centers' }) {
  const { activeOrg, can, api, notify } = useAuth();
  const [departments, setDepartments] = useState<Department[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [costCenters, setCostCenters] = useState<CostCenter[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [parentDeptId, setParentDeptId] = useState('');
  const [description, setDescription] = useState('');

  async function loadData() {
    if (!activeOrg) return;
    setLoading(true);
    try {
      const res = await api.get<{ departments: Department[]; teams: Team[]; costCenters: CostCenter[] }>('/departments');
      setDepartments(res.departments);
      setTeams(res.teams);
      setCostCenters(res.costCenters);
      if (res.departments[0] && !parentDeptId) setParentDeptId(res.departments[0].id);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load organization structure.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [activeOrg, section]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (section === 'departments') {
        await api.post('/departments', { name, code });
      } else if (section === 'teams') {
        await api.post('/teams', { name, departmentId: parentDeptId });
      } else {
        await api.post('/cost-centers', { name, code, description });
      }
      notify('success', 'Record added.');
      setOpen(false);
      setName('');
      setCode('');
      setDescription('');
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Creation failed.');
    }
  }

  const title =
    section === 'departments' ? 'Departments' : section === 'teams' ? 'Teams' : 'Cost Centers';

  return (
    <div className="space-y-5">
      <PageHeader
        title={title}
        subtitle={`Organizational hierarchy and GL coding for ${activeOrg?.name ?? ''}`}
        actions={
          can('organization:manage') && (
            <Button onClick={() => setOpen(true)}>
              <Plus className="w-4 h-4" />
              <span>Add {section === 'departments' ? 'Department' : section === 'teams' ? 'Team' : 'Cost Center'}</span>
            </Button>
          )
        }
      />

      {loading ? (
        <TableSkeleton rows={4} cols={3} />
      ) : (
        <Surface className="overflow-hidden">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                <th className="py-3 px-4">Code / Parent</th>
                <th className="py-3 px-4">Name</th>
                <th className="py-3 px-4">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {section === 'departments' &&
                departments.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-slate-600">{d.code}</td>
                    <td className="py-3 px-4 font-medium text-slate-900">{d.name}</td>
                    <td className="py-3 px-4 text-slate-500">
                      {teams.filter((t) => t.departmentId === d.id).length} teams
                    </td>
                  </tr>
                ))}
              {section === 'teams' &&
                teams.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 text-slate-600">
                      {departments.find((d) => d.id === t.departmentId)?.name ?? '—'}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900">{t.name}</td>
                    <td className="py-3 px-4 text-slate-500">Active operational squad</td>
                  </tr>
                ))}
              {section === 'cost-centers' &&
                costCenters.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-slate-600">{c.code}</td>
                    <td className="py-3 px-4 font-medium text-slate-900">{c.name}</td>
                    <td className="py-3 px-4 text-slate-500">{c.description || '—'}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </Surface>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title={`New ${title.slice(0, -1)}`}>
        <form onSubmit={handleCreate} className="space-y-4">
          <FormField label="Name">
            <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
          </FormField>
          {(section === 'departments' || section === 'cost-centers') && (
            <FormField label="Code">
              <input type="text" required value={code} onChange={(e) => setCode(e.target.value)} className={inputClass} placeholder={section === 'departments' ? 'ENG' : 'CC-7010'} />
            </FormField>
          )}
          {section === 'teams' && (
            <FormField label="Department">
              <select value={parentDeptId} onChange={(e) => setParentDeptId(e.target.value)} className={inputClass}>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </FormField>
          )}
          {section === 'cost-centers' && (
            <FormField label="Description">
              <input type="text" value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass} />
            </FormField>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function PoliciesView() {
  const { activeOrg, can, api, notify } = useAuth();
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [violations, setViolations] = useState<Array<PolicyViolation & { userName: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [ruleType, setRuleType] = useState<Policy['ruleType']>('MAX_EXPENSE_AMOUNT');
  const [thresholdInput, setThresholdInput] = useState('500');
  const [targetCategory, setTargetCategory] = useState('Meals');
  const [enforcement, setEnforcement] = useState<'WARN' | 'BLOCK'>('WARN');

  const currency = activeOrg?.currency ?? 'USD';
  const locale = activeOrg?.locale ?? 'en-US';

  async function loadData() {
    if (!activeOrg) return;
    setLoading(true);
    try {
      const res = await api.get<{ policies: Policy[]; violations: Array<PolicyViolation & { userName: string }> }>('/policies');
      setPolicies(res.policies);
      setViolations(res.violations);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load policies.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [activeOrg]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.post('/policies', {
        name,
        description,
        ruleType,
        thresholdMinor: ruleType === 'RESTRICTED_CATEGORY' ? null : parseMajorToMinor(thresholdInput, currency),
        targetCategory: ruleType === 'CATEGORY_LIMIT' || ruleType === 'RESTRICTED_CATEGORY' ? targetCategory : null,
        enforcement,
      });
      notify('success', 'Spending policy rule created and enforced on server.');
      setOpen(false);
      setName('');
      setDescription('');
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to create policy.');
    }
  }

  async function togglePolicy(id: string) {
    try {
      await api.patch(`/policies/${id}/toggle`);
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Toggle failed.');
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Policies & Financial Controls"
        subtitle="Server-enforced spending ceilings, receipt thresholds, and recorded policy violations"
        actions={
          can('policies:manage') && (
            <Button onClick={() => setOpen(true)}>
              <Plus className="w-4 h-4" />
              <span>Add Policy Rule</span>
            </Button>
          )
        }
      />

      {loading ? (
        <TableSkeleton rows={4} cols={4} />
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {policies.map((p) => (
              <Surface key={p.id} className="p-5 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-display text-sm font-semibold text-slate-900">{p.name}</h3>
                    <StatusLabel status={p.enforcement} />
                  </div>
                  <p className="mt-1 text-xs text-slate-600">{p.description}</p>
                  <div className="mt-2 text-[11px] text-slate-500">
                    Rule: {p.ruleType.replace(/_/g, ' ')}
                    {p.thresholdMinor !== null && ` · Threshold: ${formatMoney(p.thresholdMinor, currency, locale)}`}
                    {p.targetCategory && ` · Category: ${p.targetCategory}`}
                  </div>
                </div>
                {can('policies:manage') && (
                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                    <StatusLabel status={p.active ? 'ACTIVE' : 'DISABLED'} />
                    <Button size="sm" variant="secondary" onClick={() => togglePolicy(p.id)}>
                      {p.active ? 'Disable Rule' : 'Enable Rule'}
                    </Button>
                  </div>
                )}
              </Surface>
            ))}
          </div>

          <Surface className="overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-700" />
              <h2 className="font-display text-sm font-semibold text-slate-900">Recorded Policy Violations</h2>
            </div>
            {violations.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">No policy violations logged.</div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                    <th className="py-2.5 px-4">Expense Ref</th>
                    <th className="py-2.5 px-4">Employee</th>
                    <th className="py-2.5 px-4">Policy & Message</th>
                    <th className="py-2.5 px-4">Severity</th>
                    <th className="py-2.5 px-4">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {violations.map((v) => (
                    <tr key={v.id}>
                      <td className="py-2.5 px-4 font-mono text-slate-700">{v.expenseRef}</td>
                      <td className="py-2.5 px-4 text-slate-800">{v.userName}</td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{v.policyName}</div>
                        <div className="text-slate-600">{v.message}</div>
                      </td>
                      <td className="py-2.5 px-4">
                        <StatusLabel status={v.severity} />
                      </td>
                      <td className="py-2.5 px-4 text-slate-500">{formatDate(v.createdAt, locale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Surface>
        </>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Create Spending Policy">
        <form onSubmit={handleCreate} className="space-y-4">
          <FormField label="Policy Name">
            <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className={inputClass} placeholder="e.g. Travel Airfare Soft Cap" />
          </FormField>
          <FormField label="Policy Description">
            <input type="text" required value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass} />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Rule Type">
              <select value={ruleType} onChange={(e) => setRuleType(e.target.value as Policy['ruleType'])} className={inputClass}>
                <option value="MAX_EXPENSE_AMOUNT">Maximum Single Expense</option>
                <option value="RECEIPT_REQUIRED_ABOVE">Receipt Required Above</option>
                <option value="CATEGORY_LIMIT">Category Amount Limit</option>
                <option value="RESTRICTED_CATEGORY">Restricted Category</option>
              </select>
            </FormField>
            <FormField label="Enforcement Mode">
              <select value={enforcement} onChange={(e) => setEnforcement(e.target.value as 'WARN' | 'BLOCK')} className={inputClass}>
                <option value="WARN">Warn & Log Violation</option>
                <option value="BLOCK">Block Submission</option>
              </select>
            </FormField>
          </div>
          {ruleType !== 'RESTRICTED_CATEGORY' && (
            <FormField label={`Threshold (${currency})`}>
              <input type="number" step="0.01" min="0" required value={thresholdInput} onChange={(e) => setThresholdInput(e.target.value)} className={inputClass} />
            </FormField>
          )}
          {(ruleType === 'CATEGORY_LIMIT' || ruleType === 'RESTRICTED_CATEGORY') && (
            <FormField label="Target Category">
              <input type="text" required value={targetCategory} onChange={(e) => setTargetCategory(e.target.value)} className={inputClass} />
            </FormField>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Activate Policy</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
