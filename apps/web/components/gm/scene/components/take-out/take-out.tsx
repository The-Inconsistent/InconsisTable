"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { CodexEntry } from "@inconsistable/core-schema";

import type { Send } from "@/hooks/use-table/use-table";

type TakeOutProps = {
  /** The place the party is at, which links the entry peeked at. */
  place: CodexEntry;
  entryId: string;
  send: Send;
  onDone: () => void;
};

// TAKE OUT in a peek: the entry is in the place no more; the entry itself, and who reads it, stay (house decision #249).
export function TakeOut({ place, entryId, send, onDone }: TakeOutProps) {
  const t = useTranslations("area");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleTakeOut = async () => {
    setBusy(true);
    const r = await send({ type: "codex.unlink", id: place.id, targetId: entryId });
    setBusy(false);
    if (r.ok) onDone();
    else setError(r.error);
  };

  return (
    <>
      <button className="btn sm" disabled={busy} onClick={handleTakeOut}>
        {t("takeOut", { place: place.title })}
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
