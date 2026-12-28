import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ColumnDef } from '@tanstack/react-table';
import { Download, Plus } from 'lucide-react';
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
  inputCls,
} from '../../components/ui';
import { DataTable } from '../../components/ui/DataTable';
import { CustomFieldsSection } from '../../components/customFields/CustomFieldRenderer';
import { calculateLoanEmiPaise } from '../../domain/accounting';
import { FY_MONTHS, formatCurrency, formatDate, toPaise, uid } from '../../domain/money';
import { canAccessScopeRecord } from '../../domain/rbac';
import { exportToCsv } from '../../services/exportUtils';
import type { LoanRecord, SavingsEntry } from '../../domain/types';

export const SavingsPage: React.FC = () => {
  const { db, currentOrg, currentMembership, can, mutateDb, notify, language, currentUser } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('savings', 'view');
  const createPerm = can('savings', 'create');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({ memberId: '', month: '12', entryType: 'monthly_deposit' as SavingsEntry['entryType'], amount: '500', paymentMode: 'cash' as SavingsEntry['paymentMode'], notes: '' });

  const members = useMemo(
    () =>
      currentOrg
        ? db.members.filter(
            (m) => m.organizationId === currentOrg.id && canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: m.clusterId, shgId: m.shgId, memberId: m.id })
          )
        : [],
    [db.members, currentOrg, viewPerm.scope, currentMembership]
  );

  const entries = useMemo(
    () =>
      currentOrg
        ? db.savingsEntries.filter(
            (s) => s.organizationId === currentOrg.id && canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: s.clusterId, shgId: s.shgId, memberId: s.memberId })
          )
        : [],
    [db.savingsEntries, currentOrg, viewPerm.scope, currentMembership]
  );

  if (!currentOrg || !viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;

  const totalCollectedPaise = entries.reduce((sum, s) => sum + (s.entryType === 'withdrawal' ? -s.amountPaise : s.amountPaise), 0);
  const totalOpeningPaise = members.reduce((sum, m) => sum + m.openingSavingsPaise, 0);

  const columns: ColumnDef<SavingsEntry, unknown>[] = [
    { accessorKey: 'entryDate', header: t('app.date'), cell: ({ row }) => formatDate(row.original.entryDate, language) },
    {
      header: 'Member',
      cell: ({ row }) => {
        const m = members.find((x) => x.id === row.original.memberId);
        return m ? (language === 'mr' ? m.fullNameMr : m.fullNameEn) : row.original.memberId;
      },
    },
    {
      header: 'Month',
      cell: ({ row }) => {
        const fm = FY_MONTHS.find((x) => x.month === row.original.month);
        return fm ? (language === 'mr' ? fm.labelMr : fm.labelEn) : row.original.month;
      },
    },
    { header: 'Type', cell: ({ row }) => <Badge tone={row.original.entryType === 'withdrawal' ? 'red' : 'blue'}>{row.original.entryType.replace(/_/g, ' ')}</Badge> },
    { header: t('finance.paymentMode'), accessorKey: 'paymentMode' },
    { header: t('app.amount'), cell: ({ row }) => <span className={`font-semibold tabular-nums ${row.original.entryType === 'withdrawal' ? 'text-rose-700' : 'text-emerald-700'}`}>{row.original.entryType === 'withdrawal' ? '-' : '+'}{formatCurrency(row.original.amountPaise, language)}</span> },
    { accessorKey: 'status', header: t('app.status'), cell: ({ row }) => <StatusBadge status={row.original.status} /> },
  ];

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const mbr = members.find((m) => m.id === (form.memberId || members[0]?.id));
    if (!mbr) return;
    const amtPaise = toPaise(form.amount);
    if (amtPaise <= 0) {
      notify('error', t('validation.positiveAmount'));
      return;
    }
    const today = new Date().toISOString().slice(0, 10);
    const txId = uid('tx');
    const vch = `SAV-${Date.now().toString().slice(-5)}`;
    const cashOrBank = form.paymentMode === 'cash' ? `ah_${currentOrg.id}_1001` : `ah_${currentOrg.id}_1002`;
    const savHead = `ah_${currentOrg.id}_2001`;
    const isWithdrawal = form.entryType === 'withdrawal';

    const newEntry: SavingsEntry = {
      id: uid('sav'),
      organizationId: currentOrg.id,
      clusterId: mbr.clusterId,
      shgId: mbr.shgId,
      memberId: mbr.id,
      financialYear: '2026-27',
      month: Number(form.month),
      entryType: form.entryType,
      amountPaise: amtPaise,
      paymentMode: form.paymentMode,
      entryDate: today,
      transactionId: txId,
      status: 'posted',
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
            financialYear: '2026-27',
            type: isWithdrawal ? 'savings_withdrawal' : 'savings_deposit',
            paymentMode: form.paymentMode,
            amountPaise: amtPaise,
            narration: `${isWithdrawal ? 'Savings withdrawal' : 'Savings deposit'} — ${mbr.fullNameEn}`,
            status: 'posted',
            entries: [
              { id: uid('le'), transactionId: txId, organizationId: currentOrg.id, clusterId: mbr.clusterId, shgId: mbr.shgId, memberId: mbr.id, accountHeadId: isWithdrawal ? savHead : cashOrBank, debitPaise: amtPaise, creditPaise: 0, description: form.notes || 'Member savings', postingDate: today },
              { id: uid('le'), transactionId: txId, organizationId: currentOrg.id, clusterId: mbr.clusterId, shgId: mbr.shgId, memberId: mbr.id, accountHeadId: isWithdrawal ? cashOrBank : savHead, debitPaise: 0, creditPaise: amtPaise, description: form.notes || 'Member savings', postingDate: today },
            ],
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
      { action: 'SAVINGS_RECORDED', resource: 'savings', entityId: newEntry.id, details: `Recorded ${form.entryType} of ₹${form.amount} for ${mbr.fullNameEn} (double-entry voucher ${vch})` }
    );
    notify('success', 'Savings entry and balanced double-entry ledger voucher posted.');
    setModalOpen(false);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('nav.savings')}
        subtitle="Member monthly & voluntary savings linked directly to double-entry ledger (Account 2001)."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => exportToCsv('savings.csv', ['Date', 'Month', 'Type', 'Mode', 'Amount (INR)', 'Status'], entries.map((e) => [e.entryDate, e.month, e.entryType, e.paymentMode, e.amountPaise / 100, e.status]))}>
              <Download className="w-3.5 h-3.5" /> {t('app.exportCsv')}
            </Button>
            {createPerm.allowed && (
              <Button size="sm" onClick={() => setModalOpen(true)}>
                <Plus className="w-3.5 h-3.5" /> {t('finance.newSavings')}
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Opening Savings Balance" value={formatCurrency(totalOpeningPaise, language)} />
        <StatCard label="FY 2026-27 Net Collections" value={formatCurrency(totalCollectedPaise, language)} tone="emerald" />
        <StatCard label="Cumulative Member Savings" value={formatCurrency(totalOpeningPaise + totalCollectedPaise, language)} tone="navy" />
      </div>

      <Card>
        <DataTable data={entries} columns={columns} pageSize={12} />
      </Card>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={t('finance.newSavings')}>
        <form onSubmit={handleSave} className="space-y-3">
          <FormField label="Member" required>
            <select className={inputCls} value={form.memberId || members[0]?.id || ''} onChange={(e) => setForm({ ...form, memberId: e.target.value })}>
              {members.map((m) => <option key={m.id} value={m.id}>{m.memberCode} — {language === 'mr' ? m.fullNameMr : m.fullNameEn}</option>)}
            </select>
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="FY Month">
              <select className={inputCls} value={form.month} onChange={(e) => setForm({ ...form, month: e.target.value })}>
                {FY_MONTHS.map((m) => <option key={m.month} value={m.month}>{language === 'mr' ? m.labelMr : m.labelEn}</option>)}
              </select>
            </FormField>
            <FormField label="Entry Type">
              <select className={inputCls} value={form.entryType} onChange={(e) => setForm({ ...form, entryType: e.target.value as SavingsEntry['entryType'] })}>
                <option value="monthly_deposit">Monthly Deposit</option>
                <option value="voluntary_deposit">Voluntary Deposit</option>
                <option value="withdrawal">Withdrawal</option>
              </select>
            </FormField>
            <FormField label="Amount (₹)" required><input type="number" className={inputCls} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} required /></FormField>
            <FormField label={t('finance.paymentMode')}>
              <select className={inputCls} value={form.paymentMode} onChange={(e) => setForm({ ...form, paymentMode: e.target.value as SavingsEntry['paymentMode'] })}>
                <option value="cash">{t('finance.cash')}</option>
                <option value="bank">{t('finance.bank')}</option>
                <option value="upi">{t('finance.upi')}</option>
              </select>
            </FormField>
          </div>
          <FormField label="Notes"><input className={inputCls} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></FormField>
          <div className="flex justify-end gap-2 pt-3">
            <Button variant="outline" type="button" onClick={() => setModalOpen(false)}>{t('app.cancel')}</Button>
            <Button type="submit">{t('app.save')}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export const LoansPage: React.FC = () => {
  const { db, currentOrg, currentMembership, can, mutateDb, notify, language, currentUser } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('loans', 'view');
  const createPerm = can('loans', 'create');
  const [loanModalOpen, setLoanModalOpen] = useState(false);
  const [repayLoan, setRepayLoan] = useState<LoanRecord | null>(null);
  const [loanForm, setLoanForm] = useState({ memberId: '', purpose: '', principal: '25000', rate: String(currentOrg?.defaultInterestRateAnnual || 12), tenure: '12', method: (currentOrg?.interestCalculationMethod || 'reducing_balance') as 'reducing_balance' | 'flat_rate' });
  const [repayForm, setRepayForm] = useState({ principal: '2500', interest: '300', penalty: '0', mode: 'upi' as 'cash' | 'bank' | 'upi' });
  const [customValues, setCustomValues] = useState<Record<string, string | number | boolean | string[]>>({});

  const members = useMemo(
    () =>
      currentOrg
        ? db.members.filter(
            (m) => m.organizationId === currentOrg.id && canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: m.clusterId, shgId: m.shgId, memberId: m.id })
          )
        : [],
    [db.members, currentOrg, viewPerm.scope, currentMembership]
  );

  const loans = useMemo(
    () =>
      currentOrg
        ? db.loans.filter(
            (l) => l.organizationId === currentOrg.id && canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: l.clusterId, shgId: l.shgId, memberId: l.memberId })
          )
        : [],
    [db.loans, currentOrg, viewPerm.scope, currentMembership]
  );

  if (!currentOrg || !viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;

  const previewEmiPaise = calculateLoanEmiPaise(toPaise(loanForm.principal), Number(loanForm.rate) || 0, Number(loanForm.tenure) || 12, loanForm.method);

  const columns: ColumnDef<LoanRecord, unknown>[] = [
    { accessorKey: 'loanNumber', header: 'Loan No', cell: ({ row }) => <span className="font-mono text-xs text-navy-800">{row.original.loanNumber}</span> },
    {
      header: 'Member',
      cell: ({ row }) => {
        const m = members.find((x) => x.id === row.original.memberId);
        return (
          <div>
            <p className="font-semibold text-navy-900">{m ? (language === 'mr' ? m.fullNameMr : m.fullNameEn) : '—'}</p>
            <p className="text-[11px] text-slate-500 truncate max-w-[190px]">{row.original.purpose}</p>
          </div>
        );
      },
    },
    { header: t('finance.principal'), cell: ({ row }) => <span className="tabular-nums">{formatCurrency(row.original.principalPaise, language)}</span> },
    { header: t('finance.outstanding'), cell: ({ row }) => <span className="tabular-nums font-semibold text-navy-900">{formatCurrency(row.original.outstandingPrincipalPaise, language)}</span> },
    { header: t('finance.emi'), cell: ({ row }) => <span className="tabular-nums">{formatCurrency(row.original.emiPaise, language)}</span> },
    { header: 'Rate', cell: ({ row }) => `${row.original.interestRateAnnual}% (${row.original.interestMethod === 'flat_rate' ? 'Flat' : 'Red.'})` },
    { accessorKey: 'status', header: t('app.status'), cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    {
      header: t('app.actions'),
      cell: ({ row }) =>
        row.original.status === 'active' && createPerm.allowed ? (
          <Button size="sm" variant="outline" onClick={() => setRepayLoan(row.original)}>
            {t('finance.recordRepayment')}
          </Button>
        ) : null,
    },
  ];

  const handleCreateLoan = (e: React.FormEvent) => {
    e.preventDefault();
    const mbr = members.find((m) => m.id === (loanForm.memberId || members[0]?.id));
    if (!mbr) return;
    const principalPaise = toPaise(loanForm.principal);
    const id = uid('ln');
    const loanNumber = `LN-2026-${String(db.loans.length + 1).padStart(3, '0')}`;
    const today = new Date().toISOString().slice(0, 10);
    const due = new Date(Date.now() + Number(loanForm.tenure) * 30 * 86400000).toISOString().slice(0, 10);

    const loan: LoanRecord = {
      id,
      organizationId: currentOrg.id,
      clusterId: mbr.clusterId,
      shgId: mbr.shgId,
      memberId: mbr.id,
      loanNumber,
      purpose: loanForm.purpose,
      principalPaise,
      interestRateAnnual: Number(loanForm.rate),
      interestMethod: loanForm.method,
      tenureMonths: Number(loanForm.tenure),
      emiPaise: previewEmiPaise,
      disbursementDate: today,
      dueDate: due,
      outstandingPrincipalPaise: principalPaise,
      totalInterestAccruedPaise: 0,
      totalInterestPaidPaise: 0,
      status: currentOrg.makerCheckerEnabled ? 'pending_approval' : 'active',
      customValues,
    };

    mutateDb(
      (prev) => ({
        ...prev,
        loans: [loan, ...prev.loans],
        approvalRequests: currentOrg.makerCheckerEnabled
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
    notify('success', currentOrg.makerCheckerEnabled ? 'Loan sent to Approval Workflows (maker-checker).' : 'Loan sanctioned.');
    setLoanModalOpen(false);
    setCustomValues({});
  };

  const handleRepayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!repayLoan) return;
    const principalPaise = Math.min(repayLoan.outstandingPrincipalPaise, toPaise(repayForm.principal));
    const interestPaise = toPaise(repayForm.interest);
    const penaltyPaise = toPaise(repayForm.penalty);
    const totalPaise = principalPaise + interestPaise + penaltyPaise;
    if (totalPaise <= 0) return;

    const today = new Date().toISOString().slice(0, 10);
    const txId = uid('tx');
    const cashBankHead = repayForm.mode === 'cash' ? `ah_${currentOrg.id}_1001` : `ah_${currentOrg.id}_1002`;
    const entries = [
      { id: uid('le'), transactionId: txId, organizationId: currentOrg.id, clusterId: repayLoan.clusterId, shgId: repayLoan.shgId, memberId: repayLoan.memberId, accountHeadId: cashBankHead, debitPaise: totalPaise, creditPaise: 0, description: `Repayment ${repayLoan.loanNumber}`, postingDate: today },
      ...(principalPaise > 0 ? [{ id: uid('le'), transactionId: txId, organizationId: currentOrg.id, clusterId: repayLoan.clusterId, shgId: repayLoan.shgId, memberId: repayLoan.memberId, accountHeadId: `ah_${currentOrg.id}_1004`, debitPaise: 0, creditPaise: principalPaise, description: `Principal ${repayLoan.loanNumber}`, postingDate: today }] : []),
      ...(interestPaise > 0 ? [{ id: uid('le'), transactionId: txId, organizationId: currentOrg.id, clusterId: repayLoan.clusterId, shgId: repayLoan.shgId, memberId: repayLoan.memberId, accountHeadId: `ah_${currentOrg.id}_4001`, debitPaise: 0, creditPaise: interestPaise, description: `Interest ${repayLoan.loanNumber}`, postingDate: today }] : []),
      ...(penaltyPaise > 0 ? [{ id: uid('le'), transactionId: txId, organizationId: currentOrg.id, clusterId: repayLoan.clusterId, shgId: repayLoan.shgId, memberId: repayLoan.memberId, accountHeadId: `ah_${currentOrg.id}_4002`, debitPaise: 0, creditPaise: penaltyPaise, description: `Penalty ${repayLoan.loanNumber}`, postingDate: today }] : []),
    ];

    const nextOutstanding = repayLoan.outstandingPrincipalPaise - principalPaise;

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
            voucherNumber: `REP-${Date.now().toString().slice(-5)}`,
            transactionDate: today,
            financialYear: '2026-27',
            type: 'loan_repayment',
            paymentMode: repayForm.mode,
            amountPaise: totalPaise,
            narration: `Loan repayment ${repayLoan.loanNumber} (P: ₹${principalPaise / 100}, I: ₹${interestPaise / 100})`,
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
    notify('success', 'Repayment recorded and double-entry split posted to ledger.');
    setRepayLoan(null);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('nav.loans')}
        subtitle="Configurable reducing-balance & flat-rate loan calculator with split principal/interest ledger posting."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => exportToCsv('loans.csv', ['Loan No', 'Purpose', 'Principal', 'Outstanding', 'EMI', 'Rate %', 'Status'], loans.map((l) => [l.loanNumber, l.purpose, l.principalPaise / 100, l.outstandingPrincipalPaise / 100, l.emiPaise / 100, l.interestRateAnnual, l.status]))}>
              <Download className="w-3.5 h-3.5" /> {t('app.exportCsv')}
            </Button>
            {createPerm.allowed && (
              <Button size="sm" onClick={() => setLoanModalOpen(true)}>
                <Plus className="w-3.5 h-3.5" /> {t('finance.newLoan')}
              </Button>
            )}
          </>
        }
      />

      <Card><DataTable data={loans} columns={columns} /></Card>

      <Modal open={loanModalOpen} onClose={() => setLoanModalOpen(false)} title={t('finance.newLoan')} size="lg">
        <form onSubmit={handleCreateLoan} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Member" required>
              <select className={inputCls} value={loanForm.memberId || members[0]?.id || ''} onChange={(e) => setLoanForm({ ...loanForm, memberId: e.target.value })}>
                {members.map((m) => <option key={m.id} value={m.id}>{m.memberCode} — {language === 'mr' ? m.fullNameMr : m.fullNameEn}</option>)}
              </select>
            </FormField>
            <FormField label="Purpose" required><input className={inputCls} value={loanForm.purpose} onChange={(e) => setLoanForm({ ...loanForm, purpose: e.target.value })} required /></FormField>
            <FormField label="Principal (₹)" required><input type="number" className={inputCls} value={loanForm.principal} onChange={(e) => setLoanForm({ ...loanForm, principal: e.target.value })} required /></FormField>
            <FormField label={t('finance.interestRate')}><input type="number" step="0.5" className={inputCls} value={loanForm.rate} onChange={(e) => setLoanForm({ ...loanForm, rate: e.target.value })} /></FormField>
            <FormField label={t('finance.tenure')}><input type="number" className={inputCls} value={loanForm.tenure} onChange={(e) => setLoanForm({ ...loanForm, tenure: e.target.value })} /></FormField>
            <FormField label="Interest Method">
              <select className={inputCls} value={loanForm.method} onChange={(e) => setLoanForm({ ...loanForm, method: e.target.value as 'reducing_balance' | 'flat_rate' })}>
                <option value="reducing_balance">{t('finance.reducingBalance')}</option>
                <option value="flat_rate">{t('finance.flatRate')}</option>
              </select>
            </FormField>
          </div>
          <div className="p-3 rounded-lg bg-navy-50 border border-navy-200 flex items-center justify-between text-sm">
            <span className="text-navy-800 font-medium">Calculated Monthly EMI:</span>
            <span className="text-lg font-bold text-navy-900 tabular-nums">{formatCurrency(previewEmiPaise, language)}</span>
          </div>
          <CustomFieldsSection entityType="loan" values={customValues} onChange={(k, v) => setCustomValues((p) => ({ ...p, [k]: v }))} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" type="button" onClick={() => setLoanModalOpen(false)}>{t('app.cancel')}</Button>
            <Button type="submit">{t('app.submit')}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(repayLoan)} onClose={() => setRepayLoan(null)} title={`${t('finance.recordRepayment')} — ${repayLoan?.loanNumber || ''}`}>
        {repayLoan && (
          <form onSubmit={handleRepayment} className="space-y-3">
            <p className="text-xs text-slate-500">Outstanding Principal: <strong className="text-navy-900">{formatCurrency(repayLoan.outstandingPrincipalPaise, language)}</strong></p>
            <div className="grid grid-cols-2 gap-3">
              <FormField label={t('finance.principal') + ' (₹)'}><input type="number" className={inputCls} value={repayForm.principal} onChange={(e) => setRepayForm({ ...repayForm, principal: e.target.value })} /></FormField>
              <FormField label={t('finance.interest') + ' (₹)'}><input type="number" className={inputCls} value={repayForm.interest} onChange={(e) => setRepayForm({ ...repayForm, interest: e.target.value })} /></FormField>
              <FormField label={t('finance.penalty') + ' (₹)'}><input type="number" className={inputCls} value={repayForm.penalty} onChange={(e) => setRepayForm({ ...repayForm, penalty: e.target.value })} /></FormField>
              <FormField label={t('finance.paymentMode')}>
                <select className={inputCls} value={repayForm.mode} onChange={(e) => setRepayForm({ ...repayForm, mode: e.target.value as 'cash' | 'bank' | 'upi' })}>
                  <option value="upi">UPI</option>
                  <option value="bank">Bank</option>
                  <option value="cash">Cash</option>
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
    </div>
  );
};
