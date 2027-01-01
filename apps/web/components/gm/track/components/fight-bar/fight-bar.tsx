"use client";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";

import type { Combatant, Encounter } from "@inconsistable/core-schema";
import type { SidesInitiative } from "@inconsistable/rules-engine";

import { REQUEST_BAR_ID, REQUEST_SETTLE_MS } from "@/components/gm/request-bar/constants";
import { RequestCount } from "@/components/gm/request-count/request-count";
import { ConditionPills } from "@/components/gm/track/components/condition-pills/condition-pills";
import { SidesControls } from "@/components/gm/track/components/sides-controls/sides-controls";
import type { FightPanel, Run, TrackMode } from "@/components/gm/track/constants";
import { primaryOf } from "@/lib/sides/sides";

type FightBarProps = {
  encounter: Encounter | null;
  sessionRunning: boolean;
  run: Run;
  mode: TrackMode;
  /** The spend requests that wait: counted in a slot of the bar that is kept free for it, listed in a panel over it. */
  requests: { count: number; list: ReactNode };
  /** The pinned ruleset's sides order, when it has one: the turn buttons follow it. */
  sides?: SidesInitiative;
  selected: Combatant | undefined;
  /** The conditions that can be put on someone who has them already. */
  again: ReadonlySet<string>;
  /** What the server refused last, said on the bar: it stays on the screen however far the page is scrolled. */
  refusal: string | null;
  adding: boolean;
  onAdd: () => void;
  /** The ORDER line, beside UNDO. */
  children?: ReactNode;
};

// The one bar of a fight, docked at the foot of the screen under the thumb: the turn's main button, + CONDITION on the
// selected combatant, ADD TO FIGHT, and MORE for what a fight seldom needs; under them the ORDER line and Undo (always,
// even between fights: it takes back the newest step of the session). One panel at a time opens above the buttons. Ending
// the fight asks twice, because temporary creatures go with it and that stays.
export function FightBar({
  encounter,
  sessionRunning,
  run,
  mode,
  requests,
  sides,
  selected,
  again,
  refusal,
  adding,
  onAdd,
  children,
}: FightBarProps) {
  const t = useTranslations("fightBar");
  const tPanel = useTranslations("combatantPanel");
  const [panel, setPanel] = useState<FightPanel | null>(null);
  const [ending, setEnding] = useState(false);
  const [endingGame, setEndingGame] = useState(false);
  const [listing, setListing] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const paused = encounter?.paused ?? false;
  const togglePanel = (p: FightPanel) => () => setPanel(panel === p ? null : p);

  // END: the first tap asks, the second ends and clears the temporary creatures nobody marked Keep.
  const handleEnd = async () => {
    if (!ending) return setEnding(true);
    setEnding(false);
    await run({ type: "encounter.end" });
  };

  // END GAME: the first tap asks (it cannot be undone), the second scores everyone, saves the results and ends the fight.
  const handleEndGame = async () => {
    if (!endingGame) return setEndingGame(true);
    setEndingGame(false);
    await run({ type: "game.end" });
  };

  // BEGIN ROUND early, before everyone has acted.
  const handleNewRound = async () => {
    setPanel(null);
    await run({ type: "rule.op", primitive: "initiative.sides", op: "newRound", input: {} });
  };
  const handleRemove = async (c: Combatant) => {
    setPanel(null);
    await run({ type: "encounter.remove", combatantId: c.id });
  };

  // External system: the clock. The list closes a moment after the last answer, so a second tap lands on it and not on
  // the fight, and the next request does not open over the fight by itself.
  const answered = listing && requests.count === 0;
  useEffect(() => {
    if (!answered) return;
    const timer = setTimeout(() => setListing(false), REQUEST_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [answered]);

  // SEE REQUESTS: opens the list over the bar and puts it in focus, or closes it. The page does not scroll.
  const handleList = () => {
    flushSync(() => setListing(!listing));
    document.getElementById(REQUEST_BAR_ID)?.focus({ preventScroll: true });
  };
  // External system: the document's keys. Escape closes the list wherever focus is (an answered request leaves it on the
  // page) and gives the focus back to its button. A sheet that has the focus takes its own Escape first.
  useEffect(() => {
    if (!listing) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      setListing(false);
      bar.current?.querySelector<HTMLButtonElement>(".request-count > button")?.focus({ preventScroll: true });
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [listing]);

  return (
    <div className="fightbar" role="toolbar" aria-label={t("label", { mode })} ref={bar}>
      {listing && <div className="request-panel">{requests.list}</div>}
      {refusal && (
        <p className="error" role="alert">
          {refusal}
        </p>
      )}
      {encounter && panel === "conditions" && selected && (
        <fieldset className="fight-panel" disabled={paused}>
          <ConditionPills
            key={selected.id}
            combatant={selected}
            defs={encounter.conditionDefs}
            again={again}
            run={run}
          />
        </fieldset>
      )}
      {encounter && panel === "more" && (
        <fieldset className="fight-panel row" disabled={paused}>
          {sides && encounter.begun === true && primaryOf(encounter)?.key !== "newRound" && (
            <button className="btn" onClick={handleNewRound}>
              {t("newRound", { round: encounter.round + 1 })}
            </button>
          )}
          {selected && (
            <button className="btn" onClick={() => handleRemove(selected)}>
              {tPanel("removeFromFight", { mode, name: selected.name })}
            </button>
          )}
          {encounter.scoring && (
            <button
              className="btn"
              data-attention={encounter.endMet.length > 0}
              onClick={handleEndGame}
              onBlur={() => setEndingGame(false)}
            >
              {endingGame ? t("endGameConfirm") : t("endGame")}
            </button>
          )}
          <button className="btn" onClick={handleEnd} onBlur={() => setEnding(false)}>
            {ending ? t("endConfirm", { mode }) : t("end", { mode })}
          </button>
        </fieldset>
      )}
      <fieldset className="fight-keys" disabled={paused}>
        {!encounter && (
          <button
            className="btn primary"
            disabled={!sessionRunning}
            onClick={() => run({ type: "encounter.start" })}
            title={sessionRunning ? undefined : t("startSessionFirst")}
          >
            {t("start", { mode })}
          </button>
        )}
        {encounter &&
          (sides ? (
            <SidesControls encounter={encounter} sides={sides} selected={selected} run={run} />
          ) : (
            <>
              <button className="btn primary turn-primary" onClick={() => run({ type: "turn.next" })}>
                {t("next")}
              </button>
              <button className="btn" onClick={() => run({ type: "turn.prev" })}>
                {t("prev")}
              </button>
            </>
          ))}
        {encounter && selected && encounter.conditionDefs.length > 0 && (
          <button className="btn" aria-expanded={panel === "conditions"} onClick={togglePanel("conditions")}>
            {t("condition")}
          </button>
        )}
        {encounter && (
          <>
            <button className="btn" aria-expanded={adding} onClick={onAdd}>
              {t("add", { mode })}
            </button>
            <button className="btn" aria-expanded={panel === "more"} onClick={togglePanel("more")}>
              {t("more")}
            </button>
          </>
        )}
      </fieldset>
      <div className="fight-order">
        {children && <fieldset disabled={paused}>{children}</fieldset>}
        <RequestCount count={requests.count} panel={{ open: listing, onToggle: handleList }} />
        <button className="act" onClick={() => run({ type: "event.undo" })} disabled={!sessionRunning}>
          {t("undo")}
        </button>
      </div>
    </div>
  );
}
