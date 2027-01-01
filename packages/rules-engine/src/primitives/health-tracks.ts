import { z } from "zod";

import { DeathSaveResult, HealthState } from "../enums.ts";
import { Health, Id, type HealthTrack } from "../manifest.ts";
import {
  actorResource,
  defineOp,
  isRefusal,
  refuse,
  type ActorState,
  type Delta,
  type Primitive,
  type Refusal,
  type ResourceState,
  type RuleState,
  type TargetPattern,
} from "./primitive.ts";

/**
 * Where the engine keeps a combatant's health status and death save tallies. A ruleset declares these fields on its actor
 * entities to give them a visibility; undeclared, they stay GM-only. The names are fixed: the GM's panel reads them too.
 */
const STATE_FIELD = "healthState";
const SUCCESS_FIELD = "deathSaveSuccesses";
const FAILURE_FIELD = "deathSaveFailures";

type Params = z.infer<typeof Health>;

export const HealInput = z.object({
  actorId: z.string().min(1),
  amount: z.int().min(0).max(1_000_000),
  /** The track's resource id; the first track when omitted. */
  track: Id.optional(),
});
export type HealInput = z.infer<typeof HealInput>;
export const DamageInput = HealInput.extend({
  /** A critical hit; counts `failuresOnCriticalDamage` failures on a dying actor. The table reports it. */
  critical: z.boolean().default(false),
});
export type DamageInput = z.infer<typeof DamageInput>;

export const DeathSaveInput = z.object({ actorId: z.string().min(1), result: DeathSaveResult });
export type DeathSaveInput = z.infer<typeof DeathSaveInput>;

interface TrackCtx {
  track: HealthTrack;
  actor: ActorState;
  hp: ResourceState;
  temp: ResourceState | null;
  status: HealthState;
}

function statusOf({ actor }: { actor: ActorState }): HealthState {
  const raw = Object.hasOwn(actor.fields, STATE_FIELD) ? actor.fields[STATE_FIELD] : undefined;
  const parsed = HealthState.safeParse(raw);
  return parsed.success ? parsed.data : "ok";
}

function tally({ actor, field }: { actor: ActorState; field: string }): number {
  const v = Object.hasOwn(actor.fields, field) ? actor.fields[field] : undefined;
  return typeof v === "number" ? v : 0;
}

function load({
  params,
  state,
  actorId,
  track,
}: {
  params: Params;
  state: RuleState;
  actorId: string;
  track: HealthTrack | undefined;
}): TrackCtx | Refusal {
  if (track === undefined) return refuse("badParams", "no such health track");
  const main = actorResource({ state, actorId, resource: track.resource });
  if (isRefusal(main)) return main;
  let temp: ResourceState | null = null;
  if (track.temp !== undefined) {
    const t = actorResource({ state, actorId, resource: track.temp });
    // No temp row yet means no temporary hit points, not an error.
    temp = isRefusal(t) ? null : t.res;
  }
  return { track, actor: main.actor, hp: main.res, temp, status: statusOf({ actor: main.actor }) };
}

function pickTrack({ params, id }: { params: Params; id: string | undefined }): HealthTrack | undefined {
  return id === undefined ? params.tracks[0] : params.tracks.find((t) => t.resource === id);
}

/** Entering or leaving dying starts the tallies over. */
function setStatus({ actorId, status }: { actorId: string; status: HealthState }): Delta[] {
  return [
    { target: { actorId, field: STATE_FIELD }, kind: "set", value: status },
    { target: { actorId, field: SUCCESS_FIELD }, kind: "set", value: 0 },
    { target: { actorId, field: FAILURE_FIELD }, kind: "set", value: 0 },
  ];
}

function healDeltas({ c, params, amount }: { c: TrackCtx; params: Params; amount: number }): Delta[] {
  const { actor, hp, track } = c;
  // Healing never lowers a value already over a max that has since dropped.
  const next = hp.max === null ? hp.value + amount : Math.max(hp.value, Math.min(hp.max, hp.value + amount));
  const deltas: Delta[] = [];
  if (next !== hp.value)
    deltas.push({ target: { actorId: actor.id, resource: track.resource }, kind: "add", value: next - hp.value });
  if (track.deathSaves !== undefined && amount > 0 && (c.status === "dying" || c.status === "stable")) {
    deltas.push(...setStatus({ actorId: actor.id, status: "ok" }));
  }
  return deltas;
}

function targets({ params }: { params: Params }): TargetPattern[] {
  return [
    ...params.tracks.flatMap((t): TargetPattern[] => [
      { resource: t.resource },
      ...(t.temp === undefined ? [] : [{ resource: t.temp }]),
    ]),
    { field: STATE_FIELD },
    { field: SUCCESS_FIELD },
    { field: FAILURE_FIELD },
  ];
}

// The tracks count down from max to min (hit points). Damage that counts up past its max is `health.harm`.
export const healthTracks: Primitive<Params> = {
  id: "health.tracks",
  params: Health,
  ops: {
    damage: defineOp<Params, DamageInput>({
      input: DamageInput,
      perm: "encounter:run",
      touches: "state",
      targets,
      validate: ({ ctx: { params, state }, input }) => {
        const c = load({ params, state, actorId: input.actorId, track: pickTrack({ params, id: input.track }) });
        if (isRefusal(c)) return c;
        return c.status === "dead" ? refuse("wrongState", "the actor is dead") : null;
      },
      apply: ({ ctx: { params, state }, input }) => {
        const c = load({ params, state, actorId: input.actorId, track: pickTrack({ params, id: input.track }) });
        if (isRefusal(c)) return [];
        const { actor, hp, temp, track } = c;
        // Temporary points soak first; what is left goes to the track, which stops at its min (overflow is lost).
        const absorbed = temp === null ? 0 : Math.min(input.amount, Math.max(0, temp.value - temp.min));
        const rest = input.amount - absorbed;
        const next = Math.max(hp.min, hp.value - rest);
        const deltas: Delta[] = [];
        if (absorbed > 0 && track.temp !== undefined) {
          deltas.push({ target: { actorId: actor.id, resource: track.temp }, kind: "add", value: -absorbed });
        }
        if (next !== hp.value)
          deltas.push({ target: { actorId: actor.id, resource: track.resource }, kind: "add", value: next - hp.value });
        // Damage left once the track is at its min; an instant death rule reads it (docs/house-decisions.md #13).
        const overflow = Math.max(0, rest - Math.max(0, hp.value - hp.min));
        if (hp.instantDeathAt != null && overflow >= hp.instantDeathAt) {
          deltas.push({ target: { actorId: actor.id, field: STATE_FIELD }, kind: "set", value: "dead" });
          return deltas;
        }
        // Only a track with death saves has a dying state; a hit that reaches the track at its min starts it.
        // A stable actor hit again starts dying with fresh tallies (docs/house-decisions.md #12).
        if (track.deathSaves !== undefined && rest > 0 && next <= hp.min && c.status !== "dying") {
          deltas.push(...setStatus({ actorId: actor.id, status: "dying" }));
        }
        // A dying actor hit again: failures only when the ruleset says so (docs/house-decisions.md #7).
        const rules = track.deathSaves;
        if (rules?.failuresOnDamage !== undefined && rest > 0 && c.status === "dying") {
          const added = input.critical
            ? (rules.failuresOnCriticalDamage ?? rules.failuresOnDamage)
            : rules.failuresOnDamage;
          const failures = tally({ actor, field: FAILURE_FIELD }) + added;
          deltas.push({ target: { actorId: actor.id, field: FAILURE_FIELD }, kind: "set", value: failures });
          if (failures >= rules.failures)
            deltas.push({ target: { actorId: actor.id, field: STATE_FIELD }, kind: "set", value: "dead" });
        }
        return deltas;
      },
    }),
    heal: defineOp<Params, HealInput>({
      input: HealInput,
      perm: "encounter:run",
      touches: "state",
      targets,
      validate: ({ ctx: { params, state }, input }) => {
        const c = load({ params, state, actorId: input.actorId, track: pickTrack({ params, id: input.track }) });
        if (isRefusal(c)) return c;
        // Dead is a GM's call to undo (field.set), not something healing reverses.
        return c.status === "dead" ? refuse("wrongState", "the actor is dead") : null;
      },
      apply: ({ ctx: { params, state }, input }) => {
        const c = load({ params, state, actorId: input.actorId, track: pickTrack({ params, id: input.track }) });
        return isRefusal(c) ? [] : healDeltas({ c, params, amount: input.amount });
      },
    }),
    deathSave: defineOp<Params, DeathSaveInput>({
      input: DeathSaveInput,
      perm: "encounter:run",
      touches: "state",
      targets,
      validate: ({ ctx: { params, state }, input }) => {
        const track = params.tracks.find((t) => t.deathSaves !== undefined);
        if (track === undefined) return refuse("badParams", "this ruleset has no death saves");
        const c = load({ params, state, actorId: input.actorId, track });
        if (isRefusal(c)) return c;
        return c.status === "dying" ? null : refuse("wrongState", "only a dying actor rolls death saves");
      },
      apply: ({ ctx: { params, state }, input }) => {
        const track = params.tracks.find((t) => t.deathSaves !== undefined);
        const c = load({ params, state, actorId: input.actorId, track });
        if (isRefusal(c) || track?.deathSaves === undefined) return [];
        const rules = track.deathSaves;
        const actorId = c.actor.id;
        if (input.result === "criticalSuccess" && rules.criticalSuccessHeals !== undefined) {
          return healDeltas({ c, params, amount: rules.criticalSuccessHeals });
        }
        let successes = tally({ actor: c.actor, field: SUCCESS_FIELD });
        let failures = tally({ actor: c.actor, field: FAILURE_FIELD });
        if (input.result === "success" || input.result === "criticalSuccess") successes += 1;
        else failures += input.result === "criticalFailure" ? rules.criticalFailureCounts : 1;
        const deltas: Delta[] = [
          { target: { actorId, field: SUCCESS_FIELD }, kind: "set", value: successes },
          { target: { actorId, field: FAILURE_FIELD }, kind: "set", value: failures },
        ];
        // The thresholds are the manifest's numbers, never the engine's.
        if (failures >= rules.failures)
          deltas.push({ target: { actorId, field: STATE_FIELD }, kind: "set", value: "dead" });
        else if (successes >= rules.successes) {
          deltas.push({ target: { actorId, field: STATE_FIELD }, kind: "set", value: "stable" });
        }
        return deltas;
      },
    }),
  },
};
