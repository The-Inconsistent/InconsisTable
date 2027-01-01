"use client";
import { useTranslations } from "next-intl";
import type { ChangeEvent, ReactNode } from "react";

import {
  CombatVisibility,
  isAlly,
  PARTY_KINDS,
  type Actor,
  type Combatant,
  type Encounter,
} from "@inconsistable/core-schema";

import { DEATH_SAVE_KEYS, type DeathSaveKey, type Run, type TrackMode } from "@/components/gm/track/constants";
import { MarkerPicker } from "@/components/ui/marker-swatch/marker-swatch";
import { bringIntoView } from "@/lib/bring-into-view/bring-into-view";

type CombatantPanelProps = {
  encounter: Encounter;
  combatant: Combatant;
  actor: Actor | undefined;
  run: Run;
  mode: TrackMode;
  /** Opens this actor's sheet (GM only; absent when there is no ruleset to read it by). */
  onSheet?: (actorId: string) => void;
  /** Opens the Tests call form for this actor (GM only; absent when the ruleset has no Tests). */
  onCallTest?: (actorId: string) => void;
  /** The ruleset's party side (house decision #228): a creature on it is an ally, always shown in full. */
  party?: string | null;
  /** The characters that may run an ally (house decision #230): the room's actors of a party kind. */
  characters?: readonly Actor[];
  /** The api's refusal of an action this panel sent, shown here (issue #167); null when there is none. */
  refusal?: string | null;
  /** The ruleset's one-tap spends for this combatant's actor (house decision #84). */
  spends?: ReactNode;
  /** What the actor sustains, with its quick picks, end one and end all (house decision #91). */
  sustained?: ReactNode;
  /** The strike guide for this combatant as the attacker (house decision #99); absent where it has no strike. */
  strike?: ReactNode;
  /** The lookups for this combatant (house decision #225): the ruleset's lookup tables, applied to it. */
  lookups?: ReactNode;
  /** The ruleset's own tag and steppers for it (house decision #92). */
  shortcuts?: ReactNode;
};

// The selected combatant, beside the table: only what is about it now. Its strike, its spends, what it sustains, the
// tables that apply to it, its death saves, then, folded, who runs it, its marker and what stays. Its numbers, turn and
// conditions are its row's and the bar's.
export function CombatantPanel({
  encounter,
  combatant: c,
  actor,
  run,
  mode,
  onSheet,
  onCallTest,
  party = null,
  characters = [],
  refusal = null,
  spends,
  sustained,
  strike,
  lookups,
  shortcuts,
}: CombatantPanelProps) {
  const t = useTranslations("combatantPanel");
  const tSave = useTranslations("deathSave");
  const tVisibility = useTranslations("combatVisibility");
  const { health } = encounter;
  const dying = actor?.fields.healthState === "dying";
  const ally = actor !== undefined && isAlly({ party, side: c.side, kind: actor.kind });

  // DEATH SAVE: records what the player read off the die.
  const handleSave = (result: DeathSaveKey) => () =>
    run({ type: "rule.op", primitive: "health.tracks", op: "deathSave", input: { actorId: c.actorId, result } });

  // VISIBILITY: what the table sees of this combatant.
  const handleVisibility = (visibility: CombatVisibility) => () =>
    run({ type: "encounter.setVisibility", combatantId: c.id, visibility });

  // RUN BY: the character whose player runs this ally, or the GM ("").
  const handleRunBy = (e: ChangeEvent<HTMLSelectElement>) =>
    run({ type: "encounter.setController", combatantId: c.id, actorId: e.target.value === "" ? null : e.target.value });

  // KEEP: a temporary creature the GM keeps when the fight ends.
  const handleKeep = (e: ChangeEvent<HTMLInputElement>) =>
    run({ type: "encounter.keep", combatantId: c.id, keep: e.target.checked });

  const tally = (field: string) => {
    const v = actor?.fields[field];
    return typeof v === "number" ? v : 0;
  };

  return (
    <section className="stack combatant-panel" aria-label={t("controls", { name: c.name })}>
      <div className="row between">
        <h2 className="head">{c.name}</h2>
        {actor && actor.entity !== "" && (onSheet || onCallTest) && (
          <span className="row">
            {onSheet && (
              <button className="act" onClick={() => onSheet(actor.id)}>
                {t("sheet")}
              </button>
            )}
            {onCallTest && (
              <button className="act" onClick={() => onCallTest(actor.id)}>
                {t("callTest")}
              </button>
            )}
          </span>
        )}
      </div>
      {refusal && (
        <p key={refusal} ref={bringIntoView} className="error" role="alert">
          {refusal}
        </p>
      )}
      {shortcuts}
      {strike}
      {spends}

      {health?.deathSaves && dying && (
        <div className="stack" role="group" aria-label={t("deathSave")}>
          <strong>
            {t("deathSaves", { passed: tally("deathSaveSuccesses"), failed: tally("deathSaveFailures") })}
          </strong>
          <div className="row">
            {DEATH_SAVE_KEYS.map((k) => (
              <button key={k} className="btn" onClick={handleSave(k)}>
                {tSave(k)}
              </button>
            ))}
          </div>
        </div>
      )}

      {sustained && (
        <details className="fold">
          <summary className="act">{t("sustaining")}</summary>
          {sustained}
        </details>
      )}
      {lookups}
      <details className="fold">
        <summary className="act">{t("about", { name: c.name })}</summary>
        {ally ? (
          <>
            <span className="dim">{t("allyShown")}</span>
            <label className="row">
              {t("runBy")}
              <select value={c.controllerId ?? ""} onChange={handleRunBy}>
                <option value="">{t("runByGm")}</option>
                {characters.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : (
          <div className="seg" role="group" aria-label={t("tableSees")}>
            {CombatVisibility.options.map((v) => (
              <button key={v} className="btn" aria-pressed={c.visibility === v} onClick={handleVisibility(v)}>
                {tVisibility(v)}
              </button>
            ))}
          </div>
        )}
        <MarkerPicker
          value={c.marker ?? null}
          onPick={(marker) => run({ type: "encounter.mark", combatantId: c.id, marker })}
          name={c.name}
        />
        {/* ponytail: shown on every creature on any side, since the snapshot does not say which are temporary; send a
            combatant's temporary flag to the GM side and show KEEP only on those. */}
        {actor && !PARTY_KINDS.has(actor.kind) && (
          <label className="row" style={{ display: "flex", minHeight: 44 }}>
            <input type="checkbox" checked={c.keep} onChange={handleKeep} style={{ minHeight: 24 }} />
            {t("keep", { mode })}
          </label>
        )}
      </details>
    </section>
  );
}
