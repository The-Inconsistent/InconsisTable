import assert from "node:assert/strict";
import { test } from "node:test";

import type { ActionInput, ActionResult, Codex, CodexEntry } from "@inconsistable/core-schema";
import { Ruleset } from "@inconsistable/rules-engine";

import { SAMPLE_D20 } from "../../../../packages/rules-engine/src/fixtures/sample-d20.ts";
import {
  areaLayer,
  arriving,
  newPlaceSpots,
  otherPlaces,
  placesAround,
  playedAt,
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
});

test("newPlaceSpots: next to here, inside it, one step wider, or nowhere yet", () => {
  const spots = (here: CodexEntry | null) =>
    newPlaceSpots({ entries: PLACES, here }).map((s) => `${s.at}:${s.parentId}`);
  assert.deepEqual(spots(place("mill")), ["next:coast", "inside:mill", "elsewhere:world", "nowhere:null"]);
  assert.deepEqual(spots(place("island")), ["inside:island", "nowhere:null"]);
  assert.deepEqual(spots(null), ["nowhere:null"]);
});

test("areaLayer: the layer asked for when it can be, else the fight, the scene played here, or the place", () => {
  const playing = scene("s", ["mill"], { status: "active" });
  const entries = [...PLACES, playing];
  const base = { asked: undefined, fighting: false, canFight: true, playing, here: place("mill"), entries };
  assert.equal(areaLayer(base), "scene");
  assert.equal(areaLayer({ ...base, here: place("gate") }), "area"); // the party walked away from the scene
  assert.equal(areaLayer({ ...base, here: null }), "scene");
  assert.equal(areaLayer({ ...base, playing: { ...playing, links: [] }, here: place("gate") }), "scene");
  assert.equal(areaLayer({ ...base, playing: null, asked: "scene" }), "area");
  assert.equal(areaLayer({ ...base, asked: "area" }), "area");
  assert.equal(areaLayer({ ...base, asked: "area", here: null }), "scene"); // nowhere: there is no place to open
  assert.equal(areaLayer({ ...base, fighting: true }), "fight");
  assert.equal(areaLayer({ ...base, fighting: true, asked: "area" }), "area");
  assert.equal(areaLayer({ ...base, fighting: true, canFight: false }), "scene");
});

test("scenesAt: the scenes that link the place, in play order", () => {
  const entries = [...PLACES, scene("b", ["mill"], { position: 1 }), scene("a", ["mill"]), scene("c", ["gate"])];
  assert.deepEqual(ids(scenesAt({ placeId: "mill", entries })), ["a", "b"]);
});

test("arriving: a scene of one place takes the party there first; any other action is sent alone", async () => {
  const sent = async ({
    links,
    trail = ["gate"],
    refuse = false,
  }: {
    links: string[];
    trail?: string[];
    refuse?: boolean;
  }) => {
    const out: string[] = [];
    const send = async (a: ActionInput): Promise<ActionResult> => {
      out.push(a.type);
      return refuse ? { ok: false, error: "no" } : { ok: true };
    };
    const r = await arriving({ codex: codex(trail, [...PLACES, scene("s", links)]), send })({
      type: "scene.begin",
      sceneId: "s",
    });
    return [r.ok, ...out];
  };
  assert.deepEqual(await sent({ links: ["mill"] }), [true, "area.enter", "scene.begin"]);
  assert.deepEqual(await sent({ links: ["mill"], trail: ["mill"] }), [true, "scene.begin"]);
  assert.deepEqual(await sent({ links: ["mill", "gate"] }), [true, "scene.begin"]);
  assert.deepEqual(await sent({ links: [] }), [true, "scene.begin"]);
  // The arrival refused: the scene is not begun.
  assert.deepEqual(await sent({ links: ["mill"], refuse: true }), [false, "area.enter"]);
});

test("arriving: the begin is sent as following the arrival, whose notices then stay", async () => {
  const arrival: ActionResult = {
    ok: true,
    notices: [{ code: "revealSkipped", params: { line: "Miller", reason: "entryNotFound" } }],
  };
  const followed: (ActionResult | undefined)[] = [];
  const send = async (a: ActionInput, after?: ActionResult): Promise<ActionResult> => {
    followed.push(after);
    return a.type === "area.enter" ? arrival : { ok: true };
  };
  const begin = arriving({ codex: codex(["gate"], [...PLACES, scene("s", ["mill"])]), send });
  await begin({ type: "scene.begin", sceneId: "s" });
  assert.deepEqual(followed, [undefined, arrival]);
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

test("playedAt: a scene is played here when it links this place, or none; one of another place is not", () => {
  const here = place("mill");
  const played = (links: string[]) => playedAt({ scene: scene("s", links), here, entries: PLACES });
  assert.deepEqual([played(["mill", "gate"]), played([]), played(["gate"])], [true, true, false]);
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
