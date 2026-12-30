"use client";
import { useEffect, useLayoutEffect, useRef } from "react";

import { FIT_COLS, FIT_TOP, FIT_VAR, largestFit, scaleAt } from "@/lib/fit/fit";

type Note = (count: number) => string;
/** The last fit: what it was for, and what it chose. `shown` counts rows only when some were left out. */
type Fitted = { key: string; cols: string; step: number; shown: number | null };
/**
 * Fits what an element holds into its own box, for the TV, which nobody can scroll. It sets `--fit` to the largest step
 * at which nothing overflows, giving its rows more columns (`data-cols`) when that lets them be larger. When even the
 * smallest step overflows it hides `.combatant` rows from the bottom up, never the acting one, and writes `note` with
 * how many into the box's `.fight-more`.
 *
 * Every measurement lays the screen out again, which a TV does slowly: it measures only when what is drawn or the screen
 * changed. What it chooses is what a screen opened now would choose; what fitted last only says where to look first.
 */
export function useFit<T extends HTMLElement>({ note }: { note: Note }) {
  const ref = useRef<T>(null);
  const last = useRef<Fitted | null>(null);
  const noteRef = useRef(note);
  // External system: the browser's layout. A render that changed nothing drawn measures nothing.
  useLayoutEffect(() => {
    noteRef.current = note;
    if (ref.current) last.current = fit({ el: ref.current, last: last.current, note });
  });
  // External system: the screen's size and the fonts, which change what fits without a render.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      last.current = fit({ el, last: last.current, note: noteRef.current });
    });
    const refit = () => {
      last.current = fit({ el, last: null, note: noteRef.current });
    };
    observer.observe(el);
    document.fonts.addEventListener("loadingdone", refit);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", refit);
    };
  }, []);
  return ref;
}

function fit({ el, last, note }: { el: HTMLElement; last: Fitted | null; note: Note }): Fitted {
  const rows = [...el.querySelectorAll<HTMLElement>(".combatant")];
  const line = el.querySelector<HTMLElement>(".fight-more");
  const acting = rows.findIndex((r) => r.dataset.acting === "true");
  const written = line?.textContent ?? "";
  const drawn = `${el.textContent?.replace(written, "")}|${el.getElementsByTagName("*").length}|${acting}`;
  const key = `${el.clientWidth}x${el.clientHeight}|${drawn}`;
  if (last?.key === key) return last;

  // Inside the box, and nothing in a row pushed out of its side of it.
  const fits = () =>
    el.scrollHeight <= el.clientHeight &&
    [...el.querySelectorAll(".combatant .who")].every((w) => w.scrollWidth <= w.clientWidth);
  const setCols = (cols: string) => (cols ? (el.dataset.cols = cols) : delete el.dataset.cols);
  const scaleTo = (step: number) => {
    el.style.setProperty(FIT_VAR, String(scaleAt(step)));
    return fits();
  };
  const hide = (out: ReadonlySet<HTMLElement>) => {
    for (const r of rows) r.hidden = out.has(r);
    if (!line) return;
    line.hidden = out.size === 0;
    line.textContent = out.size === 0 ? "" : note(out.size);
  };

  // Every column count is asked, since any change can make another one the best: the largest step wins, the fewer
  // columns on a tie. The last one goes first, so the others are each asked only once whether they beat it.
  hide(new Set());
  const lastFirst = FIT_COLS.toSorted((a, b) => Number(b === last?.cols) - Number(a === last?.cols));
  let best: { cols: (typeof FIT_COLS)[number]; step: number } | null = null;
  for (const cols of lastFirst) {
    const beats = best === null ? 0 : best.step + (FIT_COLS.indexOf(cols) < FIT_COLS.indexOf(best.cols) ? 0 : 1);
    if (beats > FIT_TOP) continue;
    setCols(cols);
    const hint = cols === last?.cols && last.step >= beats ? last.step : last ? beats : undefined;
    const step = largestFit({ lo: beats, hi: FIT_TOP, hint, ok: scaleTo });
    if (step !== null) best = { cols, step };
  }
  if (best) {
    setCols(best.cols);
    scaleTo(best.step);
    return { key, ...best, shown: null };
  }

  // Nothing holds them all: at the smallest size, leave out the lowest rows that are not acting. The columns that keep
  // the most rows win, chosen the same way as the size above.
  const others = rows.filter((_, i) => i !== acting);
  const cut = (cols: (typeof FIT_COLS)[number]) => {
    hide(new Set());
    setCols(cols);
    el.style.setProperty(FIT_VAR, String(scaleAt(0)));
    const bottom = new Map(others.map((r) => [r, r.getBoundingClientRect().bottom]));
    const highest = others.toSorted((a, b) => bottom.get(a)! - bottom.get(b)!);
    return (count: number) => {
      hide(new Set(highest.slice(count)));
      return fits();
    };
  };
  let most: { cols: (typeof FIT_COLS)[number]; shown: number } | null = null;
  for (const cols of lastFirst) {
    const beats: number =
      most === null ? 0 : most.shown + (FIT_COLS.indexOf(cols) < FIT_COLS.indexOf(most.cols) ? 0 : 1);
    if (beats > others.length) continue;
    const hint = cols === last?.cols ? (last.shown ?? undefined) : most ? beats : undefined;
    const shown = largestFit({ lo: beats, hi: others.length, hint, ok: cut(cols) });
    if (shown !== null) most = { cols, shown };
  }
  most ??= { cols: FIT_COLS[0], shown: 0 };
  cut(most.cols)(most.shown);
  return { key, cols: most.cols, step: 0, shown: most.shown };
}
