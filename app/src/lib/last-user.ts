// Kept framework-free (like session-events) so the query client and the auth guards can
// share it outside React.
export type SessionEndReason = 'signout' | 'expired';

interface EndedSession {
  userId: number;
  reason: SessionEndReason;
}

let endedSession: EndedSession | null = null;

// The session that just ended belonged to `userId`, for `reason`. `RequireAuth` captures this
// in router state so `RequireGuest` can tell an explicit sign-out (always home) from an
// expired session (the same user may return to their remembered page). `null` clears the
// record (a fresh sign-in makes it stale).
export function recordSessionEnd(
  userId: number | null,
  reason: SessionEndReason = 'expired',
): void {
  endedSession = userId === null ? null : { userId, reason };
}

// The recorded user id, or `null` when no session ended. Read-only: `RequireAuth` reads it
// while rendering, so it must not clear the record (StrictMode renders twice, and clearing
// on the first pass would drop the id on the second). A sign-in clears it via
// `recordSessionEnd(null)`; until then it is harmless — at worst the next anonymous
// visitor lands on their home page instead of a deep link, and a reload drops it.
export function sessionEndedUserId(): number | null {
  return endedSession?.userId ?? null;
}

// Why the recorded session ended, or `null` when no session ended (an anonymous deep link).
export function sessionEndReason(): SessionEndReason | null {
  return endedSession?.reason ?? null;
}
