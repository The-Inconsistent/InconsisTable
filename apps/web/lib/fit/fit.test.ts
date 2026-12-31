import assert from "node:assert/strict";
import { test } from "node:test";

import { FIT_MAX, FIT_MIN, FIT_TOP, largestFit, scaleAt } from "./fit.ts";

const search = ({ limit, hint }: { limit: number; hint?: number }) => {
  const asked: number[] = [];
  const found = largestFit({
    lo: 0,
    hi: 23,
    hint,
    ok: (n) => {
      asked.push(n);
      return n <= limit;
    },
  });
  return { found, asked };
};

test("the scales run from the smallest to the largest", () => {
  assert.equal(scaleAt(0), FIT_MIN / 100);
  assert.equal(scaleAt(FIT_TOP), FIT_MAX / 100);
});

test("the largest that holds is found, whatever the hint, and null when none does", () => {
  for (let limit = -1; limit <= 24; limit++) {
    const want = limit < 0 ? null : Math.min(limit, 23);
    for (const hint of [undefined, 0, 7, 23]) assert.equal(search({ limit, hint }).found, want, `${limit} ${hint}`);
  }
});

test("it searches by halves", () => {
  for (let limit = 0; limit <= 23; limit++) assert.ok(search({ limit }).asked.length <= 5);
});

test("a hint that is still the answer is measured twice", () => {
  assert.deepEqual(search({ limit: 15, hint: 15 }).asked, [15, 16]);
  assert.deepEqual(search({ limit: 23, hint: 23 }).asked, [23]);
});
