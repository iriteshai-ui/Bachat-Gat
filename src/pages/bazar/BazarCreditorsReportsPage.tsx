import React, { useMemo, useState } from 'react';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';
import { Download, IndianRupee, Printer } from 'lucide-react';
import { computeCreditorIndividualLedger, computeFormats6And7, isBazarOrgWideRole } from '../../domain/bazarEngine';
import type { BazarPayment } from '../../domain/bazarTypes';
import { formatCurrency, fromPaise, toPaise } from '../../domain/money';
import { useApp } from '../../services/appContext';
import { evaluateExportAccess } from '../../domain/entitlements';
import { recordBazarPayment } from '../../services/bazarService';
import { exportToCsv, exportToExcel } from '../../services/exportUtils';
import {
  AccessRestricted,
  Badge,
  Button,
  Card,
  FormField,
  Modal,
  PageHeader,
  StatCard,
  Tabs,
  inputCls,
} from '../../components/ui';

export const BazarCreditorsReportsPage: React.FC = () => {
  const { t } = useTranslation();
  const { db, currentOrg, currentUser, currentMembership, session, can, entitlementCtx, mutateDb, notify } = useApp();

  const orgId = currentOrg?.id || '';
  const bazar = db.bazar;
  const [tab, setTab] = useState<'format4' | 'format5' | 'format6' | 'format7'>('format4');
  const [fromDate, setFromDate] = useState('2026-04-01');
  const [toDate, setToDate] = useState('2027-03-31');

  // Creditor scope: org-wide purchase/finance roles see the full
  // creditor ledger; cluster/SHG/self users only see creditor rows
  // tied to purchase bills in their scope (suppliers themselves
  // carry no cluster/SHG tag).
  const creditorRoleCodes = session.activeRoleCode ? [session.activeRoleCode] : currentMembership?.roleCodes || [];
  const isOrgWideCreditor =
    isBazarOrgWideRole(creditorRoleCodes) ||
    creditorRoleCodes.some((r) => ['bazar_purchase_dept', 'bazar_inventory_mgr', 'accountant', 'treasurer', 'auditor'].includes(r));
  const assignedShgs = currentMembership?.assignedShgIds || [];
  const assignedClusters = currentMembership?.assignedClusterIds || [];
  const scopedBillIds = useMemo(
    () =>
      new Set(
        (bazar?.purchaseBills || [])
          .filter(
            (b) =>
              b.organizationId === orgId &&
              (isOrgWideCreditor ||
                (b.shgId !== undefined && assignedShgs.includes(b.shgId)) ||
                (b.clusterId !== undefined && assignedClusters.includes(b.clusterId)))
          )
          .map((b) => b.id)
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bazar, orgId, isOrgWideCreditor, assignedShgs, assignedClusters]
  );
  const suppliers = useMemo(
    () =>
      (bazar?.suppliers || []).filter(
        (s) =>
          s.organizationId === orgId &&
          (isOrgWideCreditor ||
            (bazar?.purchaseBills || []).some((b) => b.supplierId === s.id && scopedBillIds.has(b.id)))
      ),
    [bazar, orgId, isOrgWideCreditor, scopedBillIds]
  );
  const [selectedSupplierId, setSelectedSupplierId] = useState(() => suppliers[0]?.id || '');

  const [payModalOpen, setPayModalOpen] = useState(false);
  const [payForm, setPayForm] = useState({
    supplierId: '',
    invoiceNumber: '',
    amountRs: '2000',
    transactionDate: new Date().toISOString().slice(0, 10),
    paymentMode: 'bank' as BazarPayment['paymentMode'],
    referenceNumber: `UTR-${Date.now().toString().slice(-6)}`,
    remarks: 'Supplier creditor settlement',
  });

  const canView = can('bazar_purchase', 'view').allowed || can('bazar_reports', 'view').allowed;
  const canCreatePay = can('bazar_purchase', 'create').allowed;
  // Role export permission AND plan export feature (evaluateExportAccess).
  const exportDecision = evaluateExportAccess(entitlementCtx, can('bazar_purchase', 'export').allowed || can('bazar_reports', 'export').allowed);
  const canExport = exportDecision.allowed;
  const exportDeniedReason = exportDecision.reason || i18n.t('ui.exportIsNotAvailable');

  const roleCodes = session.activeRoleCode ? [session.activeRoleCode] : currentMembership?.roleCodes || [];
  const actor = {
    userId: currentUser?.id || 'system',
    userName: currentUser?.name || 'System',
    roleCode: roleCodes[0] || 'bazar_purchase_dept',
    roleCodes,
  };

  const invalidDateRange = Boolean(fromDate && toDate && fromDate > toDate);

  const allCreditorTxs = useMemo(
    () =>
      (bazar?.creditorTransactions || [])
        .filter(
          (c) =>
            c.organizationId === orgId &&
            (isOrgWideCreditor || (c.purchaseBillId !== undefined && scopedBillIds.has(c.purchaseBillId)))
        )
        .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt)),
    [bazar, orgId, isOrgWideCreditor, scopedBillIds]
  );

  const format4Rows = useMemo(
    () =>
      invalidDateRange
        ? []
        : allCreditorTxs.filter(
            (c) => (!fromDate || c.date >= fromDate) && (!toDate || c.date <= toDate)
          ),
    [allCreditorTxs, fromDate, toDate, invalidDateRange]
  );

  const format4Totals = useMemo(() => {
    const totalDebit = format4Rows.reduce((s, r) => s + r.debitPaise, 0);
    const totalCredit = format4Rows.reduce((s, r) => s + r.creditPaise, 0);
    // Opening payable at period start = supplier opening balances
    // PLUS creditor movement before fromDate. Omitting it (or using
    // supplier opening alone for a later fromDate) understated the
    // outstanding and broke the tie to the creditors GL head.
    const supplierOpeningPaise = isOrgWideCreditor ? suppliers.reduce((sum, sup) => sum + sup.openingBalancePaise, 0) : 0;
    const prePeriodNetPaise = invalidDateRange
      ? 0
      : allCreditorTxs
          .filter((c) => fromDate && c.date < fromDate)
          .reduce((sum, c) => sum + c.creditPaise - c.debitPaise, 0);
    const openingBalancePaise = supplierOpeningPaise + prePeriodNetPaise;
    return {
      totalDebit,
      totalCredit,
      supplierOpeningPaise,
      openingBalancePaise,
      outstandingPayable: openingBalancePaise + totalCredit - totalDebit,
    };
  }, [format4Rows, suppliers, allCreditorTxs, fromDate, invalidDateRange, isOrgWideCreditor]);

  const activeSupplier = suppliers.find((s) => s.id === selectedSupplierId) || suppliers[0];
  const format5Ledger = useMemo(() => {
    if (!activeSupplier) return null;
    if (invalidDateRange) return null;
    return computeCreditorIndividualLedger(
      // Scoped view excludes the org-level supplier opening balance.
      isOrgWideCreditor ? activeSupplier : { ...activeSupplier, openingBalancePaise: 0 },
      allCreditorTxs,
      fromDate || undefined,
      toDate || undefined
    );
  }, [activeSupplier, allCreditorTxs, fromDate, toDate, invalidDateRange, isOrgWideCreditor]);

  const formats67 = useMemo(
    () =>
      invalidDateRange
        ? { format6Rows: [], format7Rows: [] }
        : computeFormats6And7(
            (bazar?.purchaseRegister || []).filter(
              (r) => r.organizationId === orgId && (isOrgWideCreditor || scopedBillIds.has(r.purchaseBillId))
            ),
            fromDate || undefined,
            toDate || undefined
          ),
    [bazar, orgId, fromDate, toDate, invalidDateRange, isOrgWideCreditor, scopedBillIds]
  );

  const categoryTotals = useMemo(() => {
    const m = new Map<string, { category: string; totalQty: number; totalCostPaise: number }>();
    formats67.format6Rows.forEach((r) => {
      const cur = m.get(r.itemGroup) || { category: r.itemGroup, totalQty: 0, totalCostPaise: 0 };
      cur.totalQty += r.quantity;
      cur.totalCostPaise += r.purchaseCostPaise;
      m.set(r.itemGroup, cur);
    });
    return Array.from(m.values());
  }, [formats67]);

  const grandTotalPurchaseCostPaise = useMemo(
    () => formats67.format7Rows.reduce((s, r) => s + r.purchaseCostPaise, 0),
    [formats67]
  );

  if (!canView) {
    return <AccessRestricted reason={i18n.t('ui.noPermissionCreditors')} />;
  }

  const handleRecordSupplierPayment = (e: React.FormEvent) => {
    e.preventDefault();
    const sup = suppliers.find((s) => s.id === payForm.supplierId);
    if (!sup) { notify('error', i18n.t('ui.selectASupplier')); return; }
    if (payForm.amountRs.trim() === '' || !Number.isFinite(Number(payForm.amountRs))) {
      notify('error', i18n.t('ui.paymentAmountMustBeAValidNumberGreaterThan0'));
      return;
    }
    const res = recordBazarPayment(
        db,
        {
          organizationId: orgId,
          transactionDate: payForm.transactionDate,
          direction: 'supplier_payment',
          invoiceNumber: payForm.invoiceNumber || 'ON-ACCOUNT',
          supplierId: sup.id,
          payer: currentOrg?.nameEn || 'Organization',
          payee: sup.name,
          amountPaise: toPaise(Number(payForm.amountRs)),
          paymentMode: payForm.paymentMode,
          referenceNumber: payForm.referenceNumber,
          remarks: payForm.remarks,
        },
        actor
      );
    if (res.ok) mutateDb(() => res.db);
    notify(res.ok ? 'success' : 'error', res.message);
    if (res.ok) setPayModalOpen(false);
  };

  const exportTab = (asExcel: boolean) => {
    if (invalidDateRange) {
      notify('error', i18n.t('ui.fixTheInvalidDateRangeBeforeExporting'));
      return;
    }
    if (!canExport) {
      notify('error', exportDeniedReason);
      return;
    }
    if (tab === 'format4') {
      const headers = [i18n.t('ui.srNo'), i18n.t('app.date'), i18n.t('ui.invoiceNumber'), i18n.t('ui.nameOfParty'), i18n.t('ui.purchaseReturnCreditNote'), i18n.t('ui.paymentTransactionDetails'), i18n.t('ui.amountDebit'), i18n.t('ui.amountCredit')];
      const rows = [
        ['', fromDate, 'OPENING', 'Opening Balance Payable (all suppliers)', '-', '-', '', fromPaise(format4Totals.openingBalancePaise)],
        ...format4Rows.map((r, i) => [i + 1, r.date, r.invoiceNumber, r.partyName, r.purchaseReturnOrCreditNote || '-', r.paymentDetails || '-', fromPaise(r.debitPaise), fromPaise(r.creditPaise)]),
      ];
      const footer = ['', '', '', 'Closing Outstanding Payable', '', '', fromPaise(format4Totals.totalDebit), fromPaise(format4Totals.openingBalancePaise + format4Totals.totalCredit)];
      if (asExcel) exportToExcel('Format4-Creditor-Ledger.xls', i18n.t('ui.format4CreditorLedger'), headers, rows, footer);
      else exportToCsv('Format4-Creditor-Ledger.csv', headers, rows, footer);
    } else if (tab === 'format5') {
      if (!format5Ledger) {
        notify('error', i18n.t('ui.noSupplierLedgerIsVisibleToExport'));
        return;
      }
      const headers = [i18n.t('ui.srNo'), i18n.t('app.date'), i18n.t('ui.invoiceNumber'), i18n.t('ui.purchaseReturnCreditNote'), i18n.t('ui.paymentTransactionDetails'), i18n.t('finance.debit'), i18n.t('finance.credit'), i18n.t('ui.balance')];
      const rows = [
        ['', fromDate, 'OPENING', '-', 'Opening Balance Payable', '', '', fromPaise(format5Ledger.openingBalancePaise)],
        ...format5Ledger.rows.map((r, i) => [i + 1, r.date, r.invoiceNumber, r.purchaseReturnOrCreditNote || '-', r.paymentDetails || '-', fromPaise(r.debitPaise), fromPaise(r.creditPaise), fromPaise(r.runningBalancePaise)]),
      ];
      const footer = ['', '', '', '', 'Closing Payable', fromPaise(format5Ledger.totalDebitPaise), fromPaise(format5Ledger.totalCreditPaise), fromPaise(format5Ledger.closingBalancePaise)];
      if (asExcel) exportToExcel(`Format5-${format5Ledger.supplier.name}.xls`, `Format 5 ${format5Ledger.supplier.name}`, headers, rows, footer);
      else exportToCsv(`Format5-${format5Ledger.supplier.name}.csv`, headers, rows, footer);
    } else if (tab === 'format6') {
      const headers = [i18n.t('ui.srNo'), i18n.t('ui.itemGroupCategory'), i18n.t('ui.itemCode'), i18n.t('ui.itemName'), i18n.t('ui.quantityKgNos6755'), i18n.t('ui.purchaseCost')];
      const rows = formats67.format6Rows.map((r, i) => [i + 1, r.itemGroup, r.itemCode, r.itemName, r.quantity, fromPaise(r.purchaseCostPaise)]);
      if (asExcel) exportToExcel('Format6-Category-Purchase-Report.xls', i18n.t('ui.format6NotAccounting'), headers, rows);
      else exportToCsv('Format6-Category-Purchase-Report.csv', headers, rows);
    } else if (tab === 'format7') {
      const headers = [i18n.t('ui.srNo'), i18n.t('ui.nameOfItem'), i18n.t('ui.itemCode'), i18n.t('ui.groupCode'), i18n.t('ui.quantityKgNos6755'), i18n.t('ui.purchaseCost')];
      const rows = formats67.format7Rows.map((r, i) => [i + 1, r.itemName, r.itemCode, r.groupCode, r.quantity, fromPaise(r.purchaseCostPaise)]);
      if (asExcel) exportToExcel('Format7-Item-Purchase-Report.xls', i18n.t('ui.format7NotAccounting'), headers, rows);
      else exportToCsv('Format7-Item-Purchase-Report.csv', headers, rows);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('bazar.creditorsAndFormats')}
        subtitle={i18n.t('ui.exactSundryCreditorAccountLedgersFormats45Pue9586b')} actions={
          canCreatePay && (
            <Button
              size="sm"
              onClick={() => {
                setPayForm((p) => ({ ...p, supplierId: activeSupplier?.id || suppliers[0]?.id || '' }));
                setPayModalOpen(true);
              }}
            >
              <IndianRupee className="w-4 h-4" /> {i18n.t('ui.recordSupplierPayment')} </Button>
          )
        }
      />

      <Tabs
        activeId={tab}
        onChange={(k) => setTab(k as typeof tab)}
        tabs={[
          { id: 'format4', label: t('bazar.format4Title'), count: format4Rows.length },
          { id: 'format5', label: t('bazar.format5Title') },
          { id: 'format6', label: t('bazar.format6Title'), count: formats67.format6Rows.length },
          { id: 'format7', label: t('bazar.format7Title'), count: formats67.format7Rows.length },
        ]}
      />

      <Card className="no-print">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap gap-3">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">{i18n.t('ui.fromDate')}</label>
              <input type="date" className={inputCls} value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">{i18n.t('ui.toDate')}</label>
              <input type="date" className={inputCls} value={toDate} onChange={(e) => setToDate(e.target.value)} />
            </div>
            {!invalidDateRange && tab === 'format5' && (
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">{i18n.t('ui.nameOfPartySupplier')}</label>
                <select className={inputCls} value={activeSupplier?.id || ''} onChange={(e) => setSelectedSupplierId(e.target.value)}>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
            )}
          </div>
          <div className="flex gap-1.5">
            <Button size="sm" variant="outline" onClick={() => exportTab(false)}><Download className="w-3.5 h-3.5" /> CSV</Button>
            <Button size="sm" variant="outline" onClick={() => exportTab(true)}><Download className="w-3.5 h-3.5" /> Excel</Button>
            <Button size="sm" variant="outline" onClick={() => window.print()}><Printer className="w-3.5 h-3.5" /> {i18n.t('app.printPdf')}</Button>
          </div>
        </div>
      </Card>

      {invalidDateRange && (
        <Card>
          <p className="text-sm text-rose-800">
            Invalid date range: From Date ({fromDate}) is after To Date ({toDate}). No report is
            shown or exported until the range is fixed.
          </p>
        </Card>
      )}

      {!invalidDateRange && tab === 'format4' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <StatCard label={i18n.t('ui.openingBalancePayable')} value={formatCurrency(format4Totals.openingBalancePaise)} tone="amber" />
            <StatCard label={i18n.t('ui.totalCreditsCreditPurchases')} value={formatCurrency(format4Totals.totalCredit)} tone="navy" />
            <StatCard label={i18n.t('ui.totalDebitsPaymentsReturns')} value={formatCurrency(format4Totals.totalDebit)} tone="emerald" />
            <StatCard label={i18n.t('ui.outstandingPayable')} value={formatCurrency(format4Totals.outstandingPayable)} tone={format4Totals.outstandingPayable > 0 ? 'rose' : 'emerald'} />
          </div>

          <Card title={t('bazar.format4Title')} subtitle={i18n.t('ui.exactPdfPage6ColumnsAutoUpdatedFromCreditPur2472c4')}>
            <div className="overflow-x-auto border border-surface-border rounded-lg">
              <table className="w-full text-xs text-left">
                <thead className="bg-surface-muted border-b border-surface-border">
                  <tr>
                    <th className="px-3 py-2">{i18n.t('ui.srNo')}</th>
                    <th className="px-3 py-2">{i18n.t('app.date')}</th>
                    <th className="px-3 py-2">{i18n.t('ui.invoiceNumber')}</th>
                    <th className="px-3 py-2">{i18n.t('ui.nameOfParty')}</th>
                    <th className="px-3 py-2">{i18n.t('ui.purchaseReturnCreditNote')}</th>
                    <th className="px-3 py-2">{i18n.t('ui.paymentTransactionDetails')}</th>
                    <th className="px-3 py-2 text-right">{i18n.t('ui.amountDebit')}</th>
                    <th className="px-3 py-2 text-right">{i18n.t('ui.amountCredit')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  <tr className="bg-amber-50 font-semibold">
                    <td className="px-3 py-2">—</td>
                    <td className="px-3 py-2">{fromDate}</td>
                    <td className="px-3 py-2 font-mono">{i18n.t('ui.opening')}</td>
                    <td className="px-3 py-2">{i18n.t('ui.openingBalancePayableAllSuppliers')}</td>
                    <td className="px-3 py-2">-</td>
                    <td className="px-3 py-2 text-slate-600">{i18n.t('ui.supplierOpeningMovementBeforePeriod')}</td>
                    <td className="px-3 py-2 text-right">-</td>
                    <td className="px-3 py-2 text-right text-rose-700">{formatCurrency(format4Totals.openingBalancePaise)}</td>
                  </tr>
                  {format4Rows.map((r, i) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2">{i + 1}</td>
                      <td className="px-3 py-2">{r.date}</td>
                      <td className="px-3 py-2 font-mono font-semibold">{r.invoiceNumber}</td>
                      <td className="px-3 py-2 font-medium">{r.partyName}</td>
                      <td className="px-3 py-2">{r.purchaseReturnOrCreditNote || '-'}</td>
                      <td className="px-3 py-2 text-slate-600">{r.paymentDetails || '-'}</td>
                      <td className="px-3 py-2 text-right text-emerald-700 font-semibold">{r.debitPaise > 0 ? formatCurrency(r.debitPaise) : '-'}</td>
                      <td className="px-3 py-2 text-right text-rose-700 font-semibold">{r.creditPaise > 0 ? formatCurrency(r.creditPaise) : '-'}</td>
                    </tr>
                  ))}
                  <tr className="bg-navy-50 font-bold text-navy-900">
                    <td colSpan={6} className="px-3 py-2 text-right">{i18n.t('ui.closingOutstandingPayableOpeningCreditsDebits')}</td>
                    <td className="px-3 py-2 text-right">{formatCurrency(format4Totals.totalDebit)}</td>
                    <td className="px-3 py-2 text-right">{formatCurrency(format4Totals.openingBalancePaise + format4Totals.totalCredit)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {tab === 'format5' && format5Ledger && (
        <Card
          title={i18n.t('ui.format5Party', { format: t('bazar.format5Title'), name: format5Ledger.supplier.name })}
          subtitle={i18n.t('ui.exactPdfPage8ColumnsWithTransactionWiseRunni3577ed')} action={<Badge tone={format5Ledger.closingBalancePaise > 0 ? 'red' : 'green'}>Closing Payable: {formatCurrency(format5Ledger.closingBalancePaise)}</Badge>}
        >
          <div className="overflow-x-auto border border-surface-border rounded-lg">
            <table className="w-full text-xs text-left">
              <thead className="bg-surface-muted border-b border-surface-border">
                <tr>
                  <th className="px-3 py-2">{i18n.t('ui.srNo')}</th>
                  <th className="px-3 py-2">{i18n.t('app.date')}</th>
                  <th className="px-3 py-2">{i18n.t('ui.invoiceNumber')}</th>
                  <th className="px-3 py-2">{i18n.t('ui.purchaseReturnCreditNote')}</th>
                  <th className="px-3 py-2">{i18n.t('ui.paymentTransactionDetails')}</th>
                  <th className="px-3 py-2 text-right">{i18n.t('finance.debit')}</th>
                  <th className="px-3 py-2 text-right">{i18n.t('finance.credit')}</th>
                  <th className="px-3 py-2 text-right">{i18n.t('ui.balance')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                <tr className="bg-amber-50 font-semibold">
                  <td className="px-3 py-2">—</td>
                  <td className="px-3 py-2">{fromDate}</td>
                  <td className="px-3 py-2 font-mono">{i18n.t('ui.opening')}</td>
                  <td className="px-3 py-2">-</td>
                  <td className="px-3 py-2 text-slate-600">{i18n.t('ui.openingBalancePayable')}</td>
                  <td className="px-3 py-2 text-right">-</td>
                  <td className="px-3 py-2 text-right">-</td>
                  <td className="px-3 py-2 text-right font-bold text-navy-900">{formatCurrency(format5Ledger.openingBalancePaise)}</td>
                </tr>
                {format5Ledger.rows.map((r, i) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2">{i + 1}</td>
                    <td className="px-3 py-2">{r.date}</td>
                    <td className="px-3 py-2 font-mono font-semibold">{r.invoiceNumber}</td>
                    <td className="px-3 py-2">{r.purchaseReturnOrCreditNote || '-'}</td>
                    <td className="px-3 py-2 text-slate-600">{r.paymentDetails || '-'}</td>
                    <td className="px-3 py-2 text-right text-emerald-700">{r.debitPaise > 0 ? formatCurrency(r.debitPaise) : '-'}</td>
                    <td className="px-3 py-2 text-right text-rose-700">{r.creditPaise > 0 ? formatCurrency(r.creditPaise) : '-'}</td>
                    <td className="px-3 py-2 text-right font-bold text-navy-900">{formatCurrency(r.runningBalancePaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {!invalidDateRange && tab === 'format6' && (
        <div className="space-y-4">
          <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">
            {t('bazar.format6Title')} — {t('bazar.notForAccounting')}
          </div>
          <Card title={t('bazar.format6Title')} subtitle={i18n.t('ui.exactPdfPage9ColumnsWithCategoryGroupTotals')}>
            <div className="overflow-x-auto border border-surface-border rounded-lg mb-4">
              <table className="w-full text-xs text-left">
                <thead className="bg-surface-muted border-b border-surface-border">
                  <tr>
                    <th className="px-3 py-2">{i18n.t('ui.srNo')}</th>
                    <th className="px-3 py-2">{i18n.t('ui.itemGroupCategory')}</th>
                    <th className="px-3 py-2">{i18n.t('ui.itemCode')}</th>
                    <th className="px-3 py-2">{i18n.t('ui.itemName')}</th>
                    <th className="px-3 py-2 text-right">{i18n.t('ui.quantityKgNos6755')}</th>
                    <th className="px-3 py-2 text-right">{i18n.t('ui.purchaseCost')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {formats67.format6Rows.map((r, i) => (
                    <tr key={`${r.itemGroup}-${r.itemCode}`}>
                      <td className="px-3 py-2">{i + 1}</td>
                      <td className="px-3 py-2 font-semibold">{r.itemGroup}</td>
                      <td className="px-3 py-2 font-mono">{r.itemCode}</td>
                      <td className="px-3 py-2">{r.itemName}</td>
                      <td className="px-3 py-2 text-right">{r.quantity}</td>
                      <td className="px-3 py-2 text-right font-bold">{formatCurrency(r.purchaseCostPaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {categoryTotals.map((ct) => (
                <div key={ct.category} className="p-3 rounded-lg bg-surface-muted border border-surface-border text-xs flex justify-between items-center">
                  <div>
                    <div className="font-bold text-navy-900">{i18n.t('ui.groupName', { name: ct.category })}</div>
                    <div className="text-slate-500">Total Qty: {ct.totalQty}</div>
                  </div>
                  <div className="font-bold text-navy-900">{formatCurrency(ct.totalCostPaise)}</div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {!invalidDateRange && tab === 'format7' && (
        <div className="space-y-4">
          <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">
            {t('bazar.format7Title')} — {t('bazar.notForAccounting')}
          </div>
          <Card
            title={t('bazar.format7Title')}
            subtitle={i18n.t('ui.exactPdfPage10Columns')} action={<Badge tone="navy">Grand Total: {formatCurrency(grandTotalPurchaseCostPaise)}</Badge>}
          >
            <div className="overflow-x-auto border border-surface-border rounded-lg">
              <table className="w-full text-xs text-left">
                <thead className="bg-surface-muted border-b border-surface-border">
                  <tr>
                    <th className="px-3 py-2">{i18n.t('ui.srNo')}</th>
                    <th className="px-3 py-2">{i18n.t('ui.nameOfItem')}</th>
                    <th className="px-3 py-2">{i18n.t('ui.itemCode')}</th>
                    <th className="px-3 py-2">{i18n.t('ui.groupCode')}</th>
                    <th className="px-3 py-2 text-right">{i18n.t('ui.quantityKgNos6755')}</th>
                    <th className="px-3 py-2 text-right">{i18n.t('ui.purchaseCost')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {formats67.format7Rows.map((r, i) => (
                    <tr key={r.itemCode}>
                      <td className="px-3 py-2">{i + 1}</td>
                      <td className="px-3 py-2 font-semibold">{r.itemName}</td>
                      <td className="px-3 py-2 font-mono">{r.itemCode}</td>
                      <td className="px-3 py-2">{r.groupCode}</td>
                      <td className="px-3 py-2 text-right">{r.quantity}</td>
                      <td className="px-3 py-2 text-right font-bold">{formatCurrency(r.purchaseCostPaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      <Modal open={payModalOpen} onClose={() => setPayModalOpen(false)} title={i18n.t('ui.recordSupplierCreditorPayment')} size="sm">
        <form onSubmit={handleRecordSupplierPayment} className="space-y-3">
          <FormField label={i18n.t('ui.supplierCreditor')} required>
            <select className={inputCls} value={payForm.supplierId} onChange={(e) => setPayForm({ ...payForm, supplierId: e.target.value })} required>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label={i18n.t('app.date')} required><input type="date" className={inputCls} value={payForm.transactionDate} onChange={(e) => setPayForm({ ...payForm, transactionDate: e.target.value })} required /></FormField>
            <FormField label={i18n.t('ui.amounteea8')} required><input type="number" step="0.01" className={inputCls} value={payForm.amountRs} onChange={(e) => setPayForm({ ...payForm, amountRs: e.target.value })} required /></FormField>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FormField label={i18n.t('ui.againstInvoice')}><input className={inputCls} value={payForm.invoiceNumber} onChange={(e) => setPayForm({ ...payForm, invoiceNumber: e.target.value })} placeholder="INV-..." /></FormField>
            <FormField label={i18n.t('finance.paymentMode')}>
              <select className={inputCls} value={payForm.paymentMode} onChange={(e) => setPayForm({ ...payForm, paymentMode: e.target.value as BazarPayment['paymentMode'] })}>
                <option value="bank">{i18n.t('ui.bankTransfer')}</option>
                <option value="upi">UPI</option>
                <option value="cash">{i18n.t('finance.cash')}</option>
              </select>
            </FormField>
          </div>
          <FormField label={i18n.t('ui.utrReferenceNumber')} required><input className={inputCls} value={payForm.referenceNumber} onChange={(e) => setPayForm({ ...payForm, referenceNumber: e.target.value })} required /></FormField>
          <FormField label={i18n.t('ui.remarks')}><input className={inputCls} value={payForm.remarks} onChange={(e) => setPayForm({ ...payForm, remarks: e.target.value })} /></FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setPayModalOpen(false)}>{i18n.t('app.cancel')}</Button>
            <Button type="submit" size="sm">{i18n.t('ui.postPayment')}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
