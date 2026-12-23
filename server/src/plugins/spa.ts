import { sep } from 'node:path';
import fp from 'fastify-plugin';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';
import { API_PREFIX } from '@restaurants/core';

// Vite writes content-hashed files under `assets/`, so those can be cached forever. Every
// other file (notably `index.html`) must be revalidated so a new deploy takes effect.
const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';
const NO_CACHE = 'no-cache';

export interface SpaOptions {
  appDistDir: string;
}

// Registers `@fastify/static` for the built SPA without its wildcard handler, then adds one
// `/*` route for the client-side router. `wildcard: false` means the plugin claims only
// files that exist (per-file routes), so the API routes registered earlier still match;
// anything left reaches this handler, which either sends `index.html` or defers to the JSON
// 404 handler for API, upload and missing-file requests.
async function spa(app: FastifyInstance, options: SpaOptions): Promise<void> {
  const { appDistDir } = options;
  const assetsPrefix = `${sep}assets${sep}`;

  // decorateReply stays true: this is the registration that provides `reply.sendFile`.
  // cacheControl is disabled so the setHeaders value is the only Cache-Control header, now
  // and after an upgrade that changes @fastify/static's default.
  app.register(fastifyStatic, {
    root: appDistDir,
    prefix: '/',
    wildcard: false,
    index: false,
    cacheControl: false,
    setHeaders: (reply, path) => {
      reply.header(
        'Cache-Control',
        path.includes(assetsPrefix) ? IMMUTABLE_CACHE_CONTROL : NO_CACHE,
      );
    },
  });

  app.get('/*', async (request, reply) => {
    const pathname = request.url.split('?')[0] ?? '';
    // API and upload paths must not fall back to the SPA; a missing asset (a segment with a
    // file extension) is a 404 rather than `index.html`, which would be a confusing MIME error.
    if (pathname.startsWith(API_PREFIX) || pathname.startsWith('/uploads/')) {
      return reply.callNotFound();
    }
    const lastSegment = pathname.split('/').pop() ?? '';
    if (lastSegment.includes('.')) {
      return reply.callNotFound();
    }
    // index.html's Cache-Control comes from setHeaders above.
    return reply.sendFile('index.html');
  });
}

export default fp(spa, { name: 'spa' });
