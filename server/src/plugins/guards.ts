import type { FastifyRequest } from 'fastify';
import type { PermissionKey } from '@restaurants/core';
import { forbidden, unauthenticated } from '../lib/errors';
import { hasPermission } from '../security/permissions';
import type { AuthUser } from '../security/sessions';

// Returns the authenticated user for handlers behind a guard. The guard has already proven
// the session, so reaching here anonymous is a programming error, but it still yields 401
// rather than an assertion failure.
export function currentUser(request: FastifyRequest): AuthUser {
  if (request.user === null) {
    throw unauthenticated();
  }
  return request.user;
}

// preHandler for endpoints that only exist for signed-in users. The authenticate hook has
// already populated `request.user` (null when there is no valid session).
export async function requireAuth(request: FastifyRequest): Promise<void> {
  if (request.user === null) {
    throw unauthenticated();
  }
}

// preHandler factory for endpoints that need a specific permission. Anonymous callers get
// 401; signed-in callers without the permission get a logged 403. Checks permission keys,
// never role names (spec 04-auth).
export function requirePermission(key: PermissionKey): (request: FastifyRequest) => Promise<void> {
  return async (request: FastifyRequest): Promise<void> => {
    if (request.user === null) {
      throw unauthenticated();
    }
    if (!hasPermission(request.user, key)) {
      request.log.warn(
        { event: 'authz.denied', permission: key, route: request.routeOptions.url },
        'permission denied',
      );
      throw forbidden();
    }
  };
}
