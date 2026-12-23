import { DeleteObjectCommand, PutObjectCommand, type S3Client } from '@aws-sdk/client-s3';
import type { Storage } from './storage';

// Same allow-list as LocalStorage: only server-generated variant names are accepted.
const NAME_PATTERN = /^[a-z]+\/[a-z0-9-]+\.webp$/;
const CACHE_CONTROL = 'public, max-age=31536000, immutable';

function assertValidName(name: string): void {
  if (!NAME_PATTERN.test(name)) {
    throw new Error(`Invalid storage name: ${name}`);
  }
}

export interface S3StorageOptions {
  client: S3Client;
  bucket: string;
  keyPrefix: string;
  publicBaseUrl: string;
}

// Stores variants in S3-compatible object storage and serves them through a CDN or public
// bucket URL. The `/uploads` route is not registered for this driver.
export class S3Storage implements Storage {
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly keyPrefix: string;
  private readonly publicBaseUrl: string;

  constructor(options: S3StorageOptions) {
    this.client = options.client;
    this.bucket = options.bucket;
    this.keyPrefix = options.keyPrefix;
    this.publicBaseUrl = options.publicBaseUrl;
  }

  async put(name: string, data: Buffer, contentType: string): Promise<void> {
    assertValidName(name);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: this.keyPrefix + name,
        Body: data,
        ContentType: contentType,
        CacheControl: CACHE_CONTROL,
      }),
    );
  }

  async delete(name: string): Promise<void> {
    assertValidName(name);
    // S3 delete of a missing key succeeds, matching the Storage contract.
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: this.keyPrefix + name }),
    );
  }

  publicUrl(name: string): string {
    assertValidName(name);
    return `${this.publicBaseUrl}/${this.keyPrefix}${name}`;
  }

  get publicOrigin(): string {
    return new URL(this.publicBaseUrl).origin;
  }
}
