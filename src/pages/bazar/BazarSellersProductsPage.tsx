import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ColumnDef } from '@tanstack/react-table';
import { Check, Edit3, PackagePlus, Plus, Store, Tag, X } from 'lucide-react';
import { bazarPackLabel, deriveBazarAvailableQty } from '../../domain/bazarEngine';
import type { BazarProduct, BazarSeller } from '../../domain/bazarTypes';
import { formatCurrency, fromPaise, toPaise, uid } from '../../domain/money';
import { useApp } from '../../services/appContext';
import {
  createOrUpdateBazarProduct,
  registerBazarSeller,
  transitionBazarProductApproval,
  transitionBazarSellerStatus,
} from '../../services/bazarService';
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

export const BazarSellersProductsPage: React.FC = () => {
  const { t } = useTranslation();
  const { db, currentOrg, currentUser, currentMembership, session, can, mutateDb, notify, language } = useApp();

  const orgId = currentOrg?.id || '';
  const bazar = db.bazar;
  const [tab, setTab] = useState<'sellers' | 'products' | 'config'>('products');

  const [sellerModalOpen, setSellerModalOpen] = useState(false);
  const [selMemberId, setSelMemberId] = useState('');
  const [selShopEn, setSelShopEn] = useState('');
  const [selShopMr, setSelShopMr] = useState('');
  const [selSubmitNow, setSelSubmitNow] = useState(true);

  const [prodModalOpen, setProdModalOpen] = useState(false);
  const [editingProd, setEditingProd] = useState<BazarProduct | null>(null);
  const [prodForm, setProdForm] = useState({
    sellerId: '',
    itemCode: '',
    nameEn: '',
    nameMr: '',
    categoryId: '',
    subcategoryName: '',
    description: '',
    unit: 'Kg',
    weight: '1 Kg',
    sku: '',
    barcode: '',
    purchaseRateRs: '100',
    directExpenseRs: '10',
    wholesaleRateRs: '130',
    retailRateRs: '150',
    mrpRs: '165',
    gstPercent: '5',
    discountRs: '0',
    openingStockQty: '25',
    minimumStockQty: '5',
    active: true,
    submitForApproval: true,
  });

  const [catNameEn, setCatNameEn] = useState('');
  const [catNameMr, setCatNameMr] = useState('');
  const [catCode, setCatCode] = useState('');
  const [catSubs, setCatSubs] = useState('');
  const [unitCode, setUnitCode] = useState('');
  const [unitNameEn, setUnitNameEn] = useState('');
  const [unitNameMr, setUnitNameMr] = useState('');

  const canView = can('bazar_seller', 'view').allowed || can('bazar_admin', 'view').allowed;
  const canApprove = can('bazar_admin', 'approve').allowed;
  const isMemberSellerOnly =
    currentMembership?.roleCodes.includes('bazar_seller') && !can('bazar_admin', 'view').allowed;
  const assignedShgs = currentMembership?.assignedShgIds || [];
  const linkedMemberId = currentMembership?.linkedMemberId;

  const roleCodes = session.activeRoleCode ? [session.activeRoleCode] : currentMembership?.roleCodes || [];
  const actor = {
    userId: currentUser?.id || 'system',
    userName: currentUser?.name || 'System',
    roleCode: roleCodes[0] || 'bazar_seller',
    roleCodes,
  };

  const orgSellers = useMemo(
    () =>
      (bazar?.sellers || []).filter(
        (s) =>
          s.organizationId === orgId &&
          (assignedShgs.length === 0 || assignedShgs.includes(s.shgId)) &&
          (!isMemberSellerOnly || !linkedMemberId || s.memberId === linkedMemberId)
      ),
    [bazar, orgId, assignedShgs, isMemberSellerOnly, linkedMemberId]
  );

  const orgCategories = useMemo(
    () => (bazar?.categories || []).filter((c) => c.organizationId === orgId),
    [bazar, orgId]
  );

  const orgUnits = useMemo(
    () => (bazar?.units || []).filter((u) => u.organizationId === orgId),
    [bazar, orgId]
  );

  const orgProducts = useMemo(
    () =>
      (bazar?.products || []).filter(
        (p) =>
          p.organizationId === orgId &&
          (assignedShgs.length === 0 || assignedShgs.includes(p.sellerShgId)) &&
          (!isMemberSellerOnly || !linkedMemberId || p.sellerMemberId === linkedMemberId)
      ),
    [bazar, orgId, assignedShgs, isMemberSellerOnly, linkedMemberId]
  );

  const eligibleMembers = useMemo(
    () =>
      db.members.filter(
        (m) =>
          m.organizationId === orgId &&
          m.status === 'active' &&
          (assignedShgs.length === 0 || assignedShgs.includes(m.shgId)) &&
          !(bazar?.sellers || []).some((s) => s.organizationId === orgId && s.memberId === m.id)
      ),
    [db.members, bazar, orgId, assignedShgs]
  );

  if (!canView) {
    return <AccessRestricted reason="You do not have permission to manage Bazar sellers or products." />;
  }

  const approvedSellers = orgSellers.filter((s) => s.approvalStatus === 'approved');

  const handleRegisterSeller = (e: React.FormEvent) => {
    e.preventDefault();
    const res = registerBazarSeller(
        db,
        {
          organizationId: orgId,
          memberId: selMemberId,
          shopNameEn: selShopEn,
          shopNameMr: selShopMr,
          submitImmediately: selSubmitNow,
        },
        actor
      );
    if (res.ok) mutateDb(() => res.db);
    notify(res.ok ? 'success' : 'error', res.message);
    if (res.ok) {
      setSellerModalOpen(false);
      setSelMemberId('');
      setSelShopEn('');
      setSelShopMr('');
    }
  };

  const openNewProductModal = () => {
    setEditingProd(null);
    setProdForm({
      sellerId: approvedSellers[0]?.id || '',
      itemCode: `ITM-${String((bazar?.products.length || 0) + 101)}`,
      nameEn: '',
      nameMr: '',
      categoryId: orgCategories[0]?.id || '',
      subcategoryName: orgCategories[0]?.subcategories[0]?.nameEn || '',
      description: '',
      unit: orgUnits[0]?.nameEn || 'Kg',
      weight: '1 Kg',
      sku: `BZ-SKU-${String((bazar?.products.length || 0) + 101)}`,
      barcode: '',
      purchaseRateRs: '100',
      directExpenseRs: '10',
      wholesaleRateRs: '130',
      retailRateRs: '150',
      mrpRs: '165',
      gstPercent: '5',
      discountRs: '0',
      openingStockQty: '25',
      minimumStockQty: '5',
      active: true,
      submitForApproval: true,
    });
    setProdModalOpen(true);
  };

  const openEditProductModal = (p: BazarProduct) => {
    setEditingProd(p);
    setProdForm({
      sellerId: p.sellerId,
      itemCode: p.itemCode,
      nameEn: p.nameEn,
      nameMr: p.nameMr,
      categoryId: p.categoryId,
      subcategoryName: p.subcategoryName,
      description: p.description,
      unit: p.unit,
      weight: p.weight,
      sku: p.sku,
      barcode: p.barcode || '',
      purchaseRateRs: String(fromPaise(p.purchaseRatePaise)),
      directExpenseRs: String(fromPaise(p.directExpensePaise)),
      wholesaleRateRs: String(fromPaise(p.wholesaleRatePaise)),
      retailRateRs: String(fromPaise(p.retailRatePaise)),
      mrpRs: String(fromPaise(p.mrpPaise)),
      gstPercent: String(p.gstPercent),
      discountRs: String(fromPaise(p.discountPaise)),
      openingStockQty: String(p.openingStockQty),
      minimumStockQty: String(p.minimumStockQty),
      active: p.active,
      submitForApproval: p.approvalStatus !== 'draft',
    });
    setProdModalOpen(true);
  };

  const handleSaveProduct = (e: React.FormEvent) => {
    e.preventDefault();
    const cat = orgCategories.find((c) => c.id === prodForm.categoryId);
    const seller = orgSellers.find((s) => s.id === prodForm.sellerId);
    if (!seller || !cat) {
      notify('error', 'Select an approved seller and product category.');
      return;
    }

    const numericFields: Array<[string, string]> = [
      ['Purchase rate', prodForm.purchaseRateRs],
      ['Direct expense', prodForm.directExpenseRs],
      ['Wholesale rate', prodForm.wholesaleRateRs],
      ['Retail rate', prodForm.retailRateRs],
      ['MRP', prodForm.mrpRs],
      ['GST percent', prodForm.gstPercent],
      ['Discount', prodForm.discountRs],
      ['Opening stock', prodForm.openingStockQty],
      ['Minimum stock', prodForm.minimumStockQty],
    ];
    const badField = numericFields.find(([, v]) => v.trim() === '' || !Number.isFinite(Number(v)));
    if (badField) {
      notify('error', `${badField[0]} must be a valid number.`);
      return;
    }
    const res = createOrUpdateBazarProduct(
        db,
        {
          id: editingProd?.id,
          organizationId: orgId,
          itemCode: prodForm.itemCode.trim(),
          nameEn: prodForm.nameEn.trim(),
          nameMr: prodForm.nameMr.trim() || prodForm.nameEn.trim(),
          groupCode: cat.groupCode,
          categoryId: cat.id,
          categoryName: cat.nameEn,
          subcategoryName: prodForm.subcategoryName.trim() || cat.subcategories[0]?.nameEn || cat.nameEn,
          description: prodForm.description.trim(),
          unit: prodForm.unit,
          weight: prodForm.weight.trim(),
          sku: prodForm.sku.trim(),
          barcode: prodForm.barcode.trim() || undefined,
          purchaseRatePaise: toPaise(Number(prodForm.purchaseRateRs)),
          directExpensePaise: toPaise(Number(prodForm.directExpenseRs)),
          wholesaleRatePaise: toPaise(Number(prodForm.wholesaleRateRs)),
          retailRatePaise: toPaise(Number(prodForm.retailRateRs)),
          mrpPaise: toPaise(Number(prodForm.mrpRs)),
          gstPercent: Number(prodForm.gstPercent),
          discountPaise: toPaise(Number(prodForm.discountRs)),
          openingStockQty: Number(prodForm.openingStockQty),
          minimumStockQty: Number(prodForm.minimumStockQty),
          sellerId: seller.id,
          sellerMemberId: seller.memberId,
          sellerShgId: seller.shgId,
          sellerClusterId: seller.clusterId,
          active: prodForm.active,
          submitForApproval: prodForm.submitForApproval,
        },
        actor
      );
    if (res.ok) mutateDb(() => res.db);
    notify(res.ok ? 'success' : 'error', res.message);
    if (res.ok) setProdModalOpen(false);
  };

  const handleAddCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!catCode.trim() || !catNameEn.trim()) { notify('error', 'Category code and name are required.'); return; }
    const now = new Date().toISOString().slice(0, 10);
    mutateDb((prev) => {
      if (!prev.bazar) return prev;
      return {
        ...prev,
        bazar: {
          ...prev.bazar,
          categories: [
            ...prev.bazar.categories,
            {
              id: uid('bcat'),
              organizationId: orgId,
              groupCode: catCode.trim().toUpperCase(),
              nameEn: catNameEn.trim(),
              nameMr: catNameMr.trim() || catNameEn.trim(),
              subcategories: catSubs
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
                .map((s) => ({ id: uid('bsub'), nameEn: s, nameMr: s })),
              active: true,
              createdAt: now,
              updatedAt: now,
            },
          ],
        },
      };
    });
    setCatCode('');
    setCatNameEn('');
    setCatNameMr('');
    setCatSubs('');
    notify('success', 'Product category added.');
  };

  const handleAddUnit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!unitCode.trim() || !unitNameEn.trim()) { notify('error', 'Unit code and name are required.'); return; }
    mutateDb((prev) => {
      if (!prev.bazar) return prev;
      return {
        ...prev,
        bazar: {
          ...prev.bazar,
          units: [
            ...prev.bazar.units,
            {
              id: uid('bu'),
              organizationId: orgId,
              code: unitCode.trim().toUpperCase(),
              nameEn: unitNameEn.trim(),
              nameMr: unitNameMr.trim() || unitNameEn.trim(),
              active: true,
            },
          ],
        },
      };
    });
    setUnitCode('');
    setUnitNameEn('');
    setUnitNameMr('');
    notify('success', 'Measurement unit added.');
  };

  const sellerCols: ColumnDef<BazarSeller, unknown>[] = [
    {
      id: 'code',
      header: 'ERP Member Ref',
      accessorFn: (s) => `${s.memberNameEn} ${s.shopNameEn || ''} ${s.shgNameEn}`,
      cell: ({ row }) => {
        const s = row.original;
        const mbr = db.members.find((m) => m.id === s.memberId);
        return <span className="font-mono text-xs">{mbr?.memberCode || s.memberId}</span>;
      },
    },
    {
      id: 'name',
      header: 'Enterprise & Member',
      accessorFn: (s) => s.shopNameEn || s.memberNameEn,
      cell: ({ row }) => {
        const s = row.original;
        return (
          <div>
            <div className="font-semibold text-navy-900">{language === 'mr' ? (s.shopNameMr || s.memberNameMr) : (s.shopNameEn || s.memberNameEn)}</div>
            <div className="text-[11px] text-slate-500">{language === 'mr' ? s.memberNameMr : s.memberNameEn} • {s.mobile}</div>
          </div>
        );
      },
    },
    {
      id: 'org',
      header: 'SHG & Cluster',
      cell: ({ row }) => {
        const s = row.original;
        return (
          <div className="text-xs">
            <div>{s.shgNameEn}</div>
            <div className="text-[11px] text-slate-500">{s.clusterNameEn}</div>
          </div>
        );
      },
    },
    { id: 'date', header: 'Reg. Date', accessorKey: 'registrationDate' },
    { id: 'status', header: 'Approval', cell: ({ row }) => <StatusBadge status={row.original.approvalStatus} /> },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => {
        const s = row.original;
        return (
          <div className="flex flex-wrap gap-1">
            {s.approvalStatus === 'draft' && (
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  { const res = transitionBazarSellerStatus(db, s.id, 'submitted', actor); if (res.ok) mutateDb(() => res.db); notify(res.ok ? 'success' : 'error', res.message); }
                }
              >
                Submit
              </Button>
            )}
            {canApprove && (s.approvalStatus === 'submitted' || s.approvalStatus === 'under_review') && (
              <>
                {s.approvalStatus === 'submitted' && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      { const res = transitionBazarSellerStatus(db, s.id, 'under_review', actor); if (res.ok) mutateDb(() => res.db); notify(res.ok ? 'success' : 'error', res.message); }
                    }
                  >
                    Review
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="success"
                  onClick={() =>
                    { const res = transitionBazarSellerStatus(db, s.id, 'approved', actor); if (res.ok) mutateDb(() => res.db); notify(res.ok ? 'success' : 'error', res.message); }
                  }
                >
                  <Check className="w-3 h-3" /> Approve
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() =>
                    { const res = transitionBazarSellerStatus(db, s.id, 'rejected', actor, 'Incomplete KYC'); if (res.ok) mutateDb(() => res.db); notify(res.ok ? 'success' : 'error', res.message); }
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

  const productCols: ColumnDef<BazarProduct, unknown>[] = [
    {
      id: 'itemCode',
      header: 'Item / Group',
      accessorFn: (p) => `${p.itemCode} ${p.nameEn} ${p.nameMr} ${p.groupCode}`,
      cell: ({ row }) => {
        const p = row.original;
        return (
          <div>
            <span className="font-mono font-semibold text-navy-900">{p.itemCode}</span>
            <div className="text-[10px] text-slate-500">{p.groupCode} • {p.sku}</div>
          </div>
        );
      },
    },
    {
      id: 'name',
      header: 'Product Name',
      accessorFn: (p) => p.nameEn,
      cell: ({ row }) => {
        const p = row.original;
        return (
          <div>
            <div className="font-semibold text-navy-900">{language === 'mr' ? p.nameMr : p.nameEn}</div>
            <div className="text-[11px] text-slate-500">{p.weight} ({p.unit}) • GST {p.gstPercent}%</div>
          </div>
        );
      },
    },
    {
      id: 'seller',
      header: 'Owner Seller',
      cell: ({ row }) => {
        const p = row.original;
        const s = orgSellers.find((sel) => sel.id === p.sellerId);
        return <span className="text-xs">{s?.shopNameEn || s?.memberNameEn || p.sellerId}</span>;
      },
    },
    {
      id: 'rates',
      header: 'Cost / Rates',
      cell: ({ row }) => {
        const p = row.original;
        return (
          <div className="text-[11px] space-y-0.5">
            <div>Landed: <strong>{formatCurrency(p.landedCostPaise)}</strong></div>
            <div>Whl: {formatCurrency(p.wholesaleRatePaise)} • Ret: {formatCurrency(p.retailRatePaise)} / {bazarPackLabel(p.weight, p.unit)}</div>
          </div>
        );
      },
    },
    {
      id: 'stock',
      header: 'Stock',
      cell: ({ row }) => {
        const p = row.original;
        const availableQty = deriveBazarAvailableQty(p, bazar?.stockMovements || []);
        return (
          <Badge tone={availableQty <= p.minimumStockQty ? 'red' : 'green'}>
            {availableQty} × {bazarPackLabel(p.weight, p.unit)} / min {p.minimumStockQty}
          </Badge>
        );
      },
    },
    { id: 'status', header: 'Approval', cell: ({ row }) => <StatusBadge status={row.original.approvalStatus} /> },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => {
        const p = row.original;
        return (
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant="outline" onClick={() => openEditProductModal(p)}>
              <Edit3 className="w-3 h-3" /> Edit
            </Button>
            {p.approvalStatus === 'draft' && (
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  { const res = transitionBazarProductApproval(db, p.id, 'submitted', actor); if (res.ok) mutateDb(() => res.db); notify(res.ok ? 'success' : 'error', res.message); }
                }
              >
                Submit
              </Button>
            )}
            {canApprove && p.approvalStatus === 'submitted' && (
              <>
                <Button
                  size="sm"
                  variant="success"
                  onClick={() =>
                    { const res = transitionBazarProductApproval(db, p.id, 'approved', actor); if (res.ok) mutateDb(() => res.db); notify(res.ok ? 'success' : 'error', res.message); }
                  }
                >
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() =>
                    { const res = transitionBazarProductApproval(db, p.id, 'rejected', actor, 'Review failed'); if (res.ok) mutateDb(() => res.db); notify(res.ok ? 'success' : 'error', res.message); }
                  }
                >
                  Reject
                </Button>
              </>
            )}
          </div>
        );
      },
    },
  ];

  const previewLandedCostRs =
    (Number(prodForm.purchaseRateRs) || 0) + (Number(prodForm.directExpenseRs) || 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('bazar.sellersAndProducts')}
        subtitle="Member Seller Onboarding linked to ERP Member Master + Configurable Product & Category Master"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => setSellerModalOpen(true)}>
              <Store className="w-4 h-4" /> Register Member Seller
            </Button>
            <Button size="sm" onClick={openNewProductModal} disabled={approvedSellers.length === 0}>
              <PackagePlus className="w-4 h-4" /> Add Product
            </Button>
          </div>
        }
      />

      <Tabs
        activeId={tab}
        onChange={(k) => setTab(k as typeof tab)}
        tabs={[
          { id: 'products', label: 'Product Master', count: orgProducts.length },
          { id: 'sellers', label: 'Member Sellers', count: orgSellers.length },
          ...(can('bazar_admin', 'view').allowed
            ? [{ id: 'config', label: 'Categories & Units', count: orgCategories.length }]
            : []),
        ]}
      />

      {tab === 'sellers' && (
        <Card title="Registered SHG Member Sellers" subtitle="Workflow: Draft → Submitted → Under Review → Approved / Rejected">
          <DataTable data={orgSellers} columns={sellerCols} searchPlaceholder="Search seller, enterprise, SHG..." />
        </Card>
      )}

      {tab === 'products' && (
        <Card title="Bazar Product Catalog Master" subtitle="Per-seller stock ownership with wholesale, retail, MRP & GST tracking">
          <DataTable data={orgProducts} columns={productCols} searchPlaceholder="Search item code, product name, group..." />
        </Card>
      )}

      {tab === 'config' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <Card title="Configurable Product Categories & Groups" subtitle="Non-hardcoded item groups for products & Format 6">
            <div className="space-y-2 mb-4">
              {orgCategories.map((c) => (
                <div key={c.id} className="p-2.5 rounded-lg border border-surface-border flex items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-mono font-bold text-navy-900">{c.groupCode}</span> — {c.nameEn} ({c.nameMr})
                    <div className="text-[11px] text-slate-500">Subcategories: {c.subcategories.map((s) => s.nameEn).join(', ') || 'None'}</div>
                  </div>
                  <Badge tone={c.active ? 'green' : 'slate'}>{c.active ? 'Active' : 'Inactive'}</Badge>
                </div>
              ))}
            </div>
            <form onSubmit={handleAddCategory} className="space-y-2.5 pt-3 border-t border-surface-border">
              <div className="text-xs font-semibold text-navy-900 flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5" /> Add Product Category
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input className={inputCls} placeholder="Code (e.g. DRY)" value={catCode} onChange={(e) => setCatCode(e.target.value)} required />
                <input className={inputCls} placeholder="Name (EN)" value={catNameEn} onChange={(e) => setCatNameEn(e.target.value)} required />
                <input className={inputCls} placeholder="नाव (MR)" value={catNameMr} onChange={(e) => setCatNameMr(e.target.value)} />
              </div>
              <div className="flex gap-2">
                <input className={inputCls} placeholder="Subcategories (comma separated)" value={catSubs} onChange={(e) => setCatSubs(e.target.value)} />
                <Button size="sm" type="submit"><Plus className="w-4 h-4" /> Add</Button>
              </div>
            </form>
          </Card>

          <Card title="Configurable Units of Measurement" subtitle="Used across Product Master, Goods Demand Form, and Registers">
            <div className="flex flex-wrap gap-2 mb-4">
              {orgUnits.map((u) => (
                <div key={u.id} className="px-3 py-1.5 rounded-lg border border-surface-border bg-surface-muted text-xs">
                  <strong>{u.code}</strong>: {u.nameEn} ({u.nameMr})
                </div>
              ))}
            </div>
            <form onSubmit={handleAddUnit} className="space-y-2.5 pt-3 border-t border-surface-border">
              <div className="text-xs font-semibold text-navy-900">Add Measurement Unit</div>
              <div className="grid grid-cols-3 gap-2">
                <input className={inputCls} placeholder="Code (e.g. TIN)" value={unitCode} onChange={(e) => setUnitCode(e.target.value)} required />
                <input className={inputCls} placeholder="Name (EN)" value={unitNameEn} onChange={(e) => setUnitNameEn(e.target.value)} required />
                <input className={inputCls} placeholder="नाव (MR)" value={unitNameMr} onChange={(e) => setUnitNameMr(e.target.value)} />
              </div>
              <Button size="sm" type="submit"><Plus className="w-4 h-4" /> Add Unit</Button>
            </form>
          </Card>
        </div>
      )}

      <Modal open={sellerModalOpen} onClose={() => setSellerModalOpen(false)} title="Register Existing ERP Member as Seller" size="md">
        <form onSubmit={handleRegisterSeller} className="space-y-3">
          <FormField label="Select Active ERP Member" required hint="No duplicate member record is created; master data stays in ERP">
            <select className={inputCls} value={selMemberId} onChange={(e) => setSelMemberId(e.target.value)} required>
              <option value="">-- Choose Registered Member --</option>
              {eligibleMembers.map((m) => (
                <option key={m.id} value={m.id}>{m.memberCode} — {m.fullNameEn} ({m.mobile})</option>
              ))}
            </select>
          </FormField>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Enterprise / Shop Name (English)" required>
              <input className={inputCls} value={selShopEn} onChange={(e) => setSelShopEn(e.target.value)} required />
            </FormField>
            <FormField label="Enterprise Name (Marathi)">
              <input className={inputCls} value={selShopMr} onChange={(e) => setSelShopMr(e.target.value)} />
            </FormField>
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={selSubmitNow} onChange={(e) => setSelSubmitNow(e.target.checked)} />
            <span>Submit immediately for Bazar Admin Approval</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setSellerModalOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm">Register Seller</Button>
          </div>
        </form>
      </Modal>

      <Modal open={prodModalOpen} onClose={() => setProdModalOpen(false)} title={editingProd ? 'Edit Product' : 'Add New Bazar Product'} size="lg">
        <form onSubmit={handleSaveProduct} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label="Approved Seller Owner" required>
              <select className={inputCls} value={prodForm.sellerId} onChange={(e) => setProdForm({ ...prodForm, sellerId: e.target.value })} required disabled={Boolean(editingProd)}>
                <option value="">-- Select Approved Seller --</option>
                {approvedSellers.map((s) => (
                  <option key={s.id} value={s.id}>{s.shopNameEn || s.memberNameEn} ({s.shgNameEn})</option>
                ))}
              </select>
            </FormField>
            <FormField label="Item Code" required><input className={inputCls} value={prodForm.itemCode} onChange={(e) => setProdForm({ ...prodForm, itemCode: e.target.value })} required /></FormField>
            <FormField label="SKU" required><input className={inputCls} value={prodForm.sku} onChange={(e) => setProdForm({ ...prodForm, sku: e.target.value })} required /></FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Item Name (English)" required><input className={inputCls} value={prodForm.nameEn} onChange={(e) => setProdForm({ ...prodForm, nameEn: e.target.value })} required /></FormField>
            <FormField label="Item Name (Marathi)"><input className={inputCls} value={prodForm.nameMr} onChange={(e) => setProdForm({ ...prodForm, nameMr: e.target.value })} /></FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <FormField label="Category & Group" required>
              <select
                className={inputCls}
                value={prodForm.categoryId}
                onChange={(e) => {
                  const c = orgCategories.find((cat) => cat.id === e.target.value);
                  setProdForm({ ...prodForm, categoryId: e.target.value, subcategoryName: c?.subcategories[0]?.nameEn || '' });
                }}
                required
              >
                {orgCategories.map((c) => <option key={c.id} value={c.id}>{c.groupCode} — {c.nameEn}</option>)}
              </select>
            </FormField>
            <FormField label="Subcategory"><input className={inputCls} value={prodForm.subcategoryName} onChange={(e) => setProdForm({ ...prodForm, subcategoryName: e.target.value })} /></FormField>
            <FormField label="Unit" required>
              <select className={inputCls} value={prodForm.unit} onChange={(e) => setProdForm({ ...prodForm, unit: e.target.value })}>
                {orgUnits.map((u) => <option key={u.id} value={u.nameEn}>{u.nameEn}</option>)}
              </select>
            </FormField>
            <FormField label="Pack Weight / Spec" required><input className={inputCls} value={prodForm.weight} onChange={(e) => setProdForm({ ...prodForm, weight: e.target.value })} required /></FormField>
          </div>

          <FormField label="Product Description"><input className={inputCls} value={prodForm.description} onChange={(e) => setProdForm({ ...prodForm, description: e.target.value })} /></FormField>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-surface-muted p-3 rounded-lg">
            <FormField label="Purchase Rate (₹)" required><input type="number" step="0.01" className={inputCls} value={prodForm.purchaseRateRs} onChange={(e) => setProdForm({ ...prodForm, purchaseRateRs: e.target.value })} required /></FormField>
            <FormField label="Direct Expense (₹)"><input type="number" step="0.01" className={inputCls} value={prodForm.directExpenseRs} onChange={(e) => setProdForm({ ...prodForm, directExpenseRs: e.target.value })} /></FormField>
            <FormField label="Landed Cost (Auto)"><div className="h-9 flex items-center px-3 rounded-lg bg-white border border-surface-border text-xs font-bold text-navy-900">₹{previewLandedCostRs.toFixed(2)}</div></FormField>
            <FormField label="GST % (0–28)"><input type="number" step="0.5" className={inputCls} value={prodForm.gstPercent} onChange={(e) => setProdForm({ ...prodForm, gstPercent: e.target.value })} /></FormField>
            <FormField label="Wholesale Rate (₹)" required><input type="number" step="0.01" className={inputCls} value={prodForm.wholesaleRateRs} onChange={(e) => setProdForm({ ...prodForm, wholesaleRateRs: e.target.value })} required /></FormField>
            <FormField label="Retail Rate (₹)" required><input type="number" step="0.01" className={inputCls} value={prodForm.retailRateRs} onChange={(e) => setProdForm({ ...prodForm, retailRateRs: e.target.value })} required /></FormField>
            <FormField label="MRP (₹)" required><input type="number" step="0.01" className={inputCls} value={prodForm.mrpRs} onChange={(e) => setProdForm({ ...prodForm, mrpRs: e.target.value })} required /></FormField>
            <FormField label="Discount / Scheme (₹)"><input type="number" step="0.01" className={inputCls} value={prodForm.discountRs} onChange={(e) => setProdForm({ ...prodForm, discountRs: e.target.value })} /></FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label="Opening Stock Qty"><input type="number" className={inputCls} value={prodForm.openingStockQty} onChange={(e) => setProdForm({ ...prodForm, openingStockQty: e.target.value })} disabled={Boolean(editingProd)} /></FormField>
            <FormField label="Minimum Stock Alert"><input type="number" className={inputCls} value={prodForm.minimumStockQty} onChange={(e) => setProdForm({ ...prodForm, minimumStockQty: e.target.value })} /></FormField>
            <FormField label="Barcode (Optional)"><input className={inputCls} value={prodForm.barcode} onChange={(e) => setProdForm({ ...prodForm, barcode: e.target.value })} /></FormField>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs pt-1">
            <label className="flex items-center gap-2"><input type="checkbox" checked={prodForm.active} onChange={(e) => setProdForm({ ...prodForm, active: e.target.checked })} /><span>Active Status</span></label>
            {!editingProd && (
              <label className="flex items-center gap-2"><input type="checkbox" checked={prodForm.submitForApproval} onChange={(e) => setProdForm({ ...prodForm, submitForApproval: e.target.checked })} /><span>Submit Immediately for Approval</span></label>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setProdModalOpen(false)}>Cancel</Button>
            <Button type="submit" size="sm">Save Product</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
