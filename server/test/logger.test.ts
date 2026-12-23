import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { AppLogController, captureResponseBody } from '../src/log-controller';
import { ConfigError } from '../src/config';
import { currentLog, enterRequestContext } from '../src/request-context';
import {
  buildLoggerOptions,
  createGenReqId,
  LOG_REDACT,
  LOG_SERIALIZERS,
  logMixin,
} from '../src/logger';
import { roundMs } from '../src/lib/time';
import { makeTestConfig } from './helpers/config';

const SHORT_ID_PATTERN = /^[0-9A-F]{8}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const genReqId = createGenReqId('hex');
const tempDirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'server-logger-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function requestWith(id?: string): IncomingMessage {
  return { headers: id === undefined ? {} : { 'x-request-id': id } } as IncomingMessage;
}

describe('buildLoggerOptions', () => {
  it('returns an explicitly disabled logger', () => {
    expect(buildLoggerOptions(makeTestConfig({ LOG_ENABLED: 'false' }))).toEqual({
      enabled: false,
    });
  });

  it('returns the pino-roll transport for the file target', () => {
    const dir = tempDir();
    const options = buildLoggerOptions(
      makeTestConfig({
        LOG_TARGET: 'file',
        LOG_DIR: dir,
        LOG_MAX_FILE_SIZE: '5m',
        LOG_RETENTION_FILES: '3',
      }),
    );
    expect(options).toMatchObject({
      level: 'silent',
      transport: {
        target: 'pino-roll',
        options: {
          file: join(dir, 'app'),
          extension: '.log',
          frequency: 'daily',
          size: '5m',
          limit: { count: 3, removeOtherLogFiles: true },
          mkdir: true,
          dateFormat: 'yyyy-MM-dd',
        },
      },
    });
  });

  it('throws when the log directory is not writable', () => {
    const dir = tempDir();
    const file = join(dir, 'regular-file');
    writeFileSync(file, 'not a directory');
    expect(() =>
      buildLoggerOptions(makeTestConfig({ LOG_TARGET: 'file', LOG_DIR: join(file, 'nested') })),
    ).toThrow(ConfigError);
  });
});

describe('createGenReqId', () => {
  it('keeps a valid incoming request id', () => {
    expect(genReqId(requestWith('trace-1_ABC.2'))).toBe('trace-1_ABC.2');
  });

  it('replaces an invalid incoming request id', () => {
    expect(genReqId(requestWith('bad id!'))).toMatch(SHORT_ID_PATTERN);
  });

  it('generates 8 upper-case hex characters when no request id is sent', () => {
    expect(genReqId(requestWith())).toMatch(SHORT_ID_PATTERN);
  });

  it('generates a UUID in uuid format and still keeps a valid incoming id', () => {
    const uuid = createGenReqId('uuid');
    expect(uuid(requestWith())).toMatch(UUID_PATTERN);
    expect(uuid(requestWith('trace-1'))).toBe('trace-1');
  });
});

describe('roundMs', () => {
  it('rounds to 3 decimals', () => {
    expect(roundMs(0.7452080000002752)).toBe(0.745);
    expect(roundMs(12)).toBe(12);
  });
});

type Line = Record<string, unknown>;

// A real Fastify app wired like production (controller, redaction) writing to memory.
async function logLines(level: 'info' | 'debug', multipart = false): Promise<Line[]> {
  const lines: Line[] = [];
  const stream = { write: (chunk: string) => void lines.push(JSON.parse(chunk) as Line) };
  const controller = new AppLogController({ requestIdLogLabel: 'requestId' });
  const app = Fastify({
    logger: { level, redact: LOG_REDACT, mixin: logMixin, serializers: LOG_SERIALIZERS, stream },
    genReqId,
    logController: controller,
  });
  app.addHook('preHandler', async (request) => controller.requestBody(request));
  app.addHook('onSend', captureResponseBody);
  app.post('/api/login', async () => ({ ok: true }));
  await app.inject({
    method: 'POST',
    url: '/api/login',
    headers: multipart
      ? { 'content-type': 'multipart/form-data; boundary=x' }
      : { 'content-type': 'application/json' },
    payload: multipart ? '--x--' : JSON.stringify({ email: 'a@b.c', password: 'secret' }),
  });
  await app.close();
  return lines;
}

describe('AppLogController', () => {
  it('logs the two request lines without bodies at info', async () => {
    const lines = await logLines('info');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({
      msg: 'incoming request',
      requestId: expect.stringMatching(SHORT_ID_PATTERN),
      req: { method: 'POST', url: '/api/login', route: '/api/login' },
    });
    expect(lines[1]).toMatchObject({ msg: 'request completed', res: { statusCode: 200 } });
    expect(lines[1]).not.toHaveProperty('durationMs');
    expect(JSON.stringify(lines)).not.toContain('secret');
  });

  it('logs bodies at debug with passwords shown as ****', async () => {
    const lines = await logLines('debug');
    const request = lines.find((l) => l.msg === 'request body');
    expect(request?.req).toEqual({ body: { email: 'a@b.c', password: '****' } });
    const completed = lines.find((l) => l.msg === 'request completed');
    expect((completed?.res as { body: unknown }).body).toEqual({ ok: true });
    expect(JSON.stringify(lines)).not.toContain('secret');
  });

  async function completedBody(handler: () => unknown): Promise<unknown> {
    const lines: Line[] = [];
    const stream = { write: (chunk: string) => void lines.push(JSON.parse(chunk) as Line) };
    const app = Fastify({
      logger: { level: 'debug', serializers: LOG_SERIALIZERS, stream },
      genReqId,
      logController: new AppLogController({ requestIdLogLabel: 'requestId' }),
    });
    app.addHook('onSend', captureResponseBody);
    app.get('/big', async () => handler());
    await app.inject({ method: 'GET', url: '/big' });
    await app.close();
    const completed = lines.find((l) => l.msg === 'request completed');
    return (completed?.res as { body: unknown }).body;
  }

  it('logs a long JSON list as 3 items plus a "... N more" string', async () => {
    const items = Array.from({ length: 12 }, (_, id) => ({ id }));
    expect(await completedBody(() => ({ items }))).toEqual({
      items: [{ id: 0 }, { id: 1 }, { id: 2 }, '... 9 more'],
    });
  });

  it('cuts long string fields in JSON bodies', async () => {
    const body = (await completedBody(() => ({ text: 'x'.repeat(500) }))) as { text: string };
    expect(body.text).toBe(`${'x'.repeat(200)}...`);
  });

  it('cuts a non-JSON response body to 2048 characters', async () => {
    const body = await completedBody(() => 'x'.repeat(5000));
    expect(body).toBe('x'.repeat(2048));
  });

  it('logs requests outside /api at debug and /api requests at info', async () => {
    const lines: Line[] = [];
    const stream = { write: (chunk: string) => void lines.push(JSON.parse(chunk) as Line) };
    const app = Fastify({
      logger: { level: 'debug', stream },
      genReqId,
      logController: new AppLogController({ requestIdLogLabel: 'requestId' }),
    });
    app.get('/api/x', async () => ({ ok: true }));
    app.get('/assets/a.js', async () => 'x');
    await app.inject({ method: 'GET', url: '/api/x' });
    await app.inject({ method: 'GET', url: '/assets/a.js' });
    await app.close();
    const levelOf = (url: string): number[] =>
      lines
        .filter((l) => (l.req as { url?: string } | undefined)?.url === url)
        .map((l) => l.level as number);
    expect(levelOf('/api/x')).toEqual([30]);
    expect(levelOf('/assets/a.js')).toEqual([20]);
    const completed = lines.filter((l) => l.msg === 'request completed').map((l) => l.level);
    expect(completed).toEqual([30, 20]);
  });

  it('never logs multipart request bodies', async () => {
    const lines = await logLines('debug', true);
    expect(lines.some((l) => l.msg === 'request body')).toBe(false);
  });
});

describe('elapsedMs', () => {
  it('is added to lines logged inside a request, and not outside', async () => {
    const lines: Line[] = [];
    const stream = { write: (chunk: string) => void lines.push(JSON.parse(chunk) as Line) };
    const app = Fastify({
      logger: { level: 'info', mixin: logMixin, stream },
      genReqId,
      logController: new AppLogController({ requestIdLogLabel: 'requestId' }),
    });
    app.addHook('onRequest', enterRequestContext);
    app.get('/api/slow', async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      currentLog(app.log).info('inside');
      return { ok: true };
    });
    await app.inject({ method: 'GET', url: '/api/slow' });
    currentLog(app.log).info('outside');
    await app.close();
    const inside = lines.find((l) => l.msg === 'inside') as { elapsedMs: number };
    expect(inside.elapsedMs).toBeGreaterThanOrEqual(15);
    expect(inside.elapsedMs).toBe(roundMs(inside.elapsedMs));
    const completed = lines.find((l) => l.msg === 'request completed') as { elapsedMs: number };
    expect(completed.elapsedMs).toBeGreaterThanOrEqual(inside.elapsedMs);
    expect(lines.find((l) => l.msg === 'outside')).not.toHaveProperty('elapsedMs');
  });
});

describe('err serializer', () => {
  const serialize = LOG_SERIALIZERS.err;

  function queryError(): Error {
    // Same shape as drizzle's DrizzleQueryError: params in the message, the db error as cause.
    const cause = new Error('duplicate key value violates unique constraint "app_user_email"');
    const error = new Error(
      'Failed query: insert into "app_user" ("email", "password_hash") values ($1, $2)\nparams: a@b.c,$argon2id$secret\nsecond-line',
      { cause },
    );
    Object.assign(error, {
      query: 'insert into "app_user"',
      params: ['a@b.c', '$argon2id$secret'],
    });
    return error;
  }

  it('keeps the query and the cause but not the parameter values', () => {
    const logged = serialize(queryError()) as { message: string; stack: string; params?: unknown };
    for (const text of [logged.message, logged.stack]) {
      expect(text).toContain('insert into "app_user"');
      expect(text).toContain('duplicate key value violates unique constraint');
      expect(text).not.toContain('params:');
      expect(text).not.toContain('argon2id');
    }
    expect(logged).not.toHaveProperty('params');
    expect(JSON.stringify(logged)).not.toContain('argon2id');
  });

  it('leaves other errors and values alone', () => {
    const logged = serialize(new TypeError('boom')) as { type: string; message: string };
    expect(logged).toMatchObject({ type: 'TypeError', message: 'boom' });
    expect(serialize('text' as unknown as Error)).toBe('text');
  });
});

describe('request context', () => {
  it('gives lines logged inside a request its requestId, and none outside', async () => {
    const lines: Line[] = [];
    const stream = { write: (chunk: string) => void lines.push(JSON.parse(chunk) as Line) };
    const app = Fastify({
      logger: { level: 'info', stream },
      genReqId,
      logController: new AppLogController({ requestIdLogLabel: 'requestId' }),
    });
    app.addHook('onRequest', enterRequestContext);
    app.get('/ctx', async () => {
      // Awaiting first proves the context survives async hops.
      await Promise.resolve();
      currentLog(app.log).info('inside');
      return { ok: true };
    });
    await app.inject({ method: 'GET', url: '/ctx', headers: { 'x-request-id': 'req-1' } });
    currentLog(app.log).info('outside');
    await app.close();
    expect(lines.find((l) => l.msg === 'inside')).toMatchObject({ requestId: 'req-1' });
    expect(lines.find((l) => l.msg === 'outside')?.requestId).toBeUndefined();
  });
});
