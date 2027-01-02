import React from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppProvider, useApp } from './services/appContext';
import { AccessRestricted, ToastContainer } from './components/ui';
import {
  effectivePortalRoleCodes,
  hasAdminPortalAccess,
  hasBazarAccess,
  hasMemberPortalAccess,
  hasRolePermission,
  landingRouteForRoles,
  type PortalAccessContext,
} from './domain/rbac';
import type { PermissionResource } from './domain/types';
import {
  evaluateModuleAccess,
  getPlanForOrg,
  isOrgSuspended,
  orgAccessDecision,
  type EntitlementContext,
  type ModuleKey,
} from './domain/entitlements';
import { AdminLayout } from './components/layout/AdminLayout';
import { BazarLayout } from './components/layout/BazarLayout';
import { MemberLayout } from './components/layout/MemberLayout';
import { PublicLayout } from './components/layout/PublicLayout';

import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { BazarLoginPage } from './pages/bazar/BazarLoginPage';
import { BazarDashboardPage } from './pages/bazar/BazarDashboardPage';
import { BazarStorefrontPage } from './pages/bazar/BazarStorefrontPage';
import { BazarSellersProductsPage } from './pages/bazar/BazarSellersProductsPage';
import { BazarOrdersDemandsPage } from './pages/bazar/BazarOrdersDemandsPage';
import { BazarPurchaseInventoryPage } from './pages/bazar/BazarPurchaseInventoryPage';
import { BazarCreditorsReportsPage } from './pages/bazar/BazarCreditorsReportsPage';
import { BazarSalesPaymentsPage } from './pages/bazar/BazarSalesPaymentsPage';
import { BazarReportsAuditPage } from './pages/bazar/BazarReportsAuditPage';
import {
  PlatformDashboard,
  PlatformOrgsPage,
  PlatformPlansPage,
  PlatformSettingsPage,
} from './pages/platform/PlatformPages';
import { DashboardPage } from './pages/admin/DashboardPage';
import {
  ClustersPage,
  MembersPage,
  OrganizationProfilePage,
  ShgsPage,
} from './pages/admin/OrgStructurePages';
import { LoansPage, SavingsPage } from './pages/admin/SavingsLoansPages';
import { TransactionsPage } from './pages/admin/TransactionsPage';
import {
  BankingPage,
  DividendsPage,
  ExpensesReceiptsPage,
  FixedDepositsPage,
} from './pages/admin/TreasuryPages';
import { ReportsPage } from './pages/admin/ReportsPage';
import {
  ApprovalsPage,
  AuditLogsPage,
  CustomizationPage,
  SettingsPage,
  UsersRolesPage,
} from './pages/admin/GovernancePages';
import {
  MemberDashboard,
  MemberLoansPage,
  MemberProfilePage,
  MemberRequestsPage,
  MemberSavingsPage,
} from './pages/member/MemberPortalPages';
import {
  ApplicationTrackerPage,
  OrgRegistrationPage,
  PublicPortalHome,
  ShgMemberRegistrationPage,
} from './pages/public/PublicPortalPages';

const RequireAuth: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser } = useApp();
  const location = useLocation();
  if (!currentUser) {
    return <Navigate to={location.pathname.startsWith('/bazar') ? '/bazar/login' : '/login'} replace />;
  }
  return <>{children}</>;
};

function usePortalAccess(): PortalAccessContext & { landing: string } {
  const { db, currentUser, currentMembership, session, demoMode, isPlatformAdmin } = useApp();
  const ctx: PortalAccessContext = {
    user: currentUser,
    membership: currentMembership,
    activeRoleCode: session.activeRoleCode,
    roles: db.roles,
    demoMode,
  };
  const landing = landingRouteForRoles(effectivePortalRoleCodes(ctx), db.roles, {
    isPlatformAdmin,
    hasLinkedMember: Boolean(currentMembership?.linkedMemberId),
  });
  return { ...ctx, landing };
}

/** /app admin ERP: member-only and bazar-only users are sent to their own portal. */
const RequireAdminPortal: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const ctx = usePortalAccess();
  if (!hasAdminPortalAccess(ctx)) {
    return <Navigate to={ctx.landing.startsWith('/app') ? '/login' : ctx.landing} replace />;
  }
  return <>{children}</>;
};

/** /app/platform/*: real platform admins only, even in Demo Mode. */
const RequirePlatformAdmin: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isPlatformAdmin } = useApp();
  if (!isPlatformAdmin) {
    return <AccessRestricted reason="Platform administration is restricted to Platform Admin users." />;
  }
  return <>{children}</>;
};

/** /member: member_portal permission + linked member record required. */
const RequireMemberPortal: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const ctx = usePortalAccess();
  const { language } = useApp();
  if (!hasMemberPortalAccess(ctx)) {
    return (
      <AccessRestricted
        reason={
          language === 'mr'
            ? 'सदस्य पोर्टल फक्त जोडलेल्या सदस्य नोंदी असलेल्या सदस्यांसाठी आहे.'
            : 'The member portal is only available to members with a linked member record.'
        }
      />
    );
  }
  return <>{children}</>;
};

/** /bazar: any bazar permission required; others go to their own portal. */
const RequireBazarPortal: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const ctx = usePortalAccess();
  if (!hasBazarAccess(ctx)) {
    return <Navigate to={ctx.landing} replace />;
  }
  return <>{children}</>;
};

/** Per-page bazar permission check inside the Bazar layout. */
const RequireBazarPermission: React.FC<{
  resources: PermissionResource[];
  children: React.ReactNode;
}> = ({ resources, children }) => {
  const ctx = usePortalAccess();
  const { isPlatformAdmin } = useApp();
  const allowed =
    isPlatformAdmin ||
    hasRolePermission(ctx.roles, effectivePortalRoleCodes(ctx), resources, 'view');
  if (!allowed) {
    return <AccessRestricted reason="Your role does not have access to this Bazar section." />;
  }
  return <>{children}</>;
};

function useEntitlementContext(): EntitlementContext {
  const { db, currentOrg, isPlatformAdmin, demoMode } = useApp();
  return {
    org: currentOrg,
    plan: getPlanForOrg(currentOrg, db.subscriptionPlans),
    platformSettings: db.platformSettings,
    isPlatformAdmin,
    demoMode,
  };
}

/**
 * Suspended/rejected tenant: its own users are blocked with a clear
 * message. Platform admins (support) and Demo Mode exploration may
 * still enter, with a banner so the state is never invisible.
 * Platform-mode routes (no active org) are unaffected.
 */
const RequireOrgUsable: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const ctx = useEntitlementContext();
  const { currentOrg, isPlatformAdmin, demoMode, logout } = useApp();
  const decision = orgAccessDecision(ctx);
  if (!decision.allowed) {
    return (
      <div className="bg-white border border-rose-200 rounded-xl p-8 text-center max-w-lg mx-auto mt-10">
        <h2 className="text-base font-semibold text-navy-900">Organization Suspended</h2>
        <p className="text-sm text-slate-600 mt-2">{decision.reason}</p>
        <button
          type="button"
          onClick={logout}
          className="mt-5 px-4 py-2 rounded-lg bg-navy-900 text-white text-sm font-semibold"
        >
          Sign Out
        </button>
      </div>
    );
  }
  if (currentOrg && isOrgSuspended(currentOrg) && (isPlatformAdmin || demoMode)) {
    return (
      <>
        <div className="bg-rose-700 text-white text-xs font-semibold text-center px-4 py-2">
          Organization "{currentOrg.nameEn}" is {currentOrg.status}.{' '}
          {isPlatformAdmin
            ? 'You are viewing it as Platform Admin (support view); its own users are blocked.'
            : 'Demo Mode exploration only; its own users are blocked until reactivated.'}
        </div>
        {children}
      </>
    );
  }
  return <>{children}</>;
};

/** Plan feature / module toggle gate for a single route. */
const RequireModule: React.FC<{ module: ModuleKey; children: React.ReactNode }> = ({
  module,
  children,
}) => {
  const ctx = useEntitlementContext();
  // Platform mode (no tenant selected) is not subject to tenant plans.
  if (!ctx.org) return <>{children}</>;
  const decision = evaluateModuleAccess(ctx, module);
  if (!decision.allowed) {
    return <AccessRestricted reason={decision.reason} />;
  }
  return <>{children}</>;
};

const AppRoutes: React.FC = () => (
  <Routes>
    <Route path="/" element={<LandingPage />} />
    <Route path="/login" element={<LoginPage />} />
    <Route path="/bazar/login" element={<BazarLoginPage />} />

    {/* Portal 4: Bachat Gat Bazar (/bazar) */}
    <Route
      path="/bazar"
      element={
        <RequireAuth>
          <RequireOrgUsable>
            <RequireModule module="bazar">
              <RequireBazarPortal>
                <BazarLayout />
              </RequireBazarPortal>
            </RequireModule>
          </RequireOrgUsable>
        </RequireAuth>
      }
    >
      <Route
        index
        element={
          <RequireBazarPermission resources={['bazar_admin', 'bazar_reports', 'bazar_purchase', 'bazar_inventory', 'bazar_seller']}>
            <BazarDashboardPage />
          </RequireBazarPermission>
        }
      />
      <Route
        path="storefront"
        element={
          <RequireBazarPermission resources={['bazar_storefront']}>
            <BazarStorefrontPage />
          </RequireBazarPermission>
        }
      />
      <Route
        path="orders"
        element={
          <RequireBazarPermission resources={['bazar_storefront', 'bazar_demands', 'bazar_seller']}>
            <BazarOrdersDemandsPage />
          </RequireBazarPermission>
        }
      />
      <Route
        path="sellers"
        element={
          <RequireBazarPermission resources={['bazar_seller', 'bazar_admin']}>
            <BazarSellersProductsPage />
          </RequireBazarPermission>
        }
      />
      <Route
        path="purchase"
        element={
          <RequireBazarPermission resources={['bazar_purchase', 'bazar_inventory']}>
            <BazarPurchaseInventoryPage />
          </RequireBazarPermission>
        }
      />
      <Route
        path="creditors"
        element={
          <RequireBazarPermission resources={['bazar_purchase', 'bazar_reports']}>
            <BazarCreditorsReportsPage />
          </RequireBazarPermission>
        }
      />
      <Route
        path="sales"
        element={
          <RequireBazarPermission resources={['bazar_sales', 'bazar_seller', 'bazar_storefront']}>
            <BazarSalesPaymentsPage />
          </RequireBazarPermission>
        }
      />
      <Route
        path="reports"
        element={
          <RequireBazarPermission resources={['bazar_reports', 'bazar_admin']}>
            <BazarReportsAuditPage />
          </RequireBazarPermission>
        }
      />
    </Route>

    {/* Portal 1: Administrative ERP (/app) */}
    <Route
      path="/app"
      element={
        <RequireAuth>
          <RequireOrgUsable>
            <RequireAdminPortal>
              <AdminLayout />
            </RequireAdminPortal>
          </RequireOrgUsable>
        </RequireAuth>
      }
    >
      <Route index element={<DashboardPage />} />
      <Route
        path="platform"
        element={
          <RequirePlatformAdmin>
            <PlatformDashboard />
          </RequirePlatformAdmin>
        }
      />
      <Route
        path="platform/orgs"
        element={
          <RequirePlatformAdmin>
            <PlatformOrgsPage />
          </RequirePlatformAdmin>
        }
      />
      <Route
        path="platform/plans"
        element={
          <RequirePlatformAdmin>
            <PlatformPlansPage />
          </RequirePlatformAdmin>
        }
      />
      <Route
        path="platform/settings"
        element={
          <RequirePlatformAdmin>
            <PlatformSettingsPage />
          </RequirePlatformAdmin>
        }
      />
      <Route path="organization" element={<OrganizationProfilePage />} />
      <Route path="clusters" element={<ClustersPage />} />
      <Route path="shgs" element={<ShgsPage />} />
      <Route path="members" element={<MembersPage />} />
      <Route path="members/register" element={<MembersPage defaultTab="register" />} />
      <Route path="savings" element={<SavingsPage />} />
      <Route path="savings/entries" element={<SavingsPage defaultTab="entries" />} />
      <Route path="savings/ledger" element={<SavingsPage defaultTab="ledger" />} />
      <Route path="loans" element={<LoansPage />} />
      <Route path="loans/list" element={<LoansPage defaultTab="loans" />} />
      <Route path="loans/repayments" element={<LoansPage defaultTab="repayments" />} />
      <Route path="transactions" element={<TransactionsPage />} />
      <Route path="transactions/micro-bank" element={<TransactionsPage defaultTab="micro_bank" />} />
      <Route path="transactions/cash-bank" element={<TransactionsPage defaultTab="cash_bank" />} />
      <Route path="transactions/accounts" element={<TransactionsPage defaultTab="accounts" />} />
      <Route path="banking" element={<BankingPage />} />
      <Route
        path="fixed-deposits"
        element={
          <RequireModule module="fixedDeposits">
            <FixedDepositsPage />
          </RequireModule>
        }
      />
      <Route path="expenses" element={<ExpensesReceiptsPage />} />
      <Route
        path="dividends"
        element={
          <RequireModule module="dividends">
            <DividendsPage />
          </RequireModule>
        }
      />
      <Route path="reports" element={<ReportsPage />} />
      <Route path="reports/formats" element={<ReportsPage defaultTab="formats" />} />
      <Route path="reports/directory" element={<ReportsPage defaultTab="directory" />} />
      <Route path="approvals" element={<ApprovalsPage />} />
      <Route path="users-roles" element={<UsersRolesPage />} />
      <Route
        path="customization"
        element={
          <RequireModule module="customFields">
            <CustomizationPage />
          </RequireModule>
        }
      />
      <Route path="audit-logs" element={<AuditLogsPage />} />
      <Route path="settings" element={<SettingsPage />} />
    </Route>

    {/* Portal 2: Member Self-Service (/member) */}
    <Route
      path="/member"
      element={
        <RequireAuth>
          <RequireOrgUsable>
            <RequireModule module="memberPortal">
              <RequireMemberPortal>
                <MemberLayout />
              </RequireMemberPortal>
            </RequireModule>
          </RequireOrgUsable>
        </RequireAuth>
      }
    >
      <Route index element={<MemberDashboard />} />
      <Route path="savings" element={<MemberSavingsPage />} />
      <Route path="loans" element={<MemberLoansPage />} />
      <Route path="requests" element={<MemberRequestsPage />} />
      <Route path="profile" element={<MemberProfilePage />} />
    </Route>

    {/* Portal 3: Public Registration (/register) */}
    <Route path="/register" element={<PublicLayout />}>
      <Route index element={<PublicPortalHome />} />
      <Route path="organization" element={<OrgRegistrationPage />} />
      <Route path="member" element={<ShgMemberRegistrationPage />} />
      <Route path="track" element={<ApplicationTrackerPage />} />
    </Route>

    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>
);

export function App() {
  return (
    <AppProvider>
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <AppRoutes />
        <ToastContainer />
      </BrowserRouter>
    </AppProvider>
  );
}

export default App;
