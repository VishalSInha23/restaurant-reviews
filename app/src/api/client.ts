import { API_PREFIX, errorBodySchema } from '@restaurants/core';

// Error thrown for every non-2xx API response and for network failures (status 0).
// `code` is a plain string because the client may not know every server error code.
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields?: Record<string, string>;

  constructor(status: number, code: string, message: string, fields?: Record<string, string>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export interface ApiFetchOptions {
  method?: string;
  json?: unknown;
  form?: FormData;
  signal?: AbortSignal;
}

// An aborted request is not a failure to report: the caller asked for it.
function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name: unknown }).name === 'AbortError'
  );
}

export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  let body: BodyInit | undefined;

  if (options.json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(options.json);
  } else if (options.form !== undefined) {
    // Let the browser set the multipart boundary: never set content-type for a form.
    body = options.form;
  }
  // No `json`/`form` means no body and no content-type. Fastify rejects a request that
  // declares a JSON body but sends none, which is exactly what DELETE does.

  let response: Response;
  try {
    response = await fetch(API_PREFIX + path, {
      method: options.method,
      headers,
      body,
      credentials: 'same-origin',
      signal: options.signal,
    });
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server. Check your connection.');
  }

  if (response.status === 204) {
    return undefined as T;
  }

  if (response.ok) {
    return (await response.json()) as T;
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    parsed = undefined;
  }

  const result = errorBodySchema.safeParse(parsed);
  if (result.success) {
    const { code, message, fields } = result.data.error;
    throw new ApiError(response.status, code, message, fields);
  }
  throw new ApiError(response.status, 'INTERNAL_ERROR', 'Something went wrong');
}

// Narrows an unknown error to ApiError, optionally for a specific HTTP status.
export function isApiError(error: unknown, status?: number): error is ApiError {
  return error instanceof ApiError && (status === undefined || error.status === status);
}
