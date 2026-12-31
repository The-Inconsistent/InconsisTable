"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionInput, ActionResult, CodexEntry } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { PrintEntry } from "@/components/print/print-entry/print-entry";
import { Menu } from "@/components/ui/menu/menu";

type EntryMenuProps = {
  campaignId: string;
  entry: CodexEntry;
  entries: readonly CodexEntry[];
  ruleset: Ruleset | null;
  canWrite: boolean;
  act: (a: ActionInput) => Promise<ActionResult>;
  onDeleted: () => void;
};

// The "⋯" menu of an entry's page: its print (a handout, an item) and DELETE. Nothing where it would hold neither.
export function EntryMenu({ campaignId, entry, entries, ruleset, canWrite, act, onDeleted }: EntryMenuProps) {
  const t = useTranslations("codex");
  const [confirming, setConfirming] = useState(false);
  // An adventure with scenes goes with them, once its title is typed (house decision #86), as a room is deleted.
  const withScenes = entry.kind === "adventure" && entries.some((e) => e.kind === "scene" && e.parentId === entry.id);
  const [typedTitle, setTypedTitle] = useState("");
  // Folded, DELETE is back at its first step.
  const handleFold = () => {
    setConfirming(false);
    setTypedTitle("");
  };
  if (!canWrite && entry.kind !== "handout" && entry.kind !== "item") return null;

  // DELETE, after the confirm step.
  const handleDelete = async () => {
    const r = await act({ type: "codex.delete", id: entry.id, ...(withScenes ? { withScenes: true } : {}) });
    if (r.ok) onDeleted();
  };

  return (
    <Menu label={t("more", { title: entry.title })} onFold={handleFold}>
      <PrintEntry campaignId={campaignId} entry={entry} entries={entries} ruleset={ruleset} />
      {canWrite && !confirming && (
        <button className="act" onClick={() => setConfirming(true)}>
          {t("delete")}
        </button>
      )}
      {canWrite && confirming && (
        <>
          {withScenes && (
            <input
              aria-label={t("typeToDeleteScenes")}
              placeholder={entry.title}
              value={typedTitle}
              onChange={(e) => setTypedTitle(e.target.value)}
            />
          )}
          <button
            className="btn"
            disabled={withScenes && typedTitle.trim() !== entry.title.trim()}
            onClick={handleDelete}
          >
            {t("confirmDelete", { title: entry.title })}
          </button>
          <button className="act" onClick={() => setConfirming(false)}>
            {t("cancel")}
          </button>
        </>
      )}
    </Menu>
  );
}
