"use client";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import type { ActionInput } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import type { CreatureChange } from "@/hooks/use-own-creatures/use-own-creatures";
import { readRules } from "@/hooks/use-pack-entry/use-pack-entry";
import { useRefusal } from "@/hooks/use-refusal/use-refusal";
import type { Send } from "@/hooks/use-table/use-table";
import {
  blankDraft,
  draftOf,
  readCreature,
  type CreatureDraft,
  type CreatureStart,
} from "@/lib/creature-editor/creature-editor";
import { entryUrl } from "@/lib/entry-fields/entry-fields";
import type { RulesEntry } from "@/lib/library/library";
import { forgetEntries } from "@/lib/ref-name/ref-name";

/** What the opener gets back: the creature as it was saved, or null when it was deleted. */
export type CreatureDone = (entry: RulesEntry | null) => void;

type Opened = {
  start: CreatureStart;
  onDone: CreatureDone;
  error: string | null;
  saved: boolean;
} & (
  | { stage: "reading" | "unread" }
  /** `seed` is the draft as it was read: the same object until something is typed. */
  | { stage: "ready" | "busy"; seed: CreatureDraft; draft: CreatureDraft }
);

/** The packs of a room that may hold the same key, at most (with KEYS_PER_READ, one page of the api). */
const SAME_KEY = 20;

type CreatureEditorArgs = {
  campaignId: string;
  /** Null where nobody may write a creature: then nothing opens. */
  ruleset: Ruleset | null;
  /** The types a new creature may be, the first one at first. */
  types: readonly string[];
  send: Send;
  onChange: (change: CreatureChange) => void;
};

// One creature open in the editor. `creature.save` takes the whole creature, so the form (and SAVE with it) is there
// only once the creature and every part of it were read; after a save both are read again, as a part's key can change.
export function useCreatureEditor({ campaignId, ruleset, types, send, onChange }: CreatureEditorArgs) {
  const t = useTranslations("creatureEditor");
  const tr = useRefusal();
  const router = useRouter();
  const [opened, setOpened] = useState<Opened | null>(null);
  // Counts what was opened: an answer for an editor put away since changes nothing on the screen.
  const turn = useRef(0);
  const fallback = t("readFailed");

  const readUrl = (url: string) => readRules({ url, fallback, tr });

  // Reads a creature with its parts and puts it in the form; false when something of it could not be read.
  const load = async ({
    start,
    onDone,
    saved,
  }: Pick<Opened, "start" | "onDone" | "saved">): Promise<RulesEntry | null> => {
    if (ruleset === null || start.from === "blank") return null;
    const at = turn.current;
    const show = (next: Opened) => {
      if (turn.current === at) setOpened(next);
    };
    const unread = (error: string) => show({ start, onDone, saved, stage: "unread", error });
    try {
      const read = await readCreature({
        start,
        ruleset,
        read: ({ type, keys }) => readUrl(entryUrl({ campaignId, type, key: keys, limit: keys.length * SAME_KEY })),
      });
      if (!read.ok) {
        unread(t("missing", { keys: read.missing.join(", ") }));
        return null;
      }
      const seed = draftOf({ ruleset, from: start.from, read });
      if (saved) onChange({ saved: read.entry, packs: read.packs });
      show({ start, onDone, saved, error: null, stage: "ready", seed, draft: seed });
      return read.entry;
    } catch (err) {
      unread(err instanceof Error ? err.message : fallback);
      return null;
    }
  };

  // NEW, COPY or EDIT: a blank form at once, else the creature is read first.
  const open = async ({ start, onDone }: { start: CreatureStart; onDone: CreatureDone }) => {
    const type = types[0];
    if (ruleset === null || type === undefined) return;
    turn.current += 1;
    const base = { start, onDone, error: null, saved: false };
    if (start.from === "blank") {
      const seed = blankDraft({ ruleset, type });
      setOpened({ ...base, stage: "ready", seed, draft: seed });
      return;
    }
    setOpened({ ...base, stage: "reading" });
    await load(base);
  };

  const close = () => {
    turn.current += 1;
    setOpened(null);
  };

  // TRY AGAIN, after a read that failed.
  const retry = async () => {
    if (opened?.stage !== "unread") return;
    setOpened({ ...opened, stage: "reading", error: null });
    const entry = await load(opened);
    if (entry && opened.saved) opened.onDone(entry);
  };

  const setDraft = (draft: CreatureDraft) =>
    setOpened((now) => (now?.stage === "ready" ? { ...now, draft, saved: false } : now));

  // SAVE: sends the creature, then reads it again, so the next SAVE names the parts as they are stored now.
  const save = async (action: Extract<ActionInput, { type: "creature.save" }>) => {
    if (opened?.stage !== "ready") return;
    const at = turn.current;
    setOpened({ ...opened, stage: "busy", error: null });
    const r = await send(action);
    if (!r.ok || r.entry === undefined) {
      const error = r.ok ? fallback : r.error;
      if (turn.current === at) setOpened({ ...opened, stage: "ready", error });
      return;
    }
    forgetEntries();
    router.refresh();
    const start: CreatureStart = { from: "edit", ...r.entry, type: action.entity };
    const entry = await load({ start, onDone: opened.onDone, saved: true });
    if (entry) opened.onDone(entry);
  };

  // DELETE, after the second tap. A refusal (it is still used) stays in the open editor.
  const remove = async () => {
    if (opened?.stage !== "ready" || opened.draft.stored === null) return;
    const at = turn.current;
    const gone = opened.draft.stored;
    setOpened({ ...opened, stage: "busy", error: null });
    const r = await send({ type: "creature.delete", ...gone });
    if (!r.ok) {
      if (turn.current === at) setOpened({ ...opened, stage: "ready", error: r.error });
      return;
    }
    forgetEntries();
    router.refresh();
    if (turn.current === at) close();
    opened.onDone(null);
    try {
      const { packs } = await readUrl(`/api/campaigns/${encodeURIComponent(campaignId)}/rules?limit=1`);
      onChange({ gone, packs });
    } catch {
      // The page's own refresh brings the packs.
    }
  };

  return { opened, open, close, retry, setDraft, save, remove };
}
export type CreatureEditorState = ReturnType<typeof useCreatureEditor>;
