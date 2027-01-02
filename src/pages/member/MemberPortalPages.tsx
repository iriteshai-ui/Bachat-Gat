import React, { useMemo, useState } from 'react';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';
import { BadgeIndianRupee, Download, FileText, Lock, PiggyBank, Printer, Send } from 'lucide-react';
import { useApp } from '../../services/appContext';
import { AccessRestricted, Badge, Button, Card, FormField, PageHeader, StatCard, StatusBadge, inputCls } from '../../components/ui';
import { hasMemberPortalAccess, hasRolePermission } from '../../domain/rbac';
import { calculateMonthlyInterestPaise } from '../../domain/accounting';
import { FY_MONTHS, formatCurrency, formatDate, uid } from '../../domain/money';
import { exportToCsv } from '../../services/exportUtils';
import { evaluateExportAccess } from '../../domain/entitlements';

function useOwnMember() {
  const { db, currentUser, currentOrg, currentMembership, session, demoMode } = useApp();
  return useMemo(() => {
    // No fallback member: only the user's own linked member record, and only
    // with the member_portal permission, is ever shown.
    const allowed = hasMemberPortalAccess({
      user: currentUser,
      membership: currentMembership,
      activeRoleCode: session.activeRoleCode,
      roles: db.roles,
      demoMode,
    });
    if (!allowed || !currentOrg || !currentMembership?.linkedMemberId) return null;
    const member = db.members.find(
      (m) => m.id === currentMembership.linkedMemberId && m.organizationId === currentOrg.id
    );
    if (!member) return null;
    const shg = db.shgs.find((s) => s.id === member.shgId);
    const cluster = db.clusters.find((c) => c.id === member.clusterId);
    const savings = db.savingsEntries.filter((s) => s.organizationId === member.organizationId && s.memberId === member.id);
    const loans = db.loans.filter((l) => l.organizationId === member.organizationId && l.memberId === member.id);
    const repayments = db.loanRepayments.filter((r) => r.organizationId === member.organizationId && r.memberId === member.id);
    const dividends = db.dividends
      .filter((d) => d.organizationId === member.organizationId)
      .flatMap((d) => d.payouts.filter((p) => p.memberId === member.id).map((p) => ({ ...p, fy: d.financialYear, date: d.distributionDate })));
    const requests = db.applications.filter((a) => a.organizationId === member.organizationId && a.memberId === member.id);
    const fds = db.fixedDeposits.filter((f) => f.organizationId === member.organizationId && f.shgId === member.shgId);

    const savingsCollectedPaise = savings.reduce((a, b) => a + (b.entryType === 'withdrawal' ? -b.amountPaise : b.amountPaise), 0);
    const totalSavingsPaise = member.openingSavingsPaise + savingsCollectedPaise;
    const activeLoan = loans.find((l) => l.status === 'active');
    const outstandingPaise = loans.filter((l) => l.status === 'active').reduce((a, b) => a + b.outstandingPrincipalPaise, 0);
    const interestPaidPaise = loans.reduce((a, b) => a + b.totalInterestPaidPaise, 0);
    const estMonthlyInterestPaise = activeLoan ? calculateMonthlyInterestPaise(activeLoan.outstandingPrincipalPaise, activeLoan.interestRateAnnual) : 0;

    return { member, shg, cluster, savings, loans, repayments, dividends, requests, fds, totalSavingsPaise, outstandingPaise, interestPaidPaise, estMonthlyInterestPaise };
  }, [db, currentUser, currentOrg, currentMembership, session.activeRoleCode, demoMode]);
}

const MemberAccessRestricted: React.FC = () => {
  const { language } = useApp();
  return (
    <AccessRestricted
      reason={
        language === 'mr'
          ? 'सदस्य पोर्टल फक्त जोडलेल्या सदस्य नोंदी असलेल्या सदस्यांसाठी आहे.'
          : i18n.t('ui.memberPortalLinkedOnly')
      }
    />
  );
};

function useMemberPortalPermissions() {
  const { db, currentMembership, session, demoMode, entitlementCtx, notify } = useApp();
  const codes = new Set<string>(currentMembership?.roleCodes ?? []);
  if (demoMode && session.activeRoleCode) codes.add(session.activeRoleCode);
  // Own-statement export still needs BOTH the member_portal export
  // permission and the plan export feature.
  const exportDecision = evaluateExportAccess(
    entitlementCtx,
    hasRolePermission(db.roles, [...codes], ['member_portal'], 'export')
  );
  return {
    canExport: exportDecision.allowed,
    exportDeniedReason: exportDecision.reason || i18n.t('ui.exportIsNotAvailable'),
    notifyExportDenied: () => notify('error', exportDecision.reason || i18n.t('ui.exportIsNotAvailable')),
    canPrint: hasRolePermission(db.roles, [...codes], ['member_portal'], 'print'),
  };
}

export const MemberDashboard: React.FC = () => {
  const { t } = useTranslation();
  const { language } = useApp();
  const info = useOwnMember();
  const { canExport, canPrint, notifyExportDenied } = useMemberPortalPermissions();
  if (!info) return <MemberAccessRestricted />;

  return (
    <div className="space-y-4">
      <div className="bg-gradient-to-r from-navy-900 to-navy-800 text-white rounded-2xl p-5 shadow-card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs text-navy-200">{info.member.memberCode} • {info.member.roleInShg.toUpperCase()}</p>
            <h1 className="text-2xl font-bold mt-0.5">{language === 'mr' ? info.member.fullNameMr : info.member.fullNameEn}</h1>
            <p className="text-xs text-navy-200 mt-1">
              {info.shg ? (language === 'mr' ? info.shg.nameMr : info.shg.nameEn) : ''} • {info.cluster ? (language === 'mr' ? info.cluster.nameMr : info.cluster.nameEn) : ''}
            </p>
          </div>
          <Badge tone="green"><Lock className="w-3 h-3 mr-1" /> {i18n.t('ui.privateView')}</Badge>
        </div>
        <div className="mt-4 pt-3 border-t border-navy-700/70 flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            className="!bg-white !text-navy-900 hover:!bg-navy-50"
            onClick={() =>
              canExport
                ? exportToCsv(`statement_${info.member.memberCode}.csv`, [i18n.t('app.date'), i18n.t('ui.type'), i18n.t('ui.mode'), i18n.t('ui.amountInr')], info.savings.map((s) => [s.entryDate, s.entryType, s.paymentMode, s.amountPaise / 100]))
                : notifyExportDenied()
            }
          >
            <Download className="w-3.5 h-3.5" /> {t('member.downloadStatement')}
          </Button>
          {canPrint && (
            <Button
              size="sm"
              variant="ghost"
              className="!bg-transparent !text-white border border-navy-300 hover:!bg-navy-700 hover:!text-white"
              onClick={() => window.print()}
            >
              <Printer className="w-3.5 h-3.5" /> {t('member.printStatement')}
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <StatCard label={t('member.mySavingsBalance')} value={formatCurrency(info.totalSavingsPaise, language)} icon={<PiggyBank className="w-5 h-5" />} tone="emerald" />
        <StatCard label={t('member.outstandingPrincipal')} value={formatCurrency(info.outstandingPaise, language)} icon={<BadgeIndianRupee className="w-5 h-5" />} tone="amber" />
        <StatCard label={t('member.interestPaid')} value={formatCurrency(info.interestPaidPaise, language)} tone="blue" />
        <StatCard label={t('member.interestPayable')} value={formatCurrency(info.estMonthlyInterestPaise, language)} tone="navy" />
      </div>

      <Card title={i18n.t('ui.dividendHistory')}>
        {info.dividends.length === 0 ? (
          <p className="text-xs text-slate-400">{t('app.noData')}</p>
        ) : (
          <div className="space-y-2">
            {info.dividends.map((d, i) => (
              <div key={i} className="flex justify-between items-center text-xs p-2.5 rounded-lg bg-emerald-50/60 border border-emerald-200">
                <span>FY {d.fy} • {formatDate(d.date, language)}</span>
                <strong className="text-emerald-800 tabular-nums">{formatCurrency(d.dividendPaise, language)}</strong>
              </div>
            ))}
          </div>
        )}
      </Card>

      <p className="text-[11px] text-slate-500 text-center">{t('member.privacyNotice')}</p>
    </div>
  );
};

export const MemberSavingsPage: React.FC = () => {
  const { t } = useTranslation();
  const { language } = useApp();
  const info = useOwnMember();
  const { canExport, notifyExportDenied } = useMemberPortalPermissions();
  if (!info) return <MemberAccessRestricted />;

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('nav.memberSavings')}
        subtitle={`${t('member.mySavingsBalance')}: ${formatCurrency(info.totalSavingsPaise, language)}`}
        actions={
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              canExport
                ? exportToCsv('my_savings.csv', [i18n.t('app.date'), i18n.t('ui.month'), i18n.t('ui.type'), i18n.t('ui.mode'), i18n.t('app.amount')], info.savings.map((s) => [s.entryDate, s.month, s.entryType, s.paymentMode, s.amountPaise / 100]))
                : notifyExportDenied()
            }
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </Button>
        }
      />
      <Card>
        <div className="divide-y divide-surface-border">
          {info.savings.map((s) => {
            const fm = FY_MONTHS.find((m) => m.month === s.month);
            return (
              <div key={s.id} className="py-3 flex items-center justify-between text-xs sm:text-sm">
                <div>
                  <p className="font-semibold text-navy-900">{fm ? (language === 'mr' ? fm.labelMr : fm.labelEn) : s.month} — {i18n.t(`enums.${s.entryType}`, s.entryType.replace(/_/g, ' '))}</p>
                  <p className="text-[11px] text-slate-500">{formatDate(s.entryDate, language)} • {s.paymentMode.toUpperCase()}</p>
                </div>
                <span className="font-bold text-emerald-700 tabular-nums">+{formatCurrency(s.amountPaise, language)}</span>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
};

export const MemberLoansPage: React.FC = () => {
  const { t } = useTranslation();
  const { language } = useApp();
  const info = useOwnMember();
  if (!info) return <MemberAccessRestricted />;

  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.memberLoans')} subtitle={i18n.t('ui.yourActiveLoansEmiScheduleAndRepaymentHistory')}/>
      {info.loans.length === 0 ? (
        <Card><p className="text-sm text-slate-400 text-center py-8">{t('app.noData')}</p></Card>
      ) : (
        info.loans.map((l) => (
          <Card key={l.id} title={`${l.loanNumber} — ${l.purpose}`} subtitle={i18n.t('ui.disbursedOn', { date: formatDate(l.disbursementDate, language), rate: l.interestRateAnnual, method: i18n.t(`enums.${l.interestMethod}`, l.interestMethod) })} action={<StatusBadge status={l.status} />}>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-surface-muted"><span className="text-slate-500 block">{i18n.t('finance.principal')}</span><strong className="text-sm tabular-nums">{formatCurrency(l.principalPaise, language)}</strong></div>
              <div className="p-3 rounded-lg bg-amber-50"><span className="text-amber-700 block">{i18n.t('ui.outstanding')}</span><strong className="text-sm text-amber-900 tabular-nums">{formatCurrency(l.outstandingPrincipalPaise, language)}</strong></div>
              <div className="p-3 rounded-lg bg-surface-muted"><span className="text-slate-500 block">{i18n.t('finance.emi')}</span><strong className="text-sm tabular-nums">{formatCurrency(l.emiPaise, language)}</strong></div>
              <div className="p-3 rounded-lg bg-emerald-50"><span className="text-emerald-700 block">{i18n.t('member.interestPaid')}</span><strong className="text-sm text-emerald-900 tabular-nums">{formatCurrency(l.totalInterestPaidPaise, language)}</strong></div>
            </div>
          </Card>
        ))
      )}

      <Card title={i18n.t('ui.repaymentHistory')}>
        <div className="divide-y divide-surface-border">
          {info.repayments.map((r) => (
            <div key={r.id} className="py-2.5 flex justify-between text-xs">
              <div><p className="font-medium text-navy-900">{formatDate(r.repaymentDate, language)}</p><p className="text-[11px] text-slate-500">P: {formatCurrency(r.principalPaise, language)} | I: {formatCurrency(r.interestPaise, language)}</p></div>
              <strong className="text-navy-900 tabular-nums">{formatCurrency(r.totalPaise, language)}</strong>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
};

export const MemberRequestsPage: React.FC = () => {
  const { mutateDb, notify, language } = useApp();
  const { t } = useTranslation();
  const info = useOwnMember();
  const [reqType, setReqType] = useState<'loan_request' | 'profile_update'>('loan_request');
  const [details, setDetails] = useState('');
  const [amount, setAmount] = useState('15000');

  if (!info) return <MemberAccessRestricted />;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const ref = `MBR-REQ-${Date.now().toString().slice(-4)}`;
    mutateDb(
      (prev) => ({
        ...prev,
        applications: [
          {
            id: uid('app'),
            referenceNumber: ref,
            applicationType: reqType,
            organizationId: info.member.organizationId,
            clusterId: info.member.clusterId,
            shgId: info.member.shgId,
            memberId: info.member.id,
            applicantName: info.member.fullNameEn,
            mobile: info.member.mobile,
            payload: { details, amount: reqType === 'loan_request' ? Number(amount) : 0 },
            documents: [],
            status: 'submitted',
            submittedAt: new Date().toISOString(),
          },
          ...prev.applications,
        ],
      }),
      { action: 'MEMBER_REQUEST_SUBMITTED', resource: 'member_portal', details: `Submitted ${reqType} (${ref})` }
    );
    notify('success', i18n.t('ui.requestSubmittedRef', { ref }));
    setDetails('');
  };

  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.memberRequests')} subtitle={i18n.t('ui.submitLoanApplicationsOrProfileUpdateRequesta1cb4e')}/>
      <Card title={i18n.t('ui.newRequest')}>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label={i18n.t('ui.requestType')}>
              <select className={inputCls} value={reqType} onChange={(e) => setReqType(e.target.value as 'loan_request' | 'profile_update')}>
                <option value="loan_request">{t('member.submitLoanRequest')}</option>
                <option value="profile_update">{t('member.submitProfileRequest')}</option>
              </select>
            </FormField>
            {reqType === 'loan_request' && (
              <FormField label={i18n.t('ui.requestedAmount')}>
                <input type="number" className={inputCls} value={amount} onChange={(e) => setAmount(e.target.value)} />
              </FormField>
            )}
          </div>
          <FormField label={i18n.t('ui.detailsPurpose')} required>
            <textarea rows={2} className={inputCls} value={details} onChange={(e) => setDetails(e.target.value)} required />
          </FormField>
          <Button type="submit" size="sm"><Send className="w-3.5 h-3.5" /> {t('app.submit')}</Button>
        </form>
      </Card>
      <Card title={i18n.t('ui.mySubmittedRequests')}>
        {info.requests.length === 0 ? (
          <p className="text-xs text-slate-400">{t('app.noData')}</p>
        ) : (
          <div className="space-y-2">
            {info.requests.map((r) => (
              <div key={r.id} className="p-3 rounded-lg border border-surface-border flex items-center justify-between text-xs">
                <div>
                  <div className="flex items-center gap-2"><FileText className="w-3.5 h-3.5 text-navy-700" /><span className="font-semibold">{r.referenceNumber}</span><Badge tone="blue">{i18n.t(`enums.${r.applicationType}`, r.applicationType.replace(/_/g, ' '))}</Badge></div>
                  <p className="text-slate-500 mt-0.5">{String(r.payload.details || '')} • {formatDate(r.submittedAt, language)}</p>
                </div>
                <StatusBadge status={r.status} />
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};

export const MemberProfilePage: React.FC = () => {
  const { t } = useTranslation();
  const { language } = useApp();
  const info = useOwnMember();
  if (!info) return <MemberAccessRestricted />;

  return (
    <Card title={t('nav.memberProfile')} subtitle={i18n.t('ui.readOnlyVerifiedRecordUseRequestsTabToRequestUpdates')}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
        <div><span className="text-xs text-slate-500 block">{i18n.t('ui.memberCode')}</span><strong className="font-mono">{info.member.memberCode}</strong></div>
        <div><span className="text-xs text-slate-500 block">{i18n.t('ui.fullName')}</span><strong>{info.member.fullNameEn} ({info.member.fullNameMr})</strong></div>
        <div><span className="text-xs text-slate-500 block">{i18n.t('ui.mobile')}</span><strong>{info.member.mobile}</strong></div>
        <div><span className="text-xs text-slate-500 block">{i18n.t('ui.kycMasked')}</span><strong className="font-mono">{info.member.aadhaarMasked}</strong></div>
        <div><span className="text-xs text-slate-500 block">{i18n.t('ui.shg')}</span><strong>{info.shg ? (language === 'mr' ? info.shg.nameMr : info.shg.nameEn) : '—'}</strong></div>
        <div><span className="text-xs text-slate-500 block">{i18n.t('ui.joinedDate')}</span><strong>{formatDate(info.member.joinDate, language)}</strong></div>
        <div className="sm:col-span-2"><span className="text-xs text-slate-500 block">{i18n.t('ui.address')}</span><strong>{info.member.address}</strong></div>
      </div>
    </Card>
  );
};
