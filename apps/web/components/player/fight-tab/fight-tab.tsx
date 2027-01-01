"use client";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";

import type { ActionInput, Actor, BookSource, Combatant, LiveState } from "@inconsistable/core-schema";
import { partySide, type CompiledRuleset, type Ruleset } from "@inconsistable/rules-engine";

import { PanelView } from "@/components/player/panel-view/panel-view";
import { SpendList } from "@/components/sheet/components/spend-ask/components/spend-list/spend-list";
import { SheetView } from "@/components/sheet/sheet-view/sheet-view";
import { OrderView } from "@/components/ui/order-view/order-view";
import { StatBlock } from "@/components/ui/stat-block/stat-block";
import { StrikeGuide } from "@/components/ui/strike-guide/strike-guide";
import { ValueCells } from "@/components/ui/value-cells/value-cells";
import type { RequestPage, Send } from "@/hooks/use-table/use-table";
import { afterYou } from "@/lib/fight/fight";
import { layoutRows, panelNow, panelOfRow } from "@/lib/panels/panels";
import { stripCellsOf } from "@/lib/phone-strip/phone-strip";
import { allyLine, runsOf } from "@/lib/runs/runs";
import { rangeOf } from "@/lib/sheet/sheet";
import { resourceLabels } from "@/lib/spend-request/spend-request";
import { askedFor, offersOf, shown } from "@/lib/spends/spends";
import { strikesFor } from "@/lib/strike/strike";
import { sustainedChips } from "@/lib/sustained/sustained";

import { FightPlate } from "./components/fight-plate/fight-plate";

type FightTabProps = {
  state: LiveState;
  ruleset: Ruleset | null;
  compiled: CompiledRuleset | null;
  /** The character the phone shows now; undefined when the seat holds none. */
  character: Actor | undefined;
  held: readonly string[];
  characters: number;
  send: Send;
  books: readonly BookSource[];
  requestPage: RequestPage;
};

// FIGHT (house decision #117): who acts and who is up next, the seat's turn with the rows its ruleset lays out for it
// (house decision #114: a panel while it holds, the strike guide and the asks on the character's own turn), then the
// order with YOU and a card for each row shown in full. An ally the seat runs (house decision #230) gets the same rows,
// drawn for its own actor and type, under its name. Nothing here decides a rule: the server does, and the dice stay on
// the table.
export function FightTab(props: FightTabProps) {
  const { state, ruleset, compiled, character, held, characters, send, books, requestPage } = props;
  const t = useTranslations("fightTab");
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const e = state.encounter;
  if (e === null) return <p className="dim">{t("noFight")}</p>;
  const sides = ruleset?.initiative?.strategy === "sides" ? ruleset.initiative : undefined;
  const actorOf = (id: string) => state.actors.find((a) => a.id === id);
  const mine = character && e.combatants.some((c) => c.actorId === character.id) ? character : undefined;
  const runs = runsOf({ encounter: e, held });
  // The allies the seat runs, as it was sent them (an ally always reaches every seat: house decision #228).
  const ran = runs.flatMap((c) => actorOf(c.actorId) ?? []);
  const acting = e.combatants.find((c) => c.id === e.currentId);
  const actsNow = (a: Actor) => !e.paused && acting?.actorId === a.id;
  const fighting = e.combatants.flatMap((c) => actorOf(c.actorId) ?? []);
  const env = { ruleset, compiled, table: state, characters, requests: state.requests, send, books, requestPage };
  // A resource's limit for one actor, worked out on this device from the seat's manifest.
  const maxFor = (actor: Actor) => (resource: string) =>
    compiled
      ? (rangeOf({ compiled, resource, actor, characters, campaign: state.campaign.fields })?.max ?? null)
      : null;

  // SEND on the strike guide (house decision #113): the strike for this attacker, refused or not by the server.
  const handleStrike = async (a: ActionInput) => {
    const r = await send(a);
    setError(r.ok ? null : r.error);
    return r.ok;
  };
  // A row with a card: opens it, or closes the one open.
  const handleToggle = (combatantId: string) => setOpen(open === combatantId ? null : combatantId);

  // The guide for one strike kind (or every kind the attacker has, without a layout to name one); none for an attacker
  // without one, so its card is not drawn empty.
  const guide = (attacker: Actor, only?: string) =>
    ruleset &&
    compiled &&
    strikesFor({ ruleset, actor: attacker }).some((k) => only === undefined || k.id === only) && (
      <section key={`strike-${only ?? ""}`} className="stack sheet-card">
        <StrikeGuide
          attacker={attacker}
          ally={ran.includes(attacker)}
          campaignId={state.campaign.id}
          campaign={state.campaign.fields}
          phone={{ encounter: e, tableMode: state.campaign.tableMode, holds: held.includes(attacker.id) }}
          run={handleStrike}
          {...{ ruleset, compiled, fighting, characters, books, requestPage, only }}
        />
      </section>
    );

  // One actor's turn rows: a panel while it holds (a sheet that opens on a rise is drawn over every tab instead), and on
  // its own turn the strike guide, the asks and any value rows. Without a layout, the guide; for an ally, its asks too,
  // since it has no sheet on this phone to ask from.
  const turnRows = (actor: Actor, ally: boolean): ReactNode[] => {
    if (!ruleset) return [];
    const now = actsNow(actor);
    const spends = (key: string | number) => (
      <SpendList key={key} labels={resourceLabels(ruleset)} actor={actor} {...env} ruleset={ruleset} />
    );
    const rows = layoutRows({ ruleset, entity: actor.entity, target: "phoneTurn" });
    if (rows === null) {
      if (!now) return [];
      // An ally's asks only when it has one to offer or waiting, so its block is not drawn empty.
      const asks =
        ally &&
        (offersOf({ ruleset, compiled, table: state, actor, characters }).some(shown) ||
          askedFor({ requests: state.requests, actorId: actor.id }).length > 0);
      return [guide(actor), asks && spends("spends")];
    }
    return rows.map((row, i) => {
      const panel = panelOfRow(ruleset, row);
      if (panel !== undefined) {
        const holds = panel.opensOn ? null : panelNow({ ruleset, panel, actor, table: state, characters });
        return holds && <PanelView key={i} now={holds} actor={actor} {...env} ruleset={ruleset} />;
      }
      if (!now) return null;
      if (typeof row !== "string" && row.widget === "strike") return guide(actor, row.variant);
      if (typeof row !== "string" && row.widget === "spends") return spends(i);
      const cells = stripCellsOf({ ruleset, actor, rows: [row] });
      return (
        cells.length > 0 && <ValueCells key={i} ruleset={ruleset} actor={actor} cells={cells} maxOf={maxFor(actor)} />
      );
    });
  };

  // The character's rows, then each ally's it runs under the ally's name (its incoming panel when a foe acts, its turn
  // when it acts); the one acting first.
  const blocks = [
    ...(mine ? [{ actor: mine, body: turnRows(mine, false), ally: false }] : []),
    ...ran.map((a) => ({ actor: a, body: turnRows(a, true), ally: true })),
  ]
    .filter((b) => b.body.some(Boolean))
    .toSorted((a, b) => Number(actsNow(b.actor)) - Number(actsNow(a.actor)));

  // A row's card: its numbers when the GM shows it in full (house decision #117), else the line that says there are none.
  const card = (c: Combatant) => {
    const actor = c.visibility === "full" ? actorOf(c.actorId) : undefined;
    return actor && ruleset ? (
      <StatBlock actor={actor}>
        <SheetView
          actor={actor}
          ruleset={ruleset}
          characters={characters}
          campaign={state.campaign.fields}
          gm={false}
          readOnly
          {...{ send, books, requestPage }}
        />
      </StatBlock>
    ) : (
      <p className="small dim">{t("foeHidden")}</p>
    );
  };
  // An ally's row says who runs it (house decision #230); any other row says nothing.
  const after = afterYou({ encounter: e, held, sides });
  const party = partySide(ruleset?.initiative);
  const line = (c: Combatant) => {
    const l = allyLine({ combatant: c, party, actors: state.actors, held });
    if (l === null) return null;
    return l.by === "you" ? t("allyYou") : l.by === "gm" ? t("allyGm") : t("allyOther", { name: l.name });
  };

  return (
    <div className="stack flat fight-tab">
      <FightPlate encounter={e} sides={sides} held={held} />
      {blocks.map((b) =>
        b.ally ? (
          <section key={b.actor.id} className="stack" aria-label={t("allyRows", { name: b.actor.name })}>
            <h3 className="head">{t("allyRows", { name: b.actor.name })}</h3>
            {b.body}
          </section>
        ) : (
          <div key={b.actor.id} className="stack">
            {b.body}
          </div>
        ),
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {after && <p className="small dim">{t("after", after)}</p>}
      <OrderView
        encounter={e}
        sides={sides}
        conditions={ruleset?.conditions}
        sustainedOf={(id) => sustainedChips({ ruleset, actor: actorOf(id) })}
        you={held}
        cards={{
          open,
          onToggle: handleToggle,
          card,
          sent: (c) => actorOf(c.actorId) !== undefined,
          runs: runs.map((c) => c.actorId),
          line,
        }}
        terms={ruleset ? { ruleset, books, requestPage } : undefined}
      />
    </div>
  );
}
