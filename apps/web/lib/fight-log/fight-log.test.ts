import assert from "node:assert/strict";
import { test } from "node:test";

import type { FightLogLine } from "@inconsistable/core-schema";
import { compileRuleset, Ruleset } from "@inconsistable/rules-engine";

import { SAMPLE_HARM } from "../../../../packages/rules-engine/src/fixtures/sample-harm.ts";
import { fightLog, historyLines } from "./fight-log.ts";

const ruleset = Ruleset.parse(SAMPLE_HARM);
const names = new Map([
  ["hal", { name: "Hal" }],
  ["ogre", { name: "Ogre" }],
]);
const line = (over: Partial<FightLogLine>): FightLogLine => ({
  id: "a",
  round: 1,
  actorId: null,
  undone: false,
  writes: [],
  ...over,
});

test("each action is worded from what it wrote: who, what, how much, in rounds and turns, newest first", () => {
  const log: FightLogLine[] = [
    line({
      id: "strike",
      actorId: "hal",
      strike: {
        strikeId: "blow",
        attackerId: "hal",
        targetId: "ogre",
        means: "Maul",
        total: 8,
        outcome: "wounded",
        wounds: 3,
        shock: 0,
      },
      writes: [{ target: { actorId: "ogre", resource: "wounds" }, kind: "add", before: 0, after: 3 }],
    }),
    line({
      id: "dazed",
      actorId: "hal",
      undone: true,
      writes: [
        {
          target: { actorId: "ogre", condition: "c1" },
          kind: "set",
          before: null,
          after: { conditionId: "dazed", stacks: 1, source: "manual", expiresOn: "manual" },
        },
      ],
    }),
    line({
      id: "step",
      actorId: "hal",
      writes: [
        { target: { turn: "currentId" }, kind: "set", before: null, after: "hal" },
        { target: { turn: "used" }, kind: "set", before: [], after: [] },
      ],
    }),
    line({ id: "quiet", writes: [{ target: { turn: "used" }, kind: "set", before: [], after: ["x"] }] }),
  ];
  const rounds = fightLog({ log, names, ruleset });
  assert.equal(rounds.length, 1);
  const [turn, ...rest] = rounds[0]!.turns;
  assert.equal(rest.length, 0); // the bookkeeping-only action says nothing and is left out
  assert.equal(turn?.name, "Hal");
  assert.deepEqual(
    turn?.lines.map((l) => [l.id, l.undone, l.parts]),
    [
      [
        "strike",
        false,
        [
          { kind: "strike", attacker: "Hal", target: "Ogre", means: "Maul", outcome: "Wounded", total: 8 },
          { kind: "change", name: "Ogre", label: "Wounds", by: 3 },
        ],
      ],
      ["dazed", true, [{ kind: "condition", name: "Ogre", label: "Dazed", on: true }]],
      ["step", false, [{ kind: "acts", name: "Hal" }]],
    ],
  );
});

test("a new round and a turn's end start their own groups", () => {
  const rounds = fightLog({
    log: [
      line({
        id: "r2",
        round: 2,
        writes: [{ target: { turn: "round" }, kind: "set", before: 1, after: 2 }],
      }),
      line({
        id: "end",
        round: 1,
        writes: [{ target: { turn: "currentId" }, kind: "set", before: "ogre", after: null }],
      }),
      line({
        id: "pool",
        round: 1,
        actorId: "ogre",
        writes: [{ target: { pool: "resolve" }, kind: "add", before: 2, after: 1 }],
      }),
    ],
    names,
    ruleset,
  });
  assert.deepEqual(
    rounds.map((r) => [r.round, r.turns.map((t) => [t.name, t.lines.map((l) => l.parts[0])])]),
    [
      [2, [[null, [{ kind: "round", round: 2 }]]]],
      [
        1,
        [
          [null, [{ kind: "ends", name: "Ogre" }]],
          ["Ogre", [{ kind: "change", name: null, label: "Resolve", by: -1 }]],
        ],
      ],
    ],
  );
});

test("HISTORY keeps every action, newest first, and counts the writes the log does not tell", () => {
  const lines = historyLines({
    history: [
      {
        id: "hit",
        at: "2026-11-01T10:01:00.000Z",
        undone: true,
        writes: [{ target: { actorId: "ogre", resource: "hp" }, kind: "add", before: 9, after: 6 }],
      },
      {
        id: "quiet",
        at: "2026-11-01T10:00:00.000Z",
        undone: false,
        writes: [
          { target: { turn: "used" }, kind: "set", before: [], after: ["hal"] },
          { target: { turn: "barred" }, kind: "set", before: [], after: [] },
        ],
      },
    ],
    names,
    ruleset,
  });
  assert.deepEqual(
    lines.map((l) => [l.id, l.undone, l.parts.map((p) => p.kind)]),
    [
      ["hit", true, ["change"]],
      ["quiet", false, ["other"]],
    ],
  );
  assert.deepEqual(lines[1]?.parts, [{ kind: "other", count: 2 }]);
});

test("HISTORY words a follow and a change of runner by the entry's and the ally's names (#229, #230)", () => {
  const at = "2026-12-09T10:00:00.000Z";
  const step = (id: string, writes: FightLogLine["writes"]) => ({ id, at, undone: false, writes });
  const lines = historyLines({
    history: [
      step("give", [{ target: { follow: "e1" }, kind: "set", before: null, after: "hal" }]),
      step("unfollow", [
        { target: { follow: "e1" }, kind: "set", before: "hal", after: null },
        { target: { combatant: "c1" }, kind: "set", before: "hal", after: null },
      ]),
      step("runs", [{ target: { combatant: "c1" }, kind: "set", before: null, after: "hal" }]),
      step("gone", [{ target: { combatant: "c9" }, kind: "set", before: null, after: "nobody" }]),
    ],
    names,
    named: new Map([
      ["e1", "Mira"],
      ["c1", "Hound"],
    ]),
    ruleset,
  });
  assert.deepEqual(
    lines.map((l) => l.parts),
    [
      [{ kind: "follow", entry: "Mira", on: true, name: "Hal" }],
      [
        { kind: "follow", entry: "Mira", on: false, name: null },
        { kind: "runner", ally: "Hound", gm: true, name: null },
      ],
      [{ kind: "runner", ally: "Hound", gm: false, name: "Hal" }],
      [{ kind: "runner", ally: null, gm: false, name: null }],
    ],
  );
});

test("a strike's outcome and a health state a hit brings an actor into warn in the ruleset's words (#190)", () => {
  const made = compileRuleset(SAMPLE_HARM);
  assert.ok(made.ok);
  const ogre = { name: "Ogre", entity: "brute", fields: { hide: 4 }, resources: { wounds: 9 }, derived: { limit: 4 } };
  const pack = { name: "Pack", entity: "swarm", fields: { size: 6 }, resources: { members: 5 }, derived: { limit: 1 } };
  const actors = new Map<string, typeof ogre | typeof pack>([
    ["ogre", ogre],
    ["pack", pack],
  ]);
  const strike = (targetId: string, outcome: string) => ({
    strikeId: "blow",
    attackerId: "ogre",
    targetId,
    means: null,
    total: 9,
    outcome,
    wounds: 1,
    shock: 0,
  });
  const rounds = fightLog({
    log: [
      line({
        id: "thin",
        strike: strike("pack", "thinned"),
        writes: [{ target: { actorId: "pack", resource: "members" }, kind: "add", before: 6, after: 5 }],
      }),
      line({
        id: "gone",
        writes: [
          { target: { actorId: "ogre", resource: "wounds" }, kind: "add", before: 3, after: 9 },
          { target: { actorId: "ogre", field: "gone" }, kind: "set", before: null, after: true },
        ],
      }),
      // Already down before this one: no new warning.
      line({
        id: "again",
        writes: [{ target: { actorId: "ogre", resource: "wounds" }, kind: "add", before: 8, after: 9 }],
      }),
    ],
    names: actors,
    ruleset,
    compiled: made.compiled,
  });
  const warns = rounds[0]!.turns[0]!.lines.map((l) => l.parts.filter((p) => p.kind === "warn"));
  assert.deepEqual(warns, [
    [{ kind: "warn", name: "Pack", text: "One of the swarm drops" }],
    [
      { kind: "warn", name: "Ogre", text: "Falls: each further wound leaves a scar" },
      { kind: "warn", name: "Ogre", text: "Destroyed outright" },
    ],
    [],
  ]);
  // Without the compiled ruleset no health state is told.
  const gone = line({
    writes: [{ target: { actorId: "ogre", field: "gone" }, kind: "set", before: null, after: true }],
  });
  const bare = fightLog({ log: [gone], names: actors, ruleset });
  assert.deepEqual(
    bare[0]!.turns[0]!.lines[0]!.parts.map((p) => p.kind),
    ["set"],
  );
});

test("HISTORY words an item gained, lost, fitted, taken off and changed by the item's name and owner", () => {
  const at = "2026-12-15T10:00:00.000Z";
  const row = (extra: Record<string, unknown> = {}) => ({
    actorId: "hal",
    name: "Sight",
    fittedLine: null,
    fittedTo: null,
    quantity: null,
    ...extra,
  });
  const write = (before: unknown, after: unknown): FightLogLine["writes"] => [
    { target: { item: "i1" }, kind: "set", before, after } as FightLogLine["writes"][number],
  ];
  const lines = historyLines({
    history: [
      { id: "gain", at, undone: false, writes: write(null, row()) },
      { id: "lose", at, undone: false, writes: write(row(), null) },
      { id: "fit", at, undone: false, writes: write(row(), row({ fittedLine: "weapons/Bolter" })) },
      { id: "off", at, undone: false, writes: write(row({ fittedTo: "i2" }), row()) },
      { id: "edit", at, undone: false, writes: write(row(), row({ note: "x" })) },
      { id: "nobody", at, undone: false, writes: write(null, row({ actorId: "gone" })) },
      { id: "packLost", at, undone: false, writes: write(row({ name: "", entryKey: "frag-grenade" }), null) },
    ],
    names,
    ruleset,
  });
  assert.deepEqual(
    lines.map((l) => l.parts),
    [
      [{ kind: "item", change: "gains", name: "Sight", owner: "Hal" }],
      [{ kind: "item", change: "loses", name: "Sight", owner: "Hal" }],
      [{ kind: "item", change: "fitted", name: "Sight", owner: "Hal" }],
      [{ kind: "item", change: "takenOff", name: "Sight", owner: "Hal" }],
      [{ kind: "item", change: "changed", name: "Sight", owner: "Hal" }],
      [{ kind: "item", change: "gains", name: "Sight", owner: null }],
      [{ kind: "item", change: "loses", name: "frag-grenade", owner: "Hal" }],
    ],
  );
});

test("HISTORY names a carried pack item, whose row keeps no name, by its served name", () => {
  const carried = {
    id: "i1",
    kind: "grenade",
    entry: "frag-grenade",
    name: "Frag Grenade",
    cite: null,
    note: "",
    quantity: 2,
    fittedTo: null,
    source: "hand" as const,
    entryId: null,
    rev: 1,
    tags: [],
    effects: [],
  };
  const lines = historyLines({
    history: [
      {
        id: "gain",
        at: "2026-12-15T10:00:00.000Z",
        undone: false,
        writes: [
          {
            target: { item: "i1" },
            kind: "set",
            before: null,
            after: { actorId: "hal", name: "", entryKey: "frag-grenade", fittedLine: null, fittedTo: null },
          },
        ],
      },
    ],
    names: new Map([["hal", { name: "Hal", items: [carried] }]]),
    ruleset,
  });
  assert.deepEqual(lines[0]?.parts, [{ kind: "item", change: "gains", name: "Frag Grenade", owner: "Hal" }]);
});

test("a spawn is one line first, worded from its name and count, with the creatures' writes already left out", () => {
  const spawn = line({ id: "s", spawn: { name: "Sample Goblin", count: 2 } });
  const [round] = fightLog({ log: [spawn], names, ruleset });
  assert.deepEqual(round?.turns[0]?.lines[0]?.parts, [{ kind: "spawn", name: "Sample Goblin", count: 2 }]);
  const [h] = historyLines({ history: [{ ...spawn, at: "t" }], names, ruleset });
  assert.deepEqual(h?.parts, [{ kind: "spawn", name: "Sample Goblin", count: 2 }]);
});
