import i18n from '../i18n';
// ============================================================
// Bachat Gat Bazar Service — Pure State Transitions & Validation
// Aligned 100% with bazarTypes.ts & bazarEngine.ts
// ============================================================

import {
  buildBazarPaymentVoucher,
  buildBazarPurchaseVoucher,
  buildBazarReversalVoucher,
  buildBazarSalesReturnVoucher,
  buildBazarSalesVoucher,
  computeCreditorIndividualLedger,
  computePurchaseItemMetrics,
  deriveBazarAvailableQty,
  getBazarSettingsForOrg,
  isBazarOrgWideRole,
  isValidGstPercent,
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
  /** Active role(s) only; intersected with the stored membership in the service layer. */
  roleCodes?: string[];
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
    // Single canonical derivation, never clamped (oversell stays visible).
    return {
      ...p,
      availableQty: deriveBazarAvailableQty(p, movements),
      updatedAt: new Date().toISOString().slice(0, 10),
    };
  });
}

// ---------- Validation helpers (visible errors, no silent clamping) ----------
const fail = (db: DatabaseState, message: string): BazarActionResult => ({ ok: false, message, db });
const isPosQty = (v: number) => Number.isFinite(v) && v > 0;
const isNonNeg = (v: number) => Number.isFinite(v) && v >= 0;
const isPosPaise = (v: number) => Number.isFinite(v) && Number.isInteger(v) && v > 0;
const isNonNegPaise = (v: number) => Number.isFinite(v) && Number.isInteger(v) && v >= 0;
const rupees = (paise: number) => `₹${(paise / 100).toFixed(2)}`;

// ---------- Actor scope / authorization ----------
interface ActorScope {
  roles: string[];
  orgWide: boolean;
  platform: boolean;
  linkedMemberId?: string;
  assignedShgIds: string[];
  assignedClusterIds: string[];
  known: boolean;
}

function resolveActor(db: DatabaseState, actor: BazarActionActor, organizationId: string): ActorScope {
  const user = db.users.find((u) => u.id === actor.userId);
  const membership = db.memberships.find(
    (m) => m.userId === actor.userId && m.organizationId === organizationId && m.active
  );
  const claimed = actor.roleCodes?.length ? actor.roleCodes : [actor.roleCode];
  let roles: string[];
  if (user?.isPlatformUser) {
    roles = claimed.filter((r) => r.startsWith('platform_') || r === user.platformRoleCode);
    if (roles.length === 0 && user.platformRoleCode) roles = [user.platformRoleCode];
  } else if (membership) {
    // A caller cannot claim a role the stored membership does not hold.
    roles = claimed.filter((r) => membership.roleCodes.includes(r));
  } else {
    roles = [];
  }
  return {
    roles,
    orgWide: isBazarOrgWideRole(roles),
    platform: Boolean(user?.isPlatformUser),
    linkedMemberId: membership?.linkedMemberId,
    assignedShgIds: membership?.assignedShgIds || [],
    assignedClusterIds: membership?.assignedClusterIds || [],
    known: Boolean(membership || user?.isPlatformUser),
  };
}

const hasAnyRole = (scope: ActorScope, roles: string[]) => scope.roles.some((r) => roles.includes(r));

/** Seller-side of an order/invoice/return: the seller, their SHG/cluster reps, or org-wide. */
function isSellerSide(
  scope: ActorScope,
  rec: { sellerMemberId?: string; sellerShgId?: string; sellerClusterId?: string }
): boolean {
  if (scope.orgWide) return true;
  if (scope.linkedMemberId && rec.sellerMemberId === scope.linkedMemberId) return true;
  if (
    rec.sellerShgId &&
    scope.assignedShgIds.includes(rec.sellerShgId) &&
    hasAnyRole(scope, ['bazar_seller', 'shg_admin', 'secretary', 'accountant'])
  )
    return true;
  if (
    rec.sellerClusterId &&
    scope.assignedClusterIds.includes(rec.sellerClusterId) &&
    hasAnyRole(scope, ['cluster_admin', 'bazar_cluster_rep'])
  )
    return true;
  return false;
}

function isBuyerSide(
  scope: ActorScope,
  actor: BazarActionActor,
  rec: { buyerMemberId?: string; buyerShgId?: string; buyerClusterId?: string; createdByUserId?: string }
): boolean {
  if (scope.orgWide) return true;
  if (rec.createdByUserId && rec.createdByUserId === actor.userId) return true;
  if (scope.linkedMemberId && rec.buyerMemberId === scope.linkedMemberId) return true;
  if (
    rec.buyerShgId &&
    scope.assignedShgIds.includes(rec.buyerShgId) &&
    hasAnyRole(scope, ['bazar_shg_rep', 'shg_admin', 'secretary', 'accountant', 'bazar_buyer', 'member'])
  )
    return true;
  if (
    rec.buyerClusterId &&
    scope.assignedClusterIds.includes(rec.buyerClusterId) &&
    hasAnyRole(scope, ['cluster_admin', 'bazar_cluster_rep'])
  )
    return true;
  return false;
}

const FINANCE_ROLES = ['accountant', 'treasurer'];
const isFinance = (scope: ActorScope) => scope.orgWide || hasAnyRole(scope, FINANCE_ROLES);

function approvedReturnPaise(bazar: BazarDatabaseSlice, salesInvoiceId: string): number {
  return bazar.salesReturns
    .filter((r) => r.salesInvoiceId === salesInvoiceId && r.approvalStatus === 'approved')
    .reduce((sum, r) => sum + r.refundAmountPaise, 0);
}

function refundPaidPaise(bazar: BazarDatabaseSlice, salesInvoiceId: string): number {
  return bazar.payments
    .filter((pay) => pay.direction === 'customer_refund' && pay.salesInvoiceId === salesInvoiceId)
    .reduce((sum, pay) => sum + pay.amountPaise, 0);
}

/** Amount still collectible on an invoice after approved returns and refunds paid. */
function invoiceDuePaise(bazar: BazarDatabaseSlice, inv: BazarSalesInvoice): number {
  return (
    inv.grossAmountPaise -
    approvedReturnPaise(bazar, inv.id) -
    inv.paidAmountPaise +
    refundPaidPaise(bazar, inv.id)
  );
}

function invoicePaymentStatus(
  bazar: BazarDatabaseSlice,
  inv: BazarSalesInvoice,
  paidAmountPaise: number
): BazarSalesInvoice['paymentStatus'] {
  const due =
    inv.grossAmountPaise - approvedReturnPaise(bazar, inv.id) - paidAmountPaise + refundPaidPaise(bazar, inv.id);
  if (due <= 0) return paidAmountPaise > 0 || approvedReturnPaise(bazar, inv.id) > 0 ? 'paid' : 'pending';
  return paidAmountPaise > 0 ? 'partial' : 'pending';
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
  const scope = resolveActor(db, actor, input.organizationId);
  if (!scope.known) return fail(db, 'Not authorized: no active membership in this organization.');
  if (!input.shopNameEn.trim()) return fail(db, 'Shop name is required.');
  const member = db.members.find((m) => m.id === input.memberId && m.organizationId === input.organizationId);
  if (!member) return { ok: false, message: i18n.t('ui.svcMemberNotFoundOrg'), db };
  if (
    !scope.orgWide &&
    scope.linkedMemberId !== member.id &&
    !scope.assignedShgIds.includes(member.shgId) &&
    !scope.assignedClusterIds.includes(member.clusterId)
  ) {
    return fail(db, 'Not authorized: you can only register sellers within your own SHG/cluster scope.');
  }
  const shg = db.shgs.find((s) => s.id === member.shgId && s.organizationId === input.organizationId);
  const cluster = db.clusters.find((c) => c.id === member.clusterId && c.organizationId === input.organizationId);
  if (!shg || !cluster) return { ok: false, message: i18n.t('ui.svcMemberShgClusterInvalid'), db };

  if (bazar.sellers.some((s) => s.organizationId === input.organizationId && s.memberId === member.id)) {
    return { ok: false, message: i18n.t('ui.svcMemberAlreadySeller'), db };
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
  if (!seller) return { ok: false, message: i18n.t('ui.svcSellerNotFound'), db };
  const scope = resolveActor(db, actor, seller.organizationId);
  if (!scope.known) return fail(db, 'Not authorized: no active membership in this organization.');
  if ((nextStatus === 'approved' || nextStatus === 'rejected' || nextStatus === 'under_review') && !scope.orgWide) {
    return fail(db, 'Not authorized: only Bazar Admin/Manager can review or approve seller registrations.');
  }
  if (
    nextStatus === 'submitted' &&
    !scope.orgWide &&
    scope.linkedMemberId !== seller.memberId &&
    !scope.assignedShgIds.includes(seller.shgId)
  ) {
    return fail(db, 'Not authorized: you can only submit your own seller registration.');
  }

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
    message: i18n.t('ui.svcSellerStatusUpdated', { status: i18n.t(`status.${nextStatus}`, nextStatus) }),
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
  const scope = resolveActor(db, actor, input.organizationId);
  if (!scope.known) return fail(db, 'Not authorized: no active membership in this organization.');
  const seller = bazar.sellers.find((s) => s.id === input.sellerId && s.organizationId === input.organizationId);
  if (!seller) return { ok: false, message: i18n.t('ui.svcSellerNotFoundOrg'), db };
  if (
    !scope.orgWide &&
    scope.linkedMemberId !== seller.memberId &&
    !scope.assignedShgIds.includes(seller.shgId)
  ) {
    return fail(db, 'Not authorized: you can only manage products for your own seller account / SHG scope.');
  }
  if (!input.itemCode.trim() || !input.nameEn.trim()) return fail(db, 'Item code and product name are required.');
  if (!isPosPaise(input.purchaseRatePaise)) return fail(db, 'Purchase rate must be greater than ₹0.');
  if (!isNonNegPaise(input.directExpensePaise)) return fail(db, 'Direct expense cannot be negative.');
  if (!isPosPaise(input.wholesaleRatePaise)) return fail(db, 'Wholesale rate must be greater than ₹0.');
  if (!isPosPaise(input.retailRatePaise)) return fail(db, 'Retail rate must be greater than ₹0.');
  if (!isPosPaise(input.mrpPaise)) return fail(db, 'MRP must be greater than ₹0.');
  if (!isValidGstPercent(input.gstPercent)) return fail(db, 'GST percent must be between 0% and 28%.');
  if (!isNonNegPaise(input.discountPaise)) return fail(db, 'Discount cannot be negative.');
  if (input.discountPaise > Math.min(input.retailRatePaise, input.wholesaleRatePaise)) {
    return fail(
      db,
      `Discount ${rupees(input.discountPaise)} exceeds the selling price (wholesale ${rupees(input.wholesaleRatePaise)} / retail ${rupees(input.retailRatePaise)}). Discount is capped at the price.`
    );
  }
  if (!isNonNeg(input.openingStockQty)) return fail(db, 'Opening stock cannot be negative.');
  if (!isNonNeg(input.minimumStockQty)) return fail(db, 'Minimum stock cannot be negative.');
  if (input.submitForApproval && seller.approvalStatus !== 'approved') {
    return { ok: false, message: i18n.t('ui.svcOnlyApprovedSellers'), db };
  }

  const duplicateCode = bazar.products.some(
    (p) =>
      p.organizationId === input.organizationId &&
      p.itemCode.toLowerCase() === input.itemCode.trim().toLowerCase() &&
      p.id !== input.id
  );
  if (duplicateCode) return { ok: false, message: i18n.t('ui.svcDuplicateItemCode', { code: input.itemCode }), db };

  const landedCostPaise = addPaise(input.purchaseRatePaise, input.directExpensePaise);
  const now = new Date().toISOString().slice(0, 10);

  if (input.id) {
    const existing = bazar.products.find((p) => p.id === input.id);
    if (!existing) return { ok: false, message: i18n.t('ui.svcProductNotFound'), db };
    if (existing.sellerId !== seller.id && !scope.orgWide) {
      return fail(db, 'Not authorized: product belongs to another seller.');
    }
    const { submitForApproval: _ignored, ...productInput } = input;
    const updated: BazarProduct = {
      ...existing,
      ...productInput,
      // Opening stock and approval state are not editable through the product
      // form; availability is re-derived from opening + movements.
      openingStockQty: existing.openingStockQty,
      approvalStatus: existing.approvalStatus,
      availableQty: deriveBazarAvailableQty(existing, bazar.stockMovements),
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
      message: i18n.t('ui.svcProductUpdated'),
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
  const { submitForApproval: _submitFlag, ...newProductInput } = input;
  const product: BazarProduct = {
    ...newProductInput,
    id,
    sellerId: seller.id,
    sellerMemberId: seller.memberId,
    sellerShgId: seller.shgId,
    sellerClusterId: seller.clusterId,
    landedCostPaise,
    availableQty: input.openingStockQty,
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
  if (!product) return { ok: false, message: i18n.t('ui.svcProductNotFound'), db };
  const scope = resolveActor(db, actor, product.organizationId);
  if (!scope.known) return fail(db, 'Not authorized: no active membership in this organization.');
  if ((nextStatus === 'approved' || nextStatus === 'rejected') && !scope.orgWide) {
    return fail(db, 'Not authorized: only Bazar Admin/Manager can approve or reject product listings.');
  }
  if (
    nextStatus === 'submitted' &&
    !scope.orgWide &&
    scope.linkedMemberId !== product.sellerMemberId &&
    !scope.assignedShgIds.includes(product.sellerShgId)
  ) {
    return fail(db, 'Not authorized: you can only submit your own products.');
  }
  const seller = bazar.sellers.find((s) => s.id === product.sellerId);
  if (nextStatus === 'approved' && (!seller || seller.approvalStatus !== 'approved')) {
    return { ok: false, message: i18n.t('ui.svcSellerApproveFirst'), db };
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
    message: i18n.t('ui.svcProductStatus', { status: i18n.t(`status.${nextStatus}`, nextStatus) }),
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
  const scope = resolveActor(db, actor, input.organizationId);
  if (!scope.known) return fail(db, 'Not authorized: no active membership in this organization.');
  if (
    !scope.orgWide &&
    !scope.assignedShgIds.includes(input.shgId) &&
    !scope.assignedClusterIds.includes(input.clusterId) &&
    !(input.memberId && scope.linkedMemberId === input.memberId)
  ) {
    return fail(db, 'Not authorized: demand form is outside your SHG/cluster scope.');
  }
  const invalidRow = input.items.find(
    (i) => (i.itemName.trim().length > 0 && !isPosQty(i.quantity)) || (Number.isFinite(i.quantity) && i.quantity < 0)
  );
  if (invalidRow) {
    return fail(db, `Demand quantity for "${invalidRow.itemName || 'item'}" must be greater than 0.`);
  }
  const nonEmptyItems = input.items.filter((i) => i.itemName.trim().length > 0 && i.quantity > 0);
  if (nonEmptyItems.length === 0) {
    return { ok: false, message: i18n.t('ui.svcAddDemandItem'), db };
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
    message: i18n.t('ui.svcDemandSaved', { serial: serialNumber, status: i18n.t(`status.${status}`, status) }),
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
  if (!demand) return { ok: false, message: i18n.t('ui.svcDemandNotFound'), db };
  const scope = resolveActor(db, actor, demand.organizationId);
  const inDemandScope =
    scope.orgWide || scope.assignedShgIds.includes(demand.shgId) || scope.assignedClusterIds.includes(demand.clusterId);
  if (!scope.known || !inDemandScope) return fail(db, 'Not authorized: demand form is outside your scope.');
  if (
    (nextStatus === 'approved' || nextStatus === 'rejected') &&
    !scope.orgWide &&
    !hasAnyRole(scope, ['cluster_admin', 'bazar_cluster_rep', 'shg_admin'])
  ) {
    return fail(db, 'Not authorized: only SHG/Cluster representatives or Bazar Admin/Manager can approve demands.');
  }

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
    message: i18n.t('ui.svcDemandStatus', { serial: demand.serialNumber, status: i18n.t(`status.${nextStatus}`, nextStatus) }),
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
  if (!demand) return { ok: false, message: i18n.t('ui.svcDemandNotFound'), db };
  const scope = resolveActor(db, actor, demand.organizationId);
  if (
    !scope.known ||
    (!scope.orgWide && !scope.assignedShgIds.includes(demand.shgId) && !scope.assignedClusterIds.includes(demand.clusterId))
  ) {
    return fail(db, 'Not authorized: demand form is outside your scope.');
  }
  if (demand.status !== 'approved') {
    return { ok: false, message: i18n.t('ui.svcOnlyApprovedDemands'), db };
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
    const existingMatch = matchedItems.find((m) => m.product.id === prod.id);
    if (existingMatch) existingMatch.qty += row.quantity;
    else matchedItems.push({ product: prod, qty: row.quantity });
  }

  if (matchedItems.length === 0) {
    return { ok: false, message: i18n.t('ui.svcNoCatalogMatch'), db };
  }
  for (const entry of matchedItems) {
    const available = deriveBazarAvailableQty(entry.product, bazar.stockMovements);
    if (available < entry.qty) {
      return fail(
        db,
        `Insufficient stock for ${entry.product.nameEn} (Available ${available}, Demanded ${entry.qty}).`
      );
    }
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
    message: i18n.t('ui.svcConvertedDemand', { serial: demand.serialNumber, count: createdOrderIds.length }),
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
  const scope = resolveActor(db, actor, input.organizationId);
  if (!scope.known) return fail(db, 'Not authorized: no active membership in this organization.');
  if (hasAnyRole(scope, ['auditor'])) return fail(db, 'Not authorized: auditors are read-only.');
  // Buyer scope: members order for themselves, SHG/cluster reps for their scope.
  if (!scope.orgWide) {
    if (input.buyerType === 'individual_member') {
      if (scope.linkedMemberId && input.buyerMemberId && input.buyerMemberId !== scope.linkedMemberId) {
        return fail(db, 'Not authorized: you can only place retail orders for yourself.');
      }
    } else if (input.buyerType === 'shg') {
      if (!scope.assignedShgIds.includes(input.buyerShgId) || !hasAnyRole(scope, ['bazar_shg_rep', 'shg_admin', 'secretary', 'accountant'])) {
        return fail(db, 'Not authorized: only an SHG representative of that SHG can place SHG (wholesale) orders.');
      }
    } else if (input.buyerType === 'cluster') {
      if (!scope.assignedClusterIds.includes(input.buyerClusterId) || !hasAnyRole(scope, ['cluster_admin', 'bazar_cluster_rep'])) {
        return fail(db, 'Not authorized: only a Cluster representative of that cluster can place cluster (wholesale) orders.');
      }
    }
  }
  const seller = bazar.sellers.find((s) => s.id === input.sellerId && s.organizationId === input.organizationId);
  if (!seller || seller.approvalStatus !== 'approved') {
    return { ok: false, message: i18n.t('ui.svcSellerNotActiveApproved'), db };
  }
  const settings = getBazarSettingsForOrg(bazar, input.organizationId);

  if (input.paymentMode === 'credit' && !settings.allowCreditSales) {
    return { ok: false, message: i18n.t('ui.svcCreditSalesDisabled'), db };
  }
  if (!input.deliveryAddress.trim()) return fail(db, 'Delivery address is required.');
  if (!input.cartItems.length) return fail(db, 'Cart has no valid line items.');

  // Aggregate duplicate cart lines before any stock check so split lines
  // cannot oversell (e.g. 6 + 6 against stock of 10).
  const aggregated = new Map<string, number>();
  for (const ci of input.cartItems) {
    if (!isPosQty(ci.quantity)) {
      return fail(db, 'Every cart quantity must be greater than 0.');
    }
    aggregated.set(ci.productId, (aggregated.get(ci.productId) || 0) + ci.quantity);
  }

  // Wholesale is for eligible SHG/cluster buyers only. Ticking "bulk" as an
  // individual member never unlocks the wholesale rate.
  const useWholesale =
    settings.allowWholesaleForShgAndCluster &&
    (input.buyerType === 'shg' || input.buyerType === 'cluster');

  const orderItems: BazarOrderItem[] = [];
  let subtotalPaise = 0;
  let discountPaise = 0;
  let gstPaise = 0;

  for (const [productId, quantity] of aggregated.entries()) {
    const prod = bazar.products.find(
      (p) =>
        p.id === productId &&
        p.sellerId === seller.id &&
        p.organizationId === input.organizationId &&
        p.approvalStatus === 'approved' &&
        p.active
    );
    if (!prod) return { ok: false, message: i18n.t('ui.svcProductsUnavailable'), db };
    if (!isValidGstPercent(prod.gstPercent)) {
      return fail(db, `Product ${prod.nameEn} has an invalid GST percent (${prod.gstPercent}%). Fix the product master first.`);
    }
    const availableQty = deriveBazarAvailableQty(prod, bazar.stockMovements);
    if (quantity > availableQty) {
      return {
        ok: false,
        message: i18n.t('ui.svcOrderExceedsStock', { name: prod.nameEn, available: availableQty }),
        db,
      };
    }

    const unitPricePaise = useWholesale ? prod.wholesaleRatePaise : prod.retailRatePaise;
    if (!isPosPaise(unitPricePaise)) return fail(db, `Product ${prod.nameEn} has an invalid selling price.`);
    const lineGross = Math.round(unitPricePaise * quantity);
    // Discount is capped at the unit price so a legacy discount can never
    // produce a negative line total.
    const cappedDiscountPerUnit = Math.min(Math.max(0, prod.discountPaise), unitPricePaise);
    const lineDisc = Math.round(cappedDiscountPerUnit * quantity);
    const taxable = lineGross - lineDisc;
    const lineGst = mulPercentPaise(taxable, prod.gstPercent);
    const totalPaise = taxable + lineGst;

    orderItems.push({
      id: uid('boi'),
      productId: prod.id,
      itemCode: prod.itemCode,
      itemName: prod.nameEn,
      itemNameMr: prod.nameMr,
      categoryName: prod.categoryName || prod.groupCode,
      quantity,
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
    return { ok: false, message: i18n.t('ui.svcCartNoValidItems'), db };
  }

  const now = new Date().toISOString().slice(0, 10);
  const id = uid('bo');
  const orderNumber = `BZO-${now.slice(0, 4)}-${String(bazar.orders.length + 1).padStart(3, '0')}`;
  const totalAmountPaise = subtotalPaise - discountPaise + gstPaise;
  if (totalAmountPaise < 0) return fail(db, 'Order total cannot be negative. Check product discount/prices.');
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
    message: i18n.t('ui.svcOrderSubmittedSeller', { number: orderNumber, seller: sellerDisplayName }),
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
  if (!order) return { ok: false, message: i18n.t('ui.svcOrderNotFound'), db };

  const scope = resolveActor(db, actor, order.buyerOrganizationId);
  if (!scope.known) return fail(db, 'Not authorized: no active membership in this organization.');
  if (hasAnyRole(scope, ['auditor'])) return fail(db, 'Not authorized: auditors are read-only.');
  const sellerSide = isSellerSide(scope, order);
  const buyerSide = isBuyerSide(scope, actor, order);
  if (nextStatus === 'cancelled') {
    if (!sellerSide && !buyerSide) {
      return fail(db, 'Not authorized: only the buyer, the seller, or Bazar Admin/Manager can cancel this order.');
    }
  } else if (!sellerSide) {
    return fail(
      db,
      'Not authorized: only the seller (or their SHG/cluster representative) or Bazar Admin/Manager can fulfil this order.'
    );
  }

  const terminal: BazarOrder['orderStatus'][] = ['cancelled', 'rejected', 'completed'];
  if (terminal.includes(order.orderStatus)) {
    return fail(db, `Order ${order.orderNumber} is already ${order.orderStatus} and cannot be changed.`);
  }
  const allowed: Record<string, BazarOrder['orderStatus'][]> = {
    order_submitted: ['seller_review', 'accepted', 'partially_fulfilled', 'rejected', 'cancelled'],
    seller_review: ['accepted', 'partially_fulfilled', 'rejected', 'cancelled'],
    accepted: ['confirmed', 'partially_fulfilled', 'cancelled'],
    partially_fulfilled: ['confirmed', 'cancelled'],
    confirmed: ['processing', 'dispatched', 'delivered', 'completed'],
    processing: ['ready_for_delivery', 'dispatched', 'delivered', 'completed'],
    ready_for_delivery: ['dispatched', 'delivered', 'completed'],
    dispatched: ['delivered', 'completed'],
    delivered: ['completed'],
  };
  const existingInvoice = bazar.salesInvoices.find(
    (inv) => inv.id === order.salesInvoiceId || inv.orderId === order.id
  );
  if (nextStatus === 'cancelled' && existingInvoice) {
    return fail(
      db,
      `Cannot cancel order ${order.orderNumber}: sales invoice ${existingInvoice.invoiceNumber} has already been generated. Use a sales return / credit note instead so stock, GST and the ledger are reversed correctly.`
    );
  }
  if (!(allowed[order.orderStatus] || []).includes(nextStatus)) {
    return fail(db, `Order ${order.orderNumber} cannot move from ${order.orderStatus} to ${nextStatus}.`);
  }

  if (nextStatus === 'cancelled' && order.paidAmountPaise > 0) {
    return fail(db, `Cannot cancel order ${order.orderNumber}: ${rupees(order.paidAmountPaise)} has already been paid. Refund it first.`);
  }
  if (nextStatus === 'rejected' && order.orderStatus !== 'order_submitted' && order.orderStatus !== 'seller_review') {
    return fail(db, `Order ${order.orderNumber} has already been accepted and cannot be rejected; cancel it instead.`);
  }

  const now = new Date().toISOString().slice(0, 10);
  let products = [...bazar.products];
  const stockMovements = [...bazar.stockMovements];
  let salesInvoices = [...bazar.salesInvoices];
  let transactions = [...db.transactions];
  let items = order.items;

  if (options?.fulfilledQtyByItemId) {
    for (const it of items) {
      const fQty = options.fulfilledQtyByItemId[it.id];
      if (fQty !== undefined && (!Number.isFinite(fQty) || fQty < 0 || fQty > it.quantity)) {
        return fail(db, `Fulfilled quantity for ${it.itemName} must be between 0 and ${it.quantity}.`);
      }
    }
    items = items.map((it) => {
      const fQty = options.fulfilledQtyByItemId![it.id];
      // An explicit 0 means 0 — never fall back to the ordered quantity.
      return { ...it, fulfilledQty: fQty === undefined ? it.fulfilledQty : fQty };
    });
  } else if (
    (nextStatus === 'accepted' || nextStatus === 'partially_fulfilled') &&
    (order.orderStatus === 'order_submitted' || order.orderStatus === 'seller_review')
  ) {
    // Plain "Accept" (no quantities supplied) accepts the full ordered qty.
    items = items.map((it) => ({ ...it, fulfilledQty: it.quantity }));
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
    const totalFulfilled = items.reduce((sum, it) => sum + it.fulfilledQty, 0);
    if (totalFulfilled <= 0) {
      return fail(
        db,
        `Cannot ${nextStatus === 'confirmed' ? 'invoice' : 'accept'} order ${order.orderNumber}: fulfilled quantity is 0 for every item. Enter a fulfilled quantity greater than 0, or reject/cancel the order.`
      );
    }
    // Aggregate per product so duplicate lines cannot oversell.
    const qtyByProduct = new Map<string, number>();
    for (const item of items) {
      if (item.fulfilledQty > 0) qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) || 0) + item.fulfilledQty);
    }
    for (const [productId, qtyToSell] of qtyByProduct.entries()) {
      const prod = products.find((p) => p.id === productId && p.sellerId === order.sellerId);
      if (!prod) return { ok: false, message: i18n.t('ui.svcProductForOrderNotFound', { number: order.orderNumber }), db };
      const availableQty = deriveBazarAvailableQty(prod, stockMovements);
      if (availableQty < qtyToSell) {
        return {
          ok: false,
          message: i18n.t('ui.svcCannotAcceptInsufficient', { name: prod.nameEn, available: availableQty, required: qtyToSell }),
          db,
        };
      }
      const firstItem = items.find((it) => it.productId === productId);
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
        weightOrNos: firstItem?.weight || prod.weight,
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
      // Restore exactly what the sale movements deducted.
      const saleMoves = stockMovements.filter(
        (m) => m.referenceNumber === order.orderNumber && m.movementType === 'sale'
      );
      for (const saleMove of saleMoves) {
        const prod = products.find((p) => p.id === saleMove.productId && p.sellerId === order.sellerId);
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
          quantity: saleMove.quantity,
          weightOrNos: saleMove.weightOrNos,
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
      .filter((i) => i.fulfilledQty > 0)
      .map((i) => {
        const qty = i.fulfilledQty;
        const unitGross = Math.round(i.unitPricePaise * qty);
        const disc = qty >= i.quantity ? i.discountPaise : Math.round((i.discountPaise * qty) / i.quantity);
        const taxable = unitGross - disc;
        const gst = mulPercentPaise(taxable, i.gstPercent);
        return { ...i, quantity: qty, discountPaise: disc, gstPaise: gst, totalPaise: taxable + gst };
      });
    if (invItems.length === 0) {
      return fail(db, `Cannot invoice order ${order.orderNumber}: fulfilled quantity is 0 for every item.`);
    }
    const invNet = invItems.reduce((s, i) => s + (Math.round(i.unitPricePaise * i.quantity) - i.discountPaise), 0);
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
      paymentStatus: order.paidAmountPaise >= invGross && invGross > 0 ? 'paid' : order.paidAmountPaise > 0 ? 'partial' : 'pending',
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
    message: i18n.t('ui.svcOrderUpdatedTo', { number: order.orderNumber, status: i18n.t(`status.${nextStatus}`, nextStatus.replace(/_/g, ' ')) }),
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
  const scope = resolveActor(db, actor, input.organizationId);
  if (!scope.known) return fail(db, 'Not authorized: no active membership in this organization.');
  if (
    !scope.orgWide &&
    !hasAnyRole(scope, ['bazar_purchase_dept', 'accountant', 'treasurer']) &&
    !(input.shgId && scope.assignedShgIds.includes(input.shgId)) &&
    !(input.clusterId && scope.assignedClusterIds.includes(input.clusterId))
  ) {
    return fail(db, 'Not authorized: purchase bills can only be created by Purchase/Admin or within your SHG/cluster scope.');
  }
  const supplier = bazar.suppliers.find((s) => s.id === input.supplierId && s.organizationId === input.organizationId);
  if (!supplier) return { ok: false, message: i18n.t('ui.svcSupplierNotFoundOrg'), db };
  if (!input.invoiceNumber.trim()) return { ok: false, message: i18n.t('ui.svcInvoiceRequired'), db };

  const duplicateInv = bazar.purchaseBills.some(
    (b) =>
      b.organizationId === input.organizationId &&
      b.supplierId === supplier.id &&
      b.invoiceNumber.toLowerCase() === input.invoiceNumber.trim().toLowerCase() &&
      b.id !== input.id
  );
  if (duplicateInv) return { ok: false, message: i18n.t('ui.svcDuplicateSupplierInvoice', { number: input.invoiceNumber }), db };
  if (input.items.length === 0) return { ok: false, message: i18n.t('ui.svcAddPurchaseItem'), db };
  for (const it of input.items) {
    const label = it.itemName?.trim() || it.itemCode || 'item';
    if (!label.trim()) return fail(db, 'Every purchase item needs a name/code.');
    if (!isPosQty(it.quantity)) return fail(db, `Quantity for ${label} must be greater than 0.`);
    if (!isPosPaise(it.purchaseRatePaise)) return fail(db, `Purchase rate for ${label} must be greater than ₹0.`);
    if (!isNonNegPaise(it.discountOrSchemePaise)) return fail(db, `Scheme/discount for ${label} cannot be negative.`);
    if (it.discountOrSchemePaise > Math.round(it.quantity * it.purchaseRatePaise)) {
      return fail(db, `Scheme/discount for ${label} exceeds the line amount ${rupees(Math.round(it.quantity * it.purchaseRatePaise))}.`);
    }
    if (!isValidGstPercent(it.gstPercent)) return fail(db, `GST percent for ${label} must be between 0% and 28%.`);
    if (!isNonNegPaise(it.directExpensePaise)) return fail(db, `Direct expense for ${label} cannot be negative.`);
    if (!isPosPaise(it.wholesaleRatePaise) || !isPosPaise(it.retailRatePaise) || !isPosPaise(it.mrpPaise)) {
      return fail(db, `Wholesale, retail and MRP rates for ${label} must be greater than ₹0.`);
    }
  }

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
    return { ok: false, message: i18n.t('ui.svcApprovedBillNoEdit'), db };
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
    message: i18n.t('ui.svcBillSaved', { number: bill.invoiceNumber, status: i18n.t(`status.${status}`, status) }),
    entityId: id,
    db: { ...db, bazar: { ...bazar, purchaseBills, approvals, auditLogs } },
  };
}


export function submitBazarPurchaseBill(
  db: DatabaseState,
  billId: string,
  actor: BazarActionActor
): BazarActionResult {
  const bazar = getBazar(db);
  const bill = bazar.purchaseBills.find((b) => b.id === billId);
  if (!bill) return fail(db, 'Purchase Bill not found.');
  const scope = resolveActor(db, actor, bill.organizationId);
  if (!scope.known) return fail(db, 'Not authorized: no active membership in this organization.');
  if (bill.approvalStatus !== 'draft' && bill.approvalStatus !== 'rejected') {
    return fail(db, `Purchase Bill ${bill.invoiceNumber} is already ${bill.approvalStatus} and cannot be submitted again.`);
  }
  const now = new Date().toISOString().slice(0, 10);
  const updatedBill: BazarPurchaseBill = { ...bill, approvalStatus: 'submitted', rejectionReason: undefined, updatedAt: now };
  const approvals = bazar.approvals.some((a) => a.entityType === 'purchase_bill' && a.entityId === billId && a.status === 'pending')
    ? bazar.approvals
    : [
        {
          id: uid('bap'),
          organizationId: bill.organizationId,
          entityType: 'purchase_bill' as const,
          entityId: billId,
          title: `Purchase Bill ${bill.serialNumber} (${bill.invoiceNumber})`,
          summary: `${bill.partyName} • ${bill.purchaseType.toUpperCase()}`,
          amountPaise: bill.grossAmountPaise,
          requestedByUserId: actor.userId,
          requestedByName: actor.userName,
          status: 'pending' as const,
          createdAt: now,
          updatedAt: now,
        },
        ...bazar.approvals,
      ];
  return {
    ok: true,
    message: i18n.t('ui.svcBillSubmittedApproval', { number: bill.invoiceNumber }),
    entityId: billId,
    db: {
      ...db,
      bazar: {
        ...bazar,
        purchaseBills: bazar.purchaseBills.map((b) => (b.id === billId ? updatedBill : b)),
        approvals,
        auditLogs: appendAudit(bazar, {
          organizationId: bill.organizationId,
          clusterId: bill.clusterId,
          shgId: bill.shgId,
          actorUserId: actor.userId,
          actorName: actor.userName,
          actorRole: actor.roleCode,
          action: 'PURCHASE_BILL_SUBMITTED',
          resource: 'bazar_purchase_bills',
          entityId: billId,
          details: `Submitted Purchase Bill ${bill.invoiceNumber} for approval`,
        }),
      },
    },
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
  if (!bill) return { ok: false, message: i18n.t('ui.svcPurchaseBillNotFound'), db };
  const settings = getBazarSettingsForOrg(bazar, bill.organizationId);
  const scope = resolveActor(db, actor, bill.organizationId);
  if (!scope.known) return fail(db, 'Not authorized: no active membership in this organization.');
  if (!scope.orgWide && !hasAnyRole(scope, ['treasurer'])) {
    return fail(db, 'Not authorized: only Bazar Admin/Manager, Org Admin or Treasurer can approve or reject purchase bills.');
  }
  if (bill.createdByUserId === actor.userId && !scope.platform && !hasAnyRole(scope, ['org_admin'])) {
    return { ok: false, message: i18n.t('ui.svcMakerCheckerOwnBill'), db };
  }
  if (decision === 'approved' && bill.approvalStatus === 'draft') {
    return fail(db, `Purchase Bill ${bill.invoiceNumber} is a draft. Submit it for approval first — drafts cannot be approved directly.`);
  }
  if (decision === 'approved' && bill.approvalStatus === 'approved') {
    return fail(db, `Purchase Bill ${bill.invoiceNumber} is already approved and posted.`);
  }
  if (decision === 'approved' && bill.approvalStatus === 'rejected') {
    return fail(db, `Purchase Bill ${bill.invoiceNumber} was rejected. Edit and resubmit it before approval.`);
  }
  if (decision === 'rejected' && bill.approvalStatus === 'rejected') {
    return fail(db, `Purchase Bill ${bill.invoiceNumber} is already rejected.`);
  }

  const now = new Date().toISOString().slice(0, 10);
  if (decision === 'rejected' && bill.approvalStatus === 'approved') {
    // Rejecting an approved bill fully reverses stock, creditor and voucher —
    // or is blocked when reversal is no longer possible.
    const supplier = bazar.suppliers.find((sup) => sup.id === bill.supplierId);
    if (bill.purchaseType === 'credit' && supplier) {
      const ledger = computeCreditorIndividualLedger(
        supplier,
        bazar.creditorTransactions.filter((t) => t.organizationId === bill.organizationId)
      );
      const paidAgainstBill = bazar.creditorTransactions
        .filter((t) => t.purchaseBillId === bill.id && t.txKind === 'supplier_payment')
        .reduce((sum, t) => sum + t.debitPaise, 0);
      if (paidAgainstBill > 0 || ledger.closingBalancePaise < bill.grossAmountPaise) {
        return fail(
          db,
          `Cannot reject approved Purchase Bill ${bill.invoiceNumber}: supplier payments have already been made against it (outstanding ${rupees(Math.max(0, ledger.closingBalancePaise))} vs bill ${rupees(bill.grossAmountPaise)}). Record a purchase return / debit note instead.`
        );
      }
    }
    let products = [...bazar.products];
    const stockMovements = [...bazar.stockMovements];
    const qtyByProduct = new Map<string, number>();
    for (const item of bill.items) {
      const linked =
        products.find((prod) => prod.id === item.productId) ||
        products.find((prod) => prod.organizationId === bill.organizationId && prod.itemCode === item.itemCode);
      if (linked) qtyByProduct.set(linked.id, (qtyByProduct.get(linked.id) || 0) + item.quantity);
    }
    for (const [productId, qty] of qtyByProduct.entries()) {
      const prod = products.find((prod) => prod.id === productId)!;
      const available = deriveBazarAvailableQty(prod, stockMovements);
      if (available < qty) {
        return fail(
          db,
          `Cannot reject approved Purchase Bill ${bill.invoiceNumber}: stock of ${prod.nameEn} has already been sold/used (available ${available}, bill quantity ${qty}). Record a purchase return for the remaining stock instead.`
        );
      }
    }
    for (const [productId, qty] of qtyByProduct.entries()) {
      const prod = products.find((prod) => prod.id === productId)!;
      stockMovements.push({
        id: uid('bsm'),
        organizationId: bill.organizationId,
        clusterId: prod.sellerClusterId,
        shgId: prod.sellerShgId,
        sellerId: prod.sellerId,
        productId: prod.id,
        itemCode: prod.itemCode,
        itemGroup: prod.groupCode,
        itemName: prod.nameEn,
        movementType: 'purchase_return',
        date: now,
        referenceNumber: `${bill.invoiceNumber}-REVERSAL`,
        partyName: bill.partyName,
        quantity: qty,
        weightOrNos: prod.weight,
        approvalStatus: 'approved',
        notes: 'Reversal of approved purchase bill on rejection',
        createdByName: actor.userName,
        createdAt: now,
      });
      products = syncProductAvailableQty(products, stockMovements, prod.id, prod.sellerId);
    }
    const creditorTransactions = [...bazar.creditorTransactions];
    if (bill.purchaseType === 'credit' && supplier) {
      creditorTransactions.push({
        id: uid('bct'),
        organizationId: bill.organizationId,
        supplierId: supplier.id,
        partyName: bill.partyName,
        date: now,
        invoiceNumber: bill.invoiceNumber,
        txKind: 'purchase_return',
        purchaseReturnOrCreditNote: `REV-${bill.invoiceNumber}`,
        paymentDetails: 'Reversal of approved purchase bill on rejection',
        debitPaise: bill.grossAmountPaise,
        creditPaise: 0,
        purchaseBillId: bill.id,
        createdAt: now,
      });
    }
    let transactions = [...db.transactions];
    const originalTx = transactions.find(
      (t) => t.id === bill.transactionId || (t.referenceEntityType === 'bazar_purchase_bill' && t.referenceEntityId === bill.id && t.status === 'posted')
    );
    let reversalTxId: string | undefined;
    if (originalTx) {
      const reversal = buildBazarReversalVoucher({
        original: originalTx,
        referenceEntityType: 'bazar_purchase_bill_reversal',
        referenceEntityId: bill.id,
        narration: `Reversal of Bazar Purchase Bill ${bill.invoiceNumber} — ${bill.partyName} (rejected after approval)`,
        date: now,
        existingTransactions: transactions,
        actorUserId: actor.userId,
        actorName: actor.userName,
      });
      if (reversal) {
        reversalTxId = reversal.id;
        transactions = [
          reversal,
          ...transactions.map((t) => (t.id === originalTx.id ? { ...t, status: 'reversed' as const, reversedByTransactionId: reversal.id } : t)),
        ];
      }
    }
    const updatedBill: BazarPurchaseBill = {
      ...bill,
      approvalStatus: 'rejected',
      stockPosted: false,
      accountingPosted: false,
      transactionId: undefined,
      rejectionReason,
      updatedAt: now,
    };
    return {
      ok: true,
      message: i18n.t('ui.svcBillRejectedReversed', { number: bill.invoiceNumber }),
      entityId: billId,
      db: {
        ...db,
        transactions,
        bazar: {
          ...bazar,
          purchaseBills: bazar.purchaseBills.map((b) => (b.id === billId ? updatedBill : b)),
          products,
          stockMovements,
          goodsInward: bazar.goodsInward.filter((g) => g.purchaseBillId !== bill.id),
          purchaseRegister: bazar.purchaseRegister.filter((r) => r.purchaseBillId !== bill.id),
          creditorTransactions,
          approvals: bazar.approvals.map((a) =>
            a.entityType === 'purchase_bill' && a.entityId === billId
              ? { ...a, status: 'rejected' as const, approvedByName: actor.userName, rejectionReason, updatedAt: now }
              : a
          ),
          auditLogs: appendAudit(bazar, {
            organizationId: bill.organizationId,
            clusterId: bill.clusterId,
            shgId: bill.shgId,
            actorUserId: actor.userId,
            actorName: actor.userName,
            actorRole: actor.roleCode,
            action: 'PURCHASE_BILL_REJECTED_REVERSED',
            resource: 'bazar_purchase_bills',
            entityId: billId,
            details: `Rejected approved Purchase Bill ${bill.invoiceNumber}; reversed stock/creditor/voucher${reversalTxId ? ` (${reversalTxId})` : ''}: ${rejectionReason || ''}`,
          }),
        },
      },
    };
  }
  if (decision === 'rejected') {
    const updatedBill: BazarPurchaseBill = { ...bill, approvalStatus: 'rejected', rejectionReason, updatedAt: now };
    return {
      ok: true,
      message: i18n.t('ui.svcBillRejected', { number: bill.invoiceNumber }),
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
        // Goods-inward register shows line totals; bill item direct expense is per unit.
        directExpensePaise: Math.round(item.directExpensePaise * item.quantity),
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
    message: i18n.t('ui.svcBillApprovedPosted', { number: bill.invoiceNumber }),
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
  const scope = resolveActor(db, actor, input.organizationId);
  if (!scope.known) return fail(db, 'Not authorized: no active membership in this organization.');
  const product = bazar.products.find(
    (p) => p.id === input.productId && p.organizationId === input.organizationId
  );
  if (!product) return { ok: false, message: i18n.t('ui.svcProductNotFound'), db };
  if (
    !scope.orgWide &&
    !hasAnyRole(scope, ['bazar_inventory_mgr']) &&
    scope.linkedMemberId !== product.sellerMemberId &&
    !scope.assignedShgIds.includes(product.sellerShgId)
  ) {
    return fail(db, 'Not authorized: stock movements are limited to your own seller pool / SHG scope.');
  }
  if (!isPosQty(input.quantity)) return fail(db, 'Quantity must be greater than 0.');
  if (!input.referenceNumber.trim()) return fail(db, 'Reference number is required for a stock movement.');
  if (input.movementType === 'opening') {
    return fail(db, 'Opening stock is set on the product master; an opening movement would double-count it.');
  }
  if (input.movementType === 'purchase') {
    return fail(db, 'Purchases must go through an approved Purchase Bill so stock, creditor and ledger stay in sync.');
  }
  if (input.movementType === 'sale_return') {
    return fail(db, 'Sales returns must go through the Sales Return flow so GST and the ledger are reversed.');
  }
  if (input.returnAmountPaise !== undefined && !isNonNegPaise(input.returnAmountPaise)) {
    return fail(db, 'Purchase return amount cannot be negative.');
  }

  const isOutbound =
    input.movementType === 'purchase_return' ||
    input.movementType === 'sale' ||
    input.movementType === 'scrap' ||
    input.movementType === 'damaged' ||
    input.movementType === 'adjustment_out' ||
    input.movementType === 'transfer_out';

  const availableQty = deriveBazarAvailableQty(product, bazar.stockMovements);
  if (isOutbound && input.quantity > availableQty) {
    return {
      ok: false,
      message: i18n.t('ui.svcInsufficientStock', { name: product.nameEn, available: availableQty }),
      db,
    };
  }
  if (input.movementType === 'purchase_return' && input.supplierId && (input.returnAmountPaise || 0) > 0) {
    const sup = bazar.suppliers.find((sup2) => sup2.id === input.supplierId && sup2.organizationId === input.organizationId);
    if (!sup) return fail(db, 'Supplier not found for purchase return.');
    const ledger = computeCreditorIndividualLedger(
      sup,
      bazar.creditorTransactions.filter((t) => t.organizationId === input.organizationId)
    );
    if ((input.returnAmountPaise || 0) > ledger.closingBalancePaise) {
      return fail(
        db,
        `Purchase return ${rupees(input.returnAmountPaise || 0)} exceeds supplier outstanding ${rupees(Math.max(0, ledger.closingBalancePaise))} for ${sup.name}.`
      );
    }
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
    if (!targetProd) return { ok: false, message: i18n.t('ui.svcTargetProductNotFound'), db };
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
    message: i18n.t('ui.svcStockRecorded', { type: i18n.t(`enums.${input.movementType}`, input.movementType.replace(/_/g, ' ')), name: product.nameEn }),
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

  // Exact paise allocation: refund for a cumulative returned qty, so partial
  // returns sum exactly to the line total when fully returned.
  const cumulativeRefund = (
    item: BazarSalesInvoice['items'][number],
    cumulativeQty: number
  ): { netPaise: number; gstPaise: number; grossPaise: number } => {
    const taxableTotal = Math.round(item.unitPricePaise * item.quantity) - item.discountPaise;
    const ratio = item.quantity > 0 ? Math.min(cumulativeQty, item.quantity) / item.quantity : 0;
    const netPaise = cumulativeQty >= item.quantity ? taxableTotal : Math.round(taxableTotal * ratio);
    const gstPaise = cumulativeQty >= item.quantity ? item.gstPaise : Math.round(item.gstPaise * ratio);
    return { netPaise, gstPaise, grossPaise: netPaise + gstPaise };
  };
  const returnedQty = (invoiceId: string, productId: string, statuses: string[], excludeId?: string) =>
    bazar.salesReturns
      .filter(
        (r) =>
          r.salesInvoiceId === invoiceId &&
          r.productId === productId &&
          statuses.includes(r.approvalStatus) &&
          r.id !== excludeId
      )
      .reduce((sum, r) => sum + r.returnQuantity, 0);

  if (action.mode === 'create') {
    const invoice = bazar.salesInvoices.find((i) => i.id === action.salesInvoiceId);
    if (!invoice) return { ok: false, message: i18n.t('ui.svcSalesInvoiceNotFound'), db };
    const scope = resolveActor(db, actor, invoice.organizationId);
    if (!scope.known) return fail(db, 'Not authorized: no active membership in this organization.');
    if (!isSellerSide(scope, invoice) && !isBuyerSide(scope, actor, invoice) && !isFinance(scope)) {
      return fail(db, 'Not authorized: only the buyer, seller, or Bazar Admin/Manager can raise a return on this invoice.');
    }
    const item = invoice.items.find((it) => it.productId === action.productId);
    if (!item) return fail(db, 'Returned product is not on this invoice.');
    if (!action.returnQty || !isPosQty(action.returnQty)) {
      return fail(db, 'Return quantity must be greater than 0.');
    }
    const alreadyReturned = returnedQty(invoice.id, item.productId, ['approved', 'submitted', 'under_review']);
    const returnable = item.quantity - alreadyReturned;
    if (action.returnQty > returnable) {
      return fail(
        db,
        `Return quantity exceeds returnable quantity for ${item.itemName}: sold ${item.quantity}, already returned/pending ${alreadyReturned}, returnable ${Math.max(0, returnable)}.`
      );
    }
    const before = cumulativeRefund(item, alreadyReturned);
    const after = cumulativeRefund(item, alreadyReturned + action.returnQty);
    const refundAmountPaise = after.grossPaise - before.grossPaise;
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
      message: i18n.t('ui.svcSalesReturnSubmitted', { number: returnNumber }),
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
  if (!sr) return { ok: false, message: i18n.t('ui.svcSalesReturnNotFound'), db };
  if (sr.approvalStatus === 'approved' || sr.approvalStatus === 'rejected') {
    return { ok: false, message: i18n.t('ui.svcSalesReturnProcessed'), db };
  }
  const invoice = bazar.salesInvoices.find((i) => i.id === sr.salesInvoiceId);
  if (!invoice) return fail(db, 'Original sales invoice not found for this return.');
  const scope = resolveActor(db, actor, sr.organizationId);
  if (!scope.known) return fail(db, 'Not authorized: no active membership in this organization.');
  if (!isSellerSide(scope, invoice) && !isFinance(scope)) {
    return fail(db, 'Not authorized: only the seller or Bazar Admin/Manager/Finance can approve or reject this return.');
  }
  if (sr.createdByUserId === actor.userId && !scope.orgWide) {
    return fail(db, 'Maker-Checker rule: you cannot approve or reject your own sales return.');
  }

  if (action.mode === 'reject') {
    return {
      ok: true,
      message: i18n.t('ui.svcSalesReturnRejected', { number: sr.returnNumber }),
      entityId: sr.id,
      db: {
        ...db,
        bazar: {
          ...bazar,
          salesReturns: bazar.salesReturns.map((r) => (r.id === sr.id ? { ...r, approvalStatus: 'rejected' as const } : r)),
          approvals: bazar.approvals.map((a) =>
            a.entityType === 'sales_return' && a.entityId === sr.id
              ? { ...a, status: 'rejected' as const, approvedByName: actor.userName, updatedAt: now }
              : a
          ),
          auditLogs: appendAudit(bazar, {
            organizationId: sr.organizationId,
            actorUserId: actor.userId,
            actorName: actor.userName,
            actorRole: actor.roleCode,
            action: 'SALES_RETURN_REJECTED',
            resource: 'bazar_sales_returns',
            entityId: sr.id,
            details: `Rejected sales return ${sr.returnNumber}`,
          }),
        },
      },
    };
  }

  const item = invoice.items.find((it) => it.productId === sr.productId);
  if (!item) return fail(db, 'Returned product is not on the original invoice.');
  const approvedBefore = returnedQty(invoice.id, sr.productId, ['approved'], sr.id);
  if (approvedBefore + sr.returnQuantity > item.quantity) {
    return fail(
      db,
      `Cannot approve return ${sr.returnNumber}: cumulative returns (${approvedBefore} + ${sr.returnQuantity}) exceed quantity sold (${item.quantity}) for ${item.itemName}.`
    );
  }
  const before = cumulativeRefund(item, approvedBefore);
  const after = cumulativeRefund(item, approvedBefore + sr.returnQuantity);
  const netReversalPaise = after.netPaise - before.netPaise;
  const gstReversalPaise = after.gstPaise - before.gstPaise;
  const refundAmountPaise = after.grossPaise - before.grossPaise;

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

  const settings = getBazarSettingsForOrg(bazar, sr.organizationId);
  let transactions = [...db.transactions];
  const approvedSr: BazarSalesReturn = { ...sr, approvalStatus: 'approved', refundAmountPaise };
  const voucher = buildBazarSalesReturnVoucher({
    organizationId: sr.organizationId,
    salesReturn: approvedSr,
    invoice,
    netReversalPaise,
    gstReversalPaise,
    settings,
    existingTransactions: transactions,
    actorUserId: actor.userId,
    actorName: actor.userName,
  });
  if (voucher) {
    approvedSr.transactionId = voucher.id;
    transactions = [voucher, ...transactions];
  }

  const nextBazarForStatus: BazarDatabaseSlice = {
    ...bazar,
    salesReturns: bazar.salesReturns.map((r) => (r.id === sr.id ? approvedSr : r)),
  };
  const fullyReturned = invoice.items.every(
    (it) =>
      returnedQty(invoice.id, it.productId, ['approved'], sr.id) +
        (it.productId === sr.productId ? sr.returnQuantity : 0) >=
      it.quantity
  );
  const nextInvoiceStatus: BazarSalesInvoice['paymentStatus'] = fullyReturned
    ? 'refunded'
    : invoicePaymentStatus(nextBazarForStatus, invoice, invoice.paidAmountPaise);
  const salesInvoices = bazar.salesInvoices.map((inv) =>
    inv.id === invoice.id ? { ...inv, paymentStatus: nextInvoiceStatus } : inv
  );
  const orders = bazar.orders.map((o) =>
    o.id === invoice.orderId ? { ...o, paymentStatus: nextInvoiceStatus, updatedAt: now } : o
  );

  // Attribute the return to the most recent goods-inward row only (not every row).
  const inwardIdx = (() => {
    let idx = -1;
    bazar.goodsInward.forEach((gi, i) => {
      if (gi.productId === sr.productId && gi.organizationId === sr.organizationId) idx = i;
    });
    return idx;
  })();
  const goodsInward = bazar.goodsInward.map((gi, i) =>
    i === inwardIdx ? { ...gi, saleReturnQty: gi.saleReturnQty + sr.returnQuantity } : gi
  );

  return {
    ok: true,
    message: i18n.t('ui.svcSalesReturnApproved', { number: sr.returnNumber, refund: rupees(refundAmountPaise), gst: rupees(gstReversalPaise) }),
    entityId: sr.id,
    db: {
      ...db,
      transactions,
      bazar: {
        ...bazar,
        salesReturns: nextBazarForStatus.salesReturns,
        products,
        stockMovements,
        salesInvoices,
        orders,
        goodsInward,
        approvals: bazar.approvals.map((a) =>
          a.entityType === 'sales_return' && a.entityId === sr.id
            ? { ...a, status: 'approved' as const, approvedByName: actor.userName, updatedAt: now }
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
          details: `Approved sales return ${sr.returnNumber}; restored ${sr.returnQuantity} qty to ${sr.sellerName}; GL/GST reversal ${refundAmountPaise} paise`,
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
  const bazar = getBazar(db);
  const scope = resolveActor(db, actor, input.organizationId);
  if (!scope.known) return fail(db, 'Not authorized: no active membership in this organization.');
  if (hasAnyRole(scope, ['auditor'])) return fail(db, 'Not authorized: auditors are read-only.');
  if (!isPosPaise(input.amountPaise)) return fail(db, 'Payment amount must be greater than ₹0.');
  if (input.paymentMode === 'credit') {
    return fail(
      db,
      '"Credit" is not a payment mode: it does not settle dues and posts no voucher. Record the payment as Cash/Bank/UPI when money is actually received or paid — dues are unchanged.'
    );
  }
  if (!input.payer.trim() || !input.payee.trim()) return fail(db, 'Payer and payee are required.');
  if (!input.referenceNumber.trim()) return fail(db, 'Payment reference number is required.');

  const settings = getBazarSettingsForOrg(bazar, input.organizationId);
  const now = new Date().toISOString().slice(0, 10);
  const id = uid('bpy');
  const txRef = `PAY-BZ-${now.slice(0, 4)}-${String(bazar.payments.length + 1).padStart(3, '0')}`;

  let paymentStatus: BazarPayment['paymentStatus'] = 'paid';
  let salesInvoices = [...bazar.salesInvoices];
  let orders = [...bazar.orders];
  const creditorTransactions = [...bazar.creditorTransactions];

  if (input.direction === 'customer_receipt' || input.direction === 'customer_refund') {
    if (!input.salesInvoiceId) {
      return fail(db, 'Select the sales invoice this payment belongs to; unlinked receipts/refunds are not allowed.');
    }
    const inv = salesInvoices.find((i) => i.id === input.salesInvoiceId && i.organizationId === input.organizationId);
    if (!inv) return fail(db, 'Sales invoice not found in this organization.');
    if (!isSellerSide(scope, inv) && !isFinance(scope)) {
      return fail(db, 'Not authorized: only the seller or Bazar Admin/Manager/Finance can record receipts/refunds on this invoice.');
    }
    if (input.direction === 'customer_receipt') {
      const due = invoiceDuePaise(bazar, inv);
      if (due <= 0) {
        return fail(db, `Invoice ${inv.invoiceNumber} has no balance due (already settled). Receipt not recorded.`);
      }
      if (input.amountPaise > due) {
        return fail(
          db,
          `Receipt ${rupees(input.amountPaise)} exceeds balance due ${rupees(due)} on invoice ${inv.invoiceNumber}. Overpayment is blocked — record at most ${rupees(due)}.`
        );
      }
      const nextPaid = inv.paidAmountPaise + input.amountPaise;
      paymentStatus = invoicePaymentStatus(bazar, inv, nextPaid);
      salesInvoices = salesInvoices.map((i) =>
        i.id === inv.id ? { ...i, paidAmountPaise: nextPaid, paymentStatus } : i
      );
      orders = orders.map((o) =>
        o.id === inv.orderId ? { ...o, paidAmountPaise: nextPaid, paymentStatus, updatedAt: now } : o
      );
    } else {
      const refundable = Math.min(
        approvedReturnPaise(bazar, inv.id) - refundPaidPaise(bazar, inv.id),
        inv.paidAmountPaise - refundPaidPaise(bazar, inv.id)
      );
      if (refundable <= 0) {
        return fail(
          db,
          `No refund is payable on invoice ${inv.invoiceNumber}: refunds need an approved sales return and an amount already paid.`
        );
      }
      if (input.amountPaise > refundable) {
        return fail(db, `Refund ${rupees(input.amountPaise)} exceeds refundable amount ${rupees(refundable)} on invoice ${inv.invoiceNumber}.`);
      }
      paymentStatus = 'refunded';
    }
  } else if (input.direction === 'supplier_payment') {
    if (!input.supplierId) return fail(db, 'Select the supplier for this payment.');
    if (!scope.orgWide && !hasAnyRole(scope, ['bazar_purchase_dept', ...FINANCE_ROLES])) {
      return fail(db, 'Not authorized: only Purchase, Finance, or Bazar Admin/Manager can pay suppliers.');
    }
    const sup = bazar.suppliers.find((s) => s.id === input.supplierId && s.organizationId === input.organizationId);
    if (!sup) return fail(db, 'Supplier not found in this organization.');
    const ledger = computeCreditorIndividualLedger(
      sup,
      bazar.creditorTransactions.filter((t) => t.organizationId === input.organizationId)
    );
    const outstanding = ledger.closingBalancePaise;
    if (outstanding <= 0) {
      return fail(db, `Supplier ${sup.name} has no outstanding balance. Payment not recorded.`);
    }
    if (input.amountPaise > outstanding) {
      return fail(
        db,
        `Supplier payment ${rupees(input.amountPaise)} exceeds outstanding ${rupees(outstanding)} for ${sup.name}. Overpayment is blocked — record at most ${rupees(outstanding)}.`
      );
    }
    if (input.purchaseBillId) {
      const bill = bazar.purchaseBills.find((b) => b.id === input.purchaseBillId && b.organizationId === input.organizationId);
      if (!bill) return fail(db, 'Purchase bill not found in this organization.');
      if (bill.supplierId !== sup.id) return fail(db, 'Purchase bill belongs to a different supplier.');
      if (bill.purchaseType !== 'credit' || bill.approvalStatus !== 'approved') {
        return fail(db, `Purchase Bill ${bill.invoiceNumber} is not an approved credit bill, so no supplier payment is due against it.`);
      }
      const billOutstanding = bazar.creditorTransactions
        .filter((t) => t.purchaseBillId === bill.id)
        .reduce((sum, t) => sum + t.creditPaise - t.debitPaise, 0);
      if (input.amountPaise > billOutstanding) {
        return fail(
          db,
          `Payment ${rupees(input.amountPaise)} exceeds outstanding ${rupees(Math.max(0, billOutstanding))} on Purchase Bill ${bill.invoiceNumber}.`
        );
      }
    }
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
  } else {
    return fail(db, 'Unknown payment direction.');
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
  if (!voucher) {
    return fail(db, 'Payment could not be posted to the ledger; nothing was recorded.');
  }
  payment.accountingTransactionId = voucher.id;
  transactions = [voucher, ...transactions];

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
    message: i18n.t('ui.svcPaymentRecorded', { ref: txRef }),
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
