import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { limitCodePoints } from "./code-points.ts";

describe("limitCodePoints", () => {
  // Typing or pasting at the end: the caret is at the end of `after`.
  const typed = (before: string, after: string, max = 4) =>
    limitCodePoints({ before, after, caret: after.length, max }).value;

  test("an emoji counts as one character", () => {
    assert.equal(typed("🐉🐉🐉", "🐉🐉🐉🐉"), "🐉🐉🐉🐉");
    assert.equal(typed("🐉🐉🐉🐉", "🐉🐉🐉🐉🐉"), "🐉🐉🐉🐉");
  });

  test("plain and Vietnamese text stop at the limit", () => {
    assert.equal(typed("abcd", "abcde"), "abcd");
    assert.equal(typed("Nguy", "Nguyễ"), "Nguy");
    assert.equal(typed("Ngu", "Nguễ"), "Nguễ");
  });

  test("a paste is cut to what fits, never through an emoji", () => {
    assert.equal(typed("ab", "ab🐉🐉🐉"), "ab🐉🐉");
  });

  test("typing in the middle of a full box keeps the end, and the caret stays put", () => {
    assert.deepEqual(limitCodePoints({ before: "abcd", after: "ab🐉cd", caret: 4, max: 4 }), {
      value: "abcd",
      caret: 2,
    });
  });

  test("a value already over the limit can shrink but not grow", () => {
    assert.equal(typed("abcdef", "abcde"), "abcde");
    assert.equal(typed("abcdef", "abcdefg"), "abcdef");
  });
});

describe("limitCodePoints and characters made of several code points", () => {
  const typed = (before: string, after: string, max = 4) =>
    limitCodePoints({ before, after, caret: after.length, max }).value;

  test("a flag or a family that does not fit is left out whole", () => {
    assert.equal(typed("abc", "abc🇻🇳"), "abc");
    assert.equal(typed("ab", "ab👨‍👩‍👧"), "ab");
    assert.equal(typed("a", "a🇻🇳🇺🇸"), "a🇻🇳");
  });

  test("a mark typed after a letter never takes the letter that was there", () => {
    assert.equal(typed("abca", "abca\u0301"), "abca");
  });
});
