"use client";
import { useLayoutEffect, useRef } from "react";

import { FIT_VAR, fitScale } from "@/lib/fit/fit";

/**
 * Fits what an element holds into its own box: sets `--fit` on it, the largest step at which nothing overflows. Its CSS
 * sizes its type and gaps by `--fit`. For the TV, which nobody can scroll.
 */
export function useFit<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  // External system: the browser's layout, measured after every render, when the screen's size changes and once the
  // fonts are in. The box itself never changes with `--fit`, so the observer does not call itself.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () =>
      fitScale((scale) => {
        el.style.setProperty(FIT_VAR, String(scale));
        return el.scrollHeight <= el.clientHeight;
      });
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
