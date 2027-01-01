import { useTranslations } from "next-intl";

import type { TurnMark as Mark } from "@/lib/sides/sides";

// A combatant's turn in a sides fight, as a word (never colour alone); READY, the usual one, is only read out.
export function TurnMark({ mark }: { mark: Mark }) {
  const t = useTranslations("orderView");
  return (
    <span className={mark === "ready" ? "sr-only" : "turn-mark"} data-turn={mark}>
      {t(`mark.${mark}`)}
    </span>
  );
}
