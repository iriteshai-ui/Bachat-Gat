import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ColumnDef } from '@tanstack/react-table';
import { Check, Download, Printer, ShieldCheck, X } from 'lucide-react';
import { computeCreditorIndividualLedger, getBazarSettingsForOrg, isBazarOrgWideRole, isValidGstPercent } from '../../domain/bazarEngine';
import type { BazarApproval, BazarAuditLog } from '../../domain/bazarTypes';
import { formatCurrency, formatDateTime } from '../../domain/money';
import { useApp } from '../../services/appContext';
import {
  approveOrRejectPurchaseBill,
  createOrApproveSalesReturn,
  transitionBazarOrderStatus,
  transitionBazarProductApproval,
  transitionBazarSellerStatus,
} from '../../services/bazarService';
import { exportToCsv, exportToExcel } from '../../services/exportUtils';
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
import { BazarFormatsView } from '../../components/bazar/BazarFormatsView';

type ReportKind =
  | 'member_sales'
  | 'shg_sales'
  | 'cluster_sales'
  | 'seller_sales'
  | 'buyer_purchase'
  | 'product_sales'
  | 'category_sales'
  | 'period_sales'
  | 'outstanding_payments'
  | 'sales_vs_purchase';

export const BazarReportsAuditPage: React.FC = () => {
  const { t } = useTranslation();
  const { db, currentOrg, currentUser, currentMembership, session, can, mutateDb, notify } = useApp();

  const orgId = currentOrg?.id || '';
  const bazar = db.bazar;
  const [tab, setTab] = useState<'reports' | 'sale_formats' | 'stock_formats' | 'approvals' | 'audit' | 'settings'>('reports');
  const [reportKind, setReportKind] = useState<ReportKind>('seller_sales');
  const [fromDate, setFromDate] = useState('2026-04-01');
  const [toDate, setToDate] = useState('2027-03-31');
  const [clusterFilter, setClusterFilter] = useState('');
  const [shgFilter, setShgFilter] = useState('');

  const settings = useMemo(() => getBazarSettingsForOrg(bazar, orgId), [bazar, orgId]);
  const [settingsForm, setSettingsForm] = useState(settings);

  const canView = can('bazar_reports', 'view').allowed || can('bazar_admin', 'view').allowed;
  const canApproveAdmin = can('bazar_admin', 'approve').allowed;
  const canConfigureAdmin = can('bazar_admin', 'configure').allowed;
  const canExport = can('bazar_reports', 'export').allowed || can('bazar_admin', 'export').allowed;
  const roleCodes = session.activeRoleCode ? [session.activeRoleCode] : currentMembership?.roleCodes || [];
  const isOrgWide = isBazarOrgWideRole(roleCodes) || roleCodes.some((r) => ['accountant', 'treasurer', 'auditor'].includes(r));
  const assignedShgs = currentMembership?.assignedShgIds || [];
  const assignedClusters = currentMembership?.assignedClusterIds || [];
  const linkedMemberId = currentMembership?.linkedMemberId;
  const inScope = (clusterIds: (string | undefined)[], shgIds: (string | undefined)[], memberIds: (string | undefined)[] = []) =>
    isOrgWide ||
    (linkedMemberId !== undefined && memberIds.includes(linkedMemberId)) ||
    shgIds.some((id) => id !== undefined && assignedShgs.includes(id)) ||
    clusterIds.some((id) => id !== undefined && assignedClusters.includes(id));

  const actor = {
    userId: currentUser?.id || 'system',
    userName: currentUser?.name || 'System',
    roleCode: roleCodes[0] || 'bazar_admin',
    roleCodes,
  };

  const invoices = useMemo(
    () =>
      (bazar?.salesInvoices || []).filter(
        (i) =>
          i.organizationId === orgId &&
          (!fromDate || i.invoiceDate >= fromDate) &&
          (!toDate || i.invoiceDate <= toDate) &&
          (!clusterFilter || i.sellerClusterId === clusterFilter || i.buyerClusterId === clusterFilter) &&
          (!shgFilter || i.sellerShgId === shgFilter || i.buyerShgId === shgFilter) &&
          inScope([i.sellerClusterId, i.buyerClusterId], [i.sellerShgId, i.buyerShgId], [i.sellerMemberId, i.buyerMemberId])
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bazar, orgId, fromDate, toDate, clusterFilter, shgFilter, isOrgWide, assignedShgs, assignedClusters, linkedMemberId]
  );

  const bills = useMemo(
    () =>
      (bazar?.purchaseBills || []).filter(
        (b) =>
          b.organizationId === orgId &&
          b.approvalStatus === 'approved' &&
          (!fromDate || b.invoiceDate >= fromDate) &&
          (!toDate || b.invoiceDate <= toDate) &&
          inScope([b.clusterId], [b.shgId])
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bazar, orgId, fromDate, toDate, isOrgWide, assignedShgs, assignedClusters]
  );

  const reportData = useMemo(() => {
    const groupSales = (keyFn: (inv: (typeof invoices)[number]) => string) => {
      const m = new Map<string, { label: string; count: number; netPaise: number; gstPaise: number; grossPaise: number; paidPaise: number; duePaise: number }>();
      invoices.forEach((inv) => {
        const k = keyFn(inv);
        const cur = m.get(k) || { label: k, count: 0, netPaise: 0, gstPaise: 0, grossPaise: 0, paidPaise: 0, duePaise: 0 };
        cur.count += 1;
        cur.netPaise += inv.netAmountPaise;
        cur.gstPaise += inv.gstAmountPaise;
        cur.grossPaise += inv.grossAmountPaise;
        cur.paidPaise += inv.paidAmountPaise;
        const returnedPaise = (bazar?.salesReturns || [])
          .filter((r) => r.salesInvoiceId === inv.id && r.approvalStatus === 'approved')
          .reduce((sum, r) => sum + r.refundAmountPaise, 0);
        cur.duePaise += Math.max(0, inv.grossAmountPaise - returnedPaise - inv.paidAmountPaise);
        m.set(k, cur);
      });
      return Array.from(m.values());
    };

    if (reportKind === 'member_sales') {
      return {
        headers: ['Seller Member', 'Invoices', 'Net Sales', 'GST', 'Gross Sales', 'Collected', 'Receivable'],
        rows: groupSales((inv) => {
          const mbr = db.members.find((m) => m.id === inv.sellerMemberId);
          return mbr ? `${mbr.memberCode} — ${mbr.fullNameEn}` : inv.sellerMemberId;
        }).map((g) => [g.label, g.count, formatCurrency(g.netPaise), formatCurrency(g.gstPaise), formatCurrency(g.grossPaise), formatCurrency(g.paidPaise), formatCurrency(g.duePaise)]),
      };
    }
    if (reportKind === 'shg_sales') {
      return {
        headers: ['Seller SHG', 'Invoices', 'Net Sales', 'GST', 'Gross Sales', 'Collected', 'Receivable'],
        rows: groupSales((inv) => db.shgs.find((s) => s.id === inv.sellerShgId)?.nameEn || inv.sellerShgId).map((g) => [
          g.label, g.count, formatCurrency(g.netPaise), formatCurrency(g.gstPaise), formatCurrency(g.grossPaise), formatCurrency(g.paidPaise), formatCurrency(g.duePaise),
        ]),
      };
    }
    if (reportKind === 'cluster_sales') {
      return {
        headers: ['Seller Cluster', 'Invoices', 'Net Sales', 'GST', 'Gross Sales', 'Collected', 'Receivable'],
        rows: groupSales((inv) => db.clusters.find((c) => c.id === inv.sellerClusterId)?.nameEn || inv.sellerClusterId).map((g) => [
          g.label, g.count, formatCurrency(g.netPaise), formatCurrency(g.gstPaise), formatCurrency(g.grossPaise), formatCurrency(g.paidPaise), formatCurrency(g.duePaise),
        ]),
      };
    }
    if (reportKind === 'seller_sales') {
      return {
        headers: ['Seller Enterprise', 'Invoices', 'Net Sales', 'GST', 'Gross Sales', 'Collected', 'Receivable'],
        rows: groupSales((inv) => inv.sellerName).map((g) => [
          g.label, g.count, formatCurrency(g.netPaise), formatCurrency(g.gstPaise), formatCurrency(g.grossPaise), formatCurrency(g.paidPaise), formatCurrency(g.duePaise),
        ]),
      };
    }
    if (reportKind === 'buyer_purchase') {
      return {
        headers: ['Buyer (Member/SHG/Cluster)', 'Orders / Invoices', 'Net Value', 'GST', 'Gross Purchase', 'Paid', 'Pending'],
        rows: groupSales((inv) => inv.buyerName).map((g) => [
          g.label, g.count, formatCurrency(g.netPaise), formatCurrency(g.gstPaise), formatCurrency(g.grossPaise), formatCurrency(g.paidPaise), formatCurrency(g.duePaise),
        ]),
      };
    }
    if (reportKind === 'product_sales' || reportKind === 'category_sales') {
      const m = new Map<string, { label: string; qty: number; gstPaise: number; totalPaise: number }>();
      invoices.forEach((inv) =>
        inv.items.forEach((it) => {
          const k = reportKind === 'product_sales' ? `${it.itemCode} — ${it.itemName}` : it.categoryName;
          const cur = m.get(k) || { label: k, qty: 0, gstPaise: 0, totalPaise: 0 };
          cur.qty += it.quantity;
          cur.gstPaise += it.gstPaise;
          cur.totalPaise += it.totalPaise;
          m.set(k, cur);
        })
      );
      return {
        headers: [reportKind === 'product_sales' ? 'Product' : 'Category', 'Quantity Sold', 'GST', 'Total Sales'],
        rows: Array.from(m.values()).map((g) => [g.label, g.qty, formatCurrency(g.gstPaise), formatCurrency(g.totalPaise)]),
      };
    }
    if (reportKind === 'period_sales') {
      return {
        headers: ['Month (YYYY-MM)', 'Invoices', 'Net Sales', 'GST', 'Gross Sales', 'Collected', 'Balance Due'],
        rows: groupSales((inv) => inv.invoiceDate.slice(0, 7)).map((g) => [
          g.label, g.count, formatCurrency(g.netPaise), formatCurrency(g.gstPaise), formatCurrency(g.grossPaise), formatCurrency(g.paidPaise), formatCurrency(g.duePaise),
        ]),
      };
    }
    if (reportKind === 'outstanding_payments') {
      const custRows = invoices
        .filter((i) => i.grossAmountPaise - i.paidAmountPaise > 0)
        .map((i) => [
          'Customer Receivable',
          i.invoiceNumber,
          i.buyerName,
          i.invoiceDate,
          formatCurrency(i.grossAmountPaise),
          formatCurrency(i.paidAmountPaise),
          formatCurrency(i.grossAmountPaise - i.paidAmountPaise),
        ]);
      const supRows = (bazar?.suppliers || [])
        .filter((s) => s.organizationId === orgId)
        .map((sup) => ({
          sup,
          ledger: computeCreditorIndividualLedger(sup, (bazar?.creditorTransactions || []).filter((c) => c.organizationId === orgId)),
        }))
        .filter((x) => x.ledger.closingBalancePaise > 0)
        .map(({ sup, ledger }) => [
          'Supplier Payable',
          '-',
          sup.name,
          toDate,
          formatCurrency(ledger.totalCreditPaise),
          formatCurrency(ledger.totalDebitPaise),
          formatCurrency(ledger.closingBalancePaise),
        ]);
      return {
        headers: ['Type', 'Reference', 'Party Name', 'As Of', 'Gross Billed', 'Settled / Adjusted', 'Outstanding Balance'],
        rows: [...custRows, ...supRows],
      };
    }

    const totalSales = invoices.reduce((s, i) => s + i.grossAmountPaise, 0);
    const totalPurchases = bills.reduce((s, b) => s + b.grossAmountPaise, 0);
    return {
      headers: ['Metric', 'Approved Count', 'Net Amount', 'GST', 'Gross Amount'],
      rows: [
        [
          'Approved Goods Purchases',
          bills.length,
          formatCurrency(bills.reduce((s, b) => s + b.netAmountPaise, 0)),
          formatCurrency(bills.reduce((s, b) => s + b.gstAmountPaise, 0)),
          formatCurrency(totalPurchases),
        ],
        [
          'Bazar Marketplace Sales',
          invoices.length,
          formatCurrency(invoices.reduce((s, i) => s + i.netAmountPaise, 0)),
          formatCurrency(invoices.reduce((s, i) => s + i.gstAmountPaise, 0)),
          formatCurrency(totalSales),
        ],
        ['Gross Spread / Net Position', '-', '-', '-', formatCurrency(totalSales - totalPurchases)],
      ],
    };
  }, [reportKind, invoices, bills, bazar, orgId, db.members, db.shgs, db.clusters, toDate]);

  const orgApprovals = useMemo(
    () =>
      (bazar?.approvals || []).filter(
        (a) => a.organizationId === orgId && (isOrgWide || a.requestedByUserId === currentUser?.id)
      ),
    [bazar, orgId, isOrgWide, currentUser]
  );

  const orgAuditLogs = useMemo(
    () =>
      (bazar?.auditLogs || []).filter(
        (l) =>
          l.organizationId === orgId &&
          (isOrgWide ||
            l.actorUserId === currentUser?.id ||
            (l.shgId !== undefined && assignedShgs.includes(l.shgId)) ||
            (l.clusterId !== undefined && assignedClusters.includes(l.clusterId)))
      ),
    [bazar, orgId, isOrgWide, currentUser, assignedShgs, assignedClusters]
  );

  if (!canView) {
    return <AccessRestricted reason="You do not have permission to view Bazar Reports or Approvals." />;
  }

  const handleApprovalAction = (ap: BazarApproval, decision: 'approved' | 'rejected') => {
    let res;
    if (ap.entityType === 'seller_registration') {
      res = transitionBazarSellerStatus(db, ap.entityId, decision, actor, decision === 'rejected' ? 'Rejected by Bazar Admin' : undefined);
    } else if (ap.entityType === 'product_listing') {
      res = transitionBazarProductApproval(db, ap.entityId, decision, actor, decision === 'rejected' ? 'Rejected by Bazar Admin' : undefined);
    } else if (ap.entityType === 'purchase_bill') {
      res = approveOrRejectPurchaseBill(db, ap.entityId, decision, actor, decision === 'rejected' ? 'Rejected by checker' : undefined);
    } else if (ap.entityType === 'bulk_order') {
      res = transitionBazarOrderStatus(db, ap.entityId, decision === 'approved' ? 'accepted' : 'rejected', actor, { rejectionReason: 'Rejected in approval queue' });
    } else if (ap.entityType === 'sales_return') {
      res = createOrApproveSalesReturn(db, { mode: decision === 'approved' ? 'approve' : 'reject', returnId: ap.entityId }, actor);
    } else {
      notify('error', 'Unknown approval type.');
      return;
    }
    if (res.ok) mutateDb(() => res.db);
    notify(res.ok ? 'success' : 'error', res.message);
  };

  const approvalCols: ColumnDef<BazarApproval, unknown>[] = [
    { id: 'type', header: 'Module', cell: ({ row }) => <Badge tone="navy">{row.original.entityType.replace(/_/g, ' ')}</Badge> },
    {
      id: 'title',
      header: 'Request',
      accessorFn: (a) => `${a.title} ${a.entityType} ${a.requestedByName}`,
      cell: ({ row }) => <div><div className="font-semibold text-navy-900">{row.original.title}</div><div className="text-[11px] text-slate-500">{row.original.summary}</div></div>,
    },
    { id: 'reqBy', header: 'Requested By', cell: ({ row }) => <span>{row.original.requestedByName} ({row.original.createdAt})</span> },
    { id: 'amt', header: 'Amount', cell: ({ row }) => (row.original.amountPaise ? formatCurrency(row.original.amountPaise) : '-') },
    { id: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    {
      id: 'actions',
      header: 'Checker Actions',
      cell: ({ row }) => {
        const a = row.original;
        return a.status === 'pending' && canApproveAdmin ? (
          <div className="flex gap-1">
            <Button size="sm" variant="success" onClick={() => handleApprovalAction(a, 'approved')}><Check className="w-3 h-3" /> Approve</Button>
            <Button size="sm" variant="danger" onClick={() => handleApprovalAction(a, 'rejected')}><X className="w-3 h-3" /> Reject</Button>
          </div>
        ) : null;
      },
    },
  ];

  const auditCols: ColumnDef<BazarAuditLog, unknown>[] = [
    { id: 'time', header: 'Timestamp', cell: ({ row }) => <span className="text-[11px] text-slate-500">{formatDateTime(row.original.timestamp)}</span> },
    {
      id: 'actor',
      header: 'Actor',
      accessorFn: (l) => `${l.action} ${l.actorName} ${l.resource} ${l.details}`,
      cell: ({ row }) => <div><div className="font-semibold">{row.original.actorName}</div><div className="text-[10px] text-slate-500">{row.original.actorRole}</div></div>,
    },
    { id: 'action', header: 'Action', cell: ({ row }) => <Badge tone="navy">{row.original.action}</Badge> },
    { id: 'resource', header: 'Entity', cell: ({ row }) => <span className="font-mono text-xs">{row.original.resource} • {row.original.entityId}</span> },
    { id: 'details', header: 'Details', cell: ({ row }) => <span className="text-xs text-slate-700">{row.original.details}</span> },
  ];

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canConfigureAdmin) {
      notify('error', 'Your role does not have Bazar settings permission.');
      return;
    }
    if (!isValidGstPercent(settingsForm.defaultGstPercent)) {
      notify('error', 'Default GST percent must be between 0% and 28%.');
      return;
    }
    const devFund = settingsForm.shgDevelopFundPercent ?? 0;
    if (!Number.isFinite(devFund) || devFund < 0 || devFund > 100) {
      notify('error', 'SHG Development Fund percent must be between 0% and 100%.');
      return;
    }
    mutateDb((prev) => {
      if (!prev.bazar) return prev;
      const exists = prev.bazar.settings.some((s) => s.organizationId === orgId);
      const nextSettings = exists
        ? prev.bazar.settings.map((s) => (s.organizationId === orgId ? settingsForm : s))
        : [...prev.bazar.settings, { ...settingsForm, organizationId: orgId }];
      return { ...prev, bazar: { ...prev.bazar, settings: nextSettings } };
    });
    notify('success', 'Bazar settings saved.');
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('bazar.reportsAndAudit')}
        subtitle="Additional Bazar Marketplace Sales Reports (D–M), Maker-Checker Approvals, Audit Trail & Accounting Config"
      />

      <Tabs
        activeId={tab}
        onChange={(k) => setTab(k as typeof tab)}
        tabs={[
          { id: 'reports', label: 'Bazar Sales Reports (D–M)' },
          { id: 'sale_formats', label: 'Sale Formats (1–7)' },
          { id: 'stock_formats', label: 'Stock Formats (1–3)' },
          { id: 'approvals', label: 'Approval Queue', count: orgApprovals.filter((a) => a.status === 'pending').length },
          { id: 'audit', label: 'Bazar Audit Logs', count: orgAuditLogs.length },
          ...(canConfigureAdmin ? [{ id: 'settings', label: t('bazar.settings') }] : []),
        ]}
      />

      {tab === 'sale_formats' && bazar && (
        <BazarFormatsView
          mode="sale"
          canExport={canExport}
          bazar={{ ...bazar, salesInvoices: invoices, salesReturns: bazar.salesReturns.filter((r) => invoices.some((inv) => inv.id === r.salesInvoiceId)) }}
          organizationId={orgId}
          clusters={db.clusters.filter((c) => c.organizationId === orgId)}
          shgs={db.shgs.filter((s) => s.organizationId === orgId)}
          members={db.members.filter((m) => m.organizationId === orgId)}
          fromDate={fromDate}
          toDate={toDate}
        />
      )}

      {tab === 'stock_formats' && bazar && (
        <BazarFormatsView
          mode="stock"
          canExport={canExport}
          bazar={isOrgWide ? bazar : { ...bazar, products: bazar.products.filter((prod) => inScope([prod.sellerClusterId], [prod.sellerShgId], [prod.sellerMemberId])), stockMovements: bazar.stockMovements.filter((m) => inScope([m.clusterId], [m.shgId])) }}
          organizationId={orgId}
          clusters={db.clusters.filter((c) => c.organizationId === orgId)}
          shgs={db.shgs.filter((s) => s.organizationId === orgId)}
          members={db.members.filter((m) => m.organizationId === orgId)}
          fromDate={fromDate}
          toDate={toDate}
        />
      )}

      {tab === 'reports' && (
        <div className="space-y-4">
          <div className="rounded-lg border border-navy-200 bg-navy-50 px-3 py-2 text-xs text-navy-900 font-medium">
            Bazar Marketplace Sales & Operational Reports — clearly separated from the 7 original purchase/inventory report formats.
          </div>

          <Card className="no-print">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end">
              <div className="lg:col-span-2">
                <label className="block text-[11px] text-slate-500 mb-1">Report Dimension (D–M)</label>
                <select className={inputCls} value={reportKind} onChange={(e) => setReportKind(e.target.value as ReportKind)}>
                  <option value="member_sales">D. Member-wise Sales Report</option>
                  <option value="shg_sales">E. SHG-wise Sales Report</option>
                  <option value="cluster_sales">F. Cluster-wise Sales Report</option>
                  <option value="seller_sales">G. Seller-wise Sales Report</option>
                  <option value="buyer_purchase">H. Buyer-wise Purchase Report</option>
                  <option value="product_sales">I. Product-wise Sales Report</option>
                  <option value="category_sales">J. Category-wise Sales Report</option>
                  <option value="period_sales">K. Periodic Sales Report</option>
                  <option value="outstanding_payments">L. Outstanding Payment Report</option>
                  <option value="sales_vs_purchase">M. Sales & Purchase Comparison Report</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Cluster</label>
                <select className={inputCls} value={clusterFilter} onChange={(e) => setClusterFilter(e.target.value)}>
                  <option value="">All Clusters</option>
                  {db.clusters.filter((c) => c.organizationId === orgId && (isOrgWide || assignedClusters.includes(c.id))).map((c) => <option key={c.id} value={c.id}>{c.nameEn}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">SHG</label>
                <select className={inputCls} value={shgFilter} onChange={(e) => setShgFilter(e.target.value)}>
                  <option value="">All SHGs</option>
                  {db.shgs.filter((s) => s.organizationId === orgId && (isOrgWide || assignedShgs.includes(s.id))).map((s) => <option key={s.id} value={s.id}>{s.nameEn}</option>)}
                </select>
              </div>
              <div className="flex gap-1.5">
                <Button size="sm" variant="outline" onClick={() => (canExport ? exportToCsv(`Bazar-${reportKind}.csv`, reportData.headers, reportData.rows) : notify('error', 'Your role does not have export permission.'))}><Download className="w-3.5 h-3.5" /> CSV</Button>
                <Button size="sm" variant="outline" onClick={() => (canExport ? exportToExcel(`Bazar-${reportKind}.xls`, `Bazar ${reportKind}`, reportData.headers, reportData.rows) : notify('error', 'Your role does not have export permission.'))}><Download className="w-3.5 h-3.5" /> Excel</Button>
                <Button size="sm" variant="outline" onClick={() => window.print()}><Printer className="w-3.5 h-3.5" /> Print</Button>
              </div>
            </div>
            <div className="flex gap-3 mt-2.5">
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500">From:</span>
                <input type="date" className={inputCls} value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500">To:</span>
                <input type="date" className={inputCls} value={toDate} onChange={(e) => setToDate(e.target.value)} />
              </div>
            </div>
          </Card>

          <Card title="Bazar Report Output" subtitle={`Generated dynamically from ${invoices.length} invoice(s) and ${bills.length} approved purchase bill(s)`}>
            <div className="overflow-x-auto border border-surface-border rounded-lg">
              <table className="w-full text-xs text-left">
                <thead className="bg-surface-muted border-b border-surface-border">
                  <tr>
                    {reportData.headers.map((h) => (
                      <th key={h} className="px-3 py-2 font-semibold text-navy-900">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {reportData.rows.length === 0 ? (
                    <tr>
                      <td colSpan={reportData.headers.length} className="px-3 py-8 text-center text-slate-500">
                        No records match the selected date or organizational filters.
                      </td>
                    </tr>
                  ) : (
                    reportData.rows.map((row, idx) => (
                      <tr key={idx}>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="px-3 py-2">{String(cell)}</td>
                        ))}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {tab === 'approvals' && (
        <Card title="Bazar Maker-Checker Approvals" subtitle="Unified queue for Sellers, Products, Purchase Bills, Bulk Orders & Sales Returns">
          <DataTable data={orgApprovals} columns={approvalCols} searchPlaceholder="Search approval requests..." />
        </Card>
      )}

      {tab === 'audit' && (
        <Card title="Bazar Immutable Audit Trail" subtitle="Every registration, approval, inventory movement, and settlement is recorded">
          <DataTable data={orgAuditLogs} columns={auditCols} searchPlaceholder="Search action, actor, entity ID..." />
        </Card>
      )}

      {tab === 'settings' && (
        <Card title="Bazar Marketplace & Accounting Integration Settings" subtitle="Configurable rules and ERP Chart of Accounts mapping">
          <form onSubmit={handleSaveSettings} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex items-center gap-2 p-3 rounded-lg border border-surface-border">
                <input type="checkbox" checked={settingsForm.allowCreditSales} onChange={(e) => setSettingsForm({ ...settingsForm, allowCreditSales: e.target.checked })} />
                <span>Allow Authorized Credit Sales Orders</span>
              </label>
              <label className="flex items-center gap-2 p-3 rounded-lg border border-surface-border">
                <input type="checkbox" checked={settingsForm.allowWholesaleForShgAndCluster} onChange={(e) => setSettingsForm({ ...settingsForm, allowWholesaleForShgAndCluster: e.target.checked })} />
                <span>Enable Wholesale Rate for SHG & Cluster Bulk Buyers</span>
              </label>
              <label className="flex items-center gap-2 p-3 rounded-lg border border-surface-border">
                <input type="checkbox" checked={settingsForm.requireProductApproval} onChange={(e) => setSettingsForm({ ...settingsForm, requireProductApproval: e.target.checked })} />
                <span>Require Bazar Admin Approval Before Publishing Products</span>
              </label>
              <FormField label="Default GST %">
                <input type="number" className={inputCls} value={settingsForm.defaultGstPercent} onChange={(e) => setSettingsForm({ ...settingsForm, defaultGstPercent: Number(e.target.value) || 0 })} />
              </FormField>
              <FormField label="SHG Development Fund %">
                <input type="number" step="0.5" className={inputCls} value={settingsForm.shgDevelopFundPercent ?? 2} onChange={(e) => setSettingsForm({ ...settingsForm, shgDevelopFundPercent: Number(e.target.value) || 0 })} />
              </FormField>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-surface-border">
              <FormField label="Goods Purchase A/C (Trading Dr)"><input className={inputCls} value={settingsForm.purchaseAccountCode} onChange={(e) => setSettingsForm({ ...settingsForm, purchaseAccountCode: e.target.value })} /></FormField>
              <FormField label="Bazar Sales Revenue A/C"><input className={inputCls} value={settingsForm.salesAccountCode} onChange={(e) => setSettingsForm({ ...settingsForm, salesAccountCode: e.target.value })} /></FormField>
              <FormField label="Sundry Creditors A/C"><input className={inputCls} value={settingsForm.creditorAccountCode} onChange={(e) => setSettingsForm({ ...settingsForm, creditorAccountCode: e.target.value })} /></FormField>
              <FormField label="Customer Receivable A/C"><input className={inputCls} value={settingsForm.receivableAccountCode} onChange={(e) => setSettingsForm({ ...settingsForm, receivableAccountCode: e.target.value })} /></FormField>
            </div>

            <div className="flex justify-end">
              <Button type="submit" size="sm"><ShieldCheck className="w-4 h-4" /> Save Bazar Settings</Button>
            </div>
          </form>
        </Card>
      )}
    </div>
  );
};
