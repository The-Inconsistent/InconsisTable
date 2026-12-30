"use client";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

import type { Send } from "@/hooks/use-table/use-table";

// How long the line stays. One that needs reading stays longer than one that is only heard.
const SENT_MS = 4000;
const UNSENT_MS = 12_000;

/** How the latest touch went. `touch` counts them, so that the same words twice are said twice. */
export type XCardNote = { touch: number; text: string; shown: boolean };

// One phone's X-Card touches, shared by every button that sends them: the header's, and the one on a card held up over it.
// Only the latest touch's answer counts, however late an earlier one's comes.
export function useXCard(send: Send) {
  const t = useTranslations("safety.card");
  const [note, setNote] = useState<XCardNote | null>(null);
  const latest = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const touch = async () => {
    const mine = ++latest.current;
    clearTimeout(timer.current);
    setNote(null);
    const r = await send({ type: "safety.xcard" });
    if (mine !== latest.current) return;
    // ponytail: an "ok" later than the ack timeout is lost and stays "unsure", keep the ack open past it if that matters
    setNote({ touch: mine, text: r.ok ? t("sent") : r.unsure ? t("unsure") : r.error, shown: !r.ok });
    timer.current = setTimeout(() => setNote(null), r.ok ? SENT_MS : UNSENT_MS);
  };
  return { note, touch };
}
