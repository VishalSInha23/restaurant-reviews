import { AsyncLocalStorage } from 'node:async_hooks';
import type { FastifyBaseLogger, FastifyRequest } from 'fastify';
import { roundMs } from './lib/time';

// Fastify's logger type omits pino's `isLevelEnabled`, which every real logger has.
declare module 'fastify' {
  interface FastifyBaseLogger {
    isLevelEnabled(level: string): boolean;
  }
}

interface RequestContext {
  request: FastifyRequest;
  startedAt: number;
}

const storage = new AsyncLocalStorage<RequestContext>();
const contexts = new WeakMap<FastifyRequest, RequestContext>();

// `onRequest` hook (callback form, so the context covers everything that runs after it).
export function enterRequestContext(
  request: FastifyRequest,
  _reply: unknown,
  done: () => void,
): void {
  const context = { request, startedAt: performance.now() };
  contexts.set(request, context);
  storage.run(context, done);
}

// Milliseconds since the current request entered its context (rounded), or undefined
// outside a request. Feeds the `elapsedMs` field of every log line.
export function requestElapsedMs(): number | undefined {
  const context = storage.getStore();
  return context === undefined ? undefined : roundMs(performance.now() - context.startedAt);
}

// Runs `run` inside the context of `request` (when it has entered one). For callbacks that
// fire from socket events or a pooled connection, whose own async context may belong to an
// earlier request.
export function runInRequestContext<T>(request: FastifyRequest | undefined, run: () => T): T {
  const context = request === undefined ? undefined : contexts.get(request);
  return context === undefined ? run() : storage.run(context, run);
}

// Wraps `run` so it executes in the request context that is current now. For callbacks that
// fire later from a pooled connection, whose own async context may belong to an earlier request.
export function bindToRequest(run: () => void): () => void {
  const context = storage.getStore();
  return context === undefined ? run : () => storage.run(context, run);
}

// The current request's logger (it carries `requestId` and, after auth, `userId`), or the
// fallback outside a request.
export function currentLog(fallback: FastifyBaseLogger): FastifyBaseLogger {
  return storage.getStore()?.request.log ?? fallback;
}

// Runs `run`, then logs a debug line with `fields` and `durationMs`. The line is logged on
// failure too, so slow failing calls are visible.
export async function timedDebug<T>(
  fallback: FastifyBaseLogger | undefined,
  message: string,
  fields: Record<string, unknown>,
  run: () => Promise<T>,
): Promise<T> {
  if (fallback === undefined || !fallback.isLevelEnabled('debug')) {
    return run();
  }
  const start = performance.now();
  try {
    return await run();
  } finally {
    currentLog(fallback).debug(
      { ...fields, durationMs: roundMs(performance.now() - start) },
      message,
    );
  }
}
