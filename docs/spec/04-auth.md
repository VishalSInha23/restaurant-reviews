# 04. Auth

## Passwords

- Argon2id (`argon2`): memoryCost 19456 KiB, timeCost 2, parallelism 1. PHC string output. Password not trimmed.
- The PHC string is encrypted with AES-256-GCM (12-byte random nonce, 16-byte tag), AAD = the user id as a decimal string. Stored as `enc:v1:<keyId>:<nonce>:<ciphertext>:<tag>` (base64url parts).
- User ids are identity columns, so the id only exists after the insert. Registration therefore runs in one transaction: compute the Argon2id hash (before the transaction, it is slow), insert the user with `password_hash = 'pending'` returning the id, `seal(id, hash)`, update the row, insert `user_role`, commit. The placeholder is never visible outside the transaction.

```ts
interface KeyStore {
  activeKeyId: string;
  encrypt(plaintext: string, aad: string): string;
  decrypt(envelope: string, aad: string): string; // throws on unknown key, bad format, auth failure
  keyIdOf(envelope: string): string;
}
```

`EnvKeyStore`: keys from `KEYSTORE_KEYS` (JSON `keyId -> base64 32 bytes`), active from `KEYSTORE_ACTIVE_KEY_ID`. Startup fails if the active key is missing or a key is not 32 bytes.

`security/passwords.ts`:

- `hash(password)`: Argon2id PHC string (no key involved)
- `seal(userId, phc)`: encrypt with the active key, AAD = `String(userId)`
- `hashAndSeal(userId, password)`: both, for existing users (upgrade, tests)
- `verifyPassword(userId, envelope, password)`: false on wrong password, throws on corrupt envelope
- `needsUpgrade(userId, envelope)`: key not active or `argon2.needsRehash`
- `verifyDummy(password)`: verify against a hash computed at startup (unknown-email timing)

After successful login, if `needsUpgrade`, re-hash and save (failure logged, login still succeeds).

`keys:rotate`: for users whose key id is not active, in batches of 100: decrypt, re-encrypt with the active key, update only if `password_hash` is unchanged. Prints counts.

`user:role grant|revoke <email> <ROLE>`: adds (`ON CONFLICT DO NOTHING`) or removes a `user_role` row, prints the email and role, and exits 1 on an unknown email, role (the message lists the known roles) or command. It refuses to revoke a user's last role. No session handling is needed: permissions are loaded on every request, so the change applies on the user's next request.

Password length 8 to 128. No other rules (see non-goals).

## Sessions

- Token `<id>.<secret>`: id = 16 random bytes, secret = 32 random bytes, both base64url.
- Stored: id, SHA-256(secret) as bytea, user_id, created_at, last_seen_at, expires_at, user_agent (512), ip.
- Validate: split (2 non-empty parts) -> find by id -> reject if `expires_at <= now` or `last_seen_at <= now - idle TTL` (delete row) -> `timingSafeEqual` on hashes -> user must be active (else delete all their sessions) -> touch `last_seen_at` if older than 5 min -> return user with roles, permissions and location.
- TTLs: absolute `SESSION_ABSOLUTE_TTL_HOURS` (168), idle `SESSION_IDLE_TTL_HOURS` (24).
- Cookie: name `SESSION_COOKIE_NAME`, HttpOnly, Secure = `SESSION_COOKIE_SECURE`, SameSite=Strict, Path=/, Max-Age = absolute TTL, no Domain.
- Register and login: delete the session from the incoming cookie (if any), create a new one.
- Logout: delete the row, clear the cookie.
- Expired rows are purged: `DELETE FROM session WHERE expires_at <= now() OR last_seen_at <= now() - idle TTL`, once at startup and then hourly (timer `unref()`ed, stopped on close).
- Never log tokens.

## CSRF

- SameSite=Strict cookie.
- Non GET/HEAD/OPTIONS requests need `Origin` equal to `APP_ORIGIN`, else 403 `CSRF_REJECTED`.
- JSON endpoints accept only `application/json`; uploads only `multipart/form-data`.

## Authorization

| Permission            | REVIEWER | OWNER |
| --------------------- | -------- | ----- |
| restaurant.read       | yes      | yes   |
| restaurant.create     |          | yes   |
| restaurant.update.own |          | yes   |
| restaurant.delete.own |          | yes   |
| review.create         | yes      |       |
| review.update.own     | yes      |       |
| review.delete.own     | yes      |       |

- Code checks permission keys from core, never role names.
- Register: role must be in `SELF_ASSIGNABLE_ROLES` and `roles.self_assignable = true`, else 400 on `role`.
- `plugins/authenticate.ts` (fastify-plugin): sets `request.user = { id, email, name, avatarKey, location, roles, permissions } | null`; clears an invalid cookie.
- `requireAuth`: 401 `UNAUTHENTICATED`. `requirePermission(key)`: 401 if anonymous, 403 `FORBIDDEN` if missing.
- Profile self-service (`PATCH /me`, `PUT /me/avatar`, `DELETE /me/avatar`) and the caller's own review list (`GET /me/reviews`) are `requireAuth` only: the signed-in user acts on their own row, so no permission key is involved. `PATCH /me` also sets or clears the profile's home location (the identifiers are resolved against the dataset like a restaurant's; `null` clears it). The stored `avatar_key` never leaves the server; responses carry derived avatar URLs.
- Owner mutations scoped in SQL: `WHERE id = $id AND owner_id = $userId`; 0 rows -> 404. owner_id always from the session.
- Reviewing own restaurant: 403 `CANNOT_REVIEW_OWN`.
- Review edit/delete mutations are additionally scoped by authorship (`WHERE user_id = $userId`; foreign or missing -> 404) and by an edit window of `REVIEW_EDIT_WINDOW_MINUTES` after posting (elapsed or `0` -> 403 `REVIEW_EDIT_WINDOW_CLOSED`).
