import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Download, Printer, Save } from 'lucide-react';
import { useApp } from '../../services/appContext';
import {
  AccessRestricted,
  Badge,
  Button,
  Card,
  FormField,
  PageHeader,
  Tabs,
  inputCls,
} from '../../components/ui';
import { computeTrialBalance, deriveFinancialStatements } from '../../domain/accounting';
import { formatCurrency, uid } from '../../domain/money';
import { exportToCsv } from '../../services/exportUtils';
import type { CustomReportTemplate } from '../../domain/types';

export const ReportsPage: React.FC = () => {
  const { db, currentOrg, can, mutateDb, notify, language, currentUser } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('reports', 'view');

  const [tab, setTab] = useState('statements');
  const [bilingual, setBilingual] = useState(true);
  const [filterShgId, setFilterShgId] = useState('');

  // Custom Report Builder state
  const [builderEntity, setBuilderEntity] = useState<CustomReportTemplate['entity']>('members');
  const [builderCols, setBuilderCols] = useState<string[]>(['memberCode', 'fullNameEn', 'fullNameMr', 'mobile', 'status']);
  const [templateName, setTemplateName] = useState('');

  const data = useMemo(() => {
    if (!currentOrg) return null;
    const orgId = currentOrg.id;
    const accounts = db.accountHeads.filter((a) => a.organizationId === orgId);
    const txs = db.transactions.filter((tx) => tx.organizationId === orgId);
    const shgs = db.shgs.filter((s) => s.organizationId === orgId);
    const clusters = db.clusters.filter((c) => c.organizationId === orgId);
    const members = db.members.filter((m) => m.organizationId === orgId);
    const savings = db.savingsEntries.filter((s) => s.organizationId === orgId);
    const loans = db.loans.filter((l) => l.organizationId === orgId);
    const templates = db.reportTemplates.filter((rt) => rt.organizationId === orgId);

    const statements = deriveFinancialStatements(accounts, txs, filterShgId || undefined);
    const trialBalance = computeTrialBalance(accounts, txs, filterShgId || undefined);

    return { accounts, txs, shgs, clusters, members, savings, loans, templates, statements, trialBalance };
  }, [db, currentOrg, filterShgId]);

  if (!currentOrg || !viewPerm.allowed || !data) return <AccessRestricted reason={viewPerm.reason} />;

  const renderLabel = (en: string, mr: string) => {
    if (bilingual) return `${en} / ${mr}`;
    return language === 'mr' ? mr : en;
  };

  const entityFieldMap: Record<CustomReportTemplate['entity'], string[]> = {
    members: ['memberCode', 'fullNameEn', 'fullNameMr', 'mobile', 'roleInShg', 'status', 'joinDate'],
    shgs: ['code', 'nameEn', 'nameMr', 'village', 'meetingDay', 'defaultLoanInterestRate', 'status'],
    savings: ['entryDate', 'month', 'entryType', 'paymentMode', 'amountPaise', 'status'],
    loans: ['loanNumber', 'purpose', 'principalPaise', 'outstandingPrincipalPaise', 'interestRateAnnual', 'status'],
    transactions: ['voucherNumber', 'transactionDate', 'type', 'paymentMode', 'amountPaise', 'narration', 'status'],
    expenses: ['expenseDate', 'category', 'vendorName', 'amountPaise', 'paymentMode', 'status'],
  };

  const builderRows: Record<string, unknown>[] = (() => {
    switch (builderEntity) {
      case 'members': return data.members as unknown as Record<string, unknown>[];
      case 'shgs': return data.shgs as unknown as Record<string, unknown>[];
      case 'savings': return data.savings as unknown as Record<string, unknown>[];
      case 'loans': return data.loans as unknown as Record<string, unknown>[];
      case 'transactions': return data.txs as unknown as Record<string, unknown>[];
      case 'expenses': return db.expenses.filter((e) => e.organizationId === currentOrg.id) as unknown as Record<string, unknown>[];
    }
  })();

  const saveTemplate = () => {
    if (!templateName.trim()) {
      notify('error', 'Enter a template name.');
      return;
    }
    const tpl: CustomReportTemplate = {
      id: uid('rt'),
      organizationId: currentOrg.id,
      name: templateName.trim(),
      entity: builderEntity,
      columns: builderCols,
      sortDir: 'asc',
      sharedWithinOrg: true,
      createdByName: currentUser?.name || 'Admin',
      createdAt: new Date().toISOString().slice(0, 10),
    };
    mutateDb((prev) => ({ ...prev, reportTemplates: [tpl, ...prev.reportTemplates] }), {
      action: 'REPORT_TEMPLATE_SAVED',
      resource: 'reports',
      entityId: tpl.id,
      details: `Saved custom report template "${tpl.name}"`,
    });
    notify('success', 'Report template saved.');
    setTemplateName('');
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('nav.reports')}
        subtitle={`${language === 'mr' ? currentOrg.nameMr : currentOrg.nameEn} • Derived directly from posted double-entry ledger`}
        badge={
          <Badge tone={data.statements.balanceSheet.isBalanced ? 'green' : 'red'}>
            <CheckCircle2 className="w-3 h-3 mr-1" />
            {data.statements.balanceSheet.isBalanced ? 'Balance Sheet Balanced' : 'Check Ledger'}
          </Badge>
        }
        actions={
          <>
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-navy-800 bg-white border border-surface-border rounded-lg px-2.5 py-1.5">
              <input type="checkbox" checked={bilingual} onChange={(e) => setBilingual(e.target.checked)} />
              <span>{t('app.bilingualPrint')}</span>
            </label>
            <select
              className="text-xs rounded-lg border border-surface-border bg-white px-2.5 py-1.5"
              value={filterShgId}
              onChange={(e) => setFilterShgId(e.target.value)}
            >
              <option value="">Consolidated (All SHGs)</option>
              {data.shgs.map((s) => (
                <option key={s.id} value={s.id}>{language === 'mr' ? s.nameMr : s.nameEn}</option>
              ))}
            </select>
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="w-3.5 h-3.5" /> {t('app.printPdf')}
            </Button>
          </>
        }
      />

      {/* Print Header */}
      <div className="hidden print-only text-center mb-4 border-b border-slate-300 pb-3">
        <h2 className="text-lg font-bold">{currentOrg.nameEn} | {currentOrg.nameMr}</h2>
        <p className="text-xs">{currentOrg.address}, {currentOrg.district} — FY 2026-27</p>
      </div>

      <Tabs
        activeId={tab}
        onChange={setTab}
        tabs={[
          { id: 'statements', label: '3 Primary Financial Statements' },
          { id: 'trial', label: t('finance.trialBalance') },
          { id: 'consolidated', label: 'Cluster / SHG / Member Reports' },
          { id: 'builder', label: t('finance.customReportBuilder') },
        ]}
      />

      {tab === 'statements' && (
        <div className="space-y-5">
          {/* 1. Balance Sheet */}
          <Card title={renderLabel(t('finance.balanceSheet'), 'ताळेबंद')} subtitle="As of FY 2026-27">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
              <div>
                <h4 className="font-bold text-navy-900 uppercase tracking-wide pb-2 border-b-2 border-navy-800 mb-2">
                  {renderLabel('Liabilities & Equity', 'देणी व निधी')}
                </h4>
                <div className="space-y-1.5">
                  {data.statements.balanceSheet.liabilitiesAndEquity.map((r) => (
                    <div key={r.code} className="flex justify-between gap-2 py-1 border-b border-slate-100">
                      <span><span className="font-mono text-slate-400 mr-1.5">{r.code}</span>{renderLabel(r.nameEn, r.nameMr)}</span>
                      <span className="font-semibold tabular-nums whitespace-nowrap">{formatCurrency(r.amountPaise, language)}</span>
                    </div>
                  ))}
                </div>
                <div className="flex justify-between font-bold text-navy-900 pt-2.5 mt-2 border-t-2 border-navy-800">
                  <span>{t('app.total')}</span>
                  <span className="tabular-nums">{formatCurrency(data.statements.balanceSheet.totalLiabilitiesAndEquityPaise, language)}</span>
                </div>
              </div>

              <div>
                <h4 className="font-bold text-navy-900 uppercase tracking-wide pb-2 border-b-2 border-navy-800 mb-2">
                  {renderLabel('Assets', 'मालमत्ता')}
                </h4>
                <div className="space-y-1.5">
                  {data.statements.balanceSheet.assets.map((r) => (
                    <div key={r.code} className="flex justify-between gap-2 py-1 border-b border-slate-100">
                      <span><span className="font-mono text-slate-400 mr-1.5">{r.code}</span>{renderLabel(r.nameEn, r.nameMr)}</span>
                      <span className="font-semibold tabular-nums whitespace-nowrap">{formatCurrency(r.amountPaise, language)}</span>
                    </div>
                  ))}
                </div>
                <div className="flex justify-between font-bold text-navy-900 pt-2.5 mt-2 border-t-2 border-navy-800">
                  <span>{t('app.total')}</span>
                  <span className="tabular-nums">{formatCurrency(data.statements.balanceSheet.totalAssetsPaise, language)}</span>
                </div>
              </div>
            </div>
          </Card>

          {/* 2. Income & Expenditure */}
          <Card title={renderLabel(t('finance.incomeExpenditure'), 'उत्पन्न व खर्च पत्रक')}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
              <div>
                <h4 className="font-bold text-navy-900 pb-2 border-b border-navy-300 mb-2">{renderLabel('Expenditure', 'खर्च')}</h4>
                {data.statements.incomeAndExpenditure.expenditure.map((r) => (
                  <div key={r.code} className="flex justify-between py-1 border-b border-slate-100">
                    <span>{renderLabel(r.nameEn, r.nameMr)}</span>
                    <span className="tabular-nums font-medium">{formatCurrency(r.amountPaise, language)}</span>
                  </div>
                ))}
                <div className="flex justify-between py-1.5 mt-1 font-semibold text-emerald-800">
                  <span>{renderLabel('Net Surplus / (Deficit)', 'निव्वळ अतिरिक्त / (तूट)')}</span>
                  <span className="tabular-nums">{formatCurrency(data.statements.incomeAndExpenditure.surplusPaise, language)}</span>
                </div>
              </div>
              <div>
                <h4 className="font-bold text-navy-900 pb-2 border-b border-navy-300 mb-2">{renderLabel('Income', 'उत्पन्न')}</h4>
                {data.statements.incomeAndExpenditure.income.map((r) => (
                  <div key={r.code} className="flex justify-between py-1 border-b border-slate-100">
                    <span>{renderLabel(r.nameEn, r.nameMr)}</span>
                    <span className="tabular-nums font-medium">{formatCurrency(r.amountPaise, language)}</span>
                  </div>
                ))}
                <div className="flex justify-between py-1.5 mt-1 font-bold text-navy-900 border-t border-navy-300">
                  <span>{t('app.total')}</span>
                  <span className="tabular-nums">{formatCurrency(data.statements.incomeAndExpenditure.totalIncomePaise, language)}</span>
                </div>
              </div>
            </div>
          </Card>

          {/* 3. Receipts & Payments */}
          <Card title={renderLabel(t('finance.receiptsPayments'), 'प्राप्ती व शोधन पत्रक')}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
              <div>
                <h4 className="font-bold text-navy-900 pb-2 border-b border-navy-300 mb-2">{renderLabel('Receipts', 'प्राप्ती / जमा')}</h4>
                {data.statements.receiptsAndPayments.receipts.map((r) => (
                  <div key={r.code} className="flex justify-between py-1 border-b border-slate-100">
                    <span>{renderLabel(r.nameEn, r.nameMr)}</span>
                    <span className="tabular-nums font-medium">{formatCurrency(r.amountPaise, language)}</span>
                  </div>
                ))}
                <div className="flex justify-between py-2 font-bold text-navy-900 border-t border-navy-400">
                  <span>{t('app.total')}</span>
                  <span className="tabular-nums">{formatCurrency(data.statements.receiptsAndPayments.totalReceiptsPaise, language)}</span>
                </div>
              </div>
              <div>
                <h4 className="font-bold text-navy-900 pb-2 border-b border-navy-300 mb-2">{renderLabel('Payments', 'शोधन / खर्च')}</h4>
                {data.statements.receiptsAndPayments.payments.map((r) => (
                  <div key={r.code} className="flex justify-between py-1 border-b border-slate-100">
                    <span>{renderLabel(r.nameEn, r.nameMr)}</span>
                    <span className="tabular-nums font-medium">{formatCurrency(r.amountPaise, language)}</span>
                  </div>
                ))}
                <div className="flex justify-between py-1.5 text-navy-800 font-semibold">
                  <span>{renderLabel('Closing Cash & Bank Balance', 'अखेरची रोख व बँक शिल्लक')}</span>
                  <span className="tabular-nums">{formatCurrency(data.statements.receiptsAndPayments.closingCashAndBankPaise, language)}</span>
                </div>
              </div>
            </div>
          </Card>
        </div>
      )}

      {tab === 'trial' && (
        <Card
          title={t('finance.trialBalance')}
          action={
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                exportToCsv(
                  'trial_balance.csv',
                  ['Code', 'Account EN', 'Account MR', 'Category', 'Debit (INR)', 'Credit (INR)'],
                  data.trialBalance.rows.map((r) => [
                    r.accountHead.code,
                    r.accountHead.nameEn,
                    r.accountHead.nameMr,
                    r.accountHead.category,
                    r.totalDebitPaise / 100,
                    r.totalCreditPaise / 100,
                  ])
                )
              }
            >
              <Download className="w-3.5 h-3.5" /> {t('app.exportCsv')}
            </Button>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-navy-50 text-navy-800 border-b border-surface-border">
                <tr>
                  <th className="px-3 py-2">Code</th>
                  <th className="px-3 py-2">Account Head</th>
                  <th className="px-3 py-2">Category</th>
                  <th className="px-3 py-2 text-right">{t('finance.debit')}</th>
                  <th className="px-3 py-2 text-right">{t('finance.credit')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {data.trialBalance.rows.map((r) => (
                  <tr key={r.accountHead.id}>
                    <td className="px-3 py-2 font-mono">{r.accountHead.code}</td>
                    <td className="px-3 py-2 font-medium">{renderLabel(r.accountHead.nameEn, r.accountHead.nameMr)}</td>
                    <td className="px-3 py-2 uppercase text-[10px]">{r.accountHead.category}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(r.totalDebitPaise, language)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(r.totalCreditPaise, language)}</td>
                  </tr>
                ))}
                <tr className="bg-navy-50 font-bold text-navy-900">
                  <td colSpan={3} className="px-3 py-2.5">{t('app.total')}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatCurrency(data.trialBalance.totalDebitPaise, language)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatCurrency(data.trialBalance.totalCreditPaise, language)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'consolidated' && (
        <div className="space-y-5">
          <Card title={t('finance.clusterReport')}>
            <table className="w-full text-xs text-left">
              <thead className="bg-navy-50 text-navy-800 border-b border-surface-border">
                <tr><th className="px-3 py-2">Cluster</th><th className="px-3 py-2">SHGs</th><th className="px-3 py-2">Members</th><th className="px-3 py-2 text-right">Total Savings</th><th className="px-3 py-2 text-right">Outstanding Loans</th></tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {data.clusters.map((c) => {
                  const sav = data.savings.filter((s) => s.clusterId === c.id && s.entryType !== 'withdrawal').reduce((a, b) => a + b.amountPaise, 0);
                  const ln = data.loans.filter((l) => l.clusterId === c.id && l.status === 'active').reduce((a, b) => a + b.outstandingPrincipalPaise, 0);
                  return (
                    <tr key={c.id}>
                      <td className="px-3 py-2.5 font-semibold text-navy-900">{renderLabel(c.nameEn, c.nameMr)}</td>
                      <td className="px-3 py-2.5">{data.shgs.filter((s) => s.clusterId === c.id).length}</td>
                      <td className="px-3 py-2.5">{data.members.filter((m) => m.clusterId === c.id).length}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700 font-semibold">{formatCurrency(sav, language)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-amber-700 font-semibold">{formatCurrency(ln, language)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>

          <Card title={t('finance.memberReport')} action={<Button size="sm" variant="outline" onClick={() => exportToCsv('member_consolidated.csv', ['Code', 'Member EN', 'Member MR', 'Total Savings (INR)', 'Loan Outstanding (INR)'], data.members.map((m) => [m.memberCode, m.fullNameEn, m.fullNameMr, (m.openingSavingsPaise + data.savings.filter((s) => s.memberId === m.id && s.entryType !== 'withdrawal').reduce((a, b) => a + b.amountPaise, 0)) / 100, data.loans.filter((l) => l.memberId === m.id && l.status === 'active').reduce((a, b) => a + b.outstandingPrincipalPaise, 0) / 100]))}><Download className="w-3.5 h-3.5" /> {t('app.exportCsv')}</Button>}>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-navy-50 text-navy-800 border-b border-surface-border">
                  <tr><th className="px-3 py-2">Member ID</th><th className="px-3 py-2">Member Name</th><th className="px-3 py-2 text-right">Total Savings</th><th className="px-3 py-2 text-right">Outstanding Loan</th></tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {data.members.map((m) => {
                    const sav = m.openingSavingsPaise + data.savings.filter((s) => s.memberId === m.id && s.entryType !== 'withdrawal').reduce((a, b) => a + b.amountPaise, 0);
                    const ln = data.loans.filter((l) => l.memberId === m.id && l.status === 'active').reduce((a, b) => a + b.outstandingPrincipalPaise, 0);
                    return (
                      <tr key={m.id}>
                        <td className="px-3 py-2 font-mono">{m.memberCode}</td>
                        <td className="px-3 py-2 font-medium">{renderLabel(m.fullNameEn, m.fullNameMr)}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-emerald-700 font-semibold">{formatCurrency(sav, language)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(ln, language)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {tab === 'builder' && (
        <div className="space-y-4">
          <Card title={t('finance.customReportBuilder')} subtitle="Select entity, columns, save templates, and export to Excel/CSV">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
              <FormField label="Data Entity">
                <select
                  className={inputCls}
                  value={builderEntity}
                  onChange={(e) => {
                    const ent = e.target.value as CustomReportTemplate['entity'];
                    setBuilderEntity(ent);
                    setBuilderCols(entityFieldMap[ent].slice(0, 5));
                  }}
                >
                  {Object.keys(entityFieldMap).map((k) => (
                    <option key={k} value={k}>{k.toUpperCase()}</option>
                  ))}
                </select>
              </FormField>
              <FormField label="Template Name">
                <input className={inputCls} placeholder="e.g. Monthly Loan Audit" value={templateName} onChange={(e) => setTemplateName(e.target.value)} />
              </FormField>
              <div className="flex items-end gap-2">
                <Button size="sm" onClick={saveTemplate}><Save className="w-3.5 h-3.5" /> Save Template</Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    exportToCsv(
                      `custom_${builderEntity}.csv`,
                      builderCols,
                      builderRows.map((r) => builderCols.map((c) => {
                        const val = r[c];
                        return c.endsWith('Paise') && typeof val === 'number' ? val / 100 : String(val ?? '');
                      }))
                    )
                  }
                >
                  <Download className="w-3.5 h-3.5" /> Export
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 mb-4">
              {entityFieldMap[builderEntity].map((col) => {
                const checked = builderCols.includes(col);
                return (
                  <label key={col} className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs border cursor-pointer ${checked ? 'bg-navy-800 text-white border-navy-800' : 'bg-white text-slate-600 border-surface-border'}`}>
                    <input
                      type="checkbox"
                      className="hidden"
                      checked={checked}
                      onChange={() =>
                        setBuilderCols((prev) => (prev.includes(col) ? prev.filter((x) => x !== col) : [...prev, col]))
                      }
                    />
                    {col}
                  </label>
                );
              })}
            </div>

            <div className="overflow-x-auto border border-surface-border rounded-lg">
              <table className="w-full text-xs text-left">
                <thead className="bg-navy-50 text-navy-800 border-b border-surface-border">
                  <tr>{builderCols.map((c) => <th key={c} className="px-3 py-2">{c}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {builderRows.slice(0, 12).map((row, i) => (
                    <tr key={i}>
                      {builderCols.map((c) => {
                        const val = row[c];
                        return (
                          <td key={c} className="px-3 py-2 tabular-nums">
                            {c.endsWith('Paise') && typeof val === 'number' ? formatCurrency(val, language) : String(val ?? '—')}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="Saved Organization Templates">
            <div className="flex flex-wrap gap-2">
              {data.templates.map((tpl) => (
                <button
                  key={tpl.id}
                  onClick={() => {
                    setBuilderEntity(tpl.entity);
                    setBuilderCols(tpl.columns);
                    notify('info', `Loaded template: ${tpl.name}`);
                  }}
                  className="px-3 py-2 rounded-lg border border-surface-border bg-white hover:border-navy-600 text-xs text-left"
                >
                  <p className="font-semibold text-navy-900">{tpl.name}</p>
                  <p className="text-[11px] text-slate-500">{tpl.entity} • {tpl.columns.length} cols</p>
                </button>
              ))}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
};
