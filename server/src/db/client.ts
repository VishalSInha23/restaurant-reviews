import type { FastifyBaseLogger } from 'fastify';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Client, Pool } from 'pg';
import { roundMs } from '../lib/time';
import { bindToRequest, currentLog } from '../request-context';
import * as schema from './schema';

// The Drizzle database handle, typed with the full schema so `db.query.*` works later.
export type Db = NodePgDatabase<typeof schema>;

// Either the pool-backed Drizzle instance or a transaction handle. Every repository function
// works with both so callers can group writes into one transaction or run standalone.
export type DbHandle = Db | Parameters<Parameters<Db['transaction']>[0]>[0];

export interface DbClient {
  db: Db;
  pool: Pool;
}

function sqlTextOf(config: unknown): string {
  if (typeof config === 'string') {
    return config;
  }
  const text = (config as { text?: unknown } | null)?.text;
  return typeof text === 'string' ? text : '';
}

// A pg client whose promise-style `query` calls log `{ sql, durationMs }` at debug. The
// parameters are never logged because they can contain password hashes.
function timedClientClass(log: FastifyBaseLogger): typeof Client {
  class TimedClient extends Client {
    // pg's overloaded signature cannot be restated here. Pool.query reaches the client in
    // callback form, transactions in promise form; submittables (cursors) pass through.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    override query(...args: any[]): any {
      const first: unknown = args[0];
      const superQuery = super.query as (...a: unknown[]) => unknown;
      if (typeof first === 'object' && first !== null && 'submit' in first) {
        return superQuery.apply(this, args);
      }
      const start = performance.now();
      const sql = sqlTextOf(first);
      // Resolved now: pg runs the completion callback in the async context of whichever
      // request opened the pooled connection, which may be an earlier one.
      const queryLog = currentLog(log);
      const logDuration = bindToRequest(() => {
        queryLog.debug({ sql, durationMs: roundMs(performance.now() - start) }, 'db query');
      });
      const last: unknown = args[args.length - 1];
      if (typeof last === 'function') {
        const callback = last as (...a: unknown[]) => void;
        args[args.length - 1] = (...cbArgs: unknown[]): void => {
          logDuration();
          callback(...cbArgs);
        };
        return superQuery.apply(this, args);
      }
      const result = superQuery.apply(this, args) as Promise<unknown>;
      result.then(logDuration, logDuration);
      return result;
    }
  }
  return TimedClient;
}

// Creates a connection pool and a Drizzle instance over it. At debug (or trace) level every
// query is timed and logged.
export function createDb(
  databaseUrl: string,
  log?: FastifyBaseLogger,
  maxConnections = 10,
): DbClient {
  // pg waits forever for a connection by default (0); cap it so a down or exhausted pool
  // surfaces as a failed request instead of hanging every request indefinitely.
  const pool = new Pool({
    connectionString: databaseUrl,
    max: maxConnections,
    connectionTimeoutMillis: 5000,
    ...(log?.isLevelEnabled('debug') === true ? { Client: timedClientClass(log) } : {}),
  });

  const db = drizzle(pool, { schema });

  return { db, pool };
}
