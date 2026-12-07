import React, { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowRight, Download } from 'lucide-react';
import type { NavRoute } from '../../config/navigation.ts';
import { formatMoney } from '../../lib/formatting/money.ts';
import type { Department } from '../../types/domain.ts';
import { Button, EmptyState, PageHeader, StatusLabel, Surface, TableSkeleton, inputClass } from '../../components/ui/Primitives.tsx';
import { useAuth } from '../auth/AuthContext.tsx';

export function AnalyticsView() {
  const { activeOrg, api, notify } = useAuth();
  const [data, setData] = useState<{
    spendByCategory: Array<{ name: string; amountMinor: number; amountMajor: number }>;
    spendByVendor: Array<{ name: string; amountMinor: number; amountMajor: number }>;
    spendOverTime: Array<{ month: string; amountMinor: number; amountMajor: number }>;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  const currency = activeOrg?.currency ?? 'USD';
  const locale = activeOrg?.locale ?? 'en-US';

  useEffect(() => {
    if (!activeOrg) return;
    setLoading(true);
    api
      .get<typeof data>('/analytics?period=all')
      .then(setData)
      .catch((err) => notify('error', err instanceof Error ? err.message : 'Failed to load analytics.'))
      .finally(() => setLoading(false));
  }, [activeOrg]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Spending Analytics"
        subtitle={`Multi-dimensional spend breakdown in ${currency} computed from verified organization records`}
      />

      {loading || !data ? (
        <TableSkeleton rows={5} cols={3} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <Surface className="p-5">
            <h2 className="font-display text-sm font-semibold text-slate-900 mb-4">Spend by Category</h2>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.spendByCategory} layout="vertical" margin={{ left: 12, right: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="name" width={120} tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} />
                  <Tooltip formatter={(val) => [formatMoney(Math.round(Number(val ?? 0) * 100), currency, locale), 'Spend']} />
                  <Bar dataKey="amountMajor" fill="#0F5132" radius={[0, 4, 4, 0]} barSize={18} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Surface>

          <Surface className="p-5">
            <h2 className="font-display text-sm font-semibold text-slate-900 mb-4">Top Vendors by Spend</h2>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.spendByVendor} layout="vertical" margin={{ left: 12, right: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="name" width={135} tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} />
                  <Tooltip formatter={(val) => [formatMoney(Math.round(Number(val ?? 0) * 100), currency, locale), 'Spend']} />
                  <Bar dataKey="amountMajor" fill="#1E293B" radius={[0, 4, 4, 0]} barSize={18} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Surface>
        </div>
      )}
    </div>
  );
}

const REPORT_TYPES = [
  { id: 'company_spend', label: 'Company Spending Report' },
  { id: 'employee_expense', label: 'Employee Expense Report' },
  { id: 'department_spend', label: 'Department Spending Report' },
  { id: 'vendor_spend', label: 'Vendor Spending Report' },
  { id: 'category_spend', label: 'Category Spending Report' },
  { id: 'budget_utilization', label: 'Budget Utilization Report' },
  { id: 'reimbursements', label: 'Reimbursement Report' },
  { id: 'card_spend', label: 'Card Spending Report' },
  { id: 'approval_performance', label: 'Approval Performance Report' },
  { id: 'outstanding_bills', label: 'Outstanding Bills Report' },
] as const;

export function ReportsView() {
  const { activeOrg, can, api, notify } = useAuth();
  const [reportType, setReportType] = useState<string>('company_spend');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [departments, setDepartments] = useState<Department[]>([]);
  const [report, setReport] = useState<{
    title: string;
    methodology: string;
    columns: string[];
    rows: string[][];
    totalMinor: number;
    currency: string;
    locale: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!activeOrg) return;
    api.get<{ departments: Department[] }>('/departments').then((r) => setDepartments(r.departments)).catch(() => undefined);
  }, [activeOrg]);

  useEffect(() => {
    if (!activeOrg) return;
    setLoading(true);
    const params = new URLSearchParams({ type: reportType });
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    if (departmentId) params.set('departmentId', departmentId);

    api
      .get<{ report: typeof report }>(`/reports?${params.toString()}`)
      .then((res) => setReport(res.report))
      .catch((err) => notify('error', err instanceof Error ? err.message : 'Failed to load report.'))
      .finally(() => setLoading(false));
  }, [activeOrg, reportType, startDate, endDate, departmentId]);

  async function handleExportCsv() {
    try {
      const params = new URLSearchParams({ type: reportType });
      if (startDate) params.set('startDate', startDate);
      if (endDate) params.set('endDate', endDate);
      if (departmentId) params.set('departmentId', departmentId);
      const csv = await api.get<string>(`/reports/export?${params.toString()}`);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${activeOrg?.slug ?? 'moneta'}-${reportType}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      notify('success', 'CSV report exported.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Export forbidden or failed.');
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Financial Reports"
        subtitle="Audit-ready financial reports with server-side filtering and permission-checked CSV export"
        actions={
          can('reports:export') && (
            <Button onClick={handleExportCsv}>
              <Download className="w-4 h-4" />
              <span>Export CSV</span>
            </Button>
          )
        }
      />

      <Surface className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <select value={reportType} onChange={(e) => setReportType(e.target.value)} className={inputClass} aria-label="Report type">
          {REPORT_TYPES.map((rt) => (
            <option key={rt.id} value={rt.id}>
              {rt.label}
            </option>
          ))}
        </select>
        <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className={inputClass} aria-label="Filter department">
          <option value="">All Departments</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputClass} aria-label="Start date" />
        <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={inputClass} aria-label="End date" />
      </Surface>

      {loading || !report ? (
        <TableSkeleton rows={5} cols={4} />
      ) : (
        <Surface className="overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">{report.title}</h2>
              <p className="text-xs text-slate-500 mt-0.5">{report.methodology}</p>
            </div>
            <div className="font-mono tabular-nums text-sm font-semibold text-slate-900 shrink-0">
              Total: {formatMoney(report.totalMinor, report.currency, report.locale)}
            </div>
          </div>

          {report.rows.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">No records match the selected filters.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                    {report.columns.map((col, idx) => (
                      <th
                        key={col}
                        className={`py-3 px-4 ${idx === report.columns.length - 1 ? 'text-right' : ''}`}
                      >
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {report.rows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-slate-50/70">
                      {row.map((cell, cIdx) => (
                        <td
                          key={cIdx}
                          className={`py-3 px-4 ${
                            cIdx === row.length - 1 ? 'text-right font-mono tabular-nums font-semibold text-slate-900' : 'text-slate-700'
                          }`}
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Surface>
      )}
    </div>
  );
}

export function InsightsView() {
  const { activeOrg, api, notify, setActiveRoute } = useAuth();
  const [insights, setInsights] = useState<
    Array<{ id: string; type: string; severity: 'HIGH' | 'MEDIUM' | 'LOW'; title: string; metric: string; explanation: string; route: string }>
  >([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!activeOrg) return;
    setLoading(true);
    api
      .get<{ insights: typeof insights }>('/insights')
      .then((r) => setInsights(r.insights))
      .catch((err) => notify('error', err instanceof Error ? err.message : 'Failed to load insights.'))
      .finally(() => setLoading(false));
  }, [activeOrg]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Spending Insights"
        subtitle="Deterministic variance, reconciliation, and compliance signals derived strictly from ledger records"
      />
      {loading ? (
        <TableSkeleton rows={4} cols={2} />
      ) : insights.length === 0 ? (
        <EmptyState title="No anomalies detected" description="All transactions are matched and all bills and policies are nominal." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {insights.map((ins) => (
            <Surface key={ins.id} className="p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-500">{ins.type}</span>
                  <StatusLabel status={ins.severity === 'HIGH' ? 'OVERDUE' : ins.severity === 'MEDIUM' ? 'WARN' : 'ACTIVE'} />
                </div>
                <h3 className="mt-2 font-display text-base font-semibold text-slate-900">{ins.title}</h3>
                <div className="mt-1 font-mono tabular-nums text-xl font-semibold text-[#0F5132]">{ins.metric}</div>
                <p className="mt-2 text-xs text-slate-600 leading-relaxed">{ins.explanation}</p>
              </div>
              <button
                type="button"
                onClick={() => setActiveRoute(ins.route as NavRoute)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F5132] hover:underline cursor-pointer self-start"
              >
                <span>Inspect Records</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </Surface>
          ))}
        </div>
      )}
    </div>
  );
}
