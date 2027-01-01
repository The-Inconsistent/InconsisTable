import type { TestCall, TestDef, TestInputs, TestInputValue, TestTargetState } from "@inconsistable/core-schema";
import { ScalarType, type Ruleset } from "@inconsistable/rules-engine";

/** One input a Test declares: what the call form asks for. */
export type TestInput = TestDef["inputs"][number];

/** What a form holds for a Test's inputs while they are filled in: typed text, or a ticked switch. */
export type InputDraft = Record<string, string | boolean>;

/** The call as the API takes it, or which input can't be sent yet and why (the form words it). */
export type Filled = { ok: true; inputs: TestInputs } | { ok: false; problem: "wholeNumber" | "fillIn"; id: string };

type Read = { ok: true; value: string | number | boolean } | { ok: false; problem: "wholeNumber" | "fillIn" };

// One input as `test.call` takes it (the server's CheckInputs): a switch is always filled (off when left out), a number
// is a whole number, a text is not empty and, for a choice, one of its choices.
function readInput(input: TestInput, v: string | boolean | undefined): Read {
  const type = ScalarType.safeParse(input.type);
  if (type.success && type.data === "bool") return { ok: true, value: v === true };
  if (type.success && type.data === "int") {
    if (typeof v !== "string" || v.trim() === "" || !Number.isSafeInteger(Number(v)))
      return { ok: false, problem: "wholeNumber" };
    return { ok: true, value: Number(v) };
  }
  if (typeof v !== "string" || v.trim() === "") return { ok: false, problem: "fillIn" };
  if (input.options && !input.options.includes(v.trim())) return { ok: false, problem: "fillIn" };
  return { ok: true, value: v.trim() };
}

/**
 * What the call form holds before the GM touches it (house decision #236): every picker on its first option, in every
 * ruleset, and a whole number at the ruleset's default. A prepared line never starts so: its blank means "ask at send".
 */
export function startDraft(def: TestDef): InputDraft {
  const out: InputDraft = {};
  for (const { id, options } of def.inputs) {
    const start = options?.[0] ?? def.inputDefaults?.[id];
    if (start !== undefined) out[id] = String(start);
  }
  return out;
}

/** Every input the Test declares, read from the draft; the first one that can't be sent stops it. */
export function toInputs({ def, draft }: { def: TestDef; draft: InputDraft }): Filled {
  const out: TestInputs = {};
  for (const input of def.inputs) {
    const r = readInput(input, draft[input.id]);
    if (!r.ok) return { ok: false, problem: r.problem, id: input.id };
    out[input.id] = r.value;
  }
  // A mark is a switch the GM sets (house decision #80): sent only when on, as the server reads one left out as off.
  for (const mark of def.marks ?? []) if (draft[mark.id] === true) out[mark.id] = true;
  return { ok: true, inputs: out };
}

/** What the screens call a Test, one of its inputs, and a value given to an input. */
export type TestWords = {
  test: string;
  input: (id: string) => string;
  value: (input: string, value: TestInputValue) => string;
};

/**
 * The ruleset's words for a Test (house decision #77): its label, else its id; an input's label, else its id; a chosen
 * option's label, else the value as it is. A Test the room no longer has is worded by the id the caller keeps.
 */
export function testWords(def: Pick<TestDef, "id" | "label" | "inputLabels" | "inputOptionLabels">): TestWords {
  return {
    test: def.label ?? def.id,
    input: (id) => def.inputLabels?.[id] ?? id,
    value: (input, value) => (typeof value === "string" && def.inputOptionLabels?.[input]?.[value]) || String(value),
  };
}

/** The inputs a prepared line leaves blank, in the Test's own words (an input without a label keeps its id). */
export function askedInputs({
  def,
  missing,
}: {
  def: Pick<TestDef, "id" | "label" | "inputLabels" | "inputOptionLabels"> | undefined;
  missing: TestInput[];
}): string {
  const words = testWords(def ?? { id: "" });
  return missing.map((i) => words.input(i.id)).join(", ");
}

/**
 * A called Test as its taker's phone names it: the Test's word with what it is of (each chosen option's word), and the
 * marks the GM set. Only the ruleset's own words: nothing to show when the Test has none, never an id. `inputs` is the
 * call's as the seat is sent it, so one a hidden number reads is not in it.
 */
export function calledWords({ test, inputs }: { test: Ruleset["tests"][string] | undefined; inputs: TestInputs }): {
  title: string | null;
  marks: string[];
} {
  if (!test?.label) return { title: null, marks: [] };
  const of = Object.keys(test.inputs).flatMap((id) => {
    const v = inputs[id];
    return (typeof v === "string" && test.inputOptionLabels?.[id]?.[v]) || [];
  });
  return {
    title: of.length > 0 ? `${test.label}: ${of.join(", ")}` : test.label,
    marks: Object.entries(test.marks ?? {}).flatMap(([id, m]) => (inputs[id] === true ? [m.label] : [])),
  };
}

/** How many of the calls' offers nobody has applied yet: a closed call's line says so, as its card is folded. */
export const offersLeft = (calls: readonly { targets: Pick<TestTargetState, "offers">[] }[]): number =>
  calls.flatMap((c) => c.targets.flatMap((x) => x.offers ?? [])).filter((o) => !o.applied).length;

/**
 * A called Test in the GM's words: its name with what it is of (each chosen option's word), then the rest the GM set: a
 * number away from its start, a typed text, a switch or mark that is on. A number behind the hidden target is left out:
 * each taker's line says the number it makes.
 */
export function callWords({
  call,
  def,
}: {
  call: Pick<TestCall, "testId" | "inputs" | "secretInputs">;
  def: TestDef | undefined;
}): { title: string; details: string[] } {
  const words = testWords(def ?? { id: call.testId });
  const marks = new Map((def?.marks ?? []).map((m) => [m.id, m.label]));
  const of: string[] = [];
  const details: string[] = [];
  for (const [id, v] of Object.entries(call.inputs)) {
    if (typeof v === "boolean") {
      if (v) details.push(marks.get(id) ?? words.input(id));
    } else if (typeof v === "string" && def?.inputs.find((i) => i.id === id)?.options) of.push(words.value(id, v));
    else if (typeof v === "string" || (v !== def?.inputDefaults?.[id] && !call.secretInputs.includes(id)))
      details.push(`${words.input(id)} ${words.value(id, v)}`);
  }
  return { title: of.length > 0 ? `${words.test}: ${of.join(", ")}` : words.test, details };
}

/** Values a prepared line keeps, as the call form's draft holds them. */
export function draftOf(inputs: TestInputs): InputDraft {
  return Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, typeof v === "boolean" ? v : String(v)]));
}

/** The inputs a prepared line leaves for the GM to fill in before it can be called; a switch is never one of them. */
export function missingInputs({ def, inputs }: { def: TestDef; inputs: TestInputs }): TestInput[] {
  const draft = draftOf(inputs);
  return def.inputs.filter((input) => !readInput(input, draft[input.id]).ok);
}
