import React, { useMemo, useState } from 'react';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';
import type { ColumnDef } from '@tanstack/react-table';
import { ArrowRightCircle, Check, ClipboardList, Download, FileText, Plus, Printer, X } from 'lucide-react';
import { bazarPackLabel, isBazarOrgWideRole } from '../../domain/bazarEngine';
import type { BazarDemandForm, BazarDemandLineItem, BazarOrder } from '../../domain/bazarTypes';
import { formatCurrency, formatDate, uid } from '../../domain/money';
import { useApp } from '../../services/appContext';
import { evaluateExportAccess } from '../../domain/entitlements';
import {
  convertApprovedDemandToOrders,
  createOrUpdateDemandForm,
  transitionBazarOrderStatus,
  transitionDemandFormStatus,
} from '../../services/bazarService';
import { exportToCsv, exportToExcel } from '../../services/exportUtils';
import {
  AccessRestricted,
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

function buildInitialDemandRows(count = 13): BazarDemandLineItem[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: uid('bdi'),
    serialNumber: idx + 1,
    category: '',
    itemName: '',
    weight: '',
    quantity: 0,
  }));
}

export const BazarOrdersDemandsPage: React.FC = () => {
  const { t } = useTranslation();
  const { db, currentOrg, currentUser, currentMembership, session, can, entitlementCtx, mutateDb, notify } = useApp();

  const orgId = currentOrg?.id || '';
  const bazar = db.bazar;
  const assignedClusters = currentMembership?.assignedClusterIds || [];
  const assignedShgs = currentMembership?.assignedShgIds || [];
  const linkedMemberId = currentMembership?.linkedMemberId;

  const [tab, setTab] = useState<'orders' | 'demands'>('orders');
  const [statusFilter, setStatusFilter] = useState('');

  const [selectedOrder, setSelectedOrder] = useState<BazarOrder | null>(null);
  const [partialMap, setPartialMap] = useState<Record<string, number>>({});

  const [demandModalOpen, setDemandModalOpen] = useState(false);
  const [editingDemand, setEditingDemand] = useState<BazarDemandForm | null>(null);
  const [demandClusterId, setDemandClusterId] = useState(assignedClusters[0] || '');
  const [demandShgId, setDemandShgId] = useState(assignedShgs[0] || '');
  const [demandMemberId, setDemandMemberId] = useState(linkedMemberId || '');
  const [demandDate, setDemandDate] = useState('2026-12-28');
  const [demandDeliveryDate, setDemandDeliveryDate] = useState('2027-01-05');
  const [demandOrderBy, setDemandOrderBy] = useState(currentUser?.name || '');
  const [demandCheckedBy, setDemandCheckedBy] = useState('');
  const [demandDeliveryBy, setDemandDeliveryBy] = useState('');
  const [demandNotes, setDemandNotes] = useState('');
  const [demandRows, setDemandRows] = useState<BazarDemandLineItem[]>(() => buildInitialDemandRows(13));
  const [previewDemand, setPreviewDemand] = useState<BazarDemandForm | null>(null);

  const canView =
    can('bazar_storefront', 'view').allowed ||
    can('bazar_demands', 'view').allowed ||
    can('bazar_seller', 'view').allowed;
  const roleCodes = session.activeRoleCode ? [session.activeRoleCode] : currentMembership?.roleCodes || [];
  const isAdminOrMgr = isBazarOrgWideRole(roleCodes);
  const isShgScoped = roleCodes.some((r) => ['bazar_shg_rep', 'shg_admin', 'secretary', 'accountant'].includes(r));
  const isClusterScoped = roleCodes.some((r) => ['cluster_admin', 'bazar_cluster_rep'].includes(r));
  // Role export permission AND plan export feature (evaluateExportAccess).
  const exportDecision = evaluateExportAccess(entitlementCtx, can('bazar_demands', 'export').allowed || can('bazar_reports', 'export').allowed);
  const canExport = exportDecision.allowed;
  const exportDeniedReason = exportDecision.reason || i18n.t('ui.exportIsNotAvailable');
  const canApproveSellerOrders = can('bazar_seller', 'approve').allowed || can('bazar_admin', 'approve').allowed;
  const canApproveDemands = can('bazar_demands', 'approve').allowed || can('bazar_admin', 'approve').allowed;
  const canCreateOrders = can('bazar_storefront', 'create').allowed || can('bazar_admin', 'approve').allowed;

  const actor = {
    userId: currentUser?.id || 'system',
    userName: currentUser?.name || 'System',
    roleCode: roleCodes[0] || 'bazar_buyer',
    roleCodes,
  };
  const canManageOrder = (o: BazarOrder) =>
    isAdminOrMgr ||
    (linkedMemberId !== undefined && o.sellerMemberId === linkedMemberId) ||
    (isShgScoped && assignedShgs.includes(o.sellerShgId)) ||
    (isClusterScoped && assignedClusters.includes(o.sellerClusterId));
  const canCancelOrder = (o: BazarOrder) =>
    canManageOrder(o) ||
    o.createdByUserId === currentUser?.id ||
    (linkedMemberId !== undefined && o.buyerMemberId === linkedMemberId) ||
    (isShgScoped && assignedShgs.includes(o.buyerShgId || '')) ||
    (isClusterScoped && assignedClusters.includes(o.buyerClusterId || ''));

  // Demand create/edit dropdowns follow scope: cluster reps pick
  // within their cluster, SHG reps within their SHG, members only
  // themselves. (Previously "no assignment" meant the whole org.)
  const linkedMember = linkedMemberId ? db.members.find((m) => m.id === linkedMemberId) : undefined;
  const clusterInDemandScope = (clusterId: string) =>
    isAdminOrMgr ||
    assignedClusters.includes(clusterId) ||
    db.shgs.some((shg) => shg.clusterId === clusterId && assignedShgs.includes(shg.id)) ||
    linkedMember?.clusterId === clusterId;
  const shgInDemandScope = (shg: { id: string; clusterId: string }) =>
    isAdminOrMgr ||
    assignedShgs.includes(shg.id) ||
    assignedClusters.includes(shg.clusterId) ||
    linkedMember?.shgId === shg.id;
  const clusters = db.clusters.filter((c) => c.organizationId === orgId && clusterInDemandScope(c.id));
  const shgs = db.shgs.filter((s) => s.organizationId === orgId && (!demandClusterId || s.clusterId === demandClusterId) && shgInDemandScope(s));
  const members = db.members.filter(
    (m) =>
      m.organizationId === orgId &&
      (!demandShgId || m.shgId === demandShgId) &&
      (isAdminOrMgr || assignedClusters.includes(m.clusterId) || assignedShgs.includes(m.shgId) || m.id === linkedMemberId)
  );
  const orgProducts = (bazar?.products || []).filter((p) => p.organizationId === orgId && p.approvalStatus === 'approved' && p.active);

  const visibleOrders = useMemo(() => {
    return (bazar?.orders || []).filter((o) => {
      if (o.buyerOrganizationId !== orgId) return false;
      if (statusFilter && o.orderStatus !== statusFilter) return false;
      if (isAdminOrMgr) return true;
      if (linkedMemberId && (o.buyerMemberId === linkedMemberId || o.sellerMemberId === linkedMemberId)) return true;
      if (o.createdByUserId === currentUser?.id) return true;
      if (isShgScoped && assignedShgs.length > 0 && (assignedShgs.includes(o.buyerShgId || '') || assignedShgs.includes(o.sellerShgId))) return true;
      if (isClusterScoped && assignedClusters.length > 0 && (assignedClusters.includes(o.buyerClusterId || '') || assignedClusters.includes(o.sellerClusterId))) return true;
      return false;
    });
  }, [bazar, orgId, statusFilter, assignedClusters, assignedShgs, linkedMemberId, isAdminOrMgr, isShgScoped, isClusterScoped, currentUser]);

  const visibleDemands = useMemo(
    () =>
      (bazar?.demands || []).filter(
        (d) =>
          d.organizationId === orgId &&
          (isAdminOrMgr ||
            (linkedMemberId !== undefined && d.memberId === linkedMemberId) ||
            (isShgScoped && assignedShgs.includes(d.shgId)) ||
            (isClusterScoped && assignedClusters.includes(d.clusterId)))
      ),
    [bazar, orgId, assignedShgs, assignedClusters, isAdminOrMgr, isShgScoped, isClusterScoped, linkedMemberId]
  );

  if (!canView) {
    return <AccessRestricted reason={i18n.t('ui.noPermissionBazarOrders')} />;
  }

  const openOrderDetail = (o: BazarOrder) => {
    setSelectedOrder(o);
    const map: Record<string, number> = {};
    o.items.forEach((it) => {
      map[it.id] =
        o.orderStatus === 'order_submitted' || o.orderStatus === 'seller_review' ? it.quantity : it.fulfilledQty;
    });
    setPartialMap(map);
  };

  const runOrderTransition = (
    orderId: string,
    nextStatus: BazarOrder['orderStatus'],
    opts?: { rejectionReason?: string; fulfilledQtyByItemId?: Record<string, number> }
  ) => {
    const res = transitionBazarOrderStatus(db, orderId, nextStatus, actor, opts);
    if (res.ok) mutateDb(() => res.db);
    notify(res.ok ? 'success' : 'error', res.message);
    if (res.ok) setSelectedOrder(null);
  };

  const openNewDemandModal = () => {
    setEditingDemand(null);
    setDemandClusterId(assignedClusters[0] || clusters[0]?.id || '');
    setDemandShgId(assignedShgs[0] || shgs[0]?.id || '');
    setDemandMemberId(linkedMemberId || '');
    setDemandDate(new Date().toISOString().slice(0, 10));
    setDemandDeliveryDate('2027-01-10');
    setDemandOrderBy(currentUser?.name || '');
    setDemandCheckedBy('');
    setDemandDeliveryBy('');
    setDemandNotes('');
    setDemandRows(buildInitialDemandRows(13));
    setDemandModalOpen(true);
  };

  const openEditDemandModal = (d: BazarDemandForm) => {
    setEditingDemand(d);
    setDemandClusterId(d.clusterId);
    setDemandShgId(d.shgId);
    setDemandMemberId(d.memberId || '');
    setDemandDate(d.date);
    setDemandDeliveryDate(d.deliveryDate);
    setDemandOrderBy(d.orderByName);
    setDemandCheckedBy(d.checkedByName || '');
    setDemandDeliveryBy(d.deliveryByName || '');
    setDemandNotes(d.notes || '');
    const padded = [...d.items];
    while (padded.length < 13) {
      padded.push({ id: uid('bdi'), serialNumber: padded.length + 1, category: '', itemName: '', weight: '', quantity: 0 });
    }
    setDemandRows(padded);
    setDemandModalOpen(true);
  };

  const saveDemand = (submitImmediately: boolean) => {
    const res = createOrUpdateDemandForm(
        db,
        {
          id: editingDemand?.id,
          organizationId: orgId,
          clusterId: demandClusterId,
          shgId: demandShgId,
          memberId: demandMemberId || undefined,
          date: demandDate,
          deliveryDate: demandDeliveryDate,
          items: demandRows,
          orderByName: demandOrderBy,
          checkedByName: demandCheckedBy || undefined,
          deliveryByName: demandDeliveryBy || undefined,
          notes: demandNotes || undefined,
          submitImmediately,
        },
        actor
      );
    if (res.ok) mutateDb(() => res.db);
    notify(res.ok ? 'success' : 'error', res.message);
    if (res.ok) setDemandModalOpen(false);
  };

  const orderCols: ColumnDef<BazarOrder, unknown>[] = [
    {
      id: 'num',
      header: i18n.t('ui.orderDate'),
      accessorFn: (o) => `${o.orderNumber} ${o.buyerName} ${o.sellerName}`,
      cell: ({ row }) => {
        const o = row.original;
        return (
          <div>
            <div className="font-mono font-bold text-navy-900">{o.orderNumber}</div>
            <div className="text-[11px] text-slate-500">{formatDate(o.orderDate)} • Due {formatDate(o.deliveryDate)}</div>
          </div>
        );
      },
    },
    {
      id: 'buyer',
      header: i18n.t('ui.buyer'),
      accessorFn: (o) => o.buyerName,
      cell: ({ row }) => {
        const o = row.original;
        return (
          <div>
            <div className="font-semibold text-navy-900">{o.buyerName}</div>
            <div className="text-[11px] text-slate-500 capitalize">{o.buyerType.replace('_', ' ')} {o.isBulkOrder ? '• BULK' : ''}</div>
          </div>
        );
      },
    },
    { id: 'seller', header: i18n.t('ui.sellerEnterprise'), accessorKey: 'sellerName' },
    {
      id: 'total',
      header: i18n.t('app.amount'),
      cell: ({ row }) => {
        const o = row.original;
        return (
          <div>
            <div className="font-bold text-navy-900">{formatCurrency(o.totalAmountPaise)}</div>
            <div className="text-[10px] text-slate-500">{o.paymentMode.toUpperCase()}</div>
          </div>
        );
      },
    },
    { id: 'payStatus', header: i18n.t('ui.payment'), cell: ({ row }) => <StatusBadge status={row.original.paymentStatus} /> },
    { id: 'ordStatus', header: i18n.t('ui.orderStatusbbd3'), cell: ({ row }) => <StatusBadge status={row.original.orderStatus} /> },
    {
      id: 'actions',
      header: i18n.t('ui.workflowActions'),
      cell: ({ row }) => {
        const o = row.original;
        return (
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant="outline" onClick={() => openOrderDetail(o)}>{i18n.t('ui.manage')}</Button>
            {(o.orderStatus === 'order_submitted' || o.orderStatus === 'seller_review') && canApproveSellerOrders && canManageOrder(o) && (
              <Button size="sm" variant="success" onClick={() => runOrderTransition(o.id, 'accepted')}><Check className="w-3 h-3" /> {i18n.t('ui.accept')}</Button>
            )}
            {o.orderStatus === 'accepted' && canManageOrder(o) && (
              <Button size="sm" onClick={() => runOrderTransition(o.id, 'confirmed')}>{i18n.t('ui.confirmInvoice')}</Button>
            )}
          </div>
        );
      },
    },
  ];

  const demandCols: ColumnDef<BazarDemandForm, unknown>[] = [
    {
      id: 'serial',
      header: i18n.t('ui.serialDate'),
      accessorFn: (d) => `${d.serialNumber} ${d.orderByName} ${d.shgId}`,
      cell: ({ row }) => {
        const d = row.original;
        return (
          <div>
            <div className="font-mono font-bold text-navy-900">{d.serialNumber}</div>
            <div className="text-[11px] text-slate-500">{i18n.t('ui.reqDel', { req: formatDate(d.date), del: formatDate(d.deliveryDate) })}</div>
          </div>
        );
      },
    },
    {
      id: 'scope',
      header: i18n.t('ui.clusterShg'),
      cell: ({ row }) => {
        const d = row.original;
        const cl = clusters.find((c) => c.id === d.clusterId);
        const sg = db.shgs.find((s) => s.id === d.shgId);
        return (
          <div className="text-xs">
            <div className="font-semibold text-navy-900">{sg?.nameEn || d.shgId}</div>
            <div className="text-[11px] text-slate-500">{cl?.nameEn || d.clusterId}</div>
          </div>
        );
      },
    },
    {
      id: 'items',
      header: i18n.t('ui.itemsDemanded'),
      cell: ({ row }) => {
        const nonEmpty = row.original.items.filter((i) => i.itemName.trim().length > 0);
        return <span className="text-xs">{nonEmpty.length} line(s) • Total Qty: {nonEmpty.reduce((s, i) => s + i.quantity, 0)}</span>;
      },
    },
    {
      id: 'sigs',
      header: i18n.t('ui.orderCheckedDeliveryBy'),
      cell: ({ row }) => {
        const d = row.original;
        return <div className="text-[11px] text-slate-600">{d.orderByName} / {d.checkedByName || '-'} / {d.deliveryByName || '-'}</div>;
      },
    },
    { id: 'status', header: i18n.t('app.status'), cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    {
      id: 'actions',
      header: i18n.t('app.actions'),
      cell: ({ row }) => {
        const d = row.original;
        return (
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant="outline" onClick={() => setPreviewDemand(d)}><FileText className="w-3 h-3" /> {i18n.t('ui.printView')}</Button>
            {d.status === 'draft' && <Button size="sm" variant="outline" onClick={() => openEditDemandModal(d)}>{i18n.t('app.edit')}</Button>}
            {d.status === 'submitted' && canApproveDemands && (
              <>
                <Button
                  size="sm"
                  variant="success"
                  onClick={() =>
{ const res = transitionDemandFormStatus(db, d.id, 'approved', actor); if (res.ok) mutateDb(() => res.db); notify(res.ok ? 'success' : 'error', res.message); }
                  }
                >{i18n.t('app.approve')} </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() =>
{ const res = transitionDemandFormStatus(db, d.id, 'rejected', actor, 'Out of cycle'); if (res.ok) mutateDb(() => res.db); notify(res.ok ? 'success' : 'error', res.message); }
                  }
                >{i18n.t('app.reject')} </Button>
              </>
            )}
            {d.status === 'approved' && canCreateOrders && (
              <Button
                size="sm"
                onClick={() =>
{ const res = convertApprovedDemandToOrders(db, d.id, actor); if (res.ok) mutateDb(() => res.db); notify(res.ok ? 'success' : 'error', res.message); }
                }
              >
                <ArrowRightCircle className="w-3 h-3" /> {i18n.t('ui.convertToOrder')} </Button>
            )}
          </div>
        );
      },
    },
  ];

  const exportDemandRows = (d: BazarDemandForm, asExcel: boolean) => {
    if (!canExport) {
      notify('error', exportDeniedReason);
      return;
    }
    const headers = [i18n.t('ui.srNo'), i18n.t('ui.category'), i18n.t('ui.itemName'), i18n.t('ui.weight'), i18n.t('ui.quantity')];
    const rows = d.items.map((r) => [r.serialNumber, r.category, r.itemName, r.weight, r.quantity]);
    if (asExcel) exportToExcel(`Demand-${d.serialNumber}.xls`, i18n.t('ui.goodsDemandNotAccounting', { serial: d.serialNumber }), headers, rows);
    else exportToCsv(`Demand-${d.serialNumber}.csv`, headers, rows);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('bazar.ordersAndDemands')}
        subtitle={i18n.t('ui.fullMarketplaceOrderFulfilmentWorkflowOperat76c635')} actions={<Button size="sm" onClick={openNewDemandModal}><Plus className="w-4 h-4" /> {i18n.t('ui.newGoodsDemandForm')}</Button>}
      />

      <Tabs
        activeId={tab}
        onChange={(k) => setTab(k as typeof tab)}
        tabs={[
          { id: 'orders', label: i18n.t('ui.marketplaceOrders'), count: visibleOrders.length },
          { id: 'demands', label: t('bazar.goodsDemandTitle'), count: visibleDemands.length },
        ]}
      />

      {tab === 'orders' && (
        <Card
          title={i18n.t('ui.buyerSellerOrders')} subtitle={i18n.t('ui.cartSubmittedSellerReviewAcceptedConfirmedInf1f9d9')} action={
            <select className={`${inputCls} w-44`} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">{i18n.t('ui.allOrderStatuses')}</option>
              <option value="order_submitted">{i18n.t('ui.orderSubmitted')}</option>
              <option value="seller_review">{i18n.t('ui.sellerReview')}</option>
              <option value="accepted">{i18n.t('ui.accepted')}</option>
              <option value="confirmed">{i18n.t('ui.confirmed')}</option>
              <option value="processing">{i18n.t('ui.processing')}</option>
              <option value="ready_for_delivery">{i18n.t('ui.readyForDelivery')}</option>
              <option value="dispatched">{i18n.t('ui.dispatched')}</option>
              <option value="delivered">{i18n.t('ui.delivered')}</option>
              <option value="completed">{i18n.t('ui.completed')}</option>
              <option value="rejected">{i18n.t('app.rejected')}</option>
            </select>
          }
        >
          <DataTable data={visibleOrders} columns={orderCols} searchPlaceholder={i18n.t('ui.searchOrderBuyerSeller')} />
        </Card>
      )}

      {tab === 'demands' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
            <div className="flex items-center gap-2 font-semibold">
              <ClipboardList className="w-4 h-4 shrink-0" />
              <span>{t('bazar.goodsDemandTitle')} — {t('bazar.notForAccounting')}</span>
            </div>
            <span>Operational demand document only. Does not create ledger entries; approved demands convert to Orders upon confirmation.</span>
          </div>

          <Card title={t('bazar.goodsDemandTitle')} subtitle={i18n.t('ui.minimum13DemandLineItemsPerRegisterSheet')}>
            <DataTable data={visibleDemands} columns={demandCols} searchPlaceholder={i18n.t('ui.searchSerialShgOrderedBy')} />
          </Card>
        </div>
      )}

      <Modal open={Boolean(selectedOrder)} onClose={() => setSelectedOrder(null)} title={selectedOrder ? i18n.t('ui.orderFulfilmentConsole', { number: selectedOrder.orderNumber }) : ''} size="lg">
        {selectedOrder && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-surface-muted p-3 rounded-lg">
              <div><span className="text-slate-500">{i18n.t('ui.buyer713c')}</span> <strong>{selectedOrder.buyerName}</strong></div>
              <div><span className="text-slate-500">{i18n.t('ui.seller00be')}</span> <strong>{selectedOrder.sellerName}</strong></div>
              <div><span className="text-slate-500">{i18n.t('ui.orderStatus')}</span> <StatusBadge status={selectedOrder.orderStatus} /></div>
              <div><span className="text-slate-500">{i18n.t('ui.paymentStatus')}</span> <StatusBadge status={selectedOrder.paymentStatus} /></div>
            </div>

            <div className="border border-surface-border rounded-lg overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-surface-muted border-b border-surface-border">
                  <tr>
                    <th className="px-3 py-2">{i18n.t('ui.item')}</th>
                    <th className="px-3 py-2">{i18n.t('ui.ordered')}</th>
                    <th className="px-3 py-2">{i18n.t('ui.fulfilledQty')}</th>
                    <th className="px-3 py-2 text-right">{i18n.t('ui.rate')}</th>
                    <th className="px-3 py-2 text-right">{i18n.t('app.total')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {selectedOrder.items.map((it) => (
                    <tr key={it.id}>
                      <td className="px-3 py-2 font-medium">{it.itemCode} — {it.itemName}</td>
                      <td className="px-3 py-2">{it.quantity} × {bazarPackLabel(it.weight, it.unit)}</td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          min={0}
                          max={it.quantity}
                          className="w-16 border border-surface-border rounded px-2 py-1 text-xs"
                          value={partialMap[it.id] ?? it.quantity}
                          onChange={(e) => setPartialMap((prev) => ({ ...prev, [it.id]: Math.min(it.quantity, Math.max(0, Number(e.target.value))) }))}
                        />
                      </td>
                      <td className="px-3 py-2 text-right">{formatCurrency(it.unitPricePaise)} / {bazarPackLabel(it.weight, it.unit)}</td>
                      <td className="px-3 py-2 text-right font-semibold">{formatCurrency(it.totalPaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap gap-2 pt-2 border-t border-surface-border">
              {(selectedOrder.orderStatus === 'order_submitted' || selectedOrder.orderStatus === 'seller_review') && canManageOrder(selectedOrder) && (
                <>
                  <Button size="sm" variant="success" onClick={() => runOrderTransition(selectedOrder.id, 'accepted', { fulfilledQtyByItemId: partialMap })}><Check className="w-4 h-4" /> {i18n.t('ui.acceptFullApprovedQty')}</Button>
                  <Button size="sm" variant="outline" onClick={() => runOrderTransition(selectedOrder.id, 'partially_fulfilled', { fulfilledQtyByItemId: partialMap })}>{i18n.t('ui.partialFulfil')}</Button>
                  <Button size="sm" variant="danger" onClick={() => runOrderTransition(selectedOrder.id, 'rejected', { rejectionReason: 'Insufficient inventory' })}><X className="w-4 h-4" /> {i18n.t('ui.rejectOrder')}</Button>
                </>
              )}
              {(selectedOrder.orderStatus === 'accepted' || selectedOrder.orderStatus === 'partially_fulfilled') && canManageOrder(selectedOrder) && (
                <Button size="sm" onClick={() => runOrderTransition(selectedOrder.id, 'confirmed')}>{i18n.t('ui.confirmOrderGenerateSalesInvoice')}</Button>
              )}
              {selectedOrder.orderStatus === 'confirmed' && canManageOrder(selectedOrder) && <Button size="sm" onClick={() => runOrderTransition(selectedOrder.id, 'processing')}>{i18n.t('ui.moveToProcessing')}</Button>}
              {selectedOrder.orderStatus === 'processing' && canManageOrder(selectedOrder) && <Button size="sm" onClick={() => runOrderTransition(selectedOrder.id, 'ready_for_delivery')}>{i18n.t('ui.markReadyForDelivery')}</Button>}
              {selectedOrder.orderStatus === 'ready_for_delivery' && canManageOrder(selectedOrder) && <Button size="sm" onClick={() => runOrderTransition(selectedOrder.id, 'dispatched')}>{i18n.t('ui.markDispatched')}</Button>}
              {selectedOrder.orderStatus === 'dispatched' && canManageOrder(selectedOrder) && <Button size="sm" variant="success" onClick={() => runOrderTransition(selectedOrder.id, 'delivered')}>{i18n.t('ui.markDelivered')}</Button>}
              {selectedOrder.orderStatus === 'delivered' && canManageOrder(selectedOrder) && <Button size="sm" variant="success" onClick={() => runOrderTransition(selectedOrder.id, 'completed')}>{i18n.t('ui.markCompleted')}</Button>}
              {selectedOrder.orderStatus !== 'completed' && selectedOrder.orderStatus !== 'cancelled' && selectedOrder.orderStatus !== 'rejected' && !selectedOrder.salesInvoiceId && canCancelOrder(selectedOrder) && (
                <Button size="sm" variant="outline" onClick={() => runOrderTransition(selectedOrder.id, 'cancelled')}>{i18n.t('ui.cancelOrder')}</Button>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal open={demandModalOpen} onClose={() => setDemandModalOpen(false)} title={`${t('bazar.goodsDemandTitle')} (${t('bazar.notForAccounting')})`} size="xl">
        <div className="space-y-4">
          <div className="rounded-lg bg-amber-50 border border-amber-300 px-3 py-2 text-xs font-semibold text-amber-900">{i18n.t('ui.notForAccountingOperationalShgMemberInventor7f0097')} </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label={i18n.t('ui.clusterId')} required>
              <select className={inputCls} value={demandClusterId} onChange={(e) => { setDemandClusterId(e.target.value); setDemandShgId(''); }}>
                <option value="">-- Select Cluster --</option>
                {clusters.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.nameEn}</option>)}
              </select>
            </FormField>
            <FormField label={i18n.t('ui.shgId')} required>
              <select className={inputCls} value={demandShgId} onChange={(e) => setDemandShgId(e.target.value)}>
                <option value="">-- Select SHG --</option>
                {shgs.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.nameEn}</option>)}
              </select>
            </FormField>
            <FormField label={i18n.t('ui.memberIdOptional')}>
              <select className={inputCls} value={demandMemberId} onChange={(e) => setDemandMemberId(e.target.value)}>
                <option value="">-- Whole SHG Demand --</option>
                {members.map((m) => <option key={m.id} value={m.id}>{m.memberCode} — {m.fullNameEn}</option>)}
              </select>
            </FormField>
            <FormField label={i18n.t('app.date')} required><input type="date" className={inputCls} value={demandDate} onChange={(e) => setDemandDate(e.target.value)} /></FormField>
            <FormField label={i18n.t('ui.deliveryDate5656')} required><input type="date" className={inputCls} value={demandDeliveryDate} onChange={(e) => setDemandDeliveryDate(e.target.value)} /></FormField>
            <FormField label={i18n.t('ui.notes')}><input className={inputCls} value={demandNotes} onChange={(e) => setDemandNotes(e.target.value)} /></FormField>
          </div>

          <div className="border border-surface-border rounded-lg overflow-x-auto max-h-72 overflow-y-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-surface-muted border-b border-surface-border sticky top-0">
                <tr>
                  <th className="px-2 py-2 w-12">{i18n.t('ui.sr')}</th>
                  <th className="px-2 py-2">{i18n.t('ui.category')}</th>
                  <th className="px-2 py-2">{i18n.t('ui.itemNameOrPickCatalogItem')}</th>
                  <th className="px-2 py-2 w-28">{i18n.t('ui.weight')}</th>
                  <th className="px-2 py-2 w-24">{i18n.t('ui.quantity')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {demandRows.map((row, idx) => (
                  <tr key={row.id}>
                    <td className="px-2 py-1.5 font-mono text-slate-500">{idx + 1}</td>
                    <td className="px-2 py-1.5"><input className={inputCls} value={row.category} placeholder={i18n.t('ui.category')} onChange={(e) => setDemandRows((prev) => prev.map((r, i) => (i === idx ? { ...r, category: e.target.value } : r)))} /></td>
                    <td className="px-2 py-1.5">
                      <div className="flex gap-1">
                        <input className={inputCls} value={row.itemName} placeholder={i18n.t('ui.itemName')} onChange={(e) => setDemandRows((prev) => prev.map((r, i) => (i === idx ? { ...r, itemName: e.target.value } : r)))} />
                        <select
                          className="text-[11px] border border-surface-border rounded px-1.5 bg-surface-muted max-w-[110px]"
                          value={row.productId || ''}
                          onChange={(e) => {
                            const prod = orgProducts.find((p) => p.id === e.target.value);
                            if (!prod) return;
                            setDemandRows((prev) =>
                              prev.map((r, i) =>
                                i === idx
                                  ? { ...r, productId: prod.id, category: prod.categoryName || prod.groupCode, itemName: prod.nameEn, weight: prod.weight, quantity: r.quantity || 1 }
                                  : r
                              )
                            );
                          }}
                        >
                          <option value="">{i18n.t('ui.catalog')}</option>
                          {orgProducts.map((p) => <option key={p.id} value={p.id}>{p.itemCode}: {p.nameEn}</option>)}
                        </select>
                      </div>
                    </td>
                    <td className="px-2 py-1.5"><input className={inputCls} value={row.weight} placeholder="e.g. 5 Kg" onChange={(e) => setDemandRows((prev) => prev.map((r, i) => (i === idx ? { ...r, weight: e.target.value } : r)))} /></td>
                    <td className="px-2 py-1.5"><input type="number" min={0} className={inputCls} value={row.quantity || ''} onChange={(e) => setDemandRows((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: Number(e.target.value) || 0 } : r)))} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex justify-between items-center">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                setDemandRows((prev) => [
                  ...prev,
                  { id: uid('bdi'), serialNumber: prev.length + 1, category: '', itemName: '', weight: '', quantity: 0 },
                ])
              }
            >
              <Plus className="w-3.5 h-3.5" /> Add Row ({demandRows.length})
            </Button>
            <div className="grid grid-cols-3 gap-2 w-2/3">
              <input className={inputCls} placeholder={i18n.t('ui.orderBy8013')} value={demandOrderBy} onChange={(e) => setDemandOrderBy(e.target.value)} />
              <input className={inputCls} placeholder={i18n.t('ui.checkedBy74dc')} value={demandCheckedBy} onChange={(e) => setDemandCheckedBy(e.target.value)} />
              <input className={inputCls} placeholder={i18n.t('ui.deliveryBy4f7d')} value={demandDeliveryBy} onChange={(e) => setDemandDeliveryBy(e.target.value)} />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-surface-border">
            <Button type="button" variant="outline" size="sm" onClick={() => setDemandModalOpen(false)}>{i18n.t('app.cancel')}</Button>
            <Button type="button" variant="outline" size="sm" onClick={() => saveDemand(false)}>{i18n.t('ui.saveDraft')}</Button>
            <Button type="button" size="sm" onClick={() => saveDemand(true)}>{i18n.t('ui.submitDemand')}</Button>
          </div>
        </div>
      </Modal>

      <Modal open={Boolean(previewDemand)} onClose={() => setPreviewDemand(null)} title={previewDemand ? `${t('bazar.goodsDemandTitle')} — ${previewDemand.serialNumber}` : ''} size="lg">
        {previewDemand && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-surface-border pb-2">
              <div>
                <div className="text-sm font-bold text-navy-900">{currentOrg?.nameEn} — {t('bazar.goodsDemandTitle')}</div>
                <div className="text-rose-700 font-bold text-[11px]">{t('bazar.notForAccounting')}</div>
              </div>
              <div className="flex gap-1.5 no-print">
                <Button size="sm" variant="outline" onClick={() => exportDemandRows(previewDemand, false)}><Download className="w-3 h-3" /> CSV</Button>
                <Button size="sm" variant="outline" onClick={() => exportDemandRows(previewDemand, true)}><Download className="w-3 h-3" /> Excel</Button>
                <Button size="sm" onClick={() => window.print()}><Printer className="w-3 h-3" /> {i18n.t('app.printPdf')}</Button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 bg-surface-muted p-2.5 rounded">
              <div><strong>{i18n.t('ui.serialNo')}</strong> {previewDemand.serialNumber}</div>
              <div><strong>{i18n.t('ui.clusterId01c8')}</strong> {previewDemand.clusterId}</div>
              <div><strong>{i18n.t('ui.shgId689b')}</strong> {previewDemand.shgId}</div>
              <div><strong>{i18n.t('ui.memberId2dc8')}</strong> {previewDemand.memberId || 'Whole SHG'}</div>
              <div><strong>{i18n.t('ui.date0d8d')}</strong> {previewDemand.date}</div>
              <div><strong>{i18n.t('ui.deliveryDate')}</strong> {previewDemand.deliveryDate}</div>
            </div>

            <table className="w-full border border-surface-border text-xs">
              <thead className="bg-surface-muted">
                <tr>
                  <th className="border px-2 py-1.5">{i18n.t('ui.srNo')}</th>
                  <th className="border px-2 py-1.5">{i18n.t('ui.category')}</th>
                  <th className="border px-2 py-1.5">{i18n.t('ui.itemName')}</th>
                  <th className="border px-2 py-1.5">{i18n.t('ui.weight')}</th>
                  <th className="border px-2 py-1.5 text-right">{i18n.t('ui.quantity')}</th>
                </tr>
              </thead>
              <tbody>
                {previewDemand.items.map((it) => (
                  <tr key={it.id}>
                    <td className="border px-2 py-1">{it.serialNumber}</td>
                    <td className="border px-2 py-1">{it.category}</td>
                    <td className="border px-2 py-1">{it.itemName}</td>
                    <td className="border px-2 py-1">{it.weight}</td>
                    <td className="border px-2 py-1 text-right">{it.quantity || ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="grid grid-cols-3 gap-4 pt-3 text-center">
              <div className="border-t border-slate-400 pt-1"><strong>{i18n.t('ui.orderBy')}</strong> {previewDemand.orderByName}</div>
              <div className="border-t border-slate-400 pt-1"><strong>{i18n.t('ui.checkedBy')}</strong> {previewDemand.checkedByName || '-'}</div>
              <div className="border-t border-slate-400 pt-1"><strong>{i18n.t('ui.deliveryBy')}</strong> {previewDemand.deliveryByName || '-'}</div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
