import type { Actor, Encounter, StrikeMeansPick, TableMode } from "@inconsistable/core-schema";
import {
  actorScope,
  campaignValues,
  meansValues,
  parseExpr,
  planStrike,
  strikeTargets,
  withFittedCard,
  type StrikeMeans,
  type CompiledRuleset,
  type ExprNode,
  type Refusal,
  type Ruleset,
  type Strike,
  type StrikePlan,
} from "@inconsistable/rules-engine";

import type { RulesEntry } from "@/lib/library/library";

// The strike guide (house decision #99): what a strike gives, worked out with the engine function the server runs,
// from the values this seat holds. The server's answer is the one that counts.

type Side = Pick<Actor, "id" | "name" | "entity" | "fields" | "derived" | "resources">;

/** One means the attacker can strike with: where it comes from, its line or key, its name and what it holds. */
export type StrikeMeansOption = StrikeMeansPick & { name: string; values: Readonly<Record<string, unknown>> };

/** The strike kinds an actor's type may make, in the ruleset's order. */
export const strikesFor = ({ ruleset, actor }: { ruleset: Ruleset; actor: Pick<Actor, "entity"> }): Strike[] =>
  actor.entity === "" ? [] : (ruleset.strikes ?? []).filter((s) => s.entities?.includes(actor.entity) ?? true);

/** The pack entry types a strike's means are read from, which the guide loads when it opens. */
export const entryTypesOf = ({ ruleset, strike }: { ruleset: Pick<Ruleset, "items">; strike: Strike }): string[] => [
  ...new Set(
    (strike.means ?? []).flatMap((m) => {
      if (m.from === "list") return [m.entry];
      if (m.from === "items") return (ruleset.items?.kinds ?? []).filter((k) => k.id === m.kind).map((k) => k.entry);
      return [];
    }),
  ),
];

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Each line of a list of the actor's saved sheet (its index the ref), as a held weapon's card shows it (house decision
 * #102): the line with what is fitted to it. A strike's means and a list's quick picks (house decision #171) read it.
 */
export function ledgerLines({
  lines,
  actor,
}: {
  lines: Extract<StrikeMeans, { from: "ledger" }>["lines"];
  actor: Pick<Actor, "ledger" | "items">;
}): Omit<StrikeMeansOption, "source">[] {
  const sheet = actor.ledger?.sheet?.[lines];
  return (Array.isArray(sheet) ? sheet : []).flatMap((line, i) => {
    if (!isRecord(line)) return [];
    const ref = typeof line.name === "string" ? `${lines}/${line.name}` : null;
    const fitted = (actor.items ?? []).filter((x) => ref !== null && x.fittedLine === ref);
    return [{ ref: String(i), name: String(line.name ?? i + 1), values: withFittedCard({ card: line, fitted }).card }];
  });
}

/**
 * The means the attacker has now, source by source: each line of its saved sheet's list (its index the ref), each key
 * its list field holds that names a loaded entry of the source's type (the key the ref), and each item of the source's
 * kind it holds whose entry is loaded (the item's id the ref). A key or an item no loaded entry has is left out, as the
 * server would refuse it. A held weapon is read as its card shows it (house decision #102): an item's entry with its
 * printed profile over it, or a sheet's line, with what is fitted to it.
 */
export function meansOf({
  ruleset,
  strike,
  actor,
  entries,
}: {
  ruleset: Pick<Ruleset, "items">;
  strike: Strike;
  actor: Pick<Actor, "fields" | "ledger" | "items">;
  entries: readonly Pick<RulesEntry, "key" | "type" | "name" | "body">[];
}): StrikeMeansOption[] {
  return (strike.means ?? []).flatMap((m, source): StrikeMeansOption[] => {
    if (m.from === "ledger") return ledgerLines({ lines: m.lines, actor }).map((x) => ({ source, ...x }));
    if (m.from === "items") {
      const type = ruleset.items?.kinds.find((k) => k.id === m.kind)?.entry;
      return (actor.items ?? []).flatMap((item) => {
        const e = item.kind === m.kind ? entries.find((x) => x.type === type && x.key === item.entry) : undefined;
        if (e === undefined) return [];
        const fitted = (actor.items ?? []).filter((x) => x.fittedTo === item.id);
        const card = withFittedCard({ card: { ...e.body, ...item.profile }, fitted }).card;
        return [{ source, ref: item.id, name: item.name, values: card }];
      });
    }
    const keys = actor.fields[m.field];
    return (Array.isArray(keys) ? keys : []).flatMap((key) => {
      const e = entries.find((x) => x.type === m.entry && x.key === key);
      return e === undefined ? [] : [{ source, ref: e.key, name: e.name, values: e.body }];
    });
  });
}

/**
 * A means' chips, shown beside it: each text value (a weapon's traits), and each item of a list value (house decision
 * #159), in the strike's order, the empty ones left out.
 */
export const meansTexts = ({ strike, means }: { strike: Strike; means: StrikeMeansOption | undefined }): string[] => {
  if (means === undefined) return [];
  const read = meansValues({ values: strike.values ?? {}, means: means.values });
  return Object.entries(strike.values ?? {}).flatMap(([id, v]) => {
    const value = read[id];
    if (v.type === "list" && Array.isArray(value)) return value.map(String);
    return v.type === "text" && typeof value === "string" && value !== "" ? [value] : [];
  });
};

/** Who a strike may land on: the fight's combatants, the attacker left out, of a type the strike takes. */
export function targetsOf<A extends Pick<Actor, "id" | "entity">>({
  ruleset,
  strike,
  attackerId,
  fighting,
}: {
  ruleset: Ruleset;
  strike: Strike;
  attackerId: string;
  fighting: readonly A[];
}): A[] {
  const types = strikeTargets(ruleset, strike);
  return fighting.filter((a) => a.id !== attackerId && types.includes(a.entity));
}

/** What the strike gives now for these sides, as the server will work it out; null without both sides. */
export function previewStrike({
  compiled,
  strike,
  attacker,
  target,
  means,
  inputs,
  total,
  characters,
  campaign,
}: {
  compiled: CompiledRuleset;
  strike: Strike;
  attacker: Side;
  target: Side | undefined;
  means: StrikeMeansOption | undefined;
  inputs: Readonly<Record<string, number | boolean>>;
  total: number | null;
  characters: number;
  campaign: Readonly<Record<string, unknown>>;
}): ReturnType<typeof planStrike> | null {
  if (target === undefined || (strike.means !== undefined && means === undefined)) return null;
  const sideOf = (a: Side) => ({
    entity: a.entity,
    scope: actorScope({
      fields: a.fields,
      derived: a.derived,
      resources: a.resources,
      party: { characters },
      campaign: campaignValues({ compiled, stored: campaign }),
    }),
  });
  return planStrike({
    ruleset: compiled.ruleset,
    strikeId: strike.id,
    attacker: sideOf(attacker),
    target: sideOf(target),
    means: means?.values ?? null,
    inputs,
    total,
  });
}

/**
 * Whether an expression names the target (`ctx.target`, `ctx.targetMob`) anywhere, a branch not taken included. `ctx`
 * read any other way than by a plain key counts too: what it would read cannot be told from the text.
 */
const namesTarget = (n: ExprNode): boolean => {
  switch (n.k) {
    case "id":
      return n.name === "ctx";
    case "get":
      return n.obj.k === "id" && n.obj.name === "ctx" ? ["target", "targetMob"].includes(n.key) : namesTarget(n.obj);
    case "index":
      return namesTarget(n.obj) || namesTarget(n.key);
    case "unary":
      return namesTarget(n.arg);
    case "binary":
      return namesTarget(n.left) || namesTarget(n.right);
    case "cond":
      return namesTarget(n.test) || namesTarget(n.then) || namesTarget(n.else);
    case "call":
      return n.args.some(namesTarget);
    default:
      return false;
  }
};

/** The expressions a strike's pool is made of. */
const poolReads = (strike: Strike): ExprNode[] =>
  [strike.pool.expr, ...(strike.pool.adds ?? []).flatMap((a) => [a.when ?? "true", a.by])].map(parseExpr);

/** The dotted names an expression reads (`res.members`); read by a worked-out key, the whole of what it is read from. */
const namesRead = (n: ExprNode): string[] => {
  switch (n.k) {
    case "id":
      return [n.name];
    case "get": {
      if (n.obj.k === "id") return [`${n.obj.name}.${n.key}`];
      return namesRead(n.obj).map((name) => `${name}.${n.key}`);
    }
    case "index":
      return [...namesRead(n.obj), ...namesRead(n.key)];
    case "unary":
      return namesRead(n.arg);
    case "binary":
      return [...namesRead(n.left), ...namesRead(n.right)];
    case "cond":
      return [...namesRead(n.test), ...namesRead(n.then), ...namesRead(n.else)];
    case "call":
      return n.args.flatMap(namesRead);
    default:
      return [];
  }
};

/**
 * Whether the pool reads a value of the attacker's that this phone was not sent (#537): the engine would read a mob's
 * members as 0 and a list as empty, and the dice would come out short. A value that is there was sent, whatever its
 * visibility says (house decision #245); one that is missing was kept back when its visibility hides it from this seat,
 * which is `gm` always and `owner` unless the seat holds the attacker.
 */
export function poolUnsent({
  compiled,
  strike,
  attacker,
  holds,
}: {
  compiled: CompiledRuleset;
  strike: Strike;
  attacker: Side;
  holds: boolean;
}): boolean {
  const entity = compiled.entities[attacker.entity];
  if (entity === undefined) return false;
  const members = compiled.ruleset.health.harm?.mob?.members;
  // `ctx.attackerMob` is the members, and `ctx` read any other way than by a plain key may be it.
  const reads = poolReads(strike)
    .flatMap(namesRead)
    .map((name) => (members !== undefined && ["ctx", "ctx.attackerMob"].includes(name) ? `res.${members}` : name));
  const kept = ({ name, visibility, sent }: { name: string; visibility: string | undefined; sent: unknown }) =>
    sent === undefined &&
    (visibility === "gm" || visibility === undefined || (visibility === "owner" && !holds)) &&
    reads.some((read) => read === name || read.startsWith(`${name}.`) || name.startsWith(`${read}.`));
  return (
    Object.entries(entity.def.fields).some(([id, f]) =>
      kept({ name: id, visibility: f.visibility, sent: attacker.fields[id] }),
    ) ||
    entity.derived.some((d) =>
      kept({ name: `derived.${d.id}`, visibility: d.visibility, sent: attacker.derived[d.id] }),
    ) ||
    Object.values(compiled.resources).some(
      ({ def }) =>
        (def.entities?.includes(attacker.entity) ?? true) &&
        def.scope === "entity" &&
        kept({ name: `res.${def.id}`, visibility: def.visibility, sent: attacker.resources[def.id] }),
    )
  );
}

/**
 * What to roll before a target can be picked (#515): the strike's pool alone, as `planStrike` reads it. Null when the
 * pool reads the target, or without the means the strike takes. It is given no fighter but the attacker, so it cannot
 * say whether one this seat is not sent is there.
 */
export function previewPool({
  strike,
  ...side
}: Omit<Parameters<typeof previewStrike>[0], "target" | "total">): StrikePlan["pool"] | Refusal | null {
  const { ruleset } = side.compiled;
  const [entity] = strikeTargets(ruleset, strike);
  if (entity === undefined || poolReads(strike).some(namesTarget)) return null;
  // The strike cut to its pool, at a stand-in no expression left reads.
  const { soak: _soak, shows: _shows, notes: _notes, ...rest } = strike;
  const bare: Strike = { ...rest, beat: { label: "", expr: "0" }, outcomes: [] };
  const strikes = (ruleset.strikes ?? []).map((s) => (s.id === strike.id ? bare : s));
  const plan = previewStrike({
    ...side,
    compiled: { ...side.compiled, ruleset: { ...ruleset, strikes } },
    strike: bare,
    target: { id: "", name: "", entity, fields: {}, derived: {}, resources: {} },
    total: null,
  });
  return isPlan(plan) ? plan.pool : plan;
}

/** How many dice the strike rolls, for its line before the guide opens; null when that cannot be said yet. */
export function diceOf({
  phone,
  holds = true,
  ...side
}: Omit<Parameters<typeof previewStrike>[0], "total"> & {
  phone: boolean;
  /** On a phone: whether the seat holds the attacker (it does not hold an ally it runs). */
  holds?: boolean;
}) {
  if (phone && poolUnsent({ ...side, holds })) return null;
  if (phone && side.target === undefined) {
    const pool = previewPool(side);
    return pool !== null && "total" in pool ? pool.total : null;
  }
  const plan = previewStrike({ ...side, total: null });
  return isPlan(plan) ? plan.pool.total : null;
}

/** Why a phone may not send a strike itself (house decision #113), or null when it may: the server's own refusals. */
export type StrikeHold =
  "strikeNotByOwner" | "strikeNotYourTurn" | "sessionPaused" | "strikeTargetHidden" | "usedThisRound";

/**
 * Whether a player's phone may send this strike for its own character now, as the server will decide it: a table
 * without a GM runs its own fight; with a GM, the strike lets its owner send it, the attacker is acting, a session runs,
 * the target is shown to the seat in full, and the strike's uses this round are not used up. Null when it may.
 */
export function strikeHold({
  strike,
  encounter,
  tableMode,
  attackerId,
  targetId,
}: {
  strike: Pick<Strike, "id" | "byOwner" | "limit">;
  encounter: Pick<Encounter, "currentId" | "paused" | "combatants">;
  tableMode: TableMode;
  attackerId: string;
  targetId: string | undefined;
}): StrikeHold | null {
  if (tableMode !== "gm") return null;
  if (strike.byOwner !== true) return "strikeNotByOwner";
  const acting = encounter.combatants.find((c) => c.id === encounter.currentId);
  if (acting?.actorId !== attackerId) return "strikeNotYourTurn";
  if (encounter.paused) return "sessionPaused";
  if (encounter.combatants.find((c) => c.actorId === targetId)?.visibility !== "full") return "strikeTargetHidden";
  const used = acting.used?.filter((id) => id === `strike:${strike.id}`).length ?? 0;
  if (strike.limit !== undefined && used >= strike.limit.max) return "usedThisRound";
  return null;
}

/**
 * Whether the GM should say the number to beat aloud (house decision #160): the target's players see it only as a bar,
 * or not at all, so they cannot read it off their phones.
 */
export const sayAloud = ({
  combatants,
  targetId,
}: {
  combatants: readonly Pick<Encounter["combatants"][number], "actorId" | "visibility">[];
  targetId: string | undefined;
}): boolean => {
  const seen = combatants.find((c) => c.actorId === targetId)?.visibility;
  return seen === "bar" || seen === "hidden";
};

/** Whether a plan is one (and not a refusal). */
export const isPlan = (p: ReturnType<typeof planStrike> | null): p is StrikePlan => p !== null && !("code" in p);
