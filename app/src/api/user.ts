import {
  PAGINATION,
  type MyReviewDto,
  type Paginated,
  type UpdateProfileBody,
  type UserDto,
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

// Self-service profile calls. Every one answers with the refreshed `{ user }` (except the
// avatar delete, which is a 204), so the caller can seed `['me']` with the result below.

export async function updateProfile(body: UpdateProfileBody): Promise<UserDto> {
  const { user } = await apiFetch<{ user: UserDto }>('/me', { method: 'PATCH', json: body });
  return user;
}

export function useUpdateProfile(): UseMutationResult<UserDto, Error, UpdateProfileBody> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateProfile,
    onSuccess: (user) => {
      queryClient.setQueryData(queryKeys.me, user);
      // The author's name is shown in every restaurant's review list and in the pinned own
      // review carried by every restaurant detail.
      void queryClient.invalidateQueries({ queryKey: queryKeys.reviewsAll });
      void queryClient.invalidateQueries({ queryKey: queryKeys.restaurantAll });
      // The user's home location drives the restaurant list's "Nearest first" order.
      void queryClient.invalidateQueries({ queryKey: queryKeys.restaurantsAll });
    },
  });
}

export async function uploadAvatar(image: File): Promise<UserDto> {
  const form = new FormData();
  form.append('image', image);
  const { user } = await apiFetch<{ user: UserDto }>('/me/avatar', { method: 'PUT', form });
  return user;
}

export function useUploadAvatar(): UseMutationResult<UserDto, Error, File> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: uploadAvatar,
    onSuccess: (user) => {
      queryClient.setQueryData(queryKeys.me, user);
      // Review lists carry the author's avatar thumbnail, and so does the pinned own review
      // in each restaurant detail.
      void queryClient.invalidateQueries({ queryKey: queryKeys.reviewsAll });
      void queryClient.invalidateQueries({ queryKey: queryKeys.restaurantAll });
    },
  });
}

export async function removeAvatar(): Promise<void> {
  await apiFetch<void>('/me/avatar', { method: 'DELETE' });
}

export function useRemoveAvatar(): UseMutationResult<void, Error, void> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: removeAvatar,
    onSuccess: () => {
      // A 204 carries no body, so clear the two URLs locally. The stored key is gone, which
      // is exactly what the next `/auth/me` would report.
      queryClient.setQueryData<UserDto | null>(queryKeys.me, (current) =>
        current === null || current === undefined
          ? current
          : { ...current, avatarUrl: null, avatarThumbnailUrl: null },
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.reviewsAll });
      void queryClient.invalidateQueries({ queryKey: queryKeys.restaurantAll });
    },
  });
}

export async function listMyReviews(
  page: number,
  signal?: AbortSignal,
): Promise<Paginated<MyReviewDto>> {
  const params = new URLSearchParams();
  params.set('page', String(page));
  params.set('pageSize', String(PAGINATION.reviews.defaultPageSize));
  return apiFetch<Paginated<MyReviewDto>>(`/me/reviews?${params.toString()}`, { signal });
}

export function useMyReviews(page: number): UseQueryResult<Paginated<MyReviewDto>, Error> {
  return useQuery({
    queryKey: queryKeys.myReviews(page),
    queryFn: ({ signal }) => listMyReviews(page, signal),
    // Keep the current page on screen while the next one loads.
    placeholderData: keepPreviousData,
  });
}
