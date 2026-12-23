import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { EnvKeyStore, KeyStoreError } from '../src/security/keystore';

const key = () => randomBytes(32);
const secret = 'correct horse battery staple';

// Flips the first base64url character so the value changes but the shape is preserved.
function tamper(value: string): string {
  return (value[0] === 'A' ? 'B' : 'A') + value.slice(1);
}

function envelopeParts(envelope: string): string[] {
  return envelope.split(':');
}

describe('EnvKeyStore', () => {
  it('round-trips a plaintext with the same AAD', () => {
    const store = new EnvKeyStore({ k1: key() }, 'k1');
    const envelope = store.encrypt(secret, '42');
    expect(store.decrypt(envelope, '42')).toBe(secret);
  });

  it('produces a different envelope for the same plaintext (fresh nonce)', () => {
    const store = new EnvKeyStore({ k1: key() }, 'k1');
    const first = store.encrypt(secret, '42');
    const second = store.encrypt(secret, '42');
    expect(first).not.toBe(second);
    expect(store.decrypt(first, '42')).toBe(secret);
    expect(store.decrypt(second, '42')).toBe(secret);
  });

  it('uses the enc:v1:<keyId>:<nonce>:<ciphertext>:<tag> envelope format', () => {
    const store = new EnvKeyStore({ k1: key() }, 'k1');
    const envelope = store.encrypt(secret, '42');
    const parts = envelopeParts(envelope);
    expect(parts).toHaveLength(6);
    expect(parts[0]).toBe('enc');
    expect(parts[1]).toBe('v1');
    expect(parts[2]).toBe('k1');
    for (const part of parts.slice(3)) {
      expect(part).toMatch(/^[A-Za-z0-9_-]+$/); // base64url
    }
    // 12-byte nonce and 16-byte tag encode to fixed lengths.
    expect(parts[3]).toHaveLength(16);
    expect(parts[5]).toHaveLength(22);
  });

  it('rejects a wrong AAD', () => {
    const store = new EnvKeyStore({ k1: key() }, 'k1');
    const envelope = store.encrypt(secret, '42');
    expect(() => store.decrypt(envelope, '43')).toThrow(KeyStoreError);
    expect(() => store.decrypt(envelope, '43')).toThrow(/authentication failed/i);
  });

  it('rejects tampered ciphertext or tag', () => {
    const store = new EnvKeyStore({ k1: key() }, 'k1');
    const parts = envelopeParts(store.encrypt(secret, '42'));

    const badCiphertext = [...parts];
    badCiphertext[4] = tamper(parts[4] ?? '');
    expect(() => store.decrypt(badCiphertext.join(':'), '42')).toThrow(KeyStoreError);
    expect(() => store.decrypt(badCiphertext.join(':'), '42')).toThrow(/authentication failed/i);

    const badTag = [...parts];
    badTag[5] = tamper(parts[5] ?? '');
    expect(() => store.decrypt(badTag.join(':'), '42')).toThrow(KeyStoreError);
  });

  it('rejects a truncated auth tag instead of accepting a valid prefix', () => {
    const store = new EnvKeyStore({ k1: key() }, 'k1');
    const parts = envelopeParts(store.encrypt(secret, '42'));

    // First 4 bytes of the real tag: cryptographically valid as a truncated GCM tag, but
    // Node would otherwise accept it and weaken authentication.
    const fullTag = Buffer.from(parts[5] ?? '', 'base64url');
    const truncated = [...parts];
    truncated[5] = fullTag.subarray(0, 4).toString('base64url');

    expect(() => store.decrypt(truncated.join(':'), '42')).toThrow(KeyStoreError);
    expect(() => store.decrypt(truncated.join(':'), '42')).toThrow(/tag/i);
  });

  it('rejects a nonce that is not 12 bytes', () => {
    const store = new EnvKeyStore({ k1: key() }, 'k1');
    const parts = envelopeParts(store.encrypt(secret, '42'));

    const fullNonce = Buffer.from(parts[3] ?? '', 'base64url');
    const shortNonce = [...parts];
    shortNonce[3] = fullNonce.subarray(0, 8).toString('base64url');

    expect(() => store.decrypt(shortNonce.join(':'), '42')).toThrow(KeyStoreError);
    expect(() => store.decrypt(shortNonce.join(':'), '42')).toThrow(/nonce/i);
  });

  it('throws for an envelope referencing an unknown key id', () => {
    const first = new EnvKeyStore({ k1: key() }, 'k1');
    const envelope = first.encrypt(secret, '42');

    const second = new EnvKeyStore({ k2: key() }, 'k2');
    expect(() => second.decrypt(envelope, '42')).toThrow(KeyStoreError);
    expect(() => second.decrypt(envelope, '42')).toThrow(/unknown keystore key "k1"/);
  });

  it('throws for malformed envelopes', () => {
    const store = new EnvKeyStore({ k1: key() }, 'k1');
    for (const malformed of [
      'not-an-envelope',
      'enc:v2:k1:a:b:c',
      'enc:v1:k1:a:b',
      'enc:v1:k1:a:b:c:d:e',
    ]) {
      expect(() => store.decrypt(malformed, '42')).toThrow(KeyStoreError);
    }
  });

  it('decrypts an envelope made with a retired key when the key is still present', () => {
    const retired = key();
    const active = key();
    const oldStore = new EnvKeyStore({ k1: retired }, 'k1');
    const envelope = oldStore.encrypt(secret, '42');

    const currentStore = new EnvKeyStore({ k1: retired, k2: active }, 'k2');
    expect(currentStore.keyIdOf(envelope)).toBe('k1');
    expect(currentStore.activeKeyId).toBe('k2');
    expect(currentStore.decrypt(envelope, '42')).toBe(secret);
  });

  it('rejects a key id containing ":"', () => {
    expect(() => new EnvKeyStore({ 'k:1': key() }, 'k:1')).toThrow(KeyStoreError);
    expect(() => new EnvKeyStore({ 'a:b': key(), c: key() }, 'c')).toThrow(KeyStoreError);
  });

  it('rejects construction when the active key is not in the set', () => {
    expect(() => new EnvKeyStore({ k1: key() }, 'missing')).toThrow(KeyStoreError);
  });
});
