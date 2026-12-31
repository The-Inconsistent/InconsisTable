import assert from "node:assert/strict";
import { test } from "node:test";

import type { Actor } from "@inconsistable/core-schema";
import { Ruleset } from "@inconsistable/rules-engine";

import { SAMPLE_SKIRMISH } from "../../../../packages/rules-engine/src/fixtures/sample-skirmish.ts";
import { rowShortcutsOf } from "./row-shortcuts.ts";

const ruleset = Ruleset.parse(SAMPLE_SKIRMISH);

test("the tracker row's tag and stepper come from the layout's trackerRow paths (house decision #92)", () => {
  const actor = (fields: object, resources: object) => ({ entity: "creature", fields, resources }) as unknown as Actor;
  assert.deepEqual(rowShortcutsOf({ ruleset, actor: actor({ kind: "brute" }, { spite: 3 }) }), {
    tags: [{ field: "kind", label: "Brute", note: "Shrugs off staggering" }],
    steppers: [{ resource: "spite", label: "Spite", value: 3 }],
    values: [],
  });
  // What the seat was not sent, or an actor of a type with its own layout, has none.
  assert.deepEqual(rowShortcutsOf({ ruleset, actor: actor({}, {}) }), { tags: [], steppers: [], values: [] });
  assert.deepEqual(rowShortcutsOf({ ruleset, actor: { ...actor({ kind: "brute" }, {}), entity: "character" } }), {
    tags: [],
    steppers: [],
    values: [],
  });
  assert.deepEqual(rowShortcutsOf({ ruleset: null, actor: actor({ kind: "brute" }, {}) }), {
    tags: [],
    steppers: [],
    values: [],
  });
});

test("a derived number the layout names is a column of the fight's table, when the seat was sent it", () => {
  const wide = structuredClone(ruleset);
  const guard = { id: "guard", label: "Guard", formula: "1", cite: "Sample p.1" };
  wide.entities.find((e) => e.id === "creature")!.derived.push(guard as never);
  (wide.layout.creature ?? wide.layout.sheet)!.trackerRow = ["derived.guard", "derived.unknown"];
  const actor = (derived: object) => ({ entity: "creature", fields: {}, resources: {}, derived }) as unknown as Actor;
  assert.deepEqual(rowShortcutsOf({ ruleset: wide, actor: actor({ guard: 4, unknown: 2 }) }).values, [
    { id: "guard", label: "Guard", value: 4 },
  ]);
  assert.deepEqual(rowShortcutsOf({ ruleset: wide, actor: actor({}) }).values, []);
});
