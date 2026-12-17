import assert from "node:assert/strict";
import { test } from "node:test";

import { Ruleset } from "@inconsistable/rules-engine";

import { SAMPLE_LEDGER_RULESET } from "../../../../packages/rules-engine/src/fixtures/sample-ledger-ruleset.ts";
import { SAMPLE_D20 } from "../../../../packages/rules-engine/src/fixtures/sample-d20.ts";

import { clampCount, creatureTypes } from "./creatures.ts";

test("creatures are the actor types the builder does not build", () => {
  assert.deepEqual(creatureTypes(Ruleset.parse(SAMPLE_D20)), ["creature"]);
});

test("the character the ledger builder makes is no creature", () => {
  const ruleset = Ruleset.parse({ ...SAMPLE_LEDGER_RULESET, creation: [] });
  assert.ok(ruleset.build !== undefined);
  assert.ok(!creatureTypes(ruleset).includes(ruleset.build.actor));
});

test("the count stays between 1 and 50", () => {
  assert.deepEqual([0, 1, 7, 21, 50, 51].map(clampCount), [1, 1, 7, 21, 50, 50]);
});
