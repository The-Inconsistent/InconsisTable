"use client";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

import type { Send } from "@/hooks/use-table/use-table";

// How long the line stays. One that needs reading stays longer than one that is only heard.
const SENT_MS = 4000;
const UNSENT_MS = 12_000;
// The api's own wait between two touches of one seat (XCardEvery, internal/table/gateway.go).
const WAIT_MS = 10_000;

/** How the latest touch went. `id` differs each time, so that the same words twice are said twice. */
export type XCardNote = { id: number; text: string; shown: boolean };

// One phone's X-Card touches, shared by every button that sends them: the header's, and the one on a card held up over it.
// The api asks a touch to wait only because an earlier one reached it, so that refusal never hides that one got through.
// Of the touches that failed only the latest counts, in its own words.
export function useXCard(send: Send) {
  const t = useTranslations("safety.card");
  const [note, setNote] = useState<XCardNote | null>(null);
  const latest = useRef(0);
  const latestFailed = useRef(false);
  // When the last touch that got through was sent.
  const told = useRef(-Infinity);
  const notes = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const say = ({ text, shown }: { text: string; shown: boolean }) => {
    clearTimeout(timer.current);
    setNote({ id: ++notes.current, text, shown });
    timer.current = setTimeout(() => setNote(null), shown ? UNSENT_MS : SENT_MS);
  };
  const touch = async () => {
    const mine = ++latest.current;
    const sent = performance.now();
    latestFailed.current = false;
    clearTimeout(timer.current);
    setNote(null);
    const r = await send({ type: "safety.xcard" });
    if (r.ok) {
      // ponytail: an "ok" later than the ack timeout is lost and stays "unsure", keep the ack open past it if that matters
      told.current = sent;
      // A later touch already failed in plain sight: that is put right in plain sight.
      return say(latestFailed.current ? { text: t("already"), shown: true } : { text: t("sent"), shown: false });
    }
    if (mine !== latest.current) return;
    latestFailed.current = true;
    if (r.code === "xcardWait") {
      return say({ text: sent - told.current < WAIT_MS ? t("already") : t("earlier"), shown: true });
    }
    say({ text: r.unsure ? t("unsure") : r.error, shown: true });
  };
  return { note, touch };
}
