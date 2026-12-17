import assert from "node:assert/strict";
import { test } from "node:test";

import { joinLine, linesOf, splitLine } from "./creature-lines.ts";

test("an item is its first line and what is under it", () => {
  assert.deepEqual(splitLine("Roar\nAll step back.\n\nOnce a fight."), {
    name: "Roar",
    text: "All step back.\n\nOnce a fight.",
  });
  assert.deepEqual(splitLine("Action: Frenzy"), { name: "Action: Frenzy", text: "" });
});

test("an item is stored as it was read, and a name alone has no second line", () => {
  for (const item of ["Action: Frenzy", "Roar\nAll step back.\n\nOnce a fight."])
    assert.equal(joinLine(splitLine(item)), item);
  assert.equal(joinLine({ name: " Roar ", text: "  \n" }), "Roar");
});

test("a value that is no list, or an empty item, gives no line", () => {
  assert.deepEqual(linesOf(undefined), []);
  assert.deepEqual(linesOf("Roar"), []);
  assert.deepEqual(linesOf(["", "Roar"]), [{ name: "Roar", text: "" }]);
});
