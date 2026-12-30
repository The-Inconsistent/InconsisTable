"use client";
import { useTranslations } from "next-intl";

import { REQUEST_BAR_ID } from "@/components/gm/request-bar/constants";

type RequestCountProps = { count: number };

// REQUEST BAR: puts it on screen and in focus. At once, not a glide: a fight's page is long and a player is waiting.
const handleShow = () => {
  const bar = document.getElementById(REQUEST_BAR_ID);
  bar?.scrollIntoView({ block: "start" });
  bar?.focus({ preventScroll: true });
};

// How many spend requests wait, at the foot of the screen on every tab and however far the page is scrolled (#402). Last
// in the page, so its arrival moves nothing under the GM's finger. The live region stays mounted while empty: a screen
// reader only tells what changes inside a region it already knows.
export function RequestCount({ count }: RequestCountProps) {
  const t = useTranslations("spendRequest");
  return (
    <div className="request-count" role="status">
      {count > 0 && (
        <button className="btn primary" onClick={handleShow}>
          {t("show", { count })}
        </button>
      )}
    </div>
  );
}
