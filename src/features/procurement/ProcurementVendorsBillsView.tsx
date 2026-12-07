import React, { useEffect, useState } from 'react';
import { Archive, CheckCircle, Plus, RotateCcw } from 'lucide-react';
import { formatDate, formatMoney, parseMajorToMinor } from '../../lib/formatting/money.ts';
import type { Bill, Department, PurchaseRequest, Vendor } from '../../types/domain.ts';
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

interface EnrichedPR extends PurchaseRequest {
  requesterName: string;
  departmentName: string;
}

interface EnrichedVendor extends Vendor {
  totalSpendMinor: number;
}

interface EnrichedBill extends Bill {
  departmentName: string;
}

export function ProcurementView() {
  const { activeOrg, can, api, notify } = useAuth();
  const [items, setItems] = useState<EnrichedPR[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [category, setCategory] = useState('Software');
  const [departmentId, setDepartmentId] = useState('');
  const [estimatedInput, setEstimatedInput] = useState('');
  const [requiredDate, setRequiredDate] = useState('2026-12-30');
  const [description, setDescription] = useState('');
  const [justification, setJustification] = useState('');

  const currency = activeOrg?.currency ?? 'USD';
  const locale = activeOrg?.locale ?? 'en-US';

  async function loadData() {
    if (!activeOrg) return;
    setLoading(true);
    try {
      const [prRes, deptRes] = await Promise.all([
        api.get<{ purchaseRequests: EnrichedPR[] }>('/procurement'),
        api.get<{ departments: Department[] }>('/departments'),
      ]);
      setItems(prRes.purchaseRequests);
      setDepartments(deptRes.departments);
      if (deptRes.departments[0] && !departmentId) setDepartmentId(deptRes.departments[0].id);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load purchase requests.');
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
      await api.post('/procurement', {
        title,
        vendorName,
        category,
        departmentId: departmentId || null,
        estimatedMinor: parseMajorToMinor(estimatedInput, currency),
        requiredDate,
        description,
        businessJustification: justification,
      });
      notify('success', 'Purchase request submitted into approval queue.');
      setOpen(false);
      setTitle('');
      setVendorName('');
      setEstimatedInput('');
      setDescription('');
      setJustification('');
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to create purchase request.');
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Purchase Requests"
        subtitle="Pre-spend procurement approvals with budget and business justification tracking"
        actions={
          can('procurement:create') && (
            <Button onClick={() => setOpen(true)}>
              <Plus className="w-4 h-4" />
              <span>New Purchase Request</span>
            </Button>
          )
        }
      />

      {loading ? (
        <TableSkeleton rows={4} cols={5} />
      ) : items.length === 0 ? (
        <EmptyState title="No purchase requests" description="Request pre-approval before committing to new vendor contracts." />
      ) : (
        <Surface className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-4">Reference</th>
                  <th className="py-3 px-4">Title & Vendor</th>
                  <th className="py-3 px-4">Requester</th>
                  <th className="py-3 px-4">Required By</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Estimated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {items.map((pr) => (
                  <tr key={pr.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">{pr.referenceCode}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{pr.title}</div>
                      <div className="text-slate-500">
                        {pr.vendorName} · {pr.category}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                      {pr.requesterName} · {pr.departmentName}
                    </td>
                    <td className="py-3 px-4 text-slate-500 whitespace-nowrap">{formatDate(pr.requiredDate, locale)}</td>
                    <td className="py-3 px-4">
                      <StatusLabel status={pr.status} />
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {formatMoney(pr.estimatedMinor, pr.currency, locale)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Surface>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Submit Purchase Request">
        <form onSubmit={handleCreate} className="space-y-4">
          <FormField label="Request Title">
            <input type="text" required value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} placeholder="e.g. Annual Datadog APM Expansion" />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Proposed Vendor">
              <input type="text" required value={vendorName} onChange={(e) => setVendorName(e.target.value)} className={inputClass} />
            </FormField>
            <FormField label={`Estimated Cost (${currency})`}>
              <input type="number" step="0.01" min="1" required value={estimatedInput} onChange={(e) => setEstimatedInput(e.target.value)} className={inputClass} />
            </FormField>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <FormField label="Category">
              <input type="text" required value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass} />
            </FormField>
            <FormField label="Department">
              <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className={inputClass}>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Required Date">
              <input type="date" required value={requiredDate} onChange={(e) => setRequiredDate(e.target.value)} className={inputClass} />
            </FormField>
          </div>
          <FormField label="Scope Description">
            <input type="text" required value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass} />
          </FormField>
          <FormField label="Business Justification">
            <textarea rows={2} required value={justification} onChange={(e) => setJustification(e.target.value)} className={inputClass} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Submit for Pre-Approval</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function VendorsView() {
  const { activeOrg, can, api, notify } = useAuth();
  const [vendors, setVendors] = useState<EnrichedVendor[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);

  const [name, setName] = useState('');
  const [category, setCategory] = useState('Software');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [taxIdMasked, setTaxIdMasked] = useState('');
  const [paymentTermsDays, setPaymentTermsDays] = useState('30');

  const currency = activeOrg?.currency ?? 'USD';
  const locale = activeOrg?.locale ?? 'en-US';

  async function loadData() {
    if (!activeOrg) return;
    setLoading(true);
    try {
      const res = await api.get<{ vendors: EnrichedVendor[] }>('/vendors');
      setVendors(res.vendors);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load vendors.');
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
      await api.post('/vendors', {
        name,
        category,
        contactName,
        contactEmail,
        website,
        taxIdMasked,
        paymentTermsDays: Number(paymentTermsDays) || 30,
      });
      notify('success', 'Vendor added to directory.');
      setOpen(false);
      setName('');
      setContactName('');
      setContactEmail('');
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to create vendor.');
    }
  }

  async function handleArchive(id: string) {
    try {
      await api.patch(`/vendors/${id}/archive`);
      notify('info', 'Vendor status updated.');
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Action failed.');
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Vendors"
        subtitle="Centralized supplier directory, payment terms, and cumulative spend"
        actions={
          can('vendors:manage') && (
            <Button onClick={() => setOpen(true)}>
              <Plus className="w-4 h-4" />
              <span>Add Vendor</span>
            </Button>
          )
        }
      />

      {loading ? (
        <TableSkeleton rows={5} cols={5} />
      ) : vendors.length === 0 ? (
        <EmptyState title="No vendors registered" description="Add suppliers to link bills, purchase requests, and expenses." />
      ) : (
        <Surface className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-4">Vendor</th>
                  <th className="py-3 px-4">Contact</th>
                  <th className="py-3 px-4">Terms & Tax ID</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Recorded Spend</th>
                  {can('vendors:manage') && <th className="py-3 px-4 text-right">Manage</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {vendors.map((v) => (
                  <tr key={v.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{v.name}</div>
                      <div className="text-slate-500">{v.category}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700">
                      <div>{v.contactName || '—'}</div>
                      <div className="text-slate-500">{v.contactEmail}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      Net {v.paymentTermsDays} · {v.taxIdMasked || '—'}
                    </td>
                    <td className="py-3 px-4">
                      <StatusLabel status={v.status} />
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatMoney(v.totalSpendMinor, currency, locale)}
                    </td>
                    {can('vendors:manage') && (
                      <td className="py-3 px-4 text-right">
                        <Button size="sm" variant="secondary" onClick={() => handleArchive(v.id)}>
                          {v.status === 'ACTIVE' ? (
                            <>
                              <Archive className="w-3.5 h-3.5" />
                              <span>Archive</span>
                            </>
                          ) : (
                            <>
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Restore</span>
                            </>
                          )}
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Surface>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Add Vendor">
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Vendor Name">
              <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
            </FormField>
            <FormField label="Primary Category">
              <input type="text" required value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass} />
            </FormField>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Contact Name">
              <input type="text" value={contactName} onChange={(e) => setContactName(e.target.value)} className={inputClass} />
            </FormField>
            <FormField label="Billing Email">
              <input type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} className={inputClass} />
            </FormField>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <FormField label="Website">
              <input type="text" value={website} onChange={(e) => setWebsite(e.target.value)} className={inputClass} placeholder="https://..." />
            </FormField>
            <FormField label="Masked Tax ID">
              <input type="text" value={taxIdMasked} onChange={(e) => setTaxIdMasked(e.target.value)} className={inputClass} placeholder="XX-XXX1234" />
            </FormField>
            <FormField label="Net Terms (Days)">
              <input type="number" min="0" max="180" value={paymentTermsDays} onChange={(e) => setPaymentTermsDays(e.target.value)} className={inputClass} />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Vendor</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function BillsView() {
  const { activeOrg, can, mode, api, notify } = useAuth();
  const [bills, setBills] = useState<EnrichedBill[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);

  const [vendorId, setVendorId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [description, setDescription] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [billDate, setBillDate] = useState('2026-12-07');
  const [dueDate, setDueDate] = useState('2026-12-28');

  const currency = activeOrg?.currency ?? 'USD';
  const locale = activeOrg?.locale ?? 'en-US';

  async function loadData() {
    if (!activeOrg) return;
    setLoading(true);
    try {
      const [billRes, venRes, deptRes] = await Promise.all([
        api.get<{ bills: EnrichedBill[] }>('/bills'),
        api.get<{ vendors: Vendor[] }>('/vendors'),
        api.get<{ departments: Department[] }>('/departments'),
      ]);
      setBills(billRes.bills);
      const activeVendors = venRes.vendors.filter((v) => v.status === 'ACTIVE');
      setVendors(activeVendors);
      setDepartments(deptRes.departments);
      if (activeVendors[0] && !vendorId) setVendorId(activeVendors[0].id);
      if (deptRes.departments[0] && !departmentId) setDepartmentId(deptRes.departments[0].id);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load bills.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [activeOrg]);

  async function handleCreateBill(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.post('/bills', {
        vendorId,
        departmentId: departmentId || null,
        description,
        amountMinor: parseMajorToMinor(amountInput, currency),
        billDate,
        dueDate,
      });
      notify('success', 'Vendor bill recorded and queued for approval.');
      setOpen(false);
      setDescription('');
      setAmountInput('');
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to record bill.');
    }
  }

  async function handlePayBill(id: string) {
    try {
      await api.post(`/bills/${id}/pay`);
      notify('success', mode === 'production' ? 'Bill payment confirmed.' : 'Simulated bill settlement recorded.');
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Payment confirmation failed.');
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Accounts Payable Bills"
        subtitle="Vendor invoices, due-date tracking, and payment confirmation"
        actions={
          can('bills:manage') && (
            <Button onClick={() => setOpen(true)}>
              <Plus className="w-4 h-4" />
              <span>Record Bill</span>
            </Button>
          )
        }
      />

      {loading ? (
        <TableSkeleton rows={4} cols={6} />
      ) : bills.length === 0 ? (
        <EmptyState title="No vendor bills" description="Record an incoming vendor invoice to track AP due dates and approvals." />
      ) : (
        <Surface className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-4">Invoice Ref</th>
                  <th className="py-3 px-4">Vendor & Description</th>
                  <th className="py-3 px-4">Due Date</th>
                  <th className="py-3 px-4">Payment Ref</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  {can('bills:pay') && <th className="py-3 px-4 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {bills.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">{b.referenceCode}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{b.vendorName}</div>
                      <div className="text-slate-500">{b.description}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{formatDate(b.dueDate, locale)}</td>
                    <td className="py-3 px-4 font-mono text-slate-500 whitespace-nowrap">{b.paymentReference ?? '—'}</td>
                    <td className="py-3 px-4">
                      <StatusLabel status={b.status} />
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {formatMoney(b.amountMinor, b.currency, locale)}
                    </td>
                    {can('bills:pay') && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {['APPROVED', 'SCHEDULED', 'OVERDUE'].includes(b.status) ? (
                          <Button size="sm" onClick={() => handlePayBill(b.id)}>
                            <CheckCircle className="w-3.5 h-3.5" />
                            <span>{mode === 'production' ? 'Confirm Paid' : 'Simulate Pay (Dev)'}</span>
                          </Button>
                        ) : (
                          <span className="text-slate-400">—</span>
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

      <Modal open={open} onClose={() => setOpen(false)} title="Record Vendor Bill">
        <form onSubmit={handleCreateBill} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Vendor">
              <select value={vendorId} onChange={(e) => setVendorId(e.target.value)} className={inputClass}>
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Department">
              <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className={inputClass}>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </FormField>
          </div>
          <FormField label="Invoice Description">
            <input type="text" required value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass} />
          </FormField>
          <div className="grid grid-cols-3 gap-3">
            <FormField label={`Amount (${currency})`}>
              <input type="number" step="0.01" min="1" required value={amountInput} onChange={(e) => setAmountInput(e.target.value)} className={inputClass} />
            </FormField>
            <FormField label="Bill Date">
              <input type="date" required value={billDate} onChange={(e) => setBillDate(e.target.value)} className={inputClass} />
            </FormField>
            <FormField label="Due Date">
              <input type="date" required value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={inputClass} />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Record Bill</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
