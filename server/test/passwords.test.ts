import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import argon2 from 'argon2';
import { EnvKeyStore, KeyStoreError } from '../src/security/keystore';
import {
  ARGON2_OPTIONS,
  createPasswordService,
  type PasswordService,
} from '../src/security/passwords';

function makeService(
  keys: Record<string, Buffer> = { k1: randomBytes(32) },
  active = 'k1',
): {
  service: PasswordService;
  keyStore: EnvKeyStore;
} {
  const keyStore = new EnvKeyStore(keys, active);
  return { service: createPasswordService(keyStore), keyStore };
}

describe('passwords', () => {
  it('hash returns an argon2id PHC string', async () => {
    const { service } = makeService();
    const phc = await service.hash('password123');
    expect(phc.startsWith('$argon2id$')).toBe(true);
    // The PHC encodes the parameters the spec prescribes.
    expect(phc).toContain('m=19456');
    expect(phc).toContain('t=2');
    expect(phc).toContain('p=1');
  });

  it('hashAndSeal returns an envelope, never the password or PHC string', async () => {
    const { service } = makeService();
    const envelope = await service.hashAndSeal(42, 'password123');
    expect(envelope.startsWith('enc:v1:k1:')).toBe(true);
    expect(envelope).not.toContain('password123');
    expect(envelope).not.toContain('$argon2');
  });

  it('seal with user 42 cannot be verified as user 43 (AAD binds the user id)', async () => {
    const { service } = makeService();
    const phc = await service.hash('password123');
    const envelope = service.seal(42, phc);
    expect(await service.verifyPassword(42, envelope, 'password123')).toBe(true);
    await expect(service.verifyPassword(43, envelope, 'password123')).rejects.toThrow(
      KeyStoreError,
    );
  });

  it('verifyPassword returns true only for the correct password', async () => {
    const { service } = makeService();
    const envelope = await service.hashAndSeal(42, 'password123');
    expect(await service.verifyPassword(42, envelope, 'password123')).toBe(true);
    expect(await service.verifyPassword(42, envelope, 'wrong-password')).toBe(false);
  });

  it('treats leading/trailing spaces as part of the password', async () => {
    const { service } = makeService();
    const envelope = await service.hashAndSeal(42, '  spaced  ');
    expect(await service.verifyPassword(42, envelope, '  spaced  ')).toBe(true);
    expect(await service.verifyPassword(42, envelope, 'spaced')).toBe(false);
  });

  it('reports no upgrade needed for a fresh hash', async () => {
    const { service } = makeService();
    const envelope = await service.hashAndSeal(42, 'password123');
    expect(await service.needsUpgrade(42, envelope)).toBe(false);
  });

  it('reports an upgrade needed when the sealing key is no longer active', async () => {
    const k1 = randomBytes(32);
    const k2 = randomBytes(32);
    const oldService = makeService({ k1 }, 'k1').service;
    const envelope = await oldService.hashAndSeal(42, 'password123');

    const { service: currentService, keyStore } = makeService({ k1, k2 }, 'k2');
    expect(keyStore.keyIdOf(envelope)).toBe('k1');
    expect(keyStore.activeKeyId).toBe('k2');
    expect(await currentService.needsUpgrade(42, envelope)).toBe(true);
    // The old envelope still verifies.
    expect(await currentService.verifyPassword(42, envelope, 'password123')).toBe(true);
  });

  it('reports an upgrade needed for a hash made with weaker argon2 parameters', async () => {
    const { service } = makeService();
    const weakPhc = await argon2.hash('password123', {
      ...ARGON2_OPTIONS,
      memoryCost: 1024,
      timeCost: 1,
    });
    const envelope = service.seal(42, weakPhc);
    expect(await service.needsUpgrade(42, envelope)).toBe(true);
  });

  it('verifyDummy resolves without throwing', async () => {
    const { service } = makeService();
    await expect(service.verifyDummy('any-password')).resolves.toBeUndefined();
    // A second call reuses the memoized dummy hash.
    await expect(service.verifyDummy('another-password')).resolves.toBeUndefined();
  });
});
