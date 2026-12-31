"use client";
import { useTranslations } from "next-intl";
import { useState, type SyntheticEvent } from "react";

import type { Actor, CodexEntry } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { EntryFieldChips } from "@/components/ui/entry-fields/entry-fields";
import { forYourEyes, type TreeRow } from "@/lib/codex/codex";
import type { RulesEntry } from "@/lib/library/library";
import { entrySeenKey } from "@/lib/seen/seen";

import { EntryBody } from "../entry-body/entry-body";
import { FollowsChip } from "../follows-chip/follows-chip";

/** What every card in the notebook reads: the seat's entries and manifest, and where a link opens. */
export type CardScope = {
  entries: readonly CodexEntry[];
  ruleset: Ruleset | null;
  campaignId: string;
  /** The campaign fields in play, for an entry's reminders. */
  campaign: Readonly<Record<string, string | number | boolean>>;
  known: readonly RulesEntry[];
  /** The characters this seat holds, for FOR YOUR EYES ONLY. */
  held: readonly string[];
  /** The actors this seat was sent, for whom a followed entry follows. */
  actors: readonly Actor[];
  /** The keys unseen when the notebook was opened (lib/seen): their cards carry NEW. */
  fresh: ReadonlySet<string>;
  /** Opens an entry's peek. */
  onPeek: (entryId: string) => void;
};

type EntryCardProps = { row: TreeRow; scope: CardScope; defaultOpen?: boolean };

// One entry in the notebook, tapped open. It sits indented under its parent; a link inside opens the peek.
export function EntryCard({ row: { entry: e, depth }, scope, defaultOpen = false }: EntryCardProps) {
  const t = useTranslations("notebook");
  const tStatus = useTranslations("codex.status");
  const tPeek = useTranslations("peek");
  const { ruleset, held, fresh } = scope;
  // Opened once: from then on it may read its refs' names (no read per closed card).
  const [read, setRead] = useState(defaultOpen);
  // A card opened by a tap keeps its read.
  const handleToggle = (ev: SyntheticEvent<HTMLDetailsElement>) => {
    if (ev.currentTarget.open) setRead(true);
  };
  return (
    <details
      className={depth > 0 ? "card tree-child" : "card"}
      style={{ marginInlineStart: depth * 12 }}
      open={defaultOpen || undefined}
      onToggle={handleToggle}
    >
      <summary>
        <strong>{e.title}</strong>
        {fresh.has(entrySeenKey(e)) && <span className="chip">{t("new")}</span>}
        {forYourEyes({ entry: e, held }) && (
          <span className="chip" data-eyes="only">
            {tPeek("eyesOnly")}
          </span>
        )}
        {e.status && e.status !== "open" && <span className="chip">{tStatus(e.status)}</span>}
        <FollowsChip entry={e} scope={scope} />
        <EntryFieldChips ruleset={ruleset} entry={e} />
      </summary>
      <EntryBody entry={e} scope={scope} readNames={read} />
    </details>
  );
}
