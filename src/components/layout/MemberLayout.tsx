import React from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { BadgeIndianRupee, FileText, Home, LogOut, PiggyBank, Store, UserCircle } from 'lucide-react';
import { useApp } from '../../services/appContext';
import { LanguageToggle } from '../ui';
import {
  hasAdminPortalAccess,
  hasBazarAccess,
  type PortalAccessContext,
} from '../../domain/rbac';

export const MemberLayout: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const {
    db,
    currentUser,
    currentOrg,
    currentMembership,
    session,
    logout,
    language,
    demoMode,
    setDemoMode,
  } = useApp();

  const accessCtx: PortalAccessContext = {
    user: currentUser,
    membership: currentMembership,
    activeRoleCode: session.activeRoleCode,
    roles: db.roles,
    demoMode,
  };
  const showBazarLink = hasBazarAccess(accessCtx);
  const showAdminLink = hasAdminPortalAccess(accessCtx);

  const links = [
    { to: '/member', label: t('nav.memberHome'), icon: <Home className="w-4 h-4" />, end: true },
    { to: '/member/savings', label: t('nav.memberSavings'), icon: <PiggyBank className="w-4 h-4" /> },
    { to: '/member/loans', label: t('nav.memberLoans'), icon: <BadgeIndianRupee className="w-4 h-4" /> },
    { to: '/member/requests', label: t('nav.memberRequests'), icon: <FileText className="w-4 h-4" /> },
    { to: '/member/profile', label: t('nav.memberProfile'), icon: <UserCircle className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-surface-muted pb-16 md:pb-0">
      <header className="sticky top-0 z-30 bg-navy-900 text-white shadow-sm no-print">
        <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-white text-navy-900 font-bold text-xs flex items-center justify-center shrink-0">
              {currentOrg?.logoText || 'BG'}
            </div>
            <div className="truncate">
              <div className="text-sm font-bold leading-tight truncate">{t('app.portalMember')}</div>
              <div className="text-[11px] text-navy-200 truncate">
                {currentOrg ? (language === 'mr' ? currentOrg.nameMr : currentOrg.nameEn) : t('app.name')}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <LanguageToggle compact />
            {showBazarLink && (
              <button
                onClick={() => navigate('/bazar/storefront')}
                className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-amber-400 text-navy-950 font-semibold hover:bg-amber-300"
              >
                <Store className="w-3.5 h-3.5" /> {t('bazar.brandName')}
              </button>
            )}
            {showAdminLink && (
              <button
                onClick={() => navigate('/app')}
                className="hidden sm:inline-flex text-xs px-2.5 py-1.5 rounded-lg bg-navy-800 hover:bg-navy-700 text-navy-100"
              >
                {t('app.portalAdmin')}
              </button>
            )}
            <button
              onClick={() => {
                logout();
                navigate('/');
              }}
              className="p-2 rounded-lg text-navy-200 hover:text-white hover:bg-navy-800"
              title={t('app.logout')}
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Desktop Sub-Nav */}
        <nav className="hidden md:block bg-navy-800/80 border-t border-navy-700">
          <div className="max-w-5xl mx-auto px-4 flex gap-1">
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end={l.end}
                className={({ isActive }) =>
                  `flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors ${
                    isActive ? 'border-white text-white' : 'border-transparent text-navy-200 hover:text-white'
                  }`
                }
              >
                {l.icon}
                <span>{l.label}</span>
              </NavLink>
            ))}
          </div>
        </nav>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-5">
        <div className="mb-3 text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2 no-print">
          <span>
            {t('member.greeting')}, <strong className="text-navy-800">{currentUser?.name}</strong>
          </span>
          <span className="flex items-center gap-2">
            <label
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border font-semibold cursor-pointer ${
                demoMode
                  ? 'bg-rose-600 border-rose-700 text-white'
                  : 'bg-white border-amber-300 text-amber-900'
              }`}
              title={
                language === 'mr'
                  ? 'डेमो मोड चालू केल्यावर संस्था/भूमिका बदलता येईल (फक्त पाहण्यासाठी)'
                  : 'Demo Mode unlocks organization/role switching for exploration only'
              }
            >
              <input
                type="checkbox"
                checked={demoMode}
                onChange={(e) => setDemoMode(e.target.checked)}
                className="w-3.5 h-3.5 accent-rose-600"
              />
              {language === 'mr' ? 'डेमो मोड' : 'Demo Mode'}: {demoMode ? 'ON' : 'OFF'}
            </label>
            <span className="text-emerald-700 font-medium">{t('app.orgIsolated')}</span>
          </span>
        </div>
        {demoMode && (
          <div className="mb-3 px-3 py-2 rounded-lg bg-rose-100 border border-rose-300 text-rose-900 text-[11px] font-semibold no-print">
            {language === 'mr'
              ? '⚠ डेमो मोड चालू आहे — बदललेल्या संस्था/भूमिका खऱ्या परवानग्या नाहीत'
              : '⚠ Demo Mode is ON — switched organization/role is not your real permission'}
          </div>
        )}
        <Outlet />
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-surface-border grid grid-cols-5 no-print">
        {links.map((l) => (
          <NavLink
            key={l.to}
            to={l.to}
            end={l.end}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center py-2 text-[10px] font-medium gap-0.5 ${
                isActive ? 'text-navy-900 bg-navy-50' : 'text-slate-500'
              }`
            }
          >
            {l.icon}
            <span className="truncate max-w-[64px]">{l.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
};
