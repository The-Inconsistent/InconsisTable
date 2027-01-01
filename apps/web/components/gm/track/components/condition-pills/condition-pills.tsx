"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { Combatant, Encounter } from "@inconsistable/core-schema";

import type { Run } from "@/components/gm/track/constants";
import { leftOf } from "@/lib/track/track";

type ConditionPillsProps = {
  combatant: Combatant;
  defs: Encounter["conditionDefs"];
  /** The ones the ruleset lets stack or start over: held already, they can still be put on again. */
  again: ReadonlySet<string>;
  run: Run;
};

// + CONDITION: every condition of the ruleset as one pill, for the selected combatant. The ones it carries come first,
// with their time left, and a tap takes one off; a tap on any other puts it on, for as long as typed when it is timed. One
// it carries that stacks or starts over can be put on again.
export function ConditionPills({ combatant: c, defs, again, run }: ConditionPillsProps) {
  const t = useTranslations("combatantPanel");
  const tSheet = useTranslations("sheet");
  const tBar = useTranslations("healthBar");
  const [after, setAfter] = useState("");
  const labelOf = (id: string) => defs.find((d) => d.id === id)?.label ?? id;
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
        .filter((d) => !held.has(d.id) || again.has(d.id))
        .map((d) => (
          <button key={d.id} className="btn sm" onClick={handleAdd(d.id)}>
            {held.has(d.id) && "+ "}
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
