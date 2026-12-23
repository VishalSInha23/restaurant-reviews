import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Role } from '@restaurants/core';
import type { Db } from '../../src/db/client';
import { appUser, role, userRole, type AppUser } from '../../src/db/schema';
import type { PasswordService } from '../../src/security/passwords';

export interface CreateUserOptions {
  email?: string;
  name?: string;
  password?: string;
  role?: Role;
  status?: 'active' | 'suspended';
}

export interface CreatedUser {
  user: AppUser;
  password: string;
}

// Creates a user the way registration does (spec 04-auth): insert with `password_hash =
// 'pending'`, seal the real hash once the identity id exists, then attach the role. The
// single transaction mirrors the registration transaction.
export async function createUser(
  db: Db,
  passwords: PasswordService,
  options: CreateUserOptions = {},
): Promise<CreatedUser> {
  const email = options.email ?? `user-${randomUUID()}@example.com`;
  const name = options.name ?? 'Test User';
  const password = options.password ?? 'password123';
  const roleName = options.role ?? 'REVIEWER';
  const status = options.status ?? 'active';

  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(appUser)
      .values({ email, name, passwordHash: 'pending', status })
      .returning({ id: appUser.id });
    const userId = inserted[0]?.id;
    if (userId === undefined) {
      throw new Error('insert app_user returned no row');
    }

    const sealed = await passwords.hashAndSeal(userId, password);
    const updated = await tx
      .update(appUser)
      .set({ passwordHash: sealed })
      .where(eq(appUser.id, userId))
      .returning();
    const user = updated[0];
    if (user === undefined) {
      throw new Error('update app_user returned no row');
    }

    const roleRows = await tx.select({ id: role.id }).from(role).where(eq(role.name, roleName));
    const roleId = roleRows[0]?.id;
    if (roleId === undefined) {
      throw new Error(`role "${roleName}" not found`);
    }
    await tx.insert(userRole).values({ userId, roleId });

    return { user, password };
  });
}
