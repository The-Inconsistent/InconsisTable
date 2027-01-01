import type { Codex, CodexEntry, ExitLine } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { entryPath } from "../codex/codex.ts";
import { prepTree } from "../prep/prep.ts";
import type { SceneLayer } from "./constants.ts";

// Where the party is and where it can go (house decision #248), worked out from the entries and the trail this seat
// already holds. A place is a `location` entry.

/** The last places before the current one that the bar names. */
const BEEN_SHOWN = 3;
/** The most places WHERE NEXT offers beside the written shortcuts; the rest are in GO TO. */
const WAYS_MAX = 6;

/** The place the party is at (null: nowhere yet) and the places it came through, oldest first, each once. */
export function whereabouts(codex: Pick<Codex, "entries" | "trail"> | null) {
  const byId = new Map(codex?.entries.map((e) => [e.id, e]));
  const trail = codex?.trail ?? [];
  const here = byId.get(trail.at(-1) ?? "") ?? null;
  // Each place at its latest visit.
  const before = [...new Set(trail.slice(0, -1).reverse())].filter((id) => id !== here?.id).reverse();
  return { here, been: before.flatMap((id) => byId.get(id) ?? []) };
}

export const lastBeen = (been: readonly CodexEntry[]) => been.slice(-BEEN_SHOWN);

/** A scene's places: the locations it links. */
export const scenePlaces = ({ scene, entries }: { scene: CodexEntry; entries: readonly CodexEntry[] }) =>
  entries.filter((e) => e.kind === "location" && scene.links.includes(e.id));

/**
 * The places beginning a scene can take the party to: none when it is played where the party is (it links that place, or
 * no place at all).
 */
export function beginsAt({
  scene,
  here,
  entries,
}: {
  scene: CodexEntry;
  here: CodexEntry | null;
  entries: readonly CodexEntry[];
}) {
  const places = scenePlaces({ scene, entries });
  return places.some((p) => p.id === here?.id) ? [] : places;
}

/**
 * The scenes the page lists, each once, in the adventures' order: at this place whatever became of them, with the one
 * being played first when it is of no place or another; left half played somewhere else; and the rest still to be
 * played, which follow the party, or with the party nowhere are all of them. The waiting ones come first there.
 */
export function momentsAround({
  entries,
  here,
  playing,
}: {
  entries: readonly CodexEntry[];
  here: CodexEntry | null;
  playing: CodexEntry | null;
}) {
  const { adventures, loose } = prepTree(entries);
  const all = [...adventures.flatMap((a) => a.scenes), ...loose];
  const isHere = (s: CodexEntry) => here !== null && s.links.includes(here.id);
  const anywhere = (s: CodexEntry) => scenePlaces({ scene: s, entries }).length === 0;
  const away = all.filter((s) => !isHere(s) && s.id !== playing?.id);
  const open = away.filter((s) => (here === null || anywhere(s)) && s.status !== "done" && s.status !== "skipped");
  const left = away.filter((s) => s.status === "waiting" && !anywhere(s));
  const others = open.filter((s) => !left.includes(s));
  return {
    atHere: [...(playing && !isHere(playing) ? [playing] : []), ...all.filter(isHere)],
    left,
    others: [...others.filter((s) => s.status === "waiting"), ...others.filter((s) => s.status !== "waiting")],
  };
}

/** The scenes that link a place, in their order in the adventure. */
export const scenesAt = ({ placeId, entries }: { placeId: string; entries: readonly CodexEntry[] }) =>
  entries
    .filter((e) => e.kind === "scene" && e.links.includes(placeId))
    .sort((a, b) => (a.parentId ?? "").localeCompare(b.parentId ?? "") || a.position - b.position);

/** The kinds that are somewhere, as people and things are; a faction, lore or a quest is linked wherever it matters. */
const SOMEWHERE = ["npc", "item"];

/** The other places a person or an item of a place is in too. */
export const otherPlaces = ({
  entry,
  place,
  entries,
}: {
  entry: CodexEntry;
  place: CodexEntry;
  entries: readonly CodexEntry[];
}) =>
  SOMEWHERE.includes(entry.kind)
    ? entries.filter((e) => e.kind === "location" && e.id !== place.id && e.links.includes(entry.id))
    : [];

/** Every other place, by where it is from here. With the party nowhere yet, every place is elsewhere. */
export function placesAround({ entries, here }: { entries: readonly CodexEntry[]; here: CodexEntry | null }) {
  const places = entries.filter((e) => e.kind === "location" && e.id !== here?.id);
  const out = here ? entryPath({ entries, entry: here }).reverse() : [];
  const byPosition = (a: CodexEntry, b: CodexEntry) => a.position - b.position;
  // Two places at the top of the tree are not next to each other: nothing says they are.
  const next = here?.parentId ? places.filter((p) => p.parentId === here.parentId).sort(byPosition) : [];
  const inside = here ? places.filter((p) => p.parentId === here.id).sort(byPosition) : [];
  const near = new Set([...out, ...next, ...inside].map((p) => p.id));
  return { next, out, inside, elsewhere: places.filter((p) => !near.has(p.id)) };
}
export type Around = keyof ReturnType<typeof placesAround>;
export const AROUND = ["next", "inside", "out", "elsewhere"] as const satisfies readonly Around[];

/** The places one step away that no written shortcut leads to already, itself or through the scene it begins there. */
export function waysOn({
  entries,
  here,
  exits,
}: {
  entries: readonly CodexEntry[];
  here: CodexEntry | null;
  exits: readonly ExitLine[];
}): { place: CodexEntry; why: Exclude<Around, "elsewhere"> }[] {
  const { next, inside, out } = placesAround({ entries, here });
  const targets = entries.filter((e) => exits.some((x) => x.sceneId === e.id));
  const written = new Set(
    targets.flatMap((e) => {
      const places = e.kind === "scene" ? scenePlaces({ scene: e, entries }) : [e];
      return places.length === 1 ? places.map((p) => p.id) : [];
    }),
  );
  return [
    ...out.slice(0, 1).map((place) => ({ place, why: "out" as const })),
    ...inside.map((place) => ({ place, why: "inside" as const })),
    ...next.map((place) => ({ place, why: "next" as const })),
  ]
    .filter((w) => !written.has(w.place.id))
    .slice(0, WAYS_MAX);
}

/** Where a place made on the spot may sit, the likeliest first; `parentId` null: in no other place yet. */
export function newPlaceSpots({ entries, here }: { entries: readonly CodexEntry[]; here: CodexEntry | null }) {
  const path = here ? entryPath({ entries, entry: here }) : [];
  const parent = path.at(-1);
  const above = path.at(-2);
  return [
    ...(parent ? [{ at: "next" as const, parentId: parent.id, title: parent.title }] : []),
    ...(here ? [{ at: "inside" as const, parentId: here.id, title: here.title }] : []),
    ...(above ? [{ at: "elsewhere" as const, parentId: above.id, title: above.title }] : []),
    { at: "nowhere" as const, parentId: null, title: "" },
  ];
}

/** Whether AREA shows its FIGHT layer: asked for, or a fight runs and no other layer was picked. */
const fightAsked = ({
  asked,
  fighting,
  canFight,
}: {
  asked: SceneLayer | undefined;
  fighting: boolean;
  canFight: boolean;
}) => canFight && (asked ?? (fighting ? "fight" : undefined)) === "fight";

/** A game without a turn order has no fight to run, so its FIGHT layer has no fight bar. */
export const lacksTurnOrder = (ruleset: Ruleset | null) => ruleset !== null && ruleset.initiative === undefined;

/** Whether AREA shows the fight bar, which then holds the spend requests in place of the strip under the tabs (#491). */
export const showsFightBar = ({ ruleset, ...layer }: Parameters<typeof fightAsked>[0] & { ruleset: Ruleset | null }) =>
  fightAsked(layer) && !lacksTurnOrder(ruleset);

/** The layer the tab shows: the one asked for when it can be, else the fight, or what is happening here. */
export function areaLayer({
  asked,
  fighting,
  canFight,
}: {
  asked: SceneLayer | undefined;
  fighting: boolean;
  canFight: boolean;
}): SceneLayer {
  if (fightAsked({ asked, fighting, canFight })) return "fight";
  return "area";
}
