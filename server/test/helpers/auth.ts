import { randomUUID } from 'node:crypto';
import type { OutgoingHttpHeaders } from 'node:http';
import type { FastifyInstance } from 'fastify';
import type { AuthResponse, Role, UserDto } from '@restaurants/core';
import type { Db } from '../../src/db/client';
import { grantRole } from '../../src/modules/auth/repository';

// Every state-changing test request sends this; it must equal the test config's APP_ORIGIN.
export const ORIGIN = 'http://localhost:9000';

interface Headers {
  headers: OutgoingHttpHeaders;
}

// The raw `set-cookie` header value (first one when several are present).
export function sessionCookieHeader(response: Headers): string {
  const header = response.headers['set-cookie'];
  const raw = Array.isArray(header) ? header[0] : header;
  if (typeof raw !== 'string') {
    throw new Error('response did not set a cookie');
  }
  return raw;
}

// Returns the `name=value` pair from a response's `set-cookie` header (attributes dropped).
export function extractSessionCookie(response: Headers): string {
  const pair = sessionCookieHeader(response).split(';')[0];
  if (pair === undefined) {
    throw new Error(`malformed set-cookie header: ${sessionCookieHeader(response)}`);
  }
  return pair;
}

export interface RegisterUserOptions {
  role?: Role;
  email?: string;
  password?: string;
  name?: string;
}

export interface RegisteredUser {
  cookie: string;
  user: UserDto;
  email: string;
  password: string;
}

// Registers through the public endpoint so the returned cookie is a real session. Fails
// loudly so a broken registration shows up at the call site, not as a confusing assertion.
export async function registerUser(
  app: FastifyInstance,
  options: RegisterUserOptions = {},
): Promise<RegisteredUser> {
  const email = options.email ?? `user-${randomUUID()}@example.com`;
  const password = options.password ?? 'password123';
  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: {
      name: options.name ?? 'Test User',
      email,
      password,
      role: options.role ?? 'REVIEWER',
    },
    headers: { origin: ORIGIN },
  });
  if (response.statusCode !== 201) {
    throw new Error(`registerUser failed (${response.statusCode}): ${response.body}`);
  }
  const body = response.json<AuthResponse>();
  return { cookie: extractSessionCookie(response), user: body.user, email, password };
}

// Gives an existing user a role directly through the repository (the same call the
// `user:role` script uses), so tests can create users with non-self-assignable roles.
export async function grantTestRole(db: Db, userId: number, roleName: string): Promise<void> {
  await grantRole(db, userId, roleName);
}
