import { zodResolver } from '@hookform/resolvers/zod';
import {
  Avatar,
  Button,
  Card,
  CardContent,
  Divider,
  IconButton,
  Link as MuiLink,
  Pagination,
  Rating,
  Skeleton,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import {
  IMAGE,
  PERMISSIONS,
  ROLE_LABELS,
  pageField,
  updateProfileBodySchema,
  type LocationInput,
  type MyReviewDto,
} from '@restaurants/core';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ReactElement,
} from 'react';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router';
import type { z } from 'zod';
import { isApiError } from '../api/client';
import { useMyReviews, useRemoveAvatar, useUpdateProfile, useUploadAvatar } from '../api/user';
import { useAuthenticatedUser, useCurrentUser } from '../auth/use-current-user';
import { ConfirmDialog } from '../components/confirm-dialog';
import { LocationPicker } from '../components/location-picker';
import { useNotify } from '../components/notification-provider';
import { EmptyState, ErrorState, RefreshWarning } from '../components/page-state';
import { RestaurantImage } from '../components/restaurant-image';
import { applyServerErrors } from '../lib/form-errors';
import { checkImageFile } from '../lib/restaurant-form-data';
import { usePageTitle } from '../lib/use-page-title';
import { DeleteIcon, PhotoIcon, ProfileIcon } from '../components/icons';

const REVIEW_SKELETON_ROWS = 2;
const ACCEPT = 'image/jpeg,image/png,image/webp';

type ProfileFormInput = z.input<typeof updateProfileBodySchema>;
type ProfileFormOutput = z.output<typeof updateProfileBodySchema>;

// The avatar with its upload/remove controls. The chosen file is checked locally, shown as an
// object URL while the request is in flight, then replaced by the URL the server returns (the
// upload mutation seeds `['me']`). A rejected image is reported on the control, never as a
// page error.
function AvatarSection(): ReactElement {
  const { user } = useAuthenticatedUser();
  const notify = useNotify();
  const uploadAvatar = useUploadAvatar();
  const removeAvatar = useRemoveAvatar();
  const inputRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    if (previewUrl === null) {
      return;
    }
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const pending = uploadAvatar.isPending || removeAvatar.isPending;

  const handleChange = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0] ?? null;
    // Reset the input so picking the same file again still fires a change event.
    event.target.value = '';
    if (file === null) {
      return;
    }
    const problem = checkImageFile(file);
    if (problem !== null) {
      setError(problem);
      return;
    }
    setError(null);
    setPreviewUrl(URL.createObjectURL(file));
    try {
      await uploadAvatar.mutateAsync(file);
      notify('Photo updated');
    } catch (uploadError) {
      // 413 is the multipart size limit; the server reports a bad image on field `image`.
      if (isApiError(uploadError, 413)) {
        setError('Image must be 5 MB or smaller');
      } else if (isApiError(uploadError) && uploadError.fields?.image !== undefined) {
        setError(uploadError.fields.image);
      } else {
        notify('Could not update the photo. Please try again.', 'error');
      }
    } finally {
      setPreviewUrl(null);
    }
  };

  const handleRemove = async (): Promise<void> => {
    setError(null);
    try {
      await removeAvatar.mutateAsync();
      notify('Photo removed');
    } catch {
      notify('Could not remove the photo. Please try again.', 'error');
    } finally {
      setConfirmOpen(false);
    }
  };

  const src = previewUrl ?? user.avatarUrl;
  const avatarLabel = user.avatarUrl !== null ? 'Change photo' : 'Upload photo';

  return (
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      spacing={2}
      sx={{ alignItems: { sm: 'center' } }}
    >
      <Avatar
        src={src ?? undefined}
        alt={user.name}
        sx={{ width: 96, height: 96, fontSize: '2.5rem' }}
      >
        {user.name !== '' ? user.name.charAt(0).toUpperCase() : <ProfileIcon />}
      </Avatar>
      <Stack spacing={1} sx={{ alignItems: 'flex-start' }}>
        <Stack direction="row" spacing={0.5}>
          <Tooltip title={avatarLabel}>
            <IconButton
              aria-label={avatarLabel}
              disabled={pending}
              onClick={() => inputRef.current?.click()}
            >
              <PhotoIcon />
            </IconButton>
          </Tooltip>
          {user.avatarUrl !== null && (
            <Tooltip title="Remove photo">
              <IconButton
                aria-label="Remove photo"
                color="error"
                disabled={pending}
                onClick={() => setConfirmOpen(true)}
              >
                <DeleteIcon />
              </IconButton>
            </Tooltip>
          )}
        </Stack>
        <Typography variant="caption" color="text.secondary">
          JPEG, PNG or WebP, up to {IMAGE.maxBytes / (1024 * 1024)} MB.
        </Typography>
        {error !== null && (
          <Typography variant="caption" color="error">
            {error}
          </Typography>
        )}
      </Stack>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        hidden
        onChange={(event) => void handleChange(event)}
      />
      <ConfirmDialog
        open={confirmOpen}
        title="Remove photo?"
        message="Your profile photo will be removed."
        confirmLabel="Remove"
        destructive
        pending={removeAvatar.isPending}
        onConfirm={() => void handleRemove()}
        onClose={() => setConfirmOpen(false)}
      />
    </Stack>
  );
}

// Email and role are read-only; only the name can be edited.
function ProfileDetails(): ReactElement {
  const { user } = useAuthenticatedUser();
  const notify = useNotify();
  const updateProfile = useUpdateProfile();

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<ProfileFormInput, unknown, ProfileFormOutput>({
    resolver: zodResolver(updateProfileBodySchema),
    defaultValues: { name: user.name },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const updated = await updateProfile.mutateAsync(values);
      // The server trims the name, so reset to what it actually stored.
      reset({ name: updated.name });
      notify('Profile updated');
    } catch (error) {
      const message = applyServerErrors(error, setError, ['name']);
      if (message !== null) {
        notify(message, 'error');
      }
    }
  });

  const pending = isSubmitting || updateProfile.isPending;

  return (
    <Stack spacing={2}>
      <Typography variant="body1">
        <strong>Email:</strong> {user.email}
      </Typography>
      <Typography variant="body1">
        <strong>Role:</strong> {user.roles.map((role) => ROLE_LABELS[role]).join(', ')}
      </Typography>
      <form onSubmit={onSubmit} noValidate>
        <Stack spacing={1.5} sx={{ maxWidth: 400 }}>
          <TextField
            label="Name"
            required
            error={errors.name !== undefined}
            helperText={errors.name?.message}
            {...register('name')}
          />
          <Button
            type="submit"
            variant="contained"
            disabled={pending || !isDirty}
            sx={{ alignSelf: 'flex-start' }}
          >
            {pending ? 'Saving…' : 'Save'}
          </Button>
        </Stack>
      </form>
    </Stack>
  );
}

// The user's home location: the three-level picker plus Save/Remove. "Nearest first" on
// the restaurants page sorts by distance from here. The saved location comes back in the
// session user, and the picker is remounted when it changes so its once-initialised local
// state always mirrors what is stored.
function LocationSection(): ReactElement {
  const { user } = useAuthenticatedUser();
  const notify = useNotify();
  const updateProfile = useUpdateProfile();
  const [picked, setPicked] = useState<LocationInput | null>(null);
  const [error, setError] = useState<string | null>(null);

  const location = user.location;
  // A key derived from the stored identifiers: a save or remove changes it, which
  // remounts the picker with the new value instead of keeping stale internal state.
  const pickerKey =
    location === null ? 'none' : `${location.countryCode}/${location.stateCode}/${location.cityId}`;
  const pickerValue: LocationInput | null =
    location === null
      ? null
      : {
          countryCode: location.countryCode,
          stateCode: location.stateCode,
          cityId: location.cityId,
        };
  const storedNames =
    location === null
      ? null
      : { country: location.country, state: location.state, city: location.city };

  // Nothing to save until the picker reported a (possibly different) complete location.
  const unchanged =
    picked !== null &&
    location !== null &&
    picked.countryCode === location.countryCode &&
    picked.stateCode === location.stateCode &&
    picked.cityId === location.cityId;
  const saveDisabled = updateProfile.isPending || picked === null || unchanged;

  const handleChange = (value: LocationInput | null): void => {
    setError(null);
    setPicked(value);
  };

  const save = async (): Promise<void> => {
    if (picked === null) {
      return;
    }
    setError(null);
    try {
      await updateProfile.mutateAsync({ location: picked });
      setPicked(null);
      notify('Location saved');
    } catch (saveError) {
      // Resolving the identifiers can fail on the server; the message goes under the picker.
      const message = isApiError(saveError)
        ? (saveError.fields?.countryCode ??
          saveError.fields?.stateCode ??
          saveError.fields?.cityId ??
          saveError.message)
        : 'Could not save your location. Please try again.';
      setError(message);
    }
  };

  const remove = async (): Promise<void> => {
    setError(null);
    try {
      await updateProfile.mutateAsync({ location: null });
      setPicked(null);
      notify('Location removed');
    } catch {
      notify('Could not remove your location. Please try again.', 'error');
    }
  };

  return (
    <Stack spacing={2}>
      <Typography variant="h5" component="h2">
        Your location
      </Typography>
      <Typography variant="body2" color="text.secondary">
        Pick the city you are based in. “Nearest first” on the Restaurants page sorts the list by
        distance from here.
      </Typography>
      <LocationPicker
        key={pickerKey}
        value={pickerValue}
        storedNames={storedNames}
        onChange={handleChange}
        error={error ?? undefined}
      />
      <Stack direction="row" spacing={1}>
        <Button
          variant="contained"
          disabled={saveDisabled}
          sx={{ alignSelf: 'flex-start' }}
          onClick={() => void save()}
        >
          {updateProfile.isPending ? 'Saving…' : 'Save location'}
        </Button>
        {location !== null && (
          <Tooltip title="Remove location">
            <IconButton
              aria-label="Remove location"
              color="error"
              disabled={updateProfile.isPending}
              onClick={() => void remove()}
            >
              <DeleteIcon />
            </IconButton>
          </Tooltip>
        )}
      </Stack>
    </Stack>
  );
}

// One entry of the caller's own reviews: the restaurant it belongs to and the review itself.
function MyReviewSummary({ review }: { review: MyReviewDto }): ReactElement {
  return (
    <Card variant="outlined">
      <CardContent>
        <Stack direction="row" spacing={2}>
          <RestaurantImage
            url={review.restaurant.thumbnailUrl}
            alt={review.restaurant.title}
            sx={{
              width: 88,
              height: 66,
              objectFit: 'cover',
              borderRadius: 1,
              flexShrink: 0,
            }}
          />
          <Stack spacing={0.5} sx={{ flexGrow: 1, minWidth: 0 }}>
            <Typography variant="h6" component="h3" noWrap>
              <MuiLink
                component={Link}
                to={`/restaurants/${review.restaurant.id}`}
                underline="hover"
                color="inherit"
              >
                {review.restaurant.title}
              </MuiLink>
            </Typography>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <Rating value={review.rating} readOnly size="small" sx={{ color: 'rating.main' }} />
              <Typography variant="caption" color="text.secondary">
                {new Date(review.createdAt).toLocaleDateString()}
              </Typography>
            </Stack>
            <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
              {review.comment}
            </Typography>
          </Stack>
        </Stack>
      </CardContent>
    </Card>
  );
}

// Reused to read the `page` search param: anything invalid falls back to page 1.
const pageSchema = pageField();

function MyReviewsSection(): ReactElement {
  const [searchParams, setSearchParams] = useSearchParams();
  const parsedPage = pageSchema.safeParse(searchParams.get('page'));
  const page = parsedPage.success ? parsedPage.data : 1;
  const { data, isPending, isError, error, refetch } = useMyReviews(page);

  const goToPage = useCallback(
    (next: number) => {
      const params = new URLSearchParams(searchParams);
      if (next <= 1) {
        params.delete('page');
      } else {
        params.set('page', String(next));
      }
      setSearchParams(params, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  // Removing the last item of a page leaves it past the end: fall back to page 1.
  useEffect(() => {
    if (data !== undefined && data.total > 0 && data.items.length === 0 && page > 1) {
      goToPage(1);
    }
  }, [data, page, goToPage]);

  const items = data?.items ?? [];
  const totalPages = data?.totalPages ?? 0;

  let content: ReactElement;
  if (isPending) {
    content = (
      <Stack spacing={2}>
        {Array.from({ length: REVIEW_SKELETON_ROWS }, (_, index) => (
          <Skeleton key={index} variant="rounded" height={96} />
        ))}
      </Stack>
    );
  } else if (isError && data === undefined) {
    content = (
      <ErrorState
        message={error?.message ?? 'Something went wrong'}
        onRetry={() => void refetch()}
      />
    );
  } else if (items.length === 0) {
    content = (
      <EmptyState
        title="You have not written any reviews yet"
        action={
          <Button component={Link} to="/restaurants" variant="contained">
            Browse restaurants
          </Button>
        }
      />
    );
  } else {
    content = (
      <Stack spacing={3}>
        <Stack spacing={2}>
          {items.map((review) => (
            <MyReviewSummary key={review.id} review={review} />
          ))}
        </Stack>
        {totalPages > 1 && (
          <Pagination
            count={totalPages}
            page={page}
            onChange={(_, next) => {
              goToPage(next);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            sx={{ alignSelf: 'center' }}
          />
        )}
      </Stack>
    );
  }

  return (
    <Stack spacing={2}>
      <Typography variant="h5" component="h2">
        Your reviews
      </Typography>
      {/* A failed refetch keeps the cached page on screen; warn instead of replacing it. */}
      {isError && data !== undefined && <RefreshWarning onRetry={() => void refetch()} />}
      {content}
    </Stack>
  );
}

// The profile page: avatar, account details with an editable name, and the caller's reviews.
// Owners cannot write reviews, so they get a link to their dashboard instead of the reviews
// section (whose empty state would otherwise point them at browsing restaurants).
export function ProfilePage(): ReactElement {
  const { can } = useCurrentUser();

  usePageTitle('Your profile');

  return (
    <Stack spacing={4} sx={{ maxWidth: 720 }}>
      <Typography variant="h4" component="h1">
        Your profile
      </Typography>
      <AvatarSection />
      <Divider />
      <ProfileDetails />
      <Divider />
      <LocationSection />
      <Divider />
      {can(PERMISSIONS.REVIEW_CREATE) ? (
        <MyReviewsSection />
      ) : (
        <MuiLink component={Link} to="/owner/restaurants" variant="body1" underline="hover">
          My restaurants
        </MuiLink>
      )}
    </Stack>
  );
}
