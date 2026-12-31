// ============================================================
// Repository Abstraction Interface
// All application features communicate through this interface.
// Swap MockRepository <-> SupabaseRepository without rewriting UI or business logic.
// ============================================================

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

export interface IDataRepository {
  // Lifecycle
  loadState(): DatabaseState;
  saveState(state: DatabaseState): void;
  resetDemo(): DatabaseState;

  // Platform queries
  getOrganizations(): Organization[];
  getOrganizationById(id: string): Organization | undefined;
  getOrganizationApplications(): OrganizationApplication[];
  getSubscriptionPlans(): SubscriptionPlan[];
  getSubscriptions(): OrganizationSubscription[];
  getPlatformSettings(): PlatformSettings;

  // Tenant-scoped queries (always require organizationId)
  getClusters(organizationId: string): Cluster[];
  getShgs(organizationId: string): Shg[];
  getMembers(organizationId: string): Member[];
  getAccountHeads(organizationId: string): AccountHead[];
  getFinancialPeriods(organizationId: string): FinancialPeriod[];
  getTransactions(organizationId: string): FinancialTransaction[];
  getSavingsEntries(organizationId: string): SavingsEntry[];
  getLoans(organizationId: string): LoanRecord[];
  getLoanRepayments(organizationId: string): LoanRepayment[];
  getBankAccounts(organizationId: string): BankAccount[];
  getFixedDeposits(organizationId: string): FixedDeposit[];
  getExpenses(organizationId: string): ExpenseRecord[];
  getOtherReceipts(organizationId: string): OtherReceipt[];
  getDividends(organizationId: string): DividendDistribution[];
  getWorkflows(organizationId: string): WorkflowDefinition[];
  getApprovalRequests(organizationId: string): ApprovalRequest[];
  getCustomFields(organizationId: string): CustomFieldDefinition[];
  getReportTemplates(organizationId: string): CustomReportTemplate[];
  getApplications(organizationId: string): ShgMemberApplication[];
  getAuditLogs(organizationId: string | null): AuditLog[];
  getNotifications(organizationId: string | null): AppNotification[];
  getRoles(organizationId: string | null): RoleDefinition[];
  getUsers(): AppUser[];
  getMemberships(organizationId?: string): OrganizationMembership[];
}
