import React, { useMemo, useState } from 'react';
import i18n from '../../i18n';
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
import { evaluateExportAccess } from '../../domain/entitlements';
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
  const { db, currentOrg, currentUser, currentMembership, session, can, entitlementCtx, mutateDb, notify } = useApp();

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
  // Role export permission AND plan export feature (evaluateExportAccess).
  const exportDecision = evaluateExportAccess(
    entitlementCtx,
    can('bazar_purchase', 'export').allowed || can('bazar_inventory', 'export').allowed || can('bazar_reports', 'export').allowed
  );
  const canExport = exportDecision.allowed;
  const exportDeniedReason = exportDecision.reason || i18n.t('ui.exportIsNotAvailable');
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
  const orgSellers = (bazar?.sellers || []).filter(
    (s) =>
      s.organizationId === orgId &&
      (orgWidePurchase || assignedShgs.includes(s.shgId) || assignedClusters.includes(s.clusterId))
  );
  // Bills in scope ignoring date/supplier filters, for scoping the
  // Format 1/2 registers that hang off purchase bills.
  const scopedBillIds = new Set(
    (bazar?.purchaseBills || [])
      .filter(
        (b) =>
          b.organizationId === orgId &&
          (orgWidePurchase || (b.shgId !== undefined && assignedShgs.includes(b.shgId)) || (b.clusterId !== undefined && assignedClusters.includes(b.clusterId)))
      )
      .map((b) => b.id)
  );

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
          (orgWidePurchase || scopedBillIds.has(r.purchaseBillId)) &&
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
          (orgWidePurchase || scopedBillIds.has(r.purchaseBillId)) &&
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
          (orgWidePurchase || assignedShgs.includes(m.shgId) || (m.clusterId !== undefined && assignedClusters.includes(m.clusterId))) &&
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
    return <AccessRestricted reason={i18n.t('ui.noPermissionPurchaseInventory')} />;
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
    if (!supName.trim()) { notify('error', i18n.t('ui.supplierNameIsRequired')); return; }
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
    notify('success', i18n.t('ui.supplierAdded'));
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
      header: i18n.t('ui.srInvoice'),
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
      header: i18n.t('ui.partySupplier'),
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
      header: i18n.t('ui.type'),
      cell: ({ row }) => <Badge tone={row.original.purchaseType === 'credit' ? 'amber' : 'green'}>{row.original.purchaseType.toUpperCase()}</Badge>,
    },
    { id: 'net', header: i18n.t('ui.net'), cell: ({ row }) => formatCurrency(row.original.netAmountPaise) },
    { id: 'gst', header: 'GST', cell: ({ row }) => formatCurrency(row.original.gstAmountPaise) },
    { id: 'gross', header: i18n.t('ui.grossAmount'), cell: ({ row }) => <span className="font-bold text-navy-900">{formatCurrency(row.original.grossAmountPaise)}</span> },
    { id: 'status', header: i18n.t('ui.approval'), cell: ({ row }) => <StatusBadge status={row.original.approvalStatus} /> },
    {
      id: 'actions',
      header: i18n.t('app.actions'),
      cell: ({ row }) => {
        const b = row.original;
        return (
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant="outline" onClick={() => setPreviewBill(b)}><FileText className="w-3 h-3" /> {i18n.t('ui.billPrint')}</Button>
            {b.approvalStatus === 'draft' && canCreatePurchase && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => { const res = submitBazarPurchaseBill(db, b.id, actor); if (res.ok) mutateDb(() => res.db); notify(res.ok ? 'success' : 'error', res.message); }}
              >{i18n.t('ui.submitForApproval')} </Button>
            )}
            {b.approvalStatus === 'approved' && canApprovePurchase && (
              <Button
                size="sm"
                variant="danger"
                onClick={() => { const res = approveOrRejectPurchaseBill(db, b.id, 'rejected', actor, 'Rejected after approval — reversal'); if (res.ok) mutateDb(() => res.db); notify(res.ok ? 'success' : 'error', res.message); }}
              >
                <X className="w-3 h-3" /> {i18n.t('ui.rejectReverse')} </Button>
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
                  <Check className="w-3 h-3" /> {i18n.t('app.approve')} </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() =>
                    { const res = approveOrRejectPurchaseBill(db, b.id, 'rejected', actor, 'Rate mismatch'); if (res.ok) mutateDb(() => res.db); notify(res.ok ? 'success' : 'error', res.message); }
                  }
                >
                  <X className="w-3 h-3" /> {i18n.t('app.reject')} </Button>
              </>
            )}
          </div>
        );
      },
    },
  ];

  const exportCurrentTab = (asExcel: boolean) => {
    if (!canExport) {
      notify('error', exportDeniedReason);
      return;
    }
    if (tab === 'format1') {
      const headers = [
        i18n.t('ui.srNo'), i18n.t('ui.invoiceNumber'), i18n.t('app.date'), i18n.t('ui.nameOfParty'), i18n.t('ui.category'), i18n.t('ui.itemNameProduct'), i18n.t('ui.weightNos'),
        i18n.t('ui.quantity'), i18n.t('ui.schemeDiscount'), i18n.t('ui.gstAmt'), i18n.t('ui.netRate'), i18n.t('app.total'), i18n.t('ui.directExpense'), i18n.t('ui.landCost'),
        'Sale Return', i18n.t('ui.profitMarginPercent'), i18n.t('ui.wholesaleQty'), 'Wholesale Rate', 'Retail Rate', 'MRP', 'Remarks',
      ];
      const rows = format1Rows.map((r, i) => [
        i + 1, r.invoiceNumber, r.date, r.partyName, r.category, r.itemName, r.weightOrNos, r.quantity,
        fromPaise(r.schemeOrDiscountPaise), `${r.gstPercent}% (${fromPaise(r.gstAmountPaise)})`,
        fromPaise(r.netRatePaise), fromPaise(r.totalPaise), fromPaise(r.directExpensePaise),
        fromPaise(r.landCostPaise), r.saleReturnQty, `${r.profitMarginPercent}%`,
        r.wholesaleQty, fromPaise(r.wholesaleRatePaise), fromPaise(r.retailRatePaise), fromPaise(r.mrpPaise), r.remarks || '',
      ]);
      if (asExcel) exportToExcel('Format1-Goods-Inward.xls', i18n.t('ui.format1GoodsInward'), headers, rows);
      else exportToCsv('Format1-Goods-Inward.csv', headers, rows);
    } else if (tab === 'format2') {
      const headers = [
        i18n.t('ui.srNo'), i18n.t('app.date'), i18n.t('ui.invoiceNumber'), i18n.t('ui.nameOfParty'), i18n.t('ui.itemGroup'), i18n.t('ui.itemCode'), i18n.t('ui.itemProductName'),
        i18n.t('ui.quantityWeightNos'), i18n.t('ui.purchaseRate'), i18n.t('ui.schemeDiscount'), 'GST', i18n.t('ui.amountDebit'), i18n.t('ui.amountCredit'),
      ];
      const rows = format2Rows.map((r, i) => [
        i + 1, r.date, r.invoiceNumber, r.partyName, r.itemGroup, r.itemCode, r.itemName,
        r.quantityWeightOrNos, fromPaise(r.purchaseRatePaise), fromPaise(r.schemeOrDiscountPaise),
        fromPaise(r.gstPaise), fromPaise(r.amountDebitPaise), fromPaise(r.amountCreditPaise),
      ]);
      if (asExcel) exportToExcel('Format2-Goods-Purchase-Register.xls', i18n.t('ui.format2GoodsPurchase'), headers, rows);
      else exportToCsv('Format2-Goods-Purchase-Register.csv', headers, rows);
    } else {
      const headers = [
        i18n.t('ui.itemCode'), i18n.t('ui.group'), i18n.t('ui.itemName'), i18n.t('ui.sellerShgOwner'), i18n.t('ui.openingStock'), i18n.t('ui.purchaseQty'), i18n.t('ui.purchaseReturn'),
        i18n.t('ui.netPurchase'), i18n.t('ui.saleQty'), i18n.t('ui.saleReturn'), i18n.t('ui.scrapDamaged'), i18n.t('ui.adjustments'), i18n.t('ui.closingStock'),
      ];
      const rows = format3Rows.map((r) => [
        r.itemCode, r.itemGroup, r.itemName, r.sellerName, r.openingStockQty, r.purchaseQty, r.purchaseReturnQty,
        r.netPurchaseQty, r.saleQty, r.saleReturnQty, r.scrapOrDamagedQty, r.adjustmentNetQty, r.closingStockQty,
      ]);
      if (asExcel) exportToExcel('Format3-Goods-Stock-Register.xls', i18n.t('ui.format3GoodsStock'), headers, rows);
      else exportToCsv('Format3-Goods-Stock-Register.csv', headers, rows);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('bazar.purchaseAndStock')}
        subtitle={i18n.t('ui.purchaseBillsPages17ExactFormats123WithAutomc3d968')} actions={
          <div className="flex flex-wrap gap-2 no-print">
            {canCreatePurchase && (
              <>
                <Button size="sm" variant="outline" onClick={() => setSupModalOpen(true)}>+ Supplier</Button>
                <Button size="sm" onClick={openNewBill}><Plus className="w-4 h-4" /> {i18n.t('ui.newPurchaseBill')}</Button>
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
                <ArrowLeftRight className="w-4 h-4" /> {i18n.t('ui.stockAdjustmentReturnTransfer')} </Button>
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
          { id: 'stock_formats', label: i18n.t('ui.stockReportFormats13') },
        ]}
      />

      {tab === 'stock_formats' && bazar && (
        <BazarFormatsView
          mode="stock"
          canExport={canExport}
          onExportDenied={() => notify('error', exportDeniedReason)}
          bazar={orgWidePurchase ? bazar : { ...bazar, products: orgProducts, stockMovements: bazar.stockMovements.filter((m) => orgProducts.some((prod) => prod.id === m.productId)) }}
          organizationId={orgId}
          clusters={db.clusters.filter((c) => c.organizationId === orgId && (orgWidePurchase || assignedClusters.includes(c.id)))}
          shgs={db.shgs.filter((s) => s.organizationId === orgId && (orgWidePurchase || assignedShgs.includes(s.id) || assignedClusters.includes(s.clusterId)))}
          members={db.members.filter((m) => m.organizationId === orgId && (orgWidePurchase || assignedShgs.includes(m.shgId) || assignedClusters.includes(m.clusterId)))}
          fromDate={fromDate}
          toDate={toDate}
        />
      )}

      <Card className="no-print">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end">
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">{i18n.t('ui.fromDate')}</label>
            <input type="date" className={inputCls} value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">{i18n.t('ui.toDate')}</label>
            <input type="date" className={inputCls} value={toDate} onChange={(e) => setToDate(e.target.value)} />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">{i18n.t('ui.supplier')}</label>
            <select className={inputCls} value={supplierFilter} onChange={(e) => setSupplierFilter(e.target.value)}>
              <option value="">{i18n.t('ui.allSuppliers')}</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          {tab === 'format3' ? (
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">{i18n.t('ui.sellerShgOwner')}</label>
              <select className={inputCls} value={sellerFilter} onChange={(e) => setSellerFilter(e.target.value)}>
                <option value="">{i18n.t('ui.allSellersSeparatePools')}</option>
                {orgSellers.map((s) => <option key={s.id} value={s.id}>{s.shopNameEn || s.memberNameEn} ({s.shgNameEn})</option>)}
              </select>
            </div>
          ) : (
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">{i18n.t('ui.groupCategory')}</label>
              <select className={inputCls} value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
                <option value="">{i18n.t('ui.allItemGroups')}</option>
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
            <Button size="sm" variant="outline" onClick={() => window.print()}><Printer className="w-3.5 h-3.5" /> {i18n.t('ui.print')}</Button>
          </div>
        </div>
      </Card>

      {tab === 'bills' && (
        <Card
          title={i18n.t('ui.purchaseBillRegister')} subtitle={i18n.t('ui.approvalPostsToGoodsInwardFormat1PurchaseReg5b8f0e')}>
          <DataTable data={orgBills} columns={billCols} searchPlaceholder={i18n.t('ui.searchInvoiceSupplier')} />
        </Card>
      )}

      {tab === 'format1' && (
        <Card title={t('bazar.format1Title')} subtitle={i18n.t('ui.exactPdfPage3Register21Columns')}>
          <div className="overflow-x-auto border border-surface-border rounded-lg">
            <table className="w-full text-[11px] text-left whitespace-nowrap">
              <thead className="bg-surface-muted border-b border-surface-border text-navy-900">
                <tr>
                  <th className="px-2 py-2">{i18n.t('ui.sr')}</th>
                  <th className="px-2 py-2">{i18n.t('ui.invoiceNo')}</th>
                  <th className="px-2 py-2">{i18n.t('app.date')}</th>
                  <th className="px-2 py-2">{i18n.t('ui.nameOfParty')}</th>
                  <th className="px-2 py-2">{i18n.t('ui.category')}</th>
                  <th className="px-2 py-2">{i18n.t('ui.itemNameProduct')}</th>
                  <th className="px-2 py-2">{i18n.t('ui.wtNos')}</th>
                  <th className="px-2 py-2 text-right">{i18n.t('ui.qty')}</th>
                  <th className="px-2 py-2 text-right">{i18n.t('ui.schemeDisc')}</th>
                  <th className="px-2 py-2 text-right">{i18n.t('ui.gstAmt')}</th>
                  <th className="px-2 py-2 text-right">{i18n.t('ui.netRate')}</th>
                  <th className="px-2 py-2 text-right">{i18n.t('app.total')}</th>
                  <th className="px-2 py-2 text-right">{i18n.t('ui.directExp')}</th>
                  <th className="px-2 py-2 text-right">{i18n.t('ui.landCost')}</th>
                  <th className="px-2 py-2 text-right">{i18n.t('ui.saleReturn')}</th>
                  <th className="px-2 py-2 text-right">{i18n.t('ui.margin')}</th>
                  <th className="px-2 py-2 text-right">{i18n.t('ui.whlQty')}</th>
                  <th className="px-2 py-2 text-right">{i18n.t('ui.whlRate')}</th>
                  <th className="px-2 py-2 text-right">{i18n.t('ui.retRate')}</th>
                  <th className="px-2 py-2 text-right">MRP</th>
                  <th className="px-2 py-2">{i18n.t('ui.remarks')}</th>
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
          subtitle={i18n.t('ui.exactPdfPage4RegisterPartyCategoryItemWisePu5c9c96')} action={
            <select className={`${inputCls} w-52`} value={format2Mode} onChange={(e) => setFormat2Mode(e.target.value as typeof format2Mode)}>
              <option value="chronological">{i18n.t('ui.registerViewAllColumns')}</option>
              <option value="party">{i18n.t('ui.partyWisePurchaseReport')}</option>
              <option value="category">{i18n.t('ui.categoryGroupWiseReport')}</option>
              <option value="item">{i18n.t('ui.itemWisePurchaseReport')}</option>
            </select>
          }
        >
          {format2Mode === 'chronological' ? (
            <div className="overflow-x-auto border border-surface-border rounded-lg">
              <table className="w-full text-[11px] text-left whitespace-nowrap">
                <thead className="bg-surface-muted border-b border-surface-border">
                  <tr>
                    <th className="px-2 py-2">{i18n.t('ui.sr')}</th>
                    <th className="px-2 py-2">{i18n.t('app.date')}</th>
                    <th className="px-2 py-2">{i18n.t('ui.invoiceNo')}</th>
                    <th className="px-2 py-2">{i18n.t('ui.nameOfParty')}</th>
                    <th className="px-2 py-2">{i18n.t('ui.itemGroup')}</th>
                    <th className="px-2 py-2">{i18n.t('ui.itemCode')}</th>
                    <th className="px-2 py-2">{i18n.t('ui.itemProductName')}</th>
                    <th className="px-2 py-2">{i18n.t('ui.qtyWtNoscb33')}</th>
                    <th className="px-2 py-2 text-right">{i18n.t('ui.purchaseRate')}</th>
                    <th className="px-2 py-2 text-right">{i18n.t('ui.schemeDisc')}</th>
                    <th className="px-2 py-2 text-right">GST</th>
                    <th className="px-2 py-2 text-right">{i18n.t('ui.amountDebit')}</th>
                    <th className="px-2 py-2 text-right">{i18n.t('ui.amountCredit')}</th>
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
                  <th className="px-3 py-2">{i18n.t('ui.groupingKey')}</th>
                  <th className="px-3 py-2 text-right">{i18n.t('ui.totalQty')}</th>
                  <th className="px-3 py-2 text-right">{i18n.t('ui.totalGst')}</th>
                  <th className="px-3 py-2 text-right">{i18n.t('ui.purchaseDebit')}</th>
                  <th className="px-3 py-2 text-right">{i18n.t('ui.creditPayable')}</th>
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
            subtitle={i18n.t('ui.openingNetPurchasesPurchasesReturnsNetSalesS585cc0')}>
            <div className="overflow-x-auto border border-surface-border rounded-lg">
              <table className="w-full text-[11px] text-left whitespace-nowrap">
                <thead className="bg-surface-muted border-b border-surface-border">
                  <tr>
                    <th className="px-2 py-2">{i18n.t('ui.itemCode')}</th>
                    <th className="px-2 py-2">{i18n.t('ui.group')}</th>
                    <th className="px-2 py-2">{i18n.t('ui.itemName')}</th>
                    <th className="px-2 py-2">{i18n.t('ui.sellerShgInventoryPool')}</th>
                    <th className="px-2 py-2 text-right">{i18n.t('ui.aOpening')}</th>
                    <th className="px-2 py-2 text-right">{i18n.t('ui.purchase76b6')}</th>
                    <th className="px-2 py-2 text-right">{i18n.t('ui.purchRet')}</th>
                    <th className="px-2 py-2 text-right">{i18n.t('ui.bNetPurch')}</th>
                    <th className="px-2 py-2 text-right">{i18n.t('ui.salef2cd')}</th>
                    <th className="px-2 py-2 text-right">{i18n.t('ui.saleRet')}</th>
                    <th className="px-2 py-2 text-right">{i18n.t('ui.scrapDmg')}</th>
                    <th className="px-2 py-2 text-right">{i18n.t('ui.adjXfer')}</th>
                    <th className="px-2 py-2 text-right">{i18n.t('ui.dClosing')}</th>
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

          <Card title={i18n.t('ui.stockActivityLedgerPurchaseSideSaleSideScrapb48028')}>
            <div className="overflow-x-auto max-h-64 overflow-y-auto border border-surface-border rounded-lg">
              <table className="w-full text-[11px] text-left">
                <thead className="bg-surface-muted border-b border-surface-border sticky top-0">
                  <tr>
                    <th className="px-2 py-2">{i18n.t('app.date')}</th>
                    <th className="px-2 py-2">{i18n.t('ui.refBillNo')}</th>
                    <th className="px-2 py-2">{i18n.t('ui.item')}</th>
                    <th className="px-2 py-2">{i18n.t('ui.activityType')}</th>
                    <th className="px-2 py-2">{i18n.t('ui.partyNotes')}</th>
                    <th className="px-2 py-2 text-right">{i18n.t('ui.qty')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {orgMovements.map((m) => (
                    <tr key={m.id}>
                      <td className="px-2 py-1.5">{m.date}</td>
                      <td className="px-2 py-1.5 font-mono">{m.referenceNumber}</td>
                      <td className="px-2 py-1.5">{m.itemCode} — {m.itemName}</td>
                      <td className="px-2 py-1.5 capitalize">{i18n.t(`enums.${m.movementType}`, m.movementType.replace(/_/g, ' '))}</td>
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

      <Modal open={billModalOpen} onClose={() => setBillModalOpen(false)} title={i18n.t('ui.createPurchaseBillPdfPages17')} size="xl">
        <form onSubmit={handleSaveBill} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label={i18n.t('ui.partySupplierName')} required>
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
            <FormField label={i18n.t('ui.invoiceNumber')} required>
              <input className={inputCls} value={billHeader.invoiceNumber} onChange={(e) => setBillHeader({ ...billHeader, invoiceNumber: e.target.value })} required />
            </FormField>
            <FormField label={i18n.t('ui.invoiceDate')} required>
              <input type="date" className={inputCls} value={billHeader.invoiceDate} onChange={(e) => setBillHeader({ ...billHeader, invoiceDate: e.target.value })} required />
            </FormField>
            <FormField label={i18n.t('ui.gstNumber')}>
              <input className={inputCls} value={billHeader.gstNumber} onChange={(e) => setBillHeader({ ...billHeader, gstNumber: e.target.value })} />
            </FormField>
            <FormField label={i18n.t('ui.purchaseType')} required>
              <select className={inputCls} value={billHeader.purchaseType} onChange={(e) => setBillHeader({ ...billHeader, purchaseType: e.target.value as 'cash' | 'credit' })}>
                <option value="credit">{i18n.t('ui.creditPostsToSundryCreditor')}</option>
                <option value="cash">{i18n.t('ui.cashImmediateCashCredit')}</option>
              </select>
            </FormField>
          </div>

          <div className="border border-surface-border rounded-lg overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-surface-muted border-b border-surface-border">
                <tr>
                  <th className="px-2 py-2">{i18n.t('ui.catalogLink')}</th>
                  <th className="px-2 py-2">{i18n.t('ui.itemCodeName')}</th>
                  <th className="px-2 py-2 w-20">{i18n.t('ui.qty')}</th>
                  <th className="px-2 py-2 w-24">{i18n.t('ui.rate1249')}</th>
                  <th className="px-2 py-2 w-24">{i18n.t('ui.scheme')}</th>
                  <th className="px-2 py-2 w-20">{i18n.t('ui.gst028')}</th>
                  <th className="px-2 py-2 w-24">{i18n.t('ui.directExpUnit')}</th>
                  <th className="px-2 py-2 w-24 text-right">{i18n.t('app.total')}</th>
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
                          <option value="">{i18n.t('ui.customItem')}</option>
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
              <Plus className="w-3.5 h-3.5" /> {i18n.t('ui.addPurchaseItem')} </Button>

            <div className="text-xs text-right space-y-0.5 bg-surface-muted px-4 py-2 rounded-lg">
              <div>{i18n.t('ui.netAmount')} <strong>{formatCurrency(billComputedTotals.netPaise)}</strong></div>
              <div>{i18n.t('ui.gstTotal')} <strong>{formatCurrency(billComputedTotals.gstPaise)}</strong></div>
              <div className="text-sm text-navy-900">{i18n.t('ui.grossAmountece5')} <strong>{formatCurrency(billComputedTotals.grossPaise)}</strong></div>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={billHeader.submitImmediately} onChange={(e) => setBillHeader({ ...billHeader, submitImmediately: e.target.checked })} />
            <span>{i18n.t('ui.submitImmediatelyForApproval')}</span>
          </label>

          <div className="flex justify-end gap-2 pt-2 border-t border-surface-border">
            <Button type="button" variant="outline" size="sm" onClick={() => setBillModalOpen(false)}>{i18n.t('app.cancel')}</Button>
            <Button type="submit" size="sm">{i18n.t('ui.savePurchaseBill')}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(previewBill)} onClose={() => setPreviewBill(null)} title={previewBill ? i18n.t('ui.purchaseBillTitle2', { number: previewBill.invoiceNumber }) : ''} size="lg">
        {previewBill && (
          <div className="space-y-4 text-xs">
            <div className="flex justify-between items-start border-b border-surface-border pb-3">
              <div>
                <div className="text-base font-bold text-navy-900">{currentOrg?.nameEn} — PURCHASE BILL</div>
                <div className="text-slate-500">{i18n.t('ui.serialType', { serial: previewBill.serialNumber, type: previewBill.purchaseType.toUpperCase() })}</div>
              </div>
              <Button size="sm" variant="outline" className="no-print" onClick={() => window.print()}><Printer className="w-3.5 h-3.5" /> {i18n.t('app.printPdf')}</Button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-surface-muted p-2.5 rounded">
              <div><strong>{i18n.t('ui.party')}</strong> {previewBill.partyName}</div>
              <div><strong>{i18n.t('ui.invoice')}</strong> {previewBill.invoiceNumber}</div>
              <div><strong>{i18n.t('ui.date0d8d')}</strong> {previewBill.invoiceDate}</div>
              <div><strong>{i18n.t('ui.gstin')}</strong> {previewBill.gstNumber || 'N/A'}</div>
            </div>
            <table className="w-full border border-surface-border text-xs">
              <thead className="bg-surface-muted">
                <tr>
                  <th className="border px-2 py-1.5">{i18n.t('ui.sr')}</th>
                  <th className="border px-2 py-1.5">{i18n.t('ui.itemCode')}</th>
                  <th className="border px-2 py-1.5">{i18n.t('ui.group')}</th>
                  <th className="border px-2 py-1.5">{i18n.t('ui.itemName')}</th>
                  <th className="border px-2 py-1.5 text-right">{i18n.t('ui.qty')}</th>
                  <th className="border px-2 py-1.5 text-right">{i18n.t('ui.rate')}</th>
                  <th className="border px-2 py-1.5 text-right">{i18n.t('ui.scheme8274')}</th>
                  <th className="border px-2 py-1.5 text-right">{i18n.t('ui.gsta711')}</th>
                  <th className="border px-2 py-1.5 text-right">{i18n.t('app.total')}</th>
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
                <div className="flex justify-between"><span>{i18n.t('ui.netAmount')}</span><strong>{formatCurrency(previewBill.netAmountPaise)}</strong></div>
                <div className="flex justify-between"><span>{i18n.t('ui.gst')}</span><strong>{formatCurrency(previewBill.gstAmountPaise)}</strong></div>
                <div className="flex justify-between text-sm text-navy-900 border-t border-surface-border pt-1">
                  <span>{i18n.t('ui.grossAmountece5')}</span><strong>{formatCurrency(previewBill.grossAmountPaise)}</strong>
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={supModalOpen} onClose={() => setSupModalOpen(false)} title={i18n.t('ui.addBazarSupplier')} size="sm">
        <form onSubmit={handleAddSupplier} className="space-y-3">
          <FormField label={i18n.t('ui.supplierPartyName')} required><input className={inputCls} value={supName} onChange={(e) => setSupName(e.target.value)} required /></FormField>
          <FormField label={i18n.t('ui.gstNumber')}><input className={inputCls} value={supGst} onChange={(e) => setSupGst(e.target.value)} /></FormField>
          <FormField label={i18n.t('ui.mobile')}><input className={inputCls} value={supMobile} onChange={(e) => setSupMobile(e.target.value)} /></FormField>
          <FormField label={i18n.t('ui.address')}><input className={inputCls} value={supAddress} onChange={(e) => setSupAddress(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setSupModalOpen(false)}>{i18n.t('app.cancel')}</Button>
            <Button type="submit" size="sm">{i18n.t('ui.saveSupplier')}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={stockModalOpen} onClose={() => setStockModalOpen(false)} title={i18n.t('ui.recordStockAdjustmentReturnScrapTransfer')} size="md">
        <form onSubmit={handleRecordStockMovement} className="space-y-3">
          <FormField label={i18n.t('ui.sourceSellerProductPool')} required>
            <select className={inputCls} value={stockForm.productId} onChange={(e) => setStockForm({ ...stockForm, productId: e.target.value })} required>
              <option value="">-- Select Seller Product --</option>
              {orgProducts.map((p) => (
                <option key={p.id} value={p.id}>{p.itemCode} — {p.nameEn} (Avail: {deriveBazarAvailableQty(p, bazar?.stockMovements || [])} × {bazarPackLabel(p.weight, p.unit)} • {sellerNameMap.get(p.sellerId)})</option>
              ))}
            </select>
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label={i18n.t('ui.movementType')} required>
              <select className={inputCls} value={stockForm.movementType} onChange={(e) => setStockForm({ ...stockForm, movementType: e.target.value as BazarStockMovement['movementType'] })}>
                <option value="adjustment_in">{i18n.t('ui.stockAdjustmentIn')}</option>
                <option value="adjustment_out">{i18n.t('ui.stockAdjustmentOut')}</option>
                <option value="scrap">{i18n.t('ui.scrapGoodsOut')}</option>
                <option value="damaged">{i18n.t('ui.damagedGoodsOut')}</option>
                <option value="purchase_return">{i18n.t('ui.purchaseReturnToSupplierOut')}</option>
                <option value="transfer_out">{i18n.t('ui.interSellerStockTransfer')}</option>
              </select>
            </FormField>
            <FormField label={i18n.t('ui.quantity')} required>
              <input type="number" min={1} className={inputCls} value={stockForm.quantity} onChange={(e) => setStockForm({ ...stockForm, quantity: e.target.value })} required />
            </FormField>
          </div>
          {stockForm.movementType === 'transfer_out' && (
            <FormField label={i18n.t('ui.destinationSellerProductPool')} required>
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
              <FormField label={i18n.t('ui.supplierForCreditorDebitNote')}>
                <select className={inputCls} value={stockForm.supplierId} onChange={(e) => setStockForm({ ...stockForm, supplierId: e.target.value })}>
                  <option value="">-- Select Supplier --</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </FormField>
              <FormField label={i18n.t('ui.creditNoteValue')}>
                <input type="number" step="0.01" className={inputCls} value={stockForm.returnAmountRs} onChange={(e) => setStockForm({ ...stockForm, returnAmountRs: e.target.value })} />
              </FormField>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <FormField label={i18n.t('app.date')} required><input type="date" className={inputCls} value={stockForm.date} onChange={(e) => setStockForm({ ...stockForm, date: e.target.value })} required /></FormField>
            <FormField label={i18n.t('ui.referenceVoucherSlip')} required><input className={inputCls} value={stockForm.referenceNumber} onChange={(e) => setStockForm({ ...stockForm, referenceNumber: e.target.value })} required /></FormField>
          </div>
          <FormField label={i18n.t('ui.reasonNotes')}><input className={inputCls} value={stockForm.notes} onChange={(e) => setStockForm({ ...stockForm, notes: e.target.value })} /></FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setStockModalOpen(false)}>{i18n.t('app.cancel')}</Button>
            <Button type="submit" size="sm">{i18n.t('ui.postStockMovement')}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
