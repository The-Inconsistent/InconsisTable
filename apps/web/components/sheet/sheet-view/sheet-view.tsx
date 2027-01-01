"use client";
import { useFormatter, useTranslations } from "next-intl";
import { Fragment, useMemo, useState } from "react";

import type { Actor, ActorItem, BookSource, LiveState, SpendRequest } from "@inconsistable/core-schema";
import { breakdownOf, campaignValues, compileRuleset, type Ruleset } from "@inconsistable/rules-engine";

import { XpBox } from "@/components/builder/ledger/play/xp-box/xp-box";
import { PrintSheets } from "@/components/print/print-sheets/print-sheets";
import { Breakdown } from "@/components/sheet/components/breakdown/breakdown";
import { AcquireBox } from "@/components/sheet/components/acquire-box/acquire-box";
import { ItemsBox } from "@/components/sheet/components/items-box/items-box";
import { LedgerLines } from "@/components/sheet/components/ledger-lines/ledger-lines";
import { OverrideField } from "@/components/sheet/components/override-field/override-field";
import { SheetGuide } from "@/components/sheet/components/sheet-guide/sheet-guide";
import { SpendList } from "@/components/sheet/components/spend-ask/components/spend-list/spend-list";
import { SpendAsk } from "@/components/sheet/components/spend-ask/spend-ask";
import { XpAwards } from "@/components/sheet/components/xp-awards/xp-awards";
import { SheetWidget } from "@/components/sheet/widgets/sheet-widget/sheet-widget";
import type { WidgetEnv } from "@/components/sheet/widgets/types";
import { ActorPicture } from "@/components/ui/actor-picture/actor-picture";
import { ActorPictureField } from "@/components/ui/actor-picture-field/actor-picture-field";
import { Cite } from "@/components/ui/cite/cite";
import { NamedLines } from "@/components/ui/named-lines/named-lines";
import { Term, type TermEnv } from "@/components/ui/term-card/term-card";
import { SustainedListEditor } from "@/components/ui/sustained-list/sustained-list";
import { ResourceRow } from "@/components/ui/resource-row/resource-row";
import type { RequestPage, Send } from "@/hooks/use-table/use-table";
import { linesOf } from "@/lib/creature-lines/creature-lines";
import { sustainedLists } from "@/lib/sustained/sustained";
import { boxKinds, itemEntries } from "@/lib/items/items";
import { rankOf } from "@/lib/ledger/play";
import { xpEarnedOf } from "@/lib/ledger/table";
import { ledgerLaidOut } from "@/lib/sheet-widgets/sheet-widgets";
import { pendingFor, resourceLabels } from "@/lib/spend-request/spend-request";
import {
  canAskToSpend,
  advanceSections,
  gearSections,
  glanceOf,
  guideOf,
  stepAction,
  printValue,
  rangeOf,
  resetsOn,
  restsOf,
  sectionsOf,
  showJump,
  shownResource,
  stepsOf,
  timeLeft,
  type SheetRow,
  type SheetSection,
} from "@/lib/sheet/sheet";

import { SHEET_PAGES, type SheetPage, type SheetViewPart } from "./constants";

const modelsOf = (sections: readonly SheetSection[]) =>
  sections.flatMap((s) => s.parts.flatMap((p) => (p.kind === "widget" ? [p.model] : [])));

type SheetViewProps = {
  actor: Actor;
  ruleset: Ruleset;
  /** Player characters at the table: the `party.characters` the formulas read. */
  characters: number;
  /** The campaign's values in play (`state.campaign.fields`); without it the manifest's defaults are read. */
  campaign?: Readonly<Record<string, number | string | boolean>>;
  /** The GM's seat steps every resource and calls rests; a player's by the resource's `editableBy`. */
  gm: boolean;
  /** This seat's pending spend requests (a player's phone); the GM's seat asks for nothing. */
  requests?: readonly SpendRequest[];
  /** The room's pools and fight, for the spends a player may ask for now (house decision #84); a player's phone only. */
  table?: Pick<LiveState, "pools" | "encounter" | "campaign">;
  send: Send;
  books: readonly BookSource[];
  requestPage: RequestPage;
  /** This character's builder, for the seat that holds it or a GM-side seat; the XP box links there. */
  builderHref?: string | null;
  /** The room, for the GM's ADD BY HAND to search its packs (house decision #95). */
  campaignId?: string | null;
  /** Read only (a foe's card on a phone, house decision #117): no steppers, no asks, no editing, no items box. */
  readOnly?: boolean;
  /**
   * The part drawn (PARTY's character drawer, house decision #257): `gear` what it carries, `advance` its XP, then the
   * sheet without what the drawer's other tabs hold; the whole sheet by default.
   */
  part?: SheetViewPart;
  /** A seat with `session:run` (PARTY's dossier): AWARD XP to this character within `build.award` (house decision #233). */
  award?: { max: number } | null;
};

// SHEET: one character as the ruleset's layout lays it out. Every value is the server's, already cut down to what this
// seat may see; the only thing worked out here is the Breakdown of a number, from the same manifest.
export function SheetView({
  actor,
  ruleset,
  characters,
  campaign,
  gm,
  requests = [],
  table,
  send,
  books,
  requestPage,
  builderHref = null,
  campaignId = null,
  readOnly = false,
  part = "all",
  award = null,
}: SheetViewProps) {
  const t = useTranslations("sheet");
  const tDuration = useTranslations("duration");
  const tReset = useTranslations("resetEvent");
  const tRest = useTranslations("rest");
  const tOptions = useTranslations("spawnOptions");
  const format = useFormatter();
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const compiled = useMemo(() => {
    const c = compileRuleset(ruleset);
    return c.ok ? c.compiled : null;
  }, [ruleset]);
  const inPlay = campaign ?? (compiled ? campaignValues({ compiled, stored: {} }) : undefined);
  const all = sectionsOf({ ruleset, actor });
  // A player's phone opens on what the ruleset marks for a glance, the whole sheet a tap away (house decision #252).
  const [view, setView] = useState<SheetPage>("glance");
  const glances = glanceOf(all);
  const switches = !gm && table !== undefined && part === "all" && glances.length > 0;
  const glance = switches && view === "glance";
  const sections = glance ? glances : part === "advance" ? advanceSections(all) : all;
  // The spawn options it was spawned with, by their labels (house decision #92); the GM side is the one sent them.
  const spawnedWith = (actor.spawnOptions ?? []).map(
    (id) => ruleset.spawn?.options?.find((o) => o.id === id)?.label ?? id,
  );
  const conditions = actor.conditions.flatMap((id) => ruleset.conditions.find((c) => c.id === id) ?? []);
  const rests = restsOf(ruleset);
  // XP, for a seat that receives this character's ledger, when the ruleset keeps XP (house decision #64).
  const build = ruleset.build;
  const ledger = actor.ledger;
  const earned = xpEarnedOf({ ruleset, actor });

  // What is left of a condition's count ("2 rounds left"), or "" when it has none.
  const leftText = (id: string) => {
    const left = timeLeft({ timers: actor.conditionTimers, id });
    return left ? t(left.unit === "turn" ? "turnsLeft" : "roundsLeft", { count: left.count }) : "";
  };

  // ± on a resource: a delta the server clamps.
  const handleStep = async ({ resource, delta }: { resource: string; delta: number }) => {
    const r = await send(stepAction({ ruleset, actorId: actor.id, resource, delta }));
    setError(r.ok ? null : r.error);
  };
  // TAKE OFF: an item fitted to a line of the saved build comes loose (house decision #102).
  const handleTakeOff = async (x: ActorItem) => {
    const r = await send({ type: "item.fit", itemId: x.id, to: null });
    setError(r.ok ? null : r.error);
  };
  // SHORT REST / LONG REST: the GM resets this character's resources the manifest says refill then.
  const handleRest = async (event: string) => {
    const r = await send({ type: "actor.rest", event, actorId: actor.id });
    setError(r.ok ? null : r.error);
  };

  const range = (resource: string) =>
    compiled ? rangeOf({ compiled, resource, actor, characters, campaign: inPlay }) : null;

  const terms: TermEnv = { ruleset, books, requestPage };
  const rowView = (row: SheetRow) => {
    const cite = row.cite && <Cite cite={row.cite} {...terms} />;
    if (row.kind === "resource") {
      const resets = resetsOn({ ruleset, resource: row.id });
      const ask = !gm && !readOnly && canAskToSpend({ ruleset, resource: row.id });
      return (
        <Fragment key={`r-${row.id}`}>
          <ResourceRow
            stat={row.id}
            label={row.label}
            title={<Term term={row} env={terms} />}
            value={shownResource({
              ruleset,
              resource: row.id,
              value: actor.resources[row.id] ?? 0,
              max: range(row.id)?.max,
            })}
            range={range(row.id)}
            steps={readOnly ? { dec: false, inc: false } : stepsOf({ ruleset, resource: row.id, gm })}
            holder={actor.name}
            note={
              <span className="row small dim" style={{ gap: 6 }}>
                {resets.length > 0 && (
                  <span>{t("refills", { events: format.list(resets.map((e) => tReset(e))) })}</span>
                )}
                {cite}
              </span>
            }
            onStep={(delta) => handleStep({ resource: row.id, delta })}
          />
          {ask && (
            <SpendAsk
              actorId={actor.id}
              resourceId={row.id}
              label={row.label}
              pending={pendingFor({ requests, actorId: actor.id, resourceId: row.id })}
              send={send}
            />
          )}
        </Fragment>
      );
    }
    if (row.kind === "derived")
      return (
        <div key={`d-${row.id}`} className="sheet-row" data-stat={row.id} data-kind="derived">
          <button
            className="sheet-derived"
            aria-label={t("showWhere", { label: row.label, value: actor.derived[row.id] ?? 0 })}
            onClick={() => setOpen(row.id)}
          >
            <span className="stat-label">{row.label}</span>
            <strong className="sheet-num">{actor.derived[row.id]}</strong>
          </button>
        </div>
      );
    const named = row.lines ? linesOf(actor.fields[row.id]) : [];
    return (
      <div
        key={`f-${row.id}`}
        className={named.length > 0 ? "sheet-row sheet-lines" : "sheet-row"}
        data-stat={row.id}
        data-kind="field"
      >
        <span className="stack" style={{ gap: 2 }}>
          <Term term={row} env={terms} className="stat-label" />
          {cite}
        </span>
        {named.length > 0 ? (
          <NamedLines lines={named} />
        ) : (
          <strong className="sheet-num sheet-text">
            {printValue({ value: actor.fields[row.id], words: row.words, yes: t("yes"), no: t("no") })}
          </strong>
        )}
      </div>
    );
  };

  const env: WidgetEnv = {
    actor,
    ruleset,
    gm,
    books,
    requestPage,
    send,
    rowView,
    range,
    onOpen: setOpen,
    onError: setError,
    readOnly,
  };
  // Every widget the layout draws, on whichever tab: what one of them lists is never listed again under it.
  const models = modelsOf(glance ? glances : all);
  const anchor = (id: string) => `sheet-${actor.id}-${id}`;
  const jump = !glance && showJump(sections);
  const openedDef = open
    ? ruleset.entities.find((e) => e.id === actor.entity)?.derived.find((d) => d.id === open)
    : undefined;
  const opened = openedDef && {
    id: openedDef.id,
    label: openedDef.label,
    cite: openedDef.cite ?? null,
    summary: openedDef.summary ?? null,
  };
  const lines =
    opened && compiled
      ? breakdownOf({
          compiled,
          entity: actor.entity,
          derivedId: opened.id,
          values: {
            fields: actor.fields,
            resources: actor.resources,
            conditions: actor.conditions,
            // Each spawn option its own line, for the GM side only (house decision #171).
            options: actor.spawnOptions,
            // What the items it holds add, each named (house decision #95, #102).
            entries: itemEntries({ ruleset, items: actor.items ?? [] }),
            party: { characters },
            campaign: inPlay,
          },
          total: actor.derived[opened.id] ?? 0,
          viewer: { role: gm ? "gm" : "player", characterIds: [actor.id] },
          actorId: actor.id,
        })
      : null;

  // Its picture (house decision #155): the GM side, or the phone holding it (a phone opens only its own sheet), runs it.
  const room = campaignId ?? table?.campaign.id ?? null;
  const whole = part === "all";
  // GEAR draws only the carried cards (house decision #257), so its box lists what they leave out (issue #527).
  const gear = part === "gear";
  const laid = ledgerLaidOut(gear ? modelsOf(gearSections(all)) : models);
  const itemsBox = !readOnly && actor.items !== undefined && (
    <ItemsBox
      env={env}
      kinds={boxKinds({ ruleset, drawn: laid })}
      linesDrawn={gear ? laid : undefined}
      campaignId={campaignId}
      after={gear && gearSections(all).length > 0}
    />
  );
  const sectionView = (s: SheetSection) => (
    <section key={s.id} className="stack sheet-card" id={jump ? anchor(s.id) : undefined}>
      <h2 className="head">{s.label ?? t(`section.${s.id as "derived" | "resources" | "fields"}`)}</h2>
      {s.parts.map((p, i) =>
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
  const xp = (
    <>
      {!glance && build?.xp && ledger && (
        <XpBox
          earned={earned}
          spent={ledger.xpSpent}
          rank={rankOf({ earned, ...build.params.rank })}
          built={ledger.build !== null}
          href={builderHref}
        />
      )}
      {/* The holder's phone reads its awards; only the GM side's dossier gives and takes them back. */}
      {!glance && (award || (actor.xpAwards?.length ?? 0) > 0) && (
        <XpAwards actorId={actor.id} name={actor.name} awards={actor.xpAwards ?? []} award={award} send={send} />
      )}
    </>
  );
  if (gear)
    return (
      <div className="stack sheet">
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {gearSections(all).map(sectionView)}
        {itemsBox}
      </div>
    );
  return (
    <div className="stack sheet" data-glance={glance || undefined}>
      {switches && (
        <div className="seg sheet-pages" role="group" aria-label={t("pages")}>
          {SHEET_PAGES.map((p) => (
            <button key={p} className="btn" aria-pressed={view === p} onClick={() => setView(p)}>
              {t(`page.${p}`)}
            </button>
          ))}
        </div>
      )}
      {room && !glance && <ActorPicture campaignId={room} actor={actor} portrait />}
      {whole && gm && rests.length > 0 && (
        <div className="row">
          {rests.map((b) => (
            <button
              key={b.event}
              className="btn"
              aria-label={t("restFor", { rest: tRest(b.event), name: actor.name })}
              onClick={() => handleRest(b.event)}
            >
              {tRest(b.event)}
            </button>
          ))}
        </div>
      )}
      {spawnedWith.length > 0 && (
        <p className="small" data-spawn-options="true">
          {tOptions("line", { list: format.list(spawnedWith) })}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {jump && (
        <nav className="sheet-jump" aria-label={t("jump")}>
          {sections.map((s) => (
            <a key={s.id} href={`#${anchor(s.id)}`}>
              {s.label ?? t(`section.${s.id as "derived" | "resources" | "fields"}`)}
            </a>
          ))}
        </nav>
      )}
      {!whole && xp}
      {sections.map(sectionView)}
      {sections.length === 0 && <p className="dim">{t("nothing")}</p>}
      {!gm && table && (
        <SpendList
          labels={resourceLabels(ruleset)}
          {...{ ruleset, compiled, actor, table, characters, requests, send }}
        />
      )}
      {!gm && table && !glance && <AcquireBox {...{ ruleset, compiled, actor, table, characters, requests, send }} />}
      {!gm && table && sustainedLists({ ruleset, actor }).some((l) => l.owner) && (
        <section className="stack sheet-card">
          <SustainedListEditor ruleset={ruleset} actor={actor} campaignId={table.campaign.id} gm={false} send={send} />
        </section>
      )}
      {!glance && (
        <LedgerLines
          sheet={actor.ledger?.sheet}
          skip={ledgerLaidOut(models)}
          items={actor.items ?? []}
          onTakeOff={handleTakeOff}
          {...{ ruleset, books, requestPage }}
        />
      )}
      {whole && !glance && itemsBox}
      {whole && xp}

      {whole && conditions.length > 0 && (
        <section className="stack sheet-card">
          <h2 className="head">{t("conditions")}</h2>
          <ul className="list">
            {conditions.map((c) => (
              <li key={c.id}>
                <span className="stack" style={{ gap: 2 }}>
                  <strong>
                    <Term term={c} env={terms} />
                  </strong>
                  <span className="small dim">
                    {tDuration(c.duration)}
                    {leftText(c.id) && `, ${leftText(c.id)}`}
                  </span>
                  {c.cite && <Cite cite={c.cite} {...{ ruleset, books, requestPage }} />}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {/* What is seldom needed, folded at the foot (house decision #252). */}
      {!readOnly && !glance && <SheetGuide guide={guideOf(sections)} env={terms} />}
      {room && !glance && (gm || table) && (
        <details className="fold">
          <summary className="act-label">{t("picture", { name: actor.name })}</summary>
          <ActorPictureField campaignId={room} actor={actor} send={send} />
        </details>
      )}
      {!glance && <PrintSheets actors={[actor]} {...{ ruleset, characters, campaign }} />}
      {opened && (
        <Breakdown
          label={opened.label}
          total={actor.derived[opened.id] ?? 0}
          lines={lines}
          cite={opened.cite}
          summary={opened.summary}
          {...{ ruleset, books, requestPage }}
          onClose={() => setOpen(null)}
        >
          {gm && openedDef?.override && (
            <OverrideField
              key={openedDef.id}
              actor={actor}
              label={openedDef.label}
              field={openedDef.override}
              send={send}
              onError={setError}
            />
          )}
        </Breakdown>
      )}
    </div>
  );
}
