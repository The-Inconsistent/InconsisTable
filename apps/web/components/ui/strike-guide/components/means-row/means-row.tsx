"use client";
import { useTranslations } from "next-intl";

type MeansRowProps = {
  name: string;
  /** What the means says of itself: a weapon's traits. */
  texts: readonly string[];
  /** The dice against the first target, worked out on this device; null when nothing can be struck yet. */
  dice: { label: string; total: number } | null;
  onOpen: () => void;
};

// One weapon or power as a line on the phone's turn (house decision #252): its dice, its name, what it does. The whole
// line opens the guide on it.
export function MeansRow({ name, texts, dice, onOpen }: MeansRowProps) {
  const t = useTranslations("strike");
  return (
    <div className="row tap-row strike-row">
      <span className="row">
        {dice && (
          <strong className="pool-seal">
            <span className="sr-only">{dice.label} </span>
            {dice.total}
          </strong>
        )}
        <span className="stack spend-name">
          <strong>{name}</strong>
          {texts.length > 0 && <span className="small dim">{texts.join(" · ")}</span>}
        </span>
      </span>
      <button type="button" className="act tap-go strike-open" aria-label={t("with", { name })} onClick={onOpen}>
        {t("open")}
      </button>
    </div>
  );
}
