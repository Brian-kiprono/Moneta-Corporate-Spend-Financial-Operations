# Moneta — Enterprise Corporate Spend & Financial Operations Platform

## 1. Product Introduction
**Moneta** is a multi-tenant corporate expense management, procurement, accounts payable, budgeting, corporate card control, and financial reporting SaaS platform. Designed for finance teams, controllers, department managers, employees, and external auditors, Moneta enforces strict tenant isolation, role-based access control (RBAC), server-authoritative policy rules, decimal-safe minor-unit accounting, and immutable audit trails.

Moneta clearly separates **local development simulations** (simulated corporate cards, simulated ACH/SEPA reimbursement payouts, and simulated AP settlements) from **live external financial providers**, ensuring simulated transactions are never presented as real bank transfers.

---

## 2. Main Features
- **Financial Overview Dashboard**: Period-filtered KPIs (total spend, monthly spend, remaining budget, pending approvals, outstanding AP bills, active cards), Recharts spending visualizations, budget utilization bars, and data-driven threshold alerts.
- **Expense Management & Auditable Amendments**: Draft, submit, cancel, filter, paginate, and inspect expenses with live server-side policy evaluation and auditable post-approval amendments.
- **Private Receipt Storage & Signed Access**: PDF, JPEG, PNG, and WebP uploads validated by server-side magic-byte inspection, stored privately (never public URLs), and accessed via short-lived HMAC-signed URLs.
- **Multi-Step Approval Workflows**: Configurable role-based approval chains, sequential escalations, self-approval blocking, concurrent/duplicate decision protection, and immutable approval history.
- **Corporate Card Management (Simulation + Provider-Ready)**: Fictitious card directory (never stores PAN/CVV), daily/monthly spending limits, category controls, freeze/unfreeze/terminate actions, and transaction reconciliation.
- **Reimbursements & Accounts Payable (Bills)**: Out-of-pocket reimbursement claims, vendor directory, AP bill recording with overdue alerts, and clearly labeled simulated payout confirmations in development mode.
- **Budgets & Policy Controls**: Department, cost-center, and category budgets with minor-unit arithmetic and 75%/90%/100% threshold notifications, plus configurable `WARN`/`BLOCK` expense policies.
- **Financial Intelligence & Reports**: 10 structured financial reports with server-side filtering, formula-safe CSV export, and deterministic spending insights.
- **Multi-Tenant Organization & Administration**: Isolated companies, employee invitations, 5 RBAC roles (`OWNER`, `FINANCE_ADMIN`, `APPROVER`, `EMPLOYEE`, `AUDITOR`), audit logs, notification center, integration status panel, and subscription tier entitlements.

---

## 3. Screenshots
> **Placeholder Notice:** Add production screenshots under `docs/screenshots/` after running the application locally:
> - `docs/screenshots/dashboard.png` — Financial Overview Dashboard
> - `docs/screenshots/expenses.png` — Expense Ledger & Signed Receipt Detail
> - `docs/screenshots/approvals.png` — Multi-Step Approval Queue
> - `docs/screenshots/budgets.png` — Department Budget Utilization

---

## 4. Technology Stack
- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Lucide React, Recharts
- **Backend Server**: Node.js + Express (`server.ts`) with Vite middleware in development
- **Validation**: Zod (shared client & server schemas)
- **Database & Storage Target**: Supabase PostgreSQL (with Row Level Security migrations in `supabase/migrations/`) + Supabase Auth & Private Storage adapter, paired with an atomic file-backed relational store (`data/moneta-db.json`) for zero-Docker local development
- **Testing**: Vitest (`vitest run`) & TypeScript compiler checks (`tsc --noEmit`)

---

## 5. Architecture Overview
### Runtime Adaptation Note
The repository uses **React + TypeScript + Vite + Express (`server.ts`)** rather than Next.js App Router so the full-stack server and client run cohesively on a single port (`3000`) with zero external build friction. All security boundaries—server-verified sessions, RBAC checks, policy evaluation, minor-unit financial math, signed receipt URLs, and integration adapters—are enforced on the Express backend (`/api/*`) and mirrored in the Supabase PostgreSQL RLS schema.

### Runtime Modes (`APP_MODE`)
1. **`demo` (Default Local Mode)**: Uses the atomic local relational store seeded with two isolated fictional tenants (`Acme Cloud Technologies` in `USD` and `Nordic Precision GmbH` in `EUR`). Card issuing and payouts run in explicitly labeled simulation mode.
2. **`connected_dev`**: Connects to configured Supabase / external provider credentials in development while retaining dev ergonomics.
3. **`production`**: Disables demo login shortcuts and demo resets, never seeds sample data automatically, and blocks simulated financial payouts unless live provider keys are configured.

---

## 6. Project Structure
```text
├── server.ts                          # Express + Vite full-stack server entrypoint
├── supabase/
│   ├── config.toml                    # Local Supabase CLI configuration
│   ├── migrations/
│   │   ├── 001_initial_schema.sql     # PostgreSQL tables, constraints, minor-unit columns
│   │   └── 002_rls_policies.sql       # Multi-tenant RLS policies & private receipt bucket
│   └── seed.sql                       # Idempotent SQL seed for fictional demo tenants
├── src/
│   ├── config/                        # Centralized branding, navigation, RBAC, SaaS plans
│   ├── types/                         # Shared TypeScript domain interfaces
│   ├── lib/                           # Money math, Zod schemas, typed API client
│   ├── server/
│   │   ├── adapters/providers.ts      # Supabase, payment, card, OCR, email, storage adapters
│   │   ├── db/                        # Seed data & transactional atomic store
│   │   ├── security/crypto.ts         # scrypt hashing, HMAC sessions, magic-byte & path guards
│   │   ├── services/financeEngine.ts  # Policies, approvals, budgets, insights, reports
│   │   └── routes/api.ts              # Multi-tenant REST API router
│   ├── features/                      # Modular UI screens per domain
│   └── components/                    # AppShell & reusable UI primitives
├── tests/unit/financeEngine.test.ts   # Unit & cross-tenant HTTP integration tests
├── vercel.json                        # Vercel build & security header configuration
└── netlify.toml                       # Netlify build & security header configuration
```

---

## 7. Prerequisites
- **Node.js** `v20.18+` or `v22+` (LTS recommended)
- **npm** `v10+`
- **Git** and **Visual Studio Code** (recommended extensions: ESLint, Tailwind CSS IntelliSense)
- **Optional**: Supabase CLI & Docker Desktop (only if running a local PostgreSQL/Supabase instance)

---

## 8. Installation Instructions (Windows & Visual Studio Code)
Run all commands from the **project root directory**:

```powershell
# 1. Clone the repository
git clone YOUR_GITHUB_REPOSITORY_URL
cd corporate-expense-platform

# 2. Open in Visual Studio Code
code .

# 3. Install dependencies
npm install
```

---

## 9. Local Development Instructions
Start the full-stack development server (Express API + Vite frontend on port `3000`):

```powershell
npm run dev
```

Open `http://localhost:3000` in your browser.

---

## 10. Environment Variable Configuration
Copy `.env.example` to `.env` in the project root:

```powershell
Copy-Item .env.example .env
```

Key variables:
- `APP_MODE`: `"demo"` | `"connected_dev"` | `"production"`
- `PORT`: `"3000"`
- `SESSION_SECRET`: Cryptographically random 32+ char string (required in production)
- `SUPABASE_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`: Optional Supabase project credentials
- `STRIPE_ISSUING_SECRET_KEY`, `PAYMENT_PROVIDER_API_KEY`, `RESEND_API_KEY`, `OCR_PROVIDER_API_KEY`, `FX_PROVIDER_API_KEY`: Optional server-side provider keys (never expose with `VITE_`)

---

## 11. Supabase Project Setup
Frontend hosting (Vercel/Netlify) and backend persistence (Supabase) are configured independently:
1. Create a project at [supabase.com](https://supabase.com).
2. Copy your Project URL, `anon` public key, and `service_role` secret key into your `.env` (local) and hosting dashboard environment variables (production). Never expose `SUPABASE_SERVICE_ROLE_KEY` in client bundles.

---

## 12. Database Migration Instructions
Using the Supabase CLI (from the project root):

```powershell
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push
```

Or run `supabase/migrations/001_initial_schema.sql` followed by `supabase/migrations/002_rls_policies.sql` inside the Supabase SQL Editor.

---

## 13. Database Seeding Instructions
- **Local Zero-Docker Demo Mode**: Automatic on first boot when `APP_MODE=demo` (persisted to `data/moneta-db.json`). You can reset demo data anytime via **Administration → Security → Reset Demo Data**.
- **PostgreSQL / Supabase**: Run `supabase/seed.sql` manually in development environments only. Never run demo seeds against production organizations.

---

## 14. Authentication Configuration
- Passwords are salted and hashed server-side using `crypto.scryptSync` and verified with `crypto.timingSafeEqual`.
- Active sessions use HMAC-SHA256 signed `Bearer` tokens stored strictly in React memory (never `localStorage` or `sessionStorage`).
- For demo testing, click any role card on the sign-in screen or log in manually with password `MonetaDemo!2026`.

---

## 15. Storage Configuration
- Receipt uploads (`PDF`, `JPEG`, `PNG`, `WebP`, max 5 MB) undergo **magic-byte signature inspection** on the server.
- Local mode saves files inside `storage/receipts/<organizationId>/` (gitignored) with path-traversal confinement (`path.resolve` boundary check).
- Access requires an authorized session to request a 5-minute HMAC-signed preview URL (`/api/public/receipt-file/:id?token=...`).
- When Supabase is configured, `002_rls_policies.sql` provisions a private `receipts` bucket enforcing tenant isolation.

---

## 16. Demonstration Mode Instructions
With `APP_MODE="demo"`:
- Switch between **Acme Cloud Technologies (USD)** and **Nordic Precision GmbH (EUR)** or sign in as `OWNER`, `FINANCE_ADMIN`, `APPROVER`, `EMPLOYEE`, or `AUDITOR`.
- Note that `elena.vance@acmecloud.io` is `OWNER` of Acme Cloud and `AUDITOR` of Nordic Precision—demonstrating real per-organization RBAC enforcement.
- Simulated card issuance and payouts are visibly labeled `Simulated (Dev)`.

---

## 17. Production Mode Instructions
Set `APP_MODE="production"`, `NODE_ENV="production"`, a strong `SESSION_SECRET`, and configure Supabase + payment/issuing credentials before running:

```powershell
npm run build
npm start
```

In production mode, demo quick-login and demo reset endpoints return `403`, and simulated payouts are blocked.

---

## 18. API Integration Setup
Each external capability uses a clean adapter interface in `src/server/adapters/providers.ts` and reports honest status in **Administration → Integrations**:
- **Stripe Issuing** (`STRIPE_ISSUING_SECRET_KEY`): Live corporate card issuance & network spend controls.
- **Payment Rail** (`PAYMENT_PROVIDER_API_KEY`): Live ACH/SEPA reimbursement & bill disbursements.
- **Resend Email** (`RESEND_API_KEY`): Transactional invitations and approval digest emails.
- **Receipt OCR** (`OCR_PROVIDER_API_KEY`): Automated line-item extraction (manual entry active when unconfigured).
- **Accounting Sync** (`ACCOUNTING_CLIENT_ID`, `ACCOUNTING_CLIENT_SECRET`): QuickBooks/Xero GL export sync.

---

## 19. Testing Instructions
Run TypeScript checks and the Vitest automated test suite from the project root:

```powershell
npm run lint
npm test
```

The test suite verifies minor-unit arithmetic, CSV formula-injection escaping, scrypt hashing, HMAC signed tokens, magic-byte validation, path traversal blocking, RBAC permission boundaries, policy blocking, self-approval prevention, duplicate approval concurrency guards, and cross-tenant HTTP `403` isolation.

---

## 20. Security Architecture
- **Tenant Isolation**: `X-Organization-Id` is validated against active `organization_members` on every request; PostgreSQL RLS policies enforce `is_org_member` and `has_org_role`.
- **RBAC**: Every API endpoint checks explicit backend permissions (`requirePerm(...)`).
- **Financial Integrity**: Integer minor units (`amountMinor`), atomic transactional snapshots (`withTransaction`), auditable post-approval amendments, and immutable audit logs.
- **HTTP Hardening**: Security headers (`CSP`, `HSTS`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`), rate limiting on auth routes, and zero secrets in client bundles.

---

## 21. Deployment to Vercel
1. Push your repository to GitHub.
2. Import the repository in [Vercel](https://vercel.com).
3. `vercel.json` is preconfigured for Vite static output + security headers. Note: For full persistent backend routes in serverless hosting, deploy `server.ts` as a Node service (e.g., Cloud Run / Railway / Render) or wire Supabase directly via `supabase/migrations/` and Vercel Serverless Functions.
4. Set environment variables (`SUPABASE_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET`) in the Vercel Project Settings—never commit `.env`.

---

## 22. Deployment to Netlify
1. Connect the GitHub repository in [Netlify](https://app.netlify.com).
2. `netlify.toml` configures `npm run build`, publish directory `dist`, and security headers.
3. Configure environment variables in Netlify Site Settings and link your external Supabase backend independently.

---

## 23. GitHub Publication Instructions
Before pushing, verify `.env`, `data/`, `storage/`, and `node_modules/` are ignored via `.gitignore`. Run from the project root:

```bash
git init
git add .
git commit -m "Initial corporate expense management platform"
git branch -M main
git remote add origin YOUR_GITHUB_REPOSITORY_URL
git push -u origin main
```

---

## 24. Troubleshooting
- **Port 3000 already in use**: Stop any existing Node/Vite process or set `PORT=3001` in `.env`.
- **Forgot demo password**: All demo accounts share `MonetaDemo!2026` in demo mode, or use one-click Demo Sign-In on the login screen.
- **Receipt upload rejected**: Ensure the file is genuinely a PDF, JPEG, PNG, or WebP under 5 MB (spoofed extensions fail magic-byte validation).

---

## 25. Known Limitations
- Local zero-Docker development persists state in `data/moneta-db.json` and `storage/receipts/`; multi-instance horizontal scaling requires connecting Supabase PostgreSQL & Storage via the provided migrations.
- Real corporate card issuance, ACH/SEPA payouts, OCR extraction, and ERP sync require valid third-party provider credentials and compliance onboarding.

---

## 26. Future Extension Points
- Automated Receipt OCR line-item extraction via `OCR_PROVIDER_API_KEY`
- QuickBooks Online / Xero bi-directional GL sync
- Live FX rate snapshots with base-currency audit columns
- Stripe Issuing webhook listener for real-time card authorization decisions
- Playwright end-to-end browser suite

---

## 27. License
Licensed under the [MIT License](./LICENSE).
