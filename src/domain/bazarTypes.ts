// ============================================================
// Bachat Gat Bazar — Integrated Marketplace & Inventory Types
// Links strictly to existing ERP Organizations, Clusters, SHGs, and Members.
// All monetary values are stored in integer paise (1 INR = 100 paise).
// ============================================================

export interface BazarCategory {
  id: string;
  organizationId: string;
  groupCode: string;
  nameEn: string;
  nameMr: string;
  subcategories: { id: string; nameEn: string; nameMr: string }[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BazarUnit {
  id: string;
  organizationId: string;
  code: string;
  nameEn: string;
  nameMr: string;
  active: boolean;
}

export interface BazarSettings {
  organizationId: string;
  bazarEnabled: boolean;
  allowCrossClusterTrade: boolean;
  allowCreditSales: boolean;
  allowWholesaleForShgAndCluster: boolean;
  requireProductApproval: boolean;
  requireSellerApproval: boolean;
  defaultGstPercent: number;
  shgDevelopFundPercent?: number;
  // Configurable Accounting Account Head Codes (linked to ERP AccountHead)
  purchaseAccountCode: string; // e.g. '5101' Goods Purchase Account
  creditorAccountCode: string; // e.g. '2101' Sundry Creditors
  salesAccountCode: string; // e.g. '4101' Bazar Sales Account
  receivableAccountCode: string; // e.g. '1102' Customer Receivable Account
  inventoryAccountCode: string; // e.g. '1101' Inventory / Stock Account
  gstInputAccountCode: string; // e.g. '1103' GST Input Credit
  gstOutputAccountCode: string; // e.g. '2102' GST Output Payable
  purchaseReturnAccountCode: string; // e.g. '5102' Purchase Return
  salesReturnAccountCode: string; // e.g. '4102' Sales Return
}

export type BazarApprovalStatus = 'draft' | 'submitted' | 'under_review' | 'approved' | 'rejected';

export interface BazarSeller {
  id: string;
  organizationId: string;
  clusterId: string;
  shgId: string;
  memberId: string; // Links strictly to existing ERP Member
  memberNameEn: string;
  memberNameMr: string;
  shgNameEn: string;
  clusterNameEn: string;
  mobile: string;
  address: string;
  shopNameEn?: string;
  shopNameMr?: string;
  registrationDate: string;
  approvalStatus: BazarApprovalStatus;
  approvedByName?: string;
  approvedAt?: string;
  rejectionReason?: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BazarProduct {
  id: string;
  organizationId: string;
  sellerClusterId: string;
  sellerShgId: string;
  sellerMemberId: string;
  sellerId: string;
  itemCode: string;
  groupCode: string;
  nameEn: string;
  nameMr: string;
  categoryId: string;
  categoryName: string;
  subcategoryName: string;
  description: string;
  imageUrl?: string;
  unit: string; // Kg, Gram, Litre, Millilitre, Piece, Packet, Box, Dozen, etc.
  weight: string; // e.g., '500g', '1 Kg'
  sku: string;
  barcode?: string;
  purchaseRatePaise: number;
  directExpensePaise: number;
  landedCostPaise: number;
  wholesaleRatePaise: number;
  retailRatePaise: number;
  mrpPaise: number;
  gstPercent: number;
  discountPaise: number;
  openingStockQty: number;
  availableQty: number;
  minimumStockQty: number;
  approvalStatus: BazarApprovalStatus;
  approvedByName?: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BazarSupplier {
  id: string;
  organizationId: string;
  name: string;
  gstNumber?: string;
  mobile: string;
  address: string;
  openingBalancePaise: number; // positive = payable credit balance
  active: boolean;
  createdAt: string;
}

export interface BazarPurchaseItem {
  id: string;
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
  gstAmountPaise: number;
  netAmountPaise: number;
  totalAmountPaise: number;
  directExpensePaise: number;
  landedCostPerUnitPaise: number;
  wholesaleRatePaise: number;
  retailRatePaise: number;
  mrpPaise: number;
}

export interface BazarPurchaseBill {
  id: string;
  organizationId: string;
  clusterId?: string;
  shgId?: string;
  sellerId?: string; // Inventory owner SHG/Seller
  serialNumber: string;
  supplierId: string;
  partyName: string;
  invoiceNumber: string;
  invoiceDate: string;
  gstNumber?: string;
  purchaseType: 'cash' | 'credit';
  items: BazarPurchaseItem[];
  netAmountPaise: number;
  gstAmountPaise: number;
  grossAmountPaise: number;
  approvalStatus: BazarApprovalStatus;
  stockPosted: boolean; // Prevents duplicate stock on edit/re-approve
  accountingPosted: boolean;
  transactionId?: string;
  createdByUserId: string;
  createdByName: string;
  approvedByName?: string;
  approvedAt?: string;
  rejectionReason?: string;
  createdAt: string;
  updatedAt: string;
}

// Format 1: Goods Inward Register
export interface BazarGoodsInward {
  id: string;
  organizationId: string;
  clusterId?: string;
  shgId?: string;
  sellerId?: string;
  purchaseBillId: string;
  serialNumber: number;
  invoiceNumber: string;
  date: string;
  partyName: string;
  category: string;
  productId: string;
  itemName: string;
  weightOrNos: string;
  quantity: number;
  schemeOrDiscountPaise: number;
  gstPercent: number;
  gstAmountPaise: number;
  netRatePaise: number;
  totalPaise: number;
  directExpensePaise: number;
  landCostPaise: number;
  saleReturnQty: number;
  profitMarginPercent: number;
  wholesaleQty: number;
  wholesaleRatePaise: number;
  retailRatePaise: number;
  mrpPaise: number;
  remarks?: string;
}

// Format 2: Goods Purchase Register
export interface BazarPurchaseRegisterRow {
  id: string;
  organizationId: string;
  purchaseBillId: string;
  serialNumber: number;
  date: string;
  invoiceNumber: string;
  partyName: string;
  itemGroup: string;
  itemCode: string;
  productId: string;
  itemName: string;
  quantityWeightOrNos: string;
  quantity: number;
  purchaseRatePaise: number;
  schemeOrDiscountPaise: number;
  gstPaise: number;
  amountDebitPaise: number;
  amountCreditPaise: number;
  purchaseType: 'cash' | 'credit';
}

// Format 3: Stock Movements (per seller/SHG inventory owner)
export type StockMovementType =
  | 'opening'
  | 'purchase'
  | 'purchase_return'
  | 'sale'
  | 'sale_return'
  | 'scrap'
  | 'damaged'
  | 'adjustment_in'
  | 'adjustment_out'
  | 'transfer_in'
  | 'transfer_out';

export interface BazarStockMovement {
  id: string;
  organizationId: string;
  clusterId?: string;
  shgId: string;
  sellerId: string;
  productId: string;
  itemCode: string;
  itemGroup: string;
  itemName: string;
  movementType: StockMovementType;
  date: string;
  referenceNumber: string; // Invoice / Sale Bill / Adjustment Ref
  partyName?: string;
  quantity: number; // positive quantity; direction determined by movementType
  weightOrNos: string;
  approvalStatus: 'approved' | 'pending' | 'rejected';
  notes?: string;
  createdByName: string;
  createdAt: string;
}

// Format 4 & 5: Sundry Creditor Transactions
export interface BazarCreditorTransaction {
  id: string;
  organizationId: string;
  supplierId: string;
  partyName: string;
  date: string;
  invoiceNumber: string;
  txKind: 'credit_purchase' | 'purchase_return' | 'supplier_payment' | 'opening';
  purchaseReturnOrCreditNote?: string;
  paymentDetails?: string;
  debitPaise: number; // Payment or Purchase Return reduces payable
  creditPaise: number; // Credit Purchase increases payable
  purchaseBillId?: string;
  transactionId?: string;
  createdAt: string;
}

// Page 2: Goods Demand Form / Inventory (NOT FOR ACCOUNTING)
export interface BazarDemandLineItem {
  id: string;
  serialNumber: number;
  category: string;
  productId?: string;
  itemName: string;
  weight: string;
  quantity: number;
}

export interface BazarDemandForm {
  id: string;
  organizationId: string;
  clusterId: string;
  shgId: string;
  memberId?: string;
  serialNumber: string;
  date: string;
  deliveryDate: string;
  items: BazarDemandLineItem[];
  orderByName: string;
  checkedByName?: string;
  deliveryByName?: string;
  status: BazarApprovalStatus | 'converted_to_order';
  convertedOrderId?: string;
  notes?: string;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export type BuyerType = 'individual_member' | 'shg' | 'cluster';

export type OrderStatus =
  | 'order_submitted'
  | 'seller_review'
  | 'accepted'
  | 'rejected'
  | 'confirmed'
  | 'processing'
  | 'ready_for_delivery'
  | 'dispatched'
  | 'delivered'
  | 'completed'
  | 'cancelled'
  | 'partially_fulfilled';

export interface BazarOrderItem {
  id: string;
  productId: string;
  itemCode: string;
  itemName: string;
  itemNameMr?: string;
  categoryName: string;
  quantity: number;
  fulfilledQty: number;
  weight: string;
  unit: string;
  unitPricePaise: number;
  discountPaise: number;
  gstPercent: number;
  gstPaise: number;
  totalPaise: number;
}

export interface BazarOrder {
  id: string;
  orderNumber: string;
  orderDate: string;
  buyerType: BuyerType;
  buyerMemberId?: string;
  buyerShgId?: string;
  buyerClusterId?: string;
  buyerOrganizationId: string;
  buyerName: string;
  sellerMemberId: string;
  sellerShgId: string;
  sellerClusterId: string;
  sellerId: string;
  sellerName: string;
  isBulkOrder: boolean;
  demandFormId?: string;
  items: BazarOrderItem[];
  subtotalPaise: number;
  discountPaise: number;
  gstPaise: number;
  totalAmountPaise: number;
  deliveryDate: string;
  deliveryAddress: string;
  paymentMode: 'cash' | 'bank' | 'upi' | 'credit';
  paymentStatus: 'pending' | 'partial' | 'paid' | 'refunded';
  paidAmountPaise: number;
  orderStatus: OrderStatus;
  rejectionReason?: string;
  salesInvoiceId?: string;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface BazarSalesInvoice {
  id: string;
  organizationId: string;
  invoiceNumber: string;
  invoiceDate: string;
  orderId: string;
  orderNumber: string;
  sellerMemberId: string;
  sellerShgId: string;
  sellerClusterId: string;
  sellerId: string;
  sellerName: string;
  buyerType: BuyerType;
  buyerMemberId?: string;
  buyerShgId?: string;
  buyerClusterId?: string;
  buyerName: string;
  items: BazarOrderItem[];
  netAmountPaise: number;
  discountPaise: number;
  gstAmountPaise: number;
  grossAmountPaise: number;
  paymentMode: 'cash' | 'bank' | 'upi' | 'credit';
  paymentStatus: 'pending' | 'partial' | 'paid' | 'refunded';
  paidAmountPaise: number;
  finalized: boolean;
  transactionId?: string;
  createdByUserId: string;
  createdAt: string;
}

export interface BazarSalesReturn {
  id: string;
  organizationId: string;
  returnNumber: string;
  salesInvoiceId: string;
  originalInvoiceNumber: string;
  returnDate: string;
  buyerName: string;
  sellerId: string;
  sellerShgId: string;
  sellerName: string;
  productId: string;
  itemName: string;
  returnQuantity: number;
  returnReason: string;
  refundAmountPaise: number;
  settlementType: 'refund' | 'credit_adjustment';
  approvalStatus: BazarApprovalStatus;
  transactionId?: string;
  createdByUserId: string;
  createdAt: string;
}

export interface BazarPayment {
  id: string;
  organizationId: string;
  clusterId?: string;
  shgId?: string;
  memberId?: string;
  transactionId: string; // unique reference TX ID
  transactionDate: string;
  direction: 'customer_receipt' | 'supplier_payment' | 'customer_refund';
  invoiceNumber: string;
  salesInvoiceId?: string;
  orderId?: string;
  purchaseBillId?: string;
  supplierId?: string;
  payer: string;
  payee: string;
  amountPaise: number;
  paymentMode: 'cash' | 'bank' | 'upi' | 'credit' | 'other';
  referenceNumber: string;
  paymentStatus: 'pending' | 'partial' | 'paid' | 'refunded';
  approvalStatus: BazarApprovalStatus;
  remarks?: string;
  accountingTransactionId?: string;
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
}

export interface BazarApproval {
  id: string;
  organizationId: string;
  entityType:
    | 'seller_registration'
    | 'product_listing'
    | 'purchase_bill'
    | 'purchase_return'
    | 'stock_adjustment'
    | 'bulk_order'
    | 'sales_return'
    | 'payment';
  entityId: string;
  title: string;
  summary: string;
  amountPaise?: number;
  requestedByUserId: string;
  requestedByName: string;
  status: 'pending' | 'approved' | 'rejected';
  approvedByName?: string;
  rejectionReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BazarAuditLog {
  id: string;
  organizationId: string;
  clusterId?: string;
  shgId?: string;
  memberId?: string;
  actorUserId: string;
  actorName: string;
  actorRole: string;
  action: string;
  resource: string;
  entityId: string;
  previousValue?: string;
  newValue?: string;
  details: string;
  timestamp: string;
}

export interface BazarCartItem {
  userId: string;
  organizationId: string;
  productId: string;
  quantity: number;
}

export interface BazarDatabaseSlice {
  settings: BazarSettings[];
  categories: BazarCategory[];
  units: BazarUnit[];
  sellers: BazarSeller[];
  products: BazarProduct[];
  suppliers: BazarSupplier[];
  purchaseBills: BazarPurchaseBill[];
  goodsInward: BazarGoodsInward[];
  purchaseRegister: BazarPurchaseRegisterRow[];
  stockMovements: BazarStockMovement[];
  creditorTransactions: BazarCreditorTransaction[];
  demands: BazarDemandForm[];
  orders: BazarOrder[];
  salesInvoices: BazarSalesInvoice[];
  salesReturns: BazarSalesReturn[];
  payments: BazarPayment[];
  approvals: BazarApproval[];
  auditLogs: BazarAuditLog[];
  cart: BazarCartItem[];
  wishlistProductIds: string[];
}
