import React, { useEffect, useState } from 'react';
import i18n from '../../i18n';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Building2, CheckCircle2, FileSearch, ShieldCheck, Upload, Users } from 'lucide-react';
import { useApp } from '../../services/appContext';
import { Badge, Button, Card, FormField, StatusBadge, inputCls } from '../../components/ui';
import { formatDate, uid } from '../../domain/money';
import type { Organization } from '../../domain/types';
import { evaluateModuleAccess, getPlanForOrg } from '../../domain/entitlements';

// ---- Public form validation (EN/MR messages, shown inline under each field) ----
type FormErrors = Record<string, string>;

const validationMessages = {
  required: { en: 'This field is required.', mr: 'हे क्षेत्र आवश्यक आहे.' },
  mobile: {
    en: 'Enter a valid 10-digit mobile number.',
    mr: 'वैध १० अंकी मोबाईल नंबर टाका.',
  },
  pinCode: { en: 'Enter a valid 6-digit PIN code.', mr: 'वैध ६ अंकी पिन कोड टाका.' },
  email: { en: 'Enter a valid email address.', mr: 'वैध ईमेल पत्ता टाका.' },
  positiveInteger: {
    en: 'Enter a whole number greater than 0.',
    mr: '० पेक्षा मोठा पूर्णांक टाका.',
  },
  fixErrors: {
    en: 'Please correct the highlighted fields and submit again.',
    mr: 'कृपया ठळक केलेली क्षेत्रे दुरुस्त करून पुन्हा सादर करा.',
  },
} as const;

type ValidationKey = keyof typeof validationMessages;
const vMsg = (language: string, key: ValidationKey) =>
  language === 'mr' ? validationMessages[key].mr : validationMessages[key].en;

/** Accepts 10 digits, optionally with spaces or a +91 country code. */
export function normalizeMobile(value: string): string {
  const digits = value.replace(/[\s-]/g, '').replace(/^\+91/, '');
  return digits;
}
const isValidMobile = (value: string) => /^[6-9]\d{9}$/.test(normalizeMobile(value));
const isValidPinCode = (value: string) => /^[1-9]\d{5}$/.test(value.trim());
const isValidEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
const isPositiveInteger = (value: string) => /^\d+$/.test(value.trim()) && Number(value) > 0;

/** Longer, current-year references: harder to enumerate than 4 digits. */
function newReference(prefix: string): string {
  const year = new Date().getFullYear();
  const suffix = Math.floor(100000 + Math.random() * 900000);
  return `${prefix}-APP-${year}-${suffix}`;
}

const RegistrationUnavailable: React.FC<{ reason: string }> = ({ reason }) => (
  <Card className="max-w-lg mx-auto text-center">
    <ShieldCheck className="w-10 h-10 text-amber-600 mx-auto mb-3" />
    <h2 className="text-base font-bold text-navy-900">{i18n.t('ui.registrationCurrentlyUnavailable')}</h2>
    <p className="text-xs text-slate-600 mt-2">{reason}</p>
    <p className="text-xs text-slate-500 mt-2">{i18n.t('ui.youCanStillTrackAnApplicationYouAlreadySubmib9593c')} </p>
  </Card>
);

export const PublicPortalHome: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { db } = useApp();
  const settings = db.platformSettings;
  const publicReg = evaluateModuleAccess(
    { org: null, plan: null, platformSettings: settings },
    'publicRegistration'
  );
  const orgRegOpen = publicReg.allowed && settings.allowPublicOrgRegistration !== false;

  return (
    <div className="space-y-6">
      <div className="text-center max-w-2xl mx-auto">
        <Badge tone="navy">{i18n.t('ui.noLoginRequired')}</Badge>
        <h1 className="text-2xl sm:text-3xl font-bold text-navy-900 mt-3">{t('public.title')}</h1>
        <p className="text-sm text-slate-600 mt-2">{t('public.subtitle')}</p>
      </div>

      <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2.5 max-w-3xl mx-auto">
        <ShieldCheck className="w-4 h-4 shrink-0" />
        <span>{t('public.notice')}</span>
      </div>

      {!publicReg.allowed && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 max-w-3xl mx-auto text-center">
          {publicReg.reason}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[
          ...(orgRegOpen
            ? [{ to: '/register/organization', icon: <Building2 className="w-6 h-6" />, title: t('public.orgCardTitle'), desc: t('public.orgCardDesc') }]
            : []),
          ...(publicReg.allowed
            ? [{ to: '/register/member', icon: <Users className="w-6 h-6" />, title: t('public.shgCardTitle'), desc: t('public.shgCardDesc') }]
            : []),
          { to: '/register/track', icon: <FileSearch className="w-6 h-6" />, title: t('public.trackCardTitle'), desc: t('public.trackCardDesc') },
        ].map((c) => (
          <Card key={c.to} className="hover:border-navy-600 transition-colors flex flex-col">
            <div className="w-11 h-11 rounded-xl bg-navy-50 text-navy-800 flex items-center justify-center mb-3 border border-navy-100">{c.icon}</div>
            <h3 className="text-base font-bold text-navy-900">{c.title}</h3>
            <p className="text-xs text-slate-600 mt-1.5 flex-1">{c.desc}</p>
            <Button size="sm" variant="outline" className="mt-4 w-full" onClick={() => navigate(c.to)}>{i18n.t('ui.open')} <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </Card>
        ))}
      </div>
    </div>
  );
};

export const OrgRegistrationPage: React.FC = () => {
  const { t } = useTranslation();
  const { db, mutateDb, notify, language } = useApp();
  const [errors, setErrors] = useState<FormErrors>({});
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);
  const [humanCheck, setHumanCheck] = useState(false);
  const [docName, setDocName] = useState('');
  const [form, setForm] = useState({
    organizationName: '', organizationNameMr: '', organizationType: 'federation' as Organization['type'],
    registrationNumber: '', address: '', district: '', state: 'Maharashtra', pinCode: '',
    contactPerson: '', mobile: '', email: '', preferredLanguage: 'en' as 'en' | 'mr',
    expectedClusters: '2', expectedShgs: '10',
  });

  const updateField = (field: keyof typeof form, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => ({ ...prev, [field]: '' }));
  };

  const validate = (): FormErrors => {
    const next: FormErrors = {};
    if (!form.organizationName.trim()) next.organizationName = vMsg(language, 'required');
    if (!form.contactPerson.trim()) next.contactPerson = vMsg(language, 'required');
    if (!form.mobile.trim()) next.mobile = vMsg(language, 'required');
    else if (!isValidMobile(form.mobile)) next.mobile = vMsg(language, 'mobile');
    if (!form.email.trim()) next.email = vMsg(language, 'required');
    else if (!isValidEmail(form.email)) next.email = vMsg(language, 'email');
    if (!form.district.trim()) next.district = vMsg(language, 'required');
    if (!form.pinCode.trim()) next.pinCode = vMsg(language, 'required');
    else if (!isValidPinCode(form.pinCode)) next.pinCode = vMsg(language, 'pinCode');
    if (!isPositiveInteger(form.expectedClusters))
      next.expectedClusters = vMsg(language, 'positiveInteger');
    if (!isPositiveInteger(form.expectedShgs))
      next.expectedShgs = vMsg(language, 'positiveInteger');
    if (!form.address.trim()) next.address = vMsg(language, 'required');
    return next;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validationErrors = validate();
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      notify('error', vMsg(language, 'fixErrors'));
      return;
    }
    if (!humanCheck) {
      notify('error', i18n.t('ui.pleaseCompleteTheAntiAbuseVerificationCheckbox'));
      return;
    }
    const ref = newReference('ORG');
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
            mobile: normalizeMobile(form.mobile),
            email: form.email.trim(),
            preferredLanguage: form.preferredLanguage,
            expectedClusters: Number(form.expectedClusters),
            expectedShgs: Number(form.expectedShgs),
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
    notify('success', i18n.t('ui.applicationSubmittedRef', { ref }));
  };

  if (submittedRef) {
    return (
      <Card className="max-w-lg mx-auto text-center">
        <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto mb-3" />
        <h2 className="text-lg font-bold text-navy-900">{t('public.submittedSuccess')}</h2>
        <p className="text-xs text-slate-600 mt-1">{t('public.saveRefNote')}</p>
        <div className="my-4 p-3 rounded-lg bg-navy-50 border border-navy-200 font-mono text-lg font-bold text-navy-900">{submittedRef}</div>
        <p className="text-xs text-slate-500">{i18n.t('ui.ourPlatformTeamWillReviewItKeepThisReference40e3af')}</p>
      </Card>
    );
  }

  const orgRegDecision = evaluateModuleAccess(
    { org: null, plan: null, platformSettings: db.platformSettings },
    'publicRegistration'
  );
  if (!orgRegDecision.allowed) {
    return <RegistrationUnavailable reason={orgRegDecision.reason || i18n.t('ui.publicRegistrationIsDisabled')} />;
  }
  if (db.platformSettings.allowPublicOrgRegistration === false) {
    return (
      <RegistrationUnavailable reason={i18n.t('ui.orgRegistrationClosed')} />
    );
  }

  return (
    <Card title={t('public.orgCardTitle')} subtitle={i18n.t('ui.createsAPendingOnboardingApplicationForPlatf50db9b')} className="max-w-3xl mx-auto">
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField label={i18n.t('ui.organizationNameEn')} required error={errors.organizationName}><input className={inputCls} value={form.organizationName} onChange={(e) => updateField('organizationName', e.target.value)} aria-invalid={Boolean(errors.organizationName)} /></FormField>
          <FormField label={i18n.t('ui.organizationName')}><input className={inputCls} value={form.organizationNameMr} onChange={(e) => setForm({ ...form, organizationNameMr: e.target.value })} /></FormField>
          <FormField label={i18n.t('ui.organizationType')}><select className={inputCls} value={form.organizationType} onChange={(e) => setForm({ ...form, organizationType: e.target.value as Organization['type'] })}><option value="federation">{i18n.t('ui.federation')}</option><option value="ngo">NGO</option><option value="trust">{i18n.t('ui.trust')}</option><option value="cooperative">{i18n.t('ui.cooperative')}</option></select></FormField>
          <FormField label={i18n.t('ui.registrationNumberOptional')}><input className={inputCls} value={form.registrationNumber} onChange={(e) => setForm({ ...form, registrationNumber: e.target.value })} /></FormField>
          <FormField label={i18n.t('ui.contactPerson')} required error={errors.contactPerson}><input className={inputCls} value={form.contactPerson} onChange={(e) => updateField('contactPerson', e.target.value)} aria-invalid={Boolean(errors.contactPerson)} /></FormField>
          <FormField label={i18n.t('ui.mobile')} required error={errors.mobile}><input className={inputCls} inputMode="tel" autoComplete="tel" maxLength={13} placeholder={i18n.t('ui.n10DigitMobile')} value={form.mobile} onChange={(e) => updateField('mobile', e.target.value)} aria-invalid={Boolean(errors.mobile)} /></FormField>
          <FormField label={i18n.t('ui.email')} required error={errors.email}><input type="email" className={inputCls} autoComplete="email" value={form.email} onChange={(e) => updateField('email', e.target.value)} aria-invalid={Boolean(errors.email)} /></FormField>
          <FormField label={i18n.t('ui.district')} required error={errors.district}><input className={inputCls} value={form.district} onChange={(e) => updateField('district', e.target.value)} aria-invalid={Boolean(errors.district)} /></FormField>
          <FormField label={i18n.t('ui.pinCode')} required error={errors.pinCode}><input className={inputCls} inputMode="numeric" autoComplete="postal-code" maxLength={6} placeholder={i18n.t('ui.n6DigitPin')} value={form.pinCode} onChange={(e) => updateField('pinCode', e.target.value)} aria-invalid={Boolean(errors.pinCode)} /></FormField>
          <FormField label={i18n.t('ui.preferredLanguage')}><select className={inputCls} value={form.preferredLanguage} onChange={(e) => setForm({ ...form, preferredLanguage: e.target.value as 'en' | 'mr' })}><option value="en">English</option><option value="mr">Marathi (मराठी)</option></select></FormField>
          <FormField label={i18n.t('ui.expectedClusters')} required error={errors.expectedClusters}><input type="number" min={1} step={1} className={inputCls} value={form.expectedClusters} onChange={(e) => updateField('expectedClusters', e.target.value)} aria-invalid={Boolean(errors.expectedClusters)} /></FormField>
          <FormField label={i18n.t('ui.expectedShgs')} required error={errors.expectedShgs}><input type="number" min={1} step={1} className={inputCls} value={form.expectedShgs} onChange={(e) => updateField('expectedShgs', e.target.value)} aria-invalid={Boolean(errors.expectedShgs)} /></FormField>
        </div>
        <FormField label={i18n.t('ui.address')} required error={errors.address}><input className={inputCls} value={form.address} onChange={(e) => updateField('address', e.target.value)} aria-invalid={Boolean(errors.address)} /></FormField>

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
  const [errors, setErrors] = useState<FormErrors>({});
  // Only organizations whose plan + status allow public registration are
  // offered; suspended or plan-excluded tenants never appear here.
  const eligibleOrgs = db.organizations.filter(
    (o) =>
      evaluateModuleAccess(
        { org: o, plan: getPlanForOrg(o, db.subscriptionPlans), platformSettings: db.platformSettings },
        'publicRegistration'
      ).allowed
  );
  const [form, setForm] = useState({ applicationType: 'member_registration' as 'member_registration' | 'shg_registration', organizationId: '', clusterId: '', applicantName: '', mobile: '', email: '', village: '' });
  const selectedOrgId = eligibleOrgs.some((o) => o.id === form.organizationId)
    ? form.organizationId
    : eligibleOrgs[0]?.id || '';
  const orgClusters = db.clusters.filter((c) => c.organizationId === selectedOrgId && c.status === 'active');

  const updateField = (field: keyof typeof form, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => ({ ...prev, [field]: '' }));
  };

  const validate = (): FormErrors => {
    const next: FormErrors = {};
    if (!selectedOrgId) next.organizationId = vMsg(language, 'required');
    if (!form.applicantName.trim()) next.applicantName = vMsg(language, 'required');
    if (!form.mobile.trim()) next.mobile = vMsg(language, 'required');
    else if (!isValidMobile(form.mobile)) next.mobile = vMsg(language, 'mobile');
    if (form.email.trim() && !isValidEmail(form.email)) next.email = vMsg(language, 'email');
    if (!form.village.trim()) next.village = vMsg(language, 'required');
    return next;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validationErrors = validate();
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      notify('error', vMsg(language, 'fixErrors'));
      return;
    }
    if (!humanCheck) {
      notify('error', i18n.t('ui.pleaseCompleteVerification'));
      return;
    }
    // Re-check entitlement at submit time (plan/status may have changed).
    const targetOrg = db.organizations.find((o) => o.id === selectedOrgId);
    const decision = evaluateModuleAccess(
      {
        org: targetOrg || null,
        plan: getPlanForOrg(targetOrg || null, db.subscriptionPlans),
        platformSettings: db.platformSettings,
      },
      'publicRegistration'
    );
    if (!targetOrg || !decision.allowed) {
      notify('error', decision.reason || i18n.t('ui.publicRegistrationIsNotAvailableForThisOrganization'));
      return;
    }
    const clusterId = orgClusters.some((c) => c.id === form.clusterId) ? form.clusterId : undefined;
    const prefix = form.applicationType === 'shg_registration' ? 'SHG' : 'MEM';
    const ref = newReference(prefix);
    mutateDb(
      (prev) => ({
        ...prev,
        applications: [
          {
            id: uid('app'), referenceNumber: ref, applicationType: form.applicationType,
            organizationId: selectedOrgId, clusterId, applicantName: form.applicantName.trim(),
            mobile: normalizeMobile(form.mobile), email: form.email.trim(),
            payload: { village: form.village.trim(), ...(clusterId ? { clusterId } : {}) },
            documents: [], status: 'submitted', submittedAt: new Date().toISOString(),
          },
          ...prev.applications,
        ],
      }),
      { action: 'PUBLIC_MEMBER_APPLIED', resource: 'members', organizationId: selectedOrgId, details: `Public ${form.applicationType} submitted: ${ref}` }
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
        <p className="text-xs text-slate-500">{i18n.t('ui.yourOrganizationAdministratorWillReviewItKee8b5d24')}</p>
      </Card>
    );
  }

  const globalDecision = evaluateModuleAccess(
    { org: null, plan: null, platformSettings: db.platformSettings },
    'publicRegistration'
  );
  if (!globalDecision.allowed) {
    return <RegistrationUnavailable reason={globalDecision.reason || i18n.t('ui.publicRegistrationIsDisabled')} />;
  }
  if (eligibleOrgs.length === 0) {
    return (
      <RegistrationUnavailable reason={i18n.t('ui.noOrgAcceptingRegistrations')} />
    );
  }

  return (
    <Card title={t('public.shgCardTitle')} subtitle={i18n.t('ui.noInstantActiveRecordsReviewedByYourOrganiza371ffd')} className="max-w-2xl mx-auto">
      <form onSubmit={handleSubmit} className="space-y-3" noValidate>
        <FormField label={i18n.t('ui.applicationType')}>
          <select className={inputCls} value={form.applicationType} onChange={(e) => setForm({ ...form, applicationType: e.target.value as 'member_registration' | 'shg_registration' })}>
            <option value="member_registration">{i18n.t('ui.memberRegistrationRequest')}</option>
            <option value="shg_registration">{i18n.t('ui.newShgRegistrationRequest')}</option>
          </select>
        </FormField>
        <FormField label={i18n.t('ui.selectOrganization')} required error={errors.organizationId}>
          <select className={inputCls} value={selectedOrgId} onChange={(e) => { updateField('organizationId', e.target.value); updateField('clusterId', ''); }} aria-invalid={Boolean(errors.organizationId)}>
            {eligibleOrgs.map((o) => <option key={o.id} value={o.id}>{language === 'mr' ? o.nameMr : o.nameEn}</option>)}
          </select>
        </FormField>
        {orgClusters.length > 0 && (
          <FormField label={i18n.t('ui.clusterOptional')}>
            <select className={inputCls} value={form.clusterId} onChange={(e) => updateField('clusterId', e.target.value)}>
              <option value="">{i18n.t('ui.selectClusterIfKnown')}</option>
              {orgClusters.map((c) => (
                <option key={c.id} value={c.id}>{language === 'mr' ? c.nameMr : c.nameEn}</option>
              ))}
            </select>
          </FormField>
        )}
        <FormField label={i18n.t('ui.fullNameProposedShgName')} required error={errors.applicantName}><input className={inputCls} value={form.applicantName} onChange={(e) => updateField('applicantName', e.target.value)} aria-invalid={Boolean(errors.applicantName)} /></FormField>
        <div className="grid grid-cols-2 gap-3">
          <FormField label={i18n.t('ui.mobile')} required error={errors.mobile}><input className={inputCls} inputMode="tel" autoComplete="tel" maxLength={13} placeholder={i18n.t('ui.n10DigitMobile')} value={form.mobile} onChange={(e) => updateField('mobile', e.target.value)} aria-invalid={Boolean(errors.mobile)} /></FormField>
          <FormField label={i18n.t('ui.villageWard')} required error={errors.village}><input className={inputCls} value={form.village} onChange={(e) => updateField('village', e.target.value)} aria-invalid={Boolean(errors.village)} /></FormField>
        </div>
        <FormField label={i18n.t('ui.emailOptional')} error={errors.email}><input type="email" className={inputCls} autoComplete="email" value={form.email} onChange={(e) => updateField('email', e.target.value)} aria-invalid={Boolean(errors.email)} /></FormField>
        <label className="flex items-center gap-2 p-3 rounded-lg bg-navy-50 border border-navy-200 text-xs text-navy-900">
          <input type="checkbox" checked={humanCheck} onChange={(e) => setHumanCheck(e.target.checked)} />
          <span>{t('public.securityCheckLabel')}</span>
        </label>
        <div className="flex justify-end"><Button type="submit">{t('app.submit')}</Button></div>
      </form>
    </Card>
  );
};

// ---- Public application tracking (reference + mobile, throttled) ----
// Reference alone is never enough: the applicant must also prove the
// mobile number given at submission (full 10 digits, or its last 4).
// Failures are generic (never reveal whether the reference exists) and
// repeated failures lock tracking client-side for 60 seconds. A real
// backend must additionally rate-limit/OTP server-side.

const TRACK_MAX_FAILURES = 5;
const TRACK_LOCK_MS = 60_000;
const TRACK_LOCK_KEY = 'bachat_gat_track_lock_until';
const TRACK_FAIL_KEY = 'bachat_gat_track_failures';

function readTrackState(): { failures: number; lockUntil: number } {
  try {
    return {
      failures: Number(window.sessionStorage.getItem(TRACK_FAIL_KEY) || 0) || 0,
      lockUntil: Number(window.sessionStorage.getItem(TRACK_LOCK_KEY) || 0) || 0,
    };
  } catch {
    return { failures: 0, lockUntil: 0 };
  }
}

function writeTrackState(failures: number, lockUntil: number) {
  try {
    window.sessionStorage.setItem(TRACK_FAIL_KEY, String(failures));
    window.sessionStorage.setItem(TRACK_LOCK_KEY, String(lockUntil));
  } catch {
    // sessionStorage unavailable: in-memory state still throttles.
  }
}

/** Accept a full 10-digit mobile or exactly its last 4 digits. */
export function mobileMatches(storedMobile: string, entered: string): boolean {
  const stored = normalizeMobile(storedMobile).replace(/\D/g, '');
  const given = entered.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
  if (given.length === 10) return stored === given;
  if (given.length === 4) return stored.slice(-4) === given;
  return false;
}

interface TrackResult {
  referenceNumber: string;
  status: string;
  typeLabel: string;
  submittedAt: string;
}

export const ApplicationTrackerPage: React.FC = () => {
  const { db, language } = useApp();
  const { t } = useTranslation();
  const [refInput, setRefInput] = useState('');
  const [mobileInput, setMobileInput] = useState('');
  const [result, setResult] = useState<TrackResult | null>(null);
  const [error, setError] = useState('');
  const [failures, setFailures] = useState(() => readTrackState().failures);
  const [lockUntil, setLockUntil] = useState(() => readTrackState().lockUntil);
  const [now, setNow] = useState(() => Date.now());

  const lockedSeconds = Math.max(0, Math.ceil((lockUntil - now) / 1000));
  const locked = lockedSeconds > 0;

  useEffect(() => {
    if (!locked) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [locked]);

  const registerFailure = (message: string) => {
    const nextFailures = failures + 1;
    const nextLock = nextFailures >= TRACK_MAX_FAILURES ? Date.now() + TRACK_LOCK_MS : lockUntil;
    setFailures(nextFailures >= TRACK_MAX_FAILURES ? 0 : nextFailures);
    setLockUntil(nextLock);
    writeTrackState(nextFailures >= TRACK_MAX_FAILURES ? 0 : nextFailures, nextLock);
    setNow(Date.now());
    setResult(null);
    setError(
      nextFailures >= TRACK_MAX_FAILURES
        ? 'Too many unsuccessful attempts. Tracking is paused for 60 seconds. Please check your reference and mobile number, then try again.'
        : message
    );
  };

  const handleTrack = () => {
    if (locked) return;
    const ref = refInput.trim();
    const mobileDigits = mobileInput.replace(/\D/g, '');
    if (!ref) {
      setError(i18n.t('ui.enterYourApplicationReferenceNumber'));
      return;
    }
    if (mobileDigits.length !== 4 && mobileDigits.length !== 10 && mobileDigits.length !== 12) {
      setError(i18n.t('ui.enterTheMobileNumberUsedAtSubmissionFull10Diaa9e6c'));
      return;
    }

    const orgMatch = db.organizationApplications.find(
      (a) => a.referenceNumber.toLowerCase() === ref.toLowerCase()
    );
    const mbrMatch = db.applications.find(
      (a) => a.referenceNumber.toLowerCase() === ref.toLowerCase()
    );
    const matchedMobile = orgMatch
      ? mobileMatches(orgMatch.mobile, mobileInput)
      : mbrMatch
        ? mobileMatches(mbrMatch.mobile, mobileInput)
        : false;

    if ((!orgMatch && !mbrMatch) || !matchedMobile) {
      registerFailure(
        i18n.t('ui.noApplicationMatch')
      );
      return;
    }

    // Success clears the throttle counter.
    setFailures(0);
    setLockUntil(0);
    writeTrackState(0, 0);
    setError('');
    setResult(
      orgMatch
        ? {
            referenceNumber: orgMatch.referenceNumber,
            status: orgMatch.status,
            typeLabel: i18n.t('ui.organizationRegistration'),
            submittedAt: orgMatch.submittedAt,
          }
        : {
            referenceNumber: mbrMatch!.referenceNumber,
            status: mbrMatch!.status,
            typeLabel: i18n.t(`enums.${mbrMatch!.applicationType}`, mbrMatch!.applicationType.replace(/_/g, ' ')),
            submittedAt: mbrMatch!.submittedAt,
          }
    );
  };

  return (
    <Card
      title={t('public.trackCardTitle')}
      subtitle={i18n.t('ui.enterYourApplicationReferenceAndTheMobileNumce73a7')} className="max-w-xl mx-auto"
    >
      <div className="space-y-3 mb-5">
        <FormField label={t('public.refNumber')} required>
          <input
            className={inputCls}
            placeholder="e.g. MEM-APP-2027-123456"
            value={refInput}
            onChange={(e) => setRefInput(e.target.value)}
            autoComplete="off"
          />
        </FormField>
        <FormField label={i18n.t('ui.mobileNumberFullOrLast4Digits')} required>
          <input
            className={inputCls}
            placeholder={i18n.t('ui.n10DigitMobileOrLast4Digits')} inputMode="tel"
            autoComplete="tel"
            maxLength={13}
            value={mobileInput}
            onChange={(e) => setMobileInput(e.target.value)}
          />
        </FormField>
        <Button onClick={handleTrack} disabled={locked} className="w-full">
          {locked ? i18n.t('ui.tryAgainInSeconds', { seconds: lockedSeconds }) : i18n.t('ui.trackApplication')}
        </Button>
        {locked && (
          <p className="text-xs text-rose-700 text-center">
            Tracking paused after repeated unsuccessful attempts. Please wait {lockedSeconds} seconds.
          </p>
        )}
      </div>

      {error && !locked && (
        <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 text-center">
          {error}
        </p>
      )}

      {result && (
        <div className="p-4 rounded-xl bg-surface-muted border border-surface-border space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-mono font-bold text-navy-900">{result.referenceNumber}</span>
            <StatusBadge status={result.status} />
          </div>
          <p className="text-slate-600 capitalize">
            {i18n.t('ui.typeSubmitted', { type: result.typeLabel, date: formatDate(result.submittedAt, language) })}
          </p>
          <p className="text-slate-500">
            {result.status === 'approved'
              ? i18n.t('ui.applicationApprovedNextSteps')
              : result.status === 'rejected'
                ? i18n.t('ui.applicationNotApprovedContact')
                : i18n.t('ui.applicationWithAdminReview')}
          </p>
        </div>
      )}
    </Card>
  );
};
