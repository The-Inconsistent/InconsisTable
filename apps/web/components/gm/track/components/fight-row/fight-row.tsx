"use client";
import { useTranslations } from "next-intl";
import type { ChangeEvent, ReactNode } from "react";

import { CombatVisibility, type Actor, type Combatant } from "@inconsistable/core-schema";

import type { FightColumn, Run } from "@/components/gm/track/constants";
import { ActorPicture } from "@/components/ui/actor-picture/actor-picture";
import { HealthChips, type HealthChipsProps } from "@/components/ui/health-bar/components/health-chips/health-chips";
import type { RowTrack } from "@/lib/harm/harm";
import type { RowNumber } from "@/lib/row-shortcuts/row-shortcuts";
import { barPercent } from "@/lib/track/track";

export type FightRowProps = Pick<HealthChipsProps, "conditions" | "sustained" | "terms"> & {
  combatant: Combatant;
  actor: Actor | undefined;
  campaignId: string;
  columns: readonly FightColumn[];
  tracks: readonly RowTrack[];
  values: readonly RowNumber[];
  /** Its turn: a mark that opens the turn's actions, or the initiative typed from the dice. */
  mark: ReactNode;
  acting: boolean;
  done: boolean;
  selected: boolean;
  /** Which number's pad is open on this row, and the pad itself under the row. */
  padKey: RowTrack["key"] | null;
  pad: ReactNode;
  onSelect: () => void;
  onNumber: (key: RowTrack["key"]) => void;
  /** What the table sees of it can be changed here; an ally and a character always show in full. */
  sees: boolean;
  run: Run;
  /** More chips, first: an ally's, the first player's. */
  chips?: ReactNode;
  /** What only the selected row offers. */
  end?: ReactNode;
};

// One combatant, one line: its turn, its name with what holds for it, its numbers in the table's columns, what the
// players see. The whole row selects it; a number opens its pad under the row.
export function FightRow({
  combatant: c,
  actor,
  campaignId,
  columns,
  tracks,
  values,
  mark,
  acting,
  done,
  selected,
  padKey,
  pad,
  onSelect,
  onNumber,
  sees,
  run,
  chips,
  end,
  ...held
}: FightRowProps) {
  const t = useTranslations("fightTable");
  const tVisibility = useTranslations("combatVisibility");
  const percent = barPercent(c);

  // PLAYERS SEE: hidden, its bar, or its numbers.
  const handleSees = (e: ChangeEvent<HTMLSelectElement>) =>
    run({ type: "encounter.setVisibility", combatantId: c.id, visibility: CombatVisibility.parse(e.target.value) });

  const cell = (column: FightColumn, first: boolean) => {
    const track = tracks.find((x) => x.key === column.key);
    if (track) {
      const value = track.value ?? "—";
      return (
        <button
          type="button"
          className="fight-num"
          aria-expanded={padKey === track.key}
          aria-label={t("change", { label: track.label, name: c.name, value, max: track.max ?? "—" })}
          onClick={() => onNumber(track.key)}
        >
          {first && percent !== null && !track.mob && (
            <span className="bar" aria-hidden="true" data-low={percent <= 25}>
              <span style={{ transform: `scaleX(${percent / 100})` }} />
            </span>
          )}
          <span className="fight-count">
            {track.mob && "×"}
            {value}
            {track.max !== null && ` / ${track.max}`}
          </span>
        </button>
      );
    }
    const value = values.find((x) => x.id === column.key);
    return value ? (
      <>
        <span className="sr-only">{value.label} </span>
        {value.value}
        {value.max !== null && ` / ${value.max}`}
      </>
    ) : (
      <span className="dim">–</span>
    );
  };

  return (
    <li className="tap-row fight-row" data-acting={acting} data-done={done} data-selected={selected}>
      <span className="fight-mark">{mark}</span>
      <span className="fight-name">
        <button type="button" className="name-act tap-go" aria-pressed={selected} onClick={onSelect}>
          <ActorPicture campaignId={campaignId} actor={actor ?? { name: c.name }} />
          {c.name}
        </button>
        <HealthChips combatant={c} counted {...held}>
          {chips}
        </HealthChips>
      </span>
      {columns.map((column, i) => (
        <span key={column.key} className="fight-cell" data-label={column.label}>
          {cell(column, i === 0)}
        </span>
      ))}
      <span className="fight-end">
        {sees && (
          <select
            className="fight-sees"
            data-visibility={c.visibility}
            aria-label={t("seesLabel", { name: c.name })}
            value={c.visibility}
            onChange={handleSees}
          >
            {CombatVisibility.options.map((v) => (
              <option key={v} value={v}>
                {tVisibility(v)}
              </option>
            ))}
          </select>
        )}
        {end}
      </span>
      {pad && <div className="fight-pad">{pad}</div>}
    </li>
  );
}
