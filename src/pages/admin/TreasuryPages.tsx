import React, { useMemo, useState } from 'react';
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
import { calculateFdMaturityPaise } from '../../domain/accounting';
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
  const { db, currentOrg, can, mutateDb, notify, language } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('banking', 'view');
  const createPerm = can('banking', 'create');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ accountName: '', bankName: '', branch: '', accountNumber: '', ifscCode: '', openingBalance: '0', accountType: 'savings' as 'savings' | 'current' });

  if (!currentOrg || !viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;
  const accounts = db.bankAccounts.filter((b) => b.organizationId === currentOrg.id);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.accountName.trim() || !form.bankName.trim()) {
      notify('error', 'Account name and bank name are required.');
      return;
    }
    const accountDigits = form.accountNumber.replace(/[\s-]/g, '');
    if (!/^\d{9,18}$/.test(accountDigits)) {
      notify('error', 'Bank account number must be 9 to 18 digits.');
      return;
    }
    if (accounts.some((b) => b.accountNumber.replace(/[\s-]/g, '') === accountDigits)) {
      notify('error', `Bank account ${maskAccountNumber(accountDigits)} already exists in this organization.`);
      return;
    }
    if (!isValidIfsc(form.ifscCode)) {
      notify('error', 'IFSC code must match the format ABCD0123456 (4 letters, 0, then 6 letters/digits).');
      return;
    }
    const balanceError = validateNonNegativeAmount(form.openingBalance, 'Opening balance');
    if (balanceError) {
      notify('error', balanceError);
      return;
    }
    const bal = toPaise(form.openingBalance);
    mutateDb(
      (prev) => ({
        ...prev,
        bankAccounts: [
          ...prev.bankAccounts,
          { id: uid('bk'), organizationId: currentOrg.id, accountName: form.accountName, bankName: form.bankName, branch: form.branch, accountNumber: accountDigits, ifscCode: form.ifscCode.toUpperCase(), accountType: form.accountType, openingBalancePaise: bal, currentBalancePaise: bal, status: 'active' },
        ],
      }),
      { action: 'BANK_ADDED', resource: 'banking', details: `Added bank account ${form.bankName} (${maskAccountNumber(accountDigits)})` }
    );
    notify('success', 'Bank account added.');
    setOpen(false);
  };

  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.banking')} subtitle="Tenant-scoped bank accounts for federation, clusters, and SHGs." actions={createPerm.allowed && <Button size="sm" onClick={() => setOpen(true)}><Plus className="w-3.5 h-3.5" /> {t('finance.newBank')}</Button>} />
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {accounts.map((b) => (
          <Card key={b.id}>
            <div className="flex items-start justify-between">
              <div>
                <p className="font-semibold text-navy-900 text-sm">{b.accountName}</p>
                <p className="text-xs text-slate-500">{b.bankName} • {b.branch}</p>
              </div>
              <StatusBadge status={b.status} />
            </div>
            <p className="font-mono text-xs text-slate-600 mt-3">A/c: {maskAccountNumber(b.accountNumber)} | IFSC: {b.ifscCode}</p>
            <p className="text-2xl font-bold text-navy-900 mt-2 tabular-nums">{formatCurrency(b.currentBalancePaise, language)}</p>
          </Card>
        ))}
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title={t('finance.newBank')}>
        <form onSubmit={handleAdd} className="space-y-3" noValidate>
          <FormField label="Account Name" required><input className={inputCls} value={form.accountName} onChange={(e) => setForm({ ...form, accountName: e.target.value })} required /></FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Bank Name" required><input className={inputCls} value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} required /></FormField>
            <FormField label="Branch"><input className={inputCls} value={form.branch} onChange={(e) => setForm({ ...form, branch: e.target.value })} /></FormField>
            <FormField label="Account Number" required><input className={inputCls} value={form.accountNumber} onChange={(e) => setForm({ ...form, accountNumber: e.target.value })} required /></FormField>
            <FormField label="IFSC Code" required><input className={inputCls} value={form.ifscCode} onChange={(e) => setForm({ ...form, ifscCode: e.target.value })} required /></FormField>
            <FormField label="Opening Balance (₹)"><input type="number" className={inputCls} value={form.openingBalance} onChange={(e) => setForm({ ...form, openingBalance: e.target.value })} /></FormField>
            <FormField label="Type"><select className={inputCls} value={form.accountType} onChange={(e) => setForm({ ...form, accountType: e.target.value as 'savings' | 'current' })}><option value="savings">Savings</option><option value="current">Current</option></select></FormField>
          </div>
          <div className="flex justify-end gap-2 pt-2"><Button variant="outline" type="button" onClick={() => setOpen(false)}>{t('app.cancel')}</Button><Button type="submit">{t('app.save')}</Button></div>
        </form>
      </Modal>
    </div>
  );
};

export const FixedDepositsPage: React.FC = () => {
  const { db, currentOrg, can, mutateDb, notify, language } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('fixed_deposits', 'view');
  const createPerm = can('fixed_deposits', 'create');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ shgId: '', bankName: '', fdNumber: '', principal: '25000', rate: '7.25', startDate: '2026-12-27', maturityDate: '2027-12-27' });

  if (!currentOrg || !viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;
  const shgs = db.shgs.filter((s) => s.organizationId === currentOrg.id);
  const fds = db.fixedDeposits.filter((f) => f.organizationId === currentOrg.id);
  const previewMaturity = calculateFdMaturityPaise(toPaise(form.principal), Number(form.rate), form.startDate, form.maturityDate);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.bankName.trim() || !form.fdNumber.trim()) {
      notify('error', 'Bank name and FD number are required.');
      return;
    }
    if (fds.some((f) => f.fdNumber.trim().toLowerCase() === form.fdNumber.trim().toLowerCase())) {
      notify('error', `FD number "${form.fdNumber.trim()}" already exists in this organization.`);
      return;
    }
    const principalError = validatePositiveAmount(form.principal, 'FD principal');
    if (principalError) {
      notify('error', principalError);
      return;
    }
    const rateError = validatePercentRange(form.rate, 'FD interest rate', 0, 20);
    if (rateError) {
      notify('error', rateError);
      return;
    }
    if (!form.startDate || !form.maturityDate || form.maturityDate <= form.startDate) {
      notify('error', 'Maturity date must be after the start date.');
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
    mutateDb(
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
      { action: 'FD_OPENED', resource: 'fixed_deposits', entityId: fd.id, details: `Opened FD ${fd.fdNumber} (${formatCurrency(fd.principalPaise, 'en')}) & posted ledger` }
    );
    notify('success', 'Fixed deposit recorded and posted to double-entry ledger.');
    setOpen(false);
  };

  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.fixedDeposits')} subtitle="Term deposit portfolio with quarterly compounding maturity calculation." actions={createPerm.allowed && <Button size="sm" onClick={() => setOpen(true)}><Plus className="w-3.5 h-3.5" /> {t('finance.newFd')}</Button>} />
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-navy-50 text-navy-800 border-b border-surface-border">
              <tr><th className="px-3 py-2.5">FD Number</th><th className="px-3 py-2.5">Bank</th><th className="px-3 py-2.5">Principal</th><th className="px-3 py-2.5">Rate</th><th className="px-3 py-2.5">{t('finance.maturityDate')}</th><th className="px-3 py-2.5">{t('finance.maturityAmount')}</th><th className="px-3 py-2.5">{t('app.status')}</th></tr>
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
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Bank Name" required><input className={inputCls} value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} required /></FormField>
            <FormField label="FD Number" required><input className={inputCls} value={form.fdNumber} onChange={(e) => setForm({ ...form, fdNumber: e.target.value })} required /></FormField>
            <FormField label="Principal (₹)" required><input type="number" className={inputCls} value={form.principal} onChange={(e) => setForm({ ...form, principal: e.target.value })} required /></FormField>
            <FormField label="Interest Rate (%)"><input type="number" step="0.1" className={inputCls} value={form.rate} onChange={(e) => setForm({ ...form, rate: e.target.value })} /></FormField>
            <FormField label="Start Date"><input type="date" className={inputCls} value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></FormField>
            <FormField label="Maturity Date"><input type="date" className={inputCls} value={form.maturityDate} onChange={(e) => setForm({ ...form, maturityDate: e.target.value })} /></FormField>
          </div>
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 flex justify-between text-sm"><span>Projected Maturity Value:</span><strong className="text-emerald-900 tabular-nums">{formatCurrency(previewMaturity, language)}</strong></div>
          <div className="flex justify-end gap-2"><Button variant="outline" type="button" onClick={() => setOpen(false)}>{t('app.cancel')}</Button><Button type="submit">{t('app.save')}</Button></div>
        </form>
      </Modal>
    </div>
  );
};

export const ExpensesReceiptsPage: React.FC = () => {
  const { db, currentOrg, can, mutateDb, notify, language, currentUser } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('expenses', 'view');
  const createPerm = can('expenses', 'create');
  const [tab, setTab] = useState('expenses');
  const [expModal, setExpModal] = useState(false);
  const [recModal, setRecModal] = useState(false);
  const [expForm, setExpForm] = useState({ shgId: '', category: 'Stationery', vendorName: '', amount: '', description: '', mode: 'cash' as 'cash' | 'bank' | 'upi' });
  const [recForm, setRecForm] = useState({ shgId: '', category: 'admission_fee' as OtherReceipt['category'], receivedFrom: '', amount: '', description: '', mode: 'cash' as 'cash' | 'bank' | 'upi' });

  if (!currentOrg || !viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;
  const shgs = db.shgs.filter((s) => s.organizationId === currentOrg.id);
  const expenses = db.expenses.filter((e) => e.organizationId === currentOrg.id);
  const receipts = db.otherReceipts.filter((r) => r.organizationId === currentOrg.id);

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('nav.expenses')}
        subtitle="Track administrative expenses, grants, admission fees, and late fines."
        actions={
          createPerm.allowed && (
            <>
              <Button size="sm" variant="outline" onClick={() => setRecModal(true)}><Plus className="w-3.5 h-3.5" /> {t('finance.newReceipt')}</Button>
              <Button size="sm" onClick={() => setExpModal(true)}><Plus className="w-3.5 h-3.5" /> {t('finance.newExpense')}</Button>
            </>
          )
        }
      />
      <Tabs activeId={tab} onChange={setTab} tabs={[{ id: 'expenses', label: 'Expenses', count: expenses.length }, { id: 'receipts', label: 'Other Receipts', count: receipts.length }]} />
      <Card>
        <div className="overflow-x-auto">
          {tab === 'expenses' ? (
            <table className="w-full text-xs text-left">
              <thead className="bg-navy-50 text-navy-800 border-b border-surface-border"><tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Category</th><th className="px-3 py-2">Vendor</th><th className="px-3 py-2">Description</th><th className="px-3 py-2 text-right">Amount</th><th className="px-3 py-2">Status</th></tr></thead>
              <tbody className="divide-y divide-surface-border">
                {expenses.map((e) => <tr key={e.id}><td className="px-3 py-2.5">{formatDate(e.expenseDate, language)}</td><td className="px-3 py-2.5 font-medium">{e.category}</td><td className="px-3 py-2.5">{e.vendorName}</td><td className="px-3 py-2.5">{e.description}</td><td className="px-3 py-2.5 text-right font-semibold text-rose-700 tabular-nums">{formatCurrency(e.amountPaise, language)}</td><td className="px-3 py-2.5"><StatusBadge status={e.status} /></td></tr>)}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-xs text-left">
              <thead className="bg-navy-50 text-navy-800 border-b border-surface-border"><tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Category</th><th className="px-3 py-2">Received From</th><th className="px-3 py-2">Description</th><th className="px-3 py-2 text-right">Amount</th><th className="px-3 py-2">Status</th></tr></thead>
              <tbody className="divide-y divide-surface-border">
                {receipts.map((r) => <tr key={r.id}><td className="px-3 py-2.5">{formatDate(r.receiptDate, language)}</td><td className="px-3 py-2.5"><Badge tone="blue">{r.category.replace(/_/g, ' ')}</Badge></td><td className="px-3 py-2.5">{r.receivedFrom}</td><td className="px-3 py-2.5">{r.description}</td><td className="px-3 py-2.5 text-right font-semibold text-emerald-700 tabular-nums">{formatCurrency(r.amountPaise, language)}</td><td className="px-3 py-2.5"><StatusBadge status={r.status} /></td></tr>)}
              </tbody>
            </table>
          )}
        </div>
      </Card>

      <Modal open={expModal} onClose={() => setExpModal(false)} title={t('finance.newExpense')}>
        <form noValidate onSubmit={(e) => {
          e.preventDefault();
          if (!expForm.category.trim() || !expForm.vendorName.trim()) {
            notify('error', 'Expense category and vendor name are required.');
            return;
          }
          const expAmountError = validatePositiveAmount(expForm.amount, 'Expense amount');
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
          mutateDb(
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
            { action: 'EXPENSE_ADDED', resource: 'expenses', entityId: exp.id, details: `Added expense ${exp.category} (${formatCurrency(exp.amountPaise, 'en')}) & posted ledger` }
          );
          notify('success', 'Expense recorded and posted to ledger.'); setExpModal(false);
        }} className="space-y-3">
          <FormField label="SHG (Optional)">
            <select className={inputCls} value={expForm.shgId} onChange={(e) => setExpForm({ ...expForm, shgId: e.target.value })}>
              <option value="">Organization-level</option>
              {shgs.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.nameEn}</option>)}
            </select>
          </FormField>
          <FormField label="Category" required><input className={inputCls} value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })} required /></FormField>
          <FormField label="Vendor Name" required><input className={inputCls} value={expForm.vendorName} onChange={(e) => setExpForm({ ...expForm, vendorName: e.target.value })} required /></FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Amount (₹)" required><input type="number" className={inputCls} value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })} required /></FormField>
            <FormField label="Mode"><select className={inputCls} value={expForm.mode} onChange={(e) => setExpForm({ ...expForm, mode: e.target.value as 'cash' | 'bank' | 'upi' })}><option value="cash">Cash</option><option value="bank">Bank</option><option value="upi">UPI</option></select></FormField>
          </div>
          <FormField label="Description"><input className={inputCls} value={expForm.description} onChange={(e) => setExpForm({ ...expForm, description: e.target.value })} /></FormField>
          <div className="flex justify-end gap-2"><Button variant="outline" type="button" onClick={() => setExpModal(false)}>{t('app.cancel')}</Button><Button type="submit">{t('app.save')}</Button></div>
        </form>
      </Modal>

      <Modal open={recModal} onClose={() => setRecModal(false)} title={t('finance.newReceipt')}>
        <form noValidate onSubmit={(e) => {
          e.preventDefault();
          if (!recForm.receivedFrom.trim()) {
            notify('error', 'Received-from name is required.');
            return;
          }
          const recAmountError = validatePositiveAmount(recForm.amount, 'Receipt amount');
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
          mutateDb(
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
            { action: 'RECEIPT_ADDED', resource: 'expenses', entityId: rec.id, details: `Added receipt ${rec.category} (${formatCurrency(rec.amountPaise, 'en')}) & posted ledger` }
          );
          notify('success', 'Other receipt recorded and posted to ledger.'); setRecModal(false);
        }} className="space-y-3">
          <FormField label="SHG (Optional)">
            <select className={inputCls} value={recForm.shgId} onChange={(e) => setRecForm({ ...recForm, shgId: e.target.value })}>
              <option value="">Organization-level</option>
              {shgs.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.nameEn}</option>)}
            </select>
          </FormField>
          <FormField label="Category"><select className={inputCls} value={recForm.category} onChange={(e) => setRecForm({ ...recForm, category: e.target.value as OtherReceipt['category'] })}><option value="admission_fee">Admission Fee</option><option value="late_fine">Late Fine</option><option value="grant">Grant</option><option value="donation">Donation</option><option value="misc">Misc</option></select></FormField>
          <FormField label="Received From" required><input className={inputCls} value={recForm.receivedFrom} onChange={(e) => setRecForm({ ...recForm, receivedFrom: e.target.value })} required /></FormField>
          <FormField label="Amount (₹)" required><input type="number" className={inputCls} value={recForm.amount} onChange={(e) => setRecForm({ ...recForm, amount: e.target.value })} required /></FormField>
          <FormField label="Description"><input className={inputCls} value={recForm.description} onChange={(e) => setRecForm({ ...recForm, description: e.target.value })} /></FormField>
          <div className="flex justify-end gap-2"><Button variant="outline" type="button" onClick={() => setRecModal(false)}>{t('app.cancel')}</Button><Button type="submit">{t('app.save')}</Button></div>
        </form>
      </Modal>
    </div>
  );
};

export const DividendsPage: React.FC = () => {
  const { db, currentOrg, can, mutateDb, notify, language } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('dividends', 'view');
  const createPerm = can('dividends', 'create');
  const [open, setOpen] = useState(false);
  const shgs = useMemo(() => (currentOrg ? db.shgs.filter((s) => s.organizationId === currentOrg.id) : []), [db.shgs, currentOrg]);
  const [form, setForm] = useState({ shgId: '', surplus: '15000', percent: '60', fy: '2026-27' });

  if (!currentOrg || !viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;
  const dividends = db.dividends.filter((d) => d.organizationId === currentOrg.id);

  const handleCompute = (e: React.FormEvent) => {
    e.preventDefault();
    const shgId = form.shgId || shgs[0]?.id;
    if (!shgId) {
      notify('error', 'Select an SHG for the dividend distribution.');
      return;
    }
    const surplusError = validatePositiveAmount(form.surplus, 'Surplus amount');
    if (surplusError) {
      notify('error', surplusError);
      return;
    }
    const percent = parseNumericInput(form.percent);
    if (percent === null || percent <= 0 || percent > 100) {
      notify('error', 'Distribution percent must be greater than 0 and at most 100.');
      return;
    }
    if (dividends.some((d) => d.shgId === shgId && d.financialYear === form.fy)) {
      notify('error', `Dividend for this SHG in FY ${form.fy} has already been distributed. Repeat distribution is blocked.`);
      return;
    }
    // Active members only; basis is each member's savings balance
    // (opening + posted savings entries), falling back to an equal
    // split when no member has a positive balance.
    const shgMembers = db.members.filter((m) => m.shgId === shgId && m.status === 'active');
    if (shgMembers.length === 0) {
      notify('error', 'This SHG has no active members to receive a dividend.');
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
    if (totalDistributedPaise <= 0) {
      notify('error', 'Distributed amount works out to zero. Increase the surplus or percent.');
      return;
    }
    // Retained reserve can never go negative (percent is capped at 100).
    const retainedReservePaise = totalSurplusPaise - totalDistributedPaise;
    if (retainedReservePaise < 0) {
      notify('error', 'Distribution exceeds the surplus; retained reserve cannot be negative.');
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
    mutateDb(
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
      { action: 'DIVIDEND_DISTRIBUTED', resource: 'dividends', entityId: div.id, details: `Distributed ${formatCurrency(totalDistributedPaise, 'en')} across ${shgMembers.length} members & posted ledger` }
    );
    notify('success', `Dividend of ${formatCurrency(totalDistributedPaise, language)} distributed to ${shgMembers.length} active members (payouts sum exactly to the total) and posted to ledger.`);
    setOpen(false);
  };

  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.dividends')} subtitle="Annual surplus distribution across SHG members." actions={createPerm.allowed && <Button size="sm" onClick={() => setOpen(true)}><Plus className="w-3.5 h-3.5" /> {t('finance.newDividend')}</Button>} />
      <div className="space-y-3">
        {dividends.map((d) => {
          const shg = shgs.find((s) => s.id === d.shgId);
          return (
            <Card key={d.id} title={`${shg ? (language === 'mr' ? shg.nameMr : shg.nameEn) : d.shgId} — FY ${d.financialYear}`} subtitle={`Distributed ${formatDate(d.distributionDate, language)} • ${d.distributionPercent}% of surplus`} action={<StatusBadge status={d.status} />}>
              <div className="grid grid-cols-3 gap-4 text-xs mb-3">
                <div><span className="text-slate-500">Surplus Pool:</span> <strong className="text-navy-900">{formatCurrency(d.totalSurplusPaise, language)}</strong></div>
                <div><span className="text-slate-500">Total Distributed:</span> <strong className="text-emerald-700">{formatCurrency(d.totalDistributedPaise, language)}</strong></div>
                <div><span className="text-slate-500">Members:</span> <strong>{d.memberCount}</strong></div>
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
          <FormField label="SHG"><select className={inputCls} value={form.shgId || shgs[0]?.id || ''} onChange={(e) => setForm({ ...form, shgId: e.target.value })}>{shgs.map((s) => <option key={s.id} value={s.id}>{language === 'mr' ? s.nameMr : s.nameEn}</option>)}</select></FormField>
          <div className="grid grid-cols-3 gap-3">
            <FormField label="Financial Year">
              <select className={inputCls} value={form.fy} onChange={(e) => setForm({ ...form, fy: e.target.value })}>
                <option value="2026-27">2026-27</option>
                <option value="2025-26">2025-26</option>
                <option value="2027-28">2027-28</option>
              </select>
            </FormField>
            <FormField label="Surplus Amount (₹)" required><input type="number" step="0.01" className={inputCls} value={form.surplus} onChange={(e) => setForm({ ...form, surplus: e.target.value })} /></FormField>
            <FormField label="Distribute (%)" required><input type="number" step="0.01" className={inputCls} value={form.percent} onChange={(e) => setForm({ ...form, percent: e.target.value })} /></FormField>
          </div>
          <p className="text-[11px] text-slate-500">Paid to active members in proportion to savings balance; payouts sum exactly to the distributed total. One distribution per SHG per financial year.</p>
          <div className="flex justify-end gap-2"><Button variant="outline" type="button" onClick={() => setOpen(false)}>{t('app.cancel')}</Button><Button type="submit">{t('app.save')}</Button></div>
        </form>
      </Modal>
    </div>
  );
};
