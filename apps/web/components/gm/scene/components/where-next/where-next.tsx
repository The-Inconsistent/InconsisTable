"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionInput, ActionResult, CodexEntry } from "@inconsistable/core-schema";

import type { LineSender } from "@/hooks/use-line-sender/use-line-sender";
import { waysOn } from "@/lib/area/area";
import type { PlayStrip } from "@/lib/scene-play/scene-play";
import { resolveLine, type PrepWorld } from "@/lib/scene-prep/scene-prep";

type WhereNextProps = {
  sender: LineSender;
  world: PrepWorld;
  /** The adventure's scenes: OTHER SCENE lists the ones not being played, to preview. */
  strip: PlayStrip;
  /** The place the party is at: the places one step away follow the written exits. Null for a seat that can't move it. */
  here: CodexEntry | null;
  act: (a: ActionInput) => Promise<ActionResult>;
  onPreview: (sceneId: string) => void;
};

// WHERE NEXT: one button per exit line, which begins the scene or goes to the place it names. An exit whose target is gone
// is disabled and says why. Then the places one step from here, each an arrival that shows nothing by itself. OTHER SCENE lists the adventure's other scenes to preview.
export function WhereNext({ sender, world, strip, here, act, onPreview }: WhereNextProps) {
  const t = useTranslations("scene.whereNext");
  const tPrep = useTranslations("prep");
  const [others, setOthers] = useState(false);
  const [moving, setMoving] = useState(false);
  const rest = strip.filter((s) => !s.playing);
  const ways = waysOn({ entries: world.entries, here, exits: sender.prep.exits });
  // A place one step away: the party arrives there.
  const handleWay = (locationId: string) => async () => {
    setMoving(true);
    await act({ type: "area.enter", locationId });
    setMoving(false);
  };

  return (
    <footer className="card stack scene-next" aria-label={t("title")}>
      <h2 className="head">{t("title")}</h2>
      {sender.prep.exits.length + ways.length === 0 && <p className="dim">{t("none")}</p>}
      <ul className="list">
        {sender.prep.exits.map((line) => {
          const resolved = resolveLine({ kind: "exits", line, world });
          return (
            <li key={line.id} className="row" style={{ flexWrap: "wrap" }}>
              {resolved.state === "ready" ? (
                <button
                  className="btn primary scene-exit"
                  aria-busy={sender.busy === line.id}
                  disabled={sender.busy !== null}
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
            <button className="btn scene-exit" disabled={moving || sender.busy !== null} onClick={handleWay(place.id)}>
              <span className="small dim">{t(`way.${why}`)}</span> {place.title}
            </button>
          </li>
        ))}
      </ul>
      {strip.length > 0 && (
        <div className="stack">
          <button className="btn" aria-expanded={others} onClick={() => setOthers(!others)}>
            {t("other")}
          </button>
          {others && (
            <div className="stack" role="group" aria-label={t("otherTitle")}>
              {rest.length === 0 && <p className="dim">{t("noOthers")}</p>}
              <ul className="list">
                {rest.map(({ scene }) => (
                  <li key={scene.id}>
                    <button className="btn" onClick={() => onPreview(scene.id)}>
                      {scene.title}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </footer>
  );
}
