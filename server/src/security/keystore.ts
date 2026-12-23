import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { Config } from '../config';

// AES-256-GCM parameters fixed by the envelope format. The nonce and tag are the only
// variable-size parts: 12-byte nonce, 16-byte tag. The envelope is
// `enc:v1:<keyId>:<nonce>:<ciphertext>:<tag>` with base64url parts, so key ids must not
// contain `:` (validated in the constructor).
const ENVELOPE_PREFIX = 'enc';
const ENVELOPE_VERSION = 'v1';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const ALGORITHM = 'aes-256-gcm';
const ENVELOPE_PARTS = 6;
const KEY_INDEX = 2;
const NONCE_INDEX = 3;
const CIPHERTEXT_INDEX = 4;
const TAG_INDEX = 5;

// Any problem decrypting an envelope (bad format, unknown key, authentication failure)
// is reported as an error of this type; callers never see the raw crypto failure.
export class KeyStoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'KeyStoreError';
  }
}

export interface KeyStore {
  activeKeyId: string;
  encrypt(plaintext: string, aad: string): string;
  decrypt(envelope: string, aad: string): string;
  keyIdOf(envelope: string): string;
}

function keyIdFromEnvelope(envelope: string): string {
  const parts = envelope.split(':');
  if (
    parts.length !== ENVELOPE_PARTS ||
    parts[0] !== ENVELOPE_PREFIX ||
    parts[1] !== ENVELOPE_VERSION
  ) {
    throw new KeyStoreError('Envelope has an unsupported prefix, version or part count');
  }
  const keyId = parts[KEY_INDEX];
  if (keyId === undefined) {
    throw new KeyStoreError('Envelope is missing a key id');
  }
  return keyId;
}

export class EnvKeyStore implements KeyStore {
  readonly activeKeyId: string;
  readonly #keys: Record<string, Buffer>;

  constructor(keys: Record<string, Buffer>, activeKeyId: string) {
    for (const keyId of Object.keys(keys)) {
      if (keyId.includes(':')) {
        throw new KeyStoreError(`Keystore key id "${keyId}" must not contain ":"`);
      }
    }
    if (!(activeKeyId in keys)) {
      throw new KeyStoreError(`Active keystore key "${activeKeyId}" is not in the key set`);
    }
    this.#keys = keys;
    this.activeKeyId = activeKeyId;
  }

  encrypt(plaintext: string, aad: string): string {
    const key = this.#keys[this.activeKeyId];
    if (key === undefined) {
      throw new KeyStoreError(`Active keystore key "${this.activeKeyId}" is missing`);
    }
    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv(ALGORITHM, key, nonce);
    cipher.setAAD(Buffer.from(aad, 'utf8'));
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [
      ENVELOPE_PREFIX,
      ENVELOPE_VERSION,
      this.activeKeyId,
      nonce.toString('base64url'),
      ciphertext.toString('base64url'),
      tag.toString('base64url'),
    ].join(':');
  }

  decrypt(envelope: string, aad: string): string {
    const parts = envelope.split(':');
    if (
      parts.length !== ENVELOPE_PARTS ||
      parts[0] !== ENVELOPE_PREFIX ||
      parts[1] !== ENVELOPE_VERSION
    ) {
      throw new KeyStoreError('Envelope has an unsupported prefix, version or part count');
    }
    const keyId = parts[KEY_INDEX];
    const noncePart = parts[NONCE_INDEX];
    const ciphertextPart = parts[CIPHERTEXT_INDEX];
    const tagPart = parts[TAG_INDEX];
    if (
      keyId === undefined ||
      noncePart === undefined ||
      ciphertextPart === undefined ||
      tagPart === undefined
    ) {
      throw new KeyStoreError('Envelope is missing parts');
    }

    const key = this.#keys[keyId];
    if (key === undefined) {
      throw new KeyStoreError(`Envelope references unknown keystore key "${keyId}"`);
    }

    const nonce = Buffer.from(noncePart, 'base64url');
    const ciphertext = Buffer.from(ciphertextPart, 'base64url');
    const tag = Buffer.from(tagPart, 'base64url');

    // Enforce the exact nonce and tag sizes before decrypting. GCM allows truncated tags
    // (Node accepts as few as 4 bytes), which weakens authentication, so a tag or nonce
    // that is not the full length is rejected rather than passed to the decipher.
    if (nonce.length !== NONCE_BYTES) {
      throw new KeyStoreError(`Envelope nonce must be ${NONCE_BYTES} bytes`);
    }
    if (tag.length !== TAG_BYTES) {
      throw new KeyStoreError(`Envelope tag must be ${TAG_BYTES} bytes`);
    }

    try {
      // Pin authTagLength so Node cannot be tricked into accepting a truncated tag.
      const decipher = createDecipheriv(ALGORITHM, key, nonce, { authTagLength: TAG_BYTES });
      decipher.setAAD(Buffer.from(aad, 'utf8'));
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    } catch {
      throw new KeyStoreError(
        'Envelope authentication failed (wrong key, tampered data or wrong AAD)',
      );
    }
  }

  keyIdOf(envelope: string): string {
    return keyIdFromEnvelope(envelope);
  }
}

export function createKeyStore(config: Config): KeyStore {
  return new EnvKeyStore(config.keystore.keys, config.keystore.activeKeyId);
}
