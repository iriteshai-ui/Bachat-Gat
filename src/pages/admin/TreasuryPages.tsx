import React, { useMemo, useState } from 'react';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import { useApp } from '../../services/appContext';
import {
  AccessRestricted,
  Badge,
  Button,
  Card,
  FormField,
  Modal,
  PageHeader,
  StatusBadge,
  Tabs,
  inputCls,
} from '../../components/ui';
import { calculateFdMaturityPaise, deriveBankAccountBalances, deriveFinancialStatements } from '../../domain/accounting';
import { canAccessScopeRecord, isOrgWideScope } from '../../domain/rbac';
import {
  allocateByLargestRemainder,
  formatCurrency,
  formatDate,
  isValidIfsc,
  maskAccountNumber,
  parseNumericInput,
  toPaise,
  uid,
  validateNonNegativeAmount,
  validatePercentRange,
  validatePositiveAmount,
} from '../../domain/money';
import type { DividendDistribution, ExpenseRecord, FixedDeposit, OtherReceipt } from '../../domain/types';

export const BankingPage: React.FC = () => {
  const { db, currentOrg, currentMembership, can, mutateDb, guardedMutateDb, notify, language } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('banking', 'view');
  const createPerm = can('banking', 'create');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ accountName: '', bankName: '', branch: '', accountNumber: '', ifscCode: '', openingBalance: '0', accountType: 'savings' as 'savings' | 'current' });

  if (!currentOrg || !viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;
  // Balances are DERIVED from posted GL bank (1002) movements, not
  // the static currentBalancePaise field: every savings/loan/expense
  // posting to the bank head moves the primary account immediately
  // and the total always reconciles to the GL. Scoped users only
  // see accounts tagged to their cluster/SHG.
  const bankDerivation = deriveBankAccountBalances({
    bankAccounts: db.bankAccounts,
    transactions: db.transactions,
    accountHeads: db.accountHeads,
    organizationId: currentOrg.id,
  });
  const accounts = bankDerivation.accounts.filter(({ account }) =>
    canAccessScopeRecord(viewPerm.scope, currentMembership, account, { shgs: db.shgs, members: db.members })
  );

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.accountName.trim() || !form.bankName.trim()) {
      notify('error', i18n.t('ui.accountNameAndBankNameAreRequired'));
      return;
    }
    const accountDigits = form.accountNumber.replace(/[\s-]/g, '');
    if (!/^\d{9,18}$/.test(accountDigits)) {
      notify('error', i18n.t('ui.bankAccountNumberMustBe9To18Digits'));
      return;
    }
    if (db.bankAccounts.some((b) => b.organizationId === currentOrg.id && b.accountNumber.replace(/[\s-]/g, '') === accountDigits)) {
      notify('error', i18n.t('ui.bankAccountExists', { account: maskAccountNumber(accountDigits) }));
      return;
    }
    if (!isValidIfsc(form.ifscCode)) {
      notify('error', i18n.t('ui.ifscCodeMustMatchTheFormatAbcd01234564Letter8c0626'));
      return;
    }
    const balanceError = validateNonNegativeAmount(form.openingBalance, i18n.t('ui.labelOpeningBalance'));
    if (balanceError) {
      notify('error', balanceError);
      return;
    }
    const bal = toPaise(form.openingBalance);
    const today = new Date().toISOString().slice(0, 10);
    const txId = uid('tx');
    // Opening balance posts Dr Bank / Cr Reserve so the derived GL
    // total includes the new account from day one (otherwise the
    // primary account would absorb it as a negative movement).
    const saved = guardedMutateDb(
      'banking',
      'create',
      (prev) => ({
        ...prev,
        bankAccounts: [
          ...prev.bankAccounts,
          { id: uid('bk'), organizationId: currentOrg.id, accountName: form.accountName, bankName: form.bankName, branch: form.branch, accountNumber: accountDigits, ifscCode: form.ifscCode.toUpperCase(), accountType: form.accountType, openingBalancePaise: bal, currentBalancePaise: bal, status: 'active' },
        ],
        transactions:
          bal > 0
            ? [
                {
                  id: txId, organizationId: currentOrg.id,
                  voucherNumber: `BANK-${today.slice(2, 4)}${today.slice(5, 7)}-${String(prev.transactions.length + 1).padStart(3, '0')}`,
                  transactionDate: today, financialYear: '2026-27', type: 'opening_balance' as const, paymentMode: 'bank' as const,
                  amountPaise: bal, narration: `Opening balance — ${form.bankName} ${maskAccountNumber(accountDigits)}`, status: 'posted' as const,
                  entries: [
                    { id: uid('le'), transactionId: txId, organizationId: currentOrg.id, accountHeadId: `ah_${currentOrg.id}_1002`, debitPaise: bal, creditPaise: 0, description: 'Bank opening balance', postingDate: today },
                    { id: uid('le'), transactionId: txId, organizationId: currentOrg.id, accountHeadId: `ah_${currentOrg.id}_3001`, debitPaise: 0, creditPaise: bal, description: 'Opening reserve', postingDate: today },
                  ],
                  createdByUserId: 'sys', createdByName: 'Treasury', approvedByUserId: 'sys', approvedByName: 'Auto-posted',
                  createdAt: new Date().toISOString(), postedAt: new Date().toISOString(),
                },
                ...prev.transactions,
              ]
            : prev.transactions,
      }),
      { action: 'BANK_ADDED', resource: 'banking', details: `Added bank account ${form.bankName} (${maskAccountNumber(accountDigits)}) with opening ${formatCurrency(bal, 'en')} posted to ledger` }
    );
    if (!saved) return;
    notify('success', i18n.t('ui.bankAccountAddedAndOpeningBalancePostedToLedger'));
    setOpen(false);
  };

  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.banking')} subtitle={i18n.t('ui.tenantScopedBankAccountsForFederationClustersAndShgs')} actions={createPerm.allowed && <Button size="sm" onClick={() => setOpen(true)}><Plus className="w-3.5 h-3.5" /> {t('finance.newBank')}</Button>} />
      {isOrgWideScope(viewPerm.scope) && (
        <p className="text-xs text-slate-500">
          Total bank balance (derived from posted ledger, GL 1002):{' '}
          <strong className="text-navy-900 tabular-nums">{formatCurrency(bankDerivation.glBankBalancePaise, language)}</strong>
          {' '}• Account balances below sum to this total; unallocated bank movements post to the primary account.
        </p>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {accounts.map(({ account: b, derivedBalancePaise, isPrimary }) => (
          <Card key={b.id}>
            <div className="flex items-start justify-between">
              <div>
                <p className="font-semibold text-navy-900 text-sm">{b.accountName}</p>
                <p className="text-xs text-slate-500">{b.bankName} • {b.branch}</p>
              </div>
              <StatusBadge status={b.status} />
            </div>
            <p className="font-mono text-xs text-slate-600 mt-3">A/c: {maskAccountNumber(b.accountNumber)} | IFSC: {b.ifscCode}</p>
            <p className="text-2xl font-bold text-navy-900 mt-2 tabular-nums">{formatCurrency(derivedBalancePaise, language)}</p>
            <p className="text-[11px] text-slate-500 mt-1">
              {isPrimary ? i18n.t('ui.primaryAccountReflectsLedgerBankMovements') : i18n.t('ui.anchoredBalanceMovementsPostToPrimaryUntilEn4fe699')}
              {' • '}Opening {formatCurrency(b.openingBalancePaise, language)}
            </p>
          </Card>
        ))}
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title={t('finance.newBank')}>
        <form onSubmit={handleAdd} className="space-y-3" noValidate>
          <FormField label={i18n.t('ui.accountName')} required><input className={inputCls} value={form.accountName} onChange={(e) => setForm({ ...form, accountName: e.target.value })} required /></FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label={i18n.t('ui.bankName')} required><input className={inputCls} value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} required /></FormField>
            <FormField label={i18n.t('ui.branch')}><input className={inputCls} value={form.branch} onChange={(e) => setForm({ ...form, branch: e.target.value })} /></FormField>
            <FormField label={i18n.t('ui.accountNumber')} required><input className={inputCls} value={form.accountNumber} onChange={(e) => setForm({ ...form, accountNumber: e.target.value })} required /></FormField>
            <FormField label={i18n.t('ui.ifscCode')} required><input className={inputCls} value={form.ifscCode} onChange={(e) => setForm({ ...form, ifscCode: e.target.value })} required /></FormField>
            <FormField label={i18n.t('ui.openingBalance0d70')}><input type="number" className={inputCls} value={form.openingBalance} onChange={(e) => setForm({ ...form, openingBalance: e.target.value })} /></FormField>
            <FormField label={i18n.t('ui.type')}><select className={inputCls} value={form.accountType} onChange={(e) => setForm({ ...form, accountType: e.target.value as 'savings' | 'current' })}><option value="savings">{i18n.t('ui.savings')}</option><option value="current">{i18n.t('ui.current')}</option></select></FormField>
          </div>
          <div className="flex justify-end gap-2 pt-2"><Button variant="outline" type="button" onClick={() => setOpen(false)}>{t('app.cancel')}</Button><Button type="submit">{t('app.save')}</Button></div>
        </form>
      </Modal>
    </div>
  );
};

export const FixedDepositsPage: React.FC = () => {
  const { db, currentOrg, currentMembership, can, mutateDb, guardedMutateDb, notify, language } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('fixed_deposits', 'view');
  const createPerm = can('fixed_deposits', 'create');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ shgId: '', bankName: '', fdNumber: '', principal: '25000', rate: '7.25', startDate: '2026-12-27', maturityDate: '2027-12-27' });

  if (!currentOrg || !viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;
  const shgs = db.shgs.filter(
    (s) =>
      s.organizationId === currentOrg.id &&
      canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: s.clusterId, shgId: s.id })
  );
  const fds = db.fixedDeposits.filter(
    (f) =>
      f.organizationId === currentOrg.id &&
      canAccessScopeRecord(viewPerm.scope, currentMembership, f, { shgs: db.shgs, members: db.members })
  );
  const previewMaturity = calculateFdMaturityPaise(toPaise(form.principal), Number(form.rate), form.startDate, form.maturityDate);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.bankName.trim() || !form.fdNumber.trim()) {
      notify('error', i18n.t('ui.bankNameAndFdNumberAreRequired'));
      return;
    }
    if (db.fixedDeposits.some((f) => f.organizationId === currentOrg.id && f.fdNumber.trim().toLowerCase() === form.fdNumber.trim().toLowerCase())) {
      notify('error', i18n.t('ui.fdNumberExists', { number: form.fdNumber.trim() }));
      return;
    }
    const principalError = validatePositiveAmount(form.principal, i18n.t('ui.labelFdPrincipal'));
    if (principalError) {
      notify('error', principalError);
      return;
    }
    const rateError = validatePercentRange(form.rate, i18n.t('ui.labelFdInterestRate'), 0, 20);
    if (rateError) {
      notify('error', rateError);
      return;
    }
    if (!form.startDate || !form.maturityDate || form.maturityDate <= form.startDate) {
      notify('error', i18n.t('ui.maturityDateMustBeAfterTheStartDate'));
      return;
    }
    const principalPaise = toPaise(form.principal);
    const selectedShg = shgs.find((s) => s.id === form.shgId);
    const txId = uid('tx');
    const today = form.startDate || new Date().toISOString().slice(0, 10);
    const fd: FixedDeposit = {
      id: uid('fd'), organizationId: currentOrg.id, clusterId: selectedShg?.clusterId, shgId: selectedShg?.id,
      bankName: form.bankName, fdNumber: form.fdNumber,
      principalPaise, interestRateAnnual: Number(form.rate),
      startDate: form.startDate, maturityDate: form.maturityDate, maturityAmountPaise: previewMaturity, status: 'active',
    };
    const savedFd = guardedMutateDb(
      'fixed_deposits',
      'create',
      (prev) => ({
        ...prev,
        fixedDeposits: [fd, ...prev.fixedDeposits],
        transactions: [
          {
            id: txId, organizationId: currentOrg.id, clusterId: selectedShg?.clusterId, shgId: selectedShg?.id,
            voucherNumber: `FD-${today.slice(2, 4)}${today.slice(5, 7)}-${String(prev.transactions.length + 1).padStart(3, '0')}`,
            transactionDate: today, financialYear: '2026-27', type: 'fd_open', paymentMode: 'bank',
            amountPaise: principalPaise, narration: `Fixed Deposit ${fd.fdNumber} opened at ${fd.bankName}`, status: 'posted',
            entries: [
              { id: uid('le'), transactionId: txId, organizationId: currentOrg.id, clusterId: selectedShg?.clusterId, shgId: selectedShg?.id, accountHeadId: `ah_${currentOrg.id}_1003`, debitPaise: principalPaise, creditPaise: 0, description: `FD ${fd.fdNumber}`, postingDate: today },
              { id: uid('le'), transactionId: txId, organizationId: currentOrg.id, clusterId: selectedShg?.clusterId, shgId: selectedShg?.id, accountHeadId: `ah_${currentOrg.id}_1002`, debitPaise: 0, creditPaise: principalPaise, description: `FD ${fd.fdNumber}`, postingDate: today },
            ],
            createdByUserId: 'sys', createdByName: 'Treasury', approvedByUserId: 'sys', approvedByName: 'Auto-posted',
            createdAt: new Date().toISOString(), postedAt: new Date().toISOString(),
          },
          ...prev.transactions,
        ],
      }),
      { action: 'FD_OPENED', resource: 'fixed_deposits', entityId: fd.id, details: `Opened FD ${fd.fdNumber} (${formatCurrency(fd.principalPaise, 'en')}) & posted ledger` },
      { targetClusterId: selectedShg?.clusterId, targetShgId: selectedShg?.id, amountPaise: principalPaise }
    );
    if (!savedFd) return;
    notify('success', i18n.t('ui.fixedDepositRecordedAndPostedToDoubleEntryLedger'));
    setOpen(false);
  };

  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.fixedDeposits')} subtitle={i18n.t('ui.termDepositPortfolioWithQuarterlyCompoundingac9fee')} actions={createPerm.allowed && <Button size="sm" onClick={() => setOpen(true)}><Plus className="w-3.5 h-3.5" /> {t('finance.newFd')}</Button>} />
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-navy-50 text-navy-800 border-b border-surface-border">
              <tr><th className="px-3 py-2.5">{i18n.t('ui.fdNumber')}</th><th className="px-3 py-2.5">{i18n.t('finance.bank')}</th><th className="px-3 py-2.5">{i18n.t('finance.principal')}</th><th className="px-3 py-2.5">{i18n.t('ui.rate')}</th><th className="px-3 py-2.5">{t('finance.maturityDate')}</th><th className="px-3 py-2.5">{t('finance.maturityAmount')}</th><th className="px-3 py-2.5">{t('app.status')}</th></tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {fds.map((f) => (
                <tr key={f.id}>
                  <td className="px-3 py-2.5 font-mono text-navy-800">{f.fdNumber}</td>
                  <td className="px-3 py-2.5 font-medium">{f.bankName}</td>
                  <td className="px-3 py-2.5 tabular-nums">{formatCurrency(f.principalPaise, language)}</td>
                  <td className="px-3 py-2.5">{f.interestRateAnnual}%</td>
                  <td className="px-3 py-2.5">{formatDate(f.maturityDate, language)}</td>
                  <td className="px-3 py-2.5 font-semibold text-emerald-700 tabular-nums">{formatCurrency(f.maturityAmountPaise, language)}</td>
                  <td className="px-3 py-2.5"><StatusBadge status={f.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Modal open={open} onClose={() => setOpen(false)} title={t('finance.newFd')}>
        <form onSubmit={handleCreate} className="space-y-3" noValidate>
          <FormField label={i18n.t('ui.shgOptional')}>
            <select className={inputCls} value={form.shgId} onChange={(e) => setForm({ ...form, shgId: e.target.value })}>
              <option value="">{i18n.t('ui.organizationLevel')}</option>
              {shgs.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.nameEn}</option>)}
            </select>
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label={i18n.t('ui.bankName')} required><input className={inputCls} value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} required /></FormField>
            <FormField label={i18n.t('ui.shgOptional')}>
              <select className={inputCls} value={form.shgId} onChange={(e) => setForm({ ...form, shgId: e.target.value })}>
                <option value="">{i18n.t('ui.organizationLevel')}</option>
                {shgs.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.nameEn}</option>)}
              </select>
            </FormField>
            <FormField label={i18n.t('ui.fdNumber')} required><input className={inputCls} value={form.fdNumber} onChange={(e) => setForm({ ...form, fdNumber: e.target.value })} required /></FormField>
            <FormField label={i18n.t('ui.principal')} required><input type="number" className={inputCls} value={form.principal} onChange={(e) => setForm({ ...form, principal: e.target.value })} required /></FormField>
            <FormField label={i18n.t('ui.interestRate')}><input type="number" step="0.1" className={inputCls} value={form.rate} onChange={(e) => setForm({ ...form, rate: e.target.value })} /></FormField>
            <FormField label={i18n.t('ui.startDate')}><input type="date" className={inputCls} value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></FormField>
            <FormField label={i18n.t('finance.maturityDate')}><input type="date" className={inputCls} value={form.maturityDate} onChange={(e) => setForm({ ...form, maturityDate: e.target.value })} /></FormField>
          </div>
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 flex justify-between text-sm"><span>{i18n.t('ui.projectedMaturityValue')}</span><strong className="text-emerald-900 tabular-nums">{formatCurrency(previewMaturity, language)}</strong></div>
          <div className="flex justify-end gap-2"><Button variant="outline" type="button" onClick={() => setOpen(false)}>{t('app.cancel')}</Button><Button type="submit">{t('app.save')}</Button></div>
        </form>
      </Modal>
    </div>
  );
};

export const ExpensesReceiptsPage: React.FC = () => {
  const { db, currentOrg, currentMembership, can, mutateDb, guardedMutateDb, notify, language, currentUser } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('expenses', 'view');
  const createPerm = can('expenses', 'create');
  const [tab, setTab] = useState('expenses');
  const [expModal, setExpModal] = useState(false);
  const [recModal, setRecModal] = useState(false);
  const [expForm, setExpForm] = useState({ shgId: '', category: 'Stationery', vendorName: '', amount: '', description: '', mode: 'cash' as 'cash' | 'bank' | 'upi' });
  const [recForm, setRecForm] = useState({ shgId: '', category: 'admission_fee' as OtherReceipt['category'], receivedFrom: '', amount: '', description: '', mode: 'cash' as 'cash' | 'bank' | 'upi' });

  if (!currentOrg || !viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;
  const shgs = db.shgs.filter(
    (s) =>
      s.organizationId === currentOrg.id &&
      canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: s.clusterId, shgId: s.id })
  );
  // Expense/receipt lists: scoped users only see their cluster/SHG rows.
  const expenses = db.expenses.filter(
    (e) =>
      e.organizationId === currentOrg.id &&
      canAccessScopeRecord(viewPerm.scope, currentMembership, e, { shgs: db.shgs, members: db.members })
  );
  const receipts = db.otherReceipts.filter(
    (r) =>
      r.organizationId === currentOrg.id &&
      canAccessScopeRecord(viewPerm.scope, currentMembership, r, { shgs: db.shgs, members: db.members })
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('nav.expenses')}
        subtitle={i18n.t('ui.trackAdministrativeExpensesGrantsAdmissionFe7e2afe')} actions={
          createPerm.allowed && (
            <>
              <Button size="sm" variant="outline" onClick={() => setRecModal(true)}><Plus className="w-3.5 h-3.5" /> {t('finance.newReceipt')}</Button>
              <Button size="sm" onClick={() => setExpModal(true)}><Plus className="w-3.5 h-3.5" /> {t('finance.newExpense')}</Button>
            </>
          )
        }
      />
      <Tabs activeId={tab} onChange={setTab} tabs={[{ id: 'expenses', label: i18n.t('ui.expenses'), count: expenses.length }, { id: 'receipts', label: i18n.t('ui.otherReceipts'), count: receipts.length }]} />
      <Card>
        <div className="overflow-x-auto">
          {tab === 'expenses' ? (
            <table className="w-full text-xs text-left">
              <thead className="bg-navy-50 text-navy-800 border-b border-surface-border"><tr><th className="px-3 py-2">{i18n.t('app.date')}</th><th className="px-3 py-2">{i18n.t('ui.category')}</th><th className="px-3 py-2">{i18n.t('ui.vendor')}</th><th className="px-3 py-2">{i18n.t('ui.description')}</th><th className="px-3 py-2 text-right">{i18n.t('app.amount')}</th><th className="px-3 py-2">{i18n.t('app.status')}</th></tr></thead>
              <tbody className="divide-y divide-surface-border">
                {expenses.map((e) => <tr key={e.id}><td className="px-3 py-2.5">{formatDate(e.expenseDate, language)}</td><td className="px-3 py-2.5 font-medium">{e.category}</td><td className="px-3 py-2.5">{e.vendorName}</td><td className="px-3 py-2.5">{e.description}</td><td className="px-3 py-2.5 text-right font-semibold text-rose-700 tabular-nums">{formatCurrency(e.amountPaise, language)}</td><td className="px-3 py-2.5"><StatusBadge status={e.status} /></td></tr>)}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-xs text-left">
              <thead className="bg-navy-50 text-navy-800 border-b border-surface-border"><tr><th className="px-3 py-2">{i18n.t('app.date')}</th><th className="px-3 py-2">{i18n.t('ui.category')}</th><th className="px-3 py-2">{i18n.t('ui.receivedFrom')}</th><th className="px-3 py-2">{i18n.t('ui.description')}</th><th className="px-3 py-2 text-right">{i18n.t('app.amount')}</th><th className="px-3 py-2">{i18n.t('app.status')}</th></tr></thead>
              <tbody className="divide-y divide-surface-border">
                {receipts.map((r) => <tr key={r.id}><td className="px-3 py-2.5">{formatDate(r.receiptDate, language)}</td><td className="px-3 py-2.5"><Badge tone="blue">{i18n.t(`enums.${r.category}`, r.category.replace(/_/g, ' '))}</Badge></td><td className="px-3 py-2.5">{r.receivedFrom}</td><td className="px-3 py-2.5">{r.description}</td><td className="px-3 py-2.5 text-right font-semibold text-emerald-700 tabular-nums">{formatCurrency(r.amountPaise, language)}</td><td className="px-3 py-2.5"><StatusBadge status={r.status} /></td></tr>)}
              </tbody>
            </table>
          )}
        </div>
      </Card>

      <Modal open={expModal} onClose={() => setExpModal(false)} title={t('finance.newExpense')}>
        <form noValidate onSubmit={(e) => {
          e.preventDefault();
          if (!expForm.category.trim() || !expForm.vendorName.trim()) {
            notify('error', i18n.t('ui.expenseCategoryAndVendorNameAreRequired'));
            return;
          }
          const expAmountError = validatePositiveAmount(expForm.amount, i18n.t('ui.labelExpenseAmount'));
          if (expAmountError) {
            notify('error', expAmountError);
            return;
          }
          const amtPaise = toPaise(expForm.amount);
          const today = new Date().toISOString().slice(0, 10);
          const selectedShg = shgs.find((s) => s.id === expForm.shgId);
          const txId = uid('tx');
          const cashBankHead = expForm.mode === 'cash' ? `ah_${currentOrg.id}_1001` : `ah_${currentOrg.id}_1002`;
          const exp: ExpenseRecord = { id: uid('exp'), organizationId: currentOrg.id, clusterId: selectedShg?.clusterId, shgId: selectedShg?.id, category: expForm.category, vendorName: expForm.vendorName, amountPaise: amtPaise, expenseDate: today, paymentMode: expForm.mode, description: expForm.description, status: 'posted', transactionId: txId, createdByUserId: currentUser?.id || 'sys', createdByName: currentUser?.name || 'System' };
          const savedExp = guardedMutateDb(
            'expenses',
            'create',
            (prev) => ({
              ...prev,
              expenses: [exp, ...prev.expenses],
              transactions: [
                {
                  id: txId, organizationId: currentOrg.id, clusterId: selectedShg?.clusterId, shgId: selectedShg?.id,
                  voucherNumber: `EXP-${today.slice(2, 4)}${today.slice(5, 7)}-${String(prev.transactions.length + 1).padStart(3, '0')}`,
                  transactionDate: today, financialYear: '2026-27', type: 'expense', paymentMode: expForm.mode,
                  amountPaise: amtPaise, narration: `${expForm.category}: ${expForm.description || expForm.vendorName}`, status: 'posted',
                  entries: [
                    { id: uid('le'), transactionId: txId, organizationId: currentOrg.id, clusterId: selectedShg?.clusterId, shgId: selectedShg?.id, accountHeadId: `ah_${currentOrg.id}_5001`, debitPaise: amtPaise, creditPaise: 0, description: expForm.description || expForm.category, postingDate: today },
                    { id: uid('le'), transactionId: txId, organizationId: currentOrg.id, clusterId: selectedShg?.clusterId, shgId: selectedShg?.id, accountHeadId: cashBankHead, debitPaise: 0, creditPaise: amtPaise, description: expForm.vendorName, postingDate: today },
                  ],
                  createdByUserId: currentUser?.id || 'sys', createdByName: currentUser?.name || 'System',
                  approvedByUserId: currentUser?.id || 'sys', approvedByName: currentUser?.name || 'Auto-posted',
                  createdAt: new Date().toISOString(), postedAt: new Date().toISOString(),
                },
                ...prev.transactions,
              ],
            }),
            { action: 'EXPENSE_ADDED', resource: 'expenses', entityId: exp.id, details: `Added expense ${exp.category} (${formatCurrency(exp.amountPaise, 'en')}) & posted ledger` },
            { targetClusterId: selectedShg?.clusterId, targetShgId: selectedShg?.id, amountPaise: amtPaise }
          );
          if (!savedExp) return;
          notify('success', i18n.t('ui.expenseRecordedAndPostedToLedger')); setExpModal(false);
        }} className="space-y-3">
          <FormField label={i18n.t('ui.shgOptional')}>
            <select className={inputCls} value={expForm.shgId} onChange={(e) => setExpForm({ ...expForm, shgId: e.target.value })}>
              <option value="">{i18n.t('ui.organizationLevel')}</option>
              {shgs.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.nameEn}</option>)}
            </select>
          </FormField>
          <FormField label={i18n.t('ui.category')} required><input className={inputCls} value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })} required /></FormField>
          <FormField label={i18n.t('ui.vendorName')} required><input className={inputCls} value={expForm.vendorName} onChange={(e) => setExpForm({ ...expForm, vendorName: e.target.value })} required /></FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label={i18n.t('ui.amounteea8')} required><input type="number" className={inputCls} value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })} required /></FormField>
            <FormField label={i18n.t('ui.mode')}><select className={inputCls} value={expForm.mode} onChange={(e) => setExpForm({ ...expForm, mode: e.target.value as 'cash' | 'bank' | 'upi' })}><option value="cash">{i18n.t('finance.cash')}</option><option value="bank">{i18n.t('finance.bank')}</option><option value="upi">UPI</option></select></FormField>
          </div>
          <FormField label={i18n.t('ui.description')}><input className={inputCls} value={expForm.description} onChange={(e) => setExpForm({ ...expForm, description: e.target.value })} /></FormField>
          <div className="flex justify-end gap-2"><Button variant="outline" type="button" onClick={() => setExpModal(false)}>{t('app.cancel')}</Button><Button type="submit">{t('app.save')}</Button></div>
        </form>
      </Modal>

      <Modal open={recModal} onClose={() => setRecModal(false)} title={t('finance.newReceipt')}>
        <form noValidate onSubmit={(e) => {
          e.preventDefault();
          if (!recForm.receivedFrom.trim()) {
            notify('error', i18n.t('ui.receivedFromNameIsRequired'));
            return;
          }
          const recAmountError = validatePositiveAmount(recForm.amount, i18n.t('ui.labelReceiptAmount'));
          if (recAmountError) {
            notify('error', recAmountError);
            return;
          }
          const amtPaise = toPaise(recForm.amount);
          const today = new Date().toISOString().slice(0, 10);
          const selectedShg = shgs.find((s) => s.id === recForm.shgId);
          const txId = uid('tx');
          const cashBankHead = recForm.mode === 'cash' ? `ah_${currentOrg.id}_1001` : `ah_${currentOrg.id}_1002`;
          const rec: OtherReceipt = { id: uid('or'), organizationId: currentOrg.id, clusterId: selectedShg?.clusterId, shgId: selectedShg?.id, category: recForm.category, receivedFrom: recForm.receivedFrom, amountPaise: amtPaise, receiptDate: today, paymentMode: recForm.mode, description: recForm.description, status: 'posted', transactionId: txId };
          const savedRec = guardedMutateDb(
            'expenses',
            'create',
            (prev) => ({
              ...prev,
              otherReceipts: [rec, ...prev.otherReceipts],
              transactions: [
                {
                  id: txId, organizationId: currentOrg.id, clusterId: selectedShg?.clusterId, shgId: selectedShg?.id,
                  voucherNumber: `REC-${today.slice(2, 4)}${today.slice(5, 7)}-${String(prev.transactions.length + 1).padStart(3, '0')}`,
                  transactionDate: today, financialYear: '2026-27', type: 'other_receipt', paymentMode: recForm.mode,
                  amountPaise: amtPaise, narration: `${recForm.category}: ${recForm.description || recForm.receivedFrom}`, status: 'posted',
                  entries: [
                    { id: uid('le'), transactionId: txId, organizationId: currentOrg.id, clusterId: selectedShg?.clusterId, shgId: selectedShg?.id, accountHeadId: cashBankHead, debitPaise: amtPaise, creditPaise: 0, description: recForm.receivedFrom, postingDate: today },
                    { id: uid('le'), transactionId: txId, organizationId: currentOrg.id, clusterId: selectedShg?.clusterId, shgId: selectedShg?.id, accountHeadId: `ah_${currentOrg.id}_4002`, debitPaise: 0, creditPaise: amtPaise, description: recForm.description || recForm.category, postingDate: today },
                  ],
                  createdByUserId: currentUser?.id || 'sys', createdByName: currentUser?.name || 'System',
                  approvedByUserId: currentUser?.id || 'sys', approvedByName: currentUser?.name || 'Auto-posted',
                  createdAt: new Date().toISOString(), postedAt: new Date().toISOString(),
                },
                ...prev.transactions,
              ],
            }),
            { action: 'RECEIPT_ADDED', resource: 'expenses', entityId: rec.id, details: `Added receipt ${rec.category} (${formatCurrency(rec.amountPaise, 'en')}) & posted ledger` },
            { targetClusterId: selectedShg?.clusterId, targetShgId: selectedShg?.id, amountPaise: amtPaise }
          );
          if (!savedRec) return;
          notify('success', i18n.t('ui.otherReceiptRecordedAndPostedToLedger')); setRecModal(false);
        }} className="space-y-3">
          <FormField label={i18n.t('ui.shgOptional')}>
            <select className={inputCls} value={recForm.shgId} onChange={(e) => setRecForm({ ...recForm, shgId: e.target.value })}>
              <option value="">{i18n.t('ui.organizationLevel')}</option>
              {shgs.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.nameEn}</option>)}
            </select>
          </FormField>
          <FormField label={i18n.t('ui.category')}><select className={inputCls} value={recForm.category} onChange={(e) => setRecForm({ ...recForm, category: e.target.value as OtherReceipt['category'] })}><option value="admission_fee">{i18n.t('ui.admissionFee')}</option><option value="late_fine">{i18n.t('ui.lateFine')}</option><option value="grant">{i18n.t('ui.grant')}</option><option value="donation">{i18n.t('ui.donation')}</option><option value="misc">{i18n.t('ui.misc')}</option></select></FormField>
          <FormField label={i18n.t('ui.receivedFrom')} required><input className={inputCls} value={recForm.receivedFrom} onChange={(e) => setRecForm({ ...recForm, receivedFrom: e.target.value })} required /></FormField>
          <FormField label={i18n.t('ui.amounteea8')} required><input type="number" className={inputCls} value={recForm.amount} onChange={(e) => setRecForm({ ...recForm, amount: e.target.value })} required /></FormField>
          <FormField label={i18n.t('ui.description')}><input className={inputCls} value={recForm.description} onChange={(e) => setRecForm({ ...recForm, description: e.target.value })} /></FormField>
          <div className="flex justify-end gap-2"><Button variant="outline" type="button" onClick={() => setRecModal(false)}>{t('app.cancel')}</Button><Button type="submit">{t('app.save')}</Button></div>
        </form>
      </Modal>
    </div>
  );
};

export const DividendsPage: React.FC = () => {
  const { db, currentOrg, currentMembership, can, mutateDb, guardedMutateDb, notify, language } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('dividends', 'view');
  const createPerm = can('dividends', 'create');
  const [open, setOpen] = useState(false);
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
  const [form, setForm] = useState({ shgId: '', surplus: '15000', percent: '60', fy: '2026-27' });

  if (!currentOrg || !viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;
  const dividends = db.dividends.filter(
    (d) =>
      d.organizationId === currentOrg.id &&
      canAccessScopeRecord(viewPerm.scope, currentMembership, d, { shgs: db.shgs, members: db.members })
  );

  // Available distributable surplus for the selected FY: Reserve
  // Fund (3001) balance + cumulative P&L surplus to FY end, from
  // posted vouchers. Dividend payouts already debit the reserve, so
  // past distributions are already reflected. The free-typed
  // surplus/distributed amount can never exceed this cap.
  const fyEndDate = (() => {
    const startYear = Number(form.fy.slice(0, 4));
    return Number.isFinite(startYear) ? `${startYear + 1}-03-31` : '2027-03-31';
  })();
  const availableSurplusPaise = (() => {
    const statements = deriveFinancialStatements(
      db.accountHeads.filter((a) => a.organizationId === currentOrg.id),
      db.transactions.filter((tx) => tx.organizationId === currentOrg.id),
      { toDate: fyEndDate }
    );
    const reservePaise =
      statements.balanceSheet.equity.find((line) => line.code === '3001')?.amountPaise || 0;
    const plSurplusPaise =
      statements.balanceSheet.equity.find((line) => line.code === '3999')?.amountPaise || 0;
    return Math.max(0, reservePaise + plSurplusPaise);
  })();

  const handleCompute = (e: React.FormEvent) => {
    e.preventDefault();
    const shgId = form.shgId || shgs[0]?.id;
    if (!shgId) {
      notify('error', i18n.t('ui.selectAnShgForTheDividendDistribution'));
      return;
    }
    const surplusError = validatePositiveAmount(form.surplus, i18n.t('ui.labelSurplusAmount'));
    if (surplusError) {
      notify('error', surplusError);
      return;
    }
    const percent = parseNumericInput(form.percent);
    if (percent === null || percent <= 0 || percent > 100) {
      notify('error', i18n.t('ui.distributionPercentMustBeGreaterThan0AndAtMost100'));
      return;
    }
    // Surplus must be backed by actual reserve + P&L surplus.
    if (toPaise(form.surplus) > availableSurplusPaise) {
      notify(
        'error',
        `Surplus ${formatCurrency(toPaise(form.surplus), language)} exceeds the available distributable surplus ${formatCurrency(availableSurplusPaise, language)} (Reserve Fund + P&L surplus to ${fyEndDate}). Enter an amount within the available surplus.`
      );
      return;
    }
    if (db.dividends.some((d) => d.organizationId === currentOrg.id && d.shgId === shgId && d.financialYear === form.fy)) {
      notify('error', i18n.t('ui.dividendAlreadyDistributed', { fy: form.fy }));
      return;
    }
    // Active members only; basis is each member's savings balance
    // (opening + posted savings entries), falling back to an equal
    // split when no member has a positive balance.
    const shgMembers = db.members.filter((m) => m.shgId === shgId && m.status === 'active');
    if (shgMembers.length === 0) {
      notify('error', i18n.t('ui.thisShgHasNoActiveMembersToReceiveADividend'));
      return;
    }
    const savingsBalancePaise = (memberId: string, openingPaise: number) =>
      openingPaise +
      db.savingsEntries
        .filter((se) => se.memberId === memberId && se.status === 'posted')
        .reduce((sum, se) => sum + (se.entryType === 'withdrawal' ? -se.amountPaise : se.amountPaise), 0);
    const balances = shgMembers.map((m) => savingsBalancePaise(m.id, m.openingSavingsPaise));
    const totalSurplusPaise = toPaise(form.surplus);
    const totalDistributedPaise = Math.round((totalSurplusPaise * percent) / 100);
    if (!Number.isFinite(totalDistributedPaise) || totalDistributedPaise > availableSurplusPaise) {
      notify('error', i18n.t('ui.distributedExceedsSurplus', { amount: formatCurrency(availableSurplusPaise, language) }));
      return;
    }
    if (totalDistributedPaise <= 0) {
      notify('error', i18n.t('ui.distributedAmountWorksOutToZeroIncreaseTheSudfc667'));
      return;
    }
    // Retained reserve can never go negative (percent is capped at 100).
    const retainedReservePaise = totalSurplusPaise - totalDistributedPaise;
    if (retainedReservePaise < 0) {
      notify('error', i18n.t('ui.distributionExceedsSurplus'));
      return;
    }
    // Largest-remainder split: payouts sum EXACTLY to the distributed total.
    const payoutAmounts = allocateByLargestRemainder(
      totalDistributedPaise,
      balances.map((b) => Math.max(0, b))
    );

    const shgObj = shgs.find((s) => s.id === shgId);
    const today = new Date().toISOString().slice(0, 10);
    const txId = uid('tx');
    const div: DividendDistribution = {
      id: uid('div'), organizationId: currentOrg.id, clusterId: shgObj?.clusterId, shgId, financialYear: form.fy,
      distributionDate: today, totalSurplusPaise,
      distributionPercent: percent, totalDistributedPaise, memberCount: shgMembers.length,
      status: 'distributed',
      notes: `Savings-balance basis; retained reserve ${formatCurrency(retainedReservePaise, 'en')}`,
      payouts: shgMembers.map((m, i) => ({ memberId: m.id, memberName: m.fullNameEn, savingsPaise: balances[i], dividendPaise: payoutAmounts[i] })),
    };
    const savedDiv = guardedMutateDb(
      'dividends',
      'create',
      (prev) => ({
        ...prev,
        dividends: [div, ...prev.dividends],
        transactions: [
          {
            id: txId, organizationId: currentOrg.id, clusterId: shgObj?.clusterId, shgId,
            voucherNumber: `DIV-${today.slice(2, 4)}${today.slice(5, 7)}-${String(prev.transactions.length + 1).padStart(3, '0')}`,
            transactionDate: today, financialYear: form.fy, type: 'dividend_payout', paymentMode: 'bank',
            amountPaise: totalDistributedPaise, narration: `Dividend distribution FY ${form.fy} (${shgObj?.nameEn || shgId})`, status: 'posted',
            entries: [
              { id: uid('le'), transactionId: txId, organizationId: currentOrg.id, clusterId: shgObj?.clusterId, shgId, accountHeadId: `ah_${currentOrg.id}_3001`, debitPaise: totalDistributedPaise, creditPaise: 0, description: `Dividend ${form.fy}`, postingDate: today },
              { id: uid('le'), transactionId: txId, organizationId: currentOrg.id, clusterId: shgObj?.clusterId, shgId, accountHeadId: `ah_${currentOrg.id}_1002`, debitPaise: 0, creditPaise: totalDistributedPaise, description: `Dividend payout ${form.fy}`, postingDate: today },
            ],
            createdByUserId: 'sys', createdByName: 'System', approvedByUserId: 'sys', approvedByName: 'Auto-posted',
            createdAt: new Date().toISOString(), postedAt: new Date().toISOString(),
          },
          ...prev.transactions,
        ],
      }),
      { action: 'DIVIDEND_DISTRIBUTED', resource: 'dividends', entityId: div.id, details: `Distributed ${formatCurrency(totalDistributedPaise, 'en')} across ${shgMembers.length} members & posted ledger` },
      { targetClusterId: shgObj?.clusterId, targetShgId: shgId, amountPaise: totalDistributedPaise }
    );
    if (!savedDiv) return;
    notify('success', i18n.t('ui.dividendDistributed', { amount: formatCurrency(totalDistributedPaise, language), count: shgMembers.length }));
    setOpen(false);
  };

  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.dividends')} subtitle={i18n.t('ui.annualSurplusDistributionAcrossShgMembers')} actions={createPerm.allowed && <Button size="sm" onClick={() => setOpen(true)}><Plus className="w-3.5 h-3.5" /> {t('finance.newDividend')}</Button>} />
      <div className="space-y-3">
        {dividends.map((d) => {
          const shg = shgs.find((s) => s.id === d.shgId);
          return (
            <Card key={d.id} title={`${shg ? (language === 'mr' ? shg.nameMr : shg.nameEn) : d.shgId} — FY ${d.financialYear}`} subtitle={i18n.t('ui.distributedOn', { date: formatDate(d.distributionDate, language), percent: d.distributionPercent })} action={<StatusBadge status={d.status} />}>
              <div className="grid grid-cols-3 gap-4 text-xs mb-3">
                <div><span className="text-slate-500">{i18n.t('ui.surplusPool')}</span> <strong className="text-navy-900">{formatCurrency(d.totalSurplusPaise, language)}</strong></div>
                <div><span className="text-slate-500">{i18n.t('ui.totalDistributed')}</span> <strong className="text-emerald-700">{formatCurrency(d.totalDistributedPaise, language)}</strong></div>
                <div><span className="text-slate-500">{i18n.t('ui.members')}</span> <strong>{d.memberCount}</strong></div>
              </div>
              <div className="flex flex-wrap gap-2">
                {d.payouts.map((p) => (
                  <Badge key={p.memberId} tone="navy">{p.memberName}: {formatCurrency(p.dividendPaise, language)}</Badge>
                ))}
              </div>
            </Card>
          );
        })}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title={t('finance.newDividend')}>
        <form onSubmit={handleCompute} className="space-y-3" noValidate>
          <FormField label={i18n.t('ui.shg')}><select className={inputCls} value={form.shgId || shgs[0]?.id || ''} onChange={(e) => setForm({ ...form, shgId: e.target.value })}>{shgs.map((s) => <option key={s.id} value={s.id}>{language === 'mr' ? s.nameMr : s.nameEn}</option>)}</select></FormField>
          <div className="grid grid-cols-3 gap-3">
            <FormField label={i18n.t('ui.financialYear')}>
              <select className={inputCls} value={form.fy} onChange={(e) => setForm({ ...form, fy: e.target.value })}>
                <option value="2026-27">2026-27</option>
                <option value="2025-26">2025-26</option>
                <option value="2027-28">2027-28</option>
              </select>
            </FormField>
            <FormField label={i18n.t('ui.surplusAmount')} required><input type="number" step="0.01" className={inputCls} value={form.surplus} onChange={(e) => setForm({ ...form, surplus: e.target.value })} /></FormField>
            <FormField label={i18n.t('ui.distribute')} required><input type="number" step="0.01" className={inputCls} value={form.percent} onChange={(e) => setForm({ ...form, percent: e.target.value })} /></FormField>
          </div>
          <div className="p-3 rounded-lg bg-navy-50 border border-navy-200 text-xs text-navy-900">
            Available distributable surplus for FY {form.fy}:{' '}
            <strong className="tabular-nums">{formatCurrency(availableSurplusPaise, language)}</strong>{' '}
            (Reserve Fund + P&L surplus to {fyEndDate}, after past distributions). The surplus entered cannot exceed this.
          </div>
          <p className="text-[11px] text-slate-500">Paid to active members in proportion to savings balance; payouts sum exactly to the distributed total. One distribution per SHG per financial year.</p>
          <div className="flex justify-end gap-2"><Button variant="outline" type="button" onClick={() => setOpen(false)}>{t('app.cancel')}</Button><Button type="submit">{t('app.save')}</Button></div>
        </form>
      </Modal>
    </div>
  );
};
