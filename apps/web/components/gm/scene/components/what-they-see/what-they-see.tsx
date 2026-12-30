"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionInput, ActionResult, CodexEntry } from "@inconsistable/core-schema";

import { MentionTextarea } from "@/components/ui/mention-textarea/mention-textarea";

type WhatTheySeeProps = {
  /** The place the party is at. */
  place: CodexEntry;
  entries: readonly CodexEntry[];
  act: (a: ActionInput) => Promise<ActionResult>;
};

/** An entry's text, as the api takes it. */
const BODY_MAX = 20_000;

// WHAT THEY SEE on a place with no text yet: a line typed while playing, saved as the place's text, which the players read
// once the place is shown (house decision #249). Saved by the button only: on a shown place it is on the phones at once.
export function WhatTheySee({ place, entries, act }: WhatTheySeeProps) {
  const t = useTranslations("area.see");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  if (place.body !== "" && text === "") return null;

  // Text written elsewhere while this was typed is kept, above it.
  const handleSave = async () => {
    setBusy(true);
    const body = [place.body, text.trim()].filter(Boolean).join("\n\n");
    const r = await act({ type: "codex.save", id: place.id, kind: place.kind, body });
    setBusy(false);
    if (r.ok) setText("");
  };

  return (
    <section className="stack" aria-label={t("title")}>
      <label className="stack">
        <span className="w-label">{t("title")}</span>
        <MentionTextarea
          id="what-they-see"
          rows={3}
          value={text}
          onChange={setText}
          entries={entries}
          selfId={place.id}
          maxLength={Math.max(0, BODY_MAX - place.body.length - 2)}
        />
      </label>
      <div className="row between">
        <span className="small dim">{t(place.visibility === "gm" ? "sealed" : "shown")}</span>
        <button className="btn primary" disabled={busy || text.trim() === ""} onClick={handleSave}>
          {t("save")}
        </button>
      </div>
    </section>
  );
}
