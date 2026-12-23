import {
  PAGINATION,
  type ListRestaurantsQuery,
  type Paginated,
  type RestaurantDetailDto,
  type RestaurantSummaryDto,
} from '@restaurants/core';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import { apiFetch } from './client';
import { queryKeys } from './query-client';

// Builds the query string from the parsed query. `cuisine` and `minRating` are optional
// and simply left out when unset so the URL has no empty values.
function toQueryString(query: ListRestaurantsQuery): string {
  const params = new URLSearchParams();
  if (query.cuisine !== undefined) {
    params.set('cuisine', query.cuisine);
  }
  if (query.minRating !== undefined) {
    params.set('minRating', String(query.minRating));
  }
  params.set('sort', query.sort);
  params.set('page', String(query.page));
  params.set('pageSize', String(query.pageSize));
  return params.toString();
}

// The server serializes responses with the same core schemas, so the client trusts the
// typed payload (a parse failure here would surface as a raw ZodError instead of an
// ApiError). Every API call follows this one response-handling rule.
export async function listRestaurants(
  query: ListRestaurantsQuery,
  signal?: AbortSignal,
): Promise<Paginated<RestaurantSummaryDto>> {
  return apiFetch<Paginated<RestaurantSummaryDto>>(`/restaurants?${toQueryString(query)}`, {
    signal,
  });
}

export function useRestaurants(
  query: ListRestaurantsQuery,
): UseQueryResult<Paginated<RestaurantSummaryDto>, Error> {
  return useQuery({
    queryKey: queryKeys.restaurants(query),
    queryFn: ({ signal }) => listRestaurants(query, signal),
    // Keep the current page on screen while the next one loads.
    placeholderData: keepPreviousData,
  });
}

// The owner dashboard's own-restaurants list. Same shape as the browse list, but the
// server scopes it to the signed-in owner.
export async function listMyRestaurants(
  page: number,
  signal?: AbortSignal,
): Promise<Paginated<RestaurantSummaryDto>> {
  const params = new URLSearchParams();
  params.set('page', String(page));
  params.set('pageSize', String(PAGINATION.restaurants.defaultPageSize));
  return apiFetch<Paginated<RestaurantSummaryDto>>(`/me/restaurants?${params.toString()}`, {
    signal,
  });
}

export function useMyRestaurants(
  page: number,
): UseQueryResult<Paginated<RestaurantSummaryDto>, Error> {
  return useQuery({
    queryKey: queryKeys.myRestaurants(page),
    queryFn: ({ signal }) => listMyRestaurants(page, signal),
    // Keep the current page on screen while the next one loads.
    placeholderData: keepPreviousData,
  });
}

export async function getRestaurant(
  id: number,
  signal?: AbortSignal,
): Promise<RestaurantDetailDto> {
  return apiFetch<RestaurantDetailDto>(`/restaurants/${id}`, { signal });
}

// `enabled` guards the id: the detail page only renders with a parsed id, but a stale id
// must not produce a request.
export function useRestaurant(id: number): UseQueryResult<RestaurantDetailDto, Error> {
  return useQuery({
    queryKey: queryKeys.restaurant(id),
    queryFn: ({ signal }) => getRestaurant(id, signal),
    enabled: Number.isInteger(id) && id > 0,
  });
}

export async function deleteRestaurant(id: number): Promise<void> {
  await apiFetch<void>(`/restaurants/${id}`, { method: 'DELETE' });
}

export function useDeleteRestaurant(): UseMutationResult<void, Error, number> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteRestaurant,
    onSuccess: (_data, id) => {
      // The restaurant and its reviews are gone: remove their cached copies and let the
      // browse and dashboard lists refetch.
      queryClient.removeQueries({ queryKey: queryKeys.restaurant(id) });
      queryClient.removeQueries({ queryKey: queryKeys.reviews(id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.restaurantsAll });
      void queryClient.invalidateQueries({ queryKey: queryKeys.myRestaurantsAll });
    },
  });
}

// Multipart bodies are built by `lib/restaurant-form-data`; the API layer only sends them.
export async function createRestaurant(form: FormData): Promise<RestaurantDetailDto> {
  return apiFetch<RestaurantDetailDto>('/restaurants', { method: 'POST', form });
}

export function useCreateRestaurant(): UseMutationResult<RestaurantDetailDto, Error, FormData> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createRestaurant,
    onSuccess: () => {
      // A new restaurant appears in the browse list and the owner's dashboard.
      void queryClient.invalidateQueries({ queryKey: queryKeys.myRestaurantsAll });
      void queryClient.invalidateQueries({ queryKey: queryKeys.restaurantsAll });
    },
  });
}

export async function updateRestaurant(id: number, form: FormData): Promise<RestaurantDetailDto> {
  return apiFetch<RestaurantDetailDto>(`/restaurants/${id}`, { method: 'PATCH', form });
}

export interface UpdateRestaurantVariables {
  id: number;
  form: FormData;
}

// The id is a mutation variable rather than a hook argument: the form only knows the id in
// edit mode, so binding it at hook time would need a fake id for create.
export function useUpdateRestaurant(): UseMutationResult<
  RestaurantDetailDto,
  Error,
  UpdateRestaurantVariables
> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, form }) => updateRestaurant(id, form),
    onSuccess: (detail, { id }) => {
      // The response is the fresh detail: seed the cache with it so the detail page and
      // its edit form see the change immediately, then refresh the lists.
      queryClient.setQueryData(queryKeys.restaurant(id), detail);
      void queryClient.invalidateQueries({ queryKey: queryKeys.myRestaurantsAll });
      void queryClient.invalidateQueries({ queryKey: queryKeys.restaurantsAll });
    },
  });
}
