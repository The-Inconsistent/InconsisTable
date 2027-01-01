"use client";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";

import type { Encounter } from "@inconsistable/core-schema";
import type { SidesInitiative } from "@inconsistable/rules-engine";

import { TURN_BACK_ASKS_OVER, type Run, type TrackMode } from "@/components/gm/track/constants";
import { SideLine } from "@/components/ui/order-view/components/side-line/side-line";

type FightTopProps = {
  encounter: Encounter | null;
  mode: TrackMode;
  sides?: SidesInitiative;
  run: Run;
  /** What the page puts first on the line: the way back to the area. */
  lead?: ReactNode;
  /** What ends the line: the log. */
  children?: ReactNode;
};

// The line over the fight: the round, whose turn it is, and TURN BACK, named by the turn step it would take back (house
// decision #82), then what happened before.
export function FightTop({ encounter, mode, sides, run, lead, children }: FightTopProps) {
  const t = useTranslations("fightBar");
  const [turningBack, setTurningBack] = useState(false);
  const back = encounter?.turnBack;

  // TURN BACK: the last turn step and everything since; a step of more than five actions asks a second tap.
  const handleTurnBack = async () => {
    if (back !== undefined && back.later + 1 > TURN_BACK_ASKS_OVER && !turningBack) return setTurningBack(true);
    setTurningBack(false);
    await run({ type: "event.turnBack" });
  };

  return (
    <div className="fight-top">
      {lead}
      <span key={encounter?.round} className="round">
        {/* A sides fight that has not begun is still being set up: there is no round yet. */}
        {!encounter
          ? t("noFight", { mode })
          : encounter.begun === false
            ? t("setup")
            : t("round", { round: encounter.round })}
      </span>
      {encounter && sides && <SideLine encounter={encounter} sides={sides} />}
      {back !== undefined && (
        <button className="act turn-back" onClick={handleTurnBack} onBlur={() => setTurningBack(false)}>
          <span aria-hidden="true">↩</span>{" "}
          {turningBack
            ? t("turnBackConfirm", { count: back.later + 1 })
            : t("turnBack", { kind: back.kind, name: back.name ?? "", round: back.round, later: back.later })}
        </button>
      )}
      {children}
    </div>
  );
}
