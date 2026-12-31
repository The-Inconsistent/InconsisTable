"use client";
import { useTranslations } from "next-intl";

import type { ActionInput, ActionResult, CodexEntry } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { NewEntry } from "@/components/gm/prep/components/new-entry/new-entry";
import { PlaceRows } from "@/components/gm/prep/components/place-rows/place-rows";
import { placeGroups } from "@/lib/prep/prep";
import { sceneTagline } from "@/lib/scene-play/scene-play";

type PlaceBoardProps = {
  entries: readonly CodexEntry[];
  /** The places the board above names already. */
  drawn: ReadonlySet<string>;
  /** Where the party is, marked on its row; null when nowhere yet. */
  hereId: string | null;
  ruleset: Ruleset | null;
  /** The seat holds `codex:read_secret`: only then do `gm` fields count as fixes. */
  secrets: boolean;
  act: (a: ActionInput) => Promise<ActionResult>;
  /** A row, or a place just made: opens its page. */
  onOpen: (placeId: string) => void;
};

// The places no scene happens at, and nothing inside them either, and NEW AREA (house decisions #248, #250). The others
// are on the board above. Where a place sits is changed in CODEX.
export function PlaceBoard({ entries, drawn, hereId, ruleset, secrets, act, onOpen }: PlaceBoardProps) {
  const t = useTranslations("prep.places");
  const all = entries.filter((e) => e.kind === "location");
  const places = all.filter((p) => !drawn.has(p.id));
  const title = t(drawn.size > 0 ? "rest" : "title");

  // NEW AREA: makes the place and opens it.
  const handleNew = async ({ title }: { title: string }) => {
    const made = await act({ type: "codex.save", kind: "location", title });
    if (made.ok && made.id) onOpen(made.id);
    return made.ok;
  };

  return (
    <section className="stack" aria-label={title}>
      {(places.length > 0 || all.length === 0) && <h2 className="head">{title}</h2>}
      {all.length === 0 && <p className="dim">{t("empty")}</p>}
      {places.length > 0 && (
        <div className="place-rows">
          <PlaceRows
            groups={placeGroups({ places, entries })}
            entries={entries}
            ruleset={ruleset}
            secrets={secrets}
            hereId={hereId}
            onOpen={onOpen}
            beside={(p) => <p className="small dim">{sceneTagline({ ruleset, scene: p })}</p>}
          />
        </div>
      )}
      <NewEntry id="prep-new-place" label={t("new")} field={t("name")} onMake={handleNew} />
    </section>
  );
}
