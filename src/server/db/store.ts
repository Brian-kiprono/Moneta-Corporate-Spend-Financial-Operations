import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getRuntimeMode } from '../adapters/providers.ts';
import { createEmptyDatabase, createSeededDemoDatabase, type DatabaseState } from './seed.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE_PATH = path.join(DATA_DIR, 'moneta-db.json');

let memoryDb: DatabaseState | null = null;
let writeQueue: Promise<void> = Promise.resolve();

function loadInitialDatabase(): DatabaseState {
  const mode = getRuntimeMode();
  if (fs.existsSync(DB_FILE_PATH)) {
    try {
      const raw = fs.readFileSync(DB_FILE_PATH, 'utf8');
      return JSON.parse(raw) as DatabaseState;
    } catch {
      // Corrupt file recovery only in demo mode
      if (mode === 'production') {
        throw new Error('Failed to load production state store');
      }
    }
  }

  // Never seed demo data automatically in production mode
  const initial = mode === 'production' ? createEmptyDatabase() : createSeededDemoDatabase();
  persistSync(initial);
  return initial;
}

function persistSync(state: DatabaseState): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tempPath = `${DB_FILE_PATH}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tempPath, DB_FILE_PATH);
}

export function getDb(): DatabaseState {
  if (!memoryDb) {
    memoryDb = loadInitialDatabase();
  }
  return memoryDb;
}

/**
 * Transactional mutation helper: creates a deep snapshot and rolls back on error,
 * serializing disk flushes to preserve atomicity.
 */
export async function withTransaction<T>(mutator: (db: DatabaseState) => T | Promise<T>): Promise<T> {
  let result!: T;
  const run = async () => {
    const current = getDb();
    const snapshot = structuredClone(current);
    try {
      result = await mutator(snapshot);
      memoryDb = snapshot;
      persistSync(snapshot);
    } catch (err) {
      // Snapshot discarded; memoryDb remains untouched
      throw err;
    }
  };
  const next = writeQueue.then(run, run);
  writeQueue = next.then(
    () => undefined,
    () => undefined
  );
  await next;
  return result;
}

export async function resetDemoDatabase(): Promise<DatabaseState> {
  if (getRuntimeMode() === 'production') {
    throw new Error('Cannot reset demo database in production mode');
  }
  return withTransaction(() => {
    const fresh = createSeededDemoDatabase();
    memoryDb = fresh;
    persistSync(fresh);
    return fresh;
  });
}

export function generateId(): string {
  return crypto.randomUUID();
}

export function nextReferenceCode(prefix: string, existingCodes: string[]): string {
  const year = new Date().getUTCFullYear();
  let maxSeq = 100;
  for (const code of existingCodes) {
    const match = code.match(/(\d+)$/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `${prefix}-${year}-${String(maxSeq + 1).padStart(4, '0')}`;
}
