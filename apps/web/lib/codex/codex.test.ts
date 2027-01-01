import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type { CodexEntry } from "@inconsistable/core-schema";

import {
  byKind,
  entryPath,
  filterEntries,
  firstLine,
  forYourEyes,
  nameLinker,
  newestRevealed,
  parentOptions,
  nested,
  questGroups,
  reachWords,
  savePatch,
  tabOf,
  treeRows,
  unfolded,
  type Branch,
} from "./codex.ts";

const entry = (over: Partial<CodexEntry>): CodexEntry => ({
  id: "e1",
  kind: "npc",
  title: "Old Maren",
  body: "Keeps the Lantern inn",
  gmNotes: "Is the spy",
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
  entry({ id: "a" }),
  entry({ id: "b", kind: "location", title: "The Lantern", body: "" }),
  entry({ id: "c", kind: "lore", title: "Tides", body: "Rise at dusk", gmNotes: "secret lantern" }),
];

const ids = (list: CodexEntry[]) => list.map((e) => e.id);

test("newestRevealed: the latest reveal first, an entry with no time last", () => {
  const list = [
    entry({ id: "old", revealedAt: "2026-01-01T10:00:00.000Z" }),
    entry({ id: "none" }),
    entry({ id: "new", revealedAt: "2026-02-01T10:00:00.000Z" }),
  ];
  assert.deepEqual(ids(newestRevealed(list)), ["new", "old", "none"]);
});

describe("filterEntries", () => {
  test("a kind keeps only that kind", () => {
    assert.deepEqual(ids(filterEntries({ entries, kind: "location", query: "" })), ["b"]);
  });
  test("the query hits title and body, ignoring case, and not GM notes", () => {
    assert.deepEqual(ids(filterEntries({ entries, kind: "all", query: " LANTERN " })), ["a", "b"]);
  });
  test("kind and query combine", () => {
    assert.deepEqual(ids(filterEntries({ entries, kind: "npc", query: "lantern" })), ["a"]);
    assert.deepEqual(ids(filterEntries({ entries, kind: "lore", query: "lantern" })), []);
  });
  test("the query hits a field's value and a tag's word", () => {
    const tagged = [
      entry({ id: "t", title: "Gate", body: "", fields: { mood: "wary", ranks: 3, tags: ["Smuggler", "night"] } }),
      ...entries,
    ];
    assert.deepEqual(ids(filterEntries({ entries: tagged, kind: "all", query: "smuggler" })), ["t"]);
    assert.deepEqual(ids(filterEntries({ entries: tagged, kind: "all", query: "WARY" })), ["t"]);
    assert.deepEqual(ids(filterEntries({ entries: tagged, kind: "all", query: "secret" })), []);
  });
});

test("tabOf: the open entry's kind, else the first tab holding an entry, else the first tab", () => {
  assert.equal(tabOf({ entries, openId: "c" }), "lore");
  assert.equal(tabOf({ entries, openId: "gone" }), "npc");
  assert.equal(tabOf({ entries: entries.slice(1), openId: null }), "location");
  assert.equal(tabOf({ entries: [], openId: null }), "npc");
});

test("reachWords: a listed reach names its one reader or says how many, a sealed entry never does", () => {
  const t = (key: string, values?: { count: number }) => (values ? `${key} ${values.count}` : key);
  const listed = { audienceMode: "listed", audience: ["p1", "p2"] } as const;
  assert.equal(reachWords({ entry: entry({ visibility: "party" }), names: [], t }), "visibility.party");
  assert.equal(
    reachWords({
      entry: entry({ visibility: "party", ...listed, audience: [...listed.audience] }),
      names: ["Mira", "Orrin"],
      t,
    }),
    "listed 2",
  );
  assert.equal(
    reachWords({ entry: entry({ visibility: "party", ...listed, audience: ["p1"] }), names: ["Mira"], t }),
    "Mira",
  );
  assert.equal(
    reachWords({ entry: entry({ visibility: "public", ...listed, audience: ["p1"] }), names: ["Mira"], t }),
    "visibility.public · Mira",
  );
  assert.equal(
    reachWords({ entry: entry({ ...listed, audience: [...listed.audience] }), names: ["Mira"], t }),
    "visibility.gm",
  );
});

describe("byKind", () => {
  test("groups in the codex's kind order and leaves out empty kinds", () => {
    assert.deepEqual(
      byKind(entries).map((g) => [g.kind, ids(g.entries)]),
      [
        ["npc", ["a"]],
        ["location", ["b"]],
        ["lore", ["c"]],
      ],
    );
  });
});

describe("nameLinker", () => {
  const named = [
    entry({ id: "loc", kind: "location", title: "Maren" }),
    entry({ id: "npc", kind: "npc", title: "Maren" }),
    entry({ id: "old", kind: "npc", title: "Old Maren" }),
    entry({ id: "ox", kind: "npc", title: "Ox" }),
  ];
  const link = nameLinker(named);
  const show = (text: string, self?: string) =>
    link({ text, self })
      .map((p) => ("entry" in p ? `[${p.entry.id}]` : p.text))
      .join("");
  test("links whole words, longest title first, an NPC winning a shared title", () => {
    assert.equal(show("Old Maren met Maren, not Marenson."), "[old] met [npc], not Marenson.");
  });
  test("skips short titles, the entry itself, and other cases", () => {
    assert.equal(show("Ox and maren", "npc"), "Ox and maren");
    assert.equal(show("Maren", "npc"), "Maren");
  });
  test("is built once per list", () => {
    assert.equal(nameLinker(named), link);
    assert.equal(nameLinker([])({ text: "Maren" }).length, 1);
  });
});

describe("savePatch", () => {
  const e = entry({});
  const same = { title: e.title, body: e.body, gmNotes: e.gmNotes };
  test("nothing changed is an empty patch", () => {
    assert.deepEqual(savePatch({ entry: e, draft: same, canSecrets: true }), {});
  });
  test("only the changed fields are sent", () => {
    assert.deepEqual(savePatch({ entry: e, draft: { ...same, body: "New" }, canSecrets: true }), { body: "New" });
    assert.deepEqual(savePatch({ entry: e, draft: { ...same, title: "  Maren  " }, canSecrets: true }), {
      title: "Maren",
    });
  });
  test("gmNotes is omitted when the seat may not read secrets", () => {
    assert.deepEqual(savePatch({ entry: e, draft: { ...same, gmNotes: "" }, canSecrets: false }), {});
    assert.deepEqual(savePatch({ entry: e, draft: { ...same, gmNotes: "" }, canSecrets: true }), { gmNotes: "" });
  });
  test("a handout's layout and header are sent when they changed, and only then", () => {
    const h = entry({ kind: "handout", layout: "plain", header: "" });
    const kept = { ...same, layout: "plain" as const, header: "" };
    assert.deepEqual(savePatch({ entry: h, draft: kept, canSecrets: true }), {});
    assert.deepEqual(savePatch({ entry: h, draft: { ...kept, layout: "form", header: "No. 4" }, canSecrets: true }), {
      layout: "form",
      header: "No. 4",
    });
  });
});

describe("the entry tree", () => {
  const place = (id: string, parentId: string | null, position = 0) =>
    entry({ id, kind: "location", title: id, parentId, position });
  // top > (mid > leaf, side); "lost" names a parent the seat was not sent, so it is a root.
  const tree = [
    place("top", null),
    place("side", "top", 1),
    place("mid", "top", 0),
    place("leaf", "mid"),
    place("lost", "gone"),
  ];
  const rows = treeRows(tree);
  const shape = (list: { entry: CodexEntry; depth: number }[]) => list.map((r) => `${r.entry.id}:${r.depth}`);

  test("children follow their parent by position, one level deeper; an unknown parent makes a root", () => {
    assert.deepEqual(shape(rows), ["top:0", "mid:1", "leaf:2", "side:1", "lost:0"]);
    assert.deepEqual(
      rows.map((r) => r.inside),
      [3, 1, 0, 0, 0],
    );
  });
  test("a folded entry stays, its inside goes", () => {
    assert.deepEqual(shape(unfolded({ rows, folded: new Set(["mid"]) })), ["top:0", "mid:1", "side:1", "lost:0"]);
    assert.deepEqual(shape(unfolded({ rows, folded: new Set(["top"]) })), ["top:0", "lost:0"]);
  });
  test("the rows nest again, a folded entry holding nothing", () => {
    type Shape = [string, Shape[]];
    const tree = (list: Branch[]): Shape[] => list.map((b) => [b.entry.id, tree(b.children)]);
    const at = (folded: string[]) => tree(nested(unfolded({ rows, folded: new Set(folded) })));
    assert.deepEqual(at([]), [
      [
        "top",
        [
          ["mid", [["leaf", []]]],
          ["side", []],
        ],
      ],
      ["lost", []],
    ]);
    assert.deepEqual(at(["mid"]), [
      [
        "top",
        [
          ["mid", []],
          ["side", []],
        ],
      ],
      ["lost", []],
    ]);
  });
  test("the INSIDE picker leaves out the entry, its descendants and other kinds", () => {
    const all = [...tree, entry({ id: "npc" })];
    const options = (list: CodexEntry[], e: CodexEntry) =>
      ids(parentOptions({ entries: list, entry: e }).map((r) => r.entry));
    assert.deepEqual(options(all, place("mid", "top")), ["top", "side", "lost"]);
    const scene = entry({ id: "s", kind: "scene" });
    assert.deepEqual(options([...all, scene, entry({ id: "adv", kind: "adventure" })], scene), ["adv"]);
  });
  test("the path is the readable ancestors, root first, and stops on a loop", () => {
    assert.deepEqual(ids(entryPath({ entries: tree, entry: place("leaf", "mid") })), ["top", "mid"]);
    assert.deepEqual(ids(entryPath({ entries: tree, entry: place("lost", "gone") })), []);
    const x = place("x", "y");
    assert.equal(entryPath({ entries: [x, place("y", "x")], entry: x }).length, 2);
  });
});

describe("forYourEyes", () => {
  test("a listed reveal to a character this seat holds", () => {
    const listed = entry({ visibility: "party", audienceMode: "listed", audience: ["pc1"] });
    assert.equal(forYourEyes({ entry: listed, held: ["pc1"] }), true);
    assert.equal(forYourEyes({ entry: listed, held: [] }), false);
    assert.equal(forYourEyes({ entry: { ...listed, audienceMode: "all" }, held: ["pc1"] }), false);
    assert.equal(forYourEyes({ entry: { ...listed, visibility: "gm" }, held: ["pc1"] }), false);
  });
});

describe("firstLine", () => {
  test("the first line holding words, trimmed", () => {
    assert.equal(firstLine("\n  \n  Meet at dawn.  \nBring rope"), "Meet at dawn.");
    assert.equal(firstLine(""), "");
  });
});

describe("questGroups", () => {
  test("orders first, then by status, empty groups left out, other kinds ignored", () => {
    const quests = [
      entry({ id: "q1", kind: "quest", status: "open", visibility: "party" }),
      entry({ id: "q2", kind: "quest", status: "failed", visibility: "party" }),
      entry({
        id: "q3",
        kind: "quest",
        status: "open",
        visibility: "party",
        audienceMode: "listed",
        audience: ["pc1"],
      }),
      entry({ id: "n", kind: "npc" }),
    ];
    assert.deepEqual(
      questGroups({ entries: quests, held: ["pc1"] }).map((g) => [g.group, g.entries.map((e) => e.id)]),
      [
        ["orders", ["q3"]],
        ["open", ["q1"]],
        ["failed", ["q2"]],
      ],
    );
    // Without the listed character, the listed quest goes by its status.
    assert.deepEqual(
      questGroups({ entries: quests, held: [] }).map((g) => [g.group, g.entries.length]),
      [
        ["open", 2],
        ["failed", 1],
      ],
    );
  });
});
