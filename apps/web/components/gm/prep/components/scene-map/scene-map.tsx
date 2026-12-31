"use client";
import { useTranslations } from "next-intl";

import type { CodexEntry } from "@inconsistable/core-schema";

import { PlaceRows } from "@/components/gm/prep/components/place-rows/place-rows";
import {
  SceneLine,
  type SceneLineProps,
} from "@/components/gm/prep/components/scene-board/components/scene-line/scene-line";
import { sceneMap } from "@/lib/prep/prep";

type SceneMapProps = Omit<SceneLineProps, "scene"> & {
  /** One adventure's scenes (or the scenes outside any adventure). */
  scenes: readonly CodexEntry[];
  /** Where the party is, marked on its place; null when nowhere yet. */
  hereId: string | null;
};

// Where an adventure can happen (house decisions #250, #255): a row a place with its scenes beside it, then the scenes
// that follow the party. A place's name opens its page, a line the scene's.
export function SceneMap({ scenes, hereId, ...line }: SceneMapProps) {
  const t = useTranslations("prep");
  const { groups, follows } = sceneMap({ scenes, entries: line.entries });
  const lines = (listed: readonly CodexEntry[]) => (
    <ul className="scene-lines">
      {listed.map((s) => (
        <li key={s.id}>
          <SceneLine {...line} scene={s} />
        </li>
      ))}
    </ul>
  );
  return (
    <div className="place-rows">
      <PlaceRows
        groups={groups}
        entries={line.entries}
        ruleset={line.ruleset}
        secrets={line.secrets}
        hereId={hereId}
        onOpen={line.onOpen}
        beside={(place) => lines(scenes.filter((s) => s.links.includes(place.id)))}
      />
      {follows.length > 0 && (
        <section className="place-row" aria-label={t("follows")}>
          <h3 className="act-label">{t("follows")}</h3>
          {lines(follows)}
        </section>
      )}
    </div>
  );
}
