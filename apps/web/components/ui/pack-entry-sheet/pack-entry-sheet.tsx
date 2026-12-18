"use client";
import { useTranslations } from "next-intl";

import type { Ruleset } from "@inconsistable/rules-engine";

import { BottomSheet } from "@/components/ui/bottom-sheet/bottom-sheet";
import { Cite } from "@/components/ui/cite/cite";
import { NamedLines } from "@/components/ui/named-lines/named-lines";
import type { OpenedEntry } from "@/hooks/use-pack-entry/use-pack-entry";
import { summaryOf } from "@/lib/builder/builder";
import { isLines, linesOf } from "@/lib/creature-lines/creature-lines";
import { placedBody } from "@/lib/spawn/spawn";

import { PartNames } from "./part-names";

type PackEntrySheetProps = {
  opened: OpenedEntry;
  ruleset: Ruleset | null;
  /** The room whose rules read names the entry's parts; null where nothing is read. */
  campaignId: string | null;
  /** The campaign's values, which some of a creature's numbers follow (house decision #243). */
  campaign: Readonly<Record<string, string | number | boolean>> | undefined;
  onClose: () => void;
};

// One pack entry, opened from a codex entry's ref field: its name, type, level and page, its summary, and the values of
// the fields this seat's manifest declares for its type. It rises from the bottom and leaves the table in reach.
export function PackEntrySheet({ opened, ruleset, campaignId, campaign, onClose }: PackEntrySheetProps) {
  const t = useTranslations("entryFields");
  const { entry } = opened;
  const def = entry ? ruleset?.entities.find((e) => e.id === entry.type) : undefined;
  const body = entry ? placedBody({ ruleset, type: entry.type, body: entry.body, campaign }) : {};
  const rows = Object.entries(def?.fields ?? {}).flatMap(([id, field]) => {
    const value = Object.hasOwn(body, id) ? body[id] : undefined;
    const items = Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : null;
    const parts = field.type === "list" ? field.parts : undefined;
    const row = { id, label: field.label, parts, lines: isLines(field) ? linesOf(items) : null, keys: items ?? [] };
    const shown = items ? items.join(", ") : value;
    return typeof shown === "string" || typeof shown === "number" ? [{ ...row, value: shown }] : [];
  });
  const summary = entry ? summaryOf({ entry, def }) : "";
  return (
    <BottomSheet title={entry?.name ?? opened.title} onClose={onClose}>
      {entry === null ? (
        <p className="dim">{opened.error ?? t("gone")}</p>
      ) : (
        <div className="stack">
          <div className="row">
            <span className="chip">{def?.label ?? entry.type}</span>
            {entry.level !== null && <span className="chip">{t("level", { level: entry.level })}</span>}
            {entry.cite && <Cite cite={entry.cite} />}
          </div>
          {summary && summary !== entry.name && <p className="dim">{summary}</p>}
          {rows.length > 0 && (
            <div className="sheet-rows">
              {rows.map((r) =>
                r.parts !== undefined ? (
                  campaignId && (
                    <PartNames key={r.id} campaignId={campaignId} label={r.label} type={r.parts} keys={r.keys} />
                  )
                ) : r.lines && r.lines.length > 0 ? (
                  <div key={r.id} className="sheet-row sheet-lines">
                    <span>{r.label}</span>
                    <NamedLines lines={r.lines} />
                  </div>
                ) : (
                  <div key={r.id} className="sheet-row">
                    <span>{r.label}</span>
                    <strong>{r.value}</strong>
                  </div>
                ),
              )}
            </div>
          )}
        </div>
      )}
    </BottomSheet>
  );
}
