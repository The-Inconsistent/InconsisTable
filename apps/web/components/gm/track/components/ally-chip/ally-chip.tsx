"use client";
import { useTranslations } from "next-intl";

import type { Actor, Combatant } from "@inconsistable/core-schema";

import { allyChip } from "@/lib/allies/allies";

type AllyChipProps = {
  /** The ruleset's party side (house decision #228), null when it has none. */
  party: string | null;
  combatant: Pick<Combatant, "actorId" | "side" | "controllerId">;
  actors: ReadonlyMap<string, Actor>;
};

// An ally's chip on its row in the fight (house decisions #228, #230): the word, and who runs it when a player does.
// Nothing for anyone else.
export function AllyChip({ party, combatant, actors }: AllyChipProps) {
  const t = useTranslations("allyChip");
  const chip = allyChip({ party, combatant, kind: actors.get(combatant.actorId)?.kind, names: actors });
  if (chip === null) return null;
  return (
    <span className="chip" data-ally="true">
      {chip.runBy === null ? t("ally") : t("runBy", { name: chip.runBy })}
    </span>
  );
}
