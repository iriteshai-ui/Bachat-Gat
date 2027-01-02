import React, { useEffect, useMemo, useState } from 'react';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  Download,
  Eye,
  FileSpreadsheet,
  History,
  Plus,
  Printer,
} from 'lucide-react';
import { useApp } from '../../services/appContext';
import {
  AccessRestricted,
  Badge,
  Button,
  Card,
  FormField,
  Modal,
  PageHeader,
  StatCard,
  StatusBadge,
  Tabs,
  inputCls,
} from '../../components/ui';
import { DataTable } from '../../components/ui/DataTable';
import { CustomFieldsSection } from '../../components/customFields/CustomFieldRenderer';
import {
  calculateLoanEmiPaise,
  calculateTotalExpectedInterestPaise,
  isDateInClosedPeriod,
  loanInterestDuePaise,
  loanInterestPayablePaise,
  loanRateLabel,
  validateDoubleEntry,
} from '../../domain/accounting';
import {
  FY_MONTHS,
  formatCurrency,
  formatDate,
  fyMonthFromDate,
  parseNumericInput,
  toPaise,
  uid,
  validateNonNegativeAmount,
  validatePercentRange,
  validatePositiveAmount,
  validateTenureMonths,
} from '../../domain/money';
import { canAccessScopeRecord } from '../../domain/rbac';
import { evaluateExportAccess } from '../../domain/entitlements';
import { exportToCsv as rawExportToCsv, exportToExcel as rawExportToExcel } from '../../services/exportUtils';
import type { LoanRecord, Member, SavingsEntry } from '../../domain/types';

function getPreviousFy(fy: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(fy);
  if (!m) return '2025-26';
  const start = Number(m[1]) - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

function getMemberSavingsBalancePaise(member: Member, savingsEntries: SavingsEntry[]): number {
  const netPosted = savingsEntries
    .filter((s) => s.memberId === member.id && s.status === 'posted')
    .reduce((sum, s) => sum + (s.entryType === 'withdrawal' ? -s.amountPaise : s.amountPaise), 0);
  return member.openingSavingsPaise + netPosted;
}

// ============================================================
// 1. Savings Management & Monthly Saving Chart
// ============================================================
export const SavingsPage: React.FC<{ defaultTab?: string }> = ({ defaultTab = 'chart' }) => {
  const { db, currentOrg, currentMembership, can, makerCheckerEffective, entitlementCtx, mutateDb, notify, language, currentUser } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('savings', 'view');
  const createPerm = can('savings', 'create');
  const approvePerm = can('savings', 'approve');
  const exportToCsv: typeof rawExportToCsv = (...args) => {
    const decision = evaluateExportAccess(entitlementCtx, can('savings', 'export').allowed); if (!decision.allowed) { notify('error', decision.reason || i18n.t('ui.exportIsNotAvailable')); return; }
    rawExportToCsv(...args);
  };
  const exportToExcel: typeof rawExportToExcel = (...args) => {
    const decision = evaluateExportAccess(entitlementCtx, can('savings', 'export').allowed); if (!decision.allowed) { notify('error', decision.reason || i18n.t('ui.exportIsNotAvailable')); return; }
    rawExportToExcel(...args);
  };

  const [activeTab, setActiveTab] = useState(defaultTab);
  const [reportMode, setReportMode] = useState<'fy_chart' | 'monthly' | 'consolidated' | 'periodical'>('fy_chart');
  const [selectedFy, setSelectedFy] = useState('2026-27');
  const [selectedMonth, setSelectedMonth] = useState(() => new Date().getMonth() + 1);
  const [shgFilter, setShgFilter] = useState('');
  const [fromDate, setFromDate] = useState('2026-04-01');
  const [toDate, setToDate] = useState('2026-12-31');
  const [compact20Mode, setCompact20Mode] = useState(true);
  const [historyMember, setHistoryMember] = useState<Member | null>(null);
  const [ledgerMemberId, setLedgerMemberId] = useState('');
  const [modalOpen, setModalOpen] = useState(false);

  const [form, setForm] = useState(() => {
    const today = new Date().toISOString().slice(0, 10);
    const fy = fyMonthFromDate(today);
    return {
    memberId: '',
    financialYear: fy?.financialYear || '2026-27',
    month: String(fy?.month || new Date().getMonth() + 1),
    entryType: 'monthly_deposit' as SavingsEntry['entryType'],
    amount: '500',
    paymentMode: 'cash' as SavingsEntry['paymentMode'],
    entryDate: today,
    notes: '',
    };
  });

  useEffect(() => {
    setActiveTab(defaultTab);
  }, [defaultTab]);

  const shgs = useMemo(
    () =>
      currentOrg
        ? db.shgs.filter(
            (s) =>
              s.organizationId === currentOrg.id &&
              canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: s.clusterId, shgId: s.id })
          )
        : [],
    [db.shgs, currentOrg, viewPerm.scope, currentMembership]
  );

  const members = useMemo(
    () =>
      currentOrg
        ? db.members.filter(
            (m) =>
              m.organizationId === currentOrg.id &&
              canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: m.clusterId, shgId: m.shgId, memberId: m.id })
          )
        : [],
    [db.members, currentOrg, viewPerm.scope, currentMembership]
  );

  const entries = useMemo(
    () =>
      currentOrg
        ? db.savingsEntries.filter(
            (s) =>
              s.organizationId === currentOrg.id &&
              canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: s.clusterId, shgId: s.shgId, memberId: s.memberId })
          )
        : [],
    [db.savingsEntries, currentOrg, viewPerm.scope, currentMembership]
  );

  if (!currentOrg || !viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;

  const activeShgId = shgFilter || shgs[0]?.id || '';
  const chartMembers = shgFilter ? members.filter((m) => m.shgId === shgFilter) : members.filter((m) => !activeShgId || m.shgId === activeShgId);
  const displayShg = shgs.find((s) => s.id === (shgFilter || activeShgId));
  const targetPerMonthPaise = displayShg?.monthlySavingsAmountPaise || currentOrg.monthlySavingsTargetPaise || toPaise(500);
  const prevFy = getPreviousFy(selectedFy);

  const totalCollectedPaise = entries
    .filter((s) => s.status === 'posted')
    .reduce((sum, s) => sum + (s.entryType === 'withdrawal' ? -s.amountPaise : s.amountPaise), 0);
  const totalOpeningPaise = members.reduce((sum, m) => sum + m.openingSavingsPaise, 0);

  // Build Monthly Saving Chart Matrix rows
  const matrixRows = chartMembers.map((m, idx) => {
    const monthTotals: Record<number, { posted: number; pending: number }> = {};
    for (const fm of FY_MONTHS) {
      const mEntries = entries.filter((e) => e.memberId === m.id && e.financialYear === selectedFy && e.month === fm.month);
      const posted = mEntries
        .filter((e) => e.status === 'posted')
        .reduce((a, b) => a + (b.entryType === 'withdrawal' ? -b.amountPaise : b.amountPaise), 0);
      const pending = mEntries
        .filter((e) => e.status === 'pending_approval' || e.status === 'pending_review')
        .reduce((a, b) => a + b.amountPaise, 0);
      monthTotals[fm.month] = { posted, pending };
    }
    const currentFyPaise = Object.values(monthTotals).reduce((a, b) => a + b.posted, 0);
    const prevFyPaise = entries
      .filter((e) => e.memberId === m.id && e.financialYear === prevFy && e.status === 'posted')
      .reduce((a, b) => a + (b.entryType === 'withdrawal' ? -b.amountPaise : b.amountPaise), 0);
    const lifetimePaise = getMemberSavingsBalancePaise(m, entries);

    return {
      srNo: idx + 1,
      member: m,
      monthTotals,
      currentFyPaise,
      prevFyPaise,
      lifetimePaise,
    };
  });

  const grandMonthTotals: Record<number, number> = {};
  for (const fm of FY_MONTHS) {
    grandMonthTotals[fm.month] = matrixRows.reduce((sum, r) => sum + r.monthTotals[fm.month].posted, 0);
  }
  const grandCurrentFy = matrixRows.reduce((sum, r) => sum + r.currentFyPaise, 0);
  const grandPrevFy = matrixRows.reduce((sum, r) => sum + r.prevFyPaise, 0);
  const grandLifetime = matrixRows.reduce((sum, r) => sum + r.lifetimePaise, 0);

  const paddedMatrixRows = compact20Mode && matrixRows.length < 20
    ? [...matrixRows, ...Array.from({ length: 20 - matrixRows.length }, (_, i) => ({ srNo: matrixRows.length + i + 1, member: null as Member | null }))]
    : matrixRows;

  const openQuickRecord = (member?: Member, month?: number) => {
    const target = member || chartMembers[0] || members[0];
    const today = new Date().toISOString().slice(0, 10);
    const fyFromDate = fyMonthFromDate(today);
    setForm({
      memberId: target?.id || '',
      financialYear: month ? selectedFy : fyFromDate?.financialYear || selectedFy,
      month: String(month || fyFromDate?.month || selectedMonth),
      entryType: 'monthly_deposit',
      amount: String((shgs.find((s) => s.id === target?.shgId)?.monthlySavingsAmountPaise || targetPerMonthPaise) / 100),
      paymentMode: 'cash',
      entryDate: today,
      notes: '',
    });
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const mbr = members.find((m) => m.id === (form.memberId || members[0]?.id));
    if (!mbr) {
      notify('error', i18n.t('ui.selectAMemberForTheSavingsEntry'));
      return;
    }
    const amountError = validatePositiveAmount(form.amount, i18n.t('ui.labelSavingsAmount'));
    if (amountError) {
      notify('error', amountError);
      return;
    }
    if (!form.entryDate || !fyMonthFromDate(form.entryDate)) {
      notify('error', i18n.t('ui.enterAValidTransactionDate'));
      return;
    }
    const monthNum = Number(form.month);
    if (!Number.isInteger(monthNum) || monthNum < 1 || monthNum > 12) {
      notify('error', i18n.t('ui.selectAValidFyMonth'));
      return;
    }
    const shg = shgs.find((s) => s.id === mbr.shgId);
    if (!shg || shg.status !== 'active') {
      notify('error', i18n.t('ui.memberMustBelongToAnActiveShg'));
      return;
    }

    const amtPaise = toPaise(form.amount);

    const closedPeriod = isDateInClosedPeriod(form.entryDate, db.financialPeriods || []);
    if (closedPeriod) {
      notify('error', i18n.t('ui.cannotPostSavingsClosed', { code: closedPeriod.code }));
      return;
    }

    const isWithdrawal = form.entryType === 'withdrawal';
    if (isWithdrawal && !currentOrg.allowNegativeSavings) {
      const currentBal = getMemberSavingsBalancePaise(mbr, entries);
      if (amtPaise > currentBal) {
        notify('error', i18n.t('ui.withdrawalExceedsBalance', { amount: formatCurrency(currentBal, language) }));
        return;
      }
    }

    const today = form.entryDate || new Date().toISOString().slice(0, 10);
    const txId = uid('tx');
    const vch = `SAV-${today.slice(2, 4)}${today.slice(5, 7)}-${String(db.transactions.length + 1).padStart(3, '0')}`;
    const cashOrBank = form.paymentMode === 'cash' ? `ah_${currentOrg.id}_1001` : `ah_${currentOrg.id}_1002`;
    const savHead = `ah_${currentOrg.id}_2001`;
    // Effective maker-checker (platform + plan + org toggle), not the raw org toggle:
    // a plan without the feature must not pend postings nobody can check.
    const needsApproval = Boolean(makerCheckerEffective && !approvePerm.allowed);

    const newEntry: SavingsEntry = {
      id: uid('sav'),
      organizationId: currentOrg.id,
      clusterId: mbr.clusterId,
      shgId: mbr.shgId,
      memberId: mbr.id,
      financialYear: form.financialYear,
      month: Number(form.month),
      entryType: form.entryType,
      amountPaise: amtPaise,
      paymentMode: form.paymentMode,
      entryDate: today,
      transactionId: txId,
      status: needsApproval ? 'pending_approval' : 'posted',
      notes: form.notes,
    };

    mutateDb(
      (prev) => ({
        ...prev,
        savingsEntries: [newEntry, ...prev.savingsEntries],
        transactions: [
          {
            id: txId,
            organizationId: currentOrg.id,
            clusterId: mbr.clusterId,
            shgId: mbr.shgId,
            memberId: mbr.id,
            voucherNumber: vch,
            transactionDate: today,
            financialYear: form.financialYear,
            type: isWithdrawal ? 'savings_withdrawal' : 'savings_deposit',
            paymentMode: form.paymentMode,
            amountPaise: amtPaise,
            narration: `${isWithdrawal ? 'Savings withdrawal' : 'Savings deposit'} — ${mbr.fullNameEn} (FY ${form.financialYear})`,
            status: needsApproval ? 'pending_approval' : 'posted',
            entries: [
              { id: uid('le'), transactionId: txId, organizationId: currentOrg.id, clusterId: mbr.clusterId, shgId: mbr.shgId, memberId: mbr.id, accountHeadId: isWithdrawal ? savHead : cashOrBank, debitPaise: amtPaise, creditPaise: 0, description: form.notes || 'Member savings', postingDate: today },
              { id: uid('le'), transactionId: txId, organizationId: currentOrg.id, clusterId: mbr.clusterId, shgId: mbr.shgId, memberId: mbr.id, accountHeadId: isWithdrawal ? cashOrBank : savHead, debitPaise: 0, creditPaise: amtPaise, description: form.notes || 'Member savings', postingDate: today },
            ],
            createdByUserId: currentUser?.id || 'sys',
            createdByName: currentUser?.name || 'System',
            approvedByUserId: needsApproval ? undefined : currentUser?.id,
            approvedByName: needsApproval ? undefined : currentUser?.name,
            createdAt: new Date().toISOString(),
            postedAt: needsApproval ? undefined : new Date().toISOString(),
          },
          ...prev.transactions,
        ],
        approvalRequests: needsApproval
          ? [
              {
                id: uid('apr'),
                organizationId: currentOrg.id,
                clusterId: mbr.clusterId,
                shgId: mbr.shgId,
                entityType: 'transaction',
                entityId: txId,
                title: `Savings Voucher ${vch} — ${mbr.fullNameEn}`,
                summary: `${form.entryType.replace(/_/g, ' ')} of ${formatCurrency(amtPaise, 'en')}`,
                amountPaise: amtPaise,
                requestedByUserId: currentUser?.id || 'sys',
                requestedByName: currentUser?.name || 'System',
                currentStepOrder: 1,
                totalSteps: 1,
                requiredRoleCode: 'treasurer',
                status: 'pending',
                history: [{ stepOrder: 0, action: 'submitted', actorUserId: currentUser?.id || 'sys', actorName: currentUser?.name || 'System', roleCode: 'maker', timestamp: new Date().toISOString() }],
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
              ...prev.approvalRequests,
            ]
          : prev.approvalRequests,
      }),
      { action: 'SAVINGS_RECORDED', resource: 'savings', entityId: newEntry.id, details: `Recorded ${form.entryType} of ₹${form.amount} for ${mbr.fullNameEn} (voucher ${vch})` }
    );
    notify('success', needsApproval ? i18n.t('ui.savingsEntrySubmittedForMakerCheckerApproval') : i18n.t('ui.savingsEntryAndDoubleEntryVoucherPosted'));
    setModalOpen(false);
  };

  const columns: ColumnDef<SavingsEntry, unknown>[] = [
    { accessorKey: 'entryDate', header: t('app.date'), cell: ({ row }) => formatDate(row.original.entryDate, language) },
    {
      header: i18n.t('ui.member'),
      cell: ({ row }) => {
        const m = members.find((x) => x.id === row.original.memberId);
        return m ? `${m.memberCode} — ${language === 'mr' ? m.fullNameMr : m.fullNameEn}` : row.original.memberId;
      },
    },
    { accessorKey: 'financialYear', header: 'FY' },
    {
      header: i18n.t('ui.month'),
      cell: ({ row }) => {
        const fm = FY_MONTHS.find((x) => x.month === row.original.month);
        return fm ? (language === 'mr' ? fm.labelMr : fm.labelEn) : row.original.month;
      },
    },
    { header: i18n.t('ui.type'), cell: ({ row }) => <Badge tone={row.original.entryType === 'withdrawal' ? 'red' : 'blue'}>{i18n.t(`enums.${row.original.entryType}`, row.original.entryType.replace(/_/g, ' '))}</Badge> },
    { header: t('finance.paymentMode'), accessorKey: 'paymentMode' },
    {
      header: t('app.amount'),
      cell: ({ row }) => (
        <span className={`font-semibold tabular-nums ${row.original.entryType === 'withdrawal' ? 'text-rose-700' : 'text-emerald-700'}`}>
          {row.original.entryType === 'withdrawal' ? '-' : '+'}
          {formatCurrency(row.original.amountPaise, language)}
        </span>
      ),
    },
    { accessorKey: 'status', header: t('app.status'), cell: ({ row }) => <StatusBadge status={row.original.status} /> },
  ];

  const exportChartHeaders = [
    i18n.t('ui.srNo'),
    i18n.t('ui.memberName9349'),
    ...FY_MONTHS.map((m) => (language === 'mr' ? m.labelMr : m.labelEn)),
    `FY ${selectedFy} Saving`,
    `FY ${prevFy} Saving`,
    i18n.t('ui.totalSavingAmount'),
  ];
  const exportChartData = matrixRows.map((r) => [
    r.srNo,
    language === 'mr' ? r.member.fullNameMr : r.member.fullNameEn,
    ...FY_MONTHS.map((m) => r.monthTotals[m.month].posted / 100),
    r.currentFyPaise / 100,
    r.prevFyPaise / 100,
    r.lifetimePaise / 100,
  ]);
  const exportChartFooter = [
    '',
    i18n.t('ui.grandTotal'),
    ...FY_MONTHS.map((m) => grandMonthTotals[m.month] / 100),
    grandCurrentFy / 100,
    grandPrevFy / 100,
    grandLifetime / 100,
  ];

  // Member Saving Ledger selection
  const selectedLedgerMember = members.find((m) => m.id === (ledgerMemberId || chartMembers[0]?.id || members[0]?.id));
  const selectedLedgerEntries = selectedLedgerMember
    ? entries
        .filter((e) => e.memberId === selectedLedgerMember.id && e.status === 'posted')
        .sort((a, b) => a.entryDate.localeCompare(b.entryDate))
    : [];

  return (
    <div className="space-y-4">
      <PageHeader
        title={language === 'mr' ? 'मासिक बचत व तक्ता (Monthly Savings)' : t('nav.savings')}
        subtitle={i18n.t('ui.traditionalAprilMarchMonthlySavingChartAutom27ada2')} actions={
          <>
            <Button variant="outline" size="sm" onClick={() => exportToCsv(`saving_chart_${selectedFy}.csv`, exportChartHeaders, [...exportChartData, exportChartFooter])}>
              <Download className="w-3.5 h-3.5" /> CSV
            </Button>
            <Button variant="outline" size="sm" onClick={() => exportToExcel(`saving_chart_${selectedFy}.xls`, `${displayShg?.nameEn || currentOrg.nameEn} - Saving Chart (${selectedFy})`, exportChartHeaders, exportChartData, exportChartFooter)}>
              <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
            </Button>
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="w-3.5 h-3.5" /> {t('app.printPdf')}
            </Button>
            {createPerm.allowed && (
              <Button size="sm" onClick={() => openQuickRecord()}>
                <Plus className="w-3.5 h-3.5" /> {t('finance.newSavings')}
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label={i18n.t('ui.openingSavingsBalance')} value={formatCurrency(totalOpeningPaise, language)} />
        <StatCard label={i18n.t('ui.postedSavingsAllFys')} value={formatCurrency(totalCollectedPaise, language)} tone="emerald" />
        <StatCard label={i18n.t('ui.cumulativeMemberSavings')} value={formatCurrency(totalOpeningPaise + totalCollectedPaise, language)} tone="navy" />
      </div>

      <Tabs
        activeId={activeTab}
        onChange={setActiveTab}
        tabs={[
          { id: 'chart', label: language === 'mr' ? 'मासिक बचत तक्ता (Apr–Mar)' : 'Monthly Saving Chart' },
          { id: 'entries', label: language === 'mr' ? 'बचत व्यवहार नोंदी' : 'Savings Transactions', count: entries.length },
          { id: 'ledger', label: language === 'mr' ? 'सदस्य बचत खातेवही' : 'Member Saving Ledger' },
        ]}
      />

      {activeTab === 'chart' && (
        <Card
          title={`${displayShg ? (language === 'mr' ? displayShg.nameMr : displayShg.nameEn) : currentOrg.nameEn} — ${language === 'mr' ? 'मासिक बचत तक्ता' : 'Monthly Saving Chart'}`}
          subtitle={i18n.t('ui.targetPerMonth', { amount: formatCurrency(targetPerMonthPaise, language) })}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <select className="text-xs rounded-lg border border-surface-border px-2 py-1.5 bg-white" value={reportMode} onChange={(e) => setReportMode(e.target.value as typeof reportMode)}>
                <option value="fy_chart">{i18n.t('ui.financialYearSavingReport')}</option>
                <option value="monthly">{i18n.t('ui.monthlySavingReport')}</option>
                <option value="consolidated">{i18n.t('ui.consolidatedSavingReport')}</option>
                <option value="periodical">{i18n.t('ui.periodicalSavingReport')}</option>
              </select>
              <select className="text-xs rounded-lg border border-surface-border px-2 py-1.5 bg-white" value={selectedFy} onChange={(e) => setSelectedFy(e.target.value)}>
                <option value="2026-27">FY 2026-27</option>
                <option value="2025-26">FY 2025-26</option>
                <option value="2024-25">FY 2024-25</option>
              </select>
              <select className="text-xs rounded-lg border border-surface-border px-2 py-1.5 bg-white" value={activeShgId} onChange={(e) => setShgFilter(e.target.value)}>
                {shgs.map((s) => (
                  <option key={s.id} value={s.id}>{s.code} — {language === 'mr' ? s.nameMr : s.nameEn}</option>
                ))}
              </select>
              {reportMode === 'fy_chart' && (
                <label className="inline-flex items-center gap-1.5 text-xs bg-white border border-surface-border rounded-lg px-2 py-1.5">
                  <input type="checkbox" checked={compact20Mode} onChange={(e) => setCompact20Mode(e.target.checked)} />
                  <span>20-Row Layout</span>
                </label>
              )}
            </div>
          }
        >
          {reportMode === 'fy_chart' && (
            <div className="overflow-x-auto border border-surface-border rounded-lg">
              <table className="w-full text-[11px] text-left border-collapse">
                <thead className="bg-navy-900 text-white">
                  <tr>
                    <th className="px-2 py-2 border-r border-navy-700 text-center w-9">{i18n.t('ui.sr')}</th>
                    <th className="px-2.5 py-2 border-r border-navy-700 min-w-[155px] sticky left-0 bg-navy-900 z-10">
                      {language === 'mr' ? 'सदस्याचे नाव' : 'Member Name'}
                    </th>
                    {FY_MONTHS.map((fm) => (
                      <th key={fm.month} className="px-1.5 py-2 border-r border-navy-700 text-right min-w-[54px]">
                        {language === 'mr' ? fm.labelMr : fm.labelEn}
                      </th>
                    ))}
                    <th className="px-2 py-2 border-r border-navy-700 text-right bg-navy-800">FY {selectedFy}</th>
                    <th className="px-2 py-2 border-r border-navy-700 text-right bg-navy-800">FY {prevFy}</th>
                    <th className="px-2 py-2 text-right bg-emerald-900">{i18n.t('ui.totalSaving')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {paddedMatrixRows.map((r) => {
                    if (!r.member) {
                      return (
                        <tr key={`empty_${r.srNo}`} className="bg-slate-50/40 text-slate-300">
                          <td className="px-2 py-1.5 border-r border-surface-border text-center tabular-nums">{r.srNo}</td>
                          <td className="px-2.5 py-1.5 border-r border-surface-border italic sticky left-0 bg-slate-50/90">—</td>
                          {FY_MONTHS.map((fm) => (
                            <td key={fm.month} className="px-1.5 py-1.5 border-r border-surface-border text-right">—</td>
                          ))}
                          <td className="px-2 py-1.5 border-r border-surface-border text-right">—</td>
                          <td className="px-2 py-1.5 border-r border-surface-border text-right">—</td>
                          <td className="px-2 py-1.5 text-right">—</td>
                        </tr>
                      );
                    }
                    const fullRow = r as (typeof matrixRows)[number];
                    return (
                      <tr key={fullRow.member.id} className="hover:bg-navy-50/40">
                        <td className="px-2 py-1.5 border-r border-surface-border text-center font-semibold text-slate-500 tabular-nums">{fullRow.srNo}</td>
                        <td className="px-2.5 py-1.5 border-r border-surface-border sticky left-0 bg-white z-10">
                          <button
                            type="button"
                            onClick={() => setHistoryMember(fullRow.member)}
                            className="text-left hover:underline font-semibold text-navy-900 block truncate max-w-[155px]"
                            title={i18n.t('ui.viewMemberContributionHistory')}>
                            {language === 'mr' ? fullRow.member.fullNameMr : fullRow.member.fullNameEn}
                          </button>
                          <span className="text-[10px] font-mono text-slate-400">{fullRow.member.memberCode}</span>
                        </td>
                        {FY_MONTHS.map((fm) => {
                          const cell = fullRow.monthTotals[fm.month];
                          const isPending = cell.pending > 0;
                          const isMissing = cell.posted === 0 && !isPending && selectedFy === '2026-27' && fm.month >= 4 && fm.month <= 12;
                          return (
                            <td
                              key={fm.month}
                              className={`px-1.5 py-1.5 border-r border-surface-border text-right tabular-nums ${
                                isPending ? 'bg-amber-50 text-amber-800' : isMissing ? 'bg-rose-50/60 text-rose-600' : ''
                              }`}
                            >
                              {createPerm.allowed ? (
                                <button
                                  type="button"
                                  onClick={() => openQuickRecord(fullRow.member, fm.month)}
                                  className="w-full text-right hover:underline"
                                  title={isPending ? i18n.t('status.pending_approval') : isMissing ? i18n.t('ui.missingContributionClickToRecord') : i18n.t('ui.clickToAddSavings')}
                                >
                                  {cell.posted > 0
                                    ? (cell.posted / 100).toLocaleString('en-IN')
                                    : isPending
                                      ? `${(cell.pending / 100).toLocaleString('en-IN')}*`
                                      : isMissing
                                        ? 'Due'
                                        : '—'}
                                </button>
                              ) : (
                                <span>{cell.posted > 0 ? (cell.posted / 100).toLocaleString('en-IN') : isPending ? 'Pend.' : '—'}</span>
                              )}
                            </td>
                          );
                        })}
                        <td className="px-2 py-1.5 border-r border-surface-border text-right font-semibold tabular-nums bg-navy-50/40">
                          {formatCurrency(fullRow.currentFyPaise, language)}
                        </td>
                        <td className="px-2 py-1.5 border-r border-surface-border text-right tabular-nums text-slate-600">
                          {formatCurrency(fullRow.prevFyPaise, language)}
                        </td>
                        <td className="px-2 py-1.5 text-right font-bold tabular-nums text-emerald-800 bg-emerald-50/40">
                          {formatCurrency(fullRow.lifetimePaise, language)}
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="bg-navy-100 font-bold text-navy-950 border-t-2 border-navy-800">
                    <td colSpan={2} className="px-2.5 py-2 border-r border-navy-200 sticky left-0 bg-navy-100">{i18n.t('ui.grandTotal')}</td>
                    {FY_MONTHS.map((fm) => (
                      <td key={fm.month} className="px-1.5 py-2 border-r border-navy-200 text-right tabular-nums">
                        {(grandMonthTotals[fm.month] / 100).toLocaleString('en-IN')}
                      </td>
                    ))}
                    <td className="px-2 py-2 border-r border-navy-200 text-right tabular-nums">{formatCurrency(grandCurrentFy, language)}</td>
                    <td className="px-2 py-2 border-r border-navy-200 text-right tabular-nums">{formatCurrency(grandPrevFy, language)}</td>
                    <td className="px-2 py-2 text-right tabular-nums text-emerald-900">{formatCurrency(grandLifetime, language)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}

          {reportMode === 'monthly' && (
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <span className="text-xs font-medium text-navy-800">{i18n.t('ui.selectMonth')}</span>
                <select className="text-xs rounded-lg border border-surface-border px-2.5 py-1.5 bg-white" value={selectedMonth} onChange={(e) => setSelectedMonth(Number(e.target.value))}>
                  {FY_MONTHS.map((fm) => <option key={fm.month} value={fm.month}>{language === 'mr' ? fm.labelMr : fm.labelEn}</option>)}
                </select>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-navy-50 text-navy-800 border-b border-surface-border">
                    <tr><th className="px-3 py-2">{i18n.t('ui.sr')}</th><th className="px-3 py-2">{i18n.t('ui.member')}</th><th className="px-3 py-2 text-right">{i18n.t('ui.target')}</th><th className="px-3 py-2 text-right">{i18n.t('ui.paid')}</th><th className="px-3 py-2 text-right">{i18n.t('ui.pendingShortfall')}</th><th className="px-3 py-2">{i18n.t('app.status')}</th></tr>
                  </thead>
                  <tbody className="divide-y divide-surface-border">
                    {matrixRows.map((r) => {
                      const c = r.monthTotals[selectedMonth];
                      const shortfall = Math.max(0, targetPerMonthPaise - c.posted);
                      return (
                        <tr key={r.member.id}>
                          <td className="px-3 py-2">{r.srNo}</td>
                          <td className="px-3 py-2 font-medium">{language === 'mr' ? r.member.fullNameMr : r.member.fullNameEn}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(targetPerMonthPaise, language)}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-emerald-700 font-semibold">{formatCurrency(c.posted, language)}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-rose-700">{formatCurrency(shortfall, language)}</td>
                          <td className="px-3 py-2">
                            {c.pending > 0 ? <Badge tone="amber">{i18n.t('status.pending_approval')}</Badge> : shortfall === 0 ? <Badge tone="green">{i18n.t('ui.paid')}</Badge> : <Badge tone="red">{i18n.t('app.pending')}</Badge>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {reportMode === 'consolidated' && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-navy-50 text-navy-800 border-b border-surface-border">
                  <tr><th className="px-3 py-2">{i18n.t('ui.sr')}</th><th className="px-3 py-2">{i18n.t('ui.member')}</th><th className="px-3 py-2 text-right">{i18n.t('ui.openingBalance')}</th><th className="px-3 py-2 text-right">Prev FY ({prevFy})</th><th className="px-3 py-2 text-right">Current FY ({selectedFy})</th><th className="px-3 py-2 text-right">{i18n.t('ui.lifetimeTotal')}</th></tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {matrixRows.map((r) => (
                    <tr key={r.member.id}>
                      <td className="px-3 py-2">{r.srNo}</td>
                      <td className="px-3 py-2 font-medium">{r.member.memberCode} — {language === 'mr' ? r.member.fullNameMr : r.member.fullNameEn}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(r.member.openingSavingsPaise, language)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(r.prevFyPaise, language)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-emerald-700 font-semibold">{formatCurrency(r.currentFyPaise, language)}</td>
                      <td className="px-3 py-2 text-right tabular-nums font-bold text-navy-900">{formatCurrency(r.lifetimePaise, language)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {reportMode === 'periodical' && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-3 items-end">
                <FormField label={i18n.t('ui.fromDate')}><input type="date" className={inputCls} value={fromDate} onChange={(e) => setFromDate(e.target.value)} /></FormField>
                <FormField label={i18n.t('ui.toDate')}><input type="date" className={inputCls} value={toDate} onChange={(e) => setToDate(e.target.value)} /></FormField>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-navy-50 text-navy-800 border-b border-surface-border">
                    <tr><th className="px-3 py-2">{i18n.t('ui.member')}</th><th className="px-3 py-2 text-right">{i18n.t('ui.deposits')}</th><th className="px-3 py-2 text-right">{i18n.t('ui.withdrawals')}</th><th className="px-3 py-2 text-right">{i18n.t('ui.netPeriodSaving')}</th></tr>
                  </thead>
                  <tbody className="divide-y divide-surface-border">
                    {chartMembers.map((m) => {
                      const pEntries = entries.filter((e) => e.memberId === m.id && e.status === 'posted' && e.entryDate >= fromDate && e.entryDate <= toDate);
                      const dep = pEntries.filter((e) => e.entryType !== 'withdrawal').reduce((a, b) => a + b.amountPaise, 0);
                      const wd = pEntries.filter((e) => e.entryType === 'withdrawal').reduce((a, b) => a + b.amountPaise, 0);
                      return (
                        <tr key={m.id}>
                          <td className="px-3 py-2 font-medium">{m.memberCode} — {language === 'mr' ? m.fullNameMr : m.fullNameEn}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-emerald-700">{formatCurrency(dep, language)}</td>
                          <td className="px-3 py-2 text-right tabular-nums text-rose-700">{formatCurrency(wd, language)}</td>
                          <td className="px-3 py-2 text-right tabular-nums font-semibold">{formatCurrency(dep - wd, language)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <p className="text-[11px] text-slate-500 mt-3">* Marked cells indicate pending approval; highlighted rose cells indicate missing monthly contributions relative to SHG target.</p>
        </Card>
      )}

      {activeTab === 'entries' && (
        <Card><DataTable data={entries} columns={columns} pageSize={12} /></Card>
      )}

      {activeTab === 'ledger' && selectedLedgerMember && (
        <Card
          title={i18n.t('ui.memberSavingLedgerTitle', { code: selectedLedgerMember.memberCode, name: language === 'mr' ? selectedLedgerMember.fullNameMr : selectedLedgerMember.fullNameEn })}
          action={
            <select className="text-xs rounded-lg border border-surface-border px-2.5 py-1.5 bg-white" value={selectedLedgerMember.id} onChange={(e) => setLedgerMemberId(e.target.value)}>
              {members.map((m) => (
                <option key={m.id} value={m.id}>{m.memberCode} — {language === 'mr' ? m.fullNameMr : m.fullNameEn}</option>
              ))}
            </select>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-navy-50 text-navy-800 border-b border-surface-border">
                <tr><th className="px-3 py-2">{i18n.t('app.date')}</th><th className="px-3 py-2">{i18n.t('ui.fyMonth')}</th><th className="px-3 py-2">{i18n.t('ui.type')}</th><th className="px-3 py-2">{i18n.t('ui.mode')}</th><th className="px-3 py-2 text-right">{i18n.t('app.amount')}</th><th className="px-3 py-2 text-right">{i18n.t('ui.runningBalance')}</th></tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                <tr className="bg-slate-50 font-semibold">
                  <td colSpan={5} className="px-3 py-2">{i18n.t('ui.openingSavingsBalance')}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(selectedLedgerMember.openingSavingsPaise, language)}</td>
                </tr>
                {(() => {
                  let run = selectedLedgerMember.openingSavingsPaise;
                  return selectedLedgerEntries.map((s) => {
                    run += s.entryType === 'withdrawal' ? -s.amountPaise : s.amountPaise;
                    const fm = FY_MONTHS.find((x) => x.month === s.month);
                    return (
                      <tr key={s.id}>
                        <td className="px-3 py-2">{formatDate(s.entryDate, language)}</td>
                        <td className="px-3 py-2">{s.financialYear} • {fm ? (language === 'mr' ? fm.labelMr : fm.labelEn) : s.month}</td>
                        <td className="px-3 py-2"><Badge tone={s.entryType === 'withdrawal' ? 'red' : 'blue'}>{i18n.t(`enums.${s.entryType}`, s.entryType.replace(/_/g, ' '))}</Badge></td>
                        <td className="px-3 py-2 uppercase">{s.paymentMode}</td>
                        <td className={`px-3 py-2 text-right tabular-nums font-semibold ${s.entryType === 'withdrawal' ? 'text-rose-700' : 'text-emerald-700'}`}>
                          {s.entryType === 'withdrawal' ? '-' : '+'}{formatCurrency(s.amountPaise, language)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums font-bold text-navy-900">{formatCurrency(run, language)}</td>
                      </tr>
                    );
                  });
                })()}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Record Savings Modal */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={t('finance.newSavings')}>
        <form onSubmit={handleSave} className="space-y-3" noValidate>
          <FormField label={i18n.t('ui.member')} required>
            <select className={inputCls} value={form.memberId || members[0]?.id || ''} onChange={(e) => setForm({ ...form, memberId: e.target.value })}>
              {members.map((m) => <option key={m.id} value={m.id}>{m.memberCode} — {language === 'mr' ? m.fullNameMr : m.fullNameEn}</option>)}
            </select>
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label={i18n.t('ui.financialYear')}>
              <select className={inputCls} value={form.financialYear} onChange={(e) => setForm({ ...form, financialYear: e.target.value })}>
                <option value="2026-27">2026-27</option>
                <option value="2025-26">2025-26</option>
                <option value="2027-28">2027-28</option>
              </select>
            </FormField>
            <FormField label={i18n.t('ui.fyMonth121e')}>
              <select className={inputCls} value={form.month} onChange={(e) => setForm({ ...form, month: e.target.value })}>
                {FY_MONTHS.map((m) => <option key={m.month} value={m.month}>{language === 'mr' ? m.labelMr : m.labelEn}</option>)}
              </select>
            </FormField>
            <FormField label={i18n.t('ui.entryType')}>
              <select className={inputCls} value={form.entryType} onChange={(e) => setForm({ ...form, entryType: e.target.value as SavingsEntry['entryType'] })}>
                <option value="monthly_deposit">{i18n.t('ui.monthlyDeposit')}</option>
                <option value="voluntary_deposit">{i18n.t('ui.voluntaryDeposit')}</option>
                <option value="withdrawal">{i18n.t('ui.withdrawal')}</option>
              </select>
            </FormField>
            <FormField label={i18n.t('ui.transactionDate')} required><input type="date" className={inputCls} value={form.entryDate} onChange={(e) => { const fy = fyMonthFromDate(e.target.value); setForm({ ...form, entryDate: e.target.value, ...(fy ? { month: String(fy.month), financialYear: fy.financialYear } : {}) }); }} required /></FormField>
            <FormField label={i18n.t('ui.amounteea8')} required><input type="number" step="0.01" className={inputCls} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} required /></FormField>
            <FormField label={t('finance.paymentMode')}>
              <select className={inputCls} value={form.paymentMode} onChange={(e) => setForm({ ...form, paymentMode: e.target.value as SavingsEntry['paymentMode'] })}>
                <option value="cash">{t('finance.cash')}</option>
                <option value="bank">{t('finance.bank')}</option>
                <option value="upi">{t('finance.upi')}</option>
              </select>
            </FormField>
          </div>
          <FormField label={i18n.t('ui.notes')}><input className={inputCls} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></FormField>
          <div className="flex justify-end gap-2 pt-3">
            <Button variant="outline" type="button" onClick={() => setModalOpen(false)}>{t('app.cancel')}</Button>
            <Button type="submit">{t('app.save')}</Button>
          </div>
        </form>
      </Modal>

      {/* Member Contribution History Modal */}
      <Modal open={Boolean(historyMember)} onClose={() => setHistoryMember(null)} title={historyMember ? `${historyMember.memberCode} — ${language === 'mr' ? historyMember.fullNameMr : historyMember.fullNameEn}` : ''} size="lg">
        {historyMember && (
          <div className="space-y-3 text-xs">
            <p className="text-slate-600">{i18n.t('ui.openingBalance6aee')} <strong>{formatCurrency(historyMember.openingSavingsPaise, language)}</strong> • Current Balance: <strong className="text-emerald-700">{formatCurrency(getMemberSavingsBalancePaise(historyMember, entries), language)}</strong></p>
            <div className="max-h-72 overflow-y-auto border border-surface-border rounded-lg">
              <table className="w-full text-left">
                <thead className="bg-navy-50 text-navy-800"><tr><th className="px-3 py-2">{i18n.t('app.date')}</th><th className="px-3 py-2">{i18n.t('ui.fyMonth')}</th><th className="px-3 py-2">{i18n.t('ui.type')}</th><th className="px-3 py-2 text-right">{i18n.t('app.amount')}</th><th className="px-3 py-2">{i18n.t('app.status')}</th></tr></thead>
                <tbody className="divide-y divide-surface-border">
                  {entries.filter((e) => e.memberId === historyMember.id).map((e) => (
                    <tr key={e.id}>
                      <td className="px-3 py-2">{formatDate(e.entryDate, language)}</td>
                      <td className="px-3 py-2">{e.financialYear} / M{e.month}</td>
                      <td className="px-3 py-2">{i18n.t(`enums.${e.entryType}`, e.entryType.replace(/_/g, ' '))}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(e.amountPaise, language)}</td>
                      <td className="px-3 py-2"><StatusBadge status={e.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

// ============================================================
// 2. Loan Management & Member Loan Account Chart
// ============================================================
export const LoansPage: React.FC<{ defaultTab?: string }> = ({ defaultTab = 'chart' }) => {
  const { db, currentOrg, currentMembership, session, can, makerCheckerEffective, entitlementCtx, mutateDb, notify, language, currentUser } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('loans', 'view');
  const createPerm = can('loans', 'create');
  const approvePerm = can('loans', 'approve');
  const exportToCsv: typeof rawExportToCsv = (...args) => {
    const decision = evaluateExportAccess(entitlementCtx, can('loans', 'export').allowed); if (!decision.allowed) { notify('error', decision.reason || i18n.t('ui.exportIsNotAvailable')); return; }
    rawExportToCsv(...args);
  };
  const exportToExcel: typeof rawExportToExcel = (...args) => {
    const decision = evaluateExportAccess(entitlementCtx, can('loans', 'export').allowed); if (!decision.allowed) { notify('error', decision.reason || i18n.t('ui.exportIsNotAvailable')); return; }
    rawExportToExcel(...args);
  };

  const [activeTab, setActiveTab] = useState(defaultTab);
  const [reportMode, setReportMode] = useState<'chart' | 'monthly' | 'yearly' | 'member_stmt' | 'shg_consolidated' | 'outstanding' | 'interest' | 'overdue'>('chart');
  const [shgFilter, setShgFilter] = useState('');
  const [stmtMemberId, setStmtMemberId] = useState('');
  const [loanModalOpen, setLoanModalOpen] = useState(false);
  const [repayLoan, setRepayLoan] = useState<LoanRecord | null>(null);
  const [historyLoan, setHistoryLoan] = useState<LoanRecord | null>(null);

  const [loanForm, setLoanForm] = useState({
    memberId: '',
    purpose: '',
    principal: '25000',
    rate: String(currentOrg?.defaultInterestRateAnnual || 12),
    ratePeriod: 'annual' as 'annual' | 'monthly',
    tenure: '12',
    frequency: 'monthly' as 'monthly' | 'weekly' | 'fortnightly' | 'quarterly',
    method: (currentOrg?.interestCalculationMethod || 'reducing_balance') as 'reducing_balance' | 'flat_rate',
    installmentOverride: '',
    interestStartDate: new Date().toISOString().slice(0, 10),
    gracePeriodDays: '5',
    penaltyRatePercent: '2',
  });
  const [repayForm, setRepayForm] = useState({ principal: '2500', interest: '300', penalty: '0', mode: 'upi' as 'cash' | 'bank' | 'upi' });
  const [customValues, setCustomValues] = useState<Record<string, string | number | boolean | string[]>>({});

  useEffect(() => {
    setActiveTab(defaultTab);
  }, [defaultTab]);

  // SHG filter/create dropdowns: scoped users only see own SHGs.
  const shgs = useMemo(
    () =>
      currentOrg
        ? db.shgs.filter(
            (s) =>
              s.organizationId === currentOrg.id &&
              canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: s.clusterId, shgId: s.id })
          )
        : [],
    [db.shgs, currentOrg, viewPerm.scope, currentMembership]
  );

  const members = useMemo(
    () =>
      currentOrg
        ? db.members.filter(
            (m) => m.organizationId === currentOrg.id && canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: m.clusterId, shgId: m.shgId, memberId: m.id })
          )
        : [],
    [db.members, currentOrg, viewPerm.scope, currentMembership]
  );

  const savingsEntries = useMemo(
    () =>
      currentOrg
        ? db.savingsEntries.filter(
            (s) =>
              s.organizationId === currentOrg.id &&
              canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: s.clusterId, shgId: s.shgId, memberId: s.memberId })
          )
        : [],
    [db.savingsEntries, currentOrg, viewPerm.scope, currentMembership]
  );

  const loans = useMemo(
    () =>
      currentOrg
        ? db.loans.filter(
            (l) =>
              l.organizationId === currentOrg.id &&
              canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: l.clusterId, shgId: l.shgId, memberId: l.memberId }) &&
              (!shgFilter || l.shgId === shgFilter)
          )
        : [],
    [db.loans, currentOrg, viewPerm.scope, currentMembership, shgFilter]
  );

  // Repayment history tab: same scope as the loan list.
  const repayments = useMemo(
    () =>
      currentOrg
        ? db.loanRepayments.filter(
            (r) =>
              r.organizationId === currentOrg.id &&
              canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: r.clusterId, shgId: r.shgId, memberId: r.memberId })
          )
        : [],
    [db.loanRepayments, currentOrg, viewPerm.scope, currentMembership]
  );

  if (!currentOrg || !viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;

  const computedEmiPaise = calculateLoanEmiPaise(
    toPaise(loanForm.principal),
    Number(loanForm.rate) || 0,
    Number(loanForm.tenure) || 12,
    loanForm.method,
    loanForm.ratePeriod,
    loanForm.frequency
  );
  const previewEmiPaise = loanForm.installmentOverride ? toPaise(loanForm.installmentOverride) : computedEmiPaise;
  const previewTotalInterestPaise = calculateTotalExpectedInterestPaise(
    toPaise(loanForm.principal),
    Number(loanForm.rate) || 0,
    Number(loanForm.tenure) || 12,
    loanForm.method,
    loanForm.ratePeriod
  );

  // Build Member Loan Account Chart rows (supports multiple loans per member)
  const scopedMembers = shgFilter ? members.filter((m) => m.shgId === shgFilter) : members;
  const disbursedLoans = loans.filter((l) => l.status === 'active' || l.status === 'overdue' || l.status === 'closed');
  const loanChartMembers = scopedMembers.filter((m) => disbursedLoans.some((l) => l.memberId === m.id));
  const chartRows = loanChartMembers.map((m, idx) => {
    const mLoans = disbursedLoans.filter((l) => l.memberId === m.id);
    const currentSavingPaise = getMemberSavingsBalancePaise(m, savingsEntries);
    const loanAmountPaise = mLoans.reduce((a, l) => a + l.principalPaise, 0);
    const outstandingLoanPaise = mLoans.reduce((a, l) => a + l.outstandingPrincipalPaise, 0);
    const principalPaidPaise = Math.max(0, loanAmountPaise - outstandingLoanPaise);
    const interestPayablePaise = mLoans.reduce((a, l) => a + loanInterestPayablePaise(l), 0);
    const interestPaidPaise = mLoans.reduce((a, l) => a + l.totalInterestPaidPaise, 0);
    const interestBalancePaise = Math.max(0, interestPayablePaise - interestPaidPaise);
    const loanIds = new Set(mLoans.map((l) => l.id));
    const mRepays = repayments.filter((rp) => loanIds.has(rp.loanId));
    const penaltyPaise = mRepays.reduce((a, rp) => a + (rp.penaltyPaise || 0), 0);
    const totalPaidPaise = principalPaidPaise + interestPaidPaise + penaltyPaise;
    const payMode = Array.from(new Set(mRepays.map((rp) => rp.paymentMode.toUpperCase()))).join('/') || '-';
    const latestLoan = mLoans[mLoans.length - 1];
    const rateOfInterestLabel = latestLoan ? loanRateLabel(latestLoan, false) : '-';

    return {
      srNo: idx + 1,
      member: m,
      loanCount: mLoans.length,
      loans: mLoans,
      currentSavingPaise,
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

  const totals = {
    saving: chartRows.reduce((a, r) => a + r.currentSavingPaise, 0),
    loan: chartRows.reduce((a, r) => a + r.loanAmountPaise, 0),
    principalPaid: chartRows.reduce((a, r) => a + r.principalPaidPaise, 0),
    outstanding: chartRows.reduce((a, r) => a + r.outstandingLoanPaise, 0),
    intPayable: chartRows.reduce((a, r) => a + r.interestPayablePaise, 0),
    intPaid: chartRows.reduce((a, r) => a + r.interestPaidPaise, 0),
    intBal: chartRows.reduce((a, r) => a + r.interestBalancePaise, 0),
    penalty: chartRows.reduce((a, r) => a + r.penaltyPaise, 0),
    totalPaid: chartRows.reduce((a, r) => a + r.totalPaidPaise, 0),
  };

  const todayIso = new Date().toISOString().slice(0, 10);
  const overdueLoans = loans.filter((l) => (l.status === 'overdue' || (l.status === 'active' && l.dueDate < todayIso)) && l.outstandingPrincipalPaise > 0);

  const handleDisburseApprovedLoan = (loan: LoanRecord) => {
    if (loan.transactionId || loan.status !== 'pending_approval') {
      notify('error', i18n.t('ui.loanNotPendingSanction', { number: loan.loanNumber }));
      return;
    }
    if (!Number.isFinite(loan.principalPaise) || loan.principalPaise <= 0) {
      notify('error', i18n.t('ui.loanPrincipalMustBeGreaterThanZero'));
      return;
    }
    // Maker is recorded on the approval request. Sanctioning requires a
    // checker role (loans:approve), a different person than the maker,
    // the loan inside the checker's scope, and within the role's
    // approval amount limit (e.g. Cluster Admin ₹1,00,000).
    const approvalReq = db.approvalRequests.find(
      (a) => a.entityType === 'loan' && a.entityId === loan.id && a.status === 'pending'
    );
    const sanctionPerm = can('loans', 'approve', {
      amountPaise: loan.principalPaise,
      createdByUserId: approvalReq?.requestedByUserId,
      targetClusterId: loan.clusterId,
      targetShgId: loan.shgId,
      targetMemberId: loan.memberId,
    });
    if (!sanctionPerm.allowed) {
      notify(
        'error',
        sanctionPerm.reason === 'Exceeds role approval amount limit'
          ? i18n.t('ui.sanctionBlockedLimit', { amount: formatCurrency(loan.principalPaise, language), limit: sanctionPerm.maxApprovalAmountPaise ? i18n.t('ui.ofAmount', { amount: formatCurrency(sanctionPerm.maxApprovalAmountPaise, language) }) : '' })
          : sanctionPerm.reason || i18n.t('ui.youAreNotADesignatedCheckerForThisLoan')
      );
      return;
    }
    const txId = uid('tx');
    const today = todayIso;
    const vch = `LND-${today.slice(2, 4)}${today.slice(5, 7)}-${String(db.transactions.length + 1).padStart(3, '0')}`;
    const sanctionedAt = new Date().toISOString();
    mutateDb(
      (prev) => ({
        ...prev,
        approvalRequests: prev.approvalRequests.map((a) =>
          a.entityType === 'loan' && a.entityId === loan.id && a.status === 'pending'
            ? {
                ...a,
                status: 'approved' as const,
                updatedAt: sanctionedAt,
                history: [
                  ...a.history,
                  {
                    stepOrder: a.currentStepOrder,
                    action: 'approved' as const,
                    actorUserId: currentUser?.id || 'sys',
                    actorName: currentUser?.name || 'System',
                    roleCode: session.activeRoleCode || 'checker',
                    comment: 'Sanctioned & disbursed from Loans page',
                    timestamp: sanctionedAt,
                  },
                ],
              }
            : a
        ),
        loans: prev.loans.map((l) => (l.id === loan.id ? { ...l, status: 'active', sanctionedDate: today, transactionId: txId, approvedByName: currentUser?.name } : l)),
        transactions: [
          {
            id: txId,
            organizationId: currentOrg.id,
            clusterId: loan.clusterId,
            shgId: loan.shgId,
            memberId: loan.memberId,
            voucherNumber: vch,
            transactionDate: today,
            financialYear: '2026-27',
            type: 'loan_disbursement',
            paymentMode: 'bank',
            amountPaise: loan.principalPaise,
            narration: `Loan ${loan.loanNumber} disbursed (${loan.purpose})`,
            status: 'posted',
            entries: [
              { id: uid('le'), transactionId: txId, organizationId: currentOrg.id, clusterId: loan.clusterId, shgId: loan.shgId, memberId: loan.memberId, accountHeadId: `ah_${currentOrg.id}_1004`, debitPaise: loan.principalPaise, creditPaise: 0, description: `Loan ${loan.loanNumber}`, postingDate: today },
              { id: uid('le'), transactionId: txId, organizationId: currentOrg.id, clusterId: loan.clusterId, shgId: loan.shgId, memberId: loan.memberId, accountHeadId: `ah_${currentOrg.id}_1002`, debitPaise: 0, creditPaise: loan.principalPaise, description: `Loan ${loan.loanNumber}`, postingDate: today },
            ],
            createdByUserId: approvalReq?.requestedByUserId || currentUser?.id || 'sys',
            createdByName: approvalReq?.requestedByName || currentUser?.name || 'System',
            approvedByUserId: currentUser?.id,
            approvedByName: currentUser?.name,
            createdAt: sanctionedAt,
            postedAt: sanctionedAt,
          },
          ...prev.transactions,
        ],
      }),
      { action: 'LOAN_DISBURSED', resource: 'loans', entityId: loan.id, details: `Sanctioned & disbursed loan ${loan.loanNumber} (${formatCurrency(loan.principalPaise, 'en')}); approval request closed` }
    );
    notify('success', i18n.t('ui.loanDisbursedPosted', { number: loan.loanNumber }));
  };

  const columns: ColumnDef<LoanRecord, unknown>[] = [
    { accessorKey: 'loanNumber', header: i18n.t('ui.loanNo'), cell: ({ row }) => <span className="font-mono text-xs font-semibold text-navy-800">{row.original.loanNumber}</span> },
    {
      header: i18n.t('ui.member'),
      cell: ({ row }) => {
        const m = members.find((x) => x.id === row.original.memberId);
        return (
          <div>
            <p className="font-semibold text-navy-900">{m ? (language === 'mr' ? m.fullNameMr : m.fullNameEn) : '—'}</p>
            <p className="text-[11px] text-slate-500 truncate max-w-[180px]">{row.original.purpose}</p>
          </div>
        );
      },
    },
    { header: t('finance.principal'), cell: ({ row }) => <span className="tabular-nums">{formatCurrency(row.original.principalPaise, language)}</span> },
    { header: t('finance.outstanding'), cell: ({ row }) => <span className="tabular-nums font-semibold text-navy-900">{formatCurrency(row.original.outstandingPrincipalPaise, language)}</span> },
    { header: t('finance.emi'), cell: ({ row }) => <span className="tabular-nums">{formatCurrency(row.original.emiPaise, language)}</span> },
    { header: i18n.t('ui.rateFreq'), cell: ({ row }) => `${loanRateLabel(row.original)} (${row.original.interestMethod === 'flat_rate' ? i18n.t('ui.flat') : i18n.t('ui.red')})` },
    { accessorKey: 'status', header: t('app.status'), cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    {
      header: t('app.actions'),
      cell: ({ row }) => (
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => setHistoryLoan(row.original)} title={i18n.t('ui.loanHistory')}>
            <History className="w-3.5 h-3.5" />
          </Button>
          {(row.original.status === 'active' || row.original.status === 'overdue') && createPerm.allowed && (
            <Button size="sm" variant="outline" onClick={() => { setRepayLoan(row.original); setRepayForm({ principal: String(Math.min(2500, row.original.outstandingPrincipalPaise / 100)), interest: String(Math.min(300, loanInterestDuePaise(row.original) / 100)), penalty: '0', mode: 'upi' }); }}>
              {t('finance.recordRepayment')}
            </Button>
          )}
          {row.original.status === 'pending_approval' && approvePerm.allowed && (
            <Button size="sm" variant="success" onClick={() => handleDisburseApprovedLoan(row.original)}>{i18n.t('ui.sanctionDisburse')} </Button>
          )}
        </div>
      ),
    },
  ];

  const handleCreateLoan = (e: React.FormEvent) => {
    e.preventDefault();
    const mbr = members.find((m) => m.id === (loanForm.memberId || members[0]?.id));
    if (!mbr) {
      notify('error', i18n.t('ui.selectAMemberForTheLoan'));
      return;
    }
    const shg = shgs.find((s) => s.id === mbr.shgId);
    if (!shg || shg.status !== 'active') {
      notify('error', i18n.t('ui.memberMustBelongToAnActiveShg'));
      return;
    }
    if (!loanForm.purpose.trim()) {
      notify('error', i18n.t('ui.loanPurposeIsRequired'));
      return;
    }
    const principalError = validatePositiveAmount(loanForm.principal, i18n.t('ui.labelLoanPrincipal'));
    if (principalError) {
      notify('error', principalError);
      return;
    }
    // Sane rate bands: 0-5%/month or 0-60%/year (0 = interest-free).
    const rateError =
      loanForm.ratePeriod === 'monthly'
        ? validatePercentRange(loanForm.rate, i18n.t('ui.labelMonthlyInterestRate'), 0, 5)
        : validatePercentRange(loanForm.rate, i18n.t('ui.labelAnnualInterestRate'), 0, 60);
    if (rateError) {
      notify('error', rateError);
      return;
    }
    const tenureError = validateTenureMonths(loanForm.tenure);
    if (tenureError) {
      notify('error', tenureError);
      return;
    }
    const graceDays = parseNumericInput(loanForm.gracePeriodDays);
    if (graceDays === null || !Number.isInteger(graceDays) || graceDays < 0 || graceDays > 90) {
      notify('error', i18n.t('ui.gracePeriodMustBeAWholeNumberOfDaysBetween0And90'));
      return;
    }
    const penaltyError = validatePercentRange(loanForm.penaltyRatePercent, i18n.t('ui.labelOverduePenaltyRate'), 0, 10);
    if (penaltyError) {
      notify('error', penaltyError);
      return;
    }
    if (loanForm.installmentOverride.trim()) {
      const overrideError = validatePositiveAmount(loanForm.installmentOverride, i18n.t('ui.labelInstallmentOverride'));
      if (overrideError) {
        notify('error', overrideError);
        return;
      }
    }
    if (!loanForm.interestStartDate || !fyMonthFromDate(loanForm.interestStartDate)) {
      notify('error', i18n.t('ui.enterAValidInterestStartDate'));
      return;
    }

    const principalPaise = toPaise(loanForm.principal);
    const createPermCheck = can('loans', 'create', {
      amountPaise: principalPaise,
      targetClusterId: mbr.clusterId,
      targetShgId: mbr.shgId,
      targetMemberId: mbr.id,
    });
    if (!createPermCheck.allowed) {
      notify('error', createPermCheck.reason || i18n.t('ui.yourRoleCannotCreateThisLoan'));
      return;
    }

    const id = uid('ln');
    const loanNumber = `LN-2026-${String(db.loans.length + 1).padStart(3, '0')}`;
    const today = loanForm.interestStartDate || todayIso;
    const due = new Date(new Date(today).getTime() + Number(loanForm.tenure) * 30 * 86400000).toISOString().slice(0, 10);
    // Effective maker-checker (platform + plan + org toggle), not the raw org toggle.
    const needsApproval = Boolean(makerCheckerEffective);
    // Without maker-checker the creator sanctions directly, so the role
    // approval amount limit still applies to that self-sanction.
    if (!needsApproval) {
      const selfSanction = can('loans', 'approve', {
        amountPaise: principalPaise,
        targetClusterId: mbr.clusterId,
        targetShgId: mbr.shgId,
        targetMemberId: mbr.id,
      });
      if (!selfSanction.allowed) {
        notify('error', selfSanction.reason || i18n.t('ui.loanExceedsSanctionLimit'));
        return;
      }
    }
    const txId = !needsApproval ? uid('tx') : undefined;
    // Store the rate ONCE, as an annual percent (2%/month -> 24), and mark
    // the period 'annual' so recompute paths never multiply it again.
    const effectiveAnnualRate = loanForm.ratePeriod === 'monthly' ? Number(loanForm.rate) * 12 : Number(loanForm.rate);

    const loan: LoanRecord = {
      id,
      organizationId: currentOrg.id,
      clusterId: mbr.clusterId,
      shgId: mbr.shgId,
      memberId: mbr.id,
      loanNumber,
      purpose: loanForm.purpose.trim(),
      principalPaise,
      interestRateAnnual: effectiveAnnualRate,
      interestRatePeriod: 'annual',
      interestMethod: loanForm.method,
      tenureMonths: Number(loanForm.tenure),
      repaymentFrequency: loanForm.frequency,
      emiPaise: previewEmiPaise,
      disbursementDate: today,
      interestStartDate: today,
      dueDate: due,
      gracePeriodDays: graceDays,
      penaltyRatePercent: Number(loanForm.penaltyRatePercent),
      sanctionedDate: needsApproval ? undefined : today,
      outstandingPrincipalPaise: principalPaise,
      totalInterestAccruedPaise: previewTotalInterestPaise,
      totalInterestPaidPaise: 0,
      status: needsApproval ? 'pending_approval' : 'active',
      approvedByName: needsApproval ? undefined : currentUser?.name,
      transactionId: txId,
      customValues,
    };

    mutateDb(
      (prev) => ({
        ...prev,
        loans: [loan, ...prev.loans],
        transactions:
          !needsApproval && txId
            ? [
                {
                  id: txId,
                  organizationId: currentOrg.id,
                  clusterId: mbr.clusterId,
                  shgId: mbr.shgId,
                  memberId: mbr.id,
                  voucherNumber: `LND-${today.slice(2, 4)}${today.slice(5, 7)}-${String(prev.transactions.length + 1).padStart(3, '0')}`,
                  transactionDate: today,
                  financialYear: '2026-27',
                  type: 'loan_disbursement',
                  paymentMode: 'bank',
                  amountPaise: principalPaise,
                  narration: `Loan ${loanNumber} disbursed to ${mbr.fullNameEn} (${loanForm.purpose})`,
                  status: 'posted',
                  entries: [
                    { id: uid('le'), transactionId: txId, organizationId: currentOrg.id, clusterId: mbr.clusterId, shgId: mbr.shgId, memberId: mbr.id, accountHeadId: `ah_${currentOrg.id}_1004`, debitPaise: principalPaise, creditPaise: 0, description: `Loan ${loanNumber}`, postingDate: today },
                    { id: uid('le'), transactionId: txId, organizationId: currentOrg.id, clusterId: mbr.clusterId, shgId: mbr.shgId, memberId: mbr.id, accountHeadId: `ah_${currentOrg.id}_1002`, debitPaise: 0, creditPaise: principalPaise, description: `Loan ${loanNumber}`, postingDate: today },
                  ],
                  createdByUserId: currentUser?.id || 'sys',
                  createdByName: currentUser?.name || 'System',
                  approvedByUserId: currentUser?.id,
                  approvedByName: currentUser?.name,
                  createdAt: new Date().toISOString(),
                  postedAt: new Date().toISOString(),
                },
                ...prev.transactions,
              ]
            : prev.transactions,
        approvalRequests: needsApproval
          ? [
              {
                id: uid('apr'),
                organizationId: currentOrg.id,
                clusterId: mbr.clusterId,
                shgId: mbr.shgId,
                entityType: 'loan',
                entityId: id,
                title: `Loan Application: ${mbr.fullNameEn} (${loanNumber})`,
                summary: `${loanForm.purpose} — ${formatCurrency(principalPaise, 'en')} for ${loanForm.tenure} months`,
                amountPaise: principalPaise,
                requestedByUserId: currentUser?.id || 'sys',
                requestedByName: currentUser?.name || 'System',
                currentStepOrder: 1,
                totalSteps: 1,
                requiredRoleCode: 'treasurer',
                status: 'pending',
                history: [{ stepOrder: 0, action: 'submitted', actorUserId: currentUser?.id || 'sys', actorName: currentUser?.name || 'System', roleCode: 'maker', timestamp: new Date().toISOString() }],
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
              ...prev.approvalRequests,
            ]
          : prev.approvalRequests,
      }),
      { action: 'LOAN_SUBMITTED', resource: 'loans', entityId: id, details: `Created loan ${loanNumber} (${formatCurrency(principalPaise, 'en')}) for ${mbr.fullNameEn}` }
    );
    notify('success', needsApproval ? i18n.t('ui.loanSentToApprovalWorkflowsMakerChecker') : i18n.t('ui.loanSanctionedDisbursedToLedger'));
    setLoanModalOpen(false);
    setCustomValues({});
  };

  const handleRepayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!repayLoan) return;
    if (repayLoan.status !== 'active' && repayLoan.status !== 'overdue') {
      notify('error', i18n.t('ui.repaymentBlockedStatus', { number: repayLoan.loanNumber, status: i18n.t(`status.${repayLoan.status}`, repayLoan.status.replace(/_/g, ' ')) }));
      return;
    }
    // Every component must be a valid, non-negative amount. (Previously a
    // negative principal with a larger interest passed the total>0 check
    // and posted an unbalanced journal.)
    for (const [raw, label] of [
      [repayForm.principal, 'Principal repayment'],
      [repayForm.interest, 'Interest repayment'],
      [repayForm.penalty, i18n.t('finance.penalty')],
    ] as const) {
      const componentError = validateNonNegativeAmount(raw, label);
      if (componentError) {
        notify('error', componentError);
        return;
      }
    }
    const principalPaise = toPaise(repayForm.principal);
    const interestPaise = toPaise(repayForm.interest);
    const penaltyPaise = toPaise(repayForm.penalty);
    if (principalPaise > repayLoan.outstandingPrincipalPaise) {
      notify('error', i18n.t('ui.principalRepayExceeds', { amount: formatCurrency(repayLoan.outstandingPrincipalPaise, language) }));
      return;
    }
    const interestDuePaise = loanInterestDuePaise(repayLoan);
    if (interestPaise > interestDuePaise) {
      notify('error', i18n.t('ui.interestRepayExceeds', { amount: formatCurrency(interestDuePaise, language) }));
      return;
    }
    const totalPaise = principalPaise + interestPaise + penaltyPaise;
    if (totalPaise <= 0) {
      notify('error', i18n.t('ui.repaymentTotalMustBeGreaterThanZero'));
      return;
    }

    const today = todayIso;
    const closedPeriod = isDateInClosedPeriod(today, db.financialPeriods || []);
    if (closedPeriod) {
      notify('error', i18n.t('ui.postingBlockedClosedPeriod', { date: today, code: closedPeriod.code }));
      return;
    }

    const txId = uid('tx');
    const cashBankHead = repayForm.mode === 'cash' ? `ah_${currentOrg.id}_1001` : `ah_${currentOrg.id}_1002`;
    const entries = [
      { id: uid('le'), transactionId: txId, organizationId: currentOrg.id, clusterId: repayLoan.clusterId, shgId: repayLoan.shgId, memberId: repayLoan.memberId, accountHeadId: cashBankHead, debitPaise: totalPaise, creditPaise: 0, description: `Repayment ${repayLoan.loanNumber}`, postingDate: today },
      ...(principalPaise > 0 ? [{ id: uid('le'), transactionId: txId, organizationId: currentOrg.id, clusterId: repayLoan.clusterId, shgId: repayLoan.shgId, memberId: repayLoan.memberId, accountHeadId: `ah_${currentOrg.id}_1004`, debitPaise: 0, creditPaise: principalPaise, description: `Principal ${repayLoan.loanNumber}`, postingDate: today }] : []),
      ...(interestPaise > 0 ? [{ id: uid('le'), transactionId: txId, organizationId: currentOrg.id, clusterId: repayLoan.clusterId, shgId: repayLoan.shgId, memberId: repayLoan.memberId, accountHeadId: `ah_${currentOrg.id}_4001`, debitPaise: 0, creditPaise: interestPaise, description: `Interest ${repayLoan.loanNumber}`, postingDate: today }] : []),
      ...(penaltyPaise > 0 ? [{ id: uid('le'), transactionId: txId, organizationId: currentOrg.id, clusterId: repayLoan.clusterId, shgId: repayLoan.shgId, memberId: repayLoan.memberId, accountHeadId: `ah_${currentOrg.id}_4002`, debitPaise: 0, creditPaise: penaltyPaise, description: `Penalty ${repayLoan.loanNumber}`, postingDate: today }] : []),
    ];

    const journalCheck = validateDoubleEntry(entries);
    if (!journalCheck.valid) {
      notify('error', i18n.t('ui.repaymentJournalUnbalanced', { error: journalCheck.error || i18n.t('ui.debitMustEqualCredit') }));
      return;
    }

    const nextOutstanding = Math.max(0, repayLoan.outstandingPrincipalPaise - principalPaise);

    mutateDb(
      (prev) => ({
        ...prev,
        loans: prev.loans.map((l) =>
          l.id === repayLoan.id
            ? {
                ...l,
                outstandingPrincipalPaise: nextOutstanding,
                totalInterestPaidPaise: l.totalInterestPaidPaise + interestPaise,
                status: nextOutstanding <= 0 ? 'closed' : l.status,
                closedDate: nextOutstanding <= 0 ? today : l.closedDate,
              }
            : l
        ),
        loanRepayments: [
          {
            id: uid('lr'),
            organizationId: currentOrg.id,
            loanId: repayLoan.id,
            memberId: repayLoan.memberId,
            shgId: repayLoan.shgId,
            clusterId: repayLoan.clusterId,
            repaymentDate: today,
            principalPaise,
            interestPaise,
            penaltyPaise,
            totalPaise,
            paymentMode: repayForm.mode,
            transactionId: txId,
          },
          ...prev.loanRepayments,
        ],
        transactions: [
          {
            id: txId,
            organizationId: currentOrg.id,
            clusterId: repayLoan.clusterId,
            shgId: repayLoan.shgId,
            memberId: repayLoan.memberId,
            voucherNumber: `REP-${today.slice(2, 4)}${today.slice(5, 7)}-${String(prev.transactions.length + 1).padStart(3, '0')}`,
            transactionDate: today,
            financialYear: '2026-27',
            type: 'loan_repayment',
            paymentMode: repayForm.mode,
            amountPaise: totalPaise,
            narration: `Loan repayment ${repayLoan.loanNumber} (P: ₹${principalPaise / 100}, I: ₹${interestPaise / 100}${penaltyPaise ? `, Pen: ₹${penaltyPaise / 100}` : ''})`,
            status: 'posted',
            entries,
            createdByUserId: currentUser?.id || 'sys',
            createdByName: currentUser?.name || 'System',
            approvedByUserId: currentUser?.id || 'sys',
            approvedByName: currentUser?.name || 'Auto-posted',
            createdAt: new Date().toISOString(),
            postedAt: new Date().toISOString(),
          },
          ...prev.transactions,
        ],
      }),
      { action: 'LOAN_REPAYMENT', resource: 'loans', entityId: repayLoan.id, details: `Repayment of ${formatCurrency(totalPaise, 'en')} on ${repayLoan.loanNumber}` }
    );
    notify('success', nextOutstanding <= 0 ? i18n.t('ui.loanFullyRepaidClosed') : i18n.t('ui.repaymentRecordedAndDoubleEntrySplitPostedToLedger'));
    setRepayLoan(null);
  };

  const chartHeaders = [
    i18n.t('ui.srNo'),
    i18n.t('ui.memberName9349'),
    i18n.t('ui.memberId'),
    'Current Saving Amount',
    i18n.t('ui.loanAmount'),
    'Principal Paid Amount',
    'Outstanding Loan Amount',
    'Interest Payable Amount',
    'Interest Paid Amount',
    'Interest Balance Amount',
    i18n.t('ui.penaltyAmt'),
    'Total Paid Amount',
    i18n.t('ui.payModeCashUpi11ce'),
    i18n.t('ui.rateOfInt'),
  ];
  const chartExportRows = chartRows.map((r) => [
    r.srNo,
    language === 'mr' ? r.member.fullNameMr : r.member.fullNameEn,
    r.member.memberCode,
    r.currentSavingPaise / 100,
    r.loanAmountPaise / 100,
    r.principalPaidPaise / 100,
    r.outstandingLoanPaise / 100,
    r.interestPayablePaise / 100,
    r.interestPaidPaise / 100,
    r.interestBalancePaise / 100,
    r.penaltyPaise / 100,
    r.totalPaidPaise / 100,
    r.payMode,
    r.rateOfInterestLabel,
  ]);
  const chartFooter = [
    '',
    i18n.t('ui.total3af2'),
    '',
    totals.saving / 100,
    totals.loan / 100,
    totals.principalPaid / 100,
    totals.outstanding / 100,
    totals.intPayable / 100,
    totals.intPaid / 100,
    totals.intBal / 100,
    totals.penalty / 100,
    totals.totalPaid / 100,
    '',
    '',
  ];

  const stmtMember = members.find((m) => m.id === (stmtMemberId || loanChartMembers[0]?.id || members[0]?.id));

  return (
    <div className="space-y-4">
      <PageHeader
        title={language === 'mr' ? 'कर्ज व्यवस्थापन व सदस्य कर्ज खाते तक्ता' : t('nav.loans')}
        subtitle={i18n.t('ui.memberLoanAccountChartConfigurableFlatReduci7cd224')} actions={
          <>
            <Button variant="outline" size="sm" onClick={() => exportToCsv('member_loan_chart.csv', chartHeaders, [...chartExportRows, chartFooter])}>
              <Download className="w-3.5 h-3.5" /> CSV
            </Button>
            <Button variant="outline" size="sm" onClick={() => exportToExcel('member_loan_chart.xls', `${currentOrg.nameEn} - Member Loan Account Chart`, chartHeaders, chartExportRows, chartFooter)}>
              <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
            </Button>
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="w-3.5 h-3.5" /> {t('app.printPdf')}
            </Button>
            {createPerm.allowed && (
              <Button size="sm" onClick={() => setLoanModalOpen(true)}>
                <Plus className="w-3.5 h-3.5" /> {t('finance.newLoan')}
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label={i18n.t('ui.totalSanctionedLoans')} value={formatCurrency(totals.loan, language)} />
        <StatCard label={i18n.t('ui.outstandingPrincipal23e2')} value={formatCurrency(totals.outstanding, language)} tone="amber" />
        <StatCard label={i18n.t('ui.interestCollected')} value={formatCurrency(totals.intPaid, language)} tone="emerald" />
        <StatCard label={i18n.t('ui.overdueAccounts')} value={overdueLoans.length} tone={overdueLoans.length > 0 ? 'rose' : 'emerald'} icon={<AlertTriangle className="w-4 h-4" />} />
      </div>

      <Tabs
        activeId={activeTab}
        onChange={setActiveTab}
        tabs={[
          { id: 'chart', label: language === 'mr' ? 'सदस्य कर्ज खाते तक्ता (१० रकाने)' : 'Member Loan Account Chart' },
          { id: 'loans', label: language === 'mr' ? 'कर्ज नोंदी व परतफेड' : 'All Loans & Lifecycle', count: loans.length },
          { id: 'repayments', label: language === 'mr' ? 'परतफेड इतिहास' : 'Repayment History', count: repayments.length },
        ]}
      />

      {activeTab === 'chart' && (
        <Card
          title={language === 'mr' ? 'सदस्य कर्ज खाते तक्ता (Member Loan Account Chart)' : 'SHG Member Loan Account Chart'}
          subtitle={i18n.t('ui.currentSavingDerivedLiveFromSavingsLedgerOut3c414a')} action={
            <div className="flex flex-wrap gap-2">
              <select className="text-xs rounded-lg border border-surface-border px-2.5 py-1.5 bg-white" value={reportMode} onChange={(e) => setReportMode(e.target.value as typeof reportMode)}>
                <option value="chart">{i18n.t('nav.loans')}</option>
                <option value="monthly">{i18n.t('ui.monthlyLoanReport')}</option>
                <option value="yearly">{i18n.t('ui.yearlyLoanReport')}</option>
                <option value="member_stmt">{i18n.t('ui.memberWiseLoanStatement')}</option>
                <option value="shg_consolidated">{i18n.t('ui.shgConsolidatedLoanReport')}</option>
                <option value="outstanding">{i18n.t('ui.outstandingLoanReport')}</option>
                <option value="interest">{i18n.t('ui.interestCollectionReport')}</option>
                <option value="overdue">{i18n.t('ui.overdueLoanReport')}</option>
              </select>
              <select className="text-xs rounded-lg border border-surface-border px-2.5 py-1.5 bg-white" value={shgFilter} onChange={(e) => setShgFilter(e.target.value)}>
                <option value="">{i18n.t('ui.allShgs')}</option>
                {shgs.map((s) => <option key={s.id} value={s.id}>{s.code} — {language === 'mr' ? s.nameMr : s.nameEn}</option>)}
              </select>
            </div>
          }
        >
          {(reportMode === 'chart' || reportMode === 'outstanding' || reportMode === 'yearly' || reportMode === 'monthly') && (
            <div className="overflow-x-auto border border-surface-border rounded-lg">
              <table className="w-full text-[11px] text-left border-collapse">
                <thead className="bg-navy-900 text-white">
                  <tr>
                    <th className="px-2 py-2.5 border-r border-navy-700 text-center">{i18n.t('ui.sr')}</th>
                    <th className="px-2.5 py-2.5 border-r border-navy-700">{language === 'mr' ? 'सदस्याचे नाव' : 'Member Name'}</th>
                    <th className="px-2.5 py-2.5 border-r border-navy-700 text-right">{i18n.t('ui.currentSaving')}</th>
                    <th className="px-2.5 py-2.5 border-r border-navy-700 text-right">{i18n.t('ui.loanAmount')}</th>
                    <th className="px-2.5 py-2.5 border-r border-navy-700 text-right">{i18n.t('ui.principalPaid')}</th>
                    <th className="px-2.5 py-2.5 border-r border-navy-700 text-right">{i18n.t('ui.outstandingLoane9ca')}</th>
                    <th className="px-2.5 py-2.5 border-r border-navy-700 text-right">{i18n.t('ui.interestPayable')}</th>
                    <th className="px-2.5 py-2.5 border-r border-navy-700 text-right">{i18n.t('member.interestPaid')}</th>
                    <th className="px-2.5 py-2.5 border-r border-navy-700 text-right">{i18n.t('ui.interestBalance')}</th>
                    <th className="px-2.5 py-2.5 border-r border-navy-700 text-right">{i18n.t('ui.penaltyAmt')}</th>
                    <th className="px-2.5 py-2.5 border-r border-navy-700 text-right">{i18n.t('ui.totalPaid')}</th>
                    <th className="px-2.5 py-2.5 border-r border-navy-700 text-center">{i18n.t('ui.payModebeec')}</th>
                    <th className="px-2.5 py-2.5 text-center">{i18n.t('ui.rateOfInt')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {chartRows
                    .filter((r) => (reportMode === 'outstanding' ? r.outstandingLoanPaise > 0 : true))
                    .map((r) => (
                      <tr key={r.member.id} className="hover:bg-navy-50/40">
                        <td className="px-2 py-2 border-r border-surface-border text-center text-slate-500 tabular-nums">{r.srNo}</td>
                        <td className="px-2.5 py-2 border-r border-surface-border">
                          <div className="font-semibold text-navy-900">
                            {language === 'mr' ? r.member.fullNameMr : r.member.fullNameEn}
                            {r.loanCount > 1 && <Badge tone="blue" >{r.loanCount} loans</Badge>}
                          </div>
                          <span className="text-[10px] font-mono text-slate-400">{r.member.memberCode}</span>
                        </td>
                        <td className="px-2.5 py-2 border-r border-surface-border text-right tabular-nums text-emerald-700 font-medium">{formatCurrency(r.currentSavingPaise, language)}</td>
                        <td className="px-2.5 py-2 border-r border-surface-border text-right tabular-nums">{formatCurrency(r.loanAmountPaise, language)}</td>
                        <td className="px-2.5 py-2 border-r border-surface-border text-right tabular-nums text-emerald-700">{formatCurrency(r.principalPaidPaise, language)}</td>
                        <td className="px-2.5 py-2 border-r border-surface-border text-right tabular-nums font-bold text-amber-800">{formatCurrency(r.outstandingLoanPaise, language)}</td>
                        <td className="px-2.5 py-2 border-r border-surface-border text-right tabular-nums">{formatCurrency(r.interestPayablePaise, language)}</td>
                        <td className="px-2.5 py-2 border-r border-surface-border text-right tabular-nums text-emerald-700">{formatCurrency(r.interestPaidPaise, language)}</td>
                        <td className="px-2.5 py-2 border-r border-surface-border text-right tabular-nums text-rose-700">{formatCurrency(r.interestBalancePaise, language)}</td>
                        <td className="px-2.5 py-2 border-r border-surface-border text-right tabular-nums">{formatCurrency(r.penaltyPaise, language)}</td>
                        <td className="px-2.5 py-2 border-r border-surface-border text-right tabular-nums font-bold text-navy-900">{formatCurrency(r.totalPaidPaise, language)}</td>
                        <td className="px-2.5 py-2 border-r border-surface-border text-center">{r.payMode}</td>
                        <td className="px-2.5 py-2 text-center whitespace-nowrap">{r.rateOfInterestLabel}</td>
                      </tr>
                    ))}
                  <tr className="bg-navy-100 font-bold text-navy-950 border-t-2 border-navy-800">
                    <td colSpan={2} className="px-2.5 py-2.5 border-r border-navy-200">{i18n.t('ui.total3af2')}</td>
                    <td className="px-2.5 py-2.5 border-r border-navy-200 text-right tabular-nums">{formatCurrency(totals.saving, language)}</td>
                    <td className="px-2.5 py-2.5 border-r border-navy-200 text-right tabular-nums">{formatCurrency(totals.loan, language)}</td>
                    <td className="px-2.5 py-2.5 border-r border-navy-200 text-right tabular-nums">{formatCurrency(totals.principalPaid, language)}</td>
                    <td className="px-2.5 py-2.5 border-r border-navy-200 text-right tabular-nums">{formatCurrency(totals.outstanding, language)}</td>
                    <td className="px-2.5 py-2.5 border-r border-navy-200 text-right tabular-nums">{formatCurrency(totals.intPayable, language)}</td>
                    <td className="px-2.5 py-2.5 border-r border-navy-200 text-right tabular-nums">{formatCurrency(totals.intPaid, language)}</td>
                    <td className="px-2.5 py-2.5 border-r border-navy-200 text-right tabular-nums">{formatCurrency(totals.intBal, language)}</td>
                    <td className="px-2.5 py-2.5 border-r border-navy-200 text-right tabular-nums">{formatCurrency(totals.penalty, language)}</td>
                    <td className="px-2.5 py-2.5 border-r border-navy-200 text-right tabular-nums">{formatCurrency(totals.totalPaid, language)}</td>
                    <td colSpan={2} className="px-2.5 py-2.5" />
                  </tr>
                </tbody>
              </table>
            </div>
          )}

          {reportMode === 'member_stmt' && stmtMember && (
            <div className="space-y-3">
              <select className="text-xs rounded-lg border border-surface-border px-2.5 py-1.5 bg-white" value={stmtMember.id} onChange={(e) => setStmtMemberId(e.target.value)}>
                {members.map((m) => <option key={m.id} value={m.id}>{m.memberCode} — {language === 'mr' ? m.fullNameMr : m.fullNameEn}</option>)}
              </select>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-navy-50 text-navy-800 border-b border-surface-border"><tr><th className="px-3 py-2">{i18n.t('ui.loanNo')}</th><th className="px-3 py-2">{i18n.t('ui.purpose')}</th><th className="px-3 py-2 text-right">{i18n.t('ui.sanctioned')}</th><th className="px-3 py-2 text-right">{i18n.t('ui.outstanding')}</th><th className="px-3 py-2 text-right">{i18n.t('member.interestPaid')}</th><th className="px-3 py-2">{i18n.t('app.status')}</th></tr></thead>
                  <tbody className="divide-y divide-surface-border">
                    {loans.filter((l) => l.memberId === stmtMember.id).map((l) => (
                      <tr key={l.id}><td className="px-3 py-2 font-mono">{l.loanNumber}</td><td className="px-3 py-2">{l.purpose}</td><td className="px-3 py-2 text-right tabular-nums">{formatCurrency(l.principalPaise, language)}</td><td className="px-3 py-2 text-right tabular-nums font-semibold">{formatCurrency(l.outstandingPrincipalPaise, language)}</td><td className="px-3 py-2 text-right tabular-nums">{formatCurrency(l.totalInterestPaidPaise, language)}</td><td className="px-3 py-2"><StatusBadge status={l.status} /></td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {reportMode === 'shg_consolidated' && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-navy-50 text-navy-800 border-b border-surface-border"><tr><th className="px-3 py-2">{i18n.t('ui.shg')}</th><th className="px-3 py-2">{i18n.t('ui.loans')}</th><th className="px-3 py-2 text-right">{i18n.t('ui.disbursed')}</th><th className="px-3 py-2 text-right">{i18n.t('ui.outstanding')}</th><th className="px-3 py-2 text-right">{i18n.t('ui.interestCollected')}</th></tr></thead>
                <tbody className="divide-y divide-surface-border">
                  {shgs.map((s) => {
                    const sLoans = disbursedLoans.filter((l) => l.shgId === s.id);
                    return (
                      <tr key={s.id}>
                        <td className="px-3 py-2 font-semibold">{s.code} — {language === 'mr' ? s.nameMr : s.nameEn}</td>
                        <td className="px-3 py-2">{sLoans.length}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(sLoans.reduce((a, b) => a + b.principalPaise, 0), language)}</td>
                        <td className="px-3 py-2 text-right tabular-nums font-semibold text-amber-700">{formatCurrency(sLoans.reduce((a, b) => a + b.outstandingPrincipalPaise, 0), language)}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-emerald-700">{formatCurrency(sLoans.reduce((a, b) => a + b.totalInterestPaidPaise, 0), language)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {reportMode === 'interest' && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-navy-50 text-navy-800 border-b border-surface-border"><tr><th className="px-3 py-2">{i18n.t('app.date')}</th><th className="px-3 py-2">{i18n.t('ui.member')}</th><th className="px-3 py-2 text-right">{i18n.t('finance.principal')}</th><th className="px-3 py-2 text-right">{i18n.t('ui.interestCollected')}</th><th className="px-3 py-2 text-right">{i18n.t('finance.penalty')}</th><th className="px-3 py-2 text-right">{i18n.t('app.total')}</th></tr></thead>
                <tbody className="divide-y divide-surface-border">
                  {repayments.map((r) => {
                    const m = members.find((x) => x.id === r.memberId);
                    return (
                      <tr key={r.id}><td className="px-3 py-2">{formatDate(r.repaymentDate, language)}</td><td className="px-3 py-2">{m ? (language === 'mr' ? m.fullNameMr : m.fullNameEn) : r.memberId}</td><td className="px-3 py-2 text-right tabular-nums">{formatCurrency(r.principalPaise, language)}</td><td className="px-3 py-2 text-right tabular-nums font-semibold text-emerald-700">{formatCurrency(r.interestPaise, language)}</td><td className="px-3 py-2 text-right tabular-nums">{formatCurrency(r.penaltyPaise, language)}</td><td className="px-3 py-2 text-right tabular-nums font-bold">{formatCurrency(r.totalPaise, language)}</td></tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {reportMode === 'overdue' && (
            <div className="overflow-x-auto">
              {overdueLoans.length === 0 ? (
                <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg p-4 text-center">{i18n.t('ui.noOverdueLoansAsOf', { date: todayIso })}</p>
              ) : (
                <table className="w-full text-xs text-left">
                  <thead className="bg-rose-50 text-rose-900 border-b border-rose-200"><tr><th className="px-3 py-2">{i18n.t('ui.loanNo')}</th><th className="px-3 py-2">{i18n.t('ui.member')}</th><th className="px-3 py-2">{i18n.t('ui.dueDate')}</th><th className="px-3 py-2 text-right">{i18n.t('ui.outstanding')}</th><th className="px-3 py-2">{i18n.t('app.status')}</th></tr></thead>
                  <tbody className="divide-y divide-surface-border">
                    {overdueLoans.map((l) => {
                      const m = members.find((x) => x.id === l.memberId);
                      return (
                        <tr key={l.id}><td className="px-3 py-2 font-mono">{l.loanNumber}</td><td className="px-3 py-2">{m ? m.fullNameEn : l.memberId}</td><td className="px-3 py-2">{formatDate(l.dueDate, language)}</td><td className="px-3 py-2 text-right font-semibold text-rose-700">{formatCurrency(l.outstandingPrincipalPaise, language)}</td><td className="px-3 py-2"><StatusBadge status={l.status} /></td></tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </Card>
      )}

      {activeTab === 'loans' && (
        <Card><DataTable data={loans} columns={columns} /></Card>
      )}

      {activeTab === 'repayments' && (
        <Card title={i18n.t('ui.loanRepaymentsPrincipalInterestSplit')}>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-navy-50 text-navy-800 border-b border-surface-border">
                <tr><th className="px-3 py-2">{i18n.t('app.date')}</th><th className="px-3 py-2">{i18n.t('ui.member')}</th><th className="px-3 py-2">{i18n.t('ui.mode')}</th><th className="px-3 py-2 text-right">{i18n.t('finance.principal')}</th><th className="px-3 py-2 text-right">{i18n.t('finance.interest')}</th><th className="px-3 py-2 text-right">{i18n.t('finance.penalty')}</th><th className="px-3 py-2 text-right">{i18n.t('ui.totalPaid')}</th></tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {repayments.map((r) => {
                  const m = members.find((x) => x.id === r.memberId);
                  return (
                    <tr key={r.id}>
                      <td className="px-3 py-2">{formatDate(r.repaymentDate, language)}</td>
                      <td className="px-3 py-2 font-medium">{m ? (language === 'mr' ? m.fullNameMr : m.fullNameEn) : r.memberId}</td>
                      <td className="px-3 py-2 uppercase">{r.paymentMode}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(r.principalPaise, language)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-emerald-700">{formatCurrency(r.interestPaise, language)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(r.penaltyPaise, language)}</td>
                      <td className="px-3 py-2 text-right tabular-nums font-bold">{formatCurrency(r.totalPaise, language)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Loan Application / Sanction Modal */}
      <Modal open={loanModalOpen} onClose={() => setLoanModalOpen(false)} title={t('finance.newLoan')} size="lg">
        <form onSubmit={handleCreateLoan} className="space-y-3" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label={i18n.t('ui.member')} required>
              <select className={inputCls} value={loanForm.memberId || members[0]?.id || ''} onChange={(e) => setLoanForm({ ...loanForm, memberId: e.target.value })}>
                {members.map((m) => <option key={m.id} value={m.id}>{m.memberCode} — {language === 'mr' ? m.fullNameMr : m.fullNameEn}</option>)}
              </select>
            </FormField>
            <FormField label={i18n.t('ui.purpose')} required><input className={inputCls} value={loanForm.purpose} onChange={(e) => setLoanForm({ ...loanForm, purpose: e.target.value })} required /></FormField>
            <FormField label={i18n.t('ui.principal')} required><input type="number" step="0.01" className={inputCls} value={loanForm.principal} onChange={(e) => setLoanForm({ ...loanForm, principal: e.target.value })} required /></FormField>
            <FormField label={i18n.t('ui.interestMethod')}>
              <select className={inputCls} value={loanForm.method} onChange={(e) => setLoanForm({ ...loanForm, method: e.target.value as 'reducing_balance' | 'flat_rate' })}>
                <option value="reducing_balance">{t('finance.reducingBalance')}</option>
                <option value="flat_rate">{t('finance.flatRate')}</option>
              </select>
            </FormField>
            <FormField label={i18n.t('ui.interestRate')}>
              <div className="flex gap-2">
                <input type="number" step="0.1" className={inputCls} value={loanForm.rate} onChange={(e) => setLoanForm({ ...loanForm, rate: e.target.value })} />
                <select className="rounded-lg border border-surface-border px-2 text-xs bg-white" value={loanForm.ratePeriod} onChange={(e) => setLoanForm({ ...loanForm, ratePeriod: e.target.value as 'annual' | 'monthly' })}>
                  <option value="annual">% p.a.</option>
                  <option value="monthly">% p.m.</option>
                </select>
              </div>
            </FormField>
            <FormField label={t('finance.tenure')}>
              <input type="number" step="1" className={inputCls} value={loanForm.tenure} onChange={(e) => setLoanForm({ ...loanForm, tenure: e.target.value })} />
            </FormField>
            <FormField label={i18n.t('ui.repaymentFrequency')}>
              <select className={inputCls} value={loanForm.frequency} onChange={(e) => setLoanForm({ ...loanForm, frequency: e.target.value as typeof loanForm.frequency })}>
                <option value="monthly">{i18n.t('ui.monthly')}</option>
                <option value="fortnightly">{i18n.t('ui.fortnightly')}</option>
                <option value="weekly">{i18n.t('ui.weekly')}</option>
                <option value="quarterly">{i18n.t('ui.quarterly')}</option>
              </select>
            </FormField>
            <FormField label={i18n.t('ui.interestStartDate')}>
              <input type="date" className={inputCls} value={loanForm.interestStartDate} onChange={(e) => setLoanForm({ ...loanForm, interestStartDate: e.target.value })} />
            </FormField>
            <FormField label={i18n.t('ui.gracePeriodDays')}>
              <input type="number" step="1" className={inputCls} value={loanForm.gracePeriodDays} onChange={(e) => setLoanForm({ ...loanForm, gracePeriodDays: e.target.value })} />
            </FormField>
            <FormField label={i18n.t('ui.overduePenaltyPM')}>
              <input type="number" step="0.5" className={inputCls} value={loanForm.penaltyRatePercent} onChange={(e) => setLoanForm({ ...loanForm, penaltyRatePercent: e.target.value })} />
            </FormField>
            <FormField label={i18n.t('ui.installmentOverrideOptional')}>
              <input type="number" className={inputCls} value={loanForm.installmentOverride} onChange={(e) => setLoanForm({ ...loanForm, installmentOverride: e.target.value })} placeholder={`Auto: ₹${computedEmiPaise / 100}`} />
            </FormField>
          </div>
          <div className="p-3 rounded-lg bg-navy-50 border border-navy-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>Calculated Installment ({loanForm.frequency}): <strong className="text-base text-navy-900 tabular-nums">{formatCurrency(previewEmiPaise, language)}</strong></span>
            <span>{i18n.t('ui.projectedTotalInterest')} <strong className="text-navy-900 tabular-nums">{formatCurrency(previewTotalInterestPaise, language)}</strong></span>
          </div>
          <CustomFieldsSection entityType="loan" values={customValues} onChange={(k, v) => setCustomValues((p) => ({ ...p, [k]: v }))} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" type="button" onClick={() => setLoanModalOpen(false)}>{t('app.cancel')}</Button>
            <Button type="submit">{t('app.submit')}</Button>
          </div>
        </form>
      </Modal>

      {/* Loan Repayment Modal */}
      <Modal open={Boolean(repayLoan)} onClose={() => setRepayLoan(null)} title={`${t('finance.recordRepayment')} — ${repayLoan?.loanNumber || ''}`}>
        {repayLoan && (
          <form onSubmit={handleRepayment} className="space-y-3" noValidate>
            <p className="text-xs text-slate-500">{i18n.t('ui.outstandingPrincipal')} <strong className="text-navy-900">{formatCurrency(repayLoan.outstandingPrincipalPaise, language)}</strong> • Interest Due: <strong className="text-navy-900">{formatCurrency(loanInterestDuePaise(repayLoan), language)}</strong></p>
            <div className="grid grid-cols-2 gap-3">
              <FormField label={t('finance.principal') + ' (₹)'}><input type="number" step="0.01" className={inputCls} value={repayForm.principal} onChange={(e) => setRepayForm({ ...repayForm, principal: e.target.value })} /></FormField>
              <FormField label={t('finance.interest') + ' (₹)'}><input type="number" step="0.01" className={inputCls} value={repayForm.interest} onChange={(e) => setRepayForm({ ...repayForm, interest: e.target.value })} /></FormField>
              <FormField label={t('finance.penalty') + ' (₹)'}><input type="number" step="0.01" className={inputCls} value={repayForm.penalty} onChange={(e) => setRepayForm({ ...repayForm, penalty: e.target.value })} /></FormField>
              <FormField label={t('finance.paymentMode')}>
                <select className={inputCls} value={repayForm.mode} onChange={(e) => setRepayForm({ ...repayForm, mode: e.target.value as 'cash' | 'bank' | 'upi' })}>
                  <option value="upi">UPI</option>
                  <option value="bank">{i18n.t('finance.bank')}</option>
                  <option value="cash">{i18n.t('finance.cash')}</option>
                </select>
              </FormField>
            </div>
            <div className="flex justify-end gap-2 pt-3">
              <Button variant="outline" type="button" onClick={() => setRepayLoan(null)}>{t('app.cancel')}</Button>
              <Button type="submit">{t('app.save')}</Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Loan History Modal */}
      <Modal open={Boolean(historyLoan)} onClose={() => setHistoryLoan(null)} title={historyLoan ? i18n.t('ui.loanHistoryTitle', { number: historyLoan.loanNumber }) : ''} size="lg">
        {historyLoan && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 rounded-lg bg-surface-muted border border-surface-border">
              <div><span className="text-slate-500 block">{i18n.t('finance.principal')}</span><strong>{formatCurrency(historyLoan.principalPaise, language)}</strong></div>
              <div><span className="text-slate-500 block">{i18n.t('ui.outstanding')}</span><strong>{formatCurrency(historyLoan.outstandingPrincipalPaise, language)}</strong></div>
              <div><span className="text-slate-500 block">{i18n.t('ui.disbursed')}</span><strong>{formatDate(historyLoan.disbursementDate, language)}</strong></div>
              <div><span className="text-slate-500 block">{i18n.t('ui.dueDate')}</span><strong>{formatDate(historyLoan.dueDate, language)}</strong></div>
            </div>
            <table className="w-full text-left border border-surface-border rounded-lg overflow-hidden">
              <thead className="bg-navy-50 text-navy-800"><tr><th className="px-3 py-2">{i18n.t('app.date')}</th><th className="px-3 py-2 text-right">{i18n.t('finance.principal')}</th><th className="px-3 py-2 text-right">{i18n.t('finance.interest')}</th><th className="px-3 py-2 text-right">{i18n.t('finance.penalty')}</th><th className="px-3 py-2 text-right">{i18n.t('app.total')}</th></tr></thead>
              <tbody className="divide-y divide-surface-border">
                {repayments.filter((r) => r.loanId === historyLoan.id).map((r) => (
                  <tr key={r.id}><td className="px-3 py-2">{formatDate(r.repaymentDate, language)}</td><td className="px-3 py-2 text-right">{formatCurrency(r.principalPaise, language)}</td><td className="px-3 py-2 text-right">{formatCurrency(r.interestPaise, language)}</td><td className="px-3 py-2 text-right">{formatCurrency(r.penaltyPaise, language)}</td><td className="px-3 py-2 text-right font-semibold">{formatCurrency(r.totalPaise, language)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </div>
  );
};
