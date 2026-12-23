import { eq, sql } from 'drizzle-orm';
import type { DbHandle } from '../../db/client';
import { appUser, location } from '../../db/schema';
import type { LocationRow } from '../../location/location-row';
import { locationSelection } from '../location/repository';

// The non-derived profile fields. The avatar URLs are built from `avatarKey` by `toUserDto`;
// the joined location columns are rebuilt into a `location` DTO by the service.
export interface UserProfileRow extends LocationRow {
  id: number;
  email: string;
  name: string;
  avatarKey: string | null;
}

const profileColumns = {
  id: appUser.id,
  email: appUser.email,
  name: appUser.name,
  avatarKey: appUser.avatarKey,
  ...locationSelection,
} as const;

export async function findUserProfile(
  db: DbHandle,
  userId: number,
): Promise<UserProfileRow | null> {
  const rows = await db
    .select(profileColumns)
    .from(appUser)
    .leftJoin(location, eq(location.id, appUser.locationId))
    .where(eq(appUser.id, userId))
    .limit(1);
  return rows[0] ?? null;
}

// Fields a self-service profile write may set. `locationId` is the id of the shared location
// row (resolved and created by the service), or null to clear it.
export interface UpdateProfileValues {
  name?: string;
  locationId?: number | null;
  updatedBy: number;
}

// Writes the row then re-reads it with its location joined, in one transaction, so the
// returned profile is exactly what the next read would produce. Null when the id is unknown.
export async function updateUserProfile(
  db: DbHandle,
  userId: number,
  values: UpdateProfileValues,
): Promise<UserProfileRow | null> {
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(appUser)
      .set({ ...values, updatedAt: sql`now()` })
      .where(eq(appUser.id, userId))
      .returning({ id: appUser.id });
    if (updated.length === 0) {
      return null;
    }
    return findUserProfile(tx, userId);
  });
}

// Locks the user row so concurrent avatar updates cannot lose one another's old key, and so
// the key read here is the one being replaced. Missing -> 404.
export async function lockUserForAvatar(
  tx: DbHandle,
  userId: number,
): Promise<{ avatarKey: string | null } | null> {
  const rows = await tx
    .select({ avatarKey: appUser.avatarKey })
    .from(appUser)
    .where(eq(appUser.id, userId))
    .for('update');
  return rows[0] ?? null;
}

export async function setAvatarKey(
  tx: DbHandle,
  userId: number,
  avatarKey: string | null,
): Promise<void> {
  await tx
    .update(appUser)
    .set({ avatarKey, updatedAt: sql`now()`, updatedBy: userId })
    .where(eq(appUser.id, userId));
}
