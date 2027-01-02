import React, { useMemo, useState } from 'react';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';
import type { ColumnDef } from '@tanstack/react-table';
import { Check, Download, FileText, IndianRupee, Printer, RotateCcw, X } from 'lucide-react';
import { isBazarOrgWideRole } from '../../domain/bazarEngine';
import type { BazarPayment, BazarSalesInvoice, BazarSalesReturn } from '../../domain/bazarTypes';
import { formatCurrency, formatDate, fromPaise, toPaise } from '../../domain/money';
import { useApp } from '../../services/appContext';
import { evaluateExportAccess } from '../../domain/entitlements';
import { createOrApproveSalesReturn, recordBazarPayment } from '../../services/bazarService';
import { exportToCsv, exportToExcel } from '../../services/exportUtils';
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
import { BazarFormatsView } from '../../components/bazar/BazarFormatsView';

export const BazarSalesPaymentsPage: React.FC = () => {
  const { t } = useTranslation();
  const { db, currentOrg, currentUser, currentMembership, session, can, entitlementCtx, mutateDb, notify } = useApp();

  const orgId = currentOrg?.id || '';
  const bazar = db.bazar;
  const [tab, setTab] = useState<'invoices' | 'register' | 'sale_formats' | 'returns' | 'payments'>('invoices');
  const [fromDate, setFromDate] = useState('2026-04-01');
  const [toDate, setToDate] = useState('2027-03-31');

  const [previewInvoice, setPreviewInvoice] = useState<BazarSalesInvoice | null>(null);

  const [payModalOpen, setPayModalOpen] = useState(false);
  const [payForm, setPayForm] = useState({
    direction: 'customer_receipt' as BazarPayment['direction'],
    salesInvoiceId: '',
    invoiceNumber: '',
    payer: '',
    payee: '',
    amountRs: '0',
    transactionDate: new Date().toISOString().slice(0, 10),
    paymentMode: 'upi' as BazarPayment['paymentMode'],
    referenceNumber: `PAY-${Date.now().toString().slice(-5)}`,
    remarks: '',
  });

  const [retModalOpen, setRetModalOpen] = useState(false);
  const [retForm, setRetForm] = useState({
    salesInvoiceId: '',
    productId: '',
    returnQty: '1',
    reason: 'Packaging damaged / wrong pack size',
  });

  const canView =
    can('bazar_sales', 'view').allowed ||
    can('bazar_seller', 'view').allowed ||
    can('bazar_storefront', 'view').allowed;
  const roleCodes = session.activeRoleCode ? [session.activeRoleCode] : currentMembership?.roleCodes || [];
  // Org-wide only for Bazar Admin/Manager/Org Admin — a scoped bazar_sales
  // viewer (SHG/cluster rep) must not see every invoice.
  const isPrivileged = isBazarOrgWideRole(roleCodes) || roleCodes.some((r) => ['accountant', 'treasurer'].includes(r));
  const isShgScoped = roleCodes.some((r) => ['bazar_shg_rep', 'shg_admin', 'secretary', 'accountant'].includes(r));
  const isClusterScoped = roleCodes.some((r) => ['cluster_admin', 'bazar_cluster_rep'].includes(r));
  // Role export permission AND plan export feature (evaluateExportAccess).
  const exportDecision = evaluateExportAccess(entitlementCtx, can('bazar_sales', 'export').allowed || can('bazar_reports', 'export').allowed);
  const canExport = exportDecision.allowed;
  const exportDeniedReason = exportDecision.reason || i18n.t('ui.exportIsNotAvailable');
  const canCreatePay = can('bazar_sales', 'create').allowed || can('bazar_seller', 'create').allowed || can('bazar_admin', 'create').allowed;
  const canApproveReturn = can('bazar_sales', 'approve').allowed || can('bazar_admin', 'approve').allowed;

  const actor = {
    userId: currentUser?.id || 'system',
    userName: currentUser?.name || 'System',
    roleCode: roleCodes[0] || 'bazar_buyer',
    roleCodes,
  };

  const assignedShgs = currentMembership?.assignedShgIds || [];
  const assignedClusters = currentMembership?.assignedClusterIds || [];
  const linkedMemberId = currentMembership?.linkedMemberId;
  const invoiceInScope = (inv: BazarSalesInvoice) =>
    isPrivileged ||
    (linkedMemberId !== undefined && (inv.buyerMemberId === linkedMemberId || inv.sellerMemberId === linkedMemberId)) ||
    (isShgScoped && assignedShgs.length > 0 && (assignedShgs.includes(inv.buyerShgId || '') || assignedShgs.includes(inv.sellerShgId))) ||
    (isClusterScoped && assignedClusters.length > 0 && (assignedClusters.includes(inv.buyerClusterId || '') || assignedClusters.includes(inv.sellerClusterId)));

  const invoices = useMemo(
    () =>
      (bazar?.salesInvoices || []).filter((inv) => {
        if (inv.organizationId !== orgId) return false;
        if (fromDate && inv.invoiceDate < fromDate) return false;
        if (toDate && inv.invoiceDate > toDate) return false;
        return invoiceInScope(inv);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bazar, orgId, fromDate, toDate, isPrivileged, isShgScoped, isClusterScoped, assignedShgs, assignedClusters, linkedMemberId]
  );

  const salesReturns = useMemo(
    () =>
      (bazar?.salesReturns || []).filter(
        (r) =>
          r.organizationId === orgId &&
          (!fromDate || r.returnDate >= fromDate) &&
          (!toDate || r.returnDate <= toDate) &&
          (isPrivileged || invoices.some((inv) => inv.id === r.salesInvoiceId))
      ),
    [bazar, orgId, fromDate, toDate, isPrivileged, invoices]
  );

  const payments = useMemo(
    () =>
      (bazar?.payments || []).filter(
        (p) =>
          p.organizationId === orgId &&
          (!fromDate || p.transactionDate >= fromDate) &&
          (!toDate || p.transactionDate <= toDate) &&
          (isPrivileged || (p.salesInvoiceId !== undefined && invoices.some((inv) => inv.id === p.salesInvoiceId)))
      ),
    [bazar, orgId, fromDate, toDate, isPrivileged, invoices]
  );

  if (!canView) {
    return <AccessRestricted reason={i18n.t('ui.noPermissionBazarSales')} />;
  }

  const getDuePaise = (inv: BazarSalesInvoice) => {
    const returned = (bazar?.salesReturns || [])
      .filter((r) => r.salesInvoiceId === inv.id && r.approvalStatus === 'approved')
      .reduce((sum, r) => sum + r.refundAmountPaise, 0);
    const refunded = (bazar?.payments || [])
      .filter((pay) => pay.direction === 'customer_refund' && pay.salesInvoiceId === inv.id)
      .reduce((sum, pay) => sum + pay.amountPaise, 0);
    return Math.max(0, inv.grossAmountPaise - returned - inv.paidAmountPaise + refunded);
  };

  const openReceivePayment = (inv: BazarSalesInvoice) => {
    setPayForm({
      direction: 'customer_receipt',
      salesInvoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      payer: inv.buyerName,
      payee: inv.sellerName,
      amountRs: String(fromPaise(getDuePaise(inv))),
      transactionDate: new Date().toISOString().slice(0, 10),
      paymentMode: 'upi',
      referenceNumber: `UPI-${Date.now().toString().slice(-6)}`,
      remarks: `Settlement against ${inv.invoiceNumber}`,
    });
    setPayModalOpen(true);
  };

  const handleSavePayment = (e: React.FormEvent) => {
    e.preventDefault();
    const linkedInv = invoices.find((i) => i.id === payForm.salesInvoiceId);
    if (payForm.amountRs.trim() === '' || !Number.isFinite(Number(payForm.amountRs))) {
      notify('error', i18n.t('ui.paymentAmountMustBeAValidNumberGreaterThan0'));
      return;
    }
    const res = recordBazarPayment(
        db,
        {
          organizationId: orgId,
          clusterId: linkedInv?.sellerClusterId,
          shgId: linkedInv?.sellerShgId,
          transactionDate: payForm.transactionDate,
          direction: payForm.direction,
          invoiceNumber: payForm.invoiceNumber,
          salesInvoiceId: payForm.salesInvoiceId || undefined,
          orderId: linkedInv?.orderId,
          payer: payForm.payer,
          payee: payForm.payee,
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

  const handleCreateReturn = (e: React.FormEvent) => {
    e.preventDefault();
    const res = createOrApproveSalesReturn(
        db,
        {
          mode: 'create',
          salesInvoiceId: retForm.salesInvoiceId,
          productId: retForm.productId,
          returnQty: Number(retForm.returnQty),
          reason: retForm.reason,
        },
        actor
      );
    if (res.ok) mutateDb(() => res.db);
    notify(res.ok ? 'success' : 'error', res.message);
    if (res.ok) setRetModalOpen(false);
  };

  const invoiceCols: ColumnDef<BazarSalesInvoice, unknown>[] = [
    {
      id: 'num',
      header: i18n.t('ui.salesInvoice'),
      accessorFn: (inv) => `${inv.invoiceNumber} ${inv.orderNumber} ${inv.buyerName} ${inv.sellerName}`,
      cell: ({ row }) => {
        const inv = row.original;
        return (
          <div>
            <div className="font-mono font-bold text-navy-900">{inv.invoiceNumber}</div>
            <div className="text-[11px] text-slate-500">{formatDate(inv.invoiceDate)} • Order {inv.orderNumber}</div>
          </div>
        );
      },
    },
    { id: 'seller', header: i18n.t('ui.seller'), accessorKey: 'sellerName' },
    {
      id: 'buyer',
      header: i18n.t('ui.buyer'),
      accessorFn: (inv) => inv.buyerName,
      cell: ({ row }) => {
        const inv = row.original;
        return (
          <div>
            <div className="font-medium text-navy-900">{inv.buyerName}</div>
            <div className="text-[10px] text-slate-500 capitalize">{inv.buyerType.replace('_', ' ')}</div>
          </div>
        );
      },
    },
    { id: 'net', header: i18n.t('ui.net'), cell: ({ row }) => formatCurrency(row.original.netAmountPaise) },
    { id: 'gst', header: 'GST', cell: ({ row }) => formatCurrency(row.original.gstAmountPaise) },
    { id: 'gross', header: i18n.t('ui.grossTotal75bb'), cell: ({ row }) => <span className="font-bold text-navy-900">{formatCurrency(row.original.grossAmountPaise)}</span> },
    {
      id: 'due',
      header: i18n.t('ui.balanceDue69a5'),
      cell: ({ row }) => {
        const due = getDuePaise(row.original);
        return <span className={due > 0 ? 'font-bold text-rose-700' : 'text-emerald-700'}>{formatCurrency(due)}</span>;
      },
    },
    { id: 'payStatus', header: i18n.t('ui.payment'), cell: ({ row }) => <StatusBadge status={row.original.paymentStatus} /> },
    {
      id: 'actions',
      header: i18n.t('app.actions'),
      cell: ({ row }) => {
        const inv = row.original;
        return (
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant="outline" onClick={() => setPreviewInvoice(inv)}><FileText className="w-3 h-3" /> {i18n.t('ui.invoicePrint')}</Button>
            {getDuePaise(inv) > 0 && canCreatePay && (
              <Button size="sm" variant="success" onClick={() => openReceivePayment(inv)}><IndianRupee className="w-3 h-3" /> {i18n.t('ui.recordReceipt')}</Button>
            )}
          </div>
        );
      },
    },
  ];

  const returnCols: ColumnDef<BazarSalesReturn, unknown>[] = [
    {
      id: 'num',
      header: i18n.t('ui.returnDate'),
      accessorFn: (r) => `${r.returnNumber} ${r.originalInvoiceNumber} ${r.itemName} ${r.buyerName}`,
      cell: ({ row }) => <div><div className="font-mono font-bold">{row.original.returnNumber}</div><div className="text-[11px] text-slate-500">{row.original.returnDate}</div></div>,
    },
    { id: 'inv', header: i18n.t('ui.origInvoice'), cell: ({ row }) => <span className="font-mono text-xs">{row.original.originalInvoiceNumber}</span> },
    { id: 'parties', header: i18n.t('ui.buyerSeller'), cell: ({ row }) => <span className="text-xs">{row.original.buyerName} → {row.original.sellerName}</span> },
    { id: 'item', header: i18n.t('ui.itemQty'), cell: ({ row }) => <span>{row.original.itemName} × <strong>{row.original.returnQuantity}</strong></span> },
    { id: 'reason', header: i18n.t('ui.reason'), cell: ({ row }) => <span className="text-xs text-slate-600">{row.original.returnReason}</span> },
    { id: 'refund', header: i18n.t('ui.refundAdj'), cell: ({ row }) => <strong>{formatCurrency(row.original.refundAmountPaise)}</strong> },
    { id: 'status', header: i18n.t('ui.approval'), cell: ({ row }) => <StatusBadge status={row.original.approvalStatus} /> },
    {
      id: 'actions',
      header: i18n.t('app.actions'),
      cell: ({ row }) => {
        const r = row.original;
        return (r.approvalStatus === 'submitted' || r.approvalStatus === 'under_review') && canApproveReturn ? (
          <div className="flex gap-1">
            <Button
              size="sm"
              variant="success"
              onClick={() =>
                { const res = createOrApproveSalesReturn(db, { mode: 'approve', returnId: r.id }, actor); if (res.ok) mutateDb(() => res.db); notify(res.ok ? 'success' : 'error', res.message); }
              }
            >
              <Check className="w-3 h-3" /> {i18n.t('app.approve')} </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() =>
                { const res = createOrApproveSalesReturn(db, { mode: 'reject', returnId: r.id }, actor); if (res.ok) mutateDb(() => res.db); notify(res.ok ? 'success' : 'error', res.message); }
              }
            >
              <X className="w-3 h-3" /> {i18n.t('app.reject')} </Button>
          </div>
        ) : null;
      },
    },
  ];

  const paymentCols: ColumnDef<BazarPayment, unknown>[] = [
    {
      id: 'id',
      header: i18n.t('ui.txIdDate'),
      accessorFn: (p) => `${p.transactionId} ${p.invoiceNumber} ${p.payer} ${p.payee} ${p.referenceNumber}`,
      cell: ({ row }) => <div><div className="font-mono font-bold">{row.original.transactionId}</div><div className="text-[11px] text-slate-500">{row.original.transactionDate}</div></div>,
    },
    { id: 'dir', header: i18n.t('ui.direction'), cell: ({ row }) => <Badge tone={row.original.direction === 'customer_receipt' ? 'green' : row.original.direction === 'supplier_payment' ? 'navy' : 'amber'}>{i18n.t(`enums.${row.original.direction}`, row.original.direction.replace(/_/g, ' '))}</Badge> },
    { id: 'inv', header: i18n.t('ui.invoice42f6'), cell: ({ row }) => <span className="font-mono text-xs">{row.original.invoiceNumber}</span> },
    { id: 'flow', header: i18n.t('ui.payerPayee'), cell: ({ row }) => <span className="text-xs">{row.original.payer} → {row.original.payee}</span> },
    { id: 'mode', header: i18n.t('ui.modeRef'), cell: ({ row }) => <span className="text-xs">{row.original.paymentMode.toUpperCase()} ({row.original.referenceNumber})</span> },
    { id: 'amt', header: i18n.t('app.amount'), cell: ({ row }) => <strong>{formatCurrency(row.original.amountPaise)}</strong> },
    { id: 'status', header: i18n.t('app.status'), cell: ({ row }) => <StatusBadge status={row.original.paymentStatus} /> },
  ];

  const exportSalesRegister = (asExcel: boolean) => {
    if (!canExport) {
      notify('error', exportDeniedReason);
      return;
    }
    const headers = [i18n.t('app.date'), i18n.t('ui.salesInvoiceNumber'), i18n.t('ui.seller'), i18n.t('ui.buyer'), i18n.t('ui.productS'), i18n.t('ui.totalQty'), i18n.t('ui.discount'), 'GST', i18n.t('ui.totalAmount'), i18n.t('ui.paymentStatus2ea7')];
    const rows = invoices.map((inv) => [
      inv.invoiceDate,
      inv.invoiceNumber,
      inv.sellerName,
      inv.buyerName,
      inv.items.map((i) => `${i.itemName} (${i.quantity})`).join('; '),
      inv.items.reduce((s, i) => s + i.quantity, 0),
      fromPaise(inv.discountPaise),
      fromPaise(inv.gstAmountPaise),
      fromPaise(inv.grossAmountPaise),
      inv.paymentStatus,
    ]);
    if (asExcel) exportToExcel('Bazar-Sales-Register.xls', 'Bazar Sales Register', headers, rows);
    else exportToCsv('Bazar-Sales-Register.csv', headers, rows);
  };

  const selectedReturnInv = invoices.find((i) => i.id === retForm.salesInvoiceId);

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('bazar.salesAndPayments')}
        subtitle={i18n.t('ui.finalizedSalesInvoicesBazarSalesRegisterSale4f4b35')} actions={
          <div className="flex flex-wrap gap-2 no-print">
            {invoices.length > 0 && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const firstInv = invoices[0];
                  setRetForm({ salesInvoiceId: firstInv.id, productId: firstInv.items[0]?.productId || '', returnQty: '1', reason: 'Damaged pack' });
                  setRetModalOpen(true);
                }}
              >
                <RotateCcw className="w-4 h-4" /> {i18n.t('ui.salesReturnRequest')} </Button>
            )}
            {canCreatePay && (
              <Button
                size="sm"
                onClick={() => {
                  const inv = invoices.find((i) => getDuePaise(i) > 0) || invoices[0];
                  if (inv) openReceivePayment(inv);
                  else setPayModalOpen(true);
                }}
              >
                <IndianRupee className="w-4 h-4" /> {i18n.t('ui.recordPaymentRefund')} </Button>
            )}
          </div>
        }
      />

      <Tabs
        activeId={tab}
        onChange={(k) => setTab(k as typeof tab)}
        tabs={[
          { id: 'invoices', label: i18n.t('ui.salesInvoices'), count: invoices.length },
          { id: 'register', label: i18n.t('ui.bazarSalesRegister'), count: invoices.length },
          { id: 'sale_formats', label: i18n.t('ui.saleFormats17') },
          { id: 'returns', label: i18n.t('ui.salesReturnRegister'), count: salesReturns.length },
          { id: 'payments', label: i18n.t('ui.paymentLedger'), count: payments.length },
        ]}
      />

      {tab === 'sale_formats' && bazar && (
        <BazarFormatsView
          mode="sale"
          canExport={canExport}
          onExportDenied={() => notify('error', exportDeniedReason)}
          bazar={{ ...bazar, salesInvoices: invoices, salesReturns: bazar.salesReturns.filter((r) => invoices.some((inv) => inv.id === r.salesInvoiceId)), payments: bazar.payments.filter((pay) => pay.salesInvoiceId !== undefined && invoices.some((inv) => inv.id === pay.salesInvoiceId)) }}
          organizationId={orgId}
          clusters={db.clusters.filter((c) => c.organizationId === orgId && (isPrivileged || assignedClusters.includes(c.id)))}
          shgs={db.shgs.filter((s) => s.organizationId === orgId && (isPrivileged || assignedShgs.includes(s.id) || assignedClusters.includes(s.clusterId)))}
          members={db.members.filter((m) => m.organizationId === orgId && (isPrivileged || assignedShgs.includes(m.shgId) || assignedClusters.includes(m.clusterId) || m.id === linkedMemberId))}
          fromDate={fromDate}
          toDate={toDate}
        />
      )}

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
          </div>
          <div className="flex gap-1.5">
            <Button size="sm" variant="outline" onClick={() => exportSalesRegister(false)}><Download className="w-3.5 h-3.5" /> CSV</Button>
            <Button size="sm" variant="outline" onClick={() => exportSalesRegister(true)}><Download className="w-3.5 h-3.5" /> Excel</Button>
            <Button size="sm" variant="outline" onClick={() => window.print()}><Printer className="w-3.5 h-3.5" /> {i18n.t('ui.print')}</Button>
          </div>
        </div>
      </Card>

      {tab === 'invoices' && (
        <Card title={i18n.t('ui.finalizedSalesInvoices')} subtitle={i18n.t('ui.deliveryNeverAutoMarksInvoicesAsPaidPaymentsee5998')}>
          <DataTable data={invoices} columns={invoiceCols} searchPlaceholder={i18n.t('ui.searchInvoiceBuyerSeller')} />
        </Card>
      )}

      {tab === 'register' && (
        <Card title={i18n.t('ui.bazarMarketplaceSalesRegister')} subtitle={i18n.t('ui.itemizedSalesRegisterViewClearlySeparatedFro2b49f1')}>
          <div className="overflow-x-auto border border-surface-border rounded-lg">
            <table className="w-full text-xs text-left">
              <thead className="bg-surface-muted border-b border-surface-border">
                <tr>
                  <th className="px-3 py-2">{i18n.t('app.date')}</th>
                  <th className="px-3 py-2">{i18n.t('ui.salesInvoice')}</th>
                  <th className="px-3 py-2">{i18n.t('ui.seller')}</th>
                  <th className="px-3 py-2">{i18n.t('ui.buyer')}</th>
                  <th className="px-3 py-2">{i18n.t('ui.productS')}</th>
                  <th className="px-3 py-2 text-right">{i18n.t('ui.qty')}</th>
                  <th className="px-3 py-2 text-right">{i18n.t('ui.discount')}</th>
                  <th className="px-3 py-2 text-right">GST</th>
                  <th className="px-3 py-2 text-right">{i18n.t('ui.totalAmount')}</th>
                  <th className="px-3 py-2">{i18n.t('ui.paymentStatus2ea7')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="px-3 py-2">{inv.invoiceDate}</td>
                    <td className="px-3 py-2 font-mono font-semibold">{inv.invoiceNumber}</td>
                    <td className="px-3 py-2">{inv.sellerName}</td>
                    <td className="px-3 py-2">{inv.buyerName}</td>
                    <td className="px-3 py-2">{inv.items.map((i) => i.itemName).join(', ')}</td>
                    <td className="px-3 py-2 text-right">{inv.items.reduce((s, i) => s + i.quantity, 0)}</td>
                    <td className="px-3 py-2 text-right">{formatCurrency(inv.discountPaise)}</td>
                    <td className="px-3 py-2 text-right">{formatCurrency(inv.gstAmountPaise)}</td>
                    <td className="px-3 py-2 text-right font-bold">{formatCurrency(inv.grossAmountPaise)}</td>
                    <td className="px-3 py-2"><StatusBadge status={inv.paymentStatus} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'returns' && (
        <Card title={i18n.t('ui.salesReturnRegister')} subtitle={i18n.t('ui.approvedSalesReturnsAutomaticallyRestoreSellf63fc3')}>
          <DataTable data={salesReturns} columns={returnCols} searchPlaceholder={i18n.t('ui.searchReturnInvoiceItem')} />
        </Card>
      )}

      {tab === 'payments' && (
        <Card title={i18n.t('ui.paymentSettlementLedger')} subtitle={i18n.t('ui.cashBankUpiCreditSettlementsAndCustomerRefun8253d2')}>
          <DataTable data={payments} columns={paymentCols} searchPlaceholder={i18n.t('ui.searchTxInvoicePayer')} />
        </Card>
      )}

      <Modal open={Boolean(previewInvoice)} onClose={() => setPreviewInvoice(null)} title={previewInvoice ? i18n.t('ui.salesInvoiceTitle', { number: previewInvoice.invoiceNumber }) : ''} size="lg">
        {previewInvoice && (
          <div className="space-y-4 text-xs">
            <div className="flex justify-between items-start border-b border-surface-border pb-3">
              <div>
                <div className="text-base font-bold text-navy-900">{currentOrg?.nameEn} — BAZAR SALES INVOICE</div>
                <div className="text-slate-500">Order Ref: {previewInvoice.orderNumber} • Date: {previewInvoice.invoiceDate}</div>
              </div>
              <Button size="sm" variant="outline" className="no-print" onClick={() => window.print()}><Printer className="w-3.5 h-3.5" /> {i18n.t('app.printPdf')}</Button>
            </div>
            <div className="grid grid-cols-2 gap-3 bg-surface-muted p-3 rounded">
              <div><div className="font-bold text-navy-900">{i18n.t('ui.sellerEnterprise')}</div><div>{previewInvoice.sellerName}</div></div>
              <div><div className="font-bold text-navy-900">Buyer ({previewInvoice.buyerType.replace('_', ' ')})</div><div>{previewInvoice.buyerName}</div></div>
            </div>
            <table className="w-full border border-surface-border text-xs">
              <thead className="bg-surface-muted">
                <tr>
                  <th className="border px-2 py-1.5">{i18n.t('ui.itemCode')}</th>
                  <th className="border px-2 py-1.5">{i18n.t('ui.product')}</th>
                  <th className="border px-2 py-1.5">{i18n.t('ui.unitWt')}</th>
                  <th className="border px-2 py-1.5 text-right">{i18n.t('ui.qty')}</th>
                  <th className="border px-2 py-1.5 text-right">{i18n.t('ui.saleRate')}</th>
                  <th className="border px-2 py-1.5 text-right">GST</th>
                  <th className="border px-2 py-1.5 text-right">{i18n.t('app.total')}</th>
                </tr>
              </thead>
              <tbody>
                {previewInvoice.items.map((it) => (
                  <tr key={it.id}>
                    <td className="border px-2 py-1 font-mono">{it.itemCode}</td>
                    <td className="border px-2 py-1">{it.itemName}</td>
                    <td className="border px-2 py-1">{it.weight} / {it.unit}</td>
                    <td className="border px-2 py-1 text-right">{it.quantity}</td>
                    <td className="border px-2 py-1 text-right">{formatCurrency(it.unitPricePaise)}</td>
                    <td className="border px-2 py-1 text-right">{formatCurrency(it.gstPaise)}</td>
                    <td className="border px-2 py-1 text-right font-semibold">{formatCurrency(it.totalPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex justify-between items-end">
              <div className="space-y-1">
                <div><strong>{i18n.t('ui.paymentMode')}</strong> {previewInvoice.paymentMode.toUpperCase()}</div>
                <div><strong>{i18n.t('ui.status')}</strong> <StatusBadge status={previewInvoice.paymentStatus} /></div>
              </div>
              <div className="w-60 space-y-1 bg-surface-muted p-3 rounded border border-surface-border">
                <div className="flex justify-between"><span>{i18n.t('ui.netAmount')}</span><strong>{formatCurrency(previewInvoice.netAmountPaise)}</strong></div>
                <div className="flex justify-between"><span>{i18n.t('ui.gst')}</span><strong>{formatCurrency(previewInvoice.gstAmountPaise)}</strong></div>
                <div className="flex justify-between text-sm text-navy-900 border-t pt-1"><span>{i18n.t('ui.grossTotal')}</span><strong>{formatCurrency(previewInvoice.grossAmountPaise)}</strong></div>
                <div className="flex justify-between text-emerald-700"><span>{i18n.t('ui.paid482a')}</span><strong>{formatCurrency(previewInvoice.paidAmountPaise)}</strong></div>
                <div className="flex justify-between text-rose-700"><span>{i18n.t('ui.balanceDue')}</span><strong>{formatCurrency(getDuePaise(previewInvoice))}</strong></div>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={payModalOpen} onClose={() => setPayModalOpen(false)} title={i18n.t('ui.recordBazarPaymentCustomerRefund')} size="md">
        <form onSubmit={handleSavePayment} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <FormField label={i18n.t('ui.transactionType')}>
              <select className={inputCls} value={payForm.direction} onChange={(e) => setPayForm({ ...payForm, direction: e.target.value as BazarPayment['direction'] })}>
                <option value="customer_receipt">{i18n.t('ui.customerPaymentReceipt')}</option>
                <option value="customer_refund">{i18n.t('ui.customerRefund')}</option>
              </select>
            </FormField>
            <FormField label={i18n.t('ui.linkedSalesInvoice')}>
              <select
                className={inputCls}
                value={payForm.salesInvoiceId}
                onChange={(e) => {
                  const inv = invoices.find((i) => i.id === e.target.value);
                  if (!inv) return;
                  setPayForm({
                    ...payForm,
                    salesInvoiceId: inv.id,
                    invoiceNumber: inv.invoiceNumber,
                    payer: inv.buyerName,
                    payee: inv.sellerName,
                    amountRs: String(fromPaise(getDuePaise(inv) || inv.grossAmountPaise)),
                  });
                }}
              >
                <option value="">-- Select Invoice (required) --</option>
                {invoices.map((i) => <option key={i.id} value={i.id}>{i.invoiceNumber} — Due {formatCurrency(getDuePaise(i))}</option>)}
              </select>
            </FormField>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FormField label={i18n.t('ui.payer')} required><input className={inputCls} value={payForm.payer} onChange={(e) => setPayForm({ ...payForm, payer: e.target.value })} required /></FormField>
            <FormField label={i18n.t('ui.payee')} required><input className={inputCls} value={payForm.payee} onChange={(e) => setPayForm({ ...payForm, payee: e.target.value })} required /></FormField>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <FormField label={i18n.t('app.date')} required><input type="date" className={inputCls} value={payForm.transactionDate} onChange={(e) => setPayForm({ ...payForm, transactionDate: e.target.value })} required /></FormField>
            <FormField label={i18n.t('ui.mode')} required>
              <select className={inputCls} value={payForm.paymentMode} onChange={(e) => setPayForm({ ...payForm, paymentMode: e.target.value as BazarPayment['paymentMode'] })}>
                <option value="upi">UPI</option>
                <option value="bank">{i18n.t('ui.bankTransfer')}</option>
                <option value="cash">{i18n.t('finance.cash')}</option>
                <option value="other">{i18n.t('ui.other')}</option>
              </select>
            </FormField>
            <FormField label={i18n.t('ui.amounteea8')} required><input type="number" step="0.01" className={inputCls} value={payForm.amountRs} onChange={(e) => setPayForm({ ...payForm, amountRs: e.target.value })} required /></FormField>
          </div>
          <FormField label={i18n.t('public.refNumber')} required><input className={inputCls} value={payForm.referenceNumber} onChange={(e) => setPayForm({ ...payForm, referenceNumber: e.target.value })} required /></FormField>
          <FormField label={i18n.t('ui.remarks')}><input className={inputCls} value={payForm.remarks} onChange={(e) => setPayForm({ ...payForm, remarks: e.target.value })} /></FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setPayModalOpen(false)}>{i18n.t('app.cancel')}</Button>
            <Button type="submit" size="sm">{i18n.t('ui.recordPayment')}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={retModalOpen} onClose={() => setRetModalOpen(false)} title={i18n.t('ui.submitSalesReturnRequest')} size="sm">
        <form onSubmit={handleCreateReturn} className="space-y-3">
          <FormField label={i18n.t('ui.originalSalesInvoice')} required>
            <select
              className={inputCls}
              value={retForm.salesInvoiceId}
              onChange={(e) => {
                const inv = invoices.find((i) => i.id === e.target.value);
                setRetForm({ ...retForm, salesInvoiceId: e.target.value, productId: inv?.items[0]?.productId || '' });
              }}
              required
            >
              {invoices.map((i) => <option key={i.id} value={i.id}>{i.invoiceNumber} — {i.buyerName}</option>)}
            </select>
          </FormField>
          <FormField label={i18n.t('ui.itemToReturn')} required>
            <select className={inputCls} value={retForm.productId} onChange={(e) => setRetForm({ ...retForm, productId: e.target.value })} required>
              {(selectedReturnInv?.items || []).map((it) => <option key={it.id} value={it.productId}>{it.itemName} (Sold: {it.quantity})</option>)}
            </select>
          </FormField>
          <FormField label={i18n.t('ui.returnQuantity')} required><input type="number" min={1} className={inputCls} value={retForm.returnQty} onChange={(e) => setRetForm({ ...retForm, returnQty: e.target.value })} required /></FormField>
          <FormField label={i18n.t('ui.returnReason')} required><input className={inputCls} value={retForm.reason} onChange={(e) => setRetForm({ ...retForm, reason: e.target.value })} required /></FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setRetModalOpen(false)}>{i18n.t('app.cancel')}</Button>
            <Button type="submit" size="sm">{i18n.t('ui.submitReturn')}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
