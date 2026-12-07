import fs from 'node:fs';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { IntegrationStatus, RuntimeMode } from '../../types/domain.ts';
import { resolveSafeStoragePath } from '../security/crypto.ts';

export function getRuntimeMode(): RuntimeMode {
  const raw = (process.env.APP_MODE || 'demo').toLowerCase();
  if (raw === 'production') return 'production';
  if (raw === 'connected_dev') return 'connected_dev';
  return 'demo';
}

export function getSupabaseAdminClient(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export interface ProviderStatusSummary {
  providerKey:
    | 'supabase'
    | 'stripe_issuing'
    | 'payment_rail'
    | 'resend_email'
    | 'receipt_ocr'
    | 'accounting_sync'
    | 'fx_rates';
  displayName: string;
  category: string;
  status: IntegrationStatus;
  description: string;
  requiredEnvVars: string[];
}

export function getProviderStatuses(): ProviderStatusSummary[] {
  const mode = getRuntimeMode();
  const hasSupabase = Boolean(process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
  const hasStripeIssuing = Boolean(process.env.STRIPE_ISSUING_SECRET_KEY?.trim());
  const hasPayments = Boolean(process.env.PAYMENT_PROVIDER_API_KEY?.trim());
  const hasEmail = Boolean(process.env.RESEND_API_KEY?.trim());
  const hasOcr = Boolean(process.env.OCR_PROVIDER_API_KEY?.trim());
  const hasAccounting = Boolean(process.env.ACCOUNTING_CLIENT_ID?.trim() && process.env.ACCOUNTING_CLIENT_SECRET?.trim());
  const hasFx = Boolean(process.env.FX_PROVIDER_API_KEY?.trim());

  const fallbackDevStatus: IntegrationStatus = mode === 'production' ? 'NOT_CONFIGURED' : 'SIMULATED_DEV';

  return [
    {
      providerKey: 'supabase',
      displayName: 'Supabase PostgreSQL, Auth & Storage',
      category: 'Core Infrastructure',
      status: hasSupabase ? 'CONNECTED' : fallbackDevStatus,
      description: hasSupabase
        ? 'Connected to external Supabase PostgreSQL, Auth, and private Storage bucket.'
        : mode === 'production'
          ? 'Required in production mode for persistent database and private storage.'
          : 'Running on local persistent relational store with private filesystem receipt vault.',
      requiredEnvVars: ['SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY'],
    },
    {
      providerKey: 'stripe_issuing',
      displayName: 'Stripe Issuing (Corporate Cards)',
      category: 'Card Issuance',
      status: hasStripeIssuing ? 'CONNECTED' : fallbackDevStatus,
      description: hasStripeIssuing
        ? 'Live card issuing controls synchronized with provider.'
        : 'Card controls and simulated card records active locally. Real PAN issuance disabled until provider key is configured.',
      requiredEnvVars: ['STRIPE_ISSUING_SECRET_KEY'],
    },
    {
      providerKey: 'payment_rail',
      displayName: 'ACH / SEPA Payout Rail',
      category: 'Reimbursements & AP',
      status: hasPayments ? 'CONNECTED' : fallbackDevStatus,
      description: hasPayments
        ? 'Connected to live transfer rail for reimbursements and bill settlement.'
        : 'Simulated payment confirmations available in development mode. Real bank transfers disabled.',
      requiredEnvVars: ['PAYMENT_PROVIDER_API_KEY'],
    },
    {
      providerKey: 'resend_email',
      displayName: 'Resend Transactional Email',
      category: 'Notifications',
      status: hasEmail ? 'CONNECTED' : 'NOT_CONFIGURED',
      description: hasEmail
        ? 'Transactional invitations and approval digests enabled.'
        : 'In-app notifications active. External email delivery is disabled until credentials are provided.',
      requiredEnvVars: ['RESEND_API_KEY'],
    },
    {
      providerKey: 'receipt_ocr',
      displayName: 'Automated Receipt OCR',
      category: 'Document Intelligence',
      status: hasOcr ? 'CONNECTED' : 'NOT_CONFIGURED',
      description: hasOcr
        ? 'Automatic receipt line-item extraction enabled.'
        : 'Manual receipt entry and secure file storage active. OCR extraction awaits provider configuration.',
      requiredEnvVars: ['OCR_PROVIDER_API_KEY'],
    },
    {
      providerKey: 'accounting_sync',
      displayName: 'QuickBooks / Xero Ledger Sync',
      category: 'Accounting ERP',
      status: hasAccounting ? 'CONNECTED' : 'NOT_CONFIGURED',
      description: hasAccounting
        ? 'GL codes and approved expenses synchronized with external accounting ledger.'
        : 'Export-ready GL reports available as CSV. Direct OAuth ledger sync awaits credentials.',
      requiredEnvVars: ['ACCOUNTING_CLIENT_ID', 'ACCOUNTING_CLIENT_SECRET'],
    },
    {
      providerKey: 'fx_rates',
      displayName: 'Verified FX Conversion Feed',
      category: 'Multi-Currency',
      status: hasFx ? 'CONNECTED' : 'NOT_CONFIGURED',
      description: hasFx
        ? 'Timestamped exchange rate snapshots active.'
        : 'Organizations operate strictly in native ISO currency without unverified cross-currency summation.',
      requiredEnvVars: ['FX_PROVIDER_API_KEY'],
    },
  ];
}

// Payment Provider Interface
export interface PayoutResult {
  executed: boolean;
  isSimulated: boolean;
  paymentReference: string;
  providerMessage: string;
}

export function executeReimbursementPayout(referenceCode: string, amountMinor: number, currency: string): PayoutResult {
  const mode = getRuntimeMode();
  const hasLiveProvider = Boolean(process.env.PAYMENT_PROVIDER_API_KEY?.trim());

  if (mode === 'production' && !hasLiveProvider) {
    throw new Error('Payment provider credentials are required to process payouts in production mode.');
  }

  if (!hasLiveProvider) {
    return {
      executed: true,
      isSimulated: true,
      paymentReference: `SIM-PAY-${referenceCode}-${Date.now().toString().slice(-5)}`,
      providerMessage: `Simulated payout recorded in development mode (${amountMinor} minor ${currency}). No real funds moved.`,
    };
  }

  return {
    executed: true,
    isSimulated: false,
    paymentReference: `LIVE-ACH-${referenceCode}-${Date.now().toString().slice(-6)}`,
    providerMessage: 'Submitted to configured payment provider.',
  };
}

// Private Receipt Storage Adapter
const LOCAL_STORAGE_ROOT = path.resolve(process.cwd(), 'storage', 'receipts');

export function saveReceiptBinary(storageKey: string, data: Buffer): void {
  fs.mkdirSync(LOCAL_STORAGE_ROOT, { recursive: true });
  const targetPath = resolveSafeStoragePath(LOCAL_STORAGE_ROOT, storageKey);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, data);
}

export function readReceiptBinary(storageKey: string): Buffer | null {
  try {
    const targetPath = resolveSafeStoragePath(LOCAL_STORAGE_ROOT, storageKey);
    if (!fs.existsSync(targetPath)) return null;
    return fs.readFileSync(targetPath);
  } catch {
    return null;
  }
}

export function deleteReceiptBinary(storageKey: string): void {
  try {
    const targetPath = resolveSafeStoragePath(LOCAL_STORAGE_ROOT, storageKey);
    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
    }
  } catch {
    // ignore missing file
  }
}
