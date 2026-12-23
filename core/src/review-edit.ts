import { REVIEW_EDIT_UI_MARGIN_MINUTES } from './constants';

// The single "is it still editable" rule, shared by the server (which enforces the exact
// deadline) and the app (which hides the buttons). True when `nowMs` is strictly before the
// deadline minus `marginMs`. A null deadline (not the author, or editing disabled) is never
// editable, and an unparseable one is treated the same way.
export function isWithinEditWindow(
  editableUntil: string | null,
  nowMs: number,
  marginMs = 0,
): boolean {
  if (editableUntil === null) {
    return false;
  }
  const deadline = new Date(editableUntil).getTime();
  return Number.isFinite(deadline) && nowMs < deadline - marginMs;
}

// The safety margin the app subtracts from the deadline before hiding Edit/Delete. Capped at
// half the window so a short window (for example one minute while testing) still shows the
// buttons for half of it. Returns 0 for a null deadline or a non-positive/unparseable window.
export function uiEditMarginMs(createdAt: string, editableUntil: string | null): number {
  if (editableUntil === null) {
    return 0;
  }
  const created = new Date(createdAt).getTime();
  const deadline = new Date(editableUntil).getTime();
  if (!Number.isFinite(created) || !Number.isFinite(deadline)) {
    return 0;
  }
  const windowMs = deadline - created;
  if (windowMs <= 0) {
    return 0;
  }
  return Math.min(REVIEW_EDIT_UI_MARGIN_MINUTES * 60_000, windowMs / 2);
}
