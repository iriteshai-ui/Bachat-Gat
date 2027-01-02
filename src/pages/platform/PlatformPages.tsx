import React, { useState } from 'react';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  Building2,
  CheckCircle2,
  CreditCard,
  Layers,
  ShieldAlert,
  Users,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../services/appContext';
import {
  AccessRestricted,
  Badge,
  Button,
  Card,
  PageHeader,
  StatCard,
  StatusBadge,
  FormField,
  inputCls,
} from '../../components/ui';
import { STANDARD_TEN_ACCOUNT_HEADS } from '../../domain/accounting';
import { formatCurrency, formatDate, uid } from '../../domain/money';
import type { SubscriptionPlanId } from '../../domain/types';
import { exceededLimits, tenantUsage } from '../../domain/entitlements';

export const PlatformDashboard: React.FC = () => {
  const { db, language, isPlatformAdmin } = useApp();
  if (!isPlatformAdmin) {
    return <AccessRestricted reason={i18n.t('ui.platformAdministrationIsRestrictedToPlatformf28948')}/>;
  }
  const activeOrgs = db.organizations.filter((o) => o.status === 'active').length;
  const pendingApps = db.organizationApplications.filter(
    (a) => a.status === 'submitted' || a.status === 'under_review'
  ).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title={i18n.t('ui.platformAdminOverview')}
        subtitle={i18n.t('ui.multiTenantHealthOnboardingQueueAndSubscript03cb48')} badge={<Badge tone="navy">{i18n.t('ui.platformScope')}</Badge>}
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label={i18n.t('ui.activeTenants')} value={activeOrgs} sublabel={i18n.t('ui.totalRegistered', { count: db.organizations.length })} icon={<Building2 className="w-5 h-5" />} />
        <StatCard label={i18n.t('ui.pendingApplications')} value={pendingApps} sublabel={i18n.t('ui.awaitingPlatformReview')} icon={<ShieldAlert className="w-5 h-5" />} tone="amber" />
        <StatCard label={i18n.t('ui.totalClustersShgs')} value={`${db.clusters.length} / ${db.shgs.length}`} sublabel={i18n.t('ui.acrossAllTenants')} icon={<Layers className="w-5 h-5" />} tone="blue" />
        <StatCard label={i18n.t('ui.totalRegisteredMembers')} value={db.members.length} sublabel={i18n.t('ui.aggregateUsageCount')} icon={<Users className="w-5 h-5" />} tone="emerald" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card title={i18n.t('ui.tenantUsageStatistics')} subtitle={i18n.t('ui.operationalCountsOnlyNoUnauthorizedFinancial3cc86b')}>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-navy-50 text-navy-800 border-b border-surface-border">
                <tr>
                  <th className="px-3 py-2">{i18n.t('ui.organization')}</th>
                  <th className="px-3 py-2">{i18n.t('ui.plan')}</th>
                  <th className="px-3 py-2">{i18n.t('ui.clusters')}</th>
                  <th className="px-3 py-2">{i18n.t('ui.shgs')}</th>
                  <th className="px-3 py-2">{i18n.t('dataSafety.members')}</th>
                  <th className="px-3 py-2">{i18n.t('app.status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {db.organizations.map((org) => (
                  <tr key={org.id}>
                    <td className="px-3 py-2.5 font-medium text-navy-900">
                      <div>{language === 'mr' ? org.nameMr : org.nameEn}</div>
                      <div className="text-[10px] text-slate-400">{org.code} • {org.district}</div>
                    </td>
                    <td className="px-3 py-2.5"><Badge tone="blue">{org.subscriptionPlanId.toUpperCase()}</Badge></td>
                    <td className="px-3 py-2.5 tabular-nums">{db.clusters.filter((c) => c.organizationId === org.id).length}</td>
                    <td className="px-3 py-2.5 tabular-nums">{db.shgs.filter((s) => s.organizationId === org.id).length}</td>
                    <td className="px-3 py-2.5 tabular-nums">{db.members.filter((m) => m.organizationId === org.id).length}</td>
                    <td className="px-3 py-2.5"><StatusBadge status={org.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card title={i18n.t('ui.systemHealthActivity')} subtitle={i18n.t('ui.globalPlatformTelemetry')}>
          <div className="grid grid-cols-2 gap-3 mb-4">
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-900">
                <Activity className="w-3.5 h-3.5" /> {i18n.t('ui.dataEngine')} </div>
              <p className="text-emerald-700 mt-1">{i18n.t('ui.mockrepositoryActiveLocalstorageV2')}</p>
            </div>
            <div className="p-3 rounded-lg bg-sky-50 border border-sky-200 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-sky-900">
                <CheckCircle2 className="w-3.5 h-3.5" /> {i18n.t('ui.privacyBoundary')} </div>
              <p className="text-sky-700 mt-1">{i18n.t('ui.tenantFinancialIsolationEnforced')}</p>
            </div>
          </div>
          {/* Platform-scope activity only: action/resource/status, never tenant
              financial details or amounts from audit log free text. */}
          <div className="space-y-2 max-h-48 overflow-y-auto">
            {db.auditLogs
              .filter((log) => log.organizationId === null)
              .slice(0, 6)
              .map((log) => (
                <div key={log.id} className="text-xs p-2.5 rounded-lg bg-surface-muted border border-surface-border">
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-navy-900">{log.action}</span>
                    <span className="text-[10px] text-slate-400">{formatDate(log.timestamp, language)}</span>
                  </div>
                  <p className="text-slate-600 mt-0.5">
                    {log.resource} • {log.actorRole} • {log.severity}
                  </p>
                </div>
              ))}
          </div>
        </Card>
      </div>
    </div>
  );
};

export const PlatformOrgsPage: React.FC = () => {
  const { db, mutateDb, guardedMutateDb, notify, language, currentUser, isPlatformAdmin } = useApp();

  const approveApplication = (appId: string) => {
    if (!isPlatformAdmin) return;
    const app = db.organizationApplications.find((a) => a.id === appId);
    if (!app) return;
    // Idempotent: a decided application never provisions a second tenant.
    if (app.status === 'approved' || app.createdOrganizationId) {
      notify('info', i18n.t('ui.applicationAlreadyApprovedNoDup', { ref: app.referenceNumber }));
      return;
    }
    if (app.status === 'rejected') {
      notify('error', i18n.t('ui.applicationRejectedCannotApprove', { ref: app.referenceNumber }));
      return;
    }
    const newOrgId = uid('org');
    const code = `ORG-${app.district.slice(0, 3).toUpperCase()}-${String(db.organizations.length + 1).padStart(2, '0')}`;
    const now = new Date().toISOString();

    const savedApprove = guardedMutateDb(
      'platform_orgs',
      'approve',
      (prev) => {
        const current = prev.organizationApplications.find((a) => a.id === appId);
        if (!current || current.status === 'approved' || current.createdOrganizationId) return prev;
        return {
        ...prev,
        organizations: [
          ...prev.organizations,
          {
            id: newOrgId,
            code,
            nameEn: app.organizationName,
            nameMr: app.organizationNameMr || app.organizationName,
            type: app.organizationType,
            registrationNumber: app.registrationNumber,
            address: app.address,
            district: app.district,
            state: app.state,
            pinCode: app.pinCode,
            contactPerson: app.contactPerson,
            mobile: app.mobile,
            email: app.email,
            logoText: app.organizationName.slice(0, 2).toUpperCase(),
            logoColor: '#16324f',
            defaultLanguage: app.preferredLanguage,
            status: 'active',
            subscriptionPlanId: 'trial',
            expectedClusters: app.expectedClusters,
            expectedShgs: app.expectedShgs,
            financialYearStartMonth: 4,
            memberPortalEnabled: true,
            // Trial plan does not include maker-checker or Bazar; toggles
            // must not promise features the plan excludes. They can be
            // enabled after a plan upgrade.
            makerCheckerEnabled: false,
            bazarEnabled: false,
            defaultInterestRateAnnual: 12,
            interestCalculationMethod: 'reducing_balance',
            monthlySavingsTargetPaise: 50000,
            createdAt: now,
            updatedAt: now,
          },
        ],
        accountHeads: [
          ...prev.accountHeads,
          ...STANDARD_TEN_ACCOUNT_HEADS.map((h) => ({
            ...h,
            id: `ah_${newOrgId}_${h.code}`,
            organizationId: newOrgId,
          })),
        ],
        organizationSubscriptions: [
          ...prev.organizationSubscriptions,
          {
            id: uid('sub'),
            organizationId: newOrgId,
            planId: 'trial',
            status: 'trial',
            startedAt: now.slice(0, 10),
            renewsAt: '2027-03-31',
            demoMode: true,
          },
        ],
        organizationApplications: prev.organizationApplications.map((a) =>
          a.id === appId
            ? {
                ...a,
                status: 'approved',
                reviewedBy: currentUser?.name,
                reviewedAt: now,
                createdOrganizationId: newOrgId,
                reviewNotes: 'Approved and provisioned with 10 standard SHG account heads.',
              }
            : a
        ),
        };
      },
      {
        action: 'ORG_APP_APPROVED',
        resource: 'platform_orgs',
        entityId: newOrgId,
        details: `Approved onboarding application ${app.referenceNumber} (${app.organizationName})`,
        organizationId: null,
      }
    );
    if (savedApprove) notify('success', i18n.t('ui.organizationCreatedActivated', { name: app.organizationName }));
  };

  const rejectApplication = (appId: string) => {
    if (!isPlatformAdmin) return;
    const app = db.organizationApplications.find((a) => a.id === appId);
    if (!app) return;
    if (app.status === 'approved' || app.status === 'rejected') {
      notify('error', i18n.t('ui.applicationAlreadyStatus', { ref: app.referenceNumber, status: i18n.t(`status.${app.status}`, app.status) }));
      return;
    }
    const savedReject = guardedMutateDb(
      'platform_orgs',
      'reject',
      (prev) => ({
        ...prev,
        organizationApplications: prev.organizationApplications.map((a) =>
          a.id === appId
            ? { ...a, status: 'rejected', reviewedBy: currentUser?.name, reviewedAt: new Date().toISOString() }
            : a
        ),
      }),
      {
        action: 'ORG_APP_REJECTED',
        resource: 'platform_orgs',
        entityId: appId,
        details: `Rejected application ${app.referenceNumber}`,
        organizationId: null,
      }
    );
    if (savedReject) notify('warning', i18n.t('ui.applicationMarkedAsRejected'));
  };

  const toggleOrgStatus = (orgId: string) => {
    if (!isPlatformAdmin) return;
    const org = db.organizations.find((o) => o.id === orgId);
    if (!org) return;
    if (org.status !== 'active' && org.status !== 'suspended') {
      notify('error', i18n.t('ui.orgStatusOnlyActiveSuspend', { org: org.nameEn, status: i18n.t(`status.${org.status}`, org.status) }));
      return;
    }
    const nextStatus = org.status === 'active' ? 'suspended' : 'active';
    const savedToggle = guardedMutateDb(
      'platform_orgs',
      'edit',
      (prev) => ({
        ...prev,
        organizations: prev.organizations.map((o) =>
          o.id === orgId ? { ...o, status: nextStatus, updatedAt: new Date().toISOString() } : o
        ),
      }),
      {
        action: nextStatus === 'active' ? 'ORG_ACTIVATED' : 'ORG_SUSPENDED',
        resource: 'platform_orgs',
        entityId: orgId,
        details: `Changed ${org.nameEn} status to ${nextStatus}`,
        organizationId: null,
        severity: nextStatus === 'suspended' ? 'warning' : 'info',
      }
    );
    if (!savedToggle) return;
    notify(
      nextStatus === 'suspended' ? 'warning' : 'success',
      nextStatus === 'suspended'
        ? `${org.nameEn} suspended. Its users are now blocked from the ERP, Member Portal and Bazar until reactivated (Platform Admin support view and Demo Mode exploration excepted).`
        : `${org.nameEn} reactivated. Its users can sign in and use the ERP again.`
    );
  };

  const changePlan = (orgId: string, planId: SubscriptionPlanId) => {
    if (!isPlatformAdmin) return;
    const org = db.organizations.find((o) => o.id === orgId);
    const plan = db.subscriptionPlans.find((pl) => pl.id === planId);
    if (!org || !plan) return;
    if (org.subscriptionPlanId === planId) return;
    // Downgrades are allowed, but existing records above the new limits
    // are grandfathered and new creation stays blocked until usage fits.
    const exceeded = exceededLimits(plan, tenantUsage(db, orgId));
    const savedPlan = guardedMutateDb(
      'platform_plans',
      'edit',
      (prev) => ({
        ...prev,
        organizations: prev.organizations.map((o) => (o.id === orgId ? { ...o, subscriptionPlanId: planId } : o)),
        organizationSubscriptions: prev.organizationSubscriptions.map((sub) =>
          sub.organizationId === orgId ? { ...sub, planId } : sub
        ),
      }),
      { action: 'ORG_PLAN_CHANGED', resource: 'platform_plans', entityId: orgId, details: `Changed plan to ${planId}`, organizationId: null }
    );
    if (!savedPlan) return;
    if (exceeded.length > 0) {
      notify(
        'warning',
        `Plan changed to ${plan.nameEn}, but current usage exceeds it (${exceeded
          .map((e) => `${e.label} ${e.current}/${e.max}`)
          .join(', ')}). Existing records remain; adding more is blocked until usage fits or the plan is upgraded. Plan features/toggles now apply immediately.`
      );
    } else {
      notify('success', i18n.t('ui.planUpdated', { plan: plan.nameEn, org: org.nameEn }));
    }
  };

  if (!isPlatformAdmin) {
    return <AccessRestricted reason={i18n.t('ui.platformAdministrationIsRestrictedToPlatformf28948')}/>;
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={i18n.t('ui.tenantsOrganizationOnboarding')} subtitle={i18n.t('ui.reviewPublicOnboardingSubmissionsProvisionIsa8c3e6')}/>

      <Card title={i18n.t('ui.onboardingApplicationsQueue')} subtitle={i18n.t('ui.submittedViaPublicRegistrationPortalRegisterd76c2a')}>
        <div className="space-y-3">
          {db.organizationApplications.map((app) => (
            <div key={app.id} className="p-4 rounded-xl border border-surface-border bg-surface-muted/40 flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-sm text-navy-900">{app.organizationName}</span>
                  <Badge tone="navy">{app.referenceNumber}</Badge>
                  <StatusBadge status={app.status} />
                </div>
                <p className="text-xs text-slate-600">
                  {app.contactPerson} • {app.mobile} • {app.email}
                </p>
                <p className="text-xs text-slate-500">
                  {app.address}, {app.district}, {app.state} — {app.pinCode} | Expected: {app.expectedClusters} clusters, {app.expectedShgs} SHGs
                </p>
              </div>
              {(app.status === 'submitted' || app.status === 'under_review') && (
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="success" onClick={() => approveApplication(app.id)}>
                    <CheckCircle2 className="w-3.5 h-3.5" /> {i18n.t('ui.approveProvision')} </Button>
                  <Button size="sm" variant="danger" onClick={() => rejectApplication(app.id)}>
                    <XCircle className="w-3.5 h-3.5" /> {i18n.t('app.reject')} </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>

      <Card title={i18n.t('ui.registeredTenantOrganizations')}>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-navy-50 text-navy-800 border-b border-surface-border">
              <tr>
                <th className="px-3 py-2.5">{i18n.t('ui.codeName')}</th>
                <th className="px-3 py-2.5">{i18n.t('ui.district')}</th>
                <th className="px-3 py-2.5">{i18n.t('ui.subscriptionPlan')}</th>
                <th className="px-3 py-2.5">{i18n.t('ui.clustersShgsMembersUsers')}</th>
                <th className="px-3 py-2.5">{i18n.t('app.status')}</th>
                <th className="px-3 py-2.5 text-right">{i18n.t('app.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {db.organizations.map((org) => (
                <tr key={org.id}>
                  <td className="px-3 py-3">
                    <div className="font-semibold text-navy-900">{language === 'mr' ? org.nameMr : org.nameEn}</div>
                    <div className="text-[11px] text-slate-500">{org.code} • {org.email}</div>
                  </td>
                  <td className="px-3 py-3">{org.district}, {org.state}</td>
                  <td className="px-3 py-3">
                    <select
                      className="text-xs rounded border border-surface-border bg-white px-2 py-1"
                      value={org.subscriptionPlanId}
                      onChange={(e) => changePlan(org.id, e.target.value as SubscriptionPlanId)}
                    >
                      {db.subscriptionPlans.map((p) => (
                        <option key={p.id} value={p.id}>{p.nameEn}</option>
                      ))}
                    </select>
                  </td>
                  <td className="px-3 py-3 tabular-nums">
                    {db.clusters.filter((c) => c.organizationId === org.id).length} /{' '}
                    {db.shgs.filter((shg) => shg.organizationId === org.id).length} /{' '}
                    {db.members.filter((m) => m.organizationId === org.id).length} /{' '}
                    {tenantUsage(db, org.id).users}
                    {org.status === 'suspended' && (
                      <span className="block text-[10px] text-rose-700 font-semibold">{i18n.t('ui.usersBlockedUntilReactivated')}</span>
                    )}
                  </td>
                  <td className="px-3 py-3"><StatusBadge status={org.status} /></td>
                  <td className="px-3 py-3 text-right space-x-2">
                    <Button
                      size="sm"
                      variant={org.status === 'active' ? 'danger' : 'success'}
                      onClick={() => toggleOrgStatus(org.id)}
                    >
                      {org.status === 'active' ? i18n.t('ui.suspend') : i18n.t('ui.activate')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};

export const PlatformPlansPage: React.FC = () => {
  const { db, language, isPlatformAdmin } = useApp();
  if (!isPlatformAdmin) {
    return <AccessRestricted reason={i18n.t('ui.platformAdministrationIsRestrictedToPlatformf28948')}/>;
  }
  return (
    <div className="space-y-5">
      <PageHeader
        title={i18n.t('ui.subscriptionPlansEntitlementsDemoMode')} subtitle={i18n.t('ui.enforcedEntitlementsPlanFeaturesGateModulesRa431e9')}/>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {db.subscriptionPlans.map((plan) => (
          <Card key={plan.id} className="flex flex-col">
            <div className="flex items-center justify-between mb-2">
              <Badge tone={plan.id === 'standard' ? 'navy' : 'slate'}>{plan.code}</Badge>
              <CreditCard className="w-4 h-4 text-navy-600" />
            </div>
            <h3 className="text-lg font-bold text-navy-900">
              {language === 'mr' ? plan.nameMr : plan.nameEn}
            </h3>
            <p className="text-2xl font-bold text-navy-800 mt-1 tabular-nums">
              {formatCurrency(plan.monthlyPricePaise, language)}
              <span className="text-xs font-normal text-slate-500"> / mo</span>
            </p>
            <div className="mt-4 pt-3 border-t border-surface-border space-y-1.5 text-xs text-slate-600">
              <p>{i18n.t('ui.clusters7000')} <strong className="text-navy-900">{plan.limits.maxClusters}</strong></p>
              <p>{i18n.t('ui.shgsb51f')} <strong className="text-navy-900">{plan.limits.maxShgs}</strong></p>
              <p>{i18n.t('ui.members')} <strong className="text-navy-900">{plan.limits.maxMembers}</strong></p>
              <p>{i18n.t('ui.users')} <strong className="text-navy-900">{plan.limits.maxUsers}</strong></p>
              <p>{i18n.t('ui.customFields')} <strong className="text-navy-900">{plan.limits.maxCustomFields}</strong></p>
              <p>{i18n.t('ui.storage')} <strong className="text-navy-900">{plan.limits.maxStorageMb} MB</strong></p>
              <p>{i18n.t('ui.organizationsOnPlan')} <strong className="text-navy-900">{db.organizations.filter((o) => o.subscriptionPlanId === plan.id).length}</strong></p>
            </div>
            <div className="mt-4 pt-3 border-t border-surface-border flex flex-wrap gap-1">
              {Object.entries(plan.features).map(([k, enabled]) => (
                <Badge key={k} tone={enabled ? 'green' : 'slate'}>
                  {enabled ? '✓' : '—'} {k.replace(/([A-Z])/g, ' $1')}
                </Badge>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
};

export const PlatformSettingsPage: React.FC = () => {
  const { db, mutateDb, guardedMutateDb, notify, isPlatformAdmin } = useApp();
  const [form, setForm] = useState(db.platformSettings);
  const { t } = useTranslation();

  if (!isPlatformAdmin) {
    return <AccessRestricted reason={i18n.t('ui.platformAdministrationIsRestrictedToPlatformf28948')}/>;
  }

  return (
    <div className="space-y-5 max-w-3xl">
      <PageHeader title={i18n.t('ui.platformWideSettings')} subtitle={i18n.t('ui.configureGlobalModulesRegistrationPolicyAndDefaults')}/>
      <Card>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField label={i18n.t('ui.platformNameEn')}>
            <input className={inputCls} value={form.platformNameEn} onChange={(e) => setForm({ ...form, platformNameEn: e.target.value })} />
          </FormField>
          <FormField label={i18n.t('ui.platformNameMr')}>
            <input className={inputCls} value={form.platformNameMr} onChange={(e) => setForm({ ...form, platformNameMr: e.target.value })} />
          </FormField>
          <FormField label={i18n.t('ui.supportEmail')}>
            <input className={inputCls} value={form.supportEmail} onChange={(e) => setForm({ ...form, supportEmail: e.target.value })} />
          </FormField>
          <FormField label={i18n.t('ui.defaultLanguage')}>
            <select className={inputCls} value={form.defaultLanguage} onChange={(e) => setForm({ ...form, defaultLanguage: e.target.value as 'en' | 'mr' })}>
              <option value="en">English</option>
              <option value="mr">Marathi (मराठी)</option>
            </select>
          </FormField>
        </div>

        <div className="mt-5 pt-4 border-t border-surface-border space-y-2.5 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={form.allowPublicOrgRegistration} onChange={(e) => setForm({ ...form, allowPublicOrgRegistration: e.target.checked })} />
            <span>{i18n.t('ui.allowPublicOrganizationRegistrationRegisterO3cc761')}</span>
          </label>
          <p className="text-xs font-semibold text-slate-500 pt-2">{i18n.t('ui.globalModules')}</p>
          <p className="text-[11px] text-slate-500">{i18n.t('ui.theseSwitchesAreEnforcedImmediatelyDisabling5529e2')} </p>
          <div className="grid grid-cols-2 gap-2 text-xs">
            {Object.entries(form.globalModules).map(([k, v]) => (
              <label key={k} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={v}
                  onChange={(e) => setForm({ ...form, globalModules: { ...form.globalModules, [k]: e.target.checked } })}
                />
                <span>{k}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="mt-5">
          <Button
            onClick={() => {
              if (!isPlatformAdmin) return;
              const saved = guardedMutateDb(
                'platform_settings',
                'configure',
                (prev) => ({ ...prev, platformSettings: form }),
                {
                  action: 'PLATFORM_SETTINGS_UPDATED',
                  resource: 'platform_settings',
                  details: 'Updated global platform configuration',
                  organizationId: null,
                }
              );
              if (saved) notify('success', i18n.t('ui.platformSettingsSaved'));
            }}
          >
            {t('app.save')}
          </Button>
        </div>
      </Card>
    </div>
  );
};
