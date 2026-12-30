"use client";
import { useEffect, useLayoutEffect, useRef } from "react";

import { FIT_COLS, FIT_TOP, FIT_VAR, largestFit, scaleAt } from "@/lib/fit/fit";

type Note = (count: number) => string;
/** The last fit: what it was for, and what it chose. `shown` counts rows only when some were left out. */
type Fitted = { box: string; content: string; cols: string; step: number; shown: number | null };

/**
 * Fits what an element holds into its own box, for the TV, which nobody can scroll. It sets `--fit` to the largest step
 * at which nothing overflows, giving its rows more columns (`data-cols`) when that lets them be larger. When even the
 * smallest step overflows it hides `.combatant` rows from the bottom up, never the acting one, and writes `note` with
 * how many into the box's `.fight-more`.
 *
 * Every measurement lays the screen out again, which a TV does slowly: it measures only when what is drawn or the screen
 * changed, and starts from what fitted last.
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
  const box = `${el.clientWidth}x${el.clientHeight}:${rows.length}`;
  const written = line?.textContent ?? "";
  const content = `${el.textContent?.replace(written, "")}|${el.getElementsByTagName("*").length}|${acting}`;
  if (last && last.box === box && last.content === content) return last;
  // The same screen holding as many rows: what fitted last is the place to start.
  const near = last?.box === box ? last : null;
  const done = (chosen: Pick<Fitted, "cols" | "step" | "shown">) => ({ box, content, ...chosen });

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

  hide(new Set());
  if (near && near.shown === null) {
    setCols(near.cols);
    const step = largestFit({ lo: 0, hi: FIT_TOP, hint: near.step, ok: scaleTo });
    if (step !== null && step >= near.step) {
      scaleTo(step);
      return done({ cols: near.cols, step, shown: null });
    }
  }
  // Every column count, each only asked whether it beats the best so far.
  if (!near || near.shown === null) {
    let best: { cols: string; step: number } | null = null;
    for (const cols of FIT_COLS) {
      setCols(cols);
      const step = largestFit({ lo: best ? best.step + 1 : 0, hi: FIT_TOP, ok: scaleTo });
      if (step !== null) best = { cols, step };
    }
    if (best) {
      setCols(best.cols);
      scaleTo(best.step);
      return done({ ...best, shown: null });
    }
  }

  // Nothing holds them all: at the smallest size, leave out the lowest rows that are not acting.
  const others = rows.filter((_, i) => i !== acting);
  const cut = (cols: string, hint?: number) => {
    hide(new Set());
    setCols(cols);
    el.style.setProperty(FIT_VAR, String(scaleAt(0)));
    const bottom = new Map(others.map((r) => [r, r.getBoundingClientRect().bottom]));
    const highest = others.toSorted((a, b) => bottom.get(a)! - bottom.get(b)!);
    const show = (count: number) => {
      hide(new Set(highest.slice(count)));
      return fits();
    };
    const shown = largestFit({ lo: 0, hi: others.length, hint, ok: show }) ?? 0;
    return { shown, show };
  };
  if (near && near.shown !== null) {
    const again = cut(near.cols, near.shown);
    // Room for every row again: the sizes are worked out afresh.
    if (again.shown === others.length) return fit({ el, last: null, note });
    again.show(again.shown);
    return done({ cols: near.cols, step: 0, shown: again.shown });
  }
  let most = { cols: "" as string, shown: -1 };
  for (const cols of FIT_COLS) {
    const { shown } = cut(cols);
    if (shown > most.shown) most = { cols, shown };
  }
  cut(most.cols, most.shown).show(most.shown);
  return done({ cols: most.cols, step: 0, shown: most.shown });
}
