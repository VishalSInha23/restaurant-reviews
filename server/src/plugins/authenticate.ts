import fp from 'fastify-plugin';
import type { FastifyInstance } from 'fastify';
import { API_PREFIX } from '@restaurants/core';
import { clearSessionCookie } from '../lib/session-cookie';
import type { AuthUser } from '../security/sessions';

declare module 'fastify' {
  interface FastifyRequest {
    // `null` until the authenticate hook proves the session; route guards rely on this.
    user: AuthUser | null;
  }
}

// Resolves the session cookie into `request.user` for every `/api` request. Invalid or
// expired cookies are cleared on the response but never reject the request: routes decide
// whether authentication is required (via the guards).
async function authenticate(app: FastifyInstance): Promise<void> {
  app.decorateRequest('user', null);

  app.addHook('onRequest', async (request, reply) => {
    if (!request.url.startsWith(API_PREFIX)) {
      return;
    }
    const token = request.cookies[app.config.session.cookieName];
    if (token === undefined) {
      return;
    }

    const user = await app.security.sessions.validate(token);
    if (user === null) {
      request.user = null;
      clearSessionCookie(reply, app.config);
      return;
    }

    request.user = user;
    request.log = request.log.child({ userId: user.id });
  });
}

export default fp(authenticate, { name: 'authenticate' });
