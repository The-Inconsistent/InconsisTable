import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import type { Combatant } from "@inconsistable/core-schema";

import { MarkerSwatch } from "@/components/ui/marker-swatch/marker-swatch";
import { Term, type TermEnv } from "@/components/ui/term-card/term-card";

export type HealthChipsProps = {
  combatant: Pick<Combatant, "states" | "members" | "conditions" | "marker">;
  /** The ruleset's conditions, for their labels. Given, the conditions the seat was sent are drawn too (#67). */
  conditions?: readonly { id: string; label: string; summary?: string; cite?: string }[];
  /** What the actor sustains (house decision #91), drawn beside its conditions. */
  sustained?: readonly { label: string; item: string }[];
  /** Given, a condition that says what it means opens its card on a tap (house decision #126). */
  terms?: TermEnv;
  /** A mob's count is drawn elsewhere on the row. */
  counted?: boolean;
  /** More chips, first. */
  children?: ReactNode;
};

// What holds for a combatant now, as chips: its marker, a mob's count, the ruleset's states and the conditions it
// carries, then what it sustains. Nothing when the seat was sent none of it.
export function HealthChips({
  combatant: c,
  conditions: defs,
  sustained = [],
  terms,
  counted = false,
  children,
}: HealthChipsProps) {
  const t = useTranslations("healthBar");
  const count = counted ? null : (c.members?.value ?? null);
  const conditions = defs
    ? c.conditions.map((k) => {
        const def = defs.find((d) => d.id === k.id);
        const label = def?.label ?? k.id;
        // A rated condition shows how many it holds on every seat that sees it (house decision #81).
        return {
          id: k.id,
          label: k.stacks === undefined ? label : t("stacked", { label, count: k.stacks }),
          summary: def?.summary,
          cite: def?.cite,
        };
      })
    : [];
  if (!children && !c.marker && count === null && c.states.length + conditions.length + sustained.length === 0)
    return null;
  return (
    <span className="row small health-states">
      {children}
      {c.marker && <MarkerSwatch marker={c.marker} />}
      {count !== null && (
        <span className="chip" data-count="true" aria-label={t("count", { count })}>
          {t("times", { count })}
        </span>
      )}
      {c.states.map((s) => (
        <span key={s.id} className="chip" data-health-state={s.id}>
          {s.label}
        </span>
      ))}
      {conditions.map((k) => (
        <Term key={k.id} term={k} env={terms} className="chip" data-condition={k.id} />
      ))}
      {sustained.map((h) => (
        <span key={`${h.label}-${h.item}`} className="chip" data-sustained="true">
          {t("sustained", h)}
        </span>
      ))}
    </span>
  );
}
