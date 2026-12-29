"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionInput, ActionResult, Codex, CodexEntry } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { GoTo } from "@/components/gm/scene/components/go-to/go-to";
import { EntryPath } from "@/components/ui/entry-path/entry-path";
import { lastBeen, whereabouts } from "@/lib/area/area";

type AreaBarProps = {
  codex: Codex | null;
  ruleset: Ruleset | null;
  /** The seat may move the party (`codex:write`): GO TO and TAKE BACK are drawn only then. */
  canMove: boolean;
  /** The seat may show a place to the party (`codex:reveal`). */
  canReveal: boolean;
  /** Sends an action, then the one that follows it, if any; the answer is the first's. */
  go: (step: { a: ActionInput; then?: ActionInput }) => Promise<ActionResult>;
  onOpenEntry: (entryId: string) => void;
};

// Where the party is: the places around the current one, the ones it came through, TAKE BACK of the latest arrival, and
// GO TO, which leads to any place or to one nobody prepared (house decision #248).
export function AreaBar({ codex, ruleset, canMove, canReveal, go, onOpenEntry }: AreaBarProps) {
  const t = useTranslations("area");
  const [going, setGoing] = useState(false);
  const [busy, setBusy] = useState(false);
  const entries = codex?.entries ?? [];
  const { here, been } = whereabouts(codex);
  const arrival = codex?.arrival ?? null;
  const shown = entries.filter((e) => arrival?.revealed.includes(e.id)).map((e: CodexEntry) => e.title);

  // TAKE BACK: the party goes back to where it was, and what the arrival showed is sealed again.
  const handleTakeBack = async () => {
    if (!arrival) return;
    setBusy(true);
    await go({ a: { type: "area.undoEnter", visitId: arrival.id } });
    setBusy(false);
  };

  return (
    <section className="area-bar" aria-label={t("where")}>
      <div className="stack" style={{ gap: 4, minWidth: 0 }}>
        {here ? (
          <>
            <EntryPath entries={entries} entry={here} onOpen={onOpenEntry} />
            <p className="row">
              <span className="chip" data-state="on">
                {t("here")}
              </span>
              <strong style={{ overflowWrap: "anywhere" }}>{here.title}</strong>
            </p>
          </>
        ) : (
          <p className="dim">{t("nowhere")}</p>
        )}
        {been.length > 0 && (
          <p className="small dim">
            {t("been", {
              places: lastBeen(been)
                .map((p) => p.title)
                .join(" › "),
            })}
          </p>
        )}
        {canMove && shown.length > 0 && <p className="small dim">{t("sealsAgain", { titles: shown.join(", ") })}</p>}
      </div>
      {canMove && (
        <div className="row">
          {arrival && here && (
            <button className="btn" disabled={busy} onClick={handleTakeBack}>
              {t("takeBack", { place: here.title })}
            </button>
          )}
          <button className="btn primary" aria-expanded={going} onClick={() => setGoing(true)}>
            {t("goTo")}
          </button>
        </div>
      )}
      {going && (
        <GoTo
          entries={entries}
          here={here}
          been={been}
          ruleset={ruleset}
          canReveal={canReveal}
          go={go}
          onClose={() => setGoing(false)}
        />
      )}
    </section>
  );
}
