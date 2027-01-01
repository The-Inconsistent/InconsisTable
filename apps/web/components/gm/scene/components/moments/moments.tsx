"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionInput, ActionResult, CodexEntry } from "@inconsistable/core-schema";

import { momentsAround, scenePlaces } from "@/lib/area/area";

type MomentsProps = {
  entries: readonly CodexEntry[];
  /** The place the party is at; null when nowhere yet. */
  here: CodexEntry | null;
  playing: CodexEntry | null;
  /** The scene previewed, if any. */
  previewId: string | null;
  /** Opens a scene's preview; null goes back to the page. */
  onPreview: (sceneId: string | null) => void;
  act: (a: ActionInput) => Promise<ActionResult>;
};

// The scenes to pick from, in any order (house decision #250), in one strip which is also the title of the one being
// played: the ones of this place, the ones left half played somewhere else, where a tap goes back, and folded away the
// ones that follow the party. PLANNED is what every scene starts as, so only another status is said.
export function Moments({ entries, here, playing, previewId, onPreview, act }: MomentsProps) {
  const t = useTranslations("area.moments");
  const tStatus = useTranslations("codex.status");
  const [busy, setBusy] = useState(false);
  const { atHere, left, others } = momentsAround({ entries, here, playing });
  if (atHere.length + left.length + others.length === 0) return null;

  // GO BACK: the scene is played again, and the party is where it was left.
  const handleBack = (sceneId: string) => async () => {
    setBusy(true);
    await act({ type: "scene.begin", sceneId });
    setBusy(false);
  };
  const tab = (s: CodexEntry) => (
    <button
      key={s.id}
      className="moment"
      aria-current={s.id === playing?.id && previewId === null ? "step" : undefined}
      aria-pressed={s.id === playing?.id ? undefined : s.id === previewId}
      onClick={() => onPreview(s.id === playing?.id ? null : s.id)}
    >
      {s.title}
      {s.id === playing?.id ? (
        <span>▶ {t("playing")}</span>
      ) : (
        (s.status ?? "planned") !== "planned" && (
          <span>
            {s.status === "done" && "✓ "}
            {tStatus(s.status ?? "planned")}
          </span>
        )
      )}
    </button>
  );
  return (
    <nav className="moments" aria-label={t("title")}>
      {atHere.map(tab)}
      {left.map((s) => (
        <button
          key={s.id}
          className="moment"
          aria-label={t("backTo", { title: s.title })}
          disabled={busy}
          onClick={handleBack(s.id)}
        >
          {s.title}
          <span>
            ↩ {t("back")} ·{" "}
            {scenePlaces({ scene: s, entries })
              .map((p) => p.title)
              .join(", ")}
          </span>
        </button>
      ))}
      {others.length > 0 && (
        <details className="moments-more">
          <summary className="moment">{t(here ? "follows" : "others", { count: others.length })}</summary>
          <div className="moments">{others.map(tab)}</div>
        </details>
      )}
    </nav>
  );
}
