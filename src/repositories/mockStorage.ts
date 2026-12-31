import { ensureOrganizationAccountHeads } from '../domain/accounting';
import type { DatabaseState, FinancialPeriod } from '../domain/types';
import { createBazarSeedSlice } from './bazarSeedData';
import { createDefaultRoles, createSeedDatabase } from './seedData';

const STORAGE_KEY = 'bachat_gat_erp_v2_db';
export const CURRENT_SCHEMA_VERSION = 2;

function ensureCompatibility(db: DatabaseState): DatabaseState {
  let accountHeads = db.accountHeads || [];
  for (const org of db.organizations) {
    accountHeads = ensureOrganizationAccountHeads(accountHeads, org.id);
  }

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

  const defaultRoles = createDefaultRoles();
  const existingRoles = db.roles || [];
  const missingRoles = defaultRoles.filter((dr) => !existingRoles.some((er) => er.code === dr.code));
  const roles = [...existingRoles, ...missingRoles];

  // Merge seed users/memberships added in newer releases (e.g. Bazar roles)
  // into databases saved by older versions, without wiping existing data.
  const seed = createSeedDatabase();
  const existingUsers = db.users || [];
  const missingUsers = seed.users.filter((su) => !existingUsers.some((u) => u.id === su.id));
  const users = [...existingUsers, ...missingUsers];
  const existingMemberships = db.memberships || [];
  const missingMemberships = seed.memberships.filter(
    (sm) => !existingMemberships.some((m) => m.id === sm.id),
  );
  const memberships = [...existingMemberships, ...missingMemberships];

  const bazar = db.bazar && db.bazar.products && db.bazar.products.length > 0
    ? db.bazar
    : createBazarSeedSlice();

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
