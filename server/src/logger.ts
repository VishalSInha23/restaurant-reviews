import { accessSync, constants, mkdirSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { FastifyServerOptions } from 'fastify';
import { ConfigError, type Config, type RequestIdFormat } from './config';
import { SERVER_ROOT } from './paths';
import { requestElapsedMs } from './request-context';

// Request ids we accept from clients: bounded length and characters safe for log lines.
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

const REDACT_PATHS = [
  'req.headers.cookie',
  'req.headers.authorization',
  'res.headers["set-cookie"]',
  'req.body.password',
  'req.body.currentPassword',
  'req.body.newPassword',
];

// Shared by every logger config (stdout, pretty, file) so passwords print as "****" everywhere.
export const LOG_REDACT = { paths: REDACT_PATHS, censor: '****' };

// Fastify's built-in request/reply objects (logged on 5xx and header-write errors) are reduced
// to the basics; the plain objects built by AppLogController pass through unchanged.
function isFastifyObject(value: object): value is { raw: unknown } {
  return 'raw' in value;
}

// Marker line of a Drizzle query error message (`Failed query: <sql>\nparams: <values>`).
const PARAMS_MARKER = '\nparams: ';

// The message and stack of one error without Drizzle's `params:` line: the values can hold
// secrets such as a password hash. The query text stays. The stack starts with the message,
// so the original message is swapped for the cut one (this also handles values with newlines).
function withoutParams(error: Error): { message: string; stack: string } {
  const cut = error.message.indexOf(PARAMS_MARKER);
  const message = cut === -1 ? error.message : error.message.slice(0, cut);
  const stack = error.stack ?? message;
  return { message, stack: cut === -1 ? stack : stack.replace(error.message, () => message) };
}

interface SerializedErr {
  [key: string]: unknown;
  type: string;
  message: string;
  stack: string;
}

// Serializes an error like pino's own serializer (message and stack include the `cause`
// chain, other own properties are copied) but never with query parameters.
function serializeErr(value: Error): SerializedErr {
  if (!(value instanceof Error)) {
    // `err` can be any thrown value (a string, say); like pino's serializer, pass it through.
    return value as never;
  }
  const messages: string[] = [];
  const stacks: string[] = [];
  const seen = new Set<unknown>();
  for (let error: unknown = value; error instanceof Error && !seen.has(error);) {
    seen.add(error);
    const part = withoutParams(error);
    messages.push(part.message);
    stacks.push(part.stack);
    error = error.cause;
  }
  const serialized: SerializedErr = { type: value.constructor.name, message: '', stack: '' };
  for (const [key, item] of Object.entries(value)) {
    if (key !== 'params' && key !== 'cause') {
      serialized[key] = item;
    }
  }
  serialized.message = messages.join(': ');
  serialized.stack = stacks.join('\ncaused by: ');
  return serialized;
}

export const LOG_SERIALIZERS = {
  err: serializeErr,
  req: (value: object): Record<string, unknown> =>
    isFastifyObject(value)
      ? { method: (value as { method?: string }).method, url: (value as { url?: string }).url }
      : (value as Record<string, unknown>),
  res: (value: object): Record<string, unknown> =>
    isFastifyObject(value)
      ? { statusCode: (value as { statusCode?: number }).statusCode }
      : (value as Record<string, unknown>),
};

// Adds `elapsedMs` (time since the request started) to every entry logged inside a request.
export function logMixin(): { elapsedMs?: number } {
  const elapsedMs = requestElapsedMs();
  return elapsedMs === undefined ? {} : { elapsedMs };
}

// Turns the logging config into Fastify's `logger` option. Throws a ConfigError at startup
// if the file target's directory cannot be created or written to.
export function buildLoggerOptions(config: Config): FastifyServerOptions['logger'] {
  if (!config.log.enabled) {
    return { enabled: false };
  }

  // Tests stay quiet regardless of LOG_LEVEL.
  const level = config.nodeEnv === 'test' ? 'silent' : config.log.level;

  if (config.log.target === 'file') {
    try {
      mkdirSync(config.log.dir, { recursive: true });
      accessSync(config.log.dir, constants.W_OK);
    } catch {
      throw new ConfigError(`LOG_DIR: ${config.log.dir} is not writable`);
    }
    return {
      level,
      redact: LOG_REDACT,
      mixin: logMixin,
      serializers: LOG_SERIALIZERS,
      transport: {
        target: 'pino-roll',
        options: {
          file: join(config.log.dir, 'app'),
          extension: '.log',
          frequency: 'daily',
          size: config.log.maxFileSize,
          limit: { count: config.log.retentionFiles, removeOtherLogFiles: true },
          mkdir: true,
          dateFormat: 'yyyy-MM-dd',
        },
      },
    };
  }

  if (config.nodeEnv === 'development') {
    return {
      level,
      redact: LOG_REDACT,
      mixin: logMixin,
      serializers: LOG_SERIALIZERS,
      transport: { target: join(SERVER_ROOT, 'log-pretty.mjs'), options: { colorize: true } },
    };
  }

  return { level, redact: LOG_REDACT, mixin: logMixin, serializers: LOG_SERIALIZERS };
}

// Uses the incoming `x-request-id` when it is safe, otherwise a new id in the configured format:
// 8 upper-case hex characters (`hex`) or a UUID (`uuid`).
export function createGenReqId(format: RequestIdFormat): (req: IncomingMessage) => string {
  return (req) => {
    const header = req.headers['x-request-id'];
    const value = Array.isArray(header) ? header[0] : header;
    if (typeof value === 'string' && REQUEST_ID_PATTERN.test(value)) {
      return value;
    }
    return format === 'uuid' ? randomUUID() : randomBytes(4).toString('hex').toUpperCase();
  };
}
