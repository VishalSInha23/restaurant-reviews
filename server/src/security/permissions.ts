import type { PermissionKey, Role } from '@restaurants/core';
import type { Db } from '../db/client';
import { findUserAccessRows } from './repository';
import type { AuthUser } from './sessions';

export interface UserAccess {
  roles: Role[];
  permissions: PermissionKey[];
}

// Loads a user's roles and permissions (one joined query in the repository). Role and
// permission names come from the reference data migration, which stays in sync with the core
// unions.
export async function loadUserAccess(db: Db, userId: number): Promise<UserAccess> {
  const rows = await findUserAccessRows(db, userId);

  const roles = new Set<Role>();
  const permissions = new Set<PermissionKey>();
  for (const row of rows) {
    roles.add(row.roleName as Role);
    if (row.permissionKey !== null) {
      permissions.add(row.permissionKey as PermissionKey);
    }
  }

  const sortedRoles = [...roles].sort();
  const sortedPermissions = [...permissions].sort();
  return { roles: sortedRoles, permissions: sortedPermissions };
}

export function hasPermission(user: AuthUser | null, key: PermissionKey): boolean {
  return user !== null && user.permissions.includes(key);
}
