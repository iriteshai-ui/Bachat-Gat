import React, { useState } from 'react';
import i18n from '../i18n';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, KeyRound, ShieldCheck } from 'lucide-react';
import { useApp } from '../services/appContext';
import { Button, Card, FormField, LanguageToggle, inputCls } from '../components/ui';
import { isPlatformAdmin, landingRouteForRoles, preferredRoleForRoute } from '../domain/rbac';
import type { AppUser } from '../domain/types';

export const LoginPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { db, loginWithCredentials, loginAsUser } = useApp();
  const [email, setEmail] = useState('admin@sahyadribachat.demo');
  const [password, setPassword] = useState('demo123');
  const [error, setError] = useState('');

  // Landing is decided by assigned roles/membership, never by email pattern.
  const landingForUser = (user: AppUser) => {
    const membership = db.memberships.find((m) => m.userId === user.id && m.active);
    const roleCodes = membership?.roleCodes ?? [];
    const route = landingRouteForRoles(roleCodes, db.roles, {
      isPlatformAdmin: isPlatformAdmin(user),
      hasLinkedMember: Boolean(membership?.linkedMemberId),
    });
    return { route, roleCodes, preferredRole: preferredRoleForRoute(route, roleCodes) };
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const candidate = db.users.find(
      (u) => u.email.toLowerCase() === email.trim().toLowerCase() && u.active
    );
    const landing = candidate ? landingForUser(candidate) : null;
    const res = loginWithCredentials(
      email,
      password,
      landing?.preferredRole ? [landing.preferredRole] : undefined
    );
    if (!res.ok || !res.user) {
      setError(res.error || i18n.t('ui.loginFailed'));
      return;
    }
    navigate(landingForUser(res.user).route);
  };

  return (
    <div className="min-h-screen bg-surface-muted flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-4xl">
        <div className="flex items-center justify-between mb-6">
          <button onClick={() => navigate('/')} className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-navy-800 text-white font-bold text-sm flex items-center justify-center">
              BG
            </div>
            <div className="text-left">
              <div className="text-sm font-bold text-navy-900">{t('app.name')}</div>
              <div className="text-[11px] text-slate-500">{t('app.tagline')}</div>
            </div>
          </button>
          <LanguageToggle compact />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <Card
            title={t('app.login')}
            subtitle={i18n.t('ui.demoAuthenticationPasswordForAllAccountsDemo123')}>
            <div className="mb-4 p-3 rounded-lg bg-amber-50 border border-amber-200 flex items-start gap-2 text-xs text-amber-900">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{t('app.demoBanner')}</span>
            </div>
            <form onSubmit={handleSubmit} className="space-y-3">
              <FormField label={i18n.t('ui.email')} required>
                <input
                  type="email"
                  className={inputCls}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </FormField>
              <FormField label={i18n.t('ui.passwordDemo123')} required>
                <input
                  type="password"
                  className={inputCls}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </FormField>
              {error && <p className="text-xs text-rose-600 font-medium">{error}</p>}
              <Button type="submit" className="w-full">
                <KeyRound className="w-4 h-4" /> {t('app.login')}
              </Button>
            </form>
            <div className="mt-4 pt-4 border-t border-surface-border text-xs text-slate-500 flex flex-wrap justify-between gap-2">
              <button onClick={() => navigate('/bazar/login')} className="text-amber-700 hover:underline font-semibold">
                {t('bazar.brandName')} Login →
              </button>
              <button onClick={() => navigate('/register')} className="text-navy-700 hover:underline font-medium">
                {t('app.portalPublic')} →
              </button>
              <button onClick={() => navigate('/')} className="hover:underline">
                ← Home
              </button>
            </div>
          </Card>

          <Card
            title={i18n.t('ui.allDemoAccounts')} subtitle={i18n.t('ui.clickAnyRowToSignInImmediatelyWithThatRoleTenant')}>
            <div className="space-y-1.5 max-h-[340px] overflow-y-auto pr-1">
              {db.users.map((u) => {
                const membership = db.memberships.find((m) => m.userId === u.id && m.active);
                const org = membership ? db.organizations.find((o) => o.id === membership.organizationId) : null;
                const roleLabel = u.isPlatformUser
                  ? u.platformRoleCode
                  : membership?.roleCodes.join(', ');
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => {
                      const landing = landingForUser(u);
                      loginAsUser(u.id, undefined, landing.preferredRole);
                      navigate(landing.route);
                    }}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-surface-border hover:border-navy-500 hover:bg-navy-50/50 transition-colors text-left"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-navy-700 shrink-0" />
                        <span className="text-xs font-semibold text-navy-900 truncate">{u.name}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 truncate">{u.email}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-[10px] font-semibold text-navy-800 uppercase">{roleLabel}</p>
                      <p className="text-[10px] text-slate-500">{org ? org.code : 'PLATFORM'}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};
