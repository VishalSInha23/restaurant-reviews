import type { UpdateProfileBody } from '@restaurants/core';
import type { AuthUser } from '../../security/sessions';
import type { Db } from '../../db/client';
import { runInTransaction } from '../../db/transaction';
import { toLocationDto } from '../../location/location-row';
import type { LocationDirectory } from '../../location/location-directory';
import { badRequest, notFound } from '../../lib/errors';
import { loadUserAccess } from '../../security/permissions';
import type { ImageService } from '../../storage/images';
import { findOrCreateLocation } from '../location/repository';
import {
  findUserProfile,
  lockUserForAvatar,
  setAvatarKey,
  updateUserProfile,
  type UpdateProfileValues,
  type UserProfileRow,
} from './repository';

export interface UserLogger {
  warn(obj: Record<string, unknown>, message: string): void;
}

// Everything a profile method needs: who is acting and where to log.
export interface UserContext {
  user: AuthUser;
  log: UserLogger;
}

export interface UserServiceDeps {
  db: Db;
  images: ImageService;
  locations: LocationDirectory;
}

export interface UserService {
  updateProfile(ctx: UserContext, input: UpdateProfileBody): Promise<AuthUser>;
  saveAvatar(ctx: UserContext, image: Buffer): Promise<AuthUser>;
  removeAvatar(ctx: UserContext): Promise<void>;
}

export function createUserService({ db, images, locations }: UserServiceDeps): UserService {
  // Re-reads the row after a write and joins the current permissions, so the returned
  // session user is exactly what the next `/auth/me` would produce.
  async function toAuthUser(row: UserProfileRow): Promise<AuthUser> {
    const access = await loadUserAccess(db, row.id);
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      avatarKey: row.avatarKey,
      location: toLocationDto(row),
      roles: access.roles,
      permissions: access.permissions,
    };
  }

  // A leaked avatar file is worth a warning line, never a failed request.
  function cleanupAvatar(ctx: UserContext, key: string, reason: string): Promise<void> {
    return images.deleteImage('user', key).catch((error: unknown) => {
      ctx.log.warn({ err: error, avatarKey: key }, reason);
    });
  }

  return {
    async updateProfile(ctx, input): Promise<AuthUser> {
      if (input.name === undefined && input.location === undefined) {
        throw badRequest('Nothing to update');
      }

      const values: UpdateProfileValues = { updatedBy: ctx.user.id };
      if (input.name !== undefined) {
        values.name = input.name;
      }
      if (input.location !== undefined) {
        // `null` clears the stored location; otherwise resolve the picked identifiers and
        // point at their shared `location` row (created on first use).
        values.locationId =
          input.location === null
            ? null
            : await findOrCreateLocation(db, await locations.resolve(input.location));
      }

      const row = await updateUserProfile(db, ctx.user.id, values);
      if (row === null) {
        throw notFound();
      }
      return toAuthUser(row);
    },

    async saveAvatar(ctx, image): Promise<AuthUser> {
      // Save before the DB write: a bad image must not clear the current one.
      const newKey = await images.saveImage('user', image);

      let oldKey: string | null;
      try {
        oldKey = await runInTransaction(db, async (tx) => {
          const locked = await lockUserForAvatar(tx, ctx.user.id);
          if (locked === null) {
            throw notFound();
          }
          await setAvatarKey(tx, ctx.user.id, newKey);
          return locked.avatarKey;
        });
      } catch (error) {
        await cleanupAvatar(ctx, newKey, 'failed to delete new avatar after save failed');
        throw error;
      }

      // The replaced file is deleted only after a successful commit.
      if (oldKey !== null) {
        await cleanupAvatar(ctx, oldKey, 'failed to delete replaced avatar');
      }

      const row = await findUserProfile(db, ctx.user.id);
      if (row === null) {
        throw notFound();
      }
      return toAuthUser(row);
    },

    async removeAvatar(ctx): Promise<void> {
      const oldKey = await runInTransaction(db, async (tx) => {
        const locked = await lockUserForAvatar(tx, ctx.user.id);
        if (locked === null) {
          throw notFound();
        }
        // No avatar is already the requested state: leave the row untouched.
        if (locked.avatarKey === null) {
          return null;
        }
        await setAvatarKey(tx, ctx.user.id, null);
        return locked.avatarKey;
      });

      if (oldKey !== null) {
        await cleanupAvatar(ctx, oldKey, 'failed to delete removed avatar');
      }
    },
  };
}
