// ============================================================
// Double-Entry Accounting Engine & Statement Derivation
// Enforces debit == credit invariant in integer paise.
// Derives the 3 Primary Financial Statements strictly from posted ledger entries:
//   1. Receipts & Payments Account
//   2. Income & Expenditure Statement
//   3. Balance Sheet
// ============================================================

import type { AccountHead, FinancialTransaction, LedgerEntry } from './types';
import { addPaise, mulPercentPaise } from './money';

export const STANDARD_TEN_ACCOUNT_HEADS: Omit<AccountHead, 'id' | 'organizationId'>[] = [
  {
    code: '1001',
    nameEn: 'Cash in Hand',
    nameMr: 'रोख शिल्लक',
    category: 'asset',
    normalBalance: 'debit',
    statementMappings: ['balance_sheet', 'receipts_payments'],
    isStandardTen: true,
    isSystemProtected: true,
    active: true,
    description: 'Physical cash held by SHG/cluster treasurer.',
  },
  {
    code: '1002',
    nameEn: 'Bank Account',
    nameMr: 'बँक खाते',
    category: 'asset',
    normalBalance: 'debit',
    statementMappings: ['balance_sheet', 'receipts_payments'],
    isStandardTen: true,
    isSystemProtected: true,
    active: true,
    description: 'Balances held in SHG/federation bank savings or current accounts.',
  },
  {
    code: '1003',
    nameEn: 'Fixed Deposit',
    nameMr: 'मुदत ठेव',
    category: 'asset',
    normalBalance: 'debit',
    statementMappings: ['balance_sheet'],
    isStandardTen: true,
    isSystemProtected: true,
    active: true,
    description: 'Term deposits parked with banks for long-term yield.',
  },
  {
    code: '1004',
    nameEn: 'Member Loans Receivable',
    nameMr: 'सदस्य कर्ज येणे',
    category: 'asset',
    normalBalance: 'debit',
    statementMappings: ['balance_sheet'],
    isStandardTen: true,
    isSystemProtected: true,
    active: true,
    description: 'Outstanding principal disbursed to SHG members.',
  },
  {
    code: '2001',
    nameEn: 'Member Savings / Deposits',
    nameMr: 'सदस्य बचत ठेव',
    category: 'liability',
    normalBalance: 'credit',
    statementMappings: ['balance_sheet'],
    isStandardTen: true,
    isSystemProtected: true,
    active: true,
    description: 'Accumulated monthly and voluntary savings belonging to members.',
  },
  {
    code: '2002',
    nameEn: 'External / Bank Loan Payable',
    nameMr: 'बँक कर्ज देणे',
    category: 'liability',
    normalBalance: 'credit',
    statementMappings: ['balance_sheet'],
    isStandardTen: true,
    isSystemProtected: true,
    active: true,
    description: 'Bank linkage or federation loans payable.',
  },
  {
    code: '3001',
    nameEn: 'Reserve Fund / Surplus',
    nameMr: 'राखीव निधी / अतिरिक्त',
    category: 'equity',
    normalBalance: 'credit',
    statementMappings: ['balance_sheet'],
    isStandardTen: true,
    isSystemProtected: true,
    active: true,
    description: 'Retained earnings, statutory reserves, and undistributed surplus.',
  },
  {
    code: '4001',
    nameEn: 'Interest Income on Loans',
    nameMr: 'कर्ज व्याज उत्पन्न',
    category: 'income',
    normalBalance: 'credit',
    statementMappings: ['income_expenditure', 'receipts_payments'],
    isStandardTen: true,
    isSystemProtected: true,
    active: true,
    description: 'Interest earned on internal member loans and fixed deposits.',
  },
  {
    code: '4002',
    nameEn: 'Other Receipts / Fees / Fines',
    nameMr: 'इतर जमा / शुल्क / दंड',
    category: 'income',
    normalBalance: 'credit',
    statementMappings: ['income_expenditure', 'receipts_payments'],
    isStandardTen: true,
    isSystemProtected: true,
    active: true,
    description: 'Admission fees, late payment fines, grants, and miscellaneous receipts.',
  },
  {
    code: '5001',
    nameEn: 'Administrative & Operating Expenses',
    nameMr: 'प्रशासकीय व संचालन खर्च',
    category: 'expense',
    normalBalance: 'debit',
    statementMappings: ['income_expenditure', 'receipts_payments'],
    isStandardTen: true,
    isSystemProtected: true,
    active: true,
    description: 'Stationery, meeting costs, audit fees, travel, and bank charges.',
  },
];

export function validateDoubleEntry(entries: Pick<LedgerEntry, 'debitPaise' | 'creditPaise'>[]): {
  valid: boolean;
  totalDebitPaise: number;
  totalCreditPaise: number;
  differencePaise: number;
} {
  const totalDebitPaise = addPaise(...entries.map((e) => e.debitPaise));
  const totalCreditPaise = addPaise(...entries.map((e) => e.creditPaise));
  const differencePaise = totalDebitPaise - totalCreditPaise;
  return {
    valid: entries.length >= 2 && totalDebitPaise > 0 && differencePaise === 0,
    totalDebitPaise,
    totalCreditPaise,
    differencePaise,
  };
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
  filterShgId?: string
): {
  rows: TrialBalanceRow[];
  totalDebitPaise: number;
  totalCreditPaise: number;
  isBalanced: boolean;
} {
  const posted = transactions.filter((t) => t.status === 'posted' || t.status === 'reversed');
  const debitMap = new Map<string, number>();
  const creditMap = new Map<string, number>();

  for (const tx of posted) {
    if (filterShgId && tx.shgId && tx.shgId !== filterShgId) continue;
    for (const entry of tx.entries) {
      if (filterShgId && entry.shgId && entry.shgId !== filterShgId) continue;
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

export interface FinancialStatements {
  receiptsAndPayments: {
    receipts: { code: string; nameEn: string; nameMr: string; amountPaise: number }[];
    payments: { code: string; nameEn: string; nameMr: string; amountPaise: number }[];
    totalReceiptsPaise: number;
    totalPaymentsPaise: number;
    closingCashAndBankPaise: number;
  };
  incomeAndExpenditure: {
    income: { code: string; nameEn: string; nameMr: string; amountPaise: number }[];
    expenditure: { code: string; nameEn: string; nameMr: string; amountPaise: number }[];
    totalIncomePaise: number;
    totalExpenditurePaise: number;
    surplusPaise: number; // positive = surplus, negative = deficit
  };
  balanceSheet: {
    assets: { code: string; nameEn: string; nameMr: string; amountPaise: number }[];
    liabilitiesAndEquity: { code: string; nameEn: string; nameMr: string; amountPaise: number }[];
    totalAssetsPaise: number;
    totalLiabilitiesAndEquityPaise: number;
    isBalanced: boolean;
  };
}

export function deriveFinancialStatements(
  accountHeads: AccountHead[],
  transactions: FinancialTransaction[],
  filterShgId?: string
): FinancialStatements {
  const tb = computeTrialBalance(accountHeads, transactions, filterShgId);
  const posted = transactions.filter((t) => t.status === 'posted' || t.status === 'reversed');

  // 1. Income & Expenditure
  const income = tb.rows
    .filter((r) => r.accountHead.category === 'income')
    .map((r) => ({
      code: r.accountHead.code,
      nameEn: r.accountHead.nameEn,
      nameMr: r.accountHead.nameMr,
      amountPaise: r.netBalancePaise,
    }));
  const expenditure = tb.rows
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

  // 2. Balance Sheet (includes current period surplus in Reserve/Equity)
  const assets = tb.rows
    .filter((r) => r.accountHead.category === 'asset')
    .map((r) => ({
      code: r.accountHead.code,
      nameEn: r.accountHead.nameEn,
      nameMr: r.accountHead.nameMr,
      amountPaise: r.netBalancePaise,
    }));

  const liabilitiesAndEquity = tb.rows
    .filter((r) => r.accountHead.category === 'liability' || r.accountHead.category === 'equity')
    .map((r) => ({
      code: r.accountHead.code,
      nameEn: r.accountHead.nameEn,
      nameMr: r.accountHead.nameMr,
      amountPaise: r.netBalancePaise,
    }));

  if (surplusPaise !== 0) {
    liabilitiesAndEquity.push({
      code: '3999',
      nameEn: 'Current Period Surplus / (Deficit)',
      nameMr: 'चालू कालावधीतील अतिरिक्त / (तूट)',
      amountPaise: surplusPaise,
    });
  }

  const totalAssetsPaise = addPaise(...assets.map((a) => a.amountPaise));
  const totalLiabilitiesAndEquityPaise = addPaise(
    ...liabilitiesAndEquity.map((l) => l.amountPaise)
  );

  // 3. Receipts & Payments (derived from cash & bank flows)
  const cashBankIds = new Set(
    accountHeads
      .filter((a) => a.code === '1001' || a.code === '1002')
      .map((a) => a.id)
  );
  const receiptTotals = new Map<string, number>();
  const paymentTotals = new Map<string, number>();

  for (const tx of posted) {
    if (filterShgId && tx.shgId && tx.shgId !== filterShgId) continue;
    if (tx.type === 'reversal') continue; // net effect reflected via reversing pair
    const cashDebit = addPaise(
      ...tx.entries.filter((e) => cashBankIds.has(e.accountHeadId)).map((e) => e.debitPaise)
    );
    const cashCredit = addPaise(
      ...tx.entries.filter((e) => cashBankIds.has(e.accountHeadId)).map((e) => e.creditPaise)
    );
    if (cashDebit > cashCredit) {
      receiptTotals.set(tx.type, (receiptTotals.get(tx.type) || 0) + (cashDebit - cashCredit));
    } else if (cashCredit > cashDebit) {
      paymentTotals.set(tx.type, (paymentTotals.get(tx.type) || 0) + (cashCredit - cashDebit));
    }
  }

  const txTypeLabel = (t: string): { code: string; nameEn: string; nameMr: string } => {
    const map: Record<string, { code: string; nameEn: string; nameMr: string }> = {
      opening_balance: { code: 'RP-01', nameEn: 'Opening Cash & Bank Balance', nameMr: 'प्रारंभिक रोख व बँक शिल्लक' },
      savings_deposit: { code: 'RP-02', nameEn: 'Member Savings Collected', nameMr: 'सदस्य बचत जमा' },
      loan_repayment: { code: 'RP-03', nameEn: 'Loan Principal & Interest Recovered', nameMr: 'कर्ज मुद्दल व व्याज वसुली' },
      interest_income: { code: 'RP-04', nameEn: 'Interest Received', nameMr: 'व्याज प्राप्ती' },
      other_receipt: { code: 'RP-05', nameEn: 'Fees, Fines & Other Receipts', nameMr: 'शुल्क, दंड व इतर जमा' },
      external_loan_receipt: { code: 'RP-06', nameEn: 'External / Bank Loan Received', nameMr: 'बँक कर्ज प्राप्त' },
      fd_mature: { code: 'RP-07', nameEn: 'Fixed Deposit Matured', nameMr: 'मुदत ठेव पूर्तता' },
      loan_disbursement: { code: 'PM-01', nameEn: 'Loans Disbursed to Members', nameMr: 'सदस्यांना कर्ज वाटप' },
      savings_withdrawal: { code: 'PM-02', nameEn: 'Member Savings Withdrawn', nameMr: 'सदस्य बचत काढली' },
      expense: { code: 'PM-03', nameEn: 'Administrative & Operating Expenses', nameMr: 'प्रशासकीय व संचालन खर्च' },
      fd_open: { code: 'PM-04', nameEn: 'Fixed Deposit Invested', nameMr: 'मुदत ठेव गुंतवणूक' },
      dividend_payout: { code: 'PM-05', nameEn: 'Dividends Distributed', nameMr: 'लाभांश वाटप' },
      external_loan_repayment: { code: 'PM-06', nameEn: 'External Loan Repaid', nameMr: 'बाह्य कर्ज परतफेड' },
    };
    return map[t] || { code: 'RP-99', nameEn: t.replace(/_/g, ' '), nameMr: t };
  };

  const receipts = Array.from(receiptTotals.entries()).map(([k, amt]) => ({
    ...txTypeLabel(k),
    amountPaise: amt,
  }));
  const payments = Array.from(paymentTotals.entries()).map(([k, amt]) => ({
    ...txTypeLabel(k),
    amountPaise: amt,
  }));

  const totalReceiptsPaise = addPaise(...receipts.map((r) => r.amountPaise));
  const totalPaymentsPaise = addPaise(...payments.map((p) => p.amountPaise));
  const closingCashAndBankPaise = addPaise(
    ...assets.filter((a) => a.code === '1001' || a.code === '1002').map((a) => a.amountPaise)
  );

  return {
    receiptsAndPayments: {
      receipts,
      payments,
      totalReceiptsPaise,
      totalPaymentsPaise,
      closingCashAndBankPaise,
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
      liabilitiesAndEquity,
      totalAssetsPaise,
      totalLiabilitiesAndEquityPaise,
      isBalanced: totalAssetsPaise === totalLiabilitiesAndEquityPaise,
    },
  };
}

// ============================================================
// Loan EMI & Interest Calculator (integer paise precision)
// ============================================================
export function calculateLoanEmiPaise(
  principalPaise: number,
  annualRatePercent: number,
  tenureMonths: number,
  method: 'reducing_balance' | 'flat_rate'
): number {
  if (tenureMonths <= 0 || principalPaise <= 0) return 0;
  if (annualRatePercent <= 0) return Math.round(principalPaise / tenureMonths);

  if (method === 'flat_rate') {
    const years = tenureMonths / 12;
    const totalInterest = mulPercentPaise(principalPaise, annualRatePercent * years);
    return Math.round((principalPaise + totalInterest) / tenureMonths);
  }

  // Standard reducing balance monthly EMI formula
  const r = annualRatePercent / 12 / 100;
  const factor = Math.pow(1 + r, tenureMonths);
  return Math.round((principalPaise * r * factor) / (factor - 1));
}

export function calculateMonthlyInterestPaise(
  outstandingPrincipalPaise: number,
  annualRatePercent: number
): number {
  return Math.round(mulPercentPaise(outstandingPrincipalPaise, annualRatePercent) / 12);
}

export function calculateFdMaturityPaise(
  principalPaise: number,
  annualRatePercent: number,
  startDate: string,
  maturityDate: string
): number {
  const start = new Date(startDate).getTime();
  const end = new Date(maturityDate).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return principalPaise;
  const years = (end - start) / (365.25 * 24 * 60 * 60 * 1000);
  // Quarterly compounding
  const r = annualRatePercent / 100;
  return Math.round(principalPaise * Math.pow(1 + r / 4, 4 * years));
}
