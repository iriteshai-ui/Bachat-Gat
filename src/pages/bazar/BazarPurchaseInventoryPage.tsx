import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  Download,
  FileText,
  Plus,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import { bazarPackLabel, computeFormat3StockRegister, computePurchaseItemMetrics, deriveBazarAvailableQty, isBazarOrgWideRole } from '../../domain/bazarEngine';
import type { BazarPurchaseBill, BazarStockMovement } from '../../domain/bazarTypes';
import { formatCurrency, formatDate, fromPaise, toPaise, uid } from '../../domain/money';
import { useApp } from '../../services/appContext';
import {
  approveOrRejectPurchaseBill,
  createPurchaseBill,
  recordBazarStockMovement,
  submitBazarPurchaseBill,
} from '../../services/bazarService';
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

export const BazarPurchaseInventoryPage: React.FC = () => {
  const { t } = useTranslation();
  const { db, currentOrg, currentUser, currentMembership, session, can, mutateDb, notify } = useApp();

  const orgId = currentOrg?.id || '';
  const bazar = db.bazar;
  const [tab, setTab] = useState<'bills' | 'format1' | 'format2' | 'format3' | 'stock_formats'>('bills');

  const [fromDate, setFromDate] = useState('2026-04-01');
  const [toDate, setToDate] = useState('2027-03-31');
  const [supplierFilter, setSupplierFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [sellerFilter, setSellerFilter] = useState('');
  const [format2Mode, setFormat2Mode] = useState<'chronological' | 'party' | 'category' | 'item'>('chronological');

  const [billModalOpen, setBillModalOpen] = useState(false);
  const [editingBillId, setEditingBillId] = useState<string | undefined>();
  const [previewBill, setPreviewBill] = useState<BazarPurchaseBill | null>(null);
  const [billHeader, setBillHeader] = useState({
    supplierId: '',
    invoiceNumber: '',
    invoiceDate: new Date().toISOString().slice(0, 10),
    gstNumber: '',
    purchaseType: 'credit' as 'cash' | 'credit',
    submitImmediately: true,
  });
  const [billItems, setBillItems] = useState<
    Array<{
      key: string;
      productId: string;
      itemCode: string;
      groupCode: string;
      itemName: string;
      categoryName: string;
      weightOrNos: string;
      quantity: number;
      purchaseRateRs: number;
      discountOrSchemeRs: number;
      gstPercent: number;
      directExpenseRs: number;
      wholesaleRateRs: number;
      retailRateRs: number;
      mrpRs: number;
    }>
  >([]);

  const [supModalOpen, setSupModalOpen] = useState(false);
  const [supName, setSupName] = useState('');
  const [supGst, setSupGst] = useState('');
  const [supMobile, setSupMobile] = useState('');
  const [supAddress, setSupAddress] = useState('');

  const [stockModalOpen, setStockModalOpen] = useState(false);
  const [stockForm, setStockForm] = useState({
    productId: '',
    movementType: 'adjustment_in' as BazarStockMovement['movementType'],
    quantity: '5',
    date: new Date().toISOString().slice(0, 10),
    referenceNumber: `STK-${Date.now().toString().slice(-4)}`,
    partyName: '',
    supplierId: '',
    returnAmountRs: '0',
    targetProductId: '',
    notes: '',
  });

  const canView = can('bazar_purchase', 'view').allowed || can('bazar_inventory', 'view').allowed;
  const canCreatePurchase = can('bazar_purchase', 'create').allowed;
  const canApprovePurchase = can('bazar_purchase', 'approve').allowed;
  const canCreateInventory = can('bazar_inventory', 'create').allowed;

  const roleCodes = session.activeRoleCode ? [session.activeRoleCode] : currentMembership?.roleCodes || [];
  const actor = {
    userId: currentUser?.id || 'system',
    userName: currentUser?.name || 'System',
    roleCode: roleCodes[0] || 'bazar_purchase_dept',
    roleCodes,
  };
  const canExport =
    can('bazar_purchase', 'export').allowed || can('bazar_inventory', 'export').allowed || can('bazar_reports', 'export').allowed;
  const orgWidePurchase =
    isBazarOrgWideRole(roleCodes) ||
    roleCodes.some((r) => ['bazar_purchase_dept', 'bazar_inventory_mgr', 'accountant', 'treasurer'].includes(r));
  const assignedShgs = currentMembership?.assignedShgIds || [];
  const assignedClusters = currentMembership?.assignedClusterIds || [];

  const suppliers = (bazar?.suppliers || []).filter((s) => s.organizationId === orgId);
  const orgProducts = (bazar?.products || []).filter(
    (p) =>
      p.organizationId === orgId &&
      (orgWidePurchase || assignedShgs.includes(p.sellerShgId) || assignedClusters.includes(p.sellerClusterId))
  );
  const orgSellers = (bazar?.sellers || []).filter((s) => s.organizationId === orgId);

  const sellerNameMap = useMemo(() => {
    const m = new Map<string, string>();
    orgSellers.forEach((s) => m.set(s.id, `${s.shopNameEn || s.memberNameEn} (${s.shgNameEn})`));
    return m;
  }, [orgSellers]);

  const orgBills = useMemo(
    () =>
      (bazar?.purchaseBills || []).filter(
        (b) =>
          b.organizationId === orgId &&
          (orgWidePurchase || (b.shgId !== undefined && assignedShgs.includes(b.shgId)) || (b.clusterId !== undefined && assignedClusters.includes(b.clusterId))) &&
          (!fromDate || b.invoiceDate >= fromDate) &&
          (!toDate || b.invoiceDate <= toDate) &&
          (!supplierFilter || b.supplierId === supplierFilter)
      ),
    [bazar, orgId, fromDate, toDate, supplierFilter]
  );

  const format1Rows = useMemo(
    () =>
      (bazar?.goodsInward || []).filter(
        (r) =>
          r.organizationId === orgId &&
          (!fromDate || r.date >= fromDate) &&
          (!toDate || r.date <= toDate) &&
          (!supplierFilter || r.partyName === suppliers.find((s) => s.id === supplierFilter)?.name) &&
          (!categoryFilter || r.category.includes(categoryFilter))
      ),
    [bazar, orgId, fromDate, toDate, supplierFilter, categoryFilter, suppliers]
  );

  const format2Rows = useMemo(
    () =>
      (bazar?.purchaseRegister || []).filter(
        (r) =>
          r.organizationId === orgId &&
          (!fromDate || r.date >= fromDate) &&
          (!toDate || r.date <= toDate) &&
          (!supplierFilter || r.partyName === suppliers.find((s) => s.id === supplierFilter)?.name) &&
          (!categoryFilter || r.itemGroup === categoryFilter)
      ),
    [bazar, orgId, fromDate, toDate, supplierFilter, categoryFilter, suppliers]
  );

  const format3Rows = useMemo(
    () =>
      computeFormat3StockRegister(orgProducts, bazar?.stockMovements || [], sellerNameMap, {
        sellerId: sellerFilter || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      }),
    [orgProducts, bazar, sellerNameMap, sellerFilter, fromDate, toDate]
  );

  const orgMovements = useMemo(
    () =>
      (bazar?.stockMovements || []).filter(
        (m) =>
          m.organizationId === orgId &&
          (!sellerFilter || m.sellerId === sellerFilter) &&
          (!fromDate || m.date >= fromDate) &&
          (!toDate || m.date <= toDate)
      ),
    [bazar, orgId, sellerFilter, fromDate, toDate]
  );

  const billComputedTotals = useMemo(() => {
    let netPaise = 0;
    let gstPaise = 0;
    let grossPaise = 0;
    billItems.forEach((it) => {
      const m = computePurchaseItemMetrics({
        quantity: it.quantity,
        purchaseRatePaise: toPaise(it.purchaseRateRs),
        discountOrSchemePaise: toPaise(it.discountOrSchemeRs),
        gstPercent: it.gstPercent,
        directExpensePaise: toPaise(it.directExpenseRs),
        wholesaleRatePaise: toPaise(it.wholesaleRateRs),
      });
      netPaise += m.netAmountPaise;
      gstPaise += m.gstAmountPaise;
      grossPaise += m.totalAmountPaise;
    });
    return { netPaise, gstPaise, grossPaise };
  }, [billItems]);

  const format2Grouped = useMemo(() => {
    if (format2Mode === 'chronological') return [];
    const map = new Map<string, { key: string; label: string; qty: number; debitPaise: number; creditPaise: number; gstPaise: number }>();
    for (const r of format2Rows) {
      const k = format2Mode === 'party' ? r.partyName : format2Mode === 'category' ? r.itemGroup : `${r.itemCode} — ${r.itemName}`;
      const existing = map.get(k) || { key: k, label: k, qty: 0, debitPaise: 0, creditPaise: 0, gstPaise: 0 };
      existing.qty += r.quantity;
      existing.debitPaise += r.amountDebitPaise;
      existing.creditPaise += r.amountCreditPaise;
      existing.gstPaise += r.gstPaise;
      map.set(k, existing);
    }
    return Array.from(map.values());
  }, [format2Rows, format2Mode]);

  if (!canView) {
    return <AccessRestricted reason="You do not have permission to view Purchase or Inventory modules." />;
  }

  const openNewBill = () => {
    const firstProd = orgProducts[0];
    setEditingBillId(undefined);
    setBillHeader({
      supplierId: suppliers[0]?.id || '',
      invoiceNumber: `INV-${new Date().getFullYear()}-${String((bazar?.purchaseBills.length || 0) + 401)}`,
      invoiceDate: new Date().toISOString().slice(0, 10),
      gstNumber: suppliers[0]?.gstNumber || '',
      purchaseType: 'credit',
      submitImmediately: true,
    });
    setBillItems([
      {
        key: uid('bi'),
        productId: firstProd?.id || '',
        itemCode: firstProd?.itemCode || '',
        groupCode: firstProd?.groupCode || 'SPC',
        itemName: firstProd?.nameEn || '',
        categoryName: firstProd?.categoryName || 'Spices',
        weightOrNos: firstProd?.weight || '1 Kg',
        quantity: 10,
        purchaseRateRs: firstProd ? fromPaise(firstProd.purchaseRatePaise) : 100,
        discountOrSchemeRs: 0,
        gstPercent: firstProd?.gstPercent || 5,
        directExpenseRs: firstProd ? fromPaise(firstProd.directExpensePaise) : 10,
        wholesaleRateRs: firstProd ? fromPaise(firstProd.wholesaleRatePaise) : 130,
        retailRateRs: firstProd ? fromPaise(firstProd.retailRatePaise) : 150,
        mrpRs: firstProd ? fromPaise(firstProd.mrpPaise) : 165,
      },
    ]);
    setBillModalOpen(true);
  };

  const handleSaveBill = (e: React.FormEvent) => {
    e.preventDefault();
    const res = createPurchaseBill(
        db,
        {
          id: editingBillId,
          organizationId: orgId,
          clusterId: currentMembership?.assignedClusterIds?.[0],
          shgId: currentMembership?.assignedShgIds?.[0],
          supplierId: billHeader.supplierId,
          invoiceNumber: billHeader.invoiceNumber,
          invoiceDate: billHeader.invoiceDate,
          gstNumber: billHeader.gstNumber,
          purchaseType: billHeader.purchaseType,
          submitImmediately: billHeader.submitImmediately,
          items: billItems.map((it) => ({
            productId: it.productId,
            itemCode: it.itemCode,
            groupCode: it.groupCode,
            itemName: it.itemName,
            categoryName: it.categoryName,
            weightOrNos: it.weightOrNos,
            quantity: it.quantity,
            purchaseRatePaise: toPaise(it.purchaseRateRs),
            discountOrSchemePaise: toPaise(it.discountOrSchemeRs),
            gstPercent: it.gstPercent,
            directExpensePaise: toPaise(it.directExpenseRs),
            wholesaleRatePaise: toPaise(it.wholesaleRateRs),
            retailRatePaise: toPaise(it.retailRateRs),
            mrpPaise: toPaise(it.mrpRs),
          })),
        },
        actor
      );
    if (res.ok) mutateDb(() => res.db);
    notify(res.ok ? 'success' : 'error', res.message);
    if (res.ok) setBillModalOpen(false);
  };

  const handleAddSupplier = (e: React.FormEvent) => {
    e.preventDefault();
    if (!supName.trim()) { notify('error', 'Supplier name is required.'); return; }
    mutateDb((prev) => {
      if (!prev.bazar) return prev;
      return {
        ...prev,
        bazar: {
          ...prev.bazar,
          suppliers: [
            ...prev.bazar.suppliers,
            {
              id: uid('bsup'),
              organizationId: orgId,
              name: supName.trim(),
              gstNumber: supGst.trim() || undefined,
              mobile: supMobile.trim() || '9800000000',
              address: supAddress.trim() || 'Maharashtra',
              openingBalancePaise: 0,
              active: true,
              createdAt: new Date().toISOString().slice(0, 10),
            },
          ],
        },
      };
    });
    setSupModalOpen(false);
    setSupName('');
    setSupGst('');
    setSupMobile('');
    setSupAddress('');
    notify('success', 'Supplier added.');
  };

  const handleRecordStockMovement = (e: React.FormEvent) => {
    e.preventDefault();
    const res = recordBazarStockMovement(
        db,
        {
          organizationId: orgId,
          productId: stockForm.productId,
          movementType: stockForm.movementType,
          quantity: Number(stockForm.quantity),
          date: stockForm.date,
          referenceNumber: stockForm.referenceNumber,
          partyName: stockForm.partyName || undefined,
          supplierId: stockForm.supplierId || undefined,
          returnAmountPaise: stockForm.returnAmountRs.trim() === '' ? 0 : toPaise(Number(stockForm.returnAmountRs)),
          targetProductId: stockForm.targetProductId || undefined,
          notes: stockForm.notes || undefined,
        },
        actor
      );
    if (res.ok) mutateDb(() => res.db);
    notify(res.ok ? 'success' : 'error', res.message);
    if (res.ok) setStockModalOpen(false);
  };

  const billCols: ColumnDef<BazarPurchaseBill, unknown>[] = [
    {
      id: 'serial',
      header: 'Sr / Invoice #',
      accessorFn: (b) => `${b.invoiceNumber} ${b.serialNumber} ${b.partyName}`,
      cell: ({ row }) => {
        const b = row.original;
        return (
          <div>
            <div className="font-mono font-bold text-navy-900">{b.invoiceNumber}</div>
            <div className="text-[11px] text-slate-500">{b.serialNumber} • {formatDate(b.invoiceDate)}</div>
          </div>
        );
      },
    },
    {
      id: 'supplier',
      header: 'Party / Supplier',
      accessorFn: (b) => b.partyName,
      cell: ({ row }) => {
        const b = row.original;
        return (
          <div>
            <div className="font-semibold text-navy-900">{b.partyName}</div>
            <div className="text-[11px] text-slate-500">GSTIN: {b.gstNumber || 'N/A'}</div>
          </div>
        );
      },
    },
    {
      id: 'type',
      header: 'Type',
      cell: ({ row }) => <Badge tone={row.original.purchaseType === 'credit' ? 'amber' : 'green'}>{row.original.purchaseType.toUpperCase()}</Badge>,
    },
    { id: 'net', header: 'Net', cell: ({ row }) => formatCurrency(row.original.netAmountPaise) },
    { id: 'gst', header: 'GST', cell: ({ row }) => formatCurrency(row.original.gstAmountPaise) },
    { id: 'gross', header: 'Gross Amount', cell: ({ row }) => <span className="font-bold text-navy-900">{formatCurrency(row.original.grossAmountPaise)}</span> },
    { id: 'status', header: 'Approval', cell: ({ row }) => <StatusBadge status={row.original.approvalStatus} /> },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => {
        const b = row.original;
        return (
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant="outline" onClick={() => setPreviewBill(b)}><FileText className="w-3 h-3" /> Bill / Print</Button>
            {b.approvalStatus === 'draft' && canCreatePurchase && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => { const res = submitBazarPurchaseBill(db, b.id, actor); if (res.ok) mutateDb(() => res.db); notify(res.ok ? 'success' : 'error', res.message); }}
              >
                Submit for Approval
              </Button>
            )}
            {b.approvalStatus === 'approved' && canApprovePurchase && (
              <Button
                size="sm"
                variant="danger"
                onClick={() => { const res = approveOrRejectPurchaseBill(db, b.id, 'rejected', actor, 'Rejected after approval — reversal'); if (res.ok) mutateDb(() => res.db); notify(res.ok ? 'success' : 'error', res.message); }}
              >
                <X className="w-3 h-3" /> Reject / Reverse
              </Button>
            )}
            {(b.approvalStatus === 'submitted' || b.approvalStatus === 'under_review') && canApprovePurchase && (
              <>
                <Button
                  size="sm"
                  variant="success"
                  onClick={() =>
                    { const res = approveOrRejectPurchaseBill(db, b.id, 'approved', actor); if (res.ok) mutateDb(() => res.db); notify(res.ok ? 'success' : 'error', res.message); }
                  }
                >
                  <Check className="w-3 h-3" /> Approve
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() =>
                    { const res = approveOrRejectPurchaseBill(db, b.id, 'rejected', actor, 'Rate mismatch'); if (res.ok) mutateDb(() => res.db); notify(res.ok ? 'success' : 'error', res.message); }
                  }
                >
                  <X className="w-3 h-3" /> Reject
                </Button>
              </>
            )}
          </div>
        );
      },
    },
  ];

  const exportCurrentTab = (asExcel: boolean) => {
    if (!canExport) {
      notify('error', 'Your role does not have export permission.');
      return;
    }
    if (tab === 'format1') {
      const headers = [
        'Sr. No.', 'Invoice Number', 'Date', 'Name of Party', 'Category', 'Item Name / Product', 'Weight / Nos',
        'Quantity', 'Scheme / Discount', 'GST % & Amt', 'Net Rate', 'Total', 'Direct Expense', 'Land Cost',
        'Sale Return', 'Profit Margin %', 'Wholesale Qty', 'Wholesale Rate', 'Retail Rate', 'MRP', 'Remarks',
      ];
      const rows = format1Rows.map((r, i) => [
        i + 1, r.invoiceNumber, r.date, r.partyName, r.category, r.itemName, r.weightOrNos, r.quantity,
        fromPaise(r.schemeOrDiscountPaise), `${r.gstPercent}% (${fromPaise(r.gstAmountPaise)})`,
        fromPaise(r.netRatePaise), fromPaise(r.totalPaise), fromPaise(r.directExpensePaise),
        fromPaise(r.landCostPaise), r.saleReturnQty, `${r.profitMarginPercent}%`,
        r.wholesaleQty, fromPaise(r.wholesaleRatePaise), fromPaise(r.retailRatePaise), fromPaise(r.mrpPaise), r.remarks || '',
      ]);
      if (asExcel) exportToExcel('Format1-Goods-Inward.xls', 'Format 1 Goods Inward Register', headers, rows);
      else exportToCsv('Format1-Goods-Inward.csv', headers, rows);
    } else if (tab === 'format2') {
      const headers = [
        'Sr. No.', 'Date', 'Invoice Number', 'Name of Party', 'Item Group', 'Item Code', 'Item / Product Name',
        'Quantity Weight / Nos', 'Purchase Rate', 'Scheme / Discount', 'GST', 'Amount Debit', 'Amount Credit',
      ];
      const rows = format2Rows.map((r, i) => [
        i + 1, r.date, r.invoiceNumber, r.partyName, r.itemGroup, r.itemCode, r.itemName,
        r.quantityWeightOrNos, fromPaise(r.purchaseRatePaise), fromPaise(r.schemeOrDiscountPaise),
        fromPaise(r.gstPaise), fromPaise(r.amountDebitPaise), fromPaise(r.amountCreditPaise),
      ]);
      if (asExcel) exportToExcel('Format2-Goods-Purchase-Register.xls', 'Format 2 Goods Purchase Register', headers, rows);
      else exportToCsv('Format2-Goods-Purchase-Register.csv', headers, rows);
    } else {
      const headers = [
        'Item Code', 'Group', 'Item Name', 'Seller / SHG Owner', 'Opening Stock', 'Purchase Qty', 'Purchase Return',
        'Net Purchase', 'Sale Qty', 'Sale Return', 'Scrap / Damaged', 'Adjustments', 'Closing Stock',
      ];
      const rows = format3Rows.map((r) => [
        r.itemCode, r.itemGroup, r.itemName, r.sellerName, r.openingStockQty, r.purchaseQty, r.purchaseReturnQty,
        r.netPurchaseQty, r.saleQty, r.saleReturnQty, r.scrapOrDamagedQty, r.adjustmentNetQty, r.closingStockQty,
      ]);
      if (asExcel) exportToExcel('Format3-Goods-Stock-Register.xls', 'Format 3 Goods Stock Register', headers, rows);
      else exportToCsv('Format3-Goods-Stock-Register.csv', headers, rows);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('bazar.purchaseAndStock')}
        subtitle="Purchase Bills (Pages 1 & 7) + Exact Formats 1, 2 & 3 with Automatic Inventory & Accounting Posting"
        actions={
          <div className="flex flex-wrap gap-2 no-print">
            {canCreatePurchase && (
              <>
                <Button size="sm" variant="outline" onClick={() => setSupModalOpen(true)}>+ Supplier</Button>
                <Button size="sm" onClick={openNewBill}><Plus className="w-4 h-4" /> New Purchase Bill</Button>
              </>
            )}
            {canCreateInventory && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setStockForm((prev) => ({ ...prev, productId: orgProducts[0]?.id || '' }));
                  setStockModalOpen(true);
                }}
              >
                <ArrowLeftRight className="w-4 h-4" /> Stock Adjustment / Return / Transfer
              </Button>
            )}
          </div>
        }
      />

      <Tabs
        activeId={tab}
        onChange={(k) => setTab(k as typeof tab)}
        tabs={[
          { id: 'bills', label: t('bazar.purchaseBillTitle'), count: orgBills.length },
          { id: 'format1', label: t('bazar.format1Title'), count: format1Rows.length },
          { id: 'format2', label: t('bazar.format2Title'), count: format2Rows.length },
          { id: 'format3', label: t('bazar.format3Title'), count: format3Rows.length },
          { id: 'stock_formats', label: 'Stock Report Formats (1–3)' },
        ]}
      />

      {tab === 'stock_formats' && bazar && (
        <BazarFormatsView
          mode="stock"
          canExport={canExport}
          bazar={orgWidePurchase ? bazar : { ...bazar, products: orgProducts, stockMovements: bazar.stockMovements.filter((m) => orgProducts.some((prod) => prod.id === m.productId)) }}
          organizationId={orgId}
          clusters={db.clusters.filter((c) => c.organizationId === orgId)}
          shgs={db.shgs.filter((s) => s.organizationId === orgId)}
          members={db.members.filter((m) => m.organizationId === orgId)}
          fromDate={fromDate}
          toDate={toDate}
        />
      )}

      <Card className="no-print">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end">
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">From Date</label>
            <input type="date" className={inputCls} value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">To Date</label>
            <input type="date" className={inputCls} value={toDate} onChange={(e) => setToDate(e.target.value)} />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Supplier</label>
            <select className={inputCls} value={supplierFilter} onChange={(e) => setSupplierFilter(e.target.value)}>
              <option value="">All Suppliers</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          {tab === 'format3' ? (
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Seller / SHG Owner</label>
              <select className={inputCls} value={sellerFilter} onChange={(e) => setSellerFilter(e.target.value)}>
                <option value="">All Sellers (Separate Pools)</option>
                {orgSellers.map((s) => <option key={s.id} value={s.id}>{s.shopNameEn || s.memberNameEn} ({s.shgNameEn})</option>)}
              </select>
            </div>
          ) : (
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Group / Category</label>
              <select className={inputCls} value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
                <option value="">All Item Groups</option>
                {(bazar?.categories || []).filter((c) => c.organizationId === orgId).map((c) => (
                  <option key={c.id} value={c.groupCode}>{c.groupCode} — {c.nameEn}</option>
                ))}
              </select>
            </div>
          )}
          <div className="flex gap-1.5">
            {tab !== 'bills' && (
              <>
                <Button size="sm" variant="outline" onClick={() => exportCurrentTab(false)}><Download className="w-3.5 h-3.5" /> CSV</Button>
                <Button size="sm" variant="outline" onClick={() => exportCurrentTab(true)}><Download className="w-3.5 h-3.5" /> Excel</Button>
              </>
            )}
            <Button size="sm" variant="outline" onClick={() => window.print()}><Printer className="w-3.5 h-3.5" /> Print</Button>
          </div>
        </div>
      </Card>

      {tab === 'bills' && (
        <Card
          title="Purchase Bill Register"
          subtitle="Approval posts to Goods Inward (Format 1), Purchase Register (Format 2), Stock (Format 3), Creditors (Format 4/5) & Trading Goods Purchase Ledger without duplication"
        >
          <DataTable data={orgBills} columns={billCols} searchPlaceholder="Search invoice number, supplier..." />
        </Card>
      )}

      {tab === 'format1' && (
        <Card title={t('bazar.format1Title')} subtitle="Exact PDF Page 3 Register (21 columns)">
          <div className="overflow-x-auto border border-surface-border rounded-lg">
            <table className="w-full text-[11px] text-left whitespace-nowrap">
              <thead className="bg-surface-muted border-b border-surface-border text-navy-900">
                <tr>
                  <th className="px-2 py-2">Sr.</th>
                  <th className="px-2 py-2">Invoice No.</th>
                  <th className="px-2 py-2">Date</th>
                  <th className="px-2 py-2">Name of Party</th>
                  <th className="px-2 py-2">Category</th>
                  <th className="px-2 py-2">Item Name / Product</th>
                  <th className="px-2 py-2">Wt / Nos</th>
                  <th className="px-2 py-2 text-right">Qty</th>
                  <th className="px-2 py-2 text-right">Scheme / Disc</th>
                  <th className="px-2 py-2 text-right">GST % & Amt</th>
                  <th className="px-2 py-2 text-right">Net Rate</th>
                  <th className="px-2 py-2 text-right">Total</th>
                  <th className="px-2 py-2 text-right">Direct Exp</th>
                  <th className="px-2 py-2 text-right">Land Cost</th>
                  <th className="px-2 py-2 text-right">Sale Return</th>
                  <th className="px-2 py-2 text-right">Margin %</th>
                  <th className="px-2 py-2 text-right">Whl Qty</th>
                  <th className="px-2 py-2 text-right">Whl Rate</th>
                  <th className="px-2 py-2 text-right">Ret Rate</th>
                  <th className="px-2 py-2 text-right">MRP</th>
                  <th className="px-2 py-2">Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {format1Rows.map((r, i) => (
                  <tr key={r.id} className="hover:bg-navy-50/30">
                    <td className="px-2 py-1.5">{i + 1}</td>
                    <td className="px-2 py-1.5 font-mono font-semibold">{r.invoiceNumber}</td>
                    <td className="px-2 py-1.5">{r.date}</td>
                    <td className="px-2 py-1.5">{r.partyName}</td>
                    <td className="px-2 py-1.5">{r.category}</td>
                    <td className="px-2 py-1.5 font-medium">{r.itemName}</td>
                    <td className="px-2 py-1.5">{r.weightOrNos}</td>
                    <td className="px-2 py-1.5 text-right">{r.quantity}</td>
                    <td className="px-2 py-1.5 text-right">{formatCurrency(r.schemeOrDiscountPaise)}</td>
                    <td className="px-2 py-1.5 text-right">{r.gstPercent}% ({formatCurrency(r.gstAmountPaise)})</td>
                    <td className="px-2 py-1.5 text-right">{formatCurrency(r.netRatePaise)}</td>
                    <td className="px-2 py-1.5 text-right font-semibold">{formatCurrency(r.totalPaise)}</td>
                    <td className="px-2 py-1.5 text-right">{formatCurrency(r.directExpensePaise)}</td>
                    <td className="px-2 py-1.5 text-right font-semibold text-navy-900">{formatCurrency(r.landCostPaise)}</td>
                    <td className="px-2 py-1.5 text-right">{r.saleReturnQty}</td>
                    <td className="px-2 py-1.5 text-right text-emerald-700 font-semibold">{r.profitMarginPercent}%</td>
                    <td className="px-2 py-1.5 text-right">{r.wholesaleQty}</td>
                    <td className="px-2 py-1.5 text-right">{formatCurrency(r.wholesaleRatePaise)}</td>
                    <td className="px-2 py-1.5 text-right">{formatCurrency(r.retailRatePaise)}</td>
                    <td className="px-2 py-1.5 text-right">{formatCurrency(r.mrpPaise)}</td>
                    <td className="px-2 py-1.5 text-slate-500">{r.remarks || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'format2' && (
        <Card
          title={t('bazar.format2Title')}
          subtitle="Exact PDF Page 4 Register + Party / Category / Item-wise Purchase Reports"
          action={
            <select className={`${inputCls} w-52`} value={format2Mode} onChange={(e) => setFormat2Mode(e.target.value as typeof format2Mode)}>
              <option value="chronological">Register View (All Columns)</option>
              <option value="party">Party-wise Purchase Report</option>
              <option value="category">Category / Group-wise Report</option>
              <option value="item">Item-wise Purchase Report</option>
            </select>
          }
        >
          {format2Mode === 'chronological' ? (
            <div className="overflow-x-auto border border-surface-border rounded-lg">
              <table className="w-full text-[11px] text-left whitespace-nowrap">
                <thead className="bg-surface-muted border-b border-surface-border">
                  <tr>
                    <th className="px-2 py-2">Sr.</th>
                    <th className="px-2 py-2">Date</th>
                    <th className="px-2 py-2">Invoice No.</th>
                    <th className="px-2 py-2">Name of Party</th>
                    <th className="px-2 py-2">Item Group</th>
                    <th className="px-2 py-2">Item Code</th>
                    <th className="px-2 py-2">Item / Product Name</th>
                    <th className="px-2 py-2">Qty Wt / Nos</th>
                    <th className="px-2 py-2 text-right">Purchase Rate</th>
                    <th className="px-2 py-2 text-right">Scheme / Disc</th>
                    <th className="px-2 py-2 text-right">GST</th>
                    <th className="px-2 py-2 text-right">Amount Debit</th>
                    <th className="px-2 py-2 text-right">Amount Credit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {format2Rows.map((r, i) => (
                    <tr key={r.id}>
                      <td className="px-2 py-1.5">{i + 1}</td>
                      <td className="px-2 py-1.5">{r.date}</td>
                      <td className="px-2 py-1.5 font-mono">{r.invoiceNumber}</td>
                      <td className="px-2 py-1.5">{r.partyName}</td>
                      <td className="px-2 py-1.5">{r.itemGroup}</td>
                      <td className="px-2 py-1.5 font-mono">{r.itemCode}</td>
                      <td className="px-2 py-1.5 font-medium">{r.itemName}</td>
                      <td className="px-2 py-1.5">{r.quantityWeightOrNos}</td>
                      <td className="px-2 py-1.5 text-right">{formatCurrency(r.purchaseRatePaise)}</td>
                      <td className="px-2 py-1.5 text-right">{formatCurrency(r.schemeOrDiscountPaise)}</td>
                      <td className="px-2 py-1.5 text-right">{formatCurrency(r.gstPaise)}</td>
                      <td className="px-2 py-1.5 text-right font-semibold">{formatCurrency(r.amountDebitPaise)}</td>
                      <td className="px-2 py-1.5 text-right text-amber-700 font-semibold">{formatCurrency(r.amountCreditPaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <table className="w-full text-xs text-left border border-surface-border rounded-lg">
              <thead className="bg-surface-muted border-b border-surface-border">
                <tr>
                  <th className="px-3 py-2">Grouping Key</th>
                  <th className="px-3 py-2 text-right">Total Qty</th>
                  <th className="px-3 py-2 text-right">Total GST</th>
                  <th className="px-3 py-2 text-right">Purchase Debit</th>
                  <th className="px-3 py-2 text-right">Credit Payable</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {format2Grouped.map((g) => (
                  <tr key={g.key}>
                    <td className="px-3 py-2 font-semibold text-navy-900">{g.label}</td>
                    <td className="px-3 py-2 text-right">{g.qty}</td>
                    <td className="px-3 py-2 text-right">{formatCurrency(g.gstPaise)}</td>
                    <td className="px-3 py-2 text-right font-bold">{formatCurrency(g.debitPaise)}</td>
                    <td className="px-3 py-2 text-right text-amber-700">{formatCurrency(g.creditPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}

      {tab === 'format3' && (
        <div className="space-y-4">
          <Card
            title={t('bazar.format3Title')}
            subtitle="Opening + Net Purchases (Purchases - Returns) − Net Sales (Sales - Returns) − Scrap ± Adjustments = Closing Stock (Per Seller/SHG)"
          >
            <div className="overflow-x-auto border border-surface-border rounded-lg">
              <table className="w-full text-[11px] text-left whitespace-nowrap">
                <thead className="bg-surface-muted border-b border-surface-border">
                  <tr>
                    <th className="px-2 py-2">Item Code</th>
                    <th className="px-2 py-2">Group</th>
                    <th className="px-2 py-2">Item Name</th>
                    <th className="px-2 py-2">Seller / SHG Inventory Pool</th>
                    <th className="px-2 py-2 text-right">A. Opening</th>
                    <th className="px-2 py-2 text-right">Purchase</th>
                    <th className="px-2 py-2 text-right">Purch Ret</th>
                    <th className="px-2 py-2 text-right">B. Net Purch</th>
                    <th className="px-2 py-2 text-right">Sale</th>
                    <th className="px-2 py-2 text-right">Sale Ret</th>
                    <th className="px-2 py-2 text-right">Scrap/Dmg</th>
                    <th className="px-2 py-2 text-right">Adj/Xfer</th>
                    <th className="px-2 py-2 text-right">D. Closing</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {format3Rows.map((r) => (
                    <tr key={r.productId}>
                      <td className="px-2 py-1.5 font-mono font-semibold">{r.itemCode}</td>
                      <td className="px-2 py-1.5">{r.itemGroup}</td>
                      <td className="px-2 py-1.5 font-medium">{r.itemName}</td>
                      <td className="px-2 py-1.5 text-slate-600">{r.sellerName}</td>
                      <td className="px-2 py-1.5 text-right">{r.openingStockQty}</td>
                      <td className="px-2 py-1.5 text-right text-emerald-700">+{r.purchaseQty}</td>
                      <td className="px-2 py-1.5 text-right text-rose-600">-{r.purchaseReturnQty}</td>
                      <td className="px-2 py-1.5 text-right font-semibold">{r.netPurchaseQty}</td>
                      <td className="px-2 py-1.5 text-right text-blue-700">{r.saleQty}</td>
                      <td className="px-2 py-1.5 text-right text-emerald-700">{r.saleReturnQty}</td>
                      <td className="px-2 py-1.5 text-right text-amber-700">{r.scrapOrDamagedQty}</td>
                      <td className="px-2 py-1.5 text-right">{r.adjustmentNetQty >= 0 ? `+${r.adjustmentNetQty}` : r.adjustmentNetQty}</td>
                      <td className="px-2 py-1.5 text-right font-bold text-navy-900">
                        <span className="inline-flex items-center gap-1">
                          {r.lowStock && <AlertTriangle className="w-3 h-3 text-rose-600" />}
                          {r.closingStockQty} {r.unit}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="Stock Activity Ledger (Purchase-side, Sale-side, Scrap & Transfers)">
            <div className="overflow-x-auto max-h-64 overflow-y-auto border border-surface-border rounded-lg">
              <table className="w-full text-[11px] text-left">
                <thead className="bg-surface-muted border-b border-surface-border sticky top-0">
                  <tr>
                    <th className="px-2 py-2">Date</th>
                    <th className="px-2 py-2">Ref / Bill No.</th>
                    <th className="px-2 py-2">Item</th>
                    <th className="px-2 py-2">Activity Type</th>
                    <th className="px-2 py-2">Party / Notes</th>
                    <th className="px-2 py-2 text-right">Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {orgMovements.map((m) => (
                    <tr key={m.id}>
                      <td className="px-2 py-1.5">{m.date}</td>
                      <td className="px-2 py-1.5 font-mono">{m.referenceNumber}</td>
                      <td className="px-2 py-1.5">{m.itemCode} — {m.itemName}</td>
                      <td className="px-2 py-1.5 capitalize">{m.movementType.replace(/_/g, ' ')}</td>
                      <td className="px-2 py-1.5 text-slate-600">{m.partyName || m.notes || '-'}</td>
                      <td className="px-2 py-1.5 text-right font-semibold">{m.quantity}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      <Modal open={billModalOpen} onClose={() => setBillModalOpen(false)} title="Create Purchase Bill (PDF Pages 1 & 7)" size="xl">
        <form onSubmit={handleSaveBill} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label="Party / Supplier Name" required>
              <select
                className={inputCls}
                value={billHeader.supplierId}
                onChange={(e) => {
                  const s = suppliers.find((sup) => sup.id === e.target.value);
                  setBillHeader({ ...billHeader, supplierId: e.target.value, gstNumber: s?.gstNumber || '' });
                }}
                required
              >
                <option value="">-- Choose Supplier --</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </FormField>
            <FormField label="Invoice Number" required>
              <input className={inputCls} value={billHeader.invoiceNumber} onChange={(e) => setBillHeader({ ...billHeader, invoiceNumber: e.target.value })} required />
            </FormField>
            <FormField label="Invoice Date" required>
              <input type="date" className={inputCls} value={billHeader.invoiceDate} onChange={(e) => setBillHeader({ ...billHeader, invoiceDate: e.target.value })} required />
            </FormField>
            <FormField label="GST Number">
              <input className={inputCls} value={billHeader.gstNumber} onChange={(e) => setBillHeader({ ...billHeader, gstNumber: e.target.value })} />
            </FormField>
            <FormField label="Purchase Type" required>
              <select className={inputCls} value={billHeader.purchaseType} onChange={(e) => setBillHeader({ ...billHeader, purchaseType: e.target.value as 'cash' | 'credit' })}>
                <option value="credit">Credit (Posts to Sundry Creditor)</option>
                <option value="cash">Cash (Immediate Cash Credit)</option>
              </select>
            </FormField>
          </div>

          <div className="border border-surface-border rounded-lg overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-surface-muted border-b border-surface-border">
                <tr>
                  <th className="px-2 py-2">Catalog Link</th>
                  <th className="px-2 py-2">Item Code / Name</th>
                  <th className="px-2 py-2 w-20">Qty</th>
                  <th className="px-2 py-2 w-24">Rate (₹)</th>
                  <th className="px-2 py-2 w-24">Scheme (₹)</th>
                  <th className="px-2 py-2 w-20">GST % (0–28)</th>
                  <th className="px-2 py-2 w-24">Direct Exp / unit (₹)</th>
                  <th className="px-2 py-2 w-24 text-right">Total</th>
                  <th className="px-2 py-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {billItems.map((it, idx) => {
                  const m = computePurchaseItemMetrics({
                    quantity: it.quantity,
                    purchaseRatePaise: toPaise(it.purchaseRateRs),
                    discountOrSchemePaise: toPaise(it.discountOrSchemeRs),
                    gstPercent: it.gstPercent,
                    directExpensePaise: toPaise(it.directExpenseRs),
                    wholesaleRatePaise: toPaise(it.wholesaleRateRs),
                  });
                  return (
                    <tr key={it.key}>
                      <td className="px-2 py-1.5">
                        <select
                          className={inputCls}
                          value={it.productId}
                          onChange={(e) => {
                            const p = orgProducts.find((pr) => pr.id === e.target.value);
                            if (!p) return;
                            setBillItems((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? {
                                      ...row,
                                      productId: p.id,
                                      itemCode: p.itemCode,
                                      groupCode: p.groupCode,
                                      itemName: p.nameEn,
                                      categoryName: p.categoryName,
                                      weightOrNos: p.weight,
                                      purchaseRateRs: fromPaise(p.purchaseRatePaise),
                                      gstPercent: p.gstPercent,
                                      directExpenseRs: fromPaise(p.directExpensePaise),
                                      wholesaleRateRs: fromPaise(p.wholesaleRatePaise),
                                      retailRateRs: fromPaise(p.retailRatePaise),
                                      mrpRs: fromPaise(p.mrpPaise),
                                    }
                                  : row
                              )
                            );
                          }}
                        >
                          <option value="">Custom Item</option>
                          {orgProducts.map((p) => <option key={p.id} value={p.id}>{p.itemCode} — {p.nameEn}</option>)}
                        </select>
                      </td>
                      <td className="px-2 py-1.5">
                        <div className="flex gap-1">
                          <input className={`${inputCls} w-20`} value={it.itemCode} onChange={(e) => setBillItems((prev) => prev.map((r, i) => (i === idx ? { ...r, itemCode: e.target.value } : r)))} />
                          <input className={inputCls} value={it.itemName} onChange={(e) => setBillItems((prev) => prev.map((r, i) => (i === idx ? { ...r, itemName: e.target.value } : r)))} required />
                        </div>
                      </td>
                      <td className="px-2 py-1.5"><input type="number" min={1} className={inputCls} value={it.quantity} onChange={(e) => setBillItems((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: Number(e.target.value) || 0 } : r)))} /></td>
                      <td className="px-2 py-1.5"><input type="number" step="0.01" className={inputCls} value={it.purchaseRateRs} onChange={(e) => setBillItems((prev) => prev.map((r, i) => (i === idx ? { ...r, purchaseRateRs: Number(e.target.value) || 0 } : r)))} /></td>
                      <td className="px-2 py-1.5"><input type="number" step="0.01" className={inputCls} value={it.discountOrSchemeRs} onChange={(e) => setBillItems((prev) => prev.map((r, i) => (i === idx ? { ...r, discountOrSchemeRs: Number(e.target.value) || 0 } : r)))} /></td>
                      <td className="px-2 py-1.5"><input type="number" step="0.5" className={inputCls} value={it.gstPercent} onChange={(e) => setBillItems((prev) => prev.map((r, i) => (i === idx ? { ...r, gstPercent: Number(e.target.value) || 0 } : r)))} /></td>
                      <td className="px-2 py-1.5"><input type="number" step="0.01" className={inputCls} value={it.directExpenseRs} onChange={(e) => setBillItems((prev) => prev.map((r, i) => (i === idx ? { ...r, directExpenseRs: Number(e.target.value) || 0 } : r)))} /></td>
                      <td className="px-2 py-1.5 text-right font-semibold">{formatCurrency(m.totalAmountPaise)}</td>
                      <td className="px-2 py-1.5">
                        <button type="button" onClick={() => setBillItems((prev) => prev.filter((_, i) => i !== idx))} className="text-rose-600 p-1"><Trash2 className="w-3.5 h-3.5" /></button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                setBillItems((prev) => [
                  ...prev,
                  {
                    key: uid('bi'),
                    productId: '',
                    itemCode: `ITM-${prev.length + 1}`,
                    groupCode: 'SPC',
                    itemName: '',
                    categoryName: 'Spices',
                    weightOrNos: '1 Kg',
                    quantity: 5,
                    purchaseRateRs: 100,
                    discountOrSchemeRs: 0,
                    gstPercent: 5,
                    directExpenseRs: 10,
                    wholesaleRateRs: 130,
                    retailRateRs: 150,
                    mrpRs: 165,
                  },
                ])
              }
            >
              <Plus className="w-3.5 h-3.5" /> Add Purchase Item
            </Button>

            <div className="text-xs text-right space-y-0.5 bg-surface-muted px-4 py-2 rounded-lg">
              <div>Net Amount: <strong>{formatCurrency(billComputedTotals.netPaise)}</strong></div>
              <div>GST Total: <strong>{formatCurrency(billComputedTotals.gstPaise)}</strong></div>
              <div className="text-sm text-navy-900">Gross Amount: <strong>{formatCurrency(billComputedTotals.grossPaise)}</strong></div>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={billHeader.submitImmediately} onChange={(e) => setBillHeader({ ...billHeader, submitImmediately: e.target.checked })} />
            <span>Submit immediately for Approval</span>
          </label>

          <div className="flex justify-end gap-2 pt-2 border-t border-surface-border">
            <Button type="button" variant="outline" size="sm" onClick={() => setBillModalOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm">Save Purchase Bill</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(previewBill)} onClose={() => setPreviewBill(null)} title={previewBill ? `Purchase Bill — ${previewBill.invoiceNumber}` : ''} size="lg">
        {previewBill && (
          <div className="space-y-4 text-xs">
            <div className="flex justify-between items-start border-b border-surface-border pb-3">
              <div>
                <div className="text-base font-bold text-navy-900">{currentOrg?.nameEn} — PURCHASE BILL</div>
                <div className="text-slate-500">Serial: {previewBill.serialNumber} • Type: {previewBill.purchaseType.toUpperCase()}</div>
              </div>
              <Button size="sm" variant="outline" className="no-print" onClick={() => window.print()}><Printer className="w-3.5 h-3.5" /> Print / PDF</Button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-surface-muted p-2.5 rounded">
              <div><strong>Party:</strong> {previewBill.partyName}</div>
              <div><strong>Invoice #:</strong> {previewBill.invoiceNumber}</div>
              <div><strong>Date:</strong> {previewBill.invoiceDate}</div>
              <div><strong>GSTIN:</strong> {previewBill.gstNumber || 'N/A'}</div>
            </div>
            <table className="w-full border border-surface-border text-xs">
              <thead className="bg-surface-muted">
                <tr>
                  <th className="border px-2 py-1.5">Sr.</th>
                  <th className="border px-2 py-1.5">Item Code</th>
                  <th className="border px-2 py-1.5">Group</th>
                  <th className="border px-2 py-1.5">Item Name</th>
                  <th className="border px-2 py-1.5 text-right">Qty</th>
                  <th className="border px-2 py-1.5 text-right">Rate</th>
                  <th className="border px-2 py-1.5 text-right">Scheme</th>
                  <th className="border px-2 py-1.5 text-right">GST %</th>
                  <th className="border px-2 py-1.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {previewBill.items.map((it, i) => (
                  <tr key={it.id}>
                    <td className="border px-2 py-1">{i + 1}</td>
                    <td className="border px-2 py-1 font-mono">{it.itemCode}</td>
                    <td className="border px-2 py-1">{it.groupCode}</td>
                    <td className="border px-2 py-1">{it.itemName}</td>
                    <td className="border px-2 py-1 text-right">{it.quantity}</td>
                    <td className="border px-2 py-1 text-right">{formatCurrency(it.purchaseRatePaise)}</td>
                    <td className="border px-2 py-1 text-right">{formatCurrency(it.discountOrSchemePaise)}</td>
                    <td className="border px-2 py-1 text-right">{it.gstPercent}%</td>
                    <td className="border px-2 py-1 text-right font-semibold">{formatCurrency(it.totalAmountPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex justify-end">
              <div className="w-64 space-y-1 text-xs border border-surface-border p-3 rounded-lg bg-surface-muted">
                <div className="flex justify-between"><span>Net Amount:</span><strong>{formatCurrency(previewBill.netAmountPaise)}</strong></div>
                <div className="flex justify-between"><span>GST:</span><strong>{formatCurrency(previewBill.gstAmountPaise)}</strong></div>
                <div className="flex justify-between text-sm text-navy-900 border-t border-surface-border pt-1">
                  <span>Gross Amount:</span><strong>{formatCurrency(previewBill.grossAmountPaise)}</strong>
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={supModalOpen} onClose={() => setSupModalOpen(false)} title="Add Bazar Supplier" size="sm">
        <form onSubmit={handleAddSupplier} className="space-y-3">
          <FormField label="Supplier / Party Name" required><input className={inputCls} value={supName} onChange={(e) => setSupName(e.target.value)} required /></FormField>
          <FormField label="GST Number"><input className={inputCls} value={supGst} onChange={(e) => setSupGst(e.target.value)} /></FormField>
          <FormField label="Mobile"><input className={inputCls} value={supMobile} onChange={(e) => setSupMobile(e.target.value)} /></FormField>
          <FormField label="Address"><input className={inputCls} value={supAddress} onChange={(e) => setSupAddress(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setSupModalOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm">Save Supplier</Button>
          </div>
        </form>
      </Modal>

      <Modal open={stockModalOpen} onClose={() => setStockModalOpen(false)} title="Record Stock Adjustment / Return / Scrap / Transfer" size="md">
        <form onSubmit={handleRecordStockMovement} className="space-y-3">
          <FormField label="Source Seller Product Pool" required>
            <select className={inputCls} value={stockForm.productId} onChange={(e) => setStockForm({ ...stockForm, productId: e.target.value })} required>
              <option value="">-- Select Seller Product --</option>
              {orgProducts.map((p) => (
                <option key={p.id} value={p.id}>{p.itemCode} — {p.nameEn} (Avail: {deriveBazarAvailableQty(p, bazar?.stockMovements || [])} × {bazarPackLabel(p.weight, p.unit)} • {sellerNameMap.get(p.sellerId)})</option>
              ))}
            </select>
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Movement Type" required>
              <select className={inputCls} value={stockForm.movementType} onChange={(e) => setStockForm({ ...stockForm, movementType: e.target.value as BazarStockMovement['movementType'] })}>
                <option value="adjustment_in">Stock Adjustment (+ In)</option>
                <option value="adjustment_out">Stock Adjustment (- Out)</option>
                <option value="scrap">Scrap Goods (- Out)</option>
                <option value="damaged">Damaged Goods (- Out)</option>
                <option value="purchase_return">Purchase Return to Supplier (- Out)</option>
                <option value="transfer_out">Inter-Seller Stock Transfer</option>
              </select>
            </FormField>
            <FormField label="Quantity" required>
              <input type="number" min={1} className={inputCls} value={stockForm.quantity} onChange={(e) => setStockForm({ ...stockForm, quantity: e.target.value })} required />
            </FormField>
          </div>
          {stockForm.movementType === 'transfer_out' && (
            <FormField label="Destination Seller Product Pool" required>
              <select className={inputCls} value={stockForm.targetProductId} onChange={(e) => setStockForm({ ...stockForm, targetProductId: e.target.value })} required>
                <option value="">-- Choose Destination Product --</option>
                {orgProducts.filter((p) => p.id !== stockForm.productId).map((p) => (
                  <option key={p.id} value={p.id}>{p.itemCode} — {p.nameEn} ({sellerNameMap.get(p.sellerId)})</option>
                ))}
              </select>
            </FormField>
          )}
          {stockForm.movementType === 'purchase_return' && (
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Supplier (for Creditor Debit Note)">
                <select className={inputCls} value={stockForm.supplierId} onChange={(e) => setStockForm({ ...stockForm, supplierId: e.target.value })}>
                  <option value="">-- Select Supplier --</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </FormField>
              <FormField label="Credit Note Value (₹)">
                <input type="number" step="0.01" className={inputCls} value={stockForm.returnAmountRs} onChange={(e) => setStockForm({ ...stockForm, returnAmountRs: e.target.value })} />
              </FormField>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Date" required><input type="date" className={inputCls} value={stockForm.date} onChange={(e) => setStockForm({ ...stockForm, date: e.target.value })} required /></FormField>
            <FormField label="Reference Voucher / Slip #" required><input className={inputCls} value={stockForm.referenceNumber} onChange={(e) => setStockForm({ ...stockForm, referenceNumber: e.target.value })} required /></FormField>
          </div>
          <FormField label="Reason / Notes"><input className={inputCls} value={stockForm.notes} onChange={(e) => setStockForm({ ...stockForm, notes: e.target.value })} /></FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setStockModalOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm">Post Stock Movement</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
