import { describe, expect, it } from 'vitest';
import { REVIEW_EDIT_UI_MARGIN_MINUTES, isWithinEditWindow, uiEditMarginMs } from '../src/index';

const CREATED = '2026-01-02T03:00:00.000Z';
const FIFTEEN_MIN_DEADLINE = '2026-01-02T03:15:00.000Z';
const ONE_MIN_DEADLINE = '2026-01-02T03:01:00.000Z';

describe('isWithinEditWindow', () => {
  it('is true before the deadline', () => {
    expect(
      isWithinEditWindow(FIFTEEN_MIN_DEADLINE, new Date('2026-01-02T03:14:59.000Z').getTime()),
    ).toBe(true);
  });

  it('is false at and after the deadline', () => {
    const at = new Date(FIFTEEN_MIN_DEADLINE).getTime();
    expect(isWithinEditWindow(FIFTEEN_MIN_DEADLINE, at)).toBe(false);
    expect(isWithinEditWindow(FIFTEEN_MIN_DEADLINE, at + 1000)).toBe(false);
  });

  it('subtracts the margin from the deadline', () => {
    const twoMinBefore = new Date('2026-01-02T03:13:00.000Z').getTime();
    expect(isWithinEditWindow(FIFTEEN_MIN_DEADLINE, twoMinBefore, 120_000)).toBe(false);
    expect(isWithinEditWindow(FIFTEEN_MIN_DEADLINE, twoMinBefore - 1, 120_000)).toBe(true);
  });

  it('is false for a null or unparseable deadline', () => {
    expect(isWithinEditWindow(null, 0)).toBe(false);
    expect(isWithinEditWindow('not a date', Date.now())).toBe(false);
  });
});

describe('uiEditMarginMs', () => {
  it('caps a long window at the configured margin (15 minutes -> 2 minutes)', () => {
    expect(uiEditMarginMs(CREATED, FIFTEEN_MIN_DEADLINE)).toBe(
      REVIEW_EDIT_UI_MARGIN_MINUTES * 60_000,
    );
  });

  it('caps a short window at half of it (1 minute -> 30 seconds)', () => {
    expect(uiEditMarginMs(CREATED, ONE_MIN_DEADLINE)).toBe(30_000);
  });

  it('is zero without a deadline or a usable window', () => {
    expect(uiEditMarginMs(CREATED, null)).toBe(0);
    expect(uiEditMarginMs('not a date', FIFTEEN_MIN_DEADLINE)).toBe(0);
    expect(uiEditMarginMs('2026-01-02T03:00:00.000Z', CREATED)).toBe(0);
  });
});
