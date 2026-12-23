import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiFetch, isApiError } from '../src/api/client';

type FetchMock = ReturnType<
  typeof vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>
>;

function mockFetch(): FetchMock {
  const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function firstCall(fetchMock: FetchMock): [input: RequestInfo | URL, init?: RequestInit] {
  const call = fetchMock.mock.calls[0];
  if (call === undefined) {
    throw new Error('fetch was not called');
  }
  return call;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('apiFetch', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns parsed JSON on success, with the API prefix and same-origin credentials', async () => {
    const fetchMock = mockFetch().mockResolvedValue(jsonResponse({ ok: true }));

    const result = await apiFetch<{ ok: boolean }>('/restaurants');

    expect(result).toEqual({ ok: true });
    const [url, init] = firstCall(fetchMock);
    expect(url).toBe('/api/restaurants');
    expect(init?.credentials).toBe('same-origin');
  });

  it('returns undefined for a 204 response', async () => {
    mockFetch().mockResolvedValue(new Response(null, { status: 204 }));

    await expect(apiFetch('/restaurants/1/reviews')).resolves.toBeUndefined();
  });

  it('throws an ApiError built from the response body', async () => {
    mockFetch().mockResolvedValue(
      jsonResponse(
        {
          error: { code: 'VALIDATION_ERROR', message: 'Invalid input', fields: { email: 'Taken' } },
        },
        400,
      ),
    );

    const error = await apiFetch('/auth/register').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
      message: 'Invalid input',
      fields: { email: 'Taken' },
    });
  });

  it('falls back to INTERNAL_ERROR when the error body is not JSON', async () => {
    mockFetch().mockResolvedValue(
      new Response('<html>oops</html>', {
        status: 500,
        headers: { 'content-type': 'text/html' },
      }),
    );

    const error = await apiFetch('/restaurants').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 500,
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong',
    });
  });

  it('maps a fetch rejection to a network ApiError', async () => {
    mockFetch().mockRejectedValue(new Error('offline'));

    const error = await apiFetch('/restaurants').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it('rethrows an AbortError unchanged', async () => {
    const abortError = new DOMException('Aborted', 'AbortError');
    mockFetch().mockRejectedValue(abortError);

    await expect(apiFetch('/restaurants', { signal: new AbortController().signal })).rejects.toBe(
      abortError,
    );
  });

  it('sends JSON with a content-type header and stringified body', async () => {
    const fetchMock = mockFetch().mockResolvedValue(jsonResponse({}));

    await apiFetch('/auth/login', { method: 'POST', json: { email: 'a@b.c' } });

    const [, init] = firstCall(fetchMock);
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(JSON.stringify({ email: 'a@b.c' }));
    expect((init?.headers as Record<string, string>)['content-type']).toBe('application/json');
  });

  it('sends a form as-is without a content-type header', async () => {
    const fetchMock = mockFetch().mockResolvedValue(jsonResponse({}));
    const form = new FormData();
    form.append('title', 'Pizza');

    await apiFetch('/restaurants', { method: 'POST', form });

    const [, init] = firstCall(fetchMock);
    expect(init?.body).toBe(form);
    expect((init?.headers as Record<string, string>)['content-type']).toBeUndefined();
  });

  it('sends a bodiless DELETE without a content-type header', async () => {
    const fetchMock = mockFetch().mockResolvedValue(new Response(null, { status: 204 }));

    await apiFetch('/restaurants/1', { method: 'DELETE' });

    const [, init] = firstCall(fetchMock);
    expect(init?.body).toBeUndefined();
    expect(init?.headers).toEqual({});
  });
});

describe('isApiError', () => {
  it('narrows ApiError and can match a status', () => {
    expect(isApiError(new ApiError(404, 'NOT_FOUND', 'x'))).toBe(true);
    expect(isApiError(new ApiError(404, 'NOT_FOUND', 'x'), 404)).toBe(true);
    expect(isApiError(new ApiError(404, 'NOT_FOUND', 'x'), 500)).toBe(false);
    expect(isApiError(new Error('x'))).toBe(false);
  });
});
