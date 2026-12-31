"use client";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import type { FightColumn } from "@/components/gm/track/constants";

type FightTableProps = {
  /** The list's name: a side's, or the turn order's. */
  label: string;
  /** Draws the side's bar over the columns, with how many have acted; null for a fight in one order. */
  acted: { done: number; count: number } | null;
  /** The side the players' characters are on. */
  party: boolean;
  columns: readonly FightColumn[];
  /** The rows (`FightRow`). */
  children: ReactNode;
};

// One side of a fight, or everyone in one order, as a table: the columns named once over the rows, which line up under
// them. A narrow screen has no column names: each number says its own.
export function FightTable({ label, acted, party, columns, children }: FightTableProps) {
  const t = useTranslations("fightTable");
  // The same widths for every side, so their columns stand under each other.
  const tracks = `minmax(96px, auto) minmax(120px, 1fr) repeat(${Math.max(1, columns.length)}, minmax(76px, auto)) minmax(100px, auto)`;
  return (
    <section className="fight-table" data-party={party} style={{ gridTemplateColumns: tracks }}>
      {acted && (
        <h3 className="fight-side">
          {label}
          <span>{t("acted", acted)}</span>
        </h3>
      )}
      <div className="fight-columns" aria-hidden="true">
        <span>{t("turn")}</span>
        <span>{t("name")}</span>
        {columns.length === 0 && <span />}
        {columns.map((c) => (
          <span key={c.key}>{c.label}</span>
        ))}
        <span>{!party && t("sees")}</span>
      </div>
      <ol aria-label={label}>{children}</ol>
    </section>
  );
}
