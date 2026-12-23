import { describe, expect, it } from 'vitest';
import { pageTitle } from '../src/lib/page-title';

describe('pageTitle', () => {
  it('joins the page and the app name', () => {
    expect(pageTitle('Sign in', 'Restaurant Reviews')).toBe('Sign in | Restaurant Reviews');
  });

  it('returns just the app name when there is no page', () => {
    expect(pageTitle(undefined, 'Restaurant Reviews')).toBe('Restaurant Reviews');
  });

  it('treats a blank page name as no page', () => {
    expect(pageTitle('   ', 'Restaurant Reviews')).toBe('Restaurant Reviews');
  });
});
