"use client";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";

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
  /** GO TO, which leads to every other place; absent for a seat that can't move the party. */
  children?: ReactNode;
};

/** The ways on the strip holds before GO TO; a written exit is always one of them. */
const STRIP_MAX = 3;

// WHERE NEXT, at the foot of the page: one button per exit line, which begins the scene or goes to the place it names (an
// exit whose target is gone is disabled and says why), then the nearest places, each an arrival that shows nothing by
// itself. GO TO holds the rest.
export function WhereNext({ senders, world, here, act, children }: WhereNextProps) {
  const t = useTranslations("scene.whereNext");
  const tPrep = useTranslations("prep");
  const [moving, setMoving] = useState(false);
  const exits = senders.flatMap((sender) => sender.prep.exits.map((line) => ({ sender, line })));
  const busy = moving || senders.some((s) => s.busy !== null);
  const ways = waysOn({ entries: world.entries, here, exits: exits.map((x) => x.line) }).slice(
    0,
    Math.max(0, STRIP_MAX - exits.length),
  );
  // A place one step away: the party arrives there.
  const handleWay = (locationId: string) => async () => {
    setMoving(true);
    await act({ type: "area.enter", locationId });
    setMoving(false);
  };

  return (
    <footer className="where-next" aria-label={t("title")}>
      <h2 className="act-label">{t("title")}</h2>
      <ul>
        {exits.map(({ sender, line }) => {
          const resolved = resolveLine({ kind: "exits", line, world });
          return (
            <li key={`${sender.scene.id}:${line.id}`}>
              {resolved.state === "ready" ? (
                <button
                  className="way"
                  data-written=""
                  aria-busy={sender.busy === line.id}
                  disabled={busy}
                  onClick={sender.handleSend(line.id, line.label, resolved.action)}
                >
                  {line.label}
                </button>
              ) : (
                <>
                  <button className="way" disabled>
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
            <button className="way" disabled={busy} onClick={handleWay(place.id)}>
              <span className="small dim">{t(`way.${why}`)}</span> {place.title}
            </button>
          </li>
        ))}
      </ul>
      {children}
    </footer>
  );
}
