"use client";
import { useTranslations } from "next-intl";

import type { Encounter, LiveState } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { OpenTests } from "@/components/screen/table-screen/components/open-tests/open-tests";
import { EndNotice } from "@/components/ui/end-notice/end-notice";
import { OrderView } from "@/components/ui/order-view/order-view";
import { PoolsView } from "@/components/ui/pools-view/pools-view";
import { RollsView } from "@/components/ui/rolls-view/rolls-view";
import { useFit } from "@/hooks/use-fit/use-fit";
import { sustainedChips } from "@/lib/sustained/sustained";
import { shortName, turnOf } from "@/lib/table-screen/table-screen";
import { phaseOf } from "@/lib/track/track";

type FightScreenProps = {
  encounter: Encounter;
  state: LiveState;
  ruleset: Ruleset | null;
  online: boolean;
};

// The TV while a fight runs: whose turn it is in the largest type, the round and the shared pools beside it, then
// everyone in the fight, fitted to the screen because nobody can scroll it. A sides fight stands its sides next to each
// other; any other order keeps its one order, in two columns. What the table does meanwhile (a Test, the last roll)
// takes one line between; the rest of the screen waits until the fight ends.
export function FightScreen({ encounter, state, ruleset, online }: FightScreenProps) {
  const t = useTranslations("orderView");
  const tTable = useTranslations("table");
  const fit = useFit<HTMLElement>({ note: (count) => t("notShown", { count }) });
  const sides = ruleset?.initiative?.strategy === "sides" ? ruleset.initiative : undefined;
  const phase = phaseOf(encounter);
  const turn = turnOf({ encounter, sides });
  const round = phase
    ? t("roundPhase", { round: encounter.round, phase: phase.label })
    : t("round", { round: encounter.round });
  const turnWords = () => {
    if (turn?.key === "acting") return t("lineActing", { name: shortName(turn.name) });
    if (turn?.key === "unseen") return t("lineUnseen");
    if (turn?.key === "pick") return t("linePick", { side: turn.side });
    if (turn?.key === "complete") return t("lineComplete", { round: turn.round });
    if (turn?.key === "setup") return t("lineSetup");
    return phase?.mode === "simultaneous" ? phase.label : t("lineNobody");
  };
  return (
    <main ref={fit} className="screen screen-fight">
      <header className="fight-head">
        <h1 className="title fight-turn">
          <span role="status">{turnWords()}</span>
        </h1>
        <div className="fight-facts">
          {!online && (
            <span className="badge-offline" role="status">
              {tTable("offline")}
            </span>
          )}
          {/* A sides fight still being set up has no round yet. */}
          {encounter.begun !== false && <h2 className="title">{round}</h2>}
          {encounter.paused && <span className="chip">{t("paused")}</span>}
          <PoolsView pools={state.pools} />
        </div>
      </header>
      {/* useFit writes and shows it: rows are only ever left out of the ones this screen was sent. */}
      <p className="fight-more" role="status" hidden />
      <div className="fight-news">
        <EndNotice encounter={encounter} />
        <OpenTests calls={state.tests} ruleset={ruleset} />
        <RollsView rolls={state.rolls.slice(0, 1)} />
      </div>
      <OrderView
        encounter={encounter}
        sides={sides}
        conditions={ruleset?.conditions}
        sustainedOf={(id) => sustainedChips({ ruleset, actor: state.actors.find((a) => a.id === id) })}
        party={state.actors.filter((a) => a.kind === "pc").map((a) => a.id)}
      />
    </main>
  );
}
