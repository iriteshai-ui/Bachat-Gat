import React, { useState } from 'react';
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

export const PlatformDashboard: React.FC = () => {
  const { db, language, isPlatformAdmin } = useApp();
  if (!isPlatformAdmin) {
    return <AccessRestricted reason="Platform administration is restricted to Platform Admin users." />;
  }
  const activeOrgs = db.organizations.filter((o) => o.status === 'active').length;
  const pendingApps = db.organizationApplications.filter(
    (a) => a.status === 'submitted' || a.status === 'under_review'
  ).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title={language === 'mr' ? 'प्लॅटफॉर्म आढावा' : 'Platform Admin Overview'}
        subtitle="Multi-tenant health, onboarding queue, and subscription telemetry (tenant financial details remain isolated)."
        badge={<Badge tone="navy">Platform Scope</Badge>}
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Active Tenants" value={activeOrgs} sublabel={`${db.organizations.length} total registered`} icon={<Building2 className="w-5 h-5" />} />
        <StatCard label="Pending Applications" value={pendingApps} sublabel="Awaiting platform review" icon={<ShieldAlert className="w-5 h-5" />} tone="amber" />
        <StatCard label="Total Clusters / SHGs" value={`${db.clusters.length} / ${db.shgs.length}`} sublabel="Across all tenants" icon={<Layers className="w-5 h-5" />} tone="blue" />
        <StatCard label="Total Registered Members" value={db.members.length} sublabel="Aggregate usage count" icon={<Users className="w-5 h-5" />} tone="emerald" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card title="Tenant Usage Statistics" subtitle="Operational counts only — no unauthorized financial inspection">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-navy-50 text-navy-800 border-b border-surface-border">
                <tr>
                  <th className="px-3 py-2">Organization</th>
                  <th className="px-3 py-2">Plan</th>
                  <th className="px-3 py-2">Clusters</th>
                  <th className="px-3 py-2">SHGs</th>
                  <th className="px-3 py-2">Members</th>
                  <th className="px-3 py-2">Status</th>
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

        <Card title="System Health & Activity" subtitle="Global platform telemetry">
          <div className="grid grid-cols-2 gap-3 mb-4">
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-900">
                <Activity className="w-3.5 h-3.5" /> Data Engine
              </div>
              <p className="text-emerald-700 mt-1">MockRepository Active (LocalStorage v2)</p>
            </div>
            <div className="p-3 rounded-lg bg-sky-50 border border-sky-200 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-sky-900">
                <CheckCircle2 className="w-3.5 h-3.5" /> Privacy Boundary
              </div>
              <p className="text-sky-700 mt-1">Tenant Financial Isolation Enforced</p>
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
  const { db, mutateDb, notify, language, currentUser, isPlatformAdmin } = useApp();

  const approveApplication = (appId: string) => {
    if (!isPlatformAdmin) return;
    const app = db.organizationApplications.find((a) => a.id === appId);
    if (!app) return;
    const newOrgId = uid('org');
    const code = `ORG-${app.district.slice(0, 3).toUpperCase()}-${String(db.organizations.length + 1).padStart(2, '0')}`;
    const now = new Date().toISOString();

    mutateDb(
      (prev) => ({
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
            makerCheckerEnabled: true,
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
      }),
      {
        action: 'ORG_APP_APPROVED',
        resource: 'platform_orgs',
        entityId: newOrgId,
        details: `Approved onboarding application ${app.referenceNumber} (${app.organizationName})`,
        organizationId: null,
      }
    );
    notify('success', `Organization "${app.organizationName}" created and activated.`);
  };

  const rejectApplication = (appId: string) => {
    if (!isPlatformAdmin) return;
    const app = db.organizationApplications.find((a) => a.id === appId);
    if (!app) return;
    mutateDb(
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
    notify('warning', 'Application marked as rejected.');
  };

  const toggleOrgStatus = (orgId: string) => {
    if (!isPlatformAdmin) return;
    const org = db.organizations.find((o) => o.id === orgId);
    if (!org) return;
    const nextStatus = org.status === 'active' ? 'suspended' : 'active';
    mutateDb(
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
    notify('info', `${org.nameEn} is now ${nextStatus}.`);
  };

  const changePlan = (orgId: string, planId: SubscriptionPlanId) => {
    if (!isPlatformAdmin) return;
    mutateDb(
      (prev) => ({
        ...prev,
        organizations: prev.organizations.map((o) => (o.id === orgId ? { ...o, subscriptionPlanId: planId } : o)),
      }),
      { action: 'ORG_PLAN_CHANGED', resource: 'platform_plans', entityId: orgId, details: `Changed plan to ${planId}`, organizationId: null }
    );
    notify('success', `Subscription plan updated to ${planId.toUpperCase()}.`);
  };

  if (!isPlatformAdmin) {
    return <AccessRestricted reason="Platform administration is restricted to Platform Admin users." />;
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Tenants & Organization Onboarding"
        subtitle="Review public onboarding submissions, provision isolated tenants, and manage status."
      />

      <Card title="Onboarding Applications Queue" subtitle="Submitted via Public Registration Portal (/register/organization)">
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
                    <CheckCircle2 className="w-3.5 h-3.5" /> Approve & Provision
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => rejectApplication(app.id)}>
                    <XCircle className="w-3.5 h-3.5" /> Reject
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>

      <Card title="Registered Tenant Organizations">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-navy-50 text-navy-800 border-b border-surface-border">
              <tr>
                <th className="px-3 py-2.5">Code / Name</th>
                <th className="px-3 py-2.5">District</th>
                <th className="px-3 py-2.5">Subscription Plan</th>
                <th className="px-3 py-2.5">Clusters / SHGs / Members</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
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
                    {db.members.filter((m) => m.organizationId === org.id).length}
                  </td>
                  <td className="px-3 py-3"><StatusBadge status={org.status} /></td>
                  <td className="px-3 py-3 text-right space-x-2">
                    <Button
                      size="sm"
                      variant={org.status === 'active' ? 'danger' : 'success'}
                      onClick={() => toggleOrgStatus(org.id)}
                    >
                      {org.status === 'active' ? 'Suspend' : 'Activate'}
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
    return <AccessRestricted reason="Platform administration is restricted to Platform Admin users." />;
  }
  return (
    <div className="space-y-5">
      <PageHeader
        title="Subscription Plans & Entitlements (Demo Mode)"
        subtitle="Configurable tenant limits and module entitlements — no payment gateway integrated in v2.0 milestone."
      />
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
              <p>Clusters: <strong className="text-navy-900">{plan.limits.maxClusters}</strong></p>
              <p>SHGs: <strong className="text-navy-900">{plan.limits.maxShgs}</strong></p>
              <p>Members: <strong className="text-navy-900">{plan.limits.maxMembers}</strong></p>
              <p>Users: <strong className="text-navy-900">{plan.limits.maxUsers}</strong></p>
              <p>Custom Fields: <strong className="text-navy-900">{plan.limits.maxCustomFields}</strong></p>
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
  const { db, mutateDb, notify, isPlatformAdmin } = useApp();
  const [form, setForm] = useState(db.platformSettings);
  const { t } = useTranslation();

  if (!isPlatformAdmin) {
    return <AccessRestricted reason="Platform administration is restricted to Platform Admin users." />;
  }

  return (
    <div className="space-y-5 max-w-3xl">
      <PageHeader title="Platform-Wide Settings" subtitle="Configure global modules, registration policy, and defaults." />
      <Card>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField label="Platform Name (EN)">
            <input className={inputCls} value={form.platformNameEn} onChange={(e) => setForm({ ...form, platformNameEn: e.target.value })} />
          </FormField>
          <FormField label="Platform Name (MR)">
            <input className={inputCls} value={form.platformNameMr} onChange={(e) => setForm({ ...form, platformNameMr: e.target.value })} />
          </FormField>
          <FormField label="Support Email">
            <input className={inputCls} value={form.supportEmail} onChange={(e) => setForm({ ...form, supportEmail: e.target.value })} />
          </FormField>
          <FormField label="Default Language">
            <select className={inputCls} value={form.defaultLanguage} onChange={(e) => setForm({ ...form, defaultLanguage: e.target.value as 'en' | 'mr' })}>
              <option value="en">English</option>
              <option value="mr">Marathi (मराठी)</option>
            </select>
          </FormField>
        </div>

        <div className="mt-5 pt-4 border-t border-surface-border space-y-2.5 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={form.allowPublicOrgRegistration} onChange={(e) => setForm({ ...form, allowPublicOrgRegistration: e.target.checked })} />
            <span>Allow Public Organization Registration (/register/organization)</span>
          </label>
          <p className="text-xs font-semibold text-slate-500 pt-2">Global Modules</p>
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
              mutateDb((prev) => ({ ...prev, platformSettings: form }), {
                action: 'PLATFORM_SETTINGS_UPDATED',
                resource: 'platform_settings',
                details: 'Updated global platform configuration',
                organizationId: null,
              });
              notify('success', 'Platform settings saved.');
            }}
          >
            {t('app.save')}
          </Button>
        </div>
      </Card>
    </div>
  );
};
