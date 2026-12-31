"use client";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";

type SideDrawerProps = {
  /** The dialog's name. */
  label: string;
  /** The head's content: a heading, a sub-line, tabs or a picker. */
  head: ReactNode;
  /** The body: the caller's `.side-drawer-body`, which scrolls. */
  children: ReactNode;
  /** Buttons in the foot, before CLOSE. */
  actions?: ReactNode;
  /** CLOSE's accessible name, naming what it closes. */
  closeLabel: string;
  /** CLOSE's word where it does something else, as CANCEL on a form. */
  closeText?: string;
  onClose: () => void;
  /** A sheet opened from the drawer is up: Escape is that sheet's, not the drawer's. */
  paused?: boolean;
};

// The side drawer (house decision #222, as Auspex's dossier): one parchment panel from the right edge with a head, a
// body and a foot. Like the bottom sheet it has no backdrop and holds no focus, so the table stays in reach; focus goes to
// CLOSE when it opens and back to what opened it when it closes, and Escape puts it away.
export function SideDrawer({
  label,
  head,
  children,
  actions,
  closeLabel,
  closeText,
  onClose,
  paused = false,
}: SideDrawerProps) {
  const t = useTranslations("bottomSheet");
  const close = useRef<HTMLButtonElement>(null);
  const [trigger] = useState(() => (typeof document === "undefined" ? null : document.activeElement));
  // External system: the document's focus, into the drawer and back to what opened it.
  useEffect(() => {
    // The drawer is on the screen already, or stands beside the list: focus never scrolls the page under it.
    close.current?.focus({ preventScroll: true });
    return () => {
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, [trigger]);
  // External system: the document's keys. Escape closes the drawer wherever focus is (a button that went away leaves it
  // on the page), unless a sheet opened from it is up; a sheet above it stops its own Escape first.
  const closeRef = useRef(onClose);
  const pausedRef = useRef(paused);
  useEffect(() => {
    closeRef.current = onClose;
    pausedRef.current = paused;
  });
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      // What is open over the drawer (a sheet, a menu, the @ picker, a print dialog) took this Escape.
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("dialog:modal")) return;
      if (!pausedRef.current) closeRef.current();
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, []);

  return (
    <aside className="side-drawer" role="dialog" aria-label={label}>
      <header className="side-drawer-head">{head}</header>
      {children}
      <footer className="side-drawer-foot">
        {actions}
        <button ref={close} className="btn" onClick={onClose} aria-label={closeLabel}>
          {closeText ?? t("close")}
        </button>
      </footer>
    </aside>
  );
}
