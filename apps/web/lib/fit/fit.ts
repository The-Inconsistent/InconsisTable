/** The CSS variable an element's type and gaps are sized by (`useFit`). */
export const FIT_VAR = "--fit";
/** The steps tried, in hundredths: a small fight is drawn larger than its CSS says, a crowded one smaller. */
export const FIT_MAX = 132;
export const FIT_MIN = 40;
export const FIT_STEP = 4;
/** The columns a side may take, tried in turn: as the CSS has it, then more (`data-cols`). */
export const FIT_COLS = ["", "2", "3"] as const;

/** The largest scale at which `fits` holds, trying from the largest down; the smallest when none does. */
export function fitScale(fits: (scale: number) => boolean): number {
  for (let step = FIT_MAX; step > FIT_MIN; step -= FIT_STEP) if (fits(step / 100)) return step / 100;
  fits(FIT_MIN / 100);
  return FIT_MIN / 100;
}
