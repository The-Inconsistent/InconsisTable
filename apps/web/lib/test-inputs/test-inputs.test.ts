import assert from "node:assert/strict";
import { test } from "node:test";

import type { TestDef } from "@inconsistable/core-schema";
import { compileRuleset, Ruleset } from "@inconsistable/rules-engine";
import { SAMPLE_D20 } from "../../../../packages/rules-engine/src/fixtures/sample-d20.ts";

import {
  callWords,
  calledWords,
  draftOf,
  missingInputs,
  offersLeft,
  startDraft,
  testWords,
  toInputs,
} from "./test-inputs.ts";

// The invented d20 fixture's `check` as the GM's state carries it: a choice of ability and a whole-number target.
const rules = Ruleset.parse(SAMPLE_D20);
const declared = rules.tests["check"]!;
const check: TestDef = {
  id: "check",
  dice: "1d20",
  advantage: true,
  pool: null,
  outcomes: null,
  inputs: Object.entries(declared.inputs).map(([id, type]) => ({
    id,
    type,
    ...(declared.inputOptions[id] ? { options: declared.inputOptions[id] } : {}),
  })),
};
// The same Test with an optional switch, as a ruleset may declare one.
const withSwitch: TestDef = { ...check, inputs: [...check.inputs, { id: "pushed", type: "bool" }] };

test("the fixture compiles, so the Test above is the one the room serves", () => {
  assert.ok(compileRuleset(rules).ok);
  assert.deepEqual(
    check.inputs.map((i) => i.id),
    ["ability", "dc"],
  );
});

test("a line with every input leaves nothing to fill in", () => {
  assert.deepEqual(missingInputs({ def: check, inputs: { ability: "dex", dc: 14 } }), []);
});

test("a line missing its target asks for it, and only for it", () => {
  assert.deepEqual(
    missingInputs({ def: check, inputs: { ability: "dex" } }).map((i) => i.id),
    ["dc"],
  );
  // A choice the Test no longer offers counts as missing too.
  assert.deepEqual(
    missingInputs({ def: check, inputs: { ability: "luck", dc: 3 } }).map((i) => i.id),
    ["ability"],
  );
});

test("a switch left out is off, never missing, and is sent as off", () => {
  assert.deepEqual(missingInputs({ def: withSwitch, inputs: { ability: "str", dc: 10 } }), []);
  assert.deepEqual(toInputs({ def: withSwitch, draft: draftOf({ ability: "str", dc: 10 }) }), {
    ok: true,
    inputs: { ability: "str", dc: 10, pushed: false },
  });
});

test("a mark is sent only when it is on (house decision #80)", () => {
  const marked: TestDef = { ...check, marks: [{ id: "dread", label: "Dread" }] };
  assert.deepEqual(toInputs({ def: marked, draft: { ability: "str", dc: "10", dread: true } }), {
    ok: true,
    inputs: { ability: "str", dc: 10, dread: true },
  });
  assert.deepEqual(toInputs({ def: marked, draft: { ability: "str", dc: "10", dread: false } }), {
    ok: true,
    inputs: { ability: "str", dc: 10 },
  });
});

test("the call form starts on each picker's first option and the ruleset's numbers (house decision #236)", () => {
  assert.deepEqual(startDraft(withSwitch), { ability: "str" });
  const start = startDraft({ ...check, inputDefaults: { dc: 0 } });
  assert.deepEqual(toInputs({ def: check, draft: start }), { ok: true, inputs: { ability: "str", dc: 0 } });
});

test("the call form's reading: a whole number, a filled text, extras dropped", () => {
  assert.deepEqual(toInputs({ def: check, draft: { ability: "dex", dc: "1.5" } }), {
    ok: false,
    problem: "wholeNumber",
    id: "dc",
  });
  assert.deepEqual(toInputs({ def: check, draft: { ability: " ", dc: "3" } }), {
    ok: false,
    problem: "fillIn",
    id: "ability",
  });
  assert.deepEqual(toInputs({ def: check, draft: { ability: "wis", dc: "12", gone: "x" } }), {
    ok: true,
    inputs: { ability: "wis", dc: 12 },
  });
});

// The fixture's own words, as the GM's state carries them (house decision #77).
const worded: TestDef = {
  ...check,
  ...(declared.label ? { label: declared.label } : {}),
  ...(declared.inputLabels ? { inputLabels: declared.inputLabels } : {}),
  ...(declared.inputOptionLabels ? { inputOptionLabels: declared.inputOptionLabels } : {}),
};

test("a Test with every word reads as its label, its inputs' labels and its options' labels", () => {
  const w = testWords(worded);
  assert.equal(w.test, "Ability check");
  assert.equal(w.input("ability"), "Ability");
  assert.equal(w.input("dc"), "DC");
  assert.equal(w.value("ability", "dex"), "Dexterity");
  assert.equal(w.value("dc", 14), "14");
});

test("a Test with some words falls back, word by word, to the id or the value", () => {
  const w = testWords({ id: "check", inputLabels: { dc: "DC" }, inputOptionLabels: { ability: { str: "Strength" } } });
  assert.equal(w.test, "check");
  assert.equal(w.input("dc"), "DC");
  assert.equal(w.input("ability"), "ability");
  assert.equal(w.value("ability", "str"), "Strength");
  assert.equal(w.value("ability", "wis"), "wis");
  assert.equal(w.value("pushed", true), "true");
});

test("a Test with no words, or one the room no longer has, reads as its ids", () => {
  for (const w of [testWords(check), testWords({ id: "check" })]) {
    assert.equal(w.test, "check");
    assert.equal(w.input("ability"), "ability");
    assert.equal(w.value("ability", "dex"), "dex");
  }
});

test("a phone names a called Test by its word, what it is of and the marks set on it; never by an id", () => {
  const worded = Ruleset.parse({
    ...SAMPLE_D20,
    tests: {
      check: {
        ...SAMPLE_D20.tests!["check"]!,
        label: "Ability Test",
        inputOptionLabels: { ability: { dex: "Dexterity" } },
        marks: { dread: { label: "Dread", cite: "Sample p.21" } },
      },
    },
  }).tests["check"]!;
  const words = (inputs: Parameters<typeof calledWords>[0]["inputs"]) => calledWords({ test: worded, inputs });
  assert.deepEqual(words({ ability: "dex", dc: 14, dread: true }), {
    title: "Ability Test: Dexterity",
    marks: ["Dread"],
  });
  // A mark that is off, an option with no word, and an input the seat was not sent say nothing.
  assert.deepEqual(words({ ability: "str", dread: false }), { title: "Ability Test", marks: [] });
  assert.deepEqual(words({}), { title: "Ability Test", marks: [] });
  // No word of the ruleset's, or no such Test: nothing to show.
  const { label: _, ...bare } = worded;
  assert.deepEqual(calledWords({ test: bare, inputs: { ability: "dex" } }), { title: null, marks: [] });
  assert.deepEqual(calledWords({ test: undefined, inputs: {} }), { title: null, marks: [] });
});

test("a called Test names what it is of, and says no number twice (house decision #258)", () => {
  const def: TestDef = {
    ...withSwitch,
    label: "Ability check",
    inputs: [...withSwitch.inputs, { id: "bonus", type: "int" }, { id: "why", type: "text" }],
    inputLabels: { dc: "DC", bonus: "Bonus", why: "For", pushed: "Pushed" },
    inputOptionLabels: { ability: { str: "Strength" } },
    inputDefaults: { bonus: 0 },
    marks: [{ id: "hurt", label: "Hurt" }],
  };
  const inputs = { ability: "str", dc: 14, bonus: 0, why: "the door", pushed: false, hurt: true };
  // The hidden number is on each taker's line; a bonus at its start and a switch that is off are the usual.
  assert.deepEqual(callWords({ call: { testId: "check", inputs, secretInputs: ["dc"] }, def }), {
    title: "Ability check: Strength",
    details: ["For the door", "Hurt"],
  });
  assert.deepEqual(
    callWords({ call: { testId: "check", inputs: { dc: 14, bonus: 2, pushed: true }, secretInputs: [] }, def }),
    { title: "Ability check", details: ["DC 14", "Bonus 2", "Pushed"] },
  );
  // A Test the room no longer has keeps its id.
  assert.deepEqual(callWords({ call: { testId: "gone", inputs: { dc: 3 }, secretInputs: [] }, def: undefined }), {
    title: "gone",
    details: ["dc 3"],
  });
});

test("what is left to apply counts the offers of every taker that nobody applied", () => {
  const offer = (applied: boolean) => ({ id: "menace", label: "Menace", changes: [], applied });
  const call = { targets: [{ offers: [offer(true), offer(false)] }, {}, { offers: [offer(false)] }] };
  assert.equal(offersLeft([call, { targets: [{ offers: [offer(true)] }] }]), 2);
  assert.equal(offersLeft([]), 0);
});
