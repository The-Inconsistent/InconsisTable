import assert from "node:assert/strict";
import { test } from "node:test";

import { undoTarget, wordParams, type UndoLookup } from "./undo-target.ts";

const lookup = {
  names: new Map([["a1", { name: "Mira" }]]),
  ruleset: {
    resources: [
      { id: "hp", label: "Vigour" },
      { id: "momentum", label: "Momentum" },
    ],
    conditions: [{ id: "dazed", label: "Dazed" }],
    entities: [{ fields: { might: { label: "Might" } } }],
  },
} as unknown as UndoLookup;

test("a resource, a field and a condition read as the actor's labelled value", () => {
  const named = (label: string) => ({ id: "named", values: { name: "Mira", label } });
  assert.deepEqual(undoTarget({ what: "resource", key: "hp", actorId: "a1" }, lookup), named("Vigour"));
  assert.deepEqual(undoTarget({ what: "field", key: "might", actorId: "a1" }, lookup), named("Might"));
  assert.deepEqual(undoTarget({ what: "condition", key: "dazed", actorId: "a1" }, lookup), named("Dazed"));
});

test("a pool is its label alone", () => {
  assert.deepEqual(undoTarget({ what: "pool", key: "momentum" }, lookup), {
    id: "pool",
    values: { label: "Momentum" },
  });
});

test("an item, an award and a build name the actor, or go plain without one", () => {
  assert.deepEqual(undoTarget({ what: "item", actorId: "a1" }, lookup), { id: "item", values: { name: "Mira" } });
  assert.deepEqual(undoTarget({ what: "award", actorId: "a1" }, lookup), { id: "award", values: { name: "Mira" } });
  assert.deepEqual(undoTarget({ what: "build", actorId: "a1" }, lookup), { id: "build", values: { name: "Mira" } });
  assert.deepEqual(undoTarget({ what: "item", actorId: "gone" }, lookup), { id: "itemPlain", values: {} });
});

test("the kinds with no actor or key have words of their own", () => {
  for (const what of ["codexField", "follow", "runner", "clock", "turn", "test"])
    assert.deepEqual(undoTarget({ what }, lookup), { id: what, values: {} });
});

test("an actor no longer in the room, or a key the ruleset lacks, is a generic value, never the id", () => {
  const generic = { id: "aValue", values: {} };
  assert.deepEqual(undoTarget({ what: "resource", key: "hp", actorId: "gone" }, lookup), generic);
  assert.deepEqual(undoTarget({ what: "resource", key: "nope", actorId: "a1" }, lookup), generic);
  assert.deepEqual(undoTarget({ what: "pool", key: "nope" }, lookup), generic);
  assert.deepEqual(undoTarget({ what: "condition", key: "dazed", actorId: "a1" }, null), generic);
});

test("without `what` (an older api) there is nothing to word", () => {
  assert.equal(undoTarget({ target: "that clock" }, lookup), null);
});

test("a TURN BACK's reason is worded from the inner code and its params", () => {
  const params = wordParams({
    code: "turnBackRefused",
    params: { n: 2, count: 4, reason: "English", reasonCode: "undoGone", what: "pool", key: "momentum" },
    lookup,
    target: (w) => w.id,
    say: (r) => `${r.code}/${String(r.params.what)}/${String(r.params.key)}`,
  });
  assert.equal(params?.reason, "undoGone/pool/momentum");
  assert.equal(params?.n, 2);
});

test("a refusal that is not about a target keeps its params", () => {
  const params = { name: "Mira" };
  const say = () => "";
  assert.equal(wordParams({ code: "alreadyInFight", params, lookup, target: () => "", say }), params);
});
