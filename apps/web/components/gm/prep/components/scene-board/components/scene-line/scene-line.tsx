"use client";
import { useTranslations } from "next-intl";

import type { CodexEntry } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { sceneFixes, sceneTagline } from "@/lib/scene-play/scene-play";
import { EMPTY_PREP } from "@/lib/scene-prep/scene-prep";

export type SceneLineProps = {
  scene: CodexEntry;
  entries: readonly CodexEntry[];
  /** The entries' titles by id, for where the exits lead. */
  titles: ReadonlyMap<string, string>;
  ruleset: Ruleset | null;
  /** The seat holds `codex:read_secret`: only then do `gm` fields count as fixes. */
  secrets: boolean;
  /** Opens the scene's page. */
  onOpen: (sceneId: string) => void;
};

// A scene on PREP's board, one line that opens its page: its title, its tagline and where its exits lead (house
// decisions #107, #235). Planned and ready are the usual, so only another status, or what is left to fix, is said (#255).
export function SceneLine({ scene, entries, titles, ruleset, secrets, onOpen }: SceneLineProps) {
  const t = useTranslations("prep.board");
  const tCodex = useTranslations("codex");
  const fixes = sceneFixes({ ruleset, scene, entries, secrets }).length;
  const tagline = sceneTagline({ ruleset, scene });
  // An exit that leads nowhere is one of the fixes; the page names it.
  const exits = (scene.prep ?? EMPTY_PREP).exits.flatMap((x) => titles.get(x.sceneId) ?? []);
  return (
    <button className="scene-line" data-status={scene.status ?? "planned"} onClick={() => onOpen(scene.id)}>
      <span className="scene-line-name">
        <strong>{scene.title}</strong>
        {scene.status && scene.status !== "planned" && (
          <span className="small scene-state">{tCodex(`status.${scene.status}`)}</span>
        )}
        {fixes > 0 && <span className="small to-fix">{t("toFix", { count: fixes })}</span>}
      </span>
      {exits.length > 0 && (
        <span className="small scene-line-exits">{exits.map((scene) => t("exit", { scene })).join("  ")}</span>
      )}
      {tagline && <span className="small dim scene-line-tag">{tagline}</span>}
    </button>
  );
}
