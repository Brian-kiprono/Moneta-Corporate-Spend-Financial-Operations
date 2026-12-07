import React, { useEffect, useState } from 'react';
import { Plus, Send } from 'lucide-react';
import { formatDate, formatMoney, parseMajorToMinor } from '../../lib/formatting/money.ts';
import type { Budget, CostCenter, Department, Reimbursement } from '../../types/domain.ts';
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

interface EnrichedReimbursement extends Reimbursement {
  employeeName: string;
}

interface EnrichedBudget extends Budget {
  ownerName: string;
  spentMinor: number;
  remainingMinor: number;
  utilizationPct: number;
}

export function ReimbursementsView() {
  const { activeOrg, can, mode, api, notify } = useAuth();
  const [items, setItems] = useState<EnrichedReimbursement[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [description, setDescription] = useState('');
  const [amountInput, setAmountInput] = useState('');

  const currency = activeOrg?.currency ?? 'USD';
  const locale = activeOrg?.locale ?? 'en-US';

  async function loadData() {
    if (!activeOrg) return;
    setLoading(true);
    try {
      const res = await api.get<{ reimbursements: EnrichedReimbursement[] }>('/reimbursements');
      setItems(res.reimbursements);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load reimbursements.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [activeOrg]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const minor = parseMajorToMinor(amountInput, currency);
    if (minor <= 0) {
      notify('error', 'Amount must be greater than zero.');
      return;
    }
    try {
      await api.post('/reimbursements', { description, amountMinor: minor });
      notify('success', 'Reimbursement request submitted for approval.');
      setCreateOpen(false);
      setDescription('');
      setAmountInput('');
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to submit reimbursement.');
    }
  }

  async function handleSimulatePayout(id: string) {
    try {
      await api.post(`/reimbursements/${id}/advance`);
      notify('success', mode === 'production' ? 'Payout dispatched.' : 'Simulated payout recorded in development mode.');
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Payout failed.');
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Reimbursements"
        subtitle="Out-of-pocket employee reimbursement claims and payout ledger"
        actions={
          can('reimbursements:request') && (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="w-4 h-4" />
              <span>Request Reimbursement</span>
            </Button>
          )
        }
      />

      <div className="p-3.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
        <span>
          <strong className="text-slate-900">Payment Rail Notice:</strong>{' '}
          {mode === 'production'
            ? 'Live payouts require configured payment provider credentials.'
            : 'Development mode simulates payout confirmations with clearly labeled SIM-PAY references. No real bank transfer occurs.'}
        </span>
        {mode !== 'production' && <StatusLabel status="SIMULATED_DEV" />}
      </div>

      {loading ? (
        <TableSkeleton rows={4} cols={5} />
      ) : items.length === 0 ? (
        <EmptyState title="No reimbursement requests" description="Submit an out-of-pocket claim to track approval and settlement." />
      ) : (
        <Surface className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-4">Reference</th>
                  <th className="py-3 px-4">Employee</th>
                  <th className="py-3 px-4">Description</th>
                  <th className="py-3 px-4">Payment Ref</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  {can('reimbursements:process') && <th className="py-3 px-4 text-right">Settlement</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {items.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">{r.referenceCode}</td>
                    <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">{r.employeeName}</td>
                    <td className="py-3 px-4 text-slate-700">
                      <div>{r.description}</div>
                      <div className="text-[11px] text-slate-400">Submitted {formatDate(r.submittedAt, locale)}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-500 whitespace-nowrap">
                      {r.paymentReference ?? '—'}
                    </td>
                    <td className="py-3 px-4">
                      <StatusLabel status={r.status} />
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {formatMoney(r.amountMinor, r.currency, locale)}
                    </td>
                    {can('reimbursements:process') && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {r.status === 'APPROVED' ? (
                          <Button size="sm" onClick={() => handleSimulatePayout(r.id)}>
                            <Send className="w-3.5 h-3.5" />
                            <span>{mode === 'production' ? 'Send Payout' : 'Simulate Payout (Dev)'}</span>
                          </Button>
                        ) : (
                          <span className="text-slate-400">{r.paidAt ? formatDate(r.paidAt, locale) : 'Awaiting Approval'}</span>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Surface>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Request Employee Reimbursement">
        <form onSubmit={handleCreate} className="space-y-4">
          <FormField label="Description & Business Purpose">
            <input
              type="text"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={inputClass}
              placeholder="e.g. Client site taxi & parking receipts"
            />
          </FormField>
          <FormField label={`Amount (${currency})`}>
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className={inputClass}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Submit Claim</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function BudgetsView() {
  const { activeOrg, can, api, notify } = useAuth();
  const [budgets, setBudgets] = useState<EnrichedBudget[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [costCenters, setCostCenters] = useState<CostCenter[]>([]);
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [scopeType, setScopeType] = useState<'DEPARTMENT' | 'COST_CENTER' | 'CATEGORY' | 'PROJECT'>('DEPARTMENT');
  const [scopeRefId, setScopeRefId] = useState('');
  const [scopeLabel, setScopeLabel] = useState('');
  const [allocatedInput, setAllocatedInput] = useState('20000');
  const [startDate, setStartDate] = useState('2026-10-01');
  const [endDate, setEndDate] = useState('2026-12-31');

  const currency = activeOrg?.currency ?? 'USD';
  const locale = activeOrg?.locale ?? 'en-US';

  async function loadData() {
    if (!activeOrg) return;
    setLoading(true);
    try {
      const [budRes, deptRes] = await Promise.all([
        api.get<{ budgets: EnrichedBudget[] }>('/budgets'),
        api.get<{ departments: Department[]; costCenters: CostCenter[] }>('/departments'),
      ]);
      setBudgets(budRes.budgets);
      setDepartments(deptRes.departments);
      setCostCenters(deptRes.costCenters);
      if (deptRes.departments[0] && !scopeRefId) {
        setScopeRefId(deptRes.departments[0].id);
        setScopeLabel(deptRes.departments[0].name);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load budgets.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [activeOrg]);

  async function handleCreateBudget(e: React.FormEvent) {
    e.preventDefault();
    const allocatedMinor = parseMajorToMinor(allocatedInput, currency);
    try {
      await api.post('/budgets', {
        name,
        scopeType,
        scopeRefId: scopeType === 'DEPARTMENT' || scopeType === 'COST_CENTER' ? scopeRefId || null : null,
        scopeLabel: scopeLabel || name,
        allocatedMinor,
        startDate,
        endDate,
        alertThresholds: [75, 90, 100],
      });
      notify('success', 'Budget allocation created.');
      setCreateOpen(false);
      setName('');
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create budget.');
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Budgets"
        subtitle="Department, cost center, and category spending caps with real-time ledger utilization"
        actions={
          can('budgets:manage') && (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="w-4 h-4" />
              <span>Create Budget</span>
            </Button>
          )
        }
      />

      {loading ? (
        <TableSkeleton rows={4} cols={4} />
      ) : budgets.length === 0 ? (
        <EmptyState title="No budgets configured" description="Create a department or cost center budget to track utilization." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {budgets.map((b) => (
            <Surface key={b.id} className="p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900">{b.name}</h3>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {b.scopeType} · {b.scopeLabel} · Owner: {b.ownerName}
                  </div>
                </div>
                <StatusLabel status={b.utilizationPct >= 90 ? 'OVERDUE' : b.utilizationPct >= 75 ? 'WARN' : 'ACTIVE'} />
              </div>

              <div className="grid grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <div className="text-[11px] text-slate-500">Allocated</div>
                  <div className="font-mono tabular-nums text-sm font-semibold text-slate-900">
                    {formatMoney(b.allocatedMinor, b.currency, locale)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Recorded Spend</div>
                  <div className="font-mono tabular-nums text-sm font-semibold text-slate-900">
                    {formatMoney(b.spentMinor, b.currency, locale)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Remaining</div>
                  <div
                    className={`font-mono tabular-nums text-sm font-semibold ${
                      b.remainingMinor < 0 ? 'text-red-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatMoney(b.remainingMinor, b.currency, locale)}
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-500">
                    Window: {formatDate(b.startDate, locale)} – {formatDate(b.endDate, locale)}
                  </span>
                  <span className="font-mono tabular-nums font-medium text-slate-800">{b.utilizationPct}%</span>
                </div>
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      b.utilizationPct >= 90 ? 'bg-red-600' : b.utilizationPct >= 75 ? 'bg-amber-600' : 'bg-[#0F5132]'
                    }`}
                    style={{ width: `${Math.min(100, b.utilizationPct)}%` }}
                  />
                </div>
              </div>
            </Surface>
          ))}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Budget Allocation">
        <form onSubmit={handleCreateBudget} className="space-y-4">
          <FormField label="Budget Name">
            <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className={inputClass} placeholder="e.g. Q1 Security Compliance" />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Scope Type">
              <select
                value={scopeType}
                onChange={(e) => {
                  const next = e.target.value as typeof scopeType;
                  setScopeType(next);
                  if (next === 'DEPARTMENT' && departments[0]) {
                    setScopeRefId(departments[0].id);
                    setScopeLabel(departments[0].name);
                  } else if (next === 'COST_CENTER' && costCenters[0]) {
                    setScopeRefId(costCenters[0].id);
                    setScopeLabel(costCenters[0].name);
                  } else {
                    setScopeRefId('');
                    setScopeLabel('');
                  }
                }}
                className={inputClass}
              >
                <option value="DEPARTMENT">Department</option>
                <option value="COST_CENTER">Cost Center</option>
                <option value="CATEGORY">Expense Category</option>
                <option value="PROJECT">Project</option>
              </select>
            </FormField>
            {scopeType === 'DEPARTMENT' ? (
              <FormField label="Department">
                <select
                  value={scopeRefId}
                  onChange={(e) => {
                    setScopeRefId(e.target.value);
                    const d = departments.find((x) => x.id === e.target.value);
                    if (d) setScopeLabel(d.name);
                  }}
                  className={inputClass}
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </FormField>
            ) : scopeType === 'COST_CENTER' ? (
              <FormField label="Cost Center">
                <select
                  value={scopeRefId}
                  onChange={(e) => {
                    setScopeRefId(e.target.value);
                    const c = costCenters.find((x) => x.id === e.target.value);
                    if (c) setScopeLabel(c.name);
                  }}
                  className={inputClass}
                >
                  {costCenters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} · {c.name}
                    </option>
                  ))}
                </select>
              </FormField>
            ) : (
              <FormField label="Scope Label (e.g. Software)">
                <input type="text" required value={scopeLabel} onChange={(e) => setScopeLabel(e.target.value)} className={inputClass} />
              </FormField>
            )}
          </div>
          <FormField label={`Allocated Amount (${currency})`}>
            <input type="number" step="0.01" min="1" required value={allocatedInput} onChange={(e) => setAllocatedInput(e.target.value)} className={inputClass} />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Start Date">
              <input type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputClass} />
            </FormField>
            <FormField label="End Date">
              <input type="date" required value={endDate} onChange={(e) => setEndDate(e.target.value)} className={inputClass} />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create Budget</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
