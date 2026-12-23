import { authResponseSchema, loginBodySchema, registerBodySchema } from '@restaurants/core';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { clearSessionCookie, setSessionCookie } from '../../lib/session-cookie';
import { unauthenticated } from '../../lib/errors';
import { requireAuth } from '../../plugins/guards';
import type { AuthUser } from '../../security/sessions';
import { toUserDto } from '../user/dto';
import { createAuthService, isLoginError } from './service';

export const authRoutes: FastifyPluginAsyncZod = async (app) => {
  const service = createAuthService({
    db: app.db,
    passwords: app.security.passwords,
    log: app.log,
  });

  // Creates a session for `user` and sets the cookie, first revoking any session the
  // request already carried so a login/register never leaves two live sessions.
  async function startSession(
    request: FastifyRequest,
    reply: FastifyReply,
    user: AuthUser,
    previousToken: string | undefined,
  ): Promise<void> {
    if (previousToken !== undefined) {
      await app.security.sessions.revoke(previousToken);
    }
    const session = await app.security.sessions.create(user.id, {
      userAgent: request.headers['user-agent'],
      ip: request.ip,
    });
    setSessionCookie(reply, app.config, session.token);
  }

  app.post(
    '/auth/register',
    {
      schema: {
        body: registerBodySchema,
        response: { 201: authResponseSchema },
      },
    },
    async (request, reply) => {
      const previousToken = request.cookies[app.config.session.cookieName];
      const user = await service.register(request.body);
      await startSession(request, reply, user, previousToken);
      request.log.info({ event: 'auth.register', userId: user.id }, 'user registered');
      reply.status(201);
      return { user: toUserDto(user, app.images) };
    },
  );

  app.post(
    '/auth/login',
    {
      schema: {
        body: loginBodySchema,
        response: { 200: authResponseSchema },
      },
    },
    async (request, reply) => {
      const previousToken = request.cookies[app.config.session.cookieName];
      let user: AuthUser;
      try {
        user = await service.login(request.body);
      } catch (error) {
        if (isLoginError(error)) {
          // No email in the audit line: only the machine-readable reason.
          request.log.warn({ event: 'auth.login.failure', reason: error.reason }, 'login failed');
        }
        throw error;
      }
      await startSession(request, reply, user, previousToken);
      request.log.info({ event: 'auth.login.success', userId: user.id }, 'login succeeded');
      return { user: toUserDto(user, app.images) };
    },
  );

  app.post('/auth/logout', async (request, reply) => {
    const token = request.cookies[app.config.session.cookieName];
    if (token !== undefined) {
      await app.security.sessions.revoke(token);
    }
    clearSessionCookie(reply, app.config);
    if (request.user !== null) {
      request.log.info({ event: 'auth.logout', userId: request.user.id }, 'user logged out');
    }
    return reply.status(204).send();
  });

  app.get(
    '/auth/me',
    {
      preHandler: requireAuth,
      schema: { response: { 200: authResponseSchema } },
    },
    async (request) => {
      const user = request.user;
      if (user === null) {
        throw unauthenticated();
      }
      return { user: toUserDto(user, app.images) };
    },
  );
};
