import type { Actor } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { harmOnly } from "../harm/harm.ts";
import { stripCellsOf } from "../phone-strip/phone-strip.ts";
import { shownResource } from "../sheet/sheet.ts";
import type { SheetRow } from "../sheet-widgets/sheet-widgets.ts";

// A tracker row's shortcuts (house decision #92), from the layout's `trackerRow` target (#83): an enum field is shown as
// the row's tag with its note, an entity resource gets a stepper, and every other number the rows or widgets name is
// read out, harm as what is left (issue #403). A value the seat was not sent is left out.

export interface RowTag {
  field: string;
  label: string;
  note: string | null;
}

export interface RowStepper {
  resource: string;
  label: string;
  value: number;
}

export interface RowNumber {
  id: string;
  label: string;
  value: number;
  max: number | null;
}

type MaxOf = (resource: string) => number | null;

export function rowShortcutsOf({
  ruleset,
  actor,
  maxOf,
}: {
  ruleset: Ruleset | null | undefined;
  actor: Actor | undefined;
  /** A resource's limit for this actor, when the manifest's formula can be worked out here. */
  maxOf?: MaxOf;
}): { tags: RowTag[]; steppers: RowStepper[]; numbers: RowNumber[] } {
  const out = { tags: [] as RowTag[], steppers: [] as RowStepper[], numbers: [] as RowNumber[] };
  if (!ruleset || !actor) return out;
  const rows = (ruleset.layout[actor.entity] ?? ruleset.layout.sheet)?.trackerRow ?? [];
  const entity = ruleset.entities.find((e) => e.id === actor.entity);
  const harm = ruleset.health.harm;
  // Harm moves only through a hit, so the server refuses its stepper.
  const hitOnly = harmOnly(ruleset);
  const stepped = new Set<string>();
  for (const row of rows) {
    if (typeof row !== "string") continue;
    if (row.startsWith("res.")) {
      const id = row.slice(4);
      const value = actor.resources[id];
      const def = ruleset.resources.find((x) => x.id === id);
      if (hitOnly.has(id) || typeof value !== "number" || def === undefined) continue;
      out.steppers.push({ resource: id, label: def.label, value });
      stepped.add(id);
      continue;
    }
    const def = entity?.fields[row];
    const value = actor.fields[row];
    if (def?.type !== "enum" || typeof value !== "string") continue;
    out.tags.push({ field: row, label: def.labels?.[value] ?? value, note: def.notes?.[value] ?? null });
  }

  const valueOf = (row: SheetRow) =>
    row.kind === "resource"
      ? actor.resources[row.id]
      : row.kind === "derived"
        ? actor.derived[row.id]
        : actor.fields[row.id];
  const mob = harm?.mob !== undefined && actor.resources[harm.mob.members] !== undefined;
  for (const cell of stripCellsOf({ ruleset, actor, rows })) {
    const { kind, id, label } = cell.row;
    const value = valueOf(cell.row);
    const resource = kind === "resource";
    if (typeof value !== "number" || out.numbers.some((n) => n.id === id)) continue;
    // A stepper already shows its value, and a mob's wounds are its count.
    if (resource && (stepped.has(id) || (mob && id === harm.wounds))) continue;
    const limit = cell.max ? valueOf(cell.max) : undefined;
    const isHarm = resource && hitOnly.has(id) && id !== harm?.mob?.members;
    const max = resource && hitOnly.has(id) ? (maxOf?.(id) ?? null) : typeof limit === "number" ? limit : null;
    // Without its limit, stored harm would read as what is left; a limit of 0 is a track the actor does not have.
    if (isHarm && !max) continue;
    out.numbers.push({
      id,
      label,
      value: resource ? shownResource({ ruleset, resource: id, value, max }) : value,
      max,
    });
  }
  return out;
}
