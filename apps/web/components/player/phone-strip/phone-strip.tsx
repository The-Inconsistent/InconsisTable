"use client";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import type { Actor, PoolState } from "@inconsistable/core-schema";
import type { LayoutRow, Ruleset } from "@inconsistable/rules-engine";

import type { PoolsViewProps } from "@/components/ui/pools-view/pools-view";
import { ValueCells } from "@/components/ui/value-cells/value-cells";
import { sustainedChips } from "@/lib/sustained/sustained";
import { stripCellsOf, stripPools } from "@/lib/phone-strip/phone-strip";

import { PoolCell } from "./components/pool-cell/pool-cell";

type PhoneStripProps = Required<Pick<PoolsViewProps, "steps" | "send">> & {
  ruleset: Ruleset;
  actor: Actor;
  /** The ruleset's `phoneStrip` rows for this character's type. */
  rows: readonly LayoutRow[];
  maxOf: (resource: string) => number | null;
  /** The shared pools this seat was sent. */
  pools: readonly PoolState[];
  /** On its sheet the character is named and its values stand large; any other tab folds them to one line. */
  full: boolean;
};

// The strip under the phone's header on every tab (house decision #115): the character's name, the short values its
// ruleset names and the shared pools, with its conditions and what it sustains. The page says none of them again (house
// decision #252). It sticks to the top and folds to one line of values off the sheet, or once the page scrolls.
export function PhoneStrip({ ruleset, actor, rows, maxOf, pools, full, steps, send }: PhoneStripProps) {
  const t = useTranslations("phoneStrip");
  const mark = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);

  // Syncs with the page's scroll (an IntersectionObserver): the strip folds once the mark above it leaves the screen.
  useEffect(() => {
    const el = mark.current;
    if (el === null || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setScrolled(entry?.isIntersecting === false));
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const cells = stripCellsOf({ ruleset, actor, rows });
  const conditions = actor.conditions.flatMap((id) => ruleset.conditions.find((c) => c.id === id)?.label ?? []);
  const sustained = sustainedChips({ ruleset, actor });
  return (
    <>
      <div ref={mark} className="phone-strip-mark" aria-hidden="true" />
      <section className="phone-strip" data-folded={scrolled || !full} aria-label={t("label", { name: actor.name })}>
        <h1 className="phone-strip-name">{actor.name}</h1>
        <div className="phone-strip-values">
          <ValueCells ruleset={ruleset} actor={actor} cells={cells} maxOf={maxOf} />
          {pools.length > 0 && (
            <dl className="value-cells">
              {stripPools({ rows, pools }).map((p) => (
                <PoolCell key={p.id} pool={p} steps={steps} send={send} />
              ))}
            </dl>
          )}
        </div>
        {(conditions.length > 0 || sustained.length > 0) && (
          <ul className="row phone-strip-chips" aria-label={t("chips")}>
            {conditions.map((label) => (
              <li key={`c-${label}`} className="chip">
                {label}
              </li>
            ))}
            {sustained.map((h) => (
              <li key={`h-${h.label}-${h.item}`} className="chip" data-sustained="true">
                {h.item}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
