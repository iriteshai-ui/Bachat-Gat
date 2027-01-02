import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ColumnDef } from '@tanstack/react-table';
import { ArrowRightCircle, Check, ClipboardList, Download, FileText, Plus, Printer, X } from 'lucide-react';
import { bazarPackLabel, isBazarOrgWideRole } from '../../domain/bazarEngine';
import type { BazarDemandForm, BazarDemandLineItem, BazarOrder } from '../../domain/bazarTypes';
import { formatCurrency, formatDate, uid } from '../../domain/money';
import { useApp } from '../../services/appContext';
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
  const { db, currentOrg, currentUser, currentMembership, session, can, mutateDb, notify } = useApp();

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
  const canExport = can('bazar_demands', 'export').allowed || can('bazar_reports', 'export').allowed;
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

  const clusters = db.clusters.filter((c) => c.organizationId === orgId && (isAdminOrMgr || assignedClusters.length === 0 || assignedClusters.includes(c.id)));
  const shgs = db.shgs.filter((s) => s.organizationId === orgId && (!demandClusterId || s.clusterId === demandClusterId) && (isAdminOrMgr || assignedShgs.length === 0 || assignedShgs.includes(s.id)));
  const members = db.members.filter((m) => m.organizationId === orgId && (!demandShgId || m.shgId === demandShgId));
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
    return <AccessRestricted reason="You do not have permission to view Bazar orders or demand forms." />;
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
      header: 'Order # / Date',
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
      header: 'Buyer',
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
    { id: 'seller', header: 'Seller Enterprise', accessorKey: 'sellerName' },
    {
      id: 'total',
      header: 'Amount',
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
    { id: 'payStatus', header: 'Payment', cell: ({ row }) => <StatusBadge status={row.original.paymentStatus} /> },
    { id: 'ordStatus', header: 'Order Status', cell: ({ row }) => <StatusBadge status={row.original.orderStatus} /> },
    {
      id: 'actions',
      header: 'Workflow Actions',
      cell: ({ row }) => {
        const o = row.original;
        return (
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant="outline" onClick={() => openOrderDetail(o)}>Manage</Button>
            {(o.orderStatus === 'order_submitted' || o.orderStatus === 'seller_review') && canApproveSellerOrders && canManageOrder(o) && (
              <Button size="sm" variant="success" onClick={() => runOrderTransition(o.id, 'accepted')}><Check className="w-3 h-3" /> Accept</Button>
            )}
            {o.orderStatus === 'accepted' && canManageOrder(o) && (
              <Button size="sm" onClick={() => runOrderTransition(o.id, 'confirmed')}>Confirm & Invoice</Button>
            )}
          </div>
        );
      },
    },
  ];

  const demandCols: ColumnDef<BazarDemandForm, unknown>[] = [
    {
      id: 'serial',
      header: 'Serial # / Date',
      accessorFn: (d) => `${d.serialNumber} ${d.orderByName} ${d.shgId}`,
      cell: ({ row }) => {
        const d = row.original;
        return (
          <div>
            <div className="font-mono font-bold text-navy-900">{d.serialNumber}</div>
            <div className="text-[11px] text-slate-500">Req: {formatDate(d.date)} • Del: {formatDate(d.deliveryDate)}</div>
          </div>
        );
      },
    },
    {
      id: 'scope',
      header: 'Cluster & SHG',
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
      header: 'Items Demanded',
      cell: ({ row }) => {
        const nonEmpty = row.original.items.filter((i) => i.itemName.trim().length > 0);
        return <span className="text-xs">{nonEmpty.length} line(s) • Total Qty: {nonEmpty.reduce((s, i) => s + i.quantity, 0)}</span>;
      },
    },
    {
      id: 'sigs',
      header: 'Order / Checked / Delivery By',
      cell: ({ row }) => {
        const d = row.original;
        return <div className="text-[11px] text-slate-600">{d.orderByName} / {d.checkedByName || '-'} / {d.deliveryByName || '-'}</div>;
      },
    },
    { id: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => {
        const d = row.original;
        return (
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant="outline" onClick={() => setPreviewDemand(d)}><FileText className="w-3 h-3" /> Print/View</Button>
            {d.status === 'draft' && <Button size="sm" variant="outline" onClick={() => openEditDemandModal(d)}>Edit</Button>}
            {d.status === 'submitted' && canApproveDemands && (
              <>
                <Button
                  size="sm"
                  variant="success"
                  onClick={() =>
{ const res = transitionDemandFormStatus(db, d.id, 'approved', actor); if (res.ok) mutateDb(() => res.db); notify(res.ok ? 'success' : 'error', res.message); }
                  }
                >
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() =>
{ const res = transitionDemandFormStatus(db, d.id, 'rejected', actor, 'Out of cycle'); if (res.ok) mutateDb(() => res.db); notify(res.ok ? 'success' : 'error', res.message); }
                  }
                >
                  Reject
                </Button>
              </>
            )}
            {d.status === 'approved' && canCreateOrders && (
              <Button
                size="sm"
                onClick={() =>
{ const res = convertApprovedDemandToOrders(db, d.id, actor); if (res.ok) mutateDb(() => res.db); notify(res.ok ? 'success' : 'error', res.message); }
                }
              >
                <ArrowRightCircle className="w-3 h-3" /> Convert to Order
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  const exportDemandRows = (d: BazarDemandForm, asExcel: boolean) => {
    if (!canExport) {
      notify('error', 'Your role does not have export permission.');
      return;
    }
    const headers = ['Sr. No.', 'Category', 'Item Name', 'Weight', 'Quantity'];
    const rows = d.items.map((r) => [r.serialNumber, r.category, r.itemName, r.weight, r.quantity]);
    if (asExcel) exportToExcel(`Demand-${d.serialNumber}.xls`, `Goods Demand ${d.serialNumber} (NOT FOR ACCOUNTING)`, headers, rows);
    else exportToCsv(`Demand-${d.serialNumber}.csv`, headers, rows);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('bazar.ordersAndDemands')}
        subtitle="Full Marketplace Order Fulfilment Workflow & Operational Goods Demand Form (PDF Page 2)"
        actions={<Button size="sm" onClick={openNewDemandModal}><Plus className="w-4 h-4" /> New Goods Demand Form</Button>}
      />

      <Tabs
        activeId={tab}
        onChange={(k) => setTab(k as typeof tab)}
        tabs={[
          { id: 'orders', label: 'Marketplace Orders', count: visibleOrders.length },
          { id: 'demands', label: t('bazar.goodsDemandTitle'), count: visibleDemands.length },
        ]}
      />

      {tab === 'orders' && (
        <Card
          title="Buyer & Seller Orders"
          subtitle="Cart → Submitted → Seller Review → Accepted → Confirmed (Invoice) → Processing → Ready → Dispatched → Delivered → Completed"
          action={
            <select className={`${inputCls} w-44`} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All Order Statuses</option>
              <option value="order_submitted">Order Submitted</option>
              <option value="seller_review">Seller Review</option>
              <option value="accepted">Accepted</option>
              <option value="confirmed">Confirmed</option>
              <option value="processing">Processing</option>
              <option value="ready_for_delivery">Ready for Delivery</option>
              <option value="dispatched">Dispatched</option>
              <option value="delivered">Delivered</option>
              <option value="completed">Completed</option>
              <option value="rejected">Rejected</option>
            </select>
          }
        >
          <DataTable data={visibleOrders} columns={orderCols} searchPlaceholder="Search order number, buyer, seller..." />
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

          <Card title={t('bazar.goodsDemandTitle')} subtitle="Minimum 13 demand line items per register sheet">
            <DataTable data={visibleDemands} columns={demandCols} searchPlaceholder="Search serial number, SHG, ordered by..." />
          </Card>
        </div>
      )}

      <Modal open={Boolean(selectedOrder)} onClose={() => setSelectedOrder(null)} title={selectedOrder ? `Order ${selectedOrder.orderNumber} — Fulfilment Console` : ''} size="lg">
        {selectedOrder && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-surface-muted p-3 rounded-lg">
              <div><span className="text-slate-500">Buyer:</span> <strong>{selectedOrder.buyerName}</strong></div>
              <div><span className="text-slate-500">Seller:</span> <strong>{selectedOrder.sellerName}</strong></div>
              <div><span className="text-slate-500">Order Status:</span> <StatusBadge status={selectedOrder.orderStatus} /></div>
              <div><span className="text-slate-500">Payment Status:</span> <StatusBadge status={selectedOrder.paymentStatus} /></div>
            </div>

            <div className="border border-surface-border rounded-lg overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-surface-muted border-b border-surface-border">
                  <tr>
                    <th className="px-3 py-2">Item</th>
                    <th className="px-3 py-2">Ordered</th>
                    <th className="px-3 py-2">Fulfilled Qty</th>
                    <th className="px-3 py-2 text-right">Rate</th>
                    <th className="px-3 py-2 text-right">Total</th>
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
                  <Button size="sm" variant="success" onClick={() => runOrderTransition(selectedOrder.id, 'accepted', { fulfilledQtyByItemId: partialMap })}><Check className="w-4 h-4" /> Accept Full / Approved Qty</Button>
                  <Button size="sm" variant="outline" onClick={() => runOrderTransition(selectedOrder.id, 'partially_fulfilled', { fulfilledQtyByItemId: partialMap })}>Partial Fulfil</Button>
                  <Button size="sm" variant="danger" onClick={() => runOrderTransition(selectedOrder.id, 'rejected', { rejectionReason: 'Insufficient inventory' })}><X className="w-4 h-4" /> Reject Order</Button>
                </>
              )}
              {(selectedOrder.orderStatus === 'accepted' || selectedOrder.orderStatus === 'partially_fulfilled') && canManageOrder(selectedOrder) && (
                <Button size="sm" onClick={() => runOrderTransition(selectedOrder.id, 'confirmed')}>Confirm Order & Generate Sales Invoice</Button>
              )}
              {selectedOrder.orderStatus === 'confirmed' && canManageOrder(selectedOrder) && <Button size="sm" onClick={() => runOrderTransition(selectedOrder.id, 'processing')}>Move to Processing</Button>}
              {selectedOrder.orderStatus === 'processing' && canManageOrder(selectedOrder) && <Button size="sm" onClick={() => runOrderTransition(selectedOrder.id, 'ready_for_delivery')}>Mark Ready for Delivery</Button>}
              {selectedOrder.orderStatus === 'ready_for_delivery' && canManageOrder(selectedOrder) && <Button size="sm" onClick={() => runOrderTransition(selectedOrder.id, 'dispatched')}>Mark Dispatched</Button>}
              {selectedOrder.orderStatus === 'dispatched' && canManageOrder(selectedOrder) && <Button size="sm" variant="success" onClick={() => runOrderTransition(selectedOrder.id, 'delivered')}>Mark Delivered</Button>}
              {selectedOrder.orderStatus === 'delivered' && canManageOrder(selectedOrder) && <Button size="sm" variant="success" onClick={() => runOrderTransition(selectedOrder.id, 'completed')}>Mark Completed</Button>}
              {selectedOrder.orderStatus !== 'completed' && selectedOrder.orderStatus !== 'cancelled' && selectedOrder.orderStatus !== 'rejected' && !selectedOrder.salesInvoiceId && canCancelOrder(selectedOrder) && (
                <Button size="sm" variant="outline" onClick={() => runOrderTransition(selectedOrder.id, 'cancelled')}>Cancel Order</Button>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal open={demandModalOpen} onClose={() => setDemandModalOpen(false)} title={`${t('bazar.goodsDemandTitle')} (${t('bazar.notForAccounting')})`} size="xl">
        <div className="space-y-4">
          <div className="rounded-lg bg-amber-50 border border-amber-300 px-3 py-2 text-xs font-semibold text-amber-900">
            NOT FOR ACCOUNTING — Operational SHG / Member Inventory Demand Sheet
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label="Cluster ID" required>
              <select className={inputCls} value={demandClusterId} onChange={(e) => { setDemandClusterId(e.target.value); setDemandShgId(''); }}>
                <option value="">-- Select Cluster --</option>
                {clusters.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.nameEn}</option>)}
              </select>
            </FormField>
            <FormField label="SHG ID" required>
              <select className={inputCls} value={demandShgId} onChange={(e) => setDemandShgId(e.target.value)}>
                <option value="">-- Select SHG --</option>
                {shgs.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.nameEn}</option>)}
              </select>
            </FormField>
            <FormField label="Member ID (Optional)">
              <select className={inputCls} value={demandMemberId} onChange={(e) => setDemandMemberId(e.target.value)}>
                <option value="">-- Whole SHG Demand --</option>
                {members.map((m) => <option key={m.id} value={m.id}>{m.memberCode} — {m.fullNameEn}</option>)}
              </select>
            </FormField>
            <FormField label="Date" required><input type="date" className={inputCls} value={demandDate} onChange={(e) => setDemandDate(e.target.value)} /></FormField>
            <FormField label="Delivery Date" required><input type="date" className={inputCls} value={demandDeliveryDate} onChange={(e) => setDemandDeliveryDate(e.target.value)} /></FormField>
            <FormField label="Notes"><input className={inputCls} value={demandNotes} onChange={(e) => setDemandNotes(e.target.value)} /></FormField>
          </div>

          <div className="border border-surface-border rounded-lg overflow-x-auto max-h-72 overflow-y-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-surface-muted border-b border-surface-border sticky top-0">
                <tr>
                  <th className="px-2 py-2 w-12">Sr.</th>
                  <th className="px-2 py-2">Category</th>
                  <th className="px-2 py-2">Item Name (or Pick Catalog Item)</th>
                  <th className="px-2 py-2 w-28">Weight</th>
                  <th className="px-2 py-2 w-24">Quantity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {demandRows.map((row, idx) => (
                  <tr key={row.id}>
                    <td className="px-2 py-1.5 font-mono text-slate-500">{idx + 1}</td>
                    <td className="px-2 py-1.5"><input className={inputCls} value={row.category} placeholder="Category" onChange={(e) => setDemandRows((prev) => prev.map((r, i) => (i === idx ? { ...r, category: e.target.value } : r)))} /></td>
                    <td className="px-2 py-1.5">
                      <div className="flex gap-1">
                        <input className={inputCls} value={row.itemName} placeholder="Item Name" onChange={(e) => setDemandRows((prev) => prev.map((r, i) => (i === idx ? { ...r, itemName: e.target.value } : r)))} />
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
                          <option value="">Catalog…</option>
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
              <input className={inputCls} placeholder="Order By" value={demandOrderBy} onChange={(e) => setDemandOrderBy(e.target.value)} />
              <input className={inputCls} placeholder="Checked By" value={demandCheckedBy} onChange={(e) => setDemandCheckedBy(e.target.value)} />
              <input className={inputCls} placeholder="Delivery By" value={demandDeliveryBy} onChange={(e) => setDemandDeliveryBy(e.target.value)} />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-surface-border">
            <Button type="button" variant="outline" size="sm" onClick={() => setDemandModalOpen(false)}>Cancel</Button>
            <Button type="button" variant="outline" size="sm" onClick={() => saveDemand(false)}>Save Draft</Button>
            <Button type="button" size="sm" onClick={() => saveDemand(true)}>Submit Demand</Button>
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
                <Button size="sm" onClick={() => window.print()}><Printer className="w-3 h-3" /> Print / PDF</Button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 bg-surface-muted p-2.5 rounded">
              <div><strong>Serial No:</strong> {previewDemand.serialNumber}</div>
              <div><strong>Cluster ID:</strong> {previewDemand.clusterId}</div>
              <div><strong>SHG ID:</strong> {previewDemand.shgId}</div>
              <div><strong>Member ID:</strong> {previewDemand.memberId || 'Whole SHG'}</div>
              <div><strong>Date:</strong> {previewDemand.date}</div>
              <div><strong>Delivery Date:</strong> {previewDemand.deliveryDate}</div>
            </div>

            <table className="w-full border border-surface-border text-xs">
              <thead className="bg-surface-muted">
                <tr>
                  <th className="border px-2 py-1.5">Sr. No.</th>
                  <th className="border px-2 py-1.5">Category</th>
                  <th className="border px-2 py-1.5">Item Name</th>
                  <th className="border px-2 py-1.5">Weight</th>
                  <th className="border px-2 py-1.5 text-right">Quantity</th>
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
              <div className="border-t border-slate-400 pt-1"><strong>Order By:</strong> {previewDemand.orderByName}</div>
              <div className="border-t border-slate-400 pt-1"><strong>Checked By:</strong> {previewDemand.checkedByName || '-'}</div>
              <div className="border-t border-slate-400 pt-1"><strong>Delivery By:</strong> {previewDemand.deliveryByName || '-'}</div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
