"use client";
import { useLayoutEffect, useRef } from "react";

import { FIT_COLS, FIT_MIN, FIT_VAR, fitScale } from "@/lib/fit/fit";

/**
 * Fits what an element holds into its own box, for the TV, which nobody can scroll. It sets `--fit` to the largest step
 * at which nothing overflows, giving its rows more columns (`data-cols`) when that lets them be larger. When even the
 * smallest step overflows it hides `.combatant` rows from the bottom up, never the acting one, and writes `note` with
 * how many into the box's `.fight-more`.
 */
export function useFit<T extends HTMLElement>({ note }: { note: (count: number) => string }) {
  const ref = useRef<T>(null);
  // External system: the browser's layout, measured after every render, when the screen's size changes and once the
  // fonts are in. The box itself never changes with `--fit`, so the observer does not call itself.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rows = () => [...el.querySelectorAll<HTMLElement>(".combatant")];
    // Inside the box, and nothing in a row pushed out of its side of it.
    const fits = () =>
      el.scrollHeight <= el.clientHeight &&
      [...el.querySelectorAll(".combatant .who")].every((w) => w.scrollWidth <= w.clientWidth);
    const setCols = (cols: string) => (cols ? (el.dataset.cols = cols) : delete el.dataset.cols);
    const scaleTo = (scale: number) => {
      el.style.setProperty(FIT_VAR, String(scale));
      return fits();
    };

    // Puts every row back and clears the line that counts those left out.
    const restore = (line: HTMLElement | null) => {
      for (const r of rows()) r.hidden = false;
      if (!line) return;
      line.hidden = true;
      line.textContent = "";
    };

    // Hides the lowest row that is not acting, until what is left and the line that counts the rest are inside. Returns
    // how many it hid.
    const cut = (line: HTMLElement) => {
      line.hidden = false;
      let count = 0;
      while (!fits()) {
        const left = rows().filter((r) => !r.hidden && r.dataset.acting !== "true");
        if (left.length === 0) break;
        const bottom = new Map(left.map((r) => [r, r.getBoundingClientRect().bottom]));
        left.reduce((a, b) => (bottom.get(b)! >= bottom.get(a)! ? b : a)).hidden = true;
        line.textContent = note(++count);
      }
      return count;
    };

    const fit = () => {
      const line = el.querySelector<HTMLElement>(".fight-more");
      restore(line);
      let best = { cols: "", scale: 0 };
      for (const cols of FIT_COLS) {
        setCols(cols);
        const scale = fitScale(scaleTo);
        if (fits() && scale > best.scale) best = { cols, scale };
      }
      if (best.scale) {
        setCols(best.cols);
        scaleTo(best.scale);
        return;
      }
      if (!line) return;
      // Nothing holds them all: the columns that leave the fewest out, at the smallest size.
      const cutWith = (cols: string) => {
        restore(line);
        setCols(cols);
        scaleTo(FIT_MIN / 100);
        return cut(line);
      };
      let fewest = { cols: "", count: Infinity };
      for (const cols of FIT_COLS) {
        const count = cutWith(cols);
        if (count < fewest.count) fewest = { cols, count };
      }
      cutWith(fewest.cols);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    document.fonts.addEventListener("loadingdone", fit);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", fit);
    };
  });
  return ref;
}
