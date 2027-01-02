import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  IndianRupee,
  Package,
  ShoppingBag,
  ShoppingCart,
  Store,
  Truck,
} from 'lucide-react';
import { bazarPackLabel, computeBazarDashboardMetrics, deriveBazarAvailableQty, isBazarOrgWideRole } from '../../domain/bazarEngine';
import { formatCurrency, formatDate } from '../../domain/money';
import { useApp } from '../../services/appContext';
import {
  AccessRestricted,
  Badge,
  Button,
  Card,
  PageHeader,
  StatCard,
  StatusBadge,
  inputCls,
} from '../../components/ui';

export const BazarDashboardPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { db, currentOrg, currentMembership, session, can, language } = useApp();

  const roleCodes = session.activeRoleCode ? [session.activeRoleCode] : currentMembership?.roleCodes || [];
  const isOrgWide =
    isBazarOrgWideRole(roleCodes) ||
    roleCodes.some((r) => ['bazar_purchase_dept', 'bazar_inventory_mgr', 'accountant', 'treasurer', 'auditor'].includes(r));
  const assignedClusterIds = isOrgWide ? [] : currentMembership?.assignedClusterIds || [];
  const assignedShgIds = isOrgWide ? [] : currentMembership?.assignedShgIds || [];
  const assignedClusterId = assignedClusterIds[0] || '';
  const assignedShgId = assignedShgIds[0] || '';
  const [clusterId, setClusterId] = useState(assignedClusterId);
  const [shgId, setShgId] = useState(assignedShgId);
  const [fromDate, setFromDate] = useState('2026-04-01');
  const [toDate, setToDate] = useState('2027-03-31');

  const allowedView =
    can('bazar_admin', 'view').allowed ||
    can('bazar_reports', 'view').allowed ||
    can('bazar_purchase', 'view').allowed ||
    can('bazar_inventory', 'view').allowed ||
    can('bazar_seller', 'view').allowed;

  const orgId = currentOrg?.id || '';
  const clusters = useMemo(
    () =>
      db.clusters.filter(
        (c) =>
          c.organizationId === orgId &&
          (!assignedClusterId || (currentMembership?.assignedClusterIds || []).includes(c.id))
      ),
    [db.clusters, orgId, assignedClusterId, currentMembership]
  );

  const shgs = useMemo(
    () =>
      db.shgs.filter(
        (s) =>
          s.organizationId === orgId &&
          (!clusterId || s.clusterId === clusterId) &&
          (!assignedShgId || (currentMembership?.assignedShgIds || []).includes(s.id))
      ),
    [db.shgs, orgId, clusterId, assignedShgId, currentMembership]
  );

  const metrics = useMemo(() => {
    if (!db.bazar) {
      return {
        totalRegisteredSellers: 0,
        totalActiveProducts: 0,
        totalCategories: 0,
        totalAvailableStock: 0,
        pendingBuyerOrders: 0,
        awaitingSellerApproval: 0,
        awaitingDelivery: 0,
        completedOrders: 0,
        totalPurchaseValuePaise: 0,
        totalSalesValuePaise: 0,
        pendingCustomerPaymentsPaise: 0,
        outstandingSupplierPaymentsPaise: 0,
        lowStockProducts: [],
      };
    }
    return computeBazarDashboardMetrics({
      bazar: db.bazar,
      organizationId: orgId,
      clusterId: clusterId || undefined,
      shgId: shgId || undefined,
      assignedClusterIds: assignedClusterIds.length ? assignedClusterIds : undefined,
      assignedShgIds: assignedShgIds.length ? assignedShgIds : undefined,
      linkedMemberId: isOrgWide ? undefined : currentMembership?.linkedMemberId,
      fromDate: fromDate || undefined,
      toDate: toDate || undefined,
    });
  }, [db.bazar, orgId, clusterId, shgId, fromDate, toDate, assignedClusterIds, assignedShgIds, isOrgWide, currentMembership]);

  const recentOrders = useMemo(
    () =>
      (db.bazar?.orders || [])
        .filter(
          (o) =>
            o.buyerOrganizationId === orgId &&
            (!clusterId || o.sellerClusterId === clusterId || o.buyerClusterId === clusterId) &&
            (!shgId || o.sellerShgId === shgId || o.buyerShgId === shgId) &&
            (isOrgWide ||
              (currentMembership?.linkedMemberId !== undefined &&
                (o.buyerMemberId === currentMembership.linkedMemberId || o.sellerMemberId === currentMembership.linkedMemberId)) ||
              assignedShgIds.includes(o.sellerShgId) ||
              assignedShgIds.includes(o.buyerShgId || '') ||
              assignedClusterIds.includes(o.sellerClusterId) ||
              assignedClusterIds.includes(o.buyerClusterId || '')) &&
            (!fromDate || o.orderDate >= fromDate) &&
            (!toDate || o.orderDate <= toDate)
        )
        .slice(0, 6),
    [db.bazar, orgId, clusterId, shgId, fromDate, toDate, isOrgWide, assignedShgIds, assignedClusterIds, currentMembership]
  );

  const recentPayments = useMemo(
    () =>
      (db.bazar?.payments || [])
        .filter((p) => {
          if (p.organizationId !== orgId) return false;
          if (fromDate && p.transactionDate < fromDate) return false;
          if (toDate && p.transactionDate > toDate) return false;
          if (isOrgWide) return true;
          if (p.shgId && assignedShgIds.includes(p.shgId)) return true;
          if (p.clusterId && assignedClusterIds.includes(p.clusterId)) return true;
          const inv = p.salesInvoiceId
            ? db.bazar?.salesInvoices.find((i) => i.id === p.salesInvoiceId)
            : undefined;
          return Boolean(
            inv &&
              ((currentMembership?.linkedMemberId !== undefined &&
                (inv.buyerMemberId === currentMembership.linkedMemberId ||
                  inv.sellerMemberId === currentMembership.linkedMemberId)) ||
                assignedShgIds.includes(inv.sellerShgId) ||
                assignedShgIds.includes(inv.buyerShgId || '') ||
                assignedClusterIds.includes(inv.sellerClusterId) ||
                assignedClusterIds.includes(inv.buyerClusterId || ''))
          );
        })
        .slice(0, 6),
    [db.bazar, orgId, fromDate, toDate, isOrgWide, assignedShgIds, assignedClusterIds, currentMembership]
  );

  if (!allowedView) {
    return <AccessRestricted reason="You do not have permission to view the Bazar Dashboard." />;
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('bazar.dashboard')}
        subtitle={
          language === 'mr'
            ? `${currentOrg?.nameMr || ''} • थेट व्यवहारांवर आधारित बाजार आकडेवारी`
            : `${currentOrg?.nameEn || ''} • Live figures computed from marketplace transactions`
        }
        badge={t('bazar.brandName')}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => navigate('/bazar/storefront')}>
              <ShoppingBag className="w-4 h-4" /> {t('bazar.storefront')}
            </Button>
            {can('bazar_purchase', 'create').allowed && (
              <Button size="sm" onClick={() => navigate('/bazar/purchase')}>
                <Boxes className="w-4 h-4" /> Purchase & Stock
              </Button>
            )}
          </div>
        }
      />

      <Card>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Cluster</label>
            <select
              className={inputCls}
              value={clusterId}
              disabled={Boolean(assignedClusterId)}
              onChange={(e) => {
                setClusterId(e.target.value);
                setShgId('');
              }}
            >
              <option value="">All Authorized Clusters</option>
              {clusters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {language === 'mr' ? c.nameMr : c.nameEn}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">SHG / Bachat Gat</label>
            <select
              className={inputCls}
              value={shgId}
              disabled={Boolean(assignedShgId)}
              onChange={(e) => setShgId(e.target.value)}
            >
              <option value="">All Authorized SHGs</option>
              {shgs.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} — {language === 'mr' ? s.nameMr : s.nameEn}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">From Date</label>
            <input type="date" className={inputCls} value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">To Date</label>
            <input type="date" className={inputCls} value={toDate} onChange={(e) => setToDate(e.target.value)} />
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Registered Sellers" value={metrics.totalRegisteredSellers} sublabel="Approved active sellers" icon={<Store className="w-5 h-5" />} tone="navy" />
        <StatCard label="Active Products" value={metrics.totalActiveProducts} sublabel={`${metrics.totalCategories} configured categories`} icon={<Package className="w-5 h-5" />} tone="blue" />
        <StatCard
          label="Total Available Stock"
          value={`${metrics.totalAvailableStock} units`}
          sublabel={`${metrics.lowStockProducts.length} product(s) low stock`}
          icon={<Boxes className="w-5 h-5" />}
          tone={metrics.lowStockProducts.length > 0 ? 'amber' : 'emerald'}
        />
        <StatCard
          label="Low-Stock Alerts"
          value={metrics.lowStockProducts.length}
          sublabel="At or below min stock level"
          icon={<AlertTriangle className="w-5 h-5" />}
          tone={metrics.lowStockProducts.length > 0 ? 'rose' : 'emerald'}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Pending Buyer Orders" value={metrics.pendingBuyerOrders} sublabel="Active in fulfilment flow" icon={<ShoppingCart className="w-5 h-5" />} tone="navy" />
        <StatCard label="Awaiting Seller Approval" value={metrics.awaitingSellerApproval} sublabel="Submitted / Under review" icon={<Clock className="w-5 h-5" />} tone="amber" />
        <StatCard label="Awaiting Delivery" value={metrics.awaitingDelivery} sublabel="Confirmed / Ready / Dispatched" icon={<Truck className="w-5 h-5" />} tone="blue" />
        <StatCard label="Completed Orders" value={metrics.completedOrders} sublabel="Delivered & closed" icon={<CheckCircle2 className="w-5 h-5" />} tone="emerald" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Total Purchase Value" value={formatCurrency(metrics.totalPurchaseValuePaise)} sublabel="Approved Purchase Bills" icon={<ClipboardCheck className="w-5 h-5" />} tone="navy" />
        <StatCard label="Total Sales Value" value={formatCurrency(metrics.totalSalesValuePaise)} sublabel="Generated Sales Invoices" icon={<IndianRupee className="w-5 h-5" />} tone="emerald" />
        <StatCard
          label="Pending Customer Payments"
          value={formatCurrency(metrics.pendingCustomerPaymentsPaise)}
          sublabel="Receivable against invoices"
          icon={<IndianRupee className="w-5 h-5" />}
          tone={metrics.pendingCustomerPaymentsPaise > 0 ? 'amber' : 'emerald'}
        />
        <StatCard
          label="Outstanding Supplier Payables"
          value={formatCurrency(metrics.outstandingSupplierPaymentsPaise)}
          sublabel="Sundry Creditors Cr − Dr"
          icon={<IndianRupee className="w-5 h-5" />}
          tone={metrics.outstandingSupplierPaymentsPaise > 0 ? 'rose' : 'emerald'}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card
          title="Low-Stock Products"
          subtitle="Seller-wise inventory requiring replenishment"
          action={
            <Button size="sm" variant="outline" onClick={() => navigate('/bazar/purchase')}>
              Stock Register <ArrowRight className="w-3 h-3" />
            </Button>
          }
        >
          {metrics.lowStockProducts.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">All active products are above minimum stock levels.</p>
          ) : (
            <div className="space-y-2">
              {metrics.lowStockProducts.map((p) => {
                const seller = db.bazar?.sellers.find((s) => s.id === p.sellerId);
                return (
                  <div key={p.id} className="flex items-center justify-between gap-3 p-2.5 rounded-lg border border-amber-200 bg-amber-50/50">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-navy-900 truncate">
                        {p.itemCode} — {language === 'mr' ? p.nameMr : p.nameEn}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {seller?.shopNameEn || seller?.memberNameEn} ({seller?.shgNameEn})
                      </div>
                    </div>
                    <Badge tone="red">
                      {deriveBazarAvailableQty(p, db.bazar?.stockMovements || [])} × {bazarPackLabel(p.weight, p.unit)} / min {p.minimumStockQty}
                    </Badge>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card
          title="Recent Marketplace Orders"
          subtitle="Latest B2B & B2C orders across authorized network"
          action={
            <Button size="sm" variant="outline" onClick={() => navigate('/bazar/orders')}>
              All Orders <ArrowRight className="w-3 h-3" />
            </Button>
          }
        >
          {recentOrders.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">No orders found in the selected filters.</p>
          ) : (
            <div className="space-y-2">
              {recentOrders.map((o) => (
                <div key={o.id} className="flex items-center justify-between gap-3 p-2.5 rounded-lg border border-surface-border">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-navy-900 truncate">
                      {o.orderNumber} • {o.buyerName}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      Seller: {o.sellerName} • {formatDate(o.orderDate)}
                    </div>
                  </div>
                  <div className="text-right shrink-0 space-y-0.5">
                    <div className="text-xs font-bold text-navy-900">{formatCurrency(o.totalAmountPaise)}</div>
                    <StatusBadge status={o.orderStatus} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card
        title="Recent Marketplace Payments & Settlements"
        subtitle="Decoupled payment ledger (Cash / Bank / UPI / Supplier settlements)"
        action={
          <Button size="sm" variant="outline" onClick={() => navigate('/bazar/sales')}>
            Open Payments <ArrowRight className="w-3 h-3" />
          </Button>
        }
      >
        {recentPayments.length === 0 ? (
          <p className="text-xs text-slate-500 py-4">No payment records in selected range.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {recentPayments.map((pay) => (
              <div key={pay.id} className="p-3 rounded-lg border border-surface-border bg-white space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-navy-900">{pay.transactionId}</span>
                  <StatusBadge status={pay.paymentStatus} />
                </div>
                <p className="text-[11px] text-slate-600 truncate">{pay.payer} → {pay.payee}</p>
                <div className="flex items-center justify-between text-xs pt-1">
                  <span className="text-slate-500">{formatDate(pay.transactionDate)} ({pay.paymentMode.toUpperCase()})</span>
                  <span className="font-bold text-emerald-700">{formatCurrency(pay.amountPaise)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
