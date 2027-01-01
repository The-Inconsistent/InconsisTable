"use client";
import { useTranslations } from "next-intl";

import type { Combatant, Encounter } from "@inconsistable/core-schema";
import type { SidesInitiative } from "@inconsistable/rules-engine";

import type { Run } from "@/components/gm/track/constants";
import { actionsOf, inputOf, primaryOf, SIDE_ACTIONS } from "@/lib/sides/sides";

type SidesControlsProps = {
  encounter: Encounter;
  sides: SidesInitiative;
  selected: Combatant | undefined;
  run: Run;
};

// The fight bar's turn buttons for a sides fight: one main button that follows the state (begin, end this turn, the next
// round, and between turns the turn of the one selected, when its side is up), and HOLD while someone acts. The server
// decides whether the move is allowed and the refusal shows above the order.
export function SidesControls({ encounter, sides, selected, run }: SidesControlsProps) {
  const t = useTranslations("fightBar");
  const tPanel = useTranslations("combatantPanel");
  const primary = primaryOf(encounter);
  const starts =
    primary === null && selected && actionsOf({ encounter, combatant: selected, sides }).some((a) => a.key === "start");
  const op = (op: "begin" | "next" | "newRound" | "hold") => () =>
    run({ type: "rule.op", primitive: "initiative.sides", op, input: {} });
  // START TURN of the selected combatant.
  const handleStart = () =>
    selected &&
    run({
      type: "rule.op",
      primitive: "initiative.sides",
      op: SIDE_ACTIONS.start.op,
      input: inputOf({ key: "start", actorId: selected.actorId }),
    });
  return (
    <>
      {primary?.key === "begin" && (
        <button className="btn primary turn-primary" onClick={op("begin")}>
          {t("begin")}
        </button>
      )}
      {primary?.key === "endTurn" && (
        <>
          <button className="btn primary turn-primary" onClick={op("next")}>
            {t("endTurn", { name: primary.name })}
          </button>
          {sides.hold && (
            <button className="btn" onClick={op("hold")}>
              {tPanel("side.hold")}
            </button>
          )}
        </>
      )}
      {primary?.key === "newRound" && (
        <button className="btn primary turn-primary" onClick={op("newRound")}>
          {t("newRound", { round: primary.round })}
        </button>
      )}
      {starts && (
        <button className="btn primary turn-primary" onClick={handleStart}>
          {t("startTurn", { name: selected.name })}
        </button>
      )}
    </>
  );
}
