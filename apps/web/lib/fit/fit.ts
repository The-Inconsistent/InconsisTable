/** The CSS variable an element's type and gaps are sized by (`useFit`). */
export const FIT_VAR = "--fit";
/** The steps tried, in hundredths: a small fight is drawn larger than its CSS says, a crowded one smaller. */
export const FIT_MAX = 132;
export const FIT_MIN = 40;
export const FIT_STEP = 4;
/** The columns a side may take, tried in turn: as the CSS has it, then more (`data-cols`). */
export const FIT_COLS = ["", "2", "3"] as const;

/** The scales a fit may take are numbered from 0 (`FIT_MIN`) to this (`FIT_MAX`). */
export const FIT_TOP = (FIT_MAX - FIT_MIN) / FIT_STEP;
export const scaleAt = (step: number) => (FIT_MIN + step * FIT_STEP) / 100;

/**
 * The largest whole number from `lo` to `hi` that `ok` holds for, taking that what holds for one holds for every smaller
 * one; null when not even `lo` does. Each call of `ok` lays the screen out again, so it searches by halves, and when
 * `hint` is still the answer it asks twice.
 */
export function largestFit({
  lo,
  hi,
  hint,
  ok,
}: {
  lo: number;
  hi: number;
  hint?: number;
  ok: (n: number) => boolean;
}): number | null {
  let best: number | null = null;
  let low = lo;
  let high = hi;
  if (hint !== undefined && hint >= lo && hint <= hi) {
    if (ok(hint)) {
      if (hint === hi || !ok(hint + 1)) return hint;
      best = hint + 1;
      low = hint + 2;
    } else high = hint - 1;
  }
  while (low <= high) {
    const mid = Math.ceil((low + high) / 2);
    if (ok(mid)) {
      best = mid;
      low = mid + 1;
    } else high = mid - 1;
  }
  return best;
}
