import React, { useEffect, useState } from 'react';
import { CreditCard, Link2, PauseCircle, PlayCircle, Plus, Sliders, XCircle } from 'lucide-react';
import { calculateUtilizationPct, formatDate, formatMoney, minorToMajorInput, parseMajorToMinor } from '../../lib/formatting/money.ts';
import type { CorporateCard, Expense, MemberWithProfile, Transaction } from '../../types/domain.ts';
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

interface EnrichedCard extends CorporateCard {
  cardholderName: string;
  departmentName: string;
}

interface EnrichedTransaction extends Transaction {
  cardholderName: string;
  cardLast4: string;
  linkedExpenseRef: string | null;
}

export function CardsView() {
  const { activeOrg, can, api, notify } = useAuth();
  const [cards, setCards] = useState<EnrichedCard[]>([]);
  const [members, setMembers] = useState<MemberWithProfile[]>([]);
  const [loading, setLoading] = useState(true);

  const [issueOpen, setIssueOpen] = useState(false);
  const [cardholderUserId, setCardholderUserId] = useState('');
  const [nickname, setNickname] = useState('');
  const [cardType, setCardType] = useState<'VIRTUAL' | 'PHYSICAL'>('VIRTUAL');
  const [dailyLimit, setDailyLimit] = useState('1000');
  const [monthlyLimit, setMonthlyLimit] = useState('5000');

  const [editCard, setEditCard] = useState<EnrichedCard | null>(null);
  const [editDaily, setEditDaily] = useState('');
  const [editMonthly, setEditMonthly] = useState('');

  const currency = activeOrg?.currency ?? 'USD';
  const locale = activeOrg?.locale ?? 'en-US';

  async function loadCards() {
    if (!activeOrg) return;
    setLoading(true);
    try {
      const [cardsRes, memRes] = await Promise.all([
        api.get<{ cards: EnrichedCard[] }>('/cards'),
        api.get<{ members: MemberWithProfile[] }>('/members'),
      ]);
      setCards(cardsRes.cards);
      setMembers(memRes.members);
      if (memRes.members[0] && !cardholderUserId) {
        setCardholderUserId(memRes.members[0].userId);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load corporate cards.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadCards();
  }, [activeOrg]);

  async function handleIssueCard(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.post('/cards', {
        cardholderUserId,
        nickname,
        cardType,
        dailyLimitMinor: parseMajorToMinor(dailyLimit, currency),
        monthlyLimitMinor: parseMajorToMinor(monthlyLimit, currency),
        allowedCategories: [],
      });
      notify('success', 'Simulated corporate card record created.');
      setIssueOpen(false);
      setNickname('');
      await loadCards();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create card.');
    }
  }

  async function handleUpdateControls(e: React.FormEvent) {
    e.preventDefault();
    if (!editCard) return;
    try {
      await api.patch(`/cards/${editCard.id}/controls`, {
        dailyLimitMinor: parseMajorToMinor(editDaily, currency),
        monthlyLimitMinor: parseMajorToMinor(editMonthly, currency),
        allowedCategories: editCard.controls.allowedCategories,
        blockedMerchants: editCard.controls.blockedMerchants,
      });
      notify('success', 'Card spending controls updated.');
      setEditCard(null);
      await loadCards();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to update controls.');
    }
  }

  async function handleStatusChange(cardId: string, status: 'ACTIVE' | 'SUSPENDED' | 'TERMINATED') {
    try {
      await api.patch(`/cards/${cardId}/status`, { status });
      notify('info', `Card status updated to ${status}.`);
      await loadCards();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update card status.');
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Corporate Cards"
        subtitle="Card limits, merchant controls, and fictitious card records (requires Stripe Issuing for live bank issuance)"
        actions={
          can('cards:manage') && (
            <Button onClick={() => setIssueOpen(true)}>
              <Plus className="w-4 h-4" />
              <span>Issue Simulated Card</span>
            </Button>
          )
        }
      />

      <div className="p-3.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
        <span>
          <strong className="text-slate-900">Simulated Card Architecture:</strong> Fictitious last-4 identifiers only. Real PANs, CVVs, and live card network authorization require an issuing partner key.
        </span>
        <StatusLabel status="SIMULATED_DEV" />
      </div>

      {loading ? (
        <TableSkeleton rows={4} cols={4} />
      ) : cards.length === 0 ? (
        <EmptyState title="No corporate cards" description="Issue a simulated virtual or physical card record to manage team spending limits." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {cards.map((card) => {
            const pct = calculateUtilizationPct(card.monthlySpentMinor, card.controls.monthlyLimitMinor);
            const remaining = Math.max(0, card.controls.monthlyLimitMinor - card.monthlySpentMinor);
            return (
              <Surface key={card.id} className="p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <CreditCard className="w-4 h-4 text-[#0F5132]" />
                      <h3 className="font-display text-sm font-semibold text-slate-900">{card.nickname}</h3>
                    </div>
                    <div className="text-xs text-slate-500 mt-1">
                      {card.cardholderName} · {card.departmentName} · {card.cardType} ·{' '}
                      <span className="font-mono">•••• {card.fictitiousLast4}</span>
                    </div>
                  </div>
                  <StatusLabel status={card.status} />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-600">Monthly Allowance Used</span>
                    <span className="font-mono tabular-nums font-medium text-slate-900">
                      {formatMoney(card.monthlySpentMinor, card.currency, locale)} /{' '}
                      {formatMoney(card.controls.monthlyLimitMinor, card.currency, locale)} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${pct >= 90 ? 'bg-red-600' : pct >= 75 ? 'bg-amber-600' : 'bg-[#0F5132]'}`}
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>Available: {formatMoney(remaining, card.currency, locale)}</span>
                    <span>
                      Daily cap: {formatMoney(card.controls.dailyLimitMinor, card.currency, locale)} ·{' '}
                      {card.controls.enforcedByProvider ? 'Provider Enforced' : 'App Control (Simulated)'}
                    </span>
                  </div>
                </div>

                {can('cards:manage') && card.status !== 'TERMINATED' && (
                  <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-end gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setEditCard(card);
                        setEditDaily(minorToMajorInput(card.controls.dailyLimitMinor, card.currency));
                        setEditMonthly(minorToMajorInput(card.controls.monthlyLimitMinor, card.currency));
                      }}
                    >
                      <Sliders className="w-3.5 h-3.5" />
                      <span>Controls</span>
                    </Button>
                    {card.status === 'ACTIVE' ? (
                      <Button size="sm" variant="secondary" onClick={() => handleStatusChange(card.id, 'SUSPENDED')}>
                        <PauseCircle className="w-3.5 h-3.5" />
                        <span>Freeze</span>
                      </Button>
                    ) : (
                      <Button size="sm" variant="secondary" onClick={() => handleStatusChange(card.id, 'ACTIVE')}>
                        <PlayCircle className="w-3.5 h-3.5" />
                        <span>Unfreeze</span>
                      </Button>
                    )}
                    <Button size="sm" variant="danger" onClick={() => handleStatusChange(card.id, 'TERMINATED')}>
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Terminate</span>
                    </Button>
                  </div>
                )}
              </Surface>
            );
          })}
        </div>
      )}

      <Modal open={issueOpen} onClose={() => setIssueOpen(false)} title="Issue Simulated Corporate Card">
        <form onSubmit={handleIssueCard} className="space-y-4">
          <FormField label="Assign Cardholder">
            <select value={cardholderUserId} onChange={(e) => setCardholderUserId(e.target.value)} className={inputClass}>
              {members.map((m) => (
                <option key={m.id} value={m.userId}>
                  {m.fullName} ({m.role})
                </option>
              ))}
            </select>
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Card Nickname">
              <input type="text" required value={nickname} onChange={(e) => setNickname(e.target.value)} className={inputClass} placeholder="e.g. Cloud Ops Virtual" />
            </FormField>
            <FormField label="Card Type">
              <select value={cardType} onChange={(e) => setCardType(e.target.value as 'VIRTUAL' | 'PHYSICAL')} className={inputClass}>
                <option value="VIRTUAL">Virtual</option>
                <option value="PHYSICAL">Physical</option>
              </select>
            </FormField>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FormField label={`Daily Limit (${currency})`}>
              <input type="number" step="0.01" required value={dailyLimit} onChange={(e) => setDailyLimit(e.target.value)} className={inputClass} />
            </FormField>
            <FormField label={`Monthly Limit (${currency})`}>
              <input type="number" step="0.01" required value={monthlyLimit} onChange={(e) => setMonthlyLimit(e.target.value)} className={inputClass} />
            </FormField>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setIssueOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create Simulated Card</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editCard)} onClose={() => setEditCard(null)} title="Update Card Controls" subtitle={editCard?.nickname}>
        <form onSubmit={handleUpdateControls} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <FormField label={`Daily Limit (${currency})`}>
              <input type="number" step="0.01" required value={editDaily} onChange={(e) => setEditDaily(e.target.value)} className={inputClass} />
            </FormField>
            <FormField label={`Monthly Limit (${currency})`}>
              <input type="number" step="0.01" required value={editMonthly} onChange={(e) => setEditMonthly(e.target.value)} className={inputClass} />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setEditCard(null)}>
              Cancel
            </Button>
            <Button type="submit">Save Limits</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function TransactionsView() {
  const { activeOrg, can, api, notify } = useAuth();
  const [txns, setTxns] = useState<EnrichedTransaction[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [matchTxn, setMatchTxn] = useState<EnrichedTransaction | null>(null);
  const [selectedExpId, setSelectedExpId] = useState('');

  const locale = activeOrg?.locale ?? 'en-US';

  async function loadData() {
    if (!activeOrg) return;
    setLoading(true);
    try {
      const [txnRes, expRes] = await Promise.all([
        api.get<{ transactions: EnrichedTransaction[] }>('/transactions'),
        api.get<{ expenses: Expense[] }>('/expenses'),
      ]);
      setTxns(txnRes.transactions);
      setExpenses(expRes.expenses);
      if (expRes.expenses[0]) setSelectedExpId(expRes.expenses[0].id);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load transactions.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [activeOrg]);

  async function handleMatch(e: React.FormEvent) {
    e.preventDefault();
    if (!matchTxn || !selectedExpId) return;
    try {
      await api.post(`/transactions/${matchTxn.id}/match`, { expenseId: selectedExpId });
      notify('success', 'Transaction reconciled with expense record.');
      setMatchTxn(null);
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Match failed.');
    }
  }

  const filtered = txns.filter((t) => {
    const q = search.trim().toLowerCase();
    return !q || t.merchant.toLowerCase().includes(q) || t.referenceCode.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Transactions"
        subtitle="Centralized card and payment feed with expense matching (simulated development feed)"
      />

      <Surface className="p-4">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search merchant or transaction reference..."
          className={inputClass}
        />
      </Surface>

      {loading ? (
        <TableSkeleton rows={5} cols={6} />
      ) : filtered.length === 0 ? (
        <EmptyState title="No transactions recorded" description="Simulated card transactions will appear here." />
      ) : (
        <Surface className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-4">Reference</th>
                  <th className="py-3 px-4">Merchant</th>
                  <th className="py-3 px-4">Cardholder</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Matched Expense</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                      {t.referenceCode}
                      {t.isSimulated && <span className="block text-[10px] text-slate-400">Simulated</span>}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900">
                      {t.merchant}
                      <span className="block text-[11px] font-normal text-slate-500">{t.category}</span>
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                      {t.cardholderName} · •••• {t.cardLast4}
                    </td>
                    <td className="py-3 px-4 text-slate-500 whitespace-nowrap">{formatDate(t.transactionDate, locale)}</td>
                    <td className="py-3 px-4">
                      <StatusLabel status={t.status} />
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {t.linkedExpenseRef ? (
                        <span className="font-mono text-[#0F5132] font-medium">{t.linkedExpenseRef}</span>
                      ) : can('transactions:match') ? (
                        <Button size="sm" variant="secondary" onClick={() => setMatchTxn(t)}>
                          <Link2 className="w-3.5 h-3.5" />
                          <span>Match Expense</span>
                        </Button>
                      ) : (
                        <span className="text-slate-400">Unmatched</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {formatMoney(t.amountMinor, t.currency, locale)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Surface>
      )}

      <Modal open={Boolean(matchTxn)} onClose={() => setMatchTxn(null)} title="Match Transaction to Expense" subtitle={matchTxn?.merchant}>
        <form onSubmit={handleMatch} className="space-y-4">
          <FormField label="Select Expense Record">
            <select value={selectedExpId} onChange={(e) => setSelectedExpId(e.target.value)} className={inputClass}>
              {expenses.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.referenceCode} — {e.vendorName} ({formatMoney(e.amountMinor, e.currency, locale)})
                </option>
              ))}
            </select>
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setMatchTxn(null)}>
              Cancel
            </Button>
            <Button type="submit">Confirm Reconciliation</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
