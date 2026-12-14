import assert from "node:assert/strict";
import { test } from "node:test";

import type { Actor, CodexEntry, Combatant } from "@inconsistable/core-schema";
import { followAllows, Ruleset } from "@inconsistable/rules-engine";

import { SAMPLE_D20 } from "../../../../packages/rules-engine/src/fixtures/sample-d20.ts";
import {
  allyChip,
  fieldAction,
  fieldChoices,
  followersToField,
  followOf,
  partyActors,
  statsOf,
  type Follow,
} from "./allies.ts";

const ruleset = Ruleset.parse(SAMPLE_D20);
const npc = followOf({ ruleset, kind: "npc" })!;
const entry = (id: string, over: Partial<CodexEntry> = {}) =>
  ({ id, kind: "npc", title: id, fields: {}, followsId: null, ...over }) as CodexEntry;
const actor = (id: string, kind: Actor["kind"], over: Partial<Actor> = {}) =>
  ({ id, kind, name: id, ...over }) as Actor;

test("the sample's people declare a follow with a stat block and a stance (house decision #231)", () => {
  assert.equal(npc.stats, "patron");
  assert.equal(followOf({ ruleset, kind: "item" }), undefined);
  assert.equal(followOf({ ruleset: null, kind: "npc" }), undefined);
});

test("a category list allows a value it holds; omitted, every value; empty, none; no value or no category, all", () => {
  const friend = entry("f", { fields: { stance: "friend" } });
  const guard = entry("g", { fields: { stance: "guard" } });
  assert.equal(followAllows({ follow: npc, fields: friend.fields, list: "give" }), true);
  assert.equal(followAllows({ follow: npc, fields: guard.fields, list: "give" }), false);
  assert.equal(followAllows({ follow: npc, fields: friend.fields, list: "foe" }), false);
  assert.equal(followAllows({ follow: npc, fields: {}, list: "foe" }), true); // no value: allowed everywhere
  const omitted: Follow = { category: { field: "stance" } };
  assert.equal(followAllows({ follow: omitted, fields: guard.fields, list: "foe" }), true);
  const empty: Follow = { category: { field: "stance", give: [] } };
  assert.equal(followAllows({ follow: empty, fields: friend.fields, list: "give" }), false);
  assert.equal(followAllows({ follow: {}, fields: guard.fields, list: "playerRuns" }), true);
});

test("a stat block is the stats field's value; none when the kind names no field or the entry leaves it empty", () => {
  assert.equal(statsOf({ follow: npc, entry: entry("a", { fields: { patron: "ash-hound" } }) }), "ash-hound");
  assert.equal(statsOf({ follow: npc, entry: entry("a", { fields: { patron: "" } }) }), null);
  assert.equal(statsOf({ follow: { label: "x" }, entry: entry("a", { fields: { patron: "k" } }) }), null);
});

test("+ FOLLOWERS fields the followers of a character in the fight not fielded yet; one without stats is named", () => {
  const actors = [actor("pc1", "pc"), actor("pc2", "pc"), actor("m1", "creature", { codexEntryId: "done" })];
  const encounter = { combatants: [{ actorId: "pc1" }, { actorId: "m1" }] as Combatant[] };
  const entries = [
    entry("ready", { followsId: "pc1", fields: { patron: "ash-hound" } }),
    entry("done", { followsId: "pc1", fields: { patron: "ash-hound" } }),
    entry("bare", { followsId: "pc1" }),
    entry("away", { followsId: "pc2", fields: { patron: "ash-hound" } }),
    entry("free", { fields: { patron: "ash-hound" } }),
    entry("lore", { kind: "lore", followsId: "pc1" }),
  ];
  const r = followersToField({ ruleset, entries, encounter, actors });
  assert.deepEqual(
    r.add.map((e) => e.id),
    ["ready"],
  );
  assert.deepEqual(
    r.noStats.map((e) => e.id),
    ["bare"],
  );
  assert.deepEqual(followersToField({ ruleset, entries, encounter: null, actors }), { add: [], noStats: [] });
});

test("ADD TO FIGHT offers no side for a follower, the foe side only where the category allows it", () => {
  const rival = entry("r", { fields: { stance: "rival" } });
  const guard = entry("g", { fields: { stance: "guard" } });
  assert.deepEqual(fieldChoices({ follow: npc, entry: rival, party: "party" }), {
    followed: false,
    joins: ["foe", "ally"],
    playerRuns: true,
  });
  assert.deepEqual(fieldChoices({ follow: npc, entry: guard, party: "party" }), {
    followed: false,
    joins: ["ally"],
    playerRuns: false,
  });
  assert.deepEqual(fieldChoices({ follow: npc, entry: guard, party: null }).joins, []);
  assert.deepEqual(fieldChoices({ follow: npc, entry: { ...rival, followsId: "pc1" }, party: "party" }), {
    followed: true,
    joins: [],
    playerRuns: true,
  });
});

test("a fielded entry is one temporary creature; an ally names the party side and its runner", () => {
  const base = { type: "actor.spawn", fromEntry: "e", count: 1, temporary: true };
  assert.deepEqual(fieldAction({ entryId: "e", joins: "foe", party: "party", controllerId: "pc1" }), base);
  assert.deepEqual(fieldAction({ entryId: "e", joins: null, party: "party", controllerId: null }), base);
  assert.deepEqual(fieldAction({ entryId: "e", joins: "ally", party: "wardens", controllerId: null }), {
    ...base,
    side: "wardens",
  });
  assert.deepEqual(fieldAction({ entryId: "e", joins: "ally", party: "party", controllerId: "pc1" }), {
    ...base,
    side: "party",
    controllerId: "pc1",
  });
});

test("an ally's chip names its runner, the GM as null; a character or a foe gets none", () => {
  const names = new Map([["pc1", { name: "Aria" }]]);
  const c = (side: string, controllerId: string | null) => ({ side, controllerId });
  assert.deepEqual(allyChip({ party: "party", combatant: c("party", "pc1"), kind: "creature", names }), {
    runBy: "Aria",
  });
  assert.deepEqual(allyChip({ party: "party", combatant: c("party", null), kind: "creature", names }), { runBy: null });
  assert.equal(allyChip({ party: "party", combatant: c("party", null), kind: "pc", names }), null);
  assert.equal(allyChip({ party: "party", combatant: c("foe", null), kind: "creature", names }), null);
  assert.equal(allyChip({ party: null, combatant: c("party", null), kind: "creature", names }), null);
  assert.equal(allyChip({ party: "party", combatant: c("party", null), kind: undefined, names }), null);
  assert.deepEqual(
    partyActors([actor("a", "pc"), actor("b", "companion"), actor("c", "creature")]).map((a) => a.id),
    ["a", "b"],
  );
});
