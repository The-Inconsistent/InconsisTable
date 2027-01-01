"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionInput, CodexEntry } from "@inconsistable/core-schema";

import { useVisibilities } from "@/lib/table-mode/table-mode";

type RevealSwitchProps = {
  entry: CodexEntry;
  act: (a: ActionInput) => Promise<{ ok: boolean }>;
  disabled?: boolean;
  /** What the button says: the state it changes (a row of HERE NOW), or what it does (the foot of an entry's page). */
  words: string;
};

// SHOW / SEAL: one tap makes the entry visible to the whole party or hides it from every seat again, as a `codex.reveal`
// does. Chosen characters are never dropped by a tap (house decision #137): their entry only says its words, and its reach
// is changed in WHO SEES IT on its page. So does a shown one in a room without a GM, which has no way back to `gm`.
export function RevealSwitch({ entry, act, disabled = false, words }: RevealSwitchProps) {
  const t = useTranslations("scene.reveal");
  const [busy, setBusy] = useState(false);
  const canSeal = useVisibilities(["gm"]).length > 0;
  const shown = entry.visibility !== "gm";
  const listed = shown && entry.audienceMode === "listed";

  // Sends the opposite of what the entry is now: the party sees it, or nobody does.
  const handleToggle = async () => {
    setBusy(true);
    await act({
      type: "codex.reveal",
      id: entry.id,
      visibility: shown ? "gm" : "party",
      audienceMode: "all",
      audience: [],
    });
    setBusy(false);
  };

  if (shown && (listed || !canSeal)) return <span className="chip">{words}</span>;
  return (
    <button
      className="btn sm codex-reach"
      data-sealed={shown ? undefined : ""}
      aria-label={`${words}. ${t(shown ? "sealName" : "showName", { name: entry.title })}`}
      aria-busy={busy}
      disabled={disabled || busy}
      onClick={handleToggle}
    >
      {words}
    </button>
  );
}
