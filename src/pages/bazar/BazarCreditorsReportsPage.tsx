import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, IndianRupee, Printer } from 'lucide-react';
import { computeCreditorIndividualLedger, computeFormats6And7 } from '../../domain/bazarEngine';
import type { BazarPayment } from '../../domain/bazarTypes';
import { formatCurrency, fromPaise, toPaise } from '../../domain/money';
import { useApp } from '../../services/appContext';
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
  const { db, currentOrg, currentUser, currentMembership, session, can, mutateDb, notify } = useApp();

  const orgId = currentOrg?.id || '';
  const bazar = db.bazar;
  const [tab, setTab] = useState<'format4' | 'format5' | 'format6' | 'format7'>('format4');
  const [fromDate, setFromDate] = useState('2026-04-01');
  const [toDate, setToDate] = useState('2027-03-31');

  const suppliers = useMemo(
    () => (bazar?.suppliers || []).filter((s) => s.organizationId === orgId),
    [bazar, orgId]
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
  const canExport = can('bazar_purchase', 'export').allowed || can('bazar_reports', 'export').allowed;

  const roleCodes = session.activeRoleCode ? [session.activeRoleCode] : currentMembership?.roleCodes || [];
  const actor = {
    userId: currentUser?.id || 'system',
    userName: currentUser?.name || 'System',
    roleCode: roleCodes[0] || 'bazar_purchase_dept',
    roleCodes,
  };

  const format4Rows = useMemo(
    () =>
      (bazar?.creditorTransactions || []).filter(
        (c) =>
          c.organizationId === orgId &&
          (!fromDate || c.date >= fromDate) &&
          (!toDate || c.date <= toDate)
      ),
    [bazar, orgId, fromDate, toDate]
  );

  const format4Totals = useMemo(() => {
    const totalDebit = format4Rows.reduce((s, r) => s + r.debitPaise, 0);
    const totalCredit = format4Rows.reduce((s, r) => s + r.creditPaise, 0);
    const opening = suppliers.reduce((sum, sup) => sum + sup.openingBalancePaise, 0);
    return { totalDebit, totalCredit, outstandingPayable: opening + totalCredit - totalDebit };
  }, [format4Rows, suppliers]);

  const activeSupplier = suppliers.find((s) => s.id === selectedSupplierId) || suppliers[0];
  const format5Ledger = useMemo(() => {
    if (!activeSupplier) return null;
    return computeCreditorIndividualLedger(
      activeSupplier,
      (bazar?.creditorTransactions || []).filter((c) => c.organizationId === orgId),
      fromDate || undefined,
      toDate || undefined
    );
  }, [activeSupplier, bazar, orgId, fromDate, toDate]);

  const formats67 = useMemo(
    () =>
      computeFormats6And7(
        (bazar?.purchaseRegister || []).filter((r) => r.organizationId === orgId),
        fromDate || undefined,
        toDate || undefined
      ),
    [bazar, orgId, fromDate, toDate]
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
    return <AccessRestricted reason="You do not have permission to view Creditor Ledgers or Purchase Reports." />;
  }

  const handleRecordSupplierPayment = (e: React.FormEvent) => {
    e.preventDefault();
    const sup = suppliers.find((s) => s.id === payForm.supplierId);
    if (!sup) { notify('error', 'Select a supplier.'); return; }
    if (payForm.amountRs.trim() === '' || !Number.isFinite(Number(payForm.amountRs))) {
      notify('error', 'Payment amount must be a valid number greater than ₹0.');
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
    if (!canExport) {
      notify('error', 'Your role does not have export permission.');
      return;
    }
    if (tab === 'format4') {
      const headers = ['Sr. No.', 'Date', 'Invoice Number', 'Name of Party', 'Purchase Return / Credit Note', 'Payment Transaction Details', 'Amount Debit', 'Amount Credit'];
      const rows = format4Rows.map((r, i) => [i + 1, r.date, r.invoiceNumber, r.partyName, r.purchaseReturnOrCreditNote || '-', r.paymentDetails || '-', fromPaise(r.debitPaise), fromPaise(r.creditPaise)]);
      if (asExcel) exportToExcel('Format4-Creditor-Ledger.xls', 'Format 4 Sundry Creditor Ledger', headers, rows);
      else exportToCsv('Format4-Creditor-Ledger.csv', headers, rows);
    } else if (tab === 'format5' && format5Ledger) {
      const headers = ['Sr. No.', 'Date', 'Invoice Number', 'Purchase Return / Credit Note', 'Payment Transaction Details', 'Debit', 'Credit', 'Balance'];
      const rows = format5Ledger.rows.map((r, i) => [i + 1, r.date, r.invoiceNumber, r.purchaseReturnOrCreditNote || '-', r.paymentDetails || '-', fromPaise(r.debitPaise), fromPaise(r.creditPaise), fromPaise(r.runningBalancePaise)]);
      if (asExcel) exportToExcel(`Format5-${format5Ledger.supplier.name}.xls`, `Format 5 ${format5Ledger.supplier.name}`, headers, rows);
      else exportToCsv(`Format5-${format5Ledger.supplier.name}.csv`, headers, rows);
    } else if (tab === 'format6') {
      const headers = ['Sr. No.', 'Item Group / Category', 'Item Code', 'Item Name', 'Quantity Kg / Nos', 'Purchase Cost'];
      const rows = formats67.format6Rows.map((r, i) => [i + 1, r.itemGroup, r.itemCode, r.itemName, r.quantity, fromPaise(r.purchaseCostPaise)]);
      if (asExcel) exportToExcel('Format6-Category-Purchase-Report.xls', 'Format 6 (NOT FOR ACCOUNTING)', headers, rows);
      else exportToCsv('Format6-Category-Purchase-Report.csv', headers, rows);
    } else {
      const headers = ['Sr. No.', 'Name of Item', 'Item Code', 'Group Code', 'Quantity Kg / Nos', 'Purchase Cost'];
      const rows = formats67.format7Rows.map((r, i) => [i + 1, r.itemName, r.itemCode, r.groupCode, r.quantity, fromPaise(r.purchaseCostPaise)]);
      if (asExcel) exportToExcel('Format7-Item-Purchase-Report.xls', 'Format 7 (NOT FOR ACCOUNTING)', headers, rows);
      else exportToCsv('Format7-Item-Purchase-Report.csv', headers, rows);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('bazar.creditorsAndFormats')}
        subtitle="Exact Sundry Creditor Account Ledgers (Formats 4 & 5) & Purchase Analytical Reports (Formats 6 & 7)"
        actions={
          canCreatePay && (
            <Button
              size="sm"
              onClick={() => {
                setPayForm((p) => ({ ...p, supplierId: activeSupplier?.id || suppliers[0]?.id || '' }));
                setPayModalOpen(true);
              }}
            >
              <IndianRupee className="w-4 h-4" /> Record Supplier Payment
            </Button>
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
              <label className="block text-[11px] text-slate-500 mb-1">From Date</label>
              <input type="date" className={inputCls} value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">To Date</label>
              <input type="date" className={inputCls} value={toDate} onChange={(e) => setToDate(e.target.value)} />
            </div>
            {tab === 'format5' && (
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Name of Party (Supplier)</label>
                <select className={inputCls} value={activeSupplier?.id || ''} onChange={(e) => setSelectedSupplierId(e.target.value)}>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
            )}
          </div>
          <div className="flex gap-1.5">
            <Button size="sm" variant="outline" onClick={() => exportTab(false)}><Download className="w-3.5 h-3.5" /> CSV</Button>
            <Button size="sm" variant="outline" onClick={() => exportTab(true)}><Download className="w-3.5 h-3.5" /> Excel</Button>
            <Button size="sm" variant="outline" onClick={() => window.print()}><Printer className="w-3.5 h-3.5" /> Print / PDF</Button>
          </div>
        </div>
      </Card>

      {tab === 'format4' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <StatCard label="Total Credits (Credit Purchases)" value={formatCurrency(format4Totals.totalCredit)} tone="navy" />
            <StatCard label="Total Debits (Payments + Returns)" value={formatCurrency(format4Totals.totalDebit)} tone="emerald" />
            <StatCard label="Outstanding Payable" value={formatCurrency(format4Totals.outstandingPayable)} tone={format4Totals.outstandingPayable > 0 ? 'rose' : 'emerald'} />
          </div>

          <Card title={t('bazar.format4Title')} subtitle="Exact PDF Page 6 columns — auto-updated from Credit Purchase Bills, Purchase Returns & Supplier Payments">
            <div className="overflow-x-auto border border-surface-border rounded-lg">
              <table className="w-full text-xs text-left">
                <thead className="bg-surface-muted border-b border-surface-border">
                  <tr>
                    <th className="px-3 py-2">Sr. No.</th>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Invoice Number</th>
                    <th className="px-3 py-2">Name of Party</th>
                    <th className="px-3 py-2">Purchase Return / Credit Note</th>
                    <th className="px-3 py-2">Payment Transaction Details</th>
                    <th className="px-3 py-2 text-right">Amount Debit</th>
                    <th className="px-3 py-2 text-right">Amount Credit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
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
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {tab === 'format5' && format5Ledger && (
        <Card
          title={`${t('bazar.format5Title')} — Name of Party: ${format5Ledger.supplier.name}`}
          subtitle="Exact PDF Page 8 columns with transaction-wise running balance"
          action={<Badge tone={format5Ledger.closingBalancePaise > 0 ? 'red' : 'green'}>Closing Payable: {formatCurrency(format5Ledger.closingBalancePaise)}</Badge>}
        >
          <div className="overflow-x-auto border border-surface-border rounded-lg">
            <table className="w-full text-xs text-left">
              <thead className="bg-surface-muted border-b border-surface-border">
                <tr>
                  <th className="px-3 py-2">Sr. No.</th>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Invoice Number</th>
                  <th className="px-3 py-2">Purchase Return / Credit Note</th>
                  <th className="px-3 py-2">Payment Transaction Details</th>
                  <th className="px-3 py-2 text-right">Debit</th>
                  <th className="px-3 py-2 text-right">Credit</th>
                  <th className="px-3 py-2 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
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

      {tab === 'format6' && (
        <div className="space-y-4">
          <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">
            {t('bazar.format6Title')} — {t('bazar.notForAccounting')}
          </div>
          <Card title={t('bazar.format6Title')} subtitle="Exact PDF Page 9 columns with Category / Group Totals">
            <div className="overflow-x-auto border border-surface-border rounded-lg mb-4">
              <table className="w-full text-xs text-left">
                <thead className="bg-surface-muted border-b border-surface-border">
                  <tr>
                    <th className="px-3 py-2">Sr. No.</th>
                    <th className="px-3 py-2">Item Group / Category</th>
                    <th className="px-3 py-2">Item Code</th>
                    <th className="px-3 py-2">Item Name</th>
                    <th className="px-3 py-2 text-right">Quantity Kg / Nos</th>
                    <th className="px-3 py-2 text-right">Purchase Cost</th>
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
                    <div className="font-bold text-navy-900">Group {ct.category}</div>
                    <div className="text-slate-500">Total Qty: {ct.totalQty}</div>
                  </div>
                  <div className="font-bold text-navy-900">{formatCurrency(ct.totalCostPaise)}</div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {tab === 'format7' && (
        <div className="space-y-4">
          <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">
            {t('bazar.format7Title')} — {t('bazar.notForAccounting')}
          </div>
          <Card
            title={t('bazar.format7Title')}
            subtitle="Exact PDF Page 10 columns"
            action={<Badge tone="navy">Grand Total: {formatCurrency(grandTotalPurchaseCostPaise)}</Badge>}
          >
            <div className="overflow-x-auto border border-surface-border rounded-lg">
              <table className="w-full text-xs text-left">
                <thead className="bg-surface-muted border-b border-surface-border">
                  <tr>
                    <th className="px-3 py-2">Sr. No.</th>
                    <th className="px-3 py-2">Name of Item</th>
                    <th className="px-3 py-2">Item Code</th>
                    <th className="px-3 py-2">Group Code</th>
                    <th className="px-3 py-2 text-right">Quantity Kg / Nos</th>
                    <th className="px-3 py-2 text-right">Purchase Cost</th>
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

      <Modal open={payModalOpen} onClose={() => setPayModalOpen(false)} title="Record Supplier Creditor Payment" size="sm">
        <form onSubmit={handleRecordSupplierPayment} className="space-y-3">
          <FormField label="Supplier / Creditor" required>
            <select className={inputCls} value={payForm.supplierId} onChange={(e) => setPayForm({ ...payForm, supplierId: e.target.value })} required>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Date" required><input type="date" className={inputCls} value={payForm.transactionDate} onChange={(e) => setPayForm({ ...payForm, transactionDate: e.target.value })} required /></FormField>
            <FormField label="Amount (₹)" required><input type="number" step="0.01" className={inputCls} value={payForm.amountRs} onChange={(e) => setPayForm({ ...payForm, amountRs: e.target.value })} required /></FormField>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Against Invoice #"><input className={inputCls} value={payForm.invoiceNumber} onChange={(e) => setPayForm({ ...payForm, invoiceNumber: e.target.value })} placeholder="INV-..." /></FormField>
            <FormField label="Payment Mode">
              <select className={inputCls} value={payForm.paymentMode} onChange={(e) => setPayForm({ ...payForm, paymentMode: e.target.value as BazarPayment['paymentMode'] })}>
                <option value="bank">Bank Transfer</option>
                <option value="upi">UPI</option>
                <option value="cash">Cash</option>
              </select>
            </FormField>
          </div>
          <FormField label="UTR / Reference Number" required><input className={inputCls} value={payForm.referenceNumber} onChange={(e) => setPayForm({ ...payForm, referenceNumber: e.target.value })} required /></FormField>
          <FormField label="Remarks"><input className={inputCls} value={payForm.remarks} onChange={(e) => setPayForm({ ...payForm, remarks: e.target.value })} /></FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setPayModalOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm">Post Payment</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
