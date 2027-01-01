"use client";
import { useTranslations } from "next-intl";

import type { ActionInput, ActionResult, CodexEntry } from "@inconsistable/core-schema";

import { CreatureLines } from "@/components/gm/scene/components/creature-lines/creature-lines";
import { FightButton } from "@/components/gm/scene/components/fight-button/fight-button";
import type { LineSender } from "@/hooks/use-line-sender/use-line-sender";
import type { LineNames, PrepWorld } from "@/lib/scene-prep/scene-prep";

type HereFightProps = {
  /** The place the party is at; null when nowhere yet. */
  place: CodexEntry | null;
  /** The scene being played, if any. */
  playing: CodexEntry | null;
  world: PrepWorld;
  names: LineNames;
  /** Sends the prepared fight, of the place and the scene together. */
  sender: LineSender;
  act: (a: ActionInput) => Promise<ActionResult>;
  /** The seat may change the place's creatures (`codex:write`). */
  canEdit: boolean;
};

// The fight waiting here, on the page itself so it starts in one tap: the creatures of the place and of the scene being
// played with START THE FIGHT. A fight with anybody else: START A FIGHT, on the line over the page.
export function HereFight({ place, playing, world, names, sender, act, canEdit }: HereFightProps) {
  const t = useTranslations("scene.inScene");
  const creatures = sender.roster.reduce((sum, l) => sum + l.count, 0);
  if (creatures === 0) return null;
  return (
    <section className="here-fight" data-kind="roster">
      <h3 className="act-label">{t("creatures", { count: creatures })}</h3>
      {place && <CreatureLines holder={place} world={world} names={names} act={act} canEdit={canEdit} />}
      {playing?.prep?.roster.length ? (
        <>
          {place?.prep?.roster.length ? <p className="small dim">{t("fromScene", { title: playing.title })}</p> : null}
          <CreatureLines holder={playing} world={world} names={names} act={act} canEdit={false} />
        </>
      ) : null}
      <FightButton sender={sender} world={world} />
    </section>
  );
}
