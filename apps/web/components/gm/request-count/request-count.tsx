"use client";
import { useTranslations } from "next-intl";

import { REQUEST_BAR_ID } from "@/components/gm/request-bar/constants";

type RequestCountProps = {
  count: number;
  /** In the fight, the requests open and close under the button; without it, the button jumps to the strip. */
  panel?: { open: boolean; onToggle: () => void };
};

// REQUEST BAR: puts it on screen and in focus. At once, not a glide: a fight's page is long and a player is waiting.
const handleShow = () => {
  // In a fight under an open sheet there is no strip: the button hidden under the sheet opens the fight bar's list.
  document.querySelector<HTMLButtonElement>(".fightbar .request-count > button")?.click();
  const bar = document.getElementById(REQUEST_BAR_ID);
  bar?.scrollIntoView({ block: "start" });
  bar?.focus({ preventScroll: true });
};

// How many spend requests wait, in view however far the page is scrolled (#402). In the fight it has a slot of its own in
// the fight bar, so its arrival neither covers nor moves a control; on the other tabs, which have no such bar, it stands
// at the foot of the screen (globals.css shows one of the two). The live region stays mounted while empty: a screen reader
// only tells what changes inside a region it already knows.
export function RequestCount({ count, panel }: RequestCountProps) {
  const t = useTranslations("spendRequest");
  return (
    <div className="request-count" role="status">
      {count > 0 && (
        <button
          className="btn primary"
          aria-expanded={panel?.open}
          aria-controls={panel?.open ? REQUEST_BAR_ID : undefined}
          onClick={panel?.onToggle ?? handleShow}
        >
          {t(panel?.open ? "hide" : "show", { count })}
        </button>
      )}
    </div>
  );
}
