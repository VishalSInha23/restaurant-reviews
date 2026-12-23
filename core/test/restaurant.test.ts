import { describe, expect, it } from 'vitest';
import {
  listRestaurantsQuerySchema,
  myRestaurantsQuerySchema,
  restaurantCreateFieldsSchema,
  restaurantCreateFormSchema,
  restaurantDetailDtoSchema,
  restaurantSummaryDtoSchema,
  restaurantUpdateFieldsSchema,
  restaurantUpdateFormSchema,
} from '../src/index';
import { fieldMessages } from './helpers';

const RESTAURANT_ID = 12;
const OWNER_ID = 34;
const REVIEW_ID = 56;

const location = { countryCode: 'IT', stateCode: 'RM', cityId: 31 };
const locationDto = {
  countryCode: 'IT',
  country: 'Italy',
  stateCode: 'RM',
  state: 'Rome',
  cityId: 31,
  city: 'Rome',
  latitude: 41.9,
  longitude: 12.5,
};

const validCreate = {
  title: 'Trattoria',
  description: 'Lovely pasta',
  cuisine: 'italian',
  address: '1 Main St',
  location,
};

describe('restaurantCreateFieldsSchema', () => {
  it('parses a valid create body', () => {
    expect(restaurantCreateFieldsSchema.parse(validCreate)).toEqual(validCreate);
  });

  it('uppercases the country code', () => {
    const parsed = restaurantCreateFieldsSchema.parse({
      ...validCreate,
      location: { ...location, countryCode: 'it' },
    });
    expect(parsed.location.countryCode).toBe('IT');
  });

  it('reports field errors for a malformed location', () => {
    const messages = fieldMessages(restaurantCreateFieldsSchema, {
      ...validCreate,
      location: { countryCode: 'ITA', stateCode: '', cityId: 0 },
    });
    expect(messages['location.countryCode']).toBe('Choose a country');
    expect(messages['location.stateCode']).toBe('Choose a state');
    expect(messages['location.cityId']).toBe('Choose a city');
  });

  it('rejects a whitespace-only title as Required', () => {
    expect(
      fieldMessages(restaurantCreateFieldsSchema, { ...validCreate, title: '   ' }).title,
    ).toBe('Required');
  });

  it('rejects an invalid cuisine', () => {
    expect(
      fieldMessages(restaurantCreateFieldsSchema, { ...validCreate, cuisine: 'pizza' }).cuisine,
    ).toBe('Choose a cuisine');
  });

  it('rejects an overlong description with the max message', () => {
    const messages = fieldMessages(restaurantCreateFieldsSchema, {
      ...validCreate,
      description: 'a'.repeat(2001),
    });
    expect(messages.description).toBe('Must be at most 2000 characters');
  });

  it('normalizes a blank or whitespace address to null', () => {
    expect(restaurantCreateFieldsSchema.parse({ ...validCreate, address: '' }).address).toBeNull();
    expect(
      restaurantCreateFieldsSchema.parse({ ...validCreate, address: '   ' }).address,
    ).toBeNull();
  });
});

describe('restaurantUpdateFieldsSchema', () => {
  it('accepts an empty object', () => {
    expect(restaurantUpdateFieldsSchema.parse({})).toEqual({});
  });

  it('accepts a partial object', () => {
    expect(restaurantUpdateFieldsSchema.parse({ title: 'New name', location })).toEqual({
      title: 'New name',
      location,
    });
  });

  it('still validates provided fields', () => {
    expect(restaurantUpdateFieldsSchema.safeParse({ cuisine: 'pizza' }).success).toBe(false);
  });
});

describe('restaurant multipart form schemas', () => {
  const formCreate = {
    title: 'Trattoria',
    description: 'Lovely pasta',
    cuisine: 'italian',
    address: '1 Main St',
    countryCode: 'it',
    stateCode: 'RM',
    cityId: '31',
  };

  it('collects the flat location fields into a structured location', () => {
    expect(restaurantCreateFormSchema.parse(formCreate)).toEqual({
      title: 'Trattoria',
      description: 'Lovely pasta',
      cuisine: 'italian',
      address: '1 Main St',
      location: { countryCode: 'IT', stateCode: 'RM', cityId: 31 },
    });
  });

  it('defaults a missing address to null and normalizes a blank one', () => {
    const { address, ...withoutAddress } = formCreate;
    expect(address).toBe('1 Main St');
    expect(restaurantCreateFormSchema.parse(withoutAddress).address).toBeNull();
    expect(restaurantCreateFormSchema.parse({ ...formCreate, address: '' }).address).toBeNull();
  });

  it('reports a missing location on create', () => {
    const messages = fieldMessages(restaurantCreateFormSchema, {
      ...formCreate,
      countryCode: '',
      stateCode: '',
      cityId: '',
    });
    expect(messages.countryCode).toBe('Choose a location');
  });

  it('treats a blank state and city as absent levels', () => {
    expect(restaurantCreateFormSchema.parse({ ...formCreate, stateCode: '', cityId: '' })).toEqual({
      title: 'Trattoria',
      description: 'Lovely pasta',
      cuisine: 'italian',
      address: '1 Main St',
      location: { countryCode: 'IT', stateCode: null, cityId: null },
    });
  });

  it('reports one message per malformed part', () => {
    const messages = fieldMessages(restaurantCreateFormSchema, {
      ...formCreate,
      countryCode: 'IT',
      stateCode: 'X'.repeat(11),
      cityId: 'x',
    });
    expect(messages.stateCode).toBe('Choose a state');
    expect(messages.cityId).toBe('Choose a city');
  });

  it('drops a blank location on update', () => {
    expect(restaurantUpdateFormSchema.parse({ title: 'New name' })).toEqual({ title: 'New name' });
    expect(
      restaurantUpdateFormSchema.parse({ countryCode: '', stateCode: '', cityId: '' }),
    ).toEqual({});
  });

  it('keeps a provided location on update', () => {
    expect(
      restaurantUpdateFormSchema.parse({ countryCode: 'IT', stateCode: 'RM', cityId: '31' }),
    ).toEqual({ location: { countryCode: 'IT', stateCode: 'RM', cityId: 31 } });
  });

  it('turns a blank address into null on update (clearing it)', () => {
    expect(restaurantUpdateFormSchema.parse({ address: '' })).toEqual({ address: null });
    expect(restaurantUpdateFormSchema.parse({ address: '   ' })).toEqual({ address: null });
  });
});

describe('listRestaurantsQuerySchema', () => {
  it('applies defaults for an empty query', () => {
    const parsed = listRestaurantsQuerySchema.parse({});
    expect(parsed.sort).toBe('rating_desc');
    expect(parsed.page).toBe(1);
    expect(parsed.pageSize).toBe(12);
    expect(parsed.cuisine).toBeUndefined();
    expect(parsed.minRating).toBeUndefined();
  });

  it('treats empty strings as absent', () => {
    const parsed = listRestaurantsQuerySchema.parse({
      cuisine: '',
      minRating: '',
      sort: '',
      page: '',
      pageSize: '',
    });
    expect(parsed.sort).toBe('rating_desc');
    expect(parsed.page).toBe(1);
    expect(parsed.pageSize).toBe(12);
    expect(parsed.cuisine).toBeUndefined();
    expect(parsed.minRating).toBeUndefined();
  });

  it('coerces numeric strings', () => {
    const parsed = listRestaurantsQuerySchema.parse({ minRating: '4', page: '2', pageSize: '20' });
    expect(parsed.minRating).toBe(4);
    expect(parsed.page).toBe(2);
    expect(parsed.pageSize).toBe(20);
  });

  it('accepts every defined sort', () => {
    expect(listRestaurantsQuerySchema.parse({ sort: 'rating_asc' }).sort).toBe('rating_asc');
    expect(listRestaurantsQuerySchema.parse({ sort: 'rating_desc' }).sort).toBe('rating_desc');
    expect(listRestaurantsQuerySchema.parse({ sort: 'nearest' }).sort).toBe('nearest');
  });

  it('rejects out-of-range minRating and pages', () => {
    for (const minRating of ['6', '0', '2.5']) {
      expect(listRestaurantsQuerySchema.safeParse({ minRating }).success).toBe(false);
    }
    expect(listRestaurantsQuerySchema.safeParse({ page: '0' }).success).toBe(false);
    expect(listRestaurantsQuerySchema.safeParse({ pageSize: '51' }).success).toBe(false);
  });

  it('rejects an unknown cuisine or sort', () => {
    expect(listRestaurantsQuerySchema.safeParse({ cuisine: 'pizza' }).success).toBe(false);
    expect(listRestaurantsQuerySchema.safeParse({ sort: 'newest' }).success).toBe(false);
  });

  it('strips unknown keys', () => {
    const parsed = listRestaurantsQuerySchema.parse({ page: '2', pageSize: '5', foo: 'bar' });
    expect(parsed).not.toHaveProperty('foo');
    expect(parsed.page).toBe(2);
    expect(parsed.pageSize).toBe(5);
  });
});

describe('myRestaurantsQuerySchema', () => {
  it('applies restaurant pagination defaults', () => {
    const parsed = myRestaurantsQuerySchema.parse({});
    expect(parsed.page).toBe(1);
    expect(parsed.pageSize).toBe(12);
  });
});

describe('restaurant DTOs', () => {
  const summary = {
    id: RESTAURANT_ID,
    title: 'Trattoria',
    description: 'Lovely pasta',
    cuisine: 'italian',
    location: locationDto,
    imageUrl: null,
    thumbnailUrl: null,
    avgRating: null,
    reviewCount: 0,
  };

  it('parses a summary allowing nulls', () => {
    expect(restaurantSummaryDtoSchema.parse(summary)).toEqual(summary);
  });

  it('parses a detail with owner, timestamps and viewer', () => {
    const detail = {
      ...summary,
      address: '1 Main St',
      owner: { id: OWNER_ID, name: 'Owner' },
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-01-02T03:04:05.000Z',
      viewer: { isOwner: false, hasReviewed: false, canReview: true, myReview: null },
    };
    expect(restaurantDetailDtoSchema.parse(detail)).toEqual(detail);
  });

  it('accepts a detail with a null address', () => {
    const detail = {
      ...summary,
      address: null,
      owner: { id: OWNER_ID, name: 'Owner' },
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-01-02T03:04:05.000Z',
      viewer: { isOwner: false, hasReviewed: false, canReview: true, myReview: null },
    };
    expect(restaurantDetailDtoSchema.parse(detail).address).toBeNull();
  });

  it('carries the viewer own review when present', () => {
    const detail = {
      ...summary,
      address: '1 Main St',
      owner: { id: OWNER_ID, name: 'Owner' },
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-01-02T03:04:05.000Z',
      viewer: {
        isOwner: false,
        hasReviewed: true,
        canReview: false,
        myReview: {
          id: REVIEW_ID,
          rating: 5,
          comment: 'Lovely',
          createdAt: '2026-01-02T03:04:05.000Z',
          updatedAt: '2026-01-02T03:04:05.000Z',
          editableUntil: '2026-01-02T03:19:05.000Z',
          author: { id: OWNER_ID, name: 'Owner', avatarThumbnailUrl: null },
        },
      },
    };
    expect(restaurantDetailDtoSchema.parse(detail)).toEqual(detail);
  });

  it('rejects a non-ISO createdAt', () => {
    const detail = {
      ...summary,
      address: '1 Main St',
      owner: { id: OWNER_ID, name: 'Owner' },
      createdAt: 'yesterday',
      updatedAt: '2026-01-02T03:04:05.000Z',
      viewer: { isOwner: false, hasReviewed: false, canReview: true, myReview: null },
    };
    expect(restaurantDetailDtoSchema.safeParse(detail).success).toBe(false);
  });
});
