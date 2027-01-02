import React, { useMemo, useState } from 'react';
import i18n from '../../i18n';
import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import {
  computeBazarSaleFormats1To7,
  computeBazarStockFormat1General,
  computeBazarStockFormat2GroupWise,
  computeBazarStockFormat3Itemwise,
} from '../../domain/bazarFormatsEngine';
import type { BazarDatabaseSlice } from '../../domain/bazarTypes';
import { formatCurrency } from '../../domain/money';
import type { Cluster, Member, Shg } from '../../domain/types';
import { exportToCsv, exportToExcel } from '../../services/exportUtils';
import { Button, Card, inputCls } from '../ui';

interface BazarFormatsViewProps {
  mode: 'stock' | 'sale';
  bazar: BazarDatabaseSlice;
  organizationId: string;
  clusters: Cluster[];
  shgs: Shg[];
  members: Member[];
  fromDate: string;
  toDate: string;
  /** Role+plan export decision from the caller (evaluateExportAccess). */
  canExport?: boolean;
  /** Called when export is clicked but denied, so the caller can toast the reason. */
  onExportDenied?: () => void;
}

export const BazarFormatsView: React.FC<BazarFormatsViewProps> = ({
  mode,
  bazar,
  organizationId,
  clusters,
  shgs,
  members,
  fromDate,
  toDate,
  canExport = false,
  onExportDenied,
}) => {
  const orgProducts = useMemo(
    () => bazar.products.filter((p) => p.organizationId === organizationId),
    [bazar.products, organizationId]
  );
  const orgInvoices = useMemo(
    () => bazar.salesInvoices.filter((i) => i.organizationId === organizationId),
    [bazar.salesInvoices, organizationId]
  );
  const orgCategories = useMemo(
    () => bazar.categories.filter((c) => c.organizationId === organizationId),
    [bazar.categories, organizationId]
  );

  const [stockFmt, setStockFmt] = useState<1 | 2 | 3>(1);
  const [saleFmt, setSaleFmt] = useState<1 | 2 | 3 | 4 | 5 | 6 | 7>(1);
  const [groupFilter, setGroupFilter] = useState('');
  const [selectedProductId, setSelectedProductId] = useState(orgProducts[0]?.id || '');
  const [selectedInvoiceId, setSelectedInvoiceId] = useState(orgInvoices[0]?.id || '');
  const [selectedShgId, setSelectedShgId] = useState(shgs[0]?.id || '');
  const [selectedClusterId, setSelectedClusterId] = useState(clusters[0]?.id || '');
  const [dailyDate, setDailyDate] = useState('');

  const stock1 = useMemo(
    () =>
      computeBazarStockFormat1General({
        bazar,
        organizationId,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        groupCode: groupFilter || undefined,
      }),
    [bazar, organizationId, fromDate, toDate, groupFilter]
  );

  const stock2 = useMemo(
    () =>
      computeBazarStockFormat2GroupWise({
        bazar,
        organizationId,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        groupCode: groupFilter || undefined,
      }),
    [bazar, organizationId, fromDate, toDate, groupFilter]
  );

  const stock3 = useMemo(
    () =>
      computeBazarStockFormat3Itemwise({
        bazar,
        organizationId,
        productId: selectedProductId || orgProducts[0]?.id || '',
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      }),
    [bazar, organizationId, selectedProductId, orgProducts, fromDate, toDate]
  );

  const saleFormats = useMemo(
    () =>
      computeBazarSaleFormats1To7({
        bazar,
        organizationId,
        clusters,
        shgs,
        members,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        selectedShgId: selectedShgId || shgs[0]?.id,
        selectedClusterId: selectedClusterId || clusters[0]?.id,
        selectedDate: dailyDate || undefined,
        selectedInvoiceId: selectedInvoiceId || orgInvoices[0]?.id,
      }),
    [bazar, organizationId, clusters, shgs, members, fromDate, toDate, selectedShgId, selectedClusterId, dailyDate, selectedInvoiceId, orgInvoices]
  );

  const fmtInr = (p: number) => (p / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const handleExport = (asExcel: boolean) => {
    if (!canExport) { onExportDenied?.(); return; }
    const save = (name: string, title: string, headers: string[], rows: (string | number)[][], footer?: (string | number)[]) => {
      if (asExcel) exportToExcel(`${name}.xls`, title, headers, rows, footer);
      else exportToCsv(`${name}.csv`, headers, rows, footer);
    };

    if (mode === 'stock') {
      if (stockFmt === 1) {
        save(
          'Bazar_General_Stock_Register_Format_1',
          i18n.t('ui.generalStockRegisterFormat1'),
          [i18n.t('ui.sNo3527'), i18n.t('app.date'), i18n.t('ui.openingStock'), i18n.t('ui.itemGroup'), i18n.t('ui.itemCode'), i18n.t('ui.itemName'), i18n.t('ui.purchQty'), i18n.t('ui.purchRate'), i18n.t('ui.purchRetQ'), i18n.t('ui.purchRetRt'), i18n.t('ui.purchRetAmt'), i18n.t('ui.purchAmt'), i18n.t('ui.saleBillNo'), i18n.t('ui.saleQty'), i18n.t('ui.saleRate'), i18n.t('ui.saleRetQty'), i18n.t('ui.saleRetRt'), i18n.t('ui.saleRetAmt'), i18n.t('ui.scrapQty'), i18n.t('ui.scrapRt'), i18n.t('ui.scrapAmt'), i18n.t('ui.closingQty'), i18n.t('ui.closingAmt')],
          stock1.map((r) => [r.srNo, r.date, r.openingStockQty, r.itemGroup, r.itemCode, r.itemName, r.purchaseQty, r.purchaseRatePaise / 100, r.purchaseReturnQty, r.purchaseReturnRatePaise / 100, r.purchaseReturnAmountPaise / 100, r.purchaseAmountPaise / 100, r.saleBillNo, r.saleQty, r.saleRatePaise / 100, r.saleReturnQty, r.saleReturnRatePaise / 100, r.saleReturnAmountPaise / 100, r.scrapQty, r.scrapRatePaise / 100, r.scrapAmountPaise / 100, r.closingQty, r.closingAmountPaise / 100])
        );
      } else if (stockFmt === 2) {
        save(
          'Bazar_Group_Stock_Report_Format_2',
          "Item's Group / Category wise STOCK REPORT (Format - 2)",
          [i18n.t('ui.itemSGroup'), i18n.t('app.date'), i18n.t('ui.openingStock'), i18n.t('ui.itemSName'), i18n.t('ui.purchaseQty'), i18n.t('ui.purchaseAmt'), i18n.t('ui.saleQty'), i18n.t('ui.saleAmt'), i18n.t('ui.scrapQtye40f'), i18n.t('ui.scrapAmt'), i18n.t('ui.closingQty'), i18n.t('ui.closingAmt')],
          stock2.rows.map((r) => [r.itemGroup, r.date, r.openingStockQty, r.itemName, r.purchaseQty, r.purchaseAmountPaise / 100, r.saleQty, r.saleAmountPaise / 100, r.scrapQty, r.scrapAmountPaise / 100, r.closingQty, r.closingAmountPaise / 100]),
          [i18n.t('app.total'), '', stock2.totals.openingQty, '', stock2.totals.purchaseQty, stock2.totals.purchaseAmountPaise / 100, stock2.totals.saleQty, stock2.totals.saleAmountPaise / 100, stock2.totals.scrapQty, stock2.totals.scrapAmountPaise / 100, stock2.totals.closingQty, stock2.totals.closingAmountPaise / 100]
        );
      } else {
        save(
          'Bazar_Itemwise_Stock_Report_Format_3',
          i18n.t('ui.itemwiseStockReportName', { name: stock3.product?.nameEn || '' }),
          [i18n.t('app.date'), i18n.t('ui.openingStock'), i18n.t('ui.purchaseQty'), i18n.t('ui.purchaseAmt'), i18n.t('ui.saleQty'), i18n.t('ui.saleAmt'), i18n.t('ui.scrapQtye40f'), i18n.t('ui.scrapAmt'), i18n.t('ui.closingQtyc7e0'), i18n.t('ui.closingAmt')],
          stock3.rows.map((r) => [r.date, r.openingStockQty, r.purchaseQty, r.purchaseAmountPaise / 100, r.saleQty, r.saleAmountPaise / 100, r.scrapQty, r.scrapAmountPaise / 100, r.closingQty, r.closingAmountPaise / 100])
        );
      }
      return;
    }

    // Sale Exports (1-7)
    if (saleFmt === 1) {
      save(
        'Goods_Sale_Register_Format_1',
        i18n.t('ui.goodsSaleRegisterFormat1'),
        [i18n.t('ui.sNo3527'), i18n.t('app.date'), i18n.t('ui.billNo'), i18n.t('ui.membersName'), i18n.t('ui.memberId'), i18n.t('ui.shgId'), i18n.t('ui.clusterId'), i18n.t('ui.itemCode'), i18n.t('ui.itemGroup'), i18n.t('ui.itemName'), i18n.t('ui.qtyKgNos'), i18n.t('ui.saleRate'), i18n.t('ui.shgDevFund'), i18n.t('ui.shgDevAmt'), i18n.t('ui.saleReturn'), i18n.t('finance.debit'), i18n.t('finance.credit'), i18n.t('ui.payMode')],
        saleFormats.format1Rows.map((r) => [r.srNo, r.date, r.billNo, r.memberName, r.memberCode, r.shgCode, r.clusterCode, r.itemCode, r.itemGroup, r.itemName, r.qtyWeightLabel, r.saleRatePaise / 100, r.shgDevelopFundPercent, r.shgDevelopFundPaise / 100, r.saleReturnPaise / 100, r.debitPaise / 100, r.creditPaise / 100, r.payMode])
      );
    } else if (saleFmt === 2 && saleFormats.format2Bill) {
      const b = saleFormats.format2Bill;
      save(
        `Sale_Bill_${b.billNo}_Format_2`,
        i18n.t('ui.saleBillFormat2Bill', { bill: b.billNo }),
        [i18n.t('ui.sNo3527'), i18n.t('ui.itemCode'), i18n.t('ui.itemName'), i18n.t('ui.quantityWtNosee1b'), i18n.t('ui.saleRate'), 'GST', i18n.t('ui.shgDevelopmentFund'), i18n.t('ui.mrp'), i18n.t('ui.amount')],
        b.items.map((it) => [it.srNo, it.itemCode, it.itemName, it.qtyWeightLabel, it.saleRatePaise / 100, it.gstPaise / 100, it.shgDevelopFundPaise / 100, it.mrpPaise / 100, it.amountPaise / 100]),
        ['Gross Amount', '', '', '', '', '', '', '', b.grossAmountPaise / 100]
      );
    } else if (saleFmt === 3) {
      save(
        'Sale_Bill_SHG_Format_3',
        i18n.t('ui.saleBillFormat3Name', { name: saleFormats.format3Shg?.nameEn || '' }),
        [i18n.t('ui.sNo3527'), i18n.t('app.date'), i18n.t('ui.memberId'), i18n.t('ui.membersName'), i18n.t('finance.debit'), i18n.t('finance.credit'), i18n.t('ui.shgDevelopmentFund')],
        saleFormats.format3Rows.filter((r) => r.date).map((r) => [r.srNo, r.date, r.memberCode, r.memberName, r.debitPaise / 100, r.creditPaise / 100, r.shgDevelopFundPaise / 100])
      );
    } else if (saleFmt === 4) {
      save(
        'Daily_Sale_Report_Format_4',
        i18n.t('ui.dailySaleReportFormat4'),
        [i18n.t('ui.sNo3527'), i18n.t('ui.billNo'), i18n.t('ui.clusterId'), i18n.t('ui.shgId'), i18n.t('ui.memId'), i18n.t('ui.customerName2ea9'), i18n.t('finance.debit'), i18n.t('finance.credit'), i18n.t('ui.shgDevelopFund'), i18n.t('ui.payModebeec')],
        saleFormats.format4Rows.map((r) => [r.srNo, r.billNo, r.clusterCode, r.shgCode, r.memberCode, r.customerName, r.debitPaise / 100, r.creditPaise / 100, r.shgDevelopFundPaise / 100, r.payMode])
      );
    } else if (saleFmt === 5) {
      save(
        'Cluster_Wise_Sale_Report_Format_5',
        i18n.t('ui.clusterSaleReportName', { name: saleFormats.format5Cluster?.nameEn || '' }),
        [i18n.t('ui.sNo3527'), i18n.t('ui.shgId'), i18n.t('ui.shgName'), i18n.t('ui.amountDebit'), i18n.t('ui.amountCredit'), i18n.t('ui.shgDevelopFundDebitMemo'), i18n.t('ui.shgDevelopFundCreditMemoIncludedInSaleAmount')],
        saleFormats.format5Rows.map((r) => [r.srNo, r.shgCode, r.shgName, r.debitPaise / 100, r.creditPaise / 100, r.fundDebitPaise / 100, r.fundCreditPaise / 100])
      );
    } else if (saleFmt === 6) {
      save(
        'Category_Wise_Sale_Report_Format_6',
        "Item's Group OR Category wise Sale Report (Format - 6)",
        [i18n.t('ui.sNo3527'), i18n.t('ui.itemGroup'), i18n.t('ui.itemName'), i18n.t('ui.quantity'), i18n.t('ui.amount')],
        saleFormats.format6Rows.map((r) => [r.srNo, r.itemGroup, r.itemName, r.quantity, r.amountPaise / 100])
      );
    } else if (saleFmt === 7) {
      save(
        'Item_Wise_Sale_Report_Format_7',
        i18n.t('ui.itemWiseSaleReportFormat7'),
        [i18n.t('ui.sNo3527'), i18n.t('ui.itemCode'), i18n.t('ui.itemName'), i18n.t('ui.itemGroup'), i18n.t('ui.quantity'), i18n.t('ui.amount')],
        saleFormats.format7Rows.map((r) => [r.srNo, r.itemCode, r.itemName, r.itemGroup, r.quantity, r.amountPaise / 100])
      );
    }
  };

  if (fromDate && toDate && fromDate > toDate) {
    return (
      <Card>
        <p className="text-sm text-rose-800">
          Invalid date range: From Date ({fromDate}) is after To Date ({toDate}). No format is
          shown or exported until the range is fixed.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card
        title={mode === 'stock' ? i18n.t('ui.bazarStockReportFormats13') : i18n.t('ui.bazarSaleReportFormats17')}
        subtitle={i18n.t('ui.officialStructuredFormatsDerivedLiveFromAppra3a26e')} className="no-print"
        action={
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" variant="outline" onClick={() => handleExport(false)}><Download className="w-3.5 h-3.5" /> CSV (Format {mode === 'stock' ? stockFmt : saleFmt})</Button>
            <Button size="sm" variant="outline" onClick={() => handleExport(true)}><FileSpreadsheet className="w-3.5 h-3.5" /> Excel (Format {mode === 'stock' ? stockFmt : saleFmt})</Button>
            <Button size="sm" onClick={() => window.print()}><Printer className="w-3.5 h-3.5" /> {i18n.t('app.printPdf')}</Button>
          </div>
        }
      >
        {mode === 'stock' ? (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {[
                { id: 1 as const, label: i18n.t('ui.format1GeneralStockRegister') },
                { id: 2 as const, label: i18n.t('ui.format2GroupCategoryWiseStockReport') },
                { id: 3 as const, label: i18n.t('ui.format3ItemwiseStockReport') },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStockFmt(f.id)}
                  className={`p-2.5 rounded-lg border text-left text-xs font-semibold transition-colors ${
                    stockFmt === f.id ? 'bg-navy-800 text-white border-navy-800' : 'bg-surface-muted/60 hover:bg-navy-50 text-navy-900 border-surface-border'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-3 text-xs pt-2 border-t border-surface-border">
              {(stockFmt === 1 || stockFmt === 2) && (
                <div className="flex items-center gap-2">
                  <span className="text-slate-600 font-medium">{i18n.t('ui.itemGroup311a')}</span>
                  <select className={inputCls} value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)}>
                    <option value="">{i18n.t('ui.allItemGroups')}</option>
                    {orgCategories.map((c) => <option key={c.id} value={c.groupCode}>{c.groupCode} — {c.nameEn}</option>)}
                  </select>
                </div>
              )}
              {stockFmt === 3 && (
                <div className="flex items-center gap-2">
                  <span className="text-slate-600 font-medium">{i18n.t('ui.selectItem')}</span>
                  <select className={inputCls} value={selectedProductId} onChange={(e) => setSelectedProductId(e.target.value)}>
                    {orgProducts.map((p) => <option key={p.id} value={p.id}>{p.itemCode} — {p.nameEn} ({p.groupCode})</option>)}
                  </select>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {[
                { id: 1 as const, label: i18n.t('ui.format1GoodsSaleRegister') },
                { id: 2 as const, label: i18n.t('ui.format2SaleBillShgMember') },
                { id: 3 as const, label: i18n.t('ui.format3SaleBillForShg') },
                { id: 4 as const, label: i18n.t('ui.format4DailySaleReport') },
                { id: 5 as const, label: i18n.t('ui.format5ClusterWiseSaleReport') },
                { id: 6 as const, label: i18n.t('ui.format6GroupCategorySaleReport') },
                { id: 7 as const, label: i18n.t('ui.format7ItemWiseSaleReport') },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSaleFmt(f.id)}
                  className={`p-2.5 rounded-lg border text-left text-xs font-semibold transition-colors ${
                    saleFmt === f.id ? 'bg-navy-800 text-white border-navy-800' : 'bg-surface-muted/60 hover:bg-navy-50 text-navy-900 border-surface-border'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-3 text-xs pt-2 border-t border-surface-border">
              {saleFmt === 2 && (
                <div className="flex items-center gap-2">
                  <span className="text-slate-600 font-medium">{i18n.t('ui.selectBillNo')}</span>
                  <select className={inputCls} value={selectedInvoiceId} onChange={(e) => setSelectedInvoiceId(e.target.value)}>
                    {orgInvoices.map((i) => <option key={i.id} value={i.id}>{i.invoiceNumber} — {i.buyerName}</option>)}
                  </select>
                </div>
              )}
              {saleFmt === 3 && (
                <div className="flex items-center gap-2">
                  <span className="text-slate-600 font-medium">{i18n.t('ui.selectShg')}</span>
                  <select className={inputCls} value={selectedShgId} onChange={(e) => setSelectedShgId(e.target.value)}>
                    {shgs.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.nameEn}</option>)}
                  </select>
                </div>
              )}
              {saleFmt === 4 && (
                <div className="flex items-center gap-2">
                  <span className="text-slate-600 font-medium">{i18n.t('ui.filterDateOptional')}</span>
                  <input type="date" className={inputCls} value={dailyDate} onChange={(e) => setDailyDate(e.target.value)} />
                </div>
              )}
              {saleFmt === 5 && (
                <div className="flex items-center gap-2">
                  <span className="text-slate-600 font-medium">{i18n.t('ui.selectCluster')}</span>
                  <select className={inputCls} value={selectedClusterId} onChange={(e) => setSelectedClusterId(e.target.value)}>
                    {clusters.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.nameEn}</option>)}
                  </select>
                </div>
              )}
            </div>
          </div>
        )}
      </Card>

      {/* ============ STOCK FORMAT 1 ============ */}
      {mode === 'stock' && stockFmt === 1 && (
        <Card>
          <h3 className="text-center text-base font-bold text-navy-900 border-b-2 border-navy-900 pb-2 mb-3">{i18n.t('ui.generalStockRegisterFormat1')} </h3>
          <div className="overflow-x-auto border border-slate-400 rounded">
            <table className="w-full text-[10px] border-collapse whitespace-nowrap">
              <thead className="bg-navy-900 text-white">
                <tr>
                  <th rowSpan={3} className="border border-navy-700 px-1.5 py-1.5">{i18n.t('ui.sNo')}</th>
                  <th rowSpan={3} className="border border-navy-700 px-2 py-1.5">{i18n.t('app.date')}</th>
                  <th rowSpan={3} className="border border-navy-700 px-1.5 py-1.5 text-right">{i18n.t('ui.openingStock')}</th>
                  <th rowSpan={3} className="border border-navy-700 px-1.5 py-1.5">{i18n.t('ui.itemGroup')}</th>
                  <th rowSpan={3} className="border border-navy-700 px-1.5 py-1.5">{i18n.t('ui.itemCode')}</th>
                  <th colSpan={7} className="border border-navy-700 px-2 py-1 text-center bg-navy-800">{i18n.t('ui.purchaseSide')}</th>
                  <th colSpan={6} className="border border-navy-700 px-2 py-1 text-center bg-slate-800">{i18n.t('ui.saleSide')}</th>
                  <th colSpan={3} rowSpan={2} className="border border-navy-700 px-2 py-1 text-center">{i18n.t('ui.scrap')}</th>
                  <th colSpan={2} className="border border-navy-700 px-2 py-1 text-center bg-emerald-900">{i18n.t('ui.stock')}</th>
                </tr>
                <tr>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-1">{i18n.t('ui.itemName')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-1.5 py-1 text-right">{i18n.t('ui.quantityKgNos')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-1.5 py-1 text-right">{i18n.t('ui.rate')}</th>
                  <th colSpan={3} className="border border-navy-700 px-1.5 py-1 text-center">{i18n.t('ui.purchaseReturn')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-1.5 py-1 text-right">{i18n.t('ui.amount')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-1.5 py-1">{i18n.t('ui.saleBillNo')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-1.5 py-1 text-right">{i18n.t('ui.quantityWtNos')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-1.5 py-1 text-right">{i18n.t('ui.rate')}</th>
                  <th colSpan={3} className="border border-navy-700 px-1.5 py-1 text-center">{i18n.t('ui.saleReturn')}</th>
                  <th colSpan={2} className="border border-navy-700 px-2 py-1 text-center">{i18n.t('ui.closingStock')}</th>
                </tr>
                <tr>
                  <th className="border border-navy-700 px-1 py-1 text-right">{i18n.t('ui.quantityQ')}</th>
                  <th className="border border-navy-700 px-1 py-1 text-right">RT</th>
                  <th className="border border-navy-700 px-1 py-1 text-right">{i18n.t('ui.amt')}</th>
                  <th className="border border-navy-700 px-1 py-1 text-right">{i18n.t('ui.qtye36b')}</th>
                  <th className="border border-navy-700 px-1 py-1 text-right">RT</th>
                  <th className="border border-navy-700 px-1 py-1 text-right">{i18n.t('ui.amt')}</th>
                  <th className="border border-navy-700 px-1 py-1 text-right">{i18n.t('ui.qtye36b')}</th>
                  <th className="border border-navy-700 px-1 py-1 text-right">RT</th>
                  <th className="border border-navy-700 px-1 py-1 text-right">{i18n.t('ui.amt')}</th>
                  <th className="border border-navy-700 px-1.5 py-1 text-right">{i18n.t('ui.quantity')}</th>
                  <th className="border border-navy-700 px-1.5 py-1 text-right">{i18n.t('ui.amount')}</th>
                </tr>
              </thead>
              <tbody>
                {stock1.map((r) => (
                  <tr key={r.srNo} className="hover:bg-navy-50/30">
                    <td className="border border-slate-300 px-1.5 py-1 text-center tabular-nums">{r.srNo}</td>
                    <td className="border border-slate-300 px-2 py-1">{r.date}</td>
                    <td className="border border-slate-300 px-1.5 py-1 text-right tabular-nums">{r.openingStockQty}</td>
                    <td className="border border-slate-300 px-1.5 py-1">{r.itemGroup}</td>
                    <td className="border border-slate-300 px-1.5 py-1 font-mono">{r.itemCode}</td>
                    <td className="border border-slate-300 px-2 py-1 font-medium">{r.itemName}</td>
                    <td className="border border-slate-300 px-1.5 py-1 text-right">{r.purchaseQty > 0 ? r.purchaseWeightLabel : ''}</td>
                    <td className="border border-slate-300 px-1.5 py-1 text-right tabular-nums">{r.purchaseRatePaise > 0 ? fmtInr(r.purchaseRatePaise) : ''}</td>
                    <td className="border border-slate-300 px-1 py-1 text-right">{r.purchaseReturnQty || ''}</td>
                    <td className="border border-slate-300 px-1 py-1 text-right">{r.purchaseReturnRatePaise ? fmtInr(r.purchaseReturnRatePaise) : ''}</td>
                    <td className="border border-slate-300 px-1 py-1 text-right">{r.purchaseReturnAmountPaise ? fmtInr(r.purchaseReturnAmountPaise) : ''}</td>
                    <td className="border border-slate-300 px-1.5 py-1 text-right tabular-nums font-semibold">{r.purchaseAmountPaise ? fmtInr(r.purchaseAmountPaise) : ''}</td>
                    <td className="border border-slate-300 px-1.5 py-1 font-mono">{r.saleBillNo}</td>
                    <td className="border border-slate-300 px-1.5 py-1 text-right">{r.saleQty > 0 ? r.saleWeightLabel : ''}</td>
                    <td className="border border-slate-300 px-1.5 py-1 text-right tabular-nums">{r.saleRatePaise ? fmtInr(r.saleRatePaise) : ''}</td>
                    <td className="border border-slate-300 px-1 py-1 text-right">{r.saleReturnQty || ''}</td>
                    <td className="border border-slate-300 px-1 py-1 text-right">{r.saleReturnRatePaise ? fmtInr(r.saleReturnRatePaise) : ''}</td>
                    <td className="border border-slate-300 px-1 py-1 text-right">{r.saleReturnAmountPaise ? fmtInr(r.saleReturnAmountPaise) : ''}</td>
                    <td className="border border-slate-300 px-1 py-1 text-right">{r.scrapQty || ''}</td>
                    <td className="border border-slate-300 px-1 py-1 text-right">{r.scrapRatePaise ? fmtInr(r.scrapRatePaise) : ''}</td>
                    <td className="border border-slate-300 px-1 py-1 text-right">{r.scrapAmountPaise ? fmtInr(r.scrapAmountPaise) : ''}</td>
                    <td className="border border-slate-300 px-1.5 py-1 text-right font-bold text-navy-900 tabular-nums">{r.closingQty}</td>
                    <td className="border border-slate-300 px-1.5 py-1 text-right font-bold text-navy-900 tabular-nums">{fmtInr(r.closingAmountPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* ============ STOCK FORMAT 2 ============ */}
      {mode === 'stock' && stockFmt === 2 && (
        <Card>
          <h3 className="text-center text-base font-bold text-navy-900 border-b-2 border-navy-900 pb-2 mb-3">
            Item&apos;s Group / Category wise STOCK REPORT (Format - 2)
          </h3>
          <div className="overflow-x-auto border border-slate-400 rounded">
            <table className="w-full text-[11px] border-collapse whitespace-nowrap">
              <thead className="bg-navy-900 text-white">
                <tr>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-2">Item&apos;s Group</th>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-2">{i18n.t('app.date')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-2 text-right">{i18n.t('ui.openingStock')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-2 text-left">Item&apos;s Name</th>
                  <th colSpan={2} className="border border-navy-700 px-2 py-1 text-center">{i18n.t('ui.purchase')}</th>
                  <th colSpan={2} className="border border-navy-700 px-2 py-1 text-center">{i18n.t('ui.sale')}</th>
                  <th colSpan={2} className="border border-navy-700 px-2 py-1 text-center">{i18n.t('ui.scrap')}</th>
                  <th colSpan={2} className="border border-navy-700 px-2 py-1 text-center">{i18n.t('ui.closingStock')}</th>
                </tr>
                <tr>
                  <th className="border border-navy-700 px-2 py-1 text-right">{i18n.t('ui.quantityWtNos')}</th>
                  <th className="border border-navy-700 px-2 py-1 text-right">{i18n.t('ui.amount')}</th>
                  <th className="border border-navy-700 px-2 py-1 text-right">{i18n.t('ui.quantityWtNos')}</th>
                  <th className="border border-navy-700 px-2 py-1 text-right">{i18n.t('ui.amount')}</th>
                  <th className="border border-navy-700 px-2 py-1 text-right">{i18n.t('ui.qtyWtNos')}</th>
                  <th className="border border-navy-700 px-2 py-1 text-right">{i18n.t('ui.amount')}</th>
                  <th className="border border-navy-700 px-2 py-1 text-right">{i18n.t('ui.quantity')}</th>
                  <th className="border border-navy-700 px-2 py-1 text-right">{i18n.t('ui.amount')}</th>
                </tr>
              </thead>
              <tbody>
                {stock2.rows.map((r, i) => (
                  <tr key={i} className="hover:bg-navy-50/30">
                    <td className="border border-slate-300 px-2 py-1.5 font-mono">{r.itemGroup}</td>
                    <td className="border border-slate-300 px-2 py-1.5">{r.date}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{r.openingStockQty}</td>
                    <td className="border border-slate-300 px-2 py-1.5 font-medium">{r.itemName}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{r.purchaseQty}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{formatCurrency(r.purchaseAmountPaise)}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{r.saleQty}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{formatCurrency(r.saleAmountPaise)}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{r.scrapQty}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{formatCurrency(r.scrapAmountPaise)}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right font-bold tabular-nums">{r.closingQty}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right font-bold tabular-nums">{formatCurrency(r.closingAmountPaise)}</td>
                  </tr>
                ))}
                <tr className="bg-navy-100 font-bold text-navy-950">
                  <td colSpan={2} className="border border-slate-400 px-2 py-2 text-right">{i18n.t('app.total')}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{stock2.totals.openingQty}</td>
                  <td className="border border-slate-400 px-2 py-2" />
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{stock2.totals.purchaseQty}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{formatCurrency(stock2.totals.purchaseAmountPaise)}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{stock2.totals.saleQty}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{formatCurrency(stock2.totals.saleAmountPaise)}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{stock2.totals.scrapQty}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{formatCurrency(stock2.totals.scrapAmountPaise)}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{stock2.totals.closingQty}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{formatCurrency(stock2.totals.closingAmountPaise)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* ============ STOCK FORMAT 3 ============ */}
      {mode === 'stock' && stockFmt === 3 && (
        <Card>
          <h3 className="text-center text-base font-bold text-navy-900 border-b-2 border-navy-900 pb-2 mb-3">{i18n.t('ui.itemwiseStockReportFormat3')} </h3>
          <div className="mb-3 bg-navy-50/70 border border-surface-border rounded-lg px-3 py-2 text-xs grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div><strong>Item&apos;s Name :</strong> {stock3.product ? `${stock3.product.itemCode} — ${stock3.product.nameEn}` : '-'}</div>
            <div><strong>Item&apos;s Group :</strong> {stock3.product?.groupCode || '-'}</div>
          </div>
          <div className="overflow-x-auto border border-slate-400 rounded">
            <table className="w-full text-[11px] border-collapse">
              <thead className="bg-navy-900 text-white">
                <tr>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-2">{i18n.t('app.date')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-2 text-right">{i18n.t('ui.openingStock')}</th>
                  <th colSpan={2} className="border border-navy-700 px-2 py-1 text-center">{i18n.t('ui.purchase')}</th>
                  <th colSpan={2} className="border border-navy-700 px-2 py-1 text-center">{i18n.t('ui.sale')}</th>
                  <th colSpan={2} className="border border-navy-700 px-2 py-1 text-center">{i18n.t('ui.scrap9a12')}</th>
                  <th colSpan={2} className="border border-navy-700 px-2 py-1 text-center">{i18n.t('ui.closingStock4b4a')}</th>
                </tr>
                <tr>
                  <th className="border border-navy-700 px-2 py-1 text-right">{i18n.t('ui.quantity')}</th>
                  <th className="border border-navy-700 px-2 py-1 text-right">{i18n.t('ui.amount')}</th>
                  <th className="border border-navy-700 px-2 py-1 text-right">{i18n.t('ui.quantity')}</th>
                  <th className="border border-navy-700 px-2 py-1 text-right">{i18n.t('ui.amount')}</th>
                  <th className="border border-navy-700 px-2 py-1 text-right">{i18n.t('ui.qty3c06')}</th>
                  <th className="border border-navy-700 px-2 py-1 text-right">{i18n.t('ui.amta4dc')}</th>
                  <th className="border border-navy-700 px-2 py-1 text-right">{i18n.t('ui.qtye36b')}</th>
                  <th className="border border-navy-700 px-2 py-1 text-right">{i18n.t('ui.amount')}</th>
                </tr>
              </thead>
              <tbody>
                {stock3.rows.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="border border-slate-300 px-3 py-6 text-center text-slate-500">
                      Opening Stock: {stock3.product?.openingStockQty || 0} units • No stock movements recorded yet for this item.
                    </td>
                  </tr>
                ) : (
                  stock3.rows.map((r, i) => (
                    <tr key={i} className="hover:bg-navy-50/30">
                      <td className="border border-slate-300 px-2 py-1.5">{r.date}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{r.openingStockQty}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{r.purchaseQty}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{formatCurrency(r.purchaseAmountPaise)}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{r.saleQty}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{formatCurrency(r.saleAmountPaise)}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{r.scrapQty}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{formatCurrency(r.scrapAmountPaise)}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right font-bold tabular-nums">{r.closingQty}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right font-bold tabular-nums">{formatCurrency(r.closingAmountPaise)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* ============ SALE FORMAT 1 ============ */}
      {mode === 'sale' && saleFmt === 1 && (
        <Card>
          <h3 className="text-center text-base font-bold text-navy-900 border-b-2 border-navy-900 pb-2 mb-3">{i18n.t('ui.goodsSaleRegisterFormat1')} </h3>
          <div className="overflow-x-auto border border-slate-400 rounded">
            <table className="w-full text-[10px] border-collapse whitespace-nowrap">
              <thead className="bg-navy-900 text-white">
                <tr>
                  <th rowSpan={2} className="border border-navy-700 px-1.5 py-1.5">{i18n.t('ui.sNo')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-1.5">{i18n.t('app.date')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-1.5">{i18n.t('ui.billNo')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-1.5 text-left">Member&apos;s Name</th>
                  <th rowSpan={2} className="border border-navy-700 px-1.5 py-1.5">{i18n.t('ui.memberId')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-1.5 py-1.5">{i18n.t('ui.shgId')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-1.5 py-1.5">{i18n.t('ui.clusterId')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-1.5 py-1.5">{i18n.t('ui.itemCode')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-1.5 py-1.5">{i18n.t('ui.itemGroup')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-1.5 text-left">{i18n.t('ui.itemName')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-1.5 py-1.5 text-right">{i18n.t('ui.quantityKgNos')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-1.5 py-1.5 text-right">{i18n.t('ui.saleRate')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-1.5 py-1.5 text-right">{i18n.t('ui.shgDevelopFund0c17')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-1.5 py-1.5 text-right">{i18n.t('ui.shgDevelopAmount')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-1.5 py-1.5 text-right">{i18n.t('ui.saleReturn')}</th>
                  <th colSpan={2} className="border border-navy-700 px-2 py-1 text-center">{i18n.t('app.amount')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-1.5 py-1.5 text-center">{i18n.t('ui.payMode')}</th>
                </tr>
                <tr>
                  <th className="border border-navy-700 px-1.5 py-1 text-right">{i18n.t('finance.debit')}</th>
                  <th className="border border-navy-700 px-1.5 py-1 text-right">{i18n.t('finance.credit')}</th>
                </tr>
              </thead>
              <tbody>
                {saleFormats.format1Rows.map((r) => (
                  <tr key={r.srNo} className="hover:bg-navy-50/30">
                    <td className="border border-slate-300 px-1.5 py-1 text-center">{r.srNo}</td>
                    <td className="border border-slate-300 px-2 py-1">{r.date}</td>
                    <td className="border border-slate-300 px-2 py-1 font-mono font-semibold">{r.billNo}</td>
                    <td className="border border-slate-300 px-2 py-1 font-medium">{r.memberName}</td>
                    <td className="border border-slate-300 px-1.5 py-1 font-mono">{r.memberCode}</td>
                    <td className="border border-slate-300 px-1.5 py-1 font-mono">{r.shgCode}</td>
                    <td className="border border-slate-300 px-1.5 py-1 font-mono">{r.clusterCode}</td>
                    <td className="border border-slate-300 px-1.5 py-1 font-mono">{r.itemCode}</td>
                    <td className="border border-slate-300 px-1.5 py-1">{r.itemGroup}</td>
                    <td className="border border-slate-300 px-2 py-1">{r.itemName}</td>
                    <td className="border border-slate-300 px-1.5 py-1 text-right">{r.qtyWeightLabel}</td>
                    <td className="border border-slate-300 px-1.5 py-1 text-right tabular-nums">{fmtInr(r.saleRatePaise)}</td>
                    <td className="border border-slate-300 px-1.5 py-1 text-right">{r.shgDevelopFundPercent}%</td>
                    <td className="border border-slate-300 px-1.5 py-1 text-right tabular-nums">{fmtInr(r.shgDevelopFundPaise)}</td>
                    <td className="border border-slate-300 px-1.5 py-1 text-right tabular-nums">{fmtInr(r.saleReturnPaise)}</td>
                    <td className="border border-slate-300 px-1.5 py-1 text-right tabular-nums text-emerald-700 font-semibold">{fmtInr(r.debitPaise)}</td>
                    <td className="border border-slate-300 px-1.5 py-1 text-right tabular-nums text-amber-700 font-semibold">{fmtInr(r.creditPaise)}</td>
                    <td className="border border-slate-300 px-1.5 py-1 text-center">{r.payMode}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* ============ SALE FORMAT 2 ============ */}
      {mode === 'sale' && saleFmt === 2 && saleFormats.format2Bill && (
        <Card>
          <div className="text-center border-b-2 border-navy-900 pb-2 mb-3">
            <h3 className="text-base font-bold text-navy-900">{i18n.t('ui.saleBillFormat2ForShgMember')}</h3>
            <p className="text-xs font-semibold text-slate-600">CASH - CREDIT ({saleFormats.format2Bill.paymentMode})</p>
          </div>
          <div className="mb-3 bg-navy-50/70 border border-surface-border rounded-lg p-3 text-xs grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div><strong>{i18n.t('ui.billNo26b9')}</strong> <span className="font-mono">{saleFormats.format2Bill.billNo}</span></div>
            <div><strong>{i18n.t('ui.date')}</strong> {saleFormats.format2Bill.date}</div>
            <div><strong>{i18n.t('ui.gstinNo')}</strong> <span className="font-mono">{saleFormats.format2Bill.gstin}</span></div>
            <div><strong>{i18n.t('ui.customerName')}</strong> {saleFormats.format2Bill.customerName}</div>
            <div><strong>{i18n.t('ui.shgName146f')}</strong> {saleFormats.format2Bill.shgName}</div>
            <div><strong>Member&apos;s ID :</strong> <span className="font-mono">{saleFormats.format2Bill.memberCode}</span></div>
            <div><strong>{i18n.t('ui.shgId2d53')}</strong> <span className="font-mono">{saleFormats.format2Bill.shgCode}</span></div>
            <div><strong>{i18n.t('ui.clusterId11b2')}</strong> <span className="font-mono">{saleFormats.format2Bill.clusterCode}</span></div>
          </div>
          <div className="overflow-x-auto border border-slate-400 rounded">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-navy-900 text-white">
                <tr>
                  <th className="border border-navy-700 px-2 py-2">{i18n.t('ui.sNo')}</th>
                  <th className="border border-navy-700 px-2 py-2">{i18n.t('ui.itemCode')}</th>
                  <th className="border border-navy-700 px-2 py-2 text-left">{i18n.t('ui.itemName')}</th>
                  <th className="border border-navy-700 px-2 py-2 text-right">{i18n.t('ui.quantityWtNosee1b')}</th>
                  <th className="border border-navy-700 px-2 py-2 text-right">{i18n.t('ui.saleRate')}</th>
                  <th className="border border-navy-700 px-2 py-2 text-right">GST</th>
                  <th className="border border-navy-700 px-2 py-2 text-right">{i18n.t('ui.shgDevelopmentFund')}</th>
                  <th className="border border-navy-700 px-2 py-2 text-right">{i18n.t('ui.mrp')}</th>
                  <th className="border border-navy-700 px-2 py-2 text-right">{i18n.t('ui.amount')}</th>
                </tr>
              </thead>
              <tbody>
                {saleFormats.format2Bill.items.map((it) => (
                  <tr key={it.srNo}>
                    <td className="border border-slate-300 px-2 py-2 text-center">{it.srNo}</td>
                    <td className="border border-slate-300 px-2 py-2 font-mono">{it.itemCode}</td>
                    <td className="border border-slate-300 px-2 py-2 font-medium">{it.itemName}</td>
                    <td className="border border-slate-300 px-2 py-2 text-right">{it.qtyWeightLabel}</td>
                    <td className="border border-slate-300 px-2 py-2 text-right tabular-nums">{fmtInr(it.saleRatePaise)}</td>
                    <td className="border border-slate-300 px-2 py-2 text-right tabular-nums">{fmtInr(it.gstPaise)}</td>
                    <td className="border border-slate-300 px-2 py-2 text-right tabular-nums">{fmtInr(it.shgDevelopFundPaise)}</td>
                    <td className="border border-slate-300 px-2 py-2 text-right tabular-nums">{fmtInr(it.mrpPaise)}</td>
                    <td className="border border-slate-300 px-2 py-2 text-right font-bold tabular-nums">{fmtInr(it.amountPaise)}</td>
                  </tr>
                ))}
                <tr className="bg-slate-50 font-bold">
                  <td colSpan={5} className="border border-slate-400 px-3 py-2 text-right">{i18n.t('ui.grossAmount')}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{fmtInr(saleFormats.format2Bill.totalGstPaise)}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{fmtInr(saleFormats.format2Bill.totalDevelopFundPaise)}</td>
                  <td className="border border-slate-400" />
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{formatCurrency(saleFormats.format2Bill.grossAmountPaise)}</td>
                </tr>
                <tr className="bg-navy-100 font-bold text-navy-950">
                  <td colSpan={8} className="border border-slate-400 px-3 py-2 text-right">{i18n.t('ui.netAmountf873')}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{formatCurrency(saleFormats.format2Bill.netAmountPaise)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* ============ SALE FORMAT 3 ============ */}
      {mode === 'sale' && saleFmt === 3 && (
        <Card>
          <h3 className="text-center text-base font-bold text-navy-900 border-b-2 border-navy-900 pb-2 mb-3">{i18n.t('ui.saleBillForShgFormat3')} </h3>
          <div className="mb-3 bg-navy-50/70 border border-surface-border rounded-lg px-3 py-2 text-xs grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div><strong>{i18n.t('ui.shgName146f')}</strong> {saleFormats.format3Shg?.nameEn || '-'}</div>
            <div><strong>{i18n.t('ui.shgId2d53')}</strong> <span className="font-mono">{saleFormats.format3Shg?.code || '-'}</span></div>
            <div><strong>{i18n.t('ui.clusterId11b2')}</strong> <span className="font-mono">{clusters.find((c) => c.id === saleFormats.format3Shg?.clusterId)?.code || '-'}</span></div>
          </div>
          <div className="overflow-x-auto border border-slate-400 rounded">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-navy-900 text-white">
                <tr>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-2 text-center w-12">{i18n.t('ui.sNo')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-2">{i18n.t('app.date')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-2">{i18n.t('ui.memberId')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-2 text-left">Member&apos;s Name</th>
                  <th colSpan={2} className="border border-navy-700 px-2 py-1 text-center">{i18n.t('app.amount')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-2 text-right">{i18n.t('ui.shgDevelopmentFund')}</th>
                </tr>
                <tr>
                  <th className="border border-navy-700 px-2 py-1 text-right">{i18n.t('finance.debit')}</th>
                  <th className="border border-navy-700 px-2 py-1 text-right">{i18n.t('finance.credit')}</th>
                </tr>
              </thead>
              <tbody>
                {saleFormats.format3Rows.map((r) => (
                  <tr key={r.srNo}>
                    <td className="border border-slate-300 px-2 py-1.5 text-center">{r.srNo}</td>
                    <td className="border border-slate-300 px-2 py-1.5">{r.date}</td>
                    <td className="border border-slate-300 px-2 py-1.5 font-mono">{r.memberCode}</td>
                    <td className="border border-slate-300 px-2 py-1.5 font-medium">{r.memberName}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{r.date ? fmtInr(r.debitPaise) : ''}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{r.date ? fmtInr(r.creditPaise) : ''}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{r.date ? fmtInr(r.shgDevelopFundPaise) : ''}</td>
                  </tr>
                ))}
                <tr className="bg-navy-100 font-bold text-navy-950">
                  <td colSpan={4} className="border border-slate-400 px-3 py-2 text-right">{i18n.t('app.total')}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{formatCurrency(saleFormats.format3Rows.reduce((s, r) => s + r.debitPaise, 0))}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{formatCurrency(saleFormats.format3Rows.reduce((s, r) => s + r.creditPaise, 0))}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{formatCurrency(saleFormats.format3Rows.reduce((s, r) => s + r.shgDevelopFundPaise, 0))}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* ============ SALE FORMAT 4 ============ */}
      {mode === 'sale' && saleFmt === 4 && (
        <Card>
          <h3 className="text-center text-base font-bold text-navy-900 border-b-2 border-navy-900 pb-2 mb-3">{i18n.t('ui.dailySaleReportFormat4')} </h3>
          <div className="mb-3 bg-navy-50/70 border border-surface-border rounded-lg px-3 py-2 text-xs">
            <strong>{i18n.t('ui.date')}</strong> {dailyDate || `${fromDate} to ${toDate}`}
          </div>
          <div className="overflow-x-auto border border-slate-400 rounded">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-navy-900 text-white">
                <tr>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-2">{i18n.t('ui.sNo')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-2">{i18n.t('ui.billNo')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-2">{i18n.t('ui.clusterId')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-2">{i18n.t('ui.shgId')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-2">{i18n.t('ui.memId')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-2 text-left">{i18n.t('ui.customerName2ea9')}</th>
                  <th colSpan={2} className="border border-navy-700 px-2 py-1 text-center">{i18n.t('app.amount')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-2 text-right">{i18n.t('ui.shgDevelopFund')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-2 text-center">{i18n.t('ui.payModeCashUpi')}</th>
                </tr>
                <tr>
                  <th className="border border-navy-700 px-2 py-1 text-right">{i18n.t('finance.debit')}</th>
                  <th className="border border-navy-700 px-2 py-1 text-right">{i18n.t('finance.credit')}</th>
                </tr>
              </thead>
              <tbody>
                {saleFormats.format4Rows.map((r) => (
                  <tr key={r.srNo}>
                    <td className="border border-slate-300 px-2 py-1.5 text-center">{r.srNo}</td>
                    <td className="border border-slate-300 px-2 py-1.5 font-mono font-semibold">{r.billNo}</td>
                    <td className="border border-slate-300 px-2 py-1.5 font-mono">{r.clusterCode}</td>
                    <td className="border border-slate-300 px-2 py-1.5 font-mono">{r.shgCode}</td>
                    <td className="border border-slate-300 px-2 py-1.5 font-mono">{r.memberCode}</td>
                    <td className="border border-slate-300 px-2 py-1.5 font-medium">{r.customerName}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums text-emerald-700 font-semibold">{fmtInr(r.debitPaise)}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums text-amber-700 font-semibold">{fmtInr(r.creditPaise)}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{fmtInr(r.shgDevelopFundPaise)}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-center">{r.payMode}</td>
                  </tr>
                ))}
                <tr className="bg-navy-100 font-bold text-navy-950">
                  <td colSpan={6} className="border border-slate-400 px-3 py-2 text-right">{i18n.t('app.total')}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{formatCurrency(saleFormats.format4Rows.reduce((s, r) => s + r.debitPaise, 0))}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{formatCurrency(saleFormats.format4Rows.reduce((s, r) => s + r.creditPaise, 0))}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{formatCurrency(saleFormats.format4Rows.reduce((s, r) => s + r.shgDevelopFundPaise, 0))}</td>
                  <td className="border border-slate-400" />
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* ============ SALE FORMAT 5 ============ */}
      {mode === 'sale' && saleFmt === 5 && (
        <Card>
          <h3 className="text-center text-base font-bold text-navy-900 border-b-2 border-navy-900 pb-2 mb-3">{i18n.t('ui.clusterWiseSaleReportFormat5')} </h3>
          <div className="mb-3 bg-navy-50/70 border border-surface-border rounded-lg px-3 py-2 text-xs grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div><strong>{i18n.t('ui.clusterId11b2')}</strong> <span className="font-mono">{saleFormats.format5Cluster?.code || '-'}</span></div>
            <div><strong>{i18n.t('ui.clusterName')}</strong> {saleFormats.format5Cluster?.nameEn || '-'}</div>
            <div className="sm:col-span-2 text-slate-600">{i18n.t('ui.eachInvoiceIsCountedOnceUnderTheSellingShgSh8abdfd')} </div>
          </div>
          <div className="overflow-x-auto border border-slate-400 rounded">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-navy-900 text-white">
                <tr>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-2">{i18n.t('ui.sNo')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-2">{i18n.t('ui.shgId')}</th>
                  <th rowSpan={2} className="border border-navy-700 px-2 py-2 text-left">{i18n.t('ui.shgName')}</th>
                  <th colSpan={2} className="border border-navy-700 px-2 py-1 text-center">{i18n.t('ui.amount')}</th>
                  <th colSpan={2} className="border border-navy-700 px-2 py-1 text-center">{i18n.t('ui.shgDevelopFund')}</th>
                </tr>
                <tr>
                  <th className="border border-navy-700 px-2 py-1 text-right">{i18n.t('finance.debit')}</th>
                  <th className="border border-navy-700 px-2 py-1 text-right">{i18n.t('finance.credit')}</th>
                  <th className="border border-navy-700 px-2 py-1 text-right">{i18n.t('finance.debit')}</th>
                  <th className="border border-navy-700 px-2 py-1 text-right">{i18n.t('finance.credit')}</th>
                </tr>
              </thead>
              <tbody>
                {saleFormats.format5Rows.map((r) => (
                  <tr key={r.srNo}>
                    <td className="border border-slate-300 px-2 py-2 text-center">{r.srNo}</td>
                    <td className="border border-slate-300 px-2 py-2 font-mono">{r.shgCode}</td>
                    <td className="border border-slate-300 px-2 py-2 font-medium">{r.shgName}</td>
                    <td className="border border-slate-300 px-2 py-2 text-right tabular-nums">{formatCurrency(r.debitPaise)}</td>
                    <td className="border border-slate-300 px-2 py-2 text-right tabular-nums">{formatCurrency(r.creditPaise)}</td>
                    <td className="border border-slate-300 px-2 py-2 text-right tabular-nums">{formatCurrency(r.fundDebitPaise)}</td>
                    <td className="border border-slate-300 px-2 py-2 text-right tabular-nums font-semibold">{formatCurrency(r.fundCreditPaise)}</td>
                  </tr>
                ))}
                <tr className="bg-navy-100 font-bold text-navy-950">
                  <td colSpan={3} className="border border-slate-400 px-3 py-2 text-right">{i18n.t('app.total')}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{formatCurrency(saleFormats.format5Rows.reduce((s, r) => s + r.debitPaise, 0))}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{formatCurrency(saleFormats.format5Rows.reduce((s, r) => s + r.creditPaise, 0))}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{formatCurrency(saleFormats.format5Rows.reduce((s, r) => s + r.fundDebitPaise, 0))}</td>
                  <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">{formatCurrency(saleFormats.format5Rows.reduce((s, r) => s + r.fundCreditPaise, 0))}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* ============ SALE FORMAT 6 ============ */}
      {mode === 'sale' && saleFmt === 6 && (
        <Card>
          <h3 className="text-center text-base font-bold text-navy-900 border-b-2 border-navy-900 pb-2 mb-3">
            Item&apos;s Group OR Category wise Sale Report (Format - 6)
          </h3>
          <div className="overflow-x-auto border border-slate-400 rounded">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-navy-900 text-white">
                <tr>
                  <th className="border border-navy-700 px-2 py-2 w-14">{i18n.t('ui.sNo')}</th>
                  <th className="border border-navy-700 px-3 py-2 text-left">{i18n.t('ui.itemGroup')}</th>
                  <th className="border border-navy-700 px-3 py-2 text-left">{i18n.t('ui.itemName')}</th>
                  <th className="border border-navy-700 px-3 py-2 text-right">{i18n.t('ui.quantity')}</th>
                  <th className="border border-navy-700 px-3 py-2 text-right">{i18n.t('ui.amount')}</th>
                </tr>
              </thead>
              <tbody>
                {saleFormats.format6Rows.map((r) => (
                  <tr key={r.srNo}>
                    <td className="border border-slate-300 px-2 py-2 text-center">{r.srNo}</td>
                    <td className="border border-slate-300 px-3 py-2 font-mono">{r.itemGroup}</td>
                    <td className="border border-slate-300 px-3 py-2 font-medium">{r.itemName}</td>
                    <td className="border border-slate-300 px-3 py-2 text-right tabular-nums">{r.quantity}</td>
                    <td className="border border-slate-300 px-3 py-2 text-right font-bold tabular-nums">{formatCurrency(r.amountPaise)}</td>
                  </tr>
                ))}
                <tr className="bg-navy-100 font-bold text-navy-950">
                  <td colSpan={3} className="border border-slate-400 px-3 py-2 text-right">{i18n.t('app.total')}</td>
                  <td className="border border-slate-400 px-3 py-2 text-right tabular-nums">{saleFormats.format6Rows.reduce((s, r) => s + r.quantity, 0)}</td>
                  <td className="border border-slate-400 px-3 py-2 text-right tabular-nums">{formatCurrency(saleFormats.format6Rows.reduce((s, r) => s + r.amountPaise, 0))}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* ============ SALE FORMAT 7 ============ */}
      {mode === 'sale' && saleFmt === 7 && (
        <Card>
          <h3 className="text-center text-base font-bold text-navy-900 border-b-2 border-navy-900 pb-2 mb-3">{i18n.t('ui.itemWiseSaleReportFormat7')} </h3>
          <div className="overflow-x-auto border border-slate-400 rounded">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-navy-900 text-white">
                <tr>
                  <th className="border border-navy-700 px-2 py-2 w-14">{i18n.t('ui.sNo')}</th>
                  <th className="border border-navy-700 px-3 py-2">{i18n.t('ui.itemCode')}</th>
                  <th className="border border-navy-700 px-3 py-2 text-left">{i18n.t('ui.itemName')}</th>
                  <th className="border border-navy-700 px-3 py-2">{i18n.t('ui.itemGroup')}</th>
                  <th className="border border-navy-700 px-3 py-2 text-right">{i18n.t('ui.quantity')}</th>
                  <th className="border border-navy-700 px-3 py-2 text-right">{i18n.t('ui.amount')}</th>
                </tr>
              </thead>
              <tbody>
                {saleFormats.format7Rows.map((r) => (
                  <tr key={r.srNo}>
                    <td className="border border-slate-300 px-2 py-2 text-center">{r.srNo}</td>
                    <td className="border border-slate-300 px-3 py-2 font-mono">{r.itemCode}</td>
                    <td className="border border-slate-300 px-3 py-2 font-medium">{r.itemName}</td>
                    <td className="border border-slate-300 px-3 py-2 font-mono">{r.itemGroup}</td>
                    <td className="border border-slate-300 px-3 py-2 text-right tabular-nums">{r.quantity}</td>
                    <td className="border border-slate-300 px-3 py-2 text-right font-bold tabular-nums">{formatCurrency(r.amountPaise)}</td>
                  </tr>
                ))}
                <tr className="bg-navy-100 font-bold text-navy-950">
                  <td colSpan={4} className="border border-slate-400 px-3 py-2 text-right">{i18n.t('app.total')}</td>
                  <td className="border border-slate-400 px-3 py-2 text-right tabular-nums">{saleFormats.format7Rows.reduce((s, r) => s + r.quantity, 0)}</td>
                  <td className="border border-slate-400 px-3 py-2 text-right tabular-nums">{formatCurrency(saleFormats.format7Rows.reduce((s, r) => s + r.amountPaise, 0))}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
};
