// ============================================================
// Future Supabase Repository Adapter (Typed Scaffold)
// Replace MockRepository with this implementation once Supabase
// PostgreSQL, Auth, RLS policies, and Edge Functions are provisioned.
//
// Required PostgreSQL RLS policy pattern on EVERY tenant table:
//   USING (
//     organization_id IN (
//       SELECT organization_id FROM organization_memberships
//       WHERE user_id = auth.uid() AND active = true
//     )
//   )
// ============================================================

import type { DatabaseState } from '../domain/types';
import type { IDataRepository } from './interfaces';

export const SUPABASE_TABLE_MAPPING = {
  platformSettings: 'platform_settings',
  subscriptionPlans: 'subscription_plans',
  organizationSubscriptions: 'organization_subscriptions',
  organizations: 'organizations',
  organizationApplications: 'organization_applications',
  clusters: 'clusters',
  shgs: 'shgs',
  members: 'members',
  roles: 'roles',
  users: 'auth.users + profiles',
  memberships: 'organization_memberships',
  accountHeads: 'account_heads',
  transactions: 'financial_transactions',
  ledgerEntries: 'ledger_entries',
  savingsEntries: 'savings_entries',
  loans: 'loans',
  loanRepayments: 'loan_repayments',
  bankAccounts: 'bank_accounts',
  fixedDeposits: 'fixed_deposits',
  expenses: 'expenses',
  otherReceipts: 'other_receipts',
  dividends: 'dividends',
  workflows: 'workflow_definitions',
  approvalRequests: 'approval_requests',
  customFields: 'custom_field_definitions',
  reportTemplates: 'custom_report_templates',
  applications: 'member_applications / shg_applications',
  auditLogs: 'audit_logs',
  notifications: 'notifications',
} as const;

export function createSupabaseRepositoryNotConfiguredError(): Error {
  return new Error(
    'SupabaseRepository is a future backend adapter. Set VITE_DATA_PROVIDER=mock (default) or configure Supabase credentials and RLS migrations.'
  );
}

// Placeholder implementing the contract cleanly for future drop-in replacement
export class SupabaseRepository implements Partial<IDataRepository> {
  loadState(): DatabaseState {
    throw createSupabaseRepositoryNotConfiguredError();
  }
}
