import type { FastifyReply } from 'fastify';
import type { Config } from '../config';

// Cookie attributes for the session cookie (spec 04-auth): HttpOnly, SameSite=Strict,
// Path=/ and no Domain. `maxAge` is in seconds while the config TTL is in hours.
// `secure` follows SESSION_COOKIE_SECURE (false in development over plain HTTP).
function cookieOptions(
  config: Config,
  includeMaxAge: boolean,
): Parameters<FastifyReply['setCookie']>[2] {
  return {
    httpOnly: true,
    secure: config.session.cookieSecure,
    sameSite: 'strict',
    path: '/',
    ...(includeMaxAge ? { maxAge: config.session.absoluteTtlHours * 3600 } : {}),
  };
}

export function setSessionCookie(reply: FastifyReply, config: Config, token: string): void {
  reply.setCookie(config.session.cookieName, token, cookieOptions(config, true));
}

// Clears an invalid/expired cookie with the same attributes it was set with, so browsers
// match and overwrite the existing cookie.
export function clearSessionCookie(reply: FastifyReply, config: Config): void {
  reply.clearCookie(config.session.cookieName, cookieOptions(config, false));
}
