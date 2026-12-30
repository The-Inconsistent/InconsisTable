"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionInput, ActionResult, CodexEntry } from "@inconsistable/core-schema";

import type { LineSender } from "@/hooks/use-line-sender/use-line-sender";
import { waysOn } from "@/lib/area/area";
import { resolveLine, type PrepWorld } from "@/lib/scene-prep/scene-prep";

type WhereNextProps = {
  /** The scene being played and the place: the exits of each, in that order. */
  senders: readonly LineSender[];
  world: PrepWorld;
  /** The place the party is at: the places one step away follow the written exits. Null for a seat that can't move it. */
  here: CodexEntry | null;
  act: (a: ActionInput) => Promise<ActionResult>;
};

// WHERE NEXT: one button per exit line, which begins the scene or goes to the place it names. An exit whose target is gone
// is disabled and says why. Then the places one step from
// here, each an arrival that shows nothing by itself.
export function WhereNext({ senders, world, here, act }: WhereNextProps) {
  const t = useTranslations("scene.whereNext");
  const tPrep = useTranslations("prep");
  const [moving, setMoving] = useState(false);
  const exits = senders.flatMap((sender) => sender.prep.exits.map((line) => ({ sender, line })));
  const busy = moving || senders.some((s) => s.busy !== null);
  const ways = waysOn({ entries: world.entries, here, exits: exits.map((x) => x.line) });
  // A place one step away: the party arrives there.
  const handleWay = (locationId: string) => async () => {
    setMoving(true);
    await act({ type: "area.enter", locationId });
    setMoving(false);
  };

  return (
    <footer className="card stack scene-next" aria-label={t("title")}>
      <h2 className="head">{t("title")}</h2>
      {exits.length + ways.length === 0 && <p className="dim">{t("none")}</p>}
      <ul className="list">
        {exits.map(({ sender, line }) => {
          const resolved = resolveLine({ kind: "exits", line, world });
          return (
            <li key={`${sender.scene.id}:${line.id}`} className="row" style={{ flexWrap: "wrap" }}>
              {resolved.state === "ready" ? (
                <button
                  className="btn primary scene-exit"
                  aria-busy={sender.busy === line.id}
                  disabled={busy}
                  onClick={sender.handleSend(line.id, line.label, resolved.action)}
                >
                  {line.label}
                </button>
              ) : (
                <>
                  <button className="btn scene-exit" disabled>
                    {line.label}
                  </button>
                  {resolved.state === "broken" && (
                    <span className="small dim">{tPrep(`missing.${resolved.missing}`)}</span>
                  )}
                </>
              )}
            </li>
          );
        })}
        {ways.map(({ place, why }) => (
          <li key={place.id}>
            <button className="btn scene-exit" disabled={busy} onClick={handleWay(place.id)}>
              <span className="small dim">{t(`way.${why}`)}</span> {place.title}
            </button>
          </li>
        ))}
      </ul>
    </footer>
  );
}
