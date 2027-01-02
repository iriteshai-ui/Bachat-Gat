// ============================================================
// Data safety: backup export / import validation / migrations.
// Pure logic (except download helpers) so it can be unit-tested
// outside the browser. Never mutates its inputs.
// ============================================================

import type { DatabaseState } from '../domain/types';

/** Current on-disk schema. Bump ONLY with a new entry in MIGRATIONS. */
export const CURRENT_SCHEMA_VERSION = 2;

export const BACKUP_APP_ID = 'bachat-gat';
export const BACKUP_KIND = 'bachat-gat-backup';
export const BACKUP_FORMAT_VERSION = 1;

export interface BackupCounts {
  organizations: number;
  clusters: number;
  shgs: number;
  members: number;
  users: number;
  transactions: number;
  savingsEntries: number;
  loans: number;
  totalRecords: number;
}

export interface BackupFile {
  app: typeof BACKUP_APP_ID;
  kind: typeof BACKUP_KIND;
  backupVersion: number;
  schemaVersion: number;
  exportedAt: string;
  exportedBy?: string;
  organizations: { id: string; nameEn: string }[];
  counts: BackupCounts;
  /** cyrb53 hash of JSON.stringify(data), hex. Detects corruption/tampering. */
  checksum: string;
  data: DatabaseState;
}

export interface BackupPreview {
  exportedAt: string;
  exportedBy?: string;
  schemaVersion: number;
  /** True when the backup predates the current schema and will be migrated. */
  willMigrate: boolean;
  organizations: { id: string; nameEn: string }[];
  counts: BackupCounts;
}

export type BackupValidation =
  | { ok: true; preview: BackupPreview; data: DatabaseState }
  | { ok: false; errors: string[] };

/** cyrb53 — small, fast, synchronous 53-bit hash (two seeds, 106-bit output). */
export function checksumString(input: string): string {
  const hash = (seed: number): number => {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < input.length; i++) {
      const ch = input.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 4294967296 * (2097151 & h2) + (h1 >>> 0);
  };
  return `${hash(0).toString(16)}-${hash(0x9e3779b9).toString(16)}`;
}

export function checksumDatabase(db: DatabaseState): string {
  return checksumString(JSON.stringify(db));
}

const COLLECTION_KEYS = [
  'subscriptionPlans',
  'organizationSubscriptions',
  'organizations',
  'organizationApplications',
  'clusters',
  'shgs',
  'members',
  'roles',
  'users',
  'memberships',
  'accountHeads',
  'financialPeriods',
  'transactions',
  'savingsEntries',
  'loans',
  'loanRepayments',
  'bankAccounts',
  'fixedDeposits',
  'expenses',
  'otherReceipts',
  'dividends',
  'workflows',
  'approvalRequests',
  'customFields',
  'reportTemplates',
  'applications',
  'auditLogs',
  'notifications',
] as const;

/**
 * Collections that must exist for a database to be usable at all.
 * financialPeriods / bazar arrived later and are back-filled by
 * ensureCompatibility, so their absence is not corruption.
 */
const CORE_COLLECTION_KEYS = COLLECTION_KEYS.filter((k) => k !== 'financialPeriods');

export function countDatabase(db: DatabaseState): BackupCounts {
  const len = (v: unknown) => (Array.isArray(v) ? v.length : 0);
  let total = 0;
  for (const key of COLLECTION_KEYS) total += len(db[key]);
  if (db.bazar && typeof db.bazar === 'object') {
    for (const v of Object.values(db.bazar)) total += len(v);
  }
  return {
    organizations: len(db.organizations),
    clusters: len(db.clusters),
    shgs: len(db.shgs),
    members: len(db.members),
    users: len(db.users),
    transactions: len(db.transactions),
    savingsEntries: len(db.savingsEntries),
    loans: len(db.loans),
    totalRecords: total,
  };
}

/**
 * Structural validation of a parsed database object.
 * Returns a list of problems (empty = usable). Does not check version
 * compatibility — see migrateDatabase.
 */
export function validateDatabaseShape(value: unknown): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return ['Database is not a JSON object.'];
  }
  const db = value as Record<string, unknown>;
  if (typeof db.schemaVersion !== 'number' || !Number.isInteger(db.schemaVersion) || db.schemaVersion < 1) {
    errors.push('Missing or invalid schemaVersion.');
  }
  if (!db.platformSettings || typeof db.platformSettings !== 'object' || Array.isArray(db.platformSettings)) {
    errors.push('Missing platformSettings.');
  }
  for (const key of CORE_COLLECTION_KEYS) {
    if (!Array.isArray(db[key])) errors.push(`Missing or invalid collection: ${key}.`);
  }
  if (Array.isArray(db.organizations) && db.organizations.length === 0) {
    errors.push('Database contains no organizations (partial/empty data).');
  }
  if (Array.isArray(db.users) && db.users.length === 0) {
    errors.push('Database contains no users (partial/empty data).');
  }
  if (db.bazar !== undefined && (typeof db.bazar !== 'object' || db.bazar === null || Array.isArray(db.bazar))) {
    errors.push('Invalid bazar data slice.');
  }
  return errors;
}

type Migration = (db: Record<string, unknown>) => Record<string, unknown>;

/**
 * Versioned migrations, keyed by the version they upgrade FROM.
 * Each step must be additive/back-filling only — never drop records.
 * v1 → v2: financialPeriods + bazar slice were introduced; older saves
 * may lack newer collections, so back-fill any missing collection with []
 * (ensureCompatibility then merges seed users/roles/periods as before).
 */
const MIGRATIONS: Record<number, Migration> = {
  1: (db) => {
    const next: Record<string, unknown> = { ...db, schemaVersion: 2 };
    for (const key of COLLECTION_KEYS) {
      if (!Array.isArray(next[key])) next[key] = [];
    }
    return next;
  },
};

export type MigrationResult =
  | { ok: true; db: DatabaseState; migratedFrom: number | null }
  | { ok: false; errors: string[] };

/**
 * Bring a parsed database to CURRENT_SCHEMA_VERSION, or explain why not.
 * A database from a NEWER app version is rejected (never downgraded/wiped).
 */
export function migrateDatabase(value: unknown): MigrationResult {
  const shapeErrors = validateDatabaseShape(value);
  // A pre-v2 save may legitimately lack collections the migration back-fills,
  // so only hard-fail early on problems a migration cannot fix.
  const version = (value as Record<string, unknown> | null)?.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { ok: false, errors: shapeErrors.length ? shapeErrors : ['Missing or invalid schemaVersion.'] };
  }
  if (version > CURRENT_SCHEMA_VERSION) {
    return {
      ok: false,
      errors: [
        `This data uses schema version ${version}, which is newer than this app supports (${CURRENT_SCHEMA_VERSION}). Please update the app instead of importing/resetting.`,
      ],
    };
  }
  if (version === CURRENT_SCHEMA_VERSION) {
    return shapeErrors.length
      ? { ok: false, errors: shapeErrors }
      : { ok: true, db: value as DatabaseState, migratedFrom: null };
  }
  let current = value as Record<string, unknown>;
  for (let v = version; v < CURRENT_SCHEMA_VERSION; v++) {
    const step = MIGRATIONS[v];
    if (!step) return { ok: false, errors: [`No migration path from schema version ${v}.`] };
    current = step(current);
  }
  const errors = validateDatabaseShape(current);
  if (errors.length) return { ok: false, errors: [`Migration from schema v${version} produced invalid data:`, ...errors] };
  return { ok: true, db: current as unknown as DatabaseState, migratedFrom: version };
}

export function createBackup(db: DatabaseState, exportedBy?: string): BackupFile {
  return {
    app: BACKUP_APP_ID,
    kind: BACKUP_KIND,
    backupVersion: BACKUP_FORMAT_VERSION,
    schemaVersion: db.schemaVersion,
    exportedAt: new Date().toISOString(),
    exportedBy,
    organizations: (db.organizations || []).map((o) => ({ id: o.id, nameEn: o.nameEn })),
    counts: countDatabase(db),
    checksum: checksumDatabase(db),
    data: db,
  };
}

/**
 * Validate a parsed backup file end-to-end (wrapper, checksum, structure,
 * schema compatibility). On success `data` is already migrated to the
 * current schema and safe to apply wholesale — callers must not partially
 * apply anything when this returns ok:false.
 */
export function validateBackup(value: unknown): BackupValidation {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, errors: ['File is not a Bachat-Gat backup (not a JSON object).'] };
  }
  const file = value as Partial<BackupFile> & Record<string, unknown>;
  const errors: string[] = [];
  if (file.app !== BACKUP_APP_ID || file.kind !== BACKUP_KIND) {
    errors.push('File is not a Bachat-Gat backup (missing app/kind marker). Raw database exports without a checksum are not accepted.');
  }
  if (typeof file.backupVersion !== 'number' || file.backupVersion > BACKUP_FORMAT_VERSION) {
    errors.push(`Unsupported backup format version: ${String(file.backupVersion)}.`);
  }
  if (!file.data || typeof file.data !== 'object') {
    errors.push('Backup contains no database payload.');
    return { ok: false, errors };
  }
  if (typeof file.checksum !== 'string' || !file.checksum) {
    errors.push('Backup has no checksum; refusing to restore unverified data.');
  } else if (checksumDatabase(file.data as DatabaseState) !== file.checksum) {
    errors.push('Checksum mismatch — the backup file is corrupted or was modified. Nothing was restored.');
  }
  if (file.schemaVersion !== (file.data as DatabaseState).schemaVersion) {
    errors.push('Backup metadata schemaVersion does not match the database payload.');
  }
  if (errors.length) return { ok: false, errors };

  const migrated = migrateDatabase(file.data);
  if (!migrated.ok) return { ok: false, errors: migrated.errors };

  return {
    ok: true,
    data: migrated.db,
    preview: {
      exportedAt: typeof file.exportedAt === 'string' ? file.exportedAt : '',
      exportedBy: typeof file.exportedBy === 'string' ? file.exportedBy : undefined,
      schemaVersion: (file.data as DatabaseState).schemaVersion,
      willMigrate: migrated.migratedFrom !== null,
      organizations: migrated.db.organizations.map((o) => ({ id: o.id, nameEn: o.nameEn })),
      counts: countDatabase(migrated.db),
    },
  };
}

/** Parse + validate backup file text (what the file picker reads). */
export function parseBackupText(text: string): BackupValidation {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['File is not valid JSON. Nothing was restored.'] };
  }
  return validateBackup(parsed);
}

export function backupFilename(prefix = 'bachat-gat-backup', when = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${when.getFullYear()}${pad(when.getMonth() + 1)}${pad(when.getDate())}-${pad(when.getHours())}${pad(when.getMinutes())}${pad(when.getSeconds())}`;
  return `${prefix}-${stamp}.json`;
}

/** Trigger a browser download of the full backup JSON. Returns the filename. */
export function downloadBackup(db: DatabaseState, exportedBy?: string, prefix?: string): string {
  const filename = backupFilename(prefix);
  const blob = new Blob([JSON.stringify(createBackup(db, exportedBy), null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

/** Download arbitrary text (e.g. quarantined corrupt LocalStorage content). */
export function downloadTextFile(text: string, filename: string): void {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
