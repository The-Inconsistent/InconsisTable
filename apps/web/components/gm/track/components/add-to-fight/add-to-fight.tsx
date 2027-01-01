"use client";
import { useTranslations } from "next-intl";
import type { ComponentProps } from "react";

import { Creatures } from "@/components/gm/creatures/creatures";
import { AddCombatants } from "@/components/gm/track/components/add-combatants/add-combatants";
import { bringIntoView } from "@/lib/bring-into-view/bring-into-view";

type AddToFightProps = ComponentProps<typeof AddCombatants> & {
  /** The creatures to spawn; null in a board game, whose players, automa included, are characters. */
  creatures: ComponentProps<typeof Creatures> | null;
  onClose: () => void;
};

// ADD TO FIGHT, opened from the bar: who is at the table but not in the fight, and the attached packs' creatures.
export function AddToFight({ creatures, onClose, ...add }: AddToFightProps) {
  const t = useTranslations("fightBar");
  return (
    <section ref={bringIntoView} className="stack fight-add" aria-label={t("add", { mode: add.mode })}>
      <button className="act" onClick={onClose}>
        {t("addDone")}
      </button>
      <AddCombatants {...add} />
      {creatures && <Creatures {...creatures} />}
    </section>
  );
}
