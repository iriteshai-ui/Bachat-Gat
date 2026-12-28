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

export function canAccessScopeRecord(
  scope: DataScope | null,
  membership: OrganizationMembership | null,
  record: { clusterId?: string; shgId?: string; memberId?: string }
): boolean {
  if (!scope) return false;
  if (scope === 'platform' || scope === 'organization') return true;
  if (!membership) return false;
  if (scope === 'cluster') {
    return !record.clusterId || membership.assignedClusterIds.includes(record.clusterId);
  }
  if (scope === 'shg') {
    return !record.shgId || membership.assignedShgIds.includes(record.shgId);
  }
  if (scope === 'self') {
    return Boolean(record.memberId && membership.linkedMemberId === record.memberId);
  }
  return false;
}
