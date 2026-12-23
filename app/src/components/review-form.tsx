import { zodResolver } from '@hookform/resolvers/zod';
import { ERROR_CODES, createReviewBodySchema, LIMITS } from '@restaurants/core';
import {
  Alert,
  Box,
  Button,
  FormHelperText,
  Rating,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useState, type ReactElement } from 'react';
import { Controller, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { isApiError } from '../api/client';
import { useCreateReview, useUpdateReview } from '../api/review';
import { applyServerErrors } from '../lib/form-errors';
import { useNotify } from './notification-provider';

type ReviewFormInput = z.input<typeof createReviewBodySchema>;
type ReviewFormOutput = z.output<typeof createReviewBodySchema>;

// Edit-mode wiring. When present the form saves the existing review; otherwise it posts a
// new one. `onWindowClosed` is called when the server rejects the save with 403
// REVIEW_EDIT_WINDOW_CLOSED: the owner (the pinned card) closes the form and refetches.
export interface ReviewFormEdit {
  reviewId: number;
  rating: number;
  comment: string;
  onCancel: () => void;
  onSaved: () => void;
  onWindowClosed: () => void;
}

export interface ReviewFormProps {
  restaurantId: number;
  // Called when submitting reveals the restaurant changed underneath (already reviewed,
  // or deleted): the page refetches so the form disappears or switches to not-found.
  onRestaurantRefetch: () => void;
  edit?: ReviewFormEdit;
}

// Review form for eligible reviewers and for editing an existing review. Whole-star rating
// via the MUI Rating through a Controller; an unselected rating is sent as undefined so the
// schema reports "Rating must be between 1 and 5".
export function ReviewForm({
  restaurantId,
  onRestaurantRefetch,
  edit,
}: ReviewFormProps): ReactElement {
  const createReview = useCreateReview(restaurantId);
  const updateReview = useUpdateReview(restaurantId);
  const notify = useNotify();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    control,
    register,
    handleSubmit,
    reset,
    setError,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<ReviewFormInput, unknown, ReviewFormOutput>({
    resolver: zodResolver(createReviewBodySchema),
    defaultValues: { rating: edit?.rating, comment: edit?.comment ?? '' },
  });

  const commentLength = watch('comment').length;

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);

    if (edit !== undefined) {
      try {
        await updateReview.mutateAsync({ reviewId: edit.reviewId, body: values });
        notify('Review updated');
        edit.onSaved();
      } catch (error) {
        // The window may have closed between opening the form and saving. The card owns the
        // "edit window closed" notice and refetch so both entry points behave the same.
        if (isApiError(error, 403) && error.code === ERROR_CODES.REVIEW_EDIT_WINDOW_CLOSED) {
          edit.onWindowClosed();
          return;
        }
        if (isApiError(error, 404)) {
          notify('This review no longer exists');
          onRestaurantRefetch();
          return;
        }
        setFormError(applyServerErrors(error, setError, ['rating', 'comment']));
      }
      return;
    }

    try {
      await createReview.mutateAsync(values);
      reset();
      notify('Review posted');
    } catch (error) {
      // The restaurant changed underneath the form: the page refetches so the form
      // disappears (hasReviewed) or the page switches to its not-found state.
      if (isApiError(error, 409)) {
        notify('You have already reviewed this restaurant');
        onRestaurantRefetch();
        return;
      }
      if (isApiError(error, 404)) {
        notify('This restaurant no longer exists');
        onRestaurantRefetch();
        return;
      }
      setFormError(applyServerErrors(error, setError, ['rating', 'comment']));
    }
  });

  const pending = isSubmitting || createReview.isPending || updateReview.isPending;
  const editing = edit !== undefined;

  return (
    <form onSubmit={onSubmit} noValidate>
      <Stack spacing={1.5}>
        {formError !== null && <Alert severity="error">{formError}</Alert>}
        <Box>
          <Typography component="legend" variant="body2" color="text.secondary" gutterBottom>
            Rating
          </Typography>
          <Controller
            control={control}
            name="rating"
            render={({ field, fieldState }) => (
              <>
                <Rating
                  name={field.name}
                  value={field.value ?? null}
                  onChange={(_, value) => field.onChange(value ?? undefined)}
                  onBlur={field.onBlur}
                />
                {fieldState.error !== undefined && (
                  <FormHelperText error>{fieldState.error.message}</FormHelperText>
                )}
              </>
            )}
          />
        </Box>
        <TextField
          label="Comment"
          multiline
          minRows={3}
          error={errors.comment !== undefined}
          helperText={
            errors.comment !== undefined
              ? errors.comment.message
              : `${commentLength} / ${LIMITS.commentMax}`
          }
          {...register('comment')}
        />
        <Stack direction="row" spacing={1} sx={{ alignSelf: 'flex-start' }}>
          <Button type="submit" variant="contained" disabled={pending}>
            {editing ? (pending ? 'Saving…' : 'Save') : pending ? 'Posting…' : 'Post review'}
          </Button>
          {edit !== undefined && (
            <Button type="button" onClick={edit.onCancel} disabled={pending}>
              Cancel
            </Button>
          )}
        </Stack>
      </Stack>
    </form>
  );
}
