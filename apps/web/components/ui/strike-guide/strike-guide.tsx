"use client";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";

import type { ActionInput, Actor, BookSource, Encounter, TableMode } from "@inconsistable/core-schema";
import type { CompiledRuleset, Ruleset, StrikeFigureRead } from "@inconsistable/rules-engine";

import { MeansRow } from "@/components/ui/strike-guide/components/means-row/means-row";
import { BreakdownLines } from "@/components/ui/breakdown-lines/breakdown-lines";
import { Cite } from "@/components/ui/cite/cite";
import { useRefusal } from "@/hooks/use-refusal/use-refusal";
import type { RequestPage } from "@/hooks/use-table/use-table";
import { RulesReply, type RulesEntry } from "@/lib/library/library";
import { typedOf } from "@/lib/lookup/lookup";
import { meansUrls } from "@/lib/runs/runs";
import { nextTable } from "@/lib/spends/spends";
import {
  diceOf,
  entryTypesOf,
  isPlan,
  meansOf,
  meansTexts,
  poolUnsent,
  previewPool,
  previewStrike,
  sayAloud,
  strikeHold,
  strikesFor,
  targetsOf,
} from "@/lib/strike/strike";

type StrikeGuideProps = {
  ruleset: Ruleset;
  compiled: CompiledRuleset;
  attacker: Actor;
  /** An ally this seat runs: the entries its means name are read as its runner's (house decision #245). */
  ally?: boolean;
  /** The fight's combatants' actors, in the fight's order: the targets offered. */
  fighting: readonly Actor[];
  campaignId: string;
  characters: number;
  campaign: Readonly<Record<string, unknown>>;
  books: readonly BookSource[];
  requestPage: RequestPage;
  /** Sends one action; true when it went through (its refusal is shown by whoever holds the guide). */
  run: (a: ActionInput) => Promise<boolean>;
  /** Opens the strike's next table for the target, with the strike's inputs carried (house decision #91's shape). */
  onTable?: (open: { tableId: string; actorId: string; inputs: Record<string, number | boolean> }) => void;
  /**
   * A player's phone (house decision #113): it SENDs only what the server lets its owner send now, and otherwise reads
   * the result out for the GM to apply. Absent: the side that runs the fight, which APPLIES any strike.
   */
  phone?: {
    encounter: Pick<Encounter, "currentId" | "paused" | "combatants">;
    tableMode: TableMode;
    /** Whether the seat holds the attacker: it does not hold an ally it runs, and is sent less of it (#537). */
    holds: boolean;
  };
  /** The one strike kind a layout's `strike` row names (house decision #99); absent, every kind of the attacker's. */
  only?: string;
  /** The fight's combatants, for how the target's players see it (house decision #160); the side running the fight. */
  combatants?: Encounter["combatants"];
};

const ENTRIES = 200;

// STRIKE (house decision #99): a guide for one of the ruleset's strike kinds, the attacker's. Pick the means and the
// target, set the inputs, read the pool, the number to beat and the soak line by line, type the total the dice made on
// the table, see what it does, APPLY (strike.apply, which the server works out again), then the notes and the table at
// hand. The app never rolls and never decides a hit. A widget of the closed list, so a layout target can place it.
export function StrikeGuide(props: StrikeGuideProps) {
  const {
    ruleset,
    compiled,
    attacker,
    ally,
    fighting,
    campaignId,
    characters,
    campaign,
    books,
    requestPage,
    run,
    onTable,
    phone,
    only,
    combatants,
  } = props;
  const t = useTranslations("strike");
  const tr = useRefusal();
  const kinds = strikesFor({ ruleset, actor: attacker }).filter((k) => only === undefined || k.id === only);
  const [open, setOpen] = useState(false);
  const [kindId, setKindId] = useState(kinds[0]?.id ?? "");
  const [entries, setEntries] = useState<RulesEntry[]>([]);
  const [pick, setPick] = useState<string | null>(null);
  const [targetId, setTargetId] = useState("");
  const [inputs, setInputs] = useState<Record<string, number | boolean>>({});
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const strike = kinds.find((k) => k.id === kindId) ?? kinds[0];
  if (strike === undefined) return null;

  const means = meansOf({ ruleset, strike, actor: attacker, entries });
  const chosen = means.find((m) => `${m.source}:${m.ref}` === pick) ?? means[0];
  const texts = meansTexts({ strike, means: chosen });
  const targets = targetsOf({ ruleset, strike, attackerId: attacker.id, fighting });
  // Until one is picked, the first of another side: a strike is seldom meant for a friend.
  const sideOf = (id: string) => (phone?.encounter.combatants ?? combatants)?.find((c) => c.actorId === id)?.side;
  const target =
    targets.find((a) => a.id === targetId) ?? targets.find((a) => sideOf(a.id) !== sideOf(attacker.id)) ?? targets[0];
  const total = typedOf(typed);
  const side = { compiled, strike, attacker, means: chosen, inputs, characters, campaign };
  const plan = previewStrike({ ...side, target, total });
  // On a phone that was not sent a value the dice come from: no dice, rather than too few (#537).
  const unsent = phone !== undefined && poolUnsent({ compiled, strike, attacker, holds: phone.holds });
  // On a phone that is sent no target, the dice alone when they do not depend on one (#515).
  const pool = phone && target === undefined && !unsent ? previewPool(side) : null;
  const harm = ruleset.health.harm;
  const label = (id: string | undefined) => ruleset.resources.find((r) => r.id === id)?.label ?? id ?? "";
  const next = nextTable({ ruleset, spend: { then: strike.then }, inputs });
  // On a phone: why it may not send this itself, or null when it may (the server decides again).
  const hold = phone ? strikeHold({ strike, ...phone, attackerId: attacker.id, targetId: target?.id }) : null;

  // STRIKE: opens the guide, on the means tapped where one was, reading the attached packs' entries its means come from.
  const handleOpen = async (on: string | null = null) => {
    setPick(on);
    setOpen(true);
    try {
      const paths = entryTypesOf({ ruleset, strike }).flatMap((type) =>
        meansUrls({ campaignId, type, limit: ENTRIES, allyId: ally ? attacker.id : undefined }),
      );
      const read = await Promise.all(
        paths.map(async (path) => {
          const res = await fetch(path);
          const parsed = RulesReply.safeParse(await res.json());
          if (!res.ok || !parsed.success) throw new Error(t("readFailed"));
          return parsed.data.entries;
        }),
      );
      setEntries(read.flat());
      setError(null);
    } catch {
      setError(t("readFailed"));
    }
  };
  // KIND: another strike kind; what was picked for the last one goes.
  const handleKind = (id: string) => {
    setKindId(id);
    setPick(null);
    setInputs({});
    setTyped("");
  };
  // A stepper's − or +, held to its bounds.
  const handleStep = (id: string, by: number, min: number, max: number) =>
    setInputs((was) => ({ ...was, [id]: Math.max(min, Math.min(max, Number(was[id] ?? min) + by)) }));
  // APPLY: the strike with the typed total; the server works the outcome out again. The total clears once it lands.
  const handleApply = async (e: FormEvent) => {
    e.preventDefault();
    if (!target || total === null || !isPlan(plan) || plan.harm === null) return;
    const ok = await run({
      type: "strike.apply",
      strikeId: strike.id,
      attackerId: attacker.id,
      ...(chosen ? { means: { source: chosen.source, ref: chosen.ref } } : {}),
      targetId: target.id,
      inputs,
      total,
    });
    if (ok) setTyped("");
  };

  if (!open && only === undefined)
    return (
      <button type="button" className="btn strike-open" onClick={() => handleOpen()}>
        {t("open")}
      </button>
    );
  if (!open) {
    // The saved sheet's weapons or powers are here already, a line each; a carried item's card is read once it opens, so
    // a line for the kind stands for those. A kind read from the sheet alone that finds nothing there offers nothing.
    const unread = strike.means === undefined || entryTypesOf({ ruleset, strike }).length > 0;
    const carried =
      means.length === 0 ||
      (attacker.items ?? []).some((x) => strike.means?.some((m) => "kind" in m && m.kind === x.kind));
    return (
      <>
        {means.map((m) => {
          const row = { compiled, strike, attacker, target, means: m, inputs: {}, characters, campaign };
          const total = diceOf({ ...row, phone: phone !== undefined, holds: phone?.holds });
          return (
            <MeansRow
              key={`${m.source}:${m.ref}`}
              name={m.name}
              texts={meansTexts({ strike, means: m })}
              dice={total === null ? null : { label: strike.pool.label, total }}
              onOpen={() => handleOpen(`${m.source}:${m.ref}`)}
            />
          );
        })}
        {unread && carried && <MeansRow name={strike.label} texts={[]} dice={null} onOpen={() => handleOpen()} />}
      </>
    );
  }

  // One number the guide shows, with its lines; a single line of the same name is the number, said once.
  const figure = (f: StrikeFigureRead, name: string, key = name) => (
    <div key={key} className="stack strike-figure">
      {(f.lines.length !== 1 || f.lines[0]?.source !== name) && (
        <span className="row strike-figure-head">
          <span className="small">{name}</span>
          <strong className="strike-num">{f.total}</strong>
        </span>
      )}
      <BreakdownLines lines={f.lines} label={t("linesOf", { name })} {...{ ruleset, books, requestPage }} />
    </div>
  );
  const refused = [plan, pool].find((p) => p !== null && "code" in p);
  // A refusal for a value the phone was not sent would only name it: the plain line says enough.
  const refusal =
    !unsent && refused && "code" in refused
      ? tr({ code: refused.code, message: refused.message, params: { detail: refused.message, strike: strike.id } })
      : null;
  // A mob's wounds are members lost (house decision #66), said as its members going down.
  const members = harm?.mob?.members;
  const mob = members !== undefined && target?.resources[members] !== undefined;
  const harmWords = (h: { wounds: number; shock: number }) =>
    [
      ...(h.wounds !== 0
        ? [
            mob
              ? t("change", { by: -h.wounds, label: label(members) })
              : t("change", { by: h.wounds, label: label(harm?.wounds) }),
          ]
        : []),
      ...(h.shock !== 0 ? [t("change", { by: h.shock, label: label(harm?.shock) })] : []),
    ].join(", ");
  const outcomeText = !isPlan(plan)
    ? ""
    : plan.outcome === null
      ? t("nothing")
      : plan.harm === null
        ? t("outcomeOnly", { outcome: plan.outcome.label })
        : t("outcome", { outcome: plan.outcome.label, harm: harmWords(plan.harm), name: target?.name ?? "" });

  return (
    <section className="stack strike-guide" aria-label={t("guideFor", { name: attacker.name })}>
      <div className="row strike-head">
        <strong>{t("heading", { strike: strike.label, name: attacker.name })}</strong>
        <button type="button" className="btn sm" onClick={() => setOpen(false)}>
          {t("close")}
        </button>
      </div>
      {strike.cite && <Cite cite={strike.cite} {...{ ruleset, books, requestPage }} />}
      {kinds.length > 1 && (
        <div className="seg" role="group" aria-label={t("kinds")}>
          {kinds.map((k) => (
            <button
              key={k.id}
              type="button"
              className="btn"
              aria-pressed={k.id === strike.id}
              onClick={() => handleKind(k.id)}
            >
              {k.label}
            </button>
          ))}
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {strike.means !== undefined &&
        (means.length === 0 ? (
          <p className="dim">{t("noMeans", { name: attacker.name })}</p>
        ) : (
          <div className="row strike-means" role="group" aria-label={t("means")}>
            {means.map((m) => (
              <button
                key={`${m.source}:${m.ref}`}
                type="button"
                className="btn sm"
                aria-pressed={m === chosen}
                onClick={() => setPick(`${m.source}:${m.ref}`)}
              >
                {m.name}
              </button>
            ))}
          </div>
        ))}
      {texts.length > 0 && (
        <ul className="row wrap strike-means-chips" aria-label={t("meansChips")}>
          {texts.map((text, i) => (
            <li key={`${i}-${text}`} className="chip">
              {text}
            </li>
          ))}
        </ul>
      )}
      {targets.length === 0 ? (
        // With a GM, a phone cannot know who else fights (house decision #117), so it says only what it is not shown.
        // Without one, every player is sent the whole fight.
        <p className="dim">{t(phone?.tableMode === "gm" ? "noTargetShown" : "noTarget")}</p>
      ) : (
        <label className="row table-target">
          <span>{t("target")}</span>
          <select value={target?.id ?? ""} onChange={(e) => setTargetId(e.target.value)}>
            {targets.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {(strike.inputs ?? []).map((x) =>
        x.type === "choice" ? (
          <div key={x.id} className="stack">
            <span>{x.label}</span>
            <div className="seg strike-choice" role="group" aria-label={x.label}>
              {(x.options ?? []).map((o, i) => (
                <button
                  key={o.value}
                  type="button"
                  className="btn"
                  aria-pressed={inputs[x.id] === undefined ? i === 0 : inputs[x.id] === o.value}
                  onClick={() => setInputs((was) => ({ ...was, [x.id]: o.value }))}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        ) : x.type === "bool" ? (
          <label key={x.id} className="row" style={{ minHeight: 44 }}>
            <input
              type="checkbox"
              role="switch"
              checked={inputs[x.id] === true}
              onChange={(e) => setInputs((was) => ({ ...was, [x.id]: e.target.checked }))}
            />
            {x.label}
          </label>
        ) : (
          <div key={x.id} className="row table-input">
            <span>{x.label}</span>
            <span className="stepper" role="group" aria-label={x.label}>
              <button
                type="button"
                className="btn"
                aria-label={t("less", { label: x.label })}
                onClick={() => handleStep(x.id, -1, x.min ?? 0, x.max ?? 99)}
              >
                −
              </button>
              <output>{Number(inputs[x.id] ?? x.min ?? 0)}</output>
              <button
                type="button"
                className="btn"
                aria-label={t("more", { label: x.label })}
                onClick={() => handleStep(x.id, 1, x.min ?? 0, x.max ?? 99)}
              >
                +
              </button>
            </span>
          </div>
        ),
      )}
      {refusal && (
        <p className="dim" role="status">
          {refusal}
        </p>
      )}
      {unsent && (
        <p className="dim" role="status">
          {t("unsent", { name: attacker.name })}
        </p>
      )}
      {pool !== null && !("code" in pool) && (
        <>
          <div className="strike-figures">{figure(pool, strike.pool.label)}</div>
          <p className="small strike-aloud">{t("rollAloud")}</p>
        </>
      )}
      {isPlan(plan) && (
        <>
          <div className="strike-figures">
            {!unsent && figure(plan.pool, strike.pool.label)}
            {figure(plan.beat, strike.beat.label)}
            {plan.soak && strike.soak && figure(plan.soak, strike.soak.label)}
            {plan.shows.map((f, j) => figure(f, strike.shows?.[j]?.label ?? f.id, `show:${f.id}`))}
          </div>
          {combatants && sayAloud({ combatants, targetId: target?.id }) && (
            <p className="small strike-aloud" role="note">
              {t("sayAloud", { label: strike.beat.label, number: plan.beat.total })}
            </p>
          )}
          <form className="stack strike-total" onSubmit={handleApply}>
            <label className="stack table-typed">
              <span className="small">{t("total")}</span>
              <input
                className="input"
                inputMode="numeric"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                aria-label={t("totalLabel", { strike: strike.label })}
              />
            </label>
            {total !== null && (
              <output className="strike-outcome" aria-live="polite">
                {outcomeText}
              </output>
            )}
            {hold === null ? (
              <button type="submit" className="btn primary" disabled={plan.harm === null || total === null}>
                {phone ? t("send") : t("apply")}
              </button>
            ) : (
              total !== null &&
              plan.harm !== null && (
                <div className="stack" role="status">
                  <p className="strike-tell">{t("tellGm", { result: outcomeText })}</p>
                  <p className="small dim">{tr({ code: hold, message: hold, params: { detail: strike.label } })}</p>
                </div>
              )
            )}
          </form>
          {plan.notes.length > 0 && (
            <ul className="stack strike-notes" aria-label={t("notes")}>
              {plan.notes.map((n, i) => (
                <li key={i}>
                  {n.text} {n.cite && <Cite cite={n.cite} {...{ ruleset, books, requestPage }} />}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {next && onTable && target && (
        <button
          type="button"
          className="btn sm"
          onClick={() => onTable({ tableId: next.tableId, actorId: target.id, inputs: next.inputs })}
        >
          {t("openTable", { title: next.title })}
        </button>
      )}
    </section>
  );
}
