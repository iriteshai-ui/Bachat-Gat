import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ColumnDef } from '@tanstack/react-table';
import { CheckCircle2, Download, Plus, RotateCcw } from 'lucide-react';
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
import { DataTable } from '../../components/ui/DataTable';
import { validateDoubleEntry } from '../../domain/accounting';
import { formatCurrency, formatDate, toPaise, uid } from '../../domain/money';
import { exportToCsv } from '../../services/exportUtils';
import type { AccountCategory, AccountHead, FinancialTransaction } from '../../domain/types';

export const TransactionsPage: React.FC = () => {
  const { db, currentOrg, can, mutateDb, notify, language, currentUser } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('transactions', 'view');
  const createPerm = can('transactions', 'create');
  const reversePerm = can('transactions', 'reverse_transaction');
  const approvePerm = can('transactions', 'approve');
  const configPerm = can('customization', 'configure');

  const [tab, setTab] = useState('ledger');
  const [txModal, setTxModal] = useState(false);
  const [acctModal, setAcctModal] = useState(false);
  const [txForm, setTxForm] = useState({
    type: 'journal_adjustment' as FinancialTransaction['type'],
    paymentMode: 'journal' as FinancialTransaction['paymentMode'],
    narration: '',
    lines: [
      { accountHeadId: '', debit: '1000', credit: '0' },
      { accountHeadId: '', debit: '0', credit: '1000' },
    ],
  });
  const [acctForm, setAcctForm] = useState({ code: '', nameEn: '', nameMr: '', category: 'expense' as AccountCategory });

  const accountHeads = useMemo(
    () => (currentOrg ? db.accountHeads.filter((a) => a.organizationId === currentOrg.id) : []),
    [db.accountHeads, currentOrg]
  );

  const txs = useMemo(
    () => (currentOrg ? db.transactions.filter((tx) => tx.organizationId === currentOrg.id) : []),
    [db.transactions, currentOrg]
  );

  if (!currentOrg || !viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;

  const lineValidation = validateDoubleEntry(
    txForm.lines.map((l) => ({ debitPaise: toPaise(l.debit), creditPaise: toPaise(l.credit) }))
  );

  const handleCreateTx = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lineValidation.valid) {
      notify('error', t('validation.unbalancedEntry'));
      return;
    }
    const id = uid('tx');
    const today = new Date().toISOString().slice(0, 10);
    const vch = `VCH-${today.slice(2, 4)}${today.slice(5, 7)}-${String(txs.length + 1).padStart(3, '0')}`;
    const needsApproval = Boolean(currentOrg.makerCheckerEnabled && !approvePerm.allowed);

    const newTx: FinancialTransaction = {
      id,
      organizationId: currentOrg.id,
      voucherNumber: vch,
      transactionDate: today,
      financialYear: '2026-27',
      type: txForm.type,
      paymentMode: txForm.paymentMode,
      amountPaise: lineValidation.totalDebitPaise,
      narration: txForm.narration,
      status: needsApproval ? 'pending_approval' : 'posted',
      entries: txForm.lines.map((l, idx) => ({
        id: uid('le'),
        transactionId: id,
        organizationId: currentOrg.id,
        accountHeadId: l.accountHeadId || accountHeads[idx % accountHeads.length]?.id || '',
        debitPaise: toPaise(l.debit),
        creditPaise: toPaise(l.credit),
        description: txForm.narration,
        postingDate: today,
      })),
      createdByUserId: currentUser?.id || 'sys',
      createdByName: currentUser?.name || 'System',
      approvedByUserId: needsApproval ? undefined : currentUser?.id,
      approvedByName: needsApproval ? undefined : currentUser?.name,
      createdAt: new Date().toISOString(),
      postedAt: needsApproval ? undefined : new Date().toISOString(),
    };

    mutateDb(
      (prev) => ({
        ...prev,
        transactions: [newTx, ...prev.transactions],
        approvalRequests: needsApproval
          ? [
              {
                id: uid('apr'),
                organizationId: currentOrg.id,
                entityType: 'transaction',
                entityId: id,
                title: `Voucher ${vch} — ${formatCurrency(newTx.amountPaise, 'en')}`,
                summary: newTx.narration,
                amountPaise: newTx.amountPaise,
                requestedByUserId: newTx.createdByUserId,
                requestedByName: newTx.createdByName,
                currentStepOrder: 1,
                totalSteps: 1,
                requiredRoleCode: 'treasurer',
                status: 'pending',
                history: [{ stepOrder: 0, action: 'submitted', actorUserId: newTx.createdByUserId, actorName: newTx.createdByName, roleCode: 'maker', timestamp: new Date().toISOString() }],
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
              ...prev.approvalRequests,
            ]
          : prev.approvalRequests,
      }),
      { action: needsApproval ? 'TX_SUBMITTED' : 'TX_POSTED', resource: 'transactions', entityId: id, details: `Double-entry voucher ${vch} (${formatCurrency(newTx.amountPaise, 'en')})` }
    );

    notify('success', needsApproval ? 'Submitted for maker-checker review.' : 'Balanced double-entry voucher posted.');
    setTxModal(false);
  };

  const handleReverse = (tx: FinancialTransaction) => {
    if (!window.confirm(t('finance.reverseConfirm'))) return;
    const revId = uid('tx');
    const today = new Date().toISOString().slice(0, 10);
    const revTx: FinancialTransaction = {
      id: revId,
      organizationId: currentOrg.id,
      clusterId: tx.clusterId,
      shgId: tx.shgId,
      memberId: tx.memberId,
      voucherNumber: `REV-${tx.voucherNumber}`,
      transactionDate: today,
      financialYear: '2026-27',
      type: 'reversal',
      paymentMode: 'journal',
      amountPaise: tx.amountPaise,
      narration: `REVERSAL of ${tx.voucherNumber}: ${tx.narration}`,
      status: 'posted',
      reversesTransactionId: tx.id,
      entries: tx.entries.map((e) => ({
        ...e,
        id: uid('le'),
        transactionId: revId,
        debitPaise: e.creditPaise,
        creditPaise: e.debitPaise,
        postingDate: today,
      })),
      createdByUserId: currentUser?.id || 'sys',
      createdByName: currentUser?.name || 'System',
      approvedByUserId: currentUser?.id || 'sys',
      approvedByName: currentUser?.name || 'System',
      createdAt: new Date().toISOString(),
      postedAt: new Date().toISOString(),
    };
    mutateDb(
      (prev) => ({
        ...prev,
        transactions: [
          revTx,
          ...prev.transactions.map((x) => (x.id === tx.id ? { ...x, status: 'reversed' as const, reversedByTransactionId: revId } : x)),
        ],
      }),
      { action: 'TX_REVERSED', resource: 'transactions', entityId: tx.id, details: `Reversed ${tx.voucherNumber} via immutable voucher ${revTx.voucherNumber}`, severity: 'warning' }
    );
    notify('info', `Created reversing voucher ${revTx.voucherNumber}.`);
  };

  const handleAddAccountHead = (e: React.FormEvent) => {
    e.preventDefault();
    if (accountHeads.some((a) => a.code === acctForm.code.trim())) {
      notify('error', 'Account head code must be unique.');
      return;
    }
    const ah: AccountHead = {
      id: `ah_${currentOrg.id}_${acctForm.code.trim()}`,
      organizationId: currentOrg.id,
      code: acctForm.code.trim(),
      nameEn: acctForm.nameEn.trim(),
      nameMr: acctForm.nameMr.trim() || acctForm.nameEn.trim(),
      category: acctForm.category,
      normalBalance: acctForm.category === 'asset' || acctForm.category === 'expense' ? 'debit' : 'credit',
      statementMappings: acctForm.category === 'income' || acctForm.category === 'expense' ? ['income_expenditure'] : ['balance_sheet'],
      isStandardTen: false,
      isSystemProtected: false,
      active: true,
    };
    mutateDb((prev) => ({ ...prev, accountHeads: [...prev.accountHeads, ah] }), {
      action: 'ACCOUNT_HEAD_CREATED',
      resource: 'customization',
      entityId: ah.id,
      details: `Added custom account head ${ah.code} (${ah.nameEn})`,
    });
    notify('success', 'Custom account head added.');
    setAcctModal(false);
    setAcctForm({ code: '', nameEn: '', nameMr: '', category: 'expense' });
  };

  const columns: ColumnDef<FinancialTransaction, unknown>[] = [
    { accessorKey: 'voucherNumber', header: t('finance.voucherNo'), cell: ({ row }) => <span className="font-mono text-xs text-navy-800">{row.original.voucherNumber}</span> },
    { accessorKey: 'transactionDate', header: t('app.date'), cell: ({ row }) => formatDate(row.original.transactionDate, language) },
    { accessorKey: 'type', header: 'Type', cell: ({ row }) => <Badge tone="slate">{row.original.type.replace(/_/g, ' ')}</Badge> },
    { accessorKey: 'narration', header: t('finance.narration'), cell: ({ row }) => <span className="block max-w-[260px] truncate" title={row.original.narration}>{row.original.narration}</span> },
    { accessorKey: 'amountPaise', header: t('app.amount'), cell: ({ row }) => <span className="font-semibold tabular-nums">{formatCurrency(row.original.amountPaise, language)}</span> },
    { accessorKey: 'createdByName', header: 'Maker' },
    { accessorKey: 'status', header: t('app.status'), cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    {
      header: t('app.actions'),
      cell: ({ row }) =>
        row.original.status === 'posted' && row.original.type !== 'reversal' && reversePerm.allowed ? (
          <Button size="sm" variant="ghost" onClick={() => handleReverse(row.original)}>
            <RotateCcw className="w-3.5 h-3.5" /> {t('app.reverse')}
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('nav.transactions')}
        subtitle="Immutable double-entry ledger with 10 standard SHG account heads, custom heads, and reversal entries."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => exportToCsv('transactions.csv', ['Voucher', 'Date', 'Type', 'Mode', 'Amount (INR)', 'Narration', 'Status'], txs.map((x) => [x.voucherNumber, x.transactionDate, x.type, x.paymentMode, x.amountPaise / 100, x.narration, x.status]))}>
              <Download className="w-3.5 h-3.5" /> {t('app.exportCsv')}
            </Button>
            {createPerm.allowed && (
              <Button size="sm" onClick={() => setTxModal(true)}>
                <Plus className="w-3.5 h-3.5" /> {t('finance.newTransaction')}
              </Button>
            )}
          </>
        }
      />

      <Tabs
        activeId={tab}
        onChange={setTab}
        tabs={[
          { id: 'ledger', label: 'Journal Vouchers & Ledger', count: txs.length },
          { id: 'accounts', label: t('finance.accountHeads'), count: accountHeads.length },
        ]}
      />

      {tab === 'ledger' ? (
        <Card><DataTable data={txs} columns={columns} pageSize={12} /></Card>
      ) : (
        <Card
          title={t('finance.accountHeads')}
          subtitle="Original 10 Standard SHG Account Heads + tenant custom heads"
          action={
            configPerm.allowed && (
              <Button size="sm" onClick={() => setAcctModal(true)}>
                <Plus className="w-3.5 h-3.5" /> {t('finance.addAccountHead')}
              </Button>
            )
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-navy-50 text-navy-800 border-b border-surface-border">
                <tr>
                  <th className="px-3 py-2">Code</th>
                  <th className="px-3 py-2">Account Head (EN / MR)</th>
                  <th className="px-3 py-2">Category</th>
                  <th className="px-3 py-2">Normal Balance</th>
                  <th className="px-3 py-2">Type</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {accountHeads.map((a) => (
                  <tr key={a.id}>
                    <td className="px-3 py-2.5 font-mono font-semibold text-navy-800">{a.code}</td>
                    <td className="px-3 py-2.5">
                      <p className="font-medium text-navy-900">{a.nameEn}</p>
                      <p className="text-[11px] text-slate-500">{a.nameMr}</p>
                    </td>
                    <td className="px-3 py-2.5 uppercase text-[11px]">{a.category}</td>
                    <td className="px-3 py-2.5 capitalize">{a.normalBalance}</td>
                    <td className="px-3 py-2.5"><Badge tone={a.isStandardTen ? 'navy' : 'blue'}>{a.isStandardTen ? 'Standard 10' : 'Custom'}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* New Balanced Double-Entry Voucher Modal */}
      <Modal open={txModal} onClose={() => setTxModal(false)} title={t('finance.newTransaction')} size="lg">
        <form onSubmit={handleCreateTx} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Transaction Type">
              <select className={inputCls} value={txForm.type} onChange={(e) => setTxForm({ ...txForm, type: e.target.value as FinancialTransaction['type'] })}>
                <option value="journal_adjustment">Journal Adjustment</option>
                <option value="expense">Expense</option>
                <option value="other_receipt">Other Receipt</option>
                <option value="interest_income">Interest Income</option>
                <option value="savings_deposit">Savings Deposit</option>
              </select>
            </FormField>
            <FormField label={t('finance.paymentMode')}>
              <select className={inputCls} value={txForm.paymentMode} onChange={(e) => setTxForm({ ...txForm, paymentMode: e.target.value as FinancialTransaction['paymentMode'] })}>
                <option value="cash">Cash</option>
                <option value="bank">Bank</option>
                <option value="upi">UPI</option>
                <option value="journal">Journal</option>
              </select>
            </FormField>
          </div>
          <FormField label={t('finance.narration')} required>
            <input className={inputCls} value={txForm.narration} onChange={(e) => setTxForm({ ...txForm, narration: e.target.value })} placeholder="Describe financial transaction..." required />
          </FormField>

          <div className="border border-surface-border rounded-lg overflow-hidden">
            <div className="bg-navy-50 px-3 py-2 text-xs font-semibold text-navy-800 grid grid-cols-12 gap-2">
              <span className="col-span-6">{t('finance.accountHead')}</span>
              <span className="col-span-3">{t('finance.debit')} (₹)</span>
              <span className="col-span-3">{t('finance.credit')} (₹)</span>
            </div>
            <div className="p-3 space-y-2">
              {txForm.lines.map((line, i) => (
                <div key={i} className="grid grid-cols-12 gap-2">
                  <select
                    className={`${inputCls} col-span-6 text-xs`}
                    value={line.accountHeadId || accountHeads[i % accountHeads.length]?.id || ''}
                    onChange={(e) => {
                      const next = [...txForm.lines];
                      next[i] = { ...next[i], accountHeadId: e.target.value };
                      setTxForm({ ...txForm, lines: next });
                    }}
                  >
                    {accountHeads.map((ah) => (
                      <option key={ah.id} value={ah.id}>{ah.code} — {language === 'mr' ? ah.nameMr : ah.nameEn}</option>
                    ))}
                  </select>
                  <input
                    type="number"
                    className={`${inputCls} col-span-3 text-xs tabular-nums`}
                    value={line.debit}
                    onChange={(e) => {
                      const next = [...txForm.lines];
                      next[i] = { ...next[i], debit: e.target.value };
                      setTxForm({ ...txForm, lines: next });
                    }}
                  />
                  <input
                    type="number"
                    className={`${inputCls} col-span-3 text-xs tabular-nums`}
                    value={line.credit}
                    onChange={(e) => {
                      const next = [...txForm.lines];
                      next[i] = { ...next[i], credit: e.target.value };
                      setTxForm({ ...txForm, lines: next });
                    }}
                  />
                </div>
              ))}
            </div>
          </div>

          <div className={`p-3 rounded-lg border text-xs flex items-center justify-between ${lineValidation.valid ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-900'}`}>
            <span className="flex items-center gap-1.5 font-medium">
              <CheckCircle2 className="w-4 h-4" />
              Dr: {formatCurrency(lineValidation.totalDebitPaise, language)} | Cr: {formatCurrency(lineValidation.totalCreditPaise, language)}
            </span>
            <span className="font-semibold">{lineValidation.valid ? 'Balanced ✓' : t('validation.unbalancedEntry')}</span>
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="outline" type="button" onClick={() => setTxModal(false)}>{t('app.cancel')}</Button>
            <Button type="submit" disabled={!lineValidation.valid}>{t('app.submit')}</Button>
          </div>
        </form>
      </Modal>

      {/* Add Custom Account Head Modal */}
      <Modal open={acctModal} onClose={() => setAcctModal(false)} title={t('finance.addAccountHead')}>
        <form onSubmit={handleAddAccountHead} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Account Code" required><input className={inputCls} value={acctForm.code} onChange={(e) => setAcctForm({ ...acctForm, code: e.target.value })} placeholder="5002" required /></FormField>
            <FormField label="Category">
              <select className={inputCls} value={acctForm.category} onChange={(e) => setAcctForm({ ...acctForm, category: e.target.value as AccountCategory })}>
                <option value="asset">Asset</option>
                <option value="liability">Liability</option>
                <option value="equity">Equity</option>
                <option value="income">Income</option>
                <option value="expense">Expense</option>
              </select>
            </FormField>
          </div>
          <FormField label="Name (English)" required><input className={inputCls} value={acctForm.nameEn} onChange={(e) => setAcctForm({ ...acctForm, nameEn: e.target.value })} required /></FormField>
          <FormField label="Name (Marathi)"><input className={inputCls} value={acctForm.nameMr} onChange={(e) => setAcctForm({ ...acctForm, nameMr: e.target.value })} /></FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" type="button" onClick={() => setAcctModal(false)}>{t('app.cancel')}</Button>
            <Button type="submit">{t('app.save')}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
