import React, { useEffect, useState } from 'react';
import { Check, HelpCircle, Plus, X } from 'lucide-react';
import { formatDate, formatMoney, parseMajorToMinor } from '../../lib/formatting/money.ts';
import type { ApprovalDecisionAction, ApprovalRequest, ApprovalTargetType, ApprovalWorkflow } from '../../types/domain.ts';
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

interface EnrichedApproval extends ApprovalRequest {
  requesterName: string;
  decisions: Array<{
    id: string;
    actorName: string;
    action: string;
    comments: string;
    previousStatus: string;
    newStatus: string;
    createdAt: string;
  }>;
}

export function ApprovalsView({ mode }: { mode: 'pending' | 'history' | 'workflows' }) {
  const { activeOrg, user, can, api, notify } = useAuth();
  const [approvals, setApprovals] = useState<EnrichedApproval[]>([]);
  const [workflows, setWorkflows] = useState<ApprovalWorkflow[]>([]);
  const [loading, setLoading] = useState(true);

  // Decision modal
  const [selected, setSelected] = useState<EnrichedApproval | null>(null);
  const [decisionAction, setDecisionAction] = useState<ApprovalDecisionAction>('APPROVE');
  const [comments, setComments] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Create workflow modal
  const [wfOpen, setWfOpen] = useState(false);
  const [wfName, setWfName] = useState('');
  const [wfTarget, setWfTarget] = useState<ApprovalTargetType>('EXPENSE');
  const [wfMinAmount, setWfMinAmount] = useState('0');
  const [step1Role, setStep1Role] = useState<'APPROVER' | 'FINANCE_ADMIN' | 'OWNER'>('APPROVER');
  const [step2Enabled, setStep2Enabled] = useState(true);
  const [step2Min, setStep2Min] = useState('1000');

  const currency = activeOrg?.currency ?? 'USD';
  const locale = activeOrg?.locale ?? 'en-US';

  async function loadData() {
    if (!activeOrg) return;
    setLoading(true);
    try {
      if (mode === 'pending') {
        const res = await api.get<{ approvals: EnrichedApproval[] }>('/approvals');
        setApprovals(res.approvals);
      } else if (mode === 'history') {
        const res = await api.get<{ requests: EnrichedApproval[] }>('/approvals/history');
        setApprovals(res.requests);
      } else {
        const res = await api.get<{ workflows: ApprovalWorkflow[] }>('/approvals/workflows');
        setWorkflows(res.workflows);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load approvals.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [activeOrg, mode]);

  async function submitDecision(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setSubmitting(true);
    try {
      await api.post(`/approvals/${selected.id}/decide`, {
        action: decisionAction,
        comments,
      });
      notify('success', `Decision (${decisionAction}) recorded.`);
      setSelected(null);
      setComments('');
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Decision failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function createWorkflow(e: React.FormEvent) {
    e.preventDefault();
    try {
      const steps = [
        {
          stepOrder: 1,
          approverRole: step1Role,
          minAmountMinor: 0,
          requiresReceipt: false,
          label: step1Role === 'APPROVER' ? 'Manager Review' : 'Finance Review',
        },
      ];
      if (step2Enabled) {
        steps.push({
          stepOrder: 2,
          approverRole: 'FINANCE_ADMIN',
          minAmountMinor: parseMajorToMinor(step2Min, currency),
          requiresReceipt: true,
          label: 'Finance Escalation Sign-Off',
        });
      }
      await api.post('/approvals/workflows', {
        name: wfName,
        targetType: wfTarget,
        minAmountMinor: parseMajorToMinor(wfMinAmount, currency),
        steps,
      });
      notify('success', 'Approval workflow created.');
      setWfOpen(false);
      setWfName('');
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create workflow.');
    }
  }

  if (mode === 'workflows') {
    return (
      <div className="space-y-5">
        <PageHeader
          title="Approval Workflows"
          subtitle="Configure sequential multi-step approval chains and amount escalation thresholds"
          actions={
            can('approvals:configure') && (
              <Button onClick={() => setWfOpen(true)}>
                <Plus className="w-4 h-4" />
                <span>New Workflow</span>
              </Button>
            )
          }
        />

        {loading ? (
          <TableSkeleton rows={4} cols={4} />
        ) : workflows.length === 0 ? (
          <EmptyState title="No approval workflows configured" description="Create a workflow to route expenses and purchase requests." />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {workflows.map((wf) => (
              <Surface key={wf.id} className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900">{wf.name}</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Target: {wf.targetType.replace(/_/g, ' ')} · Min trigger:{' '}
                      {formatMoney(wf.minAmountMinor, currency, locale)}
                    </p>
                  </div>
                  <StatusLabel status={wf.active ? 'ACTIVE' : 'DISABLED'} />
                </div>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {wf.steps.map((s) => (
                    <div key={s.stepOrder} className="px-3 py-2 text-xs flex items-center justify-between">
                      <span className="font-medium text-slate-800">
                        Step {s.stepOrder}. {s.label} ({s.approverRole})
                      </span>
                      <span className="font-mono tabular-nums text-slate-500">
                        ≥ {formatMoney(s.minAmountMinor, currency, locale)}
                      </span>
                    </div>
                  ))}
                </div>
              </Surface>
            ))}
          </div>
        )}

        <Modal open={wfOpen} onClose={() => setWfOpen(false)} title="Create Approval Workflow">
          <form onSubmit={createWorkflow} className="space-y-4">
            <FormField label="Workflow Name">
              <input type="text" required value={wfName} onChange={(e) => setWfName(e.target.value)} className={inputClass} placeholder="e.g. Executive Travel Escalation" />
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Target Record Type">
                <select value={wfTarget} onChange={(e) => setWfTarget(e.target.value as ApprovalTargetType)} className={inputClass}>
                  <option value="EXPENSE">Expense</option>
                  <option value="PURCHASE_REQUEST">Purchase Request</option>
                  <option value="REIMBURSEMENT">Reimbursement</option>
                  <option value="BILL">AP Bill</option>
                </select>
              </FormField>
              <FormField label={`Trigger Above (${currency})`}>
                <input type="number" min="0" value={wfMinAmount} onChange={(e) => setWfMinAmount(e.target.value)} className={inputClass} />
              </FormField>
            </div>
            <FormField label="Step 1 Approver Role">
              <select value={step1Role} onChange={(e) => setStep1Role(e.target.value as 'APPROVER' | 'FINANCE_ADMIN' | 'OWNER')} className={inputClass}>
                <option value="APPROVER">Department Manager / Approver</option>
                <option value="FINANCE_ADMIN">Finance Admin</option>
                <option value="OWNER">Organization Owner</option>
              </select>
            </FormField>
            <div className="flex items-center justify-between p-3 border border-slate-200 rounded-lg">
              <span className="text-xs font-medium text-slate-800">Require Step 2 Finance Escalation</span>
              <input type="checkbox" checked={step2Enabled} onChange={(e) => setStep2Enabled(e.target.checked)} />
            </div>
            {step2Enabled && (
              <FormField label={`Step 2 Escalation Threshold (${currency})`}>
                <input type="number" min="0" value={step2Min} onChange={(e) => setStep2Min(e.target.value)} className={inputClass} />
              </FormField>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setWfOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Save Workflow</Button>
            </div>
          </form>
        </Modal>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={mode === 'pending' ? 'Pending Approvals' : 'Approval History'}
        subtitle={
          mode === 'pending'
            ? 'Review submitted expenses, purchase requests, bills, and reimbursements'
            : 'Immutable log of all approval decisions across the organization'
        }
      />

      {loading ? (
        <TableSkeleton rows={5} cols={5} />
      ) : approvals.length === 0 ? (
        <EmptyState
          title={mode === 'pending' ? 'Approval queue is clear' : 'No approval history yet'}
          description={
            mode === 'pending'
              ? 'All submitted financial requests have been reviewed.'
              : 'Approved and rejected decisions will appear here.'
          }
        />
      ) : (
        <Surface className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Request</th>
                  <th className="py-3 px-4">Requester</th>
                  <th className="py-3 px-4">Progress</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  {mode === 'pending' && <th className="py-3 px-4 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {approvals.map((req) => {
                  const isSelf = req.requesterUserId === user?.id;
                  return (
                    <tr key={req.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                        {req.targetType.replace(/_/g, ' ')}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{req.title}</div>
                        <div className="text-slate-500">Submitted {formatDate(req.createdAt, locale)}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{req.requesterName}</td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        Step {req.currentStepOrder} / {req.totalSteps}
                      </td>
                      <td className="py-3 px-4">
                        <StatusLabel status={req.status} />
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatMoney(req.amountMinor, req.currency, locale)}
                      </td>
                      {mode === 'pending' && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {can('approvals:decide') ? (
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                size="sm"
                                disabled={isSelf}
                                title={isSelf ? 'Self-approval blocked by policy' : 'Approve request'}
                                onClick={() => {
                                  setSelected(req);
                                  setDecisionAction('APPROVE');
                                }}
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Approve</span>
                              </Button>
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={isSelf}
                                onClick={() => {
                                  setSelected(req);
                                  setDecisionAction('REQUEST_INFO');
                                }}
                              >
                                <HelpCircle className="w-3.5 h-3.5" />
                              </Button>
                              <Button
                                size="sm"
                                variant="danger"
                                disabled={isSelf}
                                onClick={() => {
                                  setSelected(req);
                                  setDecisionAction('REJECT');
                                }}
                              >
                                <X className="w-3.5 h-3.5" />
                              </Button>
                            </div>
                          ) : (
                            <span className="text-slate-400">Read-only</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Surface>
      )}

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={`Confirm Decision: ${decisionAction.replace(/_/g, ' ')}`}
        subtitle={selected?.title}
      >
        {selected && (
          <form onSubmit={submitDecision} className="space-y-4">
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs flex items-center justify-between">
              <span className="text-slate-600">
                Requester: <strong className="text-slate-900">{selected.requesterName}</strong> · Step{' '}
                {selected.currentStepOrder} of {selected.totalSteps}
              </span>
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {formatMoney(selected.amountMinor, selected.currency, locale)}
              </span>
            </div>
            <FormField label={decisionAction === 'REJECT' ? 'Rejection Reason (Required)' : 'Audit Comment (Optional)'}>
              <textarea
                rows={3}
                required={decisionAction === 'REJECT'}
                value={comments}
                onChange={(e) => setComments(e.target.value)}
                className={inputClass}
                placeholder="Enter justification or instructions for the submitter..."
              />
            </FormField>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setSelected(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant={decisionAction === 'REJECT' ? 'danger' : 'primary'}
                disabled={submitting}
              >
                {submitting ? 'Processing...' : `Confirm ${decisionAction.replace(/_/g, ' ')}`}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
