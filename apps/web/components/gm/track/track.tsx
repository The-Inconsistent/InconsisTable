"use client";
import { useTranslations } from "next-intl";
import { useMemo, useState, type ReactNode } from "react";

import {
  canInCampaign,
  gmPermOf,
  isAlly,
  PARTY_KINDS,
  type ActionInput,
  type BookSource,
  type CodexEntry,
  type Combatant,
  type LiveState,
  type Me,
} from "@inconsistable/core-schema";

import { compileRuleset, partySide, type Ruleset } from "@inconsistable/rules-engine";

import { RequestBar } from "@/components/gm/request-bar/request-bar";
import { SpendButtons } from "@/components/gm/spend-buttons/spend-buttons";
import { SustainedListEditor } from "@/components/ui/sustained-list/sustained-list";
import { StrikeGuide } from "@/components/ui/strike-guide/strike-guide";
import { Creatures } from "@/components/gm/creatures/creatures";
import { AddToFight } from "@/components/gm/track/components/add-to-fight/add-to-fight";
import { AllyChip } from "@/components/gm/track/components/ally-chip/ally-chip";
import { CommandLine } from "@/components/gm/track/components/command-line/command-line";
import { FightLog } from "@/components/gm/track/components/fight-log/fight-log";
import { ClocksPanel } from "@/components/gm/track/components/clocks-panel/clocks-panel";
import { PoolsPanel } from "@/components/gm/track/components/pools-panel/pools-panel";
import { CombatantPanel } from "@/components/gm/track/components/combatant-panel/combatant-panel";
import { PanelLookups } from "@/components/gm/track/components/combatant-panel/components/panel-lookups/panel-lookups";
import { HarmPad } from "@/components/gm/track/components/combatant-panel/components/harm-pad/harm-pad";
import { FightRow } from "@/components/gm/track/components/fight-row/fight-row";
import { FightTable } from "@/components/gm/track/components/fight-table/fight-table";
import { FightTop } from "@/components/gm/track/components/fight-top/fight-top";
import { HitPad } from "@/components/gm/track/components/hit-pad/hit-pad";
import { OrderScore, OrderSteps } from "@/components/gm/track/components/order-controls/order-controls";
import { SideActions } from "@/components/gm/track/components/side-actions/side-actions";
import { FightBar } from "@/components/gm/track/components/fight-bar/fight-bar";
import { TablesPanel } from "@/components/gm/track/components/tables-panel/tables-panel";
import { PhaseBar } from "@/components/gm/track/components/phase-bar/phase-bar";
import { ReminderLines } from "@/components/gm/track/components/reminder-lines/reminder-lines";
import { RowShortcuts } from "@/components/gm/track/components/row-shortcuts/row-shortcuts";
import { CallForm } from "@/components/gm/tests/components/call-form/call-form";
import { SheetView } from "@/components/sheet/sheet-view/sheet-view";
import { EndNotice } from "@/components/ui/end-notice/end-notice";
import { GameResult } from "@/components/ui/game-result/game-result";
import { BottomSheet } from "@/components/ui/bottom-sheet/bottom-sheet";
import { StatBlock } from "@/components/ui/stat-block/stat-block";
import type { RequestPage, Send } from "@/hooks/use-table/use-table";
import { partyActors } from "@/lib/allies/allies";
import { harmPadOf, rowTracks, type RowTrack } from "@/lib/harm/harm";
import { afterAnswer, afterSelect, refusalAt, type Refusal } from "@/lib/refusal/refusal";
import { gmSideOf } from "@/lib/ledger/table";
import type { Spent, SpentInputs } from "@/lib/spends/spends";
import { sustainedChips } from "@/lib/sustained/sustained";
import { rangeOf } from "@/lib/sheet/sheet";
import { lacksTurnOrder } from "@/lib/area/area";
import { rowShortcutsOf } from "@/lib/row-shortcuts/row-shortcuts";
import { groupBySide, markOf } from "@/lib/sides/sides";
import { currentOf, stateKey } from "@/lib/track/track";
import { resourceLabels } from "@/lib/spend-request/spend-request";
import { lookupFor, trackTables } from "@/lib/track-tables/track-tables";
import type { FightColumn, OpenedTable, TrackMode } from "@/components/gm/track/constants";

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
  /** What the page puts first on the fight's top line: the way back to the area. */
  lead?: ReactNode;
  /** The seat has no GM header: the clocks, the pools and the list of tables stand under the fight (a room without a GM). */
  reference?: boolean;
};

// TRACK: the fight from the GM's tablet, on one page. A table of who fights (each row its turn, its numbers, what the
// players see), beside it only what is about the one selected, and one bar at the foot; the log is a drawer (house
// decision #261). The selection follows the turn. Initiative is typed from the dice (the app never rolls).
export function Track({ me, state, send, sheet, entries, spent, onSpent, lead, reference = false }: TrackProps) {
  const t = useTranslations("track");
  const tOrder = useTranslations("orderList");
  const tState = useTranslations("combatState");
  const [sheetOf, setSheetOf] = useState<string | null>(null);
  const [testFor, setTestFor] = useState<string | null>(null); // the actor a Test is being called for
  // The table a spend, the strike guide or a line opened last, and whether it opened on the combatant's panel.
  const [opened, setOpened] = useState<{ table: OpenedTable; panel: boolean } | null>(null);
  const [selectedId, setSelectedId] = useState<string | undefined>();
  // The number tapped on a row, whose pad is open under it.
  const [padOn, setPadOn] = useState<{ id: string; key: RowTrack["key"] } | null>(null);
  const [adding, setAdding] = useState<boolean | null>(null);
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
  // The selection follows the turn: when it passes, what the GM had picked is let go, with the pad and the table open on it.
  const turn = encounter?.currentId ?? null;
  const [turnSeen, setTurnSeen] = useState(turn);
  if (turn !== turnSeen) {
    setTurnSeen(turn);
    setSelectedId(undefined);
    setPadOn(null);
    if (opened?.panel) setOpened(null);
  }
  // ADD TO FIGHT is open while the fight is empty; adding someone from it keeps it open until the GM is done, because the
  // foes usually follow the characters. The next fight starts over.
  if (!encounter && adding !== null) setAdding(null);
  const addOpen = adding ?? encounter?.combatants.length === 0;
  // Between two turns of a sides fight, the next one the side that is up can start.
  const upNext =
    sides && encounter?.sideUp
      ? encounter.combatants.find(
          (c) => c.side === encounter.sideUp && markOf({ encounter, combatant: c, sides }) === "ready",
        )
      : undefined;
  const selected =
    encounter?.combatants.find((c) => c.id === selectedId) ??
    (encounter ? (currentOf(encounter) ?? upNext ?? encounter.combatants[0]) : undefined);
  const characters = state.actors.filter((x) => x.kind === "pc").length;
  const trackerRefusal = refusalAt({ refusal, at: null });

  // SELECT: another combatant's panel opens; a refusal about the one before goes, and so does a table opened on a panel,
  // which has been shown once and must not come back each time its combatant is picked again.
  const handleSelect = (id: string) => {
    setRefusal(afterSelect({ refusal, was: selected?.id, now: id }));
    setSelectedId(id);
    if (opened?.panel) setOpened(null);
    if (padOn?.id !== id) setPadOn(null);
  };

  // A NUMBER of a row: selects it and opens the number's pad under it; a second tap folds the pad.
  const handleNumber = (id: string) => (key: RowTrack["key"]) => {
    handleSelect(id);
    setPadOn(padOn?.id === id && padOn.key === key ? null : { id, key });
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
  // A resource's limit for a combatant, to say what is left of it.
  const maxFor = (actorId: string) => (resource: string) => {
    const actor = actors.get(actorId);
    return compiled && actor
      ? (rangeOf({ compiled, resource, actor, characters, campaign: state.campaign.fields })?.max ?? null)
      : null;
  };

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

  // Each combatant's numbers, and the columns a group of them needs.
  const health = encounter?.health ? { label: resourceLabel(encounter.health.resource) } : null;
  const numbers = new Map(
    encounter?.combatants.map((c) => {
      const actor = actors.get(c.actorId);
      const pad = harmPadOf({ ruleset: rules, actor, combatant: c });
      const tracks = rowTracks({ pad, health, actor, combatant: c, maxOf: maxFor(c.actorId) });
      // The other numbers its layout names (house decision #92), less the ones a track of the row says already.
      const harm = rules?.health.harm;
      const said = [harm?.wounds, harm?.shock, harm?.mob?.members, encounter.health?.resource];
      const { numbers } = rowShortcutsOf({ ruleset: rules, actor, maxOf: maxFor(c.actorId) });
      return [c.id, { pad, tracks, values: numbers.filter((n) => !said.includes(n.id)) }] as const;
    }),
  );
  const columnsOf = (list: readonly Combatant[]): FightColumn[] => {
    const all = list.map((c) => numbers.get(c.id));
    const columns = [
      ...all.flatMap((n) => n?.tracks.map((x) => ({ key: x.key, label: x.mob ? "" : x.label })) ?? []),
      ...all.flatMap((n) => n?.values.map((x) => ({ key: x.id, label: x.label })) ?? []),
    ];
    return [...new Set(columns.map((x) => x.key))].map(
      (key) => columns.find((x) => x.key === key && x.label !== "") ?? columns.find((x) => x.key === key)!,
    );
  };

  // The pad of the number tapped on this row.
  const padOf = (c: Combatant) => {
    const actor = actors.get(c.actorId);
    const pad = numbers.get(c.id)?.pad;
    if (padOn?.id !== c.id || !encounter) return null;
    if (rules && pad && actor && padOn.key !== "health")
      return (
        <HarmPad
          key={padOn.key}
          combatant={c}
          actor={actor}
          pad={pad}
          ruleset={rules}
          start={padOn.key}
          run={runFrom(c.id)}
        />
      );
    return encounter.health && <HitPad combatant={c} health={encounter.health} run={runFrom(c.id)} />;
  };

  // A seated order has no scores: the seats go round the table from the first player.
  const seated = encounter != null && encounter.firstPlayer !== null;
  const rowOf = (c: Combatant, columns: readonly FightColumn[]) => {
    if (!encounter) return null;
    const actor = actors.get(c.actorId);
    const isSelected = c.id === selected?.id;
    const word = stateKey({ current: !sides && c.id === encounter.currentId, healthState: actor?.fields.healthState });
    const ally = actor !== undefined && isAlly({ party, side: c.side, kind: actor.kind });
    const own = numbers.get(c.id);
    return (
      <FightRow
        key={c.id}
        combatant={c}
        actor={actor}
        campaignId={state.campaign.id}
        columns={columns}
        tracks={own?.tracks ?? []}
        values={own?.values ?? []}
        mark={
          sides ? (
            <SideActions encounter={encounter} combatant={c} sides={sides} pools={state.pools} run={run} />
          ) : (
            !seated && <OrderScore combatant={c} run={run} />
          )
        }
        acting={c.id === encounter.currentId}
        done={encounter.done.includes(c.id)}
        selected={isSelected}
        padKey={padOn?.id === c.id ? padOn.key : null}
        pad={padOf(c)}
        onSelect={() => handleSelect(c.id)}
        onNumber={handleNumber(c.id)}
        sees={!ally && !(actor && PARTY_KINDS.has(actor.kind))}
        run={run}
        conditions={rules?.conditions ?? encounter.conditionDefs}
        terms={rules ? { ruleset: rules, books: sheet.books, requestPage: sheet.requestPage } : undefined}
        sustained={sustainedOf(c.actorId)}
        chips={
          <>
            {c.id === encounter.firstId && (
              <span className="chip" data-first="true">
                {tOrder("first")}
              </span>
            )}
            <AllyChip party={party} combatant={c} actors={actors} />
            {word && (
              <span className="state-word" data-state={word}>
                {tState(word)}
              </span>
            )}
          </>
        }
        end={!sides && isSelected && <OrderSteps encounter={encounter} combatant={c} run={run} />}
      />
    );
  };
  // ADD, from the open panel: whatever it sends keeps it open.
  const handleAdd =
    <R,>(act: (a: ActionInput) => R) =>
    (a: ActionInput) => {
      setAdding(true);
      return act(a);
    };
  // One table a side, or one for everybody in turn.
  const groups = !encounter
    ? []
    : sides
      ? groupBySide({ combatants: encounter.combatants, sides })
      : [{ id: "order", label: tOrder("label"), combatants: encounter.combatants }];
  const creatures = {
    campaignId: state.campaign.id,
    send,
    state,
    ruleset: rules ?? null,
    entries,
  };

  return (
    <>
      <FightTop encounter={encounter} mode={mode} sides={sides ?? undefined} run={run} lead={lead}>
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
      </FightTop>
      {noTurnOrder && (
        <p className="dim" role="status">
          {t("noTurnOrder")}
        </p>
      )}
      {encounter && <ReminderLines encounter={encounter} sides={sides ?? undefined} run={run} />}
      {encounter && <EndNotice encounter={encounter} />}
      {encounter && <PhaseBar encounter={encounter} run={run} />}
      {noTurnOrder && trackerRefusal && (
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
          <div className="track">
            <div className="stack">
              {encounter.combatants.length === 0 && <p className="dim">{t("nobody", { mode })}</p>}
              {groups.map((g) => {
                const columns = columnsOf(g.combatants);
                return (
                  g.combatants.length > 0 && (
                    <FightTable
                      key={g.id}
                      label={g.label}
                      acted={
                        sides && {
                          done: g.combatants.filter((c) => encounter.done.includes(c.id)).length,
                          count: g.combatants.length,
                        }
                      }
                      party={g.id === party}
                      columns={columns}
                    >
                      {g.combatants.map((c) => rowOf(c, columns))}
                    </FightTable>
                  )
                );
              })}
              {addOpen && (
                <AddToFight
                  encounter={encounter}
                  actors={state.actors}
                  run={handleAdd(run)}
                  mode={mode}
                  sided={sides !== null}
                  creatures={mode === "fight" ? { ...creatures, send: handleAdd(send) } : null}
                  onClose={() => setAdding(false)}
                />
              )}
            </div>
            {selected && (
              <div className="stack fight-aside">
                <CombatantPanel
                  key={selected.id}
                  encounter={encounter}
                  combatant={selected}
                  actor={actors.get(selected.actorId)}
                  run={runFrom(selected.id)}
                  refusal={refusalAt({ refusal, at: selected.id })}
                  mode={mode}
                  onSheet={sheet.ruleset ? setSheetOf : undefined}
                  onCallTest={state.testDefs.length > 0 ? setTestFor : undefined}
                  party={party}
                  characters={partyActors(state.actors)}
                  shortcuts={<RowShortcuts ruleset={rules} actor={selectedActor} run={run} />}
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
              </div>
            )}
          </div>
        </fieldset>
      ) : (
        !noTurnOrder && <p className="dim">{state.session ? t("noFight", { mode }) : t("startSession", { mode })}</p>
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
      {reference && (
        <>
          <ClocksPanel clocks={state.clocks} entries={entries} run={run} />
          <PoolsPanel pools={state.pools} me={me} send={send} />
        </>
      )}
      {/* A board game deals from its decks all the time, so its tables stay on the page too. */}
      {rules && (
        <TablesPanel
          campaignId={state.campaign.id}
          ruleset={rules}
          compiled={compiled}
          listed={reference || mode === "game" ? tables.listed : []}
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
      {!encounter && mode === "fight" && <Creatures {...creatures} />}
      {!noTurnOrder && (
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
          selected={selected}
          again={new Set(rules?.conditions.filter((d) => d.stacking !== "none").map((d) => d.id))}
          refusal={trackerRefusal}
          adding={addOpen}
          onAdd={() => setAdding(!addOpen)}
        >
          {commandTable && <CommandLine table={commandTable} run={run} />}
        </FightBar>
      )}
    </>
  );
}
