import React, { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import {
  computeFormat1SavingChart,
  computeFormat2LoanChart,
  computeFormat3MemberLedger,
  computeOfficialStatementsFormats4To7,
  type ShgFormatHeaderMeta,
} from '../../domain/shgFormatsEngine';
import { FY_MONTHS, formatCurrency, formatDate } from '../../domain/money';
import type {
  AccountHead,
  Cluster,
  FinancialTransaction,
  LoanRecord,
  LoanRepayment,
  Member,
  SavingsEntry,
  Shg,
} from '../../domain/types';
import { exportToCsv, exportToExcel } from '../../services/exportUtils';
import { Badge, Button, Card } from '../ui';

export type OfficialFormatNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7;

interface OfficialShgFormatsViewProps {
  orgNameEn: string;
  orgNameMr: string;
  clusters: Cluster[];
  shgs: Shg[];
  members: Member[];
  savingsEntries: SavingsEntry[];
  loans: LoanRecord[];
  repayments: LoanRepayment[];
  accounts: AccountHead[];
  transactions: FinancialTransaction[];
  selectedClusterId: string;
  selectedShgId: string;
  selectedMemberId: string;
  onSelectShg: (id: string) => void;
  onSelectMember: (id: string) => void;
  financialYear: string;
  fromDate: string;
  toDate: string;
  language: 'en' | 'mr';
  bilingual: boolean;
  /** Export permission for the viewer's role; defaults to allowed for
   *  standalone use, ReportsPage always passes the real check. */
  canExport?: boolean;
  onExportDenied?: () => void;
}

const FORMAT_CATALOG: { id: OfficialFormatNumber; titleEn: string; titleMr: string; subtitle: string }[] = [
  { id: 1, titleEn: 'Format 1: SHG Monthly Saving Chart', titleMr: 'नमुना १: मासिक बचत तक्ता', subtitle: '(For Accounting) • 12 Months + Prev Year' },
  { id: 2, titleEn: 'Format 2: SHG Loan A/c Transaction Chart', titleMr: 'नमुना २: गट कर्ज खाते व्यवहार तक्ता', subtitle: '(For Accounting) • Principal, Interest & Penalty' },
  { id: 3, titleEn: "Format 3: SHG Member's Individual A/c Ledger", titleMr: 'नमुना ३: सदस्याची वैयक्तिक खातेवही', subtitle: 'Savings + Loan + Interest + Refund Running Ledger' },
  { id: 4, titleEn: 'Format 4: SHG Receipts & Payment Statement', titleMr: 'नमुना ४: गट प्राप्ती व शोधन पत्रक', subtitle: 'Debit (Receipts) & Credit (Payments + Closing Cash/Bank)' },
  { id: 5, titleEn: 'Format 5: SHG Profit and Loss Statement', titleMr: 'नमुना ५: गट नफा व तोटा पत्रक', subtitle: 'Income vs Expenditure with Net Profit / Net Loss' },
  { id: 6, titleEn: 'Format 6: Trial Balance Sheet', titleMr: 'नमुना ६: तेरीज पत्रक (Trial Balance)', subtitle: '13-Row Account Ledger Debit / Credit Check' },
  { id: 7, titleEn: 'Format 7: Balance Sheet', titleMr: 'नमुना ७: ताळेबंद (Balance Sheet)', subtitle: 'Assets vs Liabilities + Profit / Loss' },
];

export const OfficialShgFormatsView: React.FC<OfficialShgFormatsViewProps> = ({
  orgNameEn,
  orgNameMr,
  clusters,
  shgs,
  members,
  savingsEntries,
  loans,
  repayments,
  accounts,
  transactions,
  selectedClusterId,
  selectedShgId,
  selectedMemberId,
  onSelectShg,
  onSelectMember,
  financialYear,
  fromDate,
  toDate,
  language,
  bilingual,
  canExport = true,
  onExportDenied,
}) => {
  const [activeFormat, setActiveFormat] = useState<OfficialFormatNumber>(1);
  const [printAll, setPrintAll] = useState(false);
  const [compactRegister, setCompactRegister] = useState(true);

  const activeShg = shgs.find((s) => s.id === selectedShgId);
  const activeCluster =
    clusters.find((c) => c.id === (activeShg?.clusterId || selectedClusterId)) ||
    (clusters.length === 1 ? clusters[0] : undefined);

  const scopedShgMembers = useMemo(
    () => (activeShg ? members.filter((m) => m.shgId === activeShg.id) : members),
    [members, activeShg]
  );

  const activeMember =
    scopedShgMembers.find((m) => m.id === selectedMemberId) || scopedShgMembers[0] || members[0];

  const scopedLoans = useMemo(
    () => (activeShg ? loans.filter((l) => l.shgId === activeShg.id) : loans),
    [loans, activeShg]
  );

  const scopedRepayments = useMemo(
    () => (activeShg ? repayments.filter((r) => r.shgId === activeShg.id) : repayments),
    [repayments, activeShg]
  );

  const scopedSavings = useMemo(
    () => (activeShg ? savingsEntries.filter((s) => s.shgId === activeShg.id) : savingsEntries),
    [savingsEntries, activeShg]
  );

  const meta: ShgFormatHeaderMeta = useMemo(
    () => ({
      shgNameEn: activeShg ? activeShg.nameEn : `${orgNameEn} (All SHGs)`,
      shgNameMr: activeShg ? activeShg.nameMr : `${orgNameMr} (सर्व गट)`,
      shgCode: activeShg?.code || 'ALL',
      clusterCode: activeCluster?.code || 'ALL',
      clusterNameEn: activeCluster?.nameEn || 'All Clusters',
      memberNameEn: activeMember?.fullNameEn,
      memberNameMr: activeMember?.fullNameMr,
      memberCode: activeMember?.memberCode,
      financialYear,
      fromDate,
      toDate,
    }),
    [activeShg, activeCluster, activeMember, orgNameEn, orgNameMr, financialYear, fromDate, toDate]
  );

  const format1 = useMemo(
    () =>
      computeFormat1SavingChart({
        meta,
        members: scopedShgMembers,
        shgs,
        clusters,
        savingsEntries: scopedSavings,
        financialYear,
        padTo20: compactRegister,
      }),
    [meta, scopedShgMembers, shgs, clusters, scopedSavings, financialYear, compactRegister]
  );

  const format2 = useMemo(
    () =>
      computeFormat2LoanChart({
        meta,
        members: scopedShgMembers,
        loans: scopedLoans,
        repayments: scopedRepayments,
        fromDate,
        toDate,
        padTo20: compactRegister,
      }),
    [meta, scopedShgMembers, scopedLoans, scopedRepayments, fromDate, toDate, compactRegister]
  );

  const format3 = useMemo(
    () =>
      activeMember
        ? computeFormat3MemberLedger({
            meta,
            member: activeMember,
            savingsEntries,
            loans,
            repayments,
            fromDate,
            toDate,
            padTo18: compactRegister,
          })
        : null,
    [meta, activeMember, savingsEntries, loans, repayments, fromDate, toDate, compactRegister]
  );

  const formats4to7 = useMemo(
    () =>
      computeOfficialStatementsFormats4To7({
        meta,
        accountHeads: accounts,
        transactions,
        shgs,
        clusterId: activeShg ? activeShg.clusterId : selectedClusterId || undefined,
        shgId: activeShg?.id,
        fromDate,
        toDate,
      }),
    [meta, accounts, transactions, shgs, activeShg, selectedClusterId, fromDate, toDate]
  );

  const lbl = (en: string, mr: string) => (bilingual ? `${en} / ${mr}` : language === 'mr' ? mr : en);
  const fmtAmt = (paise: number, blankIfZero = false) =>
    blankIfZero && paise === 0 ? '' : (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const renderFormatHeaderBar = (formatLabel: string, titleEn: string, titleMr: string, forAccounting = false, includeMember = false) => (
    <div className="mb-3">
      <div className="flex items-start justify-between">
        <div className="w-24" />
        <div className="text-center flex-1">
          <h3 className="text-base sm:text-lg font-bold text-navy-900">
            {language === 'mr' ? titleMr : titleEn}
          </h3>
          {bilingual && <p className="text-[11px] text-slate-500">{language === 'mr' ? titleEn : titleMr}</p>}
          {forAccounting && <p className="text-xs text-slate-600 font-medium">(For Accounting)</p>}
        </div>
        <div className="w-24 text-right text-xs font-semibold text-navy-800">({formatLabel})</div>
      </div>

      <div className="mt-2.5 bg-navy-50/70 border border-surface-border rounded-lg px-3 py-2 text-xs grid grid-cols-1 sm:grid-cols-3 gap-2">
        {includeMember && (
          <>
            <div className="sm:col-span-2">
              <span className="font-semibold text-navy-900">Name of Member: </span>
              <span>{meta.memberNameEn || '-'} {meta.memberNameMr ? `(${meta.memberNameMr})` : ''}</span>
            </div>
            <div>
              <span className="font-semibold text-navy-900">Member ID: </span>
              <span className="font-mono">{meta.memberCode || '-'}</span>
            </div>
          </>
        )}
        <div>
          <span className="font-semibold text-navy-900">Name of SHG: </span>
          <span>{language === 'mr' ? meta.shgNameMr : meta.shgNameEn}</span>
        </div>
        <div>
          <span className="font-semibold text-navy-900">SHG ID: </span>
          <span className="font-mono">{meta.shgCode}</span>
        </div>
        <div>
          <span className="font-semibold text-navy-900">Cluster ID: </span>
          <span className="font-mono">{meta.clusterCode}</span>
        </div>
      </div>
    </div>
  );

  const renderSignatures = () => (
    <div className="grid grid-cols-3 gap-6 pt-10 pb-2 text-center text-xs text-navy-900">
      <div className="border-t border-slate-500 pt-1.5 font-semibold">
        {lbl('President', 'अध्यक्ष')}
      </div>
      <div className="border-t border-slate-500 pt-1.5 font-semibold">
        {lbl('Secretary', 'सचिव')}
      </div>
      <div className="border-t border-slate-500 pt-1.5 font-semibold">
        {lbl('Treasurer', 'खजिनदार')}
      </div>
    </div>
  );

  const exportFormat = (fmt: OfficialFormatNumber, asExcel: boolean) => {
    if (!canExport) {
      onExportDenied?.();
      return;
    }
    const save = (fileBase: string, title: string, headers: string[], rows: (string | number)[][], footer?: (string | number)[]) => {
      if (asExcel) exportToExcel(`${fileBase}.xls`, title, headers, rows, footer);
      else exportToCsv(`${fileBase}.csv`, headers, rows);
    };

    if (fmt === 1) {
      const headers = [
        'S.No.', "Member's Name", 'SHG Member ID', 'SHG ID', 'Cluster ID',
        ...FY_MONTHS.map((m, idx) => `${idx + 1} (${m.labelEn})`),
        'Current Year Saving', 'Previous Year Saving', 'Total Saving',
      ];
      const rows = format1.rows
        .filter((r) => r.memberCode)
        .map((r) => [
          r.srNo, r.memberNameEn, r.memberCode, r.shgCode, r.clusterCode,
          ...Array.from({ length: 12 }, (_, idx) => r.monthlyAmountsPaise[idx + 1] / 100),
          r.currentYearSavingPaise / 100, r.previousYearSavingPaise / 100, r.totalSavingPaise / 100,
        ]);
      const footer = [
        'Total', '', '', '', '',
        ...Array.from({ length: 12 }, (_, idx) => format1.columnTotalsPaise[idx + 1] / 100),
        format1.totalCurrentYearPaise / 100, format1.totalPreviousYearPaise / 100, format1.grandTotalSavingPaise / 100,
      ];
      save('Format_1_SHG_Monthly_Saving_Chart', `Format 1 - ${meta.shgNameEn}`, headers, rows, footer);
    } else if (fmt === 2) {
      const headers = [
        'S.No.', "Member's Name", 'Member ID', 'Loan Amount', 'Principal Amount',
        'Outstanding Loan Amt.', 'Interest Payable', 'Int. Paid', 'Int. Balance',
        'Penalty Amt.', 'Total Paid Amt.', 'Pay Mode Cash / UPI', 'Rate of Int.',
      ];
      const rows = format2.rows
        .filter((r) => r.memberCode)
        .map((r) => [
          r.srNo, r.memberNameEn, r.memberCode, r.loanAmountPaise / 100, r.principalPaidPaise / 100,
          r.outstandingLoanPaise / 100, r.interestPayablePaise / 100, r.interestPaidPaise / 100,
          r.interestBalancePaise / 100, r.penaltyPaise / 100, r.totalPaidPaise / 100,
          r.payMode, r.rateOfInterestLabel,
        ]);
      const footer = [
        'Total', '', '', format2.totals.loanAmountPaise / 100, format2.totals.principalPaidPaise / 100,
        format2.totals.outstandingLoanPaise / 100, format2.totals.interestPayablePaise / 100,
        format2.totals.interestPaidPaise / 100, format2.totals.interestBalancePaise / 100,
        format2.totals.penaltyPaise / 100, format2.totals.totalPaidPaise / 100, '', '',
      ];
      save('Format_2_SHG_Loan_Transaction_Chart', `Format 2 - ${meta.shgNameEn}`, headers, rows, footer);
    } else if (fmt === 3 && format3) {
      const headers = [
        'S.No.', 'Date', 'Monthly Saving', 'Previous Saving Amount', 'Total Saving Amount',
        'Loan A/c (Issued)', 'Principal Amount (Received)', 'Loan Outstanding', 'Interest Rate',
        'Interest Payable', 'Interest Paid', 'Interest Balance', 'Penalty Amount',
        'Total Amount Paid', 'Monthly Saving Refund', 'Pay Mode Cash/UPI',
      ];
      const rows = format3.rows
        .filter((r) => r.date)
        .map((r) => [
          r.srNo, r.date, r.monthlySavingPaise / 100, r.previousSavingPaise / 100, r.totalSavingPaise / 100,
          r.loanIssuedPaise / 100, r.principalReceivedPaise / 100, r.loanOutstandingPaise / 100,
          r.interestRateLabel, r.interestPayablePaise / 100, r.interestPaidPaise / 100,
          r.interestBalancePaise / 100, r.penaltyPaise / 100, r.totalAmountPaidPaise / 100,
          r.monthlySavingRefundPaise / 100, r.payMode,
        ]);
      save(`Format_3_Member_Ledger_${meta.memberCode || 'member'}`, `Format 3 - ${meta.memberNameEn}`, headers, rows);
    } else if (fmt === 4) {
      const headers = ['S.No.', 'Receipts (Debit Side)', 'Amount', 'S.No.', 'Payments (Credit Side)', 'Amount'];
      const rows = formats4to7.format4.rows.map((r) => [
        r.srNo, r.receiptLabelEn, r.receiptAmountPaise / 100, r.srNo, r.paymentLabelEn, r.paymentAmountPaise / 100,
      ]);
      const footer = ['Total', '', formats4to7.format4.totalReceiptsSidePaise / 100, '', 'Total', formats4to7.format4.totalPaymentsSidePaise / 100];
      save('Format_4_SHG_Receipts_Payment', `Format 4 - ${meta.shgNameEn}`, headers, rows, footer);
    } else if (fmt === 5) {
      const headers = ['S.No.', 'Income Particular', 'Amount', 'S.No.', 'Expenditure Particular', 'Amount'];
      const rows = formats4to7.format5.rows.map((r) => [
        r.srNo, r.incomeLabelEn, r.incomeAmountPaise / 100, r.srNo, r.expenditureLabelEn, r.expenditureAmountPaise / 100,
      ]);
      const footer = ['Total', '', formats4to7.format5.totalIncomeSidePaise / 100, '', 'Total', formats4to7.format5.totalExpenditureSidePaise / 100];
      save('Format_5_SHG_Profit_Loss', `Format 5 - ${meta.shgNameEn}`, headers, rows, footer);
    } else if (fmt === 6) {
      const headers = ['S.No.', 'Particular Accounts', 'Debit', 'Credit'];
      const rows = formats4to7.format6.rows.map((r) => [r.srNo, r.accountNameEn, r.debitPaise / 100, r.creditPaise / 100]);
      const footer = ['Total', '', formats4to7.format6.totalDebitPaise / 100, formats4to7.format6.totalCreditPaise / 100];
      save('Format_6_Trial_Balance_Sheet', `Format 6 - ${meta.shgNameEn}`, headers, rows, footer);
    } else if (fmt === 7) {
      const headers = ['Asset', 'Amount', 'Liability', 'Amount'];
      const rows = formats4to7.format7.rows.map((r) => [r.assetLabelEn, r.assetAmountPaise / 100, r.liabilityLabelEn, r.liabilityAmountPaise / 100]);
      const footer = ['Total Assets', formats4to7.format7.totalAssetsPaise / 100, 'Total Liabilities', formats4to7.format7.totalLiabilitiesPaise / 100];
      save('Format_7_Balance_Sheet', `Format 7 - ${meta.shgNameEn}`, headers, rows, footer);
    }
  };

  const showFmt = (n: OfficialFormatNumber) => printAll || activeFormat === n;

  return (
    <div className="space-y-4">
      {/* Selector & Toolbar */}
      <Card
        title={lbl('Official SHG Register & Statement Formats (1–7)', 'अधिकृत बचत गट नोंदवही व आर्थिक पत्रक नमुने (१–७)')}
        subtitle={`Derived live from posted ERP ledger & register records • Financial Year ${financialYear}`}
        className="no-print"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs bg-white border border-surface-border rounded-lg px-2.5 py-1.5">
              <input type="checkbox" checked={compactRegister} onChange={(e) => setCompactRegister(e.target.checked)} />
              <span>20/18-Row Print Layout</span>
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs bg-white border border-surface-border rounded-lg px-2.5 py-1.5">
              <input type="checkbox" checked={printAll} onChange={(e) => setPrintAll(e.target.checked)} />
              <span>Show All 7 Together</span>
            </label>
            <Button size="sm" variant="outline" onClick={() => exportFormat(activeFormat, false)}>
              <Download className="w-3.5 h-3.5" /> CSV
            </Button>
            <Button size="sm" variant="outline" onClick={() => exportFormat(activeFormat, true)}>
              <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
            </Button>
            <Button size="sm" onClick={() => window.print()}>
              <Printer className="w-3.5 h-3.5" /> Print / PDF
            </Button>
          </div>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 mb-3">
          {FORMAT_CATALOG.map((f) => {
            const selected = !printAll && activeFormat === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setPrintAll(false);
                  setActiveFormat(f.id);
                }}
                className={`p-2.5 rounded-lg border text-left transition-colors ${
                  selected
                    ? 'bg-navy-800 text-white border-navy-800'
                    : 'bg-surface-muted/60 hover:bg-navy-50 text-navy-900 border-surface-border'
                }`}
              >
                <div className="text-xs font-bold leading-snug">
                  {language === 'mr' ? f.titleMr : f.titleEn}
                </div>
                <div className={`text-[10px] mt-0.5 ${selected ? 'text-navy-200' : 'text-slate-500'}`}>
                  {f.subtitle}
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-surface-border text-xs">
          <div className="flex items-center gap-2">
            <span className="font-medium text-slate-600">SHG Scope:</span>
            <select
              className="rounded-lg border border-surface-border px-2.5 py-1.5 bg-white text-navy-900"
              value={selectedShgId}
              onChange={(e) => onSelectShg(e.target.value)}
            >
              <option value="">All Authorized SHGs (Consolidated)</option>
              {shgs.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} — {language === 'mr' ? s.nameMr : s.nameEn}
                </option>
              ))}
            </select>
          </div>
          {(showFmt(3)) && (
            <div className="flex items-center gap-2">
              <span className="font-medium text-slate-600">Member (Format 3):</span>
              <select
                className="rounded-lg border border-surface-border px-2.5 py-1.5 bg-white text-navy-900"
                value={activeMember?.id || ''}
                onChange={(e) => onSelectMember(e.target.value)}
              >
                {scopedShgMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.memberCode} — {language === 'mr' ? m.fullNameMr : m.fullNameEn}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </Card>

      {/* FORMAT 1 */}
      {showFmt(1) && (
        <Card>
          {renderFormatHeaderBar('Format - 1', 'SHG Monthly Saving Chart', 'बचत गट मासिक बचत तक्ता', true)}
          <div className="overflow-x-auto border border-slate-400 rounded">
            <table className="w-full text-[11px] border-collapse">
              <thead className="bg-navy-900 text-white">
                <tr>
                  <th rowSpan={2} className="border border-navy-700 px-1.5 py-1.5 text-center">S.No.</th>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-1.5 text-left min-w-[140px]">Member&apos;s Name</th>
                  <th rowSpan={2} className="border border-navy-700 px-1.5 py-1.5 text-left">SHG Member ID</th>
                  <th rowSpan={2} className="border border-navy-700 px-1.5 py-1.5 text-left">SHG ID</th>
                  <th rowSpan={2} className="border border-navy-700 px-1.5 py-1.5 text-left">Cluster ID</th>
                  <th colSpan={12} className="border border-navy-700 px-2 py-1 text-center">Monthly Saving Amount / A/c (FY {financialYear})</th>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-1.5 text-right">Current Year Saving</th>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-1.5 text-right">Previous Year Saving</th>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-1.5 text-right">Total Saving</th>
                </tr>
                <tr>
                  {FY_MONTHS.map((fm, idx) => (
                    <th key={fm.month} className="border border-navy-700 px-1 py-1 text-center min-w-[44px]" title={fm.labelEn}>
                      {idx + 1}
                      <div className="text-[9px] font-normal text-navy-200">{fm.labelEn}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {format1.rows.map((r) => (
                  <tr key={r.srNo} className={r.memberCode ? 'hover:bg-navy-50/40' : 'text-slate-400'}>
                    <td className="border border-slate-300 px-1.5 py-1 text-center tabular-nums">{r.srNo}</td>
                    <td className="border border-slate-300 px-2 py-1 font-medium text-navy-900">
                      {r.memberCode ? (language === 'mr' ? r.memberNameMr : r.memberNameEn) : ''}
                    </td>
                    <td className="border border-slate-300 px-1.5 py-1 font-mono text-[10px]">{r.memberCode}</td>
                    <td className="border border-slate-300 px-1.5 py-1 font-mono text-[10px]">{r.shgCode}</td>
                    <td className="border border-slate-300 px-1.5 py-1 font-mono text-[10px]">{r.clusterCode}</td>
                    {Array.from({ length: 12 }, (_, idx) => {
                      const val = r.monthlyAmountsPaise[idx + 1] || 0;
                      return (
                        <td key={idx} className="border border-slate-300 px-1 py-1 text-right tabular-nums">
                          {r.memberCode && val !== 0 ? (val / 100).toLocaleString('en-IN') : ''}
                        </td>
                      );
                    })}
                    <td className="border border-slate-300 px-2 py-1 text-right tabular-nums font-semibold">
                      {r.memberCode ? fmtAmt(r.currentYearSavingPaise) : ''}
                    </td>
                    <td className="border border-slate-300 px-2 py-1 text-right tabular-nums">
                      {r.memberCode ? fmtAmt(r.previousYearSavingPaise) : ''}
                    </td>
                    <td className="border border-slate-300 px-2 py-1 text-right tabular-nums font-bold text-navy-900">
                      {r.memberCode ? fmtAmt(r.totalSavingPaise) : ''}
                    </td>
                  </tr>
                ))}
                <tr className="bg-navy-100 font-bold text-navy-950">
                  <td colSpan={5} className="border border-slate-400 px-2 py-1.5 text-right">Total</td>
                  {Array.from({ length: 12 }, (_, idx) => (
                    <td key={idx} className="border border-slate-400 px-1 py-1.5 text-right tabular-nums">
                      {(format1.columnTotalsPaise[idx + 1] / 100).toLocaleString('en-IN')}
                    </td>
                  ))}
                  <td className="border border-slate-400 px-2 py-1.5 text-right tabular-nums">{fmtAmt(format1.totalCurrentYearPaise)}</td>
                  <td className="border border-slate-400 px-2 py-1.5 text-right tabular-nums">{fmtAmt(format1.totalPreviousYearPaise)}</td>
                  <td className="border border-slate-400 px-2 py-1.5 text-right tabular-nums">{fmtAmt(format1.grandTotalSavingPaise)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* FORMAT 2 */}
      {showFmt(2) && (
        <Card>
          {renderFormatHeaderBar('Format - 2', 'SHG Loan A/c Transaction Chart', 'बचत गट कर्ज खाते व्यवहार तक्ता', true)}
          <div className="overflow-x-auto border border-slate-400 rounded">
            <table className="w-full text-[11px] border-collapse">
              <thead className="bg-navy-900 text-white">
                <tr>
                  <th className="border border-navy-700 px-1.5 py-2 text-center">S.No.</th>
                  <th className="border border-navy-700 px-2 py-2 text-left min-w-[140px]">Member&apos;s Name</th>
                  <th className="border border-navy-700 px-1.5 py-2 text-left">Member ID</th>
                  <th className="border border-navy-700 px-2 py-2 text-right">Loan Amount</th>
                  <th className="border border-navy-700 px-2 py-2 text-right">Principal Amount</th>
                  <th className="border border-navy-700 px-2 py-2 text-right">Outstanding Loan Amt.</th>
                  <th className="border border-navy-700 px-2 py-2 text-right">Interest Payable</th>
                  <th className="border border-navy-700 px-2 py-2 text-right">Int. Paid</th>
                  <th className="border border-navy-700 px-2 py-2 text-right">Int. Balance</th>
                  <th className="border border-navy-700 px-2 py-2 text-right">Penalty Amt.</th>
                  <th className="border border-navy-700 px-2 py-2 text-right">Total Paid Amt.</th>
                  <th className="border border-navy-700 px-2 py-2 text-center">Pay Mode Cash / UPI</th>
                  <th className="border border-navy-700 px-2 py-2 text-center">Rate of Int.</th>
                </tr>
              </thead>
              <tbody>
                {format2.rows.map((r) => (
                  <tr key={r.srNo} className={r.memberCode ? 'hover:bg-navy-50/40' : ''}>
                    <td className="border border-slate-300 px-1.5 py-1.5 text-center tabular-nums">{r.srNo}</td>
                    <td className="border border-slate-300 px-2 py-1.5 font-medium text-navy-900">
                      {r.memberCode ? (language === 'mr' ? r.memberNameMr : r.memberNameEn) : ''}
                    </td>
                    <td className="border border-slate-300 px-1.5 py-1.5 font-mono text-[10px]">{r.memberCode}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{r.memberCode ? fmtAmt(r.loanAmountPaise) : ''}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums text-emerald-700">{r.memberCode ? fmtAmt(r.principalPaidPaise) : ''}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums font-semibold text-amber-800">{r.memberCode ? fmtAmt(r.outstandingLoanPaise) : ''}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{r.memberCode ? fmtAmt(r.interestPayablePaise) : ''}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums text-emerald-700">{r.memberCode ? fmtAmt(r.interestPaidPaise) : ''}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums text-rose-700">{r.memberCode ? fmtAmt(r.interestBalancePaise) : ''}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{r.memberCode ? fmtAmt(r.penaltyPaise) : ''}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums font-bold text-navy-900">{r.memberCode ? fmtAmt(r.totalPaidPaise) : ''}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-center">{r.payMode}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-center whitespace-nowrap">{r.rateOfInterestLabel}</td>
                  </tr>
                ))}
                <tr className="bg-navy-100 font-bold text-navy-950">
                  <td colSpan={3} className="border border-slate-400 px-2 py-2 text-right">Total</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{fmtAmt(format2.totals.loanAmountPaise)}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{fmtAmt(format2.totals.principalPaidPaise)}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{fmtAmt(format2.totals.outstandingLoanPaise)}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{fmtAmt(format2.totals.interestPayablePaise)}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{fmtAmt(format2.totals.interestPaidPaise)}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{fmtAmt(format2.totals.interestBalancePaise)}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{fmtAmt(format2.totals.penaltyPaise)}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{fmtAmt(format2.totals.totalPaidPaise)}</td>
                  <td colSpan={2} className="border border-slate-400" />
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* FORMAT 3 */}
      {showFmt(3) && format3 && (
        <Card>
          {renderFormatHeaderBar('Format - 3', "SHG Member's Individual A/c Ledger", 'सदस्याची वैयक्तिक खातेवही', false, true)}
          <div className="overflow-x-auto border border-slate-400 rounded">
            <table className="w-full text-[11px] border-collapse">
              <thead className="bg-navy-900 text-white">
                <tr>
                  <th className="border border-navy-700 px-1.5 py-2 text-center">S.No.</th>
                  <th className="border border-navy-700 px-2 py-2 text-left whitespace-nowrap">Date</th>
                  <th className="border border-navy-700 px-1.5 py-2 text-right">Monthly Saving</th>
                  <th className="border border-navy-700 px-1.5 py-2 text-right">Previous Saving Amount</th>
                  <th className="border border-navy-700 px-1.5 py-2 text-right">Total Saving Amount</th>
                  <th className="border border-navy-700 px-1.5 py-2 text-right">Loan A/c (Issued)</th>
                  <th className="border border-navy-700 px-1.5 py-2 text-right">Principal Amount (Received)</th>
                  <th className="border border-navy-700 px-1.5 py-2 text-right">Loan Out-standing</th>
                  <th className="border border-navy-700 px-1.5 py-2 text-center">Interest Rate</th>
                  <th className="border border-navy-700 px-1.5 py-2 text-right">Interest Payable</th>
                  <th className="border border-navy-700 px-1.5 py-2 text-right">Interest Paid</th>
                  <th className="border border-navy-700 px-1.5 py-2 text-right">Interest Balance</th>
                  <th className="border border-navy-700 px-1.5 py-2 text-right">Penalty Amount</th>
                  <th className="border border-navy-700 px-1.5 py-2 text-right">Total Amount Paid</th>
                  <th className="border border-navy-700 px-1.5 py-2 text-right">Monthly Saving Refund</th>
                  <th className="border border-navy-700 px-1.5 py-2 text-center">Pay Mode Cash/UPI</th>
                </tr>
              </thead>
              <tbody>
                {format3.rows.map((r) => (
                  <tr key={r.srNo} className={r.date ? 'hover:bg-navy-50/40' : ''}>
                    <td className="border border-slate-300 px-1.5 py-1.5 text-center tabular-nums">{r.srNo}</td>
                    <td className="border border-slate-300 px-2 py-1.5 whitespace-nowrap">{r.date ? formatDate(r.date, language) : ''}</td>
                    <td className="border border-slate-300 px-1.5 py-1.5 text-right tabular-nums text-emerald-700">{r.date ? fmtAmt(r.monthlySavingPaise, true) : ''}</td>
                    <td className="border border-slate-300 px-1.5 py-1.5 text-right tabular-nums">{r.date ? fmtAmt(r.previousSavingPaise) : ''}</td>
                    <td className="border border-slate-300 px-1.5 py-1.5 text-right tabular-nums font-semibold">{r.date ? fmtAmt(r.totalSavingPaise) : ''}</td>
                    <td className="border border-slate-300 px-1.5 py-1.5 text-right tabular-nums text-navy-900">{r.date ? fmtAmt(r.loanIssuedPaise, true) : ''}</td>
                    <td className="border border-slate-300 px-1.5 py-1.5 text-right tabular-nums text-emerald-700">{r.date ? fmtAmt(r.principalReceivedPaise, true) : ''}</td>
                    <td className="border border-slate-300 px-1.5 py-1.5 text-right tabular-nums font-semibold text-amber-800">{r.date ? fmtAmt(r.loanOutstandingPaise) : ''}</td>
                    <td className="border border-slate-300 px-1.5 py-1.5 text-center whitespace-nowrap">{r.date ? r.interestRateLabel : ''}</td>
                    <td className="border border-slate-300 px-1.5 py-1.5 text-right tabular-nums">{r.date ? fmtAmt(r.interestPayablePaise, true) : ''}</td>
                    <td className="border border-slate-300 px-1.5 py-1.5 text-right tabular-nums text-emerald-700">{r.date ? fmtAmt(r.interestPaidPaise, true) : ''}</td>
                    <td className="border border-slate-300 px-1.5 py-1.5 text-right tabular-nums text-rose-700">{r.date ? fmtAmt(r.interestBalancePaise) : ''}</td>
                    <td className="border border-slate-300 px-1.5 py-1.5 text-right tabular-nums">{r.date ? fmtAmt(r.penaltyPaise, true) : ''}</td>
                    <td className="border border-slate-300 px-1.5 py-1.5 text-right tabular-nums font-bold">{r.date ? fmtAmt(r.totalAmountPaidPaise, true) : ''}</td>
                    <td className="border border-slate-300 px-1.5 py-1.5 text-right tabular-nums text-rose-700">{r.date ? fmtAmt(r.monthlySavingRefundPaise, true) : ''}</td>
                    <td className="border border-slate-300 px-1.5 py-1.5 text-center">{r.date ? r.payMode : ''}</td>
                  </tr>
                ))}
                <tr className="bg-navy-100 font-bold text-navy-950">
                  <td colSpan={2} className="border border-slate-400 px-2 py-2 text-right">Summary / Closing</td>
                  <td className="border border-slate-400 px-1.5 py-2 text-right tabular-nums">{fmtAmt(format3.totals.monthlySavingPaise)}</td>
                  <td className="border border-slate-400 px-1.5 py-2 text-right tabular-nums">—</td>
                  <td className="border border-slate-400 px-1.5 py-2 text-right tabular-nums">{fmtAmt(format3.totals.closingSavingPaise)}</td>
                  <td className="border border-slate-400 px-1.5 py-2 text-right tabular-nums">{fmtAmt(format3.totals.loanIssuedPaise)}</td>
                  <td className="border border-slate-400 px-1.5 py-2 text-right tabular-nums">{fmtAmt(format3.totals.principalReceivedPaise)}</td>
                  <td className="border border-slate-400 px-1.5 py-2 text-right tabular-nums">{fmtAmt(format3.totals.closingLoanOutstandingPaise)}</td>
                  <td className="border border-slate-400 px-1.5 py-2" />
                  <td className="border border-slate-400 px-1.5 py-2 text-right tabular-nums">{fmtAmt(format3.totals.interestPayablePaise)}</td>
                  <td className="border border-slate-400 px-1.5 py-2 text-right tabular-nums">{fmtAmt(format3.totals.interestPaidPaise)}</td>
                  <td className="border border-slate-400 px-1.5 py-2 text-right tabular-nums">{fmtAmt(format3.totals.closingInterestBalancePaise)}</td>
                  <td className="border border-slate-400 px-1.5 py-2 text-right tabular-nums">{fmtAmt(format3.totals.penaltyPaise)}</td>
                  <td className="border border-slate-400 px-1.5 py-2 text-right tabular-nums">{fmtAmt(format3.totals.totalAmountPaidPaise)}</td>
                  <td className="border border-slate-400 px-1.5 py-2 text-right tabular-nums">{fmtAmt(format3.totals.monthlySavingRefundPaise)}</td>
                  <td className="border border-slate-400 px-1.5 py-2" />
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* FORMAT 4 */}
      {showFmt(4) && (
        <Card>
          {renderFormatHeaderBar('Format - 4', 'SHG Receipts & Payment Statement', 'बचत गट जमा व खर्च (प्राप्ती व शोधन) पत्रक')}
          <div className="mb-2 flex justify-end no-print">
            <Badge tone={formats4to7.format4.reconciles ? 'green' : 'amber'}>
              {formats4to7.format4.reconciles ? 'Debit Side = Credit Side ✓' : 'Check Opening/Closing Diff'}
            </Badge>
          </div>
          <div className="overflow-x-auto border border-slate-400 rounded">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-navy-900 text-white">
                <tr>
                  <th colSpan={3} className="border border-navy-700 px-3 py-1.5 text-center">Debit Side</th>
                  <th colSpan={3} className="border border-navy-700 px-3 py-1.5 text-center">Credit Side</th>
                </tr>
                <tr>
                  <th className="border border-navy-700 px-2 py-1.5 text-center w-12">S.No.</th>
                  <th className="border border-navy-700 px-3 py-1.5 text-left">Receipts</th>
                  <th className="border border-navy-700 px-3 py-1.5 text-right w-36">Amount</th>
                  <th className="border border-navy-700 px-2 py-1.5 text-center w-12">S.No.</th>
                  <th className="border border-navy-700 px-3 py-1.5 text-left">Payments</th>
                  <th className="border border-navy-700 px-3 py-1.5 text-right w-36">Amount</th>
                </tr>
              </thead>
              <tbody>
                {formats4to7.format4.rows.map((r) => (
                  <tr key={r.srNo}>
                    <td className="border border-slate-300 px-2 py-2 text-center tabular-nums">{r.srNo}</td>
                    <td className="border border-slate-300 px-3 py-2 font-medium text-navy-900">{lbl(r.receiptLabelEn, r.receiptLabelMr)}</td>
                    <td className="border border-slate-300 px-3 py-2 text-right tabular-nums">{formatCurrency(r.receiptAmountPaise, language)}</td>
                    <td className="border border-slate-300 px-2 py-2 text-center tabular-nums">{r.srNo}</td>
                    <td className="border border-slate-300 px-3 py-2 font-medium text-navy-900">{lbl(r.paymentLabelEn, r.paymentLabelMr)}</td>
                    <td className="border border-slate-300 px-3 py-2 text-right tabular-nums">{formatCurrency(r.paymentAmountPaise, language)}</td>
                  </tr>
                ))}
                <tr className="bg-navy-100 font-bold text-navy-950">
                  <td colSpan={2} className="border border-slate-400 px-3 py-2 text-right">Total</td>
                  <td className="border border-slate-400 px-3 py-2 text-right tabular-nums">{formatCurrency(formats4to7.format4.totalReceiptsSidePaise, language)}</td>
                  <td colSpan={2} className="border border-slate-400 px-3 py-2 text-right">Total</td>
                  <td className="border border-slate-400 px-3 py-2 text-right tabular-nums">{formatCurrency(formats4to7.format4.totalPaymentsSidePaise, language)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {renderSignatures()}
        </Card>
      )}

      {/* FORMAT 5 */}
      {showFmt(5) && (
        <Card>
          {renderFormatHeaderBar('Format - 5', 'SHG Profit and Loss Statement', 'बचत गट नफा व तोटा पत्रक')}
          <div className="mb-2 flex justify-end no-print">
            <Badge tone={formats4to7.format5.netProfitPaise >= formats4to7.format5.netLossPaise ? 'green' : 'amber'}>
              {formats4to7.format5.netLossPaise > 0
                ? `${lbl('Net Loss', 'निव्वळ तोटा')}: ${formatCurrency(formats4to7.format5.netLossPaise, language)}`
                : `${lbl('Net Profit', 'निव्वळ नफा')}: ${formatCurrency(formats4to7.format5.netProfitPaise, language)}`}
            </Badge>
          </div>
          <div className="overflow-x-auto border border-slate-400 rounded">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-navy-900 text-white">
                <tr>
                  <th colSpan={3} className="border border-navy-700 px-3 py-1.5 text-center">Income</th>
                  <th colSpan={3} className="border border-navy-700 px-3 py-1.5 text-center">Expenditure</th>
                </tr>
                <tr>
                  <th className="border border-navy-700 px-2 py-1.5 text-center w-12">S.No.</th>
                  <th className="border border-navy-700 px-3 py-1.5 text-left">Particular</th>
                  <th className="border border-navy-700 px-3 py-1.5 text-right w-36">AMOUNT</th>
                  <th className="border border-navy-700 px-2 py-1.5 text-center w-12">S.No.</th>
                  <th className="border border-navy-700 px-3 py-1.5 text-left">Particular</th>
                  <th className="border border-navy-700 px-3 py-1.5 text-right w-36">AMOUNT</th>
                </tr>
              </thead>
              <tbody>
                {formats4to7.format5.rows.map((r) => (
                  <tr key={r.srNo} className={r.srNo === 5 ? 'bg-slate-50 font-semibold' : ''}>
                    <td className="border border-slate-300 px-2 py-2 text-center tabular-nums">{r.srNo}</td>
                    <td className="border border-slate-300 px-3 py-2 text-navy-900">{r.incomeLabelEn ? lbl(r.incomeLabelEn, r.incomeLabelMr) : ''}</td>
                    <td className="border border-slate-300 px-3 py-2 text-right tabular-nums">{r.incomeLabelEn ? formatCurrency(r.incomeAmountPaise, language) : ''}</td>
                    <td className="border border-slate-300 px-2 py-2 text-center tabular-nums">{r.srNo}</td>
                    <td className="border border-slate-300 px-3 py-2 text-navy-900">{r.expenditureLabelEn ? lbl(r.expenditureLabelEn, r.expenditureLabelMr) : ''}</td>
                    <td className="border border-slate-300 px-3 py-2 text-right tabular-nums">{r.expenditureLabelEn ? formatCurrency(r.expenditureAmountPaise, language) : ''}</td>
                  </tr>
                ))}
                <tr className="bg-navy-100 font-bold text-navy-950">
                  <td colSpan={2} className="border border-slate-400 px-3 py-2 text-right">Total</td>
                  <td className="border border-slate-400 px-3 py-2 text-right tabular-nums">{formatCurrency(formats4to7.format5.totalIncomeSidePaise, language)}</td>
                  <td colSpan={2} className="border border-slate-400 px-3 py-2 text-right">Total</td>
                  <td className="border border-slate-400 px-3 py-2 text-right tabular-nums">{formatCurrency(formats4to7.format5.totalExpenditureSidePaise, language)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {renderSignatures()}
        </Card>
      )}

      {/* FORMAT 6 */}
      {showFmt(6) && (
        <Card>
          {renderFormatHeaderBar('Format - 6', 'Trial Balance Sheet', 'तेरीज पत्रक (Trial Balance)')}
          <div className="mb-2 flex justify-end no-print">
            <Badge tone={formats4to7.format6.isBalanced ? 'green' : 'red'}>
              {formats4to7.format6.isBalanced ? 'Total Debit = Total Credit ✓' : 'Trial Balance Mismatch'}
            </Badge>
          </div>
          <div className="overflow-x-auto border border-slate-400 rounded">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-navy-900 text-white">
                <tr>
                  <th className="border border-navy-700 px-2 py-2 text-center w-14">S.No.</th>
                  <th className="border border-navy-700 px-3 py-2 text-left">Particular Accounts</th>
                  <th className="border border-navy-700 px-3 py-2 text-right w-40">Debit</th>
                  <th className="border border-navy-700 px-3 py-2 text-right w-40">Credit</th>
                </tr>
              </thead>
              <tbody>
                {formats4to7.format6.rows.map((r) => (
                  <tr key={r.srNo} className="hover:bg-navy-50/30">
                    <td className="border border-slate-300 px-2 py-2 text-center tabular-nums">{r.srNo}</td>
                    <td className="border border-slate-300 px-3 py-2 font-medium text-navy-900">{lbl(r.accountNameEn, r.accountNameMr)}</td>
                    <td className="border border-slate-300 px-3 py-2 text-right tabular-nums">{r.debitPaise > 0 ? formatCurrency(r.debitPaise, language) : '—'}</td>
                    <td className="border border-slate-300 px-3 py-2 text-right tabular-nums">{r.creditPaise > 0 ? formatCurrency(r.creditPaise, language) : '—'}</td>
                  </tr>
                ))}
                <tr className="bg-navy-100 font-bold text-navy-950">
                  <td colSpan={2} className="border border-slate-400 px-3 py-2 text-right">Total</td>
                  <td className="border border-slate-400 px-3 py-2 text-right tabular-nums">{formatCurrency(formats4to7.format6.totalDebitPaise, language)}</td>
                  <td className="border border-slate-400 px-3 py-2 text-right tabular-nums">{formatCurrency(formats4to7.format6.totalCreditPaise, language)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {renderSignatures()}
        </Card>
      )}

      {/* FORMAT 7 */}
      {showFmt(7) && (
        <Card>
          {renderFormatHeaderBar('Format - 7', 'Balance Sheet', 'ताळेबंद (Balance Sheet)')}
          <div className="mb-2 flex justify-end no-print">
            <Badge tone={formats4to7.format7.isBalanced ? 'green' : 'red'}>
              {formats4to7.format7.isBalanced ? 'Assets = Liabilities ✓' : 'Check Balance Sheet'}
            </Badge>
          </div>
          <div className="overflow-x-auto border border-slate-400 rounded">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-navy-900 text-white">
                <tr>
                  <th className="border border-navy-700 px-3 py-2 text-left">Asset</th>
                  <th className="border border-navy-700 px-3 py-2 text-right w-40">AMOUNT</th>
                  <th className="border border-navy-700 px-3 py-2 text-left">Liability</th>
                  <th className="border border-navy-700 px-3 py-2 text-right w-40">AMOUNT</th>
                </tr>
              </thead>
              <tbody>
                {formats4to7.format7.rows.map((r, idx) => (
                  <tr key={idx} className={r.assetLabelEn === 'Loss' ? 'bg-slate-50 font-semibold' : ''}>
                    <td className="border border-slate-300 px-3 py-2.5 text-navy-900 font-medium">{lbl(r.assetLabelEn, r.assetLabelMr)}</td>
                    <td className="border border-slate-300 px-3 py-2.5 text-right tabular-nums">{formatCurrency(r.assetAmountPaise, language)}</td>
                    <td className="border border-slate-300 px-3 py-2.5 text-navy-900 font-medium">{lbl(r.liabilityLabelEn, r.liabilityLabelMr)}</td>
                    <td className="border border-slate-300 px-3 py-2.5 text-right tabular-nums">{formatCurrency(r.liabilityAmountPaise, language)}</td>
                  </tr>
                ))}
                <tr className="bg-navy-100 font-bold text-navy-950">
                  <td className="border border-slate-400 px-3 py-2 text-right">Total</td>
                  <td className="border border-slate-400 px-3 py-2 text-right tabular-nums">{formatCurrency(formats4to7.format7.totalAssetsPaise, language)}</td>
                  <td className="border border-slate-400 px-3 py-2 text-right">Total</td>
                  <td className="border border-slate-400 px-3 py-2 text-right tabular-nums">{formatCurrency(formats4to7.format7.totalLiabilitiesPaise, language)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {renderSignatures()}
        </Card>
      )}
    </div>
  );
};
