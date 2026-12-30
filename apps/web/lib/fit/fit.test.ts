import assert from "node:assert/strict";
import { test } from "node:test";

import { FIT_MAX, FIT_MIN, fitScale } from "./fit.ts";

test("what has room to spare takes the largest step", () => {
  assert.equal(
    fitScale(() => true),
    FIT_MAX / 100,
  );
});

test("what does not fit takes the largest step that does", () => {
  assert.equal(
    fitScale((s) => s * 1200 <= 1000),
    0.8,
  );
});

test("what never fits is left at the smallest step, tried last", () => {
  const tried: number[] = [];
  const scale = fitScale((s) => {
    tried.push(s);
    return false;
  });
  assert.equal(scale, FIT_MIN / 100);
  assert.equal(tried.at(-1), scale);
});
