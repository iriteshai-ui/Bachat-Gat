// ============================================================
// Bachat Gat Bazar Formats Engine
// Stock Formats (1–3) & Sale Formats (1–7) from uploaded official PDFs.
// All amounts stored & calculated in integer paise.
// ============================================================

import { getBazarSettingsForOrg } from './bazarEngine';
import type { BazarDatabaseSlice, BazarProduct } from './bazarTypes';
import { mulPercentPaise } from './money';
import type { Cluster, Member, Shg } from './types';

// ==================== STOCK FORMAT 1: GENERAL STOCK REGISTER ====================
export interface BazarGeneralStockRow {
  srNo: number;
  date: string;
  openingStockQty: number;
  itemGroup: string;
  itemCode: string;
  // Purchase Side
  itemName: string;
  purchaseQty: number;
  purchaseWeightLabel: string;
  purchaseRatePaise: number;
  purchaseReturnQty: number;
  purchaseReturnRatePaise: number;
  purchaseReturnAmountPaise: number;
  purchaseAmountPaise: number;
  // Sale Side
  saleBillNo: string;
  saleQty: number;
  saleWeightLabel: string;
  saleRatePaise: number;
  saleReturnQty: number;
  saleReturnRatePaise: number;
  saleReturnAmountPaise: number;
  // Scrap
  scrapQty: number;
  scrapRatePaise: number;
  scrapAmountPaise: number;
  // Closing Stock
  closingQty: number;
  closingAmountPaise: number;
}

export function computeBazarStockFormat1General(params: {
  bazar: BazarDatabaseSlice;
  organizationId: string;
  fromDate?: string;
  toDate?: string;
  groupCode?: string;
  productId?: string;
}): BazarGeneralStockRow[] {
  const { bazar, organizationId, fromDate, toDate, groupCode, productId } = params;
  const products = bazar.products.filter(
    (p) =>
      p.organizationId === organizationId &&
      (!groupCode || p.groupCode === groupCode) &&
      (!productId || p.id === productId)
  );
  const prodMap = new Map<string, BazarProduct>(products.map((p) => [p.id, p]));
  const movements = bazar.stockMovements
    .filter(
      (m) =>
        m.organizationId === organizationId &&
        m.approvalStatus === 'approved' &&
        prodMap.has(m.productId)
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));

  // Track chronological running stock per productId
  const runningByProd = new Map<string, number>();
  products.forEach((p) => runningByProd.set(p.id, p.openingStockQty));

  const rows: BazarGeneralStockRow[] = [];

  for (const mv of movements) {
    const prod = prodMap.get(mv.productId)!;
    const prevQty = runningByProd.get(prod.id) ?? prod.openingStockQty;
    const isInbound =
      mv.movementType === 'opening' ||
      mv.movementType === 'purchase' ||
      mv.movementType === 'sale_return' ||
      mv.movementType === 'adjustment_in' ||
      mv.movementType === 'transfer_in';
    // No clamping: negative closing stock must stay visible (oversell signal).
    const nextQty =
      mv.movementType === 'opening' ? prevQty : isInbound ? prevQty + mv.quantity : prevQty - mv.quantity;
    runningByProd.set(prod.id, nextQty);

    if (fromDate && mv.date < fromDate) continue;
    if (toDate && mv.date > toDate) continue;

    const pRate = prod.purchaseRatePaise;
    const sRate = prod.retailRatePaise;
    const isPurch = mv.movementType === 'purchase' || mv.movementType === 'adjustment_in' || mv.movementType === 'transfer_in';
    const isPurchRet = mv.movementType === 'purchase_return';
    const isSale = mv.movementType === 'sale' || mv.movementType === 'adjustment_out' || mv.movementType === 'transfer_out';
    const isSaleRet = mv.movementType === 'sale_return';
    const isScrap = mv.movementType === 'scrap' || mv.movementType === 'damaged';

    rows.push({
      srNo: rows.length + 1,
      date: mv.date,
      openingStockQty: prevQty,
      itemGroup: mv.itemGroup,
      itemCode: mv.itemCode,
      itemName: mv.itemName,
      purchaseQty: isPurch ? mv.quantity : 0,
      purchaseWeightLabel: isPurch ? `${mv.quantity} (${mv.weightOrNos})` : '',
      purchaseRatePaise: isPurch ? pRate : 0,
      purchaseReturnQty: isPurchRet ? mv.quantity : 0,
      purchaseReturnRatePaise: isPurchRet ? pRate : 0,
      purchaseReturnAmountPaise: isPurchRet ? mv.quantity * pRate : 0,
      purchaseAmountPaise: isPurch ? mv.quantity * pRate : 0,
      saleBillNo: isSale || isSaleRet ? mv.referenceNumber : '',
      saleQty: isSale ? mv.quantity : 0,
      saleWeightLabel: isSale ? `${mv.quantity} (${mv.weightOrNos})` : '',
      saleRatePaise: isSale ? sRate : 0,
      saleReturnQty: isSaleRet ? mv.quantity : 0,
      saleReturnRatePaise: isSaleRet ? sRate : 0,
      saleReturnAmountPaise: isSaleRet ? mv.quantity * sRate : 0,
      scrapQty: isScrap ? mv.quantity : 0,
      scrapRatePaise: isScrap ? prod.landedCostPaise : 0,
      scrapAmountPaise: isScrap ? mv.quantity * prod.landedCostPaise : 0,
      closingQty: nextQty,
      closingAmountPaise: nextQty * prod.landedCostPaise,
    });
  }

  return rows;
}

// ==================== STOCK FORMAT 2: GROUP / CATEGORY WISE STOCK REPORT ====================
export interface BazarGroupStockRow {
  itemGroup: string;
  date: string;
  openingStockQty: number;
  itemName: string;
  purchaseQty: number;
  purchaseAmountPaise: number;
  saleQty: number;
  saleAmountPaise: number;
  scrapQty: number;
  scrapAmountPaise: number;
  closingQty: number;
  closingAmountPaise: number;
}

export function computeBazarStockFormat2GroupWise(params: {
  bazar: BazarDatabaseSlice;
  organizationId: string;
  fromDate?: string;
  toDate?: string;
  groupCode?: string;
}): {
  rows: BazarGroupStockRow[];
  totals: {
    openingQty: number;
    purchaseQty: number;
    purchaseAmountPaise: number;
    saleQty: number;
    saleAmountPaise: number;
    scrapQty: number;
    scrapAmountPaise: number;
    closingQty: number;
    closingAmountPaise: number;
  };
} {
  const { bazar, organizationId, fromDate, toDate, groupCode } = params;
  const products = bazar.products
    .filter((p) => p.organizationId === organizationId && (!groupCode || p.groupCode === groupCode))
    .sort((a, b) => a.groupCode.localeCompare(b.groupCode) || a.nameEn.localeCompare(b.nameEn));

  const rows: BazarGroupStockRow[] = products.map((p) => {
    const moves = bazar.stockMovements.filter(
      (m) => m.organizationId === organizationId && m.productId === p.id && m.sellerId === p.sellerId && m.approvalStatus === 'approved'
    );
    let open = p.openingStockQty;
    let purch = 0;
    let sale = 0;
    let scrap = 0;
    let latestDate = p.updatedAt;

    for (const mv of moves) {
      if (toDate && mv.date > toDate) continue;
      const before = Boolean(fromDate && mv.date < fromDate);
      const isIn = ['opening', 'purchase', 'sale_return', 'adjustment_in', 'transfer_in'].includes(mv.movementType);
      if (mv.movementType === 'opening') {
        // Documents openingStockQty; do not add it a second time.
        continue;
      }
      if (before) {
        open = isIn ? open + mv.quantity : open - mv.quantity;
        continue;
      }
      if (mv.date > latestDate) latestDate = mv.date;
      if (mv.movementType === 'purchase' || mv.movementType === 'adjustment_in' || mv.movementType === 'transfer_in') {
        purch += mv.quantity;
      } else if (mv.movementType === 'purchase_return') {
        purch -= mv.quantity;
      } else if (mv.movementType === 'sale' || mv.movementType === 'adjustment_out' || mv.movementType === 'transfer_out') {
        sale += mv.quantity;
      } else if (mv.movementType === 'sale_return') {
        sale -= mv.quantity;
      } else if (mv.movementType === 'scrap' || mv.movementType === 'damaged') {
        scrap += mv.quantity;
      }
    }

    const closingQty = open + purch - sale - scrap;
    return {
      itemGroup: p.groupCode,
      date: latestDate,
      openingStockQty: open,
      itemName: `${p.itemCode} — ${p.nameEn} (${p.weight})`,
      purchaseQty: purch,
      purchaseAmountPaise: purch * p.purchaseRatePaise,
      saleQty: sale,
      saleAmountPaise: sale * p.retailRatePaise,
      scrapQty: scrap,
      scrapAmountPaise: scrap * p.landedCostPaise,
      closingQty,
      closingAmountPaise: closingQty * p.landedCostPaise,
    };
  });

  return {
    rows,
    totals: {
      openingQty: rows.reduce((s, r) => s + r.openingStockQty, 0),
      purchaseQty: rows.reduce((s, r) => s + r.purchaseQty, 0),
      purchaseAmountPaise: rows.reduce((s, r) => s + r.purchaseAmountPaise, 0),
      saleQty: rows.reduce((s, r) => s + r.saleQty, 0),
      saleAmountPaise: rows.reduce((s, r) => s + r.saleAmountPaise, 0),
      scrapQty: rows.reduce((s, r) => s + r.scrapQty, 0),
      scrapAmountPaise: rows.reduce((s, r) => s + r.scrapAmountPaise, 0),
      closingQty: rows.reduce((s, r) => s + r.closingQty, 0),
      closingAmountPaise: rows.reduce((s, r) => s + r.closingAmountPaise, 0),
    },
  };
}

// ==================== STOCK FORMAT 3: ITEMWISE STOCK REPORT ====================
export interface BazarItemwiseStockRow {
  date: string;
  openingStockQty: number;
  purchaseQty: number;
  purchaseAmountPaise: number;
  saleQty: number;
  saleAmountPaise: number;
  scrapQty: number;
  scrapAmountPaise: number;
  closingQty: number;
  closingAmountPaise: number;
}

export function computeBazarStockFormat3Itemwise(params: {
  bazar: BazarDatabaseSlice;
  organizationId: string;
  productId: string;
  fromDate?: string;
  toDate?: string;
}): {
  product: BazarProduct | null;
  rows: BazarItemwiseStockRow[];
  closingQty: number;
  closingAmountPaise: number;
} {
  const { bazar, organizationId, productId, fromDate, toDate } = params;
  const prod = bazar.products.find((p) => p.organizationId === organizationId && p.id === productId) || null;
  if (!prod) return { product: null, rows: [], closingQty: 0, closingAmountPaise: 0 };

  const moves = bazar.stockMovements
    .filter((m) => m.organizationId === organizationId && m.productId === prod.id && m.sellerId === prod.sellerId && m.approvalStatus === 'approved')
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));

  let running = prod.openingStockQty;
  const rows: BazarItemwiseStockRow[] = [];

  for (const mv of moves) {
    if (toDate && mv.date > toDate) continue;
    const isIn = ['opening', 'purchase', 'sale_return', 'adjustment_in', 'transfer_in'].includes(mv.movementType);
    const prev = running;
    running = mv.movementType === 'opening' ? running : isIn ? running + mv.quantity : running - mv.quantity;
    if (fromDate && mv.date < fromDate) continue;

    const isP = mv.movementType === 'purchase' || mv.movementType === 'adjustment_in' || mv.movementType === 'transfer_in';
    const isS = mv.movementType === 'sale' || mv.movementType === 'adjustment_out' || mv.movementType === 'transfer_out';
    const isScr = mv.movementType === 'scrap' || mv.movementType === 'damaged';

    rows.push({
      date: mv.date,
      openingStockQty: prev,
      purchaseQty: isP ? mv.quantity : mv.movementType === 'purchase_return' ? -mv.quantity : 0,
      purchaseAmountPaise: isP ? mv.quantity * prod.purchaseRatePaise : mv.movementType === 'purchase_return' ? -(mv.quantity * prod.purchaseRatePaise) : 0,
      saleQty: isS ? mv.quantity : mv.movementType === 'sale_return' ? -mv.quantity : 0,
      saleAmountPaise: isS ? mv.quantity * prod.retailRatePaise : mv.movementType === 'sale_return' ? -(mv.quantity * prod.retailRatePaise) : 0,
      scrapQty: isScr ? mv.quantity : 0,
      scrapAmountPaise: isScr ? mv.quantity * prod.landedCostPaise : 0,
      closingQty: running,
      closingAmountPaise: running * prod.landedCostPaise,
    });
  }

  return {
    product: prod,
    rows,
    closingQty: running,
    closingAmountPaise: running * prod.landedCostPaise,
  };
}

// ==================== SALE FORMATS 1–7 ====================
export interface BazarSaleFormat1Row {
  srNo: number;
  date: string;
  billNo: string;
  memberName: string;
  memberCode: string;
  shgCode: string;
  clusterCode: string;
  itemCode: string;
  itemGroup: string;
  itemName: string;
  qtyWeightLabel: string;
  quantity: number;
  saleRatePaise: number;
  shgDevelopFundPercent: number;
  shgDevelopFundPaise: number;
  saleReturnPaise: number;
  debitPaise: number;
  creditPaise: number;
  payMode: string;
}

export interface BazarSaleFormat2Bill {
  invoiceId: string;
  gstin: string;
  billNo: string;
  date: string;
  paymentMode: string;
  customerName: string;
  shgName: string;
  memberCode: string;
  shgCode: string;
  clusterCode: string;
  items: {
    srNo: number;
    itemCode: string;
    itemName: string;
    qtyWeightLabel: string;
    saleRatePaise: number;
    gstPaise: number;
    shgDevelopFundPaise: number;
    mrpPaise: number;
    amountPaise: number;
  }[];
  grossAmountPaise: number;
  netAmountPaise: number;
  totalGstPaise: number;
  totalDevelopFundPaise: number;
}

export interface BazarSaleFormat3ShgRow {
  srNo: number;
  date: string;
  memberCode: string;
  memberName: string;
  debitPaise: number;
  creditPaise: number;
  shgDevelopFundPaise: number;
}

export interface BazarSaleFormat4DailyRow {
  srNo: number;
  billNo: string;
  clusterCode: string;
  shgCode: string;
  memberCode: string;
  customerName: string;
  debitPaise: number;
  creditPaise: number;
  shgDevelopFundPaise: number;
  payMode: string;
}

export interface BazarSaleFormat5ClusterRow {
  srNo: number;
  shgCode: string;
  shgName: string;
  debitPaise: number;
  creditPaise: number;
  fundDebitPaise: number;
  fundCreditPaise: number;
}

export interface BazarSaleFormat6CategoryRow {
  srNo: number;
  itemGroup: string;
  itemName: string;
  quantity: number;
  amountPaise: number;
}

export interface BazarSaleFormat7ItemRow {
  srNo: number;
  itemCode: string;
  itemName: string;
  itemGroup: string;
  quantity: number;
  amountPaise: number;
}

export function computeBazarSaleFormats1To7(params: {
  bazar: BazarDatabaseSlice;
  organizationId: string;
  clusters: Cluster[];
  shgs: Shg[];
  members: Member[];
  fromDate?: string;
  toDate?: string;
  selectedShgId?: string;
  selectedClusterId?: string;
  selectedDate?: string;
  selectedInvoiceId?: string;
  padShgBillTo20?: boolean;
}) {
  const {
    bazar,
    organizationId,
    clusters,
    shgs,
    members,
    fromDate,
    toDate,
    selectedShgId,
    selectedClusterId,
    selectedDate,
    selectedInvoiceId,
    padShgBillTo20 = true,
  } = params;

  const settings = getBazarSettingsForOrg(bazar, organizationId);
  const devFundPct = settings.shgDevelopFundPercent ?? 2;

  const clusterMap = new Map(clusters.map((c) => [c.id, c]));
  const shgMap = new Map(shgs.map((s) => [s.id, s]));
  const memberMap = new Map(members.map((m) => [m.id, m]));
  const prodMap = new Map(bazar.products.map((p) => [p.id, p]));

  const invoices = bazar.salesInvoices
    .filter(
      (inv) =>
        inv.organizationId === organizationId &&
        (!fromDate || inv.invoiceDate >= fromDate) &&
        (!toDate || inv.invoiceDate <= toDate)
    )
    .sort((a, b) => a.invoiceDate.localeCompare(b.invoiceDate));

  const approvedReturns = bazar.salesReturns.filter(
    (sr) => sr.organizationId === organizationId && sr.approvalStatus === 'approved'
  );
  const returnPaiseFor = (invoiceId: string) =>
    approvedReturns.filter((r) => r.salesInvoiceId === invoiceId).reduce((sum, r) => sum + r.refundAmountPaise, 0);
  const refundPaidFor = (invoiceId: string) =>
    bazar.payments
      .filter((pay) => pay.organizationId === organizationId && pay.direction === 'customer_refund' && pay.salesInvoiceId === invoiceId)
      .reduce((sum, pay) => sum + pay.amountPaise, 0);
  const dueFor = (inv: (typeof invoices)[number]) =>
    Math.max(0, inv.grossAmountPaise - returnPaiseFor(inv.id) - inv.paidAmountPaise + refundPaidFor(inv.id));

  // Format 1: Goods SALE Register (line-by-line across invoices)
  const format1Rows: BazarSaleFormat1Row[] = [];
  for (const inv of invoices) {
    const buyerShg = inv.buyerShgId ? shgMap.get(inv.buyerShgId) : shgMap.get(inv.sellerShgId);
    const buyerClu = inv.buyerClusterId ? clusterMap.get(inv.buyerClusterId) : clusterMap.get(inv.sellerClusterId);
    const buyerMbr = inv.buyerMemberId ? memberMap.get(inv.buyerMemberId) : memberMap.get(inv.sellerMemberId);
    const collectiblePaise = Math.max(0, inv.grossAmountPaise - returnPaiseFor(inv.id));
    const paidRatio = collectiblePaise > 0 ? Math.min(1, Math.max(0, inv.paidAmountPaise - refundPaidFor(inv.id)) / collectiblePaise) : 0;

    for (const it of inv.items) {
      const prod = prodMap.get(it.productId);
      const retPaise = approvedReturns
        .filter((r) => r.salesInvoiceId === inv.id && r.productId === it.productId)
        .reduce((s, r) => s + r.refundAmountPaise, 0);
      const devAmt = mulPercentPaise(it.unitPricePaise * it.quantity - it.discountPaise, devFundPct);
      const debitPaise = Math.round(it.totalPaise * paidRatio); // Realized Cash / Bank / UPI
      const creditPaise = Math.max(0, it.totalPaise - debitPaise); // Credit / Pending Balance

      format1Rows.push({
        srNo: format1Rows.length + 1,
        date: inv.invoiceDate,
        billNo: inv.invoiceNumber,
        memberName: buyerMbr ? buyerMbr.fullNameEn : inv.buyerName,
        memberCode: buyerMbr?.memberCode || '-',
        shgCode: buyerShg?.code || inv.sellerShgId,
        clusterCode: buyerClu?.code || inv.sellerClusterId,
        itemCode: it.itemCode,
        itemGroup: prod?.groupCode || it.categoryName,
        itemName: it.itemName,
        qtyWeightLabel: `${it.quantity} × ${it.weight}`,
        quantity: it.quantity,
        saleRatePaise: it.unitPricePaise,
        shgDevelopFundPercent: devFundPct,
        shgDevelopFundPaise: devAmt,
        saleReturnPaise: retPaise,
        debitPaise,
        creditPaise,
        payMode: inv.paymentMode.toUpperCase(),
      });
    }
  }

  // Format 2: Sale Bill (For SHG Member) — CASH - CREDIT
  const targetInv =
    invoices.find((i) => i.id === selectedInvoiceId) || invoices[0] || null;
  const format2Bill: BazarSaleFormat2Bill | null = targetInv
    ? (() => {
        const bShg = targetInv.buyerShgId ? shgMap.get(targetInv.buyerShgId) : shgMap.get(targetInv.sellerShgId);
        const bClu = targetInv.buyerClusterId ? clusterMap.get(targetInv.buyerClusterId) : clusterMap.get(targetInv.sellerClusterId);
        const bMbr = targetInv.buyerMemberId ? memberMap.get(targetInv.buyerMemberId) : memberMap.get(targetInv.sellerMemberId);
        const billItems = targetInv.items.map((it, idx) => {
          const prod = prodMap.get(it.productId);
          const taxable = it.unitPricePaise * it.quantity - it.discountPaise;
          return {
            srNo: idx + 1,
            itemCode: it.itemCode,
            itemName: it.itemName,
            qtyWeightLabel: `${it.quantity} (${it.weight})`,
            saleRatePaise: it.unitPricePaise,
            gstPaise: it.gstPaise,
            shgDevelopFundPaise: mulPercentPaise(taxable, devFundPct),
            mrpPaise: prod?.mrpPaise || it.unitPricePaise,
            amountPaise: it.totalPaise,
          };
        });
        return {
          invoiceId: targetInv.id,
          // Never fabricate a GSTIN (and never derive one from a bank account number).
          gstin: 'UNREGISTERED',
          billNo: targetInv.invoiceNumber,
          date: targetInv.invoiceDate,
          paymentMode: targetInv.paymentMode.toUpperCase(),
          customerName: targetInv.buyerName,
          shgName: bShg?.nameEn || targetInv.sellerName,
          memberCode: bMbr?.memberCode || '-',
          shgCode: bShg?.code || '-',
          clusterCode: bClu?.code || '-',
          items: billItems,
          grossAmountPaise: targetInv.grossAmountPaise,
          netAmountPaise: targetInv.netAmountPaise,
          totalGstPaise: targetInv.gstAmountPaise,
          totalDevelopFundPaise: billItems.reduce((s, i) => s + i.shgDevelopFundPaise, 0),
        };
      })()
    : null;

  // Format 3: Sale Bill - for SHG (20-row layout)
  const shgForF3 = (selectedShgId ? shgMap.get(selectedShgId) : shgs[0]) || null;
  const f3Invoices = shgForF3
    ? invoices.filter((i) => i.buyerShgId === shgForF3.id || i.sellerShgId === shgForF3.id)
    : invoices;
  const format3Rows: BazarSaleFormat3ShgRow[] = f3Invoices.map((inv, idx) => {
    const mbr = inv.buyerMemberId ? memberMap.get(inv.buyerMemberId) : memberMap.get(inv.sellerMemberId);
    const debitPaise = inv.paidAmountPaise;
    const creditPaise = dueFor(inv);
    return {
      srNo: idx + 1,
      date: inv.invoiceDate,
      memberCode: mbr?.memberCode || '-',
      memberName: mbr ? mbr.fullNameEn : inv.buyerName,
      debitPaise,
      creditPaise,
      shgDevelopFundPaise: mulPercentPaise(inv.netAmountPaise, devFundPct),
    };
  });
  if (padShgBillTo20 && format3Rows.length < 20) {
    for (let i = format3Rows.length; i < 20; i++) {
      format3Rows.push({ srNo: i + 1, date: '', memberCode: '', memberName: '', debitPaise: 0, creditPaise: 0, shgDevelopFundPaise: 0 });
    }
  }

  // Format 4: Daily Sale Report
  const dailyInvoices = selectedDate ? invoices.filter((i) => i.invoiceDate === selectedDate) : invoices;
  const format4Rows: BazarSaleFormat4DailyRow[] = dailyInvoices.map((inv, idx) => {
    const bShg = inv.buyerShgId ? shgMap.get(inv.buyerShgId) : shgMap.get(inv.sellerShgId);
    const bClu = inv.buyerClusterId ? clusterMap.get(inv.buyerClusterId) : clusterMap.get(inv.sellerClusterId);
    const bMbr = inv.buyerMemberId ? memberMap.get(inv.buyerMemberId) : memberMap.get(inv.sellerMemberId);
    return {
      srNo: idx + 1,
      billNo: inv.invoiceNumber,
      clusterCode: bClu?.code || '-',
      shgCode: bShg?.code || '-',
      memberCode: bMbr?.memberCode || '-',
      customerName: inv.buyerName,
      debitPaise: inv.paidAmountPaise,
      creditPaise: dueFor(inv),
      shgDevelopFundPaise: mulPercentPaise(inv.netAmountPaise, devFundPct),
      payMode: inv.paymentMode.toUpperCase(),
    };
  });

  // Format 5: Cluster wise Sale Report
  const cluForF5 = (selectedClusterId ? clusterMap.get(selectedClusterId) : clusters[0]) || null;
  const cluShgs = cluForF5 ? shgs.filter((s) => s.clusterId === cluForF5.id) : shgs;
  const format5Rows: BazarSaleFormat5ClusterRow[] = cluShgs.map((shg, idx) => {
    // Attribute each invoice ONCE, to the selling SHG. Matching buyer
    // SHG as well counted every intra-cluster sale twice across the
    // rows (debit, credit and the dev-fund credit alike), so the
    // cluster total exceeded the invoices it summarises. The
    // dev-fund credit is a memo slice of the sale amount already in
    // debit+credit — it must not be added on top of them.
    const shgInvs = invoices.filter((i) => i.sellerShgId === shg.id);
    const debitPaise = shgInvs.reduce((s, i) => s + i.paidAmountPaise, 0);
    const creditPaise = shgInvs.reduce((s, i) => s + dueFor(i), 0);
    const devFundCredit = shgInvs.reduce((s, i) => s + mulPercentPaise(i.netAmountPaise, devFundPct), 0);
    return {
      srNo: idx + 1,
      shgCode: shg.code,
      shgName: shg.nameEn,
      debitPaise,
      creditPaise,
      fundDebitPaise: 0,
      fundCreditPaise: devFundCredit,
    };
  });

  // Format 6: Item's Group OR Category wise Sale Report
  const catMap = new Map<string, { itemGroup: string; itemName: string; quantity: number; amountPaise: number }>();
  for (const inv of invoices) {
    for (const it of inv.items) {
      const grp = prodMap.get(it.productId)?.groupCode || it.categoryName;
      const key = `${grp}__${it.itemName}`;
      const cur = catMap.get(key);
      if (cur) {
        cur.quantity += it.quantity;
        cur.amountPaise += it.totalPaise;
      } else {
        catMap.set(key, { itemGroup: grp, itemName: it.itemName, quantity: it.quantity, amountPaise: it.totalPaise });
      }
    }
  }
  const format6Rows: BazarSaleFormat6CategoryRow[] = Array.from(catMap.values())
    .sort((a, b) => a.itemGroup.localeCompare(b.itemGroup) || a.itemName.localeCompare(b.itemName))
    .map((r, i) => ({ srNo: i + 1, ...r }));

  // Format 7: Item wise Sale Report
  const itmMap = new Map<string, { itemCode: string; itemName: string; itemGroup: string; quantity: number; amountPaise: number }>();
  for (const inv of invoices) {
    for (const it of inv.items) {
      const grp = prodMap.get(it.productId)?.groupCode || it.categoryName;
      const cur = itmMap.get(it.itemCode);
      if (cur) {
        cur.quantity += it.quantity;
        cur.amountPaise += it.totalPaise;
      } else {
        itmMap.set(it.itemCode, {
          itemCode: it.itemCode,
          itemName: it.itemName,
          itemGroup: grp,
          quantity: it.quantity,
          amountPaise: it.totalPaise,
        });
      }
    }
  }
  const format7Rows: BazarSaleFormat7ItemRow[] = Array.from(itmMap.values())
    .sort((a, b) => a.itemCode.localeCompare(b.itemCode))
    .map((r, i) => ({ srNo: i + 1, ...r }));

  return {
    devFundPct,
    format1Rows,
    format2Bill,
    format3Shg: shgForF3,
    format3Rows,
    format4Rows,
    format5Cluster: cluForF5,
    format5Rows,
    format6Rows,
    format7Rows,
  };
}
