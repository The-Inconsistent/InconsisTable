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

// The scenes to pick from, in any order (house decision #250): the ones of this place, the ones left half played
// somewhere else, each with GO BACK, and folded away the ones that follow the party.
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
      className="btn"
      aria-current={s.id === playing?.id && previewId === null ? "step" : undefined}
      aria-pressed={s.id === playing?.id ? undefined : s.id === previewId}
      onClick={() => onPreview(s.id === playing?.id ? null : s.id)}
    >
      {s.title}
      <span className="small dim">
        {s.id === playing?.id
          ? `▶ ${t("playing")}`
          : `${s.status === "done" ? "✓ " : ""}${tStatus(s.status ?? "planned")}`}
      </span>
    </button>
  );
  return (
    <nav className="stack" aria-label={t("title")} style={{ minWidth: 0 }}>
      {atHere.length > 0 && <div className="scene-strip">{atHere.map(tab)}</div>}
      {left.length > 0 && (
        <section className="stack" aria-label={t("left")} style={{ gap: 6 }}>
          <h2 className="w-label">{t("left")}</h2>
          <ul className="list">
            {left.map((s) => (
              <li key={s.id} className="row between" style={{ flexWrap: "wrap" }}>
                <span style={{ overflowWrap: "anywhere" }}>
                  {s.title}{" "}
                  <span className="small dim">
                    {scenePlaces({ scene: s, entries })
                      .map((p) => p.title)
                      .join(", ")}
                  </span>
                </span>
                <button
                  className="btn"
                  aria-label={t("backTo", { title: s.title })}
                  disabled={busy}
                  onClick={handleBack(s.id)}
                >
                  {t("back")}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {others.length > 0 && (
        <details className="scene-closed">
          <summary>{t(here ? "follows" : "others", { count: others.length })}</summary>
          <div className="scene-strip" style={{ flexWrap: "wrap" }}>
            {others.map(tab)}
          </div>
        </details>
      )}
    </nav>
  );
}
