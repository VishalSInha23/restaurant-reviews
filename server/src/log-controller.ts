import {
  LogController,
  type FastifyBaseLogger,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';
import { runInRequestContext } from './request-context';

// Non-JSON response bodies are cut to this many characters in debug logs.
const MAX_LOGGED_BODY = 2048;
const MAX_LOGGED_ITEMS = 3;
const MAX_LOGGED_STRING = 200;

function debugEnabled(log: FastifyBaseLogger): boolean {
  return log.isLevelEnabled('debug');
}

// Requests outside /api (built app assets, uploads, SPA fallback) log their lines at debug.
const API_PATH = /^\/api(?:[/?]|$)/;

function lineLevel(request: FastifyRequest): 'info' | 'debug' {
  return API_PATH.test(request.url) ? 'info' : 'debug';
}

const responseBodies = new WeakMap<FastifyReply, unknown>();

// Keeps debug logs readable: arrays keep their first items plus "... N more", long strings are cut.
function shorten(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.length > MAX_LOGGED_STRING ? `${value.slice(0, MAX_LOGGED_STRING)}...` : value;
  }
  if (Array.isArray(value)) {
    const items = value.slice(0, MAX_LOGGED_ITEMS).map(shorten);
    if (value.length > MAX_LOGGED_ITEMS) {
      items.push(`... ${value.length - MAX_LOGGED_ITEMS} more`);
    }
    return items;
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, shorten(item)]));
  }
  return value;
}

// A JSON payload is logged parsed and shortened; anything else is cut to the limit.
function loggedBody(reply: FastifyReply, payload: string): unknown {
  const type = reply.getHeader('content-type');
  if (typeof type === 'string' && /json/i.test(type)) {
    try {
      return shorten(JSON.parse(payload) as unknown);
    } catch {
      // Not valid JSON after all: fall through to the cut string.
    }
  }
  return payload.slice(0, MAX_LOGGED_BODY);
}

function contentLengthOf(value: unknown): number | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const length = Number(value);
  return Number.isFinite(length) ? length : undefined;
}

function isJson(request: FastifyRequest): boolean {
  const type = request.headers['content-type'];
  return typeof type === 'string' && /^application\/(.+\+)?json\b/i.test(type);
}

// `onSend` hook: remembers string response payloads (shortened JSON, or cut at 2 KB) so
// `requestCompleted` can log them at debug. Skipped entirely unless debug logging is on.
export async function captureResponseBody(
  _request: FastifyRequest,
  reply: FastifyReply,
  payload: unknown,
): Promise<unknown> {
  if (typeof payload === 'string' && debugEnabled(reply.log)) {
    responseBodies.set(reply, loggedBody(reply, payload));
  }
  return payload;
}

// Request lifecycle log lines: one line when a request arrives, one when it finishes.
export class AppLogController extends LogController {
  override incomingRequest(request: FastifyRequest, _reply: FastifyReply): void {
    if (this.isLogDisabled(request)) {
      return;
    }
    request.log[lineLevel(request)](
      {
        req: {
          method: request.method,
          url: request.url,
          route: request.routeOptions.url,
          ip: request.ip,
          contentLength: contentLengthOf(request.headers['content-length']),
        },
      },
      'incoming request',
    );
  }

  // Fastify parses the body after `incomingRequest`, so the debug body line is logged from a
  // `preHandler` hook instead. JSON only: multipart bodies are never logged.
  requestBody(request: FastifyRequest): void {
    if (this.isLogDisabled(request) || !debugEnabled(request.log)) {
      return;
    }
    if (isJson(request) && request.body !== undefined) {
      request.log.debug({ req: { body: request.body } }, 'request body');
    }
  }

  override requestCompleted(
    error: Error | null | undefined,
    request: FastifyRequest,
    reply: FastifyReply,
  ): void {
    if (this.isLogDisabled(request)) {
      return;
    }
    const res: Record<string, unknown> = {
      statusCode: reply.statusCode,
      contentLength: contentLengthOf(reply.getHeader('content-length')),
    };
    if (debugEnabled(reply.log)) {
      const body = responseBodies.get(reply);
      if (body !== undefined) {
        res.body = body;
      }
    }
    // Logged from a socket event, whose async context may be another request's.
    runInRequestContext(request, () => {
      if (error) {
        reply.log.error({ res, err: error }, 'request completed');
      } else {
        reply.log[lineLevel(request)]({ res }, 'request completed');
      }
    });
  }
}
