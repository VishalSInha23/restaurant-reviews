import type { Db } from '../../db/client';
import { pingDb } from './repository';

export interface HealthService {
  checkDatabase(timeoutMs: number): Promise<boolean>;
}

export interface HealthServiceDeps {
  db: Db;
}

export function createHealthService(deps: HealthServiceDeps): HealthService {
  const { db } = deps;

  return {
    // Pings the database, raced against a timeout. Never throws: a rejection or a timeout both
    // mean the database is unreachable. The timer is always cleared so no dangling handle is
    // left behind.
    checkDatabase(timeoutMs: number): Promise<boolean> {
      return new Promise((resolve) => {
        const timer = setTimeout(() => resolve(false), timeoutMs);
        const settle = (up: boolean): void => {
          clearTimeout(timer);
          resolve(up);
        };
        try {
          void pingDb(db)
            .then(() => settle(true))
            .catch(() => settle(false));
        } catch {
          settle(false);
        }
      });
    },
  };
}
