import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ColumnDef } from '@tanstack/react-table';
import {
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserX,
  XCircle,
} from 'lucide-react';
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
import { DataTable } from '../../components/ui/DataTable';
import { CustomFieldsSection } from '../../components/customFields/CustomFieldRenderer';
import {
  canOverrideGeneratedId,
  generateClusterCode,
  generateMemberCode,
  generateShgCode,
  isDuplicateClusterCode,
  isDuplicateMemberCode,
  isDuplicateShgCode,
} from '../../domain/idGenerator';
import {
  formatCurrency,
  formatDate,
  isValidEmail,
  isValidIfsc,
  isValidMobile,
  isValidPinCode,
  maskAccountNumber,
  normalizeMobile,
  toPaise,
  uid,
  validateNonNegativeAmount,
  validatePercentRange,
  validatePositiveAmount,
} from '../../domain/money';
import { canAccessScopeRecord } from '../../domain/rbac';
import { exportToCsv as rawExportToCsv, exportToExcel as rawExportToExcel } from '../../services/exportUtils';
import type { Cluster, Member, Shg } from '../../domain/types';

// ============================================================
// 1. Organization Profile Page
// ============================================================
export const OrganizationProfilePage: React.FC = () => {
  const { currentOrg, mutateDb, notify, can, language } = useApp();
  const { t } = useTranslation();
  const editPerm = can('organization', 'edit');
  const [form, setForm] = useState(currentOrg);

  useEffect(() => {
    setForm(currentOrg);
  }, [currentOrg]);

  if (!currentOrg || !form) return <AccessRestricted />;

  return (
    <div className="space-y-5 max-w-4xl">
      <PageHeader
        title={t('nav.organizations')}
        subtitle={`${currentOrg.code} • ${language === 'mr' ? currentOrg.nameMr : currentOrg.nameEn}`}
        badge={<StatusBadge status={currentOrg.status} />}
      />
      <Card title={language === 'mr' ? 'संस्थेचा तपशील आणि कॉन्फिगरेशन' : 'Organization Details & Tenant Configuration'}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField label="Organization Name (EN)" required>
            <input className={inputCls} disabled={!editPerm.allowed} value={form.nameEn} onChange={(e) => setForm({ ...form, nameEn: e.target.value })} />
          </FormField>
          <FormField label="Organization Name (Marathi)" required>
            <input className={inputCls} disabled={!editPerm.allowed} value={form.nameMr} onChange={(e) => setForm({ ...form, nameMr: e.target.value })} />
          </FormField>
          <FormField label="Registration Number">
            <input className={inputCls} disabled={!editPerm.allowed} value={form.registrationNumber || ''} onChange={(e) => setForm({ ...form, registrationNumber: e.target.value })} />
          </FormField>
          <FormField label="Contact Person">
            <input className={inputCls} disabled={!editPerm.allowed} value={form.contactPerson} onChange={(e) => setForm({ ...form, contactPerson: e.target.value })} />
          </FormField>
          <FormField label="Mobile">
            <input className={inputCls} disabled={!editPerm.allowed} value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} />
          </FormField>
          <FormField label="Email">
            <input className={inputCls} disabled={!editPerm.allowed} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </FormField>
          <FormField label="District" required>
            <input className={inputCls} disabled={!editPerm.allowed} value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} />
          </FormField>
          <FormField label="PIN Code" required>
            <input className={inputCls} disabled={!editPerm.allowed} value={form.pinCode} onChange={(e) => setForm({ ...form, pinCode: e.target.value })} placeholder="411001" />
          </FormField>
          <FormField label="Default Language">
            <select className={inputCls} disabled={!editPerm.allowed} value={form.defaultLanguage} onChange={(e) => setForm({ ...form, defaultLanguage: e.target.value as 'en' | 'mr' })}>
              <option value="en">English</option>
              <option value="mr">Marathi (मराठी)</option>
            </select>
          </FormField>
        </div>
        <div className="mt-4">
          <FormField label="Address">
            <input className={inputCls} disabled={!editPerm.allowed} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </FormField>
        </div>

        <CustomFieldsSection
          entityType="organization"
          values={form.customValues || {}}
          onChange={(k, v) => setForm({ ...form, customValues: { ...(form.customValues || {}), [k]: v } })}
        />

        {editPerm.allowed && (
          <div className="mt-5 flex justify-end">
            <Button
              onClick={() => {
                if (!form.nameEn.trim() || !form.nameMr.trim()) { notify('error', 'Organization name (English and Marathi) is required.'); return; }
                if (!form.district.trim()) { notify('error', 'District is required.'); return; }
                if (!isValidMobile(form.mobile)) { notify('error', 'Mobile must be a valid 10-digit number.'); return; }
                if (!isValidEmail(form.email)) { notify('error', 'Enter a valid email address.'); return; }
                if (!isValidPinCode(form.pinCode)) { notify('error', 'PIN code must be exactly 6 digits.'); return; }
                mutateDb(
                  (prev) => ({
                    ...prev,
                    organizations: prev.organizations.map((o) =>
                      o.id === currentOrg.id ? { ...form, updatedAt: new Date().toISOString() } : o
                    ),
                  }),
                  { action: 'ORG_UPDATED', resource: 'organization', entityId: currentOrg.id, details: `Updated organization profile` }
                );
                notify('success', 'Organization profile saved.');
              }}
            >
              {t('app.save')}
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
};

// ============================================================
// 2. Cluster Management Page (with Auto ID Generation & Override Audit)
// ============================================================
export const ClustersPage: React.FC = () => {
  const { db, currentOrg, currentMembership, session, can, checkLimit, mutateDb, notify, language } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('clusters', 'view');
  const createPerm = can('clusters', 'create');
  const editPerm = can('clusters', 'edit');
  const exportToCsv: typeof rawExportToCsv = (...args) => {
    if (!can('clusters', 'export').allowed) { notify('error', 'Your role does not have export permission for clusters.'); return; }
    rawExportToCsv(...args);
  };
  const exportToExcel: typeof rawExportToExcel = (...args) => {
    if (!can('clusters', 'export').allowed) { notify('error', 'Your role does not have export permission for clusters.'); return; }
    rawExportToExcel(...args);
  };
  const allowManualOverride = canOverrideGeneratedId(currentOrg, session.activeRoleCode);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingCluster, setEditingCluster] = useState<Cluster | null>(null);
  const [manualOverride, setManualOverride] = useState(false);
  const [form, setForm] = useState({
    code: '',
    nameEn: '',
    nameMr: '',
    block: '',
    district: currentOrg?.district || '',
    coordinatorName: '',
    coordinatorMobile: '',
    status: 'active' as Cluster['status'],
  });
  const [customValues, setCustomValues] = useState<Record<string, string | number | boolean | string[]>>({});

  const clusters = useMemo(() => {
    if (!currentOrg) return [];
    return db.clusters.filter(
      (c) => c.organizationId === currentOrg.id && canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: c.id })
    );
  }, [db.clusters, currentOrg, viewPerm.scope, currentMembership]);

  if (!currentOrg || !viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;

  const limit = checkLimit('maxClusters', db.clusters.filter((c) => c.organizationId === currentOrg.id).length);

  const openCreateModal = () => {
    const autoCode = generateClusterCode(currentOrg, db.clusters);
    setEditingCluster(null);
    setManualOverride(false);
    setForm({
      code: autoCode,
      nameEn: '',
      nameMr: '',
      block: '',
      district: currentOrg.district,
      coordinatorName: '',
      coordinatorMobile: '',
      status: 'active',
    });
    setCustomValues({});
    setModalOpen(true);
  };

  const openEditModal = (c: Cluster) => {
    setEditingCluster(c);
    setManualOverride(false);
    setForm({
      code: c.code,
      nameEn: c.nameEn,
      nameMr: c.nameMr,
      block: c.block,
      district: c.district,
      coordinatorName: c.coordinatorName,
      coordinatorMobile: c.coordinatorMobile,
      status: c.status,
    });
    setCustomValues(c.customValues || {});
    setModalOpen(true);
  };

  const columns: ColumnDef<Cluster, unknown>[] = [
    { accessorKey: 'code', header: 'Cluster ID', cell: ({ row }) => <span className="font-mono text-xs font-semibold text-navy-800">{row.original.code}</span> },
    {
      header: language === 'mr' ? 'समूह नाव' : 'Cluster Name',
      accessorFn: (r) => `${r.nameEn} ${r.nameMr}`,
      cell: ({ row }) => (
        <div>
          <p className="font-semibold text-navy-900">{language === 'mr' ? row.original.nameMr : row.original.nameEn}</p>
          <p className="text-[11px] text-slate-500">{language === 'mr' ? row.original.nameEn : row.original.nameMr}</p>
        </div>
      ),
    },
    { accessorKey: 'block', header: 'Block / District', cell: ({ row }) => `${row.original.block}, ${row.original.district}` },
    { accessorKey: 'coordinatorName', header: 'Coordinator', cell: ({ row }) => <div><p>{row.original.coordinatorName}</p><p className="text-[11px] text-slate-500">{row.original.coordinatorMobile}</p></div> },
    {
      header: 'SHGs',
      cell: ({ row }) => <Badge tone="navy">{db.shgs.filter((s) => s.clusterId === row.original.id).length}</Badge>,
    },
    { accessorKey: 'status', header: t('app.status'), cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    {
      header: t('app.actions'),
      cell: ({ row }) =>
        editPerm.allowed ? (
          <Button size="sm" variant="ghost" onClick={() => openEditModal(row.original)}>
            <Edit3 className="w-3.5 h-3.5" />
          </Button>
        ) : null,
    },
  ];

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const finalCode = form.code.trim().toUpperCase();
    if (!finalCode || !form.nameEn.trim()) {
      notify('error', 'Cluster ID and cluster name are required.');
      return;
    }
    if (!form.block.trim() || !form.district.trim()) {
      notify('error', 'Block and district are required.');
      return;
    }
    if (form.coordinatorMobile.trim() && !isValidMobile(form.coordinatorMobile)) {
      notify('error', 'Coordinator mobile must be a valid 10-digit number.');
      return;
    }
    if (
      db.clusters.some(
        (c) =>
          c.organizationId === currentOrg.id &&
          c.id !== editingCluster?.id &&
          c.nameEn.trim().toLowerCase() === form.nameEn.trim().toLowerCase()
      )
    ) {
      notify('error', `A cluster named "${form.nameEn.trim()}" already exists in this organization.`);
      return;
    }

    if (isDuplicateClusterCode(currentOrg.id, finalCode, db.clusters, editingCluster?.id)) {
      notify('error', `Duplicate Cluster ID "${finalCode}" detected within this organization.`);
      return;
    }

    if (editingCluster) {
      const codeChanged = finalCode !== editingCluster.code;
      mutateDb(
        (prev) => ({
          ...prev,
          clusters: prev.clusters.map((c) =>
            c.id === editingCluster.id
              ? {
                  ...c,
                  code: codeChanged && allowManualOverride ? finalCode : c.code,
                  nameEn: form.nameEn.trim(),
                  nameMr: form.nameMr.trim() || form.nameEn.trim(),
                  block: form.block,
                  district: form.district,
                  coordinatorName: form.coordinatorName,
                  coordinatorMobile: form.coordinatorMobile.trim() ? normalizeMobile(form.coordinatorMobile) : '',
                  status: form.status,
                  updatedAt: new Date().toISOString(),
                  customValues,
                }
              : c
          ),
        }),
        {
          action: codeChanged ? 'CLUSTER_ID_OVERRIDDEN' : 'CLUSTER_UPDATED',
          resource: 'clusters',
          entityId: editingCluster.id,
          severity: codeChanged ? 'security' : 'info',
          details: codeChanged
            ? `Manual ID override on cluster: ${editingCluster.code} → ${finalCode}`
            : `Updated cluster ${editingCluster.code} (${form.nameEn})`,
        }
      );
      notify('success', 'Cluster updated.');
      setModalOpen(false);
      return;
    }

    if (!limit.allowed) {
      notify('error', t('app.planLimitReached'));
      return;
    }

    const autoGenerated = generateClusterCode(currentOrg, db.clusters);
    const wasOverridden = manualOverride && finalCode !== autoGenerated;

    const newCluster: Cluster = {
      id: uid('clu'),
      organizationId: currentOrg.id,
      code: finalCode,
      nameEn: form.nameEn.trim(),
      nameMr: form.nameMr.trim() || form.nameEn.trim(),
      block: form.block,
      district: form.district,
      coordinatorName: form.coordinatorName,
      coordinatorMobile: form.coordinatorMobile.trim() ? normalizeMobile(form.coordinatorMobile) : '',
      status: form.status,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      customValues,
    };
    mutateDb(
      (prev) => ({ ...prev, clusters: [...prev.clusters, newCluster] }),
      {
        action: wasOverridden ? 'CLUSTER_CREATED_ID_OVERRIDE' : 'CLUSTER_CREATED',
        resource: 'clusters',
        entityId: newCluster.id,
        severity: wasOverridden ? 'warning' : 'info',
        details: wasOverridden
          ? `Created cluster ${newCluster.code} (manual override from ${autoGenerated}) - ${newCluster.nameEn}`
          : `Created cluster ${newCluster.code} - ${newCluster.nameEn}`,
      }
    );
    notify('success', 'Cluster created successfully.');
    setModalOpen(false);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('nav.clusters')}
        subtitle={`Plan usage: ${limit.current} / ${limit.max} clusters • Unique Org-Scoped IDs`}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                exportToCsv(
                  'clusters.csv',
                  ['Code', 'Name EN', 'Name MR', 'Block', 'District', 'Coordinator', 'Mobile', 'Status'],
                  clusters.map((c) => [c.code, c.nameEn, c.nameMr, c.block, c.district, c.coordinatorName, c.coordinatorMobile, c.status])
                )
              }
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                exportToExcel(
                  'clusters.xls',
                  `${currentOrg.nameEn} - Clusters`,
                  ['Code', 'Name EN', 'Name MR', 'Block', 'District', 'Coordinator', 'Mobile', 'Status'],
                  clusters.map((c) => [c.code, c.nameEn, c.nameMr, c.block, c.district, c.coordinatorName, c.coordinatorMobile, c.status])
                )
              }
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
            </Button>
            {createPerm.allowed && (
              <Button size="sm" onClick={openCreateModal} disabled={!limit.allowed}>
                <Plus className="w-3.5 h-3.5" /> Add Cluster
              </Button>
            )}
          </>
        }
      />
      <Card>
        <DataTable data={clusters} columns={columns} />
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingCluster ? `Edit Cluster (${editingCluster.code})` : 'Create Cluster (समूह तयार करा)'}
      >
        <form onSubmit={handleSave} className="space-y-3" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField
              label="Cluster ID / Code"
              required
              hint={
                editingCluster
                  ? 'System IDs remain immutable when names change unless overridden by authorized admin.'
                  : 'Auto-generated within organization.'
              }
            >
              <div className="flex gap-1.5">
                <input
                  className={`${inputCls} font-mono ${!manualOverride ? 'bg-slate-50' : ''}`}
                  value={form.code}
                  readOnly={!manualOverride}
                  onChange={(e) => setForm({ ...form, code: e.target.value })}
                  required
                />
                {allowManualOverride && (
                  <Button
                    type="button"
                    size="sm"
                    variant={manualOverride ? 'secondary' : 'outline'}
                    onClick={() => setManualOverride((v) => !v)}
                    title="Manual Override (Audited)"
                  >
                    <Lock className="w-3.5 h-3.5" />
                  </Button>
                )}
              </div>
            </FormField>
            <FormField label="Block"><input className={inputCls} value={form.block} onChange={(e) => setForm({ ...form, block: e.target.value })} required /></FormField>
            <FormField label="Cluster Name (English)" required><input className={inputCls} value={form.nameEn} onChange={(e) => setForm({ ...form, nameEn: e.target.value })} required /></FormField>
            <FormField label="Cluster Name (मराठी)"><input className={inputCls} value={form.nameMr} onChange={(e) => setForm({ ...form, nameMr: e.target.value })} /></FormField>
            <FormField label="District"><input className={inputCls} value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} required /></FormField>
            <FormField label="Status">
              <select className={inputCls} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as Cluster['status'] })}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </FormField>
            <FormField label="Coordinator Name"><input className={inputCls} value={form.coordinatorName} onChange={(e) => setForm({ ...form, coordinatorName: e.target.value })} /></FormField>
            <FormField label="Coordinator Mobile"><input className={inputCls} value={form.coordinatorMobile} onChange={(e) => setForm({ ...form, coordinatorMobile: e.target.value })} /></FormField>
          </div>
          <CustomFieldsSection entityType="cluster" values={customValues} onChange={(k, v) => setCustomValues((p) => ({ ...p, [k]: v }))} />
          <div className="flex justify-end gap-2 pt-3">
            <Button variant="outline" type="button" onClick={() => setModalOpen(false)}>{t('app.cancel')}</Button>
            <Button type="submit">{t('app.save')}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

// ============================================================
// 3. SHG Management & Registration Page
// ============================================================
export const ShgsPage: React.FC = () => {
  const { db, currentOrg, currentMembership, session, can, checkLimit, mutateDb, notify, language } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('shgs', 'view');
  const createPerm = can('shgs', 'create');
  const exportToCsv: typeof rawExportToCsv = (...args) => {
    if (!can('shgs', 'export').allowed) { notify('error', 'Your role does not have export permission for SHGs.'); return; }
    rawExportToCsv(...args);
  };
  const exportToExcel: typeof rawExportToExcel = (...args) => {
    if (!can('shgs', 'export').allowed) { notify('error', 'Your role does not have export permission for SHGs.'); return; }
    rawExportToExcel(...args);
  };
  const editPerm = can('shgs', 'edit');
  const allowManualOverride = canOverrideGeneratedId(currentOrg, session.activeRoleCode);

  const [modalOpen, setModalOpen] = useState(false);
  const [viewShg, setViewShg] = useState<Shg | null>(null);
  const [editingShg, setEditingShg] = useState<Shg | null>(null);
  const [manualOverride, setManualOverride] = useState(false);
  const [clusterFilter, setClusterFilter] = useState('');
  const [form, setForm] = useState({
    clusterId: '',
    code: '',
    nameEn: '',
    nameMr: '',
    formationDate: new Date().toISOString().slice(0, 10),
    address: '',
    village: '',
    meetingDay: '5th of every month',
    monthlySavings: '500',
    interestRate: '12',
    bankName: '',
    bankBranch: '',
    bankAccountNumber: '',
    ifscCode: '',
    status: 'active' as Shg['status'],
  });
  const [customValues, setCustomValues] = useState<Record<string, string | number | boolean | string[]>>({});

  const clusters = useMemo(
    () => (currentOrg ? db.clusters.filter((c) => c.organizationId === currentOrg.id) : []),
    [db.clusters, currentOrg]
  );

  const shgs = useMemo(() => {
    if (!currentOrg) return [];
    return db.shgs.filter(
      (s) =>
        s.organizationId === currentOrg.id &&
        canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: s.clusterId, shgId: s.id }) &&
        (!clusterFilter || s.clusterId === clusterFilter)
    );
  }, [db.shgs, currentOrg, viewPerm.scope, currentMembership, clusterFilter]);

  if (!currentOrg || !viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;

  const limit = checkLimit('maxShgs', db.shgs.filter((s) => s.organizationId === currentOrg.id).length);

  const openCreateModal = () => {
    const defaultCluster = clusters.find((c) => c.status === 'active') || clusters[0];
    const autoCode = generateShgCode(currentOrg, defaultCluster, '', db.shgs);
    setEditingShg(null);
    setManualOverride(false);
    setForm({
      clusterId: defaultCluster?.id || '',
      code: autoCode,
      nameEn: '',
      nameMr: '',
      formationDate: new Date().toISOString().slice(0, 10),
      address: '',
      village: '',
      meetingDay: '5th of every month',
      monthlySavings: String(currentOrg.monthlySavingsTargetPaise / 100 || 500),
      interestRate: String(currentOrg.defaultInterestRateAnnual || 12),
      bankName: '',
      bankBranch: '',
      bankAccountNumber: '',
      ifscCode: '',
      status: 'active',
    });
    setCustomValues({});
    setModalOpen(true);
  };

  const openEditModal = (shg: Shg) => {
    setEditingShg(shg);
    setManualOverride(false);
    setForm({
      clusterId: shg.clusterId,
      code: shg.code,
      nameEn: shg.nameEn,
      nameMr: shg.nameMr,
      formationDate: shg.formationDate,
      address: shg.address || '',
      village: shg.village,
      meetingDay: shg.meetingDay,
      monthlySavings: String(shg.monthlySavingsAmountPaise / 100),
      interestRate: String(shg.defaultLoanInterestRate),
      bankName: shg.bankName || '',
      bankBranch: shg.bankBranch || '',
      bankAccountNumber: shg.bankAccountNumber || '',
      ifscCode: shg.ifscCode || '',
      status: shg.status,
    });
    setCustomValues(shg.customValues || {});
    setModalOpen(true);
  };

  const regeneratePreviewCode = (nextClusterId: string, nextNameEn: string) => {
    if (editingShg || manualOverride) return;
    const cl = clusters.find((c) => c.id === nextClusterId);
    const code = generateShgCode(currentOrg, cl, nextNameEn, db.shgs);
    setForm((prev) => ({ ...prev, clusterId: nextClusterId, nameEn: nextNameEn, code }));
  };

  const columns: ColumnDef<Shg, unknown>[] = [
    { accessorKey: 'code', header: 'SHG ID', cell: ({ row }) => <span className="font-mono text-xs font-semibold text-navy-800">{row.original.code}</span> },
    {
      header: language === 'mr' ? 'बचत गट नाव' : 'SHG Name',
      accessorFn: (r) => `${r.nameEn} ${r.nameMr} ${r.village}`,
      cell: ({ row }) => (
        <div>
          <p className="font-semibold text-navy-900">{language === 'mr' ? row.original.nameMr : row.original.nameEn}</p>
          <p className="text-[11px] text-slate-500">{row.original.village} • Est. {formatDate(row.original.formationDate, language)}</p>
        </div>
      ),
    },
    {
      header: 'Cluster',
      cell: ({ row }) => {
        const c = clusters.find((cl) => cl.id === row.original.clusterId);
        return c ? (
          <div>
            <p className="text-xs font-medium">{language === 'mr' ? c.nameMr : c.nameEn}</p>
            <p className="text-[10px] font-mono text-slate-400">{c.code}</p>
          </div>
        ) : '—';
      },
    },
    { header: 'Bank Details', cell: ({ row }) => row.original.bankName ? <div className="text-[11px]"><p className="font-medium text-navy-800">{row.original.bankName}</p><p className="font-mono text-slate-500">{maskAccountNumber(row.original.bankAccountNumber) || '—'}</p></div> : '—' },
    { header: 'Monthly Savings', cell: ({ row }) => <span className="tabular-nums font-medium">{formatCurrency(row.original.monthlySavingsAmountPaise, language)}</span> },
    { header: 'Members', cell: ({ row }) => <Badge tone="navy">{db.members.filter((m) => m.shgId === row.original.id).length}</Badge> },
    { accessorKey: 'status', header: t('app.status'), cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    {
      header: t('app.actions'),
      cell: ({ row }) => (
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => setViewShg(row.original)} title={t('app.view')}>
            <Eye className="w-3.5 h-3.5" />
          </Button>
          {editPerm.allowed && (
            <Button size="sm" variant="ghost" onClick={() => openEditModal(row.original)} title={t('app.edit')}>
              <Edit3 className="w-3.5 h-3.5" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const targetCluster = clusters.find((c) => c.id === form.clusterId);
    if (!targetCluster || targetCluster.status !== 'active') {
      notify('error', 'SHG must belong to a valid active Cluster.');
      return;
    }

    const finalCode = form.code.trim().toUpperCase();
    if (!finalCode || !form.nameEn.trim()) {
      notify('error', 'SHG ID and SHG name are required.');
      return;
    }
    if (!form.village.trim()) {
      notify('error', 'Village / ward is required.');
      return;
    }
    if (!form.formationDate) {
      notify('error', 'SHG commencing date is required.');
      return;
    }
    const savingsError = validatePositiveAmount(form.monthlySavings, 'Monthly savings per member');
    if (savingsError) {
      notify('error', savingsError);
      return;
    }
    const rateError = validatePercentRange(form.interestRate, 'Default loan interest rate', 0, 60);
    if (rateError) {
      notify('error', rateError);
      return;
    }
    if (form.ifscCode.trim() && !isValidIfsc(form.ifscCode)) {
      notify('error', 'IFSC code must match the format ABCD0123456 (4 letters, 0, then 6 letters/digits).');
      return;
    }
    const bankDigits = form.bankAccountNumber.replace(/[\s-]/g, '');
    if (bankDigits && !/^\d{9,18}$/.test(bankDigits)) {
      notify('error', 'Bank account number must be 9 to 18 digits.');
      return;
    }
    if (
      db.shgs.some(
        (x) =>
          x.organizationId === currentOrg.id &&
          x.id !== editingShg?.id &&
          x.nameEn.trim().toLowerCase() === form.nameEn.trim().toLowerCase()
      )
    ) {
      notify('error', `An SHG named "${form.nameEn.trim()}" already exists in this organization.`);
      return;
    }

    if (isDuplicateShgCode(currentOrg.id, finalCode, db.shgs, editingShg?.id)) {
      notify('error', `Duplicate SHG ID "${finalCode}" detected within this organization.`);
      return;
    }

    if (editingShg) {
      const codeChanged = finalCode !== editingShg.code;
      mutateDb(
        (prev) => ({
          ...prev,
          shgs: prev.shgs.map((s) =>
            s.id === editingShg.id
              ? {
                  ...s,
                  clusterId: form.clusterId,
                  code: codeChanged && allowManualOverride ? finalCode : s.code,
                  nameEn: form.nameEn.trim(),
                  nameMr: form.nameMr.trim() || form.nameEn.trim(),
                  formationDate: form.formationDate,
                  address: form.address.trim(),
                  village: form.village.trim(),
                  meetingDay: form.meetingDay,
                  monthlySavingsAmountPaise: toPaise(form.monthlySavings),
                  defaultLoanInterestRate: Number(form.interestRate),
                  bankName: form.bankName.trim(),
                  bankBranch: form.bankBranch.trim(),
                  bankAccountNumber: form.bankAccountNumber.trim(),
                  ifscCode: form.ifscCode.trim().toUpperCase(),
                  status: form.status,
                  updatedAt: new Date().toISOString(),
                  customValues,
                }
              : s
          ),
        }),
        {
          action: codeChanged ? 'SHG_ID_OVERRIDDEN' : 'SHG_UPDATED',
          resource: 'shgs',
          entityId: editingShg.id,
          severity: codeChanged ? 'security' : 'info',
          details: codeChanged
            ? `Manual SHG ID override: ${editingShg.code} → ${finalCode}`
            : `Updated SHG ${editingShg.code} (${form.nameEn}) — system ID preserved`,
        }
      );
      notify('success', 'SHG updated successfully.');
      setModalOpen(false);
      return;
    }

    if (!limit.allowed) {
      notify('error', t('app.planLimitReached'));
      return;
    }

    const expectedAuto = generateShgCode(currentOrg, targetCluster, form.nameEn, db.shgs);
    const wasOverridden = manualOverride && finalCode !== expectedAuto;

    const newShg: Shg = {
      id: uid('shg'),
      organizationId: currentOrg.id,
      clusterId: targetCluster.id,
      code: finalCode,
      nameEn: form.nameEn.trim(),
      nameMr: form.nameMr.trim() || form.nameEn.trim(),
      formationDate: form.formationDate || new Date().toISOString().slice(0, 10),
      address: form.address.trim(),
      village: form.village.trim(),
      meetingDay: form.meetingDay,
      monthlySavingsAmountPaise: toPaise(form.monthlySavings),
      defaultLoanInterestRate: Number(form.interestRate),
      bankName: form.bankName.trim(),
      bankBranch: form.bankBranch.trim(),
      bankAccountNumber: form.bankAccountNumber.trim(),
      ifscCode: form.ifscCode.trim().toUpperCase(),
      status: form.status,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      customValues,
    };
    mutateDb(
      (prev) => ({ ...prev, shgs: [...prev.shgs, newShg] }),
      {
        action: wasOverridden ? 'SHG_CREATED_ID_OVERRIDE' : 'SHG_CREATED',
        resource: 'shgs',
        entityId: newShg.id,
        severity: wasOverridden ? 'warning' : 'info',
        details: wasOverridden
          ? `Registered SHG ${newShg.code} (manual override from ${expectedAuto}) - ${newShg.nameEn}`
          : `Registered SHG ${newShg.code} (${newShg.nameEn})`,
      }
    );
    notify('success', `SHG ${newShg.code} registered successfully.`);
    setModalOpen(false);
    setCustomValues({});
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('nav.shgs')}
        subtitle={`Plan usage: ${limit.current} / ${limit.max} SHGs • Auto-generated Org-Scoped IDs (Immutable on rename)`}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                exportToCsv(
                  'shgs.csv',
                  ['SHG ID', 'Name EN', 'Name MR', 'Cluster', 'Commencing Date', 'Village', 'Address', 'Bank', 'Account No', 'Monthly Savings (INR)', 'Rate %', 'Status'],
                  shgs.map((s) => [
                    s.code,
                    s.nameEn,
                    s.nameMr,
                    clusters.find((c) => c.id === s.clusterId)?.code || '',
                    s.formationDate,
                    s.village,
                    s.address || '',
                    s.bankName || '',
                    maskAccountNumber(s.bankAccountNumber),
                    s.monthlySavingsAmountPaise / 100,
                    s.defaultLoanInterestRate,
                    s.status,
                  ])
                )
              }
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                exportToExcel(
                  'shgs.xls',
                  `${currentOrg.nameEn} - SHG Register`,
                  ['SHG ID', 'Name EN', 'Name MR', 'Cluster', 'Commencing Date', 'Village', 'Bank', 'Account No', 'Monthly Savings (INR)', 'Status'],
                  shgs.map((s) => [
                    s.code,
                    s.nameEn,
                    s.nameMr,
                    clusters.find((c) => c.id === s.clusterId)?.nameEn || '',
                    s.formationDate,
                    s.village,
                    s.bankName || '',
                    maskAccountNumber(s.bankAccountNumber),
                    s.monthlySavingsAmountPaise / 100,
                    s.status,
                  ])
                )
              }
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
            </Button>
            {createPerm.allowed && (
              <Button size="sm" onClick={openCreateModal} disabled={!limit.allowed}>
                <Plus className="w-3.5 h-3.5" /> Register SHG
              </Button>
            )}
          </>
        }
      />
      <Card>
        <DataTable
          data={shgs}
          columns={columns}
          toolbarExtra={
            <select className="text-xs rounded-lg border border-surface-border px-2.5 py-1.5 bg-white" value={clusterFilter} onChange={(e) => setClusterFilter(e.target.value)}>
              <option value="">All Clusters</option>
              {clusters.map((c) => (
                <option key={c.id} value={c.id}>{c.code} — {language === 'mr' ? c.nameMr : c.nameEn}</option>
              ))}
            </select>
          }
        />
      </Card>

      {/* SHG Registration / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingShg ? `Edit SHG (${editingShg.code})` : 'SHG Registration (बचत गट नोंदणी)'}
        subtitle={editingShg ? 'Renaming an SHG never alters its existing system ID.' : 'Generates unique organization-scoped SHG ID automatically.'}
        size="lg"
      >
        <form onSubmit={handleSave} className="space-y-3" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Cluster Selection" required>
              <select
                className={inputCls}
                value={form.clusterId}
                onChange={(e) => regeneratePreviewCode(e.target.value, form.nameEn)}
                required
              >
                {clusters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {language === 'mr' ? c.nameMr : c.nameEn}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField
              label="SHG ID / Code"
              required
              hint={manualOverride ? 'Manual override enabled (audited).' : 'Auto-generated from Cluster ID & Name.'}
            >
              <div className="flex gap-1.5">
                <input
                  className={`${inputCls} font-mono ${!manualOverride ? 'bg-slate-50' : ''}`}
                  value={form.code}
                  readOnly={!manualOverride}
                  onChange={(e) => setForm({ ...form, code: e.target.value })}
                  placeholder="MH2701-JIJA"
                  required
                />
                {!editingShg && !manualOverride && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => regeneratePreviewCode(form.clusterId, form.nameEn)}
                    title="Regenerate ID"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </Button>
                )}
                {allowManualOverride && (
                  <Button
                    type="button"
                    size="sm"
                    variant={manualOverride ? 'secondary' : 'outline'}
                    onClick={() => setManualOverride((v) => !v)}
                    title="Manual Override (Authorized Roles Only)"
                  >
                    <Lock className="w-3.5 h-3.5" />
                  </Button>
                )}
              </div>
            </FormField>
            <FormField label="SHG Name (English)" required>
              <input
                className={inputCls}
                value={form.nameEn}
                onChange={(e) => regeneratePreviewCode(form.clusterId, e.target.value)}
                placeholder="e.g. Jijau Mahila Bachat Gat"
                required
              />
            </FormField>
            <FormField label="SHG Name (मराठी)">
              <input className={inputCls} value={form.nameMr} onChange={(e) => setForm({ ...form, nameMr: e.target.value })} placeholder="उदा. जिजाऊ महिला बचत गट" />
            </FormField>
            <FormField label="SHG Commencing Date" required>
              <input type="date" className={inputCls} value={form.formationDate} onChange={(e) => setForm({ ...form, formationDate: e.target.value })} required />
            </FormField>
            <FormField label="Monthly Savings Per Member (₹)" required>
              <input type="number" className={inputCls} value={form.monthlySavings} onChange={(e) => setForm({ ...form, monthlySavings: e.target.value })} required />
            </FormField>
            <FormField label="Village / Ward" required>
              <input className={inputCls} value={form.village} onChange={(e) => setForm({ ...form, village: e.target.value })} required />
            </FormField>
            <FormField label="Address">
              <input className={inputCls} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Street / Ward / Landmark" />
            </FormField>
            <FormField label="Bank Name">
              <input className={inputCls} value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} />
            </FormField>
            <FormField label="Bank Branch">
              <input className={inputCls} value={form.bankBranch} onChange={(e) => setForm({ ...form, bankBranch: e.target.value })} />
            </FormField>
            <FormField label="Bank Account Number">
              <input className={inputCls} value={form.bankAccountNumber} onChange={(e) => setForm({ ...form, bankAccountNumber: e.target.value })} />
            </FormField>
            <FormField label="IFSC Code">
              <input className={inputCls} value={form.ifscCode} onChange={(e) => setForm({ ...form, ifscCode: e.target.value })} />
            </FormField>
            <FormField label="Meeting Day">
              <input className={inputCls} value={form.meetingDay} onChange={(e) => setForm({ ...form, meetingDay: e.target.value })} />
            </FormField>
            <FormField label="Status">
              <select className={inputCls} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as Shg['status'] })}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="dormant">Dormant</option>
              </select>
            </FormField>
          </div>
          <CustomFieldsSection entityType="shg" values={customValues} onChange={(k, v) => setCustomValues((p) => ({ ...p, [k]: v }))} />
          <div className="flex justify-end gap-2 pt-3">
            <Button variant="outline" type="button" onClick={() => setModalOpen(false)}>{t('app.cancel')}</Button>
            <Button type="submit">{t('app.save')}</Button>
          </div>
        </form>
      </Modal>

      {/* View SHG Modal */}
      <Modal open={Boolean(viewShg)} onClose={() => setViewShg(null)} title={viewShg ? `${viewShg.code} — ${language === 'mr' ? viewShg.nameMr : viewShg.nameEn}` : ''} size="lg">
        {viewShg && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3 rounded-lg bg-surface-muted border border-surface-border">
              <div><span className="text-slate-500 block">SHG Name (EN)</span><strong className="text-navy-900">{viewShg.nameEn}</strong></div>
              <div><span className="text-slate-500 block">SHG Name (MR)</span><strong className="text-navy-900">{viewShg.nameMr}</strong></div>
              <div><span className="text-slate-500 block">Commencing Date</span><strong>{formatDate(viewShg.formationDate, language)}</strong></div>
              <div><span className="text-slate-500 block">Village / Ward</span><strong>{viewShg.village}</strong></div>
              <div><span className="text-slate-500 block">Address</span><strong>{viewShg.address || '—'}</strong></div>
              <div><span className="text-slate-500 block">Monthly Savings</span><strong>{formatCurrency(viewShg.monthlySavingsAmountPaise, language)}</strong></div>
              <div><span className="text-slate-500 block">Bank Name</span><strong>{viewShg.bankName || '—'}</strong></div>
              <div><span className="text-slate-500 block">Account Number</span><strong className="font-mono">{maskAccountNumber(viewShg.bankAccountNumber) || '—'}</strong></div>
              <div><span className="text-slate-500 block">IFSC</span><strong className="font-mono">{viewShg.ifscCode || '—'}</strong></div>
            </div>
            <div className="flex justify-end">
              <Button size="sm" variant="outline" onClick={() => setViewShg(null)}>{t('app.close')}</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

// ============================================================
// 4. Member Management + 20-Member Register + Public Review Queue
// ============================================================
export const MembersPage: React.FC<{ defaultTab?: string }> = ({ defaultTab = 'directory' }) => {
  const { db, currentOrg, currentMembership, session, can, checkLimit, mutateDb, notify, language, currentUser } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('members', 'view');
  const createPerm = can('members', 'create');
  const exportToCsv: typeof rawExportToCsv = (...args) => {
    if (!can('members', 'export').allowed) { notify('error', 'Your role does not have export permission for members.'); return; }
    rawExportToCsv(...args);
  };
  const exportToExcel: typeof rawExportToExcel = (...args) => {
    if (!can('members', 'export').allowed) { notify('error', 'Your role does not have export permission for members.'); return; }
    rawExportToExcel(...args);
  };
  const editPerm = can('members', 'edit');
  const approvePerm = can('members', 'approve');
  const allowManualOverride = canOverrideGeneratedId(currentOrg, session.activeRoleCode);

  const [activeTab, setActiveTab] = useState(defaultTab);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const [viewingMember, setViewingMember] = useState<Member | null>(null);
  const [manualOverride, setManualOverride] = useState(false);
  const [shgFilter, setShgFilter] = useState('');
  const [registerShgId, setRegisterShgId] = useState('');
  const [compact20Mode, setCompact20Mode] = useState(true);

  const [form, setForm] = useState({
    shgId: '',
    memberCode: '',
    fullNameEn: '',
    fullNameMr: '',
    mobile: '',
    address: '',
    joinDate: new Date().toISOString().slice(0, 10),
    roleInShg: 'member' as Member['roleInShg'],
    openingSavings: '0',
    portalAccessEnabled: true,
    status: 'active' as Member['status'],
  });
  const [customValues, setCustomValues] = useState<Record<string, string | number | boolean | string[]>>({});

  useEffect(() => {
    setActiveTab(defaultTab);
  }, [defaultTab]);

  const shgs = useMemo(() => (currentOrg ? db.shgs.filter((s) => s.organizationId === currentOrg.id) : []), [db.shgs, currentOrg]);
  const members = useMemo(() => {
    if (!currentOrg) return [];
    return db.members.filter(
      (m) =>
        m.organizationId === currentOrg.id &&
        canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: m.clusterId, shgId: m.shgId, memberId: m.id }) &&
        (!shgFilter || m.shgId === shgFilter)
    );
  }, [db.members, currentOrg, viewPerm.scope, currentMembership, shgFilter]);

  const applications = useMemo(
    () => (currentOrg ? db.applications.filter((a) => a.organizationId === currentOrg.id) : []),
    [db.applications, currentOrg]
  );

  if (!currentOrg || !viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;

  const limit = checkLimit('maxMembers', db.members.filter((m) => m.organizationId === currentOrg.id).length);
  const selectedRegisterShgId = registerShgId || shgFilter || shgs[0]?.id || '';
  const selectedRegisterShg = shgs.find((s) => s.id === selectedRegisterShgId);
  const registerMembers = db.members.filter(
    (m) => m.organizationId === currentOrg.id && m.shgId === selectedRegisterShgId
  );

  const openCreateModal = () => {
    const activeShg = shgs.find((s) => s.id === (shgFilter || shgs[0]?.id) && s.status === 'active') || shgs.find((s) => s.status === 'active') || shgs[0];
    const autoCode = generateMemberCode(currentOrg, activeShg, db.members);
    setEditingMember(null);
    setManualOverride(false);
    setForm({
      shgId: activeShg?.id || '',
      memberCode: autoCode,
      fullNameEn: '',
      fullNameMr: '',
      mobile: '',
      address: '',
      joinDate: new Date().toISOString().slice(0, 10),
      roleInShg: 'member',
      openingSavings: '0',
      portalAccessEnabled: true,
      status: 'active',
    });
    setCustomValues({});
    setModalOpen(true);
  };

  const openEditModal = (m: Member) => {
    setEditingMember(m);
    setManualOverride(false);
    setForm({
      shgId: m.shgId,
      memberCode: m.memberCode,
      fullNameEn: m.fullNameEn,
      fullNameMr: m.fullNameMr,
      mobile: m.mobile,
      address: m.address,
      joinDate: m.joinDate,
      roleInShg: m.roleInShg,
      openingSavings: String(m.openingSavingsPaise / 100),
      portalAccessEnabled: m.portalAccessEnabled,
      status: m.status,
    });
    setCustomValues(m.customValues || {});
    setModalOpen(true);
  };

  const validateMember = (m: Member) => {
    mutateDb(
      (prev) => ({
        ...prev,
        members: prev.members.map((x) =>
          x.id === m.id
            ? { ...x, validated: true, validatedAt: new Date().toISOString().slice(0, 10), validatedByName: currentUser?.name || 'Admin' }
            : x
        ),
      }),
      { action: 'MEMBER_VALIDATED', resource: 'members', entityId: m.id, details: `Validated member ${m.memberCode} (${m.fullNameEn})` }
    );
    notify('success', `Member ${m.memberCode} validated.`);
  };

  const toggleMemberStatus = (m: Member) => {
    const nextStatus: Member['status'] = m.status === 'active' ? 'inactive' : 'active';
    mutateDb(
      (prev) => ({
        ...prev,
        members: prev.members.map((x) =>
          x.id === m.id ? { ...x, status: nextStatus, updatedAt: new Date().toISOString() } : x
        ),
      }),
      {
        action: nextStatus === 'active' ? 'MEMBER_ACTIVATED' : 'MEMBER_DEACTIVATED',
        resource: 'members',
        entityId: m.id,
        details: `Set member ${m.memberCode} status to ${nextStatus}`,
      }
    );
    notify('info', `Member ${m.memberCode} marked ${nextStatus}.`);
  };

  const columns: ColumnDef<Member, unknown>[] = [
    { header: '#', cell: ({ row }) => <span className="text-slate-400 tabular-nums">{row.index + 1}</span> },
    { accessorKey: 'memberCode', header: 'Member ID', cell: ({ row }) => <span className="font-mono text-xs font-semibold text-navy-800">{row.original.memberCode}</span> },
    {
      header: language === 'mr' ? 'सदस्याचे नाव' : 'Member Name',
      accessorFn: (r) => `${r.fullNameEn} ${r.fullNameMr} ${r.address}`,
      cell: ({ row }) => (
        <div>
          <p className="font-semibold text-navy-900">{language === 'mr' ? row.original.fullNameMr : row.original.fullNameEn}</p>
          <p className="text-[11px] text-slate-500">{language === 'mr' ? row.original.fullNameEn : row.original.fullNameMr}</p>
        </div>
      ),
    },
    { accessorKey: 'address', header: 'Address', cell: ({ row }) => <span className="text-xs max-w-[160px] truncate block">{row.original.address || '—'}</span> },
    { accessorKey: 'mobile', header: 'Mobile' },
    { header: 'Join Date', cell: ({ row }) => formatDate(row.original.joinDate, language) },
    {
      header: 'Role',
      cell: ({ row }) => <Badge tone={row.original.roleInShg === 'member' ? 'slate' : 'navy'}>{row.original.roleInShg}</Badge>,
    },
    {
      accessorKey: 'status',
      header: t('app.status'),
      cell: ({ row }) => (
        <div className="flex items-center gap-1">
          <StatusBadge status={row.original.status} />
          {row.original.validated && (
            <span title={`Validated by ${row.original.validatedByName || 'Admin'}`}>
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            </span>
          )}
        </div>
      ),
    },
    {
      header: t('app.actions'),
      cell: ({ row }) => (
        <div className="flex items-center gap-0.5">
          <Button size="sm" variant="ghost" onClick={() => setViewingMember(row.original)} title={t('app.view')}>
            <Eye className="w-3.5 h-3.5" />
          </Button>
          {editPerm.allowed && (
            <>
              <Button size="sm" variant="ghost" onClick={() => openEditModal(row.original)} title={t('app.edit')}>
                <Edit3 className="w-3.5 h-3.5" />
              </Button>
              {!row.original.validated && (
                <Button size="sm" variant="ghost" onClick={() => validateMember(row.original)} title="Validate Member">
                  <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => toggleMemberStatus(row.original)} title={row.original.status === 'active' ? 'Deactivate' : 'Activate'}>
                <UserX className={`w-3.5 h-3.5 ${row.original.status === 'active' ? 'text-amber-600' : 'text-emerald-600'}`} />
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const targetShg = shgs.find((s) => s.id === (form.shgId || shgs[0]?.id));
    if (!targetShg) {
      notify('error', 'Select an SHG for the member.');
      return;
    }
    if (!form.fullNameEn.trim()) {
      notify('error', 'Member name is required.');
      return;
    }
    if (!form.memberCode.trim()) {
      notify('error', 'Member ID is required.');
      return;
    }
    if (!isValidMobile(form.mobile)) {
      notify('error', 'Member mobile must be a valid 10-digit number.');
      return;
    }
    const mobile = normalizeMobile(form.mobile);
    const duplicateMobile = db.members.find(
      (m) => m.organizationId === currentOrg.id && m.id !== editingMember?.id && normalizeMobile(m.mobile) === mobile
    );
    if (duplicateMobile) {
      notify('error', `Mobile ${mobile} is already registered to ${duplicateMobile.memberCode} (${duplicateMobile.fullNameEn}).`);
      return;
    }
    if (!form.joinDate) {
      notify('error', 'Joining date is required.');
      return;
    }
    const openingError = validateNonNegativeAmount(form.openingSavings, 'Opening savings');
    if (openingError) {
      notify('error', openingError);
      return;
    }
    if (targetShg.status !== 'active' && !editingMember) {
      notify('error', 'Member must belong to an active SHG.');
      return;
    }
    const finalCode = form.memberCode.trim().toUpperCase();
    if (isDuplicateMemberCode(currentOrg.id, finalCode, db.members, editingMember?.id)) {
      notify('error', `Duplicate Member Code "${finalCode}" detected within this organization.`);
      return;
    }

    if (editingMember) {
      const codeChanged = finalCode !== editingMember.memberCode;
      mutateDb(
        (prev) => ({
          ...prev,
          members: prev.members.map((m) =>
            m.id === editingMember.id
              ? {
                  ...m,
                  shgId: targetShg.id,
                  clusterId: targetShg.clusterId,
                  memberCode: codeChanged && allowManualOverride ? finalCode : m.memberCode,
                  fullNameEn: form.fullNameEn.trim(),
                  fullNameMr: form.fullNameMr.trim() || form.fullNameEn.trim(),
                  mobile,
                  address: form.address.trim(),
                  joinDate: form.joinDate,
                  roleInShg: form.roleInShg,
                  portalAccessEnabled: form.portalAccessEnabled,
                  status: form.status,
                  updatedAt: new Date().toISOString(),
                  customValues,
                }
              : m
          ),
        }),
        {
          action: codeChanged ? 'MEMBER_ID_OVERRIDDEN' : 'MEMBER_UPDATED',
          resource: 'members',
          entityId: editingMember.id,
          severity: codeChanged ? 'security' : 'info',
          details: codeChanged
            ? `Manual Member ID override: ${editingMember.memberCode} → ${finalCode}`
            : `Updated member ${editingMember.memberCode} (${form.fullNameEn}) — system ID preserved`,
        }
      );
      notify('success', 'Member details updated.');
      setModalOpen(false);
      return;
    }

    if (!limit.allowed) {
      notify('error', t('app.planLimitReached'));
      return;
    }

    const expectedAuto = generateMemberCode(currentOrg, targetShg, db.members);
    const wasOverridden = manualOverride && finalCode !== expectedAuto;

    const newMember: Member = {
      id: uid('mbr'),
      organizationId: currentOrg.id,
      clusterId: targetShg.clusterId,
      shgId: targetShg.id,
      memberCode: finalCode,
      fullNameEn: form.fullNameEn.trim(),
      fullNameMr: form.fullNameMr.trim() || form.fullNameEn.trim(),
      guardianName: '',
      gender: 'female',
      dateOfBirth: '1990-01-01',
      mobile,
      address: form.address.trim(),
      aadhaarMasked: 'XXXX-XXXX-9999',
      roleInShg: form.roleInShg,
      joinDate: form.joinDate || new Date().toISOString().slice(0, 10),
      portalAccessEnabled: form.portalAccessEnabled,
      openingSavingsPaise: toPaise(form.openingSavings),
      validated: false,
      status: form.status,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      customValues,
    };
    mutateDb(
      (prev) => ({ ...prev, members: [...prev.members, newMember] }),
      {
        action: wasOverridden ? 'MEMBER_CREATED_ID_OVERRIDE' : 'MEMBER_CREATED',
        resource: 'members',
        entityId: newMember.id,
        severity: wasOverridden ? 'warning' : 'info',
        details: wasOverridden
          ? `Added member ${newMember.memberCode} (manual override from ${expectedAuto}) - ${newMember.fullNameEn}`
          : `Added member ${newMember.memberCode} (${newMember.fullNameEn})`,
      }
    );
    notify('success', `Member ${newMember.memberCode} added.`);
    setModalOpen(false);
    setCustomValues({});
  };

  const approvePublicApp = (appId: string) => {
    const app = applications.find((a) => a.id === appId);
    if (!app) return;
    if (app.applicationType === 'member_registration') {
      if (!isValidMobile(app.mobile)) {
        notify('error', `Cannot approve: applicant mobile "${app.mobile}" is not a valid 10-digit number.`);
        return;
      }
      const dup = db.members.find(
        (m) => m.organizationId === currentOrg.id && normalizeMobile(m.mobile) === normalizeMobile(app.mobile)
      );
      if (dup) {
        notify('error', `Cannot approve: mobile ${normalizeMobile(app.mobile)} already belongs to ${dup.memberCode} (${dup.fullNameEn}).`);
        return;
      }
    }
    const targetShg = shgs.find((s) => s.id === app.shgId && s.status === 'active') || shgs.find((s) => s.status === 'active');
    if (app.applicationType === 'member_registration' && targetShg) {
      const code = generateMemberCode(currentOrg, targetShg, db.members);
      const mbr: Member = {
        id: uid('mbr'),
        organizationId: currentOrg.id,
        clusterId: targetShg.clusterId,
        shgId: targetShg.id,
        memberCode: code,
        fullNameEn: app.applicantName,
        fullNameMr: app.applicantName,
        guardianName: '',
        gender: 'female',
        dateOfBirth: '1992-01-01',
        mobile: normalizeMobile(app.mobile),
        email: app.email,
        address: String(app.payload.village || ''),
        aadhaarMasked: 'XXXX-XXXX-0000',
        roleInShg: 'member',
        joinDate: new Date().toISOString().slice(0, 10),
        portalAccessEnabled: true,
        openingSavingsPaise: 0,
        validated: true,
        validatedAt: new Date().toISOString().slice(0, 10),
        validatedByName: currentUser?.name,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      mutateDb(
        (prev) => ({
          ...prev,
          members: [...prev.members, mbr],
          applications: prev.applications.map((a) =>
            a.id === appId ? { ...a, status: 'approved', reviewedByName: currentUser?.name, reviewedAt: new Date().toISOString() } : a
          ),
        }),
        { action: 'PUBLIC_MEMBER_APPROVED', resource: 'members', entityId: mbr.id, details: `Approved public application ${app.referenceNumber}` }
      );
      notify('success', `Application approved and member ${code} created.`);
    } else {
      mutateDb(
        (prev) => ({
          ...prev,
          applications: prev.applications.map((a) =>
            a.id === appId ? { ...a, status: 'approved', reviewedByName: currentUser?.name, reviewedAt: new Date().toISOString() } : a
          ),
        }),
        { action: 'APPLICATION_APPROVED', resource: 'members', entityId: appId, details: `Approved request ${app.referenceNumber}` }
      );
      notify('success', 'Request approved.');
    }
  };

  // Build rows for SHG Member Register (20-row compact option, expands seamlessly beyond 20)
  const registerRowCount = compact20Mode ? Math.max(20, registerMembers.length) : registerMembers.length;
  const registerRows = Array.from({ length: registerRowCount }, (_, idx) => registerMembers[idx] || null);

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('nav.members')}
        subtitle={`Plan usage: ${limit.current} / ${limit.max} members • Org-scoped unique Member IDs`}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                exportToCsv(
                  'members.csv',
                  ['Sr No', 'Member ID', 'Name EN', 'Name MR', 'Address', 'Mobile', 'Join Date', 'Role', 'Status', 'Validated'],
                  members.map((m, i) => [i + 1, m.memberCode, m.fullNameEn, m.fullNameMr, m.address, m.mobile, m.joinDate, m.roleInShg, m.status, m.validated ? 'Yes' : 'No'])
                )
              }
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                exportToExcel(
                  'members_register.xls',
                  `${currentOrg.nameEn} - Member Register`,
                  ['Sr No', 'Member ID', 'Name EN', 'Name MR', 'Address', 'Mobile', 'Join Date', 'Role', 'Status'],
                  members.map((m, i) => [i + 1, m.memberCode, m.fullNameEn, m.fullNameMr, m.address, m.mobile, m.joinDate, m.roleInShg, m.status])
                )
              }
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
            </Button>
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="w-3.5 h-3.5" /> {t('app.printPdf')}
            </Button>
            {createPerm.allowed && (
              <Button size="sm" onClick={openCreateModal} disabled={!limit.allowed}>
                <Plus className="w-3.5 h-3.5" /> Add Member
              </Button>
            )}
          </>
        }
      />

      <Tabs
        activeId={activeTab}
        onChange={setActiveTab}
        tabs={[
          { id: 'directory', label: 'Members Directory', count: members.length },
          { id: 'register', label: language === 'mr' ? 'बचत गट सदस्य नोंदवही (20-सदस्य)' : 'SHG Member Register (20-Member Layout)', count: registerMembers.length },
          { id: 'applications', label: 'Pending Applications / Requests', count: applications.filter((a) => a.status === 'submitted' || a.status === 'under_review').length },
        ]}
      />

      {activeTab === 'directory' && (
        <Card>
          <DataTable
            data={members}
            columns={columns}
            toolbarExtra={
              <select className="text-xs rounded-lg border border-surface-border px-2.5 py-1.5 bg-white" value={shgFilter} onChange={(e) => setShgFilter(e.target.value)}>
                <option value="">All SHGs</option>
                {shgs.map((s) => <option key={s.id} value={s.id}>{s.code} — {language === 'mr' ? s.nameMr : s.nameEn}</option>)}
              </select>
            }
          />
        </Card>
      )}

      {activeTab === 'register' && (
        <Card
          title={selectedRegisterShg ? `${selectedRegisterShg.code} — ${language === 'mr' ? selectedRegisterShg.nameMr : selectedRegisterShg.nameEn}` : 'SHG Member Register'}
          subtitle={language === 'mr' ? 'पारंपारिक २०-सदस्य बचत गट नोंदवही स्वरूप (मोठ्या गटांसाठी अमर्यादित विस्तारासह)' : 'Traditional 20-member Bachat Gat register layout (expands automatically for >20 members)'}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <select
                className="text-xs rounded-lg border border-surface-border px-2.5 py-1.5 bg-white"
                value={selectedRegisterShgId}
                onChange={(e) => setRegisterShgId(e.target.value)}
              >
                {shgs.map((s) => (
                  <option key={s.id} value={s.id}>{s.code} — {language === 'mr' ? s.nameMr : s.nameEn}</option>
                ))}
              </select>
              <label className="inline-flex items-center gap-1.5 text-xs bg-white border border-surface-border rounded-lg px-2.5 py-1.5">
                <input type="checkbox" checked={compact20Mode} onChange={(e) => setCompact20Mode(e.target.checked)} />
                <span>20-Row Compact Register</span>
              </label>
              <Button size="sm" variant="outline" onClick={() => window.print()}>
                <Printer className="w-3.5 h-3.5" /> Print Register
              </Button>
            </div>
          }
        >
          <div className="overflow-x-auto border border-surface-border rounded-lg">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-navy-50 text-navy-900 border-b border-surface-border">
                <tr>
                  <th className="px-2.5 py-2 border-r border-surface-border w-12 text-center">Sr.</th>
                  <th className="px-2.5 py-2 border-r border-surface-border">Member ID</th>
                  <th className="px-2.5 py-2 border-r border-surface-border">Member Name (EN / मराठी)</th>
                  <th className="px-2.5 py-2 border-r border-surface-border">Address</th>
                  <th className="px-2.5 py-2 border-r border-surface-border">Mobile</th>
                  <th className="px-2.5 py-2 border-r border-surface-border">Joining Date</th>
                  <th className="px-2.5 py-2 border-r border-surface-border">Role</th>
                  <th className="px-2.5 py-2 border-r border-surface-border">Status</th>
                  <th className="px-2.5 py-2 text-center no-print">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {registerRows.map((m, idx) => (
                  <tr key={m ? m.id : `blank_${idx}`} className={m ? 'hover:bg-navy-50/30' : 'bg-slate-50/40'}>
                    <td className="px-2.5 py-1.5 border-r border-surface-border text-center font-semibold text-slate-600 tabular-nums">{idx + 1}</td>
                    <td className="px-2.5 py-1.5 border-r border-surface-border font-mono text-[11px]">{m ? m.memberCode : '—'}</td>
                    <td className="px-2.5 py-1.5 border-r border-surface-border">
                      {m ? (
                        <div>
                          <span className="font-semibold text-navy-900">{m.fullNameEn}</span>
                          <span className="text-slate-500 ml-1.5">/ {m.fullNameMr}</span>
                        </div>
                      ) : (
                        <span className="text-slate-300 italic">Vacant register slot</span>
                      )}
                    </td>
                    <td className="px-2.5 py-1.5 border-r border-surface-border">{m ? m.address : ''}</td>
                    <td className="px-2.5 py-1.5 border-r border-surface-border font-mono">{m ? m.mobile : ''}</td>
                    <td className="px-2.5 py-1.5 border-r border-surface-border">{m ? formatDate(m.joinDate, language) : ''}</td>
                    <td className="px-2.5 py-1.5 border-r border-surface-border capitalize">{m ? m.roleInShg : ''}</td>
                    <td className="px-2.5 py-1.5 border-r border-surface-border">{m ? <StatusBadge status={m.status} /> : ''}</td>
                    <td className="px-2.5 py-1.5 text-center no-print">
                      {m ? (
                        <div className="inline-flex gap-1">
                          <button type="button" onClick={() => setViewingMember(m)} className="text-navy-700 hover:underline text-[11px]">View</button>
                          {editPerm.allowed && <button type="button" onClick={() => openEditModal(m)} className="text-navy-700 hover:underline text-[11px]">Edit</button>}
                        </div>
                      ) : (
                        createPerm.allowed && (
                          <button type="button" onClick={openCreateModal} className="text-emerald-700 hover:underline text-[11px]">+ Add</button>
                        )
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {activeTab === 'applications' && (
        <Card title="Public & Member Portal Applications">
          <div className="space-y-3">
            {applications.length === 0 ? (
              <p className="text-sm text-slate-400 text-center py-8">{t('app.noData')}</p>
            ) : (
              applications.map((a) => (
                <div key={a.id} className="p-4 rounded-lg border border-surface-border flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-navy-900">{a.applicantName}</span>
                      <Badge tone="navy">{a.referenceNumber}</Badge>
                      <Badge tone="blue">{a.applicationType.replace(/_/g, ' ')}</Badge>
                      <StatusBadge status={a.status} />
                    </div>
                    <p className="text-xs text-slate-500 mt-1">{a.mobile} • Submitted {formatDate(a.submittedAt, language)}</p>
                  </div>
                  {(a.status === 'submitted' || a.status === 'under_review') && approvePerm.allowed && (
                    <div className="flex items-center gap-2">
                      <Button size="sm" variant="success" onClick={() => approvePublicApp(a.id)}>
                        <CheckCircle2 className="w-3.5 h-3.5" /> {t('app.approve')}
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => {
                          mutateDb((prev) => ({
                            ...prev,
                            applications: prev.applications.map((x) => (x.id === a.id ? { ...x, status: 'rejected' } : x)),
                          }));
                          notify('warning', 'Application rejected.');
                        }}
                      >
                        <XCircle className="w-3.5 h-3.5" /> {t('app.reject')}
                      </Button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </Card>
      )}

      {/* Add / Edit Member Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingMember ? `Edit Member (${editingMember.memberCode})` : 'Add SHG Member (सदस्य नोंदणी)'}
        subtitle={editingMember ? 'Member ID stays locked when name changes unless overridden by authorized admin.' : 'Auto-generates unique org-scoped Member Code.'}
        size="lg"
      >
        <form onSubmit={handleSave} className="space-y-3" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="SHG" required>
              <select
                className={inputCls}
                value={form.shgId}
                onChange={(e) => {
                  const nextShg = shgs.find((s) => s.id === e.target.value);
                  setForm((prev) => ({
                    ...prev,
                    shgId: e.target.value,
                    memberCode: editingMember || manualOverride ? prev.memberCode : generateMemberCode(currentOrg, nextShg, db.members),
                  }));
                }}
              >
                {shgs.map((s) => <option key={s.id} value={s.id}>{s.code} — {language === 'mr' ? s.nameMr : s.nameEn} ({s.status})</option>)}
              </select>
            </FormField>
            <FormField label="Member ID / Code" required>
              <div className="flex gap-1.5">
                <input
                  className={`${inputCls} font-mono ${!manualOverride ? 'bg-slate-50' : ''}`}
                  value={form.memberCode}
                  readOnly={!manualOverride}
                  onChange={(e) => setForm({ ...form, memberCode: e.target.value })}
                  required
                />
                {allowManualOverride && (
                  <Button
                    type="button"
                    size="sm"
                    variant={manualOverride ? 'secondary' : 'outline'}
                    onClick={() => setManualOverride((v) => !v)}
                    title="Manual Override (Audited)"
                  >
                    <Lock className="w-3.5 h-3.5" />
                  </Button>
                )}
              </div>
            </FormField>
            <FormField label="Member Name (English)" required><input className={inputCls} value={form.fullNameEn} onChange={(e) => setForm({ ...form, fullNameEn: e.target.value })} required /></FormField>
            <FormField label="Member Name (मराठी)"><input className={inputCls} value={form.fullNameMr} onChange={(e) => setForm({ ...form, fullNameMr: e.target.value })} /></FormField>
            <FormField label="Mobile Number" required><input className={inputCls} value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} required /></FormField>
            <FormField label="Joining Date" required><input type="date" className={inputCls} value={form.joinDate} onChange={(e) => setForm({ ...form, joinDate: e.target.value })} required /></FormField>
            <FormField label="Role in SHG">
              <select className={inputCls} value={form.roleInShg} onChange={(e) => setForm({ ...form, roleInShg: e.target.value as Member['roleInShg'] })}>
                <option value="member">Member</option>
                <option value="president">President</option>
                <option value="secretary">Secretary</option>
                <option value="treasurer">Treasurer</option>
              </select>
            </FormField>
            <FormField label="Status">
              <select className={inputCls} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as Member['status'] })}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="exited">Exited</option>
              </select>
            </FormField>
            {!editingMember && (
              <FormField label="Opening Savings (₹)"><input type="number" className={inputCls} value={form.openingSavings} onChange={(e) => setForm({ ...form, openingSavings: e.target.value })} /></FormField>
            )}
            <FormField label="Address"><input className={inputCls} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></FormField>
          </div>
          <label className="flex items-center gap-2 text-xs text-navy-800">
            <input type="checkbox" checked={form.portalAccessEnabled} onChange={(e) => setForm({ ...form, portalAccessEnabled: e.target.checked })} />
            <span>Enable Member Self-Service Portal Access</span>
          </label>
          <CustomFieldsSection entityType="member" values={customValues} onChange={(k, v) => setCustomValues((p) => ({ ...p, [k]: v }))} />
          <div className="flex justify-end gap-2 pt-3">
            <Button variant="outline" type="button" onClick={() => setModalOpen(false)}>{t('app.cancel')}</Button>
            <Button type="submit">{t('app.save')}</Button>
          </div>
        </form>
      </Modal>

      {/* View Member Profile Modal */}
      <Modal open={Boolean(viewingMember)} onClose={() => setViewingMember(null)} title={viewingMember ? `${viewingMember.memberCode} — ${language === 'mr' ? viewingMember.fullNameMr : viewingMember.fullNameEn}` : ''} size="lg">
        {viewingMember && (() => {
          const shg = shgs.find((s) => s.id === viewingMember.shgId);
          const savEntries = db.savingsEntries.filter((s) => s.memberId === viewingMember.id && s.status === 'posted');
          const totalSav = viewingMember.openingSavingsPaise + savEntries.reduce((sum, s) => sum + (s.entryType === 'withdrawal' ? -s.amountPaise : s.amountPaise), 0);
          const mLoans = db.loans.filter((l) => l.memberId === viewingMember.id);
          return (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3 rounded-lg bg-surface-muted border border-surface-border">
                <div><span className="text-slate-500 block">Name (EN)</span><strong className="text-navy-900">{viewingMember.fullNameEn}</strong></div>
                <div><span className="text-slate-500 block">Name (MR)</span><strong className="text-navy-900">{viewingMember.fullNameMr}</strong></div>
                <div><span className="text-slate-500 block">SHG</span><strong>{shg ? `${shg.code} (${shg.nameEn})` : '—'}</strong></div>
                <div><span className="text-slate-500 block">Mobile</span><strong>{viewingMember.mobile}</strong></div>
                <div><span className="text-slate-500 block">Joining Date</span><strong>{formatDate(viewingMember.joinDate, language)}</strong></div>
                <div><span className="text-slate-500 block">Role / Status</span><strong className="capitalize">{viewingMember.roleInShg} ({viewingMember.status})</strong></div>
                <div><span className="text-slate-500 block">Address</span><strong>{viewingMember.address || '—'}</strong></div>
                <div><span className="text-slate-500 block">KYC (Masked)</span><strong className="font-mono">{viewPerm.canViewSensitiveFields ? viewingMember.aadhaarMasked : 'XXXX-XXXX-****'}</strong></div>
                <div><span className="text-slate-500 block">Validated</span><strong>{viewingMember.validated ? `Yes (${viewingMember.validatedByName || 'Admin'})` : 'Pending'}</strong></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                  <span className="text-emerald-700 block">Current Savings Balance</span>
                  <strong className="text-base text-emerald-900 tabular-nums">{formatCurrency(totalSav, language)}</strong>
                </div>
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
                  <span className="text-amber-700 block">Active Loan Outstanding</span>
                  <strong className="text-base text-amber-900 tabular-nums">{formatCurrency(mLoans.filter((l) => l.status === 'active').reduce((a, b) => a + b.outstandingPrincipalPaise, 0), language)}</strong>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                {editPerm.allowed && !viewingMember.validated && (
                  <Button size="sm" variant="success" onClick={() => { validateMember(viewingMember); setViewingMember(null); }}>
                    <UserCheck className="w-3.5 h-3.5" /> Validate Member
                  </Button>
                )}
                <Button size="sm" variant="outline" onClick={() => setViewingMember(null)}>{t('app.close')}</Button>
              </div>
            </div>
          );
        })()}
      </Modal>
    </div>
  );
};
