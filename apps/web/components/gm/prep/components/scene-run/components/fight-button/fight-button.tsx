"use client";
import { useTranslations } from "next-intl";

import type { LineSender } from "@/hooks/use-line-sender/use-line-sender";
import type { PrepWorld } from "@/lib/scene-prep/scene-prep";

type FightButtonProps = {
  sender: LineSender;
  world: PrepWorld;
};

// START THE FIGHT (or JOIN THE FIGHT while one is live): the scene's roster lines sent as the steps that build the fight.
export function FightButton({ sender, world }: FightButtonProps) {
  const t = useTranslations("prep");
  const tBar = useTranslations("fightBar");
  const sessionRunning = world.state.session !== null;
  return (
    <>
      <button
        className="btn primary"
        aria-busy={sender.busy === "fight"}
        disabled={sender.busy !== null || !sessionRunning}
        title={sessionRunning ? undefined : tBar("startSessionFirst")}
        onClick={sender.handleFight}
      >
        {world.state.encounter ? t("joinFight") : t("startFight")}
      </button>
      {/* A tablet has no hover: say why the button is off. */}
      {!sessionRunning && <p className="dim small">{tBar("startSessionFirst")}</p>}
    </>
  );
}
