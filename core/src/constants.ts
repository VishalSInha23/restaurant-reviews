// Base path of every JSON API route. Used by the server (route prefix) and the app (API client).
export const API_PREFIX = '/api';

// Cuisines a restaurant can be tagged with. Order is the order shown in pickers.
export const CUISINES = [
  'american',
  'chinese',
  'french',
  'greek',
  'north_indian',
  'south_indian',
  'italian',
  'japanese',
  'mexican',
  'thai',
  'multi',
  'other',
] as const;
export type Cuisine = (typeof CUISINES)[number];

export const CUISINE_LABELS: Record<Cuisine, string> = {
  american: 'American',
  chinese: 'Chinese',
  french: 'French',
  greek: 'Greek',
  north_indian: 'North Indian',
  south_indian: 'South Indian',
  italian: 'Italian',
  japanese: 'Japanese',
  mexican: 'Mexican',
  thai: 'Thai',
  multi: 'Multi Cuisine',
  other: 'Other',
};

// All roles that exist. Currently every role can be self-assigned at registration.
export const ROLES = ['REVIEWER', 'OWNER'] as const;
export type Role = (typeof ROLES)[number];

// Roles a user may choose when registering. Must stay a subset of ROLES.
export const SELF_ASSIGNABLE_ROLES = ['REVIEWER', 'OWNER'] as const;

export const ROLE_LABELS: Record<Role, string> = {
  REVIEWER: 'Reviewer',
  OWNER: 'Restaurant owner',
};

export const PERMISSIONS = {
  RESTAURANT_READ: 'restaurant.read',
  RESTAURANT_CREATE: 'restaurant.create',
  RESTAURANT_UPDATE_OWN: 'restaurant.update.own',
  RESTAURANT_DELETE_OWN: 'restaurant.delete.own',
  REVIEW_CREATE: 'review.create',
  REVIEW_UPDATE_OWN: 'review.update.own',
  REVIEW_DELETE_OWN: 'review.delete.own',
} as const;

// Explicit tuple of the permission values, in object order, for z.enum.
export const PERMISSION_KEYS = [
  PERMISSIONS.RESTAURANT_READ,
  PERMISSIONS.RESTAURANT_CREATE,
  PERMISSIONS.RESTAURANT_UPDATE_OWN,
  PERMISSIONS.RESTAURANT_DELETE_OWN,
  PERMISSIONS.REVIEW_CREATE,
  PERMISSIONS.REVIEW_UPDATE_OWN,
  PERMISSIONS.REVIEW_DELETE_OWN,
] as const;
export type PermissionKey = (typeof PERMISSION_KEYS)[number];

export const SORT_OPTIONS = ['rating_desc', 'rating_asc', 'nearest'] as const;
export type SortOption = (typeof SORT_OPTIONS)[number];

export const DEFAULT_SORT = 'rating_desc' as const;

export const SORT_LABELS: Record<SortOption, string> = {
  rating_desc: 'Highest rated first',
  rating_asc: 'Lowest rated first',
  nearest: 'Nearest first',
};

export const LIMITS = {
  nameMax: 100,
  emailMax: 254,
  passwordMin: 8,
  passwordMax: 128,
  titleMax: 120,
  descriptionMax: 2000,
  addressMax: 200,
  cityMax: 80,
  countryCodeMax: 2,
  stateCodeMax: 10,
  commentMax: 2000,
  ratingMin: 1,
  ratingMax: 5,
} as const;

export const PAGINATION = {
  maxPage: 10000,
  restaurants: { defaultPageSize: 12, maxPageSize: 50 },
  reviews: { defaultPageSize: 10, maxPageSize: 50 },
} as const;

// How long before the real review-edit deadline the app hides the Edit/Delete buttons, so
// nobody starts an edit they cannot finish. The server keeps the exact deadline (it is the
// authority); see `uiEditMarginMs` for the short-window rule.
export const REVIEW_EDIT_UI_MARGIN_MINUTES = 2;

export const IMAGE = {
  maxBytes: 5 * 1024 * 1024,
  mimeTypes: ['image/jpeg', 'image/png', 'image/webp'], // accepted uploads
  maxInputPixels: 40_000_000,
  variants: { large: { maxSize: 1280 }, thumb: { maxSize: 640 } }, // longest side in px
} as const;
