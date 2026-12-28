import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Plus, ShieldAlert, ShieldCheck, Trash2, XCircle } from 'lucide-react';
import { useApp } from '../../services/appContext';
import {
  AccessRestricted,
  Badge,
  Button,
  Card,
  FormField,
  Modal,
  PageHeader,
  StatusBadge,
  Tabs,
  inputCls,
} from '../../components/ui';
import { formatCurrency, formatDateTime, uid } from '../../domain/money';
import type {
  CustomFieldDefinition,
  CustomFieldEntity,
  CustomFieldType,
  PermissionAction,
  PermissionResource,
  RoleDefinition,
} from '../../domain/types';

// ============================================================
// 1. Maker-Checker Approval Workflows Queue
// ============================================================
export const ApprovalsPage: React.FC = () => {
  const { db, currentOrg, currentUser, session, can, mutateDb, notify, language } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('approvals', 'view');

  if (!currentOrg || !viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;
  const requests = db.approvalRequests.filter((a) => a.organizationId === currentOrg.id);

  const actOnRequest = (reqId: string, decision: 'approved' | 'rejected') => {
    const req = requests.find((r) => r.id === reqId);
    if (!req) return;
    const perm = can('approvals', decision === 'approved' ? 'approve' : 'reject', {
      targetClusterId: req.clusterId,
      targetShgId: req.shgId,
      amountPaise: req.amountPaise,
      createdByUserId: req.requestedByUserId,
    });
    if (!perm.allowed) {
      notify('error', perm.reason || t('finance.selfApprovalBlocked'));
      return;
    }

    const now = new Date().toISOString();
    mutateDb(
      (prev) => ({
        ...prev,
        approvalRequests: prev.approvalRequests.map((a) =>
          a.id === reqId
            ? {
                ...a,
                status: decision,
                updatedAt: now,
                history: [
                  ...a.history,
                  {
                    stepOrder: a.currentStepOrder,
                    action: decision,
                    actorUserId: currentUser?.id || 'sys',
                    actorName: currentUser?.name || 'System',
                    roleCode: session.activeRoleCode || 'approver',
                    timestamp: now,
                  },
                ],
              }
            : a
        ),
        transactions:
          req.entityType === 'transaction' || req.entityType === 'expense'
            ? prev.transactions.map((tx) =>
                tx.id === req.entityId
                  ? {
                      ...tx,
                      status: decision === 'approved' ? 'posted' : 'rejected',
                      approvedByUserId: currentUser?.id,
                      approvedByName: currentUser?.name,
                      postedAt: decision === 'approved' ? now : undefined,
                    }
                  : tx
              )
            : prev.transactions,
        loans:
          req.entityType === 'loan'
            ? prev.loans.map((l) =>
                l.id === req.entityId
                  ? {
                      ...l,
                      status: decision === 'approved' ? 'active' : 'rejected',
                      approvedByName: currentUser?.name,
                    }
                  : l
              )
            : prev.loans,
      }),
      {
        action: `APPROVAL_${decision.toUpperCase()}`,
        resource: 'approvals',
        entityId: req.entityId,
        details: `${decision.toUpperCase()} "${req.title}"`,
        severity: decision === 'rejected' ? 'warning' : 'info',
      }
    );
    notify(decision === 'approved' ? 'success' : 'warning', `Request ${decision}.`);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('nav.approvals')}
        subtitle={t('app.makerCheckerNote')}
        badge={<Badge tone={currentOrg.makerCheckerEnabled ? 'green' : 'slate'}>Maker-Checker: {currentOrg.makerCheckerEnabled ? 'ON' : 'OFF'}</Badge>}
      />
      <div className="space-y-3">
        {requests.length === 0 ? (
          <Card><p className="text-sm text-slate-400 text-center py-8">{t('app.noData')}</p></Card>
        ) : (
          requests.map((r) => {
            const selfBlocked = currentOrg.makerCheckerEnabled && r.requestedByUserId === currentUser?.id;
            return (
              <Card key={r.id}>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-navy-900">{r.title}</span>
                      <Badge tone="navy">{r.entityType}</Badge>
                      <StatusBadge status={r.status} />
                    </div>
                    <p className="text-xs text-slate-600">{r.summary}</p>
                    <p className="text-[11px] text-slate-500">
                      Maker: <strong>{r.requestedByName}</strong> • {formatDateTime(r.createdAt, language)}
                      {r.amountPaise ? ` • Amount: ${formatCurrency(r.amountPaise, language)}` : ''}
                    </p>
                    {selfBlocked && r.status === 'pending' && (
                      <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1 inline-flex items-center gap-1 mt-1">
                        <ShieldAlert className="w-3.5 h-3.5" /> {t('finance.selfApprovalBlocked')} Switch role to Treasurer or Org Admin to approve.
                      </p>
                    )}
                  </div>
                  {r.status === 'pending' && (
                    <div className="flex items-center gap-2">
                      <Button size="sm" variant="success" disabled={selfBlocked} onClick={() => actOnRequest(r.id, 'approved')}>
                        <CheckCircle2 className="w-3.5 h-3.5" /> {t('app.approve')}
                      </Button>
                      <Button size="sm" variant="danger" disabled={selfBlocked} onClick={() => actOnRequest(r.id, 'rejected')}>
                        <XCircle className="w-3.5 h-3.5" /> {t('app.reject')}
                      </Button>
                    </div>
                  )}
                </div>
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
};

// ============================================================
// 2. Users & Configurable Data-Driven RBAC Engine
// ============================================================
export const UsersRolesPage: React.FC = () => {
  const { db, currentOrg, can, mutateDb, notify, language } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('users_roles', 'view');
  const [tab, setTab] = useState('roles');
  const [roleModal, setRoleModal] = useState(false);
  const [newRole, setNewRole] = useState({ code: '', nameEn: '', nameMr: '', description: '', resource: 'reports' as PermissionResource, actions: ['view', 'export'] as PermissionAction[], scope: 'organization' as 'organization' | 'cluster' | 'shg' });

  if (!currentOrg || !viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;

  const orgRoles = db.roles.filter((r) => r.level === 'organization' && (r.organizationId === null || r.organizationId === currentOrg.id));
  const orgMemberships = db.memberships.filter((m) => m.organizationId === currentOrg.id);

  const handleAddRole = (e: React.FormEvent) => {
    e.preventDefault();
    const role: RoleDefinition = {
      id: uid('role'),
      organizationId: currentOrg.id,
      code: newRole.code.trim().toLowerCase().replace(/\s+/g, '_'),
      nameEn: newRole.nameEn.trim(),
      nameMr: newRole.nameMr.trim() || newRole.nameEn.trim(),
      description: newRole.description,
      level: 'organization',
      isSystem: false,
      permissions: [{ resource: newRole.resource, actions: newRole.actions, scope: newRole.scope, canExport: newRole.actions.includes('export') }],
    };
    mutateDb((prev) => ({ ...prev, roles: [...prev.roles, role] }), { action: 'CUSTOM_ROLE_CREATED', resource: 'users_roles', entityId: role.id, details: `Created custom role ${role.nameEn}` });
    notify('success', 'Custom role created.');
    setRoleModal(false);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('nav.usersRoles')}
        subtitle="Data-driven RBAC permissions matrix — zero hardcoded checks in UI components."
        actions={<Button size="sm" onClick={() => setRoleModal(true)}><Plus className="w-3.5 h-3.5" /> Create Custom Role</Button>}
      />
      <Tabs activeId={tab} onChange={setTab} tabs={[{ id: 'roles', label: 'Roles & Permission Rules', count: orgRoles.length }, { id: 'users', label: 'Organization Users', count: orgMemberships.length }]} />

      {tab === 'roles' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {orgRoles.map((r) => (
            <Card key={r.id} title={language === 'mr' ? r.nameMr : r.nameEn} subtitle={r.description} action={<Badge tone={r.isSystem ? 'navy' : 'blue'}>{r.isSystem ? 'System' : 'Custom'}</Badge>}>
              <div className="space-y-1.5 text-xs max-h-52 overflow-y-auto">
                {r.permissions.map((p, idx) => (
                  <div key={idx} className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-surface-muted border border-surface-border">
                    <span className="font-semibold text-navy-900">{p.resource}</span>
                    <div className="flex flex-wrap gap-1">
                      <Badge tone="navy">{p.scope}</Badge>
                      {p.actions.map((a) => <Badge key={a} tone="slate">{a}</Badge>)}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-navy-50 text-navy-800 border-b border-surface-border"><tr><th className="px-3 py-2">User</th><th className="px-3 py-2">Email</th><th className="px-3 py-2">Roles</th><th className="px-3 py-2">Scope Assignments</th><th className="px-3 py-2">Status</th></tr></thead>
              <tbody className="divide-y divide-surface-border">
                {orgMemberships.map((m) => {
                  const u = db.users.find((x) => x.id === m.userId);
                  if (!u) return null;
                  return (
                    <tr key={m.id}>
                      <td className="px-3 py-2.5 font-semibold text-navy-900">{u.name}</td>
                      <td className="px-3 py-2.5">{u.email}</td>
                      <td className="px-3 py-2.5">{m.roleCodes.map((rc) => <Badge key={rc} tone="navy">{rc}</Badge>)}</td>
                      <td className="px-3 py-2.5 text-slate-500">
                        {m.assignedShgIds.length > 0 ? `SHGs: ${m.assignedShgIds.join(', ')}` : m.assignedClusterIds.length > 0 ? `Clusters: ${m.assignedClusterIds.join(', ')}` : 'Whole Org'}
                      </td>
                      <td className="px-3 py-2.5"><StatusBadge status={m.active ? 'active' : 'inactive'} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal open={roleModal} onClose={() => setRoleModal(false)} title="Create Custom Role">
        <form onSubmit={handleAddRole} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Role Code" required><input className={inputCls} value={newRole.code} onChange={(e) => setNewRole({ ...newRole, code: e.target.value })} placeholder="field_officer" required /></FormField>
            <FormField label="Data Scope">
              <select className={inputCls} value={newRole.scope} onChange={(e) => setNewRole({ ...newRole, scope: e.target.value as 'organization' | 'cluster' | 'shg' })}>
                <option value="organization">Organization</option>
                <option value="cluster">Assigned Cluster</option>
                <option value="shg">Assigned SHG</option>
              </select>
            </FormField>
            <FormField label="Name (EN)" required><input className={inputCls} value={newRole.nameEn} onChange={(e) => setNewRole({ ...newRole, nameEn: e.target.value })} required /></FormField>
            <FormField label="Name (MR)"><input className={inputCls} value={newRole.nameMr} onChange={(e) => setNewRole({ ...newRole, nameMr: e.target.value })} /></FormField>
          </div>
          <FormField label="Description"><input className={inputCls} value={newRole.description} onChange={(e) => setNewRole({ ...newRole, description: e.target.value })} /></FormField>
          <div className="flex justify-end gap-2"><Button variant="outline" type="button" onClick={() => setRoleModal(false)}>{t('app.cancel')}</Button><Button type="submit">{t('app.save')}</Button></div>
        </form>
      </Modal>
    </div>
  );
};

// ============================================================
// 3. Customization Engine (Custom Fields & Workflow Builder)
// ============================================================
export const CustomizationPage: React.FC = () => {
  const { db, currentOrg, can, hasFeature, mutateDb, notify, language } = useApp();
  const { t } = useTranslation();
  const perm = can('customization', 'view');
  const [tab, setTab] = useState('fields');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ entityType: 'member' as CustomFieldEntity, key: '', labelEn: '', labelMr: '', fieldType: 'text' as CustomFieldType, required: false, optionsText: '' });

  if (!currentOrg || !perm.allowed) return <AccessRestricted reason={perm.reason} />;
  if (!hasFeature('customFields')) {
    return <AccessRestricted reason="Custom Fields require Basic plan or higher. Upgrade subscription in Platform Admin." />;
  }

  const fields = db.customFields.filter((f) => f.organizationId === currentOrg.id);
  const workflows = db.workflows.filter((w) => w.organizationId === currentOrg.id);

  const handleAddField = (e: React.FormEvent) => {
    e.preventDefault();
    const cf: CustomFieldDefinition = {
      id: uid('cf'),
      organizationId: currentOrg.id,
      entityType: form.entityType,
      section: 'Custom',
      key: form.key.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_'),
      labelEn: form.labelEn.trim(),
      labelMr: form.labelMr.trim() || form.labelEn.trim(),
      fieldType: form.fieldType,
      required: form.required,
      options: form.fieldType === 'dropdown' ? form.optionsText.split(',').map((s) => s.trim()).filter(Boolean).map((v) => ({ value: v.toLowerCase(), labelEn: v, labelMr: v })) : undefined,
      visibleToRoles: [],
      editableByRoles: [],
      sortOrder: fields.length + 1,
      hasReferencedRecords: false,
      active: true,
    };
    mutateDb((prev) => ({ ...prev, customFields: [...prev.customFields, cf] }), { action: 'CUSTOM_FIELD_CREATED', resource: 'customization', entityId: cf.id, details: `Added custom field "${cf.labelEn}" on ${cf.entityType}` });
    notify('success', 'Custom field added! It will now appear inside entity forms.');
    setOpen(false);
    setForm({ entityType: 'member', key: '', labelEn: '', labelMr: '', fieldType: 'text', required: false, optionsText: '' });
  };

  const deleteField = (cf: CustomFieldDefinition) => {
    if (cf.hasReferencedRecords) {
      notify('error', 'Cannot delete a field referenced by existing records without a migration.');
      return;
    }
    mutateDb((prev) => ({ ...prev, customFields: prev.customFields.filter((f) => f.id !== cf.id) }), { action: 'CUSTOM_FIELD_DELETED', resource: 'customization', entityId: cf.id, details: `Removed custom field ${cf.key}` });
    notify('info', 'Custom field removed.');
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('nav.customization')}
        subtitle="Configure bilingual EN/MR custom fields, dynamic forms, and sequential approval workflows."
        actions={<Button size="sm" onClick={() => setOpen(true)}><Plus className="w-3.5 h-3.5" /> Add Custom Field</Button>}
      />
      <Tabs activeId={tab} onChange={setTab} tabs={[{ id: 'fields', label: 'Custom Fields Engine', count: fields.length }, { id: 'workflows', label: 'Workflow Builder', count: workflows.length }]} />

      {tab === 'fields' ? (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-navy-50 text-navy-800 border-b border-surface-border"><tr><th className="px-3 py-2">Entity</th><th className="px-3 py-2">Key</th><th className="px-3 py-2">Label (EN / MR)</th><th className="px-3 py-2">Type</th><th className="px-3 py-2">Referenced</th><th className="px-3 py-2 text-right">Actions</th></tr></thead>
              <tbody className="divide-y divide-surface-border">
                {fields.map((f) => (
                  <tr key={f.id}>
                    <td className="px-3 py-2.5"><Badge tone="navy">{f.entityType}</Badge></td>
                    <td className="px-3 py-2.5 font-mono">{f.key}</td>
                    <td className="px-3 py-2.5"><p className="font-medium text-navy-900">{f.labelEn}</p><p className="text-[11px] text-slate-500">{f.labelMr}</p></td>
                    <td className="px-3 py-2.5">{f.fieldType}</td>
                    <td className="px-3 py-2.5">{f.hasReferencedRecords ? <Badge tone="amber">Protected</Badge> : <Badge tone="slate">No</Badge>}</td>
                    <td className="px-3 py-2.5 text-right"><Button size="sm" variant="ghost" onClick={() => deleteField(f)}><Trash2 className="w-3.5 h-3.5 text-rose-600" /></Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {workflows.map((wf) => (
            <Card key={wf.id} title={language === 'mr' ? wf.nameMr : wf.nameEn} subtitle={`Entity: ${wf.entityType}`} action={<Badge tone={wf.preventSelfApproval ? 'green' : 'slate'}>{wf.preventSelfApproval ? 'No Self-Approval' : 'Standard'}</Badge>}>
              <div className="space-y-2">
                {wf.steps.map((s) => (
                  <div key={s.order} className="p-2.5 rounded-lg bg-surface-muted border border-surface-border flex items-center justify-between text-xs">
                    <span><strong>Step {s.order}:</strong> {language === 'mr' ? s.nameMr : s.nameEn}</span>
                    <Badge tone="navy">{s.approverRoleCode}</Badge>
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Add Custom Field (EN / मराठी)">
        <form onSubmit={handleAddField} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Entity">
              <select className={inputCls} value={form.entityType} onChange={(e) => setForm({ ...form, entityType: e.target.value as CustomFieldEntity })}>
                <option value="member">Member</option>
                <option value="shg">SHG</option>
                <option value="cluster">Cluster</option>
                <option value="loan">Loan</option>
                <option value="transaction">Transaction</option>
                <option value="expense">Expense</option>
                <option value="fixed_deposit">Fixed Deposit</option>
                <option value="organization">Organization</option>
              </select>
            </FormField>
            <FormField label="Field Type">
              <select className={inputCls} value={form.fieldType} onChange={(e) => setForm({ ...form, fieldType: e.target.value as CustomFieldType })}>
                <option value="text">Text</option>
                <option value="textarea">Textarea</option>
                <option value="number">Number</option>
                <option value="decimal">Decimal</option>
                <option value="date">Date</option>
                <option value="dropdown">Dropdown</option>
                <option value="checkbox">Checkbox</option>
                <option value="email">Email</option>
                <option value="mobile">Mobile</option>
              </select>
            </FormField>
            <FormField label="Field Key" required><input className={inputCls} value={form.key} onChange={(e) => setForm({ ...form, key: e.target.value })} placeholder="ration_card_type" required /></FormField>
            <FormField label="Label (English)" required><input className={inputCls} value={form.labelEn} onChange={(e) => setForm({ ...form, labelEn: e.target.value })} required /></FormField>
            <FormField label="Label (Marathi)"><input className={inputCls} value={form.labelMr} onChange={(e) => setForm({ ...form, labelMr: e.target.value })} /></FormField>
          </div>
          {form.fieldType === 'dropdown' && (
            <FormField label="Dropdown Options (comma-separated)">
              <input className={inputCls} value={form.optionsText} onChange={(e) => setForm({ ...form, optionsText: e.target.value })} placeholder="BPL, APL, Antyodaya" />
            </FormField>
          )}
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={form.required} onChange={(e) => setForm({ ...form, required: e.target.checked })} /> Required field</label>
          <div className="flex justify-end gap-2"><Button variant="outline" type="button" onClick={() => setOpen(false)}>{t('app.cancel')}</Button><Button type="submit">{t('app.save')}</Button></div>
        </form>
      </Modal>
    </div>
  );
};

// ============================================================
// 4. Audit Logs
// ============================================================
export const AuditLogsPage: React.FC = () => {
  const { db, currentOrg, isPlatformMode, can, language } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('audit_logs', 'view');

  if (!viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;
  const logs = isPlatformMode
    ? db.auditLogs
    : db.auditLogs.filter((l) => l.organizationId === currentOrg?.id);

  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.auditLogs')} subtitle="Immutable chronological log of administrative, RBAC, and financial actions." />
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-navy-50 text-navy-800 border-b border-surface-border"><tr><th className="px-3 py-2">Timestamp</th><th className="px-3 py-2">Actor</th><th className="px-3 py-2">Action</th><th className="px-3 py-2">Resource</th><th className="px-3 py-2">Details</th><th className="px-3 py-2">Severity</th></tr></thead>
            <tbody className="divide-y divide-surface-border">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="px-3 py-2 whitespace-nowrap text-slate-500">{formatDateTime(l.timestamp, language)}</td>
                  <td className="px-3 py-2"><p className="font-medium text-navy-900">{l.actorName}</p><p className="text-[10px] text-slate-400">{l.actorRole}</p></td>
                  <td className="px-3 py-2 font-mono text-[11px]">{l.action}</td>
                  <td className="px-3 py-2">{l.resource}</td>
                  <td className="px-3 py-2 max-w-[340px]">{l.details}</td>
                  <td className="px-3 py-2"><Badge tone={l.severity === 'security' ? 'red' : l.severity === 'warning' ? 'amber' : 'slate'}>{l.severity}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};

// ============================================================
// 5. Organization System Settings
// ============================================================
export const SettingsPage: React.FC = () => {
  const { currentOrg, can, mutateDb, notify } = useApp();
  const { t } = useTranslation();
  const perm = can('settings', 'edit');
  const [form, setForm] = useState(
    currentOrg
      ? {
          makerCheckerEnabled: currentOrg.makerCheckerEnabled,
          memberPortalEnabled: currentOrg.memberPortalEnabled,
          defaultInterestRateAnnual: currentOrg.defaultInterestRateAnnual,
          interestCalculationMethod: currentOrg.interestCalculationMethod,
          monthlySavingsTarget: currentOrg.monthlySavingsTargetPaise / 100,
        }
      : null
  );

  if (!currentOrg || !form) return <AccessRestricted />;

  return (
    <div className="space-y-4 max-w-3xl">
      <PageHeader title={t('nav.settings')} subtitle="Configure financial defaults, maker-checker policy, and member self-service access." />
      <Card>
        <div className="space-y-4">
          <div className="flex items-start gap-3 p-3 rounded-lg bg-navy-50 border border-navy-200 text-xs text-navy-900">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
            <span>Changes only affect <strong>{currentOrg.nameEn}</strong>. Other tenant organizations remain unaffected.</span>
          </div>
          <label className="flex items-center gap-2.5 text-sm">
            <input type="checkbox" disabled={!perm.allowed} checked={form.makerCheckerEnabled} onChange={(e) => setForm({ ...form, makerCheckerEnabled: e.target.checked })} />
            <span>Enable Maker-Checker workflow (prevent self-approval)</span>
          </label>
          <label className="flex items-center gap-2.5 text-sm">
            <input type="checkbox" disabled={!perm.allowed} checked={form.memberPortalEnabled} onChange={(e) => setForm({ ...form, memberPortalEnabled: e.target.checked })} />
            <span>Enable Member Self-Service Portal (/member)</span>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
            <FormField label="Default Loan Interest (% p.a.)">
              <input type="number" step="0.5" disabled={!perm.allowed} className={inputCls} value={form.defaultInterestRateAnnual} onChange={(e) => setForm({ ...form, defaultInterestRateAnnual: Number(e.target.value) })} />
            </FormField>
            <FormField label="Interest Method">
              <select disabled={!perm.allowed} className={inputCls} value={form.interestCalculationMethod} onChange={(e) => setForm({ ...form, interestCalculationMethod: e.target.value as 'reducing_balance' | 'flat_rate' })}>
                <option value="reducing_balance">Reducing Balance</option>
                <option value="flat_rate">Flat Rate</option>
              </select>
            </FormField>
            <FormField label="Monthly Savings Target (₹)">
              <input type="number" disabled={!perm.allowed} className={inputCls} value={form.monthlySavingsTarget} onChange={(e) => setForm({ ...form, monthlySavingsTarget: Number(e.target.value) })} />
            </FormField>
          </div>
          {perm.allowed && (
            <div className="flex justify-end pt-3">
              <Button
                onClick={() => {
                  mutateDb(
                    (prev) => ({
                      ...prev,
                      organizations: prev.organizations.map((o) =>
                        o.id === currentOrg.id
                          ? {
                              ...o,
                              makerCheckerEnabled: form.makerCheckerEnabled,
                              memberPortalEnabled: form.memberPortalEnabled,
                              defaultInterestRateAnnual: form.defaultInterestRateAnnual,
                              interestCalculationMethod: form.interestCalculationMethod,
                              monthlySavingsTargetPaise: Math.round(form.monthlySavingsTarget * 100),
                            }
                          : o
                      ),
                    }),
                    { action: 'ORG_SETTINGS_UPDATED', resource: 'settings', entityId: currentOrg.id, details: 'Updated financial & portal configuration' }
                  );
                  notify('success', 'Organization settings updated.');
                }}
              >
                {t('app.save')}
              </Button>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
};
