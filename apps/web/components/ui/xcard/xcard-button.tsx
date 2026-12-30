"use client";
import { useTranslations } from "next-intl";

import { canInCampaign, type LiveState, type Me } from "@inconsistable/core-schema";

import type { XCardNote } from "@/hooks/use-xcard/use-xcard";

type XCardButtonProps = {
  me: Me;
  state: LiveState;
  note: XCardNote | null;
  onTouch: () => Promise<void>;
  /** The line in plain sight was tapped: it goes away, and nothing is sent. */
  onDismiss: () => void;
};

// A small corner button in the phone's header, never on the sheet: touch it and the table is told to skip or change
// what just happened, with no name attached. A touch that went through is said to a screen reader only, so the phone gives
// no one away; one that did not, or may not have, says why in plain sight. Gone when the table turned the X-Card off.
export function XCardButton({ me, state, note, onTouch, onDismiss }: XCardButtonProps) {
  const t = useTranslations("safety.card");
  if (!state.campaign.safety.xCard || !canInCampaign({ ctx: me, perm: "safety:signal" })) return null;
  return (
    <span className="xcard-spot">
      <button className="btn sm xcard-touch" onClick={onTouch} aria-label={t("touchLabel")}>
        {t("title")}
      </button>
      <span role="status">
        {note?.shown ? (
          <button key={note.id} className="xcard-refused" onClick={onDismiss}>
            {note.text}
          </button>
        ) : (
          note && (
            <span key={note.id} className="sr-only">
              {note.text}
            </span>
          )
        )}
      </span>
    </span>
  );
}
