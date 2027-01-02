// ============================================================
// Seeded Multi-Tenant Demo Dataset
// Includes 2 independent active organizations + 1 pending onboarding org,
// authentic Marathi/English Unicode names, balanced double-entry posted ledger,
// 10 standard SHG account heads, Apr–Mar savings history, loans, FDs,
// dividends, maker-checker pending transactions, public applications,
// custom fields, RBAC roles covering every PRD role, and audit logs.
// ============================================================

import { STANDARD_TEN_ACCOUNT_HEADS, calculateFdMaturityPaise, calculateLoanEmiPaise } from '../domain/accounting';
import {
  BAZAR_ACCOUNT_HEADS,
  buildBazarPaymentVoucher,
  buildBazarPurchaseVoucher,
  buildBazarSalesVoucher,
  getBazarSettingsForOrg,
} from '../domain/bazarEngine';
import { toPaise } from '../domain/money';
import { createBazarSeedSlice } from './bazarSeedData';
import type {
  AccountHead,
  AppUser,
  DatabaseState,
  FinancialTransaction,
  LedgerEntry,
  Member,
  RoleDefinition,
  SavingsEntry,
  SubscriptionPlan,
} from '../domain/types';

function makeAccountHeads(orgId: string): AccountHead[] {
  return [...STANDARD_TEN_ACCOUNT_HEADS, ...BAZAR_ACCOUNT_HEADS].map((h) => ({
    ...h,
    id: `ah_${orgId}_${h.code}`,
    organizationId: orgId,
  }));
}

function makeBalancedTx(params: {
  id: string;
  orgId: string;
  clusterId?: string;
  shgId?: string;
  memberId?: string;
  voucherNumber: string;
  date: string;
  type: FinancialTransaction['type'];
  mode: FinancialTransaction['paymentMode'];
  amountPaise: number;
  debitCode: string;
  creditCode: string;
  narration: string;
  status?: FinancialTransaction['status'];
  createdByUserId?: string;
  createdByName?: string;
  approvedByUserId?: string;
  approvedByName?: string;
}): FinancialTransaction {
  const {
    id,
    orgId,
    clusterId,
    shgId,
    memberId,
    voucherNumber,
    date,
    type,
    mode,
    amountPaise,
    debitCode,
    creditCode,
    narration,
    status = 'posted',
    createdByUserId = 'usr_acct_a',
    createdByName = 'Sneha Kulkarni',
    approvedByUserId = 'usr_orgadmin_a',
    approvedByName = 'Anjali Deshmukh',
  } = params;

  const entries: LedgerEntry[] = [
    {
      id: `le_${id}_dr`,
      transactionId: id,
      organizationId: orgId,
      clusterId,
      shgId,
      memberId,
      accountHeadId: `ah_${orgId}_${debitCode}`,
      debitPaise: amountPaise,
      creditPaise: 0,
      description: narration,
      postingDate: date,
    },
    {
      id: `le_${id}_cr`,
      transactionId: id,
      organizationId: orgId,
      clusterId,
      shgId,
      memberId,
      accountHeadId: `ah_${orgId}_${creditCode}`,
      debitPaise: 0,
      creditPaise: amountPaise,
      description: narration,
      postingDate: date,
    },
  ];

  return {
    id,
    organizationId: orgId,
    clusterId,
    shgId,
    memberId,
    voucherNumber,
    transactionDate: date,
    financialYear: '2026-27',
    type,
    paymentMode: mode,
    amountPaise,
    narration,
    status,
    entries,
    createdByUserId,
    createdByName,
    approvedByUserId: status === 'posted' ? approvedByUserId : undefined,
    approvedByName: status === 'posted' ? approvedByName : undefined,
    createdAt: `${date}T10:00:00.000Z`,
    postedAt: status === 'posted' ? `${date}T14:30:00.000Z` : undefined,
  };
}

// Multi-line balanced journal (opening balance sheet, closing-stock adjustment).
// Debits must equal credits; amounts are derived from the subledgers below so the
// general ledger ties to member savings, bank accounts, creditors and stock value.
function makeJournalTx(params: {
  id: string;
  orgId: string;
  voucherNumber: string;
  date: string;
  type: FinancialTransaction['type'];
  mode: FinancialTransaction['paymentMode'];
  narration: string;
  lines: { code: string; debitPaise?: number; creditPaise?: number }[];
  createdByUserId?: string;
  createdByName?: string;
  approvedByUserId?: string;
  approvedByName?: string;
}): FinancialTransaction {
  const totalDebit = params.lines.reduce((sum, l) => sum + (l.debitPaise || 0), 0);
  const totalCredit = params.lines.reduce((sum, l) => sum + (l.creditPaise || 0), 0);
  if (totalDebit !== totalCredit) {
    throw new Error(`Seed journal ${params.id} unbalanced: Dr ${totalDebit} != Cr ${totalCredit}`);
  }
  return {
    id: params.id,
    organizationId: params.orgId,
    voucherNumber: params.voucherNumber,
    transactionDate: params.date,
    financialYear: '2026-27',
    type: params.type,
    paymentMode: params.mode,
    amountPaise: totalDebit,
    narration: params.narration,
    status: 'posted',
    entries: params.lines.map((l, idx) => ({
      id: `le_${params.id}_${idx + 1}`,
      transactionId: params.id,
      organizationId: params.orgId,
      accountHeadId: `ah_${params.orgId}_${l.code}`,
      debitPaise: l.debitPaise || 0,
      creditPaise: l.creditPaise || 0,
      description: params.narration,
      postingDate: params.date,
    })),
    createdByUserId: params.createdByUserId || 'usr_acct_a',
    createdByName: params.createdByName || 'Sneha Kulkarni',
    approvedByUserId: params.approvedByUserId || 'usr_orgadmin_a',
    approvedByName: params.approvedByName || 'Anjali Deshmukh',
    createdAt: `${params.date}T10:00:00.000Z`,
    postedAt: `${params.date}T14:30:00.000Z`,
  };
}

export function createDefaultRoles(): RoleDefinition[] {
  return [
    {
      id: 'role_platform_super',
      organizationId: null,
      code: 'platform_super_admin',
      nameEn: 'Platform Super Admin',
      nameMr: 'प्लॅटफॉर्म सुपर प्रशासक',
      description: 'Manages tenants, onboarding approvals, subscription plans, and global platform health.',
      level: 'platform',
      isSystem: true,
      permissions: [
        { resource: 'platform_orgs', actions: ['view', 'create', 'edit', 'approve', 'reject', 'configure'], scope: 'platform', canExport: true },
        { resource: 'platform_plans', actions: ['view', 'create', 'edit', 'configure'], scope: 'platform' },
        { resource: 'platform_settings', actions: ['view', 'edit', 'configure'], scope: 'platform' },
        { resource: 'audit_logs', actions: ['view', 'export'], scope: 'platform', canExport: true },
        { resource: 'organization', actions: ['view'], scope: 'platform' },
        { resource: 'clusters', actions: ['view'], scope: 'platform' },
        { resource: 'shgs', actions: ['view'], scope: 'platform' },
        { resource: 'reports', actions: ['view'], scope: 'platform' },
        { resource: 'bazar_admin', actions: ['view', 'configure', 'edit'], scope: 'platform' },
        { resource: 'bazar_reports', actions: ['view'], scope: 'platform' },
      ],
    },
    {
      id: 'role_platform_support',
      organizationId: null,
      code: 'platform_support',
      nameEn: 'Platform Support',
      nameMr: 'प्लॅटफॉर्म सहाय्य',
      description: 'Read-only tenant status & onboarding review without unrestricted financial access.',
      level: 'platform',
      isSystem: true,
      permissions: [
        { resource: 'platform_orgs', actions: ['view', 'approve'], scope: 'platform' },
        { resource: 'platform_plans', actions: ['view'], scope: 'platform' },
        { resource: 'audit_logs', actions: ['view'], scope: 'platform' },
      ],
    },
    {
      id: 'role_org_admin',
      organizationId: null,
      code: 'org_admin',
      nameEn: 'Organization Admin',
      nameMr: 'संस्था प्रशासक',
      description: 'Full administrative control inside own organization boundary.',
      level: 'organization',
      isSystem: true,
      permissions: [
        { resource: 'organization', actions: ['view', 'edit', 'configure'], scope: 'organization' },
        { resource: 'clusters', actions: ['view', 'create', 'edit', 'delete', 'export'], scope: 'organization', canExport: true },
        { resource: 'shgs', actions: ['view', 'create', 'edit', 'approve', 'reject', 'delete', 'export'], scope: 'organization', canExport: true },
        { resource: 'members', actions: ['view', 'create', 'edit', 'approve', 'reject', 'delete', 'export'], scope: 'organization', canViewSensitiveFields: true, canExport: true },
        { resource: 'savings', actions: ['view', 'create', 'edit', 'approve', 'reject', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'loans', actions: ['view', 'create', 'edit', 'approve', 'reject', 'export', 'print'], scope: 'organization', maxApprovalAmountPaise: toPaise(500000), canExport: true },
        { resource: 'transactions', actions: ['view', 'create', 'edit', 'approve', 'reject', 'reverse_transaction', 'export', 'print'], scope: 'organization', maxApprovalAmountPaise: toPaise(1000000), canExport: true },
        { resource: 'banking', actions: ['view', 'create', 'edit', 'configure', 'export'], scope: 'organization', canExport: true },
        { resource: 'fixed_deposits', actions: ['view', 'create', 'edit', 'approve', 'export'], scope: 'organization', canExport: true },
        { resource: 'expenses', actions: ['view', 'create', 'edit', 'approve', 'reject', 'export'], scope: 'organization', maxApprovalAmountPaise: toPaise(250000), canExport: true },
        { resource: 'dividends', actions: ['view', 'create', 'approve', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'reports', actions: ['view', 'create', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'approvals', actions: ['view', 'approve', 'reject'], scope: 'organization', maxApprovalAmountPaise: toPaise(1000000) },
        { resource: 'users_roles', actions: ['view', 'create', 'edit', 'configure'], scope: 'organization' },
        { resource: 'customization', actions: ['view', 'create', 'edit', 'delete', 'configure'], scope: 'organization' },
        { resource: 'audit_logs', actions: ['view', 'export'], scope: 'organization', canExport: true },
        { resource: 'settings', actions: ['view', 'edit', 'configure'], scope: 'organization' },
        { resource: 'bazar_admin', actions: ['view', 'create', 'edit', 'approve', 'reject', 'configure', 'export'], scope: 'organization', canExport: true },
        { resource: 'bazar_storefront', actions: ['view', 'create', 'edit'], scope: 'organization' },
        { resource: 'bazar_seller', actions: ['view', 'create', 'edit', 'approve', 'reject'], scope: 'organization' },
        { resource: 'bazar_purchase', actions: ['view', 'create', 'edit', 'approve', 'reject', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'bazar_inventory', actions: ['view', 'create', 'edit', 'approve', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'bazar_sales', actions: ['view', 'create', 'edit', 'approve', 'reject', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'bazar_demands', actions: ['view', 'create', 'edit', 'approve', 'reject', 'print'], scope: 'organization' },
        { resource: 'bazar_reports', actions: ['view', 'export', 'print'], scope: 'organization', canExport: true },
      ],
    },
    {
      id: 'role_cluster_admin',
      organizationId: null,
      code: 'cluster_admin',
      nameEn: 'Cluster Admin',
      nameMr: 'समूह प्रशासक',
      description: 'Manages SHGs, members, savings, and loans strictly inside assigned clusters.',
      level: 'organization',
      isSystem: true,
      permissions: [
        { resource: 'organization', actions: ['view'], scope: 'organization' },
        { resource: 'clusters', actions: ['view', 'edit'], scope: 'cluster' },
        { resource: 'shgs', actions: ['view', 'create', 'edit', 'export'], scope: 'cluster', canExport: true },
        { resource: 'members', actions: ['view', 'create', 'edit', 'export'], scope: 'cluster', canExport: true },
        { resource: 'savings', actions: ['view', 'create', 'export', 'print'], scope: 'cluster', canExport: true },
        { resource: 'loans', actions: ['view', 'create', 'approve'], scope: 'cluster', maxApprovalAmountPaise: toPaise(100000) },
        { resource: 'transactions', actions: ['view', 'create'], scope: 'cluster', maxTransactionAmountPaise: toPaise(100000) },
        { resource: 'reports', actions: ['view', 'export', 'print'], scope: 'cluster', canExport: true },
        { resource: 'approvals', actions: ['view', 'approve', 'reject'], scope: 'cluster', maxApprovalAmountPaise: toPaise(100000) },
        { resource: 'expenses', actions: ['view', 'create'], scope: 'cluster' },
        { resource: 'bazar_storefront', actions: ['view', 'create'], scope: 'cluster' },
        { resource: 'bazar_demands', actions: ['view', 'create', 'approve', 'print'], scope: 'cluster' },
        { resource: 'bazar_sales', actions: ['view', 'print'], scope: 'cluster' },
        { resource: 'bazar_reports', actions: ['view', 'export', 'print'], scope: 'cluster', canExport: true },
      ],
    },
    {
      id: 'role_shg_admin',
      organizationId: null,
      code: 'shg_admin',
      nameEn: 'SHG Admin',
      nameMr: 'बचत गट प्रशासक',
      description: 'Operates a single assigned SHG, its members, savings, and small loan approvals.',
      level: 'organization',
      isSystem: true,
      permissions: [
        { resource: 'shgs', actions: ['view', 'edit'], scope: 'shg' },
        { resource: 'members', actions: ['view', 'create', 'edit'], scope: 'shg' },
        { resource: 'savings', actions: ['view', 'create', 'print'], scope: 'shg' },
        { resource: 'loans', actions: ['view', 'create', 'approve'], scope: 'shg', maxApprovalAmountPaise: toPaise(50000) },
        { resource: 'transactions', actions: ['view', 'create', 'approve'], scope: 'shg', maxApprovalAmountPaise: toPaise(50000) },
        { resource: 'expenses', actions: ['view', 'create'], scope: 'shg' },
        { resource: 'reports', actions: ['view', 'print'], scope: 'shg' },
        { resource: 'approvals', actions: ['view', 'approve', 'reject'], scope: 'shg', maxApprovalAmountPaise: toPaise(50000) },
        { resource: 'bazar_storefront', actions: ['view', 'create'], scope: 'shg' },
        { resource: 'bazar_seller', actions: ['view', 'create', 'edit'], scope: 'shg' },
        { resource: 'bazar_demands', actions: ['view', 'create', 'print'], scope: 'shg' },
        { resource: 'bazar_inventory', actions: ['view'], scope: 'shg' },
        { resource: 'bazar_sales', actions: ['view', 'create', 'print'], scope: 'shg' },
        { resource: 'bazar_reports', actions: ['view', 'print'], scope: 'shg' },
      ],
    },
    {
      id: 'role_accountant',
      organizationId: null,
      code: 'accountant',
      nameEn: 'Accountant (Maker)',
      nameMr: 'लेखापाल (नोंद तयार करणारे)',
      description: 'Creates financial entries, savings, expenses, and prepares reports. Cannot self-approve.',
      level: 'organization',
      isSystem: true,
      permissions: [
        { resource: 'clusters', actions: ['view'], scope: 'organization' },
        { resource: 'shgs', actions: ['view'], scope: 'organization' },
        { resource: 'members', actions: ['view'], scope: 'organization' },
        { resource: 'savings', actions: ['view', 'create', 'edit', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'loans', actions: ['view', 'create', 'export'], scope: 'organization', canExport: true },
        { resource: 'transactions', actions: ['view', 'create', 'edit', 'export', 'print'], scope: 'organization', maxTransactionAmountPaise: toPaise(500000), canExport: true },
        { resource: 'banking', actions: ['view', 'create', 'edit', 'export'], scope: 'organization', canExport: true },
        { resource: 'fixed_deposits', actions: ['view', 'create', 'export'], scope: 'organization', canExport: true },
        { resource: 'expenses', actions: ['view', 'create', 'edit', 'export'], scope: 'organization', canExport: true },
        { resource: 'dividends', actions: ['view', 'create'], scope: 'organization' },
        { resource: 'reports', actions: ['view', 'create', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'approvals', actions: ['view'], scope: 'organization' },
        { resource: 'bazar_purchase', actions: ['view', 'create', 'edit', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'bazar_inventory', actions: ['view', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'bazar_sales', actions: ['view', 'create', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'bazar_reports', actions: ['view', 'export', 'print'], scope: 'organization', canExport: true },
        // Also acts as Pragati SHG Representative in Bazar (quick-login mapping)
        { resource: 'bazar_storefront', actions: ['view', 'create'], scope: 'shg' },
        { resource: 'bazar_demands', actions: ['view', 'create', 'print'], scope: 'shg' },
      ],
    },
    {
      id: 'role_treasurer',
      organizationId: null,
      code: 'treasurer',
      nameEn: 'Treasurer (Checker)',
      nameMr: 'खजिनदार (तपासणी व मंजुरी)',
      description: 'Reviews and approves vouchers, expenses, loans, and reconciles cash/bank accounts.',
      level: 'organization',
      isSystem: true,
      permissions: [
        { resource: 'clusters', actions: ['view'], scope: 'organization' },
        { resource: 'shgs', actions: ['view'], scope: 'organization' },
        { resource: 'members', actions: ['view'], scope: 'organization' },
        { resource: 'savings', actions: ['view', 'approve', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'loans', actions: ['view', 'approve', 'reject', 'print'], scope: 'organization', maxApprovalAmountPaise: toPaise(200000) },
        { resource: 'transactions', actions: ['view', 'approve', 'reject', 'export', 'print'], scope: 'organization', maxApprovalAmountPaise: toPaise(200000), canExport: true },
        { resource: 'banking', actions: ['view', 'export'], scope: 'organization', canExport: true },
        { resource: 'fixed_deposits', actions: ['view', 'approve'], scope: 'organization' },
        { resource: 'expenses', actions: ['view', 'approve', 'reject'], scope: 'organization', maxApprovalAmountPaise: toPaise(100000) },
        { resource: 'dividends', actions: ['view', 'approve'], scope: 'organization' },
        { resource: 'reports', actions: ['view', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'approvals', actions: ['view', 'approve', 'reject'], scope: 'organization', maxApprovalAmountPaise: toPaise(200000) },
        { resource: 'bazar_admin', actions: ['view', 'approve', 'reject'], scope: 'organization' },
        { resource: 'bazar_purchase', actions: ['view', 'approve', 'reject', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'bazar_sales', actions: ['view', 'approve', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'bazar_reports', actions: ['view', 'export', 'print'], scope: 'organization', canExport: true },
      ],
    },
    {
      id: 'role_secretary',
      organizationId: null,
      code: 'secretary',
      nameEn: 'Secretary',
      nameMr: 'सचिव',
      description: 'Coordinates meetings, SHG/member onboarding, profile requests, and documentation.',
      level: 'organization',
      isSystem: true,
      permissions: [
        { resource: 'clusters', actions: ['view'], scope: 'organization' },
        { resource: 'shgs', actions: ['view', 'create', 'edit'], scope: 'organization' },
        { resource: 'members', actions: ['view', 'create', 'edit', 'approve'], scope: 'organization' },
        { resource: 'savings', actions: ['view', 'print'], scope: 'organization' },
        { resource: 'loans', actions: ['view'], scope: 'organization' },
        { resource: 'reports', actions: ['view', 'print'], scope: 'organization' },
        { resource: 'approvals', actions: ['view', 'approve'], scope: 'organization' },
      ],
    },
    {
      id: 'role_auditor',
      organizationId: null,
      code: 'auditor',
      nameEn: 'Auditor (Read-Only)',
      nameMr: 'लेखापरीक्षक (केवळ वाचन)',
      description: 'Read-only access to financial statements, ledger transactions, reports, and audit trail.',
      level: 'organization',
      isSystem: true,
      permissions: [
        { resource: 'organization', actions: ['view'], scope: 'organization' },
        { resource: 'clusters', actions: ['view'], scope: 'organization' },
        { resource: 'shgs', actions: ['view'], scope: 'organization' },
        { resource: 'members', actions: ['view'], scope: 'organization' },
        { resource: 'savings', actions: ['view', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'loans', actions: ['view', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'transactions', actions: ['view', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'banking', actions: ['view', 'export'], scope: 'organization', canExport: true },
        { resource: 'fixed_deposits', actions: ['view', 'export'], scope: 'organization', canExport: true },
        { resource: 'expenses', actions: ['view', 'export'], scope: 'organization', canExport: true },
        { resource: 'dividends', actions: ['view', 'export'], scope: 'organization', canExport: true },
        { resource: 'reports', actions: ['view', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'audit_logs', actions: ['view', 'export'], scope: 'organization', canExport: true },
        { resource: 'bazar_reports', actions: ['view', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'bazar_purchase', actions: ['view', 'export'], scope: 'organization', canExport: true },
        { resource: 'bazar_inventory', actions: ['view', 'export'], scope: 'organization', canExport: true },
        { resource: 'bazar_sales', actions: ['view', 'export'], scope: 'organization', canExport: true },
      ],
    },
    {
      id: 'role_member',
      organizationId: null,
      code: 'member',
      nameEn: 'SHG Member',
      nameMr: 'बचत गट सदस्य',
      description: 'Self-service access strictly to own savings, loans, dividends, and requests.',
      level: 'organization',
      isSystem: true,
      permissions: [
        { resource: 'member_portal', actions: ['view', 'create', 'print', 'export'], scope: 'self', canExport: true },
        { resource: 'savings', actions: ['view', 'print'], scope: 'self' },
        { resource: 'loans', actions: ['view', 'create', 'print'], scope: 'self' },
        { resource: 'bazar_storefront', actions: ['view', 'create'], scope: 'self' },
        { resource: 'bazar_seller', actions: ['view', 'create', 'edit'], scope: 'self' },
        { resource: 'bazar_sales', actions: ['view', 'print'], scope: 'self' },
      ],
    },
    {
      id: 'role_bazar_admin',
      organizationId: null,
      code: 'bazar_admin',
      nameEn: 'Bazar Administrator',
      nameMr: 'बाजार प्रशासक',
      description: 'Configures categories, pricing, approves sellers/products, oversees purchase/inventory/sales.',
      level: 'organization',
      isSystem: true,
      permissions: [
        { resource: 'bazar_admin', actions: ['view', 'create', 'edit', 'approve', 'reject', 'configure', 'export'], scope: 'organization', canExport: true },
        { resource: 'bazar_storefront', actions: ['view', 'create', 'edit'], scope: 'organization' },
        { resource: 'bazar_seller', actions: ['view', 'create', 'edit', 'approve', 'reject'], scope: 'organization' },
        { resource: 'bazar_purchase', actions: ['view', 'create', 'edit', 'approve', 'reject', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'bazar_inventory', actions: ['view', 'create', 'edit', 'approve', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'bazar_sales', actions: ['view', 'create', 'edit', 'approve', 'reject', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'bazar_demands', actions: ['view', 'create', 'edit', 'approve', 'reject', 'print'], scope: 'organization' },
        { resource: 'bazar_reports', actions: ['view', 'export', 'print'], scope: 'organization', canExport: true },
      ],
    },
    {
      id: 'role_bazar_manager',
      organizationId: null,
      code: 'bazar_manager',
      nameEn: 'Bazar Manager',
      nameMr: 'बाजार व्यवस्थापक',
      description: 'Manages daily marketplace operations, orders, demands, and reporting.',
      level: 'organization',
      isSystem: true,
      permissions: [
        { resource: 'bazar_admin', actions: ['view', 'approve'], scope: 'organization' },
        { resource: 'bazar_storefront', actions: ['view', 'create'], scope: 'organization' },
        { resource: 'bazar_seller', actions: ['view', 'approve'], scope: 'organization' },
        { resource: 'bazar_purchase', actions: ['view', 'create', 'approve', 'reject', 'print'], scope: 'organization' },
        { resource: 'bazar_inventory', actions: ['view', 'create', 'edit', 'print'], scope: 'organization' },
        { resource: 'bazar_sales', actions: ['view', 'create', 'edit', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'bazar_demands', actions: ['view', 'create', 'approve', 'print'], scope: 'organization' },
        { resource: 'bazar_reports', actions: ['view', 'export', 'print'], scope: 'organization', canExport: true },
      ],
    },
    {
      id: 'role_bazar_purchase',
      organizationId: null,
      code: 'bazar_purchase_dept',
      nameEn: 'Purchase Department',
      nameMr: 'खरेदी विभाग',
      description: 'Creates purchase bills, manages suppliers, goods inward, purchase returns & creditor ledger.',
      level: 'organization',
      isSystem: true,
      permissions: [
        { resource: 'bazar_purchase', actions: ['view', 'create', 'edit', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'bazar_inventory', actions: ['view', 'print'], scope: 'organization' },
        { resource: 'bazar_reports', actions: ['view', 'export', 'print'], scope: 'organization', canExport: true },
      ],
    },
    {
      id: 'role_bazar_inventory',
      organizationId: null,
      code: 'bazar_inventory_mgr',
      nameEn: 'Inventory Manager',
      nameMr: 'साठा व्यवस्थापक',
      description: 'Manages stock registers, adjustments, damaged/scrap stock, transfers & deliveries.',
      level: 'organization',
      isSystem: true,
      permissions: [
        { resource: 'bazar_inventory', actions: ['view', 'create', 'edit', 'approve', 'export', 'print'], scope: 'organization', canExport: true },
        { resource: 'bazar_demands', actions: ['view', 'edit', 'print'], scope: 'organization' },
        { resource: 'bazar_sales', actions: ['view', 'edit'], scope: 'organization' },
        { resource: 'bazar_reports', actions: ['view', 'export', 'print'], scope: 'organization', canExport: true },
      ],
    },
    {
      id: 'role_bazar_seller',
      organizationId: null,
      code: 'bazar_seller',
      nameEn: 'Registered Member Seller',
      nameMr: 'नोंदणीकृत सदस्य विक्रेता',
      description: 'Manages own product listings, wholesale/retail rates, stock, and fulfills buyer orders.',
      level: 'organization',
      isSystem: true,
      permissions: [
        { resource: 'bazar_storefront', actions: ['view', 'create'], scope: 'organization' },
        { resource: 'bazar_seller', actions: ['view', 'create', 'edit'], scope: 'self' },
        { resource: 'bazar_inventory', actions: ['view', 'edit'], scope: 'self' },
        { resource: 'bazar_sales', actions: ['view', 'create', 'edit', 'print'], scope: 'self' },
        { resource: 'bazar_reports', actions: ['view', 'print'], scope: 'self' },
      ],
    },
    {
      id: 'role_bazar_shg_rep',
      organizationId: null,
      code: 'bazar_shg_rep',
      nameEn: 'SHG Representative',
      nameMr: 'बचत गट प्रतिनिधी',
      description: 'Places SHG orders, submits bulk demands, tracks deliveries and downloads SHG invoices.',
      level: 'organization',
      isSystem: true,
      permissions: [
        { resource: 'bazar_storefront', actions: ['view', 'create'], scope: 'shg' },
        { resource: 'bazar_demands', actions: ['view', 'create', 'print'], scope: 'shg' },
        { resource: 'bazar_sales', actions: ['view', 'print'], scope: 'shg' },
        { resource: 'bazar_reports', actions: ['view', 'print'], scope: 'shg' },
      ],
    },
    {
      id: 'role_bazar_cluster_rep',
      organizationId: null,
      code: 'bazar_cluster_rep',
      nameEn: 'Cluster Representative',
      nameMr: 'समूह प्रतिनिधी',
      description: 'Places consolidated cluster bulk orders and downloads cluster purchase summaries.',
      level: 'organization',
      isSystem: true,
      permissions: [
        { resource: 'bazar_storefront', actions: ['view', 'create'], scope: 'cluster' },
        { resource: 'bazar_demands', actions: ['view', 'create', 'approve', 'print'], scope: 'cluster' },
        { resource: 'bazar_sales', actions: ['view', 'print'], scope: 'cluster' },
        { resource: 'bazar_reports', actions: ['view', 'export', 'print'], scope: 'cluster', canExport: true },
      ],
    },
    {
      id: 'role_bazar_buyer',
      organizationId: null,
      code: 'bazar_buyer',
      nameEn: 'Registered Member Buyer',
      nameMr: 'नोंदणीकृत सदस्य ग्राहक',
      description: 'Browses marketplace, adds to cart, places personal orders, and downloads invoices.',
      level: 'organization',
      isSystem: true,
      permissions: [
        { resource: 'bazar_storefront', actions: ['view', 'create'], scope: 'self' },
        { resource: 'bazar_sales', actions: ['view', 'print'], scope: 'self' },
      ],
    },
  ];
}

export function createSeedDatabase(): DatabaseState {
  const plans: SubscriptionPlan[] = [
    {
      id: 'trial',
      code: 'TRIAL',
      nameEn: 'Trial',
      nameMr: 'चाचणी योजना',
      monthlyPricePaise: 0,
      limits: { maxClusters: 1, maxShgs: 3, maxMembers: 40, maxUsers: 5, maxStorageMb: 250, maxCustomFields: 5 },
      features: {
        memberPortal: true,
        publicRegistration: true,
        customFields: false,
        customWorkflows: false,
        customReports: false,
        makerChecker: false,
        consolidatedReports: false,
        bilingualPrint: true,
        exportExcelPdf: true,
      },
    },
    {
      id: 'basic',
      code: 'BASIC',
      nameEn: 'Basic',
      nameMr: 'बेसिक योजना',
      monthlyPricePaise: toPaise(1499),
      limits: { maxClusters: 3, maxShgs: 15, maxMembers: 250, maxUsers: 15, maxStorageMb: 1024, maxCustomFields: 15 },
      features: {
        memberPortal: true,
        publicRegistration: true,
        customFields: true,
        customWorkflows: false,
        customReports: true,
        makerChecker: true,
        consolidatedReports: true,
        bilingualPrint: true,
        exportExcelPdf: true,
      },
    },
    {
      id: 'standard',
      code: 'STANDARD',
      nameEn: 'Standard',
      nameMr: 'स्टँडर्ड योजना',
      monthlyPricePaise: toPaise(3999),
      limits: { maxClusters: 12, maxShgs: 80, maxMembers: 1500, maxUsers: 60, maxStorageMb: 5120, maxCustomFields: 50 },
      features: {
        memberPortal: true,
        publicRegistration: true,
        customFields: true,
        customWorkflows: true,
        customReports: true,
        makerChecker: true,
        consolidatedReports: true,
        bilingualPrint: true,
        exportExcelPdf: true,
      },
    },
    {
      id: 'enterprise',
      code: 'ENTERPRISE',
      nameEn: 'Enterprise',
      nameMr: 'एंटरप्राइझ योजना',
      monthlyPricePaise: toPaise(9999),
      limits: { maxClusters: 100, maxShgs: 1000, maxMembers: 20000, maxUsers: 500, maxStorageMb: 51200, maxCustomFields: 200 },
      features: {
        memberPortal: true,
        publicRegistration: true,
        customFields: true,
        customWorkflows: true,
        customReports: true,
        makerChecker: true,
        consolidatedReports: true,
        bilingualPrint: true,
        exportExcelPdf: true,
      },
    },
  ];

  // Organizations (Independent Tenants)
  const organizations = [
    {
      id: 'org_sahyadri',
      code: 'ORG-SAH-01',
      nameEn: 'Sahyadri Mahila Bachat Mahasangh',
      nameMr: 'सह्याद्री महिला बचत महासंघ',
      type: 'federation' as const,
      registrationNumber: 'MH/PUNE/2021/F-4821',
      address: '102 Shivaji Nagar Co-op Bhavan, Near FC Road',
      district: 'Pune',
      state: 'Maharashtra',
      pinCode: '411005',
      contactPerson: 'Anjali Deshmukh',
      mobile: '9822104512',
      email: 'admin@sahyadribachat.demo',
      logoText: 'SM',
      logoColor: '#0f2942',
      defaultLanguage: 'en' as const,
      status: 'active' as const,
      subscriptionPlanId: 'standard' as const,
      expectedClusters: 4,
      expectedShgs: 25,
      financialYearStartMonth: 4,
      memberPortalEnabled: true,
      makerCheckerEnabled: true,
      bazarEnabled: true,
      defaultInterestRateAnnual: 12,
      interestCalculationMethod: 'reducing_balance' as const,
      monthlySavingsTargetPaise: toPaise(500),
      idConfig: {
        clusterPrefix: 'MH27',
        clusterStartSeq: 1,
        shgFormat: 'CLUSTER_ALPHA' as const,
        shgAlphaLength: 4,
        memberPrefix: 'M',
        memberPadding: 3,
        separator: '-',
        allowManualOverrideRoles: ['org_admin'],
      },
      createdAt: '2024-04-01T09:00:00.000Z',
      updatedAt: '2026-12-20T11:30:00.000Z',
    },
    {
      id: 'org_vidarbha',
      code: 'ORG-VID-02',
      nameEn: 'Vidarbha Gramin Swayamsahayata Sangh',
      nameMr: 'विदर्भ ग्रामीण स्वयंसाहाय्यता संघ',
      type: 'ngo' as const,
      registrationNumber: 'MH/NGP/2022/T-1934',
      address: '45 Wardha Road, Gramin Vikas Sankul',
      district: 'Nagpur',
      state: 'Maharashtra',
      pinCode: '440015',
      contactPerson: 'Rajeshwari Patil',
      mobile: '9423108899',
      email: 'admin@vidarbhashg.demo',
      logoText: 'VG',
      logoColor: '#1d4e89',
      defaultLanguage: 'mr' as const,
      status: 'active' as const,
      subscriptionPlanId: 'basic' as const,
      expectedClusters: 2,
      expectedShgs: 12,
      financialYearStartMonth: 4,
      memberPortalEnabled: true,
      makerCheckerEnabled: true,
      defaultInterestRateAnnual: 10,
      interestCalculationMethod: 'flat_rate' as const,
      monthlySavingsTargetPaise: toPaise(300),
      idConfig: {
        clusterPrefix: 'MH31',
        clusterStartSeq: 1,
        shgFormat: 'CLUSTER_ALPHA' as const,
        shgAlphaLength: 4,
        memberPrefix: 'M',
        memberPadding: 3,
        separator: '-',
        allowManualOverrideRoles: ['org_admin'],
      },
      createdAt: '2024-08-15T09:00:00.000Z',
      updatedAt: '2026-12-18T14:00:00.000Z',
      bazarEnabled: true,
    },
    {
      id: 'org_konkan',
      code: 'ORG-KON-03',
      nameEn: 'Konkan Sahyadri Mahila Bachat Sangh',
      nameMr: 'कोकण सह्याद्री महिला बचत संघ',
      type: 'cooperative' as const,
      registrationNumber: 'MH/RTG/2023/C-3019',
      address: '21 Tilak Ali, Near Market Yard',
      district: 'Ratnagiri',
      state: 'Maharashtra',
      pinCode: '415612',
      contactPerson: 'Pallavi Sawant',
      mobile: '9422059911',
      email: 'admin@konkanshg.demo',
      logoText: 'KS',
      logoColor: '#0f766e',
      defaultLanguage: 'mr' as const,
      status: 'active' as const,
      subscriptionPlanId: 'standard' as const,
      expectedClusters: 2,
      expectedShgs: 10,
      financialYearStartMonth: 4,
      memberPortalEnabled: true,
      makerCheckerEnabled: true,
      bazarEnabled: true,
      defaultInterestRateAnnual: 12,
      interestCalculationMethod: 'reducing_balance' as const,
      monthlySavingsTargetPaise: toPaise(500),
      idConfig: {
        clusterPrefix: 'MH08',
        clusterStartSeq: 1,
        shgFormat: 'CLUSTER_ALPHA' as const,
        shgAlphaLength: 4,
        memberPrefix: 'M',
        memberPadding: 3,
        separator: '-',
        allowManualOverrideRoles: ['org_admin'],
      },
      createdAt: '2025-01-10T09:00:00.000Z',
      updatedAt: '2026-12-15T10:00:00.000Z',
    },
  ];

  // Demo Users (All PRD Roles)
  const users: AppUser[] = [
    {
      id: 'usr_platform_admin',
      email: 'platform@bachatgat.demo',
      name: 'Vikramaditya Joshi',
      nameMr: 'विक्रमादित्य जोशी',
      mobile: '9800000001',
      passwordDemo: 'demo123',
      isPlatformUser: true,
      platformRoleCode: 'platform_super_admin',
      preferredLanguage: 'en',
      active: true,
    },
    {
      id: 'usr_orgadmin_a',
      email: 'admin@sahyadribachat.demo',
      name: 'Anjali Deshmukh',
      nameMr: 'अंजली देशमुख',
      mobile: '9822104512',
      passwordDemo: 'demo123',
      isPlatformUser: false,
      preferredLanguage: 'en',
      active: true,
    },
    {
      id: 'usr_cluster_a',
      email: 'cluster@sahyadribachat.demo',
      name: 'Meera Pawar',
      nameMr: 'मीरा पवार',
      mobile: '9822104520',
      passwordDemo: 'demo123',
      isPlatformUser: false,
      preferredLanguage: 'mr',
      active: true,
    },
    {
      id: 'usr_shg_a',
      email: 'shg@sahyadribachat.demo',
      name: 'Sunita Jadhav',
      nameMr: 'सुनिता जाधव',
      mobile: '9822104531',
      passwordDemo: 'demo123',
      isPlatformUser: false,
      preferredLanguage: 'mr',
      active: true,
    },
    {
      id: 'usr_acct_a',
      email: 'accountant@sahyadribachat.demo',
      name: 'Sneha Kulkarni',
      nameMr: 'स्नेहा कुलकर्णी',
      mobile: '9822104542',
      passwordDemo: 'demo123',
      isPlatformUser: false,
      preferredLanguage: 'en',
      active: true,
    },
    {
      id: 'usr_treas_a',
      email: 'treasurer@sahyadribachat.demo',
      name: 'Kavita Shinde',
      nameMr: 'कविता शिंदे',
      mobile: '9822104553',
      passwordDemo: 'demo123',
      isPlatformUser: false,
      preferredLanguage: 'mr',
      active: true,
    },
    {
      id: 'usr_sec_a',
      email: 'secretary@sahyadribachat.demo',
      name: 'Vaishali Gokhale',
      nameMr: 'वैशाली गोखले',
      mobile: '9822104564',
      passwordDemo: 'demo123',
      isPlatformUser: false,
      preferredLanguage: 'en',
      active: true,
    },
    {
      id: 'usr_audit_a',
      email: 'auditor@sahyadribachat.demo',
      name: 'CA Prakash Sane',
      nameMr: 'सीए प्रकाश साने',
      mobile: '9822104575',
      passwordDemo: 'demo123',
      isPlatformUser: false,
      preferredLanguage: 'en',
      active: true,
    },
    {
      id: 'usr_member_a',
      email: 'member@sahyadribachat.demo',
      name: 'Pooja Bhosale',
      nameMr: 'पूजा भोसले',
      mobile: '9822104588',
      passwordDemo: 'demo123',
      isPlatformUser: false,
      preferredLanguage: 'mr',
      active: true,
    },
    {
      id: 'usr_orgadmin_b',
      email: 'admin@vidarbhashg.demo',
      name: 'Rajeshwari Patil',
      nameMr: 'राजेश्वरी पाटील',
      mobile: '9423108899',
      passwordDemo: 'demo123',
      isPlatformUser: false,
      preferredLanguage: 'mr',
      active: true,
    },
    {
      id: 'usr_bazar_admin',
      email: 'bazar@sahyadribachat.demo',
      name: 'Nandini Deshmukh',
      nameMr: 'नंदिनी देशमुख',
      mobile: '9822104590',
      passwordDemo: 'demo123',
      isPlatformUser: false,
      preferredLanguage: 'en',
      active: true,
    },
    {
      id: 'usr_bazar_purchase',
      email: 'purchase@sahyadribachat.demo',
      name: 'Manjusha Kulkarni',
      nameMr: 'मंजुषा कुलकर्णी',
      mobile: '9822104591',
      passwordDemo: 'demo123',
      isPlatformUser: false,
      preferredLanguage: 'en',
      active: true,
    },
    {
      id: 'usr_orgadmin_c',
      email: 'admin@konkanshg.demo',
      name: 'Pallavi Sawant',
      nameMr: 'पल्लवी सावंत',
      mobile: '9422059911',
      passwordDemo: 'demo123',
      isPlatformUser: false,
      preferredLanguage: 'mr',
      active: true,
    },
    {
      id: 'usr_bazar_checker',
      email: 'bazar.checker@sahyadribachat.demo',
      name: 'Smita Deshpande',
      nameMr: 'स्मिता देशपांडे',
      mobile: '9822104593',
      passwordDemo: 'demo123',
      isPlatformUser: false,
      preferredLanguage: 'en',
      active: true,
    },
    {
      id: 'usr_bazar_inventory',
      email: 'inventory@sahyadribachat.demo',
      name: 'Priya Tambe',
      nameMr: 'प्रिया तांबे',
      mobile: '9822104592',
      passwordDemo: 'demo123',
      isPlatformUser: false,
      preferredLanguage: 'mr',
      active: true,
    },
  ];

  // Memberships (strict org boundary + scope assignments)
  const memberships = [
    { id: 'mem_u1', userId: 'usr_orgadmin_a', organizationId: 'org_sahyadri', roleCodes: ['org_admin'], assignedClusterIds: [], assignedShgIds: [], active: true, createdAt: '2024-04-01' },
    { id: 'mem_u2', userId: 'usr_cluster_a', organizationId: 'org_sahyadri', roleCodes: ['cluster_admin', 'bazar_cluster_rep'], assignedClusterIds: ['clu_sah_1'], assignedShgIds: [], active: true, createdAt: '2024-04-05' },
    { id: 'mem_u3', userId: 'usr_shg_a', organizationId: 'org_sahyadri', roleCodes: ['shg_admin', 'bazar_shg_rep', 'bazar_seller'], assignedClusterIds: ['clu_sah_1'], assignedShgIds: ['shg_sah_1'], linkedMemberId: 'mbr_sah_2', active: true, createdAt: '2024-04-06' },
    { id: 'mem_u4', userId: 'usr_acct_a', organizationId: 'org_sahyadri', roleCodes: ['accountant', 'bazar_shg_rep'], assignedClusterIds: ['clu_sah_1'], assignedShgIds: ['shg_sah_1'], active: true, createdAt: '2024-04-07' },
    { id: 'mem_u5', userId: 'usr_treas_a', organizationId: 'org_sahyadri', roleCodes: ['treasurer'], assignedClusterIds: [], assignedShgIds: [], active: true, createdAt: '2024-04-08' },
    { id: 'mem_u6', userId: 'usr_sec_a', organizationId: 'org_sahyadri', roleCodes: ['secretary'], assignedClusterIds: [], assignedShgIds: [], active: true, createdAt: '2024-04-09' },
    { id: 'mem_u7', userId: 'usr_audit_a', organizationId: 'org_sahyadri', roleCodes: ['auditor'], assignedClusterIds: [], assignedShgIds: [], active: true, createdAt: '2024-04-10' },
    { id: 'mem_u8', userId: 'usr_member_a', organizationId: 'org_sahyadri', roleCodes: ['member', 'bazar_seller', 'bazar_buyer'], assignedClusterIds: ['clu_sah_1'], assignedShgIds: ['shg_sah_1'], linkedMemberId: 'mbr_sah_1', active: true, createdAt: '2024-04-12' },
    { id: 'mem_u9', userId: 'usr_orgadmin_b', organizationId: 'org_vidarbha', roleCodes: ['org_admin'], assignedClusterIds: [], assignedShgIds: [], active: true, createdAt: '2024-08-15' },
    { id: 'mem_u10', userId: 'usr_bazar_admin', organizationId: 'org_sahyadri', roleCodes: ['bazar_admin', 'bazar_manager'], assignedClusterIds: [], assignedShgIds: [], active: true, createdAt: '2026-04-01' },
    { id: 'mem_u11', userId: 'usr_bazar_purchase', organizationId: 'org_sahyadri', roleCodes: ['bazar_purchase_dept'], assignedClusterIds: [], assignedShgIds: [], active: true, createdAt: '2026-04-01' },
    { id: 'mem_u12', userId: 'usr_bazar_inventory', organizationId: 'org_sahyadri', roleCodes: ['bazar_inventory_mgr'], assignedClusterIds: [], assignedShgIds: [], active: true, createdAt: '2026-04-01' },
    { id: 'mem_u13', userId: 'usr_orgadmin_c', organizationId: 'org_konkan', roleCodes: ['org_admin'], assignedClusterIds: [], assignedShgIds: [], active: true, createdAt: '2025-01-15' },
    { id: 'mem_u14', userId: 'usr_bazar_checker', organizationId: 'org_sahyadri', roleCodes: ['bazar_manager'], assignedClusterIds: [], assignedShgIds: [], active: true, createdAt: '2026-04-01' },
  ];

  // Clusters
  const clusters = [
    { id: 'clu_sah_1', organizationId: 'org_sahyadri', code: 'CL-HAV-01', nameEn: 'Haveli Women Cluster', nameMr: 'हवेली महिला समूह', block: 'Haveli', district: 'Pune', coordinatorName: 'Meera Pawar', coordinatorMobile: '9822104520', status: 'active' as const, createdAt: '2024-04-02', updatedAt: '2026-10-01' },
    { id: 'clu_sah_2', organizationId: 'org_sahyadri', code: 'CL-MUL-02', nameEn: 'Mulshi Rural Cluster', nameMr: 'मुळशी ग्रामीण समूह', block: 'Mulshi', district: 'Pune', coordinatorName: 'Savita More', coordinatorMobile: '9822104599', status: 'active' as const, createdAt: '2024-05-10', updatedAt: '2026-10-01' },
    { id: 'clu_vid_1', organizationId: 'org_vidarbha', code: 'CL-HIN-01', nameEn: 'Hingna Gramin Cluster', nameMr: 'हिंगणा ग्रामीण समूह', block: 'Hingna', district: 'Nagpur', coordinatorName: 'Rekha Thakare', coordinatorMobile: '9423108812', status: 'active' as const, createdAt: '2024-08-20', updatedAt: '2026-10-01' },
    { id: 'clu_kon_1', organizationId: 'org_konkan', code: 'MH0801', nameEn: 'Ratnagiri Coastal Cluster', nameMr: 'रत्नागिरी किनारपट्टी समूह', block: 'Ratnagiri', district: 'Ratnagiri', coordinatorName: 'Pallavi Sawant', coordinatorMobile: '9422059911', status: 'active' as const, createdAt: '2025-01-15', updatedAt: '2026-10-01' },
  ];

  // SHGs
  const shgs = [
    {
      id: 'shg_sah_1', organizationId: 'org_sahyadri', clusterId: 'clu_sah_1', code: 'SHG-101',
      nameEn: 'Pragati Mahila Bachat Gat', nameMr: 'प्रगती महिला बचत गट', address: 'Samaj Mandir Road, Ward 4, Kharadi', village: 'Kharadi',
      formationDate: '2024-04-15', meetingDay: '5th of every month', monthlySavingsAmountPaise: toPaise(500),
      defaultLoanInterestRate: 12, bankName: 'Bank of Maharashtra', bankBranch: 'Kharadi, Pune', bankAccountNumber: '60321458901',
      ifscCode: 'MAHB0000412', status: 'active' as const, createdAt: '2024-04-15', updatedAt: '2026-11-01',
    },
    {
      id: 'shg_sah_2', organizationId: 'org_sahyadri', clusterId: 'clu_sah_1', code: 'SHG-102',
      nameEn: 'Jijamata Swayamsahayata Gat', nameMr: 'जिजामाता स्वयंसाहाय्यता गट', address: 'Kesnand Phata, Wagholi', village: 'Wagholi',
      formationDate: '2024-05-01', meetingDay: '10th of every month', monthlySavingsAmountPaise: toPaise(500),
      defaultLoanInterestRate: 12, bankName: 'State Bank of India', bankBranch: 'Wagholi, Pune', bankAccountNumber: '39452100845',
      ifscCode: 'SBIN0001420', status: 'active' as const, createdAt: '2024-05-01', updatedAt: '2026-11-01',
    },
    {
      id: 'shg_sah_3', organizationId: 'org_sahyadri', clusterId: 'clu_sah_2', code: 'SHG-201',
      nameEn: 'Savitribai Krishi Bachat Gat', nameMr: 'सावित्रीबाई कृषी बचत गट', address: 'Near Grampanchayat, Paud', village: 'Paud',
      formationDate: '2024-06-12', meetingDay: '15th of every month', monthlySavingsAmountPaise: toPaise(600),
      defaultLoanInterestRate: 11, bankName: 'Pune District Central Co-op Bank', bankBranch: 'Paud, Mulshi', bankAccountNumber: '002410089451',
      ifscCode: 'PDCC0000024', status: 'active' as const, createdAt: '2024-06-12', updatedAt: '2026-11-01',
    },
    {
      id: 'shg_sah_4', organizationId: 'org_sahyadri', clusterId: 'clu_sah_2', code: 'SHG-202',
      nameEn: 'Unnati Mahila Udyog Gat', nameMr: 'उन्नती महिला उद्योग गट', address: 'MIDC Cross Road, Pirangut', village: 'Pirangut',
      formationDate: '2024-07-05', meetingDay: '20th of every month', monthlySavingsAmountPaise: toPaise(500),
      defaultLoanInterestRate: 12, bankName: 'Bank of Baroda', bankBranch: 'Pirangut, Pune', bankAccountNumber: '124501000945',
      ifscCode: 'BARB0PIRANG', status: 'active' as const, createdAt: '2024-07-05', updatedAt: '2026-11-01',
    },
    {
      id: 'shg_vid_1', organizationId: 'org_vidarbha', clusterId: 'clu_vid_1', code: 'VID-01',
      nameEn: 'Krantijyoti Mahila Gat', nameMr: 'क्रांतीज्योती महिला गट', address: 'Main Bazaar Road, Butibori', village: 'Butibori',
      formationDate: '2024-09-01', meetingDay: '7th of every month', monthlySavingsAmountPaise: toPaise(300),
      defaultLoanInterestRate: 10, bankName: 'Vidarbha Konkan Gramin Bank', bankBranch: 'Butibori', bankAccountNumber: '77410098412',
      ifscCode: 'VKGB0000771', status: 'active' as const, createdAt: '2024-09-01', updatedAt: '2026-11-01',
    },
    {
      id: 'shg_vid_2', organizationId: 'org_vidarbha', clusterId: 'clu_vid_1', code: 'VID-02',
      nameEn: 'Navjeevan Bachat Gat', nameMr: 'नवजीवन बचत गट', address: 'Ward 2, Wanadongri', village: 'Wanadongri',
      formationDate: '2024-10-10', meetingDay: '12th of every month', monthlySavingsAmountPaise: toPaise(300),
      defaultLoanInterestRate: 10, bankName: 'State Bank of India', bankBranch: 'Hingna, Nagpur', bankAccountNumber: '40129874512',
      ifscCode: 'SBIN0006312', status: 'active' as const, createdAt: '2024-10-10', updatedAt: '2026-11-01',
    },
    {
      id: 'shg_kon_1', organizationId: 'org_konkan', clusterId: 'clu_kon_1', code: 'KON-01',
      nameEn: 'Sindhudurg Sagar Bachat Gat', nameMr: 'सिंधुदुर्ग सागर बचत गट', address: 'Kudal Market Road', village: 'Kudal',
      formationDate: '2025-02-01', meetingDay: '15th of every month', monthlySavingsAmountPaise: toPaise(400),
      defaultLoanInterestRate: 12, bankName: 'Bank of India', bankBranch: 'Kudal', bankAccountNumber: '123400998877',
      ifscCode: 'BKID0001401', status: 'active' as const, createdAt: '2025-02-01', updatedAt: '2026-11-01',
    },
  ];

  // Members (32 in Org A with 20 members in shg_sah_1 + 6 in Org B)
  const sahMemberSpecs: [string, string, string, string, string, string, Member['roleInShg'], string][] = [
    ['mbr_sah_1', 'clu_sah_1', 'shg_sah_1', 'M-101-01', 'Pooja Bhosale', 'पूजा भोसले', 'member', 'Kharadi, Pune'],
    ['mbr_sah_2', 'clu_sah_1', 'shg_sah_1', 'M-101-02', 'Sunita Jadhav', 'सुनिता जाधव', 'president', 'Kharadi, Pune'],
    ['mbr_sah_3', 'clu_sah_1', 'shg_sah_1', 'M-101-03', 'Archana Kadam', 'अर्चना कदम', 'secretary', 'Kharadi, Pune'],
    ['mbr_sah_4', 'clu_sah_1', 'shg_sah_1', 'M-101-04', 'Rekha Chavan', 'रेखा चव्हाण', 'treasurer', 'Kharadi, Pune'],
    ['mbr_sah_17', 'clu_sah_1', 'shg_sah_1', 'M-101-05', 'Kavita More', 'कविता मोरे', 'member', 'Kharadi, Pune'],
    ['mbr_sah_18', 'clu_sah_1', 'shg_sah_1', 'M-101-06', 'Meena Shirke', 'मीना शिर्के', 'member', 'Kharadi, Pune'],
    ['mbr_sah_19', 'clu_sah_1', 'shg_sah_1', 'M-101-07', 'Savita Patil', 'सविता पाटील', 'member', 'Kharadi, Pune'],
    ['mbr_sah_20', 'clu_sah_1', 'shg_sah_1', 'M-101-08', 'Vandana Deshpande', 'वंदना देशपांडे', 'member', 'Kharadi, Pune'],
    ['mbr_sah_21', 'clu_sah_1', 'shg_sah_1', 'M-101-09', 'Surekha Kulkarni', 'सुरेखा कुलकर्णी', 'member', 'Kharadi, Pune'],
    ['mbr_sah_22', 'clu_sah_1', 'shg_sah_1', 'M-101-10', 'Manisha Gokhale', 'मनीषा गोखले', 'member', 'Kharadi, Pune'],
    ['mbr_sah_23', 'clu_sah_1', 'shg_sah_1', 'M-101-11', 'Anita Pawar', 'अनिता पवार', 'member', 'Kharadi, Pune'],
    ['mbr_sah_24', 'clu_sah_1', 'shg_sah_1', 'M-101-12', 'Sangita Shinde', 'संगीता शिंदे', 'member', 'Kharadi, Pune'],
    ['mbr_sah_25', 'clu_sah_1', 'shg_sah_1', 'M-101-13', 'Pratibha Sathe', 'प्रतिभा साठे', 'member', 'Kharadi, Pune'],
    ['mbr_sah_26', 'clu_sah_1', 'shg_sah_1', 'M-101-14', 'Swati Joshi', 'स्वाती जोशी', 'member', 'Kharadi, Pune'],
    ['mbr_sah_27', 'clu_sah_1', 'shg_sah_1', 'M-101-15', 'Rupali Phadke', 'रुपाली फडके', 'member', 'Kharadi, Pune'],
    ['mbr_sah_28', 'clu_sah_1', 'shg_sah_1', 'M-101-16', 'Nirmala Lonkar', 'निर्मला लोणकर', 'member', 'Kharadi, Pune'],
    ['mbr_sah_29', 'clu_sah_1', 'shg_sah_1', 'M-101-17', 'Shobha Tambe', 'शोभा तांबे', 'member', 'Kharadi, Pune'],
    ['mbr_sah_30', 'clu_sah_1', 'shg_sah_1', 'M-101-18', 'Komal Waghmare', 'कोमल वाघमारे', 'member', 'Kharadi, Pune'],
    ['mbr_sah_31', 'clu_sah_1', 'shg_sah_1', 'M-101-19', 'Jayashri Shelke', 'जयश्री शेळके', 'member', 'Kharadi, Pune'],
    ['mbr_sah_32', 'clu_sah_1', 'shg_sah_1', 'M-101-20', 'Varsha Tupe', 'वर्षा तुपे', 'member', 'Kharadi, Pune'],
    ['mbr_sah_5', 'clu_sah_1', 'shg_sah_2', 'M-102-01', 'MangalaGaikwad', 'मंगला गायकवाड', 'president', 'Wagholi, Pune'],
    ['mbr_sah_6', 'clu_sah_1', 'shg_sah_2', 'M-102-02', 'Sujata Sawant', 'सुजाता सावंत', 'secretary', 'Wagholi, Pune'],
    ['mbr_sah_7', 'clu_sah_1', 'shg_sah_2', 'M-102-03', 'Nanda Jagtap', 'नंदा जगताप', 'treasurer', 'Wagholi, Pune'],
    ['mbr_sah_8', 'clu_sah_1', 'shg_sah_2', 'M-102-04', 'Pallavi Mane', 'पल्लवी माने', 'member', 'Wagholi, Pune'],
    ['mbr_sah_9', 'clu_sah_2', 'shg_sah_3', 'M-201-01', 'Asha Kale', 'आशा काळे', 'president', 'Paud, Mulshi'],
    ['mbr_sah_10', 'clu_sah_2', 'shg_sah_3', 'M-201-02', 'Lata Thorat', 'लता थोरात', 'secretary', 'Paud, Mulshi'],
    ['mbr_sah_11', 'clu_sah_2', 'shg_sah_3', 'M-201-03', 'Smita Salunkhe', 'स्मिता साळुंखे', 'treasurer', 'Paud, Mulshi'],
    ['mbr_sah_12', 'clu_sah_2', 'shg_sah_3', 'M-201-04', 'Rohini Nikam', 'रोहिणी निकम', 'member', 'Paud, Mulshi'],
    ['mbr_sah_13', 'clu_sah_2', 'shg_sah_4', 'M-202-01', 'Kalpana Bendre', 'कल्पना बेंद्रे', 'president', 'Pirangut, Mulshi'],
    ['mbr_sah_14', 'clu_sah_2', 'shg_sah_4', 'M-202-02', 'Usha Kamble', 'उषा कांबळे', 'secretary', 'Pirangut, Mulshi'],
    ['mbr_sah_15', 'clu_sah_2', 'shg_sah_4', 'M-202-03', 'Deepali Raut', 'दीपाली राऊत', 'member', 'Pirangut, Mulshi'],
    ['mbr_sah_16', 'clu_sah_2', 'shg_sah_4', 'M-202-04', 'Shobha Phadtare', 'शोभा फडतरे', 'member', 'Pirangut, Mulshi'],
  ];

  const members: Member[] = [
    ...sahMemberSpecs.map(([id, clusterId, shgId, code, nameEn, nameMr, role, addr], idx) => ({
      id,
      organizationId: 'org_sahyadri',
      clusterId,
      shgId,
      memberCode: code,
      fullNameEn: nameEn === 'MangalaGaikwad' ? 'Mangala Gaikwad' : nameEn,
      fullNameMr: nameMr,
      guardianName: 'Ramesh / Suresh Family',
      gender: 'female' as const,
      dateOfBirth: `198${idx % 10}-0${(idx % 9) + 1}-15`,
      mobile: `982230${1000 + idx}`,
      email: idx === 0 ? 'member@sahyadribachat.demo' : undefined,
      address: addr,
      aadhaarMasked: `XXXX-XXXX-${4100 + idx}`,
      bankAccountMasked: `XXXX-${7020 + idx}`,
      roleInShg: role,
      joinDate: '2024-04-15',
      portalAccessEnabled: idx < 4,
      openingSavingsPaise: toPaise(4500),
      validated: true,
      validatedAt: '2024-04-20',
      validatedByName: 'Anjali Deshmukh',
      status: 'active' as const,
      createdAt: '2024-04-15',
      updatedAt: '2026-11-01',
      customValues: { livelihood: idx % 2 === 0 ? 'tailoring' : 'dairy' },
    })),
    ...([
      ['mbr_vid_1', 'clu_vid_1', 'shg_vid_1', 'VM-01', 'PratibhaMeshram', 'प्रतिभा मेश्राम', 'president'],
      ['mbr_vid_2', 'clu_vid_1', 'shg_vid_1', 'VM-02', 'Seema Wankhede', 'सीमा वानखेडे', 'secretary'],
      ['mbr_vid_3', 'clu_vid_1', 'shg_vid_1', 'VM-03', 'Jyoti Dhurve', 'ज्योती धुर्वे', 'member'],
      ['mbr_vid_4', 'clu_vid_1', 'shg_vid_2', 'VM-04', 'Komal Bawankule', 'कोमल बावनकुळे', 'president'],
      ['mbr_vid_5', 'clu_vid_1', 'shg_vid_2', 'VM-05', 'Vaishali Bobade', 'वैशाली बोबडे', 'treasurer'],
      ['mbr_vid_6', 'clu_vid_1', 'shg_vid_2', 'VM-06', 'Chhaya Gajbhiye', 'छाया गजभिये', 'member'],
    ] as [string, string, string, string, string, string, Member['roleInShg']][]).map(
      ([id, clusterId, shgId, code, nameEn, nameMr, role], idx) => ({
        id,
        organizationId: 'org_vidarbha',
        clusterId,
        shgId,
        memberCode: code,
        fullNameEn: nameEn === 'PratibhaMeshram' ? 'Pratibha Meshram' : nameEn,
        fullNameMr: nameMr,
        guardianName: 'Gramin Family',
        gender: 'female' as const,
        dateOfBirth: `198${idx + 2}-05-11`,
        mobile: `942350${2000 + idx}`,
        address: 'Hingna, Nagpur',
        aadhaarMasked: `XXXX-XXXX-${8200 + idx}`,
        roleInShg: role,
        joinDate: '2024-09-01',
        portalAccessEnabled: true,
        openingSavingsPaise: toPaise(2400),
        status: 'active' as const,
        createdAt: '2024-09-01',
        updatedAt: '2026-11-01',
      })
    ),
    {
      id: 'mbr_kon_1', organizationId: 'org_konkan', clusterId: 'clu_kon_1', shgId: 'shg_kon_1', memberCode: 'KON-01-M01',
      fullNameEn: 'Shraddha Sawant', fullNameMr: 'श्रद्धा सावंत', guardianName: 'Ramesh Sawant', gender: 'female' as const, dateOfBirth: '1986-04-12', mobile: '9422051122', address: 'Kudal, Sindhudurg',
      aadhaarMasked: 'XXXX-XXXX-8812', roleInShg: 'president' as const, joinDate: '2025-02-01', portalAccessEnabled: true, openingSavingsPaise: toPaise(3000),
      status: 'active' as const, createdAt: '2025-02-01', updatedAt: '2026-11-01',
    },
    {
      id: 'mbr_kon_2', organizationId: 'org_konkan', clusterId: 'clu_kon_1', shgId: 'shg_kon_1', memberCode: 'KON-01-M02',
      fullNameEn: 'Vaishali Rane', fullNameMr: 'वैशाली राणे', guardianName: 'Prakash Rane', gender: 'female' as const, dateOfBirth: '1989-08-20', mobile: '9422051123', address: 'Malvan, Sindhudurg',
      aadhaarMasked: 'XXXX-XXXX-8819', roleInShg: 'member' as const, joinDate: '2025-02-10', portalAccessEnabled: true, openingSavingsPaise: toPaise(2500),
      status: 'active' as const, createdAt: '2025-02-10', updatedAt: '2026-11-01',
    },
  ];

  // Generate FY 2025-26 previous year savings + April–December FY 2026-27 monthly savings
  const savingsEntries: SavingsEntry[] = [];
  const fyMonthsPrev = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3];
  for (const m of members.filter((x) => x.organizationId === 'org_sahyadri' && x.shgId === 'shg_sah_1')) {
    for (const mo of fyMonthsPrev) {
      const yr = mo >= 4 ? '2025' : '2026';
      savingsEntries.push({
        id: `sav25_${m.id}_${mo}`,
        organizationId: m.organizationId,
        clusterId: m.clusterId,
        shgId: m.shgId,
        memberId: m.id,
        financialYear: '2025-26',
        month: mo,
        entryType: 'monthly_deposit',
        amountPaise: toPaise(500),
        paymentMode: 'cash',
        entryDate: `${yr}-${String(mo).padStart(2, '0')}-05`,
        status: 'posted',
        notes: 'FY 2025-26 Monthly Savings',
      });
    }
  }
  const fyMonths2026 = [4, 5, 6, 7, 8, 9, 10, 11, 12];
  for (const m of members.filter((x) => x.organizationId === 'org_sahyadri')) {
    const amt = m.shgId === 'shg_sah_3' ? toPaise(600) : toPaise(500);
    for (const mo of fyMonths2026) {
      if (mo === 12 && (m.id === 'mbr_sah_29' || m.id === 'mbr_sah_32')) continue;
      savingsEntries.push({
        id: `sav_${m.id}_${mo}`,
        organizationId: m.organizationId,
        clusterId: m.clusterId,
        shgId: m.shgId,
        memberId: m.id,
        financialYear: '2026-27',
        month: mo,
        entryType: 'monthly_deposit',
        amountPaise: amt,
        paymentMode: mo % 3 === 0 ? 'upi' : 'cash',
        entryDate: `2026-${String(mo).padStart(2, '0')}-05`,
        status: mo === 12 && m.id === 'mbr_sah_30' ? 'pending_approval' : 'posted',
        notes: `FY 2026-27 Monthly Savings`,
      });
    }
  }
  // Voluntary bonus deposit for Pooja Bhosale (member portal demo)
  savingsEntries.push({
    id: 'sav_mbr_sah_1_vol',
    organizationId: 'org_sahyadri',
    clusterId: 'clu_sah_1',
    shgId: 'shg_sah_1',
    memberId: 'mbr_sah_1',
    financialYear: '2026-27',
    month: 11,
    entryType: 'voluntary_deposit',
    amountPaise: toPaise(2500),
    paymentMode: 'upi',
    entryDate: '2026-11-18',
    status: 'posted',
    notes: 'Diwali voluntary top-up',
  });

  for (const m of members.filter((x) => x.organizationId === 'org_vidarbha')) {
    for (const mo of [4, 5, 6, 7, 8, 9, 10, 11, 12]) {
      savingsEntries.push({
        id: `sav_${m.id}_${mo}`,
        organizationId: m.organizationId,
        clusterId: m.clusterId,
        shgId: m.shgId,
        memberId: m.id,
        financialYear: '2026-27',
        month: mo,
        entryType: 'monthly_deposit',
        amountPaise: toPaise(300),
        paymentMode: 'cash',
        entryDate: `2026-${String(mo).padStart(2, '0')}-07`,
        status: 'posted',
      });
    }
  }

  for (const m of members.filter((x) => x.organizationId === 'org_konkan')) {
    for (const mo of [4, 5, 6, 7, 8, 9, 10, 11, 12]) {
      savingsEntries.push({
        id: `sav_${m.id}_${mo}`,
        organizationId: m.organizationId,
        clusterId: m.clusterId,
        shgId: m.shgId,
        memberId: m.id,
        financialYear: '2026-27',
        month: mo,
        entryType: 'monthly_deposit',
        amountPaise: toPaise(400),
        paymentMode: 'cash',
        entryDate: `2026-${String(mo).padStart(2, '0')}-15`,
        status: 'posted',
      });
    }
  }

  // Loans
  const loans = [
    {
      id: 'ln_sah_1', organizationId: 'org_sahyadri', clusterId: 'clu_sah_1', shgId: 'shg_sah_1',
      memberId: 'mbr_sah_1', loanNumber: 'LN-2026-001', purpose: 'Sewing Machine & Tailoring Unit',
      principalPaise: toPaise(40000), interestRateAnnual: 12, interestMethod: 'reducing_balance' as const,
      tenureMonths: 12, emiPaise: calculateLoanEmiPaise(toPaise(40000), 12, 12, 'reducing_balance'),
      disbursementDate: '2026-05-10', dueDate: '2027-05-10',
      outstandingPrincipalPaise: toPaise(26500), totalInterestAccruedPaise: toPaise(2450),
      totalInterestPaidPaise: toPaise(2100), status: 'active' as const, approvedByName: 'Anjali Deshmukh',
    },
    {
      id: 'ln_sah_2', organizationId: 'org_sahyadri', clusterId: 'clu_sah_1', shgId: 'shg_sah_2',
      memberId: 'mbr_sah_5', loanNumber: 'LN-2026-002', purpose: 'Dairy Cattle Feed & Equipment',
      principalPaise: toPaise(50000), interestRateAnnual: 12, interestMethod: 'reducing_balance' as const,
      tenureMonths: 18, emiPaise: calculateLoanEmiPaise(toPaise(50000), 12, 18, 'reducing_balance'),
      disbursementDate: '2026-06-15', dueDate: '2027-12-15',
      outstandingPrincipalPaise: toPaise(41200), totalInterestAccruedPaise: toPaise(2800),
      totalInterestPaidPaise: toPaise(2200), status: 'active' as const, approvedByName: 'Kavita Shinde',
    },
    {
      id: 'ln_sah_3', organizationId: 'org_sahyadri', clusterId: 'clu_sah_2', shgId: 'shg_sah_3',
      memberId: 'mbr_sah_9', loanNumber: 'LN-2026-003', purpose: 'Organic Vegetable Farming Inputs',
      principalPaise: toPaise(35000), interestRateAnnual: 11, interestMethod: 'reducing_balance' as const,
      tenureMonths: 12, emiPaise: calculateLoanEmiPaise(toPaise(35000), 11, 12, 'reducing_balance'),
      disbursementDate: '2026-07-08', dueDate: '2027-07-08',
      outstandingPrincipalPaise: toPaise(25000), totalInterestAccruedPaise: toPaise(1540),
      totalInterestPaidPaise: toPaise(1200), status: 'active' as const, approvedByName: 'Anjali Deshmukh',
    },
    {
      id: 'ln_sah_4', organizationId: 'org_sahyadri', clusterId: 'clu_sah_2', shgId: 'shg_sah_4',
      memberId: 'mbr_sah_13', loanNumber: 'LN-2026-004', purpose: 'Papad & Masala Micro Enterprise',
      principalPaise: toPaise(25000), interestRateAnnual: 12, interestMethod: 'reducing_balance' as const,
      tenureMonths: 10, emiPaise: calculateLoanEmiPaise(toPaise(25000), 12, 10, 'reducing_balance'),
      // Proposed disbursement date only — still pending approval, so nothing is
      // disbursed yet and outstanding principal is zero until sanction.
      disbursementDate: '2026-12-20', dueDate: '2027-10-20',
      outstandingPrincipalPaise: 0, totalInterestAccruedPaise: 0,
      totalInterestPaidPaise: 0, status: 'pending_approval' as const,
    },
    {
      id: 'ln_vid_1', organizationId: 'org_vidarbha', clusterId: 'clu_vid_1', shgId: 'shg_vid_1',
      memberId: 'mbr_vid_1', loanNumber: 'VLN-2026-001', purpose: 'Kirana Shop Working Capital',
      principalPaise: toPaise(20000), interestRateAnnual: 10, interestMethod: 'flat_rate' as const,
      tenureMonths: 12, emiPaise: calculateLoanEmiPaise(toPaise(20000), 10, 12, 'flat_rate'),
      disbursementDate: '2026-08-05', dueDate: '2027-08-05',
      outstandingPrincipalPaise: toPaise(14000), totalInterestAccruedPaise: toPaise(900),
      totalInterestPaidPaise: toPaise(750), status: 'active' as const, approvedByName: 'Rajeshwari Patil',
    },
  ];

  const loanRepayments = [
    { id: 'lr_1', organizationId: 'org_sahyadri', loanId: 'ln_sah_1', memberId: 'mbr_sah_1', shgId: 'shg_sah_1', clusterId: 'clu_sah_1', repaymentDate: '2026-09-10', principalPaise: toPaise(4500), interestPaise: toPaise(700), penaltyPaise: 0, totalPaise: toPaise(5200), paymentMode: 'upi' as const, notes: 'On-time EMI' },
    { id: 'lr_2', organizationId: 'org_sahyadri', loanId: 'ln_sah_1', memberId: 'mbr_sah_1', shgId: 'shg_sah_1', clusterId: 'clu_sah_1', repaymentDate: '2026-10-10', principalPaise: toPaise(4500), interestPaise: toPaise(700), penaltyPaise: 0, totalPaise: toPaise(5200), paymentMode: 'bank' as const, notes: 'On-time EMI' },
    { id: 'lr_3', organizationId: 'org_sahyadri', loanId: 'ln_sah_1', memberId: 'mbr_sah_1', shgId: 'shg_sah_1', clusterId: 'clu_sah_1', repaymentDate: '2026-11-10', principalPaise: toPaise(4500), interestPaise: toPaise(700), penaltyPaise: 0, totalPaise: toPaise(5200), paymentMode: 'upi' as const, notes: 'On-time EMI' },
    { id: 'lr_4', organizationId: 'org_vidarbha', loanId: 'ln_vid_1', memberId: 'mbr_vid_1', shgId: 'shg_vid_1', clusterId: 'clu_vid_1', repaymentDate: '2026-11-05', principalPaise: toPaise(6000), interestPaise: toPaise(750), penaltyPaise: 0, totalPaise: toPaise(6750), paymentMode: 'cash' as const },
    // LN-2026-002: 4 × (₹2,200 principal + ₹550 interest) = ₹8,800 / ₹2,200,
    // taking outstanding ₹50,000 → ₹41,200 and interest paid to ₹2,200.
    { id: 'lr_5', organizationId: 'org_sahyadri', loanId: 'ln_sah_2', memberId: 'mbr_sah_5', shgId: 'shg_sah_2', clusterId: 'clu_sah_1', repaymentDate: '2026-09-15', principalPaise: toPaise(2200), interestPaise: toPaise(550), penaltyPaise: 0, totalPaise: toPaise(2750), paymentMode: 'bank' as const, notes: 'On-time EMI' },
    { id: 'lr_6', organizationId: 'org_sahyadri', loanId: 'ln_sah_2', memberId: 'mbr_sah_5', shgId: 'shg_sah_2', clusterId: 'clu_sah_1', repaymentDate: '2026-10-15', principalPaise: toPaise(2200), interestPaise: toPaise(550), penaltyPaise: 0, totalPaise: toPaise(2750), paymentMode: 'bank' as const, notes: 'On-time EMI' },
    { id: 'lr_7', organizationId: 'org_sahyadri', loanId: 'ln_sah_2', memberId: 'mbr_sah_5', shgId: 'shg_sah_2', clusterId: 'clu_sah_1', repaymentDate: '2026-11-15', principalPaise: toPaise(2200), interestPaise: toPaise(550), penaltyPaise: 0, totalPaise: toPaise(2750), paymentMode: 'upi' as const, notes: 'On-time EMI' },
    { id: 'lr_8', organizationId: 'org_sahyadri', loanId: 'ln_sah_2', memberId: 'mbr_sah_5', shgId: 'shg_sah_2', clusterId: 'clu_sah_1', repaymentDate: '2026-12-15', principalPaise: toPaise(2200), interestPaise: toPaise(550), penaltyPaise: 0, totalPaise: toPaise(2750), paymentMode: 'bank' as const, notes: 'On-time EMI' },
    // LN-2026-003: 4 × (₹2,500 principal + ₹300 interest) = ₹10,000 / ₹1,200,
    // taking outstanding ₹35,000 → ₹25,000 and interest paid to ₹1,200.
    { id: 'lr_9', organizationId: 'org_sahyadri', loanId: 'ln_sah_3', memberId: 'mbr_sah_9', shgId: 'shg_sah_3', clusterId: 'clu_sah_2', repaymentDate: '2026-09-08', principalPaise: toPaise(2500), interestPaise: toPaise(300), penaltyPaise: 0, totalPaise: toPaise(2800), paymentMode: 'upi' as const, notes: 'On-time EMI' },
    { id: 'lr_10', organizationId: 'org_sahyadri', loanId: 'ln_sah_3', memberId: 'mbr_sah_9', shgId: 'shg_sah_3', clusterId: 'clu_sah_2', repaymentDate: '2026-10-08', principalPaise: toPaise(2500), interestPaise: toPaise(300), penaltyPaise: 0, totalPaise: toPaise(2800), paymentMode: 'bank' as const, notes: 'On-time EMI' },
    { id: 'lr_11', organizationId: 'org_sahyadri', loanId: 'ln_sah_3', memberId: 'mbr_sah_9', shgId: 'shg_sah_3', clusterId: 'clu_sah_2', repaymentDate: '2026-11-08', principalPaise: toPaise(2500), interestPaise: toPaise(300), penaltyPaise: 0, totalPaise: toPaise(2800), paymentMode: 'upi' as const, notes: 'On-time EMI' },
    { id: 'lr_12', organizationId: 'org_sahyadri', loanId: 'ln_sah_3', memberId: 'mbr_sah_9', shgId: 'shg_sah_3', clusterId: 'clu_sah_2', repaymentDate: '2026-12-08', principalPaise: toPaise(2500), interestPaise: toPaise(300), penaltyPaise: 0, totalPaise: toPaise(2800), paymentMode: 'bank' as const, notes: 'On-time EMI' },
  ];

  // Bank Accounts (opening balances feed the opening journals below)
  const bankAccounts = [
    { id: 'bk_sah_1', organizationId: 'org_sahyadri', accountName: 'Sahyadri Federation Main A/c', bankName: 'Bank of Maharashtra', branch: 'Shivajinagar, Pune', accountNumber: '60321450011', ifscCode: 'MAHB0000412', accountType: 'current' as const, openingBalancePaise: toPaise(150000), currentBalancePaise: toPaise(168225), status: 'active' as const },
    { id: 'bk_sah_2', organizationId: 'org_sahyadri', clusterId: 'clu_sah_1', shgId: 'shg_sah_1', accountName: 'Pragati Bachat Gat Savings A/c', bankName: 'State Bank of India', branch: 'Kharadi, Pune', accountNumber: '39452100845', ifscCode: 'SBIN0001420', accountType: 'savings' as const, openingBalancePaise: toPaise(35000), currentBalancePaise: toPaise(62400), status: 'active' as const },
    { id: 'bk_vid_1', organizationId: 'org_vidarbha', accountName: 'Vidarbha Sangh Main Savings', bankName: 'Vidarbha Konkan Gramin Bank', branch: 'Hingna, Nagpur', accountNumber: '77410098412', ifscCode: 'VKGB0000771', accountType: 'savings' as const, openingBalancePaise: toPaise(45000), currentBalancePaise: toPaise(39100), status: 'active' as const },
    { id: 'bk_kon_1', organizationId: 'org_konkan', accountName: 'Konkan Sangh Main Savings', bankName: 'Bank of India', branch: 'Kudal', accountNumber: '123400998800', ifscCode: 'BKID0001401', accountType: 'savings' as const, openingBalancePaise: toPaise(20000), currentBalancePaise: toPaise(27200), status: 'active' as const },
  ];
  // NOTE: currentBalancePaise values above are the GL 1002 (Bank) balances after all
  // seed vouchers; they are re-derived from the ledger before return (see below) so
  // bank-account totals always equal the ledger bank head.

  // Fixed Deposits
  const fixedDeposits = [
    {
      id: 'fd_sah_1', organizationId: 'org_sahyadri', bankName: 'Bank of Maharashtra', fdNumber: 'FD-MH-88412',
      principalPaise: toPaise(100000), interestRateAnnual: 7.25, startDate: '2025-10-01', maturityDate: '2027-10-01',
      maturityAmountPaise: calculateFdMaturityPaise(toPaise(100000), 7.25, '2025-10-01', '2027-10-01'),
      status: 'active' as const,
    },
    {
      id: 'fd_sah_2', organizationId: 'org_sahyadri', clusterId: 'clu_sah_1', shgId: 'shg_sah_1',
      bankName: 'Pune DCC Bank', fdNumber: 'FD-PDCC-22901',
      principalPaise: toPaise(25000), interestRateAnnual: 7.5, startDate: '2025-04-15', maturityDate: '2027-04-15',
      maturityAmountPaise: calculateFdMaturityPaise(toPaise(25000), 7.5, '2025-04-15', '2027-04-15'),
      status: 'active' as const,
    },
    {
      id: 'fd_vid_1', organizationId: 'org_vidarbha', bankName: 'SBI Hingna', fdNumber: 'FD-SBI-55102',
      principalPaise: toPaise(30000), interestRateAnnual: 6.9, startDate: '2026-01-10', maturityDate: '2027-01-10',
      maturityAmountPaise: calculateFdMaturityPaise(toPaise(30000), 6.9, '2026-01-10', '2027-01-10'),
      status: 'active' as const,
    },
  ];

  // Expenses & Other Receipts
  const expenses = [
    { id: 'exp_sah_1', organizationId: 'org_sahyadri', clusterId: 'clu_sah_1', category: 'Stationery & Passbooks', vendorName: 'Mauli Printers, Pune', amountPaise: toPaise(3200), expenseDate: '2026-06-18', paymentMode: 'cash' as const, description: 'Printed bilingual passbooks and meeting registers', status: 'posted' as const, createdByUserId: 'usr_acct_a', createdByName: 'Sneha Kulkarni' },
    { id: 'exp_sah_2', organizationId: 'org_sahyadri', category: 'Annual Audit Fee', vendorName: 'Prakash Sane & Associates', amountPaise: toPaise(8500), expenseDate: '2026-09-22', paymentMode: 'bank' as const, description: 'FY 2025-26 statutory audit fees', status: 'posted' as const, createdByUserId: 'usr_acct_a', createdByName: 'Sneha Kulkarni' },
    { id: 'exp_sah_3', organizationId: 'org_sahyadri', clusterId: 'clu_sah_2', category: 'Training Workshop', vendorName: 'Gramin Skill Foundation', amountPaise: toPaise(6000), expenseDate: '2026-12-22', paymentMode: 'bank' as const, description: 'Financial literacy camp for Mulshi SHG leaders', status: 'pending_approval' as const, createdByUserId: 'usr_acct_a', createdByName: 'Sneha Kulkarni' },
    { id: 'exp_vid_1', organizationId: 'org_vidarbha', category: 'Meeting Hall & Tea', vendorName: 'Gram Panchayat Hall', amountPaise: toPaise(1800), expenseDate: '2026-10-14', paymentMode: 'cash' as const, description: 'Quarterly review meeting expenses', status: 'posted' as const, createdByUserId: 'usr_orgadmin_b', createdByName: 'Rajeshwari Patil' },
    { id: 'exp_vid_2', organizationId: 'org_vidarbha', clusterId: 'clu_vid_1', shgId: 'shg_vid_2', category: 'Training & Stationery', vendorName: 'Navjeevan Gat', amountPaise: toPaise(2400), expenseDate: '2026-11-22', paymentMode: 'cash' as const, description: 'Training & stationery expenses for Navjeevan Gat', status: 'posted' as const, createdByUserId: 'usr_orgadmin_b', createdByName: 'Rajeshwari Patil' },
    { id: 'exp_kon_1', organizationId: 'org_konkan', clusterId: 'clu_kon_1', shgId: 'shg_kon_1', category: 'Meeting & Stationery', vendorName: 'Kudal Stationers', amountPaise: toPaise(800), expenseDate: '2026-10-15', paymentMode: 'cash' as const, description: 'Monthly meeting registers and stationery', status: 'posted' as const, createdByUserId: 'usr_orgadmin_c', createdByName: 'Pallavi Sawant' },
  ];

  const otherReceipts = [
    { id: 'or_sah_1', organizationId: 'org_sahyadri', clusterId: 'clu_sah_1', category: 'admission_fee' as const, receivedFrom: 'New Members FY26', amountPaise: toPaise(2400), receiptDate: '2026-04-20', paymentMode: 'cash' as const, description: 'Member admission fees @ ₹150', status: 'posted' as const },
    { id: 'or_sah_2', organizationId: 'org_sahyadri', category: 'grant' as const, receivedFrom: 'District Rural Livelihood Mission', amountPaise: toPaise(25000), receiptDate: '2026-08-12', paymentMode: 'bank' as const, description: 'Revolving community fund grant', status: 'posted' as const },
    { id: 'or_sah_3', organizationId: 'org_sahyadri', clusterId: 'clu_sah_1', shgId: 'shg_sah_2', category: 'late_fine' as const, receivedFrom: 'Meeting Late Penalty', amountPaise: toPaise(600), receiptDate: '2026-11-12', paymentMode: 'cash' as const, description: 'Late attendance fine collection', status: 'posted' as const },
    { id: 'or_vid_1', organizationId: 'org_vidarbha', category: 'admission_fee' as const, receivedFrom: 'New Batch Members', amountPaise: toPaise(1200), receiptDate: '2026-09-05', paymentMode: 'cash' as const, description: 'Admission fees', status: 'posted' as const },
  ];

  // Dividends — FY 2025-26 surplus ₹18,000, 60% distributed = ₹10,800 shared
  // equally by ALL 20 eligible Pragati members (₹540 each; each saved ₹6,000 in
  // FY 2025-26). Payouts sum to the dividend voucher tx_sah_15.
  const pragatiMembers = members.filter((m) => m.shgId === 'shg_sah_1' && m.status === 'active');
  const dividends = [
    {
      id: 'div_sah_1',
      organizationId: 'org_sahyadri',
      clusterId: 'clu_sah_1',
      shgId: 'shg_sah_1',
      financialYear: '2025-26',
      distributionDate: '2026-04-25',
      totalSurplusPaise: toPaise(18000),
      distributionPercent: 60,
      totalDistributedPaise: toPaise(10800),
      memberCount: pragatiMembers.length,
      status: 'distributed' as const,
      notes: 'Equal share annual dividend FY 2025-26 — all 20 Pragati members',
      payouts: pragatiMembers.map((m) => ({
        memberId: m.id,
        memberName: m.fullNameEn,
        savingsPaise: toPaise(6000),
        dividendPaise: toPaise(540),
      })),
    },
  ];

  // ---- Reconciliation derivations (subledger -> GL) ----
  // Every opening/batch voucher below is computed from the subledgers above so that:
  //   member opening savings + posted savings entries = GL 2001 (savings liability)
  //   bank account balances = GL 1002, loan repayments = GL 1004 credits / 4001 income
  //   supplier opening balances = GL 2101, stock value at landed cost = GL 1101.
  const bazar = createBazarSeedSlice();
  const memberOpeningSavingsPaise = (orgId: string) =>
    members.filter((m) => m.organizationId === orgId).reduce((sum, m) => sum + m.openingSavingsPaise, 0);
  const postedSavingsPaise = (orgId: string, fy: string, months?: number[]) =>
    savingsEntries
      .filter((e) => e.organizationId === orgId && e.financialYear === fy && e.status === 'posted' && (!months || months.includes(e.month)))
      .reduce((sum, e) => sum + (e.entryType === 'withdrawal' ? -e.amountPaise : e.amountPaise), 0);
  const openingSavingsLiabilityPaise = (orgId: string) =>
    memberOpeningSavingsPaise(orgId) + postedSavingsPaise(orgId, '2025-26');
  const bankOpeningPaise = (orgId: string) =>
    bankAccounts.filter((b) => b.organizationId === orgId).reduce((sum, b) => sum + b.openingBalancePaise, 0);
  const fdOpeningPaise = (orgId: string) =>
    fixedDeposits.filter((f) => f.organizationId === orgId && f.status === 'active').reduce((sum, f) => sum + f.principalPaise, 0);
  const openingStockValuePaise = (orgId: string) =>
    bazar.products.filter((pr) => pr.organizationId === orgId).reduce((sum, pr) => sum + pr.openingStockQty * pr.landedCostPaise, 0);
  const closingStockValuePaise = (orgId: string) =>
    bazar.products.filter((pr) => pr.organizationId === orgId).reduce((sum, pr) => sum + pr.availableQty * pr.landedCostPaise, 0);
  const supplierOpeningPaise = (orgId: string) =>
    bazar.suppliers.filter((sup) => sup.organizationId === orgId).reduce((sum, sup) => sum + sup.openingBalancePaise, 0);
  const repaymentPrincipalPaise = (orgId: string) =>
    loanRepayments.filter((r) => r.organizationId === orgId).reduce((sum, r) => sum + r.principalPaise, 0);
  const repaymentInterestPaise = (orgId: string) =>
    loanRepayments.filter((r) => r.organizationId === orgId).reduce((sum, r) => sum + r.interestPaise, 0);

  // Sahyadri opening balance sheet (1 Apr 2026):
  //   Assets  Bank ₹1,85,000 + Cash ₹15,000 + FD ₹1,25,000 + Bazar stock (landed) ₹1,04,584
  //   Liab.   Member savings ₹2,64,000 (opening ₹1,44,000 + FY25-26 Pragati ₹1,20,000)
  //           + Bank linkage loan ₹1,25,000 + Supplier opening ₹5,000 + Reserve (balancing)
  const sahOpeningReservePaise =
    bankOpeningPaise('org_sahyadri') + toPaise(15000) + fdOpeningPaise('org_sahyadri') + openingStockValuePaise('org_sahyadri')
    - openingSavingsLiabilityPaise('org_sahyadri') - toPaise(125000) - supplierOpeningPaise('org_sahyadri');
  const vidOpeningReservePaise =
    bankOpeningPaise('org_vidarbha') + toPaise(5000) + fdOpeningPaise('org_vidarbha') + openingStockValuePaise('org_vidarbha')
    - openingSavingsLiabilityPaise('org_vidarbha');
  const konOpeningReservePaise =
    bankOpeningPaise('org_konkan') + toPaise(2000) - openingSavingsLiabilityPaise('org_konkan');

  // Balanced Double-Entry Posted Transactions
  const transactions: FinancialTransaction[] = [
    // Org A opening balance sheet journal (see derivation above)
    makeJournalTx({
      id: 'tx_sah_op1', orgId: 'org_sahyadri', voucherNumber: 'VCH-2604-001', date: '2026-04-01',
      type: 'opening_balance', mode: 'bank',
      narration: 'Opening balances 1 Apr 2026: bank, cash, FD & Bazar stock vs member savings, bank linkage loan, supplier opening & reserve',
      lines: [
        { code: '1002', debitPaise: bankOpeningPaise('org_sahyadri') },
        { code: '1001', debitPaise: toPaise(15000) },
        { code: '1003', debitPaise: fdOpeningPaise('org_sahyadri') },
        { code: '1101', debitPaise: openingStockValuePaise('org_sahyadri') },
        { code: '2001', creditPaise: openingSavingsLiabilityPaise('org_sahyadri') },
        { code: '2002', creditPaise: toPaise(125000) },
        { code: '2101', creditPaise: supplierOpeningPaise('org_sahyadri') },
        { code: '3001', creditPaise: sahOpeningReservePaise },
      ],
    }),
    // Savings Deposits
    // Quarterly savings batches = posted savings entries for the quarter, deposited to bank.
    // Q1 ₹49,200 + Q2 ₹49,200 + Q3 ₹50,200 = ₹1,48,600 (Dec pending ₹500 excluded until approved).
    makeBalancedTx({ id: 'tx_sah_01', orgId: 'org_sahyadri', voucherNumber: 'VCH-2606-014', date: '2026-06-30', type: 'savings_deposit', mode: 'bank', amountPaise: postedSavingsPaise('org_sahyadri', '2026-27', [4, 5, 6]), debitCode: '1002', creditCode: '2001', narration: 'Q1 (Apr–Jun) member monthly savings deposited — all SHGs' }),
    makeBalancedTx({ id: 'tx_sah_02', orgId: 'org_sahyadri', voucherNumber: 'VCH-2609-021', date: '2026-09-30', type: 'savings_deposit', mode: 'bank', amountPaise: postedSavingsPaise('org_sahyadri', '2026-27', [7, 8, 9]), debitCode: '1002', creditCode: '2001', narration: 'Q2 (Jul–Sep) member monthly savings deposited — all SHGs' }),
    makeBalancedTx({ id: 'tx_sah_03', orgId: 'org_sahyadri', voucherNumber: 'VCH-2612-045', date: '2026-12-20', type: 'savings_deposit', mode: 'bank', amountPaise: postedSavingsPaise('org_sahyadri', '2026-27', [10, 11, 12]), debitCode: '1002', creditCode: '2001', narration: 'Q3 (Oct–Dec) member savings & voluntary deposits — all SHGs' }),
    // Loan Disbursements
    makeBalancedTx({ id: 'tx_sah_04', orgId: 'org_sahyadri', clusterId: 'clu_sah_1', shgId: 'shg_sah_1', memberId: 'mbr_sah_1', voucherNumber: 'VCH-2605-019', date: '2026-05-10', type: 'loan_disbursement', mode: 'bank', amountPaise: toPaise(40000), debitCode: '1004', creditCode: '1002', narration: 'Loan LN-2026-001 disbursed to Pooja Bhosale (Tailoring)' }),
    makeBalancedTx({ id: 'tx_sah_05', orgId: 'org_sahyadri', clusterId: 'clu_sah_1', shgId: 'shg_sah_2', memberId: 'mbr_sah_5', voucherNumber: 'VCH-2606-022', date: '2026-06-15', type: 'loan_disbursement', mode: 'bank', amountPaise: toPaise(50000), debitCode: '1004', creditCode: '1002', narration: 'Loan LN-2026-002 disbursed to Mangala Gaikwad (Dairy)' }),
    makeBalancedTx({ id: 'tx_sah_06', orgId: 'org_sahyadri', clusterId: 'clu_sah_2', shgId: 'shg_sah_3', memberId: 'mbr_sah_9', voucherNumber: 'VCH-2607-028', date: '2026-07-08', type: 'loan_disbursement', mode: 'bank', amountPaise: toPaise(35000), debitCode: '1004', creditCode: '1002', narration: 'Loan LN-2026-003 disbursed to Asha Kale (Agri Inputs)' }),
    // Loan Principal Repayments & Interest Income
    makeBalancedTx({ id: 'tx_sah_07', orgId: 'org_sahyadri', voucherNumber: 'VCH-2612-031', date: '2026-12-20', type: 'loan_repayment', mode: 'bank', amountPaise: repaymentPrincipalPaise('org_sahyadri'), debitCode: '1002', creditCode: '1004', narration: 'Member loan principal recoveries (Sep–Dec, LN-2026-001/002/003)' }),
    makeBalancedTx({ id: 'tx_sah_08', orgId: 'org_sahyadri', voucherNumber: 'VCH-2612-048', date: '2026-12-20', type: 'interest_income', mode: 'bank', amountPaise: repaymentInterestPaise('org_sahyadri'), debitCode: '1002', creditCode: '4001', narration: 'Member loan interest received (Sep–Dec repayments)' }),
    // Other Receipts & Grants
    makeBalancedTx({ id: 'tx_sah_09', orgId: 'org_sahyadri', voucherNumber: 'VCH-2608-033', date: '2026-08-12', type: 'other_receipt', mode: 'bank', amountPaise: toPaise(28000), debitCode: '1002', creditCode: '4002', narration: 'DRLM Grant, Admission Fees & Late Fines' }),
    // Expenses
    makeBalancedTx({ id: 'tx_sah_10', orgId: 'org_sahyadri', clusterId: 'clu_sah_1', shgId: 'shg_sah_1', voucherNumber: 'VCH-2606-024', date: '2026-06-18', type: 'expense', mode: 'cash', amountPaise: toPaise(3200), debitCode: '5001', creditCode: '1001', narration: 'Bilingual passbooks and meeting registers' }),
    makeBalancedTx({ id: 'tx_sah_11', orgId: 'org_sahyadri', voucherNumber: 'VCH-2609-037', date: '2026-09-22', type: 'expense', mode: 'bank', amountPaise: toPaise(8500), debitCode: '5001', creditCode: '1002', narration: 'Statutory audit fee FY 2025-26' }),
    // Bank Savings Interest Received + Bank Loan Interest Paid + Bank Loan Principal Repayment + Dividend
    makeBalancedTx({ id: 'tx_sah_12', orgId: 'org_sahyadri', clusterId: 'clu_sah_1', shgId: 'shg_sah_1', voucherNumber: 'VCH-2609-040', date: '2026-09-30', type: 'interest_income', mode: 'bank', amountPaise: toPaise(3600), debitCode: '1002', creditCode: '4003', narration: 'Bank savings account quarterly interest credited' }),
    makeBalancedTx({ id: 'tx_sah_13', orgId: 'org_sahyadri', clusterId: 'clu_sah_1', shgId: 'shg_sah_1', voucherNumber: 'VCH-2610-042', date: '2026-10-25', type: 'expense', mode: 'bank', amountPaise: toPaise(4800), debitCode: '5002', creditCode: '1002', narration: 'Bank linkage loan interest paid to Bank of Maharashtra' }),
    makeBalancedTx({ id: 'tx_sah_14', orgId: 'org_sahyadri', clusterId: 'clu_sah_1', shgId: 'shg_sah_1', voucherNumber: 'VCH-2610-043', date: '2026-10-25', type: 'external_loan_repayment', mode: 'bank', amountPaise: toPaise(15000), debitCode: '2002', creditCode: '1002', narration: 'Bank linkage loan principal installment repaid' }),
    makeBalancedTx({ id: 'tx_sah_15', orgId: 'org_sahyadri', clusterId: 'clu_sah_1', shgId: 'shg_sah_1', voucherNumber: 'VCH-2604-008', date: '2026-04-25', type: 'dividend_payout', mode: 'bank', amountPaise: dividends[0].totalDistributedPaise, debitCode: '3001', creditCode: '1002', narration: 'FY 2025-26 member dividend payout — all 20 Pragati members @ ₹540' }),
    // Pending Maker-Checker Voucher (created by Accountant Sneha Kulkarni — she CANNOT self-approve!)
    makeBalancedTx({ id: 'tx_sah_pending_1', orgId: 'org_sahyadri', clusterId: 'clu_sah_2', voucherNumber: 'VCH-2612-052', date: '2026-12-22', type: 'expense', mode: 'bank', amountPaise: toPaise(6000), debitCode: '5001', creditCode: '1002', narration: 'Training workshop payment — awaiting checker approval', status: 'pending_approval', createdByUserId: 'usr_acct_a', createdByName: 'Sneha Kulkarni' }),

    // Bazar closing-stock adjustment (periodic inventory): stock value at landed cost
    // rises ₹1,04,584 -> ₹1,25,864, so GL 1101 equals closing stock value and
    // Goods Purchase (5101) is credited with the increase.
    makeBalancedTx({ id: 'tx_sah_stock_adj', orgId: 'org_sahyadri', voucherNumber: 'VCH-2612-060', date: '2026-12-31', type: 'journal_adjustment', mode: 'bank', amountPaise: closingStockValuePaise('org_sahyadri') - openingStockValuePaise('org_sahyadri'), debitCode: '1101', creditCode: '5101', narration: 'Bazar closing stock adjustment — inventory at landed cost' }),

    // Org B Independent Ledger (Vidarbha Sangh)
    // Opening: Bank ₹45,000 + Cash ₹5,000 + FD ₹30,000 + Bazar stock ₹9,750
    //          vs Member savings opening ₹14,400 + Reserve (balancing ₹75,350)
    makeJournalTx({
      id: 'tx_vid_op1', orgId: 'org_vidarbha', voucherNumber: 'VV-2604-001', date: '2026-04-01',
      type: 'opening_balance', mode: 'bank',
      narration: 'Opening balances 1 Apr 2026: bank, cash, FD & Bazar stock vs member savings & reserve',
      lines: [
        { code: '1002', debitPaise: bankOpeningPaise('org_vidarbha') },
        { code: '1001', debitPaise: toPaise(5000) },
        { code: '1003', debitPaise: fdOpeningPaise('org_vidarbha') },
        { code: '1101', debitPaise: openingStockValuePaise('org_vidarbha') },
        { code: '2001', creditPaise: openingSavingsLiabilityPaise('org_vidarbha') },
        { code: '3001', creditPaise: vidOpeningReservePaise },
      ],
      createdByUserId: 'usr_orgadmin_b', createdByName: 'Rajeshwari Patil',
      approvedByUserId: 'usr_orgadmin_b', approvedByName: 'Rajeshwari Patil',
    }),
    makeBalancedTx({ id: 'tx_vid_01', orgId: 'org_vidarbha', clusterId: 'clu_vid_1', shgId: 'shg_vid_1', voucherNumber: 'VV-2608-005', date: '2026-08-05', type: 'loan_disbursement', mode: 'bank', amountPaise: toPaise(20000), debitCode: '1004', creditCode: '1002', narration: 'Loan VLN-2026-001 disbursed to Pratibha Meshram', createdByUserId: 'usr_orgadmin_b', createdByName: 'Rajeshwari Patil', approvedByUserId: 'usr_orgadmin_b', approvedByName: 'Rajeshwari Patil' }),
    makeBalancedTx({ id: 'tx_vid_02', orgId: 'org_vidarbha', clusterId: 'clu_vid_1', shgId: 'shg_vid_1', voucherNumber: 'VV-2611-009', date: '2026-11-05', type: 'loan_repayment', mode: 'cash', amountPaise: repaymentPrincipalPaise('org_vidarbha'), debitCode: '1001', creditCode: '1004', narration: 'Loan principal recovery (VLN-2026-001)', createdByUserId: 'usr_orgadmin_b', createdByName: 'Rajeshwari Patil', approvedByUserId: 'usr_orgadmin_b', approvedByName: 'Rajeshwari Patil' }),
    makeBalancedTx({ id: 'tx_vid_03', orgId: 'org_vidarbha', clusterId: 'clu_vid_1', voucherNumber: 'VV-2611-010', date: '2026-11-05', type: 'interest_income', mode: 'cash', amountPaise: repaymentInterestPaise('org_vidarbha'), debitCode: '1001', creditCode: '4001', narration: 'Member loan interest received (VLN-2026-001)', createdByUserId: 'usr_orgadmin_b', createdByName: 'Rajeshwari Patil', approvedByUserId: 'usr_orgadmin_b', approvedByName: 'Rajeshwari Patil' }),
    makeBalancedTx({ id: 'tx_vid_04', orgId: 'org_vidarbha', clusterId: 'clu_vid_1', voucherNumber: 'VV-2610-008', date: '2026-10-14', type: 'expense', mode: 'cash', amountPaise: toPaise(1800), debitCode: '5001', creditCode: '1001', narration: 'Quarterly meeting expenses', createdByUserId: 'usr_orgadmin_b', createdByName: 'Rajeshwari Patil', approvedByUserId: 'usr_orgadmin_b', approvedByName: 'Rajeshwari Patil' }),
    // Navjeevan Bachat Gat (shg_vid_2) Net Loss demo: Bank Loan Interest + Operating Expenses > Income
    makeBalancedTx({ id: 'tx_vid_05', orgId: 'org_vidarbha', clusterId: 'clu_vid_1', voucherNumber: 'VV-2612-011', date: '2026-12-20', type: 'savings_deposit', mode: 'bank', amountPaise: postedSavingsPaise('org_vidarbha', '2026-27'), debitCode: '1002', creditCode: '2001', narration: 'Apr–Dec member monthly savings deposited — both SHGs', createdByUserId: 'usr_orgadmin_b', createdByName: 'Rajeshwari Patil', approvedByUserId: 'usr_orgadmin_b', approvedByName: 'Rajeshwari Patil' }),
    makeBalancedTx({ id: 'tx_vid_06', orgId: 'org_vidarbha', clusterId: 'clu_vid_1', shgId: 'shg_vid_2', voucherNumber: 'VV-2610-012', date: '2026-10-20', type: 'interest_income', mode: 'bank', amountPaise: toPaise(1100), debitCode: '1002', creditCode: '4003', narration: 'Bank savings interest credited to Navjeevan Gat', createdByUserId: 'usr_orgadmin_b', createdByName: 'Rajeshwari Patil', approvedByUserId: 'usr_orgadmin_b', approvedByName: 'Rajeshwari Patil' }),
    makeBalancedTx({ id: 'tx_vid_07', orgId: 'org_vidarbha', clusterId: 'clu_vid_1', shgId: 'shg_vid_2', voucherNumber: 'VV-2611-013', date: '2026-11-18', type: 'expense', mode: 'bank', amountPaise: toPaise(3200), debitCode: '5002', creditCode: '1002', narration: 'Bank loan interest paid by Navjeevan Gat', createdByUserId: 'usr_orgadmin_b', createdByName: 'Rajeshwari Patil', approvedByUserId: 'usr_orgadmin_b', approvedByName: 'Rajeshwari Patil' }),
    makeBalancedTx({ id: 'tx_vid_08', orgId: 'org_vidarbha', clusterId: 'clu_vid_1', shgId: 'shg_vid_2', voucherNumber: 'VV-2611-014', date: '2026-11-22', type: 'expense', mode: 'cash', amountPaise: toPaise(2400), debitCode: '5001', creditCode: '1001', narration: 'Training & stationery expenses for Navjeevan Gat', createdByUserId: 'usr_orgadmin_b', createdByName: 'Rajeshwari Patil', approvedByUserId: 'usr_orgadmin_b', approvedByName: 'Rajeshwari Patil' }),
    makeBalancedTx({ id: 'tx_vid_09', orgId: 'org_vidarbha', clusterId: 'clu_vid_1', voucherNumber: 'VV-2609-015', date: '2026-09-05', type: 'other_receipt', mode: 'cash', amountPaise: toPaise(1200), debitCode: '1001', creditCode: '4002', narration: 'Member admission fees received', createdByUserId: 'usr_orgadmin_b', createdByName: 'Rajeshwari Patil', approvedByUserId: 'usr_orgadmin_b', approvedByName: 'Rajeshwari Patil' }),

    // Org C Ledger (Konkan Sangh) — minimal coherent books for the Konkan admin login.
    // Opening: Bank ₹20,000 + Cash ₹2,000 vs Member savings opening ₹5,500 + Reserve ₹16,500.
    makeJournalTx({
      id: 'tx_kon_op1', orgId: 'org_konkan', voucherNumber: 'KV-2604-001', date: '2026-04-01',
      type: 'opening_balance', mode: 'bank',
      narration: 'Opening balances 1 Apr 2026: bank & cash vs member savings & reserve',
      lines: [
        { code: '1002', debitPaise: bankOpeningPaise('org_konkan') },
        { code: '1001', debitPaise: toPaise(2000) },
        { code: '2001', creditPaise: openingSavingsLiabilityPaise('org_konkan') },
        { code: '3001', creditPaise: konOpeningReservePaise },
      ],
      createdByUserId: 'usr_orgadmin_c', createdByName: 'Pallavi Sawant',
      approvedByUserId: 'usr_orgadmin_c', approvedByName: 'Pallavi Sawant',
    }),
    makeBalancedTx({ id: 'tx_kon_01', orgId: 'org_konkan', clusterId: 'clu_kon_1', shgId: 'shg_kon_1', voucherNumber: 'KV-2612-002', date: '2026-12-20', type: 'savings_deposit', mode: 'bank', amountPaise: postedSavingsPaise('org_konkan', '2026-27'), debitCode: '1002', creditCode: '2001', narration: 'Apr–Dec member monthly savings deposited — Sindhudurg Sagar Gat', createdByUserId: 'usr_orgadmin_c', createdByName: 'Pallavi Sawant', approvedByUserId: 'usr_orgadmin_c', approvedByName: 'Pallavi Sawant' }),
    makeBalancedTx({ id: 'tx_kon_02', orgId: 'org_konkan', clusterId: 'clu_kon_1', shgId: 'shg_kon_1', voucherNumber: 'KV-2610-003', date: '2026-10-15', type: 'expense', mode: 'cash', amountPaise: toPaise(800), debitCode: '5001', creditCode: '1001', narration: 'Monthly meeting registers and stationery', createdByUserId: 'usr_orgadmin_c', createdByName: 'Pallavi Sawant', approvedByUserId: 'usr_orgadmin_c', approvedByName: 'Pallavi Sawant' }),
  ];

  // Workflows
  const workflows = [
    {
      id: 'wf_sah_tx', organizationId: 'org_sahyadri', entityType: 'transaction' as const,
      nameEn: 'Financial Transaction Maker-Checker', nameMr: 'आर्थिक व्यवहार मेकर-चेकर',
      requireSequential: true, preventSelfApproval: true, active: true,
      steps: [
        { order: 1, nameEn: 'Treasurer Verification', nameMr: 'खजिनदार तपासणी', approverRoleCode: 'treasurer', maxAmountPaise: toPaise(200000) },
        { order: 2, nameEn: 'Org Admin Final Approval', nameMr: 'संस्था प्रशासक अंतिम मंजुरी', approverRoleCode: 'org_admin' },
      ],
    },
    {
      id: 'wf_sah_loan', organizationId: 'org_sahyadri', entityType: 'loan' as const,
      nameEn: 'Member Loan Sanction Workflow', nameMr: 'सदस्य कर्ज मंजुरी कार्यप्रवाह',
      requireSequential: true, preventSelfApproval: true, active: true,
      steps: [
        { order: 1, nameEn: 'Treasurer Review', nameMr: 'खजिनदार पडताळणी', approverRoleCode: 'treasurer', maxAmountPaise: toPaise(100000) },
        { order: 2, nameEn: 'Admin Sanction', nameMr: 'प्रशासकीय मंजुरी', approverRoleCode: 'org_admin' },
      ],
    },
  ];

  // Approval Requests
  const approvalRequests = [
    {
      id: 'apr_1', organizationId: 'org_sahyadri', clusterId: 'clu_sah_2', entityType: 'expense' as const,
      entityId: 'tx_sah_pending_1', title: 'Training Workshop Expense (VCH-2612-052)',
      summary: 'Financial literacy camp for Mulshi SHG leaders — ₹6,000',
      amountPaise: toPaise(6000), requestedByUserId: 'usr_acct_a', requestedByName: 'Sneha Kulkarni',
      currentStepOrder: 1, totalSteps: 2, requiredRoleCode: 'treasurer', status: 'pending' as const,
      history: [{ stepOrder: 0, action: 'submitted' as const, actorUserId: 'usr_acct_a', actorName: 'Sneha Kulkarni', roleCode: 'accountant', comment: 'Submitted invoice for review', timestamp: '2026-12-22T10:15:00.000Z' }],
      createdAt: '2026-12-22T10:15:00.000Z', updatedAt: '2026-12-22T10:15:00.000Z',
    },
    {
      id: 'apr_2', organizationId: 'org_sahyadri', clusterId: 'clu_sah_2', shgId: 'shg_sah_4', entityType: 'loan' as const,
      entityId: 'ln_sah_4', title: 'Loan Application: Kalpana Bendre (LN-2026-004)',
      summary: 'Papad & Masala Micro Enterprise — ₹25,000 for 10 months @ 12%',
      amountPaise: toPaise(25000), requestedByUserId: 'usr_acct_a', requestedByName: 'Sneha Kulkarni',
      currentStepOrder: 1, totalSteps: 2, requiredRoleCode: 'treasurer', status: 'pending' as const,
      history: [{ stepOrder: 0, action: 'submitted' as const, actorUserId: 'usr_acct_a', actorName: 'Sneha Kulkarni', roleCode: 'accountant', comment: 'Verified savings eligibility', timestamp: '2026-12-20T12:00:00.000Z' }],
      createdAt: '2026-12-20T12:00:00.000Z', updatedAt: '2026-12-20T12:00:00.000Z',
    },
  ];

  // Custom Field Definitions
  const customFields = [
    {
      id: 'cf_sah_1', organizationId: 'org_sahyadri', entityType: 'member' as const, section: 'Livelihood Profile',
      key: 'livelihood', labelEn: 'Primary Livelihood Activity', labelMr: 'मुख्य उपजीविका व्यवसाय',
      fieldType: 'dropdown' as const, required: false,
      options: [
        { value: 'tailoring', labelEn: 'Tailoring & Apparel', labelMr: 'शिलाई व कपडे' },
        { value: 'dairy', labelEn: 'Dairy & Livestock', labelMr: 'दुग्ध व्यवसाय' },
        { value: 'farming', labelEn: 'Agriculture / Organic', labelMr: 'शेती / सेंद्रिय' },
        { value: 'food', labelEn: 'Food Processing', labelMr: 'अन्न प्रक्रिया' },
      ],
      visibleToRoles: [], editableByRoles: [], sortOrder: 1, hasReferencedRecords: true, active: true,
    },
    {
      id: 'cf_sah_2', organizationId: 'org_sahyadri', entityType: 'shg' as const, section: 'Grading',
      key: 'panchasutra_grade', labelEn: 'Panchasutra Audit Grade', labelMr: 'पंचसूत्र ऑडिट श्रेणी',
      fieldType: 'dropdown' as const, required: false,
      options: [
        { value: 'A', labelEn: 'Grade A (Excellent)', labelMr: 'श्रेणी अ (उत्कृष्ट)' },
        { value: 'B', labelEn: 'Grade B (Good)', labelMr: 'श्रेणी ब (चांगली)' },
        { value: 'C', labelEn: 'Grade C (Needs Support)', labelMr: 'श्रेणी क (मार्गदर्शन आवश्यक)' },
      ],
      visibleToRoles: [], editableByRoles: ['org_admin', 'cluster_admin'], sortOrder: 1, hasReferencedRecords: false, active: true,
    },
  ];

  // Public Organization Onboarding Application (Pending for Platform Admin!)
  const organizationApplications = [
    {
      id: 'oapp_1', referenceNumber: 'ORG-APP-2026-1042',
      organizationName: 'Konkan Krishi Mahila Federation',
      organizationNameMr: 'कोकण कृषी महिला महासंघ',
      organizationType: 'federation' as const,
      registrationNumber: 'MH/RAT/2026/F-0882',
      address: 'Near Krishi Bhavan, Maruti Mandir Road',
      district: 'Ratnagiri', state: 'Maharashtra', pinCode: '415612',
      contactPerson: 'Shraddha Sawant', mobile: '9422051122', email: 'contact@konkanmahila.demo',
      preferredLanguage: 'mr' as const, expectedClusters: 5, expectedShgs: 40,
      documents: [{ id: 'doc_1', name: 'Registration_Certificate.pdf', type: 'application/pdf', sizeBytes: 425984, category: 'registration', uploadedAt: '2026-12-24T09:10:00.000Z', simulatedUrl: '#demo-doc' }],
      status: 'under_review' as const,
      submittedAt: '2026-12-24T09:10:00.000Z',
    },
  ];

  // Public SHG / Member Applications
  const applications = [
    {
      id: 'app_m_1', referenceNumber: 'MEM-APP-2026-4410', applicationType: 'member_registration' as const,
      organizationId: 'org_sahyadri', clusterId: 'clu_sah_1', shgId: 'shg_sah_1',
      applicantName: 'Neha Kulkarni', mobile: '9822990011', email: 'neha.k@example.demo',
      payload: { village: 'Kharadi', livelihood: 'food', note: 'Interested in monthly savings group' },
      documents: [{ id: 'doc_2', name: 'Address_Proof_Demo.pdf', type: 'application/pdf', sizeBytes: 184000, category: 'kyc', uploadedAt: '2026-12-25T14:20:00.000Z', simulatedUrl: '#demo-doc' }],
      status: 'submitted' as const, submittedAt: '2026-12-25T14:20:00.000Z',
    },
  ];

  const bazarTransactions: FinancialTransaction[] = [];
  for (const pb of bazar.purchaseBills) {
    if (pb.approvalStatus === 'approved' && pb.accountingPosted) {
      const settings = getBazarSettingsForOrg(bazar, pb.organizationId);
      const v = buildBazarPurchaseVoucher({
        organizationId: pb.organizationId,
        clusterId: pb.clusterId,
        shgId: pb.shgId,
        bill: pb,
        settings,
        existingTransactions: [...transactions, ...bazarTransactions],
        actorUserId: pb.createdByUserId,
        actorName: pb.approvedByName || pb.createdByName,
      });
      if (v) bazarTransactions.push(v);
    }
  }
  for (const inv of bazar.salesInvoices) {
    if (inv.finalized) {
      const settings = getBazarSettingsForOrg(bazar, inv.organizationId);
      const v = buildBazarSalesVoucher({
        organizationId: inv.organizationId,
        invoice: inv,
        settings,
        existingTransactions: [...transactions, ...bazarTransactions],
        actorUserId: inv.createdByUserId,
        actorName: inv.sellerName,
      });
      if (v) bazarTransactions.push(v);
    }
  }
  for (const pay of bazar.payments) {
    const linkedInvoice = pay.salesInvoiceId ? bazar.salesInvoices.find((i) => i.id === pay.salesInvoiceId) : undefined;
    // Post a customer receipt when the sales voucher debited Receivables (1102),
    // so GL receivables equal unpaid invoice balances. (If a sales voucher ever
    // posts straight to cash/bank again, its receipt must not double-count.)
    const salesPostedToReceivables = Boolean(
      linkedInvoice &&
        bazarTransactions.some(
          (t) =>
            t.narration.includes(linkedInvoice.invoiceNumber) &&
            t.entries.some((e) => e.accountHeadId === `ah_${pay.organizationId}_1102` && e.debitPaise > 0)
        )
    );
    const shouldPostPayment =
      pay.approvalStatus === 'approved' &&
      (pay.direction === 'supplier_payment' ||
        pay.direction === 'customer_refund' ||
        (pay.direction === 'customer_receipt' && salesPostedToReceivables));
    if (shouldPostPayment) {
      const settings = getBazarSettingsForOrg(bazar, pay.organizationId);
      const v = buildBazarPaymentVoucher({
        organizationId: pay.organizationId,
        payment: pay,
        settings,
        existingTransactions: [...transactions, ...bazarTransactions],
        actorUserId: pay.createdByUserId,
        actorName: pay.createdByName,
      });
      if (v) bazarTransactions.push(v);
    }
  }
  transactions.push(...bazarTransactions);

  // Bank subledger = ledger: set each org's main account current balance so the
  // bank-accounts total equals GL head 1002 after every posted seed voucher.
  for (const orgId of ['org_sahyadri', 'org_vidarbha', 'org_konkan']) {
    const glBankPaise = transactions
      .filter((t) => t.organizationId === orgId && t.status === 'posted')
      .flatMap((t) => t.entries)
      .filter((e) => e.accountHeadId === `ah_${orgId}_1002`)
      .reduce((sum, e) => sum + e.debitPaise - e.creditPaise, 0);
    const orgAccounts = bankAccounts.filter((b) => b.organizationId === orgId);
    if (orgAccounts.length > 0) {
      const otherAccountsPaise = orgAccounts.slice(1).reduce((sum, b) => sum + b.currentBalancePaise, 0);
      orgAccounts[0].currentBalancePaise = glBankPaise - otherAccountsPaise;
    }
  }

  return {
    schemaVersion: 2,
    platformSettings: {
      platformNameEn: 'Bachat Gat ERP Cloud',
      platformNameMr: 'बचत गट ईआरपी क्लाउड',
      defaultLanguage: 'en',
      supportEmail: 'support@bachatgat.demo',
      maintenanceMode: false,
      allowPublicOrgRegistration: true,
      globalModules: {
        memberPortal: true,
        publicRegistration: true,
        customFields: true,
        workflows: true,
        dividends: true,
        fixedDeposits: true,
        bazar: true,
      },
    },
    subscriptionPlans: plans,
    organizationSubscriptions: [
      { id: 'sub_1', organizationId: 'org_sahyadri', planId: 'standard', status: 'active', startedAt: '2026-04-01', renewsAt: '2027-03-31', demoMode: true },
      { id: 'sub_2', organizationId: 'org_vidarbha', planId: 'basic', status: 'active', startedAt: '2026-04-01', renewsAt: '2027-03-31', demoMode: true },
      { id: 'sub_3', organizationId: 'org_konkan', planId: 'standard', status: 'active', startedAt: '2025-01-10', renewsAt: '2027-03-31', demoMode: true },
    ],
    organizations,
    organizationApplications,
    clusters,
    shgs,
    members,
    roles: createDefaultRoles(),
    users,
    memberships,
    accountHeads: [...makeAccountHeads('org_sahyadri'), ...makeAccountHeads('org_vidarbha'), ...makeAccountHeads('org_konkan')],
    financialPeriods: [
      { id: 'fp_sah_2526', organizationId: 'org_sahyadri', code: '2025-26', nameEn: 'FY 2025-26 (Apr 2025 – Mar 2026)', nameMr: 'आर्थिक वर्ष २०२५-२६', startDate: '2025-04-01', endDate: '2026-03-31', status: 'closed', closedAt: '2026-04-05T10:00:00.000Z', closedByName: 'Anjali Deshmukh' },
      { id: 'fp_sah_2627', organizationId: 'org_sahyadri', code: '2026-27', nameEn: 'FY 2026-27 (Apr 2026 – Mar 2027)', nameMr: 'आर्थिक वर्ष २०२६-२७', startDate: '2026-04-01', endDate: '2027-03-31', status: 'open' },
      { id: 'fp_vid_2526', organizationId: 'org_vidarbha', code: '2025-26', nameEn: 'FY 2025-26 (Apr 2025 – Mar 2026)', nameMr: 'आर्थिक वर्ष २०२५-२६', startDate: '2025-04-01', endDate: '2026-03-31', status: 'closed', closedAt: '2026-04-05T10:00:00.000Z', closedByName: 'Rajeshwari Patil' },
      { id: 'fp_vid_2627', organizationId: 'org_vidarbha', code: '2026-27', nameEn: 'FY 2026-27 (Apr 2026 – Mar 2027)', nameMr: 'आर्थिक वर्ष २०२६-२७', startDate: '2026-04-01', endDate: '2027-03-31', status: 'open' },
      { id: 'fp_kon_2526', organizationId: 'org_konkan', code: '2025-26', nameEn: 'FY 2025-26 (Apr 2025 – Mar 2026)', nameMr: 'आर्थिक वर्ष २०२५-२६', startDate: '2025-04-01', endDate: '2026-03-31', status: 'closed', closedAt: '2026-04-05T10:00:00.000Z', closedByName: 'Pallavi Sawant' },
      { id: 'fp_kon_2627', organizationId: 'org_konkan', code: '2026-27', nameEn: 'FY 2026-27 (Apr 2026 – Mar 2027)', nameMr: 'आर्थिक वर्ष २०२६-२७', startDate: '2026-04-01', endDate: '2027-03-31', status: 'open' },
    ],
    transactions,
    savingsEntries,
    loans,
    loanRepayments,
    bankAccounts,
    fixedDeposits,
    expenses,
    otherReceipts,
    dividends,
    workflows,
    approvalRequests,
    customFields,
    reportTemplates: [
      {
        id: 'rt_1', organizationId: 'org_sahyadri', name: 'Active Members Directory',
        entity: 'members', columns: ['memberCode', 'fullNameEn', 'fullNameMr', 'mobile', 'roleInShg', 'status'],
        sortBy: 'memberCode', sortDir: 'asc', sharedWithinOrg: true, createdByName: 'Anjali Deshmukh', createdAt: '2026-10-01',
      },
    ],
    applications,
    auditLogs: [
      { id: 'aud_1', organizationId: null, actorUserId: 'usr_platform_admin', actorName: 'Vikramaditya Joshi', actorRole: 'platform_super_admin', action: 'ORG_ACTIVATED', resource: 'platform_orgs', entityId: 'org_sahyadri', details: 'Activated Sahyadri Mahila Bachat Mahasangh on Standard plan', severity: 'info', timestamp: '2026-04-01T09:15:00.000Z' },
      { id: 'aud_2', organizationId: 'org_sahyadri', actorUserId: 'usr_acct_a', actorName: 'Sneha Kulkarni', actorRole: 'accountant', action: 'TX_SUBMITTED', resource: 'transactions', entityId: 'tx_sah_pending_1', details: 'Created voucher VCH-2612-052 (₹6,000) awaiting checker approval', severity: 'info', timestamp: '2026-12-22T10:15:00.000Z' },
      { id: 'aud_3', organizationId: 'org_sahyadri', actorUserId: 'usr_orgadmin_a', actorName: 'Anjali Deshmukh', actorRole: 'org_admin', action: 'LOAN_APPROVED', resource: 'loans', entityId: 'ln_sah_1', details: 'Approved loan LN-2026-001 (₹40,000) for Pooja Bhosale', severity: 'info', timestamp: '2026-05-10T11:30:00.000Z' },
      { id: 'aud_4', organizationId: 'org_vidarbha', actorUserId: 'usr_orgadmin_b', actorName: 'Rajeshwari Patil', actorRole: 'org_admin', action: 'TX_POSTED', resource: 'transactions', entityId: 'tx_vid_01', details: 'Posted loan disbursement VV-2608-005 (₹20,000)', severity: 'info', timestamp: '2026-08-05T12:00:00.000Z' },
    ],
    notifications: [
      { id: 'ntf_1', organizationId: 'org_sahyadri', titleEn: '2 Pending Approvals', titleMr: '२ प्रलंबित मंजुरी', messageEn: 'Voucher VCH-2612-052 and Loan LN-2026-004 await maker-checker review.', messageMr: 'व्हाउचर VCH-2612-052 आणि कर्ज LN-2026-004 मंजुरीसाठी प्रलंबित आहेत.', read: false, createdAt: '2026-12-22T10:20:00.000Z' },
      { id: 'ntf_2', organizationId: 'org_sahyadri', targetMemberId: 'mbr_sah_1', titleEn: 'Loan EMI Reminder', titleMr: 'कर्ज हप्ता स्मरणपत्र', messageEn: 'Next EMI for LN-2026-001 is due on 10 Jan 2027.', messageMr: 'LN-2026-001 चा पुढील हप्ता १० जानेवारी २०२७ रोजी देय आहे.', read: false, createdAt: '2026-12-24T08:00:00.000Z' },
      { id: 'ntf_3', organizationId: null, titleEn: 'New Organization Application', titleMr: 'नवीन संस्था नोंदणी अर्ज', messageEn: 'Konkan Krishi Mahila Federation (ORG-APP-2026-1042) is waiting for review.', messageMr: 'कोकण कृषी महिला महासंघ (ORG-APP-2026-1042) तपासणीसाठी प्रलंबित आहे.', read: false, createdAt: '2026-12-24T09:15:00.000Z' },
    ],
    bazar,
  };
}
