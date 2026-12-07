import React, { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight } from 'lucide-react';
import type { NavRoute } from '../../config/navigation.ts';
import { formatDate, formatMoney } from '../../lib/formatting/money.ts';
import type { Expense, Transaction } from '../../types/domain.ts';
import { EmptyState, PageHeader, StatusLabel, Surface, TableSkeleton } from '../../components/ui/Primitives.tsx';
import { useAuth } from '../auth/AuthContext.tsx';

interface DashboardPayload {
  kpis: {
    totalSpendMinor: number;
    monthlySpendMinor: number;
    totalBudgetAllocatedMinor: number;
    totalBudgetRemainingMinor: number;
    pendingApprovalsCount: number;
    pendingApprovalsMinor: number;
    pendingReimbursementsCount: number;
    pendingReimbursementsMinor: number;
    outstandingBillsCount: number;
    outstandingBillsMinor: number;
    activeCardsCount: number;
  };
  spendOverTime: Array<{ month: string; amountMinor: number; amountMajor: number }>;
  spendByDepartment: Array<{ name: string; amountMinor: number; amountMajor: number }>;
  spendByCategory: Array<{ name: string; amountMinor: number; amountMajor: number }>;
  spendByVendor: Array<{ name: string; amountMinor: number; amountMajor: number }>;
  budgetSummaries: Array<{
    id: string;
    name: string;
    scopeLabel: string;
    allocatedMinor: number;
    spentMinor: number;
    remainingMinor: number;
    utilizationPct: number;
    currency: string;
  }>;
  alerts: Array<{ id: string; severity: 'HIGH' | 'MEDIUM' | 'INFO'; title: string; detail: string; route: string }>;
  recentExpenses: Expense[];
  recentTransactions: Transaction[];
}

export function DashboardView() {
  const { activeOrg, api, setActiveRoute } = useAuth();
  const [period, setPeriod] = useState<'30d' | '90d' | 'ytd' | 'all'>('90d');
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeOrg) return;
    let active = true;
    setLoading(true);
    setError(null);
    api
      .get<DashboardPayload>(`/dashboard?period=${period}`)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load dashboard.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeOrg, period, api]);

  const currency = activeOrg?.currency ?? 'USD';
  const locale = activeOrg?.locale ?? 'en-US';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Financial Overview"
        subtitle={`${activeOrg?.legalName ?? ''} · Operating in ${currency}`}
        actions={
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg" role="group" aria-label="Reporting period">
            {(['30d', '90d', 'ytd', 'all'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  period === p ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {p === '30d' ? '30 Days' : p === '90d' ? '90 Days' : p === 'ytd' ? 'YTD' : 'All Time'}
              </button>
            ))}
          </div>
        }
      />

      {error && (
        <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-sm text-red-800">{error}</div>
      )}

      {loading || !data ? (
        <TableSkeleton rows={6} cols={4} />
      ) : (
        <>
          {/* 4-column x 2-row Dense KPI Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <Surface className="p-4">
              <div className="text-xs font-medium text-slate-500">Total Company Spend</div>
              <div className="mt-1.5 font-mono tabular-nums text-2xl font-semibold text-slate-900">
                {formatMoney(data.kpis.totalSpendMinor, currency, locale)}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Selected window · Verified ledger
              </div>
            </Surface>

            <Surface className="p-4">
              <div className="text-xs font-medium text-slate-500">December Monthly Spend</div>
              <div className="mt-1.5 font-mono tabular-nums text-2xl font-semibold text-slate-900">
                {formatMoney(data.kpis.monthlySpendMinor, currency, locale)}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {data.kpis.activeCardsCount} active corporate cards
              </div>
            </Surface>

            <Surface className="p-4">
              <div className="text-xs font-medium text-slate-500">Remaining Active Budget</div>
              <div className="mt-1.5 font-mono tabular-nums text-2xl font-semibold text-slate-900">
                {formatMoney(data.kpis.totalBudgetRemainingMinor, currency, locale)}
              </div>
              <div className="mt-1 text-xs text-slate-500 tabular-nums">
                of {formatMoney(data.kpis.totalBudgetAllocatedMinor, currency, locale)} allocated
              </div>
            </Surface>

            <Surface className="p-4">
              <div className="text-xs font-medium text-slate-500">Pending Actions</div>
              <div className="mt-1.5 font-mono tabular-nums text-2xl font-semibold text-slate-900">
                {formatMoney(
                  data.kpis.pendingApprovalsMinor + data.kpis.outstandingBillsMinor,
                  currency,
                  locale
                )}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {data.kpis.pendingApprovalsCount} approvals · {data.kpis.outstandingBillsCount} bills ·{' '}
                {data.kpis.pendingReimbursementsCount} reimb.
              </div>
            </Surface>
          </div>

          {/* Charts Row */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <Surface className="lg:col-span-7 p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="font-display text-sm font-semibold text-slate-900">Spending Over Time</h2>
                  <p className="text-xs text-slate-500">Monthly approved and pending expenditure ({currency})</p>
                </div>
              </div>
              {data.spendOverTime.length === 0 ? (
                <EmptyState title="No spending records" description="Submit expenses to populate monthly spend trends." />
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={data.spendOverTime} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} width={60} />
                      <Tooltip
                        formatter={(val) => [formatMoney(Math.round(Number(val ?? 0) * 100), currency, locale), 'Spend']}
                        contentStyle={{ fontSize: '12px', borderRadius: '8px', borderColor: '#E2E8F0' }}
                      />
                      <Area
                        type="monotone"
                        dataKey="amountMajor"
                        stroke="#0F5132"
                        strokeWidth={2}
                        fill="#0F5132"
                        fillOpacity={0.12}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Surface>

            <Surface className="lg:col-span-5 p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="font-display text-sm font-semibold text-slate-900">Spending by Department</h2>
                  <p className="text-xs text-slate-500">Cost allocation across organizational units</p>
                </div>
              </div>
              {data.spendByDepartment.length === 0 ? (
                <EmptyState title="No department spend" description="Department totals appear once expenses are logged." />
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.spendByDepartment} layout="vertical" margin={{ top: 4, right: 16, left: 10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                      <XAxis type="number" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                      <YAxis
                        type="category"
                        dataKey="name"
                        tick={{ fontSize: 11, fill: '#334155' }}
                        width={100}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        formatter={(val) => [formatMoney(Math.round(Number(val ?? 0) * 100), currency, locale), 'Spend']}
                        contentStyle={{ fontSize: '12px', borderRadius: '8px', borderColor: '#E2E8F0' }}
                      />
                      <Bar dataKey="amountMajor" fill="#0F5132" radius={[0, 4, 4, 0]} barSize={20} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Surface>
          </div>

          {/* Budget Utilization & Actionable Alerts */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <Surface className="lg:col-span-7 p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-sm font-semibold text-slate-900">Budget Utilization</h2>
                <button
                  type="button"
                  onClick={() => setActiveRoute('budgets')}
                  className="text-xs font-medium text-[#0F5132] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>View All Budgets</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
              {data.budgetSummaries.length === 0 ? (
                <EmptyState title="No active budgets" description="Create a department or category budget to track utilization." />
              ) : (
                <div className="space-y-4">
                  {data.budgetSummaries.map((b) => (
                    <div key={b.id} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-900">
                          {b.name} <span className="text-slate-500 font-normal">· {b.scopeLabel}</span>
                        </span>
                        <span className="font-mono tabular-nums text-slate-700">
                          {formatMoney(b.spentMinor, b.currency, locale)} / {formatMoney(b.allocatedMinor, b.currency, locale)} ({b.utilizationPct}%)
                        </span>
                      </div>
                      <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            b.utilizationPct >= 90
                              ? 'bg-red-600'
                              : b.utilizationPct >= 75
                                ? 'bg-amber-600'
                                : 'bg-[#0F5132]'
                          }`}
                          style={{ width: `${Math.min(100, b.utilizationPct)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Surface>

            <Surface className="lg:col-span-5 p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-sm font-semibold text-slate-900">Financial Alerts & Controls</h2>
              </div>
              {data.alerts.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">No threshold alerts or overdue obligations.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {data.alerts.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => setActiveRoute(a.route as NavRoute)}
                      className="w-full text-left py-2.5 flex items-start justify-between gap-3 hover:bg-slate-50 px-2 rounded-lg transition-colors cursor-pointer"
                    >
                      <div>
                        <div className="text-xs font-semibold text-slate-900">{a.title}</div>
                        <div className="text-xs text-slate-500 mt-0.5">{a.detail}</div>
                      </div>
                      <StatusLabel status={a.severity === 'HIGH' ? 'OVERDUE' : 'WARN'} />
                    </button>
                  ))}
                </div>
              )}
            </Surface>
          </div>

          {/* Recent Expenses & Recent Transactions */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <Surface className="lg:col-span-7 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-slate-900">Recent Expense Submissions</h2>
                <button
                  type="button"
                  onClick={() => setActiveRoute('expenses')}
                  className="text-xs font-medium text-[#0F5132] hover:underline cursor-pointer"
                >
                  View Ledger
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 text-[11px] font-medium text-slate-500">
                      <th className="py-2.5 px-4">Reference</th>
                      <th className="py-2.5 px-4">Vendor</th>
                      <th className="py-2.5 px-4">Date</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {data.recentExpenses.map((e) => (
                      <tr key={e.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">{e.referenceCode}</td>
                        <td className="py-2.5 px-4 font-medium text-slate-900 truncate max-w-[180px]">{e.vendorName}</td>
                        <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap">{formatDate(e.transactionDate, locale)}</td>
                        <td className="py-2.5 px-4">
                          <StatusLabel status={e.status} />
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                          {formatMoney(e.amountMinor, e.currency, locale)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Surface>

            <Surface className="lg:col-span-5 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h2 className="font-display text-sm font-semibold text-slate-900">Recent Card Feed</h2>
                  <p className="text-[11px] text-slate-500">Simulated transaction records</p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveRoute('transactions')}
                  className="text-xs font-medium text-[#0F5132] hover:underline cursor-pointer"
                >
                  Reconcile
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {data.recentTransactions.map((t) => (
                  <div key={t.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 truncate">{t.merchant}</div>
                      <div className="text-[11px] text-slate-500">
                        {formatDate(t.transactionDate, locale)} · {t.linkedExpenseId ? 'Matched' : 'Unmatched'}
                      </div>
                    </div>
                    <div className="font-mono tabular-nums font-medium text-slate-900 shrink-0">
                      {formatMoney(t.amountMinor, t.currency, locale)}
                    </div>
                  </div>
                ))}
              </div>
            </Surface>
          </div>
        </>
      )}
    </div>
  );
}
