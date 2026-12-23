import type { PermissionKey } from '@restaurants/core';
import type { ReactElement } from 'react';
import { Outlet } from 'react-router';
import { useCurrentUser } from './use-current-user';
import { NotFoundPage } from '../pages/not-found';

export interface RequirePermissionProps {
  permission: PermissionKey;
}

// Renders NotFound rather than a "forbidden" page: the spec does not reveal that a page
// exists to users who cannot open it.
export function RequirePermission({ permission }: RequirePermissionProps): ReactElement {
  const { can } = useCurrentUser();

  if (!can(permission)) {
    return <NotFoundPage />;
  }
  return <Outlet />;
}
