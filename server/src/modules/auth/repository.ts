import { and, asc, eq, getTableColumns, gt } from 'drizzle-orm';
import type { Role } from '@restaurants/core';
import type { Db, DbHandle } from '../../db/client';
import { appUser, location, role, userRole, type AppUser } from '../../db/schema';
import type { LocationRow } from '../../location/location-row';
import { locationSelection } from '../location/repository';

// The login lookup also carries the joined location columns, so the session user is built
// without a second query.
export type LoginUser = AppUser & LocationRow;

export async function findUserByEmail(db: DbHandle, email: string): Promise<LoginUser | null> {
  const rows = await db
    .select({ ...getTableColumns(appUser), ...locationSelection })
    .from(appUser)
    .leftJoin(location, eq(location.id, appUser.locationId))
    .where(eq(appUser.email, email))
    .limit(1);
  return rows[0] ?? null;
}

export async function findRoleByName(
  db: DbHandle,
  name: Role,
): Promise<{ id: number; selfAssignable: boolean } | null> {
  const rows = await db
    .select({ id: role.id, selfAssignable: role.selfAssignable })
    .from(role)
    .where(eq(role.name, name))
    .limit(1);
  return rows[0] ?? null;
}

// Inserts with a placeholder hash because the sealed hash needs the identity id, which
// only exists after the insert. Registration replaces it in the same transaction.
export async function insertUser(
  tx: DbHandle,
  input: { email: string; name: string },
): Promise<number> {
  const rows = await tx
    .insert(appUser)
    .values({ email: input.email, name: input.name, passwordHash: 'pending' })
    .returning({ id: appUser.id });
  const id = rows[0]?.id;
  if (id === undefined) {
    throw new Error('insert app_user returned no row');
  }
  return id;
}

export async function setPasswordHash(
  tx: DbHandle,
  userId: number,
  envelope: string,
): Promise<void> {
  await tx.update(appUser).set({ passwordHash: envelope }).where(eq(appUser.id, userId));
}

// `created_by` stays null: self-registration is not performed by an existing user.
export async function insertUserRole(tx: DbHandle, userId: number, roleId: number): Promise<void> {
  await tx.insert(userRole).values({ userId, roleId });
}

export interface PasswordRow {
  id: number;
  passwordHash: string;
}

// Keyset-paginated read straight from `app_user`. Deliberately no SQL string functions:
// the envelope format lives in the key store, so deciding which rows need rotation stays in
// TypeScript and this query works on any engine.
export async function selectPasswordBatch(
  db: DbHandle,
  afterId: number,
  limit: number,
): Promise<PasswordRow[]> {
  return db
    .select({ id: appUser.id, passwordHash: appUser.passwordHash })
    .from(appUser)
    .where(gt(appUser.id, afterId))
    .orderBy(asc(appUser.id))
    .limit(limit);
}

// Conditional update: only replaces the hash when the stored envelope is still the one that
// was read. Returns false when the stored envelope changed since it was read (for example a
// login re-sealed it), so a concurrent update is never overwritten.
export async function replacePasswordHash(
  db: DbHandle,
  id: number,
  oldEnvelope: string,
  newEnvelope: string,
): Promise<boolean> {
  const rows = await db
    .update(appUser)
    .set({ passwordHash: newEnvelope })
    .where(and(eq(appUser.id, id), eq(appUser.passwordHash, oldEnvelope)))
    .returning({ id: appUser.id });
  return rows.length > 0;
}

export async function findUserIdByEmail(db: DbHandle, email: string): Promise<number | null> {
  const rows = await db
    .select({ id: appUser.id })
    .from(appUser)
    .where(eq(appUser.email, email))
    .limit(1);
  return rows[0]?.id ?? null;
}

// Thrown for operator mistakes (unknown role, revoking a last role). The message is safe to
// print as is.
export class RoleChangeError extends Error {}

async function requireRole(db: DbHandle, roleName: string): Promise<number> {
  const rows = await db.select({ id: role.id }).from(role).where(eq(role.name, roleName));
  const id = rows[0]?.id;
  if (id !== undefined) {
    return id;
  }
  const all = await db.select({ name: role.name }).from(role).orderBy(asc(role.name));
  throw new RoleChangeError(
    `Unknown role "${roleName}". Known roles: ${all.map((r) => r.name).join(', ')}`,
  );
}

// Returns true when the role was added, false when the user already had it. Permissions are
// read on every request, so the grant applies on the user's next request.
export async function grantRole(db: DbHandle, userId: number, roleName: string): Promise<boolean> {
  const roleId = await requireRole(db, roleName);
  const rows = await db
    .insert(userRole)
    .values({ userId, roleId })
    .onConflictDoNothing()
    .returning({ userId: userRole.userId });
  return rows.length > 0;
}

// Returns true when the role was removed, false when the user did not have it. Refuses to
// remove the user's last role, since a user without roles has no permissions at all.
export async function revokeRole(db: Db, userId: number, roleName: string): Promise<boolean> {
  const roleId = await requireRole(db, roleName);
  return db.transaction(async (tx) => {
    const held = await tx
      .select({ roleId: userRole.roleId })
      .from(userRole)
      .where(eq(userRole.userId, userId))
      .for('update');
    if (!held.some((r) => r.roleId === roleId)) {
      return false;
    }
    if (held.length === 1) {
      throw new RoleChangeError(`Refusing to revoke the user's last role "${roleName}"`);
    }
    await tx.delete(userRole).where(and(eq(userRole.userId, userId), eq(userRole.roleId, roleId)));
    return true;
  });
}
