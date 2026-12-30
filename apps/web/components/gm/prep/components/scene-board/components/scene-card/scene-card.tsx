"use client";
import { useTranslations } from "next-intl";

import type { CodexEntry } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { sceneFixes, sceneTagline } from "@/lib/scene-play/scene-play";
import { EMPTY_PREP } from "@/lib/scene-prep/scene-prep";

export type SceneCardProps = {
  scene: CodexEntry;
  entries: readonly CodexEntry[];
  /** The entries' titles by id, for where the exits lead. */
  titles: ReadonlyMap<string, string>;
  ruleset: Ruleset | null;
  /** The seat holds `codex:read_secret`: only then do `gm` fields count as fixes. */
  secrets: boolean;
  /** Its place in the list, while the list is being reordered. */
  number?: number;
  /** Opens the scene's page. */
  onOpen: (sceneId: string) => void;
};

// A scene on PREP's board: its title, where it stands, whether it is ready for the table, a tagline, and where its exits
// lead (house decisions #107, #235). Words carry every state, never colour alone.
export function SceneCard({ scene, entries, titles, ruleset, secrets, number, onOpen }: SceneCardProps) {
  const t = useTranslations("prep.board");
  const tCodex = useTranslations("codex");
  const fixes = sceneFixes({ ruleset, scene, entries, secrets }).length;
  const tagline = sceneTagline({ ruleset, scene });
  return (
    <button className={number === undefined ? "scene-pick place-pick" : "scene-pick"} onClick={() => onOpen(scene.id)}>
      {number !== undefined && <span className="scene-node">{number}</span>}
      <strong className="scene-title">{scene.title}</strong>
      <span className="row">
        <span className="chip">{tCodex(`status.${scene.status ?? "planned"}`)}</span>
        <span className="chip" data-ready={fixes === 0 ? "" : undefined}>
          {fixes === 0 ? t("ready") : t("toFix", { count: fixes })}
        </span>
      </span>
      {tagline && <span className="small dim scene-tagline">{tagline}</span>}
      {(scene.prep ?? EMPTY_PREP).exits.map((x) => {
        const to = titles.get(x.sceneId);
        return (
          <span key={x.id} className="small scene-to" title={x.label} data-exit={to === undefined ? "nowhere" : ""}>
            {to === undefined ? t("nowhere", { label: x.label }) : t("exit", { scene: to })}
          </span>
        );
      })}
    </button>
  );
}
