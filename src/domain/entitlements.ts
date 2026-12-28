// ============================================================
// SaaS Subscription Entitlement Service
// Evaluates dynamic plan limits & feature flags per tenant.
// Never hardcodes plan restrictions in components.
// ============================================================

import type { Organization, SubscriptionPlan } from './types';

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
