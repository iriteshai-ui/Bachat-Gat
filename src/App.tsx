import React from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppProvider, useApp } from './services/appContext';
import { ToastContainer } from './components/ui';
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
          <BazarLayout />
        </RequireAuth>
      }
    >
      <Route index element={<BazarDashboardPage />} />
      <Route path="storefront" element={<BazarStorefrontPage />} />
      <Route path="orders" element={<BazarOrdersDemandsPage />} />
      <Route path="sellers" element={<BazarSellersProductsPage />} />
      <Route path="purchase" element={<BazarPurchaseInventoryPage />} />
      <Route path="creditors" element={<BazarCreditorsReportsPage />} />
      <Route path="sales" element={<BazarSalesPaymentsPage />} />
      <Route path="reports" element={<BazarReportsAuditPage />} />
    </Route>

    {/* Portal 1: Administrative ERP (/app) */}
    <Route
      path="/app"
      element={
        <RequireAuth>
          <AdminLayout />
        </RequireAuth>
      }
    >
      <Route index element={<DashboardPage />} />
      <Route path="platform" element={<PlatformDashboard />} />
      <Route path="platform/orgs" element={<PlatformOrgsPage />} />
      <Route path="platform/plans" element={<PlatformPlansPage />} />
      <Route path="platform/settings" element={<PlatformSettingsPage />} />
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
      <Route path="fixed-deposits" element={<FixedDepositsPage />} />
      <Route path="expenses" element={<ExpensesReceiptsPage />} />
      <Route path="dividends" element={<DividendsPage />} />
      <Route path="reports" element={<ReportsPage />} />
      <Route path="reports/formats" element={<ReportsPage defaultTab="formats" />} />
      <Route path="reports/directory" element={<ReportsPage defaultTab="directory" />} />
      <Route path="approvals" element={<ApprovalsPage />} />
      <Route path="users-roles" element={<UsersRolesPage />} />
      <Route path="customization" element={<CustomizationPage />} />
      <Route path="audit-logs" element={<AuditLogsPage />} />
      <Route path="settings" element={<SettingsPage />} />
    </Route>

    {/* Portal 2: Member Self-Service (/member) */}
    <Route
      path="/member"
      element={
        <RequireAuth>
          <MemberLayout />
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
