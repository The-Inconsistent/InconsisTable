import assert from "node:assert/strict";
import { test } from "node:test";

import type { Codex, CodexEntry } from "@inconsistable/core-schema";
import { Ruleset } from "@inconsistable/rules-engine";

import { SAMPLE_D20 } from "../../../../packages/rules-engine/src/fixtures/sample-d20.ts";
import {
  areaLayer,
  beginsAt,
  momentsAround,
  newPlaceSpots,
  otherPlaces,
  placesAround,
  scenesAt,
  showsFightBar,
  waysOn,
  whereabouts,
} from "./area.ts";

const entry = (id: string, over: Partial<CodexEntry> = {}): CodexEntry => ({
  id,
  kind: "location",
  title: id,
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
const at = (id: string, parentId: string | null, position = 0) => entry(id, { parentId, position });
const scene = (id: string, links: string[], over: Partial<CodexEntry> = {}) =>
  entry(id, { kind: "scene", links, ...over });
const ids = (list: readonly CodexEntry[]) => list.map((e) => e.id);

// world > coast > (mill > cellar), (gate); and an island on its own.
const PLACES = [
  at("world", null),
  at("coast", "world"),
  at("gate", "coast", 1),
  at("mill", "coast", 0),
  at("cellar", "mill"),
  at("island", null),
];
const place = (id: string) => PLACES.find((p) => p.id === id)!;
const codex = (trail: string[], entries: CodexEntry[] = PLACES): Codex => ({
  entries,
  recaps: [],
  latestBegin: null,
  arrival: null,
  trail,
});

test("whereabouts: the last place of the trail, and the ones before it once each, at their latest visit", () => {
  const { here, been } = whereabouts(codex(["gate", "mill", "island", "gate", "coast", "mill"]));
  assert.equal(here?.id, "mill");
  assert.deepEqual(ids(been), ["island", "gate", "coast"]);
  assert.deepEqual(whereabouts(codex([])), { here: null, been: [] });
  assert.deepEqual(whereabouts(null), { here: null, been: [] });
});

test("placesAround: every other place once, by where it is from here", () => {
  const from = (here: CodexEntry | null) =>
    Object.fromEntries(Object.entries(placesAround({ entries: PLACES, here })).map(([k, v]) => [k, ids(v)]));
  assert.deepEqual(from(place("mill")), {
    next: ["gate"],
    out: ["coast", "world"],
    inside: ["cellar"],
    elsewhere: ["island"],
  });
  // Two places at the top are not next to each other, and with the party nowhere every place is elsewhere.
  assert.deepEqual(from(place("island")).next, []);
  assert.deepEqual(from(null).elsewhere, ids(PLACES));
});

test("waysOn: back out, inside, then next to here, without what an exit already names", () => {
  const ways = (sceneIds: string[]) =>
    waysOn({
      entries: PLACES,
      here: place("mill"),
      exits: sceneIds.map((sceneId) => ({ id: sceneId, label: "x", sceneId })),
    }).map((w) => `${w.why}:${w.place.id}`);
  assert.deepEqual(ways([]), ["out:coast", "inside:cellar", "next:gate"]);
  assert.deepEqual(ways(["gate"]), ["out:coast", "inside:cellar"]);
  assert.deepEqual(waysOn({ entries: PLACES, here: null, exits: [] }), []);
  // An exit to a scene names its place when it happens in only one.
  const scenes = [scene("fight", ["gate"]), scene("chase", ["gate", "cellar"])];
  const past = (sceneId: string) =>
    waysOn({ entries: [...PLACES, ...scenes], here: place("mill"), exits: [{ id: "x", label: "x", sceneId }] }).map(
      (w) => w.place.id,
    );
  assert.deepEqual(past("fight"), ["coast", "cellar"]);
  assert.deepEqual(past("chase"), ["coast", "cellar", "gate"]);
});

test("newPlaceSpots: next to here, inside it, one step wider, or nowhere yet", () => {
  const spots = (here: CodexEntry | null) =>
    newPlaceSpots({ entries: PLACES, here }).map((s) => `${s.at}:${s.parentId}`);
  assert.deepEqual(spots(place("mill")), ["next:coast", "inside:mill", "elsewhere:world", "nowhere:null"]);
  assert.deepEqual(spots(place("island")), ["inside:island", "nowhere:null"]);
  assert.deepEqual(spots(null), ["nowhere:null"]);
});

test("areaLayer: the layer asked for when it can be, else the fight, or what is happening here", () => {
  const base = { asked: undefined, fighting: false, canFight: true };
  assert.equal(areaLayer(base), "area");
  assert.equal(areaLayer({ ...base, asked: "fight" }), "fight");
  assert.equal(areaLayer({ ...base, fighting: true }), "fight");
  assert.equal(areaLayer({ ...base, fighting: true, asked: "area" }), "area");
  assert.equal(areaLayer({ ...base, fighting: true, canFight: false }), "area");
});

test("momentsAround: this place's scenes, the ones left elsewhere, and the ones that follow the party", () => {
  const entries = [
    ...PLACES,
    entry("adv", { kind: "adventure" }),
    scene("done-here", ["mill"], { parentId: "adv", position: 0, status: "done" }),
    scene("playing", ["mill"], { parentId: "adv", position: 1, status: "active" }),
    scene("left", ["gate"], { parentId: "adv", position: 2, status: "waiting" }),
    scene("planned-there", ["gate"], { parentId: "adv", position: 3, status: "planned" }),
    scene("call", [], { parentId: "adv", position: 4, status: "planned" }),
    scene("dream", [], { status: "waiting" }),
    scene("told", [], { status: "done" }),
  ];
  const around = (here: string | null, playing: string | null) => {
    const m = momentsAround({
      entries,
      here: here ? place(here) : null,
      playing: entries.find((e) => e.id === playing) ?? null,
    });
    return [ids(m.atHere), ids(m.left), ids(m.others)];
  };
  assert.deepEqual(around("mill", "playing"), [["done-here", "playing"], ["left"], ["dream", "call"]]);
  // One that follows the party is on this page while it is played, and in no other list.
  assert.deepEqual(around("mill", "call"), [["call", "done-here", "playing"], ["left"], ["dream"]]);
  // Back at the gate, the one left there is one of the place's.
  assert.deepEqual(around("gate", null), [["left", "planned-there"], [], ["dream", "call"]]);
  // Nowhere: everything still to be played.
  assert.deepEqual(around(null, null), [[], ["left"], ["dream", "playing", "planned-there", "call"]]);
});

test("beginsAt: the places a scene would take the party to, none when it is played where they are", () => {
  const at = (here: string | null, links: string[]) =>
    ids(beginsAt({ scene: scene("s", links), here: here ? place(here) : null, entries: PLACES }));
  assert.deepEqual(at("mill", ["mill", "gate"]), []);
  assert.deepEqual(at("island", ["mill", "gate"]), ["gate", "mill"]);
  assert.deepEqual(at(null, ["mill"]), ["mill"]);
  assert.deepEqual(at("mill", []), []);
});

test("scenesAt: the scenes that link the place, in play order", () => {
  const entries = [...PLACES, scene("b", ["mill"], { position: 1 }), scene("a", ["mill"]), scene("c", ["gate"])];
  assert.deepEqual(ids(scenesAt({ placeId: "mill", entries })), ["a", "b"]);
});

test("otherPlaces: a person or an item is told to be elsewhere too; a scene that links it is no place, a faction is nowhere", () => {
  const npc = entry("npc", { kind: "npc" });
  const cult = entry("cult", { kind: "faction" });
  const mill = at("mill", null);
  const entries = [
    npc,
    cult,
    { ...mill, links: ["npc", "cult"] },
    entry("gate", { links: ["npc", "cult"] }),
    scene("ambush", ["npc"]),
  ];
  assert.deepEqual(ids(otherPlaces({ entry: npc, place: mill, entries })), ["gate"]);
  assert.deepEqual(otherPlaces({ entry: cult, place: mill, entries }), []);
});

test("the fight bar shows on the fight layer of a game with a turn order, for a seat that runs the fight", () => {
  const ruleset = Ruleset.parse(SAMPLE_D20);
  const fight = { asked: undefined, fighting: true, canFight: true, ruleset };
  assert.equal(showsFightBar(fight), true);
  assert.equal(showsFightBar({ ...fight, ruleset: null }), true);
  assert.equal(showsFightBar({ ...fight, fighting: false, asked: "fight" }), true);
  assert.equal(showsFightBar({ ...fight, fighting: false }), false);
  assert.equal(showsFightBar({ ...fight, asked: "area" }), false);
  assert.equal(showsFightBar({ ...fight, canFight: false }), false);
  assert.equal(showsFightBar({ ...fight, ruleset: { ...ruleset, initiative: undefined } }), false);
});
