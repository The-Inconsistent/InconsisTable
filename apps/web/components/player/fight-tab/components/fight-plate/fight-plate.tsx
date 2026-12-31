"use client";
import { useTranslations } from "next-intl";

import type { Encounter } from "@inconsistable/core-schema";
import type { SidesInitiative } from "@inconsistable/rules-engine";

import { actingMine, nextUp } from "@/lib/fight/fight";
import { lineOf } from "@/lib/sides/sides";

type FightPlateProps = { encounter: Encounter; sides?: SidesInitiative; held: readonly string[] };

// NOW ACTING (house decision #117): who holds the turn, large enough to read from across the table, then who is up next.
// On the seat's own turn, or an ally's it runs, the phone's head already says so (house decision #252).
export function FightPlate({ encounter: e, sides, held }: FightPlateProps) {
  const t = useTranslations("fightTab");
  if (!e.paused && actingMine({ encounter: e, held })) return null;
  const line = lineOf({ encounter: e, sides });
  const acting = e.combatants.find((c) => c.id === e.currentId);
  const name =
    e.begun !== undefined
      ? line.key === "setup"
        ? t("settingUp")
        : line.key === "acting"
          ? line.name
          : line.key === "unseen"
            ? t("unseen")
            : line.key === "pick"
              ? t("pick", { side: line.side })
              : t("complete", { round: line.round })
      : (acting?.name ?? (e.unseen ? t("unseen") : t("nobody")));
  const next = nextUp(e);
  return (
    <section className="fight-plate" aria-label={t("nowActing")} role="status">
      <span className="fight-plate-kicker">{t("nowActing")}</span>
      <strong className="fight-plate-name">{name}</strong>
      {next && <span>{t("upNext", { name: next })}</span>}
      {e.paused && <span className="chip">{t("paused")}</span>}
    </section>
  );
}
