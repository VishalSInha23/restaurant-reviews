import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppError } from '../src/lib/errors';
import { createImageService } from '../src/storage/images';
import { LocalStorage } from '../src/storage/local-storage';
import { makeHugePng, makeJpeg, makePng, makeWebp } from './helpers/images';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function catchError(promise: Promise<unknown>): Promise<unknown> {
  return promise.catch((error: unknown) => error);
}

function longestSide(metadata: { width?: number; height?: number }): number {
  return Math.max(metadata.width ?? 0, metadata.height ?? 0);
}

describe('image service', () => {
  let dir: string;
  let images: ReturnType<typeof createImageService>;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'images-'));
    images = createImageService(new LocalStorage(dir));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('stores both WebP variants under the folder, resized and stripped of EXIF', async () => {
    const key = await images.saveImage(
      'restaurant',
      await makeJpeg({ width: 3000, height: 2000, withExif: true }),
    );
    expect(key).toMatch(UUID_PATTERN);

    const large = await sharp(join(dir, 'restaurant', `${key}-large.webp`)).metadata();
    const thumb = await sharp(join(dir, 'restaurant', `${key}-thumb.webp`)).metadata();

    expect(large.format).toBe('webp');
    expect(thumb.format).toBe('webp');
    expect(longestSide(large)).toBe(1280);
    expect(longestSide(thumb)).toBe(640);
    expect(large.exif).toBeUndefined();
    expect(thumb.exif).toBeUndefined();
  });

  it('does not enlarge a small image', async () => {
    const key = await images.saveImage('user', await makePng({ width: 200, height: 100 }));

    const large = await sharp(join(dir, 'user', `${key}-large.webp`)).metadata();
    const thumb = await sharp(join(dir, 'user', `${key}-thumb.webp`)).metadata();

    expect(large.width).toBe(200);
    expect(large.height).toBe(100);
    expect(thumb.width).toBe(200);
    expect(thumb.height).toBe(100);
  });

  it('accepts a WebP upload', async () => {
    const key = await images.saveImage('restaurant', await makeWebp({ width: 300, height: 200 }));

    const large = await sharp(join(dir, 'restaurant', `${key}-large.webp`)).metadata();
    expect(large.format).toBe('webp');
    expect(longestSide(large)).toBe(300);
  });

  it('rejects bytes that are not an accepted image format', async () => {
    const error = await catchError(
      images.saveImage('restaurant', Buffer.from('definitely not an image')),
    );

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).fields).toEqual({
      image: 'Image must be a JPEG, PNG or WebP file',
    });
  });

  it('rejects an image over the pixel limit and leaves no files behind', async () => {
    const error = await catchError(images.saveImage('restaurant', await makeHugePng()));

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).fields).toEqual({ image: 'Image dimensions are too large' });
    expect(await readdir(dir)).toEqual([]);
  });

  it('deletes both variants and builds the public URLs', async () => {
    const key = await images.saveImage('restaurant', await makePng({ width: 300, height: 200 }));

    expect(images.imageUrls('restaurant', key)).toEqual({
      imageUrl: `/uploads/restaurant/${key}-large.webp`,
      thumbnailUrl: `/uploads/restaurant/${key}-thumb.webp`,
    });
    expect(images.imageUrls('restaurant', null)).toEqual({ imageUrl: null, thumbnailUrl: null });

    await images.deleteImage('restaurant', key);
    expect(await readdir(join(dir, 'restaurant'))).toEqual([]);
  });
});
