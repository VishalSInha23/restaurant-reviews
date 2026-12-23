import { Box, IconButton, Paper, Rating, Stack, Tooltip, Typography } from '@mui/material';
import { ERROR_CODES, isWithinEditWindow, uiEditMarginMs, type ReviewDto } from '@restaurants/core';
import { useEffect, useState, type ReactElement } from 'react';
import { isApiError } from '../api/client';
import { useDeleteReview } from '../api/review';
import { ConfirmDialog } from './confirm-dialog';
import { useNotify } from './notification-provider';
import { ReviewAuthor } from './review-author';
import { ReviewForm } from './review-form';
import { DeleteIcon, EditIcon } from './icons';

export interface MyReviewCardProps {
  restaurantId: number;
  review: ReviewDto;
  // Called after the review changes so the detail (which carries `viewer.myReview`) refetches.
  onRestaurantRefetch: () => void;
}

// The viewer's own review, pinned above the list and highlighted. Edit and delete are only
// offered while the shared edit-window rule holds. `uiEditMarginMs` reserves a safety margin
// before the server deadline so the buttons are gone before a save could be rejected; a timer
// flips the rule the moment that margin is reached, without waiting for a refetch. Editing
// swaps the card for the review form; deleting asks for confirmation first. A 403 from either
// path is the server's "window closed" answer: the card closes its form/dialog, hides the
// buttons and refetches.
export function MyReviewCard({
  restaurantId,
  review,
  onRestaurantRefetch,
}: MyReviewCardProps): ReactElement {
  const notify = useNotify();
  const removeReview = useDeleteReview(restaurantId);
  const [editing, setEditing] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // Set once the server has answered 403 REVIEW_EDIT_WINDOW_CLOSED, so the buttons stay
  // hidden even if the clock and the deadline briefly disagree.
  const [windowClosed, setWindowClosed] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const marginMs = uiEditMarginMs(review.createdAt, review.editableUntil);
  const editable = !windowClosed && isWithinEditWindow(review.editableUntil, now, marginMs);

  // Flip `now` when the deadline minus the safety margin passes, so the action buttons
  // disappear before the server would reject a save.
  useEffect(() => {
    if (review.editableUntil === null) {
      return;
    }
    const deadline = new Date(review.editableUntil).getTime();
    if (!Number.isFinite(deadline)) {
      return;
    }
    const delay = deadline - uiEditMarginMs(review.createdAt, review.editableUntil) - Date.now();
    if (delay <= 0) {
      return;
    }
    const timer = setTimeout(() => setNow(Date.now()), delay);
    return () => clearTimeout(timer);
  }, [review.createdAt, review.editableUntil]);

  const handleWindowClosed = (): void => {
    notify('The edit window has closed', 'warning');
    setWindowClosed(true);
    setEditing(false);
    setConfirmOpen(false);
    onRestaurantRefetch();
  };

  if (editing) {
    return (
      <ReviewForm
        restaurantId={restaurantId}
        onRestaurantRefetch={onRestaurantRefetch}
        edit={{
          reviewId: review.id,
          rating: review.rating,
          comment: review.comment,
          onCancel: () => setEditing(false),
          onSaved: () => setEditing(false),
          onWindowClosed: handleWindowClosed,
        }}
      />
    );
  }

  const edited = new Date(review.updatedAt).getTime() > new Date(review.createdAt).getTime();

  const handleDelete = async (): Promise<void> => {
    try {
      await removeReview.mutateAsync(review.id);
      notify('Review deleted');
      onRestaurantRefetch();
    } catch (error) {
      // The window may have closed between opening the dialog and confirming.
      if (isApiError(error, 403) && error.code === ERROR_CODES.REVIEW_EDIT_WINDOW_CLOSED) {
        handleWindowClosed();
        return;
      }
      notify('Could not delete the review. Please try again.', 'error');
    } finally {
      setConfirmOpen(false);
    }
  };

  return (
    <Paper
      variant="outlined"
      sx={{ p: 2, borderColor: 'primary.main', borderWidth: 2, bgcolor: 'action.hover' }}
    >
      <Stack
        direction="row"
        spacing={1}
        sx={{ alignItems: 'center', justifyContent: 'space-between' }}
      >
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <ReviewAuthor author={review.author} size={24} />
          <Typography variant="subtitle2" color="primary">
            Your review
          </Typography>
          {edited && (
            <Typography variant="caption" color="text.secondary">
              edited
            </Typography>
          )}
        </Stack>
        {editable && (
          <Stack direction="row" spacing={0.5} sx={{ flexShrink: 0 }}>
            <Tooltip title="Edit review">
              <IconButton
                aria-label="Edit review"
                size="small"
                onClick={() => setEditing(true)}
                disabled={removeReview.isPending}
              >
                <EditIcon fontSize="small" />
              </IconButton>
            </Tooltip>
            <Tooltip title="Delete review">
              <IconButton
                aria-label="Delete review"
                size="small"
                color="error"
                onClick={() => setConfirmOpen(true)}
                disabled={removeReview.isPending}
              >
                <DeleteIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </Stack>
        )}
      </Stack>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mt: 0.5 }}>
        <Rating value={review.rating} readOnly size="small" sx={{ color: 'rating.main' }} />
        <Typography variant="caption" color="text.secondary">
          {new Date(review.createdAt).toLocaleDateString()}
        </Typography>
      </Stack>
      <Box component="p" sx={{ typography: 'body2', mt: 0.5, mb: 0, whiteSpace: 'pre-wrap' }}>
        {review.comment}
      </Box>
      <ConfirmDialog
        open={confirmOpen}
        title="Delete review"
        message="Delete your review? This cannot be undone."
        confirmLabel="Delete"
        destructive
        pending={removeReview.isPending}
        onConfirm={() => void handleDelete()}
        onClose={() => setConfirmOpen(false)}
      />
    </Paper>
  );
}
