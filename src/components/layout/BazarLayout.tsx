import React, { useState } from 'react';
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
    switchOrganization,
    switchRole,
    logout,
    resetDemoData,
    language,
    can,
    isPlatformMode,
  } = useApp();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const bazarEnabledGlobally = db.platformSettings.globalModules.bazar !== false;
  const bazarEnabledForOrg = isPlatformMode || currentOrg?.bazarEnabled !== false;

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
        can('bazar_admin', 'view').allowed ||
        can('bazar_reports', 'view').allowed ||
        can('bazar_purchase', 'view').allowed ||
        can('bazar_inventory', 'view').allowed ||
        can('bazar_seller', 'view').allowed,
    },
    {
      to: '/bazar/storefront',
      labelKey: 'bazar.storefront',
      icon: <ShoppingBag className="w-4 h-4" />,
      visible: can('bazar_storefront', 'view').allowed,
    },
    {
      to: '/bazar/orders',
      labelKey: 'bazar.ordersAndDemands',
      icon: <ClipboardList className="w-4 h-4" />,
      visible: can('bazar_storefront', 'view').allowed || can('bazar_demands', 'view').allowed || can('bazar_seller', 'view').allowed,
    },
    {
      to: '/bazar/sellers',
      labelKey: 'bazar.sellersAndProducts',
      icon: <PackageCheck className="w-4 h-4" />,
      visible: can('bazar_seller', 'view').allowed || can('bazar_admin', 'view').allowed,
    },
    {
      to: '/bazar/purchase',
      labelKey: 'bazar.purchaseAndStock',
      icon: <Boxes className="w-4 h-4" />,
      visible: can('bazar_purchase', 'view').allowed || can('bazar_inventory', 'view').allowed,
    },
    {
      to: '/bazar/creditors',
      labelKey: 'bazar.creditorsAndFormats',
      icon: <FileSpreadsheet className="w-4 h-4" />,
      visible: can('bazar_purchase', 'view').allowed || can('bazar_reports', 'view').allowed,
    },
    {
      to: '/bazar/sales',
      labelKey: 'bazar.salesAndPayments',
      icon: <CreditCard className="w-4 h-4" />,
      visible: can('bazar_sales', 'view').allowed || can('bazar_seller', 'view').allowed || can('bazar_storefront', 'view').allowed,
    },
    {
      to: '/bazar/reports',
      labelKey: 'bazar.reportsAndAudit',
      icon: <BarChart3 className="w-4 h-4" />,
      badgeCount: pendingApprovals,
      visible: can('bazar_reports', 'view').allowed || can('bazar_admin', 'view').allowed,
    },
  ].filter((item) => item.visible);

  const availableRoles = db.roles.filter((r) =>
    r.level === 'organization' && (r.organizationId === null || r.organizationId === currentOrg?.id)
  );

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
            onClick={() => navigate(currentMembership?.roleCodes.includes('member') ? '/member' : '/app')}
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
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-900 no-print">
          <div className="flex items-center gap-2 font-medium">
            <Store className="w-3.5 h-3.5 shrink-0" />
            <span>Bachat Gat Bazar • Internal SHG Ecosystem B2B & B2C Marketplace</span>
          </div>
          <button
            onClick={() => {
              if (window.confirm(t('app.resetConfirm'))) resetDemoData();
            }}
            className="inline-flex items-center gap-1 text-amber-900 hover:underline font-medium"
          >
            <RefreshCcw className="w-3 h-3" /> {t('app.resetDemo')}
          </button>
        </div>

        <header className="h-14 bg-white border-b border-surface-border px-3 sm:px-5 flex items-center justify-between gap-3 shrink-0 no-print">
          <div className="flex items-center gap-2.5 min-w-0">
            <button onClick={() => setMobileOpen(true)} className="lg:hidden p-1.5 rounded-lg text-navy-800 hover:bg-navy-50">
              <Menu className="w-5 h-5" />
            </button>
            <select
              value={currentOrg?.id || ''}
              onChange={(e) => switchOrganization(e.target.value)}
              className="text-xs font-medium bg-navy-50 border border-surface-border rounded-lg px-2.5 py-1.5 text-navy-900 max-w-[240px] truncate"
            >
              {db.organizations.map((o) => (
                <option key={o.id} value={o.id}>
                  {language === 'mr' ? o.nameMr : o.nameEn}
                </option>
              ))}
            </select>
            {currentUser?.isPlatformUser && currentOrg && (
              <select
                value={currentMembership?.roleCodes[0] || 'bazar_admin'}
                onChange={(e) => switchRole(e.target.value)}
                className="hidden md:block text-xs bg-white border border-surface-border rounded-lg px-2.5 py-1.5 text-slate-700"
              >
                {availableRoles.map((r) => (
                  <option key={r.id} value={r.code}>
                    Role: {language === 'mr' ? r.nameMr : r.nameEn}
                  </option>
                ))}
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
              <AccessRestricted reason="Bachat Gat Bazar is disabled at Platform or Organization settings." />
            ) : (
              <Outlet />
            )}
          </div>
        </main>
      </div>
    </div>
  );
};
