import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ColumnDef } from '@tanstack/react-table';
import { CheckCircle2, Download, Plus, Trash2, XCircle } from 'lucide-react';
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
import { formatCurrency, formatDate, toPaise, uid } from '../../domain/money';
import { canAccessScopeRecord } from '../../domain/rbac';
import { exportToCsv } from '../../services/exportUtils';
import type { Cluster, Member, Shg } from '../../domain/types';

// ============================================================
// 1. Organization Profile Page
// ============================================================
export const OrganizationProfilePage: React.FC = () => {
  const { currentOrg, mutateDb, notify, can, language } = useApp();
  const { t } = useTranslation();
  const editPerm = can('organization', 'edit');
  const [form, setForm] = useState(currentOrg);

  if (!currentOrg || !form) return <AccessRestricted />;

  return (
    <div className="space-y-5 max-w-4xl">
      <PageHeader
        title={t('nav.organizations')}
        subtitle={`${currentOrg.code} • ${language === 'mr' ? currentOrg.nameMr : currentOrg.nameEn}`}
        badge={<StatusBadge status={currentOrg.status} />}
      />
      <Card title="Organization Details & Tenant Configuration">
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
          <FormField label="District">
            <input className={inputCls} disabled={!editPerm.allowed} value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} />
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
// 2. Cluster Management Page
// ============================================================
export const ClustersPage: React.FC = () => {
  const { db, currentOrg, currentMembership, can, checkLimit, mutateDb, notify, language } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('clusters', 'view');
  const createPerm = can('clusters', 'create');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({ code: '', nameEn: '', nameMr: '', block: '', district: currentOrg?.district || '', coordinatorName: '', coordinatorMobile: '' });
  const [customValues, setCustomValues] = useState<Record<string, string | number | boolean | string[]>>({});

  const clusters = useMemo(() => {
    if (!currentOrg) return [];
    return db.clusters.filter(
      (c) => c.organizationId === currentOrg.id && canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: c.id })
    );
  }, [db.clusters, currentOrg, viewPerm.scope, currentMembership]);

  if (!currentOrg || !viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;

  const limit = checkLimit('maxClusters', db.clusters.filter((c) => c.organizationId === currentOrg.id).length);

  const columns: ColumnDef<Cluster, unknown>[] = [
    { accessorKey: 'code', header: 'Code', cell: ({ row }) => <span className="font-mono text-xs text-navy-800">{row.original.code}</span> },
    {
      header: 'Cluster Name',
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
  ];

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!limit.allowed) {
      notify('error', t('app.planLimitReached'));
      return;
    }
    if (!form.code || !form.nameEn) return;
    const newCluster: Cluster = {
      id: uid('clu'),
      organizationId: currentOrg.id,
      code: form.code.trim().toUpperCase(),
      nameEn: form.nameEn.trim(),
      nameMr: form.nameMr.trim() || form.nameEn.trim(),
      block: form.block,
      district: form.district,
      coordinatorName: form.coordinatorName,
      coordinatorMobile: form.coordinatorMobile,
      status: 'active',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      customValues,
    };
    mutateDb(
      (prev) => ({ ...prev, clusters: [...prev.clusters, newCluster] }),
      { action: 'CLUSTER_CREATED', resource: 'clusters', entityId: newCluster.id, details: `Created cluster ${newCluster.code} - ${newCluster.nameEn}` }
    );
    notify('success', 'Cluster created successfully.');
    setModalOpen(false);
    setForm({ code: '', nameEn: '', nameMr: '', block: '', district: currentOrg.district, coordinatorName: '', coordinatorMobile: '' });
    setCustomValues({});
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('nav.clusters')}
        subtitle={`Plan usage: ${limit.current} / ${limit.max} clusters`}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => exportToCsv('clusters.csv', ['Code', 'Name EN', 'Name MR', 'Block', 'District', 'Coordinator', 'Mobile'], clusters.map((c) => [c.code, c.nameEn, c.nameMr, c.block, c.district, c.coordinatorName, c.coordinatorMobile]))}>
              <Download className="w-3.5 h-3.5" /> {t('app.exportCsv')}
            </Button>
            {createPerm.allowed && (
              <Button size="sm" onClick={() => setModalOpen(true)} disabled={!limit.allowed}>
                <Plus className="w-3.5 h-3.5" /> Add Cluster
              </Button>
            )}
          </>
        }
      />
      <Card>
        <DataTable data={clusters} columns={columns} />
      </Card>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Create Cluster (समूह तयार करा)">
        <form onSubmit={handleSave} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Cluster Code" required><input className={inputCls} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="CL-BAR-03" required /></FormField>
            <FormField label="Block"><input className={inputCls} value={form.block} onChange={(e) => setForm({ ...form, block: e.target.value })} required /></FormField>
            <FormField label="Cluster Name (English)" required><input className={inputCls} value={form.nameEn} onChange={(e) => setForm({ ...form, nameEn: e.target.value })} required /></FormField>
            <FormField label="Cluster Name (मराठी)"><input className={inputCls} value={form.nameMr} onChange={(e) => setForm({ ...form, nameMr: e.target.value })} /></FormField>
            <FormField label="District"><input className={inputCls} value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} required /></FormField>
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
// 3. SHG Management Page
// ============================================================
export const ShgsPage: React.FC = () => {
  const { db, currentOrg, currentMembership, can, checkLimit, mutateDb, notify, language } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('shgs', 'view');
  const createPerm = can('shgs', 'create');
  const [modalOpen, setModalOpen] = useState(false);
  const [clusterFilter, setClusterFilter] = useState('');
  const [form, setForm] = useState({ clusterId: '', code: '', nameEn: '', nameMr: '', village: '', meetingDay: '5th of every month', monthlySavings: '500', interestRate: '12', bankName: '', bankAccountNumber: '', ifscCode: '' });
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

  const columns: ColumnDef<Shg, unknown>[] = [
    { accessorKey: 'code', header: 'SHG ID', cell: ({ row }) => <span className="font-mono text-xs text-navy-800">{row.original.code}</span> },
    {
      header: 'SHG Name',
      accessorFn: (r) => `${r.nameEn} ${r.nameMr}`,
      cell: ({ row }) => (
        <div>
          <p className="font-semibold text-navy-900">{language === 'mr' ? row.original.nameMr : row.original.nameEn}</p>
          <p className="text-[11px] text-slate-500">{row.original.village} • {row.original.meetingDay}</p>
        </div>
      ),
    },
    {
      header: 'Cluster',
      cell: ({ row }) => {
        const c = clusters.find((cl) => cl.id === row.original.clusterId);
        return c ? (language === 'mr' ? c.nameMr : c.nameEn) : '—';
      },
    },
    { header: 'Monthly Savings', cell: ({ row }) => <span className="tabular-nums font-medium">{formatCurrency(row.original.monthlySavingsAmountPaise, language)}</span> },
    { header: 'Members', cell: ({ row }) => <Badge tone="navy">{db.members.filter((m) => m.shgId === row.original.id).length}</Badge> },
    { header: 'Interest', cell: ({ row }) => `${row.original.defaultLoanInterestRate}%` },
    { accessorKey: 'status', header: t('app.status'), cell: ({ row }) => <StatusBadge status={row.original.status} /> },
  ];

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!limit.allowed) {
      notify('error', t('app.planLimitReached'));
      return;
    }
    const exists = db.shgs.some((s) => s.organizationId === currentOrg.id && s.code.toLowerCase() === form.code.trim().toLowerCase());
    if (exists) {
      notify('error', 'SHG ID must be unique within this organization.');
      return;
    }
    const newShg: Shg = {
      id: uid('shg'),
      organizationId: currentOrg.id,
      clusterId: form.clusterId || clusters[0]?.id || '',
      code: form.code.trim().toUpperCase(),
      nameEn: form.nameEn.trim(),
      nameMr: form.nameMr.trim() || form.nameEn.trim(),
      village: form.village,
      formationDate: new Date().toISOString().slice(0, 10),
      meetingDay: form.meetingDay,
      monthlySavingsAmountPaise: toPaise(form.monthlySavings),
      defaultLoanInterestRate: Number(form.interestRate) || 12,
      bankName: form.bankName,
      bankAccountNumber: form.bankAccountNumber,
      ifscCode: form.ifscCode,
      status: 'active',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      customValues,
    };
    mutateDb(
      (prev) => ({ ...prev, shgs: [...prev.shgs, newShg] }),
      { action: 'SHG_CREATED', resource: 'shgs', entityId: newShg.id, details: `Registered SHG ${newShg.code} (${newShg.nameEn})` }
    );
    notify('success', 'SHG created successfully.');
    setModalOpen(false);
    setCustomValues({});
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('nav.shgs')}
        subtitle={`Plan usage: ${limit.current} / ${limit.max} SHGs • Org-scoped unique SHG codes`}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => exportToCsv('shgs.csv', ['Code', 'Name EN', 'Name MR', 'Village', 'Savings (INR)', 'Rate %', 'Status'], shgs.map((s) => [s.code, s.nameEn, s.nameMr, s.village, s.monthlySavingsAmountPaise / 100, s.defaultLoanInterestRate, s.status]))}>
              <Download className="w-3.5 h-3.5" /> {t('app.exportCsv')}
            </Button>
            {createPerm.allowed && (
              <Button size="sm" onClick={() => setModalOpen(true)} disabled={!limit.allowed}>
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
                <option key={c.id} value={c.id}>{language === 'mr' ? c.nameMr : c.nameEn}</option>
              ))}
            </select>
          }
        />
      </Card>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="SHG Registration (बचत गट नोंदणी)" size="lg">
        <form onSubmit={handleSave} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Cluster" required>
              <select className={inputCls} value={form.clusterId || clusters[0]?.id || ''} onChange={(e) => setForm({ ...form, clusterId: e.target.value })}>
                {clusters.map((c) => <option key={c.id} value={c.id}>{language === 'mr' ? c.nameMr : c.nameEn}</option>)}
              </select>
            </FormField>
            <FormField label="SHG Code (Org Unique)" required><input className={inputCls} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="SHG-301" required /></FormField>
            <FormField label="SHG Name (English)" required><input className={inputCls} value={form.nameEn} onChange={(e) => setForm({ ...form, nameEn: e.target.value })} required /></FormField>
            <FormField label="SHG Name (मराठी)"><input className={inputCls} value={form.nameMr} onChange={(e) => setForm({ ...form, nameMr: e.target.value })} /></FormField>
            <FormField label="Village / Ward" required><input className={inputCls} value={form.village} onChange={(e) => setForm({ ...form, village: e.target.value })} required /></FormField>
            <FormField label="Meeting Day"><input className={inputCls} value={form.meetingDay} onChange={(e) => setForm({ ...form, meetingDay: e.target.value })} /></FormField>
            <FormField label="Monthly Savings (₹)" required><input type="number" className={inputCls} value={form.monthlySavings} onChange={(e) => setForm({ ...form, monthlySavings: e.target.value })} required /></FormField>
            <FormField label="Default Loan Interest (% p.a.)"><input type="number" step="0.5" className={inputCls} value={form.interestRate} onChange={(e) => setForm({ ...form, interestRate: e.target.value })} /></FormField>
            <FormField label="Bank Name"><input className={inputCls} value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} /></FormField>
            <FormField label="IFSC Code"><input className={inputCls} value={form.ifscCode} onChange={(e) => setForm({ ...form, ifscCode: e.target.value })} /></FormField>
          </div>
          <CustomFieldsSection entityType="shg" values={customValues} onChange={(k, v) => setCustomValues((p) => ({ ...p, [k]: v }))} />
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
// 4. Member Management + Public Registration Review Queue
// ============================================================
export const MembersPage: React.FC = () => {
  const { db, currentOrg, currentMembership, can, checkLimit, mutateDb, notify, language, currentUser } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('members', 'view');
  const createPerm = can('members', 'create');
  const approvePerm = can('members', 'approve');
  const [activeTab, setActiveTab] = useState('directory');
  const [modalOpen, setModalOpen] = useState(false);
  const [shgFilter, setShgFilter] = useState('');
  const [form, setForm] = useState({ shgId: '', memberCode: '', fullNameEn: '', fullNameMr: '', mobile: '', address: '', roleInShg: 'member' as Member['roleInShg'], openingSavings: '0', portalAccessEnabled: true });
  const [customValues, setCustomValues] = useState<Record<string, string | number | boolean | string[]>>({});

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

  const columns: ColumnDef<Member, unknown>[] = [
    { accessorKey: 'memberCode', header: 'ID', cell: ({ row }) => <span className="font-mono text-xs text-navy-800">{row.original.memberCode}</span> },
    {
      header: 'Member Name',
      accessorFn: (r) => `${r.fullNameEn} ${r.fullNameMr}`,
      cell: ({ row }) => (
        <div>
          <p className="font-semibold text-navy-900">{language === 'mr' ? row.original.fullNameMr : row.original.fullNameEn}</p>
          <p className="text-[11px] text-slate-500">{language === 'mr' ? row.original.fullNameEn : row.original.fullNameMr}</p>
        </div>
      ),
    },
    {
      header: 'SHG',
      cell: ({ row }) => {
        const s = shgs.find((x) => x.id === row.original.shgId);
        return s ? (language === 'mr' ? s.nameMr : s.nameEn) : '—';
      },
    },
    { accessorKey: 'mobile', header: 'Mobile' },
    {
      header: 'KYC (Masked)',
      cell: ({ row }) => (
        <span className="font-mono text-[11px] text-slate-500">
          {viewPerm.canViewSensitiveFields ? row.original.aadhaarMasked : 'XXXX-XXXX-****'}
        </span>
      ),
    },
    {
      header: 'Role',
      cell: ({ row }) => <Badge tone={row.original.roleInShg === 'member' ? 'slate' : 'navy'}>{row.original.roleInShg}</Badge>,
    },
    { accessorKey: 'status', header: t('app.status'), cell: ({ row }) => <StatusBadge status={row.original.status} /> },
  ];

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!limit.allowed) {
      notify('error', t('app.planLimitReached'));
      return;
    }
    const targetShg = shgs.find((s) => s.id === (form.shgId || shgs[0]?.id));
    if (!targetShg) return;
    if (db.members.some((m) => m.organizationId === currentOrg.id && m.memberCode.toLowerCase() === form.memberCode.trim().toLowerCase())) {
      notify('error', 'Member Code must be unique within this organization.');
      return;
    }
    const newMember: Member = {
      id: uid('mbr'),
      organizationId: currentOrg.id,
      clusterId: targetShg.clusterId,
      shgId: targetShg.id,
      memberCode: form.memberCode.trim().toUpperCase(),
      fullNameEn: form.fullNameEn.trim(),
      fullNameMr: form.fullNameMr.trim() || form.fullNameEn.trim(),
      guardianName: '',
      gender: 'female',
      dateOfBirth: '1990-01-01',
      mobile: form.mobile,
      address: form.address,
      aadhaarMasked: 'XXXX-XXXX-9999',
      roleInShg: form.roleInShg,
      joinDate: new Date().toISOString().slice(0, 10),
      portalAccessEnabled: form.portalAccessEnabled,
      openingSavingsPaise: toPaise(form.openingSavings),
      status: 'active',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      customValues,
    };
    mutateDb(
      (prev) => ({ ...prev, members: [...prev.members, newMember] }),
      { action: 'MEMBER_CREATED', resource: 'members', entityId: newMember.id, details: `Added member ${newMember.memberCode} (${newMember.fullNameEn})` }
    );
    notify('success', 'Member added.');
    setModalOpen(false);
    setCustomValues({});
  };

  const approvePublicApp = (appId: string) => {
    const app = applications.find((a) => a.id === appId);
    if (!app) return;
    const targetShg = shgs.find((s) => s.id === app.shgId) || shgs[0];
    if (app.applicationType === 'member_registration' && targetShg) {
      const code = `M-${Date.now().toString().slice(-4)}`;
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
        mobile: app.mobile,
        email: app.email,
        address: String(app.payload.village || ''),
        aadhaarMasked: 'XXXX-XXXX-0000',
        roleInShg: 'member',
        joinDate: new Date().toISOString().slice(0, 10),
        portalAccessEnabled: true,
        openingSavingsPaise: 0,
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

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('nav.members')}
        subtitle={`Plan usage: ${limit.current} / ${limit.max} members`}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => exportToCsv('members.csv', ['Code', 'Name EN', 'Name MR', 'Mobile', 'Role', 'Status'], members.map((m) => [m.memberCode, m.fullNameEn, m.fullNameMr, m.mobile, m.roleInShg, m.status]))}>
              <Download className="w-3.5 h-3.5" /> {t('app.exportCsv')}
            </Button>
            {createPerm.allowed && (
              <Button size="sm" onClick={() => setModalOpen(true)} disabled={!limit.allowed}>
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
          { id: 'applications', label: 'Pending Applications / Requests', count: applications.filter((a) => a.status === 'submitted' || a.status === 'under_review').length },
        ]}
      />

      {activeTab === 'directory' ? (
        <Card>
          <DataTable
            data={members}
            columns={columns}
            toolbarExtra={
              <select className="text-xs rounded-lg border border-surface-border px-2.5 py-1.5 bg-white" value={shgFilter} onChange={(e) => setShgFilter(e.target.value)}>
                <option value="">All SHGs</option>
                {shgs.map((s) => <option key={s.id} value={s.id}>{language === 'mr' ? s.nameMr : s.nameEn}</option>)}
              </select>
            }
          />
        </Card>
      ) : (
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

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Add SHG Member (सदस्य नोंदणी)" size="lg">
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="SHG" required>
              <select className={inputCls} value={form.shgId || shgs[0]?.id || ''} onChange={(e) => setForm({ ...form, shgId: e.target.value })}>
                {shgs.map((s) => <option key={s.id} value={s.id}>{language === 'mr' ? s.nameMr : s.nameEn}</option>)}
              </select>
            </FormField>
            <FormField label="Member Code (Org Unique)" required><input className={inputCls} value={form.memberCode} onChange={(e) => setForm({ ...form, memberCode: e.target.value })} placeholder="M-101-99" required /></FormField>
            <FormField label="Full Name (English)" required><input className={inputCls} value={form.fullNameEn} onChange={(e) => setForm({ ...form, fullNameEn: e.target.value })} required /></FormField>
            <FormField label="Full Name (मराठी)"><input className={inputCls} value={form.fullNameMr} onChange={(e) => setForm({ ...form, fullNameMr: e.target.value })} /></FormField>
            <FormField label="Mobile" required><input className={inputCls} value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} required /></FormField>
            <FormField label="Role in SHG">
              <select className={inputCls} value={form.roleInShg} onChange={(e) => setForm({ ...form, roleInShg: e.target.value as Member['roleInShg'] })}>
                <option value="member">Member</option>
                <option value="president">President</option>
                <option value="secretary">Secretary</option>
                <option value="treasurer">Treasurer</option>
              </select>
            </FormField>
            <FormField label="Opening Savings (₹)"><input type="number" className={inputCls} value={form.openingSavings} onChange={(e) => setForm({ ...form, openingSavings: e.target.value })} /></FormField>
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
    </div>
  );
};
