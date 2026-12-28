import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Building2, CheckCircle2, FileSearch, ShieldCheck, Upload, Users } from 'lucide-react';
import { useApp } from '../../services/appContext';
import { Badge, Button, Card, FormField, StatusBadge, inputCls } from '../../components/ui';
import { formatDate, uid } from '../../domain/money';
import type { Organization } from '../../domain/types';

export const PublicPortalHome: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <div className="space-y-6">
      <div className="text-center max-w-2xl mx-auto">
        <Badge tone="navy">No Login Required</Badge>
        <h1 className="text-2xl sm:text-3xl font-bold text-navy-900 mt-3">{t('public.title')}</h1>
        <p className="text-sm text-slate-600 mt-2">{t('public.subtitle')}</p>
      </div>

      <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2.5 max-w-3xl mx-auto">
        <ShieldCheck className="w-4 h-4 shrink-0" />
        <span>{t('public.notice')}</span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[
          { to: '/register/organization', icon: <Building2 className="w-6 h-6" />, title: t('public.orgCardTitle'), desc: t('public.orgCardDesc') },
          { to: '/register/member', icon: <Users className="w-6 h-6" />, title: t('public.shgCardTitle'), desc: t('public.shgCardDesc') },
          { to: '/register/track', icon: <FileSearch className="w-6 h-6" />, title: t('public.trackCardTitle'), desc: t('public.trackCardDesc') },
        ].map((c) => (
          <Card key={c.to} className="hover:border-navy-600 transition-colors flex flex-col">
            <div className="w-11 h-11 rounded-xl bg-navy-50 text-navy-800 flex items-center justify-center mb-3 border border-navy-100">{c.icon}</div>
            <h3 className="text-base font-bold text-navy-900">{c.title}</h3>
            <p className="text-xs text-slate-600 mt-1.5 flex-1">{c.desc}</p>
            <Button size="sm" variant="outline" className="mt-4 w-full" onClick={() => navigate(c.to)}>
              Open <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </Card>
        ))}
      </div>
    </div>
  );
};

export const OrgRegistrationPage: React.FC = () => {
  const { t } = useTranslation();
  const { mutateDb, notify } = useApp();
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);
  const [humanCheck, setHumanCheck] = useState(false);
  const [docName, setDocName] = useState('');
  const [form, setForm] = useState({
    organizationName: '', organizationNameMr: '', organizationType: 'federation' as Organization['type'],
    registrationNumber: '', address: '', district: '', state: 'Maharashtra', pinCode: '',
    contactPerson: '', mobile: '', email: '', preferredLanguage: 'en' as 'en' | 'mr',
    expectedClusters: '2', expectedShgs: '10',
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!humanCheck) {
      notify('error', 'Please complete the anti-abuse verification checkbox.');
      return;
    }
    const ref = `ORG-APP-2026-${Math.floor(1000 + Math.random() * 8999)}`;
    mutateDb(
      (prev) => ({
        ...prev,
        organizationApplications: [
          {
            id: uid('oapp'),
            referenceNumber: ref,
            organizationName: form.organizationName,
            organizationNameMr: form.organizationNameMr,
            organizationType: form.organizationType,
            registrationNumber: form.registrationNumber,
            address: form.address,
            district: form.district,
            state: form.state,
            pinCode: form.pinCode,
            contactPerson: form.contactPerson,
            mobile: form.mobile,
            email: form.email,
            preferredLanguage: form.preferredLanguage,
            expectedClusters: Number(form.expectedClusters) || 1,
            expectedShgs: Number(form.expectedShgs) || 5,
            documents: docName ? [{ id: uid('doc'), name: docName, type: 'application/pdf', sizeBytes: 240000, category: 'registration', uploadedAt: new Date().toISOString(), simulatedUrl: '#demo-doc' }] : [],
            status: 'submitted',
            submittedAt: new Date().toISOString(),
          },
          ...prev.organizationApplications,
        ],
      }),
      { action: 'PUBLIC_ORG_APPLIED', resource: 'platform_orgs', details: `Public onboarding application submitted: ${ref} (${form.organizationName})`, organizationId: null }
    );
    setSubmittedRef(ref);
    notify('success', `Application submitted! Reference: ${ref}`);
  };

  if (submittedRef) {
    return (
      <Card className="max-w-lg mx-auto text-center">
        <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto mb-3" />
        <h2 className="text-lg font-bold text-navy-900">{t('public.submittedSuccess')}</h2>
        <p className="text-xs text-slate-600 mt-1">{t('public.saveRefNote')}</p>
        <div className="my-4 p-3 rounded-lg bg-navy-50 border border-navy-200 font-mono text-lg font-bold text-navy-900">{submittedRef}</div>
        <p className="text-xs text-slate-500">Platform Admin can now review & approve it in <strong>/app/platform/orgs</strong>.</p>
      </Card>
    );
  }

  return (
    <Card title={t('public.orgCardTitle')} subtitle="Creates a pending onboarding application for Platform Admin review." className="max-w-3xl mx-auto">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField label="Organization Name (EN)" required><input className={inputCls} value={form.organizationName} onChange={(e) => setForm({ ...form, organizationName: e.target.value })} required /></FormField>
          <FormField label="Organization Name (मराठी)"><input className={inputCls} value={form.organizationNameMr} onChange={(e) => setForm({ ...form, organizationNameMr: e.target.value })} /></FormField>
          <FormField label="Organization Type"><select className={inputCls} value={form.organizationType} onChange={(e) => setForm({ ...form, organizationType: e.target.value as Organization['type'] })}><option value="federation">Federation</option><option value="ngo">NGO</option><option value="trust">Trust</option><option value="cooperative">Cooperative</option></select></FormField>
          <FormField label="Registration Number (Optional)"><input className={inputCls} value={form.registrationNumber} onChange={(e) => setForm({ ...form, registrationNumber: e.target.value })} /></FormField>
          <FormField label="Contact Person" required><input className={inputCls} value={form.contactPerson} onChange={(e) => setForm({ ...form, contactPerson: e.target.value })} required /></FormField>
          <FormField label="Mobile" required><input className={inputCls} value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} required /></FormField>
          <FormField label="Email" required><input type="email" className={inputCls} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></FormField>
          <FormField label="District" required><input className={inputCls} value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} required /></FormField>
          <FormField label="PIN Code" required><input className={inputCls} value={form.pinCode} onChange={(e) => setForm({ ...form, pinCode: e.target.value })} required /></FormField>
          <FormField label="Preferred Language"><select className={inputCls} value={form.preferredLanguage} onChange={(e) => setForm({ ...form, preferredLanguage: e.target.value as 'en' | 'mr' })}><option value="en">English</option><option value="mr">Marathi (मराठी)</option></select></FormField>
          <FormField label="Expected Clusters"><input type="number" className={inputCls} value={form.expectedClusters} onChange={(e) => setForm({ ...form, expectedClusters: e.target.value })} /></FormField>
          <FormField label="Expected SHGs"><input type="number" className={inputCls} value={form.expectedShgs} onChange={(e) => setForm({ ...form, expectedShgs: e.target.value })} /></FormField>
        </div>
        <FormField label="Address" required><input className={inputCls} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} required /></FormField>

        <div className="p-3 rounded-lg border border-dashed border-surface-border bg-surface-muted flex items-center justify-between text-xs">
          <span className="flex items-center gap-2 text-slate-600"><Upload className="w-4 h-4" /> {docName || t('public.uploadDoc')}</span>
          <input type="file" className="text-[11px] max-w-[180px]" onChange={(e) => setDocName(e.target.files?.[0]?.name || '')} />
        </div>

        <label className="flex items-center gap-2 p-3 rounded-lg bg-navy-50 border border-navy-200 text-xs text-navy-900">
          <input type="checkbox" checked={humanCheck} onChange={(e) => setHumanCheck(e.target.checked)} />
          <span><strong>{t('public.securityCheck')}:</strong> {t('public.securityCheckLabel')}</span>
        </label>

        <div className="flex justify-end"><Button type="submit">{t('app.submit')}</Button></div>
      </form>
    </Card>
  );
};

export const ShgMemberRegistrationPage: React.FC = () => {
  const { db, mutateDb, notify, language } = useApp();
  const { t } = useTranslation();
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);
  const [humanCheck, setHumanCheck] = useState(false);
  const [form, setForm] = useState({ applicationType: 'member_registration' as 'member_registration' | 'shg_registration', organizationId: db.organizations[0]?.id || '', applicantName: '', mobile: '', email: '', village: '' });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!humanCheck) {
      notify('error', 'Please complete verification.');
      return;
    }
    const prefix = form.applicationType === 'shg_registration' ? 'SHG' : 'MEM';
    const ref = `${prefix}-APP-2026-${Math.floor(1000 + Math.random() * 8999)}`;
    mutateDb(
      (prev) => ({
        ...prev,
        applications: [
          {
            id: uid('app'), referenceNumber: ref, applicationType: form.applicationType,
            organizationId: form.organizationId, applicantName: form.applicantName,
            mobile: form.mobile, email: form.email, payload: { village: form.village },
            documents: [], status: 'submitted', submittedAt: new Date().toISOString(),
          },
          ...prev.applications,
        ],
      }),
      { action: 'PUBLIC_MEMBER_APPLIED', resource: 'members', organizationId: form.organizationId, details: `Public ${form.applicationType} submitted: ${ref}` }
    );
    setSubmittedRef(ref);
  };

  if (submittedRef) {
    return (
      <Card className="max-w-lg mx-auto text-center">
        <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto mb-3" />
        <h2 className="text-lg font-bold text-navy-900">{t('public.submittedSuccess')}</h2>
        <p className="text-xs text-slate-600 mt-1">{t('public.saveRefNote')}</p>
        <div className="my-4 p-3 rounded-lg bg-navy-50 border border-navy-200 font-mono text-lg font-bold text-navy-900">{submittedRef}</div>
        <p className="text-xs text-slate-500">Organization Admins review pending requests under <strong>Members → Pending Applications</strong>.</p>
      </Card>
    );
  }

  return (
    <Card title={t('public.shgCardTitle')} subtitle="No instant active records — reviewed by your organization administrator." className="max-w-2xl mx-auto">
      <form onSubmit={handleSubmit} className="space-y-3">
        <FormField label="Application Type">
          <select className={inputCls} value={form.applicationType} onChange={(e) => setForm({ ...form, applicationType: e.target.value as 'member_registration' | 'shg_registration' })}>
            <option value="member_registration">Member Registration Request</option>
            <option value="shg_registration">New SHG Registration Request</option>
          </select>
        </FormField>
        <FormField label="Select Organization" required>
          <select className={inputCls} value={form.organizationId} onChange={(e) => setForm({ ...form, organizationId: e.target.value })}>
            {db.organizations.map((o) => <option key={o.id} value={o.id}>{language === 'mr' ? o.nameMr : o.nameEn}</option>)}
          </select>
        </FormField>
        <FormField label="Full Name / Proposed SHG Name" required><input className={inputCls} value={form.applicantName} onChange={(e) => setForm({ ...form, applicantName: e.target.value })} required /></FormField>
        <div className="grid grid-cols-2 gap-3">
          <FormField label="Mobile" required><input className={inputCls} value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} required /></FormField>
          <FormField label="Village / Ward" required><input className={inputCls} value={form.village} onChange={(e) => setForm({ ...form, village: e.target.value })} required /></FormField>
        </div>
        <label className="flex items-center gap-2 p-3 rounded-lg bg-navy-50 border border-navy-200 text-xs text-navy-900">
          <input type="checkbox" checked={humanCheck} onChange={(e) => setHumanCheck(e.target.checked)} />
          <span>{t('public.securityCheckLabel')}</span>
        </label>
        <div className="flex justify-end"><Button type="submit">{t('app.submit')}</Button></div>
      </form>
    </Card>
  );
};

export const ApplicationTrackerPage: React.FC = () => {
  const { db, language } = useApp();
  const { t } = useTranslation();
  const [refInput, setRefInput] = useState('ORG-APP-2026-1042');
  const [searched, setSearched] = useState('ORG-APP-2026-1042');

  const orgMatch = db.organizationApplications.find((a) => a.referenceNumber.toLowerCase() === searched.trim().toLowerCase());
  const mbrMatch = db.applications.find((a) => a.referenceNumber.toLowerCase() === searched.trim().toLowerCase());

  return (
    <Card title={t('public.trackCardTitle')} subtitle="Try seeded references: ORG-APP-2026-1042 or MEM-APP-2026-4410" className="max-w-xl mx-auto">
      <div className="flex gap-2 mb-5">
        <input className={inputCls} placeholder={t('public.refNumber')} value={refInput} onChange={(e) => setRefInput(e.target.value)} />
        <Button onClick={() => setSearched(refInput)}>Track</Button>
      </div>

      {orgMatch ? (
        <div className="p-4 rounded-xl bg-surface-muted border border-surface-border space-y-2 text-xs">
          <div className="flex items-center justify-between"><span className="font-mono font-bold text-navy-900">{orgMatch.referenceNumber}</span><StatusBadge status={orgMatch.status} /></div>
          <p className="text-sm font-semibold text-navy-900">{orgMatch.organizationName}</p>
          <p className="text-slate-600">District: {orgMatch.district} • Submitted: {formatDate(orgMatch.submittedAt, language)}</p>
          {orgMatch.reviewNotes && <p className="text-emerald-800 bg-emerald-50 p-2 rounded border border-emerald-200">{orgMatch.reviewNotes}</p>}
        </div>
      ) : mbrMatch ? (
        <div className="p-4 rounded-xl bg-surface-muted border border-surface-border space-y-2 text-xs">
          <div className="flex items-center justify-between"><span className="font-mono font-bold text-navy-900">{mbrMatch.referenceNumber}</span><StatusBadge status={mbrMatch.status} /></div>
          <p className="text-sm font-semibold text-navy-900">{mbrMatch.applicantName}</p>
          <p className="text-slate-600">Type: {mbrMatch.applicationType.replace(/_/g, ' ')} • Submitted: {formatDate(mbrMatch.submittedAt, language)}</p>
        </div>
      ) : (
        <p className="text-xs text-slate-500 text-center py-4">No application found with that reference number.</p>
      )}
    </Card>
  );
};
