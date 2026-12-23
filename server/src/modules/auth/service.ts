import { ERROR_CODES, type LoginBody, type RegisterBody } from '@restaurants/core';
import type { Db } from '../../db/client';
import { AppError, appError, badRequest, conflict, invalidCredentials } from '../../lib/errors';
import { isUniqueViolation } from '../../db/errors';
import { runInTransaction } from '../../db/transaction';
import { toLocationDto } from '../../location/location-row';
import { loadUserAccess } from '../../security/permissions';
import type { PasswordService } from '../../security/passwords';
import type { AuthUser } from '../../security/sessions';
import {
  findRoleByName,
  findUserByEmail,
  insertUser,
  insertUserRole,
  setPasswordHash,
  type LoginUser,
} from './repository';

// Why a login failed, for the route's `auth.login.failure` audit event. The client always
// sees the generic `invalidCredentials()` body; the reason is server-side only.
export type LoginFailureReason = 'unknown_email' | 'bad_password' | 'suspended';

// Carries the machine-readable failure reason while still rendering as its inner AppError.
export class LoginError extends AppError {
  readonly reason: LoginFailureReason;

  constructor(reason: LoginFailureReason, cause: AppError) {
    super(cause.code, cause.message, cause.fields);
    this.reason = reason;
  }
}

export function isLoginError(error: unknown): error is LoginError {
  return error instanceof LoginError;
}

// Minimal logging surface the service needs, so it stays free of Fastify types.
export interface AuthLogger {
  error(obj: Record<string, unknown>, message: string): void;
}

export interface AuthService {
  register(input: RegisterBody): Promise<AuthUser>;
  login(input: LoginBody): Promise<AuthUser>;
}

export interface AuthServiceDeps {
  db: Db;
  passwords: PasswordService;
  log: AuthLogger;
}

export function createAuthService({ db, passwords, log }: AuthServiceDeps): AuthService {
  async function loadUser(
    userId: number,
    email: string,
    name: string,
    avatarKey: string | null,
    location: ReturnType<typeof toLocationDto>,
  ): Promise<AuthUser> {
    const access = await loadUserAccess(db, userId);
    return {
      id: userId,
      email,
      name,
      avatarKey,
      location,
      roles: access.roles,
      permissions: access.permissions,
    };
  }

  // Lazy upgrade: re-hash with the active key only after a successful password check. It is
  // a system action, so `updated_by` must stay untouched. A failure is logged, never fatal.
  async function upgradeIfNeeded(user: LoginUser, password: string): Promise<void> {
    try {
      if (await passwords.needsUpgrade(user.id, user.passwordHash)) {
        await setPasswordHash(db, user.id, await passwords.hashAndSeal(user.id, password));
      }
    } catch (error) {
      log.error({ err: error, userId: user.id }, 'password upgrade failed');
    }
  }

  return {
    async register(input: RegisterBody): Promise<AuthUser> {
      const roleRow = await findRoleByName(db, input.role);
      if (roleRow === null || !roleRow.selfAssignable) {
        throw badRequest('Invalid input', { role: 'Choose a valid role' });
      }

      // Argon2 is slow, so it runs before the transaction; the placeholder row is only
      // visible inside the transaction that immediately replaces the hash.
      const phc = await passwords.hash(input.password);
      let userId: number;
      try {
        userId = await runInTransaction(db, async (tx) => {
          const id = await insertUser(tx, { email: input.email, name: input.name });
          await setPasswordHash(tx, id, passwords.seal(id, phc));
          await insertUserRole(tx, id, roleRow.id);
          return id;
        });
      } catch (error) {
        if (isUniqueViolation(error, 'app_user_email_unique')) {
          throw conflict(ERROR_CODES.EMAIL_TAKEN, 'Email is already registered', {
            email: 'Email is already registered',
          });
        }
        throw error;
      }

      return loadUser(userId, input.email, input.name, null, null);
    },

    async login(input: LoginBody): Promise<AuthUser> {
      const user = await findUserByEmail(db, input.email);
      if (user === null) {
        // Verify against a dummy hash so an unknown email costs the same time as a
        // wrong password (no user enumeration through timing).
        await passwords.verifyDummy(input.password);
        throw new LoginError('unknown_email', invalidCredentials());
      }

      const valid = await passwords.verifyPassword(user.id, user.passwordHash, input.password);
      if (!valid) {
        throw new LoginError('bad_password', invalidCredentials());
      }

      // Suspension is only revealed after the password is proven correct.
      if (user.status === 'suspended') {
        throw new LoginError(
          'suspended',
          appError(ERROR_CODES.ACCOUNT_SUSPENDED, 'This account is suspended'),
        );
      }

      await upgradeIfNeeded(user, input.password);
      return loadUser(user.id, user.email, user.name, user.avatarKey, toLocationDto(user));
    },
  };
}
