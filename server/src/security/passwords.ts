import { randomBytes } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import argon2 from 'argon2';
import { timedDebug } from '../request-context';
import type { KeyStore } from './keystore';

// Shared Argon2id parameters (spec 04-auth). These are the OWASP minimum recommended
// parameters: 19 MiB memory, 2 iterations, parallelism 1.
export const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

export interface PasswordService {
  hash(password: string): Promise<string>;
  seal(userId: number, phc: string): string;
  hashAndSeal(userId: number, password: string): Promise<string>;
  verifyPassword(userId: number, envelope: string, password: string): Promise<boolean>;
  needsUpgrade(userId: number, envelope: string): Promise<boolean>;
  verifyDummy(password: string): Promise<void>;
}

export function createPasswordService(
  keyStore: KeyStore,
  log?: FastifyBaseLogger,
): PasswordService {
  const hashPhc = (password: string): Promise<string> =>
    timedDebug(log, 'password hashed', {}, () => argon2.hash(password, ARGON2_OPTIONS));
  const verifyPhc = (phc: string, password: string): Promise<boolean> =>
    timedDebug(log, 'password verified', {}, () => argon2.verify(phc, password));

  // Memoized dummy hash for the unknown-email timing path. Computed on first use (the
  // first login attempt of the process) and reused afterwards; the promise form makes
  // concurrent callers wait for the same hash.
  let dummyHash: Promise<string> | undefined;

  return {
    hash(password: string): Promise<string> {
      return hashPhc(password);
    },

    seal(userId: number, phc: string): string {
      return keyStore.encrypt(phc, String(userId));
    },

    async hashAndSeal(userId: number, password: string): Promise<string> {
      return keyStore.encrypt(await hashPhc(password), String(userId));
    },

    async verifyPassword(userId: number, envelope: string, password: string): Promise<boolean> {
      // A corrupt envelope surfaces as a KeyStoreError; the caller decides how to handle it.
      const phc = keyStore.decrypt(envelope, String(userId));
      return verifyPhc(phc, password);
    },

    async needsUpgrade(userId: number, envelope: string): Promise<boolean> {
      if (keyStore.keyIdOf(envelope) !== keyStore.activeKeyId) {
        return true;
      }
      const phc = keyStore.decrypt(envelope, String(userId));
      return argon2.needsRehash(phc, ARGON2_OPTIONS);
    },

    async verifyDummy(password: string): Promise<void> {
      dummyHash ??= argon2.hash(randomBytes(32).toString('base64url'), ARGON2_OPTIONS);
      // The result is thrown away: a dummy verify is only run for its timing, so
      // callers do not care whether it matched.
      await verifyPhc(await dummyHash, password);
    },
  };
}
