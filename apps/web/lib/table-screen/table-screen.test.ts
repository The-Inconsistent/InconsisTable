import assert from "node:assert/strict";
import { test } from "node:test";

import type { Actor, Encounter } from "@inconsistable/core-schema";
import { Ruleset } from "@inconsistable/rules-engine";

import { SAMPLE_D20, SAMPLE_D20_0_1_11 } from "../../../../packages/rules-engine/src/fixtures/sample-d20.ts";
import { screenCardsOf, shortName, TURN_NAME, turnOf } from "./table-screen.ts";

const actor = (id: string, kind: Actor["kind"], entity: string) =>
  ({ id, kind, entity, name: id, fields: {}, resources: {}, derived: {}, conditions: [] }) as unknown as Actor;
const ash = { ...actor("ash", "pc", "character"), resources: { hp: 6 } };
// "new" has nothing of what the layout names yet: the screen lists its name instead.
const actors = [ash, actor("new", "pc", "character"), actor("wolf", "creature", "creature")];

test("the screen draws a card per party character from the screen layout, and none for a creature or an empty one", () => {
  // The sample lays out no creature row, so this one adds a shared row, which every actor takes.
  const layout = SAMPLE_D20.layout ?? {};
  const ruleset = Ruleset.parse({
    ...SAMPLE_D20,
    layout: { ...layout, sheet: { ...layout.sheet!, screen: [{ widget: "track", bind: { value: "res.hp" } }] } },
  });
  assert.deepEqual(
    screenCardsOf({ ruleset, state: { actors } }).map((c) => c.actor.id),
    ["ash"],
  );
});

test("a ruleset without a screen layout draws no card", () => {
  assert.deepEqual(screenCardsOf({ ruleset: Ruleset.parse(SAMPLE_D20_0_1_11), state: { actors } }), []);
  assert.deepEqual(screenCardsOf({ ruleset: null, state: { actors } }), []);
});

const fight = (e: Partial<Encounter>) =>
  ({ round: 2, currentId: null, combatants: [{ id: "c1", name: "Mira" }], ...e }) as unknown as Encounter;

test("the TV's turn line says who acts, that someone unseen does, or nothing when nobody has the turn", () => {
  assert.deepEqual(turnOf({ encounter: fight({ currentId: "c1" }) }), { key: "acting", name: "Mira" });
  assert.deepEqual(turnOf({ encounter: fight({ unseen: true }) }), { key: "unseen" });
  assert.equal(turnOf({ encounter: fight({}) }), null);
});

test("the TV's turn line of a sides fight is the order's own: set up, a side to pick, the round complete", () => {
  assert.deepEqual(turnOf({ encounter: fight({ begun: false }) }), { key: "setup" });
  assert.deepEqual(turnOf({ encounter: fight({ begun: true, sideUp: "raiders" }) }), { key: "pick", side: "raiders" });
  assert.deepEqual(turnOf({ encounter: fight({ begun: true, sideUp: null }) }), { key: "complete", round: 2 });
});

test("a name too long for the TV's turn line is cut, so the line still says what it is doing", () => {
  assert.equal(shortName("Mira"), "Mira");
  assert.equal(shortName("a".repeat(TURN_NAME)), "a".repeat(TURN_NAME));
  assert.equal(shortName("Đ".repeat(100)), `${"Đ".repeat(TURN_NAME - 1)}…`);
});
