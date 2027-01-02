import { ensureOrganizationAccountHeads } from '../domain/accounting';
import type { DatabaseState, FinancialPeriod } from '../domain/types';
import { createBazarSeedSlice } from './bazarSeedData';
import { createSeedDatabase } from './seedData';

const STORAGE_KEY = 'bachat_gat_erp_v2_db';
export const CURRENT_SCHEMA_VERSION = 2;

const union = <T,>(a: T[] = [], b: T[] = []): T[] => [...new Set([...a, ...b])];

/** Append seed records whose id is not already present (existing data wins). */
function mergeById<T extends { id: string }>(existing: T[] = [], seedRecords: T[] = []): T[] {
  const existingIds = new Set(existing.map((r) => r.id));
  return [...existing, ...seedRecords.filter((r) => !existingIds.has(r.id))];
}

function ensureCompatibility(db: DatabaseState): DatabaseState {
  let accountHeads = db.accountHeads || [];
  for (const org of db.organizations) {
    accountHeads = ensureOrganizationAccountHeads(accountHeads, org.id);
  }

  const seed = createSeedDatabase();

  let financialPeriods: FinancialPeriod[] = db.financialPeriods || [];
  if (financialPeriods.length === 0) {
    financialPeriods = db.organizations.flatMap((org) => [
      {
        id: `fp_${org.id}_2526`,
        organizationId: org.id,
        code: '2025-26',
        nameEn: 'FY 2025-26 (Apr 2025 – Mar 2026)',
        nameMr: 'आर्थिक वर्ष २०२५-२६',
        startDate: '2025-04-01',
        endDate: '2026-03-31',
        status: 'closed' as const,
        closedAt: '2026-04-05T10:00:00.000Z',
        closedByName: 'System Migration',
      },
      {
        id: `fp_${org.id}_2627`,
        organizationId: org.id,
        code: '2026-27',
        nameEn: 'FY 2026-27 (Apr 2026 – Mar 2027)',
        nameMr: 'आर्थिक वर्ष २०२६-२७',
        startDate: '2026-04-01',
        endDate: '2027-03-31',
        status: 'open' as const,
      },
    ]);
  }
  // Pick up periods added for existing orgs in newer seeds (e.g. Konkan FY 2025-26).
  financialPeriods = mergeById(
    financialPeriods,
    seed.financialPeriods.filter((fp) => fp.id === 'fp_kon_2526'),
  );

  // Roles: add missing seed roles, and union seed permissions into existing system
  // roles so permission fixes (e.g. Bazar Manager purchase approve, Accountant
  // storefront access) reach browsers saved by older versions. Custom permissions
  // already present are kept; nothing is removed.
  const existingRoles = db.roles || [];
  const roles = seed.roles.reduce(
    (acc, seedRole) => {
      const idx = acc.findIndex((r) => r.code === seedRole.code && r.organizationId === seedRole.organizationId);
      if (idx === -1) return [...acc, seedRole];
      const existing = acc[idx];
      const permissions = seedRole.permissions.reduce(
        (perms, seedPerm) => {
          const pIdx = perms.findIndex((p) => p.resource === seedPerm.resource);
          if (pIdx === -1) return [...perms, seedPerm];
          const merged = {
            ...perms[pIdx],
            actions: union(perms[pIdx].actions, seedPerm.actions),
            canExport: perms[pIdx].canExport || seedPerm.canExport,
            canViewSensitiveFields:
              perms[pIdx].canViewSensitiveFields || seedPerm.canViewSensitiveFields,
          };
          return perms.map((p, i) => (i === pIdx ? merged : p));
        },
        [...existing.permissions],
      );
      return acc.map((r, i) => (i === idx ? { ...existing, permissions } : r));
    },
    [...existingRoles],
  );

  // Users: merge seed users added in newer releases (Konkan admin, Bazar checker)
  // into databases saved by older versions, without wiping existing data.
  const existingUsers = db.users || [];
  const missingUsers = seed.users.filter(
    (su) =>
      !existingUsers.some(
        (u) => u.id === su.id || u.email.toLowerCase() === su.email.toLowerCase(),
      ),
  );
  const users = [...existingUsers, ...missingUsers];

  // Memberships: add missing seed memberships, and union seed roleCodes/scope into
  // existing seed memberships (e.g. bazar_seller for the Member Seller login,
  // bazar_shg_rep + Pragati scope for the SHG Representative login). Existing
  // assignments are never removed by this merge.
  const existingMemberships = db.memberships || [];
  const memberships = seed.memberships.reduce(
    (acc, seedMembership) => {
      const idx = acc.findIndex((m) => m.id === seedMembership.id);
      if (idx === -1) return [...acc, seedMembership];
      const existing = acc[idx];
      const merged = {
        ...existing,
        roleCodes: union(existing.roleCodes, seedMembership.roleCodes),
        assignedClusterIds: union(existing.assignedClusterIds, seedMembership.assignedClusterIds),
        assignedShgIds: union(existing.assignedShgIds, seedMembership.assignedShgIds),
        linkedMemberId: existing.linkedMemberId || seedMembership.linkedMemberId,
      };
      return acc.map((m, i) => (i === idx ? merged : m));
    },
    [...existingMemberships],
  );

  // Konkan had an org/cluster/SHG/members but no login or books in older seeds.
  // Merge its seed financial records (opening journal, savings, bank account,
  // expense) when absent so the Konkan admin login lands on coherent data
  // without a reset. Other orgs' financial records are NOT merged: reconciled
  // seed totals for Sahyadri/Vidarbha apply on fresh install / Reset Demo Data,
  // so existing browsers keep their own ledger history untouched.
  const konkanSeed = <T extends { id: string; organizationId: string }>(records: T[]): T[] =>
    records.filter((r) => r.organizationId === 'org_konkan');
  const transactions = mergeById(db.transactions || [], konkanSeed(seed.transactions));
  const savingsEntries = mergeById(db.savingsEntries || [], konkanSeed(seed.savingsEntries));
  const bankAccounts = mergeById(db.bankAccounts || [], konkanSeed(seed.bankAccounts));
  const expenses = mergeById(db.expenses || [], konkanSeed(seed.expenses));

  const seedBazar = seed.bazar ?? createBazarSeedSlice();
  const baseBazar =
    db.bazar && db.bazar.products && db.bazar.products.length > 0
      ? db.bazar
      : createBazarSeedSlice();
  // Merge new Bazar seed records (submitted purchase bill for the checker,
  // its approval entry, and the two missing customer receipts) by id.
  // Only the newly added records are merged, so records a user deleted from an
  // older seed are not resurrected.
  const bazar = {
    ...baseBazar,
    purchaseBills: mergeById(
      baseBazar.purchaseBills || [],
      seedBazar.purchaseBills.filter((b) => b.id === 'bpb_4'),
    ),
    approvals: mergeById(
      baseBazar.approvals || [],
      seedBazar.approvals.filter((a) => a.id === 'bap_4'),
    ),
    payments: mergeById(
      baseBazar.payments || [],
      seedBazar.payments.filter((pay) => pay.id === 'bpy_5' || pay.id === 'bpy_6'),
    ),
  };

  const platformSettings = db.platformSettings
    ? {
        ...db.platformSettings,
        globalModules: {
          ...db.platformSettings.globalModules,
          bazar: db.platformSettings.globalModules?.bazar ?? true,
        },
      }
    : db.platformSettings;

  return {
    ...db,
    platformSettings,
    roles,
    users,
    memberships,
    accountHeads,
    financialPeriods,
    transactions,
    savingsEntries,
    bankAccounts,
    expenses,
    bazar,
  };
}

export function readMockDatabase(): DatabaseState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seeded = createSeedDatabase();
      writeMockDatabase(seeded);
      return seeded;
    }
    const parsed = JSON.parse(raw) as DatabaseState;
    if (!parsed || parsed.schemaVersion !== CURRENT_SCHEMA_VERSION) {
      const seeded = createSeedDatabase();
      writeMockDatabase(seeded);
      return seeded;
    }
    return ensureCompatibility(parsed);
  } catch {
    const seeded = createSeedDatabase();
    writeMockDatabase(seeded);
    return seeded;
  }
}

export function writeMockDatabase(state: DatabaseState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.error('Failed to persist mock database to LocalStorage:', err);
  }
}

export function resetMockDatabase(): DatabaseState {
  const seeded = createSeedDatabase();
  writeMockDatabase(seeded);
  return seeded;
}
