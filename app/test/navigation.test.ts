import { describe, expect, it } from 'vitest';
import { redirectTargetAfterSignIn } from '../src/lib/navigation';

describe('redirectTargetAfterSignIn', () => {
  const from = { pathname: '/restaurants/6', search: '' };

  it('goes home with no remembered state', () => {
    expect(redirectTargetAfterSignIn(null, 5)).toBe('/');
    expect(redirectTargetAfterSignIn(undefined, 5)).toBe('/');
    expect(redirectTargetAfterSignIn({}, 5)).toBe('/');
  });

  it('goes back to the deep link for an anonymous visitor', () => {
    expect(redirectTargetAfterSignIn({ from }, 5)).toBe('/restaurants/6');
    expect(
      redirectTargetAfterSignIn({ from: { pathname: '/restaurants', search: '?page=2' } }, 5),
    ).toBe('/restaurants?page=2');
  });

  it('returns the same user to their remembered page after expiry', () => {
    expect(redirectTargetAfterSignIn({ from, fromUserId: 5 }, 5)).toBe('/restaurants/6');
    expect(redirectTargetAfterSignIn({ from, fromUserId: 5, reason: 'expired' }, 5)).toBe(
      '/restaurants/6',
    );
  });

  it('sends a different user home instead of to the previous user page', () => {
    expect(redirectTargetAfterSignIn({ from, fromUserId: 5 }, 9)).toBe('/');
  });

  it('always goes home after an explicit sign-out', () => {
    expect(redirectTargetAfterSignIn({ reason: 'signout' }, 5)).toBe('/');
    // A stale `from` must not reopen the page the user signed out from.
    expect(redirectTargetAfterSignIn({ from, fromUserId: 5, reason: 'signout' }, 5)).toBe('/');
  });
});
