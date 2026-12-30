"use client";
import { useTranslations } from "next-intl";

import type { CodexEntry } from "@inconsistable/core-schema";

import {
  SceneCard,
  type SceneCardProps,
} from "@/components/gm/prep/components/scene-board/components/scene-card/scene-card";
import { sceneMap, type PlaceNode } from "@/lib/prep/prep";
import { sceneFixes } from "@/lib/scene-play/scene-play";

type SceneMapProps = Omit<SceneCardProps, "scene" | "number"> & {
  /** One adventure's scenes (or the scenes outside any adventure). */
  scenes: readonly CodexEntry[];
  /** Where the party is, marked on its place; null when nowhere yet. */
  hereId: string | null;
};

// Where an adventure can happen (house decision #250): places inside places, each holding its scenes, then the scenes
// that follow the party. A place's name opens its page, a card the scene's.
export function SceneMap({ scenes, hereId, ...card }: SceneMapProps) {
  const t = useTranslations("prep");
  const { places, follows } = sceneMap({ scenes, entries: card.entries });
  const cards = (listed: readonly CodexEntry[]) => (
    <ul className="scene-board">
      {listed.map((s) => (
        <li key={s.id} className="scene-card">
          <SceneCard {...card} scene={s} />
        </li>
      ))}
    </ul>
  );
  const box = ({ place, scenes: held, inside }: PlaceNode) => {
    const fixes = sceneFixes({ ...card, scene: place }).length;
    return (
      <section key={place.id} className="place-box" aria-label={place.title}>
        <button className="place-name" onClick={() => card.onOpen(place.id)}>
          <strong>{place.title}</strong>
          {place.id === hereId && (
            <span className="chip" data-state="on">
              {t("places.here")}
            </span>
          )}
          {fixes > 0 && <span className="chip">{t("board.toFix", { count: fixes })}</span>}
        </button>
        {held.length > 0 && cards(held)}
        {inside.length > 0 && <div className="place-inside">{inside.map(box)}</div>}
      </section>
    );
  };
  return (
    <div className="stack">
      {places.length > 0 && <div className="place-inside">{places.map(box)}</div>}
      {follows.length > 0 && (
        <section className="place-box" data-follows="" aria-label={t("follows")}>
          <h3 className="w-label">{t("follows")}</h3>
          {cards(follows)}
        </section>
      )}
    </div>
  );
}
