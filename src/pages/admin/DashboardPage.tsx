import React, { useMemo } from 'react';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BadgeIndianRupee,
  CheckCircle2,
  CheckSquare,
  FolderKanban,
  Landmark,
  Layers,
  PiggyBank,
  Users,
  Wallet,
} from 'lucide-react';
import { useApp } from '../../services/appContext';
import { AccessRestricted, Badge, Button, Card, PageHeader, StatCard, StatusBadge } from '../../components/ui';
import { deriveFinancialStatements } from '../../domain/accounting';
import { FY_MONTHS, formatCurrency, formatCurrencyCompact, formatDate, fromPaise } from '../../domain/money';
import { canAccessCluster, canAccessScopeRecord, isOrgWideScope } from '../../domain/rbac';

const PIE_COLORS = ['#0f2942', '#1d4e89', '#059669', '#d97706', '#64748b'];

export const DashboardPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { db, currentOrg, currentMembership, currentPlan, language, can, checkLimit } = useApp();

  const orgPerm = can('organization', 'view');
  const clusterPerm = can('clusters', 'view');
  const shgPerm = can('shgs', 'view');

  const data = useMemo(() => {
    if (!currentOrg) return null;
    const orgId = currentOrg.id;
    const scope = shgPerm.scope || clusterPerm.scope || orgPerm.scope;

    const scopeLookup = { shgs: db.shgs, members: db.members };
    const clusters = db.clusters.filter(
      (c) =>
        c.organizationId === orgId &&
        canAccessCluster(clusterPerm.scope || orgPerm.scope, currentMembership, c.id, scopeLookup)
    );
    const shgs = db.shgs.filter(
      (s) => s.organizationId === orgId && canAccessScopeRecord(scope, currentMembership, { clusterId: s.clusterId, shgId: s.id })
    );
    const members = db.members.filter(
      (m) => m.organizationId === orgId && canAccessScopeRecord(scope, currentMembership, { clusterId: m.clusterId, shgId: m.shgId, memberId: m.id })
    );
    const savings = db.savingsEntries.filter(
      (s) => s.organizationId === orgId && canAccessScopeRecord(scope, currentMembership, { clusterId: s.clusterId, shgId: s.shgId, memberId: s.memberId }, scopeLookup)
    );
    const loans = db.loans.filter(
      (l) => l.organizationId === orgId && canAccessScopeRecord(scope, currentMembership, { clusterId: l.clusterId, shgId: l.shgId, memberId: l.memberId }, scopeLookup)
    );
    // Aggregates follow the same scope: FDs, ledger statements
    // (cash/bank, surplus), recent transactions and pending-approval
    // counts must not leak org-wide figures to cluster/SHG/self users.
    const fds = db.fixedDeposits.filter(
      (f) => f.organizationId === orgId && canAccessScopeRecord(scope, currentMembership, f, scopeLookup)
    );
    const txs = db.transactions.filter(
      (tx) => tx.organizationId === orgId && canAccessScopeRecord(scope, currentMembership, tx, scopeLookup)
    );
    const accounts = db.accountHeads.filter((a) => a.organizationId === orgId);
    const pendingApprovals = db.approvalRequests.filter(
      (a) =>
        a.organizationId === orgId &&
        a.status === 'pending' &&
        canAccessScopeRecord(scope, currentMembership, a, scopeLookup)
    );

    const statements = deriveFinancialStatements(accounts, txs);

    const postedSavings = savings.filter((s) => s.status === 'posted');
    const totalSavingsPaise =
      members.reduce((sum, m) => sum + m.openingSavingsPaise, 0) +
      postedSavings.reduce((sum, s) => sum + (s.entryType === 'withdrawal' ? -s.amountPaise : s.amountPaise), 0);

    const outstandingLoansPaise = loans
      .filter((l) => l.status === 'active' || l.status === 'overdue')
      .reduce((sum, l) => sum + l.outstandingPrincipalPaise, 0);

    const totalFdPaise = fds.filter((f) => f.status === 'active').reduce((sum, f) => sum + f.principalPaise, 0);

    // Monthly Savings Chart (Apr–Mar)
    const monthlySavings = FY_MONTHS.map((fm) => {
      const amt = postedSavings
        .filter((s) => s.month === fm.month && s.entryType !== 'withdrawal')
        .reduce((sum, s) => sum + s.amountPaise, 0);
      return {
        name: language === 'mr' ? fm.labelMr : fm.labelEn,
        savings: fromPaise(amt),
      };
    });

    // Loan Distribution by SHG
    const loanByShg = shgs.map((shg) => {
      const total = loans
        .filter((l) => l.shgId === shg.id && (l.status === 'active' || l.status === 'overdue'))
        .reduce((sum, l) => sum + l.outstandingPrincipalPaise, 0);
      return { name: language === 'mr' ? shg.nameMr : shg.nameEn, value: fromPaise(total) };
    }).filter((x) => x.value > 0);

    // Cluster Comparison
    const clusterComparison = clusters.map((c) => {
      const cSav = postedSavings.filter((s) => s.clusterId === c.id && s.entryType !== 'withdrawal').reduce((a, b) => a + b.amountPaise, 0);
      const cLoan = loans.filter((l) => l.clusterId === c.id && (l.status === 'active' || l.status === 'overdue')).reduce((a, b) => a + b.outstandingPrincipalPaise, 0);
      return {
        name: language === 'mr' ? c.nameMr : c.nameEn,
        savings: fromPaise(cSav),
        loans: fromPaise(cLoan),
      };
    });

    return {
      clusters,
      shgs,
      members,
      totalSavingsPaise,
      outstandingLoansPaise,
      totalFdPaise,
      cashBankPaise: statements.receiptsAndPayments.closingCashAndBankPaise,
      surplusPaise: statements.incomeAndExpenditure.surplusPaise,
      isBalanced: statements.balanceSheet.isBalanced,
      pendingApprovals,
      recentTxs: txs.slice(0, 6),
      monthlySavings,
      loanByShg,
      clusterComparison,
    };
  }, [db, currentOrg, currentMembership, clusterPerm.scope, shgPerm.scope, orgPerm.scope, language]);

  if (!currentOrg || !data) {
    return <AccessRestricted reason={i18n.t('ui.selectAnOrganizationTenantToViewItsErpDashboard')}/>;
  }

  // Plan usage is an org-wide figure: show it only to org-wide
  // roles; scoped users see their own scope counts against the plan.
  const orgWide = isOrgWideScope(shgPerm.scope || clusterPerm.scope || orgPerm.scope);
  const clusterUsage = checkLimit(
    'maxClusters',
    orgWide ? db.clusters.filter((c) => c.organizationId === currentOrg.id).length : data.clusters.length
  );
  const shgUsage = checkLimit(
    'maxShgs',
    orgWide ? db.shgs.filter((s) => s.organizationId === currentOrg.id).length : data.shgs.length
  );
  const memberUsage = checkLimit(
    'maxMembers',
    orgWide ? db.members.filter((m) => m.organizationId === currentOrg.id).length : data.members.length
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title={language === 'mr' ? currentOrg.nameMr : currentOrg.nameEn}
        subtitle={`${currentOrg.code} • ${currentOrg.district}, ${currentOrg.state} • FY 2026-27`}
        badge={
          <div className="flex items-center gap-1.5">
            <Badge tone={data.isBalanced ? 'green' : 'red'}>
              <CheckCircle2 className="w-3 h-3 mr-1" />
              {data.isBalanced ? t('dashboard.ledgerBalanced') : t('dashboard.ledgerOutOfBalance')}
            </Badge>
            <Badge tone="navy">{currentPlan?.nameEn} Plan</Badge>
          </div>
        }
        actions={
          <>
            <Button size="sm" variant="outline" onClick={() => navigate('/app/reports')}>
              {t('nav.reports')}
            </Button>
            <Button size="sm" onClick={() => navigate('/app/transactions')}>
              {t('finance.newTransaction')}
            </Button>
          </>
        }
      />

      {/* Primary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard label={t('dashboard.totalSavings')} value={formatCurrencyCompact(data.totalSavingsPaise, language)} sublabel={formatCurrency(data.totalSavingsPaise, language)} icon={<PiggyBank className="w-5 h-5" />} tone="emerald" />
        <StatCard label={t('dashboard.activeLoans')} value={formatCurrencyCompact(data.outstandingLoansPaise, language)} sublabel={formatCurrency(data.outstandingLoansPaise, language)} icon={<BadgeIndianRupee className="w-5 h-5" />} tone="amber" />
        <StatCard label={t('dashboard.cashBankBalance')} value={formatCurrencyCompact(data.cashBankPaise, language)} sublabel={t('dashboard.surplusThisYear') + ': ' + formatCurrencyCompact(data.surplusPaise, language)} icon={<Landmark className="w-5 h-5" />} tone="navy" />
        <StatCard label={t('dashboard.fixedDeposits')} value={formatCurrencyCompact(data.totalFdPaise, language)} sublabel={formatCurrency(data.totalFdPaise, language)} icon={<Wallet className="w-5 h-5" />} tone="blue" />
      </div>

      {/* Secondary Counts */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard label={t('dashboard.totalClusters')} value={data.clusters.length} icon={<Layers className="w-4 h-4" />} />
        <StatCard label={t('dashboard.totalShgs')} value={data.shgs.length} icon={<FolderKanban className="w-4 h-4" />} />
        <StatCard label={t('dashboard.totalMembers')} value={data.members.length} icon={<Users className="w-4 h-4" />} />
        <StatCard label={t('dashboard.pendingApprovals')} value={data.pendingApprovals.length} tone={data.pendingApprovals.length > 0 ? 'rose' : 'emerald'} icon={<CheckSquare className="w-4 h-4" />} />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="lg:col-span-2" title={t('dashboard.monthlySavingsChart')} subtitle={i18n.t('ui.fy202627Inr')}>
          <div className="h-[280px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.monthlySavings} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#334e68' }} />
                <YAxis tick={{ fontSize: 11, fill: '#334e68' }} />
                <Tooltip formatter={(val: number) => `₹${val.toLocaleString('en-IN')}`} />
                <Bar dataKey="savings" name={t('nav.savings')} fill="#0f2942" radius={[5, 5, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card title={t('dashboard.loanDistributionChart')} subtitle={i18n.t('ui.outstandingPrincipalByShg')}>
          <div className="h-[280px] w-full">
            {data.loanByShg.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">{t('app.noData')}</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={data.loanByShg} dataKey="value" nameKey="name" innerRadius={52} outerRadius={86} paddingAngle={3}>
                    {data.loanByShg.map((_, i) => (
                      <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(val: number) => `₹${val.toLocaleString('en-IN')}`} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Recent Transactions */}
        <Card
          className="lg:col-span-2"
          title={t('dashboard.recentTransactions')}
          action={
            <Button size="sm" variant="ghost" onClick={() => navigate('/app/transactions')}>{i18n.t('ui.viewAll')} </Button>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-navy-50 text-navy-800 border-b border-surface-border">
                <tr>
                  <th className="px-3 py-2">{t('finance.voucherNo')}</th>
                  <th className="px-3 py-2">{t('app.date')}</th>
                  <th className="px-3 py-2">{t('finance.narration')}</th>
                  <th className="px-3 py-2 text-right">{t('app.amount')}</th>
                  <th className="px-3 py-2">{t('app.status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {data.recentTxs.map((tx) => (
                  <tr key={tx.id}>
                    <td className="px-3 py-2 font-mono text-[11px] text-navy-800 whitespace-nowrap">{tx.voucherNumber}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{formatDate(tx.transactionDate, language)}</td>
                    <td className="px-3 py-2 max-w-[260px] truncate">{tx.narration}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums whitespace-nowrap">
                      {formatCurrency(tx.amountPaise, language)}
                    </td>
                    <td className="px-3 py-2"><StatusBadge status={tx.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Subscription Usage & Cluster Snapshot */}
        <Card title={t('dashboard.subscriptionUsage')} subtitle={i18n.t('ui.planDemoMode', { plan: currentPlan?.nameEn })}>
          <div className="space-y-4">
            {[
              { label: t('dashboard.totalClusters'), usage: clusterUsage },
              { label: t('dashboard.totalShgs'), usage: shgUsage },
              { label: t('dashboard.totalMembers'), usage: memberUsage },
            ].map((item) => (
              <div key={item.label}>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-medium text-navy-800">{item.label}</span>
                  <span className="text-slate-500 tabular-nums">
                    {item.usage.current} / {item.usage.max}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-navy-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${item.usage.percentUsed >= 90 ? 'bg-rose-500' : 'bg-navy-800'}`}
                    style={{ width: `${Math.max(4, item.usage.percentUsed)}%` }}
                  />
                </div>
              </div>
            ))}

            {data.clusterComparison.length > 0 && (
              <div className="pt-3 border-t border-surface-border">
                <p className="text-xs font-semibold text-navy-900 mb-2">{t('dashboard.clusterComparison')}</p>
                <div className="space-y-2">
                  {data.clusterComparison.map((c) => (
                    <div key={c.name} className="p-2.5 rounded-lg bg-surface-muted border border-surface-border text-xs">
                      <p className="font-semibold text-navy-900 truncate">{c.name}</p>
                      <div className="flex justify-between text-[11px] text-slate-600 mt-1">
                        <span>Savings: ₹{c.savings.toLocaleString('en-IN')}</span>
                        <span>Loans: ₹{c.loans.toLocaleString('en-IN')}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
};
