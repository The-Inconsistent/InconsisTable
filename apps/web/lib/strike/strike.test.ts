import assert from "node:assert/strict";
import { test } from "node:test";

import type { Actor } from "@inconsistable/core-schema";
import { compileRuleset, type Ruleset } from "@inconsistable/rules-engine";

import {
  SAMPLE_HARM,
  SAMPLE_HARM_ARMS,
  SAMPLE_HARM_FIXINGS,
} from "../../../../packages/rules-engine/src/fixtures/sample-harm.ts";
import {
  diceOf,
  entryTypesOf,
  isPlan,
  meansOf,
  meansTexts,
  previewPool,
  poolUnsent,
  previewStrike,
  sayAloud,
  strikeHold,
  strikesFor,
  targetsOf,
} from "./strike.ts";

const made = compileRuleset(SAMPLE_HARM);
if (!made.ok) throw new Error(JSON.stringify(made.problems));
const compiled = made.compiled;
const ruleset = compiled.ruleset;
const blow = ruleset.strikes![0]!;
const entries = SAMPLE_HARM_ARMS.map((e) => ({ ...e, pack: "p", level: null, tags: [] }));

const actor = (id: string, entity: string, fields: Record<string, unknown>, derived: Record<string, number>) => ({
  id,
  name: id,
  entity,
  fields: fields as never,
  derived,
  resources: { wounds: 0, strain: 0, ...(entity === "swarm" ? { members: 6 } : {}) },
  ledger: null,
});
const hal = actor(
  "Hal",
  "hero",
  { grit: 4, arms: ["maul", "gone", "sling"] },
  { might: 4, guard: 3, toughness: 5, strainCap: 4 },
);
const ogre = actor("Ogre", "brute", { hide: 5, arms: ["claw"] }, { might: 5, guard: 2, toughness: 5, strainCap: 0 });
const rats = actor("Rats", "swarm", { size: 6 }, { might: 1, guard: 1, toughness: 1, strainCap: 2 });

test("the guide offers each type's strikes, the means it holds that the packs have, and every other fighter", () => {
  assert.deepEqual(
    strikesFor({ ruleset, actor: hal }).map((s) => s.id),
    ["blow", "sweep"],
  );
  assert.deepEqual(entryTypesOf({ ruleset, strike: blow }), ["arm"]);
  assert.deepEqual(
    meansOf({ ruleset, strike: blow, actor: hal, entries }).map((m) => [m.source, m.ref, m.name]),
    [
      [0, "maul", "Maul"],
      [0, "sling", "Sling"],
    ],
  );
  assert.deepEqual(
    targetsOf({ ruleset, strike: blow, attackerId: hal.id, fighting: [hal, ogre, rats] }).map((a) => a.id),
    ["Ogre", "Rats"],
  );
});

test("the preview is the engine's answer: wounds over the soak, a member off a swarm", () => {
  const [maul] = meansOf({ ruleset, strike: blow, actor: hal, entries });
  const preview = (target: typeof ogre, total: number | null) =>
    previewStrike({
      compiled,
      strike: blow,
      attacker: hal,
      target,
      means: maul,
      inputs: { aim: true },
      total,
      characters: 2,
      campaign: {},
    });
  const p = preview(ogre, 9);
  assert.ok(isPlan(p));
  assert.equal(p.pool.total, 5);
  assert.deepEqual(p.harm, { wounds: 4, shock: 0 });
  const swarm = preview(rats, 9);
  assert.ok(isPlan(swarm));
  assert.equal(swarm.outcome?.id, "thinned");
  const before = preview(ogre, null);
  assert.ok(isPlan(before));
  assert.equal(before.outcome, null); // nothing typed yet: the numbers and the notes only
  assert.equal(before.notes.length, 3); // the edge die, a brute without strain, a brutal maul
  assert.equal(
    previewStrike({
      compiled,
      strike: blow,
      attacker: hal,
      target: undefined,
      means: maul,
      inputs: {},
      total: 1,
      characters: 2,
      campaign: {},
    }),
    null,
  );
});

test("a held item of the strike's kind is a means, read from its loaded entry; a hand-written one is not", () => {
  const items = { kinds: [{ id: "arms", label: "Arms", entry: "arm", entities: ["hero"] }] } as Ruleset["items"];
  const carried = { ...blow, means: [{ from: "items" as const, kind: "arms" }] };
  const item = (id: string, kind: string, entry: string | null, name: string) =>
    ({ id, kind, entry, name }) as NonNullable<Actor["items"]>[number];
  const holder = {
    ...hal,
    items: [
      item("i1", "arms", "sling", "Sling"),
      item("i2", "arms", null, "Stick"),
      item("i3", "gear", "maul", "Maul"),
      item("i4", "arms", "gone", "gone"),
    ],
  };
  assert.deepEqual(entryTypesOf({ ruleset: { items }, strike: carried }), ["arm"]);
  assert.deepEqual(
    meansOf({ ruleset: { items }, strike: carried, actor: holder, entries }).map((m) => [m.source, m.ref, m.name]),
    [[0, "i1", "Sling"]],
  );
});

test("a held weapon strikes as its card shows it: its profile over the entry, with what is fitted to it", () => {
  const items = { kinds: [{ id: "arms", label: "Arms", entry: "arm", entities: ["hero"] }] } as Ruleset["items"];
  const sight = { path: "host.damage", mode: "add", value: "2", phase: "derived" } as const;
  const keen = { path: "derived.limit", mode: "add", value: "5", phase: "derived" } as const;
  const holder = {
    ...hal,
    ledger: {
      sheet: {
        weapons: [
          { name: "Maul", damage: 4 },
          { name: "Club", damage: 1 },
        ],
      },
    } as never,
    items: [
      { id: "i1", kind: "arms", entry: "sling", name: "Sling", profile: { damage: 5 } },
      { id: "i2", kind: "arms", entry: null, name: "Scope", fittedTo: "i1", effects: [sight, keen] },
      {
        id: "i3",
        kind: "arms",
        entry: null,
        name: "Weight",
        fittedTo: null,
        fittedLine: "weapons/Maul",
        effects: [sight],
      },
    ] as unknown as NonNullable<Actor["items"]>,
  };
  const carried = { ...blow, means: [{ from: "items" as const, kind: "arms" }] };
  const [sling] = meansOf({ ruleset: { items }, strike: carried, actor: holder, entries });
  // The profile's damage 5 over the entry's 3, the scope's 2 more; an effect on the holder changes no card number.
  assert.equal(sling?.values.damage, 7);
  assert.equal(sling?.values.pierce, -1);
  const lined = { ...blow, means: [{ from: "ledger" as const, lines: "weapons" as const }] };
  const [maul, club] = meansOf({ ruleset, strike: lined, actor: holder, entries });
  assert.equal(maul?.values.damage, 6);
  assert.equal(club?.values.damage, 1);
});

test("a fitting's Traits reach the strike that reads them: Spikes make a sling Brutal and take its Light off (#198)", () => {
  const spikes = SAMPLE_HARM_FIXINGS[0]!;
  const holder = {
    ...hal,
    items: [
      { id: "i1", kind: "carried", entry: "sling", name: "Sling" },
      { id: "i2", kind: "fixings", entry: "spikes", name: "Spikes", fittedTo: "i1", effects: spikes.effects },
    ] as unknown as NonNullable<Actor["items"]>,
  };
  const sling = meansOf({ ruleset, strike: blow, actor: holder, entries }).find((m) => m.ref === "i1");
  assert.deepEqual(meansTexts({ strike: blow, means: sling }), ["Far", "Brutal"]);
});

test("a means' text values are shown beside it, and the further numbers come with the plan", () => {
  const [maul, sling] = meansOf({ ruleset, strike: blow, actor: hal, entries });
  assert.deepEqual(meansTexts({ strike: blow, means: maul }), ["Brutal"]);
  assert.deepEqual(meansTexts({ strike: blow, means: sling }), ["Far", "Light"]);
  assert.deepEqual(meansTexts({ strike: blow, means: { source: 0, ref: "x", name: "X", values: { traits: 3 } } }), []);
  assert.deepEqual(meansTexts({ strike: blow, means: undefined }), []);
  const p = previewStrike({
    compiled,
    strike: blow,
    attacker: hal,
    target: ogre,
    means: maul,
    inputs: {},
    total: null,
    characters: 2,
    campaign: {},
  });
  assert.ok(isPlan(p));
  assert.deepEqual(
    p.shows.map((s) => [s.id, s.total]),
    [["damage", 9]],
  );
});

test("a phone sends a strike only as the server lets its owner, and says why not otherwise (house decision #113)", () => {
  const sweep = ruleset.strikes![1]!;
  const cb = (id: string, actorId: string, visibility: "full" | "bar", used?: string[]) =>
    ({ id, actorId, visibility, ...(used ? { used } : {}) }) as never;
  const encounter = (over: {
    currentId?: string | null;
    paused?: boolean;
    used?: string[];
    rats?: "full" | "bar";
  }) => ({
    currentId: over.currentId === undefined ? "c1" : over.currentId,
    paused: over.paused ?? false,
    combatants: [cb("c1", "Hal", "full", over.used), cb("c2", "Rats", over.rats ?? "full")],
  });
  const hold = (over: Parameters<typeof encounter>[0], strike = sweep, tableMode: "gm" | "gmless" = "gm") =>
    strikeHold({ strike, encounter: encounter(over), tableMode, attackerId: "Hal", targetId: "Rats" });
  assert.equal(hold({}), null);
  assert.equal(hold({}, blow), "strikeNotByOwner");
  assert.equal(hold({}, blow, "gmless"), null);
  assert.equal(hold({ currentId: "c2" }), "strikeNotYourTurn");
  assert.equal(hold({ currentId: null }), "strikeNotYourTurn");
  assert.equal(hold({ paused: true }), "sessionPaused");
  assert.equal(hold({ rats: "bar" }), "strikeTargetHidden");
  assert.equal(hold({ used: ["strike:sweep"] }), "usedThisRound");
  assert.equal(hold({ used: ["sweep", "strike:blow"] }), null);
});

test("the GM says the number to beat aloud when the target's players see only a bar, or nothing", () => {
  const combatants = [
    { actorId: "a", visibility: "bar" as const },
    { actorId: "b", visibility: "full" as const },
    { actorId: "c", visibility: "hidden" as const },
  ];
  assert.equal(sayAloud({ combatants, targetId: "a" }), true);
  assert.equal(sayAloud({ combatants, targetId: "b" }), false);
  assert.equal(sayAloud({ combatants, targetId: "c" }), true);
  assert.equal(sayAloud({ combatants, targetId: undefined }), false);
});

// Mimics what a phone is sent of a fight (house decision #117): a bar-only or hidden combatant's actor is cut. The
// server's own cut is held by the seat view's tests and by apps/e2e/features/ally-strike.feature.
const sentTo = (fight: { actor: typeof ogre; visibility: "full" | "bar" | "hidden" }[]) =>
  fight.filter((c) => c.visibility === "full").map((c) => c.actor);

test("without a target the dice are the attacker's own, the same for a foe on a bar, hidden or not there (#515)", () => {
  const [maul, sling] = meansOf({ ruleset, strike: blow, actor: hal, entries });
  const targetOf = (fighting: (typeof ogre)[]) => targetsOf({ ruleset, strike: blow, attackerId: hal.id, fighting })[0];
  const seen = (fighting: (typeof ogre)[], means = maul) => {
    const side = { compiled, strike: blow, attacker: hal, means, inputs: { aim: true }, characters: 2, campaign: {} };
    const target = targetOf(fighting);
    return { target, plan: previewStrike({ ...side, target, total: null }), pool: previewPool(side) };
  };
  const me = { actor: hal, visibility: "full" as const };
  const full = seen(sentTo([me, { actor: ogre, visibility: "full" }]));
  assert.equal(full.target?.id, "Ogre");
  assert.ok(isPlan(full.plan));
  const absent = seen(sentTo([me]));
  assert.equal(absent.target, undefined);
  assert.equal(absent.plan, null); // nothing to APPLY, no number to beat, no soak
  assert.deepEqual(absent.pool, full.plan.pool); // the same dice, line by line
  assert.deepEqual(seen(sentTo([me, { actor: ogre, visibility: "bar" }])), absent);
  assert.deepEqual(seen(sentTo([me, { actor: ogre, visibility: "hidden" }])), absent);
  assert.deepEqual(seen(sentTo([me]), sling).pool, full.plan.pool); // each of its arms
});

test("without a target a pool that reads it, however it is written, gives no dice (#515)", () => {
  const [maul] = meansOf({ ruleset, strike: blow, actor: hal, entries });
  const pool = (over: Partial<typeof blow.pool>, means: typeof maul | null = maul) =>
    previewPool({
      compiled,
      strike: { ...blow, pool: { ...blow.pool, ...over } },
      attacker: hal,
      means: means ?? undefined,
      inputs: {},
      characters: 2,
      campaign: {},
    });
  assert.equal(pool({ expr: "ctx.target.derived.guard" }), null);
  assert.equal(pool({ expr: "derived.might + ctx.targetMob" }), null);
  assert.equal(pool({ expr: 'ctx["target"].derived.guard' }), null);
  assert.equal(pool({ expr: "max(derived.might, ctx.aim ? ctx.target.derived.guard : 0)" }), null); // the branch not taken
  assert.equal(pool({ expr: "ctx.aim ? 0 : ctx.target.derived.guard" }), null);
  assert.equal(pool({ expr: "has(ctx.target.hide) ? 1 : 2" }), null);
  // An addition that would not count now still reads the target: "the dice" would be a guess.
  assert.equal(pool({ adds: [{ label: "Big", when: "ctx.target.derived.guard > 3", by: "1" }] }), null);
  assert.equal(pool({ adds: [{ label: "Big", when: "ctx.aim", by: "ctx.targetMob" }] }), null);
  assert.equal(pool({}, null), null); // nothing to strike with yet
  const own = pool({ adds: [{ label: "Damage", by: "ctx.means.damage" }] });
  assert.ok(own !== null && !("code" in own));
  assert.equal(own.total, 8);
});

test("a pool the attacker's values cannot answer is refused without a target as with one (#515)", () => {
  const side = { compiled, strike: blow, means: undefined, inputs: {}, characters: 2, campaign: {} };
  const [maul] = meansOf({ ruleset, strike: blow, actor: hal, entries });
  const read = previewPool({ ...side, means: maul, attacker: { ...hal, derived: {} } });
  const planned = previewStrike({
    ...side,
    means: maul,
    attacker: { ...hal, derived: {} },
    target: ogre,
    total: null,
  });
  assert.ok(read !== null && "code" in read);
  assert.deepEqual(read, planned);
});

test("a weapon's line on a phone says its dice without a foe shown, and only when no foe is in them (#515)", () => {
  const [maul] = meansOf({ ruleset, strike: blow, actor: hal, entries });
  const side = { compiled, strike: blow, attacker: hal, means: maul, inputs: {}, characters: 2, campaign: {} };
  const shown = diceOf({ ...side, target: ogre, phone: true });
  assert.ok(shown !== null);
  assert.equal(diceOf({ ...side, target: undefined, phone: true }), shown);
  assert.equal(diceOf({ ...side, target: undefined, phone: false }), null);
  const mobbing = { ...blow, pool: { ...blow.pool, expr: "derived.might + ctx.targetMob" } };
  assert.equal(diceOf({ ...side, strike: mobbing, target: undefined, phone: true }), null);
});

// sample-harm with what a swarm strikes by kept from the table: its members and its own list of tricks.
const kept = compileRuleset({
  ...SAMPLE_HARM,
  entities: SAMPLE_HARM.entities.map((e) =>
    e.id === "swarm"
      ? { ...e, fields: { ...e.fields, tricks: { type: "list", label: "Tricks", maxItems: 4, visibility: "gm" } } }
      : e,
  ) as typeof SAMPLE_HARM.entities,
  resources: SAMPLE_HARM.resources!.map((r) => (r.id === "members" ? { ...r, visibility: "owner" as const } : r)),
});
if (!kept.ok) throw new Error(JSON.stringify(kept.problems));

const keptBlow = kept.compiled.ruleset.strikes![0]!;
const readsMembers = keptBlow; // the sample's blow adds half a swarm's members
const readsTricks = {
  ...keptBlow,
  pool: { label: "Might", expr: "derived.might + count(tricks)", cite: "Sample p.16" },
};
const readsNeither = { ...keptBlow, pool: { label: "Might", expr: "derived.might", cite: "Sample p.16" } };
// As the server sends a swarm to a seat that does not hold it: without what is kept from it.
const bare = { ...rats, resources: { wounds: 0, strain: 0 } as typeof rats.resources };
const whole = { ...rats, fields: { size: 6, tricks: ["bite", "swirl"] } as never };

test("a pool that reads a value the phone was not sent is not counted: a mob's members, a list (#537)", () => {
  const unsent = (strike: typeof keptBlow, attacker: typeof bare, holds: boolean) =>
    poolUnsent({ compiled: kept.compiled, strike, attacker, holds });
  assert.equal(unsent(readsMembers, bare, false), true);
  assert.equal(unsent(readsTricks, bare, false), true);
  assert.equal(unsent(readsNeither, bare, false), false); // a pool that reads neither is counted as before
  // The seat that holds it is sent the members, so a list it was not sent is the GM's alone.
  assert.equal(unsent(readsMembers, whole, true), false);
  assert.equal(unsent(readsTricks, bare, true), true);
  // Sent, whoever holds it: counted (house decision #245 sends an ally's runner more than its visibility says).
  assert.equal(unsent(readsMembers, whole, false), false);
  assert.equal(unsent(readsTricks, whole, false), false);
  // An attacker with no such value of its type lacks it, it was not kept from the phone.
  assert.equal(unsent(readsMembers, hal, false), false);
});

test("a weapon's line on a phone says no dice when they read a value it was not sent, foe shown or not (#537)", () => {
  const [claw] = meansOf({ ruleset, strike: blow, actor: ogre, entries });
  const side = { compiled: kept.compiled, strike: readsMembers, means: claw, inputs: {}, characters: 2, campaign: {} };
  for (const target of [hal, undefined]) {
    assert.equal(diceOf({ ...side, attacker: bare, target, phone: true, holds: false }), null);
    assert.equal(typeof diceOf({ ...side, attacker: rats, target, phone: true, holds: true }), "number");
  }
  // The side that runs the fight is sent everything.
  assert.equal(typeof diceOf({ ...side, attacker: bare, target: hal, phone: false }), "number");
});

test("however an expression names a value kept from the phone, the pool is not counted (#537)", () => {
  const pool = (over: Partial<typeof keptBlow.pool>) =>
    poolUnsent({
      compiled: kept.compiled,
      strike: { ...keptBlow, pool: { label: "Might", expr: "1", cite: "Sample p.16", ...over } },
      attacker: bare,
      holds: false,
    });
  assert.equal(pool({ expr: "res.members" }), true);
  assert.equal(pool({ expr: 'res["members"]' }), true);
  assert.equal(pool({ expr: 'ctx["attackerMob"]' }), true);
  assert.equal(pool({ expr: "has(tricks) ? 1 : 2" }), true);
  assert.equal(pool({ adds: [{ label: "Big", when: "ctx.attackerMob > 3", by: "1" }] }), true);
  assert.equal(pool({ adds: [{ label: "Big", by: "count(tricks)" }] }), true);
  assert.equal(pool({ expr: "res.wounds + derived.might + size + ctx.targetMob + count(ctx.target.tricks)" }), false);
});
