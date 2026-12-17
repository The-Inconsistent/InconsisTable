import assert from "node:assert/strict";
import { test } from "node:test";

import type { Actor, Encounter, LiveState } from "@inconsistable/core-schema";
import { Ruleset } from "@inconsistable/rules-engine";

import { SAMPLE_SKIRMISH } from "../../../../packages/rules-engine/src/fixtures/sample-skirmish.ts";
import { SAMPLE_SKIRMISH_PACK } from "../../../../packages/rules-engine/src/fixtures/sample-skirmish-pack.ts";
import { entryValues, fightPicks, optionsFor, placedBody, rosterPicks, spawnRoom, toggled } from "./spawn.ts";

const ruleset = Ruleset.parse(SAMPLE_SKIRMISH);
const body = (key: string) => SAMPLE_SKIRMISH_PACK.entries.find((e) => e.key === key)?.body ?? {};

test("the room counts the active characters and those a member's seat holds (house decision #92)", () => {
  const actor = (id: string, kind: string, status = "active") => ({ id, kind, status }) as unknown as Actor;
  const state = {
    actors: [actor("a", "pc"), actor("b", "pc"), actor("c", "pc", "retired"), actor("d", "creature")],
    access: { members: [{ characterIds: ["a", "c", "d"] }] },
    campaign: { fields: { peril: 2 } },
  } as unknown as Pick<LiveState, "actors" | "access" | "campaign">;
  assert.deepEqual(spawnRoom(state), { campaign: { peril: 2 }, characters: 2, seated: 1 });
});

test("an entry is offered the options its type and values may take", () => {
  const room = { campaign: { peril: 1 }, characters: 1, seated: 1 };
  const ids = (key: string | null) =>
    optionsFor({
      ruleset,
      type: "creature",
      values: key === null ? undefined : entryValues(body(key)),
      room,
      mob: false,
    }).map((o) => o.id);
  assert.deepEqual(ids("ash-hound"), ["quick", "scaled"]);
  assert.deepEqual(ids("iron-warden"), ["hardened", "quick", "scaled"]);
  assert.deepEqual(ids(null), ["hardened", "quick", "scaled"]);
  assert.deepEqual(optionsFor({ ruleset, type: "character", room, mob: false }), []);
  assert.deepEqual(toggled({ ids: ["a"], id: "b" }), ["a", "b"]);
  assert.deepEqual(toggled({ ids: ["a", "b"], id: "a" }), ["b"]);
});

test("the budget's picks: the creatures in the fight, and a roster's lines from the entries read", () => {
  const encounter = { combatants: [{ actorId: "x" }, { actorId: "pc" }] } as unknown as Encounter;
  const actors = [
    { id: "x", kind: "creature", fields: { kind: "brute" } },
    { id: "pc", kind: "pc", fields: {} },
  ] as unknown as Actor[];
  assert.deepEqual(fightPicks({ ruleset, encounter, actors }), [{ values: { kind: "brute" }, count: 1, mob: false }]);
  const bodies = new Map([["p/k", { kind: "minion", note: { x: 1 } }]]);
  const line = { id: "r", pack: "p", key: "k", count: 2, visibility: "hidden", temporary: true } as const;
  assert.deepEqual(rosterPicks({ prep: { roster: [line, { ...line, mob: 5 }, { ...line, key: "gone" }] }, bodies }), [
    { values: { kind: "minion" }, count: 2, mob: false },
    { values: { kind: "minion" }, count: 5, mob: true },
    { values: { kind: "minion" }, count: 5, mob: true },
  ]);
});

test("the budget counts the opposition only: an ally on the party side is left out (house decision #228)", () => {
  const combatant = (actorId: string, side: string) => ({ actorId, side });
  const encounter = {
    combatants: [combatant("foe", "raiders"), combatant("ally", "wardens"), combatant("hero", "wardens")],
  } as unknown as Encounter;
  const actors = [
    { id: "foe", kind: "creature", fields: { kind: "brute" } },
    { id: "ally", kind: "creature", fields: { kind: "minion" } },
    { id: "hero", kind: "pc", fields: {} },
  ] as unknown as Actor[];
  assert.deepEqual(fightPicks({ ruleset, encounter, actors }), [{ values: { kind: "brute" }, count: 1, mob: false }]);
  // Under any other order, or with no ruleset, the party side is `party`.
  const ranked = { combatants: [combatant("foe", "foe"), combatant("ally", "party")] } as unknown as Encounter;
  assert.deepEqual(fightPicks({ ruleset: null, encounter: ranked, actors }), [
    { values: { kind: "brute" }, count: 1, mob: false },
  ]);
});

test("a stat block shows what its creature has when placed, at the campaign's tier (house decision #243)", () => {
  const adjust = [
    { entities: ["creature"], when: "has(grudge)", add: { grudge: "2 * campaign.peril" }, cite: "Sample p.1" },
    { entities: ["creature"], add: { grudge: "100 * party.seated + 100" }, cite: "Sample p.1" },
    { option: "scaled", entities: ["creature"], add: { grudge: "50" }, cite: "Sample p.1" },
  ];
  const rules = { ...ruleset, spawn: { ...ruleset.spawn, adjust } } as Ruleset;
  const shown = (over: object) =>
    placedBody({
      ruleset: rules,
      type: "creature",
      body: { grudge: 3, kind: "brute" },
      campaign: { peril: 2 },
      ...over,
    });
  assert.deepEqual(shown({}), { grudge: 7, kind: "brute" }, "the party's count and a chosen option are left out");
  assert.deepEqual(shown({ body: { kind: "brute" } }), { kind: "brute" }, "a number it does not have stays absent");
  assert.equal(shown({ campaign: undefined }).grudge, 3);
  assert.equal(shown({ ruleset: null }).grudge, 3);
  assert.equal(shown({ type: "character" }).grudge, 3);
});
