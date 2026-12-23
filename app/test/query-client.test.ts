import type { UserDto } from '@restaurants/core';
import { QueryObserver, type QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/api/client';
import { createQueryClient, queryKeys, resetSession } from '../src/api/query-client';
import { recordSessionEnd, sessionEndReason, sessionEndedUserId } from '../src/lib/last-user';
import { subscribeSessionExpired } from '../src/lib/session-events';

const owner: UserDto = {
  id: 1,
  email: 'owner@example.com',
  name: 'Owner',
  roles: ['OWNER'],
  permissions: [
    'restaurant.read',
    'restaurant.create',
    'restaurant.update.own',
    'restaurant.delete.own',
  ],
  avatarUrl: null,
  avatarThumbnailUrl: null,
  location: null,
};

function retryPredicate(client: QueryClient): (failureCount: number, error: unknown) => boolean {
  const retry = client.getDefaultOptions().queries?.retry;
  if (typeof retry !== 'function') {
    throw new Error('expected a retry predicate');
  }
  return retry as (failureCount: number, error: unknown) => boolean;
}

const unsubscribers: Array<() => void> = [];

beforeEach(() => {
  // Clear the module-level record so tests are isolated from each other.
  recordSessionEnd(null);
});

afterEach(() => {
  for (const unsubscribe of unsubscribers.splice(0)) {
    unsubscribe();
  }
});

describe('query retry', () => {
  it('does not retry 4xx responses', () => {
    const retry = retryPredicate(createQueryClient());
    expect(retry(0, new ApiError(404, 'NOT_FOUND', 'x'))).toBe(false);
    expect(retry(0, new ApiError(400, 'VALIDATION_ERROR', 'x'))).toBe(false);
  });

  it('retries at most once for 5xx responses and network errors', () => {
    const retry = retryPredicate(createQueryClient());
    expect(retry(0, new ApiError(500, 'INTERNAL_ERROR', 'x'))).toBe(true);
    expect(retry(1, new ApiError(500, 'INTERNAL_ERROR', 'x'))).toBe(false);
    expect(retry(0, new ApiError(0, 'NETWORK_ERROR', 'x'))).toBe(true);
    expect(retry(1, new ApiError(0, 'NETWORK_ERROR', 'x'))).toBe(false);
  });
});

describe('session expiry', () => {
  it('removes other queries and sets me to null on a 401 outside me', async () => {
    const client = createQueryClient();
    client.setQueryData(queryKeys.me, owner);
    client.setQueryData(queryKeys.myRestaurants(1), { items: [] });

    const listener = vi.fn();
    unsubscribers.push(subscribeSessionExpired(listener));

    const failure = client.fetchQuery({
      queryKey: queryKeys.restaurant(2),
      queryFn: () => Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'x')),
      retry: false,
    });
    await expect(failure).rejects.toBeInstanceOf(ApiError);

    expect(listener).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(queryKeys.me)).toBeNull();
    expect(client.getQueryData(queryKeys.myRestaurants(1))).toBeUndefined();
  });

  it('does not emit on a 401 from me', async () => {
    const client = createQueryClient();
    const listener = vi.fn();
    unsubscribers.push(subscribeSessionExpired(listener));

    const failure = client.fetchQuery({
      queryKey: queryKeys.me,
      queryFn: () => Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'x')),
      retry: false,
    });
    await expect(failure).rejects.toBeInstanceOf(ApiError);

    expect(listener).not.toHaveBeenCalled();
  });

  it('resetSession notifies a mounted me observer with the new value', async () => {
    const client = createQueryClient();
    const observer = new QueryObserver<UserDto | null>(client, {
      queryKey: queryKeys.me,
      queryFn: () => Promise.resolve(owner),
    });

    const values: Array<UserDto | null | undefined> = [];
    unsubscribers.push(
      observer.subscribe((result) => {
        values.push(result.data);
      }),
    );

    await vi.waitFor(() => {
      expect(observer.getCurrentResult().data).toEqual(owner);
    });

    resetSession(client, null);

    expect(observer.getCurrentResult().data).toBeNull();
    expect(values.at(-1)).toBeNull();
  });
});

describe('end-of-session record', () => {
  it('survives repeated reads and is cleared by a sign-in', () => {
    const client = createQueryClient();
    client.setQueryData(queryKeys.me, owner);

    resetSession(client, null); // sign-out or expiry
    // Reading during render must be pure: StrictMode renders twice before the redirect.
    expect(sessionEndedUserId()).toBe(owner.id);
    expect(sessionEndedUserId()).toBe(owner.id);

    resetSession(client, owner); // the same user signs back in
    expect(sessionEndedUserId()).toBeNull();
  });

  it('a second expiry with nobody signed in does not erase the record', () => {
    const client = createQueryClient();
    client.setQueryData(queryKeys.me, owner);

    resetSession(client, null);
    resetSession(client, null); // e.g. several queries fail with 401 at the same time

    expect(sessionEndedUserId()).toBe(owner.id);
  });

  it('records nothing when no user was signed in', () => {
    const client = createQueryClient();

    resetSession(client, null);

    expect(sessionEndedUserId()).toBeNull();
    expect(sessionEndReason()).toBeNull();
  });

  it('records why the session ended and defaults to expired', () => {
    const client = createQueryClient();
    client.setQueryData(queryKeys.me, owner);

    resetSession(client, null);
    expect(sessionEndReason()).toBe('expired');

    resetSession(client, owner);
    expect(sessionEndReason()).toBeNull();

    resetSession(client, null, { reason: 'signout' });
    expect(sessionEndedUserId()).toBe(owner.id);
    expect(sessionEndReason()).toBe('signout');
  });
});
