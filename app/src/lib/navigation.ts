import type { SessionEndReason } from './last-user';

// Router state `RequireAuth` attaches when it sends a visitor to sign in, so the guard
// can return them to the page they were originally denied. `fromUserId` is the id of the
// user whose session ended right before the redirect; it is undefined for an anonymous
// deep link, where no session ended. `reason` distinguishes an explicit sign-out (which
// always lands on the home page) from an expired session.
export interface RedirectState {
  from?: { pathname: string; search: string };
  fromUserId?: number;
  reason?: SessionEndReason;
}

// The destination after sign-in. An explicit sign-out always goes home (the next sign-in,
// same user or not, must not reopen the page they left). Otherwise the remembered location
// is honoured only when it belongs to the person who just signed in (or when there was no
// previous user, i.e. an anonymous deep link): a different person lands on their own home
// page instead, which `HomeRedirect` turns into the owner dashboard or the restaurant list.
export function redirectTargetAfterSignIn(state: unknown, userId: number): string {
  if (typeof state !== 'object' || state === null) {
    return '/';
  }
  const redirect = state as RedirectState;
  if (redirect.reason === 'signout' || redirect.from === undefined) {
    return '/';
  }
  if (redirect.fromUserId !== undefined && redirect.fromUserId !== userId) {
    return '/';
  }
  return `${redirect.from.pathname}${redirect.from.search}`;
}
