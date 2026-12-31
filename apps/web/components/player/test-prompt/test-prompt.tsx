"use client";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import type { LiveState, TestCall, TestChoiceValues, TestTargetState } from "@inconsistable/core-schema";
import type { AdvantageMode, Ruleset } from "@inconsistable/rules-engine";

import { OutcomePad } from "@/components/ui/outcome-pad/outcome-pad";
import { PoolOutcome } from "@/components/ui/pool-outcome/pool-outcome";
import { PoolPad } from "@/components/ui/pool-pad/pool-pad";
import { RollPad } from "@/components/ui/roll-pad/roll-pad";
import type { Send } from "@/hooks/use-table/use-table";
import { outcomeLabel } from "@/lib/outcome-label/outcome-label";
import { outcomeClass, outcomeKey, signed } from "@/lib/roll-slots/roll-slots";
import { calledWords } from "@/lib/test-inputs/test-inputs";

import { ReportChoices } from "./components/report-choices/report-choices";

type TestPromptProps = { state: LiveState; ruleset: Ruleset | null; send: Send };

// The phone's Test prompt: sits at the top of the page when the GM calls a Test on one of this seat's characters. It
// asks for the number on the physical die and nothing else, and never moves the player off the table (no sound, no
// modal). The state is already this seat's own: a hidden target number is not in it.
export function TestPrompt({ state, ruleset, send }: TestPromptProps) {
  const t = useTranslations("testPrompt");
  const tA = useTranslations("sheet.acquire");
  const names = useMemo(() => new Map(state.actors.map((a) => [a.id, a.name])), [state.actors]);
  const open = state.tests.filter((c) => c.status === "open");
  // The newest closed call is kept for a moment so the result doesn't vanish the instant the GM closes.
  const [dismissed, setDismissed] = useState<string | null>(null);
  const newestClosed = state.tests.find((c) => c.status === "closed");
  const lastClosed = newestClosed?.id === dismissed ? undefined : newestClosed;
  // What each taker chose before reporting (house decision #170), by call and character; sent with the report.
  const [chosen, setChosen] = useState<Record<string, TestChoiceValues>>({});
  const choicesOf = (callId: string, actorId: string) => {
    const declared = state.tests.find((c) => c.id === callId)?.choices;
    return declared ? { choices: chosen[`${callId}-${actorId}`] ?? {} } : {};
  };
  // CHOOSE: what one taker chose so far, kept until the report is sent.
  const handleChoose = (key: string) => (values: TestChoiceValues) => setChosen((prev) => ({ ...prev, [key]: values }));

  // What a reported roll says to the player: what they read, and the rest only if the call lets the server say it.
  const resultText = ({ call, target }: { call: TestCall; target: TestTargetState }): string => {
    const report = target.report;
    if (!report) return call.status === "open" ? t("waiting") : t("closed");
    if (call.outcomes) {
      const label = outcomeLabel({ outcomes: call.outcomes, id: report.outcome });
      if (label !== null) return t("reportedResult", { label });
      return call.status === "open" ? t("reportedWaiting") : t("closed");
    }
    if (call.pool) return call.status === "open" ? t("reportedWaiting") : t("closed");
    const parts = [t("rolled", { value: report.natural ?? report.total ?? "?" })];
    if (report.total !== null && report.total !== report.natural) parts.push(t("total", { total: report.total }));
    const key = outcomeKey(report.outcome);
    parts.push(key ? t(`outcome.${key}`) : call.status === "open" ? t("waiting") : t("closed"));
    return parts.join(" · ");
  };

  // What was called: the Test and what it is of, the number to beat when this seat is told it, and the marks set on it.
  const titleText = ({ call, target }: { call: TestCall; target: TestTargetState }): string => {
    const { title, marks } = calledWords({ test: ruleset?.tests[call.testId], inputs: call.inputs });
    const number = target.target === null ? null : t(call.pool ? "dn" : "toBeat", { target: target.target });
    return [title, number, ...marks].filter((x) => x !== null).join(" · ");
  };

  // REPORT POOL: the dice counted per band and the special dice's faces; the server counts and resolves the outcome.
  const reportPool =
    ({ callId, actorId }: { callId: string; actorId: string }) =>
    async (roll: { kind: "pool"; counts: Record<string, number>; special: number[] }): Promise<string | null> => {
      const r = await send({
        type: "test.report",
        callId,
        actorId,
        advantage: "none",
        roll,
        ...choicesOf(callId, actorId),
      });
      return r.ok ? null : r.error;
    };

  // REPORT OUTCOME: the result the table worked out for a reported Test; the server only checks it is listed.
  const reportOutcome =
    ({ callId, actorId }: { callId: string; actorId: string }) =>
    async (outcome: string): Promise<string | null> => {
      const r = await send({ type: "test.report", callId, actorId, outcome, ...choicesOf(callId, actorId) });
      return r.ok ? null : r.error;
    };

  // REPORT: the faces read off the die for one character; the server adds the modifier and resolves the outcome.
  const report =
    ({ callId, actorId }: { callId: string; actorId: string }) =>
    async (roll: { advantage: AdvantageMode; faces: number[] }): Promise<string | null> => {
      const r = await send({
        type: "test.report",
        callId,
        actorId,
        advantage: roll.advantage,
        roll: { kind: "faces", faces: roll.faces },
        ...choicesOf(callId, actorId),
      });
      return r.ok ? null : r.error;
    };

  if (open.length === 0 && !lastClosed) return null;
  return (
    <section className="stack" aria-label={t("label")}>
      {open.flatMap((call) =>
        call.targets.map((target) => {
          const who = names.get(target.actorId) ?? t("yourCharacter");
          const title = titleText({ call, target });
          return (
            <div key={`${call.id}-${target.actorId}`} className="card roll-card">
              {title !== "" && <p className="roll-result">{title}</p>}
              <h2 className="roll-title">
                {call.outcomes
                  ? t("pickResult", { who })
                  : call.pool
                    ? t("rollPool", { pool: target.pool ?? t("your"), dice: call.dice, who })
                    : t("roll", { dice: call.dice, who })}
              </h2>
              {call.acquire && (
                <div className="stack small" data-acquire="true" style={{ gap: 2 }}>
                  <b>{t("acquiring", { item: call.acquire.name })}</b>
                  {Object.entries(call.acquire.inputs).map(([input, v]) => {
                    const label = v.label ?? input;
                    return (
                      <span key={input}>
                        {typeof v.total === "boolean"
                          ? tA(v.total ? "yes" : "no", { label })
                          : tA("total", { label, total: v.total })}
                        {" · "}
                        {v.parts
                          .map((p) =>
                            typeof p.value === "boolean" ? p.label : tA("part", { label: p.label, value: p.value }),
                          )
                          .join(", ")}
                      </span>
                    );
                  })}
                </div>
              )}
              {call.choices && !target.report && (
                <ReportChoices
                  choices={call.choices}
                  values={chosen[`${call.id}-${target.actorId}`] ?? {}}
                  who={who}
                  onChange={handleChoose(`${call.id}-${target.actorId}`)}
                />
              )}
              {target.report ? (
                <p
                  className={`roll-result ${call.outcomes ? "" : outcomeClass(target.report.outcome)}`.trim()}
                  role="status"
                >
                  {call.pool ? <PoolOutcome report={target.report} /> : resultText({ call, target })}
                </p>
              ) : call.outcomes ? (
                <OutcomePad
                  outcomes={call.outcomes}
                  who={who}
                  onReport={reportOutcome({ callId: call.id, actorId: target.actorId })}
                />
              ) : call.pool ? (
                <PoolPad
                  spec={call.pool}
                  pool={target.pool}
                  who={who}
                  onReport={reportPool({ callId: call.id, actorId: target.actorId })}
                />
              ) : (
                <>
                  <p className="dim small">
                    {target.modifier === null
                      ? t("readHidden")
                      : t("readModifier", { modifier: signed(target.modifier) })}
                  </p>
                  <RollPad
                    dice={call.dice}
                    allowAdvantage={call.advantage}
                    who={who}
                    onReport={report({ callId: call.id, actorId: target.actorId })}
                  />
                </>
              )}
            </div>
          );
        }),
      )}
      {lastClosed && open.length === 0 && (
        <div className="row test-closed">
          <span className="small dim">{t("lastClosed")}</span>
          {lastClosed.targets.map((target) => (
            <p key={target.actorId}>
              {lastClosed.targets.length > 1 && `${names.get(target.actorId) ?? "?"}: `}
              {lastClosed.pool && target.report ? (
                <PoolOutcome report={target.report} />
              ) : target.report ? (
                resultText({ call: lastClosed, target })
              ) : (
                titleText({ call: lastClosed, target })
              )}
            </p>
          ))}
          <button className="act" onClick={() => setDismissed(lastClosed.id)}>
            {t("gotIt")}
          </button>
        </div>
      )}
    </section>
  );
}
