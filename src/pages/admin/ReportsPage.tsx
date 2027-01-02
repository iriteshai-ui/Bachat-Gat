import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Printer,
  Save,
} from 'lucide-react';
import { useApp } from '../../services/appContext';
import {
  AccessRestricted,
  Badge,
  Button,
  Card,
  FormField,
  PageHeader,
  StatusBadge,
  Tabs,
  inputCls,
} from '../../components/ui';
import { DataTable } from '../../components/ui/DataTable';
import { OfficialShgFormatsView } from '../../components/reports/OfficialShgFormatsView';
import {
  computeAccountLedgerHistory,
  computeTrialBalance,
  deriveFinancialStatements,
} from '../../domain/accounting';
import { FY_MONTHS, formatCurrency, formatDate, uid } from '../../domain/money';
import { canAccessScopeRecord } from '../../domain/rbac';
import { exportToCsv as rawExportToCsv, exportToExcel as rawExportToExcel } from '../../services/exportUtils';
import type { CustomReportTemplate } from '../../domain/types';

type PeriodMode = 'financial_year' | 'monthly' | 'yearly' | 'periodical';

type ReportCode =
  | 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H'
  | 'I' | 'J' | 'K' | 'L' | 'M' | 'N' | 'O' | 'P';

function getFyRange(fy: string, startMonth: number): { fromDate: string; toDate: string } {
  const startYr = Number(fy.slice(0, 4)) || 2026;
  const sm = String(startMonth || 4).padStart(2, '0');
  const endMonth = startMonth === 1 ? 12 : startMonth - 1;
  const endYr = startMonth === 1 ? startYr : startYr + 1;
  const lastDay = new Date(endYr, endMonth, 0).getDate();
  return {
    fromDate: `${startYr}-${sm}-01`,
    toDate: `${endYr}-${String(endMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
  };
}

function getMonthRange(fy: string, month: number): { fromDate: string; toDate: string } {
  const startYr = Number(fy.slice(0, 4)) || 2026;
  const yr = month >= 4 ? startYr : startYr + 1;
  const lastDay = new Date(yr, month, 0).getDate();
  return {
    fromDate: `${yr}-${String(month).padStart(2, '0')}-01`,
    toDate: `${yr}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
  };
}

export const ReportsPage: React.FC<{ defaultTab?: string; defaultReport?: ReportCode }> = ({
  defaultTab = 'statements',
  defaultReport = 'A',
}) => {
  const { db, currentOrg, currentMembership, can, mutateDb, notify, language, currentUser } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('reports', 'view');
  const exportToCsv: typeof rawExportToCsv = (...args) => {
    if (!can('reports', 'export').allowed) { notify('error', 'Your role does not have export permission for reports.'); return; }
    rawExportToCsv(...args);
  };
  const exportToExcel: typeof rawExportToExcel = (...args) => {
    if (!can('reports', 'export').allowed) { notify('error', 'Your role does not have export permission for reports.'); return; }
    rawExportToExcel(...args);
  };

  const [tab, setTab] = useState(defaultTab);
  const [selectedReport, setSelectedReport] = useState<ReportCode>(defaultReport);
  const [bilingual, setBilingual] = useState(true);

  // Period & Scope Filters
  const [periodMode, setPeriodMode] = useState<PeriodMode>('financial_year');
  const [financialYear, setFinancialYear] = useState('2026-27');
  const [selectedMonth, setSelectedMonth] = useState(11);
  const [calendarYear, setCalendarYear] = useState('2026');
  const [customFrom, setCustomFrom] = useState('2026-04-01');
  const [customTo, setCustomTo] = useState('2027-03-31');

  const [filterClusterId, setFilterClusterId] = useState('');
  const [filterShgId, setFilterShgId] = useState('');
  const [filterMemberId, setFilterMemberId] = useState('');
  const [ledgerAccountId, setLedgerAccountId] = useState('');

  // Custom Report Builder state
  const [builderEntity, setBuilderEntity] = useState<CustomReportTemplate['entity']>('members');
  const [builderCols, setBuilderCols] = useState<string[]>(['memberCode', 'fullNameEn', 'fullNameMr', 'mobile', 'status']);
  const [templateName, setTemplateName] = useState('');

  useEffect(() => {
    setTab(defaultTab);
  }, [defaultTab]);

  useEffect(() => {
    setSelectedReport(defaultReport);
  }, [defaultReport]);

  const effectiveRange = useMemo(() => {
    const startMonth = currentOrg?.financialYearStartMonth || 4;
    if (periodMode === 'financial_year') return getFyRange(financialYear, startMonth);
    if (periodMode === 'monthly') return getMonthRange(financialYear, selectedMonth);
    if (periodMode === 'yearly') return { fromDate: `${calendarYear}-01-01`, toDate: `${calendarYear}-12-31` };
    return { fromDate: customFrom, toDate: customTo };
  }, [periodMode, financialYear, selectedMonth, calendarYear, customFrom, customTo, currentOrg]);

  const invalidDateRange = Boolean(
    effectiveRange.fromDate && effectiveRange.toDate && effectiveRange.fromDate > effectiveRange.toDate
  );

  const data = useMemo(() => {
    if (!currentOrg) return null;
    const orgId = currentOrg.id;
    const accounts = db.accountHeads.filter((a) => a.organizationId === orgId);
    const clusters = db.clusters.filter(
      (c) =>
        c.organizationId === orgId &&
        canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: c.id })
    );
    const shgs = db.shgs.filter(
      (s) =>
        s.organizationId === orgId &&
        canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: s.clusterId, shgId: s.id })
    );
    const members = db.members.filter(
      (m) =>
        m.organizationId === orgId &&
        canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: m.clusterId, shgId: m.shgId, memberId: m.id })
    );
    const txs = db.transactions.filter(
      (tx) =>
        tx.organizationId === orgId &&
        canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: tx.clusterId, shgId: tx.shgId, memberId: tx.memberId })
    );
    const savings = db.savingsEntries.filter(
      (s) =>
        s.organizationId === orgId &&
        canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: s.clusterId, shgId: s.shgId, memberId: s.memberId })
    );
    const loans = db.loans.filter(
      (l) =>
        l.organizationId === orgId &&
        canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: l.clusterId, shgId: l.shgId, memberId: l.memberId })
    );
    const repayments = db.loanRepayments.filter((r) => r.organizationId === orgId);
    const fds = db.fixedDeposits.filter((f) => f.organizationId === orgId);
    const dividends = db.dividends.filter((d) => d.organizationId === orgId);
    const templates = db.reportTemplates.filter((rt) => rt.organizationId === orgId);

    const scopeFilter = {
      clusterId: filterClusterId || undefined,
      shgId: filterShgId || undefined,
      memberId: filterMemberId || undefined,
      fromDate: invalidDateRange ? undefined : effectiveRange.fromDate,
      toDate: invalidDateRange ? undefined : effectiveRange.toDate,
      shgs,
    };

    const statements = deriveFinancialStatements(accounts, txs, scopeFilter);
    const trialBalance = computeTrialBalance(accounts, txs, scopeFilter);

    return {
      accounts,
      txs,
      shgs,
      clusters,
      members,
      savings,
      loans,
      repayments,
      fds,
      dividends,
      templates,
      statements,
      trialBalance,
    };
  }, [db, currentOrg, viewPerm.scope, currentMembership, filterClusterId, filterShgId, filterMemberId, effectiveRange, invalidDateRange]);

  if (!currentOrg || !viewPerm.allowed || !data) return <AccessRestricted reason={viewPerm.reason} />;

  const renderLabel = (en: string, mr: string) => {
    if (bilingual) return `${en} / ${mr}`;
    return language === 'mr' ? mr : en;
  };

  // Filtered subsets for Reports D-P
  const scopedClusters = data.clusters.filter((c) => !filterClusterId || c.id === filterClusterId);
  const scopedShgs = data.shgs.filter(
    (s) => (!filterClusterId || s.clusterId === filterClusterId) && (!filterShgId || s.id === filterShgId)
  );
  const scopedMembers = data.members.filter(
    (m) =>
      (!filterClusterId || m.clusterId === filterClusterId) &&
      (!filterShgId || m.shgId === filterShgId) &&
      (!filterMemberId || m.id === filterMemberId)
  );

  // Report Catalog A–P
  const REPORT_CATALOG: { code: ReportCode; titleEn: string; titleMr: string }[] = [
    { code: 'A', titleEn: 'Receipts & Payments Statement', titleMr: 'जमा व खर्च पत्रक' },
    { code: 'B', titleEn: 'Profit & Loss Statement', titleMr: 'नफा व तोटा पत्रक' },
    { code: 'C', titleEn: 'Balance Sheet', titleMr: 'ताळेबंद' },
    { code: 'D', titleEn: 'SHG Registration Report', titleMr: 'बचत गट नोंदणी अहवाल' },
    { code: 'E', titleEn: 'Cluster Registration Report', titleMr: 'समूह नोंदणी अहवाल' },
    { code: 'F', titleEn: 'Cluster-wise SHG Report', titleMr: 'समूहनिहाय बचत गट अहवाल' },
    { code: 'G', titleEn: 'Member-wise Consolidated Report', titleMr: 'सदस्यनिहाय एकत्रित अहवाल' },
    { code: 'H', titleEn: 'Cluster-wise Consolidated Report', titleMr: 'समूहनिहाय एकत्रित अहवाल' },
    { code: 'I', titleEn: 'SHG-wise Consolidated Report', titleMr: 'बचत गटनिहाय एकत्रित अहवाल' },
    { code: 'J', titleEn: 'Micro-Bank Account Ledger', titleMr: 'सूक्ष्म-बँक खातेवही' },
    { code: 'K', titleEn: 'Member Savings Report', titleMr: 'सदस्य बचत अहवाल' },
    { code: 'L', titleEn: 'Member Loan Report', titleMr: 'सदस्य कर्ज अहवाल' },
    { code: 'M', titleEn: 'Bank Transactions Report', titleMr: 'बँक व्यवहार अहवाल' },
    { code: 'N', titleEn: 'Interest Collection Report', titleMr: 'व्याज वसुली अहवाल' },
    { code: 'O', titleEn: 'Fixed Deposit Report', titleMr: 'मुदत ठेव अहवाल' },
    { code: 'P', titleEn: 'Dividend Report', titleMr: 'लाभांश अहवाल' },
  ];

  // Build tabular dataset for Reports D–P so search, sort, pagination, CSV & Excel work uniformly
  type GenericRow = Record<string, string | number>;
  const buildDirectoryReport = (): {
    title: string;
    columns: ColumnDef<GenericRow, unknown>[];
    rows: GenericRow[];
    csvHeaders: string[];
    csvRows: (string | number)[][];
  } => {
    const inPeriod = (dt: string) =>
      invalidDateRange || ((!effectiveRange.fromDate || dt >= effectiveRange.fromDate) && (!effectiveRange.toDate || dt <= effectiveRange.toDate));

    switch (selectedReport) {
      case 'D': {
        const rows = scopedShgs.map((s, idx) => ({
          sr: idx + 1,
          code: s.code,
          name: renderLabel(s.nameEn, s.nameMr),
          cluster: data.clusters.find((c) => c.id === s.clusterId)?.code || '—',
          date: s.formationDate,
          village: s.village,
          bank: s.bankName || '—',
          saving: s.monthlySavingsAmountPaise / 100,
          members: data.members.filter((m) => m.shgId === s.id).length,
          status: s.status,
        }));
        return {
          title: 'D. SHG Registration Report',
          columns: [
            { accessorKey: 'sr', header: 'Sr.' },
            { accessorKey: 'code', header: 'SHG ID' },
            { accessorKey: 'name', header: 'SHG Name' },
            { accessorKey: 'cluster', header: 'Cluster' },
            { accessorKey: 'date', header: 'Commencing Date' },
            { accessorKey: 'village', header: 'Village' },
            { accessorKey: 'bank', header: 'Bank' },
            { accessorKey: 'saving', header: 'Monthly Saving (₹)' },
            { accessorKey: 'members', header: 'Members' },
            { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={String(row.original.status)} /> },
          ],
          rows,
          csvHeaders: ['Sr', 'SHG ID', 'SHG Name', 'Cluster', 'Commencing Date', 'Village', 'Bank', 'Monthly Saving', 'Members', 'Status'],
          csvRows: rows.map((r) => [r.sr, r.code, r.name, r.cluster, r.date, r.village, r.bank, r.saving, r.members, r.status]),
        };
      }
      case 'E': {
        const rows = scopedClusters.map((c, idx) => ({
          sr: idx + 1,
          code: c.code,
          name: renderLabel(c.nameEn, c.nameMr),
          block: c.block,
          district: c.district,
          coordinator: c.coordinatorName,
          mobile: c.coordinatorMobile,
          shgs: data.shgs.filter((s) => s.clusterId === c.id).length,
          status: c.status,
        }));
        return {
          title: 'E. Cluster Registration Report',
          columns: [
            { accessorKey: 'sr', header: 'Sr.' },
            { accessorKey: 'code', header: 'Cluster ID' },
            { accessorKey: 'name', header: 'Cluster Name' },
            { accessorKey: 'block', header: 'Block' },
            { accessorKey: 'district', header: 'District' },
            { accessorKey: 'coordinator', header: 'Coordinator' },
            { accessorKey: 'shgs', header: 'SHGs' },
            { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={String(row.original.status)} /> },
          ],
          rows,
          csvHeaders: ['Sr', 'Cluster ID', 'Cluster Name', 'Block', 'District', 'Coordinator', 'Mobile', 'SHGs', 'Status'],
          csvRows: rows.map((r) => [r.sr, r.code, r.name, r.block, r.district, r.coordinator, r.mobile, r.shgs, r.status]),
        };
      }
      case 'F': {
        const rows = scopedShgs.map((s, idx) => {
          const cl = data.clusters.find((c) => c.id === s.clusterId);
          return {
            sr: idx + 1,
            cluster: cl ? renderLabel(cl.nameEn, cl.nameMr) : '—',
            shgCode: s.code,
            shgName: renderLabel(s.nameEn, s.nameMr),
            village: s.village,
            members: data.members.filter((m) => m.shgId === s.id).length,
            status: s.status,
          };
        });
        return {
          title: 'F. Cluster-wise SHG Report',
          columns: [
            { accessorKey: 'sr', header: 'Sr.' },
            { accessorKey: 'cluster', header: 'Cluster' },
            { accessorKey: 'shgCode', header: 'SHG ID' },
            { accessorKey: 'shgName', header: 'SHG Name' },
            { accessorKey: 'village', header: 'Village' },
            { accessorKey: 'members', header: 'Members' },
            { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={String(row.original.status)} /> },
          ],
          rows,
          csvHeaders: ['Sr', 'Cluster', 'SHG ID', 'SHG Name', 'Village', 'Members', 'Status'],
          csvRows: rows.map((r) => [r.sr, r.cluster, r.shgCode, r.shgName, r.village, r.members, r.status]),
        };
      }
      case 'G': {
        const rows = scopedMembers.map((m, idx) => {
          const periodSav = data.savings
            .filter((s) => s.memberId === m.id && s.status === 'posted' && inPeriod(s.entryDate))
            .reduce((a, b) => a + (b.entryType === 'withdrawal' ? -b.amountPaise : b.amountPaise), 0);
          const totalSav = m.openingSavingsPaise + data.savings.filter((s) => s.memberId === m.id && s.status === 'posted').reduce((a, b) => a + (b.entryType === 'withdrawal' ? -b.amountPaise : b.amountPaise), 0);
          const outLoan = data.loans.filter((l) => l.memberId === m.id && l.status === 'active').reduce((a, b) => a + b.outstandingPrincipalPaise, 0);
          return {
            sr: idx + 1,
            code: m.memberCode,
            name: renderLabel(m.fullNameEn, m.fullNameMr),
            shg: data.shgs.find((s) => s.id === m.shgId)?.code || '—',
            periodSav: periodSav / 100,
            totalSav: totalSav / 100,
            outLoan: outLoan / 100,
          };
        });
        return {
          title: 'G. Member-wise Consolidated Report',
          columns: [
            { accessorKey: 'sr', header: 'Sr.' },
            { accessorKey: 'code', header: 'Member ID' },
            { accessorKey: 'name', header: 'Member Name' },
            { accessorKey: 'shg', header: 'SHG' },
            { accessorKey: 'periodSav', header: 'Period Savings (₹)' },
            { accessorKey: 'totalSav', header: 'Closing Savings (₹)' },
            { accessorKey: 'outLoan', header: 'Outstanding Loan (₹)' },
          ],
          rows,
          csvHeaders: ['Sr', 'Member ID', 'Member Name', 'SHG', 'Period Savings (INR)', 'Closing Savings (INR)', 'Outstanding Loan (INR)'],
          csvRows: rows.map((r) => [r.sr, r.code, r.name, r.shg, r.periodSav, r.totalSav, r.outLoan]),
        };
      }
      case 'H': {
        const rows = scopedClusters.map((c, idx) => {
          const sav = data.savings.filter((s) => s.clusterId === c.id && s.status === 'posted' && inPeriod(s.entryDate)).reduce((a, b) => a + (b.entryType === 'withdrawal' ? -b.amountPaise : b.amountPaise), 0);
          const ln = data.loans.filter((l) => l.clusterId === c.id && l.status === 'active').reduce((a, b) => a + b.outstandingPrincipalPaise, 0);
          return {
            sr: idx + 1,
            code: c.code,
            name: renderLabel(c.nameEn, c.nameMr),
            shgs: data.shgs.filter((s) => s.clusterId === c.id).length,
            members: data.members.filter((m) => m.clusterId === c.id).length,
            savings: sav / 100,
            loans: ln / 100,
          };
        });
        return {
          title: 'H. Cluster-wise Consolidated Report',
          columns: [
            { accessorKey: 'sr', header: 'Sr.' },
            { accessorKey: 'code', header: 'Code' },
            { accessorKey: 'name', header: 'Cluster' },
            { accessorKey: 'shgs', header: 'SHGs' },
            { accessorKey: 'members', header: 'Members' },
            { accessorKey: 'savings', header: 'Period Savings (₹)' },
            { accessorKey: 'loans', header: 'Outstanding Loans (₹)' },
          ],
          rows,
          csvHeaders: ['Sr', 'Code', 'Cluster', 'SHGs', 'Members', 'Period Savings (INR)', 'Outstanding Loans (INR)'],
          csvRows: rows.map((r) => [r.sr, r.code, r.name, r.shgs, r.members, r.savings, r.loans]),
        };
      }
      case 'I': {
        const rows = scopedShgs.map((s, idx) => {
          const shgMbrs = data.members.filter((m) => m.shgId === s.id);
          const sav = shgMbrs.reduce((a, m) => a + m.openingSavingsPaise, 0) + data.savings.filter((e) => e.shgId === s.id && e.status === 'posted').reduce((a, b) => a + (b.entryType === 'withdrawal' ? -b.amountPaise : b.amountPaise), 0);
          const ln = data.loans.filter((l) => l.shgId === s.id && l.status === 'active').reduce((a, b) => a + b.outstandingPrincipalPaise, 0);
          const intPaid = data.loans.filter((l) => l.shgId === s.id).reduce((a, b) => a + b.totalInterestPaidPaise, 0);
          return {
            sr: idx + 1,
            code: s.code,
            name: renderLabel(s.nameEn, s.nameMr),
            members: shgMbrs.length,
            savings: sav / 100,
            loans: ln / 100,
            interest: intPaid / 100,
          };
        });
        return {
          title: 'I. SHG-wise Consolidated Report',
          columns: [
            { accessorKey: 'sr', header: 'Sr.' },
            { accessorKey: 'code', header: 'SHG ID' },
            { accessorKey: 'name', header: 'SHG Name' },
            { accessorKey: 'members', header: 'Members' },
            { accessorKey: 'savings', header: 'Total Savings (₹)' },
            { accessorKey: 'loans', header: 'Outstanding Loans (₹)' },
            { accessorKey: 'interest', header: 'Interest Collected (₹)' },
          ],
          rows,
          csvHeaders: ['Sr', 'SHG ID', 'SHG Name', 'Members', 'Total Savings (INR)', 'Outstanding Loans (INR)', 'Interest Collected (INR)'],
          csvRows: rows.map((r) => [r.sr, r.code, r.name, r.members, r.savings, r.loans, r.interest]),
        };
      }
      case 'J': {
        const ah = data.accounts.find((a) => a.id === ledgerAccountId) || data.accounts[0];
        const hist = ah
          ? computeAccountLedgerHistory(ah, data.accounts, data.txs, {
              includeSubAccounts: true,
              shgId: filterShgId || undefined,
              memberId: filterMemberId || undefined,
              fromDate: effectiveRange.fromDate,
              toDate: effectiveRange.toDate,
            })
          : { openingBalancePaise: 0, rows: [], totalDebitPaise: 0, totalCreditPaise: 0, closingBalancePaise: 0 };
        const rows = hist.rows.map((r) => ({
          date: r.date,
          voucher: r.voucherNumber,
          description: r.description,
          debit: r.debitPaise / 100,
          credit: r.creditPaise / 100,
          balance: r.runningBalancePaise / 100,
        }));
        return {
          title: `J. Micro-Bank Account Ledger — ${ah ? `${ah.code} ${renderLabel(ah.nameEn, ah.nameMr)}` : ''}`,
          columns: [
            { accessorKey: 'date', header: 'Date' },
            { accessorKey: 'voucher', header: 'Voucher' },
            { accessorKey: 'description', header: 'Description' },
            { accessorKey: 'debit', header: 'Debit (Dr)' },
            { accessorKey: 'credit', header: 'Credit (Cr)' },
            { accessorKey: 'balance', header: 'Balance (₹)' },
          ],
          rows,
          csvHeaders: ['Date', 'Voucher', 'Description', 'Debit (Dr)', 'Credit (Cr)', 'Balance (INR)'],
          csvRows: rows.map((r) => [r.date, r.voucher, r.description, r.debit, r.credit, r.balance]),
        };
      }
      case 'K': {
        const rows = data.savings
          .filter((s) => (!filterClusterId || s.clusterId === filterClusterId) && (!filterShgId || s.shgId === filterShgId) && (!filterMemberId || s.memberId === filterMemberId) && inPeriod(s.entryDate))
          .map((s) => {
            const m = data.members.find((x) => x.id === s.memberId);
            return {
              date: s.entryDate,
              member: m ? `${m.memberCode} — ${renderLabel(m.fullNameEn, m.fullNameMr)}` : s.memberId,
              fy: s.financialYear,
              type: s.entryType,
              mode: s.paymentMode,
              amount: s.amountPaise / 100,
              status: s.status,
            };
          });
        return {
          title: 'K. Member Savings Report',
          columns: [
            { accessorKey: 'date', header: 'Date' },
            { accessorKey: 'member', header: 'Member' },
            { accessorKey: 'fy', header: 'FY' },
            { accessorKey: 'type', header: 'Type' },
            { accessorKey: 'mode', header: 'Mode' },
            { accessorKey: 'amount', header: 'Amount (₹)' },
            { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={String(row.original.status)} /> },
          ],
          rows,
          csvHeaders: ['Date', 'Member', 'FY', 'Type', 'Mode', 'Amount (INR)', 'Status'],
          csvRows: rows.map((r) => [r.date, r.member, r.fy, r.type, r.mode, r.amount, r.status]),
        };
      }
      case 'L': {
        const rows = data.loans
          .filter((l) => (!filterClusterId || l.clusterId === filterClusterId) && (!filterShgId || l.shgId === filterShgId) && (!filterMemberId || l.memberId === filterMemberId))
          .map((l) => {
            const m = data.members.find((x) => x.id === l.memberId);
            return {
              loanNumber: l.loanNumber,
              member: m ? renderLabel(m.fullNameEn, m.fullNameMr) : l.memberId,
              purpose: l.purpose,
              principal: l.principalPaise / 100,
              outstanding: l.outstandingPrincipalPaise / 100,
              interestPaid: l.totalInterestPaidPaise / 100,
              status: l.status,
            };
          });
        return {
          title: 'L. Member Loan Report',
          columns: [
            { accessorKey: 'loanNumber', header: 'Loan No' },
            { accessorKey: 'member', header: 'Member' },
            { accessorKey: 'purpose', header: 'Purpose' },
            { accessorKey: 'principal', header: 'Principal (₹)' },
            { accessorKey: 'outstanding', header: 'Outstanding (₹)' },
            { accessorKey: 'interestPaid', header: 'Interest Paid (₹)' },
            { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={String(row.original.status)} /> },
          ],
          rows,
          csvHeaders: ['Loan No', 'Member', 'Purpose', 'Principal (INR)', 'Outstanding (INR)', 'Interest Paid (INR)', 'Status'],
          csvRows: rows.map((r) => [r.loanNumber, r.member, r.purpose, r.principal, r.outstanding, r.interestPaid, r.status]),
        };
      }
      case 'M': {
        const rows = data.txs
          .filter((tx) => (tx.paymentMode === 'bank' || tx.paymentMode === 'upi' || tx.paymentMode === 'cheque') && (!filterShgId || tx.shgId === filterShgId) && inPeriod(tx.transactionDate))
          .map((tx) => ({
            date: tx.transactionDate,
            voucher: tx.voucherNumber,
            mode: tx.paymentMode.toUpperCase(),
            narration: tx.narration,
            amount: tx.amountPaise / 100,
            reconciled: tx.reconciled ? 'Reconciled' : 'Pending',
          }));
        return {
          title: 'M. Bank Transactions Report',
          columns: [
            { accessorKey: 'date', header: 'Date' },
            { accessorKey: 'voucher', header: 'Voucher' },
            { accessorKey: 'mode', header: 'Mode' },
            { accessorKey: 'narration', header: 'Particulars' },
            { accessorKey: 'amount', header: 'Amount (₹)' },
            { accessorKey: 'reconciled', header: 'Reconciliation' },
          ],
          rows,
          csvHeaders: ['Date', 'Voucher', 'Mode', 'Particulars', 'Amount (INR)', 'Reconciliation'],
          csvRows: rows.map((r) => [r.date, r.voucher, r.mode, r.narration, r.amount, r.reconciled]),
        };
      }
      case 'N': {
        const rows = data.repayments
          .filter((r) => (!filterShgId || r.shgId === filterShgId) && (!filterMemberId || r.memberId === filterMemberId) && inPeriod(r.repaymentDate))
          .map((r) => {
            const m = data.members.find((x) => x.id === r.memberId);
            return {
              date: r.repaymentDate,
              member: m ? renderLabel(m.fullNameEn, m.fullNameMr) : r.memberId,
              principal: r.principalPaise / 100,
              interest: r.interestPaise / 100,
              penalty: r.penaltyPaise / 100,
              total: r.totalPaise / 100,
            };
          });
        return {
          title: 'N. Interest Collection Report',
          columns: [
            { accessorKey: 'date', header: 'Date' },
            { accessorKey: 'member', header: 'Member' },
            { accessorKey: 'principal', header: 'Principal (₹)' },
            { accessorKey: 'interest', header: 'Interest (₹)' },
            { accessorKey: 'penalty', header: 'Penalty (₹)' },
            { accessorKey: 'total', header: 'Total (₹)' },
          ],
          rows,
          csvHeaders: ['Date', 'Member', 'Principal (INR)', 'Interest (INR)', 'Penalty (INR)', 'Total (INR)'],
          csvRows: rows.map((r) => [r.date, r.member, r.principal, r.interest, r.penalty, r.total]),
        };
      }
      case 'O': {
        const rows = data.fds
          .filter((f) => (!filterShgId || f.shgId === filterShgId))
          .map((f) => ({
            fdNumber: f.fdNumber,
            bank: f.bankName,
            principal: f.principalPaise / 100,
            rate: f.interestRateAnnual,
            startDate: f.startDate,
            maturityDate: f.maturityDate,
            maturityAmount: f.maturityAmountPaise / 100,
            status: f.status,
          }));
        return {
          title: 'O. Fixed Deposit Report',
          columns: [
            { accessorKey: 'fdNumber', header: 'FD Number' },
            { accessorKey: 'bank', header: 'Bank' },
            { accessorKey: 'principal', header: 'Principal (₹)' },
            { accessorKey: 'rate', header: 'Rate %' },
            { accessorKey: 'startDate', header: 'Start Date' },
            { accessorKey: 'maturityDate', header: 'Maturity Date' },
            { accessorKey: 'maturityAmount', header: 'Maturity Value (₹)' },
            { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={String(row.original.status)} /> },
          ],
          rows,
          csvHeaders: ['FD Number', 'Bank', 'Principal (INR)', 'Rate %', 'Start Date', 'Maturity Date', 'Maturity Value (INR)', 'Status'],
          csvRows: rows.map((r) => [r.fdNumber, r.bank, r.principal, r.rate, r.startDate, r.maturityDate, r.maturityAmount, r.status]),
        };
      }
      case 'P':
      default: {
        const rows = data.dividends
          .filter((d) => !filterShgId || d.shgId === filterShgId)
          .flatMap((d) => {
            const shg = data.shgs.find((s) => s.id === d.shgId);
            return d.payouts.map((p) => ({
              fy: d.financialYear,
              date: d.distributionDate,
              shg: shg ? renderLabel(shg.nameEn, shg.nameMr) : d.shgId,
              member: p.memberName,
              savings: p.savingsPaise / 100,
              dividend: p.dividendPaise / 100,
              status: d.status,
            }));
          });
        return {
          title: 'P. Dividend Report',
          columns: [
            { accessorKey: 'fy', header: 'FY' },
            { accessorKey: 'date', header: 'Date' },
            { accessorKey: 'shg', header: 'SHG' },
            { accessorKey: 'member', header: 'Member' },
            { accessorKey: 'savings', header: 'Savings Base (₹)' },
            { accessorKey: 'dividend', header: 'Dividend Paid (₹)' },
            { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={String(row.original.status)} /> },
          ],
          rows,
          csvHeaders: ['FY', 'Date', 'SHG', 'Member', 'Savings Base (INR)', 'Dividend Paid (INR)', 'Status'],
          csvRows: rows.map((r) => [r.fy, r.date, r.shg, r.member, r.savings, r.dividend, r.status]),
        };
      }
    }
  };

  const activeDirectoryReport = buildDirectoryReport();

  const entityFieldMap: Record<CustomReportTemplate['entity'], string[]> = {
    members: ['memberCode', 'fullNameEn', 'fullNameMr', 'mobile', 'roleInShg', 'status', 'joinDate'],
    shgs: ['code', 'nameEn', 'nameMr', 'village', 'meetingDay', 'defaultLoanInterestRate', 'status'],
    savings: ['entryDate', 'month', 'entryType', 'paymentMode', 'amountPaise', 'status'],
    loans: ['loanNumber', 'purpose', 'principalPaise', 'outstandingPrincipalPaise', 'interestRateAnnual', 'status'],
    transactions: ['voucherNumber', 'transactionDate', 'type', 'paymentMode', 'amountPaise', 'narration', 'status'],
    expenses: ['expenseDate', 'category', 'vendorName', 'amountPaise', 'paymentMode', 'status'],
  };

  const builderRows: Record<string, unknown>[] = (() => {
    switch (builderEntity) {
      case 'members': return scopedMembers as unknown as Record<string, unknown>[];
      case 'shgs': return scopedShgs as unknown as Record<string, unknown>[];
      case 'savings': return data.savings as unknown as Record<string, unknown>[];
      case 'loans': return data.loans as unknown as Record<string, unknown>[];
      case 'transactions': return data.txs as unknown as Record<string, unknown>[];
      case 'expenses': return db.expenses.filter((e) => e.organizationId === currentOrg.id) as unknown as Record<string, unknown>[];
    }
  })();

  const saveTemplate = () => {
    if (!templateName.trim()) {
      notify('error', 'Enter a template name.');
      return;
    }
    const tpl: CustomReportTemplate = {
      id: uid('rt'),
      organizationId: currentOrg.id,
      name: templateName.trim(),
      entity: builderEntity,
      columns: builderCols,
      sortDir: 'asc',
      sharedWithinOrg: true,
      createdByName: currentUser?.name || 'Admin',
      createdAt: new Date().toISOString().slice(0, 10),
    };
    mutateDb((prev) => ({ ...prev, reportTemplates: [tpl, ...prev.reportTemplates] }), {
      action: 'REPORT_TEMPLATE_SAVED',
      resource: 'reports',
      entityId: tpl.id,
      details: `Saved custom report template "${tpl.name}"`,
    });
    notify('success', 'Report template saved.');
    setTemplateName('');
  };

  const rp = data.statements.receiptsAndPayments;
  const pl = data.statements.incomeAndExpenditure;
  const bs = data.statements.balanceSheet;

  return (
    <div className="space-y-4">
      <PageHeader
        title={language === 'mr' ? 'आर्थिक अहवाल व पत्रके (Reports Hub)' : t('nav.reports')}
        subtitle={`${language === 'mr' ? currentOrg.nameMr : currentOrg.nameEn} • Derived directly from posted double-entry ledger`}
        badge={
          <div className="flex items-center gap-1.5">
            <Badge tone={bs.isBalanced ? 'green' : 'red'}>
              <CheckCircle2 className="w-3 h-3 mr-1" />
              {bs.isBalanced ? 'Assets = Liabilities + Equity ✓' : 'Check Balance Sheet'}
            </Badge>
            <Badge tone={rp.reconciles ? 'green' : 'amber'}>
              {rp.reconciles ? 'Cash/Bank Reconciled ✓' : 'Check Cash/Bank'}
            </Badge>
          </div>
        }
        actions={
          <>
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-navy-800 bg-white border border-surface-border rounded-lg px-2.5 py-1.5">
              <input type="checkbox" checked={bilingual} onChange={(e) => setBilingual(e.target.checked)} />
              <span>{t('app.bilingualPrint')}</span>
            </label>
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="w-3.5 h-3.5" /> {t('app.printPdf')}
            </Button>
          </>
        }
      />

      {/* Global Period & Hierarchy Filter Bar */}
      <Card className="no-print">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <FormField label="Report Mode">
            <select className={inputCls} value={periodMode} onChange={(e) => setPeriodMode(e.target.value as PeriodMode)}>
              <option value="financial_year">Financial Year (Apr–Mar)</option>
              <option value="monthly">Monthly Report</option>
              <option value="yearly">Yearly Report</option>
              <option value="periodical">Periodical (From – To)</option>
            </select>
          </FormField>

          {periodMode === 'financial_year' && (
            <FormField label="Financial Year">
              <select className={inputCls} value={financialYear} onChange={(e) => setFinancialYear(e.target.value)}>
                <option value="2026-27">FY 2026-27</option>
                <option value="2025-26">FY 2025-26</option>
                <option value="2024-25">FY 2024-25</option>
              </select>
            </FormField>
          )}

          {periodMode === 'monthly' && (
            <FormField label="Month">
              <select className={inputCls} value={selectedMonth} onChange={(e) => setSelectedMonth(Number(e.target.value))}>
                {FY_MONTHS.map((fm) => (
                  <option key={fm.month} value={fm.month}>{language === 'mr' ? fm.labelMr : fm.labelEn} ({financialYear})</option>
                ))}
              </select>
            </FormField>
          )}

          {periodMode === 'yearly' && (
            <FormField label="Calendar Year">
              <select className={inputCls} value={calendarYear} onChange={(e) => setCalendarYear(e.target.value)}>
                <option value="2026">2026</option>
                <option value="2025">2025</option>
                <option value="2024">2024</option>
              </select>
            </FormField>
          )}

          {periodMode === 'periodical' && (
            <>
              <FormField label="From Date">
                <input type="date" className={inputCls} value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
              </FormField>
              <FormField label="To Date">
                <input type="date" className={inputCls} value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
              </FormField>
            </>
          )}

          <FormField label="Cluster Filter">
            <select className={inputCls} value={filterClusterId} onChange={(e) => { setFilterClusterId(e.target.value); setFilterShgId(''); setFilterMemberId(''); }}>
              <option value="">All Clusters</option>
              {data.clusters.map((c) => <option key={c.id} value={c.id}>{c.code} — {language === 'mr' ? c.nameMr : c.nameEn}</option>)}
            </select>
          </FormField>

          <FormField label="SHG Filter">
            <select className={inputCls} value={filterShgId} onChange={(e) => { setFilterShgId(e.target.value); setFilterMemberId(''); }}>
              <option value="">All SHGs</option>
              {data.shgs
                .filter((s) => !filterClusterId || s.clusterId === filterClusterId)
                .map((s) => <option key={s.id} value={s.id}>{s.code} — {language === 'mr' ? s.nameMr : s.nameEn}</option>)}
            </select>
          </FormField>

          <FormField label="Member Filter">
            <select className={inputCls} value={filterMemberId} onChange={(e) => setFilterMemberId(e.target.value)}>
              <option value="">All Members</option>
              {data.members
                .filter((m) => (!filterClusterId || m.clusterId === filterClusterId) && (!filterShgId || m.shgId === filterShgId))
                .map((m) => <option key={m.id} value={m.id}>{m.memberCode} — {language === 'mr' ? m.fullNameMr : m.fullNameEn}</option>)}
            </select>
          </FormField>
        </div>

        {invalidDateRange && (
          <div className="mt-3 p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>Invalid date range: "From Date" cannot be later than "To Date".</span>
          </div>
        )}
      </Card>

      {/* Print Header */}
      <div className="hidden print-only text-center mb-4 border-b border-slate-300 pb-3">
        <h2 className="text-lg font-bold">{currentOrg.nameEn} | {currentOrg.nameMr}</h2>
        <p className="text-xs">{currentOrg.address}, {currentOrg.district} • Period: {effectiveRange.fromDate} to {effectiveRange.toDate}</p>
      </div>

      <Tabs
        activeId={tab}
        onChange={setTab}
        tabs={[
          { id: 'formats', label: language === 'mr' ? 'अधिकृत नमुने (Format 1–7)' : 'Official SHG Formats (1–7)' },
          { id: 'statements', label: language === 'mr' ? '३ प्रमुख आर्थिक पत्रके (Statements)' : 'SHG Financial Statements (R&P, P&L, Balance Sheet)' },
          { id: 'directory', label: language === 'mr' ? 'सर्व १६ अहवाल (A–P)' : 'All 16 Reports Hub (A–P)' },
          { id: 'trial', label: t('finance.trialBalance') },
          { id: 'builder', label: t('finance.customReportBuilder') },
        ]}
      />

      {tab === 'formats' && (
        <OfficialShgFormatsView
          orgNameEn={currentOrg.nameEn}
          orgNameMr={currentOrg.nameMr}
          clusters={data.clusters}
          shgs={data.shgs}
          members={data.members}
          savingsEntries={data.savings}
          loans={data.loans}
          repayments={data.repayments}
          accounts={data.accounts}
          transactions={data.txs}
          selectedClusterId={filterClusterId}
          selectedShgId={filterShgId}
          selectedMemberId={filterMemberId}
          onSelectShg={(id) => {
            setFilterShgId(id);
            setFilterMemberId('');
          }}
          onSelectMember={setFilterMemberId}
          financialYear={financialYear}
          fromDate={effectiveRange.fromDate}
          toDate={effectiveRange.toDate}
          language={language}
          bilingual={bilingual}
          canExport={can('reports', 'export').allowed}
          onExportDenied={() => notify('error', 'Your role does not have export permission for reports.')}
        />
      )}

      {tab === 'statements' && (
        <div className="space-y-5">
          {/* A. Receipts and Payments Statement (Two-Column Traditional Layout) */}
          <Card
            title={renderLabel('A. Receipts and Payments Statement', 'अ. जमा व खर्च पत्रक (प्राप्ती व शोधन)')}
            subtitle={`Reporting Period: ${formatDate(effectiveRange.fromDate, language)} – ${formatDate(effectiveRange.toDate, language)}`}
            action={
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    exportToExcel(
                      'receipts_and_payments.xls',
                      `${currentOrg.nameEn} - Receipts & Payments (${effectiveRange.fromDate} to ${effectiveRange.toDate})`,
                      ['Side', 'Head (EN)', 'Head (MR)', 'Amount (INR)'],
                      [
                        ['OPENING', 'Opening Cash Balance', 'प्रारंभिक रोख शिल्लक', rp.openingCashPaise / 100],
                        ['OPENING', 'Opening Bank Balance', 'प्रारंभिक बँक शिल्लक', rp.openingBankPaise / 100],
                        ...rp.receipts.map((r) => ['RECEIPT (CR)', r.nameEn, r.nameMr, r.amountPaise / 100]),
                        ['RECEIPT TOTAL', 'Total Receipts', 'एकूण जमा', rp.totalReceiptsPaise / 100],
                        ...rp.payments.map((p) => ['PAYMENT (DR)', p.nameEn, p.nameMr, p.amountPaise / 100]),
                        ['PAYMENT TOTAL', 'Total Payments', 'एकूण खर्च', rp.totalPaymentsPaise / 100],
                        ['CLOSING', 'Closing Cash Balance', 'अखेरची रोख शिल्लक', rp.closingCashPaise / 100],
                        ['CLOSING', 'Closing Bank Balance', 'अखेरची बँक शिल्लक', rp.closingBankPaise / 100],
                      ]
                    )
                  }
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
                </Button>
              </div>
            }
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
              {/* LEFT: RECEIPTS (CR) */}
              <div className="border border-surface-border rounded-lg p-3.5 bg-surface-muted/30">
                <h4 className="font-bold text-navy-900 uppercase tracking-wide pb-2 border-b-2 border-navy-800 mb-2">
                  {renderLabel('RECEIPTS (CR)', 'जमा / प्राप्ती (Cr)')}
                </h4>
                <div className="space-y-1.5">
                  <div className="flex justify-between py-1 text-slate-600">
                    <span>{renderLabel('Opening Cash Balance', 'प्रारंभिक रोख शिल्लक')}</span>
                    <span className="tabular-nums font-medium">{formatCurrency(rp.openingCashPaise, language)}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-200 text-slate-600">
                    <span>{renderLabel('Opening Bank Balance', 'प्रारंभिक बँक शिल्लक')}</span>
                    <span className="tabular-nums font-medium">{formatCurrency(rp.openingBankPaise, language)}</span>
                  </div>
                  {rp.receipts.length === 0 ? (
                    <p className="text-slate-400 py-2">No receipts in selected period.</p>
                  ) : (
                    rp.receipts.map((r) => (
                      <div key={r.code} className="flex justify-between py-1 border-b border-slate-100">
                        <span>{renderLabel(r.nameEn, r.nameMr)}</span>
                        <span className="tabular-nums font-semibold text-emerald-700">{formatCurrency(r.amountPaise, language)}</span>
                      </div>
                    ))
                  )}
                </div>
                <div className="flex justify-between font-bold text-navy-900 pt-2.5 mt-2 border-t-2 border-navy-800">
                  <span>{renderLabel('Total Receipts (Excl. Opening)', 'एकूण प्राप्ती')}</span>
                  <span className="tabular-nums">{formatCurrency(rp.totalReceiptsPaise, language)}</span>
                </div>
                <div className="flex justify-between font-bold text-navy-950 pt-1.5">
                  <span>{renderLabel('Opening + Total Receipts', 'प्रारंभिक + एकूण प्राप्ती')}</span>
                  <span className="tabular-nums">{formatCurrency(rp.openingCashPaise + rp.openingBankPaise + rp.totalReceiptsPaise, language)}</span>
                </div>
              </div>

              {/* RIGHT: PAYMENTS (DR) */}
              <div className="border border-surface-border rounded-lg p-3.5 bg-surface-muted/30">
                <h4 className="font-bold text-navy-900 uppercase tracking-wide pb-2 border-b-2 border-navy-800 mb-2">
                  {renderLabel('PAYMENTS (DR)', 'खर्च / शोधन (Dr)')}
                </h4>
                <div className="space-y-1.5">
                  {rp.payments.length === 0 ? (
                    <p className="text-slate-400 py-2">No payments in selected period.</p>
                  ) : (
                    rp.payments.map((p) => (
                      <div key={p.code} className="flex justify-between py-1 border-b border-slate-100">
                        <span>{renderLabel(p.nameEn, p.nameMr)}</span>
                        <span className="tabular-nums font-semibold text-rose-700">{formatCurrency(p.amountPaise, language)}</span>
                      </div>
                    ))
                  )}
                  <div className="flex justify-between font-bold text-navy-900 pt-2 mt-2 border-t border-navy-300">
                    <span>{renderLabel('Total Payments', 'एकूण खर्च')}</span>
                    <span className="tabular-nums">{formatCurrency(rp.totalPaymentsPaise, language)}</span>
                  </div>
                  <div className="flex justify-between py-1 text-navy-800 font-medium pt-2 border-t border-slate-200">
                    <span>{renderLabel('Closing Cash Balance', 'अखेरची रोख शिल्लक')}</span>
                    <span className="tabular-nums font-semibold">{formatCurrency(rp.closingCashPaise, language)}</span>
                  </div>
                  <div className="flex justify-between py-1 text-navy-800 font-medium">
                    <span>{renderLabel('Closing Bank Balance', 'अखेरची बँक शिल्लक')}</span>
                    <span className="tabular-nums font-semibold">{formatCurrency(rp.closingBankPaise, language)}</span>
                  </div>
                </div>
                <div className="flex justify-between font-bold text-navy-950 pt-2.5 mt-2 border-t-2 border-navy-800">
                  <span>{renderLabel('Total Payments + Closing Cash/Bank', 'एकूण शोधन + अखेरची शिल्लक')}</span>
                  <span className="tabular-nums">{formatCurrency(rp.totalPaymentsPaise + rp.closingCashAndBankPaise, language)}</span>
                </div>
              </div>
            </div>
          </Card>

          {/* B. Profit and Loss Statement */}
          <Card
            title={renderLabel('B. Profit and Loss Statement', 'ब. नफा व तोटा पत्रक')}
            subtitle={`Reporting Period: ${formatDate(effectiveRange.fromDate, language)} – ${formatDate(effectiveRange.toDate, language)} • Excludes loan principal & savings deposits`}
            action={
              <div className="flex items-center gap-2">
                <Badge tone={pl.surplusPaise >= 0 ? 'green' : 'red'}>
                  {pl.surplusPaise >= 0
                    ? `${renderLabel('Net Profit', 'निव्वळ नफा')}: ${formatCurrency(pl.surplusPaise, language)}`
                    : `${renderLabel('Net Loss', 'निव्वळ तोटा')}: ${formatCurrency(Math.abs(pl.surplusPaise), language)}`}
                </Badge>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    exportToExcel(
                      'profit_and_loss.xls',
                      `${currentOrg.nameEn} - Profit & Loss (${effectiveRange.fromDate} to ${effectiveRange.toDate})`,
                      ['Type', 'Code', 'Head (EN)', 'Head (MR)', 'Amount (INR)'],
                      [
                        ...pl.income.map((i) => ['INCOME', i.code, i.nameEn, i.nameMr, i.amountPaise / 100]),
                        ['INCOME TOTAL', '', 'Total Income', 'एकूण उत्पन्न', pl.totalIncomePaise / 100],
                        ...pl.expenditure.map((e) => ['EXPENDITURE', e.code, e.nameEn, e.nameMr, e.amountPaise / 100]),
                        ['EXPENDITURE TOTAL', '', 'Total Expenditure', 'एकूण खर्च', pl.totalExpenditurePaise / 100],
                        [pl.surplusPaise >= 0 ? 'NET PROFIT' : 'NET LOSS', '', pl.surplusPaise >= 0 ? 'Net Profit' : 'Net Loss', pl.surplusPaise >= 0 ? 'निव्वळ नफा' : 'निव्वळ तोटा', Math.abs(pl.surplusPaise) / 100],
                      ]
                    )
                  }
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
                </Button>
              </div>
            }
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
              <div>
                <h4 className="font-bold text-navy-900 pb-2 border-b-2 border-navy-800 mb-2">{renderLabel('EXPENDITURE', 'खर्च')}</h4>
                {pl.expenditure.map((r) => (
                  <div key={r.code} className="flex justify-between py-1.5 border-b border-slate-100">
                    <span><span className="font-mono text-slate-400 mr-1.5">{r.code}</span>{renderLabel(r.nameEn, r.nameMr)}</span>
                    <span className="tabular-nums font-medium">{formatCurrency(r.amountPaise, language)}</span>
                  </div>
                ))}
                <div className="flex justify-between py-2 font-bold text-navy-900 border-t border-navy-300 mt-2">
                  <span>{renderLabel('Total Expenditure', 'एकूण खर्च')}</span>
                  <span className="tabular-nums">{formatCurrency(pl.totalExpenditurePaise, language)}</span>
                </div>
                {pl.surplusPaise >= 0 && (
                  <div className="flex justify-between py-2 mt-1 font-bold text-emerald-800 bg-emerald-50 px-2.5 rounded">
                    <span>{renderLabel('Net Profit (Income - Expenditure)', 'निव्वळ नफा')}</span>
                    <span className="tabular-nums">{formatCurrency(pl.surplusPaise, language)}</span>
                  </div>
                )}
              </div>

              <div>
                <h4 className="font-bold text-navy-900 pb-2 border-b-2 border-navy-800 mb-2">{renderLabel('INCOME', 'उत्पन्न')}</h4>
                {pl.income.map((r) => (
                  <div key={r.code} className="flex justify-between py-1.5 border-b border-slate-100">
                    <span><span className="font-mono text-slate-400 mr-1.5">{r.code}</span>{renderLabel(r.nameEn, r.nameMr)}</span>
                    <span className="tabular-nums font-medium">{formatCurrency(r.amountPaise, language)}</span>
                  </div>
                ))}
                <div className="flex justify-between py-2 font-bold text-navy-900 border-t border-navy-300 mt-2">
                  <span>{renderLabel('Total Income', 'एकूण उत्पन्न')}</span>
                  <span className="tabular-nums">{formatCurrency(pl.totalIncomePaise, language)}</span>
                </div>
                {pl.surplusPaise < 0 && (
                  <div className="flex justify-between py-2 mt-1 font-bold text-rose-800 bg-rose-50 px-2.5 rounded">
                    <span>{renderLabel('Net Loss (Expenditure - Income)', 'निव्वळ तोटा')}</span>
                    <span className="tabular-nums">{formatCurrency(Math.abs(pl.surplusPaise), language)}</span>
                  </div>
                )}
              </div>
            </div>
          </Card>

          {/* C. Balance Sheet */}
          <Card
            title={renderLabel('C. Balance Sheet', 'क. ताळेबंद')}
            subtitle={`As of ${formatDate(effectiveRange.toDate, language)} • Validation: Total Assets (${formatCurrency(bs.totalAssetsPaise, language)}) = Total Liabilities + Equity (${formatCurrency(bs.totalLiabilitiesAndEquityPaise, language)})`}
            action={
              <div className="flex items-center gap-2">
                <Badge tone={bs.isBalanced ? 'green' : 'red'}>{bs.isBalanced ? 'Balanced ✓' : 'Out of Balance'}</Badge>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    exportToExcel(
                      'balance_sheet.xls',
                      `${currentOrg.nameEn} - Balance Sheet (As of ${effectiveRange.toDate})`,
                      ['Section', 'Code', 'Account (EN)', 'Account (MR)', 'Amount (INR)'],
                      [
                        ...bs.liabilities.map((l) => ['LIABILITY', l.code, l.nameEn, l.nameMr, l.amountPaise / 100]),
                        ...bs.equity.map((e) => ['EQUITY', e.code, e.nameEn, e.nameMr, e.amountPaise / 100]),
                        ['TOTAL L+E', '', 'Total Liabilities & Equity', 'एकूण देणी व निधी', bs.totalLiabilitiesAndEquityPaise / 100],
                        ...bs.assets.map((a) => ['ASSET', a.code, a.nameEn, a.nameMr, a.amountPaise / 100]),
                        ['TOTAL ASSETS', '', 'Total Assets', 'एकूण मालमत्ता', bs.totalAssetsPaise / 100],
                      ]
                    )
                  }
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
                </Button>
              </div>
            }
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
              <div>
                <h4 className="font-bold text-navy-900 uppercase tracking-wide pb-2 border-b-2 border-navy-800 mb-2">
                  {renderLabel('LIABILITIES & EQUITY', 'देणी व निधी')}
                </h4>
                <p className="text-[11px] font-semibold text-slate-500 mb-1">Liabilities</p>
                <div className="space-y-1">
                  {bs.liabilities.map((r) => (
                    <div key={r.code} className="flex justify-between gap-2 py-1 border-b border-slate-100">
                      <span><span className="font-mono text-slate-400 mr-1.5">{r.code}</span>{renderLabel(r.nameEn, r.nameMr)}</span>
                      <span className="font-semibold tabular-nums whitespace-nowrap">{formatCurrency(r.amountPaise, language)}</span>
                    </div>
                  ))}
                </div>
                <p className="text-[11px] font-semibold text-slate-500 mt-3 mb-1">Equity & Reserves</p>
                <div className="space-y-1">
                  {bs.equity.map((r) => (
                    <div key={r.code} className="flex justify-between gap-2 py-1 border-b border-slate-100">
                      <span><span className="font-mono text-slate-400 mr-1.5">{r.code}</span>{renderLabel(r.nameEn, r.nameMr)}</span>
                      <span className="font-semibold tabular-nums whitespace-nowrap">{formatCurrency(r.amountPaise, language)}</span>
                    </div>
                  ))}
                </div>
                <div className="flex justify-between font-bold text-navy-900 pt-2.5 mt-2 border-t-2 border-navy-800">
                  <span>{renderLabel('Total Liabilities + Equity', 'एकूण देणी व निधी')}</span>
                  <span className="tabular-nums">{formatCurrency(bs.totalLiabilitiesAndEquityPaise, language)}</span>
                </div>
              </div>

              <div>
                <h4 className="font-bold text-navy-900 uppercase tracking-wide pb-2 border-b-2 border-navy-800 mb-2">
                  {renderLabel('ASSETS', 'मालमत्ता')}
                </h4>
                <div className="space-y-1.5">
                  {bs.assets.map((r) => (
                    <div key={r.code} className="flex justify-between gap-2 py-1 border-b border-slate-100">
                      <span><span className="font-mono text-slate-400 mr-1.5">{r.code}</span>{renderLabel(r.nameEn, r.nameMr)}</span>
                      <span className="font-semibold tabular-nums whitespace-nowrap">{formatCurrency(r.amountPaise, language)}</span>
                    </div>
                  ))}
                </div>
                <div className="flex justify-between font-bold text-navy-900 pt-2.5 mt-2 border-t-2 border-navy-800">
                  <span>{renderLabel('Total Assets', 'एकूण मालमत्ता')}</span>
                  <span className="tabular-nums">{formatCurrency(bs.totalAssetsPaise, language)}</span>
                </div>
              </div>
            </div>
          </Card>
        </div>
      )}

      {tab === 'directory' && (
        <div className="space-y-4">
          <Card title="16 Standardized Reports (A–P)" subtitle="Select any report below — supports search, sorting, pagination, CSV, Excel, and bilingual Print/PDF">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {REPORT_CATALOG.map((rep) => {
                const active = selectedReport === rep.code;
                return (
                  <button
                    key={rep.code}
                    type="button"
                    onClick={() => {
                      if (rep.code === 'A' || rep.code === 'B' || rep.code === 'C') {
                        setTab('statements');
                      } else {
                        setSelectedReport(rep.code);
                      }
                    }}
                    className={`p-2.5 rounded-lg border text-left transition-colors text-xs ${
                      active
                        ? 'bg-navy-800 text-white border-navy-800'
                        : 'bg-surface-muted hover:bg-navy-50 text-navy-900 border-surface-border'
                    }`}
                  >
                    <span className={`font-mono font-bold mr-1.5 ${active ? 'text-amber-300' : 'text-navy-700'}`}>{rep.code}.</span>
                    <span className="font-semibold">{language === 'mr' ? rep.titleMr : rep.titleEn}</span>
                  </button>
                );
              })}
            </div>
          </Card>

          <Card
            title={activeDirectoryReport.title}
            subtitle={`Period: ${effectiveRange.fromDate} → ${effectiveRange.toDate}`}
            action={
              <div className="flex flex-wrap gap-2">
                {selectedReport === 'J' && (
                  <select className="text-xs rounded-lg border border-surface-border px-2 py-1.5 bg-white" value={ledgerAccountId || data.accounts[0]?.id || ''} onChange={(e) => setLedgerAccountId(e.target.value)}>
                    {data.accounts.map((a) => (
                      <option key={a.id} value={a.id}>{a.code} — {language === 'mr' ? a.nameMr : a.nameEn}</option>
                    ))}
                  </select>
                )}
                <Button size="sm" variant="outline" onClick={() => exportToCsv(`report_${selectedReport}.csv`, activeDirectoryReport.csvHeaders, activeDirectoryReport.csvRows)}>
                  <Download className="w-3.5 h-3.5" /> CSV
                </Button>
                <Button size="sm" variant="outline" onClick={() => exportToExcel(`report_${selectedReport}.xls`, activeDirectoryReport.title, activeDirectoryReport.csvHeaders, activeDirectoryReport.csvRows)}>
                  <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
                </Button>
              </div>
            }
          >
            <DataTable data={activeDirectoryReport.rows} columns={activeDirectoryReport.columns} pageSize={10} />
          </Card>
        </div>
      )}

      {tab === 'trial' && (
        <Card
          title={t('finance.trialBalance')}
          action={
            <div className="flex items-center gap-2">
              <Badge tone={data.trialBalance.isBalanced ? 'green' : 'red'}>{data.trialBalance.isBalanced ? 'Balanced ✓' : 'Mismatch'}</Badge>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  exportToCsv(
                    'trial_balance.csv',
                    ['Code', 'Account EN', 'Account MR', 'Category', 'Debit (INR)', 'Credit (INR)'],
                    data.trialBalance.rows.map((r) => [
                      r.accountHead.code,
                      r.accountHead.nameEn,
                      r.accountHead.nameMr,
                      r.accountHead.category,
                      r.totalDebitPaise / 100,
                      r.totalCreditPaise / 100,
                    ])
                  )
                }
              >
                <Download className="w-3.5 h-3.5" /> CSV
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  exportToExcel(
                    'trial_balance.xls',
                    `${currentOrg.nameEn} - Trial Balance`,
                    ['Code', 'Account EN', 'Account MR', 'Category', 'Debit (INR)', 'Credit (INR)'],
                    data.trialBalance.rows.map((r) => [
                      r.accountHead.code,
                      r.accountHead.nameEn,
                      r.accountHead.nameMr,
                      r.accountHead.category,
                      r.totalDebitPaise / 100,
                      r.totalCreditPaise / 100,
                    ]),
                    ['TOTAL', '', '', '', data.trialBalance.totalDebitPaise / 100, data.trialBalance.totalCreditPaise / 100]
                  )
                }
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
              </Button>
            </div>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-navy-50 text-navy-800 border-b border-surface-border">
                <tr>
                  <th className="px-3 py-2">Code</th>
                  <th className="px-3 py-2">Account Head</th>
                  <th className="px-3 py-2">Category</th>
                  <th className="px-3 py-2 text-right">{t('finance.debit')}</th>
                  <th className="px-3 py-2 text-right">{t('finance.credit')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {data.trialBalance.rows.map((r) => (
                  <tr key={r.accountHead.id}>
                    <td className="px-3 py-2 font-mono">{r.accountHead.code}</td>
                    <td className="px-3 py-2 font-medium">{renderLabel(r.accountHead.nameEn, r.accountHead.nameMr)}</td>
                    <td className="px-3 py-2 uppercase text-[10px]">{r.accountHead.category}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(r.totalDebitPaise, language)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(r.totalCreditPaise, language)}</td>
                  </tr>
                ))}
                <tr className="bg-navy-50 font-bold text-navy-900">
                  <td colSpan={3} className="px-3 py-2.5">{t('app.total')}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatCurrency(data.trialBalance.totalDebitPaise, language)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatCurrency(data.trialBalance.totalCreditPaise, language)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'builder' && (
        <div className="space-y-4">
          <Card title={t('finance.customReportBuilder')} subtitle="Select entity, columns, save templates, and export to Excel/CSV">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
              <FormField label="Data Entity">
                <select
                  className={inputCls}
                  value={builderEntity}
                  onChange={(e) => {
                    const ent = e.target.value as CustomReportTemplate['entity'];
                    setBuilderEntity(ent);
                    setBuilderCols(entityFieldMap[ent].slice(0, 5));
                  }}
                >
                  {Object.keys(entityFieldMap).map((k) => (
                    <option key={k} value={k}>{k.toUpperCase()}</option>
                  ))}
                </select>
              </FormField>
              <FormField label="Template Name">
                <input className={inputCls} placeholder="e.g. Monthly Loan Audit" value={templateName} onChange={(e) => setTemplateName(e.target.value)} />
              </FormField>
              <div className="flex items-end gap-2">
                <Button size="sm" onClick={saveTemplate}><Save className="w-3.5 h-3.5" /> Save Template</Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    exportToExcel(
                      `custom_${builderEntity}.xls`,
                      `Custom ${builderEntity} Report`,
                      builderCols,
                      builderRows.map((r) => builderCols.map((c) => {
                        const val = r[c];
                        return c.endsWith('Paise') && typeof val === 'number' ? val / 100 : String(val ?? '');
                      }))
                    )
                  }
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 mb-4">
              {entityFieldMap[builderEntity].map((col) => {
                const checked = builderCols.includes(col);
                return (
                  <label key={col} className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs border cursor-pointer ${checked ? 'bg-navy-800 text-white border-navy-800' : 'bg-white text-slate-600 border-surface-border'}`}>
                    <input
                      type="checkbox"
                      className="hidden"
                      checked={checked}
                      onChange={() =>
                        setBuilderCols((prev) => (prev.includes(col) ? prev.filter((x) => x !== col) : [...prev, col]))
                      }
                    />
                    {col}
                  </label>
                );
              })}
            </div>

            <div className="overflow-x-auto border border-surface-border rounded-lg">
              <table className="w-full text-xs text-left">
                <thead className="bg-navy-50 text-navy-800 border-b border-surface-border">
                  <tr>{builderCols.map((c) => <th key={c} className="px-3 py-2">{c}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {builderRows.slice(0, 12).map((row, i) => (
                    <tr key={i}>
                      {builderCols.map((c) => {
                        const val = row[c];
                        return (
                          <td key={c} className="px-3 py-2 tabular-nums">
                            {c.endsWith('Paise') && typeof val === 'number' ? formatCurrency(val, language) : String(val ?? '—')}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="Saved Organization Templates">
            <div className="flex flex-wrap gap-2">
              {data.templates.map((tpl) => (
                <button
                  key={tpl.id}
                  onClick={() => {
                    setBuilderEntity(tpl.entity);
                    setBuilderCols(tpl.columns);
                    notify('info', `Loaded template: ${tpl.name}`);
                  }}
                  className="px-3 py-2 rounded-lg border border-surface-border bg-white hover:border-navy-600 text-xs text-left"
                >
                  <p className="font-semibold text-navy-900">{tpl.name}</p>
                  <p className="text-[11px] text-slate-500">{tpl.entity} • {tpl.columns.length} cols</p>
                </button>
              ))}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
};
