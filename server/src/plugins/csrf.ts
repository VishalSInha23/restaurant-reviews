import fp from 'fastify-plugin';
import type { FastifyInstance } from 'fastify';
import { API_PREFIX } from '@restaurants/core';
import { appError } from '../lib/errors';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// CSRF protection for the JSON API: every state-changing `/api` request must carry an
// `Origin` equal to APP_ORIGIN. SameSite=Strict cookies are the first line of defence;
// this rejects requests that browsers would still send a cookie on.
async function csrf(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', async (request) => {
    if (SAFE_METHODS.has(request.method)) {
      return;
    }
    if (!request.url.startsWith(API_PREFIX)) {
      return;
    }
    const origin = request.headers.origin;
    if (origin !== app.config.appOrigin) {
      request.log.warn({ event: 'csrf.rejected', origin }, 'request origin not allowed');
      throw appError('CSRF_REJECTED', 'Request origin not allowed');
    }
  });
}

export default fp(csrf, { name: 'csrf' });
