"use client";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import type { CodexEntry } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { EntryPath } from "@/components/ui/entry-path/entry-path";
import type { PlaceGroup } from "@/lib/prep/prep";
import { sceneFixes } from "@/lib/scene-play/scene-play";

type PlaceRowsProps = {
  groups: readonly PlaceGroup[];
  entries: readonly CodexEntry[];
  ruleset: Ruleset | null;
  /** The seat holds `codex:read_secret`: only then do `gm` fields count as fixes. */
  secrets: boolean;
  /** Where the party is, marked on its row; null when nowhere yet. */
  hereId: string | null;
  /** Opens a place's page. */
  onOpen: (placeId: string) => void;
  /** What stands beside a place's name. */
  beside: (place: CodexEntry) => ReactNode;
};

// Places as rows, under the path to them, which is said once: the name opens the place's page, and what belongs to it
// stands beside it.
export function PlaceRows({ groups, entries, ruleset, secrets, hereId, onOpen, beside }: PlaceRowsProps) {
  const t = useTranslations("prep");
  return groups.map(({ path, places }) => (
    <div key={path.at(-1)?.id ?? ""} className="place-group">
      {places[0] && <EntryPath entries={entries} entry={places[0]} onOpen={onOpen} />}
      {places.map((place) => {
        const fixes = sceneFixes({ ruleset, scene: place, entries, secrets }).length;
        return (
          <section key={place.id} className="place-row" aria-label={place.title}>
            <div>
              <button className="name-act" onClick={() => onOpen(place.id)}>
                {place.title}
              </button>
              {place.id === hereId && <span className="here-mark">{t("places.here")}</span>}
              {fixes > 0 && <span className="small to-fix">{t("board.toFix", { count: fixes })}</span>}
            </div>
            {beside(place)}
          </section>
        );
      })}
    </div>
  ));
}
