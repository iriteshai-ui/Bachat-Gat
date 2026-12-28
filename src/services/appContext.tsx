// ============================================================
// Central Application Service Provider (AppContext)
// Mediates ALL reads/writes through MockRepository (swappable to SupabaseRepository).
// Manages: Demo Auth, Tenant Switching, Role Switching, RBAC checks,
// Entitlements, Audit Logging, Maker-Checker Workflows, and Toasts.
// ============================================================

import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type {
  AppUser,
  DatabaseState,
  Language,
  Organization,
  OrganizationMembership,
  PermissionAction,
  PermissionResource,
  SubscriptionPlan,
} from '../domain/types';
import { evaluatePermission, type PermissionCheckResult } from '../domain/rbac';
import { checkFeatureEntitlement, checkLimitEntitlement, getPlanForOrg, type FeatureKey, type LimitKey } from '../domain/entitlements';
import { mockRepository } from '../repositories/mockRepository';
import { uid } from '../domain/money';
import i18n, { setAppLanguage } from '../i18n';

interface SessionState {
  userId: string | null;
  activeOrganizationId: string | null;
  activeRoleCode: string | null;
}

const SESSION_KEY = 'bachat_gat_erp_v2_session';

function loadInitialSession(db: DatabaseState): SessionState {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SessionState;
      if (parsed.userId && db.users.some((u) => u.id === parsed.userId)) {
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return { userId: null, activeOrganizationId: null, activeRoleCode: null };
}

function persistSession(s: SessionState) {
  try {
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  message: string;
}

interface AppContextValue {
  db: DatabaseState;
  language: Language;
  setLanguage: (lang: Language) => void;
  session: SessionState;
  currentUser: AppUser | null;
  currentOrg: Organization | null;
  currentMembership: OrganizationMembership | null;
  currentPlan: SubscriptionPlan | null;
  isPlatformMode: boolean;

  // Auth & Demo Switching
  loginAsUser: (userId: string, orgId?: string) => void;
  loginWithCredentials: (email: string, password: string) => { ok: boolean; error?: string; user?: AppUser };
  logout: () => void;
  switchOrganization: (orgId: string) => void;
  switchRole: (roleCode: string) => void;
  resetDemoData: () => void;

  // State Mutation + Audit Helper
  mutateDb: (updater: (prev: DatabaseState) => DatabaseState, audit?: { action: string; resource: string; entityId?: string; details: string; organizationId?: string | null; severity?: 'info' | 'warning' | 'security' }) => void;

  // Permission & Entitlement Gates
  can: (
    resource: PermissionResource,
    action: PermissionAction,
    options?: {
      targetOrganizationId?: string;
      targetClusterId?: string;
      targetShgId?: string;
      targetMemberId?: string;
      amountPaise?: number;
      createdByUserId?: string;
    }
  ) => PermissionCheckResult;
  hasFeature: (feature: FeatureKey) => boolean;
  checkLimit: (limitKey: LimitKey, currentCount: number) => { allowed: boolean; current: number; max: number; percentUsed: number };

  // Toasts
  toasts: ToastMessage[];
  notify: (type: ToastMessage['type'], message: string) => void;
  dismissToast: (id: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [db, setDb] = useState<DatabaseState>(() => mockRepository.loadState());
  const [session, setSession] = useState<SessionState>(() => loadInitialSession(mockRepository.loadState()));
  const [language, setLangState] = useState<Language>(() => (i18n.language === 'mr' ? 'mr' : 'en'));
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (type: ToastMessage['type'], message: string) => {
      const id = uid('toast');
      setToasts((prev) => [...prev, { id, type, message }]);
      window.setTimeout(() => dismissToast(id), 4200);
    },
    [dismissToast]
  );

  const setLanguage = useCallback((lang: Language) => {
    setAppLanguage(lang);
    setLangState(lang);
  }, []);

  const currentUser = useMemo(
    () => db.users.find((u) => u.id === session.userId) || null,
    [db.users, session.userId]
  );

  const currentOrg = useMemo(() => {
    if (!session.activeOrganizationId) return null;
    return db.organizations.find((o) => o.id === session.activeOrganizationId) || null;
  }, [db.organizations, session.activeOrganizationId]);

  const currentMembership = useMemo(() => {
    if (!currentUser || !currentOrg) return null;
    return (
      db.memberships.find(
        (m) => m.userId === currentUser.id && m.organizationId === currentOrg.id && m.active
      ) || null
    );
  }, [db.memberships, currentUser, currentOrg]);

  const currentPlan = useMemo(
    () => getPlanForOrg(currentOrg, db.subscriptionPlans),
    [currentOrg, db.subscriptionPlans]
  );

  const isPlatformMode = Boolean(
    currentUser?.isPlatformUser && !session.activeOrganizationId
  );

  const mutateDb = useCallback(
    (
      updater: (prev: DatabaseState) => DatabaseState,
      audit?: {
        action: string;
        resource: string;
        entityId?: string;
        details: string;
        organizationId?: string | null;
        severity?: 'info' | 'warning' | 'security';
      }
    ) => {
      setDb((prev) => {
        let next = updater(prev);
        if (audit) {
          const logEntry = {
            id: uid('aud'),
            organizationId:
              audit.organizationId !== undefined
                ? audit.organizationId
                : session.activeOrganizationId,
            actorUserId: currentUser?.id || 'public_anonymous',
            actorName: currentUser?.name || 'Public Applicant',
            actorRole: session.activeRoleCode || (currentUser?.isPlatformUser ? currentUser.platformRoleCode || 'platform' : 'public'),
            action: audit.action,
            resource: audit.resource,
            entityId: audit.entityId,
            details: audit.details,
            severity: audit.severity || 'info',
            timestamp: new Date().toISOString(),
          };
          next = {
            ...next,
            auditLogs: [logEntry, ...next.auditLogs],
          };
        }
        mockRepository.saveState(next);
        return next;
      });
    },
    [currentUser, session.activeOrganizationId, session.activeRoleCode]
  );

  const loginAsUser = useCallback(
    (userId: string, preferredOrgId?: string) => {
      const user = db.users.find((u) => u.id === userId);
      if (!user) return;
      let orgId: string | null = null;
      let roleCode: string | null = null;

      if (user.isPlatformUser && !preferredOrgId) {
        orgId = null;
        roleCode = user.platformRoleCode || 'platform_super_admin';
      } else {
        const membership =
          db.memberships.find((m) => m.userId === user.id && (!preferredOrgId || m.organizationId === preferredOrgId) && m.active) ||
          db.memberships.find((m) => m.userId === user.id && m.active);
        orgId = membership?.organizationId || preferredOrgId || db.organizations[0]?.id || null;
        roleCode = membership?.roleCodes[0] || (user.isPlatformUser ? user.platformRoleCode || 'platform_super_admin' : null);
      }

      const nextSession: SessionState = { userId: user.id, activeOrganizationId: orgId, activeRoleCode: roleCode };
      setSession(nextSession);
      persistSession(nextSession);
      notify('success', `${i18n.t('app.welcome')}, ${user.name}`);
    },
    [db.users, db.memberships, db.organizations, notify]
  );

  const loginWithCredentials = useCallback(
    (email: string, password: string) => {
      const user = db.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase() && u.active);
      if (!user) {
        return { ok: false, error: 'Account not found. Try a demo account below.' };
      }
      if (user.passwordDemo !== password) {
        return { ok: false, error: 'Invalid demo password (use: demo123)' };
      }
      loginAsUser(user.id);
      return { ok: true, user };
    },
    [db.users, loginAsUser]
  );

  const logout = useCallback(() => {
    const empty: SessionState = { userId: null, activeOrganizationId: null, activeRoleCode: null };
    setSession(empty);
    persistSession(empty);
  }, []);

  const switchOrganization = useCallback(
    (orgId: string) => {
      if (!currentUser) return;
      if (orgId === '__PLATFORM__') {
        if (!currentUser.isPlatformUser) {
          notify('error', 'Only Platform Admin users can enter Platform Mode.');
          return;
        }
        const next: SessionState = {
          userId: currentUser.id,
          activeOrganizationId: null,
          activeRoleCode: currentUser.platformRoleCode || 'platform_super_admin',
        };
        setSession(next);
        persistSession(next);
        return;
      }
      const targetOrg = db.organizations.find((o) => o.id === orgId);
      if (!targetOrg) return;
      const membership = db.memberships.find((m) => m.userId === currentUser.id && m.organizationId === orgId);
      const next: SessionState = {
        userId: currentUser.id,
        activeOrganizationId: orgId,
        activeRoleCode: membership?.roleCodes[0] || (currentUser.isPlatformUser ? 'platform_super_admin' : session.activeRoleCode),
      };
      setSession(next);
      persistSession(next);
      notify('info', `Switched tenant to ${targetOrg.nameEn}`);
    },
    [currentUser, db.organizations, db.memberships, session.activeRoleCode, notify]
  );

  const switchRole = useCallback(
    (roleCode: string) => {
      if (!currentUser) return;
      const next: SessionState = { ...session, activeRoleCode: roleCode };
      setSession(next);
      persistSession(next);
      const role = db.roles.find((r) => r.code === roleCode);
      notify('info', `Active role switched to ${role?.nameEn || roleCode}`);
    },
    [currentUser, session, db.roles, notify]
  );

  const resetDemoData = useCallback(() => {
    const fresh = mockRepository.resetDemo();
    setDb(fresh);
    notify('success', 'Demo database reset to initial seeded state.');
  }, [notify]);

  const can = useCallback(
    (
      resource: PermissionResource,
      action: PermissionAction,
      options?: {
        targetOrganizationId?: string;
        targetClusterId?: string;
        targetShgId?: string;
        targetMemberId?: string;
        amountPaise?: number;
        createdByUserId?: string;
      }
    ): PermissionCheckResult => {
      return evaluatePermission(
        {
          user: currentUser,
          membership: currentMembership,
          activeOrganizationId: session.activeOrganizationId,
          activeRoleCode: session.activeRoleCode,
          roles: db.roles,
        },
        resource,
        action,
        {
          ...options,
          makerCheckerEnabled: currentOrg?.makerCheckerEnabled ?? true,
        }
      );
    },
    [currentUser, currentMembership, session.activeOrganizationId, session.activeRoleCode, db.roles, currentOrg]
  );

  const hasFeature = useCallback(
    (feature: FeatureKey) => {
      if (isPlatformMode) return true;
      return checkFeatureEntitlement(currentPlan, feature);
    },
    [isPlatformMode, currentPlan]
  );

  const checkLimit = useCallback(
    (limitKey: LimitKey, currentCount: number) => checkLimitEntitlement(currentPlan, limitKey, currentCount),
    [currentPlan]
  );

  const value: AppContextValue = {
    db,
    language,
    setLanguage,
    session,
    currentUser,
    currentOrg,
    currentMembership,
    currentPlan,
    isPlatformMode,
    loginAsUser,
    loginWithCredentials,
    logout,
    switchOrganization,
    switchRole,
    resetDemoData,
    mutateDb,
    can,
    hasFeature,
    checkLimit,
    toasts,
    notify,
    dismissToast,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
