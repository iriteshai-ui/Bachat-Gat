import React, { useState } from 'react';
import i18n from '../../i18n';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  Award,
  BadgeIndianRupee,
  Bell,
  Building2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  FileSpreadsheet,
  FolderKanban,
  Globe2,
  Landmark,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  PiggyBank,
  Receipt,
  RefreshCcw,
  Settings,
  ShieldCheck,
  Sliders,
  Store,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '../../services/appContext';
import { Badge, LanguageToggle } from '../ui';
import {
  hasBazarAccess,
  hasMemberPortalAccess,
  type PortalAccessContext,
} from '../../domain/rbac';

interface NavItem {
  to: string;
  labelKey: string;
  icon: React.ReactNode;
  end?: boolean;
  badgeCount?: number;
}

export const AdminLayout: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const {
    db,
    currentUser,
    currentOrg,
    currentMembership,
    currentPlan,
    isPlatformMode,
    isPlatformAdmin,
    demoMode,
    setDemoMode,
    canResetDemoData,
    session,
    language,
    switchOrganization,
    switchRole,
    logout,
    resetDemoData,
    mutateDb,
  } = useApp();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const pendingApprovalsCount = currentOrg
    ? db.approvalRequests.filter((a) => a.organizationId === currentOrg.id && a.status === 'pending').length
    : 0;
  const pendingOrgAppsCount = db.organizationApplications.filter(
    (a) => a.status === 'submitted' || a.status === 'under_review'
  ).length;

  const myNotifications = db.notifications.filter((n) =>
    isPlatformMode ? n.organizationId === null : n.organizationId === currentOrg?.id || n.organizationId === null
  );
  const unreadCount = myNotifications.filter((n) => !n.read).length;

  const navGroups: { titleKey: string; items: NavItem[] }[] = isPlatformMode
    ? [
        {
          titleKey: 'nav.groupPlatform',
          items: [
            { to: '/app/platform', labelKey: 'nav.platformDashboard', icon: <LayoutDashboard className="w-4 h-4" />, end: true },
            { to: '/app/platform/orgs', labelKey: 'nav.platformOrgs', icon: <Building2 className="w-4 h-4" />, badgeCount: pendingOrgAppsCount },
            { to: '/app/platform/plans', labelKey: 'nav.platformPlans', icon: <CreditCard className="w-4 h-4" /> },
            { to: '/app/platform/settings', labelKey: 'nav.platformSettings', icon: <Settings className="w-4 h-4" /> },
            { to: '/app/audit-logs', labelKey: 'nav.auditLogs', icon: <Activity className="w-4 h-4" /> },
          ],
        },
      ]
    : [
        {
          titleKey: 'nav.groupOverview',
          items: [{ to: '/app', labelKey: 'nav.dashboard', icon: <LayoutDashboard className="w-4 h-4" />, end: true }],
        },
        {
          titleKey: 'nav.groupOrg',
          items: [
            { to: '/app/organization', labelKey: 'nav.organizations', icon: <Building2 className="w-4 h-4" /> },
            { to: '/app/clusters', labelKey: 'nav.clusters', icon: <Layers className="w-4 h-4" /> },
            { to: '/app/shgs', labelKey: 'nav.shgs', icon: <FolderKanban className="w-4 h-4" /> },
            { to: '/app/members', labelKey: 'nav.members', icon: <Users className="w-4 h-4" />, end: true },
            { to: '/app/members/register', labelKey: 'nav.memberRegister', icon: <FileSpreadsheet className="w-4 h-4" /> },
          ],
        },
        {
          titleKey: 'nav.groupFinance',
          items: [
            { to: '/app/savings', labelKey: 'nav.savings', icon: <PiggyBank className="w-4 h-4" />, end: true },
            { to: '/app/savings/entries', labelKey: 'nav.savingsEntries', icon: <PiggyBank className="w-4 h-4" /> },
            { to: '/app/savings/ledger', labelKey: 'nav.savingsLedger', icon: <Wallet className="w-4 h-4" /> },
            { to: '/app/loans', labelKey: 'nav.loans', icon: <BadgeIndianRupee className="w-4 h-4" />, end: true },
            { to: '/app/loans/list', labelKey: 'nav.loansList', icon: <BadgeIndianRupee className="w-4 h-4" /> },
            { to: '/app/transactions', labelKey: 'nav.transactions', icon: <Receipt className="w-4 h-4" />, end: true },
            { to: '/app/transactions/micro-bank', labelKey: 'nav.microBankLedger', icon: <Landmark className="w-4 h-4" /> },
            { to: '/app/transactions/cash-bank', labelKey: 'nav.cashBankBook', icon: <Landmark className="w-4 h-4" /> },
            { to: '/app/banking', labelKey: 'nav.banking', icon: <Landmark className="w-4 h-4" /> },
            { to: '/app/fixed-deposits', labelKey: 'nav.fixedDeposits', icon: <Wallet className="w-4 h-4" /> },
            { to: '/app/expenses', labelKey: 'nav.expenses', icon: <CreditCard className="w-4 h-4" /> },
            { to: '/app/dividends', labelKey: 'nav.dividends', icon: <Award className="w-4 h-4" /> },
          ],
        },
        {
          titleKey: 'nav.groupReports',
          items: [
            { to: '/app/reports/formats', labelKey: 'nav.reportsFormats', icon: <FileSpreadsheet className="w-4 h-4" /> },
            { to: '/app/reports', labelKey: 'nav.reports', icon: <FileSpreadsheet className="w-4 h-4" />, end: true },
            { to: '/app/reports/directory', labelKey: 'nav.reportsDirectory', icon: <FileSpreadsheet className="w-4 h-4" /> },
            { to: '/app/approvals', labelKey: 'nav.approvals', icon: <CheckSquare className="w-4 h-4" />, badgeCount: pendingApprovalsCount },
            { to: '/app/audit-logs', labelKey: 'nav.auditLogs', icon: <Activity className="w-4 h-4" /> },
          ],
        },
        {
          titleKey: 'nav.groupConfig',
          items: [
            { to: '/app/users-roles', labelKey: 'nav.usersRoles', icon: <ShieldCheck className="w-4 h-4" /> },
            { to: '/app/customization', labelKey: 'nav.customization', icon: <Sliders className="w-4 h-4" /> },
            { to: '/app/settings', labelKey: 'nav.settings', icon: <Settings className="w-4 h-4" /> },
          ],
        },
      ];

  const accessCtx: PortalAccessContext = {
    user: currentUser,
    membership: currentMembership,
    activeRoleCode: session.activeRoleCode,
    roles: db.roles,
    demoMode,
  };
  const showBazarLink = hasBazarAccess(accessCtx);
  const showMemberLink = hasMemberPortalAccess(accessCtx);

  // Org switcher: own memberships only, unless Demo Mode is explicitly ON.
  const myOrganizations = db.organizations.filter((o) =>
    db.memberships.some((m) => m.userId === currentUser?.id && m.organizationId === o.id && m.active)
  );
  const switchableOrganizations = demoMode ? db.organizations : myOrganizations;
  const orgSwitcherLocked = !demoMode && switchableOrganizations.length <= 1 && !isPlatformAdmin;

  // Role switcher: assigned roles only, unless Demo Mode is explicitly ON.
  const availableRoles = demoMode
    ? db.roles.filter((r) =>
        isPlatformMode
          ? r.level === 'platform'
          : r.level === 'organization' && (r.organizationId === null || r.organizationId === currentOrg?.id)
      )
    : db.roles.filter((r) =>
        isPlatformMode
          ? r.code === (currentUser?.platformRoleCode || 'platform_super_admin')
          : (currentMembership?.roleCodes.includes(r.code) ?? false) &&
            (r.organizationId === null || r.organizationId === currentOrg?.id)
      );
  const roleSwitcherLocked = !demoMode && availableRoles.length <= 1;

  const sidebarContent = (
    <div className="flex flex-col h-full bg-navy-900 text-navy-100 select-none">
      {/* Brand */}
      <div className="h-14 flex items-center justify-between px-4 border-b border-navy-800 shrink-0">
        <button
          onClick={() => navigate(isPlatformMode ? '/app/platform' : '/app')}
          className="flex items-center gap-2.5 overflow-hidden text-left"
        >
          <div className="w-8 h-8 rounded-lg bg-white text-navy-900 font-bold text-xs flex items-center justify-center shrink-0">
            {currentOrg?.logoText || 'BG'}
          </div>
          {!collapsed && (
            <div className="truncate">
              <div className="text-sm font-bold text-white leading-tight truncate">
                {t('app.name')}
              </div>
              <div className="text-[10px] text-navy-300 truncate">
                {isPlatformMode ? t('app.platformAdmin') : currentPlan?.nameEn || 'SaaS ERP'}
              </div>
            </div>
          )}
        </button>
        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1 text-navy-300 hover:text-white"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Nav Groups */}
      <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-4">
        {showBazarLink && (
          <div className="px-1">
            <button
              onClick={() => {
                setMobileOpen(false);
                navigate('/bazar');
              }}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-semibold bg-amber-400/15 text-amber-300 border border-amber-400/30 hover:bg-amber-400/25 transition-colors"
            >
              <Store className="w-4 h-4 shrink-0" />
              {!collapsed && <span className="truncate">{t('bazar.brandName')} →</span>}
            </button>
          </div>
        )}
        {navGroups.map((group) => (
          <div key={group.titleKey}>
            {!collapsed && (
              <p className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-navy-400">
                {t(group.titleKey)}
              </p>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={() => setMobileOpen(false)}
                  title={collapsed ? t(item.labelKey) : undefined}
                  className={({ isActive }) =>
                    `flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                      isActive
                        ? 'bg-navy-700 text-white shadow-sm'
                        : 'text-navy-200 hover:bg-navy-800 hover:text-white'
                    }`
                  }
                >
                  <span className="shrink-0">{item.icon}</span>
                  {!collapsed && <span className="flex-1 truncate">{t(item.labelKey)}</span>}
                  {!collapsed && item.badgeCount !== undefined && item.badgeCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-navy-950 text-[10px] font-bold">
                      {item.badgeCount}
                    </span>
                  )}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      {/* Portal Quick Links & Collapse */}
      <div className="p-2 border-t border-navy-800 space-y-1 shrink-0">
        {!collapsed && (
          <div className="grid grid-cols-2 gap-1 px-1 pb-1">
            {showMemberLink && (
              <button
                onClick={() => navigate('/member')}
                className="text-[11px] py-1.5 px-2 rounded bg-navy-800 hover:bg-navy-700 text-navy-100 truncate"
              >
                {t('app.portalMember')}
              </button>
            )}
            <button
              onClick={() => navigate('/register')}
              className="text-[11px] py-1.5 px-2 rounded bg-navy-800 hover:bg-navy-700 text-navy-100 truncate"
            >
              {t('app.portalPublic')}
            </button>
          </div>
        )}
        <button
          onClick={() => setCollapsed((c) => !c)}
          className="hidden lg:flex w-full items-center justify-center gap-1.5 py-1.5 rounded-lg text-navy-300 hover:bg-navy-800 hover:text-white text-xs"
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <><ChevronLeft className="w-4 h-4" /><span>{i18n.t('ui.collapse')}</span></>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="h-screen flex overflow-hidden bg-surface-muted">
      {/* Desktop Sidebar */}
      <aside className={`hidden lg:block shrink-0 transition-all duration-200 ${collapsed ? 'w-[68px]' : 'w-60'}`}>
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full">{sidebarContent}</div>
          <div className="flex-1 bg-navy-950/60" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Demo Environment Bar */}
        <div
          className={`border-b px-4 py-1 flex flex-wrap items-center justify-between gap-2 text-[11px] no-print ${
            demoMode
              ? 'bg-rose-100 border-rose-300 text-rose-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2 font-medium">
            <Globe2 className="w-3.5 h-3.5 shrink-0" />
            <span>{t('app.demoBanner')}</span>
            <span className="hidden md:inline opacity-80">• {t('app.orgIsolated')}</span>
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

        {/* Top Header */}
        <header className="h-14 bg-white border-b border-surface-border px-3 sm:px-5 flex items-center justify-between gap-3 shrink-0 no-print">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 rounded-lg text-navy-800 hover:bg-navy-50"
            >
              <Menu className="w-5 h-5" />
            </button>

            {/* Tenant Switcher */}
            <div className="flex items-center gap-2 min-w-0">
              <select
                value={isPlatformMode ? '__PLATFORM__' : currentOrg?.id || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  switchOrganization(val);
                  navigate(val === '__PLATFORM__' ? '/app/platform' : '/app');
                }}
                disabled={orgSwitcherLocked}
                aria-label={`${t('app.switchOrg')}${demoMode ? i18n.t('ui.demoModeSuffix') : ''}`}
                title={
                  demoMode
                    ? 'Demo Mode: switching organization for exploration only'
                    : orgSwitcherLocked
                      ? 'Locked to your own organization'
                      : undefined
                }
                className={`text-xs font-medium border rounded-lg px-2.5 py-1.5 max-w-[180px] sm:max-w-[260px] truncate focus:outline-none focus:ring-2 focus:ring-navy-500/30 disabled:opacity-80 ${
                  demoMode
                    ? 'bg-rose-50 border-rose-400 text-rose-900'
                    : 'bg-navy-50 border-surface-border text-navy-900'
                }`}
              >
                {isPlatformAdmin && (
                  <option value="__PLATFORM__">⚡ {t('app.platformAdmin')}</option>
                )}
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

              {/* Role Switcher (assigned roles; all roles only in Demo Mode) */}
              <select
                value={session.activeRoleCode || ''}
                onChange={(e) => switchRole(e.target.value)}
                disabled={roleSwitcherLocked}
                aria-label={`${t('app.switchRole')}${demoMode ? i18n.t('ui.demoModeSuffix') : ''}`}
                title={
                  demoMode
                    ? 'Demo Mode: switching role for exploration only'
                    : roleSwitcherLocked
                      ? 'Locked to your assigned role'
                      : undefined
                }
                className={`${demoMode ? 'block' : 'hidden sm:block'} text-xs font-medium border rounded-lg px-2.5 py-1.5 max-w-[140px] sm:max-w-[175px] truncate focus:outline-none focus:ring-2 focus:ring-navy-500/30 disabled:opacity-80 ${
                  demoMode
                    ? 'bg-rose-50 border-rose-400 text-rose-900'
                    : 'bg-white border-surface-border text-slate-700'
                }`}
              >
                {availableRoles.map((r) => (
                  <option key={r.code} value={r.code}>
                    {language === 'mr' ? r.nameMr : r.nameEn}
                  </option>
                ))}
                {session.activeRoleCode &&
                  !availableRoles.some((r) => r.code === session.activeRoleCode) && (
                    <option value={session.activeRoleCode}>{session.activeRoleCode}</option>
                  )}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <LanguageToggle compact />

            {/* Notifications */}
            <div className="relative">
              <button
                onClick={() => setNotifOpen((o) => !o)}
                className="relative p-2 rounded-lg text-slate-600 hover:bg-navy-50 hover:text-navy-900"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-rose-600" />
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 bg-white border border-surface-border rounded-xl shadow-elevated z-40 overflow-hidden">
                  <div className="flex items-center justify-between px-4 py-2.5 border-b border-surface-border">
                    <span className="text-xs font-semibold text-navy-900">{t('app.notifications')}</span>
                    <button
                      onClick={() => {
                        const myIds = new Set(myNotifications.map((n) => n.id));
                        mutateDb((prev) => ({
                          ...prev,
                          notifications: prev.notifications.map((n) =>
                            myIds.has(n.id) ? { ...n, read: true } : n
                          ),
                        }));
                      }}
                      className="text-[11px] text-navy-700 hover:underline"
                    >
                      {t('app.markAllRead')}
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-surface-border">
                    {myNotifications.length === 0 ? (
                      <p className="p-4 text-xs text-slate-400 text-center">{t('app.noData')}</p>
                    ) : (
                      myNotifications.map((n) => (
                        <div key={n.id} className={`p-3 text-xs ${n.read ? 'bg-white' : 'bg-navy-50/60'}`}>
                          <p className="font-semibold text-navy-900">{language === 'mr' ? n.titleMr : n.titleEn}</p>
                          <p className="text-slate-600 mt-0.5">{language === 'mr' ? n.messageMr : n.messageEn}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="hidden md:flex items-center gap-2 pl-2 border-l border-surface-border">
              <div className="text-right leading-tight">
                <p className="text-xs font-semibold text-navy-900">
                  {language === 'mr' ? currentUser?.nameMr || currentUser?.name : currentUser?.name}
                </p>
                <Badge tone="navy">{session.activeRoleCode?.replace(/_/g, ' ') || i18n.t('ui.guest')}</Badge>
              </div>
            </div>

            <button
              onClick={() => {
                logout();
                navigate('/');
              }}
              title={t('app.logout')}
              className="p-2 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Scrollable Workspace */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="max-w-[1440px] mx-auto">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
};
