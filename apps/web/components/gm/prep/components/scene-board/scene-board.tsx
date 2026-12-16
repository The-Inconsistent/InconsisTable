"use client";
import { useTranslations } from "next-intl";

import type { CodexEntry } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { stepIndex } from "@/lib/prep/prep";
import { sceneFixes, sceneTagline } from "@/lib/scene-play/scene-play";
import { EMPTY_PREP } from "@/lib/scene-prep/scene-prep";

type SceneBoardProps = {
  /** One adventure's scenes, in play order (or the scenes outside any adventure). */
  scenes: readonly CodexEntry[];
  entries: readonly CodexEntry[];
  ruleset: Ruleset | null;
  /** The seat holds `codex:read_secret`: only then do `gm` fields count as fixes. */
  secrets: boolean;
  /** A card: opens the scene's page. */
  onOpen: (sceneId: string) => void;
  /** REORDER is on: each card shows its arrows. */
  reordering: boolean;
  /** One step among the siblings, as the list's arrows did. */
  onStep: (args: { siblings: readonly CodexEntry[]; id: string; step: -1 | 1 }) => void;
};

// The scenes of one adventure as cards across the width in play order: number, title, a tagline, where the scene stands,
// whether it is ready for the table, and the scenes its exits lead to (house decisions #107, #235). Words carry every
// state, never colour alone.
export function SceneBoard({ scenes, entries, ruleset, secrets, reordering, onOpen, onStep }: SceneBoardProps) {
  const t = useTranslations("prep.board");
  const tCodex = useTranslations("codex");
  const titles = new Map(entries.map((e) => [e.id, e.title]));
  return (
    <ol className="scene-board">
      {scenes.map((s, i) => {
        const fixes = sceneFixes({ ruleset, scene: s, entries, secrets }).length;
        const tagline = sceneTagline({ ruleset, scene: s });
        return (
          <li key={s.id} className="scene-card">
            <button className="scene-pick" onClick={() => onOpen(s.id)}>
              <span className="scene-node">{i + 1}</span>
              <strong className="scene-title">{s.title}</strong>
              <span className="row">
                <span className="chip">{tCodex(`status.${s.status ?? "planned"}`)}</span>
                <span className="chip" data-ready={fixes === 0 ? "" : undefined}>
                  {fixes === 0 ? t("ready") : t("toFix", { count: fixes })}
                </span>
              </span>
              {tagline && <span className="small dim scene-tagline">{tagline}</span>}
              {(s.prep ?? EMPTY_PREP).exits.map((x) => {
                const to = titles.get(x.sceneId);
                return (
                  <span
                    key={x.id}
                    className="small scene-to"
                    title={x.label}
                    data-exit={to === undefined ? "nowhere" : ""}
                  >
                    {to === undefined ? t("nowhere", { label: x.label }) : t("exit", { scene: to })}
                  </span>
                );
              })}
            </button>
            {reordering && (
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
            )}
          </li>
        );
      })}
    </ol>
  );
}
