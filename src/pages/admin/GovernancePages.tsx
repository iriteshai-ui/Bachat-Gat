import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Lock, Plus, ShieldAlert, ShieldCheck, Trash2, Unlock, XCircle } from 'lucide-react';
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
import { DEFAULT_ID_CONFIG, getOrgIdConfig } from '../../domain/idGenerator';
import { formatCurrency, formatDateTime, parseNumericInput, uid, validateNonNegativeAmount, validatePercentRange } from '../../domain/money';
import type {
  CustomFieldDefinition,
  CustomFieldEntity,
  CustomFieldType,
  PermissionAction,
  PermissionResource,
  RoleDefinition,
  WorkflowEntityType,
} from '../../domain/types';

// ============================================================
// 1. Maker-Checker Approval Workflows Queue
// ============================================================
export const ApprovalsPage: React.FC = () => {
  const { db, currentOrg, currentUser, currentMembership, session, can, mutateDb, notify, language } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('approvals', 'view');

  if (!currentOrg || !viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;
  const requests = db.approvalRequests.filter((a) => a.organizationId === currentOrg.id);

  // Underlying resource whose 'approve' permission designates a checker
  // for each workflow entity (treasurer/org-admin/cluster-admin for loans,
  // treasurer/org-admin for vouchers, secretary for member onboarding...).
  const checkerResourceFor = (entityType: WorkflowEntityType): PermissionResource => {
    switch (entityType) {
      case 'loan': return 'loans';
      case 'expense': return 'expenses';
      case 'member_registration':
      case 'profile_update': return 'members';
      case 'shg_registration': return 'shgs';
      default: return 'transactions';
    }
  };

  const actOnRequest = (reqId: string, decision: 'approved' | 'rejected') => {
    const req = requests.find((r) => r.id === reqId);
    if (!req) return;
    if (req.status !== 'pending') {
      notify('error', `This request was already ${req.status}.`);
      return;
    }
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
    // Checker-role enforcement: holding approvals:approve is not enough.
    // The actor must be the designated checker role for this request, an
    // org/platform admin, or hold 'approve' on the underlying resource
    // (which also enforces scope + role amount limit + no self-approval).
    // This stops e.g. an Accountant or Secretary approving a loan.
    const effectiveRoleCodes = session.activeRoleCode
      ? [session.activeRoleCode]
      : currentMembership?.roleCodes || [];
    const isDesignatedChecker =
      effectiveRoleCodes.includes(req.requiredRoleCode) ||
      effectiveRoleCodes.includes('org_admin') ||
      effectiveRoleCodes.includes('platform_super_admin');
    const checkerPerm = can(checkerResourceFor(req.entityType), 'approve', {
      targetClusterId: req.clusterId,
      targetShgId: req.shgId,
      amountPaise: req.amountPaise,
      createdByUserId: req.requestedByUserId,
    });
    if (!isDesignatedChecker && !checkerPerm.allowed) {
      notify(
        'error',
        checkerPerm.reason === 'Exceeds role approval amount limit'
          ? `Approval blocked: amount exceeds your role approval limit${checkerPerm.maxApprovalAmountPaise ? ` of ${formatCurrency(checkerPerm.maxApprovalAmountPaise, language)}` : ''}.`
          : `Approval blocked: this request needs a designated checker (${req.requiredRoleCode.replace(/_/g, ' ')}). Your role cannot approve it.`
      );
      return;
    }
    if (isDesignatedChecker && !checkerPerm.allowed && checkerPerm.reason === 'Exceeds role approval amount limit') {
      notify('error', `Approval blocked: amount exceeds your role approval limit${checkerPerm.maxApprovalAmountPaise ? ` of ${formatCurrency(checkerPerm.maxApprovalAmountPaise, language)}` : ''}.`);
      return;
    }

    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    const targetLoan = req.entityType === 'loan' ? db.loans.find((l) => l.id === req.entityId) : undefined;
    const shouldDisburseLoan = Boolean(decision === 'approved' && targetLoan && !targetLoan.transactionId);
    const disbTxId = shouldDisburseLoan ? uid('tx') : undefined;

    mutateDb(
      (prev) => {
        const extraTx =
          shouldDisburseLoan && targetLoan && disbTxId
            ? [
                {
                  id: disbTxId,
                  organizationId: currentOrg.id,
                  clusterId: targetLoan.clusterId,
                  shgId: targetLoan.shgId,
                  memberId: targetLoan.memberId,
                  voucherNumber: `LND-${today.slice(2, 4)}${today.slice(5, 7)}-${String(prev.transactions.length + 1).padStart(3, '0')}`,
                  transactionDate: today,
                  financialYear: '2026-27',
                  type: 'loan_disbursement' as const,
                  paymentMode: 'bank' as const,
                  amountPaise: targetLoan.principalPaise,
                  narration: `Loan ${targetLoan.loanNumber} sanctioned & disbursed (${targetLoan.purpose})`,
                  status: 'posted' as const,
                  entries: [
                    {
                      id: uid('le'),
                      transactionId: disbTxId,
                      organizationId: currentOrg.id,
                      clusterId: targetLoan.clusterId,
                      shgId: targetLoan.shgId,
                      memberId: targetLoan.memberId,
                      accountHeadId: `ah_${currentOrg.id}_1004`,
                      debitPaise: targetLoan.principalPaise,
                      creditPaise: 0,
                      description: `Loan disbursement ${targetLoan.loanNumber}`,
                      postingDate: today,
                    },
                    {
                      id: uid('le'),
                      transactionId: disbTxId,
                      organizationId: currentOrg.id,
                      clusterId: targetLoan.clusterId,
                      shgId: targetLoan.shgId,
                      memberId: targetLoan.memberId,
                      accountHeadId: `ah_${currentOrg.id}_1002`,
                      debitPaise: 0,
                      creditPaise: targetLoan.principalPaise,
                      description: `Bank disbursement ${targetLoan.loanNumber}`,
                      postingDate: today,
                    },
                  ],
                  createdByUserId: req.requestedByUserId,
                  createdByName: req.requestedByName,
                  approvedByUserId: currentUser?.id,
                  approvedByName: currentUser?.name,
                  createdAt: now,
                  postedAt: now,
                },
              ]
            : [];

        return {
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
              : [...extraTx, ...prev.transactions],
          savingsEntries:
            req.entityType === 'transaction'
              ? prev.savingsEntries.map((se) =>
                  se.transactionId === req.entityId
                    ? { ...se, status: decision === 'approved' ? ('posted' as const) : ('rejected' as const) }
                    : se
                )
              : prev.savingsEntries,
          expenses:
            req.entityType === 'transaction' || req.entityType === 'expense'
              ? prev.expenses.map((ex) =>
                  ex.transactionId === req.entityId || ex.id === req.entityId
                    ? { ...ex, status: decision === 'approved' ? ('posted' as const) : ('rejected' as const) }
                    : ex
                )
              : prev.expenses,
          loans:
            req.entityType === 'loan'
              ? prev.loans.map((l) =>
                  l.id === req.entityId
                    ? {
                        ...l,
                        status: decision === 'approved' ? 'active' : 'rejected',
                        approvedByName: currentUser?.name,
                        sanctionedDate: decision === 'approved' ? today : l.sanctionedDate,
                        transactionId: disbTxId || l.transactionId,
                      }
                    : l
                )
              : prev.loans,
        };
      },
      {
        action: `APPROVAL_${decision.toUpperCase()}`,
        resource: 'approvals',
        entityId: req.entityId,
        details: `${decision.toUpperCase()} "${req.title}"${shouldDisburseLoan ? ' (Disbursement ledger posted)' : ''}`,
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
                      Maker: <strong>{r.requestedByName}</strong> • Checker: <strong>{r.requiredRoleCode.replace(/_/g, ' ')}</strong> • {formatDateTime(r.createdAt, language)}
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
    const code = newRole.code.trim().toLowerCase().replace(/\s+/g, '_');
    if (!code || !newRole.nameEn.trim()) {
      notify('error', 'Role code and name are required.');
      return;
    }
    if (!/^[a-z][a-z0-9_]*$/.test(code)) {
      notify('error', 'Role code must start with a letter and use only lowercase letters, numbers and underscores.');
      return;
    }
    if (db.roles.some((r) => r.code === code && (r.organizationId === null || r.organizationId === currentOrg.id))) {
      notify('error', `Duplicate role code "${code}" already exists.`);
      return;
    }
    const role: RoleDefinition = {
      id: uid('role'),
      organizationId: currentOrg.id,
      code,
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
    const key = form.key.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
    if (!key || !form.labelEn.trim()) {
      notify('error', 'Field key and English label are required.');
      return;
    }
    if (fields.some((f) => f.entityType === form.entityType && f.key === key)) {
      notify('error', `Duplicate custom field key "${key}" for ${form.entityType}.`);
      return;
    }
    if (form.fieldType === 'dropdown' && !form.optionsText.split(',').some((o) => o.trim())) {
      notify('error', 'Dropdown fields need at least one option.');
      return;
    }
    const cf: CustomFieldDefinition = {
      id: uid('cf'),
      organizationId: currentOrg.id,
      entityType: form.entityType,
      section: 'Custom',
      key,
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
  const { db, currentOrg, currentUser, can, mutateDb, notify } = useApp();
  const { t } = useTranslation();
  const perm = can('settings', 'edit');
  const [form, setForm] = useState(() =>
    currentOrg
      ? {
          makerCheckerEnabled: currentOrg.makerCheckerEnabled,
          memberPortalEnabled: currentOrg.memberPortalEnabled,
          allowNegativeSavings: Boolean(currentOrg.allowNegativeSavings),
          financialYearStartMonth: currentOrg.financialYearStartMonth || 4,
          defaultInterestRateAnnual: currentOrg.defaultInterestRateAnnual,
          interestCalculationMethod: currentOrg.interestCalculationMethod,
          monthlySavingsTarget: currentOrg.monthlySavingsTargetPaise / 100,
          idConfig: getOrgIdConfig(currentOrg),
        }
      : null
  );

  useEffect(() => {
    if (currentOrg) {
      setForm({
        makerCheckerEnabled: currentOrg.makerCheckerEnabled,
        memberPortalEnabled: currentOrg.memberPortalEnabled,
        allowNegativeSavings: Boolean(currentOrg.allowNegativeSavings),
        financialYearStartMonth: currentOrg.financialYearStartMonth || 4,
        defaultInterestRateAnnual: currentOrg.defaultInterestRateAnnual,
        interestCalculationMethod: currentOrg.interestCalculationMethod,
        monthlySavingsTarget: currentOrg.monthlySavingsTargetPaise / 100,
        idConfig: getOrgIdConfig(currentOrg),
      });
    }
  }, [currentOrg]);

  if (!currentOrg || !form) return <AccessRestricted />;

  const periods = (db.financialPeriods || []).filter((p) => p.organizationId === currentOrg.id);
  const previewCluster = `${form.idConfig.clusterPrefix}${String(form.idConfig.clusterStartSeq).padStart(2, '0')}`;
  const previewShg =
    form.idConfig.shgFormat === 'PREFIX_SEQ'
      ? `${previewCluster}${form.idConfig.separator}S001`
      : `${previewCluster}${form.idConfig.separator}${'JIJA'.slice(0, form.idConfig.shgAlphaLength)}`;
  const previewMember = `${previewShg}${form.idConfig.separator}${form.idConfig.memberPrefix}${'1'.padStart(form.idConfig.memberPadding, '0')}`;

  return (
    <div className="space-y-5 max-w-4xl">
      <PageHeader title={t('nav.settings')} subtitle="Configure financial defaults, ID generation rules, financial periods, and maker-checker policy." />

      <Card title="Financial & Portal Defaults">
        <div className="space-y-4">
          <div className="flex items-start gap-3 p-3 rounded-lg bg-navy-50 border border-navy-200 text-xs text-navy-900">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
            <span>Changes only affect <strong>{currentOrg.nameEn}</strong>. Other tenant organizations remain unaffected.</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
            <label className="flex items-center gap-2.5">
              <input type="checkbox" disabled={!perm.allowed} checked={form.makerCheckerEnabled} onChange={(e) => setForm({ ...form, makerCheckerEnabled: e.target.checked })} />
              <span>Enable Maker-Checker workflow (prevent self-approval)</span>
            </label>
            <label className="flex items-center gap-2.5">
              <input type="checkbox" disabled={!perm.allowed} checked={form.memberPortalEnabled} onChange={(e) => setForm({ ...form, memberPortalEnabled: e.target.checked })} />
              <span>Enable Member Self-Service Portal (/member)</span>
            </label>
            <label className="flex items-center gap-2.5">
              <input type="checkbox" disabled={!perm.allowed} checked={form.allowNegativeSavings} onChange={(e) => setForm({ ...form, allowNegativeSavings: e.target.checked })} />
              <span>Permit negative savings balances on withdrawals</span>
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2">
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
            <FormField label="FY Start Month">
              <select disabled={!perm.allowed} className={inputCls} value={form.financialYearStartMonth} onChange={(e) => setForm({ ...form, financialYearStartMonth: Number(e.target.value) })}>
                <option value={4}>April (Apr – Mar)</option>
                <option value={1}>January (Jan – Dec)</option>
              </select>
            </FormField>
          </div>
        </div>
      </Card>

      <Card title="ID Generation Engine Configuration" subtitle="Controls automatic unique code generation for Clusters, SHGs, and Members">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <FormField label="Cluster Prefix">
            <input disabled={!perm.allowed} className={inputCls} value={form.idConfig.clusterPrefix} onChange={(e) => setForm({ ...form, idConfig: { ...form.idConfig, clusterPrefix: e.target.value.toUpperCase() } })} />
          </FormField>
          <FormField label="Cluster Start Seq">
            <input type="number" min={1} disabled={!perm.allowed} className={inputCls} value={form.idConfig.clusterStartSeq} onChange={(e) => setForm({ ...form, idConfig: { ...form.idConfig, clusterStartSeq: Number(e.target.value) || 1 } })} />
          </FormField>
          <FormField label="Separator">
            <input disabled={!perm.allowed} maxLength={2} className={inputCls} value={form.idConfig.separator} onChange={(e) => setForm({ ...form, idConfig: { ...form.idConfig, separator: e.target.value || '-' } })} />
          </FormField>
          <FormField label="SHG Format">
            <select disabled={!perm.allowed} className={inputCls} value={form.idConfig.shgFormat} onChange={(e) => setForm({ ...form, idConfig: { ...form.idConfig, shgFormat: e.target.value as 'CLUSTER_ALPHA' | 'PREFIX_SEQ' } })}>
              <option value="CLUSTER_ALPHA">Cluster + Name Alpha (MH2701-JIJA)</option>
              <option value="PREFIX_SEQ">Cluster + Sequence (MH2701-S001)</option>
            </select>
          </FormField>
          <FormField label="SHG Alpha Length">
            <input type="number" min={2} max={6} disabled={!perm.allowed} className={inputCls} value={form.idConfig.shgAlphaLength} onChange={(e) => setForm({ ...form, idConfig: { ...form.idConfig, shgAlphaLength: Number(e.target.value) || 4 } })} />
          </FormField>
          <FormField label="Member Prefix & Padding">
            <div className="flex gap-2">
              <input disabled={!perm.allowed} className={inputCls} value={form.idConfig.memberPrefix} onChange={(e) => setForm({ ...form, idConfig: { ...form.idConfig, memberPrefix: e.target.value.toUpperCase() } })} />
              <input type="number" min={2} max={5} disabled={!perm.allowed} className={inputCls} value={form.idConfig.memberPadding} onChange={(e) => setForm({ ...form, idConfig: { ...form.idConfig, memberPadding: Number(e.target.value) || 3 } })} />
            </div>
          </FormField>
        </div>

        <div className="mt-3 p-3 rounded-lg bg-surface-muted border border-surface-border text-xs flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-slate-500 mr-2">Live Preview:</span>
            <Badge tone="navy">{previewCluster}</Badge> → <Badge tone="blue">{previewShg}</Badge> → <Badge tone="green">{previewMember}</Badge>
          </div>
          {perm.allowed && (
            <Button
              size="sm"
              variant="ghost"
              type="button"
              onClick={() => setForm({ ...form, idConfig: DEFAULT_ID_CONFIG })}
            >
              Reset Format
            </Button>
          )}
        </div>

        {perm.allowed && (
          <div className="flex justify-end pt-4">
            <Button
              onClick={() => {
                const rateError = validatePercentRange(form.defaultInterestRateAnnual, 'Default loan interest rate', 0, 60);
                if (rateError) { notify('error', rateError); return; }
                const targetError = validateNonNegativeAmount(form.monthlySavingsTarget, 'Monthly savings target');
                if (targetError) { notify('error', targetError); return; }
                const seq = parseNumericInput(form.idConfig.clusterStartSeq);
                const alphaLen = parseNumericInput(form.idConfig.shgAlphaLength);
                const padding = parseNumericInput(form.idConfig.memberPadding);
                if (!form.idConfig.clusterPrefix.trim() || seq === null || !Number.isInteger(seq) || seq < 1) {
                  notify('error', 'Cluster prefix is required and start sequence must be a positive whole number.');
                  return;
                }
                if (alphaLen === null || alphaLen < 2 || alphaLen > 6 || padding === null || padding < 2 || padding > 5) {
                  notify('error', 'SHG alpha length must be 2-6 and member padding must be 2-5.');
                  return;
                }
                mutateDb(
                  (prev) => ({
                    ...prev,
                    organizations: prev.organizations.map((o) =>
                      o.id === currentOrg.id
                        ? {
                            ...o,
                            makerCheckerEnabled: form.makerCheckerEnabled,
                            memberPortalEnabled: form.memberPortalEnabled,
                            allowNegativeSavings: form.allowNegativeSavings,
                            financialYearStartMonth: form.financialYearStartMonth,
                            defaultInterestRateAnnual: form.defaultInterestRateAnnual,
                            interestCalculationMethod: form.interestCalculationMethod,
                            monthlySavingsTargetPaise: Math.round(form.monthlySavingsTarget * 100),
                            idConfig: form.idConfig,
                          }
                        : o
                    ),
                  }),
                  { action: 'ORG_SETTINGS_UPDATED', resource: 'settings', entityId: currentOrg.id, details: 'Updated financial, ID format & portal configuration' }
                );
                notify('success', 'Organization settings updated.');
              }}
            >
              {t('app.save')}
            </Button>
          </div>
        )}
      </Card>

      <Card title="Financial Periods (Period Lock Control)" subtitle="Posting into closed financial periods is blocked unless authorized adjustment is used">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-navy-50 text-navy-800 border-b border-surface-border">
              <tr><th className="px-3 py-2">Code</th><th className="px-3 py-2">Period</th><th className="px-3 py-2">Date Range</th><th className="px-3 py-2">Status</th><th className="px-3 py-2 text-right">Action</th></tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {periods.map((p) => (
                <tr key={p.id}>
                  <td className="px-3 py-2.5 font-mono font-semibold">{p.code}</td>
                  <td className="px-3 py-2.5">{p.nameEn}</td>
                  <td className="px-3 py-2.5">{p.startDate} → {p.endDate}</td>
                  <td className="px-3 py-2.5"><Badge tone={p.status === 'open' ? 'green' : 'slate'}>{p.status.toUpperCase()}</Badge></td>
                  <td className="px-3 py-2.5 text-right">
                    {perm.allowed && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          const nextStatus = p.status === 'open' ? 'closed' : 'open';
                          mutateDb(
                            (prev) => ({
                              ...prev,
                              financialPeriods: prev.financialPeriods.map((fp) =>
                                fp.id === p.id ? { ...fp, status: nextStatus, closedAt: nextStatus === 'closed' ? new Date().toISOString() : undefined, closedByName: currentUser?.name } : fp
                              ),
                            }),
                            { action: `PERIOD_${nextStatus.toUpperCase()}`, resource: 'settings', entityId: p.id, details: `Marked financial period ${p.code} as ${nextStatus}`, severity: 'warning' }
                          );
                          notify('info', `Period ${p.code} is now ${nextStatus}.`);
                        }}
                      >
                        {p.status === 'open' ? <><Lock className="w-3 h-3" /> Close Period</> : <><Unlock className="w-3 h-3" /> Reopen</>}
                      </Button>
                    )}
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
