"use client";
import { useTranslations } from "next-intl";

import type { Actor } from "@inconsistable/core-schema";
import type { LayoutRow, Ruleset } from "@inconsistable/rules-engine";

import { SheetWidget } from "@/components/sheet/widgets/sheet-widget/sheet-widget";
import type { WidgetEnv } from "@/components/sheet/widgets/types";
import { ActorPicture } from "@/components/ui/actor-picture/actor-picture";
import { NamedLines } from "@/components/ui/named-lines/named-lines";
import { ResourceRow } from "@/components/ui/resource-row/resource-row";
import { showsStatBlock } from "@/components/ui/stat-block/stat-block";
import type { RequestPage, Send } from "@/hooks/use-table/use-table";
import { linesOf } from "@/lib/creature-lines/creature-lines";
import { partsOf, printValue, shownResource, type SheetRow } from "@/lib/sheet/sheet";

type ScreenCardProps = {
  campaignId: string;
  actor: Actor;
  ruleset: Ruleset;
  /** The rows the ruleset lays out for this actor's entity on the table screen (`layout[entity].screen`). */
  rows: readonly LayoutRow[];
  range: WidgetEnv["range"];
  send: Send;
  requestPage: RequestPage;
};

// One character on the table screen (house decision #127): its name with its picture (#155), then the rows its
// ruleset lays out for the screen, drawn with the sheet's own widgets from what the screen's seat received. Nobody touches
// the TV: no stepper, no breakdown, no meaning, and a cite is text (it is served no book). Nothing to draw: no card.
export function ScreenCard({ campaignId, actor, ruleset, rows, range, send, requestPage }: ScreenCardProps) {
  const t = useTranslations("sheet");
  const parts = partsOf({ ruleset, actor, show: rows });
  if (parts.length === 0) return null;

  const rowView = (row: SheetRow) =>
    row.kind === "resource" ? (
      <ResourceRow
        key={`r-${row.id}`}
        stat={row.id}
        label={row.label}
        value={shownResource({
          ruleset,
          resource: row.id,
          value: actor.resources[row.id] ?? 0,
          max: range(row.id)?.max,
        })}
        range={range(row.id)}
        steps={{ dec: false, inc: false }}
        holder={actor.name}
        onStep={() => undefined}
      />
    ) : row.lines && linesOf(actor.fields[row.id]).length > 0 ? (
      <div key={`f-${row.id}`} className="sheet-row sheet-lines" data-stat={row.id} data-kind="field">
        <span className="stat-label">{row.label}</span>
        <NamedLines lines={linesOf(actor.fields[row.id])} />
      </div>
    ) : (
      <div key={`${row.kind}-${row.id}`} className="sheet-row" data-stat={row.id} data-kind={row.kind}>
        <span className="stat-label">{row.label}</span>
        <strong className="sheet-num sheet-text">
          {printValue({
            value: row.kind === "derived" ? actor.derived[row.id] : actor.fields[row.id],
            words: row.words,
            yes: t("yes"),
            no: t("no"),
          })}
        </strong>
      </div>
    );
  const env: WidgetEnv = {
    actor,
    ruleset,
    gm: false,
    books: [],
    requestPage,
    send,
    rowView,
    range,
    onOpen: () => undefined,
    onError: () => undefined,
    readOnly: true,
    still: true,
  };

  // A creature the GM shows in full is a stat block (house decision #219): its name heads it as the block's title.
  const block = showsStatBlock(actor.kind);
  return (
    <section
      className={block ? "stack sheet-card screen-card stat-block" : "stack sheet-card screen-card"}
      aria-label={actor.name}
      data-kind={actor.kind}
    >
      <h2 className={block ? "head stat-title" : "head"}>
        <ActorPicture campaignId={campaignId} actor={actor} />
        {actor.name}
      </h2>
      {parts.map((p, i) =>
        p.kind === "rows" ? (
          <div key={i} className="sheet-rows">
            {p.rows.map(rowView)}
          </div>
        ) : (
          <SheetWidget key={i} model={p.model} env={env} />
        ),
      )}
    </section>
  );
}
