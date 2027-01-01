import type { LiveState, TestCall, TestDef } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

type Declared = Ruleset["tests"][string];
type Labels = Record<string, string>;

// The api words a Test once, with no language, and sends it over the socket. The page already holds the ruleset in the
// reader's language, so the words are read from it by id. What the ruleset lacks keeps the server's word.
const labels = (list: { id: string; label: string }[] | undefined): Labels =>
  Object.fromEntries((list ?? []).map((x) => [x.id, x.label]));
const keyed = (rec: Record<string, { label: string }> | undefined): Labels =>
  Object.fromEntries(Object.entries(rec ?? {}).map(([id, x]) => [id, x.label]));
const reword = <T extends { id: string; label: string }>(list: T[], words: Labels): T[] =>
  list.map((x) => (words[x.id] ? { ...x, label: words[x.id]! } : x));

function pooled<P extends { special: { label: string } | null } | null>(pool: P, declared: Declared): P {
  const label = "special" in declared ? declared.special?.label : undefined;
  return pool?.special && label ? { ...pool, special: { ...pool.special, label } } : pool;
}

const outcomesOf = (declared: Declared) => labels("outcomes" in declared ? declared.outcomes : undefined);

function localDef(def: TestDef, declared: Declared): TestDef {
  return {
    ...def,
    ...(declared.label ? { label: declared.label } : {}),
    ...(def.inputLabels && declared.inputLabels
      ? { inputLabels: { ...def.inputLabels, ...declared.inputLabels } }
      : {}),
    ...(def.inputOptionLabels && declared.inputOptionLabels
      ? { inputOptionLabels: { ...def.inputOptionLabels, ...declared.inputOptionLabels } }
      : {}),
    ...(def.marks ? { marks: reword(def.marks, keyed(declared.marks)) } : {}),
    outcomes: def.outcomes && reword(def.outcomes, outcomesOf(declared)),
    pool: pooled(def.pool, declared),
  };
}

function localCall({ call, declared, resources }: { call: TestCall; declared: Declared; resources: Labels }): TestCall {
  const offers = labels(declared.offers);
  return {
    ...call,
    outcomes: call.outcomes && reword(call.outcomes, outcomesOf(declared)),
    pool: pooled(call.pool, declared),
    ...(call.choices ? { choices: reword(call.choices, keyed(declared.choices)) } : {}),
    targets: call.targets.map((t) =>
      t.offers
        ? {
            ...t,
            offers: t.offers.map((o) => ({
              ...o,
              label: offers[o.id] ?? o.label,
              changes: o.changes.map((c) => ({ ...c, label: resources[c.pool ?? c.resource ?? ""] ?? c.label })),
            })),
          }
        : t,
    ),
  };
}

/**
 * The live state with the Test words in the ruleset's language: Test names, input, option and mark labels, a reported
 * Test's outcomes, choices, a pool's special dice label and a result's offers; and the shared pools' names. An acquisition's grant offers (their
 * ids are the engine's, not the ruleset's) keep their label, an item's name. `ruleset` null: the state as it is.
 */
export function localizeTests({ state, ruleset }: { state: LiveState; ruleset: Ruleset | null }): LiveState;
export function localizeTests({
  state,
  ruleset,
}: {
  state: LiveState | null;
  ruleset: Ruleset | null;
}): LiveState | null;
export function localizeTests({ state, ruleset }: { state: LiveState | null; ruleset: Ruleset | null }) {
  if (!state || !ruleset) return state;
  const resources = labels(ruleset.resources);
  return {
    ...state,
    pools: reword(state.pools, resources),
    testDefs: state.testDefs.map((d) => (ruleset.tests[d.id] ? localDef(d, ruleset.tests[d.id]!) : d)),
    tests: state.tests.map((c) =>
      ruleset.tests[c.testId] ? localCall({ call: c, declared: ruleset.tests[c.testId]!, resources }) : c,
    ),
  };
}
