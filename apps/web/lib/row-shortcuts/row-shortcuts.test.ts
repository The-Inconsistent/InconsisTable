import assert from "node:assert/strict";
import { test } from "node:test";

import type { Actor } from "@inconsistable/core-schema";
import { Ruleset } from "@inconsistable/rules-engine";

import { SAMPLE_HARM } from "../../../../packages/rules-engine/src/fixtures/sample-harm.ts";
import { SAMPLE_SKIRMISH } from "../../../../packages/rules-engine/src/fixtures/sample-skirmish.ts";
import { rowShortcutsOf } from "./row-shortcuts.ts";

const ruleset = Ruleset.parse(SAMPLE_SKIRMISH);

test("the tracker row's tag and stepper come from the layout's trackerRow paths (house decision #92)", () => {
  const actor = (fields: object, resources: object) => ({ entity: "creature", fields, resources }) as unknown as Actor;
  assert.deepEqual(rowShortcutsOf({ ruleset, actor: actor({ kind: "brute" }, { spite: 3 }) }), {
    tags: [{ field: "kind", label: "Brute", note: "Shrugs off staggering" }],
    steppers: [{ resource: "spite", label: "Spite", value: 3 }],
    numbers: [],
  });
  // What the seat was not sent, or an actor of a type with its own layout, has none.
  assert.deepEqual(rowShortcutsOf({ ruleset, actor: actor({}, {}) }), { tags: [], steppers: [], numbers: [] });
  assert.deepEqual(rowShortcutsOf({ ruleset, actor: { ...actor({ kind: "brute" }, {}), entity: "character" } }), {
    tags: [],
    steppers: [],
    numbers: [],
  });
  assert.deepEqual(rowShortcutsOf({ ruleset: null, actor: actor({ kind: "brute" }, {}) }), {
    tags: [],
    steppers: [],
    numbers: [],
  });
});

const rowed = (trackerRow: unknown[]) =>
  Ruleset.parse({ ...SAMPLE_HARM, layout: { sheet: { sections: [], trackerRow } } });
const held = (entity: string, resources: object) =>
  ({ entity, fields: { grit: 2 }, derived: { limit: 5, strainCap: 2 }, resources }) as unknown as Actor;
const LIMITS: Record<string, number> = { wounds: 5, strain: 2, resolve: 3, members: 8 };
const maxOf = (id: string) => LIMITS[id] ?? null;

test("a row shows the numbers its trackerRow names, harm as what is left (issue #403)", () => {
  const out = rowShortcutsOf({
    ruleset: rowed(["res.wounds", "strain", "derived.limit", "grit", "res.resolve"]),
    actor: held("hero", { wounds: 2, strain: 3, resolve: 1 }),
    maxOf,
  });
  assert.deepEqual(out.numbers, [
    { id: "wounds", label: "Wounds", value: 3, max: 5 },
    { id: "strain", label: "Strain", value: 0, max: 2 },
    { id: "limit", label: "Wound limit", value: 5, max: null },
    { id: "grit", label: "Grit", value: 2, max: null },
  ]);
  // Harm moves only through a hit, so it gets no stepper; a plain resource keeps its own.
  assert.deepEqual(out.steppers, [{ resource: "resolve", label: "Resolve", value: 1 }]);
});

test("a row draws a widget's numbers, and only what the seat holds", () => {
  const ruleset = rowed([
    { widget: "track", bind: { value: "res.wounds", max: "derived.limit" } },
    "derived.strainCap",
  ]);
  const numbersOf = (actor: Actor) => rowShortcutsOf({ ruleset, actor, maxOf }).numbers;
  assert.deepEqual(numbersOf(held("hero", { wounds: 1 })), [
    { id: "wounds", label: "Wounds", value: 4, max: 5 },
    { id: "strainCap", label: "Strain limit", value: 2, max: null },
  ]);
  assert.deepEqual(numbersOf({ ...held("hero", {}), derived: {} }), []);
});

test("a mob's row leaves its wounds to the count", () => {
  const out = rowShortcutsOf({
    ruleset: rowed(["res.wounds", "res.members"]),
    actor: held("swarm", { wounds: 0, members: 6 }),
    maxOf,
  });
  assert.deepEqual(out, {
    tags: [],
    steppers: [],
    numbers: [{ id: "members", label: "Members", value: 6, max: 8 }],
  });
});

test("harm with no limit known, or a limit of 0, is left off the row", () => {
  const ruleset = rowed(["res.wounds", "res.strain", "grit"]);
  const actor = held("hero", { wounds: 3, strain: 0 });
  const grit = { id: "grit", label: "Grit", value: 2, max: null };
  // A seat that is not sent a creature's limit (a room without a GM): the stored number would read as what is left.
  assert.deepEqual(rowShortcutsOf({ ruleset, actor, maxOf: () => null }).numbers, [grit]);
  // An actor with no strain track has a strain limit of 0.
  assert.deepEqual(rowShortcutsOf({ ruleset, actor, maxOf: (id) => (id === "strain" ? 0 : 4) }).numbers, [
    { id: "wounds", label: "Wounds", value: 1, max: 4 },
    grit,
  ]);
});

test("a number a row and a widget both name is read out once", () => {
  const ruleset = rowed(["grit", { widget: "frames", bind: { values: ["grit"] } }]);
  assert.deepEqual(rowShortcutsOf({ ruleset, actor: held("hero", {}) }).numbers, [
    { id: "grit", label: "Grit", value: 2, max: null },
  ]);
});
