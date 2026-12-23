import type { Db, DbHandle } from './client';

// Runs `fn` in a single transaction and hands it the transaction handle. Services use this
// instead of touching the driver, so transaction mechanics stay inside db/.
export function runInTransaction<T>(db: Db, fn: (tx: DbHandle) => Promise<T>): Promise<T> {
  return db.transaction(fn);
}
