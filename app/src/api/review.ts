import {
  PAGINATION,
  type CreateReviewBody,
  type Paginated,
  type ReviewDto,
  type UpdateReviewBody,
} from '@restaurants/core';
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
  type UseInfiniteQueryResult,
  type UseMutationResult,
} from '@tanstack/react-query';
import { apiFetch } from './client';
import { queryKeys } from './query-client';

function toQueryString(page: number): string {
  const params = new URLSearchParams();
  params.set('page', String(page));
  params.set('pageSize', String(PAGINATION.reviews.defaultPageSize));
  return params.toString();
}

export async function listReviews(
  restaurantId: number,
  page: number,
  signal?: AbortSignal,
): Promise<Paginated<ReviewDto>> {
  return apiFetch<Paginated<ReviewDto>>(
    `/restaurants/${restaurantId}/reviews?${toQueryString(page)}`,
    { signal },
  );
}

export function useReviews(
  restaurantId: number,
): UseInfiniteQueryResult<InfiniteData<Paginated<ReviewDto>, number>, Error> {
  return useInfiniteQuery({
    queryKey: queryKeys.reviews(restaurantId),
    queryFn: ({ pageParam, signal }) => listReviews(restaurantId, pageParam, signal),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    enabled: Number.isInteger(restaurantId) && restaurantId > 0,
  });
}

export async function createReview(
  restaurantId: number,
  body: CreateReviewBody,
): Promise<ReviewDto> {
  return apiFetch<ReviewDto>(`/restaurants/${restaurantId}/reviews`, {
    method: 'POST',
    json: body,
  });
}

export function useCreateReview(
  restaurantId: number,
): UseMutationResult<ReviewDto, Error, CreateReviewBody> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateReviewBody) => createReview(restaurantId, body),
    onSuccess: () => {
      // A new review changes the restaurant's rating and count and its position in the
      // browse list, so the detail, the reviews and every list are refreshed.
      invalidateAfterReviewChange(queryClient, restaurantId);
    },
  });
}

export async function updateReview(
  restaurantId: number,
  reviewId: number,
  body: UpdateReviewBody,
): Promise<ReviewDto> {
  return apiFetch<ReviewDto>(`/restaurants/${restaurantId}/reviews/${reviewId}`, {
    method: 'PATCH',
    json: body,
  });
}

export interface UpdateReviewVariables {
  reviewId: number;
  body: UpdateReviewBody;
}

export function useUpdateReview(
  restaurantId: number,
): UseMutationResult<ReviewDto, Error, UpdateReviewVariables> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ reviewId, body }) => updateReview(restaurantId, reviewId, body),
    onSuccess: () => {
      invalidateAfterReviewChange(queryClient, restaurantId);
    },
  });
}

export async function deleteReview(restaurantId: number, reviewId: number): Promise<void> {
  await apiFetch<void>(`/restaurants/${restaurantId}/reviews/${reviewId}`, { method: 'DELETE' });
}

export function useDeleteReview(restaurantId: number): UseMutationResult<void, Error, number> {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (reviewId: number) => deleteReview(restaurantId, reviewId),
    onSuccess: () => {
      invalidateAfterReviewChange(queryClient, restaurantId);
    },
  });
}

// Any change to a review moves the restaurant's aggregate, so the detail (which carries
// `viewer.myReview`), the reviews list and every browse list are refreshed. The caller's own
// profile list is refreshed too, since it lists exactly these reviews.
function invalidateAfterReviewChange(queryClient: QueryClient, restaurantId: number): void {
  void queryClient.invalidateQueries({ queryKey: queryKeys.restaurant(restaurantId) });
  void queryClient.invalidateQueries({ queryKey: queryKeys.reviews(restaurantId) });
  void queryClient.invalidateQueries({ queryKey: queryKeys.restaurantsAll });
  void queryClient.invalidateQueries({ queryKey: queryKeys.myReviewsAll });
}
