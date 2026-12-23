import { ERROR_CODES, type ListRestaurantsQuery, type UserDto } from '@restaurants/core';
import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { recordSessionEnd, type SessionEndReason } from '../lib/last-user';
import { emitSessionExpired } from '../lib/session-events';
import { isApiError } from './client';

export const queryKeys = {
  me: ['me'] as const,
  restaurants: (params: ListRestaurantsQuery) => ['restaurants', params] as const,
  restaurantsAll: ['restaurants'] as const,
  restaurant: (id: number) => ['restaurant', id] as const,
  // Every restaurant detail, as a prefix. A profile change (name or avatar) makes the author
  // shown in `viewer.myReview` stale, so they are refreshed together.
  restaurantAll: ['restaurant'] as const,
  reviews: (id: number) => ['reviews', id] as const,
  // Every restaurant's review list, as a prefix. A profile change (name or avatar) makes
  // the author shown in each of them stale, so they are refreshed together.
  reviewsAll: ['reviews'] as const,
  myRestaurants: (page: number) => ['myRestaurants', page] as const,
  myRestaurantsAll: ['myRestaurants'] as const,
  myReviews: (page: number) => ['myReviews', page] as const,
  myReviewsAll: ['myReviews'] as const,
  // The offline countries/states/cities dataset. The key prefix keeps them under the same
  // first element as the other non-session queries, so a session change clears them too.
  locationCountries: ['location', 'countries'] as const,
  locationStates: (countryCode: string | null) => ['location', 'states', countryCode] as const,
  locationCities: (countryCode: string | null, stateCode: string | null) =>
    ['location', 'cities', countryCode, stateCode] as const,
};

// Sign-in, sign-out and session expiry all go through here. `queryClient.clear()` must
// not be used: it detaches the mounted ['me'] observer, so the UI would keep showing the
// previous user. Removing every query except ['me'] and writing ['me'] does update it.
// A session that just ended also records who it belonged to and why (see lib/last-user):
// the auth guards use the reason to tell an explicit sign-out from an expiry.
export function resetSession(
  client: QueryClient,
  user: UserDto | null,
  options: { reason: SessionEndReason } = { reason: 'expired' },
): void {
  const previous = client.getQueryData<UserDto | null>(queryKeys.me);
  client.removeQueries({ predicate: (query) => query.queryKey[0] !== 'me' });
  client.setQueryData(queryKeys.me, user);
  if (user === null) {
    // Remember who the ended session belonged to, unless nobody was signed in (a second
    // expiry after ['me'] is already null must not erase the first record).
    if (previous !== null && previous !== undefined) {
      recordSessionEnd(previous.id, options.reason);
    }
  } else {
    // A sign-in: any previous record is stale.
    recordSessionEnd(null);
  }
}

export function createQueryClient(): QueryClient {
  let client: QueryClient;

  const expireSession = (): void => {
    resetSession(client, null, { reason: 'expired' });
    emitSessionExpired();
  };

  client = new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        // A 401 on the session query is the "signed out" state, not an expiry.
        if (isApiError(error, 401) && query.queryKey[0] !== 'me') {
          expireSession();
        }
      },
    }),
    mutationCache: new MutationCache({
      onError: (error) => {
        // Invalid credentials are a 401 too, but they are not an expired session.
        if (isApiError(error, 401) && error.code !== ERROR_CODES.INVALID_CREDENTIALS) {
          expireSession();
        }
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: true,
        retry: (failureCount, error) => {
          // 4xx responses are deterministic: retrying cannot help.
          if (isApiError(error) && error.status >= 400 && error.status <= 499) {
            return false;
          }
          return failureCount < 1;
        },
      },
      mutations: { retry: 0 },
    },
  });

  return client;
}
