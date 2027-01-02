// ============================================================
// Double-Entry Accounting Engine & Statement Derivation
// Enforces debit == credit invariant in integer paise.
// Derives the 3 Primary Financial Statements strictly from posted ledger entries:
//   1. Receipts & Payments Account
//   2. Profit & Loss (Income & Expenditure) Statement
//   3. Balance Sheet
// Also provides Micro-Bank Account categories, ledger history,
// financial period guards, duplicate detection, and loan calculator.
// ============================================================

import type {
  AccountHead,
  BankAccount,
  FinancialPeriod,
  FinancialTransaction,
  LedgerEntry,
  MicroBankCategory,
  Shg,
} from './types';
import { addPaise, mulPercentPaise } from './money';
import { ensureBazarAccountHeads } from './bazarEngine';

export interface MicroBankCategoryMeta {
  key: MicroBankCategory;
  defaultCode: string;
  nameEn: string;
  nameMr: string;
  accountCategory: AccountHead['category'];
  normalBalance: AccountHead['normalBalance'];
}

export const TEN_MICRO_BANK_CATEGORIES: MicroBankCategoryMeta[] = [
  {
    key: 'member_saving',
    defaultCode: '2001',
    nameEn: "Member's Saving Account",
    nameMr: 'सदस्य बचत खाते',
    accountCategory: 'liability',
    normalBalance: 'credit',
  },
  {
    key: 'member_loan',
    defaultCode: '1004',
    nameEn: "Member's Individual Loan Account",
    nameMr: 'सदस्य वैयक्तिक कर्ज खाते',
    accountCategory: 'asset',
    normalBalance: 'debit',
  },
  {
    key: 'bank_saving',
    defaultCode: '1002',
    nameEn: 'Bank Saving Account',
    nameMr: 'बँक बचत खाते',
    accountCategory: 'asset',
    normalBalance: 'debit',
  },
  {
    key: 'bank_loan',
    defaultCode: '2002',
    nameEn: 'Bank Loan Account',
    nameMr: 'बँक कर्ज खाते',
    accountCategory: 'liability',
    normalBalance: 'credit',
  },
  {
    key: 'member_loan_interest',
    defaultCode: '4001',
    nameEn: 'SHG Member Interest Account (Individual Loans)',
    nameMr: 'सदस्य कर्ज व्याज उत्पन्न खाते',
    accountCategory: 'income',
    normalBalance: 'credit',
  },
  {
    key: 'bank_loan_interest',
    defaultCode: '5002',
    nameEn: 'Bank Loan Interest Account',
    nameMr: 'बँक कर्ज व्याज खर्च खाते',
    accountCategory: 'expense',
    normalBalance: 'debit',
  },
  {
    key: 'member_fd',
    defaultCode: '1003',
    nameEn: "Member's / SHG Fixed Deposit Account",
    nameMr: 'मुदत ठेव खाते',
    accountCategory: 'asset',
    normalBalance: 'debit',
  },
  {
    key: 'other_receipts',
    defaultCode: '4002',
    nameEn: 'Other Receipts Account',
    nameMr: 'इतर जमा खाते',
    accountCategory: 'income',
    normalBalance: 'credit',
  },
  {
    key: 'expenses',
    defaultCode: '5001',
    nameEn: 'Expenses Account',
    nameMr: 'खर्च खाते',
    accountCategory: 'expense',
    normalBalance: 'debit',
  },
  {
    key: 'members_dividend',
    defaultCode: '2004',
    nameEn: 'Members Dividend Account',
    nameMr: 'सदस्य लाभांश खाते',
    accountCategory: 'liability',
    normalBalance: 'credit',
  },
];

export const STANDARD_TEN_ACCOUNT_HEADS: Omit<AccountHead, 'id' | 'organizationId'>[] = [
  {
    code: '1001',
    nameEn: 'Cash in Hand',
    nameMr: 'रोख शिल्लक',
    category: 'asset',
    normalBalance: 'debit',
    statementMappings: ['balance_sheet', 'receipts_payments'],
    microBankCategory: 'cash_in_hand',
    isStandardTen: true,
    isSystemProtected: true,
    active: true,
    description: 'Physical cash held by SHG/cluster treasurer.',
  },
  {
    code: '1002',
    nameEn: 'Bank Saving Account',
    nameMr: 'बँक बचत खाते',
    category: 'asset',
    normalBalance: 'debit',
    statementMappings: ['balance_sheet', 'receipts_payments'],
    microBankCategory: 'bank_saving',
    isStandardTen: true,
    isSystemProtected: true,
    active: true,
    description: 'Balances held in SHG/federation bank savings or current accounts.',
  },
  {
    code: '1003',
    nameEn: "Member's / SHG Fixed Deposit Account",
    nameMr: 'मुदत ठेव खाते',
    category: 'asset',
    normalBalance: 'debit',
    statementMappings: ['balance_sheet'],
    microBankCategory: 'member_fd',
    isStandardTen: true,
    isSystemProtected: true,
    active: true,
    description: 'Term deposits parked with banks or member FD instruments.',
  },
  {
    code: '1004',
    nameEn: "Member's Individual Loan Account",
    nameMr: 'सदस्य वैयक्तिक कर्ज खाते',
    category: 'asset',
    normalBalance: 'debit',
    statementMappings: ['balance_sheet'],
    microBankCategory: 'member_loan',
    isStandardTen: true,
    isSystemProtected: true,
    active: true,
    description: 'Outstanding principal disbursed to SHG members.',
  },
  {
    code: '2001',
    nameEn: "Member's Saving Account",
    nameMr: 'सदस्य बचत ठेव खाते',
    category: 'liability',
    normalBalance: 'credit',
    statementMappings: ['balance_sheet'],
    microBankCategory: 'member_saving',
    isStandardTen: true,
    isSystemProtected: true,
    active: true,
    description: 'Accumulated monthly and voluntary savings belonging to members.',
  },
  {
    code: '2002',
    nameEn: 'Bank Loan Account (Payable)',
    nameMr: 'बँक कर्ज देणे खाते',
    category: 'liability',
    normalBalance: 'credit',
    statementMappings: ['balance_sheet'],
    microBankCategory: 'bank_loan',
    isStandardTen: true,
    isSystemProtected: true,
    active: true,
    description: 'Bank linkage or federation loans payable.',
  },
  {
    code: '2004',
    nameEn: 'Members Dividend Account',
    nameMr: 'सदस्य लाभांश खाते',
    category: 'liability',
    normalBalance: 'credit',
    statementMappings: ['balance_sheet'],
    microBankCategory: 'members_dividend',
    isStandardTen: false,
    isSystemProtected: true,
    active: true,
    description: 'Declared member dividends payable / distributed.',
  },
  {
    code: '3001',
    nameEn: 'Reserve Fund / Surplus',
    nameMr: 'राखीव निधी / अतिरिक्त',
    category: 'equity',
    normalBalance: 'credit',
    statementMappings: ['balance_sheet'],
    microBankCategory: 'reserve_surplus',
    isStandardTen: true,
    isSystemProtected: true,
    active: true,
    description: 'Retained earnings, statutory reserves, and undistributed surplus.',
  },
  {
    code: '4001',
    nameEn: 'SHG Member Interest Account (Loans)',
    nameMr: 'सदस्य कर्ज व्याज उत्पन्न',
    category: 'income',
    normalBalance: 'credit',
    statementMappings: ['income_expenditure', 'receipts_payments'],
    microBankCategory: 'member_loan_interest',
    isStandardTen: true,
    isSystemProtected: true,
    active: true,
    description: 'Interest earned on internal member individual loans.',
  },
  {
    code: '4002',
    nameEn: 'Other Receipts Account',
    nameMr: 'इतर जमा / शुल्क / दंड',
    category: 'income',
    normalBalance: 'credit',
    statementMappings: ['income_expenditure', 'receipts_payments'],
    microBankCategory: 'other_receipts',
    isStandardTen: true,
    isSystemProtected: true,
    active: true,
    description: 'Admission fees, late payment fines, grants, and miscellaneous receipts.',
  },
  {
    code: '4003',
    nameEn: 'Bank Savings Interest Received',
    nameMr: 'बँक बचत व्याज उत्पन्न',
    category: 'income',
    normalBalance: 'credit',
    statementMappings: ['income_expenditure', 'receipts_payments'],
    microBankCategory: 'bank_interest_income',
    isStandardTen: false,
    isSystemProtected: true,
    active: true,
    description: 'Interest earned on SHG bank savings and fixed deposits.',
  },
  {
    code: '5001',
    nameEn: 'Expenses Account (Admin & Operating)',
    nameMr: 'प्रशासकीय व संचालन खर्च',
    category: 'expense',
    normalBalance: 'debit',
    statementMappings: ['income_expenditure', 'receipts_payments'],
    microBankCategory: 'expenses',
    isStandardTen: true,
    isSystemProtected: true,
    active: true,
    description: 'Stationery, meeting costs, audit fees, travel, and operating charges.',
  },
  {
    code: '5002',
    nameEn: 'Bank Loan Interest Account',
    nameMr: 'बँक कर्ज व्याज खर्च',
    category: 'expense',
    normalBalance: 'debit',
    statementMappings: ['income_expenditure', 'receipts_payments'],
    microBankCategory: 'bank_loan_interest',
    isStandardTen: false,
    isSystemProtected: true,
    active: true,
    description: 'Interest paid by the SHG on external / bank linkage loans.',
  },
];

export function ensureOrganizationAccountHeads(
  existingHeads: AccountHead[],
  organizationId: string
): AccountHead[] {
  const existingCodes = new Set(
    existingHeads.filter((h) => h.organizationId === organizationId).map((h) => h.code)
  );
  const missing = STANDARD_TEN_ACCOUNT_HEADS.filter((h) => !existingCodes.has(h.code)).map((h) => ({
    ...h,
    id: `ah_${organizationId}_${h.code}`,
    organizationId,
  }));
  const updated = existingHeads.map((h) => {
    if (h.organizationId !== organizationId || h.microBankCategory) return h;
    const match = STANDARD_TEN_ACCOUNT_HEADS.find((s) => s.code === h.code);
    return match ? { ...h, microBankCategory: match.microBankCategory } : h;
  });
  return ensureBazarAccountHeads([...updated, ...missing], organizationId);
}

export function validateDoubleEntry(entries: Pick<LedgerEntry, 'debitPaise' | 'creditPaise'>[]): {
  valid: boolean;
  totalDebitPaise: number;
  totalCreditPaise: number;
  differencePaise: number;
  error?: string;
} {
  const totalDebitPaise = addPaise(...entries.map((e) => e.debitPaise));
  const totalCreditPaise = addPaise(...entries.map((e) => e.creditPaise));
  const differencePaise = totalDebitPaise - totalCreditPaise;
  // Reject negative / NaN lines and lines carrying both Dr and Cr:
  // a journal like Dr -1000 / Cr -1000 "balances" but is not a real entry.
  let error: string | undefined;
  if (entries.length < 2) error = 'A voucher needs at least two journal lines.';
  else if (entries.some((e) => !Number.isFinite(e.debitPaise) || !Number.isFinite(e.creditPaise))) {
    error = 'Journal line amounts must be valid numbers.';
  } else if (entries.some((e) => e.debitPaise < 0 || e.creditPaise < 0)) {
    error = 'Journal lines cannot be negative. Use the opposite side instead.';
  } else if (entries.some((e) => e.debitPaise > 0 && e.creditPaise > 0)) {
    error = 'A journal line cannot have both Debit and Credit.';
  } else if (entries.some((e) => e.debitPaise === 0 && e.creditPaise === 0)) {
    error = 'Journal lines cannot be zero.';
  } else if (totalDebitPaise <= 0) error = 'Voucher amount must be greater than zero.';
  else if (differencePaise !== 0) error = 'Total Debit must equal Total Credit.';
  return {
    valid: !error,
    totalDebitPaise,
    totalCreditPaise,
    differencePaise,
    error,
  };
}

// Account heads backed by a member subledger (savings entries / loan
// records). Manual vouchers must not post straight to these heads or the
// GL and the subledger desync; use the Savings / Loans screens instead.
export const SUBLEDGER_HEAD_CODES = ['2001', '1004', '4001'] as const;
const SUBLEDGER_CATEGORIES: ReadonlySet<string> = new Set([
  'member_saving',
  'member_loan',
  'member_loan_interest',
]);

export function isSubledgerAccountHead(
  head: AccountHead | undefined,
  allHeads: AccountHead[] = []
): boolean {
  if (!head) return false;
  if ((SUBLEDGER_HEAD_CODES as readonly string[]).includes(head.code)) return true;
  if (head.microBankCategory && SUBLEDGER_CATEGORIES.has(head.microBankCategory)) return true;
  if (head.parentAccountId) {
    const parent = allHeads.find((a) => a.id === head.parentAccountId);
    if (parent && parent.id !== head.id) return isSubledgerAccountHead(parent, allHeads);
  }
  return false;
}

export interface StatementScopeFilter {
  clusterId?: string;
  shgId?: string;
  memberId?: string;
  fromDate?: string;
  toDate?: string;
  financialYear?: string;
  shgs?: Shg[];
}

function matchesScope(
  tx: FinancialTransaction,
  filter?: StatementScopeFilter
): boolean {
  if (!filter) return true;
  if (filter.shgId && tx.shgId !== filter.shgId) return false;
  if (filter.memberId && tx.memberId !== filter.memberId) return false;
  if (filter.clusterId) {
    if (tx.clusterId === filter.clusterId) return true;
    if (tx.shgId && filter.shgs) {
      const shg = filter.shgs.find((s) => s.id === tx.shgId);
      if (shg?.clusterId === filter.clusterId) return true;
    }
    return false;
  }
  return true;
}

export interface TrialBalanceRow {
  accountHead: AccountHead;
  totalDebitPaise: number;
  totalCreditPaise: number;
  netBalancePaise: number; // positive = normal balance side
}

export function computeTrialBalance(
  accountHeads: AccountHead[],
  transactions: FinancialTransaction[],
  filterOrShgId?: string | StatementScopeFilter
): {
  rows: TrialBalanceRow[];
  totalDebitPaise: number;
  totalCreditPaise: number;
  isBalanced: boolean;
} {
  const filter: StatementScopeFilter | undefined =
    typeof filterOrShgId === 'string'
      ? filterOrShgId
        ? { shgId: filterOrShgId }
        : undefined
      : filterOrShgId;

  const posted = transactions.filter((t) => t.status === 'posted' || t.status === 'reversed');
  const debitMap = new Map<string, number>();
  const creditMap = new Map<string, number>();

  for (const tx of posted) {
    if (!matchesScope(tx, filter)) continue;
    if (filter?.financialYear && tx.financialYear !== filter.financialYear) continue;
    if (filter?.fromDate && tx.transactionDate < filter.fromDate) continue;
    if (filter?.toDate && tx.transactionDate > filter.toDate) continue;

    for (const entry of tx.entries) {
      debitMap.set(entry.accountHeadId, (debitMap.get(entry.accountHeadId) || 0) + entry.debitPaise);
      creditMap.set(entry.accountHeadId, (creditMap.get(entry.accountHeadId) || 0) + entry.creditPaise);
    }
  }

  const rows: TrialBalanceRow[] = accountHeads.map((ah) => {
    const d = debitMap.get(ah.id) || 0;
    const c = creditMap.get(ah.id) || 0;
    const netBalancePaise = ah.normalBalance === 'debit' ? d - c : c - d;
    return {
      accountHead: ah,
      totalDebitPaise: d,
      totalCreditPaise: c,
      netBalancePaise,
    };
  });

  const totalDebitPaise = addPaise(...rows.map((r) => r.totalDebitPaise));
  const totalCreditPaise = addPaise(...rows.map((r) => r.totalCreditPaise));

  return {
    rows,
    totalDebitPaise,
    totalCreditPaise,
    isBalanced: totalDebitPaise === totalCreditPaise,
  };
}

export interface StatementLineItem {
  code: string;
  nameEn: string;
  nameMr: string;
  amountPaise: number;
  category?: string;
}

export interface FinancialStatements {
  reportingPeriod: {
    fromDate?: string;
    toDate?: string;
    financialYear?: string;
  };
  receiptsAndPayments: {
    openingCashPaise: number;
    openingBankPaise: number;
    receipts: StatementLineItem[];
    payments: StatementLineItem[];
    totalReceiptsPaise: number;
    totalPaymentsPaise: number;
    closingCashPaise: number;
    closingBankPaise: number;
    closingCashAndBankPaise: number;
    reconciles: boolean;
  };
  incomeAndExpenditure: {
    income: StatementLineItem[];
    expenditure: StatementLineItem[];
    totalIncomePaise: number;
    totalExpenditurePaise: number;
    surplusPaise: number; // positive = net profit, negative = net loss
  };
  balanceSheet: {
    assets: StatementLineItem[];
    liabilities: StatementLineItem[];
    equity: StatementLineItem[];
    liabilitiesAndEquity: StatementLineItem[];
    totalAssetsPaise: number;
    totalLiabilitiesPaise: number;
    totalEquityPaise: number;
    totalLiabilitiesAndEquityPaise: number;
    isBalanced: boolean;
  };
}

export function deriveFinancialStatements(
  accountHeads: AccountHead[],
  transactions: FinancialTransaction[],
  filterOrShgId?: string | StatementScopeFilter
): FinancialStatements {
  const filter: StatementScopeFilter | undefined =
    typeof filterOrShgId === 'string'
      ? filterOrShgId
        ? { shgId: filterOrShgId }
        : undefined
      : filterOrShgId;

  const bsFilter: StatementScopeFilter | undefined = filter
    ? {
        clusterId: filter.clusterId,
        shgId: filter.shgId,
        memberId: filter.memberId,
        shgs: filter.shgs,
        toDate: filter.toDate,
      }
    : undefined;

  const bsTb = computeTrialBalance(accountHeads, transactions, bsFilter);
  const plTb = computeTrialBalance(accountHeads, transactions, filter);
  const posted = transactions.filter((t) => t.status === 'posted' || t.status === 'reversed');

  // 1. Profit & Loss (Income & Expenditure) for the selected period
  const income = plTb.rows
    .filter((r) => r.accountHead.category === 'income')
    .map((r) => ({
      code: r.accountHead.code,
      nameEn: r.accountHead.nameEn,
      nameMr: r.accountHead.nameMr,
      amountPaise: r.netBalancePaise,
    }));
  const expenditure = plTb.rows
    .filter((r) => r.accountHead.category === 'expense')
    .map((r) => ({
      code: r.accountHead.code,
      nameEn: r.accountHead.nameEn,
      nameMr: r.accountHead.nameMr,
      amountPaise: r.netBalancePaise,
    }));
  const totalIncomePaise = addPaise(...income.map((i) => i.amountPaise));
  const totalExpenditurePaise = addPaise(...expenditure.map((e) => e.amountPaise));
  const surplusPaise = totalIncomePaise - totalExpenditurePaise;

  const bsIncomeTotal = addPaise(
    ...bsTb.rows.filter((r) => r.accountHead.category === 'income').map((r) => r.netBalancePaise)
  );
  const bsExpenseTotal = addPaise(
    ...bsTb.rows.filter((r) => r.accountHead.category === 'expense').map((r) => r.netBalancePaise)
  );
  const bsSurplusPaise = bsIncomeTotal - bsExpenseTotal;

  // 2. Balance Sheet (Assets = Liabilities + Equity)
  const assets = bsTb.rows
    .filter((r) => r.accountHead.category === 'asset')
    .map((r) => ({
      code: r.accountHead.code,
      nameEn: r.accountHead.nameEn,
      nameMr: r.accountHead.nameMr,
      amountPaise: r.netBalancePaise,
    }));

  const liabilities = bsTb.rows
    .filter((r) => r.accountHead.category === 'liability')
    .map((r) => ({
      code: r.accountHead.code,
      nameEn: r.accountHead.nameEn,
      nameMr: r.accountHead.nameMr,
      amountPaise: r.netBalancePaise,
    }));

  const equity = bsTb.rows
    .filter((r) => r.accountHead.category === 'equity')
    .map((r) => ({
      code: r.accountHead.code,
      nameEn: r.accountHead.nameEn,
      nameMr: r.accountHead.nameMr,
      amountPaise: r.netBalancePaise,
    }));

  if (bsSurplusPaise !== 0) {
    equity.push({
      code: '3999',
      nameEn: bsSurplusPaise >= 0 ? 'Current Year Net Profit / Surplus' : 'Current Year Net Loss / Deficit',
      nameMr: bsSurplusPaise >= 0 ? 'चालू वर्ष निव्वळ नफा / अतिरिक्त' : 'चालू वर्ष निव्वळ तोटा / तूट',
      amountPaise: bsSurplusPaise,
    });
  }

  const liabilitiesAndEquity = [...liabilities, ...equity];
  const totalAssetsPaise = addPaise(...assets.map((a) => a.amountPaise));
  const totalLiabilitiesPaise = addPaise(...liabilities.map((l) => l.amountPaise));
  const totalEquityPaise = addPaise(...equity.map((e) => e.amountPaise));
  const totalLiabilitiesAndEquityPaise = totalLiabilitiesPaise + totalEquityPaise;

  // 3. Receipts & Payments (derived strictly from Cash '1001' & Bank '1002' flows)
  const cashHeadIds = new Set(
    accountHeads
      .filter((a) => a.code === '1001' || a.microBankCategory === 'cash_in_hand')
      .map((a) => a.id)
  );
  const bankHeadIds = new Set(
    accountHeads
      .filter((a) => a.code === '1002' || a.microBankCategory === 'bank_saving')
      .map((a) => a.id)
  );
  const cashBankIds = new Set([...cashHeadIds, ...bankHeadIds]);

  const txById = new Map(posted.map((t) => [t.id, t]));
  const scopedTxs = posted.filter((tx) => {
    if (!matchesScope(tx, filter)) return false;
    if (filter?.financialYear && tx.financialYear !== filter.financialYear && !filter.fromDate && !filter.toDate) {
      return false;
    }
    return true;
  });

  const periodStart = filter?.fromDate;
  const periodEnd = filter?.toDate;

  let openingCashPaise = 0;
  let openingBankPaise = 0;
  let closingCashPaise = 0;
  let closingBankPaise = 0;

  const receiptTotals = new Map<string, number>();
  const paymentTotals = new Map<string, number>();

  for (const tx of scopedTxs) {
    if (periodEnd && tx.transactionDate > periodEnd) continue;

    const cashDr = addPaise(...tx.entries.filter((e) => cashHeadIds.has(e.accountHeadId)).map((e) => e.debitPaise));
    const cashCr = addPaise(...tx.entries.filter((e) => cashHeadIds.has(e.accountHeadId)).map((e) => e.creditPaise));
    const bankDr = addPaise(...tx.entries.filter((e) => bankHeadIds.has(e.accountHeadId)).map((e) => e.debitPaise));
    const bankCr = addPaise(...tx.entries.filter((e) => bankHeadIds.has(e.accountHeadId)).map((e) => e.creditPaise));

    const netCash = cashDr - cashCr;
    const netBank = bankDr - bankCr;

    closingCashPaise += netCash;
    closingBankPaise += netBank;

    const isBeforePeriod = Boolean(periodStart && tx.transactionDate < periodStart);
    const isOpeningInPeriod = tx.type === 'opening_balance';

    if (isBeforePeriod || isOpeningInPeriod) {
      openingCashPaise += netCash;
      openingBankPaise += netBank;
      continue;
    }

    const netLiquidFlow = netCash + netBank;
    if (netLiquidFlow === 0) continue;

    let bucketKey = tx.type as string;
    if (tx.type === 'reversal' && tx.reversesTransactionId) {
      const orig = txById.get(tx.reversesTransactionId);
      if (orig) bucketKey = orig.type;
    }

    const nonCashEntries = tx.entries.filter((e) => !cashBankIds.has(e.accountHeadId));
    const has4003 = nonCashEntries.some((e) => {
      const ah = accountHeads.find((a) => a.id === e.accountHeadId);
      return ah?.code === '4003' || ah?.microBankCategory === 'bank_interest_income';
    });
    const has5002 = nonCashEntries.some((e) => {
      const ah = accountHeads.find((a) => a.id === e.accountHeadId);
      return ah?.code === '5002' || ah?.microBankCategory === 'bank_loan_interest';
    });
    if (has4003) bucketKey = 'bank_interest_received';
    if (has5002) bucketKey = 'bank_loan_interest_paid';

    if (tx.type === 'reversal') {
      if (netLiquidFlow < 0) {
        receiptTotals.set(bucketKey, (receiptTotals.get(bucketKey) || 0) + netLiquidFlow);
      } else {
        paymentTotals.set(bucketKey, (paymentTotals.get(bucketKey) || 0) - netLiquidFlow);
      }
    } else if (netLiquidFlow > 0) {
      receiptTotals.set(bucketKey, (receiptTotals.get(bucketKey) || 0) + netLiquidFlow);
    } else {
      paymentTotals.set(bucketKey, (paymentTotals.get(bucketKey) || 0) + Math.abs(netLiquidFlow));
    }
  }

  const txTypeLabel = (t: string): { code: string; nameEn: string; nameMr: string } => {
    const map: Record<string, { code: string; nameEn: string; nameMr: string }> = {
      savings_deposit: { code: 'RP-01', nameEn: 'Member Savings Collected', nameMr: 'सदस्य बचत जमा' },
      loan_repayment: { code: 'RP-02', nameEn: 'Member Loan Principal & Interest Recovered', nameMr: 'सदस्य कर्ज मुद्दल व व्याज वसुली' },
      interest_income: { code: 'RP-03', nameEn: 'Member Interest Received', nameMr: 'सदस्य कर्ज व्याज प्राप्ती' },
      bank_interest_received: { code: 'RP-04', nameEn: 'Bank Interest Received', nameMr: 'बँक व्याज प्राप्ती' },
      other_receipt: { code: 'RP-05', nameEn: 'Other Receipts (Fees, Fines, Grants)', nameMr: 'इतर जमा (शुल्क, दंड, अनुदान)' },
      external_loan_receipt: { code: 'RP-06', nameEn: 'Bank Loan Received', nameMr: 'बँक कर्ज प्राप्त' },
      fd_mature: { code: 'RP-07', nameEn: 'Fixed Deposit Matured', nameMr: 'मुदत ठेव पूर्तता' },
      loan_disbursement: { code: 'PM-01', nameEn: 'Member Loans Disbursed', nameMr: 'सदस्यांना कर्ज वाटप' },
      savings_withdrawal: { code: 'PM-02', nameEn: 'Member Savings Withdrawn', nameMr: 'सदस्य बचत परतफेड' },
      expense: { code: 'PM-03', nameEn: 'Administrative & Operating Expenses', nameMr: 'प्रशासकीय व संचालन खर्च' },
      external_loan_repayment: { code: 'PM-04', nameEn: 'Bank Loan Principal Repayment', nameMr: 'बँक कर्ज मुद्दल परतफेड' },
      bank_loan_interest_paid: { code: 'PM-05', nameEn: 'Bank Loan Interest Paid', nameMr: 'बँक कर्ज व्याज भरणा' },
      fd_open: { code: 'PM-06', nameEn: 'Fixed Deposit Invested', nameMr: 'मुदत ठेव गुंतवणूक' },
      dividend_payout: { code: 'PM-07', nameEn: 'Member Dividends Paid', nameMr: 'सदस्य लाभांश वाटप' },
    };
    return map[t] || { code: 'RP-99', nameEn: t.replace(/_/g, ' '), nameMr: t };
  };

  const receipts = Array.from(receiptTotals.entries())
    .filter(([, amt]) => amt !== 0)
    .map(([k, amt]) => ({ ...txTypeLabel(k), amountPaise: amt }));
  const payments = Array.from(paymentTotals.entries())
    .filter(([, amt]) => amt !== 0)
    .map(([k, amt]) => ({ ...txTypeLabel(k), amountPaise: amt }));

  const totalReceiptsPaise = addPaise(...receipts.map((r) => r.amountPaise));
  const totalPaymentsPaise = addPaise(...payments.map((p) => p.amountPaise));
  const closingCashAndBankPaise = closingCashPaise + closingBankPaise;
  const reconciles =
    openingCashPaise + openingBankPaise + totalReceiptsPaise - totalPaymentsPaise === closingCashAndBankPaise;

  return {
    reportingPeriod: {
      fromDate: filter?.fromDate,
      toDate: filter?.toDate,
      financialYear: filter?.financialYear,
    },
    receiptsAndPayments: {
      openingCashPaise,
      openingBankPaise,
      receipts,
      payments,
      totalReceiptsPaise,
      totalPaymentsPaise,
      closingCashPaise,
      closingBankPaise,
      closingCashAndBankPaise,
      reconciles,
    },
    incomeAndExpenditure: {
      income,
      expenditure,
      totalIncomePaise,
      totalExpenditurePaise,
      surplusPaise,
    },
    balanceSheet: {
      assets,
      liabilities,
      equity,
      liabilitiesAndEquity,
      totalAssetsPaise,
      totalLiabilitiesPaise,
      totalEquityPaise,
      totalLiabilitiesAndEquityPaise,
      isBalanced: totalAssetsPaise === totalLiabilitiesAndEquityPaise,
    },
  };
}

// ============================================================
// Micro-Bank Account Ledger History Computation
// ============================================================
export interface AccountLedgerRow {
  entryId: string;
  transactionId: string;
  date: string;
  voucherNumber: string;
  referenceNumber?: string;
  description: string;
  debitPaise: number;
  creditPaise: number;
  runningBalancePaise: number;
  reconciled?: boolean;
  status: FinancialTransaction['status'];
}

export function computeAccountLedgerHistory(
  accountHead: AccountHead,
  allAccountHeads: AccountHead[],
  transactions: FinancialTransaction[],
  options?: {
    includeSubAccounts?: boolean;
    shgId?: string;
    memberId?: string;
    fromDate?: string;
    toDate?: string;
  }
): {
  openingBalancePaise: number;
  rows: AccountLedgerRow[];
  totalDebitPaise: number;
  totalCreditPaise: number;
  closingBalancePaise: number;
} {
  const targetIds = new Set<string>([accountHead.id]);
  if (options?.includeSubAccounts) {
    allAccountHeads
      .filter((a) => a.parentAccountId === accountHead.id)
      .forEach((a) => targetIds.add(a.id));
  }

  const posted = transactions
    .filter((t) => t.status === 'posted' || t.status === 'reversed')
    .filter((t) => (!options?.shgId || t.shgId === options.shgId))
    .filter((t) => (!options?.memberId || t.memberId === options.memberId))
    .sort((a, b) => a.transactionDate.localeCompare(b.transactionDate) || a.createdAt.localeCompare(b.createdAt));

  let openingBalancePaise = 0;
  let running = 0;
  const rows: AccountLedgerRow[] = [];
  let totalDebitPaise = 0;
  let totalCreditPaise = 0;

  for (const tx of posted) {
    if (options?.toDate && tx.transactionDate > options.toDate) continue;

    for (const entry of tx.entries) {
      if (!targetIds.has(entry.accountHeadId)) continue;
      const delta =
        accountHead.normalBalance === 'debit'
          ? entry.debitPaise - entry.creditPaise
          : entry.creditPaise - entry.debitPaise;

      if (options?.fromDate && tx.transactionDate < options.fromDate) {
        openingBalancePaise += delta;
        running += delta;
        continue;
      }

      if (tx.type === 'opening_balance' && options?.fromDate && tx.transactionDate === options.fromDate) {
        openingBalancePaise += delta;
        running += delta;
        continue;
      }

      running += delta;
      totalDebitPaise += entry.debitPaise;
      totalCreditPaise += entry.creditPaise;
      rows.push({
        entryId: entry.id,
        transactionId: tx.id,
        date: tx.transactionDate,
        voucherNumber: tx.voucherNumber,
        referenceNumber: tx.referenceNumber,
        description: entry.description || tx.narration,
        debitPaise: entry.debitPaise,
        creditPaise: entry.creditPaise,
        runningBalancePaise: running,
        reconciled: tx.reconciled,
        status: tx.status,
      });
    }
  }

  return {
    openingBalancePaise,
    rows,
    totalDebitPaise,
    totalCreditPaise,
    closingBalancePaise: running,
  };
}

// ============================================================
// Validation Helpers (Financial Period & Duplicate Detection)
// ============================================================
export function isDateInClosedPeriod(
  date: string,
  periods: FinancialPeriod[]
): FinancialPeriod | undefined {
  return periods.find((p) => p.status === 'closed' && date >= p.startDate && date <= p.endDate);
}

export function detectDuplicateTransaction(
  existing: FinancialTransaction[],
  candidate: {
    shgId?: string;
    memberId?: string;
    transactionDate: string;
    amountPaise: number;
    type: FinancialTransaction['type'];
    referenceNumber?: string;
  }
): FinancialTransaction | undefined {
  const ref = candidate.referenceNumber?.trim().toLowerCase();
  if (ref) {
    const refMatch = existing.find(
      (t) => t.status !== 'rejected' && t.referenceNumber && t.referenceNumber.trim().toLowerCase() === ref
    );
    if (refMatch) return refMatch;
  }
  return existing.find(
    (t) =>
      t.status !== 'rejected' &&
      t.status !== 'reversed' &&
      t.transactionDate === candidate.transactionDate &&
      t.amountPaise === candidate.amountPaise &&
      t.type === candidate.type &&
      (t.shgId || '') === (candidate.shgId || '') &&
      (t.memberId || '') === (candidate.memberId || '')
  );
}

// ============================================================
// Loan EMI & Interest Calculator (integer paise precision)
// ============================================================
export function calculateLoanEmiPaise(
  principalPaise: number,
  annualRatePercent: number,
  tenureMonths: number,
  method: 'reducing_balance' | 'flat_rate',
  ratePeriod: 'annual' | 'monthly' = 'annual',
  frequency: 'monthly' | 'weekly' | 'fortnightly' | 'quarterly' = 'monthly'
): number {
  if (
    !Number.isFinite(principalPaise) ||
    !Number.isFinite(annualRatePercent) ||
    !Number.isFinite(tenureMonths) ||
    tenureMonths <= 0 ||
    principalPaise <= 0 ||
    annualRatePercent < 0
  ) {
    return 0;
  }
  // annualRatePercent is the rate AS ENTERED for ratePeriod: a monthly
  // rate is converted to annual exactly once, here.
  const effectiveAnnualRate = ratePeriod === 'monthly' ? annualRatePercent * 12 : annualRatePercent;

  const periodsPerYear =
    frequency === 'weekly'
      ? 52
      : frequency === 'fortnightly'
        ? 26
        : frequency === 'quarterly'
          ? 4
          : 12;
  const totalInstallments = Math.max(1, Math.round((tenureMonths / 12) * periodsPerYear));

  if (effectiveAnnualRate <= 0) return Math.round(principalPaise / totalInstallments);

  if (method === 'flat_rate') {
    const years = tenureMonths / 12;
    const totalInterest = mulPercentPaise(principalPaise, effectiveAnnualRate * years);
    return Math.round((principalPaise + totalInterest) / totalInstallments);
  }

  const r = effectiveAnnualRate / periodsPerYear / 100;
  const factor = Math.pow(1 + r, totalInstallments);
  return Math.round((principalPaise * r * factor) / (factor - 1));
}

export function calculateTotalExpectedInterestPaise(
  principalPaise: number,
  annualRatePercent: number,
  tenureMonths: number,
  method: 'reducing_balance' | 'flat_rate',
  ratePeriod: 'annual' | 'monthly' = 'annual'
): number {
  if (
    !Number.isFinite(principalPaise) ||
    !Number.isFinite(annualRatePercent) ||
    !Number.isFinite(tenureMonths) ||
    tenureMonths <= 0 ||
    principalPaise <= 0 ||
    annualRatePercent <= 0
  ) {
    return 0;
  }
  // Convert a monthly entered rate to annual exactly once, then hand the
  // EMI helper an ANNUAL rate (its default period) so it is not scaled again.
  const effectiveAnnualRate = ratePeriod === 'monthly' ? annualRatePercent * 12 : annualRatePercent;
  if (method === 'flat_rate') {
    return mulPercentPaise(principalPaise, effectiveAnnualRate * (tenureMonths / 12));
  }
  const emi = calculateLoanEmiPaise(principalPaise, effectiveAnnualRate, tenureMonths, 'reducing_balance', 'annual');
  return Math.max(0, emi * tenureMonths - principalPaise);
}

export function calculateMonthlyInterestPaise(
  outstandingPrincipalPaise: number,
  annualRatePercent: number
): number {
  if (!Number.isFinite(outstandingPrincipalPaise) || !Number.isFinite(annualRatePercent)) return 0;
  if (outstandingPrincipalPaise <= 0 || annualRatePercent <= 0) return 0;
  return Math.round(mulPercentPaise(outstandingPrincipalPaise, annualRatePercent) / 12);
}

// ============================================================
// Canonical loan-rate handling
// LoanRecord.interestRateAnnual ALWAYS stores the annual percent
// (e.g. 2%/month is stored once as 24, with interestRatePeriod
// 'annual'). Recompute paths must therefore pass period 'annual';
// passing the original entry period again would multiply a monthly
// rate by 12 a second time (₹50,000 @2%/mo showed ₹1,05,789 interest
// instead of ₹6,736). Legacy rows created before this fix already
// hold the multiplied annual value, so reading the field as annual
// is also correct for them.
// ============================================================
export interface LoanRateFields {
  interestRateAnnual: number;
  interestRatePeriod?: 'annual' | 'monthly';
}

export function loanAnnualRatePercent(loan: LoanRateFields): number {
  return Number.isFinite(loan.interestRateAnnual) ? loan.interestRateAnnual : 0;
}

export function loanMonthlyRatePercent(loan: LoanRateFields): number {
  return loanAnnualRatePercent(loan) / 12;
}

function trimRate(value: number): string {
  return String(Number(value.toFixed(2)));
}

/** e.g. "2% / Mo (24% p.a.)" for a loan entered at 2% per month. */
export function loanRateLabel(loan: LoanRateFields, withAnnual = true): string {
  const annual = loanAnnualRatePercent(loan);
  const monthly = `${trimRate(annual / 12)}% / Mo`;
  return withAnnual ? `${monthly} (${trimRate(annual)}% p.a.)` : monthly;
}

/** Full-tenure expected interest, recomputed from the canonical annual rate. */
export function loanExpectedInterestPaise(loan: {
  principalPaise: number;
  tenureMonths: number;
  interestMethod: 'reducing_balance' | 'flat_rate';
} & LoanRateFields): number {
  return calculateTotalExpectedInterestPaise(
    loan.principalPaise,
    loanAnnualRatePercent(loan),
    loan.tenureMonths,
    loan.interestMethod,
    'annual'
  );
}

/**
 * Interest payable for charts/formats: the accrued figure when one has
 * been booked, otherwise the recomputed full-tenure expectation.
 */
export function loanInterestPayablePaise(loan: {
  principalPaise: number;
  tenureMonths: number;
  interestMethod: 'reducing_balance' | 'flat_rate';
  totalInterestAccruedPaise: number;
} & LoanRateFields): number {
  return loan.totalInterestAccruedPaise > 0
    ? loan.totalInterestAccruedPaise
    : loanExpectedInterestPaise(loan);
}

/**
 * Interest still due, used to cap repayments. Accrued-to-date can lag
 * the full-tenure expectation (or be 0 on a fresh loan), so the cap is
 * based on whichever is larger, minus interest already paid.
 */
export function loanInterestDuePaise(loan: {
  principalPaise: number;
  tenureMonths: number;
  interestMethod: 'reducing_balance' | 'flat_rate';
  totalInterestAccruedPaise: number;
  totalInterestPaidPaise: number;
} & LoanRateFields): number {
  const payable = Math.max(loan.totalInterestAccruedPaise || 0, loanExpectedInterestPaise(loan));
  return Math.max(0, payable - (loan.totalInterestPaidPaise || 0));
}

export function calculateFdMaturityPaise(
  principalPaise: number,
  annualRatePercent: number,
  startDate: string,
  maturityDate: string
): number {
  const start = new Date(startDate).getTime();
  const end = new Date(maturityDate).getTime();
  if (!Number.isFinite(principalPaise) || principalPaise <= 0) return 0;
  if (!Number.isFinite(annualRatePercent) || annualRatePercent < 0) return principalPaise;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return principalPaise;
  const years = (end - start) / (365.25 * 24 * 60 * 60 * 1000);
  const r = annualRatePercent / 100;
  return Math.round(principalPaise * Math.pow(1 + r / 4, 4 * years));
}

// ============================================================
// Bank account balances derived from the ledger
// ============================================================

export interface DerivedBankBalance {
  account: BankAccount;
  /** Balance shown to users: derived from posted GL bank movements. */
  derivedBalancePaise: number;
  /** True for the account that absorbs unallocated bank movements. */
  isPrimary: boolean;
}

export interface BankBalanceDerivation {
  accounts: DerivedBankBalance[];
  /** GL bank head (1002) balance from posted vouchers. */
  glBankBalancePaise: number;
  /** Sum of derived account balances; always equals the GL balance. */
  totalDerivedPaise: number;
}

/**
 * Derive bank balances from posted vouchers instead of trusting the
 * static currentBalancePaise field (which never moved when savings,
 * loans, expenses etc. posted to the bank head).
 *
 * Ledger entries are not tagged with a bank-account id, so exact
 * per-account movement allocation is impossible from existing data.
 * The derivation therefore anchors non-primary accounts at their
 * recorded balance and lets the primary (org-level) account absorb
 * every bank movement: primary = GL bank balance - sum(others).
 * The total always reconciles to the GL (seed Sahyadri: ₹2,30,625),
 * and any new posting to the bank head moves the primary balance
 * immediately. When entries gain a bankAccountId tag, allocate
 * per-account here instead.
 */
export function deriveBankAccountBalances(params: {
  bankAccounts: BankAccount[];
  transactions: FinancialTransaction[];
  accountHeads: AccountHead[];
  organizationId: string;
}): BankBalanceDerivation {
  const { organizationId } = params;
  const bankHeadIds = new Set(
    params.accountHeads
      .filter(
        (a) =>
          a.organizationId === organizationId &&
          (a.code === '1002' || a.microBankCategory === 'bank_saving')
      )
      .map((a) => a.id)
  );
  let glBankBalancePaise = 0;
  for (const tx of params.transactions) {
    if (tx.organizationId !== organizationId) continue;
    if (tx.status !== 'posted' && tx.status !== 'reversed') continue;
    for (const entry of tx.entries) {
      if (!bankHeadIds.has(entry.accountHeadId)) continue;
      glBankBalancePaise += entry.debitPaise - entry.creditPaise;
    }
  }

  const accounts = params.bankAccounts.filter((b) => b.organizationId === organizationId);
  const primary =
    accounts.find((b) => !b.shgId && !b.clusterId) || accounts[0];
  const othersAnchorPaise = accounts
    .filter((b) => b !== primary)
    .reduce((sum, b) => sum + b.currentBalancePaise, 0);

  const derived = accounts.map((account) => ({
    account,
    isPrimary: account === primary,
    derivedBalancePaise:
      account === primary
        ? glBankBalancePaise - othersAnchorPaise
        : account.currentBalancePaise,
  }));
  return {
    accounts: derived,
    glBankBalancePaise,
    totalDerivedPaise: derived.reduce((sum, d) => sum + d.derivedBalancePaise, 0),
  };
}
