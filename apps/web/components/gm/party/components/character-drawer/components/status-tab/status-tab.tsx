"use client";
import { useTranslations } from "next-intl";
import { useState, type ChangeEvent } from "react";

import type { ActionInput, ActionResult, Actor, CodexEntry, LiveState } from "@inconsistable/core-schema";
import type { CompiledRuleset, Ruleset } from "@inconsistable/rules-engine";

import { SpendButtons } from "@/components/gm/spend-buttons/spend-buttons";
import { HarmPad } from "@/components/gm/track/components/combatant-panel/components/harm-pad/harm-pad";
import { CallForm } from "@/components/gm/tests/components/call-form/call-form";
import { ResourceRow } from "@/components/ui/resource-row/resource-row";
import type { Send } from "@/hooks/use-table/use-table";
import { harmPadOf } from "@/lib/harm/harm";
import { conditionsOf, countersOf, partyCardOf } from "@/lib/party-card/party-card";
import { rangeOf, restsOf, shownResource, stepAction, stepsOf } from "@/lib/sheet/sheet";

import { Objectives } from "../objectives/objectives";

type StatusTabProps = {
  actor: Actor;
  ruleset: Ruleset;
  compiled: CompiledRuleset | null;
  state: LiveState;
  send: Send;
  act: (a: ActionInput) => Promise<ActionResult>;
  /** The seat steps every resource of this character (the GM side). */
  gm: boolean;
  /** The seat may: change conditions, spend for it, call a Test, edit its objectives. */
  may: { conditions: boolean; spend: boolean; call: boolean; objectives: boolean };
  /** Its objectives and every quest of the room; null without the codex. */
  quests: { mine: readonly CodexEntry[]; all: readonly CodexEntry[] } | null;
};

// STATUS: the character's resources with their steppers (those at zero that say nothing folded; harm, which moves only by a
// hit, through the tracker's hit pad), its conditions, then a line each for what the ruleset lets the GM do for it now (rests, spends, a
// Test), and last its objectives, which may run long.
export function StatusTab({ actor, ruleset, compiled, state, send, act, gm, may, quests }: StatusTabProps) {
  const t = useTranslations("party");
  const tRest = useTranslations("rest");
  const characters = state.actors.filter((a) => a.kind === "pc").length;
  const now = countersOf({
    ruleset,
    card: partyCardOf({ ruleset, compiled, actor, characters, campaign: state.campaign.fields }),
    actor,
  });
  // AT ZERO is settled when the tab opens: a counter stepped to or from 0 keeps its place under the finger.
  const [folded] = useState(() => new Set(now.idle.map((r) => r.id)));
  const counters = ruleset.resources.filter((r) => now.used.includes(r) || now.idle.includes(r));
  const used = counters.filter((r) => !folded.has(r.id));
  const idle = counters.filter((r) => folded.has(r.id));
  const held = conditionsOf({ ruleset, actor });
  const addable = ruleset.conditions.filter((c) => !actor.conditions.includes(c.id));
  const rests = gm ? restsOf(ruleset) : [];
  const rangeFor = (resource: string) =>
    compiled ? rangeOf({ compiled, resource, actor, characters, campaign: state.campaign.fields }) : null;
  const shownValue = (id: string) =>
    shownResource({ ruleset, resource: id, value: actor.resources[id] ?? 0, max: rangeFor(id)?.max });
  const harm = gm ? harmPadOf({ ruleset, actor, combatant: { members: null } }) : null;
  // The hit pad's run: the action, and whether it went through.
  const run = async (a: ActionInput) => (await act(a)).ok;

  // + CONDITION: the picked condition goes on at once; the picker goes back to its prompt.
  const handleAddCondition = (e: ChangeEvent<HTMLSelectElement>) => {
    const condition = e.target.value;
    e.target.value = "";
    if (condition !== "") void act({ type: "condition.add", actorId: actor.id, condition });
  };

  const counter = (r: Ruleset["resources"][number]) => (
    <ResourceRow
      key={r.id}
      stat={r.id}
      label={r.label}
      value={shownValue(r.id)}
      range={rangeFor(r.id)}
      steps={stepsOf({ ruleset, resource: r.id, gm })}
      holder={actor.name}
      onStep={(delta) => void act(stepAction({ ruleset, actorId: actor.id, resource: r.id, delta }))}
    />
  );

  return (
    <div className="stack">
      {used.length > 0 && <div className="party-tiles">{used.map(counter)}</div>}
      {(held.length > 0 || may.conditions) && (
        <div className="row" role="group" aria-label={t("conditions")}>
          {held.map((c) =>
            may.conditions ? (
              <button
                key={c.id}
                className="btn sm"
                aria-label={t("removeCondition", { condition: c.label, name: actor.name })}
                onClick={() => act({ type: "condition.remove", actorId: actor.id, condition: c.id })}
              >
                {c.label} ×
              </button>
            ) : (
              <span key={c.id} className="chip">
                {c.label}
              </span>
            ),
          )}
          {may.conditions && addable.length > 0 && (
            <select
              aria-label={t("addConditionLabel", { name: actor.name })}
              defaultValue=""
              onChange={handleAddCondition}
            >
              <option value="">{t("addCondition")}</option>
              {addable.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      <div className="fold-list">
        {harm && (
          <details className="fold">
            <summary className="act-label">{t("hitPad")}</summary>
            <HarmPad
              combatant={{ actorId: actor.id, name: actor.name, members: null }}
              actor={actor}
              pad={harm}
              ruleset={ruleset}
              maxOf={(resource) => rangeFor(resource)?.max ?? null}
              run={run}
            />
          </details>
        )}
        {(rests.length > 0 || may.spend) && (
          <details className="fold">
            <summary className="act-label">{t("restAndSpend")}</summary>
            <div className="row">
              {rests.map((b) => (
                <button
                  key={b.event}
                  className="btn sm"
                  aria-label={t("restFor", { rest: tRest(b.event), name: actor.name })}
                  onClick={() => act({ type: "actor.rest", event: b.event, actorId: actor.id })}
                >
                  {tRest(b.event)}
                </button>
              ))}
              {may.spend && (
                <SpendButtons ruleset={ruleset} compiled={compiled} state={state} actor={actor} send={send} />
              )}
            </div>
          </details>
        )}
        {may.call && state.testDefs.length > 0 && (
          <details className="fold">
            <summary className="act-label">{t("callTest")}</summary>
            <CallForm state={state} send={send} initialTargets={[actor.id]} />
          </details>
        )}
        {idle.length > 0 && (
          <details className="fold">
            <summary className="act-label">{t("idleCounters", { count: idle.length })}</summary>
            <div className="party-tiles">{idle.map(counter)}</div>
          </details>
        )}
      </div>

      {quests && may.objectives && (
        <Objectives actor={actor} objectives={quests.mine} quests={quests.all} act={act} send={send} />
      )}
    </div>
  );
}
