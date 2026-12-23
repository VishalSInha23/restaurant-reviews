import type { PermissionKey, UserDto } from '@restaurants/core';
import { useQuery } from '@tanstack/react-query';
import { fetchMe } from '../api/auth';
import { queryKeys } from '../api/query-client';

export type Can = (permission: PermissionKey) => boolean;

export interface CurrentUserResult {
  user: UserDto | null;
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
  can: Can;
}

// The session query drives every guard. It never goes stale (Infinity) and never retries,
// because a 401 is answered by fetchMe with null rather than an error. A real failure
// (network or 5xx) surfaces as `isError` so a fresh load can offer a Retry instead of
// being treated as signed out.
export function useCurrentUser(): CurrentUserResult {
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: queryKeys.me,
    queryFn: fetchMe,
    staleTime: Infinity,
    retry: false,
  });

  const user = data ?? null;
  return {
    user,
    isLoading: isPending,
    isError,
    refetch: () => void refetch(),
    can: (permission) => user?.permissions.includes(permission) ?? false,
  };
}

export interface AuthenticatedUserResult {
  user: UserDto;
  can: Can;
}

// For components rendered under <RequireAuth>. Throws rather than returning null so pages
// do not need a non-null assertion on the user.
export function useAuthenticatedUser(): AuthenticatedUserResult {
  const { user, can } = useCurrentUser();
  if (user === null) {
    throw new Error('useAuthenticatedUser requires a signed-in user (render under <RequireAuth>)');
  }
  return { user, can };
}
