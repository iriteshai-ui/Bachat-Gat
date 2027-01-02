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
import {
  checkFeatureEntitlement,
  checkLimitEntitlement,
  effectiveMakerCheckerEnabled,
  evaluateExportAccess,
  getPlanForOrg,
  type EntitlementContext,
  type EntitlementDecision,
  type FeatureKey,
  type LimitKey,
} from '../domain/entitlements';
import {
  getLastSaveResult,
  loadMockDatabase,
  resetMockDatabase,
  restoreMockDatabase,
  subscribeExternalChange,
  subscribeSaveStatus,
  writeMockDatabase,
  type ExternalChange,
  type RecoveryInfo,
  type SaveResult,
} from '../repositories/mockStorage';
import { downloadBackup, downloadTextFile, parseBackupText, type BackupPreview } from './backup';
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
  /** Backup export / restore / reset: same org_admin / platform_admin gate. */
  canManageDataSafety: boolean;
  /** Last LocalStorage write outcome; ok:false means changes are NOT persisted. */
  saveStatus: SaveResult;
  /** Set when another tab changed the database and this tab has not resolved it. */
  externalChange: ExternalChange | null;
  /** Download full backup JSON. Admin only; returns filename or null. */
  exportBackup: () => string | null;
  /**
   * Restore an already-validated backup payload. Admin only. Auto-downloads
   * a backup of the current DB first; all-or-nothing.
   */
  restoreBackup: (data: DatabaseState) => { ok: boolean; error?: string };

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
  /** Entitlement context for the active org/plan (module/export checks). */
  entitlementCtx: EntitlementContext;
  /**
   * Maker-checker as actually in force: platform workflow module AND
   * plan feature AND org toggle. Use this — never the raw org toggle —
   * to decide whether a posting needs checker approval.
   */
  makerCheckerEffective: boolean;
  /**
   * Export gate combining the role 'export' permission for a resource
   * with the plan export feature. Denial carries a user-facing reason.
   */
  exportAccess: (resource: PermissionResource) => EntitlementDecision;
  /** Same, when any one of several resources' export permission suffices. */
  exportAccessAny: (resources: PermissionResource[]) => EntitlementDecision;
  /**
   * Permission-aware mutation guard for sensitive admin actions:
   * verifies a real signed-in actor exists and holds
   * (resource, action) — optionally against a target scope/amount —
   * before applying the updater. Returns false (with an error toast)
   * when blocked. This is a client-side guard only; a backend must
   * re-check authorization server-side.
   */
  guardedMutateDb: (
    resource: PermissionResource,
    action: PermissionAction,
    updater: (prev: DatabaseState) => DatabaseState,
    audit?: { action: string; resource: string; entityId?: string; details: string; organizationId?: string | null; severity?: 'info' | 'warning' | 'security' },
    options?: {
      targetOrganizationId?: string;
      targetClusterId?: string;
      targetShgId?: string;
      targetMemberId?: string;
      amountPaise?: number;
      createdByUserId?: string;
    }
  ) => boolean;
  checkLimit: (limitKey: LimitKey, currentCount: number) => { allowed: boolean; current: number; max: number; percentUsed: number };

  // Toasts
  toasts: ToastMessage[];
  notify: (type: ToastMessage['type'], message: string) => void;
  dismissToast: (id: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Single initial load: corrupt/incompatible saved data yields a recovery
  // state (seed in memory only, stored payload untouched) instead of a wipe.
  const [initialLoad] = useState(() => loadMockDatabase());
  const [db, setDb] = useState<DatabaseState>(initialLoad.db);
  const [recovery, setRecovery] = useState<RecoveryInfo | null>(
    initialLoad.status === 'recovery' ? initialLoad.recovery : null
  );
  const [saveStatus, setSaveStatus] = useState<SaveResult>(() => getLastSaveResult());
  const [externalChange, setExternalChange] = useState<ExternalChange | null>(null);
  const [demoMode, setDemoModeState] = useState<boolean>(() => loadDemoMode());
  const [session, setSession] = useState<SessionState>(() =>
    loadInitialSession(initialLoad.db, loadDemoMode())
  );
  const [language, setLangState] = useState<Language>(() => (i18n.language === 'mr' ? 'mr' : 'en'));
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  useEffect(() => subscribeSaveStatus(setSaveStatus), []);
  useEffect(() => subscribeExternalChange(setExternalChange), []);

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
      // Actor guard: mutations require a real, active signed-in user.
      // The only anonymous writes allowed are the two public
      // application submissions (org onboarding / member request),
      // which create pending applications and nothing else. Every
      // other caller that forgets its own permission check still
      // cannot write as nobody. (Client-side only — the backend must
      // enforce authorization server-side; see guardedMutateDb for
      // permission-aware checks on sensitive admin mutations.)
      const PUBLIC_ANONYMOUS_ACTIONS = ['PUBLIC_ORG_APPLIED', 'PUBLIC_MEMBER_APPLIED'];
      if (!currentUser || !currentUser.active) {
        if (!audit || !PUBLIC_ANONYMOUS_ACTIONS.includes(audit.action)) {
          notify('error', i18n.t('ui.mustSignInToChange'));
          return;
        }
      }
      // No silent last-write-wins: another tab changed the DB and the user
      // has not yet chosen reload vs keep-this-tab in the banner.
      if (externalChange) {
        notify('error', i18n.t('dataSafety.multiTabBlocked'));
        return;
      }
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
        // Save result is published via subscribeSaveStatus → banner + toast,
        // so a quota/write failure is never hidden behind a success toast.
        writeMockDatabase(next);
        return next;
      });
    },
    [currentUser, session.activeOrganizationId, session.activeRoleCode, externalChange, notify]
  );

  // Visible warning the moment a save fails (banner below stays until a
  // later save succeeds).
  useEffect(() => {
    if (!saveStatus.ok && saveStatus.error) notify('error', saveStatus.error);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveStatus.at, saveStatus.ok]);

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
          notify('error', i18n.t('ui.onlyPlatformAdminMode'));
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
        notify('error', i18n.t('ui.notMemberOfOrgDemo'));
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
        notify('error', i18n.t('ui.roleNotAvailableOrg'));
        return;
      }
      if (role.level === 'platform' && !isPlatformAdmin(currentUser)) {
        notify('error', i18n.t('ui.platformRolesRestricted'));
        return;
      }
      const assigned =
        currentMembership?.roleCodes.includes(roleCode) ||
        (isPlatformAdmin(currentUser) && roleCode === (currentUser.platformRoleCode || 'platform_super_admin'));
      if (!assigned && !demoMode) {
        notify('error', i18n.t('ui.roleNotAssignedDemo'));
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

  const exportBackup = useCallback((): string | null => {
    if (!canResetDemoDataFor(currentUser, db.memberships)) {
      notify('error', i18n.t('dataSafety.adminOnly'));
      return null;
    }
    const file = downloadBackup(db, currentUser?.name);
    notify('success', i18n.t('dataSafety.exportDone', { file }));
    return file;
  }, [currentUser, db, notify]);

  const restoreBackup = useCallback(
    (data: DatabaseState): { ok: boolean; error?: string } => {
      if (!canResetDemoDataFor(currentUser, db.memberships)) {
        const error = i18n.t('dataSafety.adminOnly');
        notify('error', error);
        return { ok: false, error };
      }
      // Auto-backup current DB before replacing it (undo path if the
      // restored backup turns out to be the wrong one).
      downloadBackup(db, currentUser?.name, 'bachat-gat-auto-backup-before-restore');
      const withAudit: DatabaseState = {
        ...data,
        auditLogs: [
          {
            id: uid('aud'),
            organizationId: session.activeOrganizationId,
            actorUserId: currentUser?.id || 'unknown',
            actorName: currentUser?.name || 'Unknown',
            actorRole: session.activeRoleCode || 'admin',
            action: 'BACKUP_RESTORED',
            resource: 'settings',
            details: 'Database restored from backup file (previous data auto-backed up).',
            severity: 'warning' as const,
            timestamp: new Date().toISOString(),
          },
          ...(data.auditLogs || []),
        ],
      };
      const result = restoreMockDatabase(withAudit);
      if (!result.ok) {
        notify('error', `${i18n.t('dataSafety.restoreFailed')} ${result.error}`);
        return { ok: false, error: result.error };
      }
      setExternalChange(null);
      setDb(result.db);
      notify('success', i18n.t('dataSafety.restoreDone'));
      return { ok: true };
    },
    [currentUser, db, session.activeOrganizationId, session.activeRoleCode, notify]
  );

  const resetDemoData = useCallback(() => {
    if (!canResetDemoDataFor(currentUser, db.memberships)) {
      notify('error', i18n.t('ui.onlyOrgPlatformReset'));
      return;
    }
    // Auto-backup before the destructive reset so it is always undoable.
    downloadBackup(db, currentUser?.name, 'bachat-gat-auto-backup-before-reset');
    const fresh = resetMockDatabase();
    setExternalChange(null);
    setDb(fresh);
    notify('success', `${i18n.t('ui.demoDbReset')} ${i18n.t('dataSafety.autoBackupBeforeReset')}`);
  }, [currentUser, db, notify]);

  /** Multi-tab banner: adopt the other tab's saved state. */
  const reloadFromStorage = useCallback(() => {
    const loaded = loadMockDatabase();
    setExternalChange(null);
    if (loaded.status === 'recovery') {
      setRecovery(loaded.recovery);
      return;
    }
    setDb(loaded.db);
    notify('info', i18n.t('dataSafety.multiTabReload'));
  }, [notify]);

  const entitlementCtx: EntitlementContext = useMemo(
    () => ({
      org: currentOrg,
      plan: currentPlan,
      platformSettings: db.platformSettings,
      isPlatformAdmin: userIsPlatformAdmin,
      demoMode,
    }),
    [currentOrg, currentPlan, db.platformSettings, userIsPlatformAdmin, demoMode]
  );

  const makerCheckerEffective = effectiveMakerCheckerEnabled(entitlementCtx);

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
          // Self-approval is blocked only when maker-checker is
          // effectively on (platform + plan + org toggle), matching
          // the needsApproval decision at posting time.
          makerCheckerEnabled: makerCheckerEffective,
        }
      );
    },
    [currentUser, currentMembership, session.activeOrganizationId, session.activeRoleCode, db.roles, makerCheckerEffective]
  );

  const exportAccess = useCallback(
    (resource: PermissionResource): EntitlementDecision =>
      evaluateExportAccess(entitlementCtx, can(resource, 'export').allowed),
    [entitlementCtx, can]
  );

  const exportAccessAny = useCallback(
    (resources: PermissionResource[]): EntitlementDecision =>
      evaluateExportAccess(
        entitlementCtx,
        resources.some((r) => can(r, 'export').allowed)
      ),
    [entitlementCtx, can]
  );

  const guardedMutateDb = useCallback(
    (
      resource: PermissionResource,
      action: PermissionAction,
      updater: (prev: DatabaseState) => DatabaseState,
      audit?: {
        action: string;
        resource: string;
        entityId?: string;
        details: string;
        organizationId?: string | null;
        severity?: 'info' | 'warning' | 'security';
      },
      options?: {
        targetOrganizationId?: string;
        targetClusterId?: string;
        targetShgId?: string;
        targetMemberId?: string;
        amountPaise?: number;
        createdByUserId?: string;
      }
    ): boolean => {
      if (!currentUser || !currentUser.active) {
        notify('error', i18n.t('ui.mustSignInToChange'));
        return false;
      }
      const perm = can(resource, action, options);
      if (!perm.allowed) {
        notify('error', perm.reason || i18n.t('ui.noPermissionOnResource', { action, resource }));
        return false;
      }
      mutateDb(updater, audit);
      return true;
    },
    [currentUser, can, mutateDb, notify]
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
    canManageDataSafety: canResetDemoData,
    saveStatus,
    externalChange,
    exportBackup,
    restoreBackup,
    loginAsUser,
    loginWithCredentials,
    logout,
    switchOrganization,
    switchRole,
    resetDemoData,
    mutateDb,
    guardedMutateDb,
    can,
    entitlementCtx,
    makerCheckerEffective,
    exportAccess,
    exportAccessAny,
    hasFeature,
    checkLimit,
    toasts,
    notify,
    dismissToast,
  };

  if (recovery) {
    return (
      <AppContext.Provider value={value}>
        <RecoveryScreen
          recovery={recovery}
          language={language}
          setLanguage={setLanguage}
          onRestored={(restored) => {
            setDb(restored);
            setRecovery(null);
            setSession(EMPTY_SESSION);
            persistSession(EMPTY_SESSION);
            notify('success', i18n.t('dataSafety.restoreDone'));
          }}
          onReset={() => {
            const fresh = resetMockDatabase();
            setDb(fresh);
            setRecovery(null);
            setSession(EMPTY_SESSION);
            persistSession(EMPTY_SESSION);
          }}
        />
      </AppContext.Provider>
    );
  }

  return (
    <AppContext.Provider value={value}>
      {!saveStatus.ok && (
        <div className="fixed top-0 inset-x-0 z-[70] bg-rose-900 text-white text-xs font-medium px-4 py-2.5 flex flex-wrap items-center justify-center gap-3 no-print" role="alert">
          <span>{saveStatus.error || i18n.t('dataSafety.saveFailed')}</span>
          <button
            type="button"
            className="underline font-semibold"
            onClick={() => downloadBackup(db, currentUser?.name)}
          >
            {i18n.t('dataSafety.downloadBackupNow')}
          </button>
        </div>
      )}
      {externalChange && (
        <div className="fixed top-0 inset-x-0 z-[69] bg-amber-900 text-white text-xs font-medium px-4 py-2.5 flex flex-wrap items-center justify-center gap-3 no-print" role="alert">
          <span>{i18n.t('dataSafety.multiTabWarning')}</span>
          <button type="button" className="underline font-semibold" onClick={reloadFromStorage}>
            {i18n.t('dataSafety.multiTabReload')}
          </button>
          <button type="button" className="underline" onClick={() => setExternalChange(null)}>
            {i18n.t('dataSafety.multiTabKeepMine')}
          </button>
        </div>
      )}
      {children}
    </AppContext.Provider>
  );
};

/**
 * Shown instead of the app when saved LocalStorage data is corrupt or from
 * an incompatible schema. The stored payload is left untouched (and
 * quarantined) until the user explicitly restores a backup or resets.
 */
const RecoveryScreen: React.FC<{
  recovery: RecoveryInfo;
  language: Language;
  setLanguage: (lang: Language) => void;
  onRestored: (db: DatabaseState) => void;
  onReset: () => void;
}> = ({ recovery, language, setLanguage, onRestored, onReset }) => {
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [pendingData, setPendingData] = useState<DatabaseState | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  const onFile = async (file: File | undefined) => {
    setPreview(null);
    setPendingData(null);
    setErrors([]);
    if (!file) return;
    const result = parseBackupText(await file.text());
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setPreview(result.preview);
    setPendingData(result.data);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-10">
      <div className="max-w-lg w-full bg-white border border-rose-200 rounded-xl shadow p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-lg font-semibold text-rose-900">{i18n.t('dataSafety.recoveryTitle')}</h1>
          <div className="flex gap-1 text-xs">
            <button type="button" className={language === 'en' ? 'font-bold underline' : ''} onClick={() => setLanguage('en')}>EN</button>
            <span>/</span>
            <button type="button" className={language === 'mr' ? 'font-bold underline' : ''} onClick={() => setLanguage('mr')}>मराठी</button>
          </div>
        </div>
        <p className="text-sm text-slate-700">{i18n.t('dataSafety.recoveryBody')}</p>
        <ul className="text-xs text-rose-800 bg-rose-50 border border-rose-100 rounded-lg px-3 py-2 space-y-1">
          {recovery.errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>

        <label className="block text-sm font-medium text-slate-800">
          {i18n.t('dataSafety.importBackup')}
          <input
            type="file"
            accept="application/json,.json"
            className="mt-1 block w-full text-xs"
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
        </label>
        {errors.length > 0 && (
          <ul className="text-xs text-rose-800 bg-rose-50 border border-rose-100 rounded-lg px-3 py-2 space-y-1">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
        {preview && pendingData && (
          <div className="text-xs bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 space-y-1">
            <p className="font-semibold">{i18n.t('dataSafety.importPreviewTitle')}</p>
            <p>{i18n.t('dataSafety.exportedAt')}: {preview.exportedAt || '—'}</p>
            <p>
              {i18n.t('dataSafety.organizations')}: {preview.organizations.map((o) => o.nameEn).join(', ')} ·{' '}
              {i18n.t('dataSafety.members')}: {preview.counts.members} · {i18n.t('dataSafety.records')}: {preview.counts.totalRecords}
            </p>
            {preview.willMigrate && <p>{i18n.t('dataSafety.willMigrate')}</p>}
            <button
              type="button"
              className="mt-1 bg-rose-900 text-white text-xs font-semibold px-3 py-2 rounded-lg"
              onClick={() => {
                const result = restoreMockDatabase(pendingData);
                if (result.ok) onRestored(result.db);
                else setErrors([result.error]);
              }}
            >
              {i18n.t('dataSafety.confirmRestore')}
            </button>
          </div>
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            className="border border-slate-300 text-xs font-medium px-3 py-2 rounded-lg"
            onClick={() => downloadTextFile(recovery.raw, 'bachat-gat-unreadable-data.json')}
          >
            {i18n.t('dataSafety.recoveryDownloadRaw')}
          </button>
          <button
            type="button"
            className="border border-rose-300 text-rose-900 text-xs font-medium px-3 py-2 rounded-lg"
            onClick={() => {
              if (window.confirm(i18n.t('dataSafety.recoveryResetConfirm'))) onReset();
            }}
          >
            {i18n.t('dataSafety.recoveryReset')}
          </button>
        </div>
      </div>
    </div>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
