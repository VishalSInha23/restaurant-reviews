import { IMAGE, type RestaurantCreateFields } from '@restaurants/core';
import { describe, expect, it } from 'vitest';
import {
  buildCreateFormData,
  buildUpdateFormData,
  checkImageFile,
} from '../src/lib/restaurant-form-data';

const values: RestaurantCreateFields = {
  title: 'Pizza Place',
  description: 'A neighbourhood pizzeria',
  cuisine: 'italian',
  address: '1 Main Street',
  location: { countryCode: 'IN', stateCode: 'WB', cityId: 142001 },
};

function fileOf(type: string, size = 8): File {
  return new File([new Uint8Array(size)], 'photo', { type });
}

describe('buildCreateFormData', () => {
  it('includes all text fields, the flat location and the image', () => {
    const image = new File(['bytes'], 'photo.jpg', { type: 'image/jpeg' });

    const form = buildCreateFormData(values, image);

    expect([...form.keys()].sort()).toEqual(
      [
        'address',
        'cityId',
        'countryCode',
        'cuisine',
        'description',
        'image',
        'stateCode',
        'title',
      ].sort(),
    );
    expect(form.get('title')).toBe(values.title);
    expect(form.get('description')).toBe(values.description);
    expect(form.get('cuisine')).toBe(values.cuisine);
    expect(form.get('address')).toBe(values.address);
    expect(form.get('countryCode')).toBe(values.location.countryCode);
    expect(form.get('stateCode')).toBe(values.location.stateCode);
    expect(form.get('cityId')).toBe(String(values.location.cityId));
    expect(form.has('city')).toBe(false);

    const storedImage = form.get('image');
    expect(storedImage).toBeInstanceOf(File);
    expect((storedImage as File).name).toBe('photo.jpg');
    expect((storedImage as File).type).toBe('image/jpeg');
  });

  it('omits the image entirely when none was chosen', () => {
    const form = buildCreateFormData(values, null);

    expect(form.has('image')).toBe(false);
    expect(form.get('title')).toBe(values.title);
  });

  it('sends a blank address for a null address', () => {
    const form = buildCreateFormData({ ...values, address: null }, null);

    expect(form.get('address')).toBe('');
  });
});

describe('buildUpdateFormData', () => {
  it('contains only the dirty fields', () => {
    const form = buildUpdateFormData(values, { title: true }, null);

    expect(form).not.toBeNull();
    expect([...form!.keys()]).toEqual(['title']);
    expect(form!.get('title')).toBe(values.title);
    expect(form!.has('description')).toBe(false);
    expect(form!.has('cuisine')).toBe(false);
    expect(form!.has('address')).toBe(false);
    expect(form!.has('countryCode')).toBe(false);
    expect(form!.has('stateCode')).toBe(false);
    expect(form!.has('cityId')).toBe(false);
    expect(form!.has('image')).toBe(false);
  });

  it('adds the location as three flat fields when it changed', () => {
    // Object fields are reported as a nested map of changed leaves by React Hook Form.
    const dirty = { location: { countryCode: true, stateCode: true, cityId: true } };

    const form = buildUpdateFormData(values, dirty, null);

    expect(form).not.toBeNull();
    expect([...form!.keys()].sort()).toEqual(['cityId', 'countryCode', 'stateCode'].sort());
    expect(form!.get('countryCode')).toBe(values.location.countryCode);
    expect(form!.get('stateCode')).toBe(values.location.stateCode);
    expect(form!.get('cityId')).toBe(String(values.location.cityId));
  });

  it('contains only the image when only a new image was chosen', () => {
    const image = new File(['bytes'], 'photo.webp', { type: 'image/webp' });

    const form = buildUpdateFormData(values, {}, image);

    expect(form).not.toBeNull();
    expect([...form!.keys()]).toEqual(['image']);
    expect((form!.get('image') as File).name).toBe('photo.webp');
  });

  it('sends a blank address when the address was cleared', () => {
    const form = buildUpdateFormData({ ...values, address: null }, { address: true }, null);

    expect(form).not.toBeNull();
    expect([...form!.keys()]).toEqual(['address']);
    expect(form!.get('address')).toBe('');
  });

  it('returns null when nothing changed', () => {
    expect(buildUpdateFormData(values, {}, null)).toBeNull();
    expect(buildUpdateFormData(values, { title: false }, null)).toBeNull();
  });
});

describe('checkImageFile', () => {
  it('accepts every configured mime type under the size limit', () => {
    for (const type of IMAGE.mimeTypes) {
      expect(checkImageFile(fileOf(type))).toBeNull();
    }
  });

  it('accepts a file exactly at the size limit', () => {
    expect(
      checkImageFile(new File([new Uint8Array(IMAGE.maxBytes)], 'big.jpg', { type: 'image/jpeg' })),
    ).toBeNull();
  });

  it('rejects a disallowed mime type', () => {
    expect(checkImageFile(fileOf('image/gif'))).toBe('Choose a JPEG, PNG or WebP image');
  });

  it('rejects a file over the size limit', () => {
    const tooBig = new File([new Uint8Array(IMAGE.maxBytes + 1)], 'big.jpg', {
      type: 'image/jpeg',
    });

    expect(checkImageFile(tooBig)).toBe('Image must be 5 MB or smaller');
  });
});
