"use client";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";

import type { OfferState, TestCall, TestDef, TestResult, TestTargetState } from "@inconsistable/core-schema";
import { ACQUIRE_OFFERS, type AdvantageMode } from "@inconsistable/rules-engine";

import { OutcomePad } from "@/components/ui/outcome-pad/outcome-pad";
import { PoolOutcome } from "@/components/ui/pool-outcome/pool-outcome";
import { PoolPad } from "@/components/ui/pool-pad/pool-pad";
import { RollPad } from "@/components/ui/roll-pad/roll-pad";
import type { Send } from "@/hooks/use-table/use-table";
import { outcomeLabel } from "@/lib/outcome-label/outcome-label";
import { outcomeClass, outcomeKey, signed } from "@/lib/roll-slots/roll-slots";
import { callWords } from "@/lib/test-inputs/test-inputs";

type CallCardProps = {
  call: TestCall;
  /** The called Test as the ruleset declares it, for its words; undefined when the room no longer has it. */
  def: TestDef | undefined;
  names: ReadonlyMap<string, string>;
  send: Send;
  /** The Test is named and counted above it already (a closed call's line). */
  headless?: boolean;
};

// One called Test on the GM's tablet, with no frame: who was called, what they need and rolled, REPORT for someone, and
// how it is closed. A state is said only when it is not the usual one (house decision #258).
export function CallCard({ call, def, names, send, headless = false }: CallCardProps) {
  const t = useTranslations("callCard");
  const format = useFormatter();
  const [reporting, setReporting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = call.status === "open";
  const { title, details } = callWords({ call, def });
  const about = [
    ...(call.acquire ? [t("acquiring", { item: call.acquire.name })] : []),
    ...details,
    // Hidden is the usual, and a reported Test has no number.
    ...(call.showTarget && !call.outcomes ? [t("numberShown")] : []),
  ].join(" · ");

  // What an offer changes, in the ruleset's words: "+1 Menace, +6 Spare".
  const changesText = (o: OfferState): string =>
    o.changes
      .map((c) => t("offerChange", { by: format.number(c.by, { signDisplay: "always" }), label: c.label }))
      .join(", ");

  // An offer's words: an acquisition's grant (house decision #102) names the item it grants, then what it costs.
  const offerText = (o: OfferState): string =>
    [Object.values<string>(ACQUIRE_OFFERS).includes(o.id) ? t("grant", { item: o.label }) : o.label, changesText(o)]
      .filter((x) => x !== "")
      .join(" · ");

  // An offer of a taker's result: applied once through the ordinary writes; the server refuses a second tap.
  const handleOffer = (actorId: string, offerId: string) => async () => {
    const r = await send({ type: "test.applyOffer", callId: call.id, actorId, offerId });
    setError(r.ok ? null : r.error);
  };

  // A reported roll in one line, GM side: the die, the modifier, the total and the outcome the server resolved.
  const resultText = (target: TestTargetState & { report: TestResult }): string => {
    const r = target.report;
    if (call.outcomes)
      return t("reportedResult", { label: outcomeLabel({ outcomes: call.outcomes, id: r.outcome }) ?? "?" });
    const sum =
      r.natural !== null && target.modifier !== null
        ? `${r.natural} ${signed(target.modifier)} = ${r.total}`
        : t("total", { total: r.total ?? r.natural ?? "?" });
    const key = outcomeKey(r.outcome);
    return [sum, key && t(`outcome.${key}`)].filter(Boolean).join(" · ");
  };

  // REPORT FOR: the GM types the die a player read out, or fixes a report.
  const handleReport =
    (actorId: string) =>
    async (roll: { advantage: AdvantageMode; faces: number[] }): Promise<string | null> => {
      const r = await send({
        type: "test.report",
        callId: call.id,
        actorId,
        advantage: roll.advantage,
        roll: { kind: "faces", faces: roll.faces },
      });
      if (r.ok) setReporting(null);
      return r.ok ? null : r.error;
    };

  // REPORT OUTCOME FOR: the GM picks the result the table worked out, or fixes a report.
  const handleOutcomeReport =
    (actorId: string) =>
    async (outcome: string): Promise<string | null> => {
      const r = await send({ type: "test.report", callId: call.id, actorId, outcome });
      if (r.ok) setReporting(null);
      return r.ok ? null : r.error;
    };

  // REPORT POOL FOR: the GM counts the dice a player read out, or fixes a report.
  const handlePoolReport =
    (actorId: string) =>
    async (roll: { kind: "pool"; counts: Record<string, number>; special: number[] }): Promise<string | null> => {
      const r = await send({ type: "test.report", callId: call.id, actorId, advantage: "none", roll });
      if (r.ok) setReporting(null);
      return r.ok ? null : r.error;
    };

  // CLOSE: ends the call; with `reveal` the called characters see each other's results.
  const handleClose = async (reveal: boolean) => {
    const r = await send({ type: "test.close", callId: call.id, reveal });
    setError(r.ok ? null : r.error);
  };

  // What a taker needs: their dice and the number, or what is added and the number. A pool's +0 is not said.
  const needText = ({ modifier, pool, target }: TestTargetState): string | null => {
    if (call.outcomes) return null;
    if (call.pool)
      return t("poolLine", {
        pool: pool ?? "?",
        plain: String(modifier === 0),
        modifier: modifier !== null ? signed(modifier) : "?",
        target: target ?? "?",
      });
    return modifier === null ? null : t("plainLine", { modifier: signed(modifier), target: target ?? "?" });
  };

  const done = call.reported === call.called;
  return (
    <article className="call-card" aria-label={t("label", { id: title })}>
      {!headless && (
        <div className="call-head">
          <strong>{title}</strong>
          {!call.pool && !call.outcomes && <span className="dim">{call.dice}</span>}
          <span className="small">{t("rolledCount", { reported: call.reported, called: call.called })}</span>
          {open && (
            <span className="row">
              <button className="act" onClick={() => handleClose(true)}>
                {t("closeShow")}
              </button>
              {/* Closing is the next thing to do once everyone has rolled: framed then. */}
              <button className={done ? "btn" : "act"} onClick={() => handleClose(false)}>
                {t("close")}
              </button>
            </span>
          )}
        </div>
      )}
      {about && <p className="dim small">{about}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <ul className="list call-takers">
        {call.targets.map((target) => {
          const name = names.get(target.actorId);
          const who = name ?? t("aCharacter");
          const { report } = target;
          const asking = open && reporting === target.actorId;
          const need = needText(target);
          return (
            <li key={target.actorId} className="tap-row" data-reporting={asking || undefined}>
              <span className="roll-line">
                <strong>{name ?? "?"}</strong> {need && <span className="call-need dim">{need}</span>}
                {report ? (
                  <span className={`roll-result ${call.outcomes ? "" : outcomeClass(report.outcome)}`.trim()}>
                    {call.pool ? <PoolOutcome report={report} /> : resultText({ ...target, report })}
                  </span>
                ) : (
                  !open && <span className="not-rolled dim small">{t("notRolled")}</span>
                )}
              </span>
              {open && (
                // One still to roll: the whole line taps REPORT.
                <button
                  className={report || asking ? "act" : "act tap-go"}
                  aria-expanded={asking}
                  aria-label={t(asking ? "cancelLabel" : report ? "changeLabel" : "reportLabel", { name: who })}
                  onClick={() => setReporting(asking ? null : target.actorId)}
                >
                  {t(asking ? "cancel" : report ? "change" : "report")}
                </button>
              )}
              {target.offers && target.offers.length > 0 && (
                <div className="row call-offers" role="group" aria-label={t("offers", { name: who })}>
                  {target.offers.map((o) => (
                    <button
                      key={o.id}
                      className="act"
                      disabled={o.applied}
                      aria-label={
                        o.applied
                          ? t("offerDone", { offer: o.label })
                          : t("offerApply", { offer: o.label, name: who, changes: changesText(o) })
                      }
                      onClick={handleOffer(target.actorId, o.id)}
                    >
                      {o.applied ? `${offerText(o)} · ${t("applied")}` : offerText(o)}
                    </button>
                  ))}
                </div>
              )}
              {asking && (
                <div className="call-pad">
                  {call.outcomes ? (
                    <OutcomePad outcomes={call.outcomes} who={who} onReport={handleOutcomeReport(target.actorId)} />
                  ) : call.pool ? (
                    <PoolPad
                      spec={call.pool}
                      pool={target.pool}
                      who={who}
                      onReport={handlePoolReport(target.actorId)}
                    />
                  ) : (
                    <RollPad
                      dice={call.dice}
                      allowAdvantage={call.advantage}
                      who={who}
                      onReport={handleReport(target.actorId)}
                    />
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </article>
  );
}
