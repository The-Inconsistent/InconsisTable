"use client";
import { useTranslations } from "next-intl";

import type { CodexEntry } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { SceneCard } from "@/components/gm/prep/components/scene-board/components/scene-card/scene-card";
import { stepIndex } from "@/lib/prep/prep";

type SceneBoardProps = {
  /** One adventure's scenes, in the order they are listed (or the scenes outside any adventure). */
  scenes: readonly CodexEntry[];
  entries: readonly CodexEntry[];
  titles: ReadonlyMap<string, string>;
  ruleset: Ruleset | null;
  /** The seat holds `codex:read_secret`: only then do `gm` fields count as fixes. */
  secrets: boolean;
  /** A card: opens the scene's page. */
  onOpen: (sceneId: string) => void;
  /** One step among the siblings, as the list's arrows did. */
  onStep: (args: { siblings: readonly CodexEntry[]; id: string; step: -1 | 1 }) => void;
};

// REORDER: the scenes of one adventure as one list, numbered, each with its arrows. The order is only how they are listed:
// they are played in any (house decision #250).
export function SceneBoard({ scenes, entries, titles, ruleset, secrets, onOpen, onStep }: SceneBoardProps) {
  const t = useTranslations("prep.board");
  return (
    <ol className="scene-board">
      {scenes.map((s, i) => (
        <li key={s.id} className="scene-card">
          <SceneCard
            scene={s}
            entries={entries}
            titles={titles}
            ruleset={ruleset}
            secrets={secrets}
            number={i + 1}
            onOpen={onOpen}
          />
          <span className="row">
            <button
              className="btn sm"
              aria-label={t("moveUp", { title: s.title })}
              disabled={stepIndex({ siblings: scenes, id: s.id, step: -1 }) === null}
              onClick={() => onStep({ siblings: scenes, id: s.id, step: -1 })}
            >
              ↑
            </button>
            <button
              className="btn sm"
              aria-label={t("moveDown", { title: s.title })}
              disabled={stepIndex({ siblings: scenes, id: s.id, step: 1 }) === null}
              onClick={() => onStep({ siblings: scenes, id: s.id, step: 1 })}
            >
              ↓
            </button>
          </span>
        </li>
      ))}
    </ol>
  );
}
