// ============================================================
// Configurable Hierarchical ID Generation Engine
// Generates organization-scoped unique codes:
//   Cluster ID: e.g. MH2701
//   SHG Code:   e.g. MH2701-JIJA (from Cluster ID + SHG Name)
//   Member ID:  e.g. MH2701-JIJA-M001
// Preserves immutability when names change; validates duplicates;
// gates manual overrides by role with audit metadata.
// ============================================================

import type { Cluster, IdGenerationConfig, Member, Organization, Shg } from './types';

export const DEFAULT_ID_CONFIG: IdGenerationConfig = {
  clusterPrefix: 'MH27',
  clusterStartSeq: 1,
  shgFormat: 'CLUSTER_ALPHA',
  shgAlphaLength: 4,
  memberPrefix: 'M',
  memberPadding: 3,
  separator: '-',
  allowManualOverrideRoles: ['org_admin'],
};

export function getOrgIdConfig(org: Organization | null | undefined): IdGenerationConfig {
  return {
    ...DEFAULT_ID_CONFIG,
    ...(org?.idConfig || {}),
  };
}

export function canOverrideGeneratedId(
  org: Organization | null | undefined,
  activeRoleCode: string | null
): boolean {
  if (!activeRoleCode) return false;
  const cfg = getOrgIdConfig(org);
  return cfg.allowManualOverrideRoles.includes(activeRoleCode) || activeRoleCode === 'platform_super_admin';
}

export function generateClusterCode(
  org: Organization,
  existingClusters: Cluster[]
): string {
  const cfg = getOrgIdConfig(org);
  const used = new Set(
    existingClusters
      .filter((c) => c.organizationId === org.id)
      .map((c) => c.code.trim().toUpperCase())
  );
  let seq = Math.max(1, cfg.clusterStartSeq);
  while (seq < 9999) {
    const candidate = `${cfg.clusterPrefix}${String(seq).padStart(2, '0')}`.toUpperCase();
    if (!used.has(candidate)) return candidate;
    seq += 1;
  }
  return `${cfg.clusterPrefix}${Date.now().toString().slice(-4)}`.toUpperCase();
}

function extractAlphaToken(nameEn: string, length: number): string {
  const cleaned = nameEn
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'SHG'.slice(0, length).padEnd(length, 'X');
  const first = words[0].replace(/[^A-Z0-9]/g, '');
  if (first.length >= length) return first.slice(0, length);
  const combined = words.join('').replace(/[^A-Z0-9]/g, '');
  return combined.slice(0, length).padEnd(length, 'X');
}

export function generateShgCode(
  org: Organization,
  cluster: Cluster | undefined,
  shgNameEn: string,
  existingShgs: Shg[]
): string {
  const cfg = getOrgIdConfig(org);
  const used = new Set(
    existingShgs
      .filter((s) => s.organizationId === org.id)
      .map((s) => s.code.trim().toUpperCase())
  );
  const sep = cfg.separator;
  const clusterPart = (cluster?.code || cfg.clusterPrefix).trim().toUpperCase();

  if (cfg.shgFormat === 'PREFIX_SEQ') {
    let seq = 1;
    while (seq < 9999) {
      const candidate = `${clusterPart}${sep}S${String(seq).padStart(3, '0')}`;
      if (!used.has(candidate)) return candidate;
      seq += 1;
    }
  }

  const baseAlpha = extractAlphaToken(shgNameEn || 'SHG', Math.max(2, cfg.shgAlphaLength));
  const primary = `${clusterPart}${sep}${baseAlpha}`;
  if (!used.has(primary)) return primary;

  let suffix = 2;
  while (suffix < 999) {
    const candidate = `${primary}${suffix}`;
    if (!used.has(candidate)) return candidate;
    suffix += 1;
  }
  return `${primary}${Date.now().toString().slice(-3)}`;
}

export function generateMemberCode(
  org: Organization,
  shg: Shg | undefined,
  existingMembers: Member[]
): string {
  const cfg = getOrgIdConfig(org);
  const sep = cfg.separator;
  const shgPart = (shg?.code || 'SHG').trim().toUpperCase();
  const orgMembers = existingMembers.filter((m) => m.organizationId === org.id);
  const used = new Set(orgMembers.map((m) => m.memberCode.trim().toUpperCase()));
  const shgCount = orgMembers.filter((m) => m.shgId === shg?.id).length;

  let seq = Math.max(1, shgCount + 1);
  // Start from 1 if gaps exist or continue sequentially
  for (let i = 1; i <= seq + 50; i++) {
    const candidate = `${shgPart}${sep}${cfg.memberPrefix}${String(i).padStart(cfg.memberPadding, '0')}`.toUpperCase();
    if (!used.has(candidate)) return candidate;
  }
  return `${shgPart}${sep}${cfg.memberPrefix}${Date.now().toString().slice(-4)}`.toUpperCase();
}

export function isDuplicateClusterCode(
  orgId: string,
  code: string,
  clusters: Cluster[],
  excludeClusterId?: string
): boolean {
  const normalized = code.trim().toUpperCase();
  return clusters.some(
    (c) =>
      c.organizationId === orgId &&
      c.id !== excludeClusterId &&
      c.code.trim().toUpperCase() === normalized
  );
}

export function isDuplicateShgCode(
  orgId: string,
  code: string,
  shgs: Shg[],
  excludeShgId?: string
): boolean {
  const normalized = code.trim().toUpperCase();
  return shgs.some(
    (s) =>
      s.organizationId === orgId &&
      s.id !== excludeShgId &&
      s.code.trim().toUpperCase() === normalized
  );
}

export function isDuplicateMemberCode(
  orgId: string,
  code: string,
  members: Member[],
  excludeMemberId?: string
): boolean {
  const normalized = code.trim().toUpperCase();
  return members.some(
    (m) =>
      m.organizationId === orgId &&
      m.id !== excludeMemberId &&
      m.memberCode.trim().toUpperCase() === normalized
  );
}
