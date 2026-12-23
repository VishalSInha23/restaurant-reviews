// Unique-violation detection. The driver wraps the original error, so the original error
// with `code`/`constraint` is either the thrown value or its `cause`. When `constraint` is
// given only a matching constraint counts. Another engine (e.g. MySQL reports errno 1062)
// changes only this file.
function matches(error: unknown, constraint: string | undefined): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const candidate = error as { code?: unknown; constraint?: unknown };
  if (candidate.code === '23505') {
    return constraint === undefined || candidate.constraint === constraint;
  }
  return false;
}

export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  if (matches(error, constraint)) {
    return true;
  }
  const cause =
    typeof error === 'object' && error !== null ? (error as { cause?: unknown }).cause : undefined;
  return matches(cause, constraint);
}
