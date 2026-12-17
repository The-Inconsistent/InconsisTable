"use client";
import { useTranslations } from "next-intl";

import type { Ruleset } from "@inconsistable/rules-engine";

import type { StripCell } from "@/lib/phone-strip/phone-strip";
import { numberOf, valueOf, type SheetActor } from "@/lib/sheet-widgets/sheet-widgets";
import { printValue, shownResource } from "@/lib/sheet/sheet";

type ValueCellsProps = {
  ruleset: Ruleset;
  actor: SheetActor;
  cells: readonly StripCell[];
  /** A resource's limit for this character, when a cell has no bound one. */
  maxOf: (resource: string) => number | null;
};

// Short values in a row, each its label over its value and, for a track, the limit after a slash (house decision
// #115). Read only: the steppers and asks stay on the Sheet tab.
export function ValueCells({ ruleset, actor, cells, maxOf }: ValueCellsProps) {
  const t = useTranslations("sheet");
  // A health-harm resource reads as what is left, against its limit.
  const shown = (value: ReturnType<typeof valueOf>, row: StripCell["row"], limit: number | null) =>
    row.kind === "resource" && typeof value === "number"
      ? shownResource({ ruleset, resource: row.id, value, max: limit })
      : value;
  return (
    <dl className="value-cells">
      {cells.map(({ row, max }, i) => {
        const limit = max ? numberOf({ actor, row: max }) : row.kind === "resource" ? maxOf(row.id) : null;
        return (
          <div key={`${row.kind}-${row.id}-${i}`} className="value-cell" data-stat={row.id}>
            <dt>{row.label}</dt>
            <dd>
              {printValue({
                value: shown(valueOf({ actor, row }), row, limit),
                words: row.words,
                yes: t("yes"),
                no: t("no"),
              })}
              {limit != null && <span className="value-max"> / {limit}</span>}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
