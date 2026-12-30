"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionInput, ActionResult, CodexEntry } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { BeginButtons } from "@/components/gm/scene/components/begin-buttons/begin-buttons";
import { sceneFixes, sceneGlance } from "@/lib/scene-play/scene-play";

type SceneGlanceProps = {
  /** The scene, or the place, whose page is open. */
  scene: CodexEntry;
  entries: readonly CodexEntry[];
  ruleset: Ruleset | null;
  /** The seat holds `codex:read_secret`: only then do `gm` fields count as fixes. */
  secrets: boolean;
  /** Where the party is; null when nowhere yet. */
  here: CodexEntry | null;
  act: (a: ActionInput) => Promise<ActionResult>;
  /** BEGIN played the scene, or the party went to the place: the shell goes to the AREA tab. */
  onPlay: () => void;
};

// The open scene at a glance, beside its page (house decisions #107, #235): what it holds, what is shown the moment it
// begins, what is left to fix before the table, and BEGIN, which goes to the AREA tab. A place has
// GO TO instead, which takes the party there.
export function SceneGlance({ scene, entries, ruleset, secrets, here, act, onPlay }: SceneGlanceProps) {
  const t = useTranslations("prep.glance");
  const tCodex = useTranslations("codex");
  const tGo = useTranslations("area.goToSheet");
  const isPlace = scene.kind === "location";
  const [busy, setBusy] = useState(false);
  const glance = sceneGlance({ scene, entries });
  const fixes = sceneFixes({ ruleset, scene, entries, secrets });

  // BEGIN plays this scene, GO TO takes the party to this place; then the AREA tab. A refusal stays on the page for the GM
  // to read.
  const run = async (a: ActionInput) => {
    const r = await act(a);
    if (r.ok) onPlay();
    return r;
  };
  const handleGo = async () => {
    setBusy(true);
    await run({ type: "area.enter", locationId: scene.id });
    setBusy(false);
  };

  const counts = [
    ...glance.byKind.map((g) => ({ key: g.kind, label: tCodex(`kind.${g.kind}`), count: g.count })),
    { key: "tests", label: t("tests"), count: glance.tests },
    { key: "fight", label: t("fight"), count: glance.combatants },
    { key: "exits", label: t("exits"), count: glance.exits },
  ].filter((c) => c.count > 0);

  return (
    <aside className="card stack scene-glance" aria-label={t("label", { title: scene.title })}>
      {counts.length === 0 ? (
        <p className="dim">{t("empty")}</p>
      ) : (
        <ul className="row" aria-label={t("holds")}>
          {counts.map((c) => (
            <li key={c.key} className="chip">
              {t("count", { label: c.label, count: c.count })}
            </li>
          ))}
        </ul>
      )}
      <div className="stack">
        <h4 className="small">{t("onEntry")}</h4>
        {glance.shownOnEntry.length === 0 ? (
          <p className="dim small">{t("nothingOnEntry")}</p>
        ) : (
          <p className="small">{glance.shownOnEntry.map((e) => e.title).join(", ")}</p>
        )}
      </div>
      <div className="stack">
        {fixes.length === 0 ? (
          <p>
            <strong>{t("readyForTable")}</strong>
          </p>
        ) : (
          <>
            <h4 className="small">{t("toFix", { count: fixes.length })}</h4>
            <ul className="list">
              {fixes.map((f) => (
                <li key={f.kind === "field" ? f.fieldId : f.lineId}>
                  {f.kind === "field" ? t("fixField", { label: f.label }) : t("fixExit", { label: f.label })}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <div className="row">
        {!isPlace ? (
          <BeginButtons scene={scene} entries={entries} here={here} act={run} />
        ) : here?.id === scene.id ? (
          <p className="dim">{tGo("youAreHere")}</p>
        ) : (
          <button className="btn primary" disabled={busy} onClick={handleGo}>
            {tGo("go", { place: scene.title })}
          </button>
        )}
      </div>
    </aside>
  );
}
