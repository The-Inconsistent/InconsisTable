import assert from "node:assert/strict";
import { test } from "node:test";

import type { Actor, CodexEntry, Combatant, Encounter } from "@inconsistable/core-schema";

import type { Ruleset } from "@inconsistable/rules-engine";

import type { RulesEntry } from "@/lib/library/library";

import {
  allyLine,
  followersOf,
  followerUrl,
  followsLine,
  isMine,
  phoneRow,
  readFollower,
  runsOf,
  meansUrls,
} from "./runs.ts";

const cb = (id: string, over: Partial<Combatant> = {}): Combatant => ({
  id,
  actorId: `a-${id}`,
  name: id.toUpperCase(),
  side: "party",
  ord: 0,
  initiative: null,
  visibility: "full",
  keep: false,
  hp: null,
  bar: null,
  states: [],
  members: null,
  conditions: [],
  controllerId: null,
  ...over,
});
const actor = (id: string, kind: Actor["kind"], name = id) => ({ id, kind, name }) as Actor;
const actors = [actor("a-hero", "pc", "Hero"), actor("a-pal", "pc", "Pal"), actor("a-wolf", "creature")];
const fight = (combatants: Combatant[]) => ({ combatants }) as Encounter;

test("the seat runs the allies whose runner is one of its characters, and takes their turn as its own", () => {
  const wolf = cb("wolf", { controllerId: "a-hero" });
  const hound = cb("hound", { controllerId: "a-pal" });
  const e = fight([cb("hero"), wolf, hound, cb("orc", { side: "foe" })]);
  assert.deepEqual(
    runsOf({ encounter: e, held: ["a-hero"] }).map((c) => c.id),
    ["wolf"],
  );
  assert.deepEqual(runsOf({ encounter: null, held: ["a-hero"] }), []);
  assert.equal(isMine({ combatant: wolf, held: ["a-hero"] }), true);
  assert.equal(isMine({ combatant: cb("hero"), held: ["a-hero"] }), true);
  assert.equal(isMine({ combatant: hound, held: ["a-hero"] }), false);
});

test("an ally's row says who runs it; a row that is not an ally says nothing", () => {
  const line = (c: Combatant) => allyLine({ combatant: c, party: "party", actors, held: ["a-hero"] });
  assert.deepEqual(line(cb("wolf", { controllerId: "a-hero" })), { by: "you" });
  assert.deepEqual(line(cb("wolf")), { by: "gm" });
  assert.deepEqual(line(cb("wolf", { controllerId: "a-pal" })), { by: "other", name: "Pal" });
  // A character on the party side, a creature on another side, or a row whose actor the seat was not sent.
  assert.equal(line(cb("hero")), null);
  assert.equal(line(cb("wolf", { side: "foe" })), null);
  assert.equal(line(cb("ghost")), null);
  // A sides order that marks no party side has no ally.
  assert.equal(allyLine({ combatant: cb("wolf"), party: null, actors, held: [] }), null);
});

test("a phone's row is its own, a foe's, one with a card when shown in full, or plain", () => {
  const hero = cb("hero");
  const wolf = cb("wolf", { controllerId: "a-hero" });
  const pal = cb("pal");
  const bear = cb("bear", { visibility: "bar" });
  const orc = cb("orc", { side: "foe", visibility: "hidden" });
  const all = [hero, wolf, pal, bear, orc];
  const row = (c: Combatant, { held = ["a-hero"], runs = ["a-wolf"], ally = false, sent = true } = {}) =>
    phoneRow({ combatant: c, combatants: all, held, runs, ally, sent });
  assert.equal(row(hero), "own");
  // An ally the seat runs, a friend's character: shown in full, so a card.
  assert.equal(row(wolf, { ally: true }), "card");
  assert.equal(row(pal), "card");
  // On its side, one cut to a bar or whose actor the seat was not sent opens nothing; a foe opens a card, numbers or
  // not (house decision #117).
  assert.equal(row(bear), "plain");
  assert.equal(row(pal, { sent: false }), "plain");
  assert.equal(row(orc, { sent: false }), "foe");
  // A seat whose character does not fight, but runs an ally: the ally's side is its side.
  assert.equal(row(pal, { held: ["a-away"], runs: ["a-wolf"] }), "card");
  assert.equal(row(orc, { held: ["a-away"], runs: ["a-wolf"] }), "foe");
  // Nothing of its own fights: every row it does not hold is a foe's, but never an ally's.
  assert.equal(row(pal, { held: ["a-away"], runs: [] }), "foe");
  assert.equal(row(wolf, { held: ["a-away"], runs: [], ally: true }), "card");
});

test("the seat's followers are the entries following one of its characters, by title", () => {
  const entry = (id: string, title: string, followsId: string | null) => ({ id, title, followsId }) as CodexEntry;
  const entries = [
    entry("1", "Zed", "a-hero"),
    entry("2", "Ann", "a-hero"),
    entry("3", "Bo", "a-pal"),
    entry("4", "Cy", null),
  ];
  assert.deepEqual(
    followersOf({ entries, held: ["a-hero"] }).map((e) => e.id),
    ["2", "1"],
  );
  assert.equal(followerUrl({ campaignId: "c 1", entryId: "e-1" }), "/api/campaigns/c%201/rules?follower=e-1");
});

test("a followed entry names its character, with the kind's word when the seat's manifest carries it", () => {
  const entry = { kind: "npc", followsId: "a-hero" } as CodexEntry;
  const worded = { codex: { kinds: { npc: { fields: {}, follow: { label: "Serves" } } } } } as unknown as Ruleset;
  assert.deepEqual(followsLine({ entry, ruleset: null, actors }), { label: null, name: "Hero" });
  assert.deepEqual(followsLine({ entry, ruleset: worded, actors }), { label: "Serves", name: "Hero" });
  assert.equal(followsLine({ entry: { ...entry, followsId: null }, ruleset: worded, actors }), null);
});

test("a follower's stat block is the one entry the route answers; nothing when it refuses or answers nothing", async () => {
  const block = { key: "wolf", name: "Wolf" } as RulesEntry;
  assert.equal(await readFollower({ url: "/a", read: async () => [block] }), block);
  assert.equal(await readFollower({ url: "/b", read: async () => [] }), null);
  const refused = async (): Promise<RulesEntry[]> => {
    throw new Error("refused");
  };
  assert.equal(await readFollower({ url: "/c", read: refused }), null);
  // Read once per URL.
  assert.equal(await readFollower({ url: "/a", read: async () => [] }), block);
});

test("an ally's means are asked for as any seat and by the ally", () => {
  const url = "/api/campaigns/c/rules?type=gear&limit=5";
  assert.deepEqual(meansUrls({ campaignId: "c", type: "gear", limit: 5 }), [url]);
  assert.deepEqual(meansUrls({ campaignId: "c", type: "gear", limit: 5, allyId: "a" }), [url, `${url}&ally=a`]);
});
