import React, { useState } from 'react';
import { ArrowRight, Building2, Lock, ShieldCheck } from 'lucide-react';
import { BRANDING } from '../../config/branding.ts';
import { Button, FormField, inputClass } from '../../components/ui/Primitives.tsx';
import { useAuth } from './AuthContext.tsx';

export function AuthScreen() {
  const { mode, demoAccounts, login, demoLogin, register, api, notify } = useAuth();
  const [tab, setTab] = useState<'login' | 'register' | 'reset'>('login');
  const [email, setEmail] = useState('elena.vance@acmecloud.io');
  const [password, setPassword] = useState('MonetaDemo!2026');
  const [fullName, setFullName] = useState('');
  const [orgName, setOrgName] = useState('');
  const [countryCode, setCountryCode] = useState('US');
  const [currency, setCurrency] = useState('USD');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetMessage, setResetMessage] = useState<string | null>(null);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await register({
        fullName,
        email,
        password,
        organizationName: orgName,
        countryCode,
        currency,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReset(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setResetMessage(null);
    setSubmitting(true);
    try {
      const res = await api.post<{ message: string }>('/auth/password-reset', { email });
      setResetMessage(res.message);
      notify('info', 'Password reset request processed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset request failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F8FA] flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column: Auth Form */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
          <div className="flex items-center justify-between border-b border-slate-100 pb-5">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#0F5132] flex items-center justify-center text-white font-display font-bold text-sm">
                M
              </div>
              <span className="font-display text-xl font-bold tracking-tight text-slate-900">
                {BRANDING.productName}
              </span>
            </div>
            <span className="text-xs font-medium text-slate-500">
              {mode === 'production' ? 'Production Mode' : 'Local Demo Mode'}
            </span>
          </div>

          <div className="mt-6 flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setError(null);
              }}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                tab === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('register');
                setError(null);
              }}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                tab === 'register' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Create Organization
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('reset');
                setError(null);
              }}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                tab === 'reset' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Reset Password
            </button>
          </div>

          {error && (
            <div className="mt-4 p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
              {error}
            </div>
          )}

          {resetMessage && (
            <div className="mt-4 p-3 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-700">
              {resetMessage}
            </div>
          )}

          {tab === 'login' && (
            <form onSubmit={handleLogin} className="mt-5 space-y-4">
              <FormField label="Work Email">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputClass}
                  placeholder="name@company.com"
                />
              </FormField>
              <FormField label="Password">
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={inputClass}
                  placeholder="Enter your password"
                />
              </FormField>
              <Button type="submit" disabled={submitting} className="w-full">
                <Lock className="w-4 h-4" />
                <span>{submitting ? 'Signing in...' : 'Sign In'}</span>
              </Button>
            </form>
          )}

          {tab === 'register' && (
            <form onSubmit={handleRegister} className="mt-5 space-y-4">
              <FormField label="Full Name">
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className={inputClass}
                  placeholder="Jordan Rivera"
                />
              </FormField>
              <FormField label="Work Email">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputClass}
                  placeholder="jordan@company.com"
                />
              </FormField>
              <FormField label="Password (min 8 characters)">
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={inputClass}
                />
              </FormField>
              <FormField label="Organization Name">
                <input
                  type="text"
                  required
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  className={inputClass}
                  placeholder="Northstar BioLabs Inc."
                />
              </FormField>
              <div className="grid grid-cols-2 gap-3">
                <FormField label="Country">
                  <select
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value)}
                    className={inputClass}
                  >
                    <option value="US">United States (US)</option>
                    <option value="GB">United Kingdom (GB)</option>
                    <option value="DE">Germany (DE)</option>
                    <option value="CA">Canada (CA)</option>
                    <option value="SG">Singapore (SG)</option>
                  </select>
                </FormField>
                <FormField label="Operating Currency">
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className={inputClass}
                  >
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="GBP">GBP (£)</option>
                    <option value="CAD">CAD ($)</option>
                    <option value="SGD">SGD ($)</option>
                  </select>
                </FormField>
              </div>
              <Button type="submit" disabled={submitting} className="w-full">
                <Building2 className="w-4 h-4" />
                <span>{submitting ? 'Creating Tenant...' : 'Create Organization & Sign In'}</span>
              </Button>
            </form>
          )}

          {tab === 'reset' && (
            <form onSubmit={handleReset} className="mt-5 space-y-4">
              <FormField label="Account Email">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputClass}
                />
              </FormField>
              <Button type="submit" disabled={submitting} className="w-full">
                <span>{submitting ? 'Sending...' : 'Request Password Reset'}</span>
              </Button>
            </form>
          )}
        </div>

        {/* Right Column: Multi-Tenant Demo Switcher & Architecture Overview */}
        <div className="lg:col-span-6 space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center gap-2 text-xs font-medium text-[#0F5132]">
              <ShieldCheck className="w-4 h-4" />
              <span>Multi-Tenant Isolation & RBAC Verification</span>
            </div>
            <h2 className="mt-2 font-display text-lg font-semibold text-slate-900">
              Enterprise Spend & Financial Operations
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
              Sign in as any role across two isolated companies below to inspect multi-step approvals,
              policy controls, budgets, corporate cards, and cross-tenant boundaries.
            </p>

            {mode !== 'production' && demoAccounts.length > 0 && (
              <div className="mt-5 divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                {demoAccounts.map((acc) => (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => demoLogin(acc.email, acc.memberships[0]?.organizationId)}
                    className="w-full text-left px-4 py-3 bg-white hover:bg-slate-50 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">{acc.fullName}</div>
                      <div className="text-xs text-slate-500 truncate">
                        {acc.title} · {acc.memberships.map((m) => `${m.organizationName} (${m.role})`).join(' / ')}
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
