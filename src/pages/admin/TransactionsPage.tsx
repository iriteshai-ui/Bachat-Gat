import React, { useEffect, useMemo, useState } from 'react';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';
import type { ColumnDef } from '@tanstack/react-table';
import {
  BookOpen,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  Landmark,
  Paperclip,
  Plus,
  Printer,
  RotateCcw,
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
import {
  TEN_MICRO_BANK_CATEGORIES,
  computeAccountLedgerHistory,
  detectDuplicateTransaction,
  isDateInClosedPeriod,
  isSubledgerAccountHead,
  validateDoubleEntry,
} from '../../domain/accounting';
import { formatCurrency, formatDate, fyMonthFromDate, toPaise, uid, validatePositiveAmount } from '../../domain/money';
import { canAccessScopeRecord } from '../../domain/rbac';
import { evaluateExportAccess } from '../../domain/entitlements';
import { exportToCsv as rawExportToCsv, exportToExcel as rawExportToExcel } from '../../services/exportUtils';
import type {
  AccountCategory,
  AccountHead,
  DocumentMetadata,
  FinancialTransaction,
  MicroBankCategory,
} from '../../domain/types';

type VoucherMode = 'receipt' | 'payment' | 'transfer' | 'adjustment';

export const TransactionsPage: React.FC<{ defaultTab?: string }> = ({ defaultTab = 'ledger' }) => {
  const { db, currentOrg, currentMembership, can, makerCheckerEffective, entitlementCtx, mutateDb, notify, language, currentUser } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('transactions', 'view');
  const createPerm = can('transactions', 'create');
  const reversePerm = can('transactions', 'reverse_transaction');
  const approvePerm = can('transactions', 'approve');
  const configPerm = can('customization', 'configure');
  const reconcilePerm = can('banking', 'edit');
  const exportToCsv: typeof rawExportToCsv = (...args) => {
    const decision = evaluateExportAccess(entitlementCtx, can('transactions', 'export').allowed); if (!decision.allowed) { notify('error', decision.reason || i18n.t('ui.exportIsNotAvailable')); return; }
    rawExportToCsv(...args);
  };
  const exportToExcel: typeof rawExportToExcel = (...args) => {
    const decision = evaluateExportAccess(entitlementCtx, can('transactions', 'export').allowed); if (!decision.allowed) { notify('error', decision.reason || i18n.t('ui.exportIsNotAvailable')); return; }
    rawExportToExcel(...args);
  };

  const [tab, setTab] = useState(defaultTab);
  const [txModal, setTxModal] = useState(false);
  const [acctModal, setAcctModal] = useState(false);
  const [viewTx, setViewTx] = useState<FinancialTransaction | null>(null);

  // Micro-Bank Ledger filters
  const [selectedHeadId, setSelectedHeadId] = useState('');
  const [ledgerShgId, setLedgerShgId] = useState('');
  const [ledgerMemberId, setLedgerMemberId] = useState('');
  const [ledgerFrom, setLedgerFrom] = useState('2026-04-01');
  const [ledgerTo, setLedgerTo] = useState('2027-03-31');
  const [includeSubAccounts, setIncludeSubAccounts] = useState(true);

  // Cash & Bank Book tab filter
  const [bookMode, setBookMode] = useState<'cash' | 'bank'>('bank');

  useEffect(() => {
    setTab(defaultTab);
  }, [defaultTab]);

  const accountHeads = useMemo(
    () => (currentOrg ? db.accountHeads.filter((a) => a.organizationId === currentOrg.id && a.active) : []),
    [db.accountHeads, currentOrg]
  );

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

  const periods = useMemo(
    () => (currentOrg ? (db.financialPeriods || []).filter((p) => p.organizationId === currentOrg.id) : []),
    [db.financialPeriods, currentOrg]
  );

  const txs = useMemo(
    () =>
      currentOrg
        ? db.transactions.filter(
            (tx) =>
              tx.organizationId === currentOrg.id &&
              canAccessScopeRecord(
                viewPerm.scope,
                currentMembership,
                { clusterId: tx.clusterId, shgId: tx.shgId, memberId: tx.memberId },
                { shgs: db.shgs, members: db.members }
              )
          )
        : [],
    [db.transactions, db.shgs, db.members, currentOrg, viewPerm.scope, currentMembership]
  );

  // Transaction Entry form state
  const [entryMode, setEntryMode] = useState<VoucherMode>('receipt');
  const [txForm, setTxForm] = useState({
    transactionDate: new Date().toISOString().slice(0, 10),
    shgId: '',
    memberId: '',
    accountHeadId: '',
    debitAccountHeadId: '',
    creditAccountHeadId: '',
    amount: '',
    paymentMode: 'bank' as FinancialTransaction['paymentMode'],
    referenceNumber: '',
    narration: '',
    attachmentName: '',
    txSubtype: 'other_receipt' as FinancialTransaction['type'],
  });

  // Custom / Sub-account creation state
  const [acctForm, setAcctForm] = useState({
    code: '',
    nameEn: '',
    nameMr: '',
    category: 'expense' as AccountCategory,
    microBankCategory: 'expenses' as MicroBankCategory,
    parentAccountId: '',
  });

  if (!currentOrg || !viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;

  const cashHead = accountHeads.find((a) => a.code === '1001') || accountHeads[0];
  const bankHead = accountHeads.find((a) => a.code === '1002') || accountHeads[0];

  const openTransactionModal = () => {
    const defaultCashOrBank = bankHead?.id || accountHeads[0]?.id || '';
    const defaultCredit = accountHeads.find((a) => a.code === '4002')?.id || accountHeads[1]?.id || '';
    setEntryMode('receipt');
    setTxForm({
      transactionDate: new Date().toISOString().slice(0, 10),
      shgId: shgs[0]?.id || '',
      memberId: '',
      accountHeadId: defaultCredit,
      debitAccountHeadId: defaultCashOrBank,
      creditAccountHeadId: defaultCredit,
      amount: '',
      paymentMode: 'bank',
      referenceNumber: '',
      narration: '',
      attachmentName: '',
      txSubtype: 'other_receipt',
    });
    setTxModal(true);
  };

  const syncAccountsForMode = (
    mode: VoucherMode,
    headId: string,
    payMode: FinancialTransaction['paymentMode']
  ) => {
    const liquidHeadId = payMode === 'cash' ? (cashHead?.id || '') : (bankHead?.id || '');
    const selectedHead = accountHeads.find((a) => a.id === headId);
    let txSubtype: FinancialTransaction['type'] = 'journal_adjustment';
    let drId = txForm.debitAccountHeadId;
    let crId = txForm.creditAccountHeadId;

    if (mode === 'receipt') {
      drId = liquidHeadId;
      crId = headId;
      if (selectedHead?.code === '2001') txSubtype = 'savings_deposit';
      else if (selectedHead?.code === '1004') txSubtype = 'loan_repayment';
      else if (selectedHead?.code === '4001' || selectedHead?.code === '4003') txSubtype = 'interest_income';
      else if (selectedHead?.code === '2002') txSubtype = 'external_loan_receipt';
      else txSubtype = 'other_receipt';
    } else if (mode === 'payment') {
      drId = headId;
      crId = liquidHeadId;
      if (selectedHead?.code === '1004') txSubtype = 'loan_disbursement';
      else if (selectedHead?.code === '2001') txSubtype = 'savings_withdrawal';
      else if (selectedHead?.code === '2002') txSubtype = 'external_loan_repayment';
      else if (selectedHead?.code === '1003') txSubtype = 'fd_open';
      else if (selectedHead?.code === '2004' || selectedHead?.code === '3001') txSubtype = 'dividend_payout';
      else txSubtype = 'expense';
    } else if (mode === 'transfer') {
      txSubtype = payMode === 'cash' ? 'bank_withdrawal' : 'bank_deposit';
      drId = payMode === 'cash' ? (cashHead?.id || '') : (bankHead?.id || '');
      crId = payMode === 'cash' ? (bankHead?.id || '') : (cashHead?.id || '');
    } else {
      txSubtype = 'journal_adjustment';
    }

    setTxForm((prev) => ({
      ...prev,
      accountHeadId: headId,
      paymentMode: payMode,
      debitAccountHeadId: drId,
      creditAccountHeadId: crId,
      txSubtype,
    }));
  };

  const amountPaise = toPaise(txForm.amount);
  const previewValidation = validateDoubleEntry([
    { debitPaise: amountPaise, creditPaise: 0 },
    { debitPaise: 0, creditPaise: amountPaise },
  ]);

  const handleCreateTx = (e: React.FormEvent) => {
    e.preventDefault();
    const amountError = validatePositiveAmount(txForm.amount, i18n.t('ui.labelVoucherAmount'));
    if (amountError) {
      notify('error', amountError);
      return;
    }
    if (!previewValidation.valid) {
      notify('error', previewValidation.error || t('validation.positiveAmount'));
      return;
    }
    if (!txForm.transactionDate || !fyMonthFromDate(txForm.transactionDate)) {
      notify('error', i18n.t('ui.enterAValidTransactionDate'));
      return;
    }
    if (!txForm.narration.trim()) {
      notify('error', i18n.t('ui.narrationIsRequiredForAManualVoucher'));
      return;
    }
    if (!txForm.debitAccountHeadId || !txForm.creditAccountHeadId) {
      notify('error', i18n.t('ui.selectBothDebitAndCreditAccounts'));
      return;
    }
    if (txForm.debitAccountHeadId === txForm.creditAccountHeadId) {
      notify('error', i18n.t('ui.debitAndCreditAccountsCannotBeIdentical'));
      return;
    }

    // Closed financial period guard
    const closedPeriod = isDateInClosedPeriod(txForm.transactionDate, periods);
    if (closedPeriod && !(entryMode === 'adjustment' && configPerm.allowed)) {
      notify('error', i18n.t('ui.postingBlockedClosedPeriod', { date: txForm.transactionDate, code: closedPeriod.code }));
      return;
    }

    // SHG validation
    const selectedShg = shgs.find((s) => s.id === txForm.shgId);
    if (txForm.shgId && (!selectedShg || selectedShg.status !== 'active')) {
      notify('error', i18n.t('ui.selectedShgMustBeActive'));
      return;
    }

    const drHead = accountHeads.find((a) => a.id === txForm.debitAccountHeadId);
    const crHead = accountHeads.find((a) => a.id === txForm.creditAccountHeadId);
    if (!drHead || !crHead) {
      notify('error', i18n.t('ui.selectValidDebitAndCreditAccounts'));
      return;
    }
    // Block manual entries straight to subledger heads (2001 member
    // savings, 1004 member loans, 4001 loan interest, incl. sub-accounts):
    // they would move the GL without a savings/loan subledger record.
    const subledgerHead = [drHead, crHead].find((h) => isSubledgerAccountHead(h, accountHeads));
    if (subledgerHead) {
      notify(
        'error',
        `Manual voucher blocked: account ${subledgerHead.code} (${subledgerHead.nameEn}) is a member subledger head. Record it from the ${subledgerHead.code === '2001' ? i18n.t('ui.savings') : i18n.t('ui.loans')} screen so the member balance updates too.`
      );
      return;
    }
    const needsMember = [drHead?.microBankCategory, crHead?.microBankCategory].some(
      (cat) => cat === 'members_dividend'
    );
    if (needsMember && !txForm.memberId && entryMode !== 'adjustment') {
      notify('error', i18n.t('ui.pleaseSelectAMemberForMemberLevelAccountHeads'));
      return;
    }

    // Duplicate transaction check
    const dup = detectDuplicateTransaction(txs, {
      shgId: txForm.shgId || undefined,
      memberId: txForm.memberId || undefined,
      transactionDate: txForm.transactionDate,
      amountPaise,
      type: txForm.txSubtype,
      referenceNumber: txForm.referenceNumber || undefined,
    });
    if (dup) {
      notify('error', i18n.t('ui.duplicateTransactionBlocked', { voucher: dup.voucherNumber }));
      return;
    }

    const id = uid('tx');
    const dt = txForm.transactionDate;
    const vch = `VCH-${dt.slice(2, 4)}${dt.slice(5, 7)}-${String(txs.length + 1).padStart(3, '0')}`;
    // Effective maker-checker (platform + plan + org toggle), not the raw org toggle:
    // a plan without the feature must not pend postings nobody can check.
    const needsApproval = Boolean(makerCheckerEffective && !approvePerm.allowed);
    const selectedMember = members.find((m) => m.id === txForm.memberId);

    const attachments: DocumentMetadata[] | undefined = txForm.attachmentName
      ? [
          {
            id: uid('att'),
            name: txForm.attachmentName,
            type: 'application/pdf',
            sizeBytes: 120000,
            category: 'voucher_attachment',
            uploadedAt: new Date().toISOString(),
            simulatedUrl: '#demo-attachment',
          },
        ]
      : undefined;

    const newTx: FinancialTransaction = {
      id,
      organizationId: currentOrg.id,
      clusterId: selectedShg?.clusterId || selectedMember?.clusterId,
      shgId: selectedShg?.id || selectedMember?.shgId,
      memberId: selectedMember?.id,
      voucherNumber: vch,
      voucherCategory: entryMode,
      referenceNumber: txForm.referenceNumber.trim() || undefined,
      transactionDate: dt,
      financialYear: dt >= '2026-04-01' ? '2026-27' : '2025-26',
      type: txForm.txSubtype,
      paymentMode: txForm.paymentMode,
      amountPaise,
      narration: txForm.narration.trim(),
      status: needsApproval ? 'pending_approval' : 'posted',
      attachments,
      entries: [
        {
          id: uid('le'),
          transactionId: id,
          organizationId: currentOrg.id,
          clusterId: selectedShg?.clusterId,
          shgId: selectedShg?.id,
          memberId: selectedMember?.id,
          accountHeadId: txForm.debitAccountHeadId,
          debitPaise: amountPaise,
          creditPaise: 0,
          description: txForm.narration.trim(),
          postingDate: dt,
        },
        {
          id: uid('le'),
          transactionId: id,
          organizationId: currentOrg.id,
          clusterId: selectedShg?.clusterId,
          shgId: selectedShg?.id,
          memberId: selectedMember?.id,
          accountHeadId: txForm.creditAccountHeadId,
          debitPaise: 0,
          creditPaise: amountPaise,
          description: txForm.narration.trim(),
          postingDate: dt,
        },
      ],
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
                clusterId: newTx.clusterId,
                shgId: newTx.shgId,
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
      {
        action: needsApproval ? 'TX_SUBMITTED' : 'TX_POSTED',
        resource: 'transactions',
        entityId: id,
        details: `Double-entry ${entryMode} voucher ${vch} (${formatCurrency(newTx.amountPaise, 'en')}): Dr ${drHead?.code} / Cr ${crHead?.code}`,
      }
    );

    notify('success', needsApproval ? 'Submitted for maker-checker review.' : i18n.t('ui.balancedVoucherPosted', { voucher: vch }));
    setTxModal(false);
  };

  const handleReverse = (tx: FinancialTransaction) => {
    if (tx.status !== 'posted' || tx.type === 'reversal') {
      notify('error', i18n.t('ui.onlyAPostedVoucherCanBeReversed'));
      return;
    }
    // Reversing a subledger voucher here would reverse the GL only and
    // desync member savings/loan/FD/dividend records.
    const subledgerTypes: FinancialTransaction['type'][] = [
      'savings_deposit', 'savings_withdrawal', 'loan_disbursement', 'loan_repayment',
      'fd_open', 'fd_mature', 'dividend_payout',
    ];
    if (subledgerTypes.includes(tx.type)) {
      notify('error', i18n.t('ui.reversalBlockedLinked', { voucher: tx.voucherNumber, type: i18n.t(`enums.${tx.type}`, tx.type.replace(/_/g, ' ')) }));
      return;
    }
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
      voucherCategory: 'adjustment',
      transactionDate: today,
      financialYear: tx.financialYear,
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
    notify('info', i18n.t('ui.createdReversingVoucher', { voucher: revTx.voucherNumber }));
  };

  const handleToggleReconcile = (tx: FinancialTransaction) => {
    const nextState = !tx.reconciled;
    mutateDb(
      (prev) => ({
        ...prev,
        transactions: prev.transactions.map((x) =>
          x.id === tx.id
            ? {
                ...x,
                reconciled: nextState,
                reconciledAt: nextState ? new Date().toISOString().slice(0, 10) : undefined,
                reconciledRef: nextState ? `REC-${tx.voucherNumber}` : undefined,
              }
            : x
        ),
      }),
      {
        action: nextState ? 'TX_RECONCILED' : 'TX_UNRECONCILED',
        resource: 'banking',
        entityId: tx.id,
        details: `${nextState ? i18n.t('ui.reconciled') : i18n.t('ui.unreconciled')} voucher ${tx.voucherNumber}`,
      }
    );
    notify('success', i18n.t('ui.voucherMarked', { voucher: tx.voucherNumber, state: nextState ? i18n.t('ui.reconciled') : i18n.t('ui.unreconciled') }));
  };

  const handleAddAccountHead = (e: React.FormEvent) => {
    e.preventDefault();
    if (!acctForm.code.trim() || !acctForm.nameEn.trim()) {
      notify('error', i18n.t('ui.accountHeadCodeAndNameAreRequired'));
      return;
    }
    if (!/^[A-Za-z0-9-]+$/.test(acctForm.code.trim())) {
      notify('error', i18n.t('ui.accountHeadCodeCanUseOnlyLettersNumbersAndHyphens'));
      return;
    }
    if (accountHeads.some((a) => a.code.toLowerCase() === acctForm.code.trim().toLowerCase())) {
      notify('error', i18n.t('ui.accountHeadCodeMustBeUnique'));
      return;
    }
    const parent = accountHeads.find((a) => a.id === acctForm.parentAccountId);
    const cat = parent ? parent.category : acctForm.category;
    const ah: AccountHead = {
      id: `ah_${currentOrg.id}_${acctForm.code.trim()}`,
      organizationId: currentOrg.id,
      code: acctForm.code.trim(),
      nameEn: acctForm.nameEn.trim(),
      nameMr: acctForm.nameMr.trim() || acctForm.nameEn.trim(),
      category: cat,
      normalBalance: cat === 'asset' || cat === 'expense' ? 'debit' : 'credit',
      statementMappings: cat === 'income' || cat === 'expense' ? ['income_expenditure'] : ['balance_sheet'],
      microBankCategory: parent?.microBankCategory || acctForm.microBankCategory,
      parentAccountId: parent?.id,
      isSubAccount: Boolean(parent),
      isStandardTen: false,
      isSystemProtected: false,
      active: true,
    };
    mutateDb((prev) => ({ ...prev, accountHeads: [...prev.accountHeads, ah] }), {
      action: 'ACCOUNT_HEAD_CREATED',
      resource: 'customization',
      entityId: ah.id,
      details: `Added ${ah.isSubAccount ? 'subaccount' : 'account head'} ${ah.code} (${ah.nameEn})`,
    });
    notify('success', i18n.t('ui.accountHeadAdded', { kind: ah.isSubAccount ? i18n.t('ui.subaccount') : i18n.t('ui.accountHead') }));
    setAcctModal(false);
    setAcctForm({ code: '', nameEn: '', nameMr: '', category: 'expense', microBankCategory: 'expenses', parentAccountId: '' });
  };

  // Micro-bank ledger computation
  const activeLedgerHead =
    accountHeads.find((a) => a.id === selectedHeadId) ||
    accountHeads.find((a) => a.code === '2001') ||
    accountHeads[0];

  const ledgerReport = useMemo(() => {
    if (!activeLedgerHead) return null;
    return computeAccountLedgerHistory(activeLedgerHead, accountHeads, txs, {
      includeSubAccounts,
      shgId: ledgerShgId || undefined,
      memberId: ledgerMemberId || undefined,
      fromDate: ledgerFrom || undefined,
      toDate: ledgerTo || undefined,
    });
  }, [activeLedgerHead, accountHeads, txs, includeSubAccounts, ledgerShgId, ledgerMemberId, ledgerFrom, ledgerTo]);

  // Cash / Bank Book computation
  const bookHead = bookMode === 'cash' ? cashHead : bankHead;
  const bookLedger = useMemo(() => {
    if (!bookHead) return null;
    return computeAccountLedgerHistory(bookHead, accountHeads, txs, {
      includeSubAccounts: true,
      shgId: ledgerShgId || undefined,
      fromDate: ledgerFrom || undefined,
      toDate: ledgerTo || undefined,
    });
  }, [bookHead, accountHeads, txs, ledgerShgId, ledgerFrom, ledgerTo]);

  const columns: ColumnDef<FinancialTransaction, unknown>[] = [
    { accessorKey: 'voucherNumber', header: t('finance.voucherNo'), cell: ({ row }) => <span className="font-mono text-xs font-semibold text-navy-800">{row.original.voucherNumber}</span> },
    { accessorKey: 'transactionDate', header: t('app.date'), cell: ({ row }) => formatDate(row.original.transactionDate, language) },
    {
      header: i18n.t('ui.shg'),
      cell: ({ row }) => {
        const s = shgs.find((x) => x.id === row.original.shgId);
        return s ? <span className="text-xs">{s.code}</span> : <span className="text-xs text-slate-400">{i18n.t('ui.org')}</span>;
      },
    },
    { accessorKey: 'type', header: i18n.t('ui.type'), cell: ({ row }) => <Badge tone="slate">{i18n.t(`enums.${row.original.type}`, row.original.type.replace(/_/g, ' '))}</Badge> },
    { accessorKey: 'narration', header: t('finance.narration'), cell: ({ row }) => <span className="block max-w-[230px] truncate" title={row.original.narration}>{row.original.narration}</span> },
    { accessorKey: 'amountPaise', header: t('app.amount'), cell: ({ row }) => <span className="font-semibold tabular-nums">{formatCurrency(row.original.amountPaise, language)}</span> },
    { accessorKey: 'status', header: t('app.status'), cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    {
      header: t('app.actions'),
      cell: ({ row }) => (
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => setViewTx(row.original)} title={i18n.t('ui.viewJournalLines')}>
            <Eye className="w-3.5 h-3.5" />
          </Button>
          {row.original.status === 'posted' && row.original.type !== 'reversal' && reversePerm.allowed && (
            <Button size="sm" variant="ghost" onClick={() => handleReverse(row.original)} title={t('app.reverse')}>
              <RotateCcw className="w-3.5 h-3.5" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('nav.transactions')}
        subtitle={i18n.t('ui.shgMicroBankLedgerDoubleEntryImmutableVoucheb8761b')} actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                exportToCsv(
                  'transactions.csv',
                  [i18n.t('ui.voucher'), i18n.t('app.date'), i18n.t('ui.type'), i18n.t('ui.mode'), i18n.t('ui.reference'), i18n.t('ui.amountInr'), i18n.t('finance.narration'), i18n.t('app.status')],
                  txs.map((x) => [x.voucherNumber, x.transactionDate, x.type, x.paymentMode, x.referenceNumber || '', x.amountPaise / 100, x.narration, x.status])
                )
              }
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                exportToExcel(
                  'voucher_register.xls',
                  `${currentOrg.nameEn} - Voucher Register`,
                  [i18n.t('ui.voucher'), i18n.t('app.date'), i18n.t('ui.type'), i18n.t('ui.mode'), i18n.t('ui.reference'), i18n.t('ui.amountInr'), i18n.t('finance.narration'), i18n.t('app.status')],
                  txs.map((x) => [x.voucherNumber, x.transactionDate, x.type, x.paymentMode, x.referenceNumber || '', x.amountPaise / 100, x.narration, x.status])
                )
              }
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
            </Button>
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="w-3.5 h-3.5" /> {t('app.printPdf')}
            </Button>
            {createPerm.allowed && (
              <Button size="sm" onClick={openTransactionModal}>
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
          { id: 'ledger', label: i18n.t('ui.journalVoucherRegister'), count: txs.length },
          { id: 'micro_bank', label: language === 'mr' ? 'सूक्ष्म-बँक खातेवही (१० वर्ग)' : 'Micro-Bank Account Ledger (10 Categories)' },
          { id: 'cash_bank', label: language === 'mr' ? 'रोख व बँक पुस्तक (मेळ)' : 'Cash & Bank Book (Reconciliation)' },
          { id: 'accounts', label: t('finance.accountHeads'), count: accountHeads.length },
        ]}
      />

      {tab === 'ledger' && (
        <Card><DataTable data={txs} columns={columns} pageSize={12} /></Card>
      )}

      {tab === 'micro_bank' && activeLedgerHead && ledgerReport && (
        <div className="space-y-4">
          {/* Quick 10 Micro-Bank Category Pills */}
          <Card title={i18n.t('ui.n10MicroBankAccountCategories')} subtitle={i18n.t('ui.clickAnyAccountCategoryToInspectOpeningBalan7bd4ad')}>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {TEN_MICRO_BANK_CATEGORIES.map((cat) => {
                const head = accountHeads.find((a) => a.microBankCategory === cat.key) || accountHeads.find((a) => a.code === cat.defaultCode);
                const selected = head?.id === activeLedgerHead.id;
                return (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => head && setSelectedHeadId(head.id)}
                    className={`p-2.5 rounded-lg border text-left transition-colors ${
                      selected
                        ? 'bg-navy-800 text-white border-navy-800 shadow-sm'
                        : 'bg-surface-muted hover:bg-navy-50 text-navy-900 border-surface-border'
                    }`}
                  >
                    <p className={`text-[10px] font-mono ${selected ? 'text-navy-200' : 'text-slate-500'}`}>{head?.code || cat.defaultCode} • {cat.normalBalance.toUpperCase()}</p>
                    <p className="text-xs font-semibold mt-0.5 leading-snug">{language === 'mr' ? cat.nameMr : cat.nameEn}</p>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 mt-4 pt-4 border-t border-surface-border">
              <FormField label={i18n.t('finance.accountHead')} hint={i18n.t('ui.memberSavingsLoanSubledgerHeads200110044001Ac3aa83')}>
                <select className={inputCls} value={activeLedgerHead.id} onChange={(e) => setSelectedHeadId(e.target.value)}>
                  {accountHeads.map((a) => (
                    <option key={a.id} value={a.id}>{a.code} — {language === 'mr' ? a.nameMr : a.nameEn}</option>
                  ))}
                </select>
              </FormField>
              <FormField label={i18n.t('ui.shgFilter')}>
                <select className={inputCls} value={ledgerShgId} onChange={(e) => setLedgerShgId(e.target.value)}>
                  <option value="">{i18n.t('ui.allShgs')}</option>
                  {shgs.map((s) => <option key={s.id} value={s.id}>{s.code} — {language === 'mr' ? s.nameMr : s.nameEn}</option>)}
                </select>
              </FormField>
              <FormField label={i18n.t('ui.memberFilter')}>
                <select className={inputCls} value={ledgerMemberId} onChange={(e) => setLedgerMemberId(e.target.value)}>
                  <option value="">{i18n.t('ui.allMembers')}</option>
                  {members.filter((m) => !ledgerShgId || m.shgId === ledgerShgId).map((m) => (
                    <option key={m.id} value={m.id}>{m.memberCode} — {language === 'mr' ? m.fullNameMr : m.fullNameEn}</option>
                  ))}
                </select>
              </FormField>
              <FormField label={i18n.t('ui.fromDate')}>
                <input type="date" className={inputCls} value={ledgerFrom} onChange={(e) => setLedgerFrom(e.target.value)} />
              </FormField>
              <FormField label={i18n.t('ui.toDate')}>
                <input type="date" className={inputCls} value={ledgerTo} onChange={(e) => setLedgerTo(e.target.value)} />
              </FormField>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 mt-3">
              <input type="checkbox" checked={includeSubAccounts} onChange={(e) => setIncludeSubAccounts(e.target.checked)} />
              <span>{i18n.t('ui.includeLinkedSubaccountsUnderThisHead')}</span>
            </label>
          </Card>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard label={i18n.t('ui.openingBalance')} value={formatCurrency(ledgerReport.openingBalancePaise, language)} />
            <StatCard label={i18n.t('ui.totalDebitDr')} value={formatCurrency(ledgerReport.totalDebitPaise, language)} tone="blue" />
            <StatCard label={i18n.t('ui.totalCreditCr')} value={formatCurrency(ledgerReport.totalCreditPaise, language)} tone="emerald" />
            <StatCard label={i18n.t('ui.closingBalance')} value={formatCurrency(ledgerReport.closingBalancePaise, language)} tone="navy" sublabel={i18n.t('ui.normalBalance', { balance: i18n.t(`enums.${activeLedgerHead.normalBalance}`, activeLedgerHead.normalBalance) })} />
          </div>

          <Card
            title={`${activeLedgerHead.code} — ${language === 'mr' ? activeLedgerHead.nameMr : activeLedgerHead.nameEn}`}
            subtitle={i18n.t('ui.accountLedgerHistory')} action={
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    exportToCsv(
                      `ledger_${activeLedgerHead.code}.csv`,
                      [i18n.t('app.date'), i18n.t('ui.voucher'), i18n.t('ui.reference'), i18n.t('ui.description'), i18n.t('ui.debitDr'), i18n.t('ui.creditCr'), i18n.t('ui.balance')],
                      ledgerReport.rows.map((r) => [r.date, r.voucherNumber, r.referenceNumber || '', r.description, r.debitPaise / 100, r.creditPaise / 100, r.runningBalancePaise / 100])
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
                      `ledger_${activeLedgerHead.code}.xls`,
                      `${activeLedgerHead.code} ${activeLedgerHead.nameEn}`,
                      [i18n.t('app.date'), i18n.t('ui.voucher'), i18n.t('ui.reference'), i18n.t('ui.description'), i18n.t('ui.debitDr'), i18n.t('ui.creditCr'), i18n.t('ui.balance')],
                      ledgerReport.rows.map((r) => [r.date, r.voucherNumber, r.referenceNumber || '', r.description, r.debitPaise / 100, r.creditPaise / 100, r.runningBalancePaise / 100]),
                      ['Closing Balance', '', '', '', ledgerReport.totalDebitPaise / 100, ledgerReport.totalCreditPaise / 100, ledgerReport.closingBalancePaise / 100]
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
                    <th className="px-3 py-2">{i18n.t('app.date')}</th>
                    <th className="px-3 py-2">{i18n.t('finance.voucherNo')}</th>
                    <th className="px-3 py-2">{i18n.t('ui.reference')}</th>
                    <th className="px-3 py-2">{i18n.t('ui.description')}</th>
                    <th className="px-3 py-2 text-right">{i18n.t('ui.debitDr')}</th>
                    <th className="px-3 py-2 text-right">{i18n.t('ui.creditCr')}</th>
                    <th className="px-3 py-2 text-right">{i18n.t('ui.runningBalance')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  <tr className="bg-slate-50 font-semibold">
                    <td colSpan={6} className="px-3 py-2 text-slate-600">{i18n.t('ui.openingBalance')}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(ledgerReport.openingBalancePaise, language)}</td>
                  </tr>
                  {ledgerReport.rows.length === 0 ? (
                    <tr><td colSpan={7} className="px-3 py-8 text-center text-slate-400">{t('app.noData')}</td></tr>
                  ) : (
                    ledgerReport.rows.map((r) => (
                      <tr key={r.entryId} className="hover:bg-navy-50/30">
                        <td className="px-3 py-2 whitespace-nowrap">{formatDate(r.date, language)}</td>
                        <td className="px-3 py-2 font-mono text-navy-800">{r.voucherNumber}</td>
                        <td className="px-3 py-2 font-mono text-slate-500">{r.referenceNumber || '—'}</td>
                        <td className="px-3 py-2">{r.description}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-rose-700">{r.debitPaise > 0 ? formatCurrency(r.debitPaise, language) : '—'}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-emerald-700">{r.creditPaise > 0 ? formatCurrency(r.creditPaise, language) : '—'}</td>
                        <td className="px-3 py-2 text-right tabular-nums font-semibold text-navy-900">{formatCurrency(r.runningBalancePaise, language)}</td>
                      </tr>
                    ))
                  )}
                  <tr className="bg-navy-50 font-bold text-navy-900">
                    <td colSpan={4} className="px-3 py-2.5">{i18n.t('ui.closingBalanceTotals')}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatCurrency(ledgerReport.totalDebitPaise, language)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatCurrency(ledgerReport.totalCreditPaise, language)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatCurrency(ledgerReport.closingBalancePaise, language)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {tab === 'cash_bank' && bookLedger && bookHead && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-lg border border-surface-border bg-white p-1">
              <button
                type="button"
                onClick={() => setBookMode('cash')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 ${bookMode === 'cash' ? 'bg-navy-800 text-white' : 'text-slate-600'}`}
              >
                <BookOpen className="w-3.5 h-3.5" /> {i18n.t('ui.cashBook1001')} </button>
              <button
                type="button"
                onClick={() => setBookMode('bank')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 ${bookMode === 'bank' ? 'bg-navy-800 text-white' : 'text-slate-600'}`}
              >
                <Landmark className="w-3.5 h-3.5" /> {i18n.t('ui.bankBookReconciliation1002')} </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <select className="text-xs rounded-lg border border-surface-border px-2.5 py-1.5 bg-white" value={ledgerShgId} onChange={(e) => setLedgerShgId(e.target.value)}>
                <option value="">{i18n.t('ui.allShgs')}</option>
                {shgs.map((s) => <option key={s.id} value={s.id}>{s.code} — {language === 'mr' ? s.nameMr : s.nameEn}</option>)}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard label={i18n.t('ui.openingBalance')} value={formatCurrency(bookLedger.openingBalancePaise, language)} />
            <StatCard label={i18n.t('ui.totalReceiptsDr')} value={formatCurrency(bookLedger.totalDebitPaise, language)} tone="emerald" />
            <StatCard label={i18n.t('ui.totalPaymentsCr')} value={formatCurrency(bookLedger.totalCreditPaise, language)} tone="rose" />
            <StatCard label={i18n.t('ui.closingBalance')} value={formatCurrency(bookLedger.closingBalancePaise, language)} tone="navy" />
          </div>

          <Card title={bookMode === 'cash' ? i18n.t('ui.cashBookRegister') : i18n.t('ui.bankBookStatementReconciliation')}>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-navy-50 text-navy-800 border-b border-surface-border">
                  <tr>
                    <th className="px-3 py-2">{i18n.t('app.date')}</th>
                    <th className="px-3 py-2">{i18n.t('ui.voucher')}</th>
                    <th className="px-3 py-2">{i18n.t('ui.particulars')}</th>
                    <th className="px-3 py-2 text-right">{i18n.t('ui.receiptsDr')}</th>
                    <th className="px-3 py-2 text-right">{i18n.t('ui.paymentsCr')}</th>
                    <th className="px-3 py-2 text-right">{i18n.t('ui.balance')}</th>
                    <th className="px-3 py-2 text-center">{i18n.t('ui.reconciliation')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  <tr className="bg-slate-50 font-semibold">
                    <td colSpan={5} className="px-3 py-2">{i18n.t('ui.openingBalance')}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(bookLedger.openingBalancePaise, language)}</td>
                    <td />
                  </tr>
                  {bookLedger.rows.map((r) => {
                    const parentTx = txs.find((x) => x.id === r.transactionId);
                    return (
                      <tr key={r.entryId}>
                        <td className="px-3 py-2">{formatDate(r.date, language)}</td>
                        <td className="px-3 py-2 font-mono">{r.voucherNumber}</td>
                        <td className="px-3 py-2">{r.description}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-emerald-700">{r.debitPaise > 0 ? formatCurrency(r.debitPaise, language) : '—'}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-rose-700">{r.creditPaise > 0 ? formatCurrency(r.creditPaise, language) : '—'}</td>
                        <td className="px-3 py-2 text-right tabular-nums font-semibold">{formatCurrency(r.runningBalancePaise, language)}</td>
                        <td className="px-3 py-2 text-center">
                          {parentTx && reconcilePerm.allowed ? (
                            <Button
                              size="sm"
                              variant={r.reconciled ? 'success' : 'outline'}
                              onClick={() => handleToggleReconcile(parentTx)}
                            >
                              {r.reconciled ? i18n.t('ui.reconciled9a8c') : i18n.t('ui.markReconciled')}
                            </Button>
                          ) : (
                            <Badge tone={r.reconciled ? 'green' : 'slate'}>{r.reconciled ? i18n.t('ui.reconciled') : i18n.t('app.pending')}</Badge>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {tab === 'accounts' && (
        <Card
          title={t('finance.accountHeads')}
          subtitle={i18n.t('ui.standardShgAccountHeadsConfigurableSubaccounts')} action={
            configPerm.allowed && (
              <Button size="sm" onClick={() => setAcctModal(true)}>
                <Plus className="w-3.5 h-3.5" /> {i18n.t('ui.addAccountSubaccount')} </Button>
            )
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-navy-50 text-navy-800 border-b border-surface-border">
                <tr>
                  <th className="px-3 py-2">{i18n.t('ui.code')}</th>
                  <th className="px-3 py-2">{i18n.t('ui.accountHeadEnMr')}</th>
                  <th className="px-3 py-2">{i18n.t('ui.category')}</th>
                  <th className="px-3 py-2">{i18n.t('ui.normal')}</th>
                  <th className="px-3 py-2">{i18n.t('ui.type')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {accountHeads.map((a) => (
                  <tr key={a.id}>
                    <td className="px-3 py-2.5 font-mono font-semibold text-navy-800">{a.code}</td>
                    <td className="px-3 py-2.5">
                      <p className="font-medium text-navy-900">
                        {a.isSubAccount && <span className="text-slate-400 mr-1">↳</span>}
                        {a.nameEn}
                      </p>
                      <p className="text-[11px] text-slate-500">{a.nameMr}</p>
                    </td>
                    <td className="px-3 py-2.5 uppercase text-[11px]">{a.category}</td>
                    <td className="px-3 py-2.5 capitalize">{a.normalBalance}</td>
                    <td className="px-3 py-2.5">
                      <Badge tone={a.isSystemProtected ? 'navy' : a.isSubAccount ? 'green' : 'blue'}>
                        {a.isSystemProtected ? 'Protected Standard' : a.isSubAccount ? i18n.t('ui.subaccount') : i18n.t('ui.custom')}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Enhanced Micro-Bank Transaction Entry Modal */}
      <Modal open={txModal} onClose={() => setTxModal(false)} title={t('finance.newTransaction')} subtitle={i18n.t('ui.generatesBalancedDoubleEntryJournalVouchersA66e1ca')} size="lg">
        <form onSubmit={handleCreateTx} className="space-y-4" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label={i18n.t('ui.transactionType')}>
              <select
                className={inputCls}
                value={entryMode}
                onChange={(e) => {
                  const mode = e.target.value as VoucherMode;
                  setEntryMode(mode);
                  syncAccountsForMode(mode, txForm.accountHeadId, txForm.paymentMode);
                }}
              >
                <option value="receipt">{i18n.t('ui.receipt')}</option>
                <option value="payment">{i18n.t('ui.paymentb18a')}</option>
                <option value="transfer">{i18n.t('ui.transfer')}</option>
                <option value="adjustment">{i18n.t('ui.adjustment')}</option>
              </select>
            </FormField>
            <FormField label={i18n.t('ui.transactionDate')} required>
              <input
                type="date"
                className={inputCls}
                value={txForm.transactionDate}
                onChange={(e) => setTxForm({ ...txForm, transactionDate: e.target.value })}
                required
              />
            </FormField>
            <FormField label={t('finance.paymentMode')}>
              <select
                className={inputCls}
                value={txForm.paymentMode}
                onChange={(e) => {
                  const pm = e.target.value as FinancialTransaction['paymentMode'];
                  syncAccountsForMode(entryMode, txForm.accountHeadId, pm);
                }}
              >
                <option value="cash">{i18n.t('finance.cash')}</option>
                <option value="bank">{i18n.t('finance.bank')}</option>
                <option value="upi">UPI</option>
                <option value="cheque">{i18n.t('ui.otherCheque')}</option>
                <option value="journal">{i18n.t('finance.journal')}</option>
              </select>
            </FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label={i18n.t('ui.shgSelection')}>
              <select
                className={inputCls}
                value={txForm.shgId}
                onChange={(e) => setTxForm({ ...txForm, shgId: e.target.value, memberId: '' })}
              >
                <option value="">{i18n.t('ui.organizationLevelNoSpecificShg')}</option>
                {shgs.map((s) => (
                  <option key={s.id} value={s.id}>{s.code} — {language === 'mr' ? s.nameMr : s.nameEn}</option>
                ))}
              </select>
            </FormField>
            <FormField label={i18n.t('ui.memberSelectionWhereApplicable')}>
              <select
                className={inputCls}
                value={txForm.memberId}
                onChange={(e) => setTxForm({ ...txForm, memberId: e.target.value })}
              >
                <option value="">{i18n.t('ui.notMemberSpecific')}</option>
                {members
                  .filter((m) => !txForm.shgId || m.shgId === txForm.shgId)
                  .map((m) => (
                    <option key={m.id} value={m.id}>{m.memberCode} — {language === 'mr' ? m.fullNameMr : m.fullNameEn}</option>
                  ))}
              </select>
            </FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label={i18n.t('finance.accountHead')}>
              <select
                className={inputCls}
                value={txForm.accountHeadId}
                onChange={(e) => syncAccountsForMode(entryMode, e.target.value, txForm.paymentMode)}
              >
                {accountHeads.filter((ah) => !isSubledgerAccountHead(ah, accountHeads)).map((ah) => (
                  <option key={ah.id} value={ah.id}>{ah.code} — {language === 'mr' ? ah.nameMr : ah.nameEn}</option>
                ))}
              </select>
            </FormField>
            <FormField label={i18n.t('ui.amounteea8')} required>
              <input
                type="number"
                step="0.01"
                className={inputCls}
                value={txForm.amount}
                onChange={(e) => setTxForm({ ...txForm, amount: e.target.value })}
                placeholder="0.00"
                required
              />
            </FormField>
            <FormField label={i18n.t('public.refNumber')}>
              <input
                className={inputCls}
                value={txForm.referenceNumber}
                onChange={(e) => setTxForm({ ...txForm, referenceNumber: e.target.value })}
                placeholder={i18n.t('ui.utrChequeReceiptNo')}/>
            </FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg bg-surface-muted border border-surface-border">
            <FormField label={i18n.t('ui.debitAccountDr')} required>
              <select
                className={inputCls}
                value={txForm.debitAccountHeadId}
                onChange={(e) => setTxForm({ ...txForm, debitAccountHeadId: e.target.value })}
              >
                {accountHeads.filter((ah) => !isSubledgerAccountHead(ah, accountHeads)).map((ah) => (
                  <option key={ah.id} value={ah.id}>{ah.code} — {language === 'mr' ? ah.nameMr : ah.nameEn}</option>
                ))}
              </select>
            </FormField>
            <FormField label={i18n.t('ui.creditAccountCr')} required>
              <select
                className={inputCls}
                value={txForm.creditAccountHeadId}
                onChange={(e) => setTxForm({ ...txForm, creditAccountHeadId: e.target.value })}
              >
                {accountHeads.filter((ah) => !isSubledgerAccountHead(ah, accountHeads)).map((ah) => (
                  <option key={ah.id} value={ah.id}>{ah.code} — {language === 'mr' ? ah.nameMr : ah.nameEn}</option>
                ))}
              </select>
            </FormField>
          </div>

          <FormField label={i18n.t('ui.remarksNarration')} required>
            <input
              className={inputCls}
              value={txForm.narration}
              onChange={(e) => setTxForm({ ...txForm, narration: e.target.value })}
              placeholder={i18n.t('ui.describeVoucherDetails')} required
            />
          </FormField>

          <div className="flex items-center justify-between p-2.5 rounded-lg border border-dashed border-surface-border text-xs">
            <span className="flex items-center gap-1.5 text-slate-600">
              <Paperclip className="w-3.5 h-3.5" /> {txForm.attachmentName || 'Attach supporting voucher/receipt (optional)'}
            </span>
            <input type="file" className="text-[11px] max-w-[200px]" onChange={(e) => setTxForm({ ...txForm, attachmentName: e.target.files?.[0]?.name || '' })} />
          </div>

          <div className={`p-3 rounded-lg border text-xs flex items-center justify-between ${previewValidation.valid ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
            <span className="flex items-center gap-1.5 font-medium">
              <CheckCircle2 className="w-4 h-4" />
              Dr: {formatCurrency(previewValidation.totalDebitPaise, language)} | Cr: {formatCurrency(previewValidation.totalCreditPaise, language)}
            </span>
            <span className="font-semibold">{previewValidation.valid ? i18n.t('ui.doubleEntryBalanced') : i18n.t('ui.enterValidAmount')}</span>
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="outline" type="button" onClick={() => setTxModal(false)}>{t('app.cancel')}</Button>
            <Button type="submit" disabled={!previewValidation.valid}>{t('app.submit')}</Button>
          </div>
        </form>
      </Modal>

      {/* View Immutable Journal Voucher Modal */}
      <Modal open={Boolean(viewTx)} onClose={() => setViewTx(null)} title={viewTx ? i18n.t('ui.voucherNumberTitle', { number: viewTx.voucherNumber }) : ''} size="lg">
        {viewTx && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3 rounded-lg bg-surface-muted border border-surface-border">
              <div><span className="text-slate-500 block">{i18n.t('app.date')}</span><strong>{formatDate(viewTx.transactionDate, language)}</strong></div>
              <div><span className="text-slate-500 block">{i18n.t('ui.typeMode')}</span><strong>{viewTx.type} ({viewTx.paymentMode})</strong></div>
              <div><span className="text-slate-500 block">{i18n.t('ui.referenceNo')}</span><strong className="font-mono">{viewTx.referenceNumber || '—'}</strong></div>
              <div><span className="text-slate-500 block">{i18n.t('ui.maker6424')}</span><strong>{viewTx.createdByName}</strong></div>
              <div><span className="text-slate-500 block">{i18n.t('ui.approver')}</span><strong>{viewTx.approvedByName || 'Pending'}</strong></div>
              <div><span className="text-slate-500 block">{i18n.t('app.status')}</span><StatusBadge status={viewTx.status} /></div>
              <div className="col-span-2 sm:col-span-3"><span className="text-slate-500 block">{i18n.t('finance.narration')}</span><strong>{viewTx.narration}</strong></div>
            </div>
            <table className="w-full text-xs text-left border border-surface-border rounded-lg overflow-hidden">
              <thead className="bg-navy-50 text-navy-800">
                <tr><th className="px-3 py-2">{i18n.t('finance.accountHead')}</th><th className="px-3 py-2 text-right">{i18n.t('ui.debitDr')}</th><th className="px-3 py-2 text-right">{i18n.t('ui.creditCr')}</th></tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {viewTx.entries.map((e) => {
                  const ah = accountHeads.find((a) => a.id === e.accountHeadId);
                  return (
                    <tr key={e.id}>
                      <td className="px-3 py-2">{ah ? `${ah.code} — ${ah.nameEn}` : e.accountHeadId}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{e.debitPaise > 0 ? formatCurrency(e.debitPaise, language) : '—'}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{e.creditPaise > 0 ? formatCurrency(e.creditPaise, language) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="flex justify-end">
              <Button size="sm" variant="outline" onClick={() => setViewTx(null)}>{t('app.close')}</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Add Custom Account Head / Subaccount Modal */}
      <Modal open={acctModal} onClose={() => setAcctModal(false)} title={i18n.t('ui.addAccountHeadSubaccount')}>
        <form onSubmit={handleAddAccountHead} className="space-y-3" noValidate>
          <FormField label={i18n.t('ui.parentAccountOptionalCreatesASubaccount')}>
            <select
              className={inputCls}
              value={acctForm.parentAccountId}
              onChange={(e) => setAcctForm({ ...acctForm, parentAccountId: e.target.value })}
            >
              <option value="">{i18n.t('ui.noneTopLevelAccountHead')}</option>
              {accountHeads.filter((a) => !a.isSubAccount).map((a) => (
                <option key={a.id} value={a.id}>{a.code} — {a.nameEn}</option>
              ))}
            </select>
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label={i18n.t('ui.accountCode')} required><input className={inputCls} value={acctForm.code} onChange={(e) => setAcctForm({ ...acctForm, code: e.target.value })} placeholder="5003" required /></FormField>
            <FormField label={i18n.t('ui.category')}>
              <select className={inputCls} disabled={Boolean(acctForm.parentAccountId)} value={acctForm.category} onChange={(e) => setAcctForm({ ...acctForm, category: e.target.value as AccountCategory })}>
                <option value="asset">{i18n.t('ui.asset')}</option>
                <option value="liability">{i18n.t('ui.liability')}</option>
                <option value="equity">{i18n.t('ui.equity')}</option>
                <option value="income">{i18n.t('finance.income')}</option>
                <option value="expense">{i18n.t('finance.expense')}</option>
              </select>
            </FormField>
          </div>
          <FormField label={i18n.t('ui.nameEnglish')} required><input className={inputCls} value={acctForm.nameEn} onChange={(e) => setAcctForm({ ...acctForm, nameEn: e.target.value })} required /></FormField>
          <FormField label={i18n.t('ui.nameMarathi')}><input className={inputCls} value={acctForm.nameMr} onChange={(e) => setAcctForm({ ...acctForm, nameMr: e.target.value })} /></FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" type="button" onClick={() => setAcctModal(false)}>{t('app.cancel')}</Button>
            <Button type="submit">{t('app.save')}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
