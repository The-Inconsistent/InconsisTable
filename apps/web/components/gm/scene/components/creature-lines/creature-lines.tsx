"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionInput, CodexEntry, PrepLine, RosterLine, ScenePrep } from "@inconsistable/core-schema";

import { LineForm } from "@/components/gm/prep/components/line-form/line-form";
import { FloatingSheet } from "@/components/ui/bottom-sheet/bottom-sheet";
import {
  creatureName,
  EMPTY_PREP,
  storedPrep,
  withLine,
  withoutLine,
  type LineNames,
  type PrepWorld,
} from "@/lib/scene-prep/scene-prep";

type CreatureLinesProps = {
  /** The scene or the place whose roster is listed. */
  holder: CodexEntry;
  world: PrepWorld;
  names: LineNames;
  act: (a: ActionInput) => Promise<{ ok: boolean }>;
  /** A name opens its line, to change it or take it out; else the names are only read. */
  canEdit: boolean;
};

// The creatures waiting in a scene or a place. A tapped one opens its prepared line over the page: how many, how the table
// sees them, and TAKE OUT (house decision #249).
export function CreatureLines({ holder, world, names, act, canEdit }: CreatureLinesProps) {
  const t = useTranslations("area");
  const tVisibility = useTranslations("combatVisibility");
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const prep = holder.prep ?? EMPTY_PREP;
  const open = prep.roster.find((l) => l.id === openId);
  if (prep.roster.length === 0) return null;

  // Saves the holder's whole document and closes the line once the api took it.
  const save = async (next: ScenePrep) => {
    setBusy(true);
    const r = await act({ type: "codex.save", id: holder.id, kind: holder.kind, prep: storedPrep(next) });
    setBusy(false);
    if (r.ok) setOpenId(null);
  };
  const handleSave = (line: PrepLine) => save(withLine({ prep, kind: "roster", line: line as RosterLine }));

  return (
    <>
      <ul className="list">
        {prep.roster.map((line) => {
          const name = creatureName({ line, names });
          const block = line.label ? names.creature(line.pack, line.key) : undefined;
          const text = t("creatures.line", { name, count: line.count });
          return (
            <li key={line.id} className="row between">
              {canEdit ? (
                <button
                  className="btn"
                  aria-label={t("creatures.open", { name })}
                  onClick={() => setOpenId(line.id)}
                  style={{ textAlign: "left", overflowWrap: "anywhere" }}
                >
                  {text}
                </button>
              ) : (
                <span style={{ overflowWrap: "anywhere" }}>{text}</span>
              )}
              <span className="small dim">
                {[block, tVisibility(line.visibility)].filter((x) => x !== undefined).join(" · ")}
              </span>
            </li>
          );
        })}
      </ul>
      {open && (
        <FloatingSheet title={creatureName({ line: open, names })} onClose={() => setOpenId(null)}>
          <button
            className="btn sm"
            style={{ justifySelf: "start" }}
            disabled={busy}
            onClick={() => save(withoutLine({ prep, kind: "roster", id: open.id }))}
          >
            {t("takeOut", { place: holder.title })}
          </button>
          <LineForm
            key={open.id}
            kind="roster"
            line={open}
            scene={holder}
            entries={world.entries}
            state={world.state}
            ruleset={world.ruleset ?? null}
            spawnable={world.spawnable}
            onSave={handleSave}
            onCancel={() => setOpenId(null)}
          />
        </FloatingSheet>
      )}
    </>
  );
}
