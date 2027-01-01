"use client";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";

import type { ActionInput, ActionResult, Codex } from "@inconsistable/core-schema";

import { EntryPath } from "@/components/ui/entry-path/entry-path";
import { lastBeen, whereabouts } from "@/lib/area/area";

type AreaBarProps = {
  codex: Codex | null;
  /** The seat may move the party (`codex:write`): TAKE BACK is drawn only then. */
  canMove: boolean;
  act: (a: ActionInput) => Promise<ActionResult>;
  onOpenEntry: (entryId: string) => void;
  /** What ends the line: START A FIGHT and HERE NOW. */
  children?: ReactNode;
};

// Where the party is, in one line: the places around the current one, which the header names, the ones it came through,
// and TAKE BACK of the latest arrival (house decision #248).
export function AreaBar({ codex, canMove, act, onOpenEntry, children }: AreaBarProps) {
  const t = useTranslations("area");
  const [busy, setBusy] = useState(false);
  const entries = codex?.entries ?? [];
  const { here, been } = whereabouts(codex);
  const arrival = codex?.arrival ?? null;
  const shown = entries.filter((e) => arrival?.revealed.includes(e.id)).map((e) => e.title);

  // TAKE BACK: the party goes back to where it was, and what the arrival showed is sealed again.
  const handleTakeBack = async () => {
    if (!arrival) return;
    setBusy(true);
    await act({ type: "area.undoEnter", visitId: arrival.id });
    setBusy(false);
  };

  return (
    <section className="area-bar" aria-label={t("where")}>
      {here ? (
        <>
          <EntryPath entries={entries} entry={here} onOpen={onOpenEntry} />
          <span className="here-mark">{t("here")}</span>
          <span className="sr-only">{here.title}</span>
        </>
      ) : (
        <p className="dim">{t("nowhere")}</p>
      )}
      <span className="area-bar-end">
        {been.length > 0 && (
          <span className="small dim">
            {t("been", {
              places: lastBeen(been)
                .map((p) => p.title)
                .join(" › "),
            })}
          </span>
        )}
        {canMove && arrival && here && (
          <button className="act" disabled={busy} onClick={handleTakeBack}>
            {t("takeBack", { place: here.title })}
          </button>
        )}
        {canMove && shown.length > 0 && (
          <span className="small dim">{t("sealsAgain", { titles: shown.join(", ") })}</span>
        )}
        {children}
      </span>
    </section>
  );
}
