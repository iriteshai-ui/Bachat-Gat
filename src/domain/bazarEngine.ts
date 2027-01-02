// ============================================================
// Bachat Gat Bazar — Reusable Business Logic & Accounting Engine
// Pure integer-paise functions usable with both LocalStorage Mock & future Supabase.
// ============================================================

import type {
  AccountHead,
  FinancialTransaction,
  LedgerEntry,
} from './types';
import type {
  BazarCreditorTransaction,
  BazarDatabaseSlice,
  BazarOrder,
  BazarPayment,
  BazarProduct,
  BazarPurchaseBill,
  BazarPurchaseRegisterRow,
  BazarSalesInvoice,
  BazarSalesReturn,
  BazarSettings,
  BazarStockMovement,
  BazarSupplier,
} from './bazarTypes';
import { addPaise, mulPercentPaise, uid } from './money';

export const BAZAR_ACCOUNT_HEADS: Omit<AccountHead, 'id' | 'organizationId'>[] = [
  {
    code: '1101',
    nameEn: 'Bazar Inventory / Stock Account',
    nameMr: 'बाजार मालसाठा खाते',
    category: 'asset',
    normalBalance: 'debit',
    statementMappings: ['balance_sheet'],
    isStandardTen: false,
    isSystemProtected: true,
    active: true,
    description: 'Inventory held by approved Bazar sellers and SHGs.',
  },
  {
    code: '1102',
    nameEn: 'Bazar Customer Receivables Account',
    nameMr: 'बाजार ग्राहक येणे खाते',
    category: 'asset',
    normalBalance: 'debit',
    statementMappings: ['balance_sheet'],
    isStandardTen: false,
    isSystemProtected: true,
    active: true,
    description: 'Receivables on authorized credit sales to SHGs, clusters, and members.',
  },
  {
    code: '1103',
    nameEn: 'GST Input Credit (Purchase)',
    nameMr: 'जीएसटी इनपुट कर जमा',
    category: 'asset',
    normalBalance: 'debit',
    statementMappings: ['balance_sheet'],
    isStandardTen: false,
    isSystemProtected: true,
    active: true,
    description: 'Input GST paid on approved Bazar purchases.',
  },
  {
    code: '2101',
    nameEn: 'Sundry Creditors (Bazar Suppliers)',
    nameMr: 'विविध धनको (पुरवठादार देणे)',
    category: 'liability',
    normalBalance: 'credit',
    statementMappings: ['balance_sheet'],
    isStandardTen: false,
    isSystemProtected: true,
    active: true,
    description: 'Payables to suppliers from credit purchase bills.',
  },
  {
    code: '2102',
    nameEn: 'GST Output Payable (Sales)',
    nameMr: 'जीएसटी देय कर (विक्री)',
    category: 'liability',
    normalBalance: 'credit',
    statementMappings: ['balance_sheet'],
    isStandardTen: false,
    isSystemProtected: true,
    active: true,
    description: 'Output GST collected on Bazar sales invoices.',
  },
  {
    code: '4101',
    nameEn: 'Bazar Sales Account',
    nameMr: 'बाजार माल विक्री खाते',
    category: 'income',
    normalBalance: 'credit',
    statementMappings: ['income_expenditure', 'receipts_payments'],
    isStandardTen: false,
    isSystemProtected: true,
    active: true,
    description: 'Gross revenue from Bachat Gat Bazar member/SHG/cluster sales.',
  },
  {
    code: '4102',
    nameEn: 'Bazar Sales Return Account',
    nameMr: 'बाजार विक्री परत खाते',
    category: 'expense',
    normalBalance: 'debit',
    statementMappings: ['income_expenditure'],
    isStandardTen: false,
    isSystemProtected: true,
    active: true,
    description: 'Sales returns / credit notes issued to buyers.',
  },
  {
    code: '5101',
    nameEn: 'Goods Purchase Account (Trading)',
    nameMr: 'माल खरेदी खाते (व्यापार)',
    category: 'expense',
    normalBalance: 'debit',
    statementMappings: ['income_expenditure', 'receipts_payments'],
    isStandardTen: false,
    isSystemProtected: true,
    active: true,
    description: 'Trading Account — Goods Purchase Account (Dr) & Trial Balance (Dr/Cr).',
  },
  {
    code: '5102',
    nameEn: 'Goods Purchase Return Account',
    nameMr: 'माल खरेदी परत खाते',
    category: 'income',
    normalBalance: 'credit',
    statementMappings: ['income_expenditure'],
    isStandardTen: false,
    isSystemProtected: true,
    active: true,
    description: 'Purchase returns / supplier debit notes reducing Goods Purchase cost.',
  },
];

export function ensureBazarAccountHeads(
  existingHeads: AccountHead[],
  organizationId: string
): AccountHead[] {
  const existingCodes = new Set(
    existingHeads.filter((h) => h.organizationId === organizationId).map((h) => h.code)
  );
  const missing = BAZAR_ACCOUNT_HEADS.filter((h) => !existingCodes.has(h.code)).map((h) => ({
    ...h,
    id: `ah_${organizationId}_${h.code}`,
    organizationId,
  }));
  return [...existingHeads, ...missing];
}

export function getBazarSettingsForOrg(
  bazar: BazarDatabaseSlice | undefined,
  organizationId: string
): BazarSettings {
  const found = bazar?.settings.find((s) => s.organizationId === organizationId);
  if (found) return found;
  return {
    organizationId,
    bazarEnabled: true,
    allowCrossClusterTrade: true,
    allowCreditSales: true,
    allowWholesaleForShgAndCluster: true,
    requireProductApproval: true,
    requireSellerApproval: true,
    defaultGstPercent: 5,
    shgDevelopFundPercent: 2,
    purchaseAccountCode: '5101',
    creditorAccountCode: '2101',
    salesAccountCode: '4101',
    receivableAccountCode: '1102',
    inventoryAccountCode: '1101',
    gstInputAccountCode: '1103',
    gstOutputAccountCode: '2102',
    purchaseReturnAccountCode: '5102',
    salesReturnAccountCode: '4102',
  };
}


// ---------- Shared validation / stock / label helpers ----------
export const BAZAR_ORG_WIDE_ROLES = ['platform_super_admin', 'platform_admin', 'org_admin', 'bazar_admin', 'bazar_manager'] as const;

export function isBazarOrgWideRole(roleCodes: string[]): boolean {
  return roleCodes.some((r) => (BAZAR_ORG_WIDE_ROLES as readonly string[]).includes(r));
}

/** Canonical stock: openingStockQty (base) + approved non-opening movements.
 *  An 'opening' movement only documents the base and must not double-count it.
 *  Result is NOT clamped: a negative value surfaces overselling instead of hiding it. */
export function deriveBazarAvailableQty(
  product: Pick<BazarProduct, 'id' | 'sellerId' | 'openingStockQty'>,
  movements: BazarStockMovement[]
): number {
  let qty = Number.isFinite(product.openingStockQty) ? product.openingStockQty : 0;
  for (const m of movements) {
    if (m.productId !== product.id || m.sellerId !== product.sellerId || m.approvalStatus !== 'approved') continue;
    if (m.movementType === 'opening') continue;
    const inbound =
      m.movementType === 'purchase' ||
      m.movementType === 'sale_return' ||
      m.movementType === 'adjustment_in' ||
      m.movementType === 'transfer_in';
    qty += inbound ? m.quantity : -m.quantity;
  }
  return qty;
}

/** Price/stock are per pack: a 500 ml pack priced ₹720 is "₹720 / 500 ml pack", never "₹720 / Litre". */
export function bazarPackLabel(weight: string, unit: string): string {
  const w = (weight || '').trim();
  if (!w) return unit || 'unit';
  if (/^(1\s*)?(pc|pcs|piece|pieces|nos?\.?)$/i.test(w)) return unit || 'Piece';
  return `${w} pack`;
}

export function maskBankAccountNumber(accountNumber?: string | null): string {
  const digits = (accountNumber || '').replace(/\D/g, '');
  if (!digits) return '—';
  if (digits.length <= 4) return '••••';
  return `•••• ${digits.slice(-4)}`;
}

export function isValidGstPercent(gstPercent: number): boolean {
  return Number.isFinite(gstPercent) && gstPercent >= 0 && gstPercent <= 28;
}

export function computePurchaseItemMetrics(params: {
  quantity: number;
  purchaseRatePaise: number;
  discountOrSchemePaise: number;
  gstPercent: number;
  directExpensePaise: number;
  wholesaleRatePaise: number;
}): {
  netAmountPaise: number;
  gstAmountPaise: number;
  totalAmountPaise: number;
  landedCostTotalPaise: number;
  landedCostPerUnitPaise: number;
  profitMarginPercent: number;
} {
  // Inputs are validated by the service layer; do not silently clamp invalid
  // values here or previews would hide negative/oversized entries.
  // directExpensePaise is per unit, exactly as on the product master.
  const qty = params.quantity;
  const grossLine = Math.round(qty * params.purchaseRatePaise);
  const netAmountPaise = grossLine - params.discountOrSchemePaise;
  const gstAmountPaise = mulPercentPaise(netAmountPaise, params.gstPercent);
  const totalAmountPaise = netAmountPaise + gstAmountPaise;
  const landedCostTotalPaise = netAmountPaise + Math.round(params.directExpensePaise * qty);
  const landedCostPerUnitPaise = qty > 0 ? Math.round(landedCostTotalPaise / qty) : 0;
  const profitMarginPercent =
    landedCostPerUnitPaise > 0
      ? Number(
          (((params.wholesaleRatePaise - landedCostPerUnitPaise) / landedCostPerUnitPaise) * 100).toFixed(2)
        )
      : 0;
  return {
    netAmountPaise,
    gstAmountPaise,
    totalAmountPaise,
    landedCostTotalPaise,
    landedCostPerUnitPaise,
    profitMarginPercent,
  };
}

export interface Format3StockRow {
  productId: string;
  sellerId: string;
  sellerShgId: string;
  sellerName: string;
  itemCode: string;
  itemGroup: string;
  itemName: string;
  unit: string;
  weightOrNos: string;
  openingStockQty: number;
  purchaseQty: number;
  purchaseReturnQty: number;
  netPurchaseQty: number;
  saleQty: number;
  saleReturnQty: number;
  netSaleQty: number;
  scrapOrDamagedQty: number;
  adjustmentNetQty: number;
  closingStockQty: number;
  minimumStockQty: number;
  valuationPaise: number;
  lowStock: boolean;
}

export function computeFormat3StockRegister(
  products: BazarProduct[],
  movements: BazarStockMovement[],
  sellerNameMap: Map<string, string>,
  filters?: {
    sellerId?: string;
    shgId?: string;
    clusterId?: string;
    fromDate?: string;
    toDate?: string;
  }
): Format3StockRow[] {
  const scopedProducts = products.filter(
    (p) =>
      (!filters?.sellerId || p.sellerId === filters.sellerId) &&
      (!filters?.shgId || p.sellerShgId === filters.shgId) &&
      (!filters?.clusterId || p.sellerClusterId === filters.clusterId)
  );

  return scopedProducts.map((p) => {
    const pMoves = movements.filter(
      (m) =>
        m.productId === p.id &&
        m.sellerId === p.sellerId &&
        m.approvalStatus === 'approved'
    );

    let openingFromMoves = 0;
    let purchaseQty = 0;
    let purchaseReturnQty = 0;
    let saleQty = 0;
    let saleReturnQty = 0;
    let scrapOrDamagedQty = 0;
    let adjustmentNetQty = 0;

    for (const mv of pMoves) {
      if (filters?.toDate && mv.date > filters.toDate) continue;
      const beforeStart = Boolean(filters?.fromDate && mv.date < filters.fromDate);

      if (mv.movementType === 'opening') {
        // Documents openingStockQty; adding it again would double-count.
        continue;
      }

      if (beforeStart) {
        if (mv.movementType === 'purchase' || mv.movementType === 'sale_return' || mv.movementType === 'adjustment_in' || mv.movementType === 'transfer_in') {
          openingFromMoves += mv.quantity;
        } else {
          openingFromMoves -= mv.quantity;
        }
        continue;
      }

      switch (mv.movementType) {
        case 'purchase':
          purchaseQty += mv.quantity;
          break;
        case 'purchase_return':
          purchaseReturnQty += mv.quantity;
          break;
        case 'sale':
          saleQty += mv.quantity;
          break;
        case 'sale_return':
          saleReturnQty += mv.quantity;
          break;
        case 'scrap':
        case 'damaged':
          scrapOrDamagedQty += mv.quantity;
          break;
        case 'adjustment_in':
        case 'transfer_in':
          adjustmentNetQty += mv.quantity;
          break;
        case 'adjustment_out':
        case 'transfer_out':
          adjustmentNetQty -= mv.quantity;
          break;
      }
    }

    const openingStockQty = p.openingStockQty + openingFromMoves;
    const netPurchaseQty = purchaseQty - purchaseReturnQty;
    const netSaleQty = saleQty - saleReturnQty;
    const closingStockQty =
      openingStockQty + netPurchaseQty - netSaleQty - scrapOrDamagedQty + adjustmentNetQty;

    return {
      productId: p.id,
      sellerId: p.sellerId,
      sellerShgId: p.sellerShgId,
      sellerName: sellerNameMap.get(p.sellerId) || p.sellerMemberId,
      itemCode: p.itemCode,
      itemGroup: p.groupCode,
      itemName: p.nameEn,
      unit: p.unit,
      weightOrNos: p.weight,
      openingStockQty,
      purchaseQty,
      purchaseReturnQty,
      netPurchaseQty,
      saleQty,
      saleReturnQty,
      netSaleQty,
      scrapOrDamagedQty,
      adjustmentNetQty,
      closingStockQty,
      minimumStockQty: p.minimumStockQty,
      valuationPaise: closingStockQty * p.landedCostPaise,
      lowStock: closingStockQty <= p.minimumStockQty,
    };
  });
}

export interface Format5CreditorLedgerResult {
  supplier: BazarSupplier;
  openingBalancePaise: number;
  rows: (BazarCreditorTransaction & { runningBalancePaise: number })[];
  totalDebitPaise: number;
  totalCreditPaise: number;
  closingBalancePaise: number; // positive = payable
}

export function computeCreditorIndividualLedger(
  supplier: BazarSupplier,
  transactions: BazarCreditorTransaction[],
  fromDate?: string,
  toDate?: string
): Format5CreditorLedgerResult {
  const sTxs = transactions
    .filter((t) => t.supplierId === supplier.id)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));

  let openingBalancePaise = supplier.openingBalancePaise;
  let running = openingBalancePaise;
  const rows: (BazarCreditorTransaction & { runningBalancePaise: number })[] = [];
  let totalDebitPaise = 0;
  let totalCreditPaise = 0;

  for (const tx of sTxs) {
    if (toDate && tx.date > toDate) continue;
    const netChange = tx.creditPaise - tx.debitPaise; // Credit increases payable; Debit decreases payable
    if (fromDate && tx.date < fromDate) {
      openingBalancePaise += netChange;
      running += netChange;
      continue;
    }
    running += netChange;
    totalDebitPaise += tx.debitPaise;
    totalCreditPaise += tx.creditPaise;
    rows.push({
      ...tx,
      runningBalancePaise: running,
    });
  }

  return {
    supplier,
    openingBalancePaise,
    rows,
    totalDebitPaise,
    totalCreditPaise,
    closingBalancePaise: running,
  };
}

export function computeFormats6And7(
  rows: BazarPurchaseRegisterRow[],
  fromDate?: string,
  toDate?: string
) {
  const filtered = rows.filter(
    (r) => (!fromDate || r.date >= fromDate) && (!toDate || r.date <= toDate)
  );

  // Format 6: Category / Group-wise Purchase Report
  const groupMap = new Map<
    string,
    {
      itemGroup: string;
      itemCode: string;
      itemName: string;
      quantity: number;
      purchaseCostPaise: number;
    }
  >();
  for (const r of filtered) {
    const key = `${r.itemGroup}__${r.itemCode}`;
    const existing = groupMap.get(key);
    if (existing) {
      existing.quantity += r.quantity;
      existing.purchaseCostPaise += r.amountDebitPaise;
    } else {
      groupMap.set(key, {
        itemGroup: r.itemGroup,
        itemCode: r.itemCode,
        itemName: r.itemName,
        quantity: r.quantity,
        purchaseCostPaise: r.amountDebitPaise,
      });
    }
  }
  const format6Rows = Array.from(groupMap.values()).sort((a, b) =>
    a.itemGroup.localeCompare(b.itemGroup) || a.itemCode.localeCompare(b.itemCode)
  );

  // Format 7: Item-wise Purchase Report
  const itemMap = new Map<
    string,
    {
      itemName: string;
      itemCode: string;
      groupCode: string;
      quantity: number;
      purchaseCostPaise: number;
    }
  >();
  for (const r of filtered) {
    const key = r.itemCode;
    const existing = itemMap.get(key);
    if (existing) {
      existing.quantity += r.quantity;
      existing.purchaseCostPaise += r.amountDebitPaise;
    } else {
      itemMap.set(key, {
        itemName: r.itemName,
        itemCode: r.itemCode,
        groupCode: r.itemGroup,
        quantity: r.quantity,
        purchaseCostPaise: r.amountDebitPaise,
      });
    }
  }
  const format7Rows = Array.from(itemMap.values()).sort((a, b) =>
    a.itemName.localeCompare(b.itemName)
  );

  return { format6Rows, format7Rows };
}

export interface BazarDashboardMetrics {
  totalRegisteredSellers: number;
  totalActiveProducts: number;
  totalCategories: number;
  totalAvailableStock: number;
  pendingBuyerOrders: number;
  awaitingSellerApproval: number;
  awaitingDelivery: number;
  completedOrders: number;
  totalPurchaseValuePaise: number;
  totalSalesValuePaise: number;
  pendingCustomerPaymentsPaise: number;
  outstandingSupplierPaymentsPaise: number;
  lowStockProducts: BazarProduct[];
}

export function computeBazarDashboardMetrics(params: {
  bazar: BazarDatabaseSlice;
  organizationId: string;
  clusterId?: string;
  shgId?: string;
  /** Actor scope: when set (non-org-wide actor), aggregates are restricted to it. */
  assignedClusterIds?: string[];
  assignedShgIds?: string[];
  linkedMemberId?: string;
  fromDate?: string;
  toDate?: string;
}): BazarDashboardMetrics {
  const { bazar, organizationId, clusterId, shgId, assignedClusterIds, assignedShgIds, linkedMemberId, fromDate, toDate } = params;
  // Presence of any scope parameter means a scoped actor — even an
  // empty assignment list (which must see nothing, not everything).
  const scoped =
    linkedMemberId !== undefined || assignedShgIds !== undefined || assignedClusterIds !== undefined;
  const inScope = (rec: { clusterIds: (string | undefined)[]; shgIds: (string | undefined)[]; memberIds?: (string | undefined)[] }) => {
    if (!scoped) return true;
    if (linkedMemberId && rec.memberIds?.includes(linkedMemberId)) return true;
    if (assignedShgIds?.length && rec.shgIds.some((id) => id && assignedShgIds.includes(id))) return true;
    if (assignedClusterIds?.length && rec.clusterIds.some((id) => id && assignedClusterIds.includes(id))) return true;
    return false;
  };
  const inRange = (dt: string) => (!fromDate || dt >= fromDate) && (!toDate || dt <= toDate);

  const sellers = bazar.sellers.filter(
    (s) =>
      s.organizationId === organizationId &&
      s.approvalStatus === 'approved' &&
      s.active &&
      (!clusterId || s.clusterId === clusterId) &&
      (!shgId || s.shgId === shgId) &&
      inScope({ clusterIds: [s.clusterId], shgIds: [s.shgId], memberIds: [s.memberId] })
  );

  const products = bazar.products.filter(
    (p) =>
      p.organizationId === organizationId &&
      p.approvalStatus === 'approved' &&
      p.active &&
      (!clusterId || p.sellerClusterId === clusterId) &&
      (!shgId || p.sellerShgId === shgId) &&
      inScope({ clusterIds: [p.sellerClusterId], shgIds: [p.sellerShgId], memberIds: [p.sellerMemberId] })
  );

  const categories = bazar.categories.filter((c) => c.organizationId === organizationId && c.active);

  const orders = bazar.orders.filter(
    (o) =>
      o.buyerOrganizationId === organizationId &&
      (!clusterId || o.sellerClusterId === clusterId || o.buyerClusterId === clusterId) &&
      (!shgId || o.sellerShgId === shgId || o.buyerShgId === shgId) &&
      inScope({ clusterIds: [o.sellerClusterId, o.buyerClusterId], shgIds: [o.sellerShgId, o.buyerShgId], memberIds: [o.sellerMemberId, o.buyerMemberId] }) &&
      inRange(o.orderDate)
  );

  const purchases = bazar.purchaseBills.filter(
    (pb) =>
      pb.organizationId === organizationId &&
      pb.approvalStatus === 'approved' &&
      (!clusterId || pb.clusterId === clusterId) &&
      (!shgId || pb.shgId === shgId) &&
      (!scoped || inScope({ clusterIds: [pb.clusterId], shgIds: [pb.shgId] })) &&
      inRange(pb.invoiceDate)
  );

  const invoices = bazar.salesInvoices.filter(
    (inv) =>
      inv.organizationId === organizationId &&
      (!clusterId || inv.sellerClusterId === clusterId || inv.buyerClusterId === clusterId) &&
      (!shgId || inv.sellerShgId === shgId || inv.buyerShgId === shgId) &&
      inScope({ clusterIds: [inv.sellerClusterId, inv.buyerClusterId], shgIds: [inv.sellerShgId, inv.buyerShgId], memberIds: [inv.sellerMemberId, inv.buyerMemberId] }) &&
      inRange(inv.invoiceDate)
  );

  const suppliers = bazar.suppliers.filter((s) => s.organizationId === organizationId);
  const creditorTxs = bazar.creditorTransactions.filter((t) => t.organizationId === organizationId);
  const scopedBillIds = new Set(purchases.map((b) => b.id));
  const outstandingSupplierPaymentsPaise = scoped
    ? creditorTxs
        .filter((t) => t.purchaseBillId && scopedBillIds.has(t.purchaseBillId) && (!toDate || t.date <= toDate))
        .reduce((sum, t) => sum + t.creditPaise - t.debitPaise, 0)
    : suppliers.reduce((sum, sup) => {
        const ledger = computeCreditorIndividualLedger(sup, creditorTxs, undefined, toDate);
        return sum + ledger.closingBalancePaise;
      }, 0);

  const approvedReturnPaiseByInvoice = new Map<string, number>();
  for (const r of bazar.salesReturns) {
    if (r.organizationId === organizationId && r.approvalStatus === 'approved') {
      approvedReturnPaiseByInvoice.set(r.salesInvoiceId, (approvedReturnPaiseByInvoice.get(r.salesInvoiceId) || 0) + r.refundAmountPaise);
    }
  }
  const refundPaidByInvoice = new Map<string, number>();
  for (const pay of bazar.payments) {
    if (pay.organizationId === organizationId && pay.direction === 'customer_refund' && pay.salesInvoiceId) {
      refundPaidByInvoice.set(pay.salesInvoiceId, (refundPaidByInvoice.get(pay.salesInvoiceId) || 0) + pay.amountPaise);
    }
  }
  const pendingCustomerPaymentsPaise = invoices.reduce(
    (sum, inv) =>
      sum +
      Math.max(
        0,
        inv.grossAmountPaise -
          (approvedReturnPaiseByInvoice.get(inv.id) || 0) -
          inv.paidAmountPaise +
          (refundPaidByInvoice.get(inv.id) || 0)
      ),
    0
  );

  return {
    totalRegisteredSellers: sellers.length,
    totalActiveProducts: products.length,
    totalCategories: categories.length,
    totalAvailableStock: products.reduce((a, p) => a + deriveBazarAvailableQty(p, bazar.stockMovements), 0),
    pendingBuyerOrders: orders.filter(
      (o) => o.orderStatus !== 'completed' && o.orderStatus !== 'rejected' && o.orderStatus !== 'cancelled'
    ).length,
    awaitingSellerApproval: orders.filter(
      (o) => o.orderStatus === 'order_submitted' || o.orderStatus === 'seller_review'
    ).length,
    awaitingDelivery: orders.filter((o) =>
      ['accepted', 'confirmed', 'processing', 'ready_for_delivery', 'dispatched'].includes(o.orderStatus)
    ).length,
    completedOrders: orders.filter((o) => o.orderStatus === 'completed' || o.orderStatus === 'delivered').length,
    totalPurchaseValuePaise: addPaise(...purchases.map((p) => p.grossAmountPaise)),
    totalSalesValuePaise: addPaise(...invoices.map((i) => i.grossAmountPaise)),
    pendingCustomerPaymentsPaise,
    outstandingSupplierPaymentsPaise,
    lowStockProducts: products.filter((p) => deriveBazarAvailableQty(p, bazar.stockMovements) <= p.minimumStockQty),
  };
}

// ============================================================
// Balanced Double-Entry Accounting Integration for Bazar
// Prevents duplicate journal postings via referenceEntityId check.
// ============================================================
export function buildBazarPurchaseVoucher(params: {
  organizationId: string;
  clusterId?: string;
  shgId?: string;
  bill: BazarPurchaseBill;
  settings: BazarSettings;
  existingTransactions: FinancialTransaction[];
  actorUserId: string;
  actorName: string;
}): FinancialTransaction | null {
  const { organizationId, clusterId, shgId, bill, settings, existingTransactions, actorUserId, actorName } = params;
  // Prevent duplicate posting
  if (
    existingTransactions.some(
      (t) => t.referenceEntityType === 'bazar_purchase_bill' && t.referenceEntityId === bill.id && t.status !== 'rejected' && t.status !== 'reversed'
    )
  ) {
    return null;
  }

  const txId = uid('tx');
  const entries: LedgerEntry[] = [
    {
      id: uid('le'),
      transactionId: txId,
      organizationId,
      clusterId,
      shgId,
      accountHeadId: `ah_${organizationId}_${settings.purchaseAccountCode}`,
      debitPaise: bill.netAmountPaise,
      creditPaise: 0,
      description: `Goods Purchase: ${bill.invoiceNumber} (${bill.partyName})`,
      postingDate: bill.invoiceDate,
    },
    ...(bill.gstAmountPaise > 0
      ? [
          {
            id: uid('le'),
            transactionId: txId,
            organizationId,
            clusterId,
            shgId,
            accountHeadId: `ah_${organizationId}_${settings.gstInputAccountCode}`,
            debitPaise: bill.gstAmountPaise,
            creditPaise: 0,
            description: `GST Input on ${bill.invoiceNumber}`,
            postingDate: bill.invoiceDate,
          },
        ]
      : []),
    {
      id: uid('le'),
      transactionId: txId,
      organizationId,
      clusterId,
      shgId,
      accountHeadId:
        bill.purchaseType === 'cash'
          ? `ah_${organizationId}_1001`
          : `ah_${organizationId}_${settings.creditorAccountCode}`,
      debitPaise: 0,
      creditPaise: bill.grossAmountPaise,
      description:
        bill.purchaseType === 'cash'
          ? `Cash paid for ${bill.invoiceNumber}`
          : `Creditor payable: ${bill.partyName} (${bill.invoiceNumber})`,
      postingDate: bill.invoiceDate,
    },
  ];

  return {
    id: txId,
    organizationId,
    clusterId,
    shgId,
    voucherNumber: `BZP-${bill.invoiceDate.slice(2, 4)}${bill.invoiceDate.slice(5, 7)}-${String(existingTransactions.length + 1).padStart(3, '0')}`,
    referenceNumber: bill.invoiceNumber,
    transactionDate: bill.invoiceDate,
    financialYear: bill.invoiceDate >= '2026-04-01' ? '2026-27' : '2025-26',
    type: 'expense',
    voucherCategory: bill.purchaseType === 'cash' ? 'payment' : 'adjustment',
    paymentMode: bill.purchaseType === 'cash' ? 'cash' : 'journal',
    amountPaise: bill.grossAmountPaise,
    narration: `Bazar Purchase Bill ${bill.invoiceNumber} — ${bill.partyName}`,
    status: 'posted',
    referenceEntityType: 'bazar_purchase_bill',
    referenceEntityId: bill.id,
    entries,
    createdByUserId: actorUserId,
    createdByName: actorName,
    approvedByUserId: actorUserId,
    approvedByName: actorName,
    createdAt: new Date().toISOString(),
    postedAt: new Date().toISOString(),
  };
}

export function buildBazarSalesVoucher(params: {
  organizationId: string;
  invoice: BazarSalesInvoice;
  settings: BazarSettings;
  existingTransactions: FinancialTransaction[];
  actorUserId: string;
  actorName: string;
}): FinancialTransaction | null {
  const { organizationId, invoice, settings, existingTransactions, actorUserId, actorName } = params;
  if (
    existingTransactions.some(
      (t) => t.referenceEntityType === 'bazar_sales_invoice' && t.referenceEntityId === invoice.id && t.status !== 'rejected' && t.status !== 'reversed'
    )
  ) {
    return null;
  }

  const txId = uid('tx');
  // Invoice is raised unpaid: always debit Receivables. The receipt voucher
  // (Dr Cash/Bank, Cr Receivables) settles it — debiting cash here as well
  // would double-count the same money.
  const debitHead = `ah_${organizationId}_${settings.receivableAccountCode}`;

  const entries: LedgerEntry[] = [
    {
      id: uid('le'),
      transactionId: txId,
      organizationId,
      clusterId: invoice.sellerClusterId,
      shgId: invoice.sellerShgId,
      memberId: invoice.sellerMemberId,
      accountHeadId: debitHead,
      debitPaise: invoice.grossAmountPaise,
      creditPaise: 0,
      description: `Bazar Sale ${invoice.invoiceNumber} to ${invoice.buyerName}`,
      postingDate: invoice.invoiceDate,
    },
    {
      id: uid('le'),
      transactionId: txId,
      organizationId,
      clusterId: invoice.sellerClusterId,
      shgId: invoice.sellerShgId,
      memberId: invoice.sellerMemberId,
      accountHeadId: `ah_${organizationId}_${settings.salesAccountCode}`,
      debitPaise: 0,
      creditPaise: invoice.netAmountPaise,
      description: `Sales revenue ${invoice.invoiceNumber}`,
      postingDate: invoice.invoiceDate,
    },
    ...(invoice.gstAmountPaise > 0
      ? [
          {
            id: uid('le'),
            transactionId: txId,
            organizationId,
            clusterId: invoice.sellerClusterId,
            shgId: invoice.sellerShgId,
            memberId: invoice.sellerMemberId,
            accountHeadId: `ah_${organizationId}_${settings.gstOutputAccountCode}`,
            debitPaise: 0,
            creditPaise: invoice.gstAmountPaise,
            description: `GST Output on ${invoice.invoiceNumber}`,
            postingDate: invoice.invoiceDate,
          },
        ]
      : []),
  ];

  return {
    id: txId,
    organizationId,
    clusterId: invoice.sellerClusterId,
    shgId: invoice.sellerShgId,
    memberId: invoice.sellerMemberId,
    voucherNumber: `BZS-${invoice.invoiceDate.slice(2, 4)}${invoice.invoiceDate.slice(5, 7)}-${String(existingTransactions.length + 1).padStart(3, '0')}`,
    referenceNumber: invoice.invoiceNumber,
    transactionDate: invoice.invoiceDate,
    financialYear: invoice.invoiceDate >= '2026-04-01' ? '2026-27' : '2025-26',
    type: 'other_receipt',
    voucherCategory: 'adjustment',
    paymentMode: 'journal',
    amountPaise: invoice.grossAmountPaise,
    narration: `Bazar Sales Invoice ${invoice.invoiceNumber} — ${invoice.buyerName}`,
    status: 'posted',
    referenceEntityType: 'bazar_sales_invoice',
    referenceEntityId: invoice.id,
    entries,
    createdByUserId: actorUserId,
    createdByName: actorName,
    approvedByUserId: actorUserId,
    approvedByName: actorName,
    createdAt: new Date().toISOString(),
    postedAt: new Date().toISOString(),
  };
}

export function buildBazarPaymentVoucher(params: {
  organizationId: string;
  payment: BazarPayment;
  settings: BazarSettings;
  existingTransactions: FinancialTransaction[];
  actorUserId: string;
  actorName: string;
}): FinancialTransaction | null {
  const { organizationId, payment, settings, existingTransactions, actorUserId, actorName } = params;
  if (
    payment.paymentMode === 'credit' ||
    existingTransactions.some(
      (t) => t.referenceEntityType === 'bazar_payment' && t.referenceEntityId === payment.id && t.status !== 'rejected' && t.status !== 'reversed'
    )
  ) {
    return null;
  }

  const txId = uid('tx');
  const liquidHead = payment.paymentMode === 'cash' ? `ah_${organizationId}_1001` : `ah_${organizationId}_1002`;
  const isSupplierPay = payment.direction === 'supplier_payment';
  const isRefund = payment.direction === 'customer_refund';
  // Refund settles the credit balance the sales-return voucher created on
  // Receivables; debiting Sales Return again would double-count the return.
  const counterpartHead = isSupplierPay
    ? `ah_${organizationId}_${settings.creditorAccountCode}`
    : `ah_${organizationId}_${settings.receivableAccountCode}`;

  const entries: LedgerEntry[] = isSupplierPay || isRefund
    ? [
        { id: uid('le'), transactionId: txId, organizationId, clusterId: payment.clusterId, shgId: payment.shgId, memberId: payment.memberId, accountHeadId: counterpartHead, debitPaise: payment.amountPaise, creditPaise: 0, description: `${payment.direction} ${payment.invoiceNumber}`, postingDate: payment.transactionDate },
        { id: uid('le'), transactionId: txId, organizationId, clusterId: payment.clusterId, shgId: payment.shgId, memberId: payment.memberId, accountHeadId: liquidHead, debitPaise: 0, creditPaise: payment.amountPaise, description: `${payment.payee} (${payment.referenceNumber})`, postingDate: payment.transactionDate },
      ]
    : [
        { id: uid('le'), transactionId: txId, organizationId, clusterId: payment.clusterId, shgId: payment.shgId, memberId: payment.memberId, accountHeadId: liquidHead, debitPaise: payment.amountPaise, creditPaise: 0, description: `Receipt from ${payment.payer}`, postingDate: payment.transactionDate },
        { id: uid('le'), transactionId: txId, organizationId, clusterId: payment.clusterId, shgId: payment.shgId, memberId: payment.memberId, accountHeadId: counterpartHead, debitPaise: 0, creditPaise: payment.amountPaise, description: `Against ${payment.invoiceNumber}`, postingDate: payment.transactionDate },
      ];

  return {
    id: txId,
    organizationId,
    clusterId: payment.clusterId,
    shgId: payment.shgId,
    memberId: payment.memberId,
    voucherNumber: `BZPM-${payment.transactionDate.slice(2, 4)}${payment.transactionDate.slice(5, 7)}-${String(existingTransactions.length + 1).padStart(3, '0')}`,
    referenceNumber: payment.referenceNumber,
    transactionDate: payment.transactionDate,
    financialYear: payment.transactionDate >= '2026-04-01' ? '2026-27' : '2025-26',
    type: isSupplierPay || isRefund ? 'expense' : 'other_receipt',
    voucherCategory: isSupplierPay || isRefund ? 'payment' : 'receipt',
    paymentMode: payment.paymentMode === 'other' ? 'bank' : payment.paymentMode,
    amountPaise: payment.amountPaise,
    narration: `Bazar ${payment.direction.replace(/_/g, ' ')}: ${payment.invoiceNumber} (${payment.payer} → ${payment.payee})`,
    status: 'posted',
    referenceEntityType: 'bazar_payment',
    referenceEntityId: payment.id,
    entries,
    createdByUserId: actorUserId,
    createdByName: actorName,
    approvedByUserId: actorUserId,
    approvedByName: actorName,
    createdAt: new Date().toISOString(),
    postedAt: new Date().toISOString(),
  };
}


export function buildBazarSalesReturnVoucher(params: {
  organizationId: string;
  salesReturn: BazarSalesReturn;
  invoice: BazarSalesInvoice;
  netReversalPaise: number;
  gstReversalPaise: number;
  settings: BazarSettings;
  existingTransactions: FinancialTransaction[];
  actorUserId: string;
  actorName: string;
}): FinancialTransaction | null {
  const { organizationId, salesReturn, invoice, netReversalPaise, gstReversalPaise, settings, existingTransactions, actorUserId, actorName } = params;
  if (
    existingTransactions.some(
      (t) => t.referenceEntityType === 'bazar_sales_return' && t.referenceEntityId === salesReturn.id && t.status !== 'rejected' && t.status !== 'reversed'
    )
  ) {
    return null;
  }
  const grossPaise = netReversalPaise + gstReversalPaise;
  if (grossPaise <= 0) return null;
  const txId = uid('tx');
  const base = {
    transactionId: txId,
    organizationId,
    clusterId: invoice.sellerClusterId,
    shgId: invoice.sellerShgId,
    memberId: invoice.sellerMemberId,
    postingDate: salesReturn.returnDate,
  };
  const entries: LedgerEntry[] = [
    ...(netReversalPaise > 0
      ? [{ ...base, id: uid('le'), accountHeadId: `ah_${organizationId}_${settings.salesReturnAccountCode}`, debitPaise: netReversalPaise, creditPaise: 0, description: `Sales return ${salesReturn.returnNumber} against ${invoice.invoiceNumber}` }]
      : []),
    ...(gstReversalPaise > 0
      ? [{ ...base, id: uid('le'), accountHeadId: `ah_${organizationId}_${settings.gstOutputAccountCode}`, debitPaise: gstReversalPaise, creditPaise: 0, description: `GST output reversal on ${salesReturn.returnNumber}` }]
      : []),
    { ...base, id: uid('le'), accountHeadId: `ah_${organizationId}_${settings.receivableAccountCode}`, debitPaise: 0, creditPaise: grossPaise, description: `Receivable reduced / refund payable: ${invoice.buyerName} (${salesReturn.returnNumber})` },
  ];
  return {
    id: txId,
    organizationId,
    clusterId: invoice.sellerClusterId,
    shgId: invoice.sellerShgId,
    memberId: invoice.sellerMemberId,
    voucherNumber: `BZSR-${salesReturn.returnDate.slice(2, 4)}${salesReturn.returnDate.slice(5, 7)}-${String(existingTransactions.length + 1).padStart(3, '0')}`,
    referenceNumber: salesReturn.returnNumber,
    transactionDate: salesReturn.returnDate,
    financialYear: salesReturn.returnDate >= '2026-04-01' ? '2026-27' : '2025-26',
    type: 'expense',
    voucherCategory: 'adjustment',
    paymentMode: 'journal',
    amountPaise: grossPaise,
    narration: `Bazar Sales Return ${salesReturn.returnNumber} — ${invoice.invoiceNumber} (${invoice.buyerName})`,
    status: 'posted',
    referenceEntityType: 'bazar_sales_return',
    referenceEntityId: salesReturn.id,
    entries,
    createdByUserId: actorUserId,
    createdByName: actorName,
    approvedByUserId: actorUserId,
    approvedByName: actorName,
    createdAt: new Date().toISOString(),
    postedAt: new Date().toISOString(),
  };
}

/** Balanced reversal of an existing posted voucher (Dr/Cr swapped). */
export function buildBazarReversalVoucher(params: {
  original: FinancialTransaction;
  referenceEntityType: string;
  referenceEntityId: string;
  narration: string;
  date: string;
  existingTransactions: FinancialTransaction[];
  actorUserId: string;
  actorName: string;
}): FinancialTransaction | null {
  const { original, referenceEntityType, referenceEntityId, narration, date, existingTransactions, actorUserId, actorName } = params;
  if (
    existingTransactions.some(
      (t) => t.referenceEntityType === referenceEntityType && t.referenceEntityId === referenceEntityId && t.status !== 'rejected' && t.status !== 'reversed'
    )
  ) {
    return null;
  }
  const txId = uid('tx');
  return {
    id: txId,
    organizationId: original.organizationId,
    clusterId: original.clusterId,
    shgId: original.shgId,
    memberId: original.memberId,
    voucherNumber: `BZREV-${date.slice(2, 4)}${date.slice(5, 7)}-${String(existingTransactions.length + 1).padStart(3, '0')}`,
    referenceNumber: original.referenceNumber,
    transactionDate: date,
    financialYear: date >= '2026-04-01' ? '2026-27' : '2025-26',
    type: original.type,
    voucherCategory: 'adjustment',
    paymentMode: 'journal',
    amountPaise: original.amountPaise,
    narration,
    status: 'posted',
    referenceEntityType,
    referenceEntityId,
    reversesTransactionId: original.id,
    entries: original.entries.map((e) => ({
      ...e,
      id: uid('le'),
      transactionId: txId,
      debitPaise: e.creditPaise,
      creditPaise: e.debitPaise,
      description: `Reversal: ${e.description}`,
      postingDate: date,
    })),
    createdByUserId: actorUserId,
    createdByName: actorName,
    approvedByUserId: actorUserId,
    approvedByName: actorName,
    createdAt: new Date().toISOString(),
    postedAt: new Date().toISOString(),
  };
}

export function getBazarUnitPricePaise(
  product: BazarProduct,
  buyerType: BazarOrder['buyerType'],
  settings: BazarSettings
): number {
  if (
    settings.allowWholesaleForShgAndCluster &&
    (buyerType === 'shg' || buyerType === 'cluster')
  ) {
    return product.wholesaleRatePaise;
  }
  return product.retailRatePaise;
}

// ============================================================
// GST netting + periodic inventory (COGS) summaries
// ============================================================

export interface GstNettingSummary {
  /** GST charged on sales invoices in the set. */
  outputGstPaise: number;
  /** GST reversed by approved sales returns (mirrors the GL debit to GST Output). */
  returnGstReversalPaise: number;
  /** Output GST after return reversals. */
  netOutputGstPaise: number;
  /** GST paid on approved purchase bills (input credit). */
  inputGstPaise: number;
  /** Net output - input. Negative = excess input credit carried forward. */
  netPayablePaise: number;
}

/**
 * GST position for a set of documents (already scope/date filtered
 * by the caller): net payable = (output GST - return reversal) -
 * input GST. Return reversal uses the same cumulative-qty paise
 * allocation as the sales-return approval in bazarService, so the
 * summary ties to the GST Output GL head (2102) movements those
 * approvals post.
 */
export function computeGstNetting(params: {
  invoices: BazarSalesInvoice[];
  bills: BazarPurchaseBill[];
  salesReturns: BazarSalesReturn[];
}): GstNettingSummary {
  const outputGstPaise = params.invoices.reduce((s, i) => s + i.gstAmountPaise, 0);
  const inputGstPaise = params.bills
    .filter((b) => b.approvalStatus === 'approved')
    .reduce((s, b) => s + b.gstAmountPaise, 0);

  // Cumulative approved returned qty per invoice line.
  const returnedByLine = new Map<string, number>();
  for (const r of params.salesReturns) {
    if (r.approvalStatus !== 'approved') continue;
    const key = `${r.salesInvoiceId}::${r.productId}`;
    returnedByLine.set(key, (returnedByLine.get(key) || 0) + r.returnQuantity);
  }
  let returnGstReversalPaise = 0;
  for (const inv of params.invoices) {
    for (const item of inv.items) {
      const returnedQty = returnedByLine.get(`${inv.id}::${item.productId}`) || 0;
      if (returnedQty <= 0 || item.quantity <= 0) continue;
      returnGstReversalPaise +=
        returnedQty >= item.quantity
          ? item.gstPaise
          : Math.round(item.gstPaise * (returnedQty / item.quantity));
    }
  }

  const netOutputGstPaise = outputGstPaise - returnGstReversalPaise;
  return {
    outputGstPaise,
    returnGstReversalPaise,
    netOutputGstPaise,
    inputGstPaise,
    netPayablePaise: netOutputGstPaise - inputGstPaise,
  };
}

export interface PeriodicCogsSummary {
  openingStockPaise: number;
  purchasesNetPaise: number;
  closingStockPaise: number;
  /** opening + purchases - closing (periodic inventory method). */
  cogsPaise: number;
  netSalesPaise: number;
  grossProfitPaise: number;
}

/**
 * Periodic-inventory COGS for reporting only: purchases are expensed
 * as bought (no per-sale COGS posting), so the P&L view adjusts by
 * opening/closing stock value instead of double-posting the GL.
 * Closing stock therefore appears in the Bazar P&L/BS view even
 * though the inventory GL head is not moved by this summary.
 */
export function computePeriodicCogs(params: {
  openingStockPaise: number;
  purchasesNetPaise: number;
  closingStockPaise: number;
  netSalesPaise: number;
}): PeriodicCogsSummary {
  const cogsPaise =
    params.openingStockPaise + params.purchasesNetPaise - params.closingStockPaise;
  return {
    ...params,
    cogsPaise,
    grossProfitPaise: params.netSalesPaise - cogsPaise,
  };
}
