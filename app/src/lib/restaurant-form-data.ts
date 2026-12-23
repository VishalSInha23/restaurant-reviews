import {
  IMAGE,
  restaurantCreateFieldsSchema,
  type LocationInput,
  type RestaurantCreateFields,
} from '@restaurants/core';
import type { z } from 'zod';

// The text fields the server reads from the multipart body, in a stable order. The location
// arrives as three flat fields and the image as a file, so both are handled separately below.
const TEXT_FIELDS = ['title', 'description', 'cuisine', 'address'] as const;

// Edit mode must tolerate a restaurant with no location at all (rows created before the
// feature): `restaurantCreateFieldsSchema` requires a resolved location, so the edit form
// relaxes only that field to null. A *provided* value is still validated by
// `locationInputSchema`; null means "no stored location", which the update builder omits so
// the PATCH leaves the column untouched.
export const restaurantFormSchema = restaurantCreateFieldsSchema.extend({
  location: restaurantCreateFieldsSchema.shape.location.nullable(),
});
export type RestaurantFormValues = z.infer<typeof restaurantFormSchema>;

// A picked location is sent as its dataset identifiers (state and city may be absent for
// places the dataset stops short of), which `readLocationFields` on the server reassembles.
// A blank state or city means "no such level", exactly how the picker's auto-completion
// represents a country without states or a state without cities.
function appendLocation(form: FormData, location: LocationInput): void {
  form.append('countryCode', location.countryCode);
  form.append('stateCode', location.stateCode ?? '');
  form.append('cityId', location.cityId === null ? '' : String(location.cityId));
}

// Create is always a full replace of the editable fields. The image is optional: when none is
// chosen the request simply carries no file and the server stores a null key (the app then
// shows the restaurant placeholder). A resolved location is guaranteed by the create-side
// schema before this is called.
export function buildCreateFormData(values: RestaurantCreateFields, image: File | null): FormData {
  const form = new FormData();
  for (const field of TEXT_FIELDS) {
    // Address may be null ("no address"); the multipart field is blank in that case, which
    // the server normalizes back to null.
    form.append(field, values[field] ?? '');
  }
  appendLocation(form, values.location);
  if (image !== null) {
    form.append('image', image);
  }
  return form;
}

// RHF reports a changed field as `true`; an object field like `location` is either `true`
// or a nested map whose leaves are `true`, so the check recurses.
type DirtyValue = boolean | { [key: string]: DirtyValue };

function isDirty(value: DirtyValue | undefined): boolean {
  if (value === true) {
    return true;
  }
  if (value !== undefined && typeof value === 'object') {
    return Object.values(value).some(isDirty);
  }
  return false;
}

// Update sends only what changed. `dirty` comes from React Hook Form's `dirtyFields` and
// `image` is the (optional) newly chosen file. Returns null when nothing changed: the
// server answers an empty PATCH with 400, so the form shows "Nothing to save" instead.
// A null location (a stored restaurant with none) is never sent: leaving it out keeps the
// existing value, and the update schema does not accept an explicit "no location".
export function buildUpdateFormData(
  values: RestaurantFormValues,
  dirty: Partial<Record<string, DirtyValue>>,
  image: File | null,
): FormData | null {
  const form = new FormData();
  let changed = false;

  for (const field of TEXT_FIELDS) {
    if (isDirty(dirty[field])) {
      // Clearing the address makes it null; the blank field is what the server turns back
      // into a null (and therefore an empty detail line).
      form.append(field, values[field] ?? '');
      changed = true;
    }
  }

  if (values.location !== null && isDirty(dirty.location)) {
    // The location is replaced as a whole: all three identifiers always travel together.
    appendLocation(form, values.location);
    changed = true;
  }

  if (image !== null) {
    form.append('image', image);
    changed = true;
  }

  return changed ? form : null;
}

// Client-side convenience check on the chosen file. The server decodes the bytes and is
// the authority: a renamed text file passes this check (its declared type is fine) and is
// rejected server-side on field `image`.
export function checkImageFile(file: File): string | null {
  if (!(IMAGE.mimeTypes as readonly string[]).includes(file.type)) {
    return 'Choose a JPEG, PNG or WebP image';
  }
  if (file.size > IMAGE.maxBytes) {
    return 'Image must be 5 MB or smaller';
  }
  return null;
}
