import React from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Building2, FileSearch, Home, Users } from 'lucide-react';
import { Button, LanguageToggle } from '../ui';

export const PublicLayout: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <div className="min-h-screen flex flex-col bg-surface-muted">
      <header className="bg-white border-b border-surface-border sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <button onClick={() => navigate('/')} className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-navy-800 text-white font-bold text-sm flex items-center justify-center">
              BG
            </div>
            <div className="text-left">
              <div className="text-sm font-bold text-navy-900 leading-tight">{t('app.name')}</div>
              <div className="text-[11px] text-slate-500">{t('app.portalPublic')}</div>
            </div>
          </button>

          <nav className="hidden md:flex items-center gap-1">
            {[
              { to: '/register', label: t('nav.publicHome'), icon: <Home className="w-3.5 h-3.5" />, end: true },
              { to: '/register/organization', label: t('nav.publicOrg'), icon: <Building2 className="w-3.5 h-3.5" /> },
              { to: '/register/member', label: t('nav.publicShgMember'), icon: <Users className="w-3.5 h-3.5" /> },
              { to: '/register/track', label: t('nav.publicTrack'), icon: <FileSearch className="w-3.5 h-3.5" /> },
            ].map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end={l.end}
                className={({ isActive }) =>
                  `flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    isActive ? 'bg-navy-100 text-navy-900' : 'text-slate-600 hover:bg-slate-100'
                  }`
                }
              >
                {l.icon}
                {l.label}
              </NavLink>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <LanguageToggle compact />
            <Button size="sm" variant="outline" onClick={() => navigate('/login')}>
              {t('app.login')}
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-8">
        <Outlet />
      </main>

      <footer className="bg-white border-t border-surface-border py-4 px-4 text-center text-xs text-slate-500">
        {t('app.name')} • {t('app.tagline')} • {t('app.demoBanner')}
      </footer>
    </div>
  );
};
