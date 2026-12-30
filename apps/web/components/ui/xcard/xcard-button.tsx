"use client";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

import { canInCampaign, type LiveState, type Me } from "@inconsistable/core-schema";

import type { Send } from "@/hooks/use-table/use-table";

type XCardButtonProps = { me: Me; state: LiveState; send: Send };

// How long the line stays. A refusal is read, not only heard, so it stays as long as the app's other notices.
const SENT_MS = 4000;
const REFUSED_MS = 8000;

// A small corner button in the phone's header, never on the sheet: touch it and the table is told to skip or change
// what just happened, with no name attached. A touch that went through is said to a screen reader only, so the phone gives
// no one away; one that did not says why in plain sight. Gone when the table turned the X-Card off.
export function XCardButton({ me, state, send }: XCardButtonProps) {
  const t = useTranslations("safety.card");
  const [note, setNote] = useState<{ text: string; refused: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  if (!state.campaign.safety.xCard || !canInCampaign({ ctx: me, perm: "safety:signal" })) return null;
  // Sends the touch, then says how it went. Only the latest touch's timer takes the line away.
  const handleTouch = async () => {
    const r = await send({ type: "safety.xcard" });
    clearTimeout(timer.current);
    setNote(r.ok ? { text: t("sent"), refused: false } : { text: r.error, refused: true });
    timer.current = setTimeout(() => setNote(null), r.ok ? SENT_MS : REFUSED_MS);
  };
  return (
    <span className="xcard-spot">
      <button className="btn sm xcard-touch" onClick={handleTouch} aria-label={t("touchLabel")}>
        {t("title")}
      </button>
      <span className={note?.refused ? "xcard-refused" : "sr-only"} role="status">
        {note?.text}
      </span>
    </span>
  );
}
