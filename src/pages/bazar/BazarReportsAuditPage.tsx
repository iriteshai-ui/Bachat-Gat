import React, { useEffect, useMemo, useState } from 'react';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';
import type { ColumnDef } from '@tanstack/react-table';
import { Check, Download, Printer, ShieldCheck, X } from 'lucide-react';
import { computeCreditorIndividualLedger, computeFormat3StockRegister, computeGstNetting, computePeriodicCogs, getBazarSettingsForOrg, isBazarOrgWideRole, isValidGstPercent } from '../../domain/bazarEngine';
import type { BazarApproval, BazarAuditLog } from '../../domain/bazarTypes';
import { formatCurrency, formatDateTime } from '../../domain/money';
import { useApp } from '../../services/appContext';
import { evaluateExportAccess } from '../../domain/entitlements';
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
  const { db, currentOrg, currentUser, currentMembership, session, can, entitlementCtx, mutateDb, guardedMutateDb, notify } = useApp();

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
  // Refresh the form whenever the organization (or its saved
  // settings) changes: previously the form kept the first org's
  // values, and saving after an org switch overwrote the new org
  // with the previous org's settings.
  useEffect(() => {
    // Only on org switch (form still holds another org's row), so
    // in-progress edits are not clobbered by unrelated Bazar changes.
    if (settingsForm.organizationId !== orgId) setSettingsForm(settings);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, settings]);

  const canView = can('bazar_reports', 'view').allowed || can('bazar_admin', 'view').allowed;
  const canApproveAdmin = can('bazar_admin', 'approve').allowed;
  const canConfigureAdmin = can('bazar_admin', 'configure').allowed;
  // Role export permission AND plan export feature (evaluateExportAccess).
  const exportDecision = evaluateExportAccess(entitlementCtx, can('bazar_reports', 'export').allowed || can('bazar_admin', 'export').allowed);
  const canExport = exportDecision.allowed;
  const exportDeniedReason = exportDecision.reason || i18n.t('ui.exportIsNotAvailable');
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

  // Dropdown/format scope: scoped users only ever see their own
  // cluster/SHG/member options (org admin unchanged).
  const scopedClusters = db.clusters.filter(
    (c) => c.organizationId === orgId && (isOrgWide || assignedClusters.includes(c.id) || db.shgs.some((shg) => shg.clusterId === c.id && assignedShgs.includes(shg.id)))
  );
  const scopedShgs = db.shgs.filter(
    (shg) => shg.organizationId === orgId && inScope([shg.clusterId], [shg.id])
  );
  const scopedMembers = db.members.filter(
    (m) => m.organizationId === orgId && inScope([m.clusterId], [m.shgId], [m.id])
  );

  // GST netting for the selected period/scope: output GST (net of
  // approved sales-return reversal) minus input GST = net payable.
  const gstNetting = useMemo(
    () =>
      computeGstNetting({
        invoices,
        bills,
        salesReturns: (bazar?.salesReturns || []).filter(
          (r) => r.organizationId === orgId && invoices.some((inv) => inv.id === r.salesInvoiceId)
        ),
      }),
    [invoices, bills, bazar, orgId]
  );

  // Periodic-inventory COGS (reporting adjustment, no GL posting):
  // opening stock + net purchases - closing stock, valued at landed cost.
  const periodicCogs = useMemo(() => {
    const scopedProducts = (bazar?.products || []).filter(
      (prod) =>
        prod.organizationId === orgId &&
        inScope([prod.sellerClusterId], [prod.sellerShgId], [prod.sellerMemberId])
    );
    const sellerNameMap = new Map((bazar?.sellers || []).map((sel) => [sel.id, sel.shopNameEn || sel.memberNameEn]));
    const rows = computeFormat3StockRegister(scopedProducts, bazar?.stockMovements || [], sellerNameMap, {
      fromDate: fromDate || undefined,
      toDate: toDate || undefined,
    });
    const landedByProduct = new Map(scopedProducts.map((prod) => [prod.id, prod.landedCostPaise]));
    const openingStockPaise = rows.reduce(
      (sum, r) => sum + r.openingStockQty * (landedByProduct.get(r.productId) || 0),
      0
    );
    const closingStockPaise = rows.reduce((sum, r) => sum + r.valuationPaise, 0);
    const returnsNetPaise = (bazar?.salesReturns || [])
      .filter((r) => r.organizationId === orgId && r.approvalStatus === 'approved' && invoices.some((inv) => inv.id === r.salesInvoiceId))
      .reduce((sum, r) => sum + r.refundAmountPaise, 0);
    return computePeriodicCogs({
      openingStockPaise,
      purchasesNetPaise: bills.reduce((sum, b) => sum + b.netAmountPaise, 0),
      closingStockPaise,
      // Net sales after returns (refund is gross; GST part removed via netting summary).
      netSalesPaise:
        invoices.reduce((sum, i) => sum + i.netAmountPaise, 0) -
        Math.max(0, returnsNetPaise - gstNetting.returnGstReversalPaise),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bazar, orgId, invoices, bills, fromDate, toDate, isOrgWide, assignedShgs, assignedClusters, linkedMemberId, gstNetting.returnGstReversalPaise]);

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
        headers: [i18n.t('ui.sellerMember'), i18n.t('ui.invoices'), i18n.t('ui.netSales'), 'GST', i18n.t('ui.grossSales'), i18n.t('ui.collected'), i18n.t('ui.receivable')],
        rows: groupSales((inv) => {
          const mbr = db.members.find((m) => m.id === inv.sellerMemberId);
          return mbr ? `${mbr.memberCode} — ${mbr.fullNameEn}` : inv.sellerMemberId;
        }).map((g) => [g.label, g.count, formatCurrency(g.netPaise), formatCurrency(g.gstPaise), formatCurrency(g.grossPaise), formatCurrency(g.paidPaise), formatCurrency(g.duePaise)]),
      };
    }
    if (reportKind === 'shg_sales') {
      return {
        headers: [i18n.t('ui.sellerShg'), i18n.t('ui.invoices'), i18n.t('ui.netSales'), 'GST', i18n.t('ui.grossSales'), i18n.t('ui.collected'), i18n.t('ui.receivable')],
        rows: groupSales((inv) => db.shgs.find((s) => s.id === inv.sellerShgId)?.nameEn || inv.sellerShgId).map((g) => [
          g.label, g.count, formatCurrency(g.netPaise), formatCurrency(g.gstPaise), formatCurrency(g.grossPaise), formatCurrency(g.paidPaise), formatCurrency(g.duePaise),
        ]),
      };
    }
    if (reportKind === 'cluster_sales') {
      return {
        headers: [i18n.t('ui.sellerCluster'), i18n.t('ui.invoices'), i18n.t('ui.netSales'), 'GST', i18n.t('ui.grossSales'), i18n.t('ui.collected'), i18n.t('ui.receivable')],
        rows: groupSales((inv) => db.clusters.find((c) => c.id === inv.sellerClusterId)?.nameEn || inv.sellerClusterId).map((g) => [
          g.label, g.count, formatCurrency(g.netPaise), formatCurrency(g.gstPaise), formatCurrency(g.grossPaise), formatCurrency(g.paidPaise), formatCurrency(g.duePaise),
        ]),
      };
    }
    if (reportKind === 'seller_sales') {
      return {
        headers: [i18n.t('ui.sellerEnterprise'), i18n.t('ui.invoices'), i18n.t('ui.netSales'), 'GST', i18n.t('ui.grossSales'), i18n.t('ui.collected'), i18n.t('ui.receivable')],
        rows: groupSales((inv) => inv.sellerName).map((g) => [
          g.label, g.count, formatCurrency(g.netPaise), formatCurrency(g.gstPaise), formatCurrency(g.grossPaise), formatCurrency(g.paidPaise), formatCurrency(g.duePaise),
        ]),
      };
    }
    if (reportKind === 'buyer_purchase') {
      return {
        headers: [i18n.t('ui.buyerMemberShgCluster'), i18n.t('ui.ordersInvoices'), i18n.t('ui.netValue'), 'GST', i18n.t('ui.grossPurchase'), i18n.t('ui.paid'), i18n.t('app.pending')],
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
        headers: [reportKind === 'product_sales' ? i18n.t('ui.product') : i18n.t('ui.category'), i18n.t('ui.quantitySold'), 'GST', i18n.t('ui.totalSales')],
        rows: Array.from(m.values()).map((g) => [g.label, g.qty, formatCurrency(g.gstPaise), formatCurrency(g.totalPaise)]),
      };
    }
    if (reportKind === 'period_sales') {
      return {
        headers: [i18n.t('ui.monthYyyyMm'), i18n.t('ui.invoices'), i18n.t('ui.netSales'), 'GST', i18n.t('ui.grossSales'), i18n.t('ui.collected'), i18n.t('ui.balanceDue69a5')],
        rows: groupSales((inv) => inv.invoiceDate.slice(0, 7)).map((g) => [
          g.label, g.count, formatCurrency(g.netPaise), formatCurrency(g.gstPaise), formatCurrency(g.grossPaise), formatCurrency(g.paidPaise), formatCurrency(g.duePaise),
        ]),
      };
    }
    if (reportKind === 'outstanding_payments') {
      const custRows = invoices
        .filter((i) => i.grossAmountPaise - i.paidAmountPaise > 0)
        .map((i) => [
          i18n.t('ui.customerReceivable'),
          i.invoiceNumber,
          i.buyerName,
          i.invoiceDate,
          formatCurrency(i.grossAmountPaise),
          formatCurrency(i.paidAmountPaise),
          formatCurrency(i.grossAmountPaise - i.paidAmountPaise),
        ]);
      const supRows = (bazar?.suppliers || [])
        .filter((s) => s.organizationId === orgId && isOrgWide)
        .map((sup) => ({
          sup,
          ledger: computeCreditorIndividualLedger(sup, (bazar?.creditorTransactions || []).filter((c) => c.organizationId === orgId)),
        }))
        .filter((x) => x.ledger.closingBalancePaise > 0)
        .map(({ sup, ledger }) => [
          i18n.t('ui.supplierPayable'),
          '-',
          sup.name,
          toDate,
          formatCurrency(ledger.totalCreditPaise),
          formatCurrency(ledger.totalDebitPaise),
          formatCurrency(ledger.closingBalancePaise),
        ]);
      return {
        headers: [i18n.t('ui.type'), i18n.t('ui.reference'), i18n.t('ui.partyName'), i18n.t('ui.asOf'), i18n.t('ui.grossBilled'), i18n.t('ui.settledAdjusted'), i18n.t('ui.outstandingBalance')],
        rows: [...custRows, ...supRows],
      };
    }

    const totalSales = invoices.reduce((s, i) => s + i.grossAmountPaise, 0);
    const totalPurchases = bills.reduce((s, b) => s + b.grossAmountPaise, 0);
    return {
      headers: [i18n.t('ui.metric'), i18n.t('ui.approvedCount'), i18n.t('ui.netAmountf873'), 'GST', i18n.t('ui.grossAmount')],
      rows: [
        [
          i18n.t('ui.approvedGoodsPurchases'),
          bills.length,
          formatCurrency(bills.reduce((s, b) => s + b.netAmountPaise, 0)),
          formatCurrency(bills.reduce((s, b) => s + b.gstAmountPaise, 0)),
          formatCurrency(totalPurchases),
        ],
        [
          i18n.t('ui.bazarMarketplaceSales'),
          invoices.length,
          formatCurrency(invoices.reduce((s, i) => s + i.netAmountPaise, 0)),
          formatCurrency(invoices.reduce((s, i) => s + i.gstAmountPaise, 0)),
          formatCurrency(totalSales),
        ],
        [i18n.t('ui.grossSpreadNetPosition'), '-', '-', '-', formatCurrency(totalSales - totalPurchases)],
        [i18n.t('ui.gstOutputNetReturn'), '-', '-', formatCurrency(gstNetting.netOutputGstPaise), '-'],
        [i18n.t('ui.gstInputCreditPurchases'), '-', '-', formatCurrency(gstNetting.inputGstPaise), '-'],
        [
          gstNetting.netPayablePaise >= 0 ? i18n.t('ui.gstNetPayableOutputInput') : i18n.t('ui.gstExcessInputCreditCarriedForward'),
          '-', '-', formatCurrency(Math.abs(gstNetting.netPayablePaise)), '-',
        ],
        [i18n.t('ui.openingStockLanded'), '-', formatCurrency(periodicCogs.openingStockPaise), '-', '-'],
        [i18n.t('ui.closingStockLanded'), '-', formatCurrency(periodicCogs.closingStockPaise), '-', '-'],
        [i18n.t('ui.cogsPeriodic'), '-', formatCurrency(periodicCogs.cogsPaise), '-', '-'],
        [i18n.t('ui.grossProfitPeriodic'), '-', formatCurrency(periodicCogs.grossProfitPaise), '-', '-'],
      ],
    };
  }, [reportKind, invoices, bills, bazar, orgId, db.members, db.shgs, db.clusters, toDate, gstNetting, periodicCogs, isOrgWide]);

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
    return <AccessRestricted reason={i18n.t('ui.noPermissionBazarReports')} />;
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
      notify('error', i18n.t('ui.unknownApprovalType'));
      return;
    }
    if (res.ok) mutateDb(() => res.db);
    notify(res.ok ? 'success' : 'error', res.message);
  };

  const approvalCols: ColumnDef<BazarApproval, unknown>[] = [
    { id: 'type', header: i18n.t('ui.module'), cell: ({ row }) => <Badge tone="navy">{i18n.t(`enums.${row.original.entityType}`, row.original.entityType.replace(/_/g, ' '))}</Badge> },
    {
      id: 'title',
      header: i18n.t('ui.request'),
      accessorFn: (a) => `${a.title} ${a.entityType} ${a.requestedByName}`,
      cell: ({ row }) => <div><div className="font-semibold text-navy-900">{row.original.title}</div><div className="text-[11px] text-slate-500">{row.original.summary}</div></div>,
    },
    { id: 'reqBy', header: i18n.t('ui.requestedBy'), cell: ({ row }) => <span>{row.original.requestedByName} ({row.original.createdAt})</span> },
    { id: 'amt', header: i18n.t('app.amount'), cell: ({ row }) => (row.original.amountPaise ? formatCurrency(row.original.amountPaise) : '-') },
    { id: 'status', header: i18n.t('app.status'), cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    {
      id: 'actions',
      header: i18n.t('ui.checkerActions'),
      cell: ({ row }) => {
        const a = row.original;
        return a.status === 'pending' && canApproveAdmin ? (
          <div className="flex gap-1">
            <Button size="sm" variant="success" onClick={() => handleApprovalAction(a, 'approved')}><Check className="w-3 h-3" /> {i18n.t('app.approve')}</Button>
            <Button size="sm" variant="danger" onClick={() => handleApprovalAction(a, 'rejected')}><X className="w-3 h-3" /> {i18n.t('app.reject')}</Button>
          </div>
        ) : null;
      },
    },
  ];

  const auditCols: ColumnDef<BazarAuditLog, unknown>[] = [
    { id: 'time', header: i18n.t('ui.timestamp'), cell: ({ row }) => <span className="text-[11px] text-slate-500">{formatDateTime(row.original.timestamp)}</span> },
    {
      id: 'actor',
      header: i18n.t('ui.actor'),
      accessorFn: (l) => `${l.action} ${l.actorName} ${l.resource} ${l.details}`,
      cell: ({ row }) => <div><div className="font-semibold">{row.original.actorName}</div><div className="text-[10px] text-slate-500">{row.original.actorRole}</div></div>,
    },
    { id: 'action', header: i18n.t('ui.action'), cell: ({ row }) => <Badge tone="navy">{row.original.action}</Badge> },
    { id: 'resource', header: i18n.t('ui.entity'), cell: ({ row }) => <span className="font-mono text-xs">{row.original.resource} • {row.original.entityId}</span> },
    { id: 'details', header: i18n.t('ui.details'), cell: ({ row }) => <span className="text-xs text-slate-700">{row.original.details}</span> },
  ];

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canConfigureAdmin) {
      notify('error', i18n.t('ui.yourRoleDoesNotHaveBazarSettingsPermission'));
      return;
    }
    if (!isValidGstPercent(settingsForm.defaultGstPercent)) {
      notify('error', i18n.t('ui.defaultGstPercentMustBeBetween0And28'));
      return;
    }
    const devFund = settingsForm.shgDevelopFundPercent ?? 0;
    if (!Number.isFinite(devFund) || devFund < 0 || devFund > 100) {
      notify('error', i18n.t('ui.shgDevelopmentFundPercentMustBeBetween0And100'));
      return;
    }
    // Never trust the form's organizationId: always write the
    // CURRENT org's row, and re-check the configure permission at
    // mutation time via the guard.
    const saved = guardedMutateDb(
      'bazar_admin',
      'configure',
      (prev) => {
        if (!prev.bazar) return prev;
        const row = { ...settingsForm, organizationId: orgId };
        const exists = prev.bazar.settings.some((s) => s.organizationId === orgId);
        const nextSettings = exists
          ? prev.bazar.settings.map((s) => (s.organizationId === orgId ? row : s))
          : [...prev.bazar.settings, row];
        return { ...prev, bazar: { ...prev.bazar, settings: nextSettings } };
      },
      { action: 'BAZAR_SETTINGS_SAVED', resource: 'bazar_admin', details: `Saved Bazar settings for organization ${orgId}` }
    );
    if (saved) notify('success', i18n.t('ui.bazarSettingsSaved'));
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('bazar.reportsAndAudit')}
        subtitle={i18n.t('ui.additionalBazarMarketplaceSalesReportsDMMake4bb462')}/>

      <Tabs
        activeId={tab}
        onChange={(k) => setTab(k as typeof tab)}
        tabs={[
          { id: 'reports', label: i18n.t('ui.bazarSalesReportsDM') },
          { id: 'sale_formats', label: i18n.t('ui.saleFormats17') },
          { id: 'stock_formats', label: i18n.t('ui.stockFormats13') },
          { id: 'approvals', label: i18n.t('ui.approvalQueue'), count: orgApprovals.filter((a) => a.status === 'pending').length },
          { id: 'audit', label: i18n.t('ui.bazarAuditLogs'), count: orgAuditLogs.length },
          ...(canConfigureAdmin ? [{ id: 'settings', label: t('bazar.settings') }] : []),
        ]}
      />

      {tab === 'sale_formats' && bazar && (
        <BazarFormatsView
          mode="sale"
          canExport={canExport}
          onExportDenied={() => notify('error', exportDeniedReason)}
          bazar={{ ...bazar, salesInvoices: invoices, salesReturns: bazar.salesReturns.filter((r) => invoices.some((inv) => inv.id === r.salesInvoiceId)) }}
          organizationId={orgId}
          clusters={scopedClusters}
          shgs={scopedShgs}
          members={scopedMembers}
          fromDate={fromDate}
          toDate={toDate}
        />
      )}

      {tab === 'stock_formats' && bazar && (
        <BazarFormatsView
          mode="stock"
          canExport={canExport}
          onExportDenied={() => notify('error', exportDeniedReason)}
          bazar={isOrgWide ? bazar : { ...bazar, products: bazar.products.filter((prod) => inScope([prod.sellerClusterId], [prod.sellerShgId], [prod.sellerMemberId])), stockMovements: bazar.stockMovements.filter((m) => inScope([m.clusterId], [m.shgId])) }}
          organizationId={orgId}
          clusters={scopedClusters}
          shgs={scopedShgs}
          members={scopedMembers}
          fromDate={fromDate}
          toDate={toDate}
        />
      )}

      {tab === 'reports' && (
        <div className="space-y-4">
          <div className="rounded-lg border border-navy-200 bg-navy-50 px-3 py-2 text-xs text-navy-900 font-medium">{i18n.t('ui.bazarMarketplaceSalesOperationalReportsClear489815')} </div>

          <Card className="no-print">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end">
              <div className="lg:col-span-2">
                <label className="block text-[11px] text-slate-500 mb-1">{i18n.t('ui.reportDimensionDM')}</label>
                <select className={inputCls} value={reportKind} onChange={(e) => setReportKind(e.target.value as ReportKind)}>
                  <option value="member_sales">{i18n.t('ui.dMemberWiseSalesReport')}</option>
                  <option value="shg_sales">{i18n.t('ui.eShgWiseSalesReport')}</option>
                  <option value="cluster_sales">{i18n.t('ui.fClusterWiseSalesReport')}</option>
                  <option value="seller_sales">{i18n.t('ui.gSellerWiseSalesReport')}</option>
                  <option value="buyer_purchase">{i18n.t('ui.hBuyerWisePurchaseReport')}</option>
                  <option value="product_sales">{i18n.t('ui.iProductWiseSalesReport')}</option>
                  <option value="category_sales">{i18n.t('ui.jCategoryWiseSalesReport')}</option>
                  <option value="period_sales">{i18n.t('ui.kPeriodicSalesReport')}</option>
                  <option value="outstanding_payments">{i18n.t('ui.lOutstandingPaymentReport')}</option>
                  <option value="sales_vs_purchase">{i18n.t('ui.mSalesPurchaseComparisonReport')}</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">{i18n.t('ui.cluster')}</label>
                <select className={inputCls} value={clusterFilter} onChange={(e) => setClusterFilter(e.target.value)}>
                  <option value="">{i18n.t('ui.allClusters')}</option>
                  {db.clusters.filter((c) => c.organizationId === orgId && (isOrgWide || assignedClusters.includes(c.id))).map((c) => <option key={c.id} value={c.id}>{c.nameEn}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">{i18n.t('ui.shg')}</label>
                <select className={inputCls} value={shgFilter} onChange={(e) => setShgFilter(e.target.value)}>
                  <option value="">{i18n.t('ui.allShgs')}</option>
                  {db.shgs.filter((s) => s.organizationId === orgId && (isOrgWide || assignedShgs.includes(s.id))).map((s) => <option key={s.id} value={s.id}>{s.nameEn}</option>)}
                </select>
              </div>
              <div className="flex gap-1.5">
                <Button size="sm" variant="outline" onClick={() => (canExport ? exportToCsv(`Bazar-${reportKind}.csv`, reportData.headers, reportData.rows) : notify('error', exportDeniedReason))}><Download className="w-3.5 h-3.5" /> CSV</Button>
                <Button size="sm" variant="outline" onClick={() => (canExport ? exportToExcel(`Bazar-${reportKind}.xls`, `Bazar ${reportKind}`, reportData.headers, reportData.rows) : notify('error', exportDeniedReason))}><Download className="w-3.5 h-3.5" /> Excel</Button>
                <Button size="sm" variant="outline" onClick={() => window.print()}><Printer className="w-3.5 h-3.5" /> {i18n.t('ui.print')}</Button>
              </div>
            </div>
            <div className="flex gap-3 mt-2.5">
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500">{i18n.t('ui.from')}</span>
                <input type="date" className={inputCls} value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500">{i18n.t('ui.to')}</span>
                <input type="date" className={inputCls} value={toDate} onChange={(e) => setToDate(e.target.value)} />
              </div>
            </div>
          </Card>

          <Card
            title={i18n.t('ui.gstNettingPeriodicInventoryCogs')} subtitle={i18n.t('ui.gstNettingSubtitle', { from: fromDate, to: toDate, scope: isOrgWide ? '' : i18n.t('ui.yourScopeOnly') })}
          >
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-surface-muted border border-surface-border">
                <span className="text-slate-500 block">{i18n.t('ui.outputGstSales')}</span>
                <strong className="text-navy-900 tabular-nums">{formatCurrency(gstNetting.outputGstPaise)}</strong>
                <span className="text-slate-500 block mt-1">Less: return reversal {formatCurrency(gstNetting.returnGstReversalPaise)}</span>
              </div>
              <div className="p-3 rounded-lg bg-surface-muted border border-surface-border">
                <span className="text-slate-500 block">{i18n.t('ui.inputGstPurchases')}</span>
                <strong className="text-navy-900 tabular-nums">{formatCurrency(gstNetting.inputGstPaise)}</strong>
              </div>
              <div className="p-3 rounded-lg bg-navy-50 border border-navy-200">
                <span className="text-slate-500 block">{gstNetting.netPayablePaise >= 0 ? i18n.t('ui.gstNetPayable') : i18n.t('ui.excessInputCreditCF')}</span>
                <strong className="text-navy-900 tabular-nums">{formatCurrency(Math.abs(gstNetting.netPayablePaise))}</strong>
                <span className="text-slate-500 block mt-1">{i18n.t('ui.netOutputInput', { output: formatCurrency(gstNetting.netOutputGstPaise), input: formatCurrency(gstNetting.inputGstPaise) })}</span>
              </div>
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                <span className="text-slate-500 block">{i18n.t('ui.grossProfitPeriodic')}</span>
                <strong className="text-emerald-900 tabular-nums">{formatCurrency(periodicCogs.grossProfitPaise)}</strong>
                <span className="text-slate-500 block mt-1">
                  COGS {formatCurrency(periodicCogs.cogsPaise)} = opening {formatCurrency(periodicCogs.openingStockPaise)} + purchases {formatCurrency(periodicCogs.purchasesNetPaise)} − closing {formatCurrency(periodicCogs.closingStockPaise)}
                </span>
              </div>
            </div>
          </Card>

          <Card title={i18n.t('ui.bazarReportOutput')} subtitle={i18n.t('ui.generatedFromInvoices', { invoices: invoices.length, bills: bills.length })}>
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
                      <td colSpan={reportData.headers.length} className="px-3 py-8 text-center text-slate-500">{i18n.t('ui.noRecordsMatchTheSelectedDateOrOrganizationalFilters')} </td>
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
        <Card title={i18n.t('ui.bazarMakerCheckerApprovals')} subtitle={i18n.t('ui.unifiedQueueForSellersProductsPurchaseBillsBbd9530')}>
          <DataTable data={orgApprovals} columns={approvalCols} searchPlaceholder={i18n.t('ui.searchApprovalRequests')} />
        </Card>
      )}

      {tab === 'audit' && (
        <Card title={i18n.t('ui.bazarImmutableAuditTrail')} subtitle={i18n.t('ui.everyRegistrationApprovalInventoryMovementAnb62748')}>
          <DataTable data={orgAuditLogs} columns={auditCols} searchPlaceholder={i18n.t('ui.searchActionActorEntity')} />
        </Card>
      )}

      {tab === 'settings' && (
        <Card title={i18n.t('ui.bazarMarketplaceAccountingIntegrationSettings')} subtitle={i18n.t('ui.configurableRulesAndErpChartOfAccountsMapping')}>
          <form onSubmit={handleSaveSettings} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex items-center gap-2 p-3 rounded-lg border border-surface-border">
                <input type="checkbox" checked={settingsForm.allowCreditSales} onChange={(e) => setSettingsForm({ ...settingsForm, allowCreditSales: e.target.checked })} />
                <span>{i18n.t('ui.allowAuthorizedCreditSalesOrders')}</span>
              </label>
              <label className="flex items-center gap-2 p-3 rounded-lg border border-surface-border">
                <input type="checkbox" checked={settingsForm.allowWholesaleForShgAndCluster} onChange={(e) => setSettingsForm({ ...settingsForm, allowWholesaleForShgAndCluster: e.target.checked })} />
                <span>{i18n.t('ui.enableWholesaleRateForShgClusterBulkBuyers')}</span>
              </label>
              <label className="flex items-center gap-2 p-3 rounded-lg border border-surface-border">
                <input type="checkbox" checked={settingsForm.requireProductApproval} onChange={(e) => setSettingsForm({ ...settingsForm, requireProductApproval: e.target.checked })} />
                <span>{i18n.t('ui.requireBazarAdminApprovalBeforePublishingProducts')}</span>
              </label>
              <FormField label={i18n.t('ui.defaultGst')}>
                <input type="number" className={inputCls} value={settingsForm.defaultGstPercent} onChange={(e) => setSettingsForm({ ...settingsForm, defaultGstPercent: Number(e.target.value) || 0 })} />
              </FormField>
              <FormField label={i18n.t('ui.shgDevelopmentFund351b')}>
                <input type="number" step="0.5" className={inputCls} value={settingsForm.shgDevelopFundPercent ?? 2} onChange={(e) => setSettingsForm({ ...settingsForm, shgDevelopFundPercent: Number(e.target.value) || 0 })} />
              </FormField>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-surface-border">
              <FormField label={i18n.t('ui.goodsPurchaseACTradingDr')}><input className={inputCls} value={settingsForm.purchaseAccountCode} onChange={(e) => setSettingsForm({ ...settingsForm, purchaseAccountCode: e.target.value })} /></FormField>
              <FormField label={i18n.t('ui.bazarSalesRevenueAC')}><input className={inputCls} value={settingsForm.salesAccountCode} onChange={(e) => setSettingsForm({ ...settingsForm, salesAccountCode: e.target.value })} /></FormField>
              <FormField label={i18n.t('ui.sundryCreditorsAC')}><input className={inputCls} value={settingsForm.creditorAccountCode} onChange={(e) => setSettingsForm({ ...settingsForm, creditorAccountCode: e.target.value })} /></FormField>
              <FormField label={i18n.t('ui.customerReceivableAC')}><input className={inputCls} value={settingsForm.receivableAccountCode} onChange={(e) => setSettingsForm({ ...settingsForm, receivableAccountCode: e.target.value })} /></FormField>
            </div>

            <div className="rounded-lg border border-navy-200 bg-navy-50 px-3 py-2 text-navy-900">
              GST position ({fromDate} to {toDate}): output {formatCurrency(gstNetting.netOutputGstPaise)} (after return reversal {formatCurrency(gstNetting.returnGstReversalPaise)}) − input {formatCurrency(gstNetting.inputGstPaise)} ={' '}
              <strong>{gstNetting.netPayablePaise >= 0 ? `net payable ${formatCurrency(gstNetting.netPayablePaise)}` : `excess input credit carried forward ${formatCurrency(-gstNetting.netPayablePaise)}`}</strong>.
              Change the period on the Reports tab to recompute.
            </div>
            <div className="flex justify-end">
              <Button type="submit" size="sm"><ShieldCheck className="w-4 h-4" /> {i18n.t('ui.saveBazarSettings')}</Button>
            </div>
          </form>
        </Card>
      )}
    </div>
  );
};
