import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type { CodexEntry } from "@inconsistable/core-schema";

import {
  groupLinks,
  linkCandidates,
  nameMatchesNone,
  namedNotLinked,
  prepTree,
  sceneTargets,
  sceneMap,
  drawnPlaces,
  type PlaceGroup,
  stepIndex,
} from "./prep.ts";

const entry = (over: Partial<CodexEntry>): CodexEntry => ({
  id: "e",
  kind: "npc",
  title: "Maren",
  body: "",
  gmNotes: "",
  visibility: "gm",
  audienceMode: "all",
  audience: [],
  status: null,
  parentId: null,
  position: 0,
  links: [],
  plannedTests: [],
  imageId: null,
  imageRevealed: false,
  revealedAt: null,
  fields: {},
  layout: null,
  header: null,
  prep: null,
  source: null,
  followsId: null,
  ...over,
});

const entries = [
  entry({ id: "adv", kind: "adventure" }),
  entry({ id: "s2", kind: "scene", parentId: "adv", position: 1, links: ["n", "h", "gone"] }),
  entry({ id: "s1", kind: "scene", parentId: "adv", position: 0 }),
  entry({ id: "orphan", kind: "scene", parentId: "hidden" }),
  entry({ id: "n", kind: "npc", title: "Maren" }),
  entry({ id: "h", kind: "handout", title: "Map" }),
];
const ids = (list: CodexEntry[]) => list.map((e) => e.id);

describe("prepTree", () => {
  test("scenes follow their position, and one whose adventure is unseen is loose", () => {
    const tree = prepTree(entries);
    assert.deepEqual(ids(tree.adventures[0]?.scenes ?? []), ["s1", "s2"]);
    assert.deepEqual(ids(tree.loose), ["orphan"]);
  });
});

describe("stepIndex", () => {
  const scenes = entries.filter((e) => e.id.startsWith("s"));
  test("a step inside the list is the new index; off either end is null", () => {
    assert.equal(stepIndex({ siblings: scenes, id: "s2", step: 1 }), 1);
    assert.equal(stepIndex({ siblings: scenes, id: "s2", step: -1 }), null);
    assert.equal(stepIndex({ siblings: scenes, id: "orphan", step: 1 }), null);
  });
});

describe("groupLinks and linkCandidates", () => {
  const scene = entries[1] as CodexEntry;
  test("links group by kind and skip an entry the seat lost", () => {
    const groups = groupLinks({ entry: scene, entries });
    assert.deepEqual(
      groups.map((g) => [g.kind, ids(g.entries)]),
      [
        ["npc", ["n"]],
        ["handout", ["h"]],
      ],
    );
  });
  test("candidates are linkable kinds not linked yet, filtered by title", () => {
    assert.deepEqual(ids(linkCandidates({ entry: scene, entries, query: "" })), []);
    assert.deepEqual(ids(linkCandidates({ entry: entries[2] as CodexEntry, entries, query: " MAP " })), ["h"]);
  });
});

test("a place is offered no other place to link, nor itself (house decision #248)", () => {
  const hall = entry({ id: "l", kind: "location", title: "Hall", body: "@[Yard](y) @[Maren](n)" });
  const all = [hall, entry({ id: "y", kind: "location", title: "Yard" }), entry({ id: "n", title: "Maren" })];
  assert.deepEqual(ids(linkCandidates({ entry: hall, entries: all, query: "" })), ["n"]);
  assert.deepEqual(ids(namedNotLinked({ scene: hall, entries: all })), ["n"]);
  assert.deepEqual(ids(linkCandidates({ entry: entry({ id: "s", kind: "scene" }), entries: all, query: "" })), [
    "l",
    "y",
    "n",
  ]);
});

describe("namedNotLinked", () => {
  const m = (e: CodexEntry) => `@[${e.title}](${e.id})`;
  const maren = entry({ id: "n", kind: "npc", title: "Maren" });
  const map = entry({ id: "h", kind: "handout", title: "Map" });
  const hall = entry({ id: "l", kind: "location", title: "Hall" });
  const all = [maren, map, hall, entry({ id: "adv2", kind: "adventure", title: "Saga" })];
  const named = (scene: CodexEntry) => ids(namedNotLinked({ scene, entries: [...all, scene] }));

  test("a scene that names nothing has nothing to link", () => {
    assert.deepEqual(named(entry({ id: "s", kind: "scene", body: "plain text" })), []);
  });
  test("a named entry already linked is left out", () => {
    assert.deepEqual(named(entry({ id: "s", kind: "scene", body: m(maren), links: ["n"] })), []);
  });
  test("an unknown id, an adventure and the scene itself are left out", () => {
    const body = `@[Ghost](gone) ${m(entry({ id: "adv2", title: "Saga" }))} @[Me](s)`;
    assert.deepEqual(named(entry({ id: "s", kind: "scene", body })), []);
  });
  test("an entry named twice is offered once, in first-mention order, across the body and the fields", () => {
    const scene = entry({
      id: "s",
      kind: "scene",
      body: `${m(map)} then ${m(maren)} and ${m(map)}`,
      fields: { readAloud: `the ${m(hall)} and ${m(maren)}`, level: 3, tags: ["x"] },
    });
    assert.deepEqual(named(scene), ["h", "n", "l"]);
  });
  test("a mention inside a field alone is found", () => {
    assert.deepEqual(named(entry({ id: "s", kind: "scene", fields: { goal: `find ${m(hall)}` } })), ["l"]);
  });
});

test("nameMatchesNone: a typed name is offered as new unless an entry has exactly that title", () => {
  assert.equal(nameMatchesNone({ entries, name: "maren" }), false);
  assert.equal(nameMatchesNone({ entries, name: "Maren Vale" }), true);
  assert.equal(nameMatchesNone({ entries, name: "  " }), false);
});

describe("sceneTargets", () => {
  test("scenes with a scene in play first, then waiting, then planned, then played; loose scenes last", () => {
    const list = [
      entry({ id: "a", kind: "adventure" }),
      entry({ id: "d", kind: "scene", parentId: "a", position: 0, status: "done" }),
      entry({ id: "p", kind: "scene", parentId: "a", position: 1, status: "planned" }),
      entry({ id: "x", kind: "scene", parentId: "a", position: 2, status: "active" }),
      entry({ id: "w", kind: "scene", parentId: "a", position: 3, status: "waiting" }),
      entry({ id: "free", kind: "scene", status: "planned" }),
    ];
    const got = sceneTargets(list);
    assert.deepEqual(
      got.map((g) => [g.adventure?.id ?? null, ids(g.scenes)]),
      [
        ["a", ["x", "w", "p", "d"]],
        [null, ["free"]],
      ],
    );
  });
});

test("sceneMap: places with scenes by what they are in, each path once; the rest follow the party", () => {
  const place = (id: string, parentId: string | null = null) => entry({ id, kind: "location", parentId });
  const at = (id: string, ...links: string[]) => entry({ id, kind: "scene", links });
  const places = [
    place("coast"),
    place("camp", "coast"),
    place("cellar", "camp"),
    place("barge", "coast"),
    place("quay", "coast"),
    place("isle"),
  ];
  const dock = at("dock", "quay");
  const scenes = [at("both", "camp", "isle"), at("deep", "cellar"), dock, at("call", "npc")];
  const entries = [...places, ...scenes];
  const draw = (groups: PlaceGroup[]) => groups.map((g) => [g.path.map((p) => p.id), g.places.map((p) => p.id)]);
  const map = sceneMap({ scenes, entries });
  assert.deepEqual(draw(map.groups), [
    [[], ["isle"]],
    [["coast"], ["camp", "quay"]],
    [["coast", "camp"], ["cellar"]],
  ]);
  assert.deepEqual(
    map.follows.map((s) => s.id),
    ["call"],
  );
  assert.deepEqual([...drawnPlaces({ scenes, entries })].sort(), ["camp", "cellar", "coast", "isle", "quay"]);
  assert.deepEqual([...drawnPlaces({ scenes: [dock], entries })].sort(), ["coast", "quay"]);
});
