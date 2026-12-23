import type { FastifyRequest } from 'fastify';
import { badRequest } from './errors';

export interface MultipartForm {
  fields: Record<string, string>;
  // Every non-empty file part, in upload order.
  files: Buffer[];
  // The first file, or null; kept for callers that accept a single file.
  file: Buffer | null;
}

export interface ReadMultipartOptions {
  // The single file part we accept; any other file field name is an error.
  fileField?: string;
  // Most files accepted for `fileField`; more -> 400 with a field error. The plugin's global
  // limit stays at one file, this raises it per request.
  maxFiles?: number;
}

// Non-file parts allowed next to the files; matches the plugin's global `fields` limit.
const MAX_FIELDS = 10;

// Parses a multipart form into plain text fields plus the (optional) uploaded file. The
// multipart limits (file size, file count, field size) are enforced by the plugin while
// the parts stream, so oversize input rejects before we allocate much.
export async function readMultipartForm(
  request: FastifyRequest,
  options: ReadMultipartOptions = {},
): Promise<MultipartForm> {
  // Uploads only accept multipart/form-data (spec 04-auth). Without this check a JSON body
  // would reach `request.parts()` and surface as an opaque media-type error.
  if (!request.isMultipart()) {
    throw badRequest('Unsupported content type');
  }

  const fileField = options.fileField ?? 'image';
  const maxFiles = options.maxFiles ?? 1;
  const fields: Record<string, string> = {};
  const files: Buffer[] = [];
  let fileParts = 0;

  // The plugin limit is one above `maxFiles` so an extra file reaches the check below and
  // gets a field error, instead of the plugin's generic 413.
  const limits = { files: maxFiles + 1, parts: MAX_FIELDS + maxFiles + 1 };
  for await (const part of request.parts({ limits })) {
    if (part.type === 'file') {
      if (part.fieldname !== fileField) {
        throw badRequest('Invalid input', { [part.fieldname]: 'Unexpected file' });
      }
      fileParts += 1;
      if (fileParts > maxFiles) {
        throw badRequest('Invalid input', {
          [fileField]: `At most ${maxFiles} ${maxFiles === 1 ? 'file' : 'files'}`,
        });
      }
      const buffer = await part.toBuffer();
      // An empty upload is treated as "no file" so optional-image updates can send a blank.
      if (buffer.length > 0) {
        files.push(buffer);
      }
    } else {
      fields[part.fieldname] = String(part.value);
    }
  }

  return { fields, files, file: files[0] ?? null };
}
