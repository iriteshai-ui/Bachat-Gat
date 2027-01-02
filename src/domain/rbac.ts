// ============================================================
// Data-Driven RBAC Permission Engine & Scope Evaluator
// Evaluates: user identity, org membership, role permissions,
// data scope (platform/org/cluster/shg/self), amount limits,
// sensitive field masks, and maker-checker self-approval rules.
// ============================================================

import type {
  AppUser,
  DataScope,
  OrganizationMembership,
  PermissionAction,
  PermissionResource,
  RoleDefinition,
} from './types';

export interface AuthContext {
  user: AppUser | null;
  membership: OrganizationMembership | null;
  activeOrganizationId: string | null;
  activeRoleCode: string | null;
  roles: RoleDefinition[];
}

export interface PermissionCheckResult {
  allowed: boolean;
  scope: DataScope | null;
  maxApprovalAmountPaise?: number;
  maxTransactionAmountPaise?: number;
  canViewSensitiveFields: boolean;
  canExport: boolean;
  reason?: string;
}

const SCOPE_RANK: Record<DataScope, number> = {
  self: 1,
  shg: 2,
  cluster: 3,
  organization: 4,
  platform: 5,
};

export function getEffectiveRoles(ctx: AuthContext): RoleDefinition[] {
  if (!ctx.user) return [];
  const roleCodes = new Set<string>();

  if (ctx.activeRoleCode) {
    roleCodes.add(ctx.activeRoleCode);
  } else {
    if (ctx.user.isPlatformUser && ctx.user.platformRoleCode) {
      roleCodes.add(ctx.user.platformRoleCode);
    }
    if (ctx.membership) {
      ctx.membership.roleCodes.forEach((c) => roleCodes.add(c));
    }
  }

  return ctx.roles.filter(
    (r) =>
      roleCodes.has(r.code) &&
      (r.organizationId === null || r.organizationId === ctx.activeOrganizationId)
  );
}

export function evaluatePermission(
  ctx: AuthContext,
  resource: PermissionResource,
  action: PermissionAction,
  options?: {
    targetOrganizationId?: string;
    targetClusterId?: string;
    targetShgId?: string;
    targetMemberId?: string;
    amountPaise?: number;
    createdByUserId?: string;
    makerCheckerEnabled?: boolean;
  }
): PermissionCheckResult {
  if (!ctx.user) {
    return {
      allowed: false,
      scope: null,
      canViewSensitiveFields: false,
      canExport: false,
      reason: 'Not authenticated',
    };
  }

  const effectiveRoles = getEffectiveRoles(ctx);
  if (effectiveRoles.length === 0) {
    return {
      allowed: false,
      scope: null,
      canViewSensitiveFields: false,
      canExport: false,
      reason: 'No active role assigned',
    };
  }

  // Enforce strict tenant isolation boundary for non-platform resources
  if (
    options?.targetOrganizationId &&
    ctx.activeOrganizationId &&
    options.targetOrganizationId !== ctx.activeOrganizationId &&
    !ctx.user.isPlatformUser
  ) {
    return {
      allowed: false,
      scope: null,
      canViewSensitiveFields: false,
      canExport: false,
      reason: 'Cross-tenant access denied',
    };
  }

  // Maker-checker self-approval prevention
  if (
    action === 'approve' &&
    options?.makerCheckerEnabled &&
    options?.createdByUserId &&
    options.createdByUserId === ctx.user.id
  ) {
    return {
      allowed: false,
      scope: null,
      canViewSensitiveFields: false,
      canExport: false,
      reason: 'Maker-checker policy prevents self-approval',
    };
  }

  let bestScope: DataScope | null = null;
  let maxApproval: number | undefined;
  let maxTx: number | undefined;
  let sensitive = false;
  let canExport = false;

  for (const role of effectiveRoles) {
    for (const rule of role.permissions) {
      if (rule.resource !== resource) continue;
      if (!rule.actions.includes(action)) continue;

      if (!bestScope || SCOPE_RANK[rule.scope] > SCOPE_RANK[bestScope]) {
        bestScope = rule.scope;
      }
      if (rule.maxApprovalAmountPaise !== undefined) {
        maxApproval =
          maxApproval === undefined
            ? rule.maxApprovalAmountPaise
            : Math.max(maxApproval, rule.maxApprovalAmountPaise);
      }
      if (rule.maxTransactionAmountPaise !== undefined) {
        maxTx =
          maxTx === undefined
            ? rule.maxTransactionAmountPaise
            : Math.max(maxTx, rule.maxTransactionAmountPaise);
      }
      if (rule.canViewSensitiveFields) sensitive = true;
      if (rule.canExport) canExport = true;
    }
  }

  if (!bestScope) {
    return {
      allowed: false,
      scope: null,
      canViewSensitiveFields: false,
      canExport: false,
      reason: `Role does not have '${action}' permission on '${resource}'`,
    };
  }

  // Check data scope boundary
  if (bestScope === 'cluster' && options?.targetClusterId && ctx.membership) {
    if (!ctx.membership.assignedClusterIds.includes(options.targetClusterId)) {
      return {
        allowed: false,
        scope: bestScope,
        canViewSensitiveFields: sensitive,
        canExport,
        reason: 'Outside assigned cluster scope',
      };
    }
  }
  if (bestScope === 'shg' && options?.targetShgId && ctx.membership) {
    if (!ctx.membership.assignedShgIds.includes(options.targetShgId)) {
      return {
        allowed: false,
        scope: bestScope,
        canViewSensitiveFields: sensitive,
        canExport,
        reason: 'Outside assigned SHG scope',
      };
    }
  }
  if (bestScope === 'self' && options?.targetMemberId && ctx.membership) {
    if (ctx.membership.linkedMemberId !== options.targetMemberId) {
      return {
        allowed: false,
        scope: bestScope,
        canViewSensitiveFields: sensitive,
        canExport,
        reason: 'Members can only access their own record',
      };
    }
  }

  // Check amount limits
  if (
    action === 'approve' &&
    options?.amountPaise !== undefined &&
    maxApproval !== undefined &&
    options.amountPaise > maxApproval
  ) {
    return {
      allowed: false,
      scope: bestScope,
      maxApprovalAmountPaise: maxApproval,
      canViewSensitiveFields: sensitive,
      canExport,
      reason: 'Exceeds role approval amount limit',
    };
  }
  if (
    action === 'create' &&
    options?.amountPaise !== undefined &&
    maxTx !== undefined &&
    options.amountPaise > maxTx
  ) {
    return {
      allowed: false,
      scope: bestScope,
      maxTransactionAmountPaise: maxTx,
      canViewSensitiveFields: sensitive,
      canExport,
      reason: 'Exceeds role transaction amount limit',
    };
  }

  return {
    allowed: true,
    scope: bestScope,
    maxApprovalAmountPaise: maxApproval,
    maxTransactionAmountPaise: maxTx,
    canViewSensitiveFields: sensitive,
    canExport,
  };
}

// ============================================================
// Portal Access & Landing Helpers (route guards / login routing)
// Access is derived from role definitions + membership assignment,
// never from email addresses. When Demo Mode is ON the active
// (impersonated) role decides admin/bazar access so role exploration
// works; when OFF only roles actually assigned to the user count.
// ============================================================

export const PLATFORM_ADMIN_ROLE_CODES = ['platform_super_admin', 'platform_admin'];

export const BAZAR_ROLE_CODES = [
  'bazar_admin',
  'bazar_manager',
  'bazar_purchase_dept',
  'bazar_inventory_mgr',
  'bazar_seller',
  'bazar_shg_rep',
  'bazar_cluster_rep',
  'bazar_buyer',
];

/** True only for a real platform-admin user (not platform_support, not a demo-switched role). */
export function isPlatformAdmin(user: AppUser | null | undefined): boolean {
  if (!user?.isPlatformUser) return false;
  return !user.platformRoleCode || PLATFORM_ADMIN_ROLE_CODES.includes(user.platformRoleCode);
}

export interface PortalAccessContext {
  user: AppUser | null;
  membership: OrganizationMembership | null;
  activeRoleCode: string | null;
  roles: RoleDefinition[];
  demoMode: boolean;
}

/** Role codes that count for portal access: impersonated role in Demo Mode, assigned roles otherwise. */
export function effectivePortalRoleCodes(ctx: PortalAccessContext): string[] {
  if (ctx.demoMode && ctx.activeRoleCode) return [ctx.activeRoleCode];
  return ctx.membership?.roleCodes ?? (ctx.activeRoleCode ? [ctx.activeRoleCode] : []);
}

export function hasRolePermission(
  roles: RoleDefinition[],
  roleCodes: string[],
  resources: PermissionResource[],
  action: PermissionAction = 'view'
): boolean {
  return roles.some(
    (r) =>
      roleCodes.includes(r.code) &&
      r.permissions.some((p) => resources.includes(p.resource) && p.actions.includes(action))
  );
}

const ERP_RESOURCES: PermissionResource[] = [
  'organization',
  'clusters',
  'shgs',
  'members',
  'savings',
  'loans',
  'transactions',
  'banking',
  'fixed_deposits',
  'expenses',
  'dividends',
  'reports',
  'approvals',
  'users_roles',
  'customization',
  'audit_logs',
  'settings',
];

/**
 * Admin ERP (/app) access: a role with a non-self-scoped ERP permission.
 * Member-only (self scope) and bazar-only roles do not qualify.
 */
export function hasAdminPortalAccess(ctx: PortalAccessContext): boolean {
  if (isPlatformAdmin(ctx.user)) return true;
  const codes = effectivePortalRoleCodes(ctx);
  return ctx.roles.some(
    (r) =>
      codes.includes(r.code) &&
      r.permissions.some(
        (p) => ERP_RESOURCES.includes(p.resource) && p.actions.includes('view') && p.scope !== 'self'
      )
  );
}

/** Bazar (/bazar) access: any bazar_* view permission on an effective role. */
export function hasBazarAccess(ctx: PortalAccessContext): boolean {
  if (isPlatformAdmin(ctx.user)) return true;
  const codes = effectivePortalRoleCodes(ctx);
  return ctx.roles.some(
    (r) =>
      codes.includes(r.code) &&
      r.permissions.some((p) => p.resource.startsWith('bazar_') && p.actions.includes('view'))
  );
}

/**
 * Member portal (/member) access: requires BOTH a linked member record
 * AND the member_portal permission. No fallback member is ever used.
 * Assigned roles always count (own data only), plus the active role in Demo Mode.
 */
export function hasMemberPortalAccess(ctx: PortalAccessContext): boolean {
  if (!ctx.membership?.linkedMemberId) return false;
  const codes = new Set<string>(ctx.membership.roleCodes);
  if (ctx.demoMode && ctx.activeRoleCode) codes.add(ctx.activeRoleCode);
  return hasRolePermission(ctx.roles, [...codes], ['member_portal'], 'view');
}

/** Reset Demo Data: real org_admin membership or platform admin only — demo role switching does not grant it. */
export function canResetDemoData(
  user: AppUser | null,
  memberships: OrganizationMembership[]
): boolean {
  if (isPlatformAdmin(user)) return true;
  if (!user) return false;
  return memberships.some(
    (m) => m.userId === user.id && m.active && m.roleCodes.includes('org_admin')
  );
}

function bazarLandingRoute(roleCodes: string[]): string {
  if (roleCodes.some((c) => ['bazar_admin', 'bazar_manager', 'org_admin'].includes(c))) return '/bazar';
  if (roleCodes.some((c) => ['bazar_purchase_dept', 'bazar_inventory_mgr', 'accountant'].includes(c)))
    return '/bazar/purchase';
  if (roleCodes.includes('bazar_seller')) return '/bazar/sellers';
  if (roleCodes.some((c) => ['treasurer', 'auditor'].includes(c))) return '/bazar/reports';
  return '/bazar/storefront';
}

/**
 * Role-based landing route after login. `preferBazar` is used by the
 * Bazar login page; users without bazar access fall back to their
 * member/admin portal instead of landing on Access Restricted.
 */
export function landingRouteForRoles(
  roleCodes: string[],
  roles: RoleDefinition[],
  options?: { isPlatformAdmin?: boolean; preferBazar?: boolean; hasLinkedMember?: boolean }
): string {
  if (options?.isPlatformAdmin) return options.preferBazar ? '/bazar' : '/app/platform';
  const ctx: PortalAccessContext = {
    user: null,
    membership: {
      id: '',
      userId: '',
      organizationId: '',
      roleCodes,
      assignedClusterIds: [],
      assignedShgIds: [],
      linkedMemberId: options?.hasLinkedMember ? 'linked' : undefined,
      active: true,
      createdAt: '',
    },
    activeRoleCode: roleCodes[0] ?? null,
    roles,
    demoMode: false,
  };
  const bazar = hasBazarAccess(ctx);
  const admin = hasAdminPortalAccess(ctx);
  const member = hasMemberPortalAccess(ctx);
  if (options?.preferBazar && bazar) return bazarLandingRoute(roleCodes);
  if (admin) return '/app';
  if (member) return '/member';
  if (bazar) return bazarLandingRoute(roleCodes);
  if (roleCodes.includes('member')) return '/member';
  return '/app';
}

const PREFERRED_ROLES_BY_ROUTE: Record<string, string[]> = {
  '/member': ['member'],
  '/bazar': ['bazar_admin', 'bazar_manager', 'org_admin'],
  '/bazar/purchase': ['bazar_purchase_dept', 'bazar_inventory_mgr', 'accountant', 'bazar_admin', 'org_admin'],
  '/bazar/sellers': ['bazar_seller', 'shg_admin', 'member', 'bazar_admin', 'org_admin'],
  '/bazar/storefront': [
    'bazar_buyer',
    'bazar_shg_rep',
    'bazar_cluster_rep',
    'member',
    'cluster_admin',
    'shg_admin',
    'bazar_seller',
    'org_admin',
    'bazar_admin',
  ],
  '/bazar/reports': ['bazar_admin', 'bazar_manager', 'treasurer', 'auditor', 'org_admin'],
  '/bazar/orders': ['bazar_shg_rep', 'bazar_cluster_rep', 'bazar_buyer', 'member', 'bazar_seller', 'org_admin'],
  '/bazar/sales': ['bazar_seller', 'bazar_manager', 'accountant', 'member', 'org_admin'],
  '/bazar/creditors': ['bazar_purchase_dept', 'accountant', 'bazar_admin', 'org_admin'],
};

/** Pick the assigned role that best matches a landing route, so the active role grants that page. */
export function preferredRoleForRoute(route: string, roleCodes: string[]): string | undefined {
  const priorities = PREFERRED_ROLES_BY_ROUTE[route] ?? [];
  return priorities.find((c) => roleCodes.includes(c));
}

export interface ScopeRecord {
  clusterId?: string;
  shgId?: string;
  memberId?: string;
}

/** Lookup tables used to resolve member -> SHG -> cluster for a record. */
export interface ScopeLookup {
  shgs?: { id: string; clusterId: string }[];
  members?: { id: string; shgId: string; clusterId: string }[];
}

export function isOrgWideScope(scope: DataScope | null | undefined): boolean {
  return scope === 'platform' || scope === 'organization';
}

/**
 * Fill in missing scope ids from the lookup: a record tagged only
 * with memberId gains its SHG/cluster; one tagged only with shgId
 * gains its cluster. Without this, strict checks below would hide
 * a cluster user's own SHG-tagged rows (or, previously, leak
 * everyone else's).
 */
export function enrichScopeRecord(record: ScopeRecord, lookup?: ScopeLookup): ScopeRecord {
  let { clusterId, shgId, memberId } = record;
  if (memberId && (!shgId || !clusterId)) {
    const member = lookup?.members?.find((m) => m.id === memberId);
    if (member) {
      shgId = shgId || member.shgId;
      clusterId = clusterId || member.clusterId;
    }
  }
  if (shgId && !clusterId) {
    clusterId = lookup?.shgs?.find((s) => s.id === shgId)?.clusterId;
  }
  return { clusterId, shgId, memberId };
}

/**
 * Strict scope check for list/report filtering: cluster/SHG/self
 * users see ONLY records in their assigned scope. A record with no
 * resolvable scope id (org-level row) is NOT visible to scoped
 * users — the previous "missing id means visible" rule leaked
 * org-wide rows into secondary tabs, exports and aggregates.
 * Pass a lookup so member/SHG-tagged records resolve to their
 * cluster before the cluster check.
 */
export function canAccessScopeRecord(
  scope: DataScope | null,
  membership: OrganizationMembership | null,
  record: ScopeRecord,
  lookup?: ScopeLookup
): boolean {
  if (!scope) return false;
  if (isOrgWideScope(scope)) return true;
  if (!membership) return false;
  const rec = enrichScopeRecord(record, lookup);
  if (scope === 'cluster') {
    return Boolean(
      (rec.clusterId && membership.assignedClusterIds.includes(rec.clusterId)) ||
        (rec.shgId && membership.assignedShgIds.includes(rec.shgId))
    );
  }
  if (scope === 'shg') {
    return Boolean(rec.shgId && membership.assignedShgIds.includes(rec.shgId));
  }
  if (scope === 'self') {
    return Boolean(rec.memberId && membership.linkedMemberId === rec.memberId);
  }
  return false;
}

/**
 * Cluster-list visibility: a cluster is in scope when it is assigned
 * (cluster scope), contains an assigned SHG (SHG scope), or is the
 * linked member's cluster (self scope).
 */
export function canAccessCluster(
  scope: DataScope | null,
  membership: OrganizationMembership | null,
  clusterId: string,
  lookup?: ScopeLookup
): boolean {
  if (!scope) return false;
  if (isOrgWideScope(scope)) return true;
  if (!membership) return false;
  if (scope === 'cluster') return membership.assignedClusterIds.includes(clusterId);
  if (scope === 'shg') {
    return Boolean(
      lookup?.shgs?.some(
        (s) => s.clusterId === clusterId && membership.assignedShgIds.includes(s.id)
      )
    );
  }
  if (scope === 'self') {
    const member = lookup?.members?.find((m) => m.id === membership.linkedMemberId);
    return member?.clusterId === clusterId;
  }
  return false;
}
