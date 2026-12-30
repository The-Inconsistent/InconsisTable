"use client";
import { useTranslations } from "next-intl";

import type { ActionInput, ActionResult, CodexEntry } from "@inconsistable/core-schema";

import { BeginButtons } from "@/components/gm/scene/components/begin-buttons/begin-buttons";
import { momentsAround } from "@/lib/area/area";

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
  const titles = new Map(entries.map((e) => [e.id, e.title]));
  return (
    <section className="stack" aria-label={t("title")}>
      <h2 className="title">{t("title")}</h2>
      <p className="dim">{t("intro")}</p>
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
      <div className="grid">
        {offers.map((scene) => (
          <article key={scene.id} className="card stack" aria-label={scene.title} style={{ alignContent: "start" }}>
            <p className="small dim">
              {titles.get(scene.parentId ?? "")}
              {scene.status === "waiting" && <span className="chip"> {tStatus("waiting")}</span>}
            </p>
            <h3 className="head" style={{ overflowWrap: "anywhere" }}>
              {scene.title}
            </h3>
            <BeginButtons scene={scene} entries={entries} here={null} act={act} />
          </article>
        ))}
      </div>
      {canFight && (
        <div>
          <button className="btn" onClick={onFight}>
            {t("fight")}
          </button>
        </div>
      )}
    </section>
  );
}
