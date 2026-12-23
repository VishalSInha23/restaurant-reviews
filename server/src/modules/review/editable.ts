// The instant until which the author may edit or delete their review: `createdAt` plus the
// configured window. A zero-minute window disables editing, so it yields null. The value is
// only attached when the viewer is the review's author. The strict-deadline check lives in
// core (`isWithinEditWindow`), shared with the app.
export function editableUntil(createdAt: Date, windowMinutes: number): string | null {
  if (windowMinutes === 0) {
    return null;
  }
  return new Date(createdAt.getTime() + windowMinutes * 60_000).toISOString();
}
