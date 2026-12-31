// ============================================================
// Bachat Gat ERP v2.0 — Core Multi-Tenant Domain Types
// Every tenant-owned record carries `organizationId` (organization_id).
// All monetary values are stored in integer paise (1 INR = 100 paise)
// to eliminate floating-point arithmetic errors.
// ============================================================

import type { BazarDatabaseSlice } from './bazarTypes';

export type Language = 'en' | 'mr';

export type OrganizationStatus =
  | 'draft'
  | 'submitted'
  | 'under_review'
  | 'approved'
  | 'active'
  | 'suspended'
  | 'rejected';

export type SubscriptionPlanId = 'trial' | 'basic' | 'standard' | 'enterprise';

export interface SubscriptionPlan {
  id: SubscriptionPlanId;
  code: string;
  nameEn: string;
  nameMr: string;
  monthlyPricePaise: number;
  limits: {
    maxClusters: number;
    maxShgs: number;
    maxMembers: number;
    maxUsers: number;
    maxStorageMb: number;
    maxCustomFields: number;
  };
  features: {
    memberPortal: boolean;
    publicRegistration: boolean;
    customFields: boolean;
    customWorkflows: boolean;
    customReports: boolean;
    makerChecker: boolean;
    consolidatedReports: boolean;
    bilingualPrint: boolean;
    exportExcelPdf: boolean;
  };
}

export interface OrganizationSubscription {
  id: string;
  organizationId: string;
  planId: SubscriptionPlanId;
  status: 'trial' | 'active' | 'past_due' | 'cancelled';
  startedAt: string;
  renewsAt: string;
  demoMode: boolean;
}

export interface PlatformSettings {
  platformNameEn: string;
  platformNameMr: string;
  defaultLanguage: Language;
  supportEmail: string;
  maintenanceMode: boolean;
  allowPublicOrgRegistration: boolean;
  globalModules: {
    memberPortal: boolean;
    publicRegistration: boolean;
    customFields: boolean;
    workflows: boolean;
    dividends: boolean;
    fixedDeposits: boolean;
    bazar?: boolean;
  };
}

export interface IdGenerationConfig {
  clusterPrefix: string;
  clusterStartSeq: number;
  shgFormat: 'CLUSTER_ALPHA' | 'PREFIX_SEQ';
  shgAlphaLength: number;
  memberPrefix: string;
  memberPadding: number;
  separator: string;
  allowManualOverrideRoles: string[];
}

export interface Organization {
  id: string;
  code: string;
  nameEn: string;
  nameMr: string;
  type: 'federation' | 'ngo' | 'trust' | 'cooperative' | 'government_project';
  registrationNumber?: string;
  address: string;
  district: string;
  state: string;
  pinCode: string;
  contactPerson: string;
  mobile: string;
  email: string;
  logoText: string;
  logoColor: string;
  defaultLanguage: Language;
  status: OrganizationStatus;
  subscriptionPlanId: SubscriptionPlanId;
  expectedClusters: number;
  expectedShgs: number;
  financialYearStartMonth: number; // 4 = April
  memberPortalEnabled: boolean;
  makerCheckerEnabled: boolean;
  bazarEnabled?: boolean;
  allowNegativeSavings?: boolean;
  defaultInterestRateAnnual: number; // e.g., 12 for 12%
  interestCalculationMethod: 'reducing_balance' | 'flat_rate';
  monthlySavingsTargetPaise: number;
  idConfig?: IdGenerationConfig;
  createdAt: string;
  updatedAt: string;
  customValues?: Record<string, string | number | boolean | string[]>;
}

export interface OrganizationApplication {
  id: string;
  referenceNumber: string;
  organizationName: string;
  organizationNameMr?: string;
  organizationType: Organization['type'];
  registrationNumber?: string;
  address: string;
  district: string;
  state: string;
  pinCode: string;
  contactPerson: string;
  mobile: string;
  email: string;
  preferredLanguage: Language;
  expectedClusters: number;
  expectedShgs: number;
  documents: DocumentMetadata[];
  status: OrganizationStatus;
  reviewNotes?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  createdOrganizationId?: string;
  submittedAt: string;
}

export interface Cluster {
  id: string;
  organizationId: string;
  code: string;
  nameEn: string;
  nameMr: string;
  block: string;
  district: string;
  coordinatorName: string;
  coordinatorMobile: string;
  status: 'active' | 'inactive';
  createdAt: string;
  updatedAt: string;
  customValues?: Record<string, string | number | boolean | string[]>;
}

export interface Shg {
  id: string;
  organizationId: string;
  clusterId: string;
  code: string; // Org-scoped unique SHG ID
  nameEn: string;
  nameMr: string;
  address?: string;
  village: string;
  formationDate: string;
  meetingDay: string; // e.g., '5th of every month'
  monthlySavingsAmountPaise: number;
  defaultLoanInterestRate: number;
  bankAccountNumber?: string;
  bankName?: string;
  bankBranch?: string;
  ifscCode?: string;
  presidentMemberId?: string;
  secretaryMemberId?: string;
  treasurerMemberId?: string;
  status: 'active' | 'inactive' | 'dormant';
  createdAt: string;
  updatedAt: string;
  customValues?: Record<string, string | number | boolean | string[]>;
}

export interface Member {
  id: string;
  organizationId: string;
  clusterId: string;
  shgId: string;
  memberCode: string; // Org-scoped unique member ID
  fullNameEn: string;
  fullNameMr: string;
  guardianName: string;
  gender: 'female' | 'male' | 'other';
  dateOfBirth: string;
  mobile: string;
  email?: string;
  address: string;
  aadhaarMasked: string; // Sensitive field, masked unless permitted
  bankAccountMasked?: string;
  roleInShg: 'member' | 'president' | 'secretary' | 'treasurer';
  joinDate: string;
  portalAccessEnabled: boolean;
  openingSavingsPaise: number;
  validated?: boolean;
  validatedAt?: string;
  validatedByName?: string;
  status: 'active' | 'inactive' | 'exited';
  createdAt: string;
  updatedAt: string;
  customValues?: Record<string, string | number | boolean | string[]>;
}

// ============================================================
// RBAC & Users
// ============================================================

export type PermissionAction =
  | 'view'
  | 'create'
  | 'edit'
  | 'approve'
  | 'reject'
  | 'delete'
  | 'export'
  | 'print'
  | 'configure'
  | 'reverse_transaction';

export type PermissionResource =
  | 'platform_orgs'
  | 'platform_plans'
  | 'platform_settings'
  | 'organization'
  | 'clusters'
  | 'shgs'
  | 'members'
  | 'savings'
  | 'loans'
  | 'transactions'
  | 'banking'
  | 'fixed_deposits'
  | 'expenses'
  | 'dividends'
  | 'reports'
  | 'approvals'
  | 'users_roles'
  | 'customization'
  | 'audit_logs'
  | 'settings'
  | 'member_portal'
  | 'bazar_admin'
  | 'bazar_storefront'
  | 'bazar_seller'
  | 'bazar_purchase'
  | 'bazar_inventory'
  | 'bazar_sales'
  | 'bazar_demands'
  | 'bazar_reports';

export type DataScope =
  | 'platform'
  | 'organization'
  | 'cluster'
  | 'shg'
  | 'self';

export interface PermissionRule {
  resource: PermissionResource;
  actions: PermissionAction[];
  scope: DataScope;
  maxApprovalAmountPaise?: number;
  maxTransactionAmountPaise?: number;
  canViewSensitiveFields?: boolean;
  canExport?: boolean;
}

export interface RoleDefinition {
  id: string;
  organizationId: string | null; // null = platform/system template role
  code: string;
  nameEn: string;
  nameMr: string;
  description: string;
  level: 'platform' | 'organization';
  isSystem: boolean;
  permissions: PermissionRule[];
}

export interface AppUser {
  id: string;
  email: string;
  name: string;
  nameMr?: string;
  mobile: string;
  passwordDemo: string; // Clearly labeled demo-only credential
  isPlatformUser: boolean;
  platformRoleCode?: string; // platform_super_admin | platform_admin | platform_support | subscription_manager
  preferredLanguage: Language;
  active: boolean;
}

export interface OrganizationMembership {
  id: string;
  userId: string;
  organizationId: string;
  roleCodes: string[];
  assignedClusterIds: string[];
  assignedShgIds: string[];
  linkedMemberId?: string;
  active: boolean;
  createdAt: string;
}

// ============================================================
// Double-Entry Accounting & Financials
// ============================================================

export type AccountCategory = 'asset' | 'liability' | 'equity' | 'income' | 'expense';
export type NormalBalance = 'debit' | 'credit';

export type StatementMapping =
  | 'balance_sheet'
  | 'income_expenditure'
  | 'receipts_payments';

export type MicroBankCategory =
  | 'member_saving'
  | 'member_loan'
  | 'bank_saving'
  | 'bank_loan'
  | 'member_loan_interest'
  | 'bank_loan_interest'
  | 'member_fd'
  | 'other_receipts'
  | 'expenses'
  | 'members_dividend'
  | 'cash_in_hand'
  | 'bank_interest_income'
  | 'reserve_surplus';

export interface AccountHead {
  id: string;
  organizationId: string;
  code: string;
  nameEn: string;
  nameMr: string;
  category: AccountCategory;
  normalBalance: NormalBalance;
  statementMappings: StatementMapping[];
  microBankCategory?: MicroBankCategory;
  parentAccountId?: string;
  isSubAccount?: boolean;
  isStandardTen: boolean;
  isSystemProtected: boolean;
  active: boolean;
  description?: string;
}

export type TransactionType =
  | 'savings_deposit'
  | 'savings_withdrawal'
  | 'loan_disbursement'
  | 'loan_repayment'
  | 'interest_income'
  | 'other_receipt'
  | 'expense'
  | 'bank_deposit'
  | 'bank_withdrawal'
  | 'fd_open'
  | 'fd_mature'
  | 'dividend_payout'
  | 'external_loan_receipt'
  | 'external_loan_repayment'
  | 'opening_balance'
  | 'journal_adjustment'
  | 'reversal';

export type ApprovalStatus =
  | 'draft'
  | 'pending_review'
  | 'pending_approval'
  | 'approved'
  | 'posted'
  | 'rejected'
  | 'reversed';

export interface LedgerEntry {
  id: string;
  transactionId: string;
  organizationId: string;
  clusterId?: string;
  shgId?: string;
  memberId?: string;
  accountHeadId: string;
  debitPaise: number;
  creditPaise: number;
  description: string;
  postingDate: string;
}

export interface FinancialTransaction {
  id: string;
  organizationId: string;
  clusterId?: string;
  shgId?: string;
  memberId?: string;
  voucherNumber: string;
  voucherCategory?: 'receipt' | 'payment' | 'transfer' | 'adjustment';
  referenceNumber?: string;
  transactionDate: string;
  financialYear: string; // e.g., '2026-27'
  type: TransactionType;
  paymentMode: 'cash' | 'bank' | 'upi' | 'cheque' | 'journal';
  amountPaise: number;
  narration: string;
  status: ApprovalStatus;
  referenceEntityType?: string;
  referenceEntityId?: string;
  reversesTransactionId?: string;
  reversedByTransactionId?: string;
  reconciled?: boolean;
  reconciledAt?: string;
  reconciledRef?: string;
  attachments?: DocumentMetadata[];
  entries: LedgerEntry[];
  createdByUserId: string;
  createdByName: string;
  reviewedByUserId?: string;
  reviewedByName?: string;
  approvedByUserId?: string;
  approvedByName?: string;
  rejectionReason?: string;
  createdAt: string;
  postedAt?: string;
  customValues?: Record<string, string | number | boolean | string[]>;
}

export interface SavingsEntry {
  id: string;
  organizationId: string;
  clusterId: string;
  shgId: string;
  memberId: string;
  financialYear: string; // '2026-27'
  month: number; // 1-12 (Apr=4..Mar=3)
  entryType: 'monthly_deposit' | 'voluntary_deposit' | 'withdrawal';
  amountPaise: number;
  paymentMode: 'cash' | 'bank' | 'upi';
  entryDate: string;
  transactionId?: string;
  status: ApprovalStatus;
  notes?: string;
}

export interface LoanRecord {
  id: string;
  organizationId: string;
  clusterId: string;
  shgId: string;
  memberId: string;
  loanNumber: string;
  purpose: string;
  principalPaise: number;
  interestRateAnnual: number;
  interestRatePeriod?: 'annual' | 'monthly';
  interestMethod: 'reducing_balance' | 'flat_rate';
  tenureMonths: number;
  repaymentFrequency?: 'monthly' | 'weekly' | 'fortnightly' | 'quarterly';
  emiPaise: number;
  disbursementDate: string;
  interestStartDate?: string;
  dueDate: string;
  gracePeriodDays?: number;
  penaltyRatePercent?: number;
  penaltyFlatPaise?: number;
  sanctionedDate?: string;
  closedDate?: string;
  outstandingPrincipalPaise: number;
  totalInterestAccruedPaise: number;
  totalInterestPaidPaise: number;
  status: 'pending_approval' | 'active' | 'closed' | 'overdue' | 'rejected';
  approvedByName?: string;
  transactionId?: string;
  customValues?: Record<string, string | number | boolean | string[]>;
}

export interface LoanRepayment {
  id: string;
  organizationId: string;
  loanId: string;
  memberId: string;
  shgId: string;
  clusterId: string;
  repaymentDate: string;
  principalPaise: number;
  interestPaise: number;
  penaltyPaise: number;
  totalPaise: number;
  paymentMode: 'cash' | 'bank' | 'upi';
  transactionId?: string;
  notes?: string;
}

export interface BankAccount {
  id: string;
  organizationId: string;
  clusterId?: string;
  shgId?: string;
  accountName: string;
  bankName: string;
  branch: string;
  accountNumber: string;
  ifscCode: string;
  accountType: 'savings' | 'current';
  openingBalancePaise: number;
  currentBalancePaise: number;
  status: 'active' | 'closed';
}

export interface FixedDeposit {
  id: string;
  organizationId: string;
  clusterId?: string;
  shgId?: string;
  bankName: string;
  fdNumber: string;
  principalPaise: number;
  interestRateAnnual: number;
  startDate: string;
  maturityDate: string;
  maturityAmountPaise: number;
  status: 'active' | 'matured' | 'premature_closed';
  customValues?: Record<string, string | number | boolean | string[]>;
}

export interface ExpenseRecord {
  id: string;
  organizationId: string;
  clusterId?: string;
  shgId?: string;
  category: string;
  vendorName: string;
  amountPaise: number;
  expenseDate: string;
  paymentMode: 'cash' | 'bank' | 'upi';
  description: string;
  status: ApprovalStatus;
  transactionId?: string;
  createdByUserId: string;
  createdByName: string;
  customValues?: Record<string, string | number | boolean | string[]>;
}

export interface OtherReceipt {
  id: string;
  organizationId: string;
  clusterId?: string;
  shgId?: string;
  category: 'admission_fee' | 'late_fine' | 'grant' | 'donation' | 'misc';
  receivedFrom: string;
  amountPaise: number;
  receiptDate: string;
  paymentMode: 'cash' | 'bank' | 'upi';
  description: string;
  status: ApprovalStatus;
  transactionId?: string;
}

export interface DividendDistribution {
  id: string;
  organizationId: string;
  clusterId?: string;
  shgId: string;
  financialYear: string;
  distributionDate: string;
  totalSurplusPaise: number;
  distributionPercent: number;
  totalDistributedPaise: number;
  memberCount: number;
  status: 'draft' | 'approved' | 'distributed';
  notes?: string;
  payouts: {
    memberId: string;
    memberName: string;
    savingsPaise: number;
    dividendPaise: number;
  }[];
}

// ============================================================
// Workflows, Customization, Applications, Audit
// ============================================================

export type WorkflowEntityType =
  | 'transaction'
  | 'loan'
  | 'expense'
  | 'member_registration'
  | 'shg_registration'
  | 'profile_update';

export interface WorkflowStep {
  order: number;
  nameEn: string;
  nameMr: string;
  approverRoleCode: string;
  minAmountPaise?: number;
  maxAmountPaise?: number;
}

export interface WorkflowDefinition {
  id: string;
  organizationId: string;
  entityType: WorkflowEntityType;
  nameEn: string;
  nameMr: string;
  requireSequential: boolean;
  preventSelfApproval: boolean;
  active: boolean;
  steps: WorkflowStep[];
}

export interface ApprovalRequest {
  id: string;
  organizationId: string;
  clusterId?: string;
  shgId?: string;
  entityType: WorkflowEntityType;
  entityId: string;
  title: string;
  summary: string;
  amountPaise?: number;
  requestedByUserId: string;
  requestedByName: string;
  currentStepOrder: number;
  totalSteps: number;
  requiredRoleCode: string;
  status: 'pending' | 'approved' | 'rejected';
  history: {
    stepOrder: number;
    action: 'submitted' | 'reviewed' | 'approved' | 'rejected';
    actorUserId: string;
    actorName: string;
    roleCode: string;
    comment?: string;
    timestamp: string;
  }[];
  createdAt: string;
  updatedAt: string;
}

export type CustomFieldEntity =
  | 'organization'
  | 'cluster'
  | 'shg'
  | 'member'
  | 'loan'
  | 'transaction'
  | 'expense'
  | 'fixed_deposit';

export type CustomFieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'decimal'
  | 'date'
  | 'dropdown'
  | 'multiselect'
  | 'checkbox'
  | 'radio'
  | 'email'
  | 'mobile'
  | 'file';

export interface CustomFieldDefinition {
  id: string;
  organizationId: string;
  entityType: CustomFieldEntity;
  section: string;
  key: string;
  labelEn: string;
  labelMr: string;
  fieldType: CustomFieldType;
  required: boolean;
  defaultValue?: string;
  options?: { value: string; labelEn: string; labelMr: string }[];
  validationPattern?: string;
  visibleToRoles: string[]; // empty = all roles
  editableByRoles: string[]; // empty = all roles with edit perm
  sortOrder: number;
  hasReferencedRecords?: boolean;
  active: boolean;
}

export interface CustomReportTemplate {
  id: string;
  organizationId: string;
  name: string;
  entity: 'members' | 'shgs' | 'savings' | 'loans' | 'transactions' | 'expenses';
  columns: string[];
  groupBy?: string;
  sortBy?: string;
  sortDir: 'asc' | 'desc';
  sharedWithinOrg: boolean;
  createdByName: string;
  createdAt: string;
}

export interface DocumentMetadata {
  id: string;
  name: string;
  type: string;
  sizeBytes: number;
  category: string;
  uploadedAt: string;
  simulatedUrl: string;
}

export interface ShgMemberApplication {
  id: string;
  referenceNumber: string;
  applicationType: 'shg_registration' | 'member_registration' | 'profile_update' | 'loan_request';
  organizationId: string;
  clusterId?: string;
  shgId?: string;
  memberId?: string;
  applicantName: string;
  mobile: string;
  email?: string;
  payload: Record<string, string | number | boolean>;
  documents: DocumentMetadata[];
  status: 'submitted' | 'under_review' | 'approved' | 'rejected';
  reviewNotes?: string;
  reviewedByName?: string;
  submittedAt: string;
  reviewedAt?: string;
}

export interface AuditLog {
  id: string;
  organizationId: string | null; // null = platform-level
  actorUserId: string;
  actorName: string;
  actorRole: string;
  action: string;
  resource: string;
  entityId?: string;
  details: string;
  severity: 'info' | 'warning' | 'security';
  timestamp: string;
}

export interface AppNotification {
  id: string;
  organizationId: string | null;
  targetUserId?: string;
  targetMemberId?: string;
  titleEn: string;
  titleMr: string;
  messageEn: string;
  messageMr: string;
  read: boolean;
  createdAt: string;
}

// ============================================================
// Root Mock Database State
// ============================================================
export interface FinancialPeriod {
  id: string;
  organizationId: string;
  code: string; // e.g. '2026-27'
  nameEn: string;
  nameMr: string;
  startDate: string;
  endDate: string;
  status: 'open' | 'closed';
  closedAt?: string;
  closedByName?: string;
}

export interface DatabaseState {
  schemaVersion: number;
  platformSettings: PlatformSettings;
  subscriptionPlans: SubscriptionPlan[];
  organizationSubscriptions: OrganizationSubscription[];
  organizations: Organization[];
  organizationApplications: OrganizationApplication[];
  clusters: Cluster[];
  shgs: Shg[];
  members: Member[];
  roles: RoleDefinition[];
  users: AppUser[];
  memberships: OrganizationMembership[];
  accountHeads: AccountHead[];
  financialPeriods: FinancialPeriod[];
  transactions: FinancialTransaction[];
  savingsEntries: SavingsEntry[];
  loans: LoanRecord[];
  loanRepayments: LoanRepayment[];
  bankAccounts: BankAccount[];
  fixedDeposits: FixedDeposit[];
  expenses: ExpenseRecord[];
  otherReceipts: OtherReceipt[];
  dividends: DividendDistribution[];
  workflows: WorkflowDefinition[];
  approvalRequests: ApprovalRequest[];
  customFields: CustomFieldDefinition[];
  reportTemplates: CustomReportTemplate[];
  applications: ShgMemberApplication[];
  auditLogs: AuditLog[];
  notifications: AppNotification[];
  bazar?: BazarDatabaseSlice;
}
