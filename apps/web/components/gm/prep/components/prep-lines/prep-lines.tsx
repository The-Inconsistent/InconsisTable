"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  MAX_PREP_LINES,
  type ActionInput,
  type CodexEntry,
  type PrepKind,
  type PrepLine,
  type ScenePrep,
} from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { useCreatureDesk } from "@/components/gm/creature-editor/creature-desk";
import { LineForm } from "@/components/gm/prep/components/line-form/line-form";
import { LineText } from "@/components/gm/prep/components/line-text/line-text";
import {
  EMPTY_PREP,
  offeredKinds,
  PREP_ORDER,
  resolveLine,
  stepLine,
  storedPrep,
  withLine,
  withoutLine,
  type LineNames,
  type PrepWorld,
  type Resolved,
} from "@/lib/scene-prep/scene-prep";

type PrepLinesProps = {
  scene: CodexEntry;
  world: PrepWorld;
  names: LineNames;
  ruleset: Ruleset | null;
  act: (a: ActionInput) => Promise<{ ok: boolean }>;
  /** The room, whose served entries a pool line may be filled from (house decision #178). */
  campaignId?: string;
};

/** Why a line can't be sent now that says nothing about the line: no fight runs, nobody is seated, the pool is short. */
const AT_THE_TABLE: readonly string[] = ["noFight", "nobody", "short"];

// A scene's or a place's prepared lines, grouped by kind as the scene screens show them; each is added, and opened to be
// changed, moved or removed, and every change saves the whole document. A kind the room cannot use is not offered, but
// its lines stay, shown broken.
export function PrepLines({ scene, world, names, ruleset, act, campaignId }: PrepLinesProps) {
  const t = useTranslations("prep");
  const [editing, setEditing] = useState<{ kind: PrepKind; id: string | null } | null>(null);
  const prep = scene.prep ?? EMPTY_PREP;
  const writes = useCreatureDesk().open !== null;
  const offered = offeredKinds({ ruleset, spawnable: world.spawnable, writes });
  const adding = editing?.id === null ? editing.kind : null;
  const kinds = PREP_ORDER.filter((k) => prep[k].length > 0 || adding === k);

  // Saves the whole document; an empty one is stored as none.
  const save = (next: ScenePrep) => act({ type: "codex.save", id: scene.id, kind: scene.kind, prep: storedPrep(next) });

  // SAVE LINE: puts the line in place (or last) and closes the form once the api took it.
  const handleSave = (kind: PrepKind) => async (line: PrepLine) => {
    if ((await save(withLine({ prep, kind, line: line as never }))).ok) setEditing(null);
  };

  // REMOVE, in the open line: the form closes once the api took it.
  const handleRemove = async (kind: PrepKind, id: string) => {
    if ((await save(withoutLine({ prep, kind, id }))).ok) setEditing(null);
  };

  // What is wrong with a line while it is prepared: what only the table can settle is said there, not here.
  const whatIsWrong = (line: PrepLine, kind: PrepKind): Resolved => {
    const resolved = resolveLine({ kind, line, world });
    return resolved.state === "blocked" && AT_THE_TABLE.includes(resolved.reason) ? { state: "read" } : resolved;
  };

  return (
    <div className="stack">
      {kinds.map((kind) => {
        const lines = prep[kind] as PrepLine[];
        return (
          <section key={kind} aria-label={t(`kind.${kind}`)} data-kind={kind}>
            <h4 className="act-label">{t(`kind.${kind}`)}</h4>
            <ul className="list">
              {lines.map((line, i) =>
                editing?.kind === kind && editing.id === line.id ? (
                  <li key={line.id}>
                    <LineForm
                      kind={kind}
                      line={line}
                      scene={scene}
                      entries={world.entries}
                      state={world.state}
                      ruleset={ruleset}
                      spawnable={world.spawnable}
                      campaignId={campaignId}
                      onSave={handleSave(kind)}
                      onCancel={() => setEditing(null)}
                    />
                    <div className="row">
                      {lines.length > 1 && (
                        <>
                          <button
                            className="act"
                            aria-label={t("moveLineUp")}
                            disabled={i === 0}
                            onClick={() => save(stepLine({ prep, kind, id: line.id, step: -1 }))}
                          >
                            ↑
                          </button>
                          <button
                            className="act"
                            aria-label={t("moveLineDown")}
                            disabled={i === lines.length - 1}
                            onClick={() => save(stepLine({ prep, kind, id: line.id, step: 1 }))}
                          >
                            ↓
                          </button>
                        </>
                      )}
                      <button className="act" onClick={() => handleRemove(kind, line.id)}>
                        {t("remove")}
                      </button>
                    </div>
                  </li>
                ) : (
                  <li key={line.id} className="tap-row">
                    <LineText kind={kind} line={line} names={names} resolved={whatIsWrong(line, kind)} />
                    <button className="act tap-go" onClick={() => setEditing({ kind, id: line.id })}>
                      {t("edit")}
                    </button>
                  </li>
                ),
              )}
            </ul>
            {adding === kind && (
              <LineForm
                kind={kind}
                scene={scene}
                entries={world.entries}
                state={world.state}
                ruleset={ruleset}
                spawnable={world.spawnable}
                campaignId={campaignId}
                onSave={handleSave(kind)}
                onCancel={() => setEditing(null)}
              />
            )}
          </section>
        );
      })}
      <div className="row">
        {offered
          .filter((kind) => prep[kind].length < MAX_PREP_LINES && adding !== kind)
          .map((kind) => (
            <button key={kind} className="act" data-add={kind} onClick={() => setEditing({ kind, id: null })}>
              <span aria-hidden="true">+</span> {t(`add.${kind}`)}
            </button>
          ))}
      </div>
    </div>
  );
}
