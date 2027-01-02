// ============================================================
// Central Application Service Provider (AppContext)
// Mediates ALL reads/writes through MockRepository (swappable to SupabaseRepository).
// Manages: Demo Auth, Tenant Switching, Role Switching, RBAC checks,
// Entitlements, Audit Logging, Maker-Checker Workflows, and Toasts.
// ============================================================

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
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
import {
  canResetDemoData as canResetDemoDataFor,
  evaluatePermission,
  isPlatformAdmin,
  type PermissionCheckResult,
} from '../domain/rbac';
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
const DEMO_MODE_KEY = 'bachat_gat_demo_mode';

const EMPTY_SESSION: SessionState = { userId: null, activeOrganizationId: null, activeRoleCode: null };

function loadDemoMode(): boolean {
  try {
    return window.localStorage.getItem(DEMO_MODE_KEY) === 'true';
  } catch {
    return false;
  }
}

/**
 * Validate a session against the user's real memberships/roles.
 * Demo Mode OFF: active org must be one of the user's memberships and the
 * active role must be assigned there (platform admins stay in platform mode
 * or a support view with their platform role). Anything else is reset to
 * the user's first valid membership. Demo Mode ON: any existing org/role is
 * kept for exploration, except platform roles, which stay platform-admin only.
 */
function validateSession(db: DatabaseState, session: SessionState, demoMode: boolean): SessionState {
  const user = db.users.find((u) => u.id === session.userId && u.active);
  if (!user) return EMPTY_SESSION;

  const platformRole = user.platformRoleCode || 'platform_super_admin';
  const roleExistsForOrg = (code: string | null, orgId: string | null) =>
    Boolean(
      code &&
        db.roles.some(
          (r) => r.code === code && (r.organizationId === null || r.organizationId === orgId)
        )
    );
  const isPlatformRoleCode = (code: string | null) =>
    Boolean(code && db.roles.some((r) => r.code === code && r.level === 'platform'));

  if (isPlatformAdmin(user)) {
    if (!session.activeOrganizationId) {
      return { userId: user.id, activeOrganizationId: null, activeRoleCode: platformRole };
    }
    if (!db.organizations.some((o) => o.id === session.activeOrganizationId)) {
      return { userId: user.id, activeOrganizationId: null, activeRoleCode: platformRole };
    }
    // Support view into a tenant: keep platform role unless Demo Mode role exploration.
    const roleCode =
      demoMode && roleExistsForOrg(session.activeRoleCode, session.activeOrganizationId)
        ? session.activeRoleCode
        : platformRole;
    return { userId: user.id, activeOrganizationId: session.activeOrganizationId, activeRoleCode: roleCode };
  }

  const memberships = db.memberships.filter((m) => m.userId === user.id && m.active);
  const ownMembership = memberships.find((m) => m.organizationId === session.activeOrganizationId);

  if (ownMembership) {
    if (ownMembership.roleCodes.includes(session.activeRoleCode || '')) return session;
    if (
      demoMode &&
      !isPlatformRoleCode(session.activeRoleCode) &&
      roleExistsForOrg(session.activeRoleCode, session.activeOrganizationId)
    ) {
      return session;
    }
    return {
      userId: user.id,
      activeOrganizationId: ownMembership.organizationId,
      activeRoleCode: ownMembership.roleCodes[0] || null,
    };
  }

  if (
    demoMode &&
    session.activeOrganizationId &&
    db.organizations.some((o) => o.id === session.activeOrganizationId) &&
    !isPlatformRoleCode(session.activeRoleCode) &&
    roleExistsForOrg(session.activeRoleCode, session.activeOrganizationId)
  ) {
    return session;
  }

  const first = memberships[0];
  if (!first) return { userId: user.id, activeOrganizationId: null, activeRoleCode: null };
  return {
    userId: user.id,
    activeOrganizationId: first.organizationId,
    activeRoleCode: first.roleCodes[0] || null,
  };
}

function loadInitialSession(db: DatabaseState, demoMode: boolean): SessionState {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SessionState;
      if (parsed.userId) return validateSession(db, parsed, demoMode);
    }
  } catch {
    // ignore
  }
  return EMPTY_SESSION;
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
  /** Real platform-admin user (platform_super_admin / platform_admin). */
  isPlatformAdmin: boolean;
  /** Explicit Demo Mode: unlocks org/role switching for exploration. Default OFF, persisted. */
  demoMode: boolean;
  setDemoMode: (on: boolean) => void;
  /** Reset Demo Data is restricted to real org_admin / platform_admin users. */
  canResetDemoData: boolean;

  // Auth & Demo Switching
  loginAsUser: (userId: string, orgId?: string, preferredRoleCode?: string) => void;
  loginWithCredentials: (
    email: string,
    password: string,
    preferredRoleCodes?: string[]
  ) => { ok: boolean; error?: string; user?: AppUser };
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
  const [demoMode, setDemoModeState] = useState<boolean>(() => loadDemoMode());
  const [session, setSession] = useState<SessionState>(() =>
    loadInitialSession(mockRepository.loadState(), loadDemoMode())
  );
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

  const userIsPlatformAdmin = isPlatformAdmin(currentUser);
  const canResetDemoData = canResetDemoDataFor(currentUser, db.memberships);

  const setDemoMode = useCallback(
    (on: boolean) => {
      setDemoModeState(on);
      try {
        window.localStorage.setItem(DEMO_MODE_KEY, String(on));
      } catch {
        // ignore
      }
      notify(
        on ? 'warning' : 'info',
        on
          ? 'Demo Mode ON — organization/role switching is unlocked for exploration only.'
          : 'Demo Mode OFF — locked to your own organization and roles.'
      );
    },
    [notify]
  );

  // Re-validate the session whenever the DB or Demo Mode changes (e.g.
  // turning Demo Mode off while viewing another tenant resets to a valid
  // membership; a reset/seed change cannot leave a stale org/role active).
  useEffect(() => {
    setSession((prev) => {
      if (!prev.userId) return prev;
      const validated = validateSession(db, prev, demoMode);
      const changed =
        validated.userId !== prev.userId ||
        validated.activeOrganizationId !== prev.activeOrganizationId ||
        validated.activeRoleCode !== prev.activeRoleCode;
      if (changed) persistSession(validated);
      return changed ? validated : prev;
    });
  }, [db, demoMode]);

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
    (userId: string, preferredOrgId?: string, preferredRoleCode?: string) => {
      const user = db.users.find((u) => u.id === userId && u.active);
      if (!user) return;
      let orgId: string | null = null;
      let roleCode: string | null = null;

      if (isPlatformAdmin(user) && !preferredOrgId) {
        orgId = null;
        roleCode = user.platformRoleCode || 'platform_super_admin';
      } else {
        const membership =
          db.memberships.find(
            (m) => m.userId === user.id && m.active && (!preferredOrgId || m.organizationId === preferredOrgId)
          ) || db.memberships.find((m) => m.userId === user.id && m.active);
        if (membership) {
          orgId = membership.organizationId;
          // Preferred role only if actually assigned (or Demo Mode exploration).
          roleCode =
            preferredRoleCode && (membership.roleCodes.includes(preferredRoleCode) || demoMode)
              ? preferredRoleCode
              : membership.roleCodes[0] || null;
        } else if (isPlatformAdmin(user)) {
          orgId =
            preferredOrgId && db.organizations.some((o) => o.id === preferredOrgId)
              ? preferredOrgId
              : null;
          roleCode = user.platformRoleCode || 'platform_super_admin';
        }
        // No membership: no fallback tenant is assigned.
      }

      const nextSession = validateSession(
        db,
        { userId: user.id, activeOrganizationId: orgId, activeRoleCode: roleCode },
        demoMode
      );
      setSession(nextSession);
      persistSession(nextSession);
      notify('success', `${i18n.t('app.welcome')}, ${user.name}`);
    },
    [db, demoMode, notify]
  );

  const loginWithCredentials = useCallback(
    (email: string, password: string, preferredRoleCodes?: string[]) => {
      const user = db.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase() && u.active);
      if (!user) {
        return { ok: false, error: 'Account not found. Try a demo account below.' };
      }
      if (user.passwordDemo !== password) {
        return { ok: false, error: 'Invalid demo password (use: demo123)' };
      }
      const membership = db.memberships.find((m) => m.userId === user.id && m.active);
      const preferredRole = preferredRoleCodes?.find((c) => membership?.roleCodes.includes(c));
      loginAsUser(user.id, undefined, preferredRole);
      return { ok: true, user };
    },
    [db.users, db.memberships, loginAsUser]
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
        if (!isPlatformAdmin(currentUser)) {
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
      const membership = db.memberships.find(
        (m) => m.userId === currentUser.id && m.organizationId === orgId && m.active
      );
      if (!membership && !demoMode && !isPlatformAdmin(currentUser)) {
        notify('error', 'You are not a member of that organization. Turn on Demo Mode to explore it.');
        return;
      }
      const currentRoleUsable =
        session.activeRoleCode &&
        db.roles.some(
          (r) =>
            r.code === session.activeRoleCode &&
            r.level === 'organization' &&
            (r.organizationId === null || r.organizationId === orgId)
        );
      const next: SessionState = {
        userId: currentUser.id,
        activeOrganizationId: orgId,
        activeRoleCode:
          membership?.roleCodes[0] ||
          (isPlatformAdmin(currentUser)
            ? currentUser.platformRoleCode || 'platform_super_admin'
            : currentRoleUsable
              ? session.activeRoleCode
              : 'org_admin'),
      };
      setSession(next);
      persistSession(next);
      notify(
        membership ? 'info' : 'warning',
        membership
          ? `Switched tenant to ${targetOrg.nameEn}`
          : `Demo Mode: viewing ${targetOrg.nameEn} without a membership.`
      );
    },
    [currentUser, db.organizations, db.memberships, db.roles, session.activeRoleCode, demoMode, notify]
  );

  const switchRole = useCallback(
    (roleCode: string) => {
      if (!currentUser) return;
      const role = db.roles.find(
        (r) =>
          r.code === roleCode &&
          (r.organizationId === null || r.organizationId === session.activeOrganizationId)
      );
      if (!role) {
        notify('error', 'That role is not available in this organization.');
        return;
      }
      if (role.level === 'platform' && !isPlatformAdmin(currentUser)) {
        notify('error', 'Platform roles are restricted to Platform Admin users.');
        return;
      }
      const assigned =
        currentMembership?.roleCodes.includes(roleCode) ||
        (isPlatformAdmin(currentUser) && roleCode === (currentUser.platformRoleCode || 'platform_super_admin'));
      if (!assigned && !demoMode) {
        notify('error', 'That role is not assigned to you. Turn on Demo Mode to explore it.');
        return;
      }
      const next: SessionState = { ...session, activeRoleCode: roleCode };
      setSession(next);
      persistSession(next);
      notify(
        assigned ? 'info' : 'warning',
        assigned
          ? `Active role switched to ${role.nameEn}`
          : `Demo Mode: exploring as ${role.nameEn} (not your assigned role).`
      );
    },
    [currentUser, currentMembership, session, db.roles, demoMode, notify]
  );

  const resetDemoData = useCallback(() => {
    if (!canResetDemoDataFor(currentUser, db.memberships)) {
      notify('error', 'Only Organization Admin or Platform Admin users can reset demo data.');
      return;
    }
    const fresh = mockRepository.resetDemo();
    setDb(fresh);
    notify('success', 'Demo database reset to initial seeded state.');
  }, [currentUser, db.memberships, notify]);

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
    isPlatformAdmin: userIsPlatformAdmin,
    demoMode,
    setDemoMode,
    canResetDemoData,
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
