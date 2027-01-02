import React, { useState } from 'react';
import i18n from '../../i18n';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  BarChart3,
  Boxes,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  CreditCard,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Menu,
  PackageCheck,
  RefreshCcw,
  ShoppingBag,
  Store,
  X,
} from 'lucide-react';
import { useApp } from '../../services/appContext';
import { AccessRestricted, Badge, LanguageToggle } from '../ui';
import {
  effectivePortalRoleCodes,
  hasRolePermission,
  landingRouteForRoles,
  type PortalAccessContext,
} from '../../domain/rbac';
import type { PermissionResource } from '../../domain/types';

interface BazarNavItem {
  to: string;
  labelKey: string;
  icon: React.ReactNode;
  end?: boolean;
  visible: boolean;
  badgeCount?: number;
}

export const BazarLayout: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const {
    db,
    currentUser,
    currentOrg,
    currentMembership,
    session,
    switchOrganization,
    switchRole,
    logout,
    resetDemoData,
    language,
    isPlatformMode,
    isPlatformAdmin,
    demoMode,
    setDemoMode,
    canResetDemoData,
  } = useApp();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const bazarEnabledGlobally = db.platformSettings.globalModules.bazar !== false;
  const bazarEnabledForOrg = isPlatformMode || currentOrg?.bazarEnabled !== false;

  const accessCtx: PortalAccessContext = {
    user: currentUser,
    membership: currentMembership,
    activeRoleCode: session.activeRoleCode,
    roles: db.roles,
    demoMode,
  };
  // Nav visibility follows assigned roles (Demo Mode: impersonated role only).
  const hasPerm = (resources: PermissionResource[]) =>
    isPlatformAdmin ||
    hasRolePermission(db.roles, effectivePortalRoleCodes(accessCtx), resources, 'view');

  const pendingApprovals = (db.bazar?.approvals || []).filter(
    (a) => (!currentOrg || a.organizationId === currentOrg.id) && a.status === 'pending'
  ).length;

  const navItems: BazarNavItem[] = [
    {
      to: '/bazar',
      labelKey: 'bazar.dashboard',
      icon: <LayoutDashboard className="w-4 h-4" />,
      end: true,
      visible:
        hasPerm(['bazar_admin']) ||
        hasPerm(['bazar_reports']) ||
        hasPerm(['bazar_purchase']) ||
        hasPerm(['bazar_inventory']) ||
        hasPerm(['bazar_seller']),
    },
    {
      to: '/bazar/storefront',
      labelKey: 'bazar.storefront',
      icon: <ShoppingBag className="w-4 h-4" />,
      visible: hasPerm(['bazar_storefront']),
    },
    {
      to: '/bazar/orders',
      labelKey: 'bazar.ordersAndDemands',
      icon: <ClipboardList className="w-4 h-4" />,
      visible: hasPerm(['bazar_storefront']) || hasPerm(['bazar_demands']) || hasPerm(['bazar_seller']),
    },
    {
      to: '/bazar/sellers',
      labelKey: 'bazar.sellersAndProducts',
      icon: <PackageCheck className="w-4 h-4" />,
      visible: hasPerm(['bazar_seller']) || hasPerm(['bazar_admin']),
    },
    {
      to: '/bazar/purchase',
      labelKey: 'bazar.purchaseAndStock',
      icon: <Boxes className="w-4 h-4" />,
      visible: hasPerm(['bazar_purchase']) || hasPerm(['bazar_inventory']),
    },
    {
      to: '/bazar/creditors',
      labelKey: 'bazar.creditorsAndFormats',
      icon: <FileSpreadsheet className="w-4 h-4" />,
      visible: hasPerm(['bazar_purchase']) || hasPerm(['bazar_reports']),
    },
    {
      to: '/bazar/sales',
      labelKey: 'bazar.salesAndPayments',
      icon: <CreditCard className="w-4 h-4" />,
      visible: hasPerm(['bazar_sales']) || hasPerm(['bazar_seller']) || hasPerm(['bazar_storefront']),
    },
    {
      to: '/bazar/reports',
      labelKey: 'bazar.reportsAndAudit',
      icon: <BarChart3 className="w-4 h-4" />,
      badgeCount: pendingApprovals,
      visible: hasPerm(['bazar_reports']) || hasPerm(['bazar_admin']),
    },
  ].filter((item) => item.visible);

  // Org switcher: own memberships only, unless Demo Mode is explicitly ON.
  const myOrganizations = db.organizations.filter((o) =>
    db.memberships.some((m) => m.userId === currentUser?.id && m.organizationId === o.id && m.active)
  );
  const switchableOrganizations = demoMode ? db.organizations : myOrganizations;
  const orgSwitcherLocked = !demoMode && switchableOrganizations.length <= 1;

  // Role switcher: assigned roles only, unless Demo Mode is explicitly ON.
  const availableRoles = demoMode
    ? db.roles.filter(
        (r) => r.level === 'organization' && (r.organizationId === null || r.organizationId === currentOrg?.id)
      )
    : db.roles.filter(
        (r) =>
          (currentMembership?.roleCodes.includes(r.code) ?? false) &&
          (r.organizationId === null || r.organizationId === currentOrg?.id)
      );
  const showRoleSwitcher = demoMode || availableRoles.length > 1;

  const backRoute = landingRouteForRoles(effectivePortalRoleCodes(accessCtx), db.roles, {
    isPlatformAdmin,
    hasLinkedMember: Boolean(currentMembership?.linkedMemberId),
  });

  const sidebarContent = (
    <div className="flex flex-col h-full bg-navy-900 text-navy-100 select-none">
      <div className="h-14 flex items-center justify-between px-4 border-b border-navy-800 shrink-0">
        <button onClick={() => navigate('/bazar/storefront')} className="flex items-center gap-2.5 overflow-hidden text-left">
          <div className="w-8 h-8 rounded-lg bg-amber-400 text-navy-950 font-bold text-xs flex items-center justify-center shrink-0">
            <Store className="w-4 h-4" />
          </div>
          {!collapsed && (
            <div className="truncate">
              <div className="text-sm font-bold text-white leading-tight truncate">{t('bazar.brandName')}</div>
              <div className="text-[10px] text-navy-300 truncate">{t('bazar.bazarMenu')}</div>
            </div>
          )}
        </button>
        <button onClick={() => setMobileOpen(false)} className="lg:hidden p-1 text-navy-300 hover:text-white">
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-1">
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={() => setMobileOpen(false)}
            className={({ isActive }) =>
              `flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                isActive
                  ? 'bg-navy-700 text-white shadow-sm'
                  : 'text-navy-200 hover:bg-navy-800 hover:text-white'
              }`
            }
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <span className="shrink-0">{item.icon}</span>
              {!collapsed && <span className="truncate">{t(item.labelKey)}</span>}
            </span>
            {!collapsed && item.badgeCount && item.badgeCount > 0 ? (
              <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-amber-500 text-navy-950 font-bold">
                {item.badgeCount}
              </span>
            ) : null}
          </NavLink>
        ))}

        <div className="pt-4 mt-4 border-t border-navy-800">
          <button
            onClick={() => navigate(backRoute.startsWith('/bazar') ? '/bazar/storefront' : backRoute)}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-amber-300 hover:bg-navy-800"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            {!collapsed && <span className="truncate">{t('bazar.backToErp')}</span>}
          </button>
        </div>
      </nav>

      <div className="hidden lg:flex items-center justify-between px-3 py-2.5 border-t border-navy-800">
        {!collapsed && (
          <span className="text-[11px] text-navy-300 truncate">{currentUser?.name}</span>
        )}
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="p-1.5 rounded-lg text-navy-300 hover:text-white hover:bg-navy-800"
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-surface-muted">
      <aside className={`hidden lg:block shrink-0 transition-all duration-200 ${collapsed ? 'w-[68px]' : 'w-64'}`}>
        {sidebarContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full">{sidebarContent}</div>
          <div className="flex-1 bg-navy-950/60" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <div
          className={`border-b px-4 py-1 flex flex-wrap items-center justify-between gap-2 text-[11px] no-print ${
            demoMode
              ? 'bg-rose-100 border-rose-300 text-rose-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2 font-medium">
            <Store className="w-3.5 h-3.5 shrink-0" />
            <span>{i18n.t('ui.bachatGatBazarInternalShgEcosystemB2bB2cMarketplace')}</span>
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
            {demoMode && (
              <span className="font-semibold">
                {language === 'mr'
                  ? '⚠ डेमो मोड चालू आहे — बदललेल्या संस्था/भूमिका खऱ्या परवानग्या नाहीत'
                  : '⚠ Demo Mode is ON — switched organization/role is not your real permission'}
              </span>
            )}
          </div>
          {canResetDemoData && (
            <button
              onClick={() => {
                if (window.confirm(t('app.resetConfirm'))) resetDemoData();
              }}
              className="inline-flex items-center gap-1 hover:underline font-medium"
            >
              <RefreshCcw className="w-3 h-3" /> {t('app.resetDemo')}
            </button>
          )}
        </div>

        <header className="h-14 bg-white border-b border-surface-border px-3 sm:px-5 flex items-center justify-between gap-3 shrink-0 no-print">
          <div className="flex items-center gap-2.5 min-w-0">
            <button onClick={() => setMobileOpen(true)} className="lg:hidden p-1.5 rounded-lg text-navy-800 hover:bg-navy-50">
              <Menu className="w-5 h-5" />
            </button>
            <select
              value={currentOrg?.id || ''}
              onChange={(e) => switchOrganization(e.target.value)}
              disabled={orgSwitcherLocked}
              aria-label={`${t('app.switchOrg')}${demoMode ? i18n.t('ui.demoModeSuffix') : ''}`}
              title={
                demoMode
                  ? 'Demo Mode: switching organization for exploration only'
                  : orgSwitcherLocked
                    ? 'Locked to your own organization'
                    : undefined
              }
              className={`text-xs font-medium border rounded-lg px-2.5 py-1.5 max-w-[240px] truncate disabled:opacity-80 ${
                demoMode
                  ? 'bg-rose-50 border-rose-400 text-rose-900'
                  : 'bg-navy-50 border-surface-border text-navy-900'
              }`}
            >
              {switchableOrganizations.map((o) => (
                <option key={o.id} value={o.id}>
                  {language === 'mr' ? o.nameMr : o.nameEn}
                </option>
              ))}
              {currentOrg && !switchableOrganizations.some((o) => o.id === currentOrg.id) && (
                <option value={currentOrg.id}>
                  {language === 'mr' ? currentOrg.nameMr : currentOrg.nameEn}
                </option>
              )}
            </select>
            {showRoleSwitcher && currentOrg && (
              <select
                value={session.activeRoleCode || ''}
                onChange={(e) => switchRole(e.target.value)}
                aria-label={`${t('app.switchRole')}${demoMode ? i18n.t('ui.demoModeSuffix') : ''}`}
                title={demoMode ? 'Demo Mode: switching role for exploration only' : undefined}
                className={`${demoMode ? 'block' : 'hidden md:block'} text-xs border rounded-lg px-2.5 py-1.5 max-w-[150px] md:max-w-none ${
                  demoMode
                    ? 'bg-rose-50 border-rose-400 text-rose-900'
                    : 'bg-white border-surface-border text-slate-700'
                }`}
              >
                {availableRoles.map((r) => (
                  <option key={r.id} value={r.code}>
                    {i18n.t('ui.roleColon', { role: language === 'mr' ? r.nameMr : r.nameEn })}
                  </option>
                ))}
                {session.activeRoleCode &&
                  !availableRoles.some((r) => r.code === session.activeRoleCode) && (
                    <option value={session.activeRoleCode}>{i18n.t('ui.roleColon', { role: session.activeRoleCode })}</option>
                  )}
              </select>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            {currentMembership?.roleCodes.slice(0, 2).map((rc) => (
              <Badge key={rc} tone="navy">{rc}</Badge>
            ))}
            <LanguageToggle compact />
            <button
              onClick={() => {
                logout();
                navigate('/bazar/login');
              }}
              className="p-2 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50"
              title={t('app.logout')}
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="max-w-7xl mx-auto">
            {!bazarEnabledGlobally || !bazarEnabledForOrg ? (
              <AccessRestricted reason={i18n.t('ui.bachatGatBazarIsDisabledAtPlatformOrOrganiza602996')}/>
            ) : (
              <Outlet />
            )}
          </div>
        </main>
      </div>
    </div>
  );
};
