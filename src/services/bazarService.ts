// ============================================================
// Bachat Gat Bazar Service — Pure State Transitions & Validation
// Aligned 100% with bazarTypes.ts & bazarEngine.ts
// ============================================================

import {
  buildBazarPaymentVoucher,
  buildBazarPurchaseVoucher,
  buildBazarSalesVoucher,
  computePurchaseItemMetrics,
  getBazarSettingsForOrg,
} from '../domain/bazarEngine';
import type {
  BazarApproval,
  BazarAuditLog,
  BazarCreditorTransaction,
  BazarDatabaseSlice,
  BazarDemandForm,
  BazarDemandLineItem,
  BazarGoodsInward,
  BazarOrder,
  BazarOrderItem,
  BazarPayment,
  BazarProduct,
  BazarPurchaseBill,
  BazarPurchaseItem,
  BazarPurchaseRegisterRow,
  BazarSalesInvoice,
  BazarSalesReturn,
  BazarSeller,
  BazarStockMovement,
} from '../domain/bazarTypes';
import { addPaise, mulPercentPaise, subPaise, uid } from '../domain/money';
import type { DatabaseState } from '../domain/types';

export interface BazarActionActor {
  userId: string;
  userName: string;
  roleCode: string;
}

export interface BazarActionResult {
  ok: boolean;
  message: string;
  db: DatabaseState;
  entityId?: string;
}

function getBazar(db: DatabaseState): BazarDatabaseSlice {
  return (
    db.bazar || {
      settings: [],
      categories: [],
      units: [],
      sellers: [],
      products: [],
      suppliers: [],
      purchaseBills: [],
      goodsInward: [],
      purchaseRegister: [],
      stockMovements: [],
      creditorTransactions: [],
      demands: [],
      orders: [],
      salesInvoices: [],
      salesReturns: [],
      payments: [],
      approvals: [],
      auditLogs: [],
      cart: [],
      wishlistProductIds: [],
    }
  );
}

function appendAudit(
  bazar: BazarDatabaseSlice,
  params: Omit<BazarAuditLog, 'id' | 'timestamp'>
): BazarAuditLog[] {
  return [
    {
      ...params,
      id: uid('baud'),
      timestamp: new Date().toISOString(),
    },
    ...bazar.auditLogs,
  ];
}

function syncProductAvailableQty(
  products: BazarProduct[],
  movements: BazarStockMovement[],
  productId: string,
  sellerId: string
): BazarProduct[] {
  return products.map((p) => {
    if (p.id !== productId || p.sellerId !== sellerId) return p;
    const moves = movements.filter(
      (m) => m.productId === p.id && m.sellerId === sellerId && m.approvalStatus === 'approved'
    );
    let qty = p.openingStockQty;
    for (const m of moves) {
      if (
        m.movementType === 'opening' ||
        m.movementType === 'purchase' ||
        m.movementType === 'sale_return' ||
        m.movementType === 'adjustment_in' ||
        m.movementType === 'transfer_in'
      ) {
        qty += m.quantity;
      } else {
        qty -= m.quantity;
      }
    }
    return { ...p, availableQty: Math.max(0, qty), updatedAt: new Date().toISOString().slice(0, 10) };
  });
}

// ---------- SELLER ONBOARDING & APPROVAL ----------

export function registerBazarSeller(
  db: DatabaseState,
  input: {
    organizationId: string;
    memberId: string;
    shopNameEn: string;
    shopNameMr?: string;
    submitImmediately?: boolean;
  },
  actor: BazarActionActor
): BazarActionResult {
  const bazar = getBazar(db);
  const member = db.members.find((m) => m.id === input.memberId && m.organizationId === input.organizationId);
  if (!member) return { ok: false, message: 'Member not found in active organization.', db };
  const shg = db.shgs.find((s) => s.id === member.shgId && s.organizationId === input.organizationId);
  const cluster = db.clusters.find((c) => c.id === member.clusterId && c.organizationId === input.organizationId);
  if (!shg || !cluster) return { ok: false, message: 'Member SHG or Cluster record is invalid.', db };

  if (bazar.sellers.some((s) => s.organizationId === input.organizationId && s.memberId === member.id)) {
    return { ok: false, message: 'This member is already registered as a seller.', db };
  }

  const now = new Date().toISOString().slice(0, 10);
  const id = uid('bsel');
  const status: 'draft' | 'submitted' = input.submitImmediately ? 'submitted' : 'draft';
  const seller: BazarSeller = {
    id,
    organizationId: input.organizationId,
    clusterId: cluster.id,
    shgId: shg.id,
    memberId: member.id,
    memberNameEn: member.fullNameEn,
    memberNameMr: member.fullNameMr,
    shgNameEn: shg.nameEn,
    clusterNameEn: cluster.nameEn,
    mobile: member.mobile,
    address: member.address,
    shopNameEn: input.shopNameEn.trim(),
    shopNameMr: (input.shopNameMr || input.shopNameEn).trim(),
    registrationDate: now,
    approvalStatus: status,
    active: false,
    createdAt: now,
    updatedAt: now,
  };

  const approvals: BazarApproval[] = input.submitImmediately
    ? [
        {
          id: uid('bap'),
          organizationId: input.organizationId,
          entityType: 'seller_registration',
          entityId: id,
          title: `Seller Registration: ${member.fullNameEn} (${seller.shopNameEn})`,
          summary: `${shg.nameEn} • ${cluster.nameEn}`,
          requestedByUserId: actor.userId,
          requestedByName: actor.userName,
          status: 'pending',
          createdAt: now,
          updatedAt: now,
        },
        ...bazar.approvals,
      ]
    : bazar.approvals;

  const auditLogs = appendAudit(bazar, {
    organizationId: input.organizationId,
    clusterId: cluster.id,
    shgId: shg.id,
    memberId: member.id,
    actorUserId: actor.userId,
    actorName: actor.userName,
    actorRole: actor.roleCode,
    action: 'SELLER_REGISTERED',
    resource: 'bazar_sellers',
    entityId: id,
    details: `Registered seller ${seller.shopNameEn} linked to ERP member ${member.memberCode} (${status})`,
    newValue: JSON.stringify(seller),
  });

  return {
    ok: true,
    message: input.submitImmediately ? 'Seller submitted for approval.' : 'Seller saved as draft.',
    entityId: id,
    db: { ...db, bazar: { ...bazar, sellers: [...bazar.sellers, seller], approvals, auditLogs } },
  };
}

export function transitionBazarSellerStatus(
  db: DatabaseState,
  sellerId: string,
  nextStatus: 'submitted' | 'under_review' | 'approved' | 'rejected',
  actor: BazarActionActor,
  rejectionReason?: string
): BazarActionResult {
  const bazar = getBazar(db);
  const seller = bazar.sellers.find((s) => s.id === sellerId);
  if (!seller) return { ok: false, message: 'Seller not found.', db };

  const now = new Date().toISOString().slice(0, 10);
  const updated: BazarSeller = {
    ...seller,
    approvalStatus: nextStatus,
    active: nextStatus === 'approved',
    approvedByName: nextStatus === 'approved' ? actor.userName : seller.approvedByName,
    approvedAt: nextStatus === 'approved' ? now : seller.approvedAt,
    rejectionReason: nextStatus === 'rejected' ? rejectionReason : seller.rejectionReason,
    updatedAt: now,
  };

  let approvals = bazar.approvals.map((ap) =>
    ap.entityType === 'seller_registration' && ap.entityId === sellerId
      ? {
          ...ap,
          status: nextStatus === 'approved' ? ('approved' as const) : nextStatus === 'rejected' ? ('rejected' as const) : ('pending' as const),
          approvedByName: actor.userName,
          rejectionReason,
          updatedAt: now,
        }
      : ap
  );

  if (nextStatus === 'submitted' && !approvals.some((a) => a.entityType === 'seller_registration' && a.entityId === sellerId)) {
    approvals = [
      {
        id: uid('bap'),
        organizationId: seller.organizationId,
        entityType: 'seller_registration',
        entityId: sellerId,
        title: `Seller Registration: ${seller.memberNameEn} (${seller.shopNameEn || seller.shgNameEn})`,
        summary: `${seller.shgNameEn} • ${seller.clusterNameEn}`,
        requestedByUserId: actor.userId,
        requestedByName: actor.userName,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      },
      ...approvals,
    ];
  }

  const auditLogs = appendAudit(bazar, {
    organizationId: seller.organizationId,
    clusterId: seller.clusterId,
    shgId: seller.shgId,
    memberId: seller.memberId,
    actorUserId: actor.userId,
    actorName: actor.userName,
    actorRole: actor.roleCode,
    action: `SELLER_${nextStatus.toUpperCase()}`,
    resource: 'bazar_sellers',
    entityId: sellerId,
    details: `Seller ${seller.shopNameEn || seller.memberNameEn} marked ${nextStatus}${rejectionReason ? `: ${rejectionReason}` : ''}`,
    previousValue: seller.approvalStatus,
    newValue: nextStatus,
  });

  return {
    ok: true,
    message: `Seller status updated to ${nextStatus}.`,
    entityId: sellerId,
    db: {
      ...db,
      bazar: {
        ...bazar,
        sellers: bazar.sellers.map((s) => (s.id === sellerId ? updated : s)),
        approvals,
        auditLogs,
      },
    },
  };
}

// ---------- PRODUCT MASTER & APPROVAL ----------

export function createOrUpdateBazarProduct(
  db: DatabaseState,
  input: Omit<BazarProduct, 'id' | 'landedCostPaise' | 'availableQty' | 'approvalStatus' | 'createdAt' | 'updatedAt'> & {
    id?: string;
    submitForApproval?: boolean;
  },
  actor: BazarActionActor
): BazarActionResult {
  const bazar = getBazar(db);
  const seller = bazar.sellers.find((s) => s.id === input.sellerId && s.organizationId === input.organizationId);
  if (!seller) return { ok: false, message: 'Seller not found in organization.', db };
  if (input.submitForApproval && seller.approvalStatus !== 'approved') {
    return { ok: false, message: 'Only approved sellers can submit products for marketplace listing.', db };
  }

  const duplicateCode = bazar.products.some(
    (p) =>
      p.organizationId === input.organizationId &&
      p.itemCode.toLowerCase() === input.itemCode.trim().toLowerCase() &&
      p.id !== input.id
  );
  if (duplicateCode) return { ok: false, message: `Duplicate Item Code ${input.itemCode} in organization.`, db };

  const landedCostPaise = addPaise(input.purchaseRatePaise, input.directExpensePaise);
  const now = new Date().toISOString().slice(0, 10);

  if (input.id) {
    const existing = bazar.products.find((p) => p.id === input.id);
    if (!existing) return { ok: false, message: 'Product not found.', db };
    const updated: BazarProduct = {
      ...existing,
      ...input,
      landedCostPaise,
      updatedAt: now,
    };
    const auditLogs = appendAudit(bazar, {
      organizationId: input.organizationId,
      clusterId: seller.clusterId,
      shgId: seller.shgId,
      actorUserId: actor.userId,
      actorName: actor.userName,
      actorRole: actor.roleCode,
      action: 'PRODUCT_UPDATED',
      resource: 'bazar_products',
      entityId: existing.id,
      details: `Updated product ${updated.itemCode} (${updated.nameEn})`,
      previousValue: JSON.stringify({ retailRatePaise: existing.retailRatePaise, active: existing.active }),
      newValue: JSON.stringify({ retailRatePaise: updated.retailRatePaise, active: updated.active }),
    });
    return {
      ok: true,
      message: 'Product updated.',
      entityId: existing.id,
      db: {
        ...db,
        bazar: {
          ...bazar,
          products: bazar.products.map((p) => (p.id === existing.id ? updated : p)),
          auditLogs,
        },
      },
    };
  }

  const id = uid('bp');
  const status = input.submitForApproval ? 'submitted' : 'draft';
  const product: BazarProduct = {
    ...input,
    id,
    sellerId: seller.id,
    sellerMemberId: seller.memberId,
    sellerShgId: seller.shgId,
    sellerClusterId: seller.clusterId,
    landedCostPaise,
    availableQty: Math.max(0, input.openingStockQty),
    approvalStatus: status,
    createdAt: now,
    updatedAt: now,
  };

  const approvals: BazarApproval[] = input.submitForApproval
    ? [
        {
          id: uid('bap'),
          organizationId: input.organizationId,
          entityType: 'product_listing',
          entityId: id,
          title: `Product Approval: ${product.nameEn} (${product.itemCode})`,
          summary: `Seller: ${seller.shopNameEn || seller.memberNameEn} • Opening Stock: ${product.openingStockQty}`,
          requestedByUserId: actor.userId,
          requestedByName: actor.userName,
          status: 'pending',
          createdAt: now,
          updatedAt: now,
        },
        ...bazar.approvals,
      ]
    : bazar.approvals;

  const auditLogs = appendAudit(bazar, {
    organizationId: input.organizationId,
    clusterId: seller.clusterId,
    shgId: seller.shgId,
    actorUserId: actor.userId,
    actorName: actor.userName,
    actorRole: actor.roleCode,
    action: 'PRODUCT_CREATED',
    resource: 'bazar_products',
    entityId: id,
    details: `Created product ${product.itemCode} (${product.nameEn})`,
  });

  return {
    ok: true,
    message: input.submitForApproval ? 'Product submitted for approval.' : 'Product saved as draft.',
    entityId: id,
    db: { ...db, bazar: { ...bazar, products: [...bazar.products, product], approvals, auditLogs } },
  };
}

export function transitionBazarProductApproval(
  db: DatabaseState,
  productId: string,
  nextStatus: 'submitted' | 'approved' | 'rejected',
  actor: BazarActionActor,
  rejectionReason?: string
): BazarActionResult {
  const bazar = getBazar(db);
  const product = bazar.products.find((p) => p.id === productId);
  if (!product) return { ok: false, message: 'Product not found.', db };
  const seller = bazar.sellers.find((s) => s.id === product.sellerId);
  if (nextStatus === 'approved' && (!seller || seller.approvalStatus !== 'approved')) {
    return { ok: false, message: 'Seller must be approved before approving product.', db };
  }

  const now = new Date().toISOString().slice(0, 10);
  const updated: BazarProduct = {
    ...product,
    approvalStatus: nextStatus,
    active: nextStatus === 'approved' ? true : product.active,
    approvedByName: nextStatus === 'approved' ? actor.userName : product.approvedByName,
    updatedAt: now,
  };

  let approvals = bazar.approvals.map((ap) =>
    ap.entityType === 'product_listing' && ap.entityId === productId
      ? {
          ...ap,
          status: nextStatus === 'approved' ? ('approved' as const) : nextStatus === 'rejected' ? ('rejected' as const) : ('pending' as const),
          approvedByName: actor.userName,
          rejectionReason,
          updatedAt: now,
        }
      : ap
  );

  if (nextStatus === 'submitted' && !approvals.some((a) => a.entityType === 'product_listing' && a.entityId === productId)) {
    approvals = [
      {
        id: uid('bap'),
        organizationId: product.organizationId,
        entityType: 'product_listing',
        entityId: productId,
        title: `Product Approval: ${product.nameEn} (${product.itemCode})`,
        summary: `Seller: ${seller?.shopNameEn || seller?.memberNameEn || product.sellerId}`,
        requestedByUserId: actor.userId,
        requestedByName: actor.userName,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      },
      ...approvals,
    ];
  }

  const auditLogs = appendAudit(bazar, {
    organizationId: product.organizationId,
    clusterId: product.sellerClusterId,
    shgId: product.sellerShgId,
    actorUserId: actor.userId,
    actorName: actor.userName,
    actorRole: actor.roleCode,
    action: `PRODUCT_${nextStatus.toUpperCase()}`,
    resource: 'bazar_products',
    entityId: productId,
    details: `Product ${product.itemCode} marked ${nextStatus}`,
    previousValue: product.approvalStatus,
    newValue: nextStatus,
  });

  return {
    ok: true,
    message: `Product ${nextStatus}.`,
    entityId: productId,
    db: {
      ...db,
      bazar: {
        ...bazar,
        products: bazar.products.map((p) => (p.id === productId ? updated : p)),
        approvals,
        auditLogs,
      },
    },
  };
}

// ---------- GOODS DEMAND FORM (PDF PAGE 2 - NOT FOR ACCOUNTING) ----------

export function createOrUpdateDemandForm(
  db: DatabaseState,
  input: {
    id?: string;
    organizationId: string;
    clusterId: string;
    shgId: string;
    memberId?: string;
    date: string;
    deliveryDate: string;
    items: BazarDemandLineItem[];
    orderByName: string;
    checkedByName?: string;
    deliveryByName?: string;
    notes?: string;
    submitImmediately?: boolean;
  },
  actor: BazarActionActor
): BazarActionResult {
  const bazar = getBazar(db);
  const nonEmptyItems = input.items.filter((i) => i.itemName.trim().length > 0 && i.quantity > 0);
  if (nonEmptyItems.length === 0) {
    return { ok: false, message: 'Add at least one demand item with quantity > 0.', db };
  }
  const now = new Date().toISOString().slice(0, 10);
  const status: BazarDemandForm['status'] = input.submitImmediately ? 'submitted' : 'draft';
  const id = input.id || uid('bdm');
  const existing = input.id ? bazar.demands.find((d) => d.id === input.id) : undefined;
  const serialNumber = existing?.serialNumber || `DF-${input.date.slice(0, 4)}-${String(bazar.demands.length + 1).padStart(3, '0')}`;

  const form: BazarDemandForm = {
    id,
    organizationId: input.organizationId,
    clusterId: input.clusterId,
    shgId: input.shgId,
    memberId: input.memberId,
    serialNumber,
    date: input.date,
    deliveryDate: input.deliveryDate,
    items: input.items,
    orderByName: input.orderByName,
    checkedByName: input.checkedByName,
    deliveryByName: input.deliveryByName,
    status,
    notes: input.notes,
    convertedOrderId: existing?.convertedOrderId,
    createdByUserId: existing?.createdByUserId || actor.userId,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  const demands = existing
    ? bazar.demands.map((d) => (d.id === id ? form : d))
    : [form, ...bazar.demands];

  const auditLogs = appendAudit(bazar, {
    organizationId: input.organizationId,
    clusterId: input.clusterId,
    shgId: input.shgId,
    actorUserId: actor.userId,
    actorName: actor.userName,
    actorRole: actor.roleCode,
    action: existing ? 'DEMAND_UPDATED' : 'DEMAND_CREATED',
    resource: 'bazar_demands',
    entityId: id,
    details: `Goods Demand Form ${serialNumber} (${status}) — NOT FOR ACCOUNTING`,
  });

  return {
    ok: true,
    message: `Goods Demand Form ${serialNumber} saved (${status}).`,
    entityId: id,
    db: { ...db, bazar: { ...bazar, demands, auditLogs } },
  };
}

export function transitionDemandFormStatus(
  db: DatabaseState,
  demandId: string,
  nextStatus: 'submitted' | 'approved' | 'rejected',
  actor: BazarActionActor,
  reason?: string
): BazarActionResult {
  const bazar = getBazar(db);
  const demand = bazar.demands.find((d) => d.id === demandId);
  if (!demand) return { ok: false, message: 'Demand form not found.', db };

  const now = new Date().toISOString().slice(0, 10);
  const updated: BazarDemandForm = {
    ...demand,
    status: nextStatus,
    checkedByName: nextStatus === 'approved' ? demand.checkedByName || actor.userName : demand.checkedByName,
    notes: nextStatus === 'rejected' && reason ? `${demand.notes ? `${demand.notes} | ` : ''}Rejected: ${reason}` : demand.notes,
    updatedAt: now,
  };

  const auditLogs = appendAudit(bazar, {
    organizationId: demand.organizationId,
    clusterId: demand.clusterId,
    shgId: demand.shgId,
    actorUserId: actor.userId,
    actorName: actor.userName,
    actorRole: actor.roleCode,
    action: `DEMAND_${nextStatus.toUpperCase()}`,
    resource: 'bazar_demands',
    entityId: demandId,
    details: `Demand ${demand.serialNumber} marked ${nextStatus}`,
  });

  return {
    ok: true,
    message: `Demand ${demand.serialNumber} ${nextStatus}.`,
    entityId: demandId,
    db: {
      ...db,
      bazar: { ...bazar, demands: bazar.demands.map((d) => (d.id === demandId ? updated : d)), auditLogs },
    },
  };
}

export function convertApprovedDemandToOrders(
  db: DatabaseState,
  demandId: string,
  actor: BazarActionActor
): BazarActionResult {
  const bazar = getBazar(db);
  const demand = bazar.demands.find((d) => d.id === demandId);
  if (!demand) return { ok: false, message: 'Demand form not found.', db };
  if (demand.status !== 'approved') {
    return { ok: false, message: 'Only approved demands can be converted into marketplace orders.', db };
  }

  const matchedItems: Array<{ product: BazarProduct; qty: number }> = [];
  for (const row of demand.items) {
    if (!row.itemName.trim() || row.quantity <= 0) continue;
    const prod = bazar.products.find(
      (p) =>
        p.organizationId === demand.organizationId &&
        p.approvalStatus === 'approved' &&
        p.active &&
        (p.id === row.productId || p.nameEn.toLowerCase() === row.itemName.trim().toLowerCase())
    );
    if (!prod) continue;
    if (prod.availableQty < row.quantity) {
      return {
        ok: false,
        message: `Insufficient stock for ${prod.nameEn} (Available ${prod.availableQty}, Demanded ${row.quantity}).`,
        db,
      };
    }
    matchedItems.push({ product: prod, qty: row.quantity });
  }

  if (matchedItems.length === 0) {
    return { ok: false, message: 'No approved catalog products matched the demand line items.', db };
  }

  const bySeller = new Map<string, Array<{ product: BazarProduct; qty: number }>>();
  for (const entry of matchedItems) {
    const arr = bySeller.get(entry.product.sellerId) || [];
    arr.push(entry);
    bySeller.set(entry.product.sellerId, arr);
  }

  let currentDb = db;
  const createdOrderIds: string[] = [];
  const shg = db.shgs.find((s) => s.id === demand.shgId);

  for (const [sellerId, entries] of bySeller.entries()) {
    const res = createBazarOrder(
      currentDb,
      {
        organizationId: demand.organizationId,
        buyerType: demand.memberId ? 'individual_member' : 'shg',
        buyerMemberId: demand.memberId,
        buyerShgId: demand.shgId,
        buyerClusterId: demand.clusterId,
        buyerName: shg?.nameEn || demand.orderByName,
        sellerId,
        deliveryDate: demand.deliveryDate,
        deliveryAddress: shg?.address || 'SHG Office',
        paymentMode: 'bank',
        demandFormId: demand.id,
        isBulkOrder: entries.reduce((s, e) => s + e.qty, 0) >= 5,
        cartItems: entries.map((e) => ({ productId: e.product.id, quantity: e.qty })),
      },
      actor
    );
    if (!res.ok) return res;
    currentDb = res.db;
    if (res.entityId) createdOrderIds.push(res.entityId);
  }

  const nextBazar = getBazar(currentDb);
  const updatedDemand: BazarDemandForm = {
    ...demand,
    status: 'converted_to_order',
    convertedOrderId: createdOrderIds[0],
    updatedAt: new Date().toISOString().slice(0, 10),
  };

  return {
    ok: true,
    message: `Converted demand ${demand.serialNumber} into ${createdOrderIds.length} marketplace order(s).`,
    entityId: createdOrderIds[0],
    db: {
      ...currentDb,
      bazar: {
        ...nextBazar,
        demands: nextBazar.demands.map((d) => (d.id === demand.id ? updatedDemand : d)),
      },
    },
  };
}

// ---------- ORDERS, WORKFLOW & SALES INVOICING ----------

export function createBazarOrder(
  db: DatabaseState,
  input: {
    organizationId: string;
    buyerType: BazarOrder['buyerType'];
    buyerMemberId?: string;
    buyerShgId: string;
    buyerClusterId: string;
    buyerName: string;
    sellerId: string;
    deliveryDate: string;
    deliveryAddress: string;
    paymentMode: BazarOrder['paymentMode'];
    isBulkOrder?: boolean;
    demandFormId?: string;
    cartItems: Array<{ productId: string; quantity: number }>;
  },
  actor: BazarActionActor
): BazarActionResult {
  const bazar = getBazar(db);
  const seller = bazar.sellers.find((s) => s.id === input.sellerId && s.organizationId === input.organizationId);
  if (!seller || seller.approvalStatus !== 'approved') {
    return { ok: false, message: 'Selected seller is not active or approved.', db };
  }
  const settings = getBazarSettingsForOrg(bazar, input.organizationId);

  if (input.paymentMode === 'credit' && !settings.allowCreditSales) {
    return { ok: false, message: 'Credit sales are disabled by organization Bazar settings.', db };
  }

  const orderItems: BazarOrderItem[] = [];
  let subtotalPaise = 0;
  let discountPaise = 0;
  let gstPaise = 0;

  for (const ci of input.cartItems) {
    if (ci.quantity <= 0) continue;
    const prod = bazar.products.find(
      (p) =>
        p.id === ci.productId &&
        p.sellerId === seller.id &&
        p.organizationId === input.organizationId &&
        p.approvalStatus === 'approved' &&
        p.active
    );
    if (!prod) return { ok: false, message: 'One or more products are unavailable or unapproved.', db };
    if (ci.quantity > prod.availableQty) {
      return {
        ok: false,
        message: `Order exceeds available stock for ${prod.nameEn} (Available: ${prod.availableQty}).`,
        db,
      };
    }

    const useWholesale =
      settings.allowWholesaleForShgAndCluster &&
      (input.buyerType === 'shg' || input.buyerType === 'cluster' || input.isBulkOrder);
    const unitPricePaise = useWholesale ? prod.wholesaleRatePaise : prod.retailRatePaise;
    const lineGross = unitPricePaise * ci.quantity;
    const lineDisc = prod.discountPaise * ci.quantity;
    const taxable = Math.max(0, lineGross - lineDisc);
    const lineGst = mulPercentPaise(taxable, prod.gstPercent);
    const totalPaise = taxable + lineGst;

    orderItems.push({
      id: uid('boi'),
      productId: prod.id,
      itemCode: prod.itemCode,
      itemName: prod.nameEn,
      itemNameMr: prod.nameMr,
      categoryName: prod.categoryName || prod.groupCode,
      quantity: ci.quantity,
      fulfilledQty: 0,
      weight: prod.weight,
      unit: prod.unit,
      unitPricePaise,
      discountPaise: lineDisc,
      gstPercent: prod.gstPercent,
      gstPaise: lineGst,
      totalPaise,
    });
    subtotalPaise += lineGross;
    discountPaise += lineDisc;
    gstPaise += lineGst;
  }

  if (orderItems.length === 0) {
    return { ok: false, message: 'Cart has no valid line items.', db };
  }

  const now = new Date().toISOString().slice(0, 10);
  const id = uid('bo');
  const orderNumber = `BZO-${now.slice(0, 4)}-${String(bazar.orders.length + 1).padStart(3, '0')}`;
  const totalAmountPaise = subtotalPaise - discountPaise + gstPaise;
  const sellerDisplayName = seller.shopNameEn || seller.memberNameEn;

  const order: BazarOrder = {
    id,
    orderNumber,
    orderDate: now,
    buyerType: input.buyerType,
    buyerMemberId: input.buyerMemberId,
    buyerShgId: input.buyerShgId,
    buyerClusterId: input.buyerClusterId,
    buyerOrganizationId: input.organizationId,
    buyerName: input.buyerName,
    sellerMemberId: seller.memberId,
    sellerShgId: seller.shgId,
    sellerClusterId: seller.clusterId,
    sellerId: seller.id,
    sellerName: sellerDisplayName,
    isBulkOrder: Boolean(input.isBulkOrder),
    demandFormId: input.demandFormId,
    items: orderItems,
    subtotalPaise,
    discountPaise,
    gstPaise,
    totalAmountPaise,
    deliveryDate: input.deliveryDate,
    deliveryAddress: input.deliveryAddress,
    paymentMode: input.paymentMode,
    paymentStatus: 'pending',
    paidAmountPaise: 0,
    orderStatus: 'order_submitted',
    createdByUserId: actor.userId,
    createdAt: now,
    updatedAt: now,
  };

  let approvals = bazar.approvals;
  if (order.isBulkOrder) {
    approvals = [
      {
        id: uid('bap'),
        organizationId: input.organizationId,
        entityType: 'bulk_order',
        entityId: id,
        title: `Bulk Order ${orderNumber} (${input.buyerName})`,
        summary: `Seller: ${sellerDisplayName} • ${orderItems.length} item(s)`,
        amountPaise: totalAmountPaise,
        requestedByUserId: actor.userId,
        requestedByName: actor.userName,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      },
      ...approvals,
    ];
  }

  const auditLogs = appendAudit(bazar, {
    organizationId: input.organizationId,
    clusterId: seller.clusterId,
    shgId: seller.shgId,
    actorUserId: actor.userId,
    actorName: actor.userName,
    actorRole: actor.roleCode,
    action: 'ORDER_SUBMITTED',
    resource: 'bazar_orders',
    entityId: id,
    details: `Order ${orderNumber} placed by ${input.buyerName} with ${sellerDisplayName} for ${totalAmountPaise} paise`,
  });

  return {
    ok: true,
    message: `Order ${orderNumber} submitted to seller ${sellerDisplayName}.`,
    entityId: id,
    db: { ...db, bazar: { ...bazar, orders: [order, ...bazar.orders], approvals, auditLogs } },
  };
}

export function transitionBazarOrderStatus(
  db: DatabaseState,
  orderId: string,
  nextStatus: BazarOrder['orderStatus'],
  actor: BazarActionActor,
  options?: {
    rejectionReason?: string;
    fulfilledQtyByItemId?: Record<string, number>;
  }
): BazarActionResult {
  const bazar = getBazar(db);
  const order = bazar.orders.find((o) => o.id === orderId);
  if (!order) return { ok: false, message: 'Order not found.', db };

  const now = new Date().toISOString().slice(0, 10);
  let products = [...bazar.products];
  const stockMovements = [...bazar.stockMovements];
  let salesInvoices = [...bazar.salesInvoices];
  let transactions = [...db.transactions];
  let items = order.items;

  if (options?.fulfilledQtyByItemId) {
    items = items.map((it) => {
      const fQty = options.fulfilledQtyByItemId![it.id] ?? it.quantity;
      return { ...it, fulfilledQty: Math.min(it.quantity, Math.max(0, fQty)) };
    });
  } else if (nextStatus === 'accepted' || nextStatus === 'confirmed') {
    items = items.map((it) => ({ ...it, fulfilledQty: it.fulfilledQty > 0 ? it.fulfilledQty : it.quantity }));
  }

  const needsStockDeduction =
    nextStatus === 'accepted' ||
    nextStatus === 'confirmed' ||
    nextStatus === 'partially_fulfilled' ||
    nextStatus === 'dispatched' ||
    nextStatus === 'delivered' ||
    nextStatus === 'completed';

  const alreadyDeducted = stockMovements.some(
    (m) => m.referenceNumber === order.orderNumber && m.movementType === 'sale'
  );

  if (needsStockDeduction && !alreadyDeducted) {
    for (const item of items) {
      const qtyToSell = item.fulfilledQty || item.quantity;
      if (qtyToSell <= 0) continue;
      const prod = products.find((p) => p.id === item.productId && p.sellerId === order.sellerId);
      if (!prod) return { ok: false, message: `Product ${item.itemName} not found for seller.`, db };
      if (prod.availableQty < qtyToSell) {
        return {
          ok: false,
          message: `Cannot accept order: insufficient stock for ${prod.nameEn} (Available: ${prod.availableQty}, Required: ${qtyToSell}).`,
          db,
        };
      }
      stockMovements.push({
        id: uid('bsm'),
        organizationId: order.buyerOrganizationId,
        clusterId: order.sellerClusterId,
        shgId: order.sellerShgId,
        sellerId: order.sellerId,
        productId: prod.id,
        itemCode: prod.itemCode,
        itemGroup: prod.groupCode,
        itemName: prod.nameEn,
        movementType: 'sale',
        date: now,
        referenceNumber: order.orderNumber,
        partyName: order.buyerName,
        quantity: qtyToSell,
        weightOrNos: item.weight,
        approvalStatus: 'approved',
        createdByName: actor.userName,
        createdAt: now,
      });
      products = syncProductAvailableQty(products, stockMovements, prod.id, order.sellerId);
    }
  }

  if (nextStatus === 'cancelled' && alreadyDeducted) {
    const alreadyRestored = stockMovements.some(
      (m) => m.referenceNumber === `${order.orderNumber}-CANCEL`
    );
    if (!alreadyRestored) {
      for (const item of items) {
        const qty = item.fulfilledQty || item.quantity;
        if (qty <= 0) continue;
        const prod = products.find((p) => p.id === item.productId && p.sellerId === order.sellerId);
        if (!prod) continue;
        stockMovements.push({
          id: uid('bsm'),
          organizationId: order.buyerOrganizationId,
          clusterId: order.sellerClusterId,
          shgId: order.sellerShgId,
          sellerId: order.sellerId,
          productId: prod.id,
          itemCode: prod.itemCode,
          itemGroup: prod.groupCode,
          itemName: prod.nameEn,
          movementType: 'sale_return',
          date: now,
          referenceNumber: `${order.orderNumber}-CANCEL`,
          partyName: order.buyerName,
          quantity: qty,
          weightOrNos: item.weight,
          approvalStatus: 'approved',
          notes: 'Cancelled order stock restoration',
          createdByName: actor.userName,
          createdAt: now,
        });
        products = syncProductAvailableQty(products, stockMovements, prod.id, order.sellerId);
      }
    }
  }

  // Generate Sales Invoice once when confirmed/dispatched (never marks paid merely on delivery!)
  let salesInvoiceId = order.salesInvoiceId;
  if (
    (nextStatus === 'confirmed' || nextStatus === 'dispatched' || nextStatus === 'delivered' || nextStatus === 'completed') &&
    !salesInvoiceId
  ) {
    const settings = getBazarSettingsForOrg(bazar, order.buyerOrganizationId);
    const invItems = items
      .filter((i) => (i.fulfilledQty || i.quantity) > 0)
      .map((i) => {
        const qty = i.fulfilledQty || i.quantity;
        const unitGross = i.unitPricePaise * qty;
        const disc = Math.round((i.discountPaise / Math.max(1, i.quantity)) * qty);
        const taxable = Math.max(0, unitGross - disc);
        const gst = mulPercentPaise(taxable, i.gstPercent);
        return { ...i, quantity: qty, discountPaise: disc, gstPaise: gst, totalPaise: taxable + gst };
      });
    const invNet = invItems.reduce((s, i) => s + (i.unitPricePaise * i.quantity - i.discountPaise), 0);
    const invGst = invItems.reduce((s, i) => s + i.gstPaise, 0);
    const invGross = invNet + invGst;
    const invId = uid('bsi');
    const invoiceNumber = `BZ-INV-${now.slice(0, 4)}-${String(salesInvoices.length + 1).padStart(3, '0')}`;
    const draftInv: BazarSalesInvoice = {
      id: invId,
      organizationId: order.buyerOrganizationId,
      invoiceNumber,
      invoiceDate: now,
      orderId: order.id,
      orderNumber: order.orderNumber,
      sellerId: order.sellerId,
      sellerMemberId: order.sellerMemberId,
      sellerShgId: order.sellerShgId,
      sellerClusterId: order.sellerClusterId,
      sellerName: order.sellerName,
      buyerType: order.buyerType,
      buyerMemberId: order.buyerMemberId,
      buyerShgId: order.buyerShgId,
      buyerClusterId: order.buyerClusterId,
      buyerName: order.buyerName,
      items: invItems,
      netAmountPaise: invNet,
      discountPaise: invItems.reduce((s, i) => s + i.discountPaise, 0),
      gstAmountPaise: invGst,
      grossAmountPaise: invGross,
      paymentMode: order.paymentMode,
      paymentStatus: order.paidAmountPaise >= invGross ? 'paid' : order.paidAmountPaise > 0 ? 'partial' : 'pending',
      paidAmountPaise: order.paidAmountPaise,
      finalized: true,
      createdByUserId: actor.userId,
      createdAt: now,
    };
    const voucher = buildBazarSalesVoucher({
      organizationId: order.buyerOrganizationId,
      invoice: draftInv,
      settings,
      existingTransactions: transactions,
      actorUserId: actor.userId,
      actorName: actor.userName,
    });
    if (voucher) {
      draftInv.transactionId = voucher.id;
      transactions = [voucher, ...transactions];
    }
    salesInvoices = [draftInv, ...salesInvoices];
    salesInvoiceId = invId;
  }

  const updatedOrder: BazarOrder = {
    ...order,
    items,
    orderStatus: nextStatus,
    rejectionReason: nextStatus === 'rejected' ? options?.rejectionReason : order.rejectionReason,
    salesInvoiceId,
    updatedAt: now,
  };

  const approvals = bazar.approvals.map((ap) =>
    ap.entityType === 'bulk_order' && ap.entityId === order.id && (nextStatus === 'accepted' || nextStatus === 'confirmed' || nextStatus === 'rejected')
      ? {
          ...ap,
          status: nextStatus === 'rejected' ? ('rejected' as const) : ('approved' as const),
          approvedByName: actor.userName,
          rejectionReason: options?.rejectionReason,
          updatedAt: now,
        }
      : ap
  );

  const auditLogs = appendAudit(bazar, {
    organizationId: order.buyerOrganizationId,
    clusterId: order.sellerClusterId,
    shgId: order.sellerShgId,
    actorUserId: actor.userId,
    actorName: actor.userName,
    actorRole: actor.roleCode,
    action: `ORDER_${nextStatus.toUpperCase()}`,
    resource: 'bazar_orders',
    entityId: order.id,
    details: `Order ${order.orderNumber} updated from ${order.orderStatus} to ${nextStatus}`,
    previousValue: order.orderStatus,
    newValue: nextStatus,
  });

  return {
    ok: true,
    message: `Order ${order.orderNumber} updated to ${nextStatus.replace(/_/g, ' ')}.`,
    entityId: order.id,
    db: {
      ...db,
      transactions,
      bazar: {
        ...bazar,
        orders: bazar.orders.map((o) => (o.id === order.id ? updatedOrder : o)),
        products,
        stockMovements,
        salesInvoices,
        approvals,
        auditLogs,
      },
    },
  };
}

// ---------- PURCHASE BILLS & FORMATS 1, 2, 3, 4, 5 ----------

export function createPurchaseBill(
  db: DatabaseState,
  input: {
    id?: string;
    organizationId: string;
    clusterId?: string;
    shgId?: string;
    sellerId?: string;
    supplierId: string;
    invoiceNumber: string;
    invoiceDate: string;
    gstNumber?: string;
    purchaseType: 'cash' | 'credit';
    submitImmediately?: boolean;
    items: Array<{
      productId: string;
      itemCode: string;
      groupCode: string;
      itemName: string;
      categoryName: string;
      weightOrNos: string;
      quantity: number;
      purchaseRatePaise: number;
      discountOrSchemePaise: number;
      gstPercent: number;
      directExpensePaise: number;
      wholesaleRatePaise: number;
      retailRatePaise: number;
      mrpPaise: number;
    }>;
  },
  actor: BazarActionActor
): BazarActionResult {
  const bazar = getBazar(db);
  const supplier = bazar.suppliers.find((s) => s.id === input.supplierId && s.organizationId === input.organizationId);
  if (!supplier) return { ok: false, message: 'Supplier not found in active organization.', db };
  if (!input.invoiceNumber.trim()) return { ok: false, message: 'Invoice number is required.', db };

  const duplicateInv = bazar.purchaseBills.some(
    (b) =>
      b.organizationId === input.organizationId &&
      b.supplierId === supplier.id &&
      b.invoiceNumber.toLowerCase() === input.invoiceNumber.trim().toLowerCase() &&
      b.id !== input.id
  );
  if (duplicateInv) return { ok: false, message: `Duplicate supplier invoice number ${input.invoiceNumber}.`, db };
  if (input.items.length === 0) return { ok: false, message: 'Add at least one purchase item.', db };

  const computedItems: BazarPurchaseItem[] = input.items.map((it) => {
    const m = computePurchaseItemMetrics({
      quantity: it.quantity,
      purchaseRatePaise: it.purchaseRatePaise,
      discountOrSchemePaise: it.discountOrSchemePaise,
      gstPercent: it.gstPercent,
      directExpensePaise: it.directExpensePaise,
      wholesaleRatePaise: it.wholesaleRatePaise,
    });
    return {
      id: uid('bpi'),
      productId: it.productId,
      itemCode: it.itemCode,
      groupCode: it.groupCode,
      itemName: it.itemName,
      categoryName: it.categoryName,
      weightOrNos: it.weightOrNos,
      quantity: it.quantity,
      purchaseRatePaise: it.purchaseRatePaise,
      discountOrSchemePaise: it.discountOrSchemePaise,
      gstPercent: it.gstPercent,
      gstAmountPaise: m.gstAmountPaise,
      netAmountPaise: m.netAmountPaise,
      totalAmountPaise: m.totalAmountPaise,
      directExpensePaise: it.directExpensePaise,
      landedCostPerUnitPaise: m.landedCostPerUnitPaise,
      wholesaleRatePaise: it.wholesaleRatePaise,
      retailRatePaise: it.retailRatePaise,
      mrpPaise: it.mrpPaise,
    };
  });

  const netAmountPaise = computedItems.reduce((s, i) => s + i.netAmountPaise, 0);
  const gstAmountPaise = computedItems.reduce((s, i) => s + i.gstAmountPaise, 0);
  const grossAmountPaise = computedItems.reduce((s, i) => s + i.totalAmountPaise, 0);
  const now = new Date().toISOString().slice(0, 10);
  const existing = input.id ? bazar.purchaseBills.find((b) => b.id === input.id) : undefined;
  if (existing && existing.approvalStatus === 'approved') {
    return { ok: false, message: 'Approved purchase bills cannot be edited directly.', db };
  }

  const id = existing?.id || uid('bpb');
  const status = input.submitImmediately ? 'submitted' : 'draft';
  const bill: BazarPurchaseBill = {
    id,
    organizationId: input.organizationId,
    clusterId: input.clusterId,
    shgId: input.shgId,
    sellerId: input.sellerId,
    serialNumber: existing?.serialNumber || `PB-${input.invoiceDate.slice(0, 4)}-${String(bazar.purchaseBills.length + 1).padStart(3, '0')}`,
    supplierId: supplier.id,
    partyName: supplier.name,
    invoiceNumber: input.invoiceNumber.trim(),
    invoiceDate: input.invoiceDate,
    gstNumber: input.gstNumber || supplier.gstNumber,
    purchaseType: input.purchaseType,
    items: computedItems,
    netAmountPaise,
    gstAmountPaise,
    grossAmountPaise,
    approvalStatus: status,
    stockPosted: false,
    accountingPosted: false,
    createdByUserId: existing?.createdByUserId || actor.userId,
    createdByName: existing?.createdByName || actor.userName,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  let approvals = bazar.approvals;
  if (input.submitImmediately && !approvals.some((a) => a.entityType === 'purchase_bill' && a.entityId === id)) {
    approvals = [
      {
        id: uid('bap'),
        organizationId: input.organizationId,
        entityType: 'purchase_bill',
        entityId: id,
        title: `Purchase Bill ${bill.serialNumber} (${bill.invoiceNumber})`,
        summary: `${supplier.name} • ${bill.purchaseType.toUpperCase()}`,
        amountPaise: grossAmountPaise,
        requestedByUserId: actor.userId,
        requestedByName: actor.userName,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      },
      ...approvals,
    ];
  }

  const purchaseBills = existing
    ? bazar.purchaseBills.map((b) => (b.id === id ? bill : b))
    : [bill, ...bazar.purchaseBills];

  const auditLogs = appendAudit(bazar, {
    organizationId: input.organizationId,
    clusterId: input.clusterId,
    shgId: input.shgId,
    actorUserId: actor.userId,
    actorName: actor.userName,
    actorRole: actor.roleCode,
    action: existing ? 'PURCHASE_BILL_UPDATED' : 'PURCHASE_BILL_CREATED',
    resource: 'bazar_purchase_bills',
    entityId: id,
    details: `Purchase Bill ${bill.invoiceNumber} (${status})`,
  });

  return {
    ok: true,
    message: `Purchase Bill ${bill.invoiceNumber} saved (${status}).`,
    entityId: id,
    db: { ...db, bazar: { ...bazar, purchaseBills, approvals, auditLogs } },
  };
}

export function approveOrRejectPurchaseBill(
  db: DatabaseState,
  billId: string,
  decision: 'approved' | 'rejected',
  actor: BazarActionActor,
  rejectionReason?: string
): BazarActionResult {
  const bazar = getBazar(db);
  const bill = bazar.purchaseBills.find((b) => b.id === billId);
  if (!bill) return { ok: false, message: 'Purchase Bill not found.', db };
  const settings = getBazarSettingsForOrg(bazar, bill.organizationId);

  if (bill.createdByUserId === actor.userId && actor.roleCode !== 'platform_super_admin' && actor.roleCode !== 'org_admin') {
    return { ok: false, message: 'Maker-Checker rule: Cannot approve or reject your own Purchase Bill.', db };
  }

  const now = new Date().toISOString().slice(0, 10);
  if (decision === 'rejected') {
    const updatedBill: BazarPurchaseBill = { ...bill, approvalStatus: 'rejected', rejectionReason, updatedAt: now };
    return {
      ok: true,
      message: `Purchase Bill ${bill.invoiceNumber} rejected.`,
      entityId: billId,
      db: {
        ...db,
        bazar: {
          ...bazar,
          purchaseBills: bazar.purchaseBills.map((b) => (b.id === billId ? updatedBill : b)),
          approvals: bazar.approvals.map((a) =>
            a.entityType === 'purchase_bill' && a.entityId === billId
              ? { ...a, status: 'rejected', approvedByName: actor.userName, rejectionReason, updatedAt: now }
              : a
          ),
          auditLogs: appendAudit(bazar, {
            organizationId: bill.organizationId,
            clusterId: bill.clusterId,
            shgId: bill.shgId,
            actorUserId: actor.userId,
            actorName: actor.userName,
            actorRole: actor.roleCode,
            action: 'PURCHASE_BILL_REJECTED',
            resource: 'bazar_purchase_bills',
            entityId: billId,
            details: `Rejected Purchase Bill ${bill.invoiceNumber}: ${rejectionReason || ''}`,
          }),
        },
      },
    };
  }

  // Idempotent guard: NEVER duplicate stock or accounting entries if already posted
  let products = [...bazar.products];
  const goodsInward = [...bazar.goodsInward];
  const purchaseRegister = [...bazar.purchaseRegister];
  const stockMovements = [...bazar.stockMovements];
  const creditorTransactions = [...bazar.creditorTransactions];
  let transactions = [...db.transactions];
  let txId = bill.transactionId;

  if (!bill.stockPosted) {
    bill.items.forEach((item, idx) => {
      const m = computePurchaseItemMetrics({
        quantity: item.quantity,
        purchaseRatePaise: item.purchaseRatePaise,
        discountOrSchemePaise: item.discountOrSchemePaise,
        gstPercent: item.gstPercent,
        directExpensePaise: item.directExpensePaise,
        wholesaleRatePaise: item.wholesaleRatePaise,
      });

      const linkedProduct =
        products.find((p) => p.id === item.productId) ||
        products.find((p) => p.organizationId === bill.organizationId && p.itemCode === item.itemCode);

      const inward: BazarGoodsInward = {
        id: uid('bgi'),
        organizationId: bill.organizationId,
        clusterId: bill.clusterId,
        shgId: bill.shgId,
        sellerId: bill.sellerId || linkedProduct?.sellerId,
        purchaseBillId: bill.id,
        serialNumber: goodsInward.length + idx + 1,
        invoiceNumber: bill.invoiceNumber,
        date: bill.invoiceDate,
        partyName: bill.partyName,
        category: item.categoryName || item.groupCode,
        productId: linkedProduct?.id || item.productId,
        itemName: item.itemName,
        weightOrNos: item.weightOrNos,
        quantity: item.quantity,
        schemeOrDiscountPaise: item.discountOrSchemePaise,
        gstPercent: item.gstPercent,
        gstAmountPaise: item.gstAmountPaise,
        netRatePaise: Math.round(m.netAmountPaise / Math.max(1, item.quantity)),
        totalPaise: item.totalAmountPaise,
        directExpensePaise: item.directExpensePaise,
        landCostPaise: m.landedCostTotalPaise,
        saleReturnQty: 0,
        profitMarginPercent: m.profitMarginPercent,
        wholesaleQty: item.quantity,
        wholesaleRatePaise: item.wholesaleRatePaise,
        retailRatePaise: item.retailRatePaise,
        mrpPaise: item.mrpPaise,
        remarks: 'Auto-generated from approved Purchase Bill',
      };
      goodsInward.push(inward);

      const prRow: BazarPurchaseRegisterRow = {
        id: uid('bpr'),
        organizationId: bill.organizationId,
        purchaseBillId: bill.id,
        serialNumber: purchaseRegister.length + idx + 1,
        date: bill.invoiceDate,
        invoiceNumber: bill.invoiceNumber,
        partyName: bill.partyName,
        itemGroup: item.groupCode,
        itemCode: item.itemCode,
        productId: linkedProduct?.id || item.productId,
        itemName: item.itemName,
        quantityWeightOrNos: `${item.quantity} × ${item.weightOrNos}`,
        quantity: item.quantity,
        purchaseRatePaise: item.purchaseRatePaise,
        schemeOrDiscountPaise: item.discountOrSchemePaise,
        gstPaise: item.gstAmountPaise,
        amountDebitPaise: item.totalAmountPaise,
        amountCreditPaise: bill.purchaseType === 'credit' ? item.totalAmountPaise : 0,
        purchaseType: bill.purchaseType,
      };
      purchaseRegister.push(prRow);

      if (linkedProduct) {
        stockMovements.push({
          id: uid('bsm'),
          organizationId: bill.organizationId,
          clusterId: linkedProduct.sellerClusterId,
          shgId: linkedProduct.sellerShgId,
          sellerId: linkedProduct.sellerId,
          productId: linkedProduct.id,
          itemCode: linkedProduct.itemCode,
          itemGroup: linkedProduct.groupCode,
          itemName: linkedProduct.nameEn,
          movementType: 'purchase',
          date: bill.invoiceDate,
          referenceNumber: bill.invoiceNumber,
          partyName: bill.partyName,
          quantity: item.quantity,
          weightOrNos: item.weightOrNos,
          approvalStatus: 'approved',
          createdByName: actor.userName,
          createdAt: now,
        });
        products = syncProductAvailableQty(products, stockMovements, linkedProduct.id, linkedProduct.sellerId);
      }
    });

    if (bill.purchaseType === 'credit') {
      creditorTransactions.push({
        id: uid('bct'),
        organizationId: bill.organizationId,
        supplierId: bill.supplierId,
        partyName: bill.partyName,
        date: bill.invoiceDate,
        invoiceNumber: bill.invoiceNumber,
        txKind: 'credit_purchase',
        purchaseReturnOrCreditNote: '-',
        paymentDetails: 'Credit Purchase Invoice Approved',
        debitPaise: 0,
        creditPaise: bill.grossAmountPaise,
        purchaseBillId: bill.id,
        createdAt: now,
      });
    }
  }

  if (!bill.accountingPosted) {
    const voucher = buildBazarPurchaseVoucher({
      organizationId: bill.organizationId,
      clusterId: bill.clusterId,
      shgId: bill.shgId,
      bill,
      settings,
      existingTransactions: transactions,
      actorUserId: actor.userId,
      actorName: actor.userName,
    });
    if (voucher) {
      txId = voucher.id;
      transactions = [voucher, ...transactions];
    }
  }

  const updatedBill: BazarPurchaseBill = {
    ...bill,
    approvalStatus: 'approved',
    stockPosted: true,
    accountingPosted: true,
    transactionId: txId,
    approvedByName: actor.userName,
    approvedAt: now,
    updatedAt: now,
  };

  const approvals = bazar.approvals.map((a) =>
    a.entityType === 'purchase_bill' && a.entityId === billId
      ? { ...a, status: 'approved' as const, approvedByName: actor.userName, updatedAt: now }
      : a
  );

  const auditLogs = appendAudit(bazar, {
    organizationId: bill.organizationId,
    clusterId: bill.clusterId,
    shgId: bill.shgId,
    actorUserId: actor.userId,
    actorName: actor.userName,
    actorRole: actor.roleCode,
    action: 'PURCHASE_BILL_APPROVED',
    resource: 'bazar_purchase_bills',
    entityId: billId,
    details: `Approved Purchase Bill ${bill.invoiceNumber}; updated Formats 1-5 & ERP Ledger`,
  });

  return {
    ok: true,
    message: `Purchase Bill ${bill.invoiceNumber} approved and posted to inventory & ledger.`,
    entityId: billId,
    db: {
      ...db,
      transactions,
      bazar: {
        ...bazar,
        purchaseBills: bazar.purchaseBills.map((b) => (b.id === billId ? updatedBill : b)),
        products,
        goodsInward,
        purchaseRegister,
        stockMovements,
        creditorTransactions,
        approvals,
        auditLogs,
      },
    },
  };
}

// ---------- STOCK MOVEMENTS (PURCHASE RETURN / SCRAP / ADJUSTMENT / TRANSFER) ----------

export function recordBazarStockMovement(
  db: DatabaseState,
  input: {
    organizationId: string;
    productId: string;
    movementType: BazarStockMovement['movementType'];
    quantity: number;
    date: string;
    referenceNumber: string;
    partyName?: string;
    supplierId?: string;
    returnAmountPaise?: number;
    notes?: string;
    targetProductId?: string;
  },
  actor: BazarActionActor
): BazarActionResult {
  const bazar = getBazar(db);
  const product = bazar.products.find(
    (p) => p.id === input.productId && p.organizationId === input.organizationId
  );
  if (!product) return { ok: false, message: 'Product not found.', db };
  if (input.quantity <= 0) return { ok: false, message: 'Quantity must be positive.', db };

  const isOutbound =
    input.movementType === 'purchase_return' ||
    input.movementType === 'scrap' ||
    input.movementType === 'damaged' ||
    input.movementType === 'adjustment_out' ||
    input.movementType === 'transfer_out';

  if (isOutbound && input.quantity > product.availableQty) {
    return {
      ok: false,
      message: `Insufficient stock for ${product.nameEn} (Available: ${product.availableQty}).`,
      db,
    };
  }

  const now = new Date().toISOString().slice(0, 10);
  const mv: BazarStockMovement = {
    id: uid('bsm'),
    organizationId: input.organizationId,
    clusterId: product.sellerClusterId,
    shgId: product.sellerShgId,
    sellerId: product.sellerId,
    productId: product.id,
    itemCode: product.itemCode,
    itemGroup: product.groupCode,
    itemName: product.nameEn,
    movementType: input.movementType,
    date: input.date,
    referenceNumber: input.referenceNumber,
    partyName: input.partyName,
    quantity: input.quantity,
    weightOrNos: product.weight,
    approvalStatus: 'approved',
    notes: input.notes,
    createdByName: actor.userName,
    createdAt: now,
  };

  const stockMovements = [...bazar.stockMovements, mv];
  let products = syncProductAvailableQty(bazar.products, stockMovements, product.id, product.sellerId);
  const creditorTransactions = [...bazar.creditorTransactions];

  if (input.movementType === 'transfer_out' && input.targetProductId) {
    const targetProd = products.find((p) => p.id === input.targetProductId && p.organizationId === input.organizationId);
    if (!targetProd) return { ok: false, message: 'Target transfer product not found.', db };
    stockMovements.push({
      id: uid('bsm'),
      organizationId: input.organizationId,
      clusterId: targetProd.sellerClusterId,
      shgId: targetProd.sellerShgId,
      sellerId: targetProd.sellerId,
      productId: targetProd.id,
      itemCode: targetProd.itemCode,
      itemGroup: targetProd.groupCode,
      itemName: targetProd.nameEn,
      movementType: 'transfer_in',
      date: input.date,
      referenceNumber: input.referenceNumber,
      partyName: `Transfer from ${product.itemCode}`,
      quantity: input.quantity,
      weightOrNos: targetProd.weight,
      approvalStatus: 'approved',
      notes: input.notes,
      createdByName: actor.userName,
      createdAt: now,
    });
    products = syncProductAvailableQty(products, stockMovements, targetProd.id, targetProd.sellerId);
  }

  if (input.movementType === 'purchase_return' && input.supplierId && (input.returnAmountPaise || 0) > 0) {
    const sup = bazar.suppliers.find((s) => s.id === input.supplierId);
    if (sup) {
      creditorTransactions.push({
        id: uid('bct'),
        organizationId: input.organizationId,
        supplierId: sup.id,
        partyName: sup.name,
        date: input.date,
        invoiceNumber: input.referenceNumber,
        txKind: 'purchase_return',
        purchaseReturnOrCreditNote: `PR-${input.referenceNumber}`,
        paymentDetails: `Purchase Return (${input.quantity} ${product.unit})`,
        debitPaise: input.returnAmountPaise!,
        creditPaise: 0,
        createdAt: now,
      });
    }
  }

  const auditLogs = appendAudit(bazar, {
    organizationId: input.organizationId,
    clusterId: product.sellerClusterId,
    shgId: product.sellerShgId,
    actorUserId: actor.userId,
    actorName: actor.userName,
    actorRole: actor.roleCode,
    action: 'STOCK_MOVEMENT_POSTED',
    resource: 'bazar_stock_movements',
    entityId: mv.id,
    details: `${input.movementType} ${input.quantity} × ${product.nameEn} (${input.referenceNumber})`,
  });

  return {
    ok: true,
    message: `Stock ${input.movementType.replace(/_/g, ' ')} recorded for ${product.nameEn}.`,
    entityId: mv.id,
    db: {
      ...db,
      bazar: { ...bazar, products, stockMovements, creditorTransactions, auditLogs },
    },
  };
}

// ---------- SALES RETURNS & PAYMENTS ----------

export function createOrApproveSalesReturn(
  db: DatabaseState,
  action: {
    mode: 'create' | 'approve' | 'reject';
    returnId?: string;
    salesInvoiceId?: string;
    productId?: string;
    returnQty?: number;
    reason?: string;
    settlementType?: BazarSalesReturn['settlementType'];
  },
  actor: BazarActionActor
): BazarActionResult {
  const bazar = getBazar(db);
  const now = new Date().toISOString().slice(0, 10);

  if (action.mode === 'create') {
    const invoice = bazar.salesInvoices.find((i) => i.id === action.salesInvoiceId);
    if (!invoice) return { ok: false, message: 'Sales invoice not found.', db };
    const item = invoice.items.find((it) => it.productId === action.productId);
    if (!item || !action.returnQty || action.returnQty <= 0 || action.returnQty > item.quantity) {
      return { ok: false, message: 'Invalid return quantity.', db };
    }
    const perUnitGross = Math.round(item.totalPaise / Math.max(1, item.quantity));
    const refundAmountPaise = perUnitGross * action.returnQty;
    const id = uid('bsr');
    const returnNumber = `SR-${now.slice(0, 4)}-${String(bazar.salesReturns.length + 1).padStart(3, '0')}`;
    const sr: BazarSalesReturn = {
      id,
      organizationId: invoice.organizationId,
      returnNumber,
      salesInvoiceId: invoice.id,
      originalInvoiceNumber: invoice.invoiceNumber,
      returnDate: now,
      buyerName: invoice.buyerName,
      sellerId: invoice.sellerId,
      sellerShgId: invoice.sellerShgId,
      sellerName: invoice.sellerName,
      productId: item.productId,
      itemName: item.itemName,
      returnQuantity: action.returnQty,
      returnReason: action.reason || 'Goods return requested',
      refundAmountPaise,
      settlementType: action.settlementType || 'refund',
      approvalStatus: 'submitted',
      createdByUserId: actor.userId,
      createdAt: now,
    };

    const approval: BazarApproval = {
      id: uid('bap'),
      organizationId: invoice.organizationId,
      entityType: 'sales_return',
      entityId: id,
      title: `Sales Return ${returnNumber} (${invoice.invoiceNumber})`,
      summary: `${item.itemName} × ${action.returnQty} • Refund ₹${(refundAmountPaise / 100).toFixed(2)}`,
      amountPaise: refundAmountPaise,
      requestedByUserId: actor.userId,
      requestedByName: actor.userName,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };

    return {
      ok: true,
      message: `Sales Return ${returnNumber} submitted for approval.`,
      entityId: id,
      db: {
        ...db,
        bazar: {
          ...bazar,
          salesReturns: [sr, ...bazar.salesReturns],
          approvals: [approval, ...bazar.approvals],
          auditLogs: appendAudit(bazar, {
            organizationId: invoice.organizationId,
            actorUserId: actor.userId,
            actorName: actor.userName,
            actorRole: actor.roleCode,
            action: 'SALES_RETURN_CREATED',
            resource: 'bazar_sales_returns',
            entityId: id,
            details: `Created sales return ${returnNumber} against ${invoice.invoiceNumber}`,
          }),
        },
      },
    };
  }

  const sr = bazar.salesReturns.find((r) => r.id === action.returnId);
  if (!sr) return { ok: false, message: 'Sales return not found.', db };
  if (sr.approvalStatus === 'approved' || sr.approvalStatus === 'rejected') {
    return { ok: false, message: 'Sales return already processed.', db };
  }

  if (action.mode === 'reject') {
    return {
      ok: true,
      message: `Sales Return ${sr.returnNumber} rejected.`,
      entityId: sr.id,
      db: {
        ...db,
        bazar: {
          ...bazar,
          salesReturns: bazar.salesReturns.map((r) => (r.id === sr.id ? { ...r, approvalStatus: 'rejected' } : r)),
          approvals: bazar.approvals.map((a) =>
            a.entityType === 'sales_return' && a.entityId === sr.id
              ? { ...a, status: 'rejected', approvedByName: actor.userName, updatedAt: now }
              : a
          ),
        },
      },
    };
  }

  const prod = bazar.products.find((p) => p.id === sr.productId && p.sellerId === sr.sellerId);
  const stockMovements = [...bazar.stockMovements];
  let products = [...bazar.products];
  if (prod) {
    stockMovements.push({
      id: uid('bsm'),
      organizationId: sr.organizationId,
      clusterId: prod.sellerClusterId,
      shgId: prod.sellerShgId,
      sellerId: prod.sellerId,
      productId: prod.id,
      itemCode: prod.itemCode,
      itemGroup: prod.groupCode,
      itemName: prod.nameEn,
      movementType: 'sale_return',
      date: now,
      referenceNumber: sr.returnNumber,
      partyName: sr.buyerName,
      quantity: sr.returnQuantity,
      weightOrNos: prod.weight,
      approvalStatus: 'approved',
      notes: sr.returnReason,
      createdByName: actor.userName,
      createdAt: now,
    });
    products = syncProductAvailableQty(products, stockMovements, prod.id, prod.sellerId);
  }

  const salesInvoices = bazar.salesInvoices.map((inv) => {
    if (inv.id !== sr.salesInvoiceId) return inv;
    return {
      ...inv,
      paymentStatus: 'refunded' as const,
    };
  });

  const goodsInward = bazar.goodsInward.map((gi) =>
    gi.productId === sr.productId && gi.organizationId === sr.organizationId
      ? { ...gi, saleReturnQty: gi.saleReturnQty + sr.returnQuantity }
      : gi
  );

  return {
    ok: true,
    message: `Sales Return ${sr.returnNumber} approved; stock restored.`,
    entityId: sr.id,
    db: {
      ...db,
      bazar: {
        ...bazar,
        salesReturns: bazar.salesReturns.map((r) =>
          r.id === sr.id ? { ...r, approvalStatus: 'approved' } : r
        ),
        products,
        stockMovements,
        salesInvoices,
        goodsInward,
        approvals: bazar.approvals.map((a) =>
          a.entityType === 'sales_return' && a.entityId === sr.id
            ? { ...a, status: 'approved', approvedByName: actor.userName, updatedAt: now }
            : a
        ),
        auditLogs: appendAudit(bazar, {
          organizationId: sr.organizationId,
          actorUserId: actor.userId,
          actorName: actor.userName,
          actorRole: actor.roleCode,
          action: 'SALES_RETURN_APPROVED',
          resource: 'bazar_sales_returns',
          entityId: sr.id,
          details: `Approved sales return ${sr.returnNumber}; restored ${sr.returnQuantity} qty to ${sr.sellerName}`,
        }),
      },
    },
  };
}

export function recordBazarPayment(
  db: DatabaseState,
  input: {
    organizationId: string;
    clusterId?: string;
    shgId?: string;
    memberId?: string;
    transactionDate: string;
    direction: BazarPayment['direction'];
    invoiceNumber: string;
    salesInvoiceId?: string;
    orderId?: string;
    purchaseBillId?: string;
    supplierId?: string;
    payer: string;
    payee: string;
    amountPaise: number;
    paymentMode: BazarPayment['paymentMode'];
    referenceNumber: string;
    remarks: string;
  },
  actor: BazarActionActor
): BazarActionResult {
  if (input.amountPaise <= 0) return { ok: false, message: 'Payment amount must be greater than zero.', db };
  const bazar = getBazar(db);
  const settings = getBazarSettingsForOrg(bazar, input.organizationId);
  const now = new Date().toISOString().slice(0, 10);
  const id = uid('bpy');
  const txRef = `PAY-BZ-${now.slice(0, 4)}-${String(bazar.payments.length + 1).padStart(3, '0')}`;

  let paymentStatus: BazarPayment['paymentStatus'] = 'paid';
  let salesInvoices = [...bazar.salesInvoices];
  let orders = [...bazar.orders];
  const creditorTransactions = [...bazar.creditorTransactions];

  if (input.direction === 'customer_receipt' && input.salesInvoiceId) {
    const inv = salesInvoices.find((i) => i.id === input.salesInvoiceId);
    if (inv) {
      const nextPaid = inv.paidAmountPaise + input.amountPaise;
      const due = subPaise(inv.grossAmountPaise, nextPaid);
      paymentStatus = due <= 0 ? 'paid' : 'partial';
      salesInvoices = salesInvoices.map((i) =>
        i.id === inv.id ? { ...i, paidAmountPaise: nextPaid, paymentStatus } : i
      );
      orders = orders.map((o) =>
        o.id === inv.orderId
          ? { ...o, paidAmountPaise: nextPaid, paymentStatus, updatedAt: now }
          : o
      );
    }
  } else if (input.direction === 'customer_refund') {
    paymentStatus = 'refunded';
  } else if (input.direction === 'supplier_payment' && input.supplierId) {
    const sup = bazar.suppliers.find((s) => s.id === input.supplierId);
    if (sup) {
      creditorTransactions.push({
        id: uid('bct'),
        organizationId: input.organizationId,
        supplierId: sup.id,
        partyName: sup.name,
        date: input.transactionDate,
        invoiceNumber: input.invoiceNumber,
        txKind: 'supplier_payment',
        purchaseReturnOrCreditNote: '-',
        paymentDetails: `${input.paymentMode.toUpperCase()} ${input.referenceNumber}`,
        debitPaise: input.amountPaise,
        creditPaise: 0,
        purchaseBillId: input.purchaseBillId,
        createdAt: now,
      });
    }
  }

  const payment: BazarPayment = {
    id,
    organizationId: input.organizationId,
    clusterId: input.clusterId,
    shgId: input.shgId,
    memberId: input.memberId,
    transactionId: txRef,
    transactionDate: input.transactionDate,
    direction: input.direction,
    invoiceNumber: input.invoiceNumber,
    salesInvoiceId: input.salesInvoiceId,
    orderId: input.orderId,
    purchaseBillId: input.purchaseBillId,
    supplierId: input.supplierId,
    payer: input.payer,
    payee: input.payee,
    amountPaise: input.amountPaise,
    paymentMode: input.paymentMode,
    referenceNumber: input.referenceNumber,
    paymentStatus,
    approvalStatus: 'approved',
    remarks: input.remarks,
    createdByUserId: actor.userId,
    createdByName: actor.userName,
    createdAt: now,
  };

  let transactions = [...db.transactions];
  const voucher = buildBazarPaymentVoucher({
    organizationId: input.organizationId,
    payment,
    settings,
    existingTransactions: transactions,
    actorUserId: actor.userId,
    actorName: actor.userName,
  });
  if (voucher) {
    payment.accountingTransactionId = voucher.id;
    transactions = [voucher, ...transactions];
  }

  const auditLogs = appendAudit(bazar, {
    organizationId: input.organizationId,
    clusterId: input.clusterId,
    shgId: input.shgId,
    actorUserId: actor.userId,
    actorName: actor.userName,
    actorRole: actor.roleCode,
    action: 'PAYMENT_RECORDED',
    resource: 'bazar_payments',
    entityId: id,
    details: `${txRef} (${input.direction}) for ${input.invoiceNumber}: ${input.amountPaise} paise via ${input.paymentMode}`,
  });

  return {
    ok: true,
    message: `Payment ${txRef} recorded and posted to ledger.`,
    entityId: id,
    db: {
      ...db,
      transactions,
      bazar: {
        ...bazar,
        payments: [payment, ...bazar.payments],
        salesInvoices,
        orders,
        creditorTransactions,
        auditLogs,
      },
    },
  };
}
