import assert from "node:assert/strict";
import { test } from "node:test";

import type { LiveState, TestCall, TestDef } from "@inconsistable/core-schema";
import { localize, Words, type Ruleset } from "@inconsistable/rules-engine";

import { localizeTests } from "./localize-state.ts";
import { askedInputs } from "./test-inputs.ts";

const w = (en: string, vi: string) => new Words({ en, vi });

// A synthetic ruleset written in two languages, read in one, as the page holds it.
const doc = {
  resources: [{ id: "luck", label: w("Luck", "May mắn") }],
  tests: {
    check: {
      kind: "poolSuccesses",
      label: w("Check", "Kiểm tra"),
      inputLabels: { dc: w("Difficulty", "Độ khó") },
      inputOptionLabels: { who: { a: w("Ann", "Anh") } },
      marks: { rushed: { label: w("Rushed", "Vội") } },
      choices: { push: { label: w("Push", "Cố") } },
      special: { label: w("Wild die", "Xúc xắc hoang"), count: 1, flags: {} },
      offers: [{ id: "spend", label: w("Spend luck", "Tiêu may mắn"), changes: [{ resource: "luck", by: "1" }] }],
    },
    story: { kind: "reported", outcomes: [{ id: "win", label: w("Win", "Thắng") }] },
  },
};
const vi = localize(doc, { lang: "vi", fallback: "en" }) as unknown as Ruleset;

const def = (over: Partial<TestDef>): TestDef => ({
  id: "check",
  dice: "d6 pool",
  advantage: false,
  pool: null,
  outcomes: null,
  inputs: [],
  ...over,
});
const call = (over: Record<string, unknown>): TestCall =>
  ({ id: "c1", testId: "check", pool: null, outcomes: null, targets: [], ...over }) as unknown as TestCall;
const live = (over: Partial<LiveState>) => ({ testDefs: [], tests: [], pools: [], ...over }) as unknown as LiveState;

test("a Vietnamese reader gets the ruleset's words for every kind the server worded once", () => {
  const pool = { die: 6, bands: [], shift: null, special: { label: "Wild die", count: 1 } };
  const out = localizeTests({
    ruleset: vi,
    state: live({
      pools: [{ id: "luck", label: "Luck" }] as LiveState["pools"],
      testDefs: [
        def({
          label: "Check",
          inputLabels: { dc: "Difficulty" },
          inputOptionLabels: { who: { a: "Ann" } },
          marks: [{ id: "rushed", label: "Rushed" }],
          pool,
        }),
        def({ id: "story", outcomes: [{ id: "win", label: "Win" }] }),
      ],
      tests: [
        call({
          pool,
          choices: [{ id: "push", label: "Push" }],
          targets: [
            {
              actorId: "x",
              offers: [
                {
                  id: "spend",
                  label: "Spend luck",
                  applied: false,
                  changes: [{ resource: "luck", label: "Luck", by: 1 }],
                },
              ],
            },
          ],
        }),
        call({ testId: "story", outcomes: [{ id: "win", label: "Win" }] }),
      ],
    }),
  });
  const [check, story] = out.testDefs;
  assert.equal(check?.label, "Kiểm tra");
  assert.deepEqual(check?.inputLabels, { dc: "Độ khó" });
  assert.deepEqual(check?.inputOptionLabels, { who: { a: "Anh" } });
  assert.deepEqual(check?.marks, [{ id: "rushed", label: "Vội" }]);
  assert.equal(check?.pool?.special?.label, "Xúc xắc hoang");
  assert.equal(story?.outcomes?.[0]?.label, "Thắng");
  assert.equal(out.pools[0]?.label, "May mắn");
  const [c, s] = out.tests;
  assert.equal(c?.pool?.special?.label, "Xúc xắc hoang");
  assert.equal(c?.choices?.[0]?.label, "Cố");
  assert.equal(c?.targets[0]?.offers?.[0]?.label, "Tiêu may mắn");
  assert.equal(c?.targets[0]?.offers?.[0]?.changes[0]?.label, "May mắn");
  assert.equal(s?.outcomes?.[0]?.label, "Thắng");
});

test("what the ruleset does not have keeps the server's word, and a grant offer is left alone", () => {
  const grant = { id: "acquire", label: "Rusty sword", applied: false, changes: [] };
  const state = live({
    testDefs: [def({ id: "gone", label: "Gone", marks: [{ id: "m", label: "Mark" }] })],
    tests: [
      call({ testId: "gone", outcomes: [{ id: "o", label: "Out" }] }),
      call({ targets: [{ actorId: "x", offers: [grant, { ...grant, id: "other", label: "Other" }] }] }),
    ],
  });
  const out = localizeTests({ ruleset: vi, state });
  assert.equal(out.testDefs[0]?.label, "Gone");
  assert.equal(out.tests[0]?.outcomes?.[0]?.label, "Out");
  assert.deepEqual(
    out.tests[1]?.targets[0]?.offers?.map((o) => o.label),
    ["Rusty sword", "Other"],
  );
  assert.equal(localizeTests({ ruleset: null, state }), state);
  assert.equal(localizeTests({ ruleset: vi, state: null }), null);
});

test("a prepared line's blanks are asked for by the Test's input labels, an unlabelled one by its id", () => {
  const missing = [
    { id: "dc", type: "int" },
    { id: "bonus", type: "int" },
  ];
  assert.equal(askedInputs({ def: def({ inputLabels: { dc: "Độ khó" } }), missing }), "Độ khó, bonus");
  assert.equal(askedInputs({ def: undefined, missing }), "dc, bonus");
});
