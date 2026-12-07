import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileUp, Plus, Search, Trash2 } from 'lucide-react';
import { formatDate, formatMoney, minorToMajorInput, parseMajorToMinor } from '../../lib/formatting/money.ts';
import type {
  Department,
  Expense,
  ExpenseAmendment,
  ExpenseAttachment,
  ExpenseCategory,
  PaymentMethod,
  PolicyViolation,
  Vendor,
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

interface EnrichedExpense extends Expense {
  submitterName: string;
  departmentName: string;
  attachments: ExpenseAttachment[];
}

interface ExpenseDetailPayload {
  expense: EnrichedExpense;
  attachments: ExpenseAttachment[];
  amendments: ExpenseAmendment[];
  decisions: Array<{ id: string; actorName: string; action: string; comments: string; createdAt: string; newStatus: string }>;
  violations: PolicyViolation[];
}

export function ExpensesView() {
  const { activeOrg, user, can, api, notify } = useAuth();
  const [expenses, setExpenses] = useState<EnrichedExpense[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const pageSize = 8;

  const [createOpen, setCreateOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailData, setDetailData] = useState<ExpenseDetailPayload | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Create form state
  const [vendorName, setVendorName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Software');
  const [amountInput, setAmountInput] = useState('');
  const [transactionDate, setTransactionDate] = useState('2026-12-07');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CORPORATE_CARD');
  const [departmentId, setDepartmentId] = useState('');
  const [notes, setNotes] = useState('');
  const [receiptFile, setReceiptFile] = useState<{ fileName: string; mimeType: string; base64: string; sizeBytes: number } | null>(null);
  const [policyPreview, setPolicyPreview] = useState<{ blocked: boolean; blockingReasons: string[]; warnings: Array<{ policyName: string; message: string }> } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Amendment form state
  const [amendOpen, setAmendOpen] = useState(false);
  const [amendReason, setAmendReason] = useState('');
  const [amendAmount, setAmendAmount] = useState('');
  const [amendCategory, setAmendCategory] = useState('Software');

  const currency = activeOrg?.currency ?? 'USD';
  const locale = activeOrg?.locale ?? 'en-US';

  async function loadAll() {
    if (!activeOrg) return;
    setLoading(true);
    try {
      const [expRes, orgRes, deptRes, venRes] = await Promise.all([
        api.get<{ expenses: EnrichedExpense[] }>('/expenses'),
        api.get<{ categories: ExpenseCategory[] }>('/organizations/current'),
        api.get<{ departments: Department[] }>('/departments'),
        api.get<{ vendors: Vendor[] }>('/vendors'),
      ]);
      setExpenses(expRes.expenses);
      setCategories(orgRes.categories.filter((c) => c.active));
      setDepartments(deptRes.departments);
      setVendors(venRes.vendors.filter((v) => v.status === 'ACTIVE'));
      if (deptRes.departments[0] && !departmentId) {
        setDepartmentId(deptRes.departments[0].id);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load expenses.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [activeOrg]);

  // Live server policy check while editing create form
  useEffect(() => {
    if (!createOpen) return;
    const minor = parseMajorToMinor(amountInput, currency);
    if (minor <= 0) {
      setPolicyPreview(null);
      return;
    }
    const timer = setTimeout(() => {
      api
        .post<{ blocked: boolean; blockingReasons: string[]; warnings: Array<{ policyName: string; message: string }> }>(
          '/expenses/evaluate-policy',
          {
            amountMinor: minor,
            category,
            departmentId: departmentId || null,
            hasReceipt: Boolean(receiptFile),
          }
        )
        .then(setPolicyPreview)
        .catch(() => undefined);
    }, 200);
    return () => clearTimeout(timer);
  }, [createOpen, amountInput, category, departmentId, receiptFile, currency, api]);

  async function openDetail(id: string) {
    setDetailId(id);
    setDetailLoading(true);
    try {
      const res = await api.get<ExpenseDetailPayload>(`/expenses/${id}`);
      setDetailData(res);
      setAmendAmount(minorToMajorInput(res.expense.amountMinor, res.expense.currency));
      setAmendCategory(res.expense.category);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load expense detail.');
      setDetailId(null);
    } finally {
      setDetailLoading(false);
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>, uploadExpenseId?: string) {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowed = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) {
      notify('error', 'Allowed receipt formats: PDF, JPEG, PNG, or WebP.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      notify('error', 'Receipt file exceeds the 5 MB maximum limit.');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const result = String(reader.result || '');
      const base64 = result.split(',')[1] || '';
      if (uploadExpenseId) {
        try {
          await api.post(`/expenses/${uploadExpenseId}/receipts`, {
            fileName: file.name,
            mimeType: file.type,
            base64,
          });
          notify('success', 'Receipt uploaded to private storage.');
          await openDetail(uploadExpenseId);
          await loadAll();
        } catch (err) {
          notify('error', err instanceof Error ? err.message : 'Upload failed.');
        }
      } else {
        setReceiptFile({ fileName: file.name, mimeType: file.type, base64, sizeBytes: file.size });
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleCreateExpense(submitImmediately: boolean) {
    const minor = parseMajorToMinor(amountInput, currency);
    if (minor <= 0) {
      notify('error', 'Enter a valid positive amount.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/expenses', {
        vendorName,
        description,
        category,
        amountMinor: minor,
        transactionDate,
        paymentMethod,
        departmentId: departmentId || null,
        notes,
        submitImmediately,
        receiptAttachment: receiptFile ?? undefined,
      });
      notify('success', submitImmediately ? 'Expense submitted for approval.' : 'Expense saved as draft.');
      setCreateOpen(false);
      setVendorName('');
      setDescription('');
      setAmountInput('');
      setNotes('');
      setReceiptFile(null);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save expense.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOpenSignedReceipt(attachmentId: string) {
    try {
      const res = await api.get<{ signedUrl: string }>(`/receipts/${attachmentId}/signed-url`);
      // Fetch securely using signed URL and open blob preview
      const blobRes = await fetch(res.signedUrl);
      if (!blobRes.ok) throw new Error('Signed receipt access failed.');
      const blob = await blobRes.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
      setTimeout(() => URL.revokeObjectURL(objUrl), 60_000);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to fetch signed receipt.');
    }
  }

  async function handleSubmitDraft(id: string) {
    try {
      await api.post(`/expenses/${id}/submit`);
      notify('success', 'Draft submitted for approval.');
      await openDetail(id);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Submission failed.');
    }
  }

  async function handleCancelExpense(id: string) {
    try {
      await api.post(`/expenses/${id}/cancel`);
      notify('info', 'Expense cancelled.');
      await openDetail(id);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Cancel failed.');
    }
  }

  async function handleAmendExpense(e: React.FormEvent) {
    e.preventDefault();
    if (!detailData) return;
    const newMinor = parseMajorToMinor(amendAmount, detailData.expense.currency);
    try {
      await api.post(`/expenses/${detailData.expense.id}/amend`, {
        reason: amendReason,
        newAmountMinor: newMinor,
        newCategory: amendCategory,
      });
      notify('success', 'Auditable amendment recorded.');
      setAmendOpen(false);
      setAmendReason('');
      await openDetail(detailData.expense.id);
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Amendment failed.');
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return expenses.filter((e) => {
      if (statusFilter !== 'ALL' && e.status !== statusFilter) return false;
      if (categoryFilter !== 'ALL' && e.category !== categoryFilter) return false;
      if (
        q &&
        !e.referenceCode.toLowerCase().includes(q) &&
        !e.vendorName.toLowerCase().includes(q) &&
        !e.description.toLowerCase().includes(q) &&
        !e.submitterName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [expenses, statusFilter, categoryFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paginated = filtered.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Expenses"
        subtitle="Submit, audit, attach receipts, and track policy compliance across company spend"
        actions={
          can('expenses:create') && (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="w-4 h-4" />
              <span>New Expense</span>
            </Button>
          )
        }
      />

      {/* Search & Filters */}
      <Surface className="p-4 flex flex-col md:flex-row md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search reference, vendor, employee, or description..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:border-[#0F5132] focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
          aria-label="Filter by status"
        >
          <option value="ALL">All Statuses</option>
          <option value="DRAFT">Draft</option>
          <option value="PENDING_APPROVAL">Pending Approval</option>
          <option value="APPROVED">Approved</option>
          <option value="REIMBURSED">Reimbursed</option>
          <option value="AMENDED">Amended</option>
          <option value="REJECTED">Rejected</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
        <select
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
          aria-label="Filter by category"
        >
          <option value="ALL">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.name}>
              {c.name}
            </option>
          ))}
        </select>
      </Surface>

      {/* Table */}
      {loading ? (
        <TableSkeleton rows={6} cols={6} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No matching expenses"
          description="Try clearing your filters or record a new company expense."
          action={
            can('expenses:create') && (
              <Button onClick={() => setCreateOpen(true)}>Create First Expense</Button>
            )
          }
        />
      ) : (
        <Surface className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-4">Reference</th>
                  <th className="py-3 px-4">Merchant & Description</th>
                  <th className="py-3 px-4">Employee</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {paginated.map((exp) => (
                  <tr
                    key={exp.id}
                    onClick={() => openDetail(exp.id)}
                    className="hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                      {exp.referenceCode}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{exp.vendorName}</div>
                      <div className="text-slate-500 truncate max-w-[260px]">{exp.description}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                      {exp.submitterName} · <span className="text-slate-500">{exp.departmentName}</span>
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{exp.category}</td>
                    <td className="py-3 px-4 text-slate-500 whitespace-nowrap">
                      {formatDate(exp.transactionDate, locale)}
                    </td>
                    <td className="py-3 px-4">
                      <StatusLabel status={exp.status} />
                      {exp.policyWarningCount > 0 && (
                        <div className="text-[11px] text-amber-700 mt-0.5">
                          {exp.policyWarningCount} policy notice
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {formatMoney(exp.amountMinor, exp.currency, locale)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
            <span>
              Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, filtered.length)} of {filtered.length} records
            </span>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <Button size="sm" variant="secondary" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          </div>
        </Surface>
      )}

      {/* Create Expense Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Expense Submission"
        subtitle={`Recorded in ${currency} · Server policies evaluated automatically`}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Vendor / Merchant">
              <input
                type="text"
                list="vendor-suggestions"
                required
                value={vendorName}
                onChange={(e) => setVendorName(e.target.value)}
                className={inputClass}
                placeholder="e.g. Amazon Web Services"
              />
              <datalist id="vendor-suggestions">
                {vendors.map((v) => (
                  <option key={v.id} value={v.name} />
                ))}
              </datalist>
            </FormField>
            <FormField label={`Amount (${currency})`}>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
                placeholder="0.00"
              />
            </FormField>
          </div>

          <FormField label="Business Description">
            <input
              type="text"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={inputClass}
              placeholder="Purpose of spend"
            />
          </FormField>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label="Category">
              <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass}>
                {categories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Transaction Date">
              <input
                type="date"
                value={transactionDate}
                onChange={(e) => setTransactionDate(e.target.value)}
                className={inputClass}
              />
            </FormField>
            <FormField label="Payment Method">
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className={inputClass}
              >
                <option value="CORPORATE_CARD">Corporate Card</option>
                <option value="OUT_OF_POCKET">Out of Pocket (Reimbursable)</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="INVOICE">Vendor Invoice</option>
              </select>
            </FormField>
          </div>

          <FormField label="Department">
            <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className={inputClass}>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.code})
                </option>
              ))}
            </select>
          </FormField>

          <FormField label="Receipt Attachment (PDF, JPEG, PNG, WebP · Max 5 MB)">
            <label className="flex items-center justify-between px-3 py-2 border border-dashed border-slate-300 rounded-lg bg-slate-50 hover:bg-slate-100 cursor-pointer text-xs text-slate-600">
              <span className="flex items-center gap-2 truncate">
                <FileUp className="w-4 h-4 text-slate-500 shrink-0" />
                {receiptFile ? `${receiptFile.fileName} (${Math.round(receiptFile.sizeBytes / 1024)} KB)` : 'Select receipt file (optional)'}
              </span>
              <input
                type="file"
                accept="application/pdf,image/jpeg,image/png,image/webp"
                onChange={(e) => handleFileChange(e)}
                className="sr-only"
              />
            </label>
          </FormField>

          <FormField label="Supporting Notes">
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={inputClass}
              placeholder="Attendees, project code, or justification"
            />
          </FormField>

          {policyPreview && (policyPreview.blocked || policyPreview.warnings.length > 0) && (
            <div
              className={`p-3 rounded-lg border text-xs space-y-1 ${
                policyPreview.blocked
                  ? 'bg-red-50 border-red-200 text-red-800'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              {policyPreview.blockingReasons.map((r, i) => (
                <div key={i} className="font-medium">
                  Blocked: {r}
                </div>
              ))}
              {policyPreview.warnings.map((w, i) => (
                <div key={i}>
                  Warning ({w.policyName}): {w.message}
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
            <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={submitting || !vendorName || !description}
              onClick={() => handleCreateExpense(false)}
            >
              Save Draft
            </Button>
            <Button
              type="button"
              disabled={submitting || !vendorName || !description || Boolean(policyPreview?.blocked)}
              onClick={() => handleCreateExpense(true)}
            >
              {submitting ? 'Submitting...' : 'Submit Expense'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Expense Detail Modal */}
      <Modal
        open={Boolean(detailId)}
        onClose={() => {
          setDetailId(null);
          setDetailData(null);
          setAmendOpen(false);
        }}
        title={detailData ? `${detailData.expense.referenceCode} — ${detailData.expense.vendorName}` : 'Expense Detail'}
        subtitle={detailData ? `${detailData.expense.submitterName} · ${detailData.expense.departmentName}` : ''}
        maxWidth="max-w-2xl"
      >
        {detailLoading || !detailData ? (
          <TableSkeleton rows={4} cols={2} />
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
              <div>
                <div className="font-mono tabular-nums text-2xl font-semibold text-slate-900">
                  {formatMoney(detailData.expense.amountMinor, detailData.expense.currency, locale)}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {detailData.expense.category} · {formatDate(detailData.expense.transactionDate, locale)} ·{' '}
                  {detailData.expense.paymentMethod.replace(/_/g, ' ')}
                </div>
              </div>
              <StatusLabel status={detailData.expense.status} />
            </div>

            <div>
              <div className="text-xs font-medium text-slate-500">Description & Notes</div>
              <p className="text-sm text-slate-900 mt-1">{detailData.expense.description}</p>
              {detailData.expense.notes && <p className="text-xs text-slate-600 mt-1">{detailData.expense.notes}</p>}
            </div>

            {/* Policy Violations */}
            {detailData.violations.length > 0 && (
              <div className="p-3 rounded-lg border border-amber-200 bg-amber-50 space-y-1 text-xs text-amber-900">
                <div className="font-semibold">Recorded Policy Notices</div>
                {detailData.violations.map((v) => (
                  <div key={v.id}>
                    {v.policyName}: {v.message}
                  </div>
                ))}
              </div>
            )}

            {/* Private Receipts */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">Receipts (Private Storage)</span>
                {(detailData.expense.submittedByUserId === user?.id || can('expenses:amend')) && (
                  <label className="text-xs font-medium text-[#0F5132] hover:underline cursor-pointer">
                    + Upload Receipt
                    <input
                      type="file"
                      accept="application/pdf,image/jpeg,image/png,image/webp"
                      onChange={(e) => handleFileChange(e, detailData.expense.id)}
                      className="sr-only"
                    />
                  </label>
                )}
              </div>
              {detailData.attachments.length === 0 ? (
                <p className="text-xs text-slate-500">No receipts attached yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {detailData.attachments.map((att) => (
                    <div key={att.id} className="px-3 py-2 flex items-center justify-between text-xs">
                      <span className="text-slate-800 truncate">
                        {att.fileName} · {Math.round(att.sizeBytes / 1024)} KB
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleOpenSignedReceipt(att.id)}
                          className="inline-flex items-center gap-1 text-[#0F5132] font-medium hover:underline cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Signed Preview</span>
                        </button>
                        {!['APPROVED', 'REIMBURSED'].includes(detailData.expense.status) && (
                          <button
                            type="button"
                            onClick={async () => {
                              await api.del(`/receipts/${att.id}`);
                              await openDetail(detailData.expense.id);
                            }}
                            className="text-red-600 hover:text-red-800 cursor-pointer"
                            aria-label="Remove receipt"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Approval History */}
            {detailData.decisions.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700">Approval History</div>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg text-xs">
                  {detailData.decisions.map((d) => (
                    <div key={d.id} className="px-3 py-2 flex items-center justify-between gap-3">
                      <div>
                        <span className="font-medium text-slate-900">{d.actorName}</span> · {d.action}
                        {d.comments && <span className="text-slate-600"> — “{d.comments}”</span>}
                      </div>
                      <span className="text-slate-400 whitespace-nowrap">{formatDate(d.createdAt, locale)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Auditable Amendments */}
            {detailData.amendments.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700">Amendment History</div>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg text-xs">
                  {detailData.amendments.map((am) => (
                    <div key={am.id} className="px-3 py-2">
                      <div className="font-medium text-slate-900">
                        {formatMoney(am.previousAmountMinor, detailData.expense.currency, locale)} →{' '}
                        {formatMoney(am.newAmountMinor, detailData.expense.currency, locale)} ({am.newCategory})
                      </div>
                      <div className="text-slate-600 mt-0.5">Reason: {am.reason}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Amend Form */}
            {amendOpen && (
              <form onSubmit={handleAmendExpense} className="p-4 border border-slate-200 rounded-lg bg-slate-50 space-y-3">
                <div className="text-xs font-semibold text-slate-900">Record Auditable Amendment</div>
                <div className="grid grid-cols-2 gap-3">
                  <FormField label={`Corrected Amount (${detailData.expense.currency})`}>
                    <input
                      type="number"
                      step="0.01"
                      required
                      value={amendAmount}
                      onChange={(e) => setAmendAmount(e.target.value)}
                      className={inputClass}
                    />
                  </FormField>
                  <FormField label="Category">
                    <select value={amendCategory} onChange={(e) => setAmendCategory(e.target.value)} className={inputClass}>
                      {categories.map((c) => (
                        <option key={c.id} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </FormField>
                </div>
                <FormField label="Audit Reason">
                  <input
                    type="text"
                    required
                    minLength={5}
                    value={amendReason}
                    onChange={(e) => setAmendReason(e.target.value)}
                    className={inputClass}
                    placeholder="e.g. Corrected tax line item per final vendor folio"
                  />
                </FormField>
                <div className="flex justify-end gap-2">
                  <Button type="button" size="sm" variant="ghost" onClick={() => setAmendOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" size="sm">
                    Commit Amendment
                  </Button>
                </div>
              </form>
            )}

            {/* Context Actions */}
            <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-200">
              {(detailData.expense.status === 'DRAFT' || detailData.expense.status === 'REJECTED') && (
                <Button size="sm" onClick={() => handleSubmitDraft(detailData.expense.id)}>
                  Submit for Approval
                </Button>
              )}
              {['DRAFT', 'SUBMITTED', 'PENDING_APPROVAL', 'REJECTED'].includes(detailData.expense.status) && (
                <Button size="sm" variant="danger" onClick={() => handleCancelExpense(detailData.expense.id)}>
                  Cancel Expense
                </Button>
              )}
              {(detailData.expense.status === 'APPROVED' || detailData.expense.status === 'AMENDED') &&
                can('expenses:amend') &&
                !amendOpen && (
                  <Button size="sm" variant="secondary" onClick={() => setAmendOpen(true)}>
                    Amend Approved Record
                  </Button>
                )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
