"use client";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import {
  canInCampaign,
  gmPermOf,
  type ActionInput,
  type Actor,
  type BookSource,
  type CodexEntry,
  type LiveState,
  type Me,
} from "@inconsistable/core-schema";

import { compileRuleset, partySide, type Ruleset } from "@inconsistable/rules-engine";

import { Creatures } from "@/components/gm/creatures/creatures";
import { RequestBar } from "@/components/gm/request-bar/request-bar";
import { SpendButtons } from "@/components/gm/spend-buttons/spend-buttons";
import { SustainedListEditor } from "@/components/ui/sustained-list/sustained-list";
import { StrikeGuide } from "@/components/ui/strike-guide/strike-guide";
import { AddCombatants } from "@/components/gm/track/components/add-combatants/add-combatants";
import { CommandLine } from "@/components/gm/track/components/command-line/command-line";
import { FightLog } from "@/components/gm/track/components/fight-log/fight-log";
import { ClocksPanel } from "@/components/gm/track/components/clocks-panel/clocks-panel";
import { PoolsPanel } from "@/components/gm/track/components/pools-panel/pools-panel";
import { CombatantPanel } from "@/components/gm/track/components/combatant-panel/combatant-panel";
import { PanelLookups } from "@/components/gm/track/components/combatant-panel/components/panel-lookups/panel-lookups";
import { FightBar } from "@/components/gm/track/components/fight-bar/fight-bar";
import { SidesOrder } from "@/components/gm/track/components/sides-order/sides-order";
import { TablesPanel } from "@/components/gm/track/components/tables-panel/tables-panel";
import { PhaseBar } from "@/components/gm/track/components/phase-bar/phase-bar";
import { ReminderLines } from "@/components/gm/track/components/reminder-lines/reminder-lines";
import { OrderList } from "@/components/gm/track/components/order-list/order-list";
import { RowShortcuts } from "@/components/gm/track/components/row-shortcuts/row-shortcuts";
import { CallForm } from "@/components/gm/tests/components/call-form/call-form";
import { SheetView } from "@/components/sheet/sheet-view/sheet-view";
import { EndNotice } from "@/components/ui/end-notice/end-notice";
import { GameResult } from "@/components/ui/game-result/game-result";
import { BottomSheet } from "@/components/ui/bottom-sheet/bottom-sheet";
import { StatBlock } from "@/components/ui/stat-block/stat-block";
import type { RequestPage, Send } from "@/hooks/use-table/use-table";
import { partyActors } from "@/lib/allies/allies";
import { harmPadOf } from "@/lib/harm/harm";
import { afterAnswer, afterSelect, refusalAt, type Refusal } from "@/lib/refusal/refusal";
import { gmSideOf } from "@/lib/ledger/table";
import type { Spent, SpentInputs } from "@/lib/spends/spends";
import { sustainedChips } from "@/lib/sustained/sustained";
import { rangeOf } from "@/lib/sheet/sheet";
import { lacksTurnOrder } from "@/lib/area/area";
import { resourceLabels } from "@/lib/spend-request/spend-request";
import { currentOf } from "@/lib/track/track";
import { lookupFor, trackTables } from "@/lib/track-tables/track-tables";
import { type OpenedTable, type TrackMode } from "@/components/gm/track/constants";

type TrackProps = {
  me: Me;
  state: LiveState;
  send: Send;
  /** What a character sheet needs: the ruleset as the GM reads it, the served books and the page relay. */
  sheet: { ruleset: Ruleset | null; books: readonly BookSource[]; requestPage: RequestPage };
  /** The codex entries this seat reads: what a clock can be about, and the followers + FOLLOWERS fields (#231). */
  entries: readonly CodexEntry[];
  /** What each spend was last taken with (tapped here, or asked and approved), for the table it opens next. */
  spent: SpentInputs;
  onSpent: (spent: Spent) => void;
};

// TRACK: the fight from the GM's tablet. Initiative is typed from the dice (the app never rolls), the order and whose
// turn it is stay in view, and Undo is always under the thumb. Test calls live in their own tab.
export function Track({ me, state, send, sheet, entries, spent, onSpent }: TrackProps) {
  const t = useTranslations("track");
  const [sheetOf, setSheetOf] = useState<string | null>(null);
  const [testFor, setTestFor] = useState<string | null>(null); // the actor a Test is being called for
  // The table a spend, the strike guide or a line opened last, and whether it opened on the combatant's panel.
  const [opened, setOpened] = useState<{ table: OpenedTable; panel: boolean } | null>(null);
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const encounter = state.encounter;
  const actors = useMemo(() => new Map(state.actors.map((a) => [a.id, a])), [state.actors]);
  const rules = sheet.ruleset;
  const mode: TrackMode = rules?.initiative?.strategy === "seated" || rules?.phases ? "game" : "fight";

  // The one place that branches on the turn order: the pinned ruleset's sides order, or null for the two older ones.
  const sides = rules?.initiative?.strategy === "sides" ? rules.initiative : null;
  // The party side (house decision #228): a creature on it is an ally, chipped on its row and run from its panel.
  const party = partySide(rules?.initiative);

  const noTurnOrder = lacksTurnOrder(rules);

  // RUN: sends one action, keeps the api's refusal with where it came from (a combatant's panel, or null for the
  // tracker), and says whether it went through.
  const askFrom = (from: string | null) => async (action: ActionInput) => {
    const r = await send(action);
    setRefusal(afterAnswer({ result: r, from }));
    return r;
  };
  const runFrom = (from: string | null) => async (action: ActionInput) => (await askFrom(from)(action)).ok;
  const run = runFrom(null);

  // CORRECT: the GM fixes one score of the newest game; the server ranks the game again.
  const handleCorrect = (resultId: string, score: number) => run({ type: "result.set", resultId, score });

  const sheetActor = sheetOf ? actors.get(sheetOf) : undefined;
  const selected =
    encounter?.combatants.find((c) => c.id === selectedId) ??
    (encounter ? (currentOf(encounter) ?? encounter.combatants[0]) : undefined);
  const characters = state.actors.filter((x) => x.kind === "pc").length;
  const trackerRefusal = refusalAt({ refusal, at: null });

  // SELECT: another combatant's panel opens; a refusal about the one before goes, and so does a table opened on a panel,
  // which has been shown once and must not come back each time its combatant is picked again.
  const handleSelect = (id: string) => {
    setRefusal(afterSelect({ refusal, was: selected?.id, now: id }));
    setSelectedId(id);
    if (opened?.panel) setOpened(null);
  };

  // What each combatant sustains, for its row (house decision #91).
  const sustainedOf = (actorId: string) => sustainedChips({ ruleset: rules, actor: actors.get(actorId) });
  // The selected combatant's hit pad, when the ruleset has `health.harm` and a profile holds its type (#66).
  const compiled = useMemo(() => {
    const c = rules ? compileRuleset(rules) : null;
    return c?.ok ? c.compiled : null;
  }, [rules]);

  const selectedActor = selected && actors.get(selected.actorId);
  // `spend.do` needs `request:resolve` (the `session` scope for a co-GM): no button the server would refuse (#521).
  const maySpend = canInCampaign({ ctx: me, perm: "request:resolve" });
  const hasGm = me.tableMode === "gm";

  // Where the tables show (house decision #225): listed, or a lookup that applies to the selected combatant on its panel.
  const panelFor = compiled !== null && selectedActor ? selectedActor : null;
  const tables = rules ? trackTables({ ruleset: rules, panelFor, hasGm }) : { listed: [], onPanel: [] };

  // OPEN TABLE: a spend's next table (house decision #91), the strike guide's or a line's, with its inputs: a lookup that
  // applies to a combatant of the fight selects that combatant and opens on its panel; anything else opens in the tables
  // drawer with that actor picked.
  const handleOpenTable = (open: Omit<OpenedTable, "n">) => {
    const table = rules?.tables?.[open.tableId];
    const actor = actors.get(open.actorId);
    const on =
      compiled !== null && table && actor && lookupFor({ table, actor, hasGm })
        ? encounter?.combatants.find((c) => c.actorId === open.actorId)
        : undefined;
    if (on) handleSelect(on.id);
    setOpened({ table: { ...open, n: (opened?.table.n ?? 0) + 1 }, panel: on !== undefined });
  };
  const harmPad = selected ? harmPadOf({ ruleset: rules, actor: selectedActor, combatant: selected }) : null;
  const maxFor = (actor: Actor | undefined) => (resource: string) =>
    compiled && actor
      ? (rangeOf({ compiled, resource, actor, characters, campaign: state.campaign.fields })?.max ?? null)
      : null;
  const maxOf = maxFor(selectedActor);
  // A row's tag, steppers and numbers (house decision #92).
  const shortcutsOf = (actorId: string) => (
    <RowShortcuts ruleset={rules} actor={actors.get(actorId)} run={run} maxOf={maxFor(actors.get(actorId))} />
  );

  // What an order on the command line can name and do (house decision #100).
  const resourceLabel = (id: string) => rules?.resources.find((r) => r.id === id)?.label ?? id;
  const harmDef = rules?.health.harm;
  const commandTable = encounter && {
    fighters: encounter.combatants.map((c) => ({ combatantId: c.id, actorId: c.actorId, name: c.name })),
    selected: selected ? { combatantId: selected.id, actorId: selected.actorId, name: selected.name } : null,
    conditions: encounter.conditionDefs.map((d) => ({ id: d.id, label: d.label })),
    pools: state.pools.map((p) => ({ id: p.id, label: p.label })),
    harm: harmDef
      ? {
          wounds: { id: harmDef.wounds, label: resourceLabel(harmDef.wounds) },
          shock: harmDef.shock ? { id: harmDef.shock, label: resourceLabel(harmDef.shock) } : null,
          mob: harmDef.mob !== undefined,
        }
      : null,
    track: encounter.health ? { id: encounter.health.resource, label: resourceLabel(encounter.health.resource) } : null,
    sides: sides !== null,
  };

  return (
    <>
      {noTurnOrder ? (
        <p className="dim" role="status">
          {t("noTurnOrder")}
        </p>
      ) : (
        <FightBar
          encounter={encounter}
          sessionRunning={state.session !== null}
          run={run}
          mode={mode}
          requests={{
            count: state.requests.length,
            list: (
              <RequestBar
                me={me}
                state={state}
                labels={resourceLabels(rules)}
                ruleset={rules}
                send={send}
                onSpent={onSpent}
              />
            ),
          }}
          sides={sides ?? undefined}
        />
      )}
      {encounter && <ReminderLines encounter={encounter} sides={sides ?? undefined} run={run} />}
      {encounter && <EndNotice encounter={encounter} />}
      {encounter && <PhaseBar encounter={encounter} run={run} />}
      {trackerRefusal && (
        <p className="error" role="alert">
          {trackerRefusal}
        </p>
      )}
      {encounter?.paused && (
        <p className="dim" role="status">
          {t("paused")}
        </p>
      )}
      {encounter ? (
        <fieldset disabled={encounter.paused} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
          {commandTable && <CommandLine table={commandTable} run={run} />}
          <div className="track">
            <div className="stack">
              {encounter.combatants.length === 0 && <p className="dim">{t("nobody", { mode })}</p>}
              {sides ? (
                <SidesOrder
                  encounter={encounter}
                  sides={sides}
                  actors={actors}
                  selectedId={selected?.id}
                  onSelect={handleSelect}
                  sustainedOf={sustainedOf}
                  shortcutsOf={shortcutsOf}
                  campaignId={state.campaign.id}
                  party={party}
                />
              ) : (
                <OrderList
                  encounter={encounter}
                  actors={actors}
                  selectedId={selected?.id}
                  onSelect={handleSelect}
                  run={run}
                  sustainedOf={sustainedOf}
                  shortcutsOf={shortcutsOf}
                  campaignId={state.campaign.id}
                  party={party}
                />
              )}
            </div>
            {selected && (
              <CombatantPanel
                key={selected.id}
                encounter={encounter}
                combatant={selected}
                actor={actors.get(selected.actorId)}
                run={runFrom(selected.id)}
                refusal={refusalAt({ refusal, at: selected.id })}
                mode={mode}
                onSheet={sheet.ruleset ? setSheetOf : undefined}
                terms={sheet.ruleset ? { ...sheet, ruleset: sheet.ruleset } : undefined}
                onCallTest={state.testDefs.length > 0 ? setTestFor : undefined}
                sides={sides ?? undefined}
                party={party}
                characters={partyActors(state.actors)}
                pools={state.pools}
                harm={harmPad && { pad: harmPad, maxOf }}
                spends={
                  maySpend &&
                  sheet.ruleset &&
                  selectedActor && (
                    <SpendButtons
                      ruleset={sheet.ruleset}
                      compiled={compiled}
                      state={state}
                      actor={selectedActor}
                      send={send}
                      onTable={handleOpenTable}
                      spent={spent}
                      onSpent={onSpent}
                    />
                  )
                }
                strike={
                  sheet.ruleset &&
                  compiled &&
                  selectedActor && (
                    <StrikeGuide
                      key={selectedActor.id}
                      ruleset={sheet.ruleset}
                      compiled={compiled}
                      attacker={selectedActor}
                      fighting={encounter.combatants.flatMap((x) => actors.get(x.actorId) ?? [])}
                      campaignId={state.campaign.id}
                      characters={characters}
                      campaign={state.campaign.fields}
                      books={sheet.books}
                      requestPage={sheet.requestPage}
                      run={runFrom(selected.id)}
                      onTable={handleOpenTable}
                      combatants={encounter.combatants}
                    />
                  )
                }
                lookups={
                  sheet.ruleset &&
                  compiled &&
                  selectedActor && (
                    <PanelLookups
                      lookups={tables.onPanel}
                      actor={selectedActor}
                      opened={opened?.panel ? opened.table : null}
                      onOpen={handleOpenTable}
                      campaignId={state.campaign.id}
                      compiled={compiled}
                      ruleset={sheet.ruleset}
                      characters={state.actors.filter((a) => a.kind === "pc" || a.kind === "companion").length}
                      campaign={state.campaign.fields}
                      pools={state.pools}
                      books={sheet.books}
                      requestPage={sheet.requestPage}
                      ask={askFrom(selected.id)}
                    />
                  )
                }
                sustained={
                  sheet.ruleset &&
                  selectedActor && (
                    <SustainedListEditor
                      ruleset={sheet.ruleset}
                      actor={selectedActor}
                      campaignId={state.campaign.id}
                      gm
                      send={send}
                    />
                  )
                }
              />
            )}
          </div>
          {encounter && (
            <AddCombatants encounter={encounter} actors={state.actors} run={run} mode={mode} sided={sides !== null} />
          )}
        </fieldset>
      ) : (
        !noTurnOrder && <p className="dim">{state.session ? t("noFight", { mode }) : t("startSession", { mode })}</p>
      )}
      {encounter && (
        <FightLog
          log={encounter.log ?? []}
          actors={actors}
          named={
            new Map([
              ...entries.map((e) => [e.id, e.title] as const),
              ...encounter.combatants.map((c) => [c.id, c.name] as const),
            ])
          }
          ruleset={rules ?? null}
          compiled={compiled}
          campaign={state.campaign.fields}
        />
      )}
      {!encounter && state.games[0] && <GameResult game={state.games[0]} onCorrect={handleCorrect} />}
      {sheet.ruleset && sheetActor && (
        <BottomSheet title={t("sheetOf", { name: sheetActor.name })} onClose={() => setSheetOf(null)}>
          <StatBlock actor={sheetActor} named>
            <SheetView
              key={sheetActor.id}
              actor={sheetActor}
              ruleset={sheet.ruleset}
              characters={characters}
              campaign={state.campaign.fields}
              gm={canInCampaign({ ctx: me, perm: gmPermOf(sheetActor.kind) })}
              send={send}
              books={sheet.books}
              campaignId={state.campaign.id}
              requestPage={sheet.requestPage}
              builderHref={
                gmSideOf({ me, kind: sheetActor.kind })
                  ? `/c/${state.campaign.id}/build/${sheetActor.id}?step=advance`
                  : null
              }
            />
          </StatBlock>
        </BottomSheet>
      )}
      {testFor && (
        <BottomSheet
          title={t("callTestFor", { name: actors.get(testFor)?.name ?? t("aCharacter") })}
          onClose={() => setTestFor(null)}
        >
          <CallForm
            key={testFor}
            state={state}
            send={send}
            initialTargets={[testFor]}
            onCalled={() => setTestFor(null)}
          />
        </BottomSheet>
      )}
      {/* Clocks need no fight and no session: they sit under the order, always usable. */}
      <ClocksPanel clocks={state.clocks} entries={entries} run={run} />
      <PoolsPanel pools={state.pools} me={me} send={send} />
      {rules && (
        <TablesPanel
          campaignId={state.campaign.id}
          ruleset={rules}
          compiled={compiled}
          listed={tables.listed}
          rolls={state.rolls}
          dealt={state.dealt}
          actors={state.actors}
          fighting={encounter?.combatants.map((c) => c.actorId) ?? []}
          hasGm={hasGm}
          campaign={state.campaign.fields}
          pools={state.pools}
          books={sheet.books}
          requestPage={sheet.requestPage}
          ask={askFrom(null)}
          opened={opened && !opened.panel ? opened.table : null}
        />
      )}
      {/* A board game's players, automa included, are characters: there are no creatures to spawn. */}
      {mode === "fight" && (
        <Creatures campaignId={state.campaign.id} send={send} state={state} ruleset={rules ?? null} entries={entries} />
      )}
    </>
  );
}
