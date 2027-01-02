import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  KeyRound,
  ShieldCheck,
  ShoppingBag,
  Store,
  Truck,
  Users,
} from 'lucide-react';
import { useApp } from '../../services/appContext';
import { Badge, Button, Card, FormField, LanguageToggle, inputCls } from '../../components/ui';
import { isPlatformAdmin, landingRouteForRoles, preferredRoleForRoute } from '../../domain/rbac';
import type { AppUser } from '../../domain/types';

export const BazarLoginPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { db, loginWithCredentials, loginAsUser, language } = useApp();

  const [email, setEmail] = useState('bazar@sahyadribachat.demo');
  const [password, setPassword] = useState('demo123');
  const [error, setError] = useState('');

  // Landing is decided by assigned roles/membership, never by email pattern.
  // Member-only users go to /member; bazar roles go to their Bazar section;
  // users without bazar access fall back to their admin/member portal.
  const landingForUser = (user: AppUser) => {
    const membership = db.memberships.find((m) => m.userId === user.id && m.active);
    const roleCodes = membership?.roleCodes ?? [];
    const route = landingRouteForRoles(roleCodes, db.roles, {
      isPlatformAdmin: isPlatformAdmin(user),
      preferBazar: true,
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
      setError(res.error || 'Invalid credentials');
      return;
    }
    navigate(landingForUser(res.user).route);
  };

  // Quick-login cards name an intended section, but the actual route is
  // validated against the user's real roles: if their roles grant the
  // intended section they land there (with that role active), otherwise
  // they land on the section their roles do grant.
  const handleQuickLogin = (userId: string, intendedTarget: string) => {
    const user = db.users.find((u) => u.id === userId && u.active);
    if (!user) return;
    const membership = db.memberships.find((m) => m.userId === user.id && m.active);
    const roleCodes = membership?.roleCodes ?? [];
    const intendedRole = preferredRoleForRoute(intendedTarget, roleCodes);
    if (intendedRole || isPlatformAdmin(user)) {
      loginAsUser(user.id, undefined, intendedRole);
      navigate(intendedTarget);
      return;
    }
    const landing = landingForUser(user);
    loginAsUser(user.id, undefined, landing.preferredRole);
    navigate(landing.route);
  };

  const bazarQuickLogins = [
    {
      title: 'Bazar Administrator',
      titleMr: 'बाजार प्रशासक',
      userId: 'usr_bazar_admin',
      badge: 'Full Bazar & Approvals',
      target: '/bazar',
    },
    {
      title: 'Bazar Manager / Org Admin',
      titleMr: 'बाजार व्यवस्थापक',
      userId: 'usr_orgadmin_a',
      badge: 'Sahyadri Federation',
      target: '/bazar',
    },
    {
      title: 'Bazar Checker (Approvals)',
      titleMr: 'बाजार तपासणी अधिकारी',
      userId: 'usr_bazar_checker',
      badge: 'Purchase Bill Checker',
      target: '/bazar/reports',
    },
    {
      title: 'Purchase Department',
      titleMr: 'खरेदी विभाग',
      userId: 'usr_bazar_purchase',
      badge: 'Bills, Inward & Creditors',
      target: '/bazar/purchase',
    },
    {
      title: 'Inventory Manager',
      titleMr: 'साठा व्यवस्थापक',
      userId: 'usr_bazar_inventory',
      badge: 'Stock, Scrap & Transfers',
      target: '/bazar/purchase',
    },
    {
      title: 'Registered Member Seller',
      titleMr: 'नोंदणीकृत विक्रेता सदस्या',
      userId: 'usr_shg_a',
      badge: 'Pragati Spices (Seller)',
      target: '/bazar/sellers',
    },
    {
      title: 'SHG Representative',
      titleMr: 'बचत गट प्रतिनिधी',
      userId: 'usr_acct_a',
      badge: 'SHG Bulk & Demands',
      target: '/bazar/storefront',
    },
    {
      title: 'Cluster Representative',
      titleMr: 'समूह प्रतिनिधी',
      userId: 'usr_cluster_a',
      badge: 'Cluster Bulk Orders',
      target: '/bazar/storefront',
    },
    {
      title: 'Registered Member Buyer',
      titleMr: 'नोंदणीकृत सदस्य खरेदीदार',
      userId: 'usr_member_a',
      badge: 'Member Storefront & Cart',
      target: '/bazar/storefront',
    },
  ];

  return (
    <div className="min-h-screen bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 flex flex-col justify-center p-4 py-8">
      <div className="max-w-5xl w-full mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <button
            onClick={() => navigate('/')}
            className="flex items-center gap-2.5 text-white hover:opacity-90"
          >
            <div className="w-10 h-10 rounded-xl bg-amber-400 text-navy-950 font-bold text-sm flex items-center justify-center shadow">
              <Store className="w-5 h-5" />
            </div>
            <div className="text-left">
              <div className="text-base font-bold leading-tight">{t('bazar.brandName')}</div>
              <div className="text-[11px] text-navy-200">{t('bazar.loginSubtitle')}</div>
            </div>
          </button>
          <div className="flex items-center gap-2">
            <LanguageToggle compact />
            <Button variant="outline" size="sm" onClick={() => navigate('/login')}>
              <ArrowLeft className="w-3.5 h-3.5" /> ERP Login
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
          <Card
            className="lg:col-span-2"
            title={t('bazar.loginTitle')}
            subtitle={language === 'mr' ? 'विद्यमान ईआरपी लॉगिन वापरून बाजार पोर्टलमध्ये प्रवेश करा' : 'Sign in with your existing ERP credentials — no separate password'}
          >
            <div className="mb-3 rounded-lg bg-navy-50 border border-navy-200 px-3 py-2 text-[11px] text-navy-800 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>Integrated with ERP Member, SHG, Cluster & RBAC Master</span>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <FormField label="Registered ERP Email" required>
                <input
                  type="email"
                  className={inputCls}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </FormField>
              <FormField label="ERP Password (demo123)" required>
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
                <KeyRound className="w-4 h-4" /> Sign In to {t('bazar.brandName')}
              </Button>
            </form>

            <div className="mt-4 pt-4 border-t border-surface-border text-xs text-slate-500 space-y-1.5">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-3.5 h-3.5 text-navy-700" />
                <span>Internal Member-to-Member, SHG & Cluster Trade</span>
              </div>
              <div className="flex items-center gap-2">
                <Truck className="w-3.5 h-3.5 text-navy-700" />
                <span>Strict Tenant Isolation & Maker-Checker Controls</span>
              </div>
            </div>
          </Card>

          <Card
            className="lg:col-span-3"
            title="Role-Wise Quick Bazar Sign-In (Demo)"
            subtitle="Click any Bazar role below to enter with mapped ERP user, tenant scope & permissions"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {bazarQuickLogins.map((q) => {
                const usr = db.users.find((u) => u.id === q.userId);
                return (
                  <button
                    key={q.userId}
                    type="button"
                    disabled={!usr}
                    onClick={() => handleQuickLogin(q.userId, q.target)}
                    className="p-3 rounded-lg border border-surface-border hover:border-navy-600 hover:bg-navy-50/60 transition-colors text-left flex flex-col justify-between gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-navy-900">
                          {language === 'mr' ? q.titleMr : q.title}
                        </p>
                        <p className="text-[11px] text-slate-600 mt-0.5">{usr?.name || q.userId}</p>
                        <p className="text-[10px] text-slate-400">{usr?.email}</p>
                      </div>
                      <Users className="w-4 h-4 text-navy-700 shrink-0" />
                    </div>
                    <Badge tone="navy">{usr ? q.badge : 'Unavailable in this demo data'}</Badge>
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
