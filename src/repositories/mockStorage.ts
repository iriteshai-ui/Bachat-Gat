import type { DatabaseState } from '../domain/types';
import { createSeedDatabase } from './seedData';

const STORAGE_KEY = 'bachat_gat_erp_v2_db';
export const CURRENT_SCHEMA_VERSION = 2;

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
    return parsed;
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
