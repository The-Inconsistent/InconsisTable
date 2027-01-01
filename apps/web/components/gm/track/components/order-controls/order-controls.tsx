"use client";
import { useTranslations } from "next-intl";
import type { FocusEvent, KeyboardEvent } from "react";

import type { Combatant, Encounter } from "@inconsistable/core-schema";

import type { MoveDirection, Run } from "@/components/gm/track/constants";

// INITIATIVE on a row: what the GM types from the dice (blank clears it).
export function OrderScore({ combatant: c, run }: { combatant: Combatant; run: Run }) {
  const t = useTranslations("orderList");
  // Sends the typed number when the field is left; a blank field clears the score.
  const handleScore = async (e: FocusEvent<HTMLInputElement>) => {
    const typed = e.target.value.trim();
    const score = typed === "" ? null : Number(typed);
    if (score === c.initiative || (score !== null && !Number.isInteger(score))) return;
    await run({ type: "encounter.setInitiative", combatantId: c.id, score });
  };
  // ENTER commits the number without waiting for the field to lose focus.
  const handleEnter = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") e.currentTarget.blur();
  };
  return (
    <input
      key={c.initiative ?? ""}
      className="score"
      type="number"
      inputMode="numeric"
      aria-label={t("initiative", { name: c.name })}
      defaultValue={c.initiative ?? ""}
      onBlur={handleScore}
      onKeyDown={handleEnter}
    />
  );
}

// The selected row's place in the order: one step up or down to settle a tie, and FIRST PLAYER where it is picked by hand.
export function OrderSteps({ encounter, combatant: c, run }: { encounter: Encounter; combatant: Combatant; run: Run }) {
  const t = useTranslations("orderList");
  const seated = encounter.firstPlayer !== null;
  const move = (direction: MoveDirection) => () => run({ type: "encounter.move", combatantId: c.id, direction });
  return (
    <>
      {encounter.firstPlayer === "manual" && c.id !== encounter.firstId && (
        <button
          className="act"
          aria-label={t("makeFirst", { name: c.name })}
          onClick={() => run({ type: "turn.first", combatantId: c.id })}
        >
          {t("first")}
        </button>
      )}
      <button className="act" aria-label={t(seated ? "moveUpSeat" : "moveUp", { name: c.name })} onClick={move("up")}>
        ↑
      </button>
      <button
        className="act"
        aria-label={t(seated ? "moveDownSeat" : "moveDown", { name: c.name })}
        onClick={move("down")}
      >
        ↓
      </button>
    </>
  );
}
