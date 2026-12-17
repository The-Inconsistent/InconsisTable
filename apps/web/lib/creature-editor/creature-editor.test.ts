import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { Action } from "@inconsistable/core-schema";
import { Ruleset } from "@inconsistable/rules-engine";
import { SAMPLE_HARM } from "../../../../packages/rules-engine/src/fixtures/sample-harm.ts";

import type { RulesEntry, RulesReply } from "../library/library.ts";
import {
  blankDraft,
  blankPart,
  draftOf,
  fieldGroups,
  fieldsOf,
  filledIn,
  isOwn,
  nextId,
  readCreature,
  saveAction,
  startsFolded,
  undrawn,
  withCreature,
  type CreatureDraft,
  type FieldDraft,
  type ReadCreature,
} from "./creature-editor.ts";

// The sample's creature with more of every kind of field: a group (`body.*`), a long group, a plain list, a long text.
const int = (label: string, over = {}) => ({ type: "int", label, min: 0, ...over });
const CRAFTS = ["climb", "deceive", "forage", "listen", "mend", "prowl", "ride", "swim"];
const WIDE_FIELDS = {
  history: { type: "text", label: "Where it comes from", maxLength: 2000 },
  kin: { type: "enum", label: "Kin", values: ["stone", "reed"], labels: { stone: "Stone kin" } },
  words: { type: "list", label: "Keywords", maxItems: 3 },
  "body.brawn": int("Brawn", { max: 20 }),
  "body.wits": int("Wits"),
  ...Object.fromEntries(CRAFTS.map((c) => [`craft.${c}`, int(c)])),
  "solo.one": int("One alone"),
};
const rules = Ruleset.parse({
  ...SAMPLE_HARM,
  entities: SAMPLE_HARM.entities.map((e) => (e.id === "brute" ? { ...e, fields: { ...WIDE_FIELDS, ...e.fields } } : e)),
});

const entry = (over: Partial<RulesEntry>): RulesEntry => ({
  pack: "foes",
  key: "ogre",
  type: "brute",
  name: "Ogre",
  level: 3,
  tags: ["fen", "big"],
  cite: "Sample p.20",
  visibility: "gm",
  body: {},
  ...over,
});
const arm = (key: string, over: Partial<RulesEntry> = {}) =>
  entry({ key, type: "arm", name: key, level: null, tags: [], cite: null, body: { damage: 4, edge: 1 }, ...over });
const OGRE = entry({
  body: {
    hide: 3,
    gone: false,
    kin: "stone",
    words: ["GIANT"],
    "body.brawn": 5,
    arms: ["claw", "maul"],
    feats: ["Action: Frenzy", "Roar\nAll who hear it step back."],
  },
});
const PACKS: RulesReply["packs"] = [
  { id: "v1", slug: "foes", name: "Foes", own: false, version: "0.1.0", license: "private", attribution: null },
  {
    id: "v2",
    slug: "own-1",
    name: "Your creatures",
    own: true,
    version: "0.1.0",
    license: "private",
    attribution: null,
  },
];

const serve =
  (entries: readonly RulesEntry[]) =>
  async ({ type, keys }: { type: string; keys: readonly string[] }) => ({
    entries: entries.filter((e) => e.type === type && keys.includes(e.key)),
    packs: PACKS,
  });
const OPEN = { from: "edit", pack: "foes", key: "ogre", type: "brute" } as const;
async function readOf(entries: readonly RulesEntry[]): Promise<Extract<ReadCreature, { ok: true }>> {
  const read = await readCreature({ start: OPEN, ruleset: rules, read: serve(entries) });
  assert.ok(read.ok);
  return read;
}
const save = (draft: CreatureDraft, keeps = false) => {
  const r = saveAction({ ruleset: rules, draft, keeps });
  assert.ok(r.ok, JSON.stringify(r));
  assert.ok(Action.safeParse(r.action).success, "the action has the shape the api takes");
  return r.action;
};
const problems = (draft: CreatureDraft) => {
  const r = saveAction({ ruleset: rules, draft, keeps: false });
  return r.ok ? {} : Object.fromEntries(Object.entries(r.problems).map(([at, p]) => [at, p.key]));
};
const withField = (draft: CreatureDraft, id: string, value: FieldDraft): CreatureDraft => ({
  ...draft,
  fields: { ...draft.fields, [id]: value },
});
const word = (text: string): FieldDraft => ({ as: "word", text });

describe("a creature is read whole, or not at all", () => {
  test("its parts are read by key, in the order it names them, its own pack's before another's", async () => {
    const read = await readOf([OGRE, arm("maul"), arm("claw", { pack: "own-1" }), arm("claw")]);
    assert.deepEqual(
      read.parts.arms?.map((p) => `${p.pack}/${p.key}`),
      ["foes/claw", "foes/maul"],
    );
  });
  test("a part that is not there fails the read, named: a save without it would delete it", async () => {
    const read = await readCreature({ start: OPEN, ruleset: rules, read: serve([OGRE, arm("claw")]) });
    assert.deepEqual(read, { ok: false, missing: ["maul"] });
  });
  test("thirty weapons are two reads after the creature's own", async () => {
    const keys = Array.from({ length: 30 }, (_, i) => `arm-${i}`);
    const all = [{ ...OGRE, body: { ...OGRE.body, arms: keys } }, ...keys.map((k) => arm(k))];
    const asked: number[] = [];
    const read = await readCreature({
      start: OPEN,
      ruleset: rules,
      read: (by) => {
        asked.push(by.keys.length);
        return serve(all)(by);
      },
    });
    assert.ok(read.ok);
    assert.deepEqual(
      read.parts.arms?.map((p) => p.key),
      keys,
    );
    assert.deepEqual(asked, [1, 25, 5]);
  });
  test("an entry of another type or pack is not the creature", async () => {
    const read = await readCreature({ start: OPEN, ruleset: rules, read: serve([{ ...OGRE, pack: "own-1" }]) });
    assert.deepEqual(read, { ok: false, missing: ["ogre"] });
  });
  test("a read that fails is the caller's to tell", async () => {
    const read = async () => {
      throw new Error("no signal");
    };
    await assert.rejects(readCreature({ start: OPEN, ruleset: rules, read }), /no signal/);
  });
});

describe("the form gives back the creature it was opened on", () => {
  test("a name kept among the values has no box of its own, and is renamed with the creature", async () => {
    const twice = Ruleset.parse({
      ...SAMPLE_HARM,
      entities: SAMPLE_HARM.entities.map((e) =>
        e.id === "brute" ? { ...e, fields: { ...e.fields, name: { type: "text", label: "Name" } } } : e,
      ),
    });
    assert.ok(!("name" in fieldsOf({ ruleset: twice, type: "brute" })));
    for (const [body, name] of [
      [{ hide: 3, name: "Ogre" }, "Troll"],
      [{ hide: 3 }, undefined], // an unset one is not filled: a field may be public where the creature's name is not
    ] as const) {
      const read = await readCreature({ start: OPEN, ruleset: twice, read: serve([{ ...OGRE, body }]) });
      assert.ok(read.ok);
      const draft = { ...draftOf({ ruleset: twice, from: "edit", read }), name: "Troll" };
      assert.deepEqual(undrawn(draft), []);
      const r = saveAction({ ruleset: twice, draft, keeps: false });
      assert.ok(r.ok);
      assert.equal(r.action.body.name, name);
    }
  });
  test("an untouched edit sends every value, and every part with its key", async () => {
    const read = await readOf([OGRE, arm("claw"), arm("maul")]);
    const action = save(draftOf({ ruleset: rules, from: "edit", read }));
    const { arms: _arms, ...body } = OGRE.body;
    assert.deepEqual(action, {
      type: "creature.save",
      entity: "brute",
      pack: "foes",
      key: "ogre",
      name: "Ogre",
      level: 3,
      tags: ["fen", "big"],
      body,
      parts: {
        arms: [
          { key: "claw", name: "claw", body: { damage: 4, edge: 1 } },
          { key: "maul", name: "maul", body: { damage: 4, edge: 1 } },
        ],
      },
    });
  });
  test("a copy names what it is from, and its parts are new ones", async () => {
    const read = await readOf([OGRE, arm("claw"), arm("maul")]);
    const draft = draftOf({ ruleset: rules, from: "copy", read });
    assert.equal(draft.copyOf?.cite, "Sample p.20");
    const action = save(draft);
    assert.deepEqual(action.copyOf, { pack: "foes", key: "ogre" });
    assert.equal(action.key, undefined);
    assert.deepEqual(
      action.parts?.arms?.map((p) => [p.name, p.key]),
      [
        ["claw", undefined],
        ["maul", undefined],
      ],
    );
  });
  test("a part held in another pack becomes the creature's own", async () => {
    const read = await readOf([OGRE, arm("claw", { pack: "own-1" }), arm("maul")]);
    const action = save(draftOf({ ruleset: rules, from: "edit", read }));
    assert.deepEqual(
      action.parts?.arms?.map((p) => p.key),
      [undefined, "maul"],
    );
  });
  test("a list whose words hold commas is written one to a line, and stays as it was", async () => {
    const body = { words: ["cold, wet", "old"] };
    const read = await readOf([entry({ body })]);
    const draft = draftOf({ ruleset: rules, from: "edit", read });
    const list = draft.fields.words;
    assert.ok(list?.as === "list");
    assert.equal(list.text, "cold, wet\nold");
    assert.deepEqual(save(draft).body, body);
    assert.deepEqual(save(withField(draft, "words", { ...list, text: "cold, wet\n\nnew" })).body, {
      words: ["cold, wet", "new"],
    });
  });
  test("what the form cannot draw is named, and kept only where a room hides it", async () => {
    const read = await readOf([entry({ body: { hide: 1, secret: 4, unset: null } })]);
    const draft = draftOf({ ruleset: rules, from: "edit", read });
    assert.deepEqual(undrawn(draft), ["secret"]);
    assert.deepEqual(save(draft).body, { hide: 1 });
    assert.deepEqual(save(draft, true).body, { hide: 1, secret: 4 });
  });
});

describe("a creature written from nothing", () => {
  const blank = { ...blankDraft({ ruleset: rules, type: "brute" }), name: " Troll " };
  test("a blank number is left out, never 0, and so is an unticked box", () => {
    const action = save(blank);
    assert.equal(action.name, "Troll");
    assert.deepEqual([action.body, action.parts, action.tags, action.level], [{}, { arms: [] }, [], undefined]);
  });
  test("a line is its name and its text; an empty one is dropped", () => {
    const items = [
      { id: 0, name: "Roar", text: "All step back." },
      { id: 1, name: "", text: "" },
      { id: 2, name: "Action: Frenzy", text: "" },
    ];
    assert.deepEqual(save(withField(blank, "feats", { as: "lines", items })).body.feats, [
      "Roar\nAll step back.",
      "Action: Frenzy",
    ]);
  });
  test("a new part is sent without a key", () => {
    const part = { ...blankPart({ ruleset: rules, type: "arm", id: 0 }), name: "Hook" };
    const full = { ...part, fields: { ...part.fields, damage: word("7") } };
    assert.deepEqual(save(withField(blank, "arms", { as: "parts", items: [full] })).parts, {
      arms: [{ name: "Hook", body: { damage: 7 } }],
    });
    assert.equal(nextId([full, { id: 4 }]), 5);
    assert.equal(nextId([]), 0);
  });
});

describe("what cannot be sent is told at its place", () => {
  const blank = { ...blankDraft({ ruleset: rules, type: "brute" }), name: "Troll" };
  test("the head's own limits", () => {
    const tags = Array.from({ length: 21 }, (_, i) => `t${i}`).join();
    assert.deepEqual(problems({ ...blank, name: " ", level: "101", tags }), {
      name: "name",
      level: "max",
      tags: "tags",
    });
    assert.deepEqual(problems({ ...blank, name: "x".repeat(121), level: "1.5", tags: "y".repeat(41) }), {
      name: "long",
      level: "whole",
      tags: "tags",
    });
  });
  test("a number that is no whole number, or outside its field's range", () => {
    const bad = { hide: word("0"), "body.brawn": word("21"), "body.wits": word("2k"), "solo.one": word("1.5") };
    assert.deepEqual(problems({ ...blank, fields: { ...blank.fields, ...bad } }), {
      hide: "min",
      "body.brawn": "max",
      "body.wits": "whole",
      "solo.one": "whole",
    });
  });
  test("a line without a name, or over an item's limit, at the line", () => {
    const items = [
      { id: 0, name: "", text: "All step back." },
      { id: 7, name: "Roar", text: "x".repeat(1000) },
    ];
    assert.deepEqual(problems(withField(blank, "feats", { as: "lines", items })), {
      "feats/0": "lineName",
      "feats/7": "long",
    });
  });
  test("inside a part, at the part", () => {
    const part = blankPart({ ruleset: rules, type: "arm", id: 3 });
    const bad = { ...part, fields: { ...part.fields, damage: word("lots") } };
    assert.deepEqual(problems(withField(blank, "arms", { as: "parts", items: [bad] })), {
      "arms/3/name": "name",
      "arms/3/damage": "whole",
    });
  });
  test("too many words for a list, and a stored choice the ruleset no longer has", () => {
    const words = { as: "list", text: "a, b, c, d", separator: ",", seed: { text: "", items: [] } } as const;
    assert.deepEqual(problems({ ...blank, fields: { ...blank.fields, words, kin: word("ember") } }), {
      words: "items",
      kin: "choice",
    });
  });
});

describe("the form's layout", () => {
  const groups = fieldGroups({ ruleset: rules, type: "brute" });
  test("small fields first, then the groups by id, then what takes a line of its own, parts last", () => {
    assert.deepEqual(
      groups.map((g) => [g.prefix, g.fields.length, g.fields[0], g.fields.at(-1)]),
      [
        [null, 4, "kin", "gone"],
        ["body", 2, "body.brawn", "body.wits"],
        ["craft", 8, "craft.climb", "craft.swim"],
        [null, 4, "history", "arms"],
      ],
    );
    assert.deepEqual(groups.at(-1)?.fields, ["history", "words", "feats", "arms"]);
  });
  test("a group is named by its labels, or by a layout's section that shows it", () => {
    assert.equal(groups[1]?.title, "Brawn … Wits");
    const named = Ruleset.parse({
      ...rules,
      layout: { brute: { sections: [{ id: "body", label: "The body", show: ["body.brawn"] }] } },
    });
    assert.equal(fieldGroups({ ruleset: named, type: "brute" })[1]?.title, "The body");
    // Another type's grid of Skills names the body as their links, and the served manifest puts `link` first.
    const linked = Ruleset.parse({
      ...rules,
      layout: {
        hero: {
          sections: [
            {
              id: "crafts",
              label: "Crafts",
              show: [{ widget: "grid", bind: { link: ["body.brawn"], ratings: ["craft.climb"] } }],
            },
          ],
        },
      },
    });
    const titles = fieldGroups({ ruleset: linked, type: "brute" }).map((g) => g.title);
    assert.deepEqual([titles[1], titles[2]], ["Brawn … Wits", "Crafts"]);
  });
  test("a long group mostly empty starts folded and names what it holds", () => {
    const [, body, craft] = groups;
    const blank = blankDraft({ ruleset: rules, type: "brute" });
    assert.equal(startsFolded({ group: craft!, draft: blank }), true);
    assert.equal(startsFolded({ group: body!, draft: blank }), false);
    const full = {
      ...blank,
      fields: { ...blank.fields, ...Object.fromEntries(CRAFTS.slice(0, 4).map((c) => [`craft.${c}`, word("2")])) },
    };
    assert.equal(startsFolded({ group: craft!, draft: full }), false);
    const defs = rules.entities.find((e) => e.id === "brute")!.fields;
    assert.deepEqual(
      filledIn({
        defs,
        fields: ["kin", "craft.climb", "craft.ride"],
        draft: { ...full, fields: { ...full.fields, kin: word("stone") } },
      }),
      [
        { label: "Kin", value: "Stone kin" },
        { label: "climb", value: "2" },
      ],
    );
  });
});

test("the page's creatures take a saved one in at once, and lose a deleted one", () => {
  const mine = entry({ pack: "own-1", key: "own-ogre", name: "Marsh ogre" });
  const saved = withCreature({
    spawnable: { packs: [], entries: [OGRE], complete: true, own: [] },
    packs: PACKS,
    saved: mine,
  });
  assert.deepEqual(
    saved.entries.map((e) => e.name),
    ["Marsh ogre", "Ogre"],
  );
  assert.deepEqual(saved.own, [mine]);
  assert.equal(isOwn({ spawnable: saved, pack: "own-1" }), true);
  assert.equal(isOwn({ spawnable: saved, pack: "foes" }), false);
  const renamed = withCreature({ spawnable: saved, packs: PACKS, saved: { ...mine, name: "Old ogre" } });
  assert.deepEqual(
    renamed.own?.map((e) => e.name),
    ["Old ogre"],
  );
  const gone = withCreature({ spawnable: renamed, packs: PACKS, gone: { pack: "own-1", key: "own-ogre" } });
  assert.deepEqual([gone.entries, gone.own], [[OGRE], []]);
  assert.equal(withCreature({ spawnable: null, packs: PACKS, saved: mine }).complete, false);
});
