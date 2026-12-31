import type {
  AccountHead,
  AppNotification,
  ApprovalRequest,
  AppUser,
  AuditLog,
  BankAccount,
  Cluster,
  CustomFieldDefinition,
  CustomReportTemplate,
  DatabaseState,
  DividendDistribution,
  ExpenseRecord,
  FinancialPeriod,
  FinancialTransaction,
  FixedDeposit,
  LoanRecord,
  LoanRepayment,
  Member,
  Organization,
  OrganizationApplication,
  OrganizationMembership,
  OrganizationSubscription,
  OtherReceipt,
  PlatformSettings,
  RoleDefinition,
  SavingsEntry,
  Shg,
  ShgMemberApplication,
  SubscriptionPlan,
  WorkflowDefinition,
} from '../domain/types';
import type { IDataRepository } from './interfaces';
import { readMockDatabase, resetMockDatabase, writeMockDatabase } from './mockStorage';

export class MockRepository implements IDataRepository {
  loadState(): DatabaseState {
    return readMockDatabase();
  }

  saveState(state: DatabaseState): void {
    writeMockDatabase(state);
  }

  resetDemo(): DatabaseState {
    return resetMockDatabase();
  }

  getOrganizations(): Organization[] {
    return readMockDatabase().organizations;
  }

  getOrganizationById(id: string): Organization | undefined {
    return readMockDatabase().organizations.find((o) => o.id === id);
  }

  getOrganizationApplications(): OrganizationApplication[] {
    return readMockDatabase().organizationApplications;
  }

  getSubscriptionPlans(): SubscriptionPlan[] {
    return readMockDatabase().subscriptionPlans;
  }

  getSubscriptions(): OrganizationSubscription[] {
    return readMockDatabase().organizationSubscriptions;
  }

  getPlatformSettings(): PlatformSettings {
    return readMockDatabase().platformSettings;
  }

  getClusters(organizationId: string): Cluster[] {
    return readMockDatabase().clusters.filter((c) => c.organizationId === organizationId);
  }

  getShgs(organizationId: string): Shg[] {
    return readMockDatabase().shgs.filter((s) => s.organizationId === organizationId);
  }

  getMembers(organizationId: string): Member[] {
    return readMockDatabase().members.filter((m) => m.organizationId === organizationId);
  }

  getAccountHeads(organizationId: string): AccountHead[] {
    return readMockDatabase().accountHeads.filter((a) => a.organizationId === organizationId);
  }

  getFinancialPeriods(organizationId: string): FinancialPeriod[] {
    return (readMockDatabase().financialPeriods || []).filter((p) => p.organizationId === organizationId);
  }

  getTransactions(organizationId: string): FinancialTransaction[] {
    return readMockDatabase().transactions.filter((t) => t.organizationId === organizationId);
  }

  getSavingsEntries(organizationId: string): SavingsEntry[] {
    return readMockDatabase().savingsEntries.filter((s) => s.organizationId === organizationId);
  }

  getLoans(organizationId: string): LoanRecord[] {
    return readMockDatabase().loans.filter((l) => l.organizationId === organizationId);
  }

  getLoanRepayments(organizationId: string): LoanRepayment[] {
    return readMockDatabase().loanRepayments.filter((r) => r.organizationId === organizationId);
  }

  getBankAccounts(organizationId: string): BankAccount[] {
    return readMockDatabase().bankAccounts.filter((b) => b.organizationId === organizationId);
  }

  getFixedDeposits(organizationId: string): FixedDeposit[] {
    return readMockDatabase().fixedDeposits.filter((f) => f.organizationId === organizationId);
  }

  getExpenses(organizationId: string): ExpenseRecord[] {
    return readMockDatabase().expenses.filter((e) => e.organizationId === organizationId);
  }

  getOtherReceipts(organizationId: string): OtherReceipt[] {
    return readMockDatabase().otherReceipts.filter((r) => r.organizationId === organizationId);
  }

  getDividends(organizationId: string): DividendDistribution[] {
    return readMockDatabase().dividends.filter((d) => d.organizationId === organizationId);
  }

  getWorkflows(organizationId: string): WorkflowDefinition[] {
    return readMockDatabase().workflows.filter((w) => w.organizationId === organizationId);
  }

  getApprovalRequests(organizationId: string): ApprovalRequest[] {
    return readMockDatabase().approvalRequests.filter((a) => a.organizationId === organizationId);
  }

  getCustomFields(organizationId: string): CustomFieldDefinition[] {
    return readMockDatabase().customFields.filter((f) => f.organizationId === organizationId);
  }

  getReportTemplates(organizationId: string): CustomReportTemplate[] {
    return readMockDatabase().reportTemplates.filter((r) => r.organizationId === organizationId);
  }

  getApplications(organizationId: string): ShgMemberApplication[] {
    return readMockDatabase().applications.filter((a) => a.organizationId === organizationId);
  }

  getAuditLogs(organizationId: string | null): AuditLog[] {
    const all = readMockDatabase().auditLogs;
    if (organizationId === null) return all;
    return all.filter((l) => l.organizationId === organizationId);
  }

  getNotifications(organizationId: string | null): AppNotification[] {
    const all = readMockDatabase().notifications;
    if (organizationId === null) return all;
    return all.filter((n) => n.organizationId === null || n.organizationId === organizationId);
  }

  getRoles(organizationId: string | null): RoleDefinition[] {
    return readMockDatabase().roles.filter(
      (r) => r.organizationId === null || r.organizationId === organizationId
    );
  }

  getUsers(): AppUser[] {
    return readMockDatabase().users;
  }

  getMemberships(organizationId?: string): OrganizationMembership[] {
    const all = readMockDatabase().memberships;
    if (!organizationId) return all;
    return all.filter((m) => m.organizationId === organizationId);
  }
}

export const mockRepository = new MockRepository();
