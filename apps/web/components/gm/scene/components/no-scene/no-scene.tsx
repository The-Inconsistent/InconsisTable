"use client";
import { useTranslations } from "next-intl";

import type { ActionInput, ActionResult, CodexEntry } from "@inconsistable/core-schema";

import { BeginButtons } from "@/components/gm/scene/components/begin-buttons/begin-buttons";
import { beginsAt, momentsAround } from "@/lib/area/area";

type NoSceneProps = {
  entries: readonly CodexEntry[];
  act: (a: ActionInput) => Promise<ActionResult>;
  /** The seat can start a fight (`encounter:run`): the fight layer holds the tracker's own start control. */
  canFight: boolean;
  onFight: () => void;
  /** Opens PREP; absent when the seat cannot open it. */
  onOpenPrep?: () => void;
};

// With the party nowhere and no scene being played: every scene that can be begun, the ones left half played first, or a
// fight with no scene. A room that writes no places plays from here. With none to begin, the way to PREP is the main
// action.
export function NoScene({ entries, act, canFight, onFight, onOpenPrep }: NoSceneProps) {
  const t = useTranslations("scene.none");
  const tStatus = useTranslations("codex.status");
  const { left, others } = momentsAround({ entries, here: null, playing: null });
  const offers = [...left, ...others];
  return (
    <section className="stack" aria-label={t("title")}>
      <h2 className="head">{t("title")}</h2>
      {offers.length === 0 && (
        <div className="stack">
          <p className="dim">{t("empty")}</p>
          {onOpenPrep && (
            <div>
              <button className="btn primary" onClick={onOpenPrep}>
                {t("openPrep")}
              </button>
            </div>
          )}
        </div>
      )}
      <ul className="list">
        {offers.map((scene) => {
          const places = beginsAt({ scene, here: null, entries });
          // A scene named after its place says it once; one of many places names them on its buttons.
          const goes = places.length === 1 && places[0]?.title.toLowerCase() !== scene.title.toLowerCase();
          return (
            <li key={scene.id} className="tap-row">
              <span>
                <strong>{scene.title}</strong>
                {goes && <span className="small dim"> {places[0]?.title}</span>}
                {scene.status === "waiting" && <span className="chip">{tStatus("waiting")}</span>}
              </span>
              <BeginButtons scene={scene} entries={entries} here={null} act={act} row />
            </li>
          );
        })}
      </ul>
      {canFight && (
        <div>
          <button className="act" onClick={onFight}>
            {t("fight")}
          </button>
        </div>
      )}
    </section>
  );
}
