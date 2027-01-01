import { useTranslations } from "next-intl";

import type { Combatant } from "@inconsistable/core-schema";

import { HealthChips, type HealthChipsProps } from "@/components/ui/health-bar/components/health-chips/health-chips";
import { drawnOf } from "@/lib/harm/harm";

type HealthBarProps = Pick<HealthChipsProps, "conditions" | "sustained" | "terms"> & {
  combatant: Pick<Combatant, "name" | "bar" | "hp" | "states" | "members" | "conditions" | "marker">;
};

// A combatant's health: a bar from its fraction, the numbers only where the seat was sent them, then its chips. Nothing
// when the seat was sent none of it.
export function HealthBar({ combatant: c, ...chips }: HealthBarProps) {
  const t = useTranslations("healthBar");
  const { percent, numbers } = drawnOf(c);
  return (
    <>
      {percent !== null && (
        <span className="row" style={{ flexWrap: "nowrap" }}>
          <span
            className="bar"
            role="img"
            aria-label={t("label", { name: c.name, percent })}
            data-low={percent <= 25}
            style={{ flex: 1 }}
          >
            <span style={{ transform: `scaleX(${percent / 100})` }} />
          </span>
          {numbers && (
            <span className="small" style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
              {numbers.value}
              {numbers.max !== null && ` / ${numbers.max}`}
            </span>
          )}
        </span>
      )}
      {/* A mob named for its count ("Rat Mob ×5") says it once while the count stands. */}
      <HealthChips combatant={c} counted={c.members != null && c.name.endsWith(`×${c.members.value}`)} {...chips} />
    </>
  );
}
