import React, { useEffect, useMemo, useRef, useState } from 'react';
import i18n from '../../i18n';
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
import { evaluateExportAccess } from '../../domain/entitlements';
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
  const { db, currentOrg, currentMembership, can, entitlementCtx, mutateDb, notify, language, currentUser } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('reports', 'view');
  const invalidDateRangeRef = useRef(false);
  const exportToCsv: typeof rawExportToCsv = (...args) => {
    if (invalidDateRangeRef.current) { notify('error', i18n.t('ui.fixTheInvalidDateRangeBeforeExporting')); return; }
    const decision = evaluateExportAccess(entitlementCtx, can('reports', 'export').allowed); if (!decision.allowed) { notify('error', decision.reason || i18n.t('ui.exportIsNotAvailable')); return; }
    rawExportToCsv(...args);
  };
  const exportToExcel: typeof rawExportToExcel = (...args) => {
    if (invalidDateRangeRef.current) { notify('error', i18n.t('ui.fixTheInvalidDateRangeBeforeExporting')); return; }
    const decision = evaluateExportAccess(entitlementCtx, can('reports', 'export').allowed); if (!decision.allowed) { notify('error', decision.reason || i18n.t('ui.exportIsNotAvailable')); return; }
    rawExportToExcel(...args);
  };

  const [tab, setTab] = useState(defaultTab);
  // A-C live on the statements tab; the directory tab renders D-P.
  // Defaulting the directory to 'A' highlighted A while the switch
  // fell through to P (Dividend) content and exported it as report_A.
  const directorySafeReport = (code: ReportCode, forTab: string): ReportCode =>
    forTab === 'directory' && (code === 'A' || code === 'B' || code === 'C') ? 'D' : code;
  const [selectedReport, setSelectedReport] = useState<ReportCode>(
    directorySafeReport(defaultReport, defaultTab)
  );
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
    setSelectedReport(directorySafeReport(defaultReport, defaultTab));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultReport, defaultTab]);

  const handleTabChange = (nextTab: string) => {
    setTab(nextTab);
    setSelectedReport((prev) => directorySafeReport(prev, nextTab));
  };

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
  invalidDateRangeRef.current = invalidDateRange;

  const data = useMemo(() => {
    if (!currentOrg) return null;
    const orgId = currentOrg.id;
    const accounts = db.accountHeads.filter((a) => a.organizationId === orgId);

    // User scope (item: cluster/SHG/self see ONLY their scope).
    // canAccessScopeRecord alone lets a scoped user see records with
    // no cluster/SHG id (org-level rows); financial reports need the
    // stricter rule below, resolving member -> SHG -> cluster.
    const orgShgs = db.shgs.filter((x) => x.organizationId === orgId);
    const orgMembers = db.members.filter((x) => x.organizationId === orgId);
    const shgById = new Map(orgShgs.map((x) => [x.id, x]));
    const memberById = new Map(orgMembers.map((x) => [x.id, x]));
    const scope = viewPerm.scope;
    const assignedClusters = currentMembership?.assignedClusterIds ?? [];
    const assignedShgs = currentMembership?.assignedShgIds ?? [];
    const linkedMember = currentMembership?.linkedMemberId
      ? memberById.get(currentMembership.linkedMemberId)
      : undefined;
    const inUserScope = (rec: { clusterId?: string; shgId?: string; memberId?: string }): boolean => {
      if (scope === 'platform' || scope === 'organization') return true;
      const recShgId = rec.shgId || (rec.memberId ? memberById.get(rec.memberId)?.shgId : undefined);
      const recClusterId =
        rec.clusterId || (recShgId ? shgById.get(recShgId)?.clusterId : undefined);
      if (scope === 'cluster') return Boolean(recClusterId && assignedClusters.includes(recClusterId));
      if (scope === 'shg') return Boolean(recShgId && assignedShgs.includes(recShgId));
      if (scope === 'self') return Boolean(rec.memberId && rec.memberId === currentMembership?.linkedMemberId);
      return false;
    };

    const clusters = db.clusters.filter(
      (c) =>
        c.organizationId === orgId &&
        (scope === 'platform' || scope === 'organization'
          ? true
          : scope === 'cluster'
            ? assignedClusters.includes(c.id)
            : scope === 'shg'
              ? orgShgs.some((x) => assignedShgs.includes(x.id) && x.clusterId === c.id)
              : linkedMember?.clusterId === c.id)
    );
    const shgs = orgShgs.filter((x) =>
      scope === 'self' ? linkedMember?.shgId === x.id : inUserScope({ clusterId: x.clusterId, shgId: x.id })
    );
    const members = orgMembers.filter((m) =>
      inUserScope({ clusterId: m.clusterId, shgId: m.shgId, memberId: m.id })
    );
    const txs = db.transactions.filter(
      (tx) => tx.organizationId === orgId && inUserScope(tx)
    );
    const savings = db.savingsEntries.filter(
      (x) => x.organizationId === orgId && inUserScope(x)
    );
    const loans = db.loans.filter((l) => l.organizationId === orgId && inUserScope(l));
    const repayments = db.loanRepayments.filter(
      (r) => r.organizationId === orgId && inUserScope(r)
    );
    const fds = db.fixedDeposits.filter((f) => f.organizationId === orgId && inUserScope(f));
    const dividends = db.dividends.filter((d) => d.organizationId === orgId && inUserScope(d));
    const expenses = db.expenses.filter((e) => e.organizationId === orgId && inUserScope(e));
    const templates = db.reportTemplates.filter((rt) => rt.organizationId === orgId);

    // Invalid range is an error state (content hidden below), never
    // silently widened to all-time by dropping the dates.
    const scopeFilter = {
      clusterId: filterClusterId || undefined,
      shgId: filterShgId || undefined,
      memberId: filterMemberId || undefined,
      fromDate: effectiveRange.fromDate,
      toDate: effectiveRange.toDate,
      shgs,
    };

    const statements = deriveFinancialStatements(accounts, txs, scopeFilter);
    // Report A: Bazar trading flows separated from SHG heads (Bazar
    // vouchers post as expense/other_receipt with bazar_* references).
    const isBazarTx = (tx: (typeof txs)[number]) =>
      Boolean(tx.referenceEntityType?.startsWith('bazar_'));
    const rpShg = deriveFinancialStatements(
      accounts,
      txs.filter((tx) => !isBazarTx(tx)),
      scopeFilter
    ).receiptsAndPayments;
    const rpBazar = deriveFinancialStatements(
      accounts,
      txs.filter(isBazarTx),
      scopeFilter
    ).receiptsAndPayments;
    // Trial Balance = closing balances as of toDate (opening before
    // fromDate + period movement), not period movement only.
    const trialBalance = computeTrialBalance(accounts, txs, { ...scopeFilter, fromDate: undefined });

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
      expenses,
      templates,
      statements,
      rpShg,
      rpBazar,
      trialBalance,
    };
  }, [db, currentOrg, viewPerm.scope, currentMembership, filterClusterId, filterShgId, filterMemberId, effectiveRange]);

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
      !invalidDateRange &&
      (!effectiveRange.fromDate || dt >= effectiveRange.fromDate) &&
      (!effectiveRange.toDate || dt <= effectiveRange.toDate);
    // Register/stock reports are as-of the period end, not all-time.
    const asOfPeriodEnd = (dt: string) =>
      !invalidDateRange && (!effectiveRange.toDate || dt <= effectiveRange.toDate);
    const disbursedLoan = (l: (typeof data.loans)[number]) =>
      (l.status === 'active' || l.status === 'overdue' || l.status === 'closed') &&
      asOfPeriodEnd(l.disbursementDate);
    const outstandingLoan = (l: (typeof data.loans)[number]) =>
      (l.status === 'active' || l.status === 'overdue') && asOfPeriodEnd(l.disbursementDate);

    switch (selectedReport) {
      case 'D': {
        const rows = scopedShgs.filter((s) => asOfPeriodEnd(s.formationDate)).map((s, idx) => ({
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
          title: i18n.t('ui.dShgRegistrationReport'),
          columns: [
            { accessorKey: 'sr', header: i18n.t('ui.sr') },
            { accessorKey: 'code', header: i18n.t('ui.shgId') },
            { accessorKey: 'name', header: i18n.t('ui.shgName') },
            { accessorKey: 'cluster', header: i18n.t('ui.cluster') },
            { accessorKey: 'date', header: i18n.t('ui.commencingDate') },
            { accessorKey: 'village', header: i18n.t('ui.village') },
            { accessorKey: 'bank', header: i18n.t('finance.bank') },
            { accessorKey: 'saving', header: i18n.t('ui.monthlySaving7ae2') },
            { accessorKey: 'members', header: i18n.t('dataSafety.members') },
            { accessorKey: 'status', header: i18n.t('app.status'), cell: ({ row }) => <StatusBadge status={String(row.original.status)} /> },
          ],
          rows,
          csvHeaders: ['Sr', i18n.t('ui.shgId'), i18n.t('ui.shgName'), i18n.t('ui.cluster'), i18n.t('ui.commencingDate'), i18n.t('ui.village'), i18n.t('finance.bank'), i18n.t('ui.monthlySaving'), i18n.t('dataSafety.members'), i18n.t('app.status')],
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
          shgs: data.shgs.filter((s) => s.clusterId === c.id && asOfPeriodEnd(s.formationDate)).length,
          status: c.status,
        }));
        return {
          title: i18n.t('ui.eClusterRegistrationReport'),
          columns: [
            { accessorKey: 'sr', header: i18n.t('ui.sr') },
            { accessorKey: 'code', header: i18n.t('ui.clusterId') },
            { accessorKey: 'name', header: i18n.t('ui.clusterNamed6ed') },
            { accessorKey: 'block', header: i18n.t('ui.block') },
            { accessorKey: 'district', header: i18n.t('ui.district') },
            { accessorKey: 'coordinator', header: i18n.t('ui.coordinator') },
            { accessorKey: 'shgs', header: i18n.t('ui.shgs') },
            { accessorKey: 'status', header: i18n.t('app.status'), cell: ({ row }) => <StatusBadge status={String(row.original.status)} /> },
          ],
          rows,
          csvHeaders: ['Sr', i18n.t('ui.clusterId'), i18n.t('ui.clusterNamed6ed'), i18n.t('ui.block'), i18n.t('ui.district'), i18n.t('ui.coordinator'), i18n.t('ui.mobile'), i18n.t('ui.shgs'), i18n.t('app.status')],
          csvRows: rows.map((r) => [r.sr, r.code, r.name, r.block, r.district, r.coordinator, r.mobile, r.shgs, r.status]),
        };
      }
      case 'F': {
        const rows = scopedShgs.filter((s) => asOfPeriodEnd(s.formationDate)).map((s, idx) => {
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
          title: i18n.t('ui.fClusterWiseShgReport'),
          columns: [
            { accessorKey: 'sr', header: i18n.t('ui.sr') },
            { accessorKey: 'cluster', header: i18n.t('ui.cluster') },
            { accessorKey: 'shgCode', header: i18n.t('ui.shgId') },
            { accessorKey: 'shgName', header: i18n.t('ui.shgName') },
            { accessorKey: 'village', header: i18n.t('ui.village') },
            { accessorKey: 'members', header: i18n.t('dataSafety.members') },
            { accessorKey: 'status', header: i18n.t('app.status'), cell: ({ row }) => <StatusBadge status={String(row.original.status)} /> },
          ],
          rows,
          csvHeaders: ['Sr', i18n.t('ui.cluster'), i18n.t('ui.shgId'), i18n.t('ui.shgName'), i18n.t('ui.village'), i18n.t('dataSafety.members'), i18n.t('app.status')],
          csvRows: rows.map((r) => [r.sr, r.cluster, r.shgCode, r.shgName, r.village, r.members, r.status]),
        };
      }
      case 'G': {
        const rows = scopedMembers.map((m, idx) => {
          const periodSav = data.savings
            .filter((s) => s.memberId === m.id && s.status === 'posted' && inPeriod(s.entryDate))
            .reduce((a, b) => a + (b.entryType === 'withdrawal' ? -b.amountPaise : b.amountPaise), 0);
          const totalSav = m.openingSavingsPaise + data.savings.filter((s) => s.memberId === m.id && s.status === 'posted' && asOfPeriodEnd(s.entryDate)).reduce((a, b) => a + (b.entryType === 'withdrawal' ? -b.amountPaise : b.amountPaise), 0);
          const outLoan = data.loans.filter((l) => l.memberId === m.id && outstandingLoan(l)).reduce((a, b) => a + b.outstandingPrincipalPaise, 0);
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
          title: i18n.t('ui.gMemberWiseConsolidatedReport'),
          columns: [
            { accessorKey: 'sr', header: i18n.t('ui.sr') },
            { accessorKey: 'code', header: i18n.t('ui.memberId') },
            { accessorKey: 'name', header: i18n.t('ui.memberName9349') },
            { accessorKey: 'shg', header: i18n.t('ui.shg') },
            { accessorKey: 'periodSav', header: i18n.t('ui.periodSavings') },
            { accessorKey: 'totalSav', header: i18n.t('ui.closingSavings') },
            { accessorKey: 'outLoan', header: i18n.t('ui.outstandingLoan') },
          ],
          rows,
          csvHeaders: ['Sr', i18n.t('ui.memberId'), i18n.t('ui.memberName9349'), i18n.t('ui.shg'), i18n.t('ui.periodSavingsInr'), i18n.t('ui.closingSavingsInr'), i18n.t('ui.outstandingLoanInr')],
          csvRows: rows.map((r) => [r.sr, r.code, r.name, r.shg, r.periodSav, r.totalSav, r.outLoan]),
        };
      }
      case 'H': {
        const rows = scopedClusters.map((c, idx) => {
          const sav = data.savings.filter((s) => s.clusterId === c.id && s.status === 'posted' && inPeriod(s.entryDate)).reduce((a, b) => a + (b.entryType === 'withdrawal' ? -b.amountPaise : b.amountPaise), 0);
          const ln = data.loans.filter((l) => l.clusterId === c.id && outstandingLoan(l)).reduce((a, b) => a + b.outstandingPrincipalPaise, 0);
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
          title: i18n.t('ui.hClusterWiseConsolidatedReport'),
          columns: [
            { accessorKey: 'sr', header: i18n.t('ui.sr') },
            { accessorKey: 'code', header: i18n.t('ui.code') },
            { accessorKey: 'name', header: i18n.t('ui.cluster') },
            { accessorKey: 'shgs', header: i18n.t('ui.shgs') },
            { accessorKey: 'members', header: i18n.t('dataSafety.members') },
            { accessorKey: 'savings', header: i18n.t('ui.periodSavings') },
            { accessorKey: 'loans', header: i18n.t('ui.outstandingLoans') },
          ],
          rows,
          csvHeaders: ['Sr', i18n.t('ui.code'), i18n.t('ui.cluster'), i18n.t('ui.shgs'), i18n.t('dataSafety.members'), i18n.t('ui.periodSavingsInr'), i18n.t('ui.outstandingLoansInr')],
          csvRows: rows.map((r) => [r.sr, r.code, r.name, r.shgs, r.members, r.savings, r.loans]),
        };
      }
      case 'I': {
        const rows = scopedShgs.map((s, idx) => {
          const shgMbrs = data.members.filter((m) => m.shgId === s.id);
          const sav = shgMbrs.reduce((a, m) => a + m.openingSavingsPaise, 0) + data.savings.filter((e) => e.shgId === s.id && e.status === 'posted' && asOfPeriodEnd(e.entryDate)).reduce((a, b) => a + (b.entryType === 'withdrawal' ? -b.amountPaise : b.amountPaise), 0);
          const ln = data.loans.filter((l) => l.shgId === s.id && outstandingLoan(l)).reduce((a, b) => a + b.outstandingPrincipalPaise, 0);
          const intPaid = data.repayments.filter((r) => r.shgId === s.id && inPeriod(r.repaymentDate)).reduce((a, b) => a + b.interestPaise, 0);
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
          title: i18n.t('ui.iShgWiseConsolidatedReport'),
          columns: [
            { accessorKey: 'sr', header: i18n.t('ui.sr') },
            { accessorKey: 'code', header: i18n.t('ui.shgId') },
            { accessorKey: 'name', header: i18n.t('ui.shgName') },
            { accessorKey: 'members', header: i18n.t('dataSafety.members') },
            { accessorKey: 'savings', header: i18n.t('ui.totalSavings') },
            { accessorKey: 'loans', header: i18n.t('ui.outstandingLoans') },
            { accessorKey: 'interest', header: i18n.t('ui.interestCollectedInPeriod') },
          ],
          rows,
          csvHeaders: ['Sr', i18n.t('ui.shgId'), i18n.t('ui.shgName'), i18n.t('dataSafety.members'), i18n.t('ui.totalSavingsInr'), i18n.t('ui.outstandingLoansInr'), i18n.t('ui.interestCollectedInPeriodInr')],
          csvRows: rows.map((r) => [r.sr, r.code, r.name, r.members, r.savings, r.loans, r.interest]),
        };
      }
      case 'J': {
        const ah = data.accounts.find((a) => a.id === ledgerAccountId) || data.accounts[0];
        const hist = ah
          ? computeAccountLedgerHistory(
              ah,
              data.accounts,
              data.txs.filter((tx) => !filterClusterId || tx.clusterId === filterClusterId),
              {
              includeSubAccounts: true,
              shgId: filterShgId || undefined,
              memberId: filterMemberId || undefined,
                fromDate: effectiveRange.fromDate,
                toDate: effectiveRange.toDate,
              }
            )
          : { openingBalancePaise: 0, rows: [], totalDebitPaise: 0, totalCreditPaise: 0, closingBalancePaise: 0 };
        const rows = [
          {
            date: effectiveRange.fromDate,
            voucher: 'OPENING',
            description: i18n.t('ui.openingBalancePostingsBefore'),
            debit: 0,
            credit: 0,
            balance: hist.openingBalancePaise / 100,
          },
          ...hist.rows.map((r) => ({
          date: r.date,
          voucher: r.voucherNumber,
          description: r.description,
          debit: r.debitPaise / 100,
          credit: r.creditPaise / 100,
            balance: r.runningBalancePaise / 100,
          })),
        ];
        return {
          title: `J. Micro-Bank Account Ledger — ${ah ? `${ah.code} ${renderLabel(ah.nameEn, ah.nameMr)}` : ''}`,
          columns: [
            { accessorKey: 'date', header: i18n.t('app.date') },
            { accessorKey: 'voucher', header: i18n.t('ui.voucher') },
            { accessorKey: 'description', header: i18n.t('ui.description') },
            { accessorKey: 'debit', header: i18n.t('ui.debitDr') },
            { accessorKey: 'credit', header: i18n.t('ui.creditCr') },
            { accessorKey: 'balance', header: i18n.t('ui.balance635b') },
          ],
          rows,
          csvHeaders: [i18n.t('app.date'), i18n.t('ui.voucher'), i18n.t('ui.description'), i18n.t('ui.debitDr'), i18n.t('ui.creditCr'), 'Balance (INR)'],
          csvRows: rows.map((r) => [r.date, r.voucher, r.description, r.debit, r.credit, r.balance]),
        };
      }
      case 'K': {
        const rows = data.savings
          .filter((s) => s.status === 'posted' && (!filterClusterId || s.clusterId === filterClusterId) && (!filterShgId || s.shgId === filterShgId) && (!filterMemberId || s.memberId === filterMemberId) && inPeriod(s.entryDate))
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
          title: i18n.t('ui.kMemberSavingsReport'),
          columns: [
            { accessorKey: 'date', header: i18n.t('app.date') },
            { accessorKey: 'member', header: i18n.t('ui.member') },
            { accessorKey: 'fy', header: 'FY' },
            { accessorKey: 'type', header: i18n.t('ui.type') },
            { accessorKey: 'mode', header: i18n.t('ui.mode') },
            { accessorKey: 'amount', header: i18n.t('ui.amounteea8') },
            { accessorKey: 'status', header: i18n.t('app.status'), cell: ({ row }) => <StatusBadge status={String(row.original.status)} /> },
          ],
          rows,
          csvHeaders: [i18n.t('app.date'), i18n.t('ui.member'), 'FY', i18n.t('ui.type'), i18n.t('ui.mode'), 'Amount (INR)', i18n.t('app.status')],
          csvRows: rows.map((r) => [r.date, r.member, r.fy, r.type, r.mode, r.amount, r.status]),
        };
      }
      case 'L': {
        const rows = data.loans
          .filter((l) => disbursedLoan(l) && (!filterClusterId || l.clusterId === filterClusterId) && (!filterShgId || l.shgId === filterShgId) && (!filterMemberId || l.memberId === filterMemberId))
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
          title: i18n.t('ui.lMemberLoanReport'),
          columns: [
            { accessorKey: 'loanNumber', header: i18n.t('ui.loanNo') },
            { accessorKey: 'member', header: i18n.t('ui.member') },
            { accessorKey: 'purpose', header: i18n.t('ui.purpose') },
            { accessorKey: 'principal', header: i18n.t('ui.principal') },
            { accessorKey: 'outstanding', header: i18n.t('ui.outstanding3876') },
            { accessorKey: 'interestPaid', header: i18n.t('ui.interestPaid') },
            { accessorKey: 'status', header: i18n.t('app.status'), cell: ({ row }) => <StatusBadge status={String(row.original.status)} /> },
          ],
          rows,
          csvHeaders: [i18n.t('ui.loanNo'), i18n.t('ui.member'), i18n.t('ui.purpose'), 'Principal (INR)', 'Outstanding (INR)', i18n.t('ui.interestPaidInr'), i18n.t('app.status')],
          csvRows: rows.map((r) => [r.loanNumber, r.member, r.purpose, r.principal, r.outstanding, r.interestPaid, r.status]),
        };
      }
      case 'M': {
        const rows = data.txs
          .filter((tx) => (tx.status === 'posted' || tx.status === 'reversed') && (tx.paymentMode === 'bank' || tx.paymentMode === 'upi' || tx.paymentMode === 'cheque') && (!filterClusterId || tx.clusterId === filterClusterId) && (!filterShgId || tx.shgId === filterShgId) && (!filterMemberId || tx.memberId === filterMemberId) && inPeriod(tx.transactionDate))
          .map((tx) => ({
            date: tx.transactionDate,
            voucher: tx.voucherNumber,
            mode: tx.paymentMode.toUpperCase(),
            narration: tx.narration,
            amount: tx.amountPaise / 100,
            reconciled: tx.reconciled ? i18n.t('ui.reconciled') : i18n.t('app.pending'),
          }));
        return {
          title: i18n.t('ui.mBankTransactionsReport'),
          columns: [
            { accessorKey: 'date', header: i18n.t('app.date') },
            { accessorKey: 'voucher', header: i18n.t('ui.voucher') },
            { accessorKey: 'mode', header: i18n.t('ui.mode') },
            { accessorKey: 'narration', header: i18n.t('ui.particulars') },
            { accessorKey: 'amount', header: i18n.t('ui.amounteea8') },
            { accessorKey: 'reconciled', header: i18n.t('ui.reconciliation') },
          ],
          rows,
          csvHeaders: [i18n.t('app.date'), i18n.t('ui.voucher'), i18n.t('ui.mode'), i18n.t('ui.particulars'), 'Amount (INR)', i18n.t('ui.reconciliation')],
          csvRows: rows.map((r) => [r.date, r.voucher, r.mode, r.narration, r.amount, r.reconciled]),
        };
      }
      case 'N': {
        const rows = data.repayments
          .filter((r) => {
            const linkedTx = r.transactionId ? data.txs.find((tx) => tx.id === r.transactionId) : undefined;
            const postedOk = !r.transactionId || (linkedTx && (linkedTx.status === 'posted' || linkedTx.status === 'reversed'));
            return postedOk && (!filterClusterId || r.clusterId === filterClusterId) && (!filterShgId || r.shgId === filterShgId) && (!filterMemberId || r.memberId === filterMemberId) && inPeriod(r.repaymentDate);
          })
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
          title: i18n.t('ui.nInterestCollectionReport'),
          columns: [
            { accessorKey: 'date', header: i18n.t('app.date') },
            { accessorKey: 'member', header: i18n.t('ui.member') },
            { accessorKey: 'principal', header: i18n.t('ui.principal') },
            { accessorKey: 'interest', header: i18n.t('ui.interest') },
            { accessorKey: 'penalty', header: i18n.t('ui.penalty') },
            { accessorKey: 'total', header: i18n.t('ui.total') },
          ],
          rows,
          csvHeaders: [i18n.t('app.date'), i18n.t('ui.member'), 'Principal (INR)', 'Interest (INR)', 'Penalty (INR)', 'Total (INR)'],
          csvRows: rows.map((r) => [r.date, r.member, r.principal, r.interest, r.penalty, r.total]),
        };
      }
      case 'O': {
        const rows = data.fds
          .filter((f) => asOfPeriodEnd(f.startDate) && (!filterClusterId || f.clusterId === filterClusterId) && (!filterShgId || f.shgId === filterShgId))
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
          title: i18n.t('ui.oFixedDepositReport'),
          columns: [
            { accessorKey: 'fdNumber', header: i18n.t('ui.fdNumber') },
            { accessorKey: 'bank', header: i18n.t('finance.bank') },
            { accessorKey: 'principal', header: i18n.t('ui.principal') },
            { accessorKey: 'rate', header: i18n.t('ui.rate5985') },
            { accessorKey: 'startDate', header: i18n.t('ui.startDate') },
            { accessorKey: 'maturityDate', header: i18n.t('finance.maturityDate') },
            { accessorKey: 'maturityAmount', header: i18n.t('ui.maturityValue') },
            { accessorKey: 'status', header: i18n.t('app.status'), cell: ({ row }) => <StatusBadge status={String(row.original.status)} /> },
          ],
          rows,
          csvHeaders: [i18n.t('ui.fdNumber'), i18n.t('finance.bank'), 'Principal (INR)', i18n.t('ui.rate5985'), i18n.t('ui.startDate'), i18n.t('finance.maturityDate'), i18n.t('ui.maturityValueInr'), i18n.t('app.status')],
          csvRows: rows.map((r) => [r.fdNumber, r.bank, r.principal, r.rate, r.startDate, r.maturityDate, r.maturityAmount, r.status]),
        };
      }
      case 'P': {
        const rows = data.dividends
          .filter(
            (d) =>
              d.status === 'distributed' &&
              inPeriod(d.distributionDate) &&
              (!filterClusterId || d.clusterId === filterClusterId || data.shgs.find((s) => s.id === d.shgId)?.clusterId === filterClusterId) &&
              (!filterShgId || d.shgId === filterShgId)
          )
          .flatMap((d) => {
            const shg = data.shgs.find((s) => s.id === d.shgId);
            return d.payouts
              .filter((p) => !filterMemberId || p.memberId === filterMemberId)
              .map((p) => ({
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
          title: i18n.t('ui.pDividendReport'),
          columns: [
            { accessorKey: 'fy', header: 'FY' },
            { accessorKey: 'date', header: i18n.t('app.date') },
            { accessorKey: 'shg', header: i18n.t('ui.shg') },
            { accessorKey: 'member', header: i18n.t('ui.member') },
            { accessorKey: 'savings', header: i18n.t('ui.savingsBase') },
            { accessorKey: 'dividend', header: i18n.t('ui.dividendPaid') },
            { accessorKey: 'status', header: i18n.t('app.status'), cell: ({ row }) => <StatusBadge status={String(row.original.status)} /> },
          ],
          rows,
          csvHeaders: ['FY', i18n.t('app.date'), i18n.t('ui.shg'), i18n.t('ui.member'), i18n.t('ui.savingsBaseInr'), i18n.t('ui.dividendPaidInr'), i18n.t('app.status')],
          csvRows: rows.map((r) => [r.fy, r.date, r.shg, r.member, r.savings, r.dividend, r.status]),
        };
      }
      default:
        // A-C are statements-tab reports; never substitute another
        // report's rows (previously Dividend) under their highlight.
        return { title: i18n.t('ui.selectAReportDP'), columns: [], rows: [], csvHeaders: [], csvRows: [] };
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
    const inRange = (dt: string) =>
      !invalidDateRange && dt >= effectiveRange.fromDate && dt <= effectiveRange.toDate;
    const inFilters = (r: { clusterId?: string; shgId?: string; memberId?: string }) =>
      (!filterClusterId || r.clusterId === filterClusterId) &&
      (!filterShgId || r.shgId === filterShgId) &&
      (!filterMemberId || r.memberId === filterMemberId);
    switch (builderEntity) {
      case 'members': return scopedMembers as unknown as Record<string, unknown>[];
      case 'shgs': return scopedShgs as unknown as Record<string, unknown>[];
      case 'savings':
        return data.savings.filter(
          (x) => x.status === 'posted' && inFilters(x) && inRange(x.entryDate)
        ) as unknown as Record<string, unknown>[];
      case 'loans':
        return data.loans.filter(
          (l) =>
            (l.status === 'active' || l.status === 'overdue' || l.status === 'closed') &&
            inFilters(l) &&
            l.disbursementDate <= effectiveRange.toDate &&
            !invalidDateRange
        ) as unknown as Record<string, unknown>[];
      case 'transactions':
        return data.txs.filter(
          (tx) =>
            (tx.status === 'posted' || tx.status === 'reversed') &&
            inFilters(tx) &&
            inRange(tx.transactionDate)
        ) as unknown as Record<string, unknown>[];
      case 'expenses':
        return data.expenses.filter(
          (e) =>
            (e.status === 'posted' || e.status === 'approved') &&
            inFilters(e) &&
            inRange(e.expenseDate)
        ) as unknown as Record<string, unknown>[];
    }
  })();

  const saveTemplate = () => {
    if (!templateName.trim()) {
      notify('error', i18n.t('ui.enterATemplateName'));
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
    notify('success', i18n.t('ui.reportTemplateSaved'));
    setTemplateName('');
  };

  // Closing trial-balance rows: net balance placed on its Dr/Cr side.
  const trialRows = data.trialBalance.rows.map((r) => {
    const debitSide =
      r.accountHead.normalBalance === 'debit' ? r.netBalancePaise >= 0 : r.netBalancePaise < 0;
    return {
      ...r,
      closingDebitPaise: debitSide ? Math.abs(r.netBalancePaise) : 0,
      closingCreditPaise: debitSide ? 0 : Math.abs(r.netBalancePaise),
    };
  });
  const trialClosingDebitPaise = trialRows.reduce((sum, r) => sum + r.closingDebitPaise, 0);
  const trialClosingCreditPaise = trialRows.reduce((sum, r) => sum + r.closingCreditPaise, 0);
  const trialIsBalanced = trialClosingDebitPaise === trialClosingCreditPaise;

  const rp = data.statements.receiptsAndPayments;
  const labelOther = (line: { code: string; nameEn: string; nameMr: string; amountPaise: number }) =>
    line.code === 'RP-99'
      ? { ...line, nameEn: `Other Receipts/Payments (${line.nameEn})`, nameMr: `इतर (${line.nameMr})` }
      : line;
  const rpReceiptLines = [
    ...data.rpShg.receipts.map(labelOther),
    ...(data.rpBazar.totalReceiptsPaise !== 0
      ? [{ code: 'BZ-R', nameEn: 'Bazar Trading Receipts (separate from SHG)', nameMr: 'बाजार व्यापार जमा (वेगळे)', amountPaise: data.rpBazar.totalReceiptsPaise }]
      : []),
  ];
  const rpPaymentLines = [
    ...data.rpShg.payments.map(labelOther),
    ...(data.rpBazar.totalPaymentsPaise !== 0
      ? [{ code: 'BZ-P', nameEn: 'Bazar Trading Payments (separate from SHG)', nameMr: 'बाजार व्यापार शोधन (वेगळे)', amountPaise: data.rpBazar.totalPaymentsPaise }]
      : []),
  ];
  const pl = data.statements.incomeAndExpenditure;
  const bs = data.statements.balanceSheet;

  return (
    <div className="space-y-4">
      <PageHeader
        title={language === 'mr' ? 'आर्थिक अहवाल व पत्रके (Reports Hub)' : t('nav.reports')}
        subtitle={i18n.t('ui.derivedFromLedger', { org: language === 'mr' ? currentOrg.nameMr : currentOrg.nameEn })}
        badge={
          <div className="flex items-center gap-1.5">
            <Badge tone={bs.isBalanced ? 'green' : 'red'}>
              <CheckCircle2 className="w-3 h-3 mr-1" />
              {bs.isBalanced ? i18n.t('ui.assetsLiabilitiesEquity') : i18n.t('ui.checkBalanceSheet')}
            </Badge>
            <Badge tone={rp.reconciles ? 'green' : 'amber'}>
              {rp.reconciles ? i18n.t('ui.cashBankReconciled') : i18n.t('ui.checkCashBank')}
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
          <FormField label={i18n.t('ui.reportMode')}>
            <select className={inputCls} value={periodMode} onChange={(e) => setPeriodMode(e.target.value as PeriodMode)}>
              <option value="financial_year">{i18n.t('ui.financialYearAprMar')}</option>
              <option value="monthly">{i18n.t('ui.monthlyReport')}</option>
              <option value="yearly">{i18n.t('ui.yearlyReport')}</option>
              <option value="periodical">{i18n.t('ui.periodicalFromTo')}</option>
            </select>
          </FormField>

          {periodMode === 'financial_year' && (
            <FormField label={i18n.t('ui.financialYear')}>
              <select className={inputCls} value={financialYear} onChange={(e) => setFinancialYear(e.target.value)}>
                <option value="2026-27">FY 2026-27</option>
                <option value="2025-26">FY 2025-26</option>
                <option value="2024-25">FY 2024-25</option>
              </select>
            </FormField>
          )}

          {periodMode === 'monthly' && (
            <FormField label={i18n.t('ui.month')}>
              <select className={inputCls} value={selectedMonth} onChange={(e) => setSelectedMonth(Number(e.target.value))}>
                {FY_MONTHS.map((fm) => (
                  <option key={fm.month} value={fm.month}>{language === 'mr' ? fm.labelMr : fm.labelEn} ({financialYear})</option>
                ))}
              </select>
            </FormField>
          )}

          {periodMode === 'yearly' && (
            <FormField label={i18n.t('ui.calendarYear')}>
              <select className={inputCls} value={calendarYear} onChange={(e) => setCalendarYear(e.target.value)}>
                <option value="2026">2026</option>
                <option value="2025">2025</option>
                <option value="2024">2024</option>
              </select>
            </FormField>
          )}

          {periodMode === 'periodical' && (
            <>
              <FormField label={i18n.t('ui.fromDate')}>
                <input type="date" className={inputCls} value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
              </FormField>
              <FormField label={i18n.t('ui.toDate')}>
                <input type="date" className={inputCls} value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
              </FormField>
            </>
          )}

          <FormField label={i18n.t('ui.clusterFilter')}>
            <select className={inputCls} value={filterClusterId} onChange={(e) => { setFilterClusterId(e.target.value); setFilterShgId(''); setFilterMemberId(''); }}>
              <option value="">{i18n.t('ui.allClusters')}</option>
              {data.clusters.map((c) => <option key={c.id} value={c.id}>{c.code} — {language === 'mr' ? c.nameMr : c.nameEn}</option>)}
            </select>
          </FormField>

          <FormField label={i18n.t('ui.shgFilter')}>
            <select className={inputCls} value={filterShgId} onChange={(e) => { setFilterShgId(e.target.value); setFilterMemberId(''); }}>
              <option value="">{i18n.t('ui.allShgs')}</option>
              {data.shgs
                .filter((s) => !filterClusterId || s.clusterId === filterClusterId)
                .map((s) => <option key={s.id} value={s.id}>{s.code} — {language === 'mr' ? s.nameMr : s.nameEn}</option>)}
            </select>
          </FormField>

          <FormField label={i18n.t('ui.memberFilter')}>
            <select className={inputCls} value={filterMemberId} onChange={(e) => setFilterMemberId(e.target.value)}>
              <option value="">{i18n.t('ui.allMembers')}</option>
              {data.members
                .filter((m) => (!filterClusterId || m.clusterId === filterClusterId) && (!filterShgId || m.shgId === filterShgId))
                .map((m) => <option key={m.id} value={m.id}>{m.memberCode} — {language === 'mr' ? m.fullNameMr : m.fullNameEn}</option>)}
            </select>
          </FormField>
        </div>

        {invalidDateRange && (
          <div className="mt-3 p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{i18n.t('ui.invalidDateRangeFromDateCannotBeLaterThanToDate')}</span>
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
        onChange={handleTabChange}
        tabs={[
          { id: 'formats', label: language === 'mr' ? 'अधिकृत नमुने (Format 1–7)' : 'Official SHG Formats (1–7)' },
          { id: 'statements', label: language === 'mr' ? '३ प्रमुख आर्थिक पत्रके (Statements)' : 'SHG Financial Statements (R&P, P&L, Balance Sheet)' },
          { id: 'directory', label: language === 'mr' ? 'सर्व १६ अहवाल (A–P)' : 'All 16 Reports Hub (A–P)' },
          { id: 'trial', label: t('finance.trialBalance') },
          { id: 'builder', label: t('finance.customReportBuilder') },
        ]}
      />

      {invalidDateRange && (
        <Card>
          <div className="flex items-center gap-2 text-sm text-rose-800">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span>
              Invalid date range: From Date ({effectiveRange.fromDate}) is after To Date (
              {effectiveRange.toDate}). No report is shown or exported until the range is fixed.
            </span>
          </div>
        </Card>
      )}

      {!invalidDateRange && tab === 'formats' && (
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
          canExport={evaluateExportAccess(entitlementCtx, can('reports', 'export').allowed).allowed}
          onExportDenied={() =>
            notify(
              'error',
              evaluateExportAccess(entitlementCtx, can('reports', 'export').allowed).reason ||
                i18n.t('ui.exportIsNotAvailable')
            )
          }
        />
      )}

      {!invalidDateRange && tab === 'statements' && (
        <div className="space-y-5">
          {/* A. Receipts and Payments Statement (Two-Column Traditional Layout) */}
          <Card
            title={renderLabel('A. Receipts and Payments Statement', 'अ. जमा व खर्च पत्रक (प्राप्ती व शोधन)')}
            subtitle={i18n.t('ui.reportingPeriod', { from: formatDate(effectiveRange.fromDate, language), to: formatDate(effectiveRange.toDate, language) })}
            action={
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    exportToExcel(
                      'receipts_and_payments.xls',
                      `${currentOrg.nameEn} - Receipts & Payments (${effectiveRange.fromDate} to ${effectiveRange.toDate})`,
                      [i18n.t('ui.side'), 'Head (EN)', 'Head (MR)', i18n.t('ui.amountInr')],
                      [
                        [i18n.t('ui.opening'), 'Opening Cash Balance', 'प्रारंभिक रोख शिल्लक', rp.openingCashPaise / 100],
                        [i18n.t('ui.opening'), 'Opening Bank Balance', 'प्रारंभिक बँक शिल्लक', rp.openingBankPaise / 100],
                        ...rpReceiptLines.map((r) => ['RECEIPT (CR)', r.nameEn, r.nameMr, r.amountPaise / 100]),
                        ['RECEIPT TOTAL', 'Total Receipts', 'एकूण जमा', rp.totalReceiptsPaise / 100],
                        ...rpPaymentLines.map((p) => ['PAYMENT (DR)', p.nameEn, p.nameMr, p.amountPaise / 100]),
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
                  {rpReceiptLines.length === 0 ? (
                    <p className="text-slate-400 py-2">{i18n.t('ui.noReceiptsInSelectedPeriod')}</p>
                  ) : (
                    rpReceiptLines.map((r) => (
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
                  {rpPaymentLines.length === 0 ? (
                    <p className="text-slate-400 py-2">{i18n.t('ui.noPaymentsInSelectedPeriod')}</p>
                  ) : (
                    rpPaymentLines.map((p) => (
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
            subtitle={i18n.t('ui.reportingPeriodExcl', { from: formatDate(effectiveRange.fromDate, language), to: formatDate(effectiveRange.toDate, language) })}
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
                      [i18n.t('ui.type'), i18n.t('ui.code'), 'Head (EN)', 'Head (MR)', i18n.t('ui.amountInr')],
                      [
                        ...pl.income.map((i) => ['INCOME', i.code, i.nameEn, i.nameMr, i.amountPaise / 100]),
                        ['INCOME TOTAL', '', 'Total Income', 'एकूण उत्पन्न', pl.totalIncomePaise / 100],
                        ...pl.expenditure.map((e) => ['EXPENDITURE', e.code, e.nameEn, e.nameMr, e.amountPaise / 100]),
                        ['EXPENDITURE TOTAL', '', 'Total Expenditure', 'एकूण खर्च', pl.totalExpenditurePaise / 100],
                        [pl.surplusPaise >= 0 ? i18n.t('ui.netProfit') : i18n.t('ui.netLoss'), '', pl.surplusPaise >= 0 ? 'Net Profit' : 'Net Loss', pl.surplusPaise >= 0 ? 'निव्वळ नफा' : 'निव्वळ तोटा', Math.abs(pl.surplusPaise) / 100],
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
            subtitle={i18n.t('ui.asOfValidation', { date: formatDate(effectiveRange.toDate, language), assets: formatCurrency(bs.totalAssetsPaise, language), liabilities: formatCurrency(bs.totalLiabilitiesAndEquityPaise, language) })}
            action={
              <div className="flex items-center gap-2">
                <Badge tone={bs.isBalanced ? 'green' : 'red'}>{bs.isBalanced ? i18n.t('ui.balanced') : i18n.t('ui.outOfBalance')}</Badge>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    exportToExcel(
                      'balance_sheet.xls',
                      `${currentOrg.nameEn} - Balance Sheet (As of ${effectiveRange.toDate})`,
                      [i18n.t('ui.section'), i18n.t('ui.code'), 'Account (EN)', 'Account (MR)', i18n.t('ui.amountInr')],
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
                <p className="text-[11px] font-semibold text-slate-500 mb-1">{i18n.t('ui.liabilities')}</p>
                <div className="space-y-1">
                  {bs.liabilities.map((r) => (
                    <div key={r.code} className="flex justify-between gap-2 py-1 border-b border-slate-100">
                      <span><span className="font-mono text-slate-400 mr-1.5">{r.code}</span>{renderLabel(r.nameEn, r.nameMr)}</span>
                      <span className="font-semibold tabular-nums whitespace-nowrap">{formatCurrency(r.amountPaise, language)}</span>
                    </div>
                  ))}
                </div>
                <p className="text-[11px] font-semibold text-slate-500 mt-3 mb-1">{i18n.t('ui.equityReserves')}</p>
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

      {!invalidDateRange && tab === 'directory' && (
        <div className="space-y-4">
          <Card title={i18n.t('ui.n16StandardizedReportsAP')} subtitle={i18n.t('ui.selectAnyReportBelowSupportsSearchSortingPagce4bfa')}>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {REPORT_CATALOG.map((rep) => {
                const active = selectedReport === rep.code;
                return (
                  <button
                    key={rep.code}
                    type="button"
                    onClick={() => {
                      setSelectedReport(rep.code);
                      if (rep.code === 'A' || rep.code === 'B' || rep.code === 'C') {
                        setTab('statements');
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
            subtitle={i18n.t('ui.periodRange', { from: effectiveRange.fromDate, to: effectiveRange.toDate })}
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

      {!invalidDateRange && tab === 'trial' && (
        <Card
          title={t('finance.trialBalance')}
          subtitle={i18n.t('ui.closingBalancesAsOf', { date: effectiveRange.toDate, from: effectiveRange.fromDate })}
          action={
            <div className="flex items-center gap-2">
              <Badge tone={trialIsBalanced ? 'green' : 'red'}>{trialIsBalanced ? i18n.t('ui.balanced') : i18n.t('ui.mismatch')}</Badge>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  exportToCsv(
                    'trial_balance.csv',
                    [i18n.t('ui.code'), i18n.t('ui.accountEn'), i18n.t('ui.accountMr'), i18n.t('ui.category'), i18n.t('ui.debitInr'), i18n.t('ui.creditInr')],
                    trialRows.map((r) => [
                      r.accountHead.code,
                      r.accountHead.nameEn,
                      r.accountHead.nameMr,
                      r.accountHead.category,
                      r.closingDebitPaise / 100,
                      r.closingCreditPaise / 100,
                    ]),
                    ['TOTAL', '', '', '', trialClosingDebitPaise / 100, trialClosingCreditPaise / 100]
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
                    [i18n.t('ui.code'), i18n.t('ui.accountEn'), i18n.t('ui.accountMr'), i18n.t('ui.category'), i18n.t('ui.debitInr'), i18n.t('ui.creditInr')],
                    trialRows.map((r) => [
                      r.accountHead.code,
                      r.accountHead.nameEn,
                      r.accountHead.nameMr,
                      r.accountHead.category,
                      r.closingDebitPaise / 100,
                      r.closingCreditPaise / 100,
                    ]),
                    ['TOTAL', '', '', '', trialClosingDebitPaise / 100, trialClosingCreditPaise / 100]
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
                  <th className="px-3 py-2">{i18n.t('ui.code')}</th>
                  <th className="px-3 py-2">{i18n.t('finance.accountHead')}</th>
                  <th className="px-3 py-2">{i18n.t('ui.category')}</th>
                  <th className="px-3 py-2 text-right">{t('finance.debit')}</th>
                  <th className="px-3 py-2 text-right">{t('finance.credit')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {trialRows.map((r) => (
                  <tr key={r.accountHead.id}>
                    <td className="px-3 py-2 font-mono">{r.accountHead.code}</td>
                    <td className="px-3 py-2 font-medium">{renderLabel(r.accountHead.nameEn, r.accountHead.nameMr)}</td>
                    <td className="px-3 py-2 uppercase text-[10px]">{r.accountHead.category}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(r.closingDebitPaise, language)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(r.closingCreditPaise, language)}</td>
                  </tr>
                ))}
                <tr className="bg-navy-50 font-bold text-navy-900">
                  <td colSpan={3} className="px-3 py-2.5">{t('app.total')}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatCurrency(trialClosingDebitPaise, language)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatCurrency(trialClosingCreditPaise, language)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {!invalidDateRange && tab === 'builder' && (
        <div className="space-y-4">
          <Card title={t('finance.customReportBuilder')} subtitle={i18n.t('ui.selectEntityColumnsSaveTemplatesAndExportToExcelCsv')}>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
              <FormField label={i18n.t('ui.dataEntity')}>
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
              <FormField label={i18n.t('ui.templateName')}>
                <input className={inputCls} placeholder="e.g. Monthly Loan Audit" value={templateName} onChange={(e) => setTemplateName(e.target.value)} />
              </FormField>
              <div className="flex items-end gap-2">
                <Button size="sm" onClick={saveTemplate}><Save className="w-3.5 h-3.5" /> {i18n.t('ui.saveTemplate')}</Button>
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

          <Card title={i18n.t('ui.savedOrganizationTemplates')}>
            <div className="flex flex-wrap gap-2">
              {data.templates.map((tpl) => (
                <button
                  key={tpl.id}
                  onClick={() => {
                    setBuilderEntity(tpl.entity);
                    setBuilderCols(tpl.columns);
                    notify('info', i18n.t('ui.loadedTemplate', { name: tpl.name }));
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
