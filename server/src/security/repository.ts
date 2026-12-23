import { eq, lte, or } from 'drizzle-orm';
import type { Db } from '../db/client';
import {
  appUser,
  location,
  permission,
  role,
  rolePermission,
  session,
  userRole,
} from '../db/schema';
import { locationSelection } from '../modules/location/repository';

export type NewSession = typeof session.$inferInsert;

export async function insertSession(db: Db, values: NewSession): Promise<void> {
  await db.insert(session).values(values);
}

// The session row joined to its user (and location), by session id.
export async function findSessionWithUser(db: Db, sessionId: string) {
  const rows = await db
    .select({
      id: session.id,
      secretHash: session.secretHash,
      lastSeenAt: session.lastSeenAt,
      expiresAt: session.expiresAt,
      userId: session.userId,
      status: appUser.status,
      email: appUser.email,
      name: appUser.name,
      avatarKey: appUser.avatarKey,
      ...locationSelection,
    })
    .from(session)
    .innerJoin(appUser, eq(session.userId, appUser.id))
    .leftJoin(location, eq(location.id, appUser.locationId))
    .where(eq(session.id, sessionId))
    .limit(1);
  return rows[0];
}

export async function deleteSessionById(db: Db, sessionId: string): Promise<void> {
  await db.delete(session).where(eq(session.id, sessionId));
}

export async function deleteSessionsByUser(db: Db, userId: number): Promise<void> {
  await db.delete(session).where(eq(session.userId, userId));
}

export async function touchSession(db: Db, sessionId: string, lastSeenAt: Date): Promise<void> {
  await db.update(session).set({ lastSeenAt }).where(eq(session.id, sessionId));
}

// Deletes sessions past their absolute expiry or last seen before the idle cutoff; returns
// how many were removed.
export async function deleteExpiredSessions(db: Db, now: Date, idleCutoff: Date): Promise<number> {
  const deleted = await db
    .delete(session)
    .where(or(lte(session.expiresAt, now), lte(session.lastSeenAt, idleCutoff)))
    .returning({ id: session.id });
  return deleted.length;
}

// One joined query over user_role -> role -> role_permission -> permission.
export async function findUserAccessRows(db: Db, userId: number) {
  return db
    .select({
      roleName: role.name,
      permissionKey: permission.key,
    })
    .from(userRole)
    .innerJoin(role, eq(userRole.roleId, role.id))
    .leftJoin(rolePermission, eq(rolePermission.roleId, role.id))
    .leftJoin(permission, eq(permission.id, rolePermission.permissionId))
    .where(eq(userRole.userId, userId));
}
