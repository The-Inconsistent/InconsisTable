"use client";
import { useEffect, useRef, type ReactNode } from "react";

type MenuProps = { label: string; children: ReactNode };

// The "⋯" menu: what is seldom needed, one tap away and folded otherwise, so it takes the room of a single button. It
// closes on Escape or a tap anywhere else.
export function Menu({ label, children }: MenuProps) {
  const menu = useRef<HTMLDetailsElement>(null);

  // Syncs with the page: a tap outside, or Escape, folds the menu.
  useEffect(() => {
    const close = (e: Event) => {
      const el = menu.current;
      if (!el?.open) return;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !el.contains(e.target as Node)) el.open = false;
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);

  // On opening, the card stays on the screen: under the button's right edge where it fits, else moved in from the edge
  // (a phone's band wraps the button to the left, where a right-aligned card would run off it).
  const handleToggle = () => {
    const el = menu.current;
    const pop = el?.querySelector<HTMLElement>(".menu-pop");
    if (!el?.open || !pop) return;
    pop.style.removeProperty("left");
    pop.style.removeProperty("right");
    const box = el.getBoundingClientRect();
    const edge = 8;
    const left = Math.min(Math.max(box.right - pop.offsetWidth, edge), window.innerWidth - edge - pop.offsetWidth);
    if (left === box.right - pop.offsetWidth) return;
    pop.style.left = `${left - box.left}px`;
    pop.style.right = "auto";
  };

  return (
    <details ref={menu} className="menu" onToggle={handleToggle}>
      <summary className="btn" aria-label={label}>
        <span aria-hidden="true">⋯</span>
      </summary>
      <div className="menu-pop card">{children}</div>
    </details>
  );
}
