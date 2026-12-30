"use client";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

import type { Send } from "@/hooks/use-table/use-table";

// How long the line stays. One that needs reading stays longer than one that is only heard.
const SENT_MS = 4000;
const UNSENT_MS = 12_000;
// How long a touch that got through answers for the ones after it: the api's own wait between two touches of one seat
// (XCardEvery, internal/table/gateway.go).
const TOLD_MS = 10_000;

/** How the latest touch went. `id` differs each time, so that the same words twice are said twice. */
export type XCardNote = { id: number; text: string; shown: boolean };

// One phone's X-Card touches, shared by every button that sends them: the header's, and the one on a card held up over it.
// A touch that got through is always said, whatever a touch beside it was told; of the others only the latest counts.
export function useXCard(send: Send) {
  const t = useTranslations("safety.card");
  const [note, setNote] = useState<XCardNote | null>(null);
  const latest = useRef(0);
  const latestFailed = useRef(false);
  const toldAt = useRef(-Infinity);
  const notes = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const dismiss = () => {
    clearTimeout(timer.current);
    setNote(null);
  };
  const say = ({ text, shown }: { text: string; shown: boolean }) => {
    dismiss();
    setNote({ id: ++notes.current, text, shown });
    timer.current = setTimeout(() => setNote(null), shown ? UNSENT_MS : SENT_MS);
  };
  const touch = async () => {
    const mine = ++latest.current;
    latestFailed.current = false;
    dismiss();
    const r = await send({ type: "safety.xcard" });
    if (r.ok) {
      // ponytail: an "ok" later than the ack timeout is lost and stays "unsure", keep the ack open past it if that matters
      toldAt.current = performance.now();
      // A later touch already refused in plain sight is put right in plain sight.
      return say(latestFailed.current ? { text: t("already"), shown: true } : { text: t("sent"), shown: false });
    }
    if (mine !== latest.current) return;
    latestFailed.current = true;
    if (performance.now() - toldAt.current < TOLD_MS) return say({ text: t("already"), shown: true });
    // The api asks for a wait only when a touch of this seat reached it a moment ago, so the table may have been told.
    const text = r.code === "xcardWait" ? t("earlier") : r.unsure ? t("unsure") : r.error;
    say({ text, shown: true });
  };
  return { note, touch, dismiss };
}
