import Fastify, { type FastifyBaseLogger } from 'fastify';
import { createGenReqId, LOG_SERIALIZERS } from '../src/logger';
import { AppLogController } from '../src/log-controller';
import { sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { currentLog, enterRequestContext } from '../src/request-context';
import { createDb } from '../src/db/client';
import { getTestDatabaseUrl } from './helpers/db';

function stubLog(level: 'debug' | 'info'): {
  debug: ReturnType<typeof vi.fn>;
  log: FastifyBaseLogger;
} {
  const debug = vi.fn();
  const log = { debug, isLevelEnabled: (l: string) => level === 'debug' && l === 'debug' };
  return { debug, log: log as unknown as FastifyBaseLogger };
}

describe('createDb logging', () => {
  it('logs one timed "db query" at debug, without parameters', async () => {
    const { debug, log } = stubLog('debug');
    const { db, pool } = createDb(getTestDatabaseUrl(), log);
    await db.execute(sql`select ${'secret-value'}::text as v`);
    await pool.end();
    expect(debug).toHaveBeenCalledTimes(1);
    expect(debug).toHaveBeenCalledWith(
      { sql: expect.stringContaining('select'), durationMs: expect.any(Number) },
      'db query',
    );
    expect(JSON.stringify(debug.mock.calls)).not.toContain('secret-value');
  });

  it('logs nothing at info', async () => {
    const { debug, log } = stubLog('info');
    const { db, pool } = createDb(getTestDatabaseUrl(), log);
    await db.execute(sql`select 1`);
    await pool.end();
    expect(debug).not.toHaveBeenCalled();
  });

  it('logs each query with the requestId of the request that issued it', async () => {
    const lines: { requestId?: string; msg?: string }[] = [];
    const stream = { write: (chunk: string) => void lines.push(JSON.parse(chunk)) };
    const app = Fastify({
      logger: { level: 'debug', stream },
      genReqId: createGenReqId('hex'),
      logController: new AppLogController({ requestIdLogLabel: 'requestId' }),
    });
    // A pool of one connection forces the second request to reuse the first one's connection.
    const { db, pool } = createDb(getTestDatabaseUrl(), app.log, 1);
    app.addHook('onRequest', enterRequestContext);
    app.get('/q', async () => {
      await db.execute(sql`select 1`);
      return { ok: true };
    });
    await app.inject({ method: 'GET', url: '/q', headers: { 'x-request-id': 'first' } });
    await app.inject({ method: 'GET', url: '/q', headers: { 'x-request-id': 'second' } });
    await app.close();
    await pool.end();
    const ids = lines.filter((l) => l.msg === 'db query').map((l) => l.requestId);
    expect(ids).toEqual(['first', 'second']);
  });

  it('does not log the parameters of a failed query', async () => {
    const lines: { err?: { message: string; stack: string } }[] = [];
    const stream = { write: (chunk: string) => void lines.push(JSON.parse(chunk)) };
    const app = Fastify({ logger: { level: 'error', serializers: LOG_SERIALIZERS, stream } });
    const { db, pool } = createDb(getTestDatabaseUrl());
    try {
      await db.execute(sql`select ${'secret-value'}::text from no_such_table`);
    } catch (error) {
      app.log.error({ err: error }, 'failed');
    }
    await app.close();
    await pool.end();
    const err = lines[0]?.err;
    expect(err?.message).toContain('Failed query: select');
    expect(err?.message).toContain('relation "no_such_table" does not exist');
    expect(JSON.stringify(lines)).not.toContain('secret-value');
  });
});
