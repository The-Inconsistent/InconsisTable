"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { Combatant, Encounter } from "@inconsistable/core-schema";

import type { Run } from "@/components/gm/track/constants";
import { leftOf } from "@/lib/track/track";

type ConditionPillsProps = {
  combatant: Combatant;
  defs: Encounter["conditionDefs"];
  run: Run;
};

// + CONDITION: every condition of the ruleset as one pill, for the selected combatant. The ones it carries come first,
// with their time left, and a tap takes one off; a tap on any other puts it on, for as long as typed when it is timed. A
// rated condition it carries can still be added to.
export function ConditionPills({ combatant: c, defs, run }: ConditionPillsProps) {
  const t = useTranslations("combatantPanel");
  const tSheet = useTranslations("sheet");
  const tBar = useTranslations("healthBar");
  const [after, setAfter] = useState("");
  const labelOf = (id: string) => defs.find((d) => d.id === id)?.label ?? id;
  const rated = new Set(c.conditions.filter((k) => k.stacks !== undefined).map((k) => k.id));
  const held = new Set(c.conditions.map((k) => k.id));

  // PUT ON: lasting the typed number of turns or rounds when it counts.
  const handleAdd = (condition: string) => async () => {
    const count = Number(after);
    const expiresAfter = after !== "" && Number.isInteger(count) && count > 0 ? count : undefined;
    if (await run({ type: "condition.add", actorId: c.actorId, condition, expiresAfter })) setAfter("");
  };
  const handleRemove = (condition: string) => () => run({ type: "condition.remove", actorId: c.actorId, condition });

  return (
    <div className="row" role="group" aria-label={t("conditionsOf", { name: c.name })}>
      <strong className="act-label">{t("conditionsOf", { name: c.name })}</strong>
      {c.conditions.map((k) => {
        const left = leftOf(k);
        const label =
          k.stacks === undefined ? labelOf(k.id) : tBar("stacked", { label: labelOf(k.id), count: k.stacks });
        return (
          <button
            key={k.id}
            className="btn sm"
            aria-pressed="true"
            aria-label={t("removeCondition", { condition: labelOf(k.id), name: c.name })}
            onClick={handleRemove(k.id)}
          >
            {label}
            {left && ` · ${tSheet(left.unit === "turn" ? "turnsLeft" : "roundsLeft", { count: left.count })}`}
          </button>
        );
      })}
      {defs
        .filter((d) => !held.has(d.id) || rated.has(d.id))
        .map((d) => (
          <button key={d.id} className="btn sm" onClick={handleAdd(d.id)}>
            {rated.has(d.id) && "+ "}
            {d.label}
          </button>
        ))}
      <input
        type="number"
        inputMode="numeric"
        min={1}
        aria-label={t("lastsLabel")}
        placeholder={t("lasts")}
        value={after}
        onChange={(e) => setAfter(e.target.value)}
        style={{ width: 90 }}
      />
    </div>
  );
}
