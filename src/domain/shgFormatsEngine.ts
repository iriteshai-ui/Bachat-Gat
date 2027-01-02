// ============================================================
// Official SHG Standard Accounting Formats Engine (Formats 1–7)
// Computes all 7 traditional Bachat Gat register & statement formats
// directly from posted ERP accounting ledger & Savings/Loans data.
// All amounts are in integer paise.
// ============================================================

import {
  computeTrialBalance,
  deriveFinancialStatements,
  loanInterestPayablePaise,
  loanRateLabel,
} from './accounting';
import { FY_MONTHS } from './money';
import type {
  AccountHead,
  Cluster,
  FinancialTransaction,
  LoanRecord,
  LoanRepayment,
  Member,
  SavingsEntry,
  Shg,
} from './types';

export interface ShgFormatHeaderMeta {
  shgNameEn: string;
  shgNameMr: string;
  shgCode: string;
  clusterCode: string;
  clusterNameEn: string;
  memberNameEn?: string;
  memberNameMr?: string;
  memberCode?: string;
  financialYear: string;
  fromDate?: string;
  toDate?: string;
}

// ---------- FORMAT 1: SHG Monthly Saving Chart ----------
export interface Format1SavingRow {
  srNo: number;
  memberId?: string;
  memberNameEn: string;
  memberNameMr: string;
  memberCode: string;
  shgCode: string;
  clusterCode: string;
  monthlyAmountsPaise: Record<number, number>; // key 1..12 matching columns 1..12 (Apr=1..Mar=12 or calendar month)
  currentYearSavingPaise: number;
  previousYearSavingPaise: number;
  totalSavingPaise: number;
}

export interface Format1SavingChart {
  meta: ShgFormatHeaderMeta;
  rows: Format1SavingRow[];
  columnTotalsPaise: Record<number, number>;
  totalCurrentYearPaise: number;
  totalPreviousYearPaise: number;
  grandTotalSavingPaise: number;
}

export function computeFormat1SavingChart(params: {
  meta: ShgFormatHeaderMeta;
  members: Member[];
  shgs: Shg[];
  clusters: Cluster[];
  savingsEntries: SavingsEntry[];
  financialYear: string;
  padTo20?: boolean;
}): Format1SavingChart {
  const { meta, members, shgs, clusters, savingsEntries, financialYear, padTo20 = true } = params;
  const startYr = Number(financialYear.slice(0, 4)) || 2026;
  const prevFy = `${startYr - 1}-${String(startYr).slice(2)}`;

  const shgMap = new Map(shgs.map((s) => [s.id, s]));
  const clusterMap = new Map(clusters.map((c) => [c.id, c]));

  const rows: Format1SavingRow[] = members.map((m, idx) => {
    const shg = shgMap.get(m.shgId);
    const clu = clusterMap.get(m.clusterId);
    const mEntries = savingsEntries.filter((e) => e.memberId === m.id && e.status === 'posted');

    const monthlyAmountsPaise: Record<number, number> = {};
    let currentYearSavingPaise = 0;

    // Columns 1..12 follow Apr (pos 1) -> Mar (pos 12) matching traditional FY chart
    FY_MONTHS.forEach((fm, mIdx) => {
      const colIndex = mIdx + 1; // 1..12
      const amt = mEntries
        .filter((e) => e.financialYear === financialYear && e.month === fm.month)
        .reduce((s, e) => s + (e.entryType === 'withdrawal' ? -e.amountPaise : e.amountPaise), 0);
      monthlyAmountsPaise[colIndex] = amt;
      currentYearSavingPaise += amt;
    });

    const prevEntriesTotal = mEntries
      .filter((e) => e.financialYear < financialYear)
      .reduce((s, e) => s + (e.entryType === 'withdrawal' ? -e.amountPaise : e.amountPaise), 0);
    const previousYearSavingPaise = m.openingSavingsPaise + prevEntriesTotal;
    const totalSavingPaise = previousYearSavingPaise + currentYearSavingPaise;

    return {
      srNo: idx + 1,
      memberId: m.id,
      memberNameEn: m.fullNameEn,
      memberNameMr: m.fullNameMr,
      memberCode: m.memberCode,
      shgCode: shg?.code || meta.shgCode,
      clusterCode: clu?.code || meta.clusterCode,
      monthlyAmountsPaise,
      currentYearSavingPaise,
      previousYearSavingPaise,
      totalSavingPaise,
    };
  });

  if (padTo20 && rows.length < 20) {
    const emptyMonths: Record<number, number> = {};
    for (let c = 1; c <= 12; c++) emptyMonths[c] = 0;
    for (let i = rows.length; i < 20; i++) {
      rows.push({
        srNo: i + 1,
        memberNameEn: '',
        memberNameMr: '',
        memberCode: '',
        shgCode: '',
        clusterCode: '',
        monthlyAmountsPaise: { ...emptyMonths },
        currentYearSavingPaise: 0,
        previousYearSavingPaise: 0,
        totalSavingPaise: 0,
      });
    }
  }

  const columnTotalsPaise: Record<number, number> = {};
  for (let c = 1; c <= 12; c++) {
    columnTotalsPaise[c] = rows.reduce((s, r) => s + (r.monthlyAmountsPaise[c] || 0), 0);
  }

  return {
    meta,
    rows,
    columnTotalsPaise,
    totalCurrentYearPaise: rows.reduce((s, r) => s + r.currentYearSavingPaise, 0),
    totalPreviousYearPaise: rows.reduce((s, r) => s + r.previousYearSavingPaise, 0),
    grandTotalSavingPaise: rows.reduce((s, r) => s + r.totalSavingPaise, 0),
  };
}

// ---------- FORMAT 2: SHG Loan A/c Transaction Chart ----------
export interface Format2LoanRow {
  srNo: number;
  memberId?: string;
  memberNameEn: string;
  memberNameMr: string;
  memberCode: string;
  loanAmountPaise: number;
  principalPaidPaise: number;
  outstandingLoanPaise: number;
  interestPayablePaise: number;
  interestPaidPaise: number;
  interestBalancePaise: number;
  penaltyPaise: number;
  totalPaidPaise: number;
  payMode: string;
  rateOfInterestLabel: string;
}

export interface Format2LoanChart {
  meta: ShgFormatHeaderMeta;
  rows: Format2LoanRow[];
  totals: {
    loanAmountPaise: number;
    principalPaidPaise: number;
    outstandingLoanPaise: number;
    interestPayablePaise: number;
    interestPaidPaise: number;
    interestBalancePaise: number;
    penaltyPaise: number;
    totalPaidPaise: number;
  };
}

export function computeFormat2LoanChart(params: {
  meta: ShgFormatHeaderMeta;
  members: Member[];
  loans: LoanRecord[];
  repayments: LoanRepayment[];
  fromDate?: string;
  toDate?: string;
  padTo20?: boolean;
}): Format2LoanChart {
  const { meta, members, loans, repayments, fromDate, toDate, padTo20 = true } = params;

  const disbursed = loans.filter((l) => l.status === 'active' || l.status === 'overdue' || l.status === 'closed');
  const activeLoanMembers = members.filter((m) => disbursed.some((l) => l.memberId === m.id));

  const rows: Format2LoanRow[] = activeLoanMembers.map((m, idx) => {
    const mLoans = disbursed.filter((l) => l.memberId === m.id);
    const loanIds = new Set(mLoans.map((l) => l.id));
    const mRepays = repayments.filter(
      (r) =>
        loanIds.has(r.loanId) &&
        (!fromDate || r.repaymentDate >= fromDate) &&
        (!toDate || r.repaymentDate <= toDate)
    );

    const loanAmountPaise = mLoans.reduce((s, l) => s + l.principalPaise, 0);
    const outstandingLoanPaise = mLoans.reduce((s, l) => s + l.outstandingPrincipalPaise, 0);
    const principalPaidPaise = Math.max(0, loanAmountPaise - outstandingLoanPaise);

    // Canonical annual rate: recomputing with the entry period would
    // multiply a monthly rate by 12 a second time.
    const interestPayablePaise = mLoans.reduce((s, l) => s + loanInterestPayablePaise(l), 0);
    const interestPaidPaise = mLoans.reduce((s, l) => s + l.totalInterestPaidPaise, 0);
    const interestBalancePaise = Math.max(0, interestPayablePaise - interestPaidPaise);
    const penaltyPaise = mRepays.reduce((s, r) => s + (r.penaltyPaise || 0), 0);
    const totalPaidPaise = principalPaidPaise + interestPaidPaise + penaltyPaise;

    const distinctModes = Array.from(new Set(mRepays.map((r) => r.paymentMode.toUpperCase())));
    const payMode = distinctModes.length > 0 ? distinctModes.join('/') : '-';

    const latestLoan = mLoans[mLoans.length - 1];
    const rateOfInterestLabel = latestLoan ? loanRateLabel(latestLoan) : '-';

    return {
      srNo: idx + 1,
      memberId: m.id,
      memberNameEn: m.fullNameEn,
      memberNameMr: m.fullNameMr,
      memberCode: m.memberCode,
      loanAmountPaise,
      principalPaidPaise,
      outstandingLoanPaise,
      interestPayablePaise,
      interestPaidPaise,
      interestBalancePaise,
      penaltyPaise,
      totalPaidPaise,
      payMode,
      rateOfInterestLabel,
    };
  });

  if (padTo20 && rows.length < 20) {
    for (let i = rows.length; i < 20; i++) {
      rows.push({
        srNo: i + 1,
        memberNameEn: '',
        memberNameMr: '',
        memberCode: '',
        loanAmountPaise: 0,
        principalPaidPaise: 0,
        outstandingLoanPaise: 0,
        interestPayablePaise: 0,
        interestPaidPaise: 0,
        interestBalancePaise: 0,
        penaltyPaise: 0,
        totalPaidPaise: 0,
        payMode: '',
        rateOfInterestLabel: '',
      });
    }
  }

  return {
    meta,
    rows,
    totals: {
      loanAmountPaise: rows.reduce((s, r) => s + r.loanAmountPaise, 0),
      principalPaidPaise: rows.reduce((s, r) => s + r.principalPaidPaise, 0),
      outstandingLoanPaise: rows.reduce((s, r) => s + r.outstandingLoanPaise, 0),
      interestPayablePaise: rows.reduce((s, r) => s + r.interestPayablePaise, 0),
      interestPaidPaise: rows.reduce((s, r) => s + r.interestPaidPaise, 0),
      interestBalancePaise: rows.reduce((s, r) => s + r.interestBalancePaise, 0),
      penaltyPaise: rows.reduce((s, r) => s + r.penaltyPaise, 0),
      totalPaidPaise: rows.reduce((s, r) => s + r.totalPaidPaise, 0),
    },
  };
}

// ---------- FORMAT 3: SHG Member's Individual A/c Ledger ----------
export interface Format3MemberLedgerRow {
  srNo: number;
  date: string;
  monthlySavingPaise: number;
  previousSavingPaise: number;
  totalSavingPaise: number;
  loanIssuedPaise: number;
  principalReceivedPaise: number;
  loanOutstandingPaise: number;
  interestRateLabel: string;
  interestPayablePaise: number;
  interestPaidPaise: number;
  interestBalancePaise: number;
  penaltyPaise: number;
  totalAmountPaidPaise: number;
  monthlySavingRefundPaise: number;
  payMode: string;
}

export interface Format3MemberLedger {
  meta: ShgFormatHeaderMeta;
  rows: Format3MemberLedgerRow[];
  totals: {
    monthlySavingPaise: number;
    closingSavingPaise: number;
    loanIssuedPaise: number;
    principalReceivedPaise: number;
    closingLoanOutstandingPaise: number;
    interestPayablePaise: number;
    interestPaidPaise: number;
    closingInterestBalancePaise: number;
    penaltyPaise: number;
    totalAmountPaidPaise: number;
    monthlySavingRefundPaise: number;
  };
}

export function computeFormat3MemberLedger(params: {
  meta: ShgFormatHeaderMeta;
  member: Member;
  savingsEntries: SavingsEntry[];
  loans: LoanRecord[];
  repayments: LoanRepayment[];
  fromDate?: string;
  toDate?: string;
  padTo18?: boolean;
}): Format3MemberLedger {
  const { meta, member, savingsEntries, loans, repayments, fromDate, toDate, padTo18 = true } = params;

  type RawEvent = {
    date: string;
    order: number;
    savingDepositPaise: number;
    savingRefundPaise: number;
    loanIssuedPaise: number;
    principalReceivedPaise: number;
    interestPayableAddedPaise: number;
    interestPaidPaise: number;
    penaltyPaise: number;
    totalPaidPaise: number;
    interestRateLabel: string;
    payMode: string;
  };

  const events: RawEvent[] = [];

  for (const se of savingsEntries) {
    if (se.memberId !== member.id || se.status !== 'posted') continue;
    events.push({
      date: se.entryDate,
      order: 1,
      savingDepositPaise: se.entryType === 'withdrawal' ? 0 : se.amountPaise,
      savingRefundPaise: se.entryType === 'withdrawal' ? se.amountPaise : 0,
      loanIssuedPaise: 0,
      principalReceivedPaise: 0,
      interestPayableAddedPaise: 0,
      interestPaidPaise: 0,
      penaltyPaise: 0,
      totalPaidPaise: 0,
      interestRateLabel: '-',
      payMode: se.paymentMode.toUpperCase(),
    });
  }

  const mLoans = loans.filter(
    (l) => l.memberId === member.id && (l.status === 'active' || l.status === 'overdue' || l.status === 'closed')
  );
  const loanRateMap = new Map<string, string>();
  for (const ln of mLoans) {
    const rateLbl = loanRateLabel(ln, false);
    loanRateMap.set(ln.id, rateLbl);
    const totalInt = loanInterestPayablePaise(ln);
    events.push({
      date: ln.disbursementDate,
      order: 2,
      savingDepositPaise: 0,
      savingRefundPaise: 0,
      loanIssuedPaise: ln.principalPaise,
      principalReceivedPaise: 0,
      interestPayableAddedPaise: totalInt,
      interestPaidPaise: 0,
      penaltyPaise: 0,
      totalPaidPaise: 0,
      interestRateLabel: rateLbl,
      payMode: 'BANK',
    });
  }

  for (const rep of repayments) {
    if (rep.memberId !== member.id) continue;
    events.push({
      date: rep.repaymentDate,
      order: 3,
      savingDepositPaise: 0,
      savingRefundPaise: 0,
      loanIssuedPaise: 0,
      principalReceivedPaise: rep.principalPaise,
      interestPayableAddedPaise: 0,
      interestPaidPaise: rep.interestPaise,
      penaltyPaise: rep.penaltyPaise || 0,
      totalPaidPaise: rep.totalPaise,
      interestRateLabel: loanRateMap.get(rep.loanId) || '-',
      payMode: rep.paymentMode.toUpperCase(),
    });
  }

  events.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);

  let runningSaving = member.openingSavingsPaise;
  let runningLoanOutstanding = 0;
  let runningIntPayable = 0;
  let runningIntPaid = 0;

  const rows: Format3MemberLedgerRow[] = [];

  for (const ev of events) {
    if (toDate && ev.date > toDate) continue;
    const beforePeriod = Boolean(fromDate && ev.date < fromDate);
    const prevSaving = runningSaving;
    runningSaving = runningSaving + ev.savingDepositPaise - ev.savingRefundPaise;
    runningLoanOutstanding = Math.max(0, runningLoanOutstanding + ev.loanIssuedPaise - ev.principalReceivedPaise);
    runningIntPayable += ev.interestPayableAddedPaise;
    runningIntPaid += ev.interestPaidPaise;
    const intBal = Math.max(0, runningIntPayable - runningIntPaid);

    if (beforePeriod) continue;

    rows.push({
      srNo: rows.length + 1,
      date: ev.date,
      monthlySavingPaise: ev.savingDepositPaise,
      previousSavingPaise: prevSaving,
      totalSavingPaise: runningSaving,
      loanIssuedPaise: ev.loanIssuedPaise,
      principalReceivedPaise: ev.principalReceivedPaise,
      loanOutstandingPaise: runningLoanOutstanding,
      interestRateLabel: ev.interestRateLabel,
      interestPayablePaise: ev.interestPayableAddedPaise,
      interestPaidPaise: ev.interestPaidPaise,
      interestBalancePaise: intBal,
      penaltyPaise: ev.penaltyPaise,
      totalAmountPaidPaise: ev.totalPaidPaise,
      monthlySavingRefundPaise: ev.savingRefundPaise,
      payMode: ev.payMode,
    });
  }

  const displayRows = [...rows];
  if (padTo18 && displayRows.length < 18) {
    for (let i = displayRows.length; i < 18; i++) {
      displayRows.push({
        srNo: i + 1,
        date: '',
        monthlySavingPaise: 0,
        previousSavingPaise: 0,
        totalSavingPaise: 0,
        loanIssuedPaise: 0,
        principalReceivedPaise: 0,
        loanOutstandingPaise: 0,
        interestRateLabel: '',
        interestPayablePaise: 0,
        interestPaidPaise: 0,
        interestBalancePaise: 0,
        penaltyPaise: 0,
        totalAmountPaidPaise: 0,
        monthlySavingRefundPaise: 0,
        payMode: '',
      });
    }
  }

  return {
    meta,
    rows: displayRows,
    totals: {
      monthlySavingPaise: rows.reduce((s, r) => s + r.monthlySavingPaise, 0),
      closingSavingPaise: runningSaving,
      loanIssuedPaise: rows.reduce((s, r) => s + r.loanIssuedPaise, 0),
      principalReceivedPaise: rows.reduce((s, r) => s + r.principalReceivedPaise, 0),
      closingLoanOutstandingPaise: runningLoanOutstanding,
      interestPayablePaise: rows.reduce((s, r) => s + r.interestPayablePaise, 0),
      interestPaidPaise: rows.reduce((s, r) => s + r.interestPaidPaise, 0),
      closingInterestBalancePaise: Math.max(0, runningIntPayable - runningIntPaid),
      penaltyPaise: rows.reduce((s, r) => s + r.penaltyPaise, 0),
      totalAmountPaidPaise: rows.reduce((s, r) => s + r.totalAmountPaidPaise, 0),
      monthlySavingRefundPaise: rows.reduce((s, r) => s + r.monthlySavingRefundPaise, 0),
    },
  };
}

// ---------- FORMATS 4, 5, 6, 7: Official SHG Statements ----------
export interface Format4RowPair {
  srNo: number;
  receiptLabelEn: string;
  receiptLabelMr: string;
  receiptAmountPaise: number;
  paymentLabelEn: string;
  paymentLabelMr: string;
  paymentAmountPaise: number;
}

export interface Format5RowPair {
  srNo: number;
  incomeLabelEn: string;
  incomeLabelMr: string;
  incomeAmountPaise: number;
  expenditureLabelEn: string;
  expenditureLabelMr: string;
  expenditureAmountPaise: number;
}

export interface Format6TrialRow {
  srNo: number;
  accountNameEn: string;
  accountNameMr: string;
  debitPaise: number;
  creditPaise: number;
}

export interface Format7BalanceRow {
  assetLabelEn: string;
  assetLabelMr: string;
  assetAmountPaise: number;
  liabilityLabelEn: string;
  liabilityLabelMr: string;
  liabilityAmountPaise: number;
}

export interface OfficialStatementsBundle {
  format4: {
    meta: ShgFormatHeaderMeta;
    rows: Format4RowPair[];
    totalReceiptsSidePaise: number;
    totalPaymentsSidePaise: number;
    reconciles: boolean;
    /** Bazar trading flows shown on their own row, excluded from SHG heads. */
    bazarReceiptsPaise: number;
    bazarPaymentsPaise: number;
  };
  format5: {
    meta: ShgFormatHeaderMeta;
    rows: Format5RowPair[];
    totalIncomeSidePaise: number;
    totalExpenditureSidePaise: number;
    netProfitPaise: number;
    netLossPaise: number;
  };
  format6: {
    meta: ShgFormatHeaderMeta;
    rows: Format6TrialRow[];
    totalDebitPaise: number;
    totalCreditPaise: number;
    isBalanced: boolean;
  };
  format7: {
    meta: ShgFormatHeaderMeta;
    rows: Format7BalanceRow[];
    totalAssetsPaise: number;
    totalLiabilitiesPaise: number;
    isBalanced: boolean;
  };
}

export function computeOfficialStatementsFormats4To7(params: {
  meta: ShgFormatHeaderMeta;
  accountHeads: AccountHead[];
  transactions: FinancialTransaction[];
  shgs: Shg[];
  clusterId?: string;
  shgId?: string;
  fromDate?: string;
  toDate?: string;
}): OfficialStatementsBundle {
  const { meta, accountHeads, transactions, shgs, clusterId, shgId, fromDate, toDate } = params;

  const filter = {
    clusterId: clusterId || undefined,
    shgId: shgId || undefined,
    shgs,
    fromDate: fromDate || undefined,
    toDate: toDate || undefined,
  };

  const fs = deriveFinancialStatements(accountHeads, transactions, filter);
  // Format 6 is a Trial Balance of CLOSING balances as of toDate, not
  // period movement: omit fromDate so the balance is opening (all
  // postings before fromDate) + movement in the period. Passing
  // fromDate here previously showed movement only and did not tie to
  // the Format 7 Balance Sheet.
  const tb = computeTrialBalance(accountHeads, transactions, { ...filter, fromDate: undefined });
  const pl = fs.incomeAndExpenditure;
  const bs = fs.balanceSheet;

  // Format 4 (SHG Receipts & Payments) must not bury Bazar trading
  // flows inside SHG heads: Bazar vouchers post as type
  // 'expense'/'other_receipt' and are identifiable only by their
  // bazar_* referenceEntityType. Derive R&P separately for non-Bazar
  // and Bazar vouchers, show Bazar as its own clearly-labelled rows,
  // and keep opening/closing cash+bank from ALL vouchers so the
  // statement still reconciles to the GL cash/bank balances.
  const isBazarTx = (tx: FinancialTransaction) =>
    Boolean(tx.referenceEntityType?.startsWith('bazar_'));
  const rp = deriveFinancialStatements(
    accountHeads,
    transactions.filter((tx) => !isBazarTx(tx)),
    filter
  ).receiptsAndPayments;
  const bazarRp = deriveFinancialStatements(
    accountHeads,
    transactions.filter(isBazarTx),
    filter
  ).receiptsAndPayments;
  const bazarReceiptsPaise = bazarRp.totalReceiptsPaise;
  const bazarPaymentsPaise = bazarRp.totalPaymentsPaise;

  // Helpers to pull R&P buckets cleanly
  const rAmt = (code: string) => rp.receipts.find((r) => r.code === code)?.amountPaise || 0;
  const pAmt = (code: string) => rp.payments.find((p) => p.code === code)?.amountPaise || 0;

  // Note: On SHG Receipts & Payment Statement (Format 4):
  // Left (Debit Side - Receipts): Member's Saving, Bank Loan, Member's Loan Interest (or Repayment recovery),
  // Bank Saving Interest, Fixed Deposit (Matured), Other Receipts, plus Opening Cash+Bank + Member Loan Recovery if any.
  // Opening/closing cash+bank are the real GL balances (all vouchers,
  // Bazar included); only the period receipt/payment heads are split.
  const totalRp = fs.receiptsAndPayments;
  const openingCashBank = totalRp.openingCashPaise + totalRp.openingBankPaise;
  const memberLoanPrincipalAndIntRecovery = rAmt('RP-02');
  const dividendPaid = pAmt('PM-07');
  const fdInvested = pAmt('PM-06');
  const savingsRefund = pAmt('PM-02');
  const otherReceiptsExtra = rAmt('RP-05') + memberLoanPrincipalAndIntRecovery;
  const otherReceiptLines = rp.receipts.filter(
    (r) => !['RP-01', 'RP-02', 'RP-03', 'RP-04', 'RP-05', 'RP-06', 'RP-07'].includes(r.code)
  );
  const otherPaymentLines = rp.payments.filter(
    (p) => !['PM-01', 'PM-02', 'PM-03', 'PM-04', 'PM-05', 'PM-06', 'PM-07'].includes(p.code)
  );

  const format4Rows: Format4RowPair[] = [
    {
      srNo: 1,
      receiptLabelEn: "Member's Saving A/c",
      receiptLabelMr: 'सदस्य बचत खाते',
      receiptAmountPaise: rAmt('RP-01'),
      paymentLabelEn: "Member's Loan A/c",
      paymentLabelMr: 'सदस्य कर्ज खाते (वाटप)',
      paymentAmountPaise: pAmt('PM-01'),
    },
    {
      srNo: 2,
      receiptLabelEn: 'Bank Loan A/c',
      receiptLabelMr: 'बँक कर्ज खाते',
      receiptAmountPaise: rAmt('RP-06'),
      paymentLabelEn: 'Bank Loan A/c',
      paymentLabelMr: 'बँक कर्ज परतफेड खाते',
      paymentAmountPaise: pAmt('PM-04'),
    },
    {
      srNo: 3,
      receiptLabelEn: "Member's Loan A/c Interest",
      receiptLabelMr: 'सदस्य कर्ज व्याज खाते',
      receiptAmountPaise: rAmt('RP-03'),
      paymentLabelEn: 'Bank Loan Interest A/c',
      paymentLabelMr: 'बँक कर्ज व्याज खाते',
      paymentAmountPaise: pAmt('PM-05'),
    },
    {
      srNo: 4,
      receiptLabelEn: 'Bank Saving A/c Interest',
      receiptLabelMr: 'बँक बचत व्याज खाते',
      receiptAmountPaise: rAmt('RP-04'),
      paymentLabelEn: 'Expenses A/c',
      paymentLabelMr: 'खर्च खाते',
      paymentAmountPaise: pAmt('PM-03'),
    },
    {
      srNo: 5,
      receiptLabelEn: 'Fixed Deposit',
      receiptLabelMr: 'मुदत ठेव खाते',
      receiptAmountPaise: rAmt('RP-07'),
      paymentLabelEn: 'Bank A/c Closing Balance',
      paymentLabelMr: 'बँक खाते अखेरची शिल्लक',
      paymentAmountPaise: totalRp.closingBankPaise,
    },
    {
      srNo: 6,
      receiptLabelEn: 'Other Receipts A/c (Incl. Loan Recovery)',
      receiptLabelMr: 'इतर जमा व कर्ज वसुली',
      receiptAmountPaise: otherReceiptsExtra,
      paymentLabelEn: 'Cash in Hand',
      paymentLabelMr: 'रोख शिल्लक',
      paymentAmountPaise: totalRp.closingCashPaise,
    },
    {
      srNo: 7,
      receiptLabelEn: 'Opening Cash & Bank Balance',
      receiptLabelMr: 'प्रारंभिक रोख व बँक शिल्लक',
      receiptAmountPaise: openingCashBank,
      paymentLabelEn: 'Savings Refund & Dividend Paid',
      paymentLabelMr: 'बचत परतफेड व लाभांश वाटप',
      paymentAmountPaise: savingsRefund + dividendPaid,
    },
    {
      // Unknown / unmapped receipt & payment types (RP-99 buckets,
      // reversals landing on the opposite side, journal/bank-transfer
      // types with a net cash/bank flow) are never silently dropped:
      // they are bucketed here as Other, named by their actual type.
      srNo: 8,
      receiptLabelEn: otherReceiptLines.length
        ? `Other Receipts (${otherReceiptLines.map((r) => r.nameEn).join(', ')})`
        : 'Other Receipts',
      receiptLabelMr: 'इतर जमा',
      receiptAmountPaise: otherReceiptLines.reduce((s, r) => s + r.amountPaise, 0),
      paymentLabelEn: otherPaymentLines.length
        ? `Fixed Deposit Invested / Other Payments (${otherPaymentLines.map((p) => p.nameEn).join(', ')})`
        : 'Fixed Deposit Invested / Other Payments',
      paymentLabelMr: 'मुदत ठेव गुंतवणूक / इतर शोधन',
      paymentAmountPaise:
        fdInvested + otherPaymentLines.reduce((s, p) => s + p.amountPaise, 0),
    },
    {
      // Bazar trading cash/bank flows, separated from SHG heads above
      // (see isBazarTx). Included in the totals so both sides still
      // reconcile to opening/closing GL cash+bank.
      srNo: 9,
      receiptLabelEn: 'Bazar Trading Receipts (separate from SHG)',
      receiptLabelMr: 'बाजार व्यापार जमा (गटापासून वेगळे)',
      receiptAmountPaise: bazarReceiptsPaise,
      paymentLabelEn: 'Bazar Trading Payments (separate from SHG)',
      paymentLabelMr: 'बाजार व्यापार शोधन (गटापासून वेगळे)',
      paymentAmountPaise: bazarPaymentsPaise,
    },
  ];

  const totalReceiptsSidePaise = format4Rows.reduce((s, r) => s + r.receiptAmountPaise, 0);
  const totalPaymentsSidePaise = format4Rows.reduce((s, r) => s + r.paymentAmountPaise, 0);

  // ---------- Format 5: SHG Profit and Loss Statement ----------
  const incByCode = (code: string) => pl.income.find((i) => i.code === code)?.amountPaise || 0;
  const expTotalPaise = pl.totalExpenditurePaise;
  const memberLoanIntInc = incByCode('4001');
  const bankSavIntInc = incByCode('4003');
  const otherInc = pl.totalIncomePaise - memberLoanIntInc - bankSavIntInc;

  const netProfitPaise = pl.surplusPaise > 0 ? pl.surplusPaise : 0;
  const netLossPaise = pl.surplusPaise < 0 ? Math.abs(pl.surplusPaise) : 0;

  const bankLoanIntExp = pl.expenditure.find((e) => e.code === '5002')?.amountPaise || 0;
  const otherExpPaise = expTotalPaise - bankLoanIntExp;

  const format5Rows: Format5RowPair[] = [
    {
      srNo: 1,
      incomeLabelEn: "Member's Loan A/c Interest",
      incomeLabelMr: 'सदस्य कर्ज व्याज उत्पन्न',
      incomeAmountPaise: memberLoanIntInc,
      expenditureLabelEn: 'Expenditure A/c',
      expenditureLabelMr: 'प्रशासकीय व इतर खर्च खाते',
      expenditureAmountPaise: otherExpPaise,
    },
    {
      srNo: 2,
      incomeLabelEn: 'Bank Saving A/c Interest',
      incomeLabelMr: 'बँक बचत व्याज उत्पन्न',
      incomeAmountPaise: bankSavIntInc,
      expenditureLabelEn: 'Bank Loan Interest A/c',
      expenditureLabelMr: 'बँक कर्ज व्याज खर्च',
      expenditureAmountPaise: bankLoanIntExp,
    },
    {
      srNo: 3,
      incomeLabelEn: 'Other Income',
      incomeLabelMr: 'इतर उत्पन्न',
      incomeAmountPaise: otherInc,
      expenditureLabelEn: '',
      expenditureLabelMr: '',
      expenditureAmountPaise: 0,
    },
    {
      srNo: 4,
      incomeLabelEn: '',
      incomeLabelMr: '',
      incomeAmountPaise: 0,
      expenditureLabelEn: '',
      expenditureLabelMr: '',
      expenditureAmountPaise: 0,
    },
    {
      srNo: 5,
      incomeLabelEn: 'Net Loss',
      incomeLabelMr: 'निव्वळ तोटा',
      incomeAmountPaise: netLossPaise,
      expenditureLabelEn: 'Net Profit',
      expenditureLabelMr: 'निव्वळ नफा',
      expenditureAmountPaise: netProfitPaise,
    },
  ];

  // ---------- Format 6: Trial Balance Sheet ----------
  const tbRow = (code: string) => tb.rows.find((r) => r.accountHead.code === code);
  const drOf = (code: string) => {
    const r = tbRow(code);
    if (!r) return 0;
    return r.accountHead.normalBalance === 'debit' && r.netBalancePaise >= 0
      ? r.netBalancePaise
      : r.accountHead.normalBalance === 'credit' && r.netBalancePaise < 0
        ? Math.abs(r.netBalancePaise)
        : 0;
  };
  const crOf = (code: string) => {
    const r = tbRow(code);
    if (!r) return 0;
    return r.accountHead.normalBalance === 'credit' && r.netBalancePaise >= 0
      ? r.netBalancePaise
      : r.accountHead.normalBalance === 'debit' && r.netBalancePaise < 0
        ? Math.abs(r.netBalancePaise)
        : 0;
  };

  const mappedCodes = new Set(['2001', '1004', '2002', '4001', '4003', '5002', '1003', '4002', '5001', '1002', '1001']);
  const extraTbRows = tb.rows.filter((r) => !mappedCodes.has(r.accountHead.code) && r.netBalancePaise !== 0);
  const extraDr = extraTbRows.reduce(
    (s, r) =>
      s +
      (r.accountHead.normalBalance === 'debit' && r.netBalancePaise > 0
        ? r.netBalancePaise
        : r.accountHead.normalBalance === 'credit' && r.netBalancePaise < 0
          ? Math.abs(r.netBalancePaise)
          : 0),
    0
  );
  const extraCr = extraTbRows.reduce(
    (s, r) =>
      s +
      (r.accountHead.normalBalance === 'credit' && r.netBalancePaise > 0
        ? r.netBalancePaise
        : r.accountHead.normalBalance === 'debit' && r.netBalancePaise < 0
          ? Math.abs(r.netBalancePaise)
          : 0),
    0
  );

  const format6Rows: Format6TrialRow[] = [
    { srNo: 1, accountNameEn: "Member's Saving A/c", accountNameMr: 'सदस्य बचत खाते', debitPaise: drOf('2001'), creditPaise: crOf('2001') },
    { srNo: 2, accountNameEn: "Member's Loan A/c", accountNameMr: 'सदस्य कर्ज खाते', debitPaise: drOf('1004'), creditPaise: crOf('1004') },
    { srNo: 3, accountNameEn: 'Bank Loan A/c', accountNameMr: 'बँक कर्ज खाते', debitPaise: drOf('2002'), creditPaise: crOf('2002') },
    { srNo: 4, accountNameEn: "Member's Loan Interest A/c", accountNameMr: 'सदस्य कर्ज व्याज खाते', debitPaise: drOf('4001'), creditPaise: crOf('4001') },
    // Row 5 displays zero here while Row 11 carries the exact 1002 Closing Balance so Trial Balance Debit == Credit without double-counting Bank.
    { srNo: 5, accountNameEn: 'Bank A/c Saving A/c (Ref Row 11 Closing)', accountNameMr: 'बँक बचत खाते (तपशील क्र. ११ पहा)', debitPaise: 0, creditPaise: 0 },
    { srNo: 6, accountNameEn: 'Bank Saving Interest A/c', accountNameMr: 'बँक बचत व्याज खाते', debitPaise: drOf('4003'), creditPaise: crOf('4003') },
    { srNo: 7, accountNameEn: 'Bank Loan Interest A/c', accountNameMr: 'बँक कर्ज व्याज खाते', debitPaise: drOf('5002'), creditPaise: crOf('5002') },
    { srNo: 8, accountNameEn: 'Fixed Deposit A/c', accountNameMr: 'मुदत ठेव खाते', debitPaise: drOf('1003'), creditPaise: crOf('1003') },
    { srNo: 9, accountNameEn: 'Other Receipts A/c', accountNameMr: 'इतर जमा खाते', debitPaise: drOf('4002'), creditPaise: crOf('4002') },
    { srNo: 10, accountNameEn: 'Expenditure A/c', accountNameMr: 'खर्च खाते', debitPaise: drOf('5001'), creditPaise: crOf('5001') },
    { srNo: 11, accountNameEn: 'Bank Saving A/c Closing Balance', accountNameMr: 'बँक बचत खाते अखेरची शिल्लक', debitPaise: drOf('1002'), creditPaise: crOf('1002') },
    { srNo: 12, accountNameEn: 'Cash in Hand', accountNameMr: 'रोख शिल्लक', debitPaise: drOf('1001'), creditPaise: crOf('1001') },
    {
      srNo: 13,
      accountNameEn:
        extraTbRows.length > 0
          ? `Other Accounts (${extraTbRows.map((r) => r.accountHead.code).join(', ')})`
          : 'Dividend / Reserve / Other Accounts',
      accountNameMr: 'लाभांश / राखीव निधी / इतर खाती',
      debitPaise: extraDr,
      creditPaise: extraCr,
    },
  ];

  const f6Dr = format6Rows.reduce((s, r) => s + r.debitPaise, 0);
  const f6Cr = format6Rows.reduce((s, r) => s + r.creditPaise, 0);

  // ---------- Format 7: Balance Sheet ----------
  const bsAsset = (code: string) => bs.assets.find((a) => a.code === code)?.amountPaise || 0;
  const bsLiab = (code: string) => bs.liabilitiesAndEquity.find((l) => l.code === code)?.amountPaise || 0;

  const extraAssetsPaise = bs.assets
    .filter((a) => !['1004', '1002', '1001'].includes(a.code))
    .reduce((s, a) => s + a.amountPaise, 0);
  const extraLiabEquityPaise = bs.liabilitiesAndEquity
    .filter((l) => !['2001', '2002', '2004', '3999'].includes(l.code))
    .reduce((s, l) => s + l.amountPaise, 0);

  const bsSurplusSigned = bs.liabilitiesAndEquity.find((l) => l.code === '3999')?.amountPaise || 0;
  const bsProfitPaise = bsSurplusSigned > 0 ? bsSurplusSigned : 0;
  const bsLossPaise = bsSurplusSigned < 0 ? Math.abs(bsSurplusSigned) : 0;

  const format7Rows: Format7BalanceRow[] = [
    {
      assetLabelEn: "Member's Loan",
      assetLabelMr: 'सदस्य कर्ज येणे',
      assetAmountPaise: bsAsset('1004'),
      liabilityLabelEn: "Member's Saving",
      liabilityLabelMr: 'सदस्य बचत देणे',
      liabilityAmountPaise: bsLiab('2001'),
    },
    {
      assetLabelEn: 'Bank Saving A/c',
      assetLabelMr: 'बँक बचत खाते शिल्लक',
      assetAmountPaise: bsAsset('1002'),
      liabilityLabelEn: 'Bank Loan',
      liabilityLabelMr: 'बँक कर्ज देणे',
      liabilityAmountPaise: bsLiab('2002'),
    },
    {
      assetLabelEn: 'Cash in Hand',
      assetLabelMr: 'रोख शिल्लक',
      assetAmountPaise: bsAsset('1001'),
      liabilityLabelEn: 'Dividend A/c',
      liabilityLabelMr: 'लाभांश खाते',
      liabilityAmountPaise: bsLiab('2004'),
    },
    {
      assetLabelEn: 'Loss',
      assetLabelMr: 'निव्वळ तोटा',
      assetAmountPaise: bsLossPaise,
      liabilityLabelEn: 'Profit',
      liabilityLabelMr: 'निव्वळ नफा',
      liabilityAmountPaise: bsProfitPaise,
    },
    {
      assetLabelEn: 'Fixed Deposits & Other Assets',
      assetLabelMr: 'मुदत ठेवी व इतर मालमत्ता',
      assetAmountPaise: extraAssetsPaise,
      liabilityLabelEn: 'Reserve Fund & Other Liabilities',
      liabilityLabelMr: 'राखीव निधी व इतर देणी',
      liabilityAmountPaise: extraLiabEquityPaise,
    },
  ];

  const totalAssetsPaise = format7Rows.reduce((s, r) => s + r.assetAmountPaise, 0);
  const totalLiabilitiesPaise = format7Rows.reduce((s, r) => s + r.liabilityAmountPaise, 0);

  return {
    format4: {
      meta,
      rows: format4Rows,
      totalReceiptsSidePaise,
      totalPaymentsSidePaise,
      reconciles: totalReceiptsSidePaise === totalPaymentsSidePaise,
      bazarReceiptsPaise,
      bazarPaymentsPaise,
    },
    format5: {
      meta,
      rows: format5Rows,
      totalIncomeSidePaise: pl.totalIncomePaise + netLossPaise,
      totalExpenditureSidePaise: expTotalPaise + netProfitPaise,
      netProfitPaise,
      netLossPaise,
    },
    format6: {
      meta,
      rows: format6Rows,
      totalDebitPaise: f6Dr,
      totalCreditPaise: f6Cr,
      isBalanced: f6Dr === f6Cr,
    },
    format7: {
      meta,
      rows: format7Rows,
      totalAssetsPaise,
      totalLiabilitiesPaise,
      isBalanced: totalAssetsPaise === totalLiabilitiesPaise,
    },
  };
}
