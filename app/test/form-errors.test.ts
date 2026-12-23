import type { UseFormSetError } from 'react-hook-form';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/api/client';
import { applyServerErrors } from '../src/lib/form-errors';

interface FormValues {
  email: string;
  password: string;
}

function createSetError(): UseFormSetError<FormValues> {
  return vi.fn() as unknown as UseFormSetError<FormValues>;
}

describe('applyServerErrors', () => {
  it('applies known fields and returns null', () => {
    const setError = createSetError();
    const error = new ApiError(400, 'VALIDATION_ERROR', 'Invalid input', {
      email: 'Already used',
    });

    const result = applyServerErrors<FormValues>(error, setError, ['email', 'password']);

    expect(result).toBeNull();
    expect(setError).toHaveBeenCalledTimes(1);
    expect(setError).toHaveBeenCalledWith('email', { type: 'server', message: 'Already used' });
  });

  it('returns the message when a field is unknown', () => {
    const setError = createSetError();
    const error = new ApiError(400, 'VALIDATION_ERROR', 'Invalid input', { image: 'Too large' });

    const result = applyServerErrors<FormValues>(error, setError, ['email', 'password']);

    expect(result).toBe('Invalid input');
    expect(setError).not.toHaveBeenCalled();
  });

  it('returns the message for an ApiError without fields', () => {
    const setError = createSetError();
    const error = new ApiError(401, 'INVALID_CREDENTIALS', 'Wrong email or password');

    expect(applyServerErrors<FormValues>(error, setError, ['email', 'password'])).toBe(
      'Wrong email or password',
    );
    expect(setError).not.toHaveBeenCalled();
  });

  it('returns a generic message for non-API errors', () => {
    const setError = createSetError();

    expect(applyServerErrors<FormValues>(new Error('boom'), setError, ['email'])).toBe(
      'Something went wrong',
    );
  });
});
