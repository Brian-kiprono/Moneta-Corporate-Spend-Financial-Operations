import { describe, expect, it } from 'vitest';
import express from 'express';
import { hasPermission } from '../../src/config/rbac.ts';
import { escapeCsvCell, formatMoney, parseMajorToMinor } from '../../src/lib/formatting/money.ts';
import { createSeededDemoDatabase } from '../../src/server/db/seed.ts';
import { createApiRouter } from '../../src/server/routes/api.ts';
import {
  hashPassword,
  resolveSafeStoragePath,
  signReceiptAccessToken,
  signSessionToken,
  validateReceiptMagicBytes,
  verifyPassword,
  verifyReceiptAccessToken,
  verifySessionToken,
} from '../../src/server/security/crypto.ts';
import {
  computeBudgetMetrics,
  evaluateExpensePolicies,
  processApprovalDecision,
} from '../../src/server/services/financeEngine.ts';

describe('Monetary & CSV Safety', () => {
  it('parses major currency strings into exact integer minor units without floating-point drift', () => {
    expect(parseMajorToMinor('19.99', 'USD')).toBe(1999);
    expect(parseMajorToMinor('1250.50', 'EUR')).toBe(125050);
    expect(parseMajorToMinor('500', 'JPY')).toBe(500);
    expect(formatMoney(1999, 'USD', 'en-US')).toBe('$19.99');
  });

  it('neutralizes CSV spreadsheet formula injection payloads', () => {
    expect(escapeCsvCell('=CMD("calc")')).toBe('"\'=CMD(""calc"")"');
    expect(escapeCsvCell('+1+1')).toBe("'+1+1");
    expect(escapeCsvCell('Acme, Inc.')).toBe('"Acme, Inc."');
  });
});

describe('Security Primitives', () => {
  it('hashes and verifies passwords with scrypt timing-safe comparison', () => {
    const hash = hashPassword('StrongPass!2026');
    expect(verifyPassword('StrongPass!2026', hash)).toBe(true);
    expect(verifyPassword('WrongPass', hash)).toBe(false);
  });

  it('signs and verifies HMAC session and receipt tokens', () => {
    const token = signSessionToken('user-1', 'user@example.com', 60);
    const verified = verifySessionToken(token);
    expect(verified?.userId).toBe('user-1');
    expect(verifySessionToken(`${token}tampered`)).toBeNull();

    const rToken = signReceiptAccessToken('att-1', 'org-1', 'user-1', 60);
    const rVerified = verifyReceiptAccessToken(rToken);
    expect(rVerified?.attachmentId).toBe('att-1');
  });

  it('validates file magic bytes and rejects spoofed extensions', () => {
    const fakePdf = Buffer.from('<script>alert(1)</script>');
    expect(validateReceiptMagicBytes(fakePdf, 'application/pdf')).toBe(false);

    const realPdf = Buffer.from('%PDF-1.7\n1 0 obj');
    expect(validateReceiptMagicBytes(realPdf, 'application/pdf')).toBe(true);

    const realPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    expect(validateReceiptMagicBytes(realPng, 'image/png')).toBe(true);
  });

  it('blocks path traversal outside private receipt storage root', () => {
    expect(() => resolveSafeStoragePath('/tmp/receipts', '../../etc/passwd')).toThrow();
    expect(resolveSafeStoragePath('/tmp/receipts', 'org-1/receipt.pdf')).toContain('org-1');
  });
});

describe('RBAC, Policies, Budgets & Approvals Engine', () => {
  it('enforces role permissions accurately', () => {
    expect(hasPermission('OWNER', 'billing:manage')).toBe(true);
    expect(hasPermission('FINANCE_ADMIN', 'reimbursements:process')).toBe(true);
    expect(hasPermission('FINANCE_ADMIN', 'members:manage')).toBe(false);
    expect(hasPermission('EMPLOYEE', 'approvals:decide')).toBe(false);
    expect(hasPermission('AUDITOR', 'audit:view')).toBe(true);
    expect(hasPermission('AUDITOR', 'expenses:create')).toBe(false);
  });

  it('evaluates server policies and blocks amounts above hard ceiling', () => {
    const db = createSeededDemoDatabase();
    const orgId = '11111111-1111-4111-8111-111111111101';
    const res = evaluateExpensePolicies(db, orgId, {
      amountMinor: 3000000, // $30,000 > $25,000 ceiling
      category: 'Software',
      departmentId: 'dept-acme-eng',
      hasReceipt: false,
    });
    expect(res.blocked).toBe(true);
    expect(res.blockingReasons.length).toBeGreaterThan(0);
    expect(res.warnings.length).toBeGreaterThan(0);
  });

  it('prevents self-approval and duplicate approval processing', () => {
    const db = createSeededDemoDatabase();
    const orgId = '11111111-1111-4111-8111-111111111101';

    // Self-approval attempt by Liam on apr-acme-2
    expect(() =>
      processApprovalDecision(db, {
        organizationId: orgId,
        approvalRequestId: 'apr-acme-2',
        actorUserId: 'aaaa1111-1111-4111-8111-111111111104',
        actorName: "Liam O'Connor",
        actorRole: 'APPROVER',
        action: 'APPROVE',
        comments: 'Self approve attempt',
      })
    ).toThrow(/Self-approval/);

    // Valid manager approval by Priya on single-step apr-acme-2
    const approved = processApprovalDecision(db, {
      organizationId: orgId,
      approvalRequestId: 'apr-acme-2',
      actorUserId: 'aaaa1111-1111-4111-8111-111111111103',
      actorName: 'Priya Patel',
      actorRole: 'APPROVER',
      action: 'APPROVE',
      comments: 'Client dinner approved',
    });
    expect(approved.status).toBe('APPROVED');

    // Duplicate processing attempt must fail with conflict
    expect(() =>
      processApprovalDecision(db, {
        organizationId: orgId,
        approvalRequestId: 'apr-acme-2',
        actorUserId: 'aaaa1111-1111-4111-8111-111111111102',
        actorName: 'Marcus Chen',
        actorRole: 'FINANCE_ADMIN',
        action: 'APPROVE',
        comments: 'Duplicate click',
      })
    ).toThrow(/CONFLICT/);
  });

  it('computes exact minor-unit budget utilization from org records', () => {
    const db = createSeededDemoDatabase();
    const orgId = '11111111-1111-4111-8111-111111111101';
    const engBudget = db.budgets.find((b) => b.id === 'bud-acme-eng')!;
    const metrics = computeBudgetMetrics(db, orgId, engBudget);
    expect(metrics.spentMinor).toBeGreaterThan(0);
    expect(metrics.remainingMinor).toBe(engBudget.allocatedMinor - metrics.spentMinor);
  });
});

describe('Multi-Tenant HTTP Isolation', () => {
  it('blocks cross-organization access and enforces per-org RBAC on Express API routes', async () => {
    const app = express();
    app.use(express.json());
    app.use('/api', createApiRouter());

    const server = app.listen(0);
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}/api`;

    try {
      // 1. Sign in as Marcus Chen (FINANCE_ADMIN in Acme Cloud ONLY)
      const loginRes = await fetch(`${baseUrl}/auth/demo-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'marcus.chen@acmecloud.io' }),
      });
      expect(loginRes.status).toBe(200);
      const { token: marcusToken } = (await loginRes.json()) as { token: string };

      // Attempt to access Nordic Precision (Company B) via X-Organization-Id header -> MUST return 403
      const crossTenantRes = await fetch(`${baseUrl}/expenses`, {
        headers: {
          Authorization: `Bearer ${marcusToken}`,
          'X-Organization-Id': '22222222-2222-4222-8222-222222222202',
        },
      });
      expect(crossTenantRes.status).toBe(403);

      // 2. Sign in as Elena Vance (OWNER in Acme, AUDITOR in Nordic Precision)
      const elenaRes = await fetch(`${baseUrl}/auth/demo-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'elena.vance@acmecloud.io' }),
      });
      const { token: elenaToken } = (await elenaRes.json()) as { token: string };

      // Elena CAN read Nordic Precision expenses as AUDITOR
      const nordicRead = await fetch(`${baseUrl}/expenses`, {
        headers: {
          Authorization: `Bearer ${elenaToken}`,
          'X-Organization-Id': '22222222-2222-4222-8222-222222222202',
        },
      });
      expect(nordicRead.status).toBe(200);

      // Elena CANNOT approve Nordic Precision requests because her role there is AUDITOR
      const nordicApprove = await fetch(`${baseUrl}/approvals/apr-nordic-1/decide`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${elenaToken}`,
          'X-Organization-Id': '22222222-2222-4222-8222-222222222202',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action: 'APPROVE', comments: 'Unauthorized role escalation test' }),
      });
      expect(nordicApprove.status).toBe(403);
    } finally {
      server.close();
    }
  });
});
