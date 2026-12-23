import type { FieldPath, FieldValues, UseFormSetError } from 'react-hook-form';
import { isApiError } from '../api/client';

// Maps server validation errors onto form fields. Returns a message for a form-level
// Alert when there is no field to show the error on, or null when every field was known.
export function applyServerErrors<TFieldValues extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<TFieldValues>,
  knownFields: readonly string[],
): string | null {
  if (isApiError(error)) {
    const fields = error.fields;
    if (fields !== undefined) {
      let allKnown = true;
      for (const [name, message] of Object.entries(fields)) {
        if (knownFields.includes(name)) {
          setError(name as FieldPath<TFieldValues>, { type: 'server', message });
        } else {
          allKnown = false;
        }
      }
      if (allKnown) {
        return null;
      }
    }
    return error.message;
  }
  return 'Something went wrong';
}
