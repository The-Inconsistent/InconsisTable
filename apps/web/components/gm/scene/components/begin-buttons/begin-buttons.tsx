"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionInput, ActionResult, CodexEntry } from "@inconsistable/core-schema";

import { beginsAt } from "@/lib/area/area";

type BeginButtonsProps = {
  scene: CodexEntry;
  entries: readonly CodexEntry[];
  /** The place the party is at; null when nowhere yet. */
  here: CodexEntry | null;
  act: (a: ActionInput) => Promise<ActionResult>;
  /** In a list: the whole row is the button, and the row itself says where it goes. */
  row?: boolean;
};

// BEGIN: one button, or one for each of the scene's places when the party is at none of them. Beginning takes the party
// there in the same step (house decision #250).
export function BeginButtons({ scene, entries, here, act, row = false }: BeginButtonsProps) {
  const t = useTranslations("scene.begin");
  const [busy, setBusy] = useState(false);
  const places = beginsAt({ scene, here, entries });
  const handleBegin = (locationId?: string) => async () => {
    setBusy(true);
    await act({ type: "scene.begin", sceneId: scene.id, ...(locationId ? { locationId } : {}) });
    setBusy(false);
  };
  if (row && places.length < 2)
    return (
      <button
        className="act tap-go"
        aria-label={t("name", { title: scene.title })}
        disabled={busy}
        onClick={handleBegin()}
      >
        {t("begin")}
      </button>
    );
  if (places.length < 2)
    return (
      <div className="stack" style={{ gap: 6 }}>
        {places[0] && <p className="small dim">{t("goesTo", { place: places[0].title })}</p>}
        <div>
          <button
            className="btn primary"
            aria-label={t("name", { title: scene.title })}
            disabled={busy}
            onClick={handleBegin()}
          >
            {t("begin")}
          </button>
        </div>
      </div>
    );
  return (
    <div className="row" role="group" aria-label={t("where", { title: scene.title })}>
      {places.map((p) => (
        <button key={p.id} className={row ? "act" : "btn primary"} disabled={busy} onClick={handleBegin(p.id)}>
          {t("at", { place: p.title })}
        </button>
      ))}
    </div>
  );
}
