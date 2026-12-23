import { z } from 'zod';
import { CUISINES, DEFAULT_SORT, LIMITS, PAGINATION, SORT_OPTIONS } from '../constants';
import {
  isoDateTime,
  pageField,
  pageSizeField,
  queryDefault,
  queryOptional,
  requiredText,
} from './common';
import {
  locationDtoSchema,
  locationFieldsSchema,
  locationInputSchema,
  readLocationFields,
} from './location';
import { reviewDtoSchema } from './review';

// Address is optional. A blank or whitespace-only value means "no address" and is normalized
// to null (trimming happens first, so whitespace counts as blank). On the multipart schemas a
// missing address is also null.
const addressField = z
  .string()
  .trim()
  .max(LIMITS.addressMax, `Must be at most ${LIMITS.addressMax} characters`)
  .transform((value) => (value === '' ? null : value));

// The text fields shared by the create/update schemas (structured and multipart) so the two
// forms never drift.
const restaurantTextFields = {
  title: requiredText(LIMITS.titleMax),
  description: requiredText(LIMITS.descriptionMax),
  cuisine: z.enum(CUISINES, { error: 'Choose a cuisine' }),
  address: addressField,
};

// Structured form used by the app (React Hook Form) and by the service layer. The location
// is a single picker-driven value.
export const restaurantCreateFieldsSchema = z.object({
  ...restaurantTextFields,
  location: locationInputSchema,
});
export type RestaurantCreateFields = z.infer<typeof restaurantCreateFieldsSchema>;

export const restaurantUpdateFieldsSchema = restaurantCreateFieldsSchema.partial();
export type RestaurantUpdateFields = z.infer<typeof restaurantUpdateFieldsSchema>;

// Multipart form of the create fields: the location arrives as three flat strings. The
// server parses this instead of the structured schema, then resolves the location.
export const restaurantCreateFormSchema = z
  .object({
    ...restaurantTextFields,
    address: addressField.optional(),
    ...locationFieldsSchema.shape,
  })
  .transform((value, ctx): RestaurantCreateFields => {
    const location = readLocationFields(value, ctx);
    if (location === undefined) {
      ctx.addIssue({ code: 'custom', path: ['countryCode'], message: 'Choose a location' });
      // `z.NEVER` aborts the transform; the issue above is what the caller reports.
      return z.NEVER;
    }
    return {
      title: value.title,
      description: value.description,
      cuisine: value.cuisine,
      address: value.address ?? null,
      location,
    };
  });
export type RestaurantCreateForm = z.infer<typeof restaurantCreateFormSchema>;

// Multipart update form: every field is optional and only the fields actually sent are kept.
// A blank location is dropped, so an image-only update leaves the location untouched.
export const restaurantUpdateFormSchema = z
  .object({
    title: restaurantTextFields.title.optional(),
    description: restaurantTextFields.description.optional(),
    cuisine: restaurantTextFields.cuisine.optional(),
    address: addressField.optional(),
    ...locationFieldsSchema.shape,
  })
  .transform((value, ctx): RestaurantUpdateFields => {
    const fields: RestaurantUpdateFields = {};
    if (value.title !== undefined) {
      fields.title = value.title;
    }
    if (value.description !== undefined) {
      fields.description = value.description;
    }
    if (value.cuisine !== undefined) {
      fields.cuisine = value.cuisine;
    }
    if (value.address !== undefined) {
      fields.address = value.address;
    }
    const location = readLocationFields(value, ctx);
    if (location !== undefined) {
      fields.location = location;
    }
    return fields;
  });
export type RestaurantUpdateForm = z.infer<typeof restaurantUpdateFormSchema>;

export const listRestaurantsQuerySchema = z.object({
  cuisine: queryOptional(z.enum(CUISINES)),
  minRating: queryOptional(z.coerce.number().int().min(LIMITS.ratingMin).max(LIMITS.ratingMax)),
  sort: queryDefault(z.enum(SORT_OPTIONS), DEFAULT_SORT),
  page: pageField(),
  pageSize: pageSizeField(
    PAGINATION.restaurants.defaultPageSize,
    PAGINATION.restaurants.maxPageSize,
  ),
});
export type ListRestaurantsQuery = z.infer<typeof listRestaurantsQuerySchema>;

export const myRestaurantsQuerySchema = z.object({
  page: pageField(),
  pageSize: pageSizeField(
    PAGINATION.restaurants.defaultPageSize,
    PAGINATION.restaurants.maxPageSize,
  ),
});
export type MyRestaurantsQuery = z.infer<typeof myRestaurantsQuerySchema>;

export const restaurantSummaryDtoSchema = z.object({
  id: z.number().int().positive(),
  title: z.string(),
  description: z.string(),
  cuisine: z.enum(CUISINES),
  location: locationDtoSchema.nullable(),
  imageUrl: z.string().nullable(),
  thumbnailUrl: z.string().nullable(),
  avgRating: z.number().nullable(),
  reviewCount: z.number().int().min(0),
});
export type RestaurantSummaryDto = z.infer<typeof restaurantSummaryDtoSchema>;

export const restaurantDetailDtoSchema = restaurantSummaryDtoSchema.extend({
  address: z.string().nullable(),
  owner: z.object({ id: z.number().int().positive(), name: z.string() }),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
  viewer: z.object({
    isOwner: z.boolean(),
    hasReviewed: z.boolean(),
    canReview: z.boolean(),
    // The signed-in viewer's own review, shown first and editable within the window.
    myReview: reviewDtoSchema.nullable(),
  }),
});
export type RestaurantDetailDto = z.infer<typeof restaurantDetailDtoSchema>;
