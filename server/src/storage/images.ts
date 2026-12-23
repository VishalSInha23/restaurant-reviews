import { randomUUID } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import sharp from 'sharp';
import { IMAGE } from '@restaurants/core';
import { badRequest } from '../lib/errors';
import { timedDebug } from '../request-context';
import type { Storage } from './storage';

// The formats sharp may report for an accepted upload. The client's declared content type
// and file name are ignored: only the decoded format counts.
const ACCEPTED_FORMATS = new Set(['jpeg', 'png', 'webp']);

const WEBP_CONTENT_TYPE = 'image/webp';

export interface ImageUrls {
  imageUrl: string | null;
  thumbnailUrl: string | null;
}

// The single folder level that keeps each kind of image apart in storage. The DB stores only
// the UUID key, so the folder is supplied by the caller that owns the key.
export type ImageFolder = 'restaurant' | 'user';

export interface ImageService {
  // Validates, renders both variants and stores them under `folder`. Returns the DB key.
  saveImage(folder: ImageFolder, data: Buffer): Promise<string>;
  // Removes both variants. Errors propagate so the caller can log them.
  deleteImage(folder: ImageFolder, key: string): Promise<void>;
  imageUrls(folder: ImageFolder, key: string | null): ImageUrls;
}

function isPixelLimitError(error: unknown): boolean {
  return error instanceof Error && /pixel limit/i.test(error.message);
}

// Reads the decoded format; a non-image throws inside sharp and is reported as absent. A
// pixel-limit failure can surface here too (sharp 0.35+), so map it to the size error.
async function readFormat(data: Buffer): Promise<string | undefined> {
  try {
    const metadata = await sharp(data, { limitInputPixels: IMAGE.maxInputPixels }).metadata();
    return metadata.format;
  } catch (error) {
    if (isPixelLimitError(error)) {
      throw badRequest('Invalid image', { image: 'Image dimensions are too large' });
    }
    return undefined;
  }
}

async function renderVariant(data: Buffer, maxSize: number): Promise<Buffer> {
  try {
    return await sharp(data, { limitInputPixels: IMAGE.maxInputPixels })
      .rotate() // apply EXIF orientation before resizing
      .resize({ width: maxSize, height: maxSize, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
  } catch (error) {
    if (isPixelLimitError(error)) {
      throw badRequest('Invalid image', { image: 'Image dimensions are too large' });
    }
    throw error;
  }
}

// Turns an uploaded buffer into the `<folder>/<key>-large.webp` / `<folder>/<key>-thumb.webp`
// pair. Output carries no metadata (sharp default), so EXIF/GPS never reach storage.
export function createImageService(storage: Storage, log?: FastifyBaseLogger): ImageService {
  return {
    async saveImage(folder, data): Promise<string> {
      const format = await readFormat(data);
      if (format === undefined || !ACCEPTED_FORMATS.has(format)) {
        throw badRequest('Invalid image', { image: 'Image must be a JPEG, PNG or WebP file' });
      }

      const key = randomUUID();
      // Render both variants before writing anything, so a bad image leaves no files behind.
      // One after the other: each render decodes the full upload (up to IMAGE.maxInputPixels),
      // so rendering them in parallel would double peak memory per upload.
      const [large, thumb] = await timedDebug(
        log,
        'image processed',
        { folder, inputBytes: data.length },
        async () => [
          await renderVariant(data, IMAGE.variants.large.maxSize),
          await renderVariant(data, IMAGE.variants.thumb.maxSize),
        ],
      );

      const largeName = variantName(folder, key, 'large');
      const thumbName = variantName(folder, key, 'thumb');
      await storage.put(largeName, large, WEBP_CONTENT_TYPE);
      try {
        await storage.put(thumbName, thumb, WEBP_CONTENT_TYPE);
      } catch (error) {
        // Keep storage consistent; the original failure is the one the caller sees.
        await storage.delete(largeName).catch(() => undefined);
        throw error;
      }
      return key;
    },

    async deleteImage(folder, key): Promise<void> {
      // Both deletes are attempted even if one fails; the first rejection reaches the caller.
      await Promise.all([
        storage.delete(variantName(folder, key, 'large')),
        storage.delete(variantName(folder, key, 'thumb')),
      ]);
    },

    imageUrls(folder, key): ImageUrls {
      if (key === null) {
        return { imageUrl: null, thumbnailUrl: null };
      }
      return {
        imageUrl: storage.publicUrl(variantName(folder, key, 'large')),
        thumbnailUrl: storage.publicUrl(variantName(folder, key, 'thumb')),
      };
    },
  };
}

function variantName(folder: ImageFolder, key: string, variant: 'large' | 'thumb'): string {
  return `${folder}/${key}-${variant}.webp`;
}
