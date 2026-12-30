"use client";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { compileRuleset } from "@inconsistable/rules-engine";

import { FightScreen } from "@/components/screen/table-screen/components/fight-screen/fight-screen";
import { OpenTests } from "@/components/screen/table-screen/components/open-tests/open-tests";
import { ScreenCard } from "@/components/screen/table-screen/components/screen-card/screen-card";
import { ActorPicture } from "@/components/ui/actor-picture/actor-picture";
import { ClocksView } from "@/components/ui/clocks-view/clocks-view";
import { EntryFields } from "@/components/ui/entry-fields/entry-fields";
import { PoolsView } from "@/components/ui/pools-view/pools-view";
import { RollsView } from "@/components/ui/rolls-view/rolls-view";
import { GameResult } from "@/components/ui/game-result/game-result";
import { HandoutDoc } from "@/components/ui/handout-doc/handout-doc";
import { MentionText } from "@/components/ui/mention-text/mention-text";
import { RecapCard } from "@/components/ui/recap-card/recap-card";
import { StatusScreen } from "@/components/ui/status-screen/status-screen";
import { SpotlightCard } from "@/components/ui/spotlight-card/spotlight-card";
import { XCardOverlay } from "@/components/ui/xcard/xcard-overlay";
import { useTable } from "@/hooks/use-table/use-table";
import { useWorldRefresh } from "@/hooks/use-world-refresh/use-world-refresh";
import type { RulesView } from "@/lib/rules-reader/rules-reader";
import { rangeOf } from "@/lib/sheet/sheet";
import { spotlitEntry, xcardUp } from "@/lib/spotlight/spotlight";
import { screenCardsOf, type ScreenCardOf } from "@/lib/table-screen/table-screen";

type TableScreenProps = { campaignId: string; view: RulesView | null };

// The TV at the table (docs/design.md §1.1): read from across the room, no input. It joins by a screen token and sees
// the party view; turn order, party bars and the revealed map join it with the first ruleset (P1) and maps (P2). A
// ruleset that lays out the screen adds a card per character (#127). While a fight runs the screen is the fight's alone
// (FightScreen): everything else waits until it ends, and only the spotlight and the X-card cover it.
export function TableScreen({ campaignId, view }: TableScreenProps) {
  const t = useTranslations("tableScreen");
  const tTable = useTranslations("table");
  const tStatus = useTranslations("status");
  const tSpot = useTranslations("spotlight");
  const { state, codex, online, xcard, send, requestPage } = useTable(campaignId);
  // The X-card's touch count when it last went by: until then the spotlight yields to it.
  const [xcardClosed, setXcardClosed] = useState(0);
  useWorldRefresh({ rendered: view?.first.world?.versionId ?? null, live: state?.campaign.worldVersionId });
  const ruleset = view?.ruleset ?? null;
  const compiled = useMemo(() => {
    const c = ruleset ? compileRuleset(ruleset) : null;
    return c?.ok ? c.compiled : null;
  }, [ruleset]);
  if (!state) return <StatusScreen text={tStatus("syncing")} />;
  const revealed = (codex?.entries ?? []).filter((e) => e.audienceMode === "all");
  const cards = screenCardsOf({ ruleset, state });
  const spotEntry = spotlitEntry({ spotlight: state.spotlight, entries: codex?.entries ?? [], held: [] });
  const characters = state.actors.filter((a) => a.kind === "pc").length;
  // One card per actor, its bounds worked out from what the screen received.
  const cardOf = ({ actor, rows }: ScreenCardOf) =>
    ruleset && (
      <ScreenCard
        key={actor.id}
        range={(resource) =>
          compiled ? rangeOf({ compiled, resource, actor, characters, campaign: state.campaign.fields }) : null
        }
        {...{ actor, ruleset, rows, send, requestPage }}
      />
    );
  return (
    <div className="surface-table" data-density="tv">
      <XCardOverlay signal={xcard} tv onClose={() => setXcardClosed(xcard)} />
      {spotEntry && !xcardUp({ signal: xcard, closedAt: xcardClosed }) && (
        // The GM's SHOW to everyone (#2): up on the TV until the GM clears it; a listed one never reaches the TV.
        <SpotlightCard
          key={state.spotlight?.at}
          entry={spotEntry}
          campaignId={campaignId}
          entries={codex?.entries ?? []}
          ruleset={ruleset}
          known={view?.first.entries ?? []}
          campaign={state.campaign.fields}
          kicker={tSpot("fromGm")}
        />
      )}
      {state.encounter ? (
        <FightScreen encounter={state.encounter} {...{ state, ruleset, online }} />
      ) : (
        <main className="screen stack">
          {/* The screen has no header band: the badge is its first row instead. */}
          {!online && (
            <span className="badge-offline" role="status">
              {tTable("offline")}
            </span>
          )}
          <h1 className="title">{state.campaign.name}</h1>
          <p>{state.session ? tTable("session", { number: state.session.number }) : t("between")}</p>
          <p className="dim">
            {/* Each with its picture once its holder or the GM showed it to the table (house decision #155). */}
            {state.actors
              .filter((a) => a.kind === "pc")
              .map((a, i) => (
                <span key={a.id}>
                  {i > 0 && " · "}
                  <ActorPicture campaignId={campaignId} actor={a} />
                  {a.name}
                </span>
              ))}
          </p>
          {/* "Last time...": while a session runs. */}
          {state.session && codex?.recaps[0] && <RecapCard recap={codex.recaps[0]} entries={codex.entries} />}
          <PoolsView pools={state.pools} />
          <ClocksView clocks={state.clocks} />
          <RollsView rolls={state.rolls} />
          {cards.length > 0 && <div className="screen-cards">{cards.map(cardOf)}</div>}
          {/* The newest ended game stays up until the next one starts. */}
          {state.games[0] && <GameResult game={state.games[0]} />}
          <OpenTests calls={state.tests} ruleset={ruleset} />
          {revealed.map((e) => (
            <section key={e.id} className="card">
              <strong>{e.title}</strong>
              <EntryFields
                ruleset={view?.ruleset ?? null}
                entry={e}
                campaignId={null}
                known={view?.first.entries ?? []}
                entries={codex?.entries ?? []}
                campaign={state.campaign.fields}
              />
              {e.layout !== null ? (
                <HandoutDoc
                  layout={e.layout}
                  header={e.header ?? ""}
                  title={e.title}
                  body={e.body}
                  entries={revealed}
                />
              ) : (
                <span>
                  <MentionText body={e.body} entries={revealed} />
                </span>
              )}
            </section>
          ))}
        </main>
      )}
    </div>
  );
}
