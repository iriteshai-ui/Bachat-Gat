import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  Building2,
  Calculator,
  Globe2,
  Layers,
  ShieldCheck,
  Sliders,
  Store,
  UserCheck,
  Users,
} from 'lucide-react';
import { useApp } from '../services/appContext';
import { Badge, Button, LanguageToggle } from '../components/ui';

export const LandingPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { loginAsUser, language } = useApp();

  const demoCards = [
    { userId: 'usr_platform_admin', role: 'Platform Super Admin', roleMr: 'प्लॅटफॉर्म सुपर प्रशासक', name: 'Vikramaditya Joshi', target: '/app/platform', org: 'All Tenants (Platform)', orgMr: 'सर्व टेनंट (प्लॅटफॉर्म)' },
    { userId: 'usr_orgadmin_a', role: 'Organization Admin (Org A)', roleMr: 'संस्था प्रशासक (सह्याद्री)', name: 'Anjali Deshmukh', target: '/app', org: 'Sahyadri Mahasangh', orgMr: 'सह्याद्री महासंघ' },
    { userId: 'usr_orgadmin_b', role: 'Organization Admin (Org B)', roleMr: 'संस्था प्रशासक (विदर्भ)', name: 'Rajeshwari Patil', target: '/app', org: 'Vidarbha Sangh', orgMr: 'विदर्भ संघ' },
    { userId: 'usr_cluster_a', role: 'Cluster Admin', roleMr: 'समूह प्रशासक (हवेली)', name: 'Meera Pawar', target: '/app', org: 'Haveli Cluster Only', orgMr: 'फक्त हवेली समूह' },
    { userId: 'usr_shg_a', role: 'SHG Admin', roleMr: 'बचत गट प्रशासक', name: 'Sunita Jadhav', target: '/app', org: 'Pragati SHG Only', orgMr: 'फक्त प्रगती बचत गट' },
    { userId: 'usr_acct_a', role: 'Accountant (Maker)', roleMr: 'लेखापाल (मेकर)', name: 'Sneha Kulkarni', target: '/app/transactions', org: 'Creates Vouchers', orgMr: 'व्हाउचर तयार करतात' },
    { userId: 'usr_treas_a', role: 'Treasurer (Checker)', roleMr: 'खजिनदार (चेकर)', name: 'Kavita Shinde', target: '/app/approvals', org: 'Approves Vouchers', orgMr: 'व्हाउचर मंजूर करतात' },
    { userId: 'usr_audit_a', role: 'Auditor (Read-Only)', roleMr: 'लेखापरीक्षक', name: 'CA Prakash Sane', target: '/app/reports', org: 'Read-Only Access', orgMr: 'फक्त वाचण्याचा प्रवेश' },
    { userId: 'usr_member_a', role: 'Member Self-Service', roleMr: 'सदस्य पोर्टल', name: 'Pooja Bhosale', target: '/member', org: 'Own Data Only', orgMr: 'फक्त स्वतःचा डेटा' },
  ];

  return (
    <div className="min-h-screen bg-surface-muted flex flex-col">
      {/* Header */}
      <header className="bg-white border-b border-surface-border sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-navy-800 text-white font-bold text-sm flex items-center justify-center shadow-sm">
              BG
            </div>
            <div>
              <div className="text-sm font-bold text-navy-900 leading-tight">{t('app.name')}</div>
              <div className="text-[11px] text-slate-500">{t('app.tagline')}</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <LanguageToggle compact />
            <Button variant="outline" size="sm" onClick={() => navigate('/bazar/login')}>
              <Store className="w-3.5 h-3.5" /> {t('bazar.brandName')}
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigate('/register')}>
              {t('app.portalPublic')}
            </Button>
            <Button size="sm" onClick={() => navigate('/login')}>
              {t('app.login')}
            </Button>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="bg-gradient-to-b from-navy-900 via-navy-800 to-navy-900 text-white py-14 sm:py-20 px-4">
        <div className="max-w-6xl mx-auto text-center">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-navy-700/80 border border-navy-600 text-xs text-navy-100 mb-5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>{t('landing.badge')}</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-bold tracking-tight max-w-4xl mx-auto leading-tight">
            {t('landing.heroTitle')}
          </h1>
          <p className="text-sm sm:text-base text-navy-200 max-w-2xl mx-auto mt-4 leading-relaxed">
            {t('landing.heroSubtitle')}
          </p>

          {/* Hero CTAs use !important utilities: Button variant classes (bg-navy-800 /
              bg-white / text-white) otherwise win over these overrides in CSS order
              and render white text on a white background. */}
          <div className="flex flex-wrap items-center justify-center gap-3 mt-8">
            <Button
              size="lg"
              className="!bg-white !text-navy-900 hover:!bg-navy-50"
              onClick={() => {
                loginAsUser('usr_orgadmin_a');
                navigate('/app');
              }}
            >
              <Building2 className="w-4 h-4" />
              {t('landing.openAdmin')}
              <ArrowRight className="w-4 h-4" />
            </Button>
            <Button
              size="lg"
              variant="outline"
              className="!border-navy-400 !bg-transparent !text-white hover:!bg-navy-700"
              onClick={() => {
                loginAsUser('usr_member_a');
                navigate('/member');
              }}
            >
              <Users className="w-4 h-4" />
              {t('landing.openMember')}
            </Button>
            <Button
              size="lg"
              variant="outline"
              className="!border-amber-300 !bg-amber-400 !text-navy-950 hover:!bg-amber-300"
              onClick={() => navigate('/bazar/login')}
            >
              <Store className="w-4 h-4" />
              {t('bazar.loginTitle')}
            </Button>
            <Button
              size="lg"
              variant="outline"
              className="!border-navy-400 !bg-transparent !text-white hover:!bg-navy-700"
              onClick={() => navigate('/register')}
            >
              <Globe2 className="w-4 h-4" />
              {t('landing.openPublic')}
            </Button>
          </div>
        </div>
      </section>

      {/* Architecture Pillars */}
      <section className="max-w-7xl mx-auto w-full px-4 sm:px-6 -mt-8">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { icon: <Layers className="w-5 h-5" />, title: t('landing.pillar1Title'), desc: t('landing.pillar1Desc') },
            { icon: <Calculator className="w-5 h-5" />, title: t('landing.pillar2Title'), desc: t('landing.pillar2Desc') },
            { icon: <Sliders className="w-5 h-5" />, title: t('landing.pillar3Title'), desc: t('landing.pillar3Desc') },
            { icon: <Globe2 className="w-5 h-5" />, title: t('landing.pillar4Title'), desc: t('landing.pillar4Desc') },
          ].map((p) => (
            <div key={p.title} className="bg-white border border-surface-border rounded-xl p-5 shadow-card">
              <div className="w-10 h-10 rounded-lg bg-navy-50 text-navy-800 flex items-center justify-center mb-3 border border-navy-100">
                {p.icon}
              </div>
              <h3 className="text-sm font-bold text-navy-900">{p.title}</h3>
              <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{p.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* One-Click Demo Roles */}
      <section className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-12">
        <div className="flex flex-wrap items-end justify-between gap-2 mb-5">
          <div>
            <h2 className="text-lg font-bold text-navy-900">{t('landing.quickRolesTitle')}</h2>
            <p className="text-xs sm:text-sm text-slate-500">{t('landing.quickRolesSubtitle')}</p>
          </div>
          <Badge tone="amber">{t('app.demoBanner')}</Badge>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {demoCards.map((c) => (
            <button
              key={c.userId}
              onClick={() => {
                loginAsUser(c.userId);
                navigate(c.target);
              }}
              className="group bg-white border border-surface-border hover:border-navy-600 rounded-xl p-4 text-left shadow-card hover:shadow-elevated transition-all flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-navy-700 shrink-0" />
                  <span className="text-sm font-semibold text-navy-900 truncate">
                    {language === 'mr' ? c.roleMr : c.role}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  {c.name} • <span className="text-navy-700 font-medium">{language === 'mr' ? c.orgMr : c.org}</span>
                </p>
              </div>
              <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-navy-800 group-hover:translate-x-0.5 transition-all shrink-0" />
            </button>
          ))}
        </div>
      </section>

      <footer className="mt-auto bg-white border-t border-surface-border py-5 px-4 text-center text-xs text-slate-500">
        {t('app.name')} {t('ui.footerReady')}
      </footer>
    </div>
  );
};
