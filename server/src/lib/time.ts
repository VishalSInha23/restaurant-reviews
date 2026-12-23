// Rounds a duration in milliseconds to 3 decimals (0.7452080000002752 -> 0.745).
export function roundMs(ms: number): number {
  return Math.round(ms * 1000) / 1000;
}
