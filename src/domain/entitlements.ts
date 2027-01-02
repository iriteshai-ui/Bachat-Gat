// ============================================================
// SaaS Subscription Entitlement Service
// Single source of truth for plan features, module toggles,
// organization status and plan limits. Components must ask here
// (directly, or via appContext hasFeature/checkLimit) instead of
// hardcoding plan restrictions.
//
// Enforcement layers (client-side; a backend must re-check):
//  - Route gating in App.tsx (member portal, Bazar, customization,
//    dividends, fixed deposits, suspended organizations)
//  - UI/action gating in the owning pages (public registration,
//    custom-field creation, approval effects, plan changes)
//  - evaluateExportAccess() for export buttons: a role 'export'
//    permission AND the plan exportExcelPdf feature are both
//    required. Export call sites live in page files; they must
//    combine can(resource, 'export') with this check.
// ============================================================

import type {
  DatabaseState,
  Organization,
  PlatformSettings,
  SubscriptionPlan,
} from './types';

export interface TenantUsage {
  clusters: number;
  shgs: number;
  members: number;
  users: number;
  customFields: number;
  storageMb: number;
}

export type LimitKey = keyof SubscriptionPlan['limits'];
export type FeatureKey = keyof SubscriptionPlan['features'];

/** Modules that can be gated by plan feature + org toggle + global toggle. */
export type ModuleKey =
  | 'memberPortal'
  | 'publicRegistration'
  | 'bazar'
  | 'customFields'
  | 'customWorkflows'
  | 'customReports'
  | 'makerChecker'
  | 'consolidatedReports'
  | 'bilingualPrint'
  | 'exports'
  | 'dividends'
  | 'fixedDeposits';

export const MODULE_LABELS: Record<ModuleKey, string> = {
  memberPortal: 'Member Portal',
  publicRegistration: 'Public Registration',
  bazar: 'Bachat Gat Bazar',
  customFields: 'Custom Fields',
  customWorkflows: 'Custom Workflows',
  customReports: 'Custom Reports',
  makerChecker: 'Maker-Checker Approvals',
  consolidatedReports: 'Consolidated Reports',
  bilingualPrint: 'Bilingual Print',
  exports: 'Excel/PDF/CSV Exports',
  dividends: 'Dividends',
  fixedDeposits: 'Fixed Deposits',
};

export interface EntitlementContext {
  org: Organization | null;
  plan: SubscriptionPlan | null;
  platformSettings?: PlatformSettings | null;
  /** Real platform admin: may enter a suspended tenant (support view). */
  isPlatformAdmin?: boolean;
  /** Demo Mode exploration: may view a suspended tenant, clearly bannered. */
  demoMode?: boolean;
}

export interface EntitlementDecision {
  allowed: boolean;
  /** Human-readable reason when blocked (safe to show in UI). */
  reason?: string;
  /** Which layer blocked it. */
  blockedBy?: 'org_status' | 'platform' | 'plan' | 'org_toggle' | 'maintenance';
}

export function getPlanForOrg(
  org: Organization | null,
  plans: SubscriptionPlan[]
): SubscriptionPlan | null {
  if (!org) return null;
  return plans.find((p) => p.id === org.subscriptionPlanId) || plans[0] || null;
}

export function checkFeatureEntitlement(
  plan: SubscriptionPlan | null,
  feature: FeatureKey
): boolean {
  if (!plan) return false;
  return Boolean(plan.features[feature]);
}

export function checkLimitEntitlement(
  plan: SubscriptionPlan | null,
  limitKey: LimitKey,
  currentCount: number
): { allowed: boolean; current: number; max: number; percentUsed: number } {
  if (!plan) {
    return { allowed: false, current: currentCount, max: 0, percentUsed: 100 };
  }
  const max = plan.limits[limitKey];
  const percentUsed = max > 0 ? Math.min(100, Math.round((currentCount / max) * 100)) : 100;
  return {
    allowed: currentCount < max,
    current: currentCount,
    max,
    percentUsed,
  };
}

/** Current usage of one tenant, for limit checks and plan-change warnings. */
export function tenantUsage(db: DatabaseState, organizationId: string): TenantUsage {
  const userIds = new Set(
    db.memberships
      .filter((m) => m.organizationId === organizationId && m.active)
      .map((m) => m.userId)
  );
  return {
    clusters: db.clusters.filter((c) => c.organizationId === organizationId).length,
    shgs: db.shgs.filter((s) => s.organizationId === organizationId).length,
    members: db.members.filter((m) => m.organizationId === organizationId).length,
    users: userIds.size,
    customFields: db.customFields.filter((f) => f.organizationId === organizationId).length,
    storageMb: 0,
  };
}

const USAGE_TO_LIMIT: { usageKey: keyof TenantUsage; limitKey: LimitKey; label: string }[] = [
  { usageKey: 'clusters', limitKey: 'maxClusters', label: 'clusters' },
  { usageKey: 'shgs', limitKey: 'maxShgs', label: 'SHGs' },
  { usageKey: 'members', limitKey: 'maxMembers', label: 'members' },
  { usageKey: 'users', limitKey: 'maxUsers', label: 'users' },
  { usageKey: 'customFields', limitKey: 'maxCustomFields', label: 'custom fields' },
];

/**
 * Limits a tenant already exceeds under a (candidate) plan. Existing
 * records are grandfathered; creation of new ones is blocked by the
 * per-action checkLimit calls until usage drops or the plan grows.
 */
export function exceededLimits(
  plan: SubscriptionPlan | null,
  usage: TenantUsage
): { limitKey: LimitKey; label: string; current: number; max: number }[] {
  if (!plan) return [];
  return USAGE_TO_LIMIT.filter(({ usageKey, limitKey }) => usage[usageKey] > plan.limits[limitKey]).map(
    ({ usageKey, limitKey, label }) => ({
      limitKey,
      label,
      current: usage[usageKey],
      max: plan.limits[limitKey],
    })
  );
}

/**
 * Suspended (or rejected) organizations cannot be used by their own
 * users. Platform admins (support) and explicit Demo Mode exploration
 * may still enter, and callers should banner that state.
 */
export function orgAccessDecision(ctx: EntitlementContext): EntitlementDecision {
  const { org } = ctx;
  if (!org) return { allowed: true };
  if (org.status !== 'suspended' && org.status !== 'rejected') return { allowed: true };
  if (ctx.isPlatformAdmin || ctx.demoMode) return { allowed: true };
  return {
    allowed: false,
    blockedBy: 'org_status',
    reason:
      org.status === 'suspended'
        ? `Organization "${org.nameEn}" is suspended. Access is blocked until a Platform Admin reactivates it. Please contact your federation/platform support.`
        : `Organization "${org.nameEn}" is not active (status: ${org.status}). Access is blocked. Please contact platform support.`,
  };
}

export function isOrgSuspended(org: Organization | null): boolean {
  return org?.status === 'suspended' || org?.status === 'rejected';
}

function planFeatureFor(module: ModuleKey): FeatureKey | null {
  switch (module) {
    case 'exports':
      return 'exportExcelPdf';
    case 'bazar':
    case 'dividends':
    case 'fixedDeposits':
      // No plan feature key exists for these; they are controlled by the
      // platform global module toggle (and the org bazar toggle).
      return null;
    default:
      return module;
  }
}

function globalModuleEnabled(
  settings: PlatformSettings | null | undefined,
  module: ModuleKey
): boolean {
  if (!settings) return true;
  const g = settings.globalModules;
  switch (module) {
    case 'memberPortal':
      return g.memberPortal !== false;
    case 'publicRegistration':
      // allowPublicOrgRegistration is narrower (new-organization onboarding
      // only) and is checked separately by the org registration page.
      return g.publicRegistration !== false;
    case 'customFields':
      return g.customFields !== false;
    case 'customWorkflows':
    case 'makerChecker':
      return g.workflows !== false;
    case 'dividends':
      return g.dividends !== false;
    case 'fixedDeposits':
      return g.fixedDeposits !== false;
    case 'bazar':
      return g.bazar !== false;
    default:
      return true;
  }
}

function orgToggleEnabled(org: Organization | null, module: ModuleKey): boolean {
  if (!org) return true;
  switch (module) {
    case 'memberPortal':
      return org.memberPortalEnabled !== false;
    case 'makerChecker':
      return org.makerCheckerEnabled !== false;
    case 'bazar':
      // Undefined means "not switched off" so pre-toggle tenants (and the
      // seeded demo orgs) keep working; only an explicit false disables.
      return org.bazarEnabled !== false;
    default:
      return true;
  }
}

/**
 * Full module decision: org status -> platform global toggle ->
 * plan feature -> organization toggle. The first blocking layer
 * provides the user-facing reason.
 */
export function evaluateModuleAccess(
  ctx: EntitlementContext,
  module: ModuleKey
): EntitlementDecision {
  const label = MODULE_LABELS[module];

  const orgDecision = orgAccessDecision(ctx);
  if (!orgDecision.allowed) return orgDecision;

  if (ctx.platformSettings?.maintenanceMode && module === 'publicRegistration') {
    return {
      allowed: false,
      blockedBy: 'maintenance',
      reason:
        'Public registration is temporarily unavailable due to platform maintenance. Please try again later.',
    };
  }

  if (!globalModuleEnabled(ctx.platformSettings, module)) {
    return {
      allowed: false,
      blockedBy: 'platform',
      reason: `${label} is disabled platform-wide by the Platform Admin.`,
    };
  }

  const feature = planFeatureFor(module);
  if (feature && ctx.org && !checkFeatureEntitlement(ctx.plan, feature)) {
    return {
      allowed: false,
      blockedBy: 'plan',
      reason: `${label} is not included in your current${ctx.plan ? ` ${ctx.plan.nameEn}` : ''} plan. Please upgrade the subscription to enable it.`,
    };
  }

  if (!orgToggleEnabled(ctx.org, module)) {
    return {
      allowed: false,
      blockedBy: 'org_toggle',
      reason:
        module === 'memberPortal'
          ? 'The Member Portal is switched off for this organization. An Organization Admin can enable it in Settings (plan permitting).'
          : module === 'bazar'
            ? 'Bachat Gat Bazar is switched off for this organization.'
            : `${label} is switched off for this organization.`,
    };
  }

  return { allowed: true };
}

/**
 * Maker-checker is only really on when the platform workflow module,
 * the plan feature AND the organization toggle all allow it. Turning
 * the org toggle on cannot grant a feature the plan does not include.
 */
export function effectiveMakerCheckerEnabled(ctx: EntitlementContext): boolean {
  return evaluateModuleAccess(ctx, 'makerChecker').allowed;
}

/**
 * Exports need BOTH the role's export permission (checked by callers
 * via can(resource, 'export')) AND the plan export feature. Pass the
 * role decision in; this returns the combined decision with a reason
 * that distinguishes "your role" from "your plan".
 */
export function evaluateExportAccess(
  ctx: EntitlementContext,
  roleExportAllowed: boolean
): EntitlementDecision {
  if (!roleExportAllowed) {
    return { allowed: false, reason: 'Your role does not have export permission for this data.' };
  }
  return evaluateModuleAccess(ctx, 'exports');
}
