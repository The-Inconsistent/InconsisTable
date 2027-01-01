"use client";
import { useTranslations } from "next-intl";
import { useId } from "react";

import type { Combatant, Encounter, PoolState } from "@inconsistable/core-schema";
import type { SidesInitiative } from "@inconsistable/rules-engine";

import type { Run } from "@/components/gm/track/constants";
import { actionsOf, costText, inputOf, markOf, SIDE_ACTIONS, type SideAction } from "@/lib/sides/sides";

type SideActionsProps = {
  encounter: Encounter;
  combatant: Combatant;
  sides: SidesInitiative;
  pools: readonly PoolState[];
  run: Run;
};

// One combatant's turn in a sides fight: its mark, which opens what its turn can do, offered from the snapshot and the
// ruleset. The server still decides and its refusal shows above the order. "Just go" is the quiet one: a slip at the table.
export function SideActions({ encounter, combatant: c, sides, pools, run }: SideActionsProps) {
  const t = useTranslations("combatantPanel");
  const tMark = useTranslations("orderView");
  const id = useId();
  const mark = markOf({ encounter, combatant: c, sides });
  const actions = actionsOf({ encounter, combatant: c, sides });
  // READY is said here too: it is the face of the button.
  const word = (
    <span className="chip" data-turn={mark}>
      {tMark(`mark.${mark}`)}
    </span>
  );
  if (actions.length === 0) return word;

  // TURN ACTION: sends the op of the pressed action for this combatant's actor.
  const handleAction = (a: SideAction) => () =>
    run({
      type: "rule.op",
      primitive: "initiative.sides",
      op: SIDE_ACTIONS[a.key].op,
      input: inputOf({ key: a.key, actorId: c.actorId }),
    });

  return (
    <>
      <button
        type="button"
        className="turn-mark"
        popoverTarget={id}
        aria-haspopup="dialog"
        aria-label={t("turnOf", { name: c.name, mark: tMark(`mark.${mark}`) })}
      >
        {word}
      </button>
      {/* A native popover: a tap outside and Escape close it, and so does any of its actions. */}
      <div id={id} popover="auto" className="turn-pop" role="dialog" aria-label={`${c.name}: ${t("turnActions")}`}>
        <strong>{c.name}</strong>
        {actions.map((a) => (
          <button
            key={a.key}
            type="button"
            className={a.key === "start" || a.key === "endTurn" ? "btn primary" : a.key === "justGo" ? "act" : "btn"}
            popoverTarget={id}
            popoverTargetAction="hide"
            onClick={handleAction(a)}
          >
            {t(`side.${a.key}`, { cost: a.cost ? costText({ cost: a.cost, pools }) : "" })}
          </button>
        ))}
      </div>
    </>
  );
}
