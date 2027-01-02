import React, { useEffect, useMemo, useState } from 'react';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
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
import { canAccessCluster, canAccessScopeRecord, isOrgWideScope } from '../../domain/rbac';
import { evaluateExportAccess } from '../../domain/entitlements';
import { exportToCsv as rawExportToCsv, exportToExcel as rawExportToExcel } from '../../services/exportUtils';
import type { Cluster, Member, Shg } from '../../domain/types';

// ============================================================
// 1. Organization Profile Page
// ============================================================
export const OrganizationProfilePage: React.FC = () => {
  const { currentOrg, mutateDb, notify, can, entitlementCtx, language } = useApp();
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
          <FormField label={i18n.t('ui.organizationNameEn')} required>
            <input className={inputCls} disabled={!editPerm.allowed} value={form.nameEn} onChange={(e) => setForm({ ...form, nameEn: e.target.value })} />
          </FormField>
          <FormField label={i18n.t('ui.organizationNameMarathi')} required>
            <input className={inputCls} disabled={!editPerm.allowed} value={form.nameMr} onChange={(e) => setForm({ ...form, nameMr: e.target.value })} />
          </FormField>
          <FormField label={i18n.t('ui.registrationNumber')}>
            <input className={inputCls} disabled={!editPerm.allowed} value={form.registrationNumber || ''} onChange={(e) => setForm({ ...form, registrationNumber: e.target.value })} />
          </FormField>
          <FormField label={i18n.t('ui.contactPerson')}>
            <input className={inputCls} disabled={!editPerm.allowed} value={form.contactPerson} onChange={(e) => setForm({ ...form, contactPerson: e.target.value })} />
          </FormField>
          <FormField label={i18n.t('ui.mobile')}>
            <input className={inputCls} disabled={!editPerm.allowed} value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} />
          </FormField>
          <FormField label={i18n.t('ui.email')}>
            <input className={inputCls} disabled={!editPerm.allowed} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </FormField>
          <FormField label={i18n.t('ui.district')} required>
            <input className={inputCls} disabled={!editPerm.allowed} value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} />
          </FormField>
          <FormField label={i18n.t('ui.pinCode')} required>
            <input className={inputCls} disabled={!editPerm.allowed} value={form.pinCode} onChange={(e) => setForm({ ...form, pinCode: e.target.value })} placeholder="411001" />
          </FormField>
          <FormField label={i18n.t('ui.defaultLanguage')}>
            <select className={inputCls} disabled={!editPerm.allowed} value={form.defaultLanguage} onChange={(e) => setForm({ ...form, defaultLanguage: e.target.value as 'en' | 'mr' })}>
              <option value="en">English</option>
              <option value="mr">Marathi (मराठी)</option>
            </select>
          </FormField>
        </div>
        <div className="mt-4">
          <FormField label={i18n.t('ui.address')}>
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
                if (!form.nameEn.trim() || !form.nameMr.trim()) { notify('error', i18n.t('ui.organizationNameEnglishAndMarathiIsRequired')); return; }
                if (!form.district.trim()) { notify('error', i18n.t('ui.districtIsRequired')); return; }
                if (!isValidMobile(form.mobile)) { notify('error', i18n.t('ui.mobileMustBeAValid10DigitNumber')); return; }
                if (!isValidEmail(form.email)) { notify('error', i18n.t('ui.enterAValidEmailAddress')); return; }
                if (!isValidPinCode(form.pinCode)) { notify('error', i18n.t('ui.pinCodeMustBeExactly6Digits')); return; }
                mutateDb(
                  (prev) => ({
                    ...prev,
                    organizations: prev.organizations.map((o) =>
                      o.id === currentOrg.id ? { ...form, updatedAt: new Date().toISOString() } : o
                    ),
                  }),
                  { action: 'ORG_UPDATED', resource: 'organization', entityId: currentOrg.id, details: `Updated organization profile` }
                );
                notify('success', i18n.t('ui.organizationProfileSaved'));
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
  const { db, currentOrg, currentMembership, session, can, entitlementCtx, checkLimit, mutateDb, notify, language } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('clusters', 'view');
  const createPerm = can('clusters', 'create');
  const editPerm = can('clusters', 'edit');
  const exportToCsv: typeof rawExportToCsv = (...args) => {
    const decision = evaluateExportAccess(entitlementCtx, can('clusters', 'export').allowed); if (!decision.allowed) { notify('error', decision.reason || i18n.t('ui.exportIsNotAvailable')); return; }
    rawExportToCsv(...args);
  };
  const exportToExcel: typeof rawExportToExcel = (...args) => {
    const decision = evaluateExportAccess(entitlementCtx, can('clusters', 'export').allowed); if (!decision.allowed) { notify('error', decision.reason || i18n.t('ui.exportIsNotAvailable')); return; }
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
      (c) =>
        c.organizationId === currentOrg.id &&
        canAccessCluster(viewPerm.scope, currentMembership, c.id, { shgs: db.shgs, members: db.members })
    );
  }, [db.clusters, db.shgs, db.members, currentOrg, viewPerm.scope, currentMembership]);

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
    { accessorKey: 'code', header: i18n.t('ui.clusterId'), cell: ({ row }) => <span className="font-mono text-xs font-semibold text-navy-800">{row.original.code}</span> },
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
    { accessorKey: 'block', header: i18n.t('ui.blockDistrict'), cell: ({ row }) => `${row.original.block}, ${row.original.district}` },
    { accessorKey: 'coordinatorName', header: i18n.t('ui.coordinator'), cell: ({ row }) => <div><p>{row.original.coordinatorName}</p><p className="text-[11px] text-slate-500">{row.original.coordinatorMobile}</p></div> },
    {
      header: i18n.t('ui.shgs'),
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
      notify('error', i18n.t('ui.clusterIdAndClusterNameAreRequired'));
      return;
    }
    if (!form.block.trim() || !form.district.trim()) {
      notify('error', i18n.t('ui.blockAndDistrictAreRequired'));
      return;
    }
    if (form.coordinatorMobile.trim() && !isValidMobile(form.coordinatorMobile)) {
      notify('error', i18n.t('ui.coordinatorMobileMustBeAValid10DigitNumber'));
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
      notify('error', i18n.t('ui.clusterNamedExists', { name: form.nameEn.trim() }));
      return;
    }

    if (isDuplicateClusterCode(currentOrg.id, finalCode, db.clusters, editingCluster?.id)) {
      notify('error', i18n.t('ui.duplicateClusterId', { code: finalCode }));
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
      notify('success', i18n.t('ui.clusterUpdated'));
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
    notify('success', i18n.t('ui.clusterCreatedSuccessfully'));
    setModalOpen(false);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('nav.clusters')}
        subtitle={isOrgWideScope(viewPerm.scope) ? i18n.t('ui.planUsageClusters', { current: limit.current, max: limit.max }) : i18n.t('ui.clustersInScope', { count: clusters.length })}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                exportToCsv(
                  'clusters.csv',
                  [i18n.t('ui.code'), i18n.t('ui.nameEn9aa1'), i18n.t('ui.nameMrd37c'), i18n.t('ui.block'), i18n.t('ui.district'), i18n.t('ui.coordinator'), i18n.t('ui.mobile'), i18n.t('app.status')],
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
                  [i18n.t('ui.code'), i18n.t('ui.nameEn9aa1'), i18n.t('ui.nameMrd37c'), i18n.t('ui.block'), i18n.t('ui.district'), i18n.t('ui.coordinator'), i18n.t('ui.mobile'), i18n.t('app.status')],
                  clusters.map((c) => [c.code, c.nameEn, c.nameMr, c.block, c.district, c.coordinatorName, c.coordinatorMobile, c.status])
                )
              }
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
            </Button>
            {createPerm.allowed && (
              <Button size="sm" onClick={openCreateModal} disabled={!limit.allowed}>
                <Plus className="w-3.5 h-3.5" /> {i18n.t('ui.addCluster')} </Button>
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
        title={editingCluster ? i18n.t('ui.editClusterCode', { code: editingCluster.code }) : i18n.t('ui.createCluster')}
      >
        <form onSubmit={handleSave} className="space-y-3" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField
              label={i18n.t('ui.clusterIdCode')} required
              hint={
                editingCluster
                  ? i18n.t('ui.systemIdsRemainImmutableWhenNamesChangeUnlesd459a6') : i18n.t('ui.autoGeneratedWithinOrganization')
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
                    title={i18n.t('ui.manualOverrideAudited')}>
                    <Lock className="w-3.5 h-3.5" />
                  </Button>
                )}
              </div>
            </FormField>
            <FormField label={i18n.t('ui.block')}><input className={inputCls} value={form.block} onChange={(e) => setForm({ ...form, block: e.target.value })} required /></FormField>
            <FormField label={i18n.t('ui.clusterNameEnglish')} required><input className={inputCls} value={form.nameEn} onChange={(e) => setForm({ ...form, nameEn: e.target.value })} required /></FormField>
            <FormField label={i18n.t('ui.clusterNamed242')}><input className={inputCls} value={form.nameMr} onChange={(e) => setForm({ ...form, nameMr: e.target.value })} /></FormField>
            <FormField label={i18n.t('ui.district')}><input className={inputCls} value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} required /></FormField>
            <FormField label={i18n.t('app.status')}>
              <select className={inputCls} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as Cluster['status'] })}>
                <option value="active">{i18n.t('app.active')}</option>
                <option value="inactive">{i18n.t('app.inactive')}</option>
              </select>
            </FormField>
            <FormField label={i18n.t('ui.coordinatorName')}><input className={inputCls} value={form.coordinatorName} onChange={(e) => setForm({ ...form, coordinatorName: e.target.value })} /></FormField>
            <FormField label={i18n.t('ui.coordinatorMobile')}><input className={inputCls} value={form.coordinatorMobile} onChange={(e) => setForm({ ...form, coordinatorMobile: e.target.value })} /></FormField>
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
  const { db, currentOrg, currentMembership, session, can, entitlementCtx, checkLimit, mutateDb, notify, language } = useApp();
  const { t } = useTranslation();
  const viewPerm = can('shgs', 'view');
  const createPerm = can('shgs', 'create');
  const exportToCsv: typeof rawExportToCsv = (...args) => {
    const decision = evaluateExportAccess(entitlementCtx, can('shgs', 'export').allowed); if (!decision.allowed) { notify('error', decision.reason || i18n.t('ui.exportIsNotAvailable')); return; }
    rawExportToCsv(...args);
  };
  const exportToExcel: typeof rawExportToExcel = (...args) => {
    const decision = evaluateExportAccess(entitlementCtx, can('shgs', 'export').allowed); if (!decision.allowed) { notify('error', decision.reason || i18n.t('ui.exportIsNotAvailable')); return; }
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

  // Cluster filter/create dropdowns: scoped users only see own clusters.
  const clusters = useMemo(
    () =>
      currentOrg
        ? db.clusters.filter(
            (c) =>
              c.organizationId === currentOrg.id &&
              canAccessCluster(viewPerm.scope, currentMembership, c.id, { shgs: db.shgs, members: db.members })
          )
        : [],
    [db.clusters, db.shgs, db.members, currentOrg, viewPerm.scope, currentMembership]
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
    { accessorKey: 'code', header: i18n.t('ui.shgId'), cell: ({ row }) => <span className="font-mono text-xs font-semibold text-navy-800">{row.original.code}</span> },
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
      header: i18n.t('ui.cluster'),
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
    { header: i18n.t('ui.bankDetails'), cell: ({ row }) => row.original.bankName ? <div className="text-[11px]"><p className="font-medium text-navy-800">{row.original.bankName}</p><p className="font-mono text-slate-500">{maskAccountNumber(row.original.bankAccountNumber) || '—'}</p></div> : '—' },
    { header: i18n.t('ui.monthlySavings'), cell: ({ row }) => <span className="tabular-nums font-medium">{formatCurrency(row.original.monthlySavingsAmountPaise, language)}</span> },
    { header: i18n.t('dataSafety.members'), cell: ({ row }) => <Badge tone="navy">{db.members.filter((m) => m.shgId === row.original.id).length}</Badge> },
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
      notify('error', i18n.t('ui.shgMustBelongToAValidActiveCluster'));
      return;
    }

    const finalCode = form.code.trim().toUpperCase();
    if (!finalCode || !form.nameEn.trim()) {
      notify('error', i18n.t('ui.shgIdAndShgNameAreRequired'));
      return;
    }
    if (!form.village.trim()) {
      notify('error', i18n.t('ui.villageWardIsRequired'));
      return;
    }
    if (!form.formationDate) {
      notify('error', i18n.t('ui.shgCommencingDateIsRequired'));
      return;
    }
    const savingsError = validatePositiveAmount(form.monthlySavings, i18n.t('ui.labelMonthlySavingsPerMember'));
    if (savingsError) {
      notify('error', savingsError);
      return;
    }
    const rateError = validatePercentRange(form.interestRate, i18n.t('ui.labelDefaultLoanInterestRate'), 0, 60);
    if (rateError) {
      notify('error', rateError);
      return;
    }
    if (form.ifscCode.trim() && !isValidIfsc(form.ifscCode)) {
      notify('error', i18n.t('ui.ifscCodeMustMatchTheFormatAbcd01234564Letter8c0626'));
      return;
    }
    const bankDigits = form.bankAccountNumber.replace(/[\s-]/g, '');
    if (bankDigits && !/^\d{9,18}$/.test(bankDigits)) {
      notify('error', i18n.t('ui.bankAccountNumberMustBe9To18Digits'));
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
      notify('error', i18n.t('ui.shgNamedExists', { name: form.nameEn.trim() }));
      return;
    }

    if (isDuplicateShgCode(currentOrg.id, finalCode, db.shgs, editingShg?.id)) {
      notify('error', i18n.t('ui.duplicateShgId', { code: finalCode }));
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
      notify('success', i18n.t('ui.shgUpdatedSuccessfully'));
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
    notify('success', i18n.t('ui.shgRegistered', { code: newShg.code }));
    setModalOpen(false);
    setCustomValues({});
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('nav.shgs')}
        subtitle={isOrgWideScope(viewPerm.scope) ? i18n.t('ui.planUsageShgs', { current: limit.current, max: limit.max }) : i18n.t('ui.shgsInScope', { count: shgs.length })}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                exportToCsv(
                  'shgs.csv',
                  [i18n.t('ui.shgId'), i18n.t('ui.nameEn9aa1'), i18n.t('ui.nameMrd37c'), i18n.t('ui.cluster'), i18n.t('ui.commencingDate'), i18n.t('ui.village'), i18n.t('ui.address'), i18n.t('finance.bank'), i18n.t('ui.accountNo'), i18n.t('ui.monthlySavingsInr'), i18n.t('ui.rate5985'), i18n.t('app.status')],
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
                  [i18n.t('ui.shgId'), i18n.t('ui.nameEn9aa1'), i18n.t('ui.nameMrd37c'), i18n.t('ui.cluster'), i18n.t('ui.commencingDate'), i18n.t('ui.village'), i18n.t('finance.bank'), i18n.t('ui.accountNo'), i18n.t('ui.monthlySavingsInr'), i18n.t('app.status')],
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
                <Plus className="w-3.5 h-3.5" /> {i18n.t('ui.registerShg')} </Button>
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
              <option value="">{i18n.t('ui.allClusters')}</option>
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
        title={editingShg ? i18n.t('ui.editShgCode', { code: editingShg.code }) : i18n.t('ui.shgRegistration')}
        subtitle={editingShg ? i18n.t('ui.renamingAnShgNeverAltersItsExistingSystemId') : i18n.t('ui.generatesUniqueOrganizationScopedShgIdAutomatically')}
        size="lg"
      >
        <form onSubmit={handleSave} className="space-y-3" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label={i18n.t('ui.clusterSelection')} required>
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
              label={i18n.t('ui.shgIdCode')} required
              hint={manualOverride ? i18n.t('ui.manualOverrideEnabledAudited') : i18n.t('ui.autoGeneratedFromClusterIdName')}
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
                    title={i18n.t('ui.regenerateId')}>
                    <RefreshCw className="w-3.5 h-3.5" />
                  </Button>
                )}
                {allowManualOverride && (
                  <Button
                    type="button"
                    size="sm"
                    variant={manualOverride ? 'secondary' : 'outline'}
                    onClick={() => setManualOverride((v) => !v)}
                    title={i18n.t('ui.manualOverrideAuthorizedRolesOnly')}>
                    <Lock className="w-3.5 h-3.5" />
                  </Button>
                )}
              </div>
            </FormField>
            <FormField label={i18n.t('ui.shgNameEnglish')} required>
              <input
                className={inputCls}
                value={form.nameEn}
                onChange={(e) => regeneratePreviewCode(form.clusterId, e.target.value)}
                placeholder="e.g. Jijau Mahila Bachat Gat"
                required
              />
            </FormField>
            <FormField label={i18n.t('ui.shgNamebca7')}>
              <input className={inputCls} value={form.nameMr} onChange={(e) => setForm({ ...form, nameMr: e.target.value })} placeholder="उदा. जिजाऊ महिला बचत गट" />
            </FormField>
            <FormField label={i18n.t('ui.shgCommencingDate')} required>
              <input type="date" className={inputCls} value={form.formationDate} onChange={(e) => setForm({ ...form, formationDate: e.target.value })} required />
            </FormField>
            <FormField label={i18n.t('ui.monthlySavingsPerMember')} required>
              <input type="number" className={inputCls} value={form.monthlySavings} onChange={(e) => setForm({ ...form, monthlySavings: e.target.value })} required />
            </FormField>
            <FormField label={i18n.t('ui.villageWard')} required>
              <input className={inputCls} value={form.village} onChange={(e) => setForm({ ...form, village: e.target.value })} required />
            </FormField>
            <FormField label={i18n.t('ui.address')}>
              <input className={inputCls} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder={i18n.t('ui.streetWardLandmark')}/>
            </FormField>
            <FormField label={i18n.t('ui.bankName')}>
              <input className={inputCls} value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} />
            </FormField>
            <FormField label={i18n.t('ui.bankBranch')}>
              <input className={inputCls} value={form.bankBranch} onChange={(e) => setForm({ ...form, bankBranch: e.target.value })} />
            </FormField>
            <FormField label={i18n.t('ui.bankAccountNumber')}>
              <input className={inputCls} value={form.bankAccountNumber} onChange={(e) => setForm({ ...form, bankAccountNumber: e.target.value })} />
            </FormField>
            <FormField label={i18n.t('ui.ifscCode')}>
              <input className={inputCls} value={form.ifscCode} onChange={(e) => setForm({ ...form, ifscCode: e.target.value })} />
            </FormField>
            <FormField label={i18n.t('ui.meetingDay')}>
              <input className={inputCls} value={form.meetingDay} onChange={(e) => setForm({ ...form, meetingDay: e.target.value })} />
            </FormField>
            <FormField label={i18n.t('app.status')}>
              <select className={inputCls} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as Shg['status'] })}>
                <option value="active">{i18n.t('app.active')}</option>
                <option value="inactive">{i18n.t('app.inactive')}</option>
                <option value="dormant">{i18n.t('ui.dormant')}</option>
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
              <div><span className="text-slate-500 block">{i18n.t('ui.shgNameEn')}</span><strong className="text-navy-900">{viewShg.nameEn}</strong></div>
              <div><span className="text-slate-500 block">{i18n.t('ui.shgNameMr')}</span><strong className="text-navy-900">{viewShg.nameMr}</strong></div>
              <div><span className="text-slate-500 block">{i18n.t('ui.commencingDate')}</span><strong>{formatDate(viewShg.formationDate, language)}</strong></div>
              <div><span className="text-slate-500 block">{i18n.t('ui.villageWard')}</span><strong>{viewShg.village}</strong></div>
              <div><span className="text-slate-500 block">{i18n.t('ui.address')}</span><strong>{viewShg.address || '—'}</strong></div>
              <div><span className="text-slate-500 block">{i18n.t('ui.monthlySavings')}</span><strong>{formatCurrency(viewShg.monthlySavingsAmountPaise, language)}</strong></div>
              <div><span className="text-slate-500 block">{i18n.t('ui.bankName')}</span><strong>{viewShg.bankName || '—'}</strong></div>
              <div><span className="text-slate-500 block">{i18n.t('ui.accountNumber')}</span><strong className="font-mono">{maskAccountNumber(viewShg.bankAccountNumber) || '—'}</strong></div>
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
  const { db, currentOrg, currentMembership, session, can, entitlementCtx, checkLimit, mutateDb, guardedMutateDb, notify, language, currentUser } = useApp();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const viewPerm = can('members', 'view');
  const createPerm = can('members', 'create');
  const exportToCsv: typeof rawExportToCsv = (...args) => {
    const decision = evaluateExportAccess(entitlementCtx, can('members', 'export').allowed); if (!decision.allowed) { notify('error', decision.reason || i18n.t('ui.exportIsNotAvailable')); return; }
    rawExportToCsv(...args);
  };
  const exportToExcel: typeof rawExportToExcel = (...args) => {
    const decision = evaluateExportAccess(entitlementCtx, can('members', 'export').allowed); if (!decision.allowed) { notify('error', decision.reason || i18n.t('ui.exportIsNotAvailable')); return; }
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

  // SHG filter/register/create dropdowns: scoped users only see own SHGs.
  const shgs = useMemo(
    () =>
      currentOrg
        ? db.shgs.filter(
            (s) =>
              s.organizationId === currentOrg.id &&
              canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: s.clusterId, shgId: s.id })
          )
        : [],
    [db.shgs, currentOrg, viewPerm.scope, currentMembership]
  );
  const members = useMemo(() => {
    if (!currentOrg) return [];
    return db.members.filter(
      (m) =>
        m.organizationId === currentOrg.id &&
        canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: m.clusterId, shgId: m.shgId, memberId: m.id }) &&
        (!shgFilter || m.shgId === shgFilter)
    );
  }, [db.members, currentOrg, viewPerm.scope, currentMembership, shgFilter]);

  // Pending applications: scoped users only see applications in
  // their cluster/SHG (or their own member requests).
  const applications = useMemo(
    () =>
      currentOrg
        ? db.applications.filter(
            (a) =>
              a.organizationId === currentOrg.id &&
              canAccessScopeRecord(
                viewPerm.scope,
                currentMembership,
                { clusterId: a.clusterId, shgId: a.shgId, memberId: a.memberId },
                { shgs: db.shgs, members: db.members }
              )
          )
        : [],
    [db.applications, db.shgs, db.members, currentOrg, viewPerm.scope, currentMembership]
  );

  if (!currentOrg || !viewPerm.allowed) return <AccessRestricted reason={viewPerm.reason} />;

  const limit = checkLimit('maxMembers', db.members.filter((m) => m.organizationId === currentOrg.id).length);
  const selectedRegisterShgId = registerShgId || shgFilter || shgs[0]?.id || '';
  const selectedRegisterShg = shgs.find((s) => s.id === selectedRegisterShgId);
  const registerMembers = db.members.filter(
    (m) =>
      m.organizationId === currentOrg.id &&
      m.shgId === selectedRegisterShgId &&
      canAccessScopeRecord(viewPerm.scope, currentMembership, { clusterId: m.clusterId, shgId: m.shgId, memberId: m.id })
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
    notify('success', i18n.t('ui.memberValidated', { code: m.memberCode }));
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
    notify('info', i18n.t('ui.memberMarkedStatus', { code: m.memberCode, status: i18n.t(`status.${nextStatus}`, nextStatus) }));
  };

  const columns: ColumnDef<Member, unknown>[] = [
    { header: '#', cell: ({ row }) => <span className="text-slate-400 tabular-nums">{row.index + 1}</span> },
    { accessorKey: 'memberCode', header: i18n.t('ui.memberId'), cell: ({ row }) => <span className="font-mono text-xs font-semibold text-navy-800">{row.original.memberCode}</span> },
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
    { accessorKey: 'address', header: i18n.t('ui.address'), cell: ({ row }) => <span className="text-xs max-w-[160px] truncate block">{row.original.address || '—'}</span> },
    { accessorKey: 'mobile', header: i18n.t('ui.mobile') },
    { header: i18n.t('ui.joinDate'), cell: ({ row }) => formatDate(row.original.joinDate, language) },
    {
      header: i18n.t('ui.role'),
      cell: ({ row }) => <Badge tone={row.original.roleInShg === 'member' ? 'slate' : 'navy'}>{row.original.roleInShg}</Badge>,
    },
    {
      accessorKey: 'status',
      header: t('app.status'),
      cell: ({ row }) => (
        <div className="flex items-center gap-1">
          <StatusBadge status={row.original.status} />
          {row.original.validated && (
            <span title={i18n.t('ui.validatedBy', { name: row.original.validatedByName || i18n.t('ui.admin') })}>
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
                <Button size="sm" variant="ghost" onClick={() => validateMember(row.original)} title={i18n.t('ui.validateMember')}>
                  <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => toggleMemberStatus(row.original)} title={row.original.status === 'active' ? i18n.t('ui.deactivate') : i18n.t('ui.activate')}>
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
      notify('error', i18n.t('ui.selectAnShgForTheMember'));
      return;
    }
    if (!form.fullNameEn.trim()) {
      notify('error', i18n.t('ui.memberNameIsRequired'));
      return;
    }
    if (!form.memberCode.trim()) {
      notify('error', i18n.t('ui.memberIdIsRequired'));
      return;
    }
    if (!isValidMobile(form.mobile)) {
      notify('error', i18n.t('ui.memberMobileMustBeAValid10DigitNumber'));
      return;
    }
    const mobile = normalizeMobile(form.mobile);
    const duplicateMobile = db.members.find(
      (m) => m.organizationId === currentOrg.id && m.id !== editingMember?.id && normalizeMobile(m.mobile) === mobile
    );
    if (duplicateMobile) {
      notify('error', i18n.t('ui.mobileAlreadyRegistered', { mobile, code: duplicateMobile.memberCode, name: duplicateMobile.fullNameEn }));
      return;
    }
    if (!form.joinDate) {
      notify('error', i18n.t('ui.joiningDateIsRequired'));
      return;
    }
    const openingError = validateNonNegativeAmount(form.openingSavings, i18n.t('ui.labelOpeningSavings'));
    if (openingError) {
      notify('error', openingError);
      return;
    }
    if (targetShg.status !== 'active' && !editingMember) {
      notify('error', i18n.t('ui.memberMustBelongToAnActiveShg'));
      return;
    }
    const finalCode = form.memberCode.trim().toUpperCase();
    if (isDuplicateMemberCode(currentOrg.id, finalCode, db.members, editingMember?.id)) {
      notify('error', i18n.t('ui.duplicateMemberCode', { code: finalCode }));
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
      notify('success', i18n.t('ui.memberDetailsUpdated'));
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
    notify('success', i18n.t('ui.memberAdded', { code: newMember.memberCode }));
    setModalOpen(false);
    setCustomValues({});
  };

  // Member-registration applications are decided here with the same
  // real effect as the Governance Approvals queue (create the member,
  // idempotently). Every other type (SHG registration, loan request,
  // profile update) is decided ONLY in Approvals, where the real
  // effect logic lives — approving them here previously flipped the
  // status with a success toast and did nothing.
  const approvePublicApp = (appId: string) => {
    const app = applications.find((a) => a.id === appId);
    if (!app) return;
    if (app.status === 'approved' || app.status === 'rejected') {
      notify('error', i18n.t('ui.applicationAlreadyStatus', { ref: app.referenceNumber, status: i18n.t(`status.${app.status}`, app.status) }));
      return;
    }
    if (app.applicationType !== 'member_registration') {
      notify(
        'warning',
        `${i18n.t(`enums.${app.applicationType}`, app.applicationType.replace(/_/g, ' '))} applications are decided in the Approvals queue, where approval creates the record. Opening Approvals…`
      );
      navigate('/app/approvals');
      return;
    }
    if (!isValidMobile(app.mobile)) {
      notify('error', i18n.t('ui.cannotApproveMobileInvalid', { mobile: app.mobile }));
      return;
    }
    const dup = db.members.find(
      (m) => m.organizationId === currentOrg.id && normalizeMobile(m.mobile) === normalizeMobile(app.mobile)
    );
    if (dup) {
      notify('error', i18n.t('ui.cannotApproveMobileBelongs', { mobile: normalizeMobile(app.mobile), code: dup.memberCode, name: dup.fullNameEn }));
      return;
    }
    // Target SHG must be inside the approver's scope (shgs is scoped).
    const targetShg =
      shgs.find((shg) => shg.id === app.shgId && shg.status === 'active') ||
      shgs.find((shg) => shg.clusterId === app.clusterId && shg.status === 'active') ||
      (!app.shgId && !app.clusterId ? shgs.find((shg) => shg.status === 'active') : undefined);
    if (!targetShg) {
      notify('error', i18n.t('ui.cannotApproveTheTargetShgIsOutsideYourScopeO1e2193'));
      return;
    }
    const memberLimit = checkLimit('maxMembers', db.members.filter((m) => m.organizationId === currentOrg.id).length);
    if (!memberLimit.allowed) {
      notify('error', i18n.t('ui.cannotApprovePlanMemberLimit', { current: memberLimit.current, max: memberLimit.max }));
      return;
    }
    const code = generateMemberCode(currentOrg, targetShg, db.members);
    const now = new Date().toISOString();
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
      joinDate: now.slice(0, 10),
      portalAccessEnabled: true,
      openingSavingsPaise: 0,
      validated: true,
      validatedAt: now.slice(0, 10),
      validatedByName: currentUser?.name,
      status: 'active',
      createdAt: now,
      updatedAt: now,
      customValues: { sourceApplicationId: app.id },
    };
    const saved = guardedMutateDb(
      'members',
      'approve',
      (prev) => {
        // Idempotent: a decided application or a member already
        // created from it (e.g. via Approvals) never duplicates.
        const current = prev.applications.find((a) => a.id === appId);
        if (!current || current.status === 'approved' || current.status === 'rejected') return prev;
        return {
          ...prev,
          members: prev.members.some((m) => m.customValues?.sourceApplicationId === app.id)
            ? prev.members
            : [...prev.members, mbr],
          applications: prev.applications.map((a) =>
            a.id === appId ? { ...a, status: 'approved' as const, reviewedByName: currentUser?.name, reviewedAt: now } : a
          ),
        };
      },
      { action: 'PUBLIC_MEMBER_APPROVED', resource: 'members', entityId: mbr.id, details: `Approved public application ${app.referenceNumber}; created member ${code}` },
      { targetClusterId: targetShg.clusterId, targetShgId: targetShg.id }
    );
    if (saved) notify('success', i18n.t('ui.applicationApprovedMemberCreated', { code, shg: language === 'mr' ? targetShg.nameMr : targetShg.nameEn }));
  };

  const rejectPublicApp = (appId: string) => {
    const app = applications.find((a) => a.id === appId);
    if (!app) return;
    if (app.applicationType !== 'member_registration') {
      notify('warning', i18n.t('ui.thisApplicationTypeIsDecidedInTheApprovalsQubfe637'));
      navigate('/app/approvals');
      return;
    }
    const saved = guardedMutateDb(
      'members',
      'approve',
      (prev) => ({
        ...prev,
        applications: prev.applications.map((x) =>
          x.id === appId && x.status !== 'approved' && x.status !== 'rejected'
            ? { ...x, status: 'rejected' as const, reviewedByName: currentUser?.name, reviewedAt: new Date().toISOString() }
            : x
        ),
      }),
      { action: 'APPLICATION_REJECTED', resource: 'members', entityId: appId, details: `Rejected member registration ${app.referenceNumber} (${app.applicantName})` }
    );
    if (saved) notify('warning', i18n.t('ui.applicationRejected'));
  };

  // Build rows for SHG Member Register (20-row compact option, expands seamlessly beyond 20)
  const registerRowCount = compact20Mode ? Math.max(20, registerMembers.length) : registerMembers.length;
  const registerRows = Array.from({ length: registerRowCount }, (_, idx) => registerMembers[idx] || null);

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('nav.members')}
        subtitle={isOrgWideScope(viewPerm.scope) ? i18n.t('ui.planUsageMembers', { current: limit.current, max: limit.max }) : i18n.t('ui.membersInScope', { count: members.length })}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                exportToCsv(
                  'members.csv',
                  [i18n.t('ui.srNo'), i18n.t('ui.memberId'), i18n.t('ui.nameEn9aa1'), i18n.t('ui.nameMrd37c'), i18n.t('ui.address'), i18n.t('ui.mobile'), i18n.t('ui.joinDate'), i18n.t('ui.role'), i18n.t('app.status'), i18n.t('ui.validated')],
                  members.map((m, i) => [i + 1, m.memberCode, m.fullNameEn, m.fullNameMr, m.address, m.mobile, m.joinDate, m.roleInShg, m.status, m.validated ? i18n.t('app.yes') : i18n.t('app.no')])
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
                  [i18n.t('ui.srNo'), i18n.t('ui.memberId'), i18n.t('ui.nameEn9aa1'), i18n.t('ui.nameMrd37c'), i18n.t('ui.address'), i18n.t('ui.mobile'), i18n.t('ui.joinDate'), i18n.t('ui.role'), i18n.t('app.status')],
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
                <Plus className="w-3.5 h-3.5" /> {i18n.t('ui.addMember')} </Button>
            )}
          </>
        }
      />

      <Tabs
        activeId={activeTab}
        onChange={setActiveTab}
        tabs={[
          { id: 'directory', label: i18n.t('ui.membersDirectory'), count: members.length },
          { id: 'register', label: language === 'mr' ? 'बचत गट सदस्य नोंदवही (20-सदस्य)' : 'SHG Member Register (20-Member Layout)', count: registerMembers.length },
          { id: 'applications', label: i18n.t('ui.pendingApplicationsRequests'), count: applications.filter((a) => a.status === 'submitted' || a.status === 'under_review').length },
        ]}
      />

      {activeTab === 'directory' && (
        <Card>
          <DataTable
            data={members}
            columns={columns}
            toolbarExtra={
              <select className="text-xs rounded-lg border border-surface-border px-2.5 py-1.5 bg-white" value={shgFilter} onChange={(e) => setShgFilter(e.target.value)}>
                <option value="">{i18n.t('ui.allShgs')}</option>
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
                <Printer className="w-3.5 h-3.5" /> {i18n.t('ui.printRegister')} </Button>
            </div>
          }
        >
          <div className="overflow-x-auto border border-surface-border rounded-lg">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-navy-50 text-navy-900 border-b border-surface-border">
                <tr>
                  <th className="px-2.5 py-2 border-r border-surface-border w-12 text-center">{i18n.t('ui.sr')}</th>
                  <th className="px-2.5 py-2 border-r border-surface-border">{i18n.t('ui.memberId')}</th>
                  <th className="px-2.5 py-2 border-r border-surface-border">{i18n.t('ui.memberNameEn')}</th>
                  <th className="px-2.5 py-2 border-r border-surface-border">{i18n.t('ui.address')}</th>
                  <th className="px-2.5 py-2 border-r border-surface-border">{i18n.t('ui.mobile')}</th>
                  <th className="px-2.5 py-2 border-r border-surface-border">{i18n.t('ui.joiningDate')}</th>
                  <th className="px-2.5 py-2 border-r border-surface-border">{i18n.t('ui.role')}</th>
                  <th className="px-2.5 py-2 border-r border-surface-border">{i18n.t('app.status')}</th>
                  <th className="px-2.5 py-2 text-center no-print">{i18n.t('app.actions')}</th>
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
                        <span className="text-slate-300 italic">{i18n.t('ui.vacantRegisterSlot')}</span>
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
                          <button type="button" onClick={() => setViewingMember(m)} className="text-navy-700 hover:underline text-[11px]">{i18n.t('app.view')}</button>
                          {editPerm.allowed && <button type="button" onClick={() => openEditModal(m)} className="text-navy-700 hover:underline text-[11px]">{i18n.t('app.edit')}</button>}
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
        <Card title={i18n.t('ui.publicMemberPortalApplications')}>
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
                      <Badge tone="blue">{i18n.t(`enums.${a.applicationType}`, a.applicationType.replace(/_/g, ' '))}</Badge>
                      <StatusBadge status={a.status} />
                    </div>
                    <p className="text-xs text-slate-500 mt-1">{a.mobile} • Submitted {formatDate(a.submittedAt, language)}</p>
                  </div>
                  {(a.status === 'submitted' || a.status === 'under_review') && approvePerm.allowed && (
                    a.applicationType === 'member_registration' ? (
                      <div className="flex items-center gap-2">
                        <Button size="sm" variant="success" onClick={() => approvePublicApp(a.id)}>
                          <CheckCircle2 className="w-3.5 h-3.5" /> {t('app.approve')}
                        </Button>
                        <Button size="sm" variant="danger" onClick={() => rejectPublicApp(a.id)}>
                          <XCircle className="w-3.5 h-3.5" /> {t('app.reject')}
                        </Button>
                      </div>
                    ) : (
                      <Button size="sm" variant="outline" onClick={() => navigate('/app/approvals')}>{i18n.t('ui.decideInApprovalsQueue')} </Button>
                    )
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
        title={editingMember ? i18n.t('ui.editMemberCode', { code: editingMember.memberCode }) : i18n.t('ui.addShgMember')}
        subtitle={editingMember ? i18n.t('ui.memberIdStaysLockedWhenNameChangesUnlessOver8309f2') : i18n.t('ui.autoGeneratesUniqueOrgScopedMemberCode')}
        size="lg"
      >
        <form onSubmit={handleSave} className="space-y-3" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label={i18n.t('ui.shg')} required>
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
            <FormField label={i18n.t('ui.memberIdCode')} required>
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
                    title={i18n.t('ui.manualOverrideAudited')}>
                    <Lock className="w-3.5 h-3.5" />
                  </Button>
                )}
              </div>
            </FormField>
            <FormField label={i18n.t('ui.memberNameEnglish')} required><input className={inputCls} value={form.fullNameEn} onChange={(e) => setForm({ ...form, fullNameEn: e.target.value })} required /></FormField>
            <FormField label={i18n.t('ui.memberName')}><input className={inputCls} value={form.fullNameMr} onChange={(e) => setForm({ ...form, fullNameMr: e.target.value })} /></FormField>
            <FormField label={i18n.t('ui.mobileNumber')} required><input className={inputCls} value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} required /></FormField>
            <FormField label={i18n.t('ui.joiningDate')} required><input type="date" className={inputCls} value={form.joinDate} onChange={(e) => setForm({ ...form, joinDate: e.target.value })} required /></FormField>
            <FormField label={i18n.t('ui.roleInShg')}>
              <select className={inputCls} value={form.roleInShg} onChange={(e) => setForm({ ...form, roleInShg: e.target.value as Member['roleInShg'] })}>
                <option value="member">{i18n.t('ui.member')}</option>
                <option value="president">{i18n.t('ui.president')}</option>
                <option value="secretary">{i18n.t('ui.secretary')}</option>
                <option value="treasurer">{i18n.t('ui.treasurer')}</option>
              </select>
            </FormField>
            <FormField label={i18n.t('app.status')}>
              <select className={inputCls} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as Member['status'] })}>
                <option value="active">{i18n.t('app.active')}</option>
                <option value="inactive">{i18n.t('app.inactive')}</option>
                <option value="exited">{i18n.t('status.exited')}</option>
              </select>
            </FormField>
            {!editingMember && (
              <FormField label={i18n.t('ui.openingSavings')}><input type="number" className={inputCls} value={form.openingSavings} onChange={(e) => setForm({ ...form, openingSavings: e.target.value })} /></FormField>
            )}
            <FormField label={i18n.t('ui.address')}><input className={inputCls} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></FormField>
          </div>
          <label className="flex items-center gap-2 text-xs text-navy-800">
            <input type="checkbox" checked={form.portalAccessEnabled} onChange={(e) => setForm({ ...form, portalAccessEnabled: e.target.checked })} />
            <span>{i18n.t('ui.enableMemberSelfServicePortalAccess')}</span>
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
                <div><span className="text-slate-500 block">{i18n.t('ui.nameEn')}</span><strong className="text-navy-900">{viewingMember.fullNameEn}</strong></div>
                <div><span className="text-slate-500 block">{i18n.t('ui.nameMr')}</span><strong className="text-navy-900">{viewingMember.fullNameMr}</strong></div>
                <div><span className="text-slate-500 block">{i18n.t('ui.shg')}</span><strong>{shg ? `${shg.code} (${shg.nameEn})` : '—'}</strong></div>
                <div><span className="text-slate-500 block">{i18n.t('ui.mobile')}</span><strong>{viewingMember.mobile}</strong></div>
                <div><span className="text-slate-500 block">{i18n.t('ui.joiningDate')}</span><strong>{formatDate(viewingMember.joinDate, language)}</strong></div>
                <div><span className="text-slate-500 block">{i18n.t('ui.roleStatus')}</span><strong className="capitalize">{viewingMember.roleInShg} ({viewingMember.status})</strong></div>
                <div><span className="text-slate-500 block">{i18n.t('ui.address')}</span><strong>{viewingMember.address || '—'}</strong></div>
                <div><span className="text-slate-500 block">{i18n.t('ui.kycMasked')}</span><strong className="font-mono">{viewPerm.canViewSensitiveFields ? viewingMember.aadhaarMasked : 'XXXX-XXXX-****'}</strong></div>
                <div><span className="text-slate-500 block">{i18n.t('ui.validated')}</span><strong>{viewingMember.validated ? `Yes (${viewingMember.validatedByName || 'Admin'})` : 'Pending'}</strong></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                  <span className="text-emerald-700 block">{i18n.t('member.mySavingsBalance')}</span>
                  <strong className="text-base text-emerald-900 tabular-nums">{formatCurrency(totalSav, language)}</strong>
                </div>
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
                  <span className="text-amber-700 block">{i18n.t('ui.activeLoanOutstanding')}</span>
                  <strong className="text-base text-amber-900 tabular-nums">{formatCurrency(mLoans.filter((l) => l.status === 'active').reduce((a, b) => a + b.outstandingPrincipalPaise, 0), language)}</strong>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                {editPerm.allowed && !viewingMember.validated && (
                  <Button size="sm" variant="success" onClick={() => { validateMember(viewingMember); setViewingMember(null); }}>
                    <UserCheck className="w-3.5 h-3.5" /> {i18n.t('ui.validateMember')} </Button>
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
