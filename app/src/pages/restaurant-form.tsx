import { zodResolver } from '@hookform/resolvers/zod';
import { CUISINES, CUISINE_LABELS, LIMITS, idParamSchema, type Cuisine } from '@restaurants/core';
import {
  Alert,
  Box,
  Button,
  FormControl,
  FormHelperText,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useRef, useState, type ReactElement } from 'react';
import { Controller, useForm, type FieldErrors } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router';
import type { z } from 'zod';
import { ApiError, isApiError } from '../api/client';
import { useCreateRestaurant, useRestaurant, useUpdateRestaurant } from '../api/restaurant';
import { ImageInput } from '../components/image-input';
import { LocationPicker, type StoredLocationNames } from '../components/location-picker';
import { useNotify } from '../components/notification-provider';
import { ErrorState, LoadingState } from '../components/page-state';
import { applyServerErrors } from '../lib/form-errors';
import {
  buildCreateFormData,
  buildUpdateFormData,
  restaurantFormSchema,
} from '../lib/restaurant-form-data';
import { usePageTitle } from '../lib/use-page-title';
import { NotFoundPage } from './not-found';

// The form is typed with the edit schema (which allows a null location) so a legacy
// location-less restaurant can be edited. Create mode uses the same schema plus a guard that
// rejects the null branch with the same "Choose a location" the core object-level error
// produces, so creating still requires a resolved location.
const createFormSchema = restaurantFormSchema.refine((values) => values.location !== null, {
  path: ['location'],
  message: 'Choose a location',
});

type FormInput = z.input<typeof restaurantFormSchema>;
type FormOutput = z.output<typeof restaurantFormSchema>;

// Text fields React Hook Form owns; `image` lives in component state instead, and the
// location is a single picker-driven value whose server errors are shown under the picker
// (not as form fields).
const KNOWN_FIELDS = ['title', 'description', 'cuisine', 'address'] as const;
const DASHBOARD_PATH = '/owner/restaurants';

// Create starts with empty text fields and no cuisine so the Select shows its placeholder
// and the schema reports "Choose a cuisine" if it is left untouched. The empty location
// placeholder makes the picker start empty and fail validation ("Choose a country") if no
// location is picked.
const CREATE_DEFAULTS: Partial<FormInput> = {
  title: '',
  description: '',
  address: '',
  location: { countryCode: '', stateCode: null, cityId: null },
};

interface RestaurantFormProps {
  mode: 'create' | 'edit';
  // Edit only: the id the PATCH targets. Absent for create.
  restaurantId?: number;
  defaultValues: Partial<FormInput>;
  // Edit only: the current image, shown until a replacement file is chosen.
  currentImageUrl?: string | null;
  // Edit only: the stored location's display names, so the picker can label the current
  // selection while the dataset options load.
  storedLocation?: StoredLocationNames | null;
  // Edit only: called when a save reveals the restaurant is gone (404).
  onNotFound?: () => void;
}

// The shared create/edit form. React Hook Form owns the text fields plus the location
// (validated with `restaurantCreateFieldsSchema` in both modes); the image is kept in
// component state and handed to the pure FormData builders on submit.
function RestaurantForm({
  mode,
  restaurantId,
  defaultValues,
  currentImageUrl = null,
  storedLocation = null,
  onNotFound,
}: RestaurantFormProps): ReactElement {
  const navigate = useNavigate();
  const notify = useNotify();
  const createRestaurant = useCreateRestaurant();
  const updateRestaurant = useUpdateRestaurant();
  const [image, setImage] = useState<File | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const locationRef = useRef<HTMLDivElement>(null);

  const isEdit = mode === 'edit';

  const {
    control,
    register,
    handleSubmit,
    setError,
    watch,
    formState: { errors, dirtyFields, isDirty, isSubmitting },
  } = useForm<FormInput, unknown, FormOutput>({
    // Create requires a location; only the edit form tolerates a legacy null one.
    resolver: zodResolver(isEdit ? restaurantFormSchema : createFormSchema),
    defaultValues,
  });

  const descriptionLength = watch('description').length;

  const pending = isSubmitting || createRestaurant.isPending || updateRestaurant.isPending;
  // Edit saves only a change; create always allows submit.
  const saveDisabled = pending || (isEdit && !isDirty && image === null);

  // A client-side validation failure of the picker reports the first missing level, or a
  // root "Choose a location" when the whole value is null (no location picked at all).
  const locationValidationError =
    errors.location?.message ??
    errors.location?.countryCode?.message ??
    errors.location?.stateCode?.message ??
    errors.location?.cityId?.message;

  // Shows `fields.image` under the ImageInput and maps the remaining fields onto React
  // Hook Form. 413 is the multipart size limit, reported on the image as well. Location
  // problems arrive on the three flat identifiers (`countryCode`, `stateCode`, `cityId`);
  // they are shown under the picker instead, so the first of them is kept.
  const applyErrors = (error: unknown): void => {
    if (isApiError(error, 413)) {
      setImageError('Image must be 5 MB or smaller');
      return;
    }
    if (!isApiError(error) || error.fields === undefined) {
      setFormError(applyServerErrors(error, setError, KNOWN_FIELDS));
      return;
    }
    const { image: imageMessage, countryCode, stateCode, cityId, ...rest } = error.fields;
    if (imageMessage !== undefined) {
      setImageError(imageMessage);
    }
    setLocationError(countryCode ?? stateCode ?? cityId ?? null);
    setFormError(
      applyServerErrors(
        new ApiError(error.status, error.code, error.message, rest),
        setError,
        KNOWN_FIELDS,
      ),
    );
  };

  // A failed validation that involves the picker scrolls it into view: the create schema's
  // "Choose a location" is a root-path error with no field under it to focus.
  const onInvalid = (formErrors: FieldErrors<FormInput>): void => {
    if (formErrors.location !== undefined) {
      locationRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  // React Hook Form only runs the submit handler once validation passes. The image is
  // optional (create included), so there is nothing to check about it before submitting.
  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    setImageError(null);
    setLocationError(null);

    try {
      if (mode === 'create') {
        // The create schema requires a location, but the form is typed with the edit schema
        // (which allows null); this guard is what narrows it back for the builder.
        if (values.location === null) {
          setLocationError('Choose a location');
          return;
        }
        await createRestaurant.mutateAsync(
          buildCreateFormData({ ...values, location: values.location }, image),
        );
        notify('Restaurant created');
      } else {
        // Edit mode always receives an id from the route; the guard keeps the type honest.
        if (restaurantId === undefined) {
          setFormError('Something went wrong. Please go back and try again.');
          return;
        }
        const form = buildUpdateFormData(values, dirtyFields, image);
        if (form === null) {
          setFormError('Nothing to save');
          return;
        }
        await updateRestaurant.mutateAsync({ id: restaurantId, form });
        notify('Restaurant updated');
      }
      void navigate(DASHBOARD_PATH);
    } catch (error) {
      // A missing/not-owned restaurant is gone from this owner's point of view.
      if (mode === 'edit' && isApiError(error, 404)) {
        onNotFound?.();
        return;
      }
      applyErrors(error);
    }
  }, onInvalid);

  return (
    <Box sx={{ maxWidth: 640, mx: 'auto' }}>
      <Typography variant="h4" component="h1" gutterBottom>
        {isEdit ? 'Edit restaurant' : 'Add restaurant'}
      </Typography>

      {formError !== null && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {formError}
        </Alert>
      )}

      <form onSubmit={onSubmit} noValidate>
        <Stack spacing={2.5}>
          <TextField
            label="Title"
            required
            error={errors.title !== undefined}
            helperText={errors.title?.message}
            {...register('title')}
          />

          <Controller
            control={control}
            name="cuisine"
            render={({ field, fieldState }) => (
              <FormControl fullWidth error={fieldState.error !== undefined} required>
                <InputLabel id="restaurant-cuisine-label">Cuisine</InputLabel>
                <Select<Cuisine | ''>
                  labelId="restaurant-cuisine-label"
                  label="Cuisine"
                  value={field.value ?? ''}
                  onChange={(event) => field.onChange(event.target.value)}
                  onBlur={field.onBlur}
                >
                  {CUISINES.map((cuisine) => (
                    <MenuItem key={cuisine} value={cuisine}>
                      {CUISINE_LABELS[cuisine]}
                    </MenuItem>
                  ))}
                </Select>
                {fieldState.error !== undefined && (
                  <FormHelperText>{fieldState.error.message}</FormHelperText>
                )}
              </FormControl>
            )}
          />

          <TextField
            label="Address"
            error={errors.address !== undefined}
            helperText={errors.address?.message}
            {...register('address')}
          />

          <Box ref={locationRef}>
            <Controller
              control={control}
              name="location"
              render={({ field }) => (
                <LocationPicker
                  value={field.value}
                  onChange={(value) => {
                    setLocationError(null);
                    field.onChange(value);
                  }}
                  storedNames={storedLocation}
                  error={locationError ?? locationValidationError}
                  required
                />
              )}
            />
          </Box>

          <TextField
            label="Description"
            required
            multiline
            minRows={4}
            error={errors.description !== undefined}
            helperText={
              errors.description !== undefined
                ? errors.description.message
                : `${descriptionLength} / ${LIMITS.descriptionMax}`
            }
            {...register('description')}
          />

          <ImageInput
            value={image}
            currentUrl={currentImageUrl}
            error={imageError ?? undefined}
            onChange={(file) => {
              setImage(file);
              setImageError(null);
            }}
          />

          <Stack direction="row" spacing={1}>
            <Button type="submit" variant="contained" disabled={saveDisabled}>
              {pending ? (isEdit ? 'Saving…' : 'Creating…') : isEdit ? 'Save' : 'Create'}
            </Button>
            <Button onClick={() => void navigate(DASHBOARD_PATH)} disabled={pending}>
              Cancel
            </Button>
          </Stack>
        </Stack>
      </form>
    </Box>
  );
}

function CreateRestaurantPage(): ReactElement {
  usePageTitle('Add restaurant');

  return <RestaurantForm mode="create" defaultValues={CREATE_DEFAULTS} />;
}

interface EditRestaurantProps {
  id: number;
}

function EditRestaurant({ id }: EditRestaurantProps): ReactElement {
  const query = useRestaurant(id);
  const [notFound, setNotFound] = useState(false);

  const title = query.data?.title;
  // Another owner's restaurant is a 404 for this page, and a non-owner has no edit right:
  // both are "gone" so the title and render agree.
  const gone =
    notFound ||
    (query.isError && isApiError(query.error, 404)) ||
    (query.data !== undefined && !query.data.viewer.isOwner);
  // The not-found render sets "Page not found"; keep this page's title the same while gone.
  usePageTitle(gone ? 'Page not found' : title !== undefined ? `Edit ${title}` : 'Edit restaurant');

  const notFoundMessage = 'This restaurant does not exist or is not yours to edit';

  if (gone) {
    return <NotFoundPage message={notFoundMessage} />;
  }

  if (query.isPending) {
    return <LoadingState />;
  }

  if (query.isError && query.data === undefined) {
    return (
      <ErrorState
        message={query.error?.message ?? 'Something went wrong'}
        onRetry={() => void query.refetch()}
      />
    );
  }

  // Another owner's restaurant is a 404 for this page: do not reveal it exists.
  const restaurant = query.data;
  if (restaurant === undefined || !restaurant.viewer.isOwner) {
    return <NotFoundPage message={notFoundMessage} />;
  }

  const defaultValues: FormInput = {
    title: restaurant.title,
    description: restaurant.description,
    cuisine: restaurant.cuisine,
    // The detail DTO allows a null address ("no address"); the input field wants a string,
    // so it is shown (and submitted) blank and normalizes back to null.
    address: restaurant.address ?? '',
    // A restaurant created before the location feature keeps its null: the edit schema
    // allows it, and a text-only save must not force the owner to pick one.
    location:
      restaurant.location === null
        ? null
        : {
            countryCode: restaurant.location.countryCode,
            stateCode: restaurant.location.stateCode,
            cityId: restaurant.location.cityId,
          },
  };

  const storedLocation: StoredLocationNames | null =
    restaurant.location === null
      ? null
      : {
          country: restaurant.location.country,
          state: restaurant.location.state,
          city: restaurant.location.city,
        };

  return (
    <RestaurantForm
      mode="edit"
      restaurantId={id}
      defaultValues={defaultValues}
      currentImageUrl={restaurant.imageUrl}
      storedLocation={storedLocation}
      onNotFound={() => setNotFound(true)}
    />
  );
}

function EditRestaurantPage(): ReactElement {
  const { id } = useParams();
  const parsed = idParamSchema.safeParse({ id });
  if (!parsed.success) {
    return <NotFoundPage />;
  }
  return <EditRestaurant id={parsed.data.id} />;
}

export interface RestaurantFormPageProps {
  mode: 'create' | 'edit';
}

export function RestaurantFormPage({ mode }: RestaurantFormPageProps): ReactElement {
  return mode === 'create' ? <CreateRestaurantPage /> : <EditRestaurantPage />;
}
