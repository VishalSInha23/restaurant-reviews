import { randomBytes } from 'node:crypto';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Storage } from './storage';

// Only names this pipeline generates are accepted, so a crafted name cannot escape the
// upload directory. The single folder part keeps restaurant and user images apart while
// staying one level deep. Keep in sync with S3Storage.
const NAME_PATTERN = /^[a-z]+\/[a-z0-9-]+\.webp$/;

function assertValidName(name: string): void {
  if (!NAME_PATTERN.test(name)) {
    throw new Error(`Invalid storage name: ${name}`);
  }
}

// Writes to `UPLOAD_DIR`; Fastify serves the directory at `/uploads/*`.
export class LocalStorage implements Storage {
  constructor(private readonly dir: string) {}

  async put(name: string, data: Buffer, _contentType: string): Promise<void> {
    assertValidName(name);
    const target = join(this.dir, name);
    // Create the variant's folder (`restaurant/` or `user/`); `recursive` also makes the
    // upload root, so a first-ever write needs no separate mkdir.
    await mkdir(dirname(target), { recursive: true });
    // Write to a sibling temp file then rename, so readers never see a partial image.
    const temp = `${target}.tmp-${randomBytes(8).toString('hex')}`;
    await writeFile(temp, data);
    await rename(temp, target);
  }

  async delete(name: string): Promise<void> {
    assertValidName(name);
    try {
      await unlink(join(this.dir, name));
    } catch (error) {
      // A missing object is not an error.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw error;
      }
    }
  }

  publicUrl(name: string): string {
    assertValidName(name);
    return `/uploads/${name}`;
  }

  readonly publicOrigin = null;
}
