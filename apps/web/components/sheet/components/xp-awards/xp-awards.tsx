"use client";
import { useTranslations } from "next-intl";
import { useId, useState, type FormEvent } from "react";

import type { XpAward } from "@inconsistable/core-schema";

import type { Send } from "@/hooks/use-table/use-table";
import { awardOf, clampAward, singleAwardMax } from "@/lib/ledger/play";

type XpAwardsProps = {
  actorId: string;
  name: string;
  /** Its awards as the server sends them, oldest first (house decision #233). */
  awards: readonly XpAward[];
  /** A seat with `session:run`: AWARD XP within the ruleset's `build.award.max`, and TAKE BACK on each line. */
  award?: { max: number } | null;
  send: Send;
};

// The XP the GM gave this character alone (house decision #233, as Auspex's dossier): each award with its reason and
// session, oldest first. The GM side also awards one (an amount and an optional reason) and takes one back; a slip is
// mended by awarding again.
export function XpAwards({ actorId, name, awards, award = null, send }: XpAwardsProps) {
  const t = useTranslations("xpAwards");
  const id = useId();
  const [text, setText] = useState("1");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const max = award ? singleAwardMax(award.max) : 0;
  const typed = awardOf({ text, max });
  const amount = typed !== null && typed >= 1 ? typed : null;

  // − / +: the amount one step, held within 1 and the most.
  const handleStep = (delta: number) => setText(String(clampAward({ value: (amount ?? 1) + delta, max })));
  // AWARD: the amount and, when typed, the reason; the form clears once the server takes it.
  const handleAward = async (e: FormEvent) => {
    e.preventDefault();
    if (amount === null) return;
    const why = reason.trim();
    const r = await send({ type: "character.awardXp", actorId, amount, ...(why ? { reason: why } : {}) });
    setError(r.ok ? null : r.error);
    if (!r.ok) return;
    setText("1");
    setReason("");
  };
  // TAKE BACK: the award goes, and its XP with it.
  const handleTakeBack = async (awardId: string) => {
    const r = await send({ type: "character.takeBackXp", awardId });
    setError(r.ok ? null : r.error);
  };

  return (
    <section className="stack lb-play xp-awards" aria-labelledby={id}>
      <h3 id={id} className={awards.length > 0 ? "act-label" : "sr-only"}>
        {t("title")}
      </h3>
      {awards.length > 0 && (
        <ul className="list">
          {awards.map((a) => (
            <li key={a.id}>
              <span className="stack" style={{ gap: 2, minWidth: 0 }}>
                <strong data-stat="xp">
                  {a.reason ? t("lineWhy", { xp: a.amount, reason: a.reason }) : t("line", { xp: a.amount })}
                </strong>
                {a.session !== null && <span className="small dim">{t("session", { number: a.session })}</span>}
              </span>
              {award && (
                <button
                  className="btn sm"
                  aria-label={t("takeBackLabel", { xp: a.amount, name })}
                  onClick={() => handleTakeBack(a.id)}
                >
                  {t("takeBack")}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {award && max >= 1 && (
        <details className="fold">
          <summary className="act-label">{t("give")}</summary>
          <form className="stack" onSubmit={handleAward}>
            <div className="row">
              <span className="stepper" role="group" aria-label={t("amountLabel", { name })}>
                <button type="button" className="btn sm" aria-label={t("less")} onClick={() => handleStep(-1)}>
                  −
                </button>
                <input
                  id={`${id}-amount`}
                  inputMode="numeric"
                  autoComplete="off"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  aria-label={t("amount")}
                  aria-invalid={amount === null}
                  aria-describedby={`${id}-range`}
                />
                <button type="button" className="btn sm" aria-label={t("more")} onClick={() => handleStep(1)}>
                  +
                </button>
              </span>
              <span id={`${id}-range`} className={amount === null ? "error" : "small dim"}>
                {t("range", { max })}
              </span>
            </div>
            <label className="stack">
              {t("reason")}
              <input value={reason} maxLength={100} onChange={(e) => setReason(e.target.value)} />
            </label>
            <button className="btn primary" disabled={amount === null} style={{ justifySelf: "start" }}>
              {t("award", { xp: amount ?? 0 })}
            </button>
          </form>
        </details>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
