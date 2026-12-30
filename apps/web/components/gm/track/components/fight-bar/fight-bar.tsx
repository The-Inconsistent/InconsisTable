"use client";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";

import type { Encounter } from "@inconsistable/core-schema";
import type { SidesInitiative } from "@inconsistable/rules-engine";

import { REQUEST_BAR_ID, REQUEST_SETTLE_MS } from "@/components/gm/request-bar/constants";
import { RequestCount } from "@/components/gm/request-count/request-count";
import { SidesControls } from "@/components/gm/track/components/sides-controls/sides-controls";
import { TURN_BACK_ASKS_OVER, type Run, type TrackMode } from "@/components/gm/track/constants";

type FightBarProps = {
  encounter: Encounter | null;
  sessionRunning: boolean;
  run: Run;
  mode: TrackMode;
  /** The spend requests that wait: counted in a slot of the bar that is kept free for it, listed in a panel under it. */
  requests: { count: number; list: ReactNode };
  /** The pinned ruleset's sides order, when it has one: the turn buttons follow it. */
  sides?: SidesInitiative;
};

// The bar that stays under the thumb: the round, Prev and Next, Undo (always, even between fights: it takes back the
// newest step of the session) and TURN BACK, named by the turn step it would take back (house decision #82). Ending the
// fight asks twice, because temporary creatures go with it and that stays.
export function FightBar({ encounter, sessionRunning, run, mode, requests, sides }: FightBarProps) {
  const t = useTranslations("fightBar");
  const [ending, setEnding] = useState(false);
  const [endingGame, setEndingGame] = useState(false);
  const [turningBack, setTurningBack] = useState(false);
  const [listing, setListing] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const back = encounter?.turnBack;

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

  // TURN BACK: the last turn step and everything since; a step of more than five actions asks a second tap.
  const handleTurnBack = async () => {
    if (back !== undefined && back.later + 1 > TURN_BACK_ASKS_OVER && !turningBack) return setTurningBack(true);
    setTurningBack(false);
    await run({ type: "event.turnBack" });
  };

  // External system: the clock. The list closes a moment after the last answer, so a second tap lands on it and not on
  // the fight, and the next request does not open over the fight by itself.
  const answered = listing && requests.count === 0;
  useEffect(() => {
    if (!answered) return;
    const timer = setTimeout(() => setListing(false), REQUEST_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [answered]);

  // SEE REQUESTS: opens the list under the bar and puts it in focus, or closes it. The page does not scroll.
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

  const waiting = (
    <>
      <RequestCount count={requests.count} panel={{ open: listing, onToggle: handleList }} />
      {listing && <div className="request-panel">{requests.list}</div>}
    </>
  );

  return (
    <div className="fightbar" role="toolbar" aria-label={t("label", { mode })} ref={bar}>
      {encounter ? (
        <>
          <span key={encounter.round} className="round">
            {/* A sides fight that has not begun is still being set up: there is no round yet. */}
            {encounter.begun === false ? t("setup") : t("round", { round: encounter.round })}
          </span>
          {waiting}
          {sides ? (
            <SidesControls encounter={encounter} run={run} />
          ) : (
            <>
              <button className="btn" disabled={encounter.paused} onClick={() => run({ type: "turn.prev" })}>
                {t("prev")}
              </button>
              <button
                className="btn primary turn-primary"
                disabled={encounter.paused}
                onClick={() => run({ type: "turn.next" })}
              >
                {t("next")}
              </button>
            </>
          )}
        </>
      ) : (
        <>
          <span className="round">{t("noFight", { mode })}</span>
          {waiting}
          <button
            className="btn primary"
            disabled={!sessionRunning}
            onClick={() => run({ type: "encounter.start" })}
            title={sessionRunning ? undefined : t("startSessionFirst")}
          >
            {t("start", { mode })}
          </button>
        </>
      )}
      <button className="btn" onClick={() => run({ type: "event.undo" })} disabled={!sessionRunning}>
        {t("undo")}
      </button>
      {encounter && (
        <button
          className="btn turn-back"
          disabled={back === undefined}
          onClick={handleTurnBack}
          onBlur={() => setTurningBack(false)}
        >
          {back === undefined
            ? t("turnBackNone")
            : turningBack
              ? t("turnBackConfirm", { count: back.later + 1 })
              : t("turnBack", { kind: back.kind, name: back.name ?? "", round: back.round, later: back.later })}
        </button>
      )}
      {encounter?.scoring && (
        <button
          className="btn"
          data-attention={encounter.endMet.length > 0}
          disabled={encounter.paused}
          onClick={handleEndGame}
          onBlur={() => setEndingGame(false)}
        >
          {endingGame ? t("endGameConfirm") : t("endGame")}
        </button>
      )}
      {encounter && (
        <button className="btn" disabled={encounter.paused} onClick={handleEnd} onBlur={() => setEnding(false)}>
          {ending ? t("endConfirm", { mode }) : t("end", { mode })}
        </button>
      )}
    </div>
  );
}
