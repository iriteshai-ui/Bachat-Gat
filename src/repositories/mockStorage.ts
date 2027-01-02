import { ensureOrganizationAccountHeads } from '../domain/accounting';
import type { DatabaseState, FinancialPeriod } from '../domain/types';
import { CURRENT_SCHEMA_VERSION, migrateDatabase } from '../services/backup';
import { createBazarSeedSlice } from './bazarSeedData';
import { createSeedDatabase } from './seedData';

const STORAGE_KEY = 'bachat_gat_erp_v2_db';
const META_KEY = 'bachat_gat_erp_v2_db_meta';
/** Corrupt/unreadable payloads are copied here before any reset, never silently dropped. */
const QUARANTINE_KEY = 'bachat_gat_erp_v2_db_quarantine';
export { CURRENT_SCHEMA_VERSION };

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

// ============================================================
// Save status + multi-tab change detection
// ============================================================

export interface SaveResult {
  ok: boolean;
  /** Human-readable failure reason when ok is false. */
  error?: string;
  quotaExceeded?: boolean;
  at: string;
}

let lastSaveResult: SaveResult = { ok: true, at: new Date().toISOString() };
const saveListeners = new Set<(result: SaveResult) => void>();

export function getLastSaveResult(): SaveResult {
  return lastSaveResult;
}

export function subscribeSaveStatus(listener: (result: SaveResult) => void): () => void {
  saveListeners.add(listener);
  return () => saveListeners.delete(listener);
}

function publishSaveResult(result: SaveResult): SaveResult {
  lastSaveResult = result;
  saveListeners.forEach((l) => l(result));
  return result;
}

/** Identifies this tab in the meta stamp so other tabs can tell writes apart. */
const TAB_ID = `tab_${Math.random().toString(36).slice(2, 10)}`;
let lastKnownRevision = 0;
let lastWrittenRaw: string | null = null;

interface StorageMeta {
  revision: number;
  updatedAt: string;
  tabId: string;
}

function readMeta(): StorageMeta | null {
  try {
    const raw = window.localStorage.getItem(META_KEY);
    return raw ? (JSON.parse(raw) as StorageMeta) : null;
  } catch {
    return null;
  }
}

export interface ExternalChange {
  revision: number;
  updatedAt: string;
}

/**
 * Fires when ANOTHER tab writes the database (storage events never fire in
 * the originating tab). The app must warn + offer reload instead of silently
 * overwriting the other tab's work on its next save (last-write-wins).
 */
export function subscribeExternalChange(listener: (change: ExternalChange) => void): () => void {
  const handler = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY && event.key !== META_KEY) return;
    if (event.key === STORAGE_KEY && event.newValue !== null && event.newValue === lastWrittenRaw) return;
    const meta = readMeta();
    if (meta && meta.tabId === TAB_ID) return;
    listener({
      revision: meta?.revision ?? lastKnownRevision + 1,
      updatedAt: meta?.updatedAt ?? new Date().toISOString(),
    });
  };
  window.addEventListener('storage', handler);
  return () => window.removeEventListener('storage', handler);
}

export function writeMockDatabase(state: DatabaseState): SaveResult {
  try {
    const raw = JSON.stringify(state);
    window.localStorage.setItem(STORAGE_KEY, raw);
    lastWrittenRaw = raw;
    // Meta stamp is best-effort: a meta failure must not fail the real save.
    try {
      const meta: StorageMeta = {
        revision: Math.max(lastKnownRevision, readMeta()?.revision ?? 0) + 1,
        updatedAt: new Date().toISOString(),
        tabId: TAB_ID,
      };
      window.localStorage.setItem(META_KEY, JSON.stringify(meta));
      lastKnownRevision = meta.revision;
    } catch {
      // ignore — database itself was saved
    }
    return publishSaveResult({ ok: true, at: new Date().toISOString() });
  } catch (err) {
    const quotaExceeded =
      err instanceof DOMException &&
      (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED' || err.code === 22);
    console.error('Failed to persist mock database to LocalStorage:', err);
    return publishSaveResult({
      ok: false,
      quotaExceeded,
      error: quotaExceeded
        ? 'Browser storage is full (quota exceeded). Your latest change could NOT be saved — export a backup now and free up space.'
        : 'Your latest change could NOT be saved to browser storage. Export a backup now to avoid losing work.',
      at: new Date().toISOString(),
    });
  }
}

// ============================================================
// Load with migration + recovery (never a silent wipe)
// ============================================================

export interface RecoveryInfo {
  /** Why the saved data could not be loaded. */
  reason: string;
  errors: string[];
  /** The unreadable payload, preserved for download/support. */
  raw: string;
}

export type LoadResult =
  | { status: 'ok' | 'seeded' | 'migrated'; db: DatabaseState; migratedFrom?: number }
  | { status: 'recovery'; db: DatabaseState; recovery: RecoveryInfo };

function quarantine(raw: string, reason: string): void {
  try {
    // Keep the FIRST quarantined payload; later loads must not replace it.
    if (!window.localStorage.getItem(QUARANTINE_KEY)) {
      window.localStorage.setItem(
        QUARANTINE_KEY,
        JSON.stringify({ quarantinedAt: new Date().toISOString(), reason, raw }),
      );
    }
  } catch {
    // Storage may be full/corrupt — the recovery screen still offers a download.
  }
}

function recoveryResult(raw: string, errors: string[]): LoadResult {
  const reason = errors[0] || 'Saved data could not be read.';
  quarantine(raw, reason);
  // Seed is returned for in-memory use only and is NOT written over the
  // saved payload; the app shows a recovery screen until the user chooses
  // restore-from-backup or an explicit reset.
  return { status: 'recovery', db: createSeedDatabase(), recovery: { reason, errors, raw } };
}

export function loadMockDatabase(): LoadResult {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch (err) {
    return recoveryResult('', [
      `Browser storage could not be read (${err instanceof Error ? err.message : 'unknown error'}).`,
    ]);
  }
  if (!raw) {
    const seeded = createSeedDatabase();
    writeMockDatabase(seeded);
    return { status: 'seeded', db: seeded };
  }
  lastKnownRevision = readMeta()?.revision ?? lastKnownRevision;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return recoveryResult(raw, ['Saved data is corrupted (invalid JSON) and could not be loaded.']);
  }

  const migrated = migrateDatabase(parsed);
  if (!migrated.ok) return recoveryResult(raw, migrated.errors);

  const db = ensureCompatibility(migrated.db);
  if (migrated.migratedFrom !== null) {
    // Persist the upgraded schema so the migration runs once. If the write
    // fails, the in-memory DB is still usable and save-status surfaces it.
    writeMockDatabase(db);
    return { status: 'migrated', db, migratedFrom: migrated.migratedFrom };
  }
  // Current-schema browsers load exactly as before (ensureCompatibility merge,
  // no rewrite of the stored payload).
  return { status: 'ok', db };
}

export function readMockDatabase(): DatabaseState {
  return loadMockDatabase().db;
}

/**
 * Replace the whole database with an already-validated restore payload.
 * All-or-nothing: compatibility merge runs before the single write, and if
 * the write fails the previous payload is put back and ok:false returned —
 * callers must keep showing the old state in that case.
 */
export function restoreMockDatabase(
  validated: DatabaseState,
): { ok: true; db: DatabaseState } | { ok: false; error: string } {
  const next = ensureCompatibility(validated);
  let previousRaw: string | null = null;
  try {
    previousRaw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    // ignore
  }
  const result = writeMockDatabase(next);
  if (!result.ok) {
    if (previousRaw !== null) {
      try {
        window.localStorage.setItem(STORAGE_KEY, previousRaw);
        lastWrittenRaw = previousRaw;
      } catch {
        // Rollback also failed (e.g. quota) — previous data may be lost;
        // the caller surfaces the error and the auto-backup download.
      }
    }
    return { ok: false, error: result.error || 'Restore could not be saved.' };
  }
  return { ok: true, db: next };
}

export function resetMockDatabase(): DatabaseState {
  const seeded = createSeedDatabase();
  writeMockDatabase(seeded);
  return seeded;
}
