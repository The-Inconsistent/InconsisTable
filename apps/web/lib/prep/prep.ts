import { splitMentions, type CodexEntry, type CodexKind } from "@inconsistable/core-schema";

import { entryPath, treeRows } from "../codex/codex.ts";

/** The kinds a scene can link, in the order the scene lists them (the api refuses any other). */
export const LINKABLE_KINDS = [
  "npc",
  "location",
  "faction",
  "item",
  "handout",
  "lore",
  "quest",
] as const satisfies readonly CodexKind[];

/** Whether an entry holds prepared lines, and so may be where an exit leads: a scene or a place (house decision #248). */
export const holdsPrep = (e: Pick<CodexEntry, "kind">) => e.kind === "scene" || e.kind === "location";

/** The kinds an entry can link: a place is found in the tree, so it links no other place (house decision #248). */
export const linkableKinds = (from: CodexKind): readonly CodexKind[] =>
  from === "location" ? LINKABLE_KINDS.filter((k) => k !== "location") : LINKABLE_KINDS;

/** The most Tests a scene plans (the action's own limit). */
export const PLANNED_TESTS_MAX = 10;

const byPosition = (a: CodexEntry, b: CodexEntry) => a.position - b.position;

/** An adventure and its scenes in play order; `loose` are scenes with no adventure. */
export type PrepTree = {
  adventures: { adventure: CodexEntry; scenes: CodexEntry[] }[];
  loose: CodexEntry[];
};

// The prep outline: adventures by position, each with its scenes by position. A scene whose adventure the seat can't
// see is loose, never dropped. `Array.sort` is stable, so equal positions keep the snapshot's order.
export function prepTree(entries: readonly CodexEntry[]): PrepTree {
  const scenes = entries.filter((e) => e.kind === "scene").sort(byPosition);
  const adventures = entries
    .filter((e) => e.kind === "adventure")
    .sort(byPosition)
    .map((adventure) => ({ adventure, scenes: scenes.filter((s) => s.parentId === adventure.id) }));
  const known = new Set(adventures.map((a) => a.adventure.id));
  return { adventures, loose: scenes.filter((s) => s.parentId === null || !known.has(s.parentId)) };
}

/** Places that sit in the same place, under the path to it (root first; empty at the top of the tree). */
export type PlaceGroup = { path: CodexEntry[]; places: CodexEntry[] };

/** Places by what they are in, the top of the tree first and then in its order, so a list says each path once. */
export function placeGroups({
  places,
  entries,
}: {
  places: readonly CodexEntry[];
  entries: readonly CodexEntry[];
}): PlaceGroup[] {
  const wanted = new Set(places.map((p) => p.id));
  const all = entries.filter((e) => e.kind === "location");
  const groups = new Map<string, PlaceGroup>();
  for (const { entry } of treeRows(all)) {
    if (!wanted.has(entry.id)) continue;
    const path = entryPath({ entries: all, entry });
    const key = path.at(-1)?.id ?? "";
    const group = groups.get(key) ?? { path, places: [] };
    group.places.push(entry);
    groups.set(key, group);
  }
  // What is in nothing has no path to stand under, so it comes first, not below another path's places.
  return [...groups.values()].sort((a, b) => Number(a.path.length > 0) - Number(b.path.length > 0));
}

/**
 * Where scenes can happen: every place one of them links, by what it is in, and the scenes that follow the party. A
 * scene of several places is in each of them.
 */
export function sceneMap({ scenes, entries }: { scenes: readonly CodexEntry[]; entries: readonly CodexEntry[] }) {
  const places = entries.filter((e) => e.kind === "location" && scenes.some((s) => s.links.includes(e.id)));
  const ids = new Set(places.map((p) => p.id));
  return {
    groups: placeGroups({ places, entries }),
    follows: scenes.filter((s) => !s.links.some((id) => ids.has(id))),
  };
}

/** The places the board names for these scenes: one of them happens there, or in a place inside. */
export function drawnPlaces({ scenes, entries }: { scenes: readonly CodexEntry[]; entries: readonly CodexEntry[] }) {
  const { groups } = sceneMap({ scenes, entries });
  return new Set(groups.flatMap((g) => [...g.path, ...g.places].map((p) => p.id)));
}

// Where a scene goes when moved one step: the index among its siblings the api should insert it at, or null at the end.
export function stepIndex({ siblings, id, step }: { siblings: readonly CodexEntry[]; id: string; step: -1 | 1 }) {
  const at = siblings.findIndex((s) => s.id === id);
  const to = at + step;
  return at < 0 || to < 0 || to >= siblings.length ? null : to;
}

/** A scene's links as entries, grouped by kind in LINKABLE_KINDS order; a link to an entry the seat lost is skipped. */
export function groupLinks({ entry, entries }: { entry: CodexEntry; entries: readonly CodexEntry[] }) {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const linked = entry.links.flatMap((id) => byId.get(id) ?? []);
  return LINKABLE_KINDS.map((kind) => ({ kind, entries: linked.filter((e) => e.kind === kind) })).filter(
    (g) => g.entries.length > 0,
  );
}

/** Entries a scene can still link: a linkable kind, not already linked, whose title holds the query. */
export function linkCandidates({
  entry,
  entries,
  query,
}: {
  entry: CodexEntry;
  entries: readonly CodexEntry[];
  query: string;
}) {
  const q = query.trim().toLowerCase();
  return entries.filter(
    (e) =>
      linkableKinds(entry.kind).includes(e.kind) &&
      e.id !== entry.id &&
      !entry.links.includes(e.id) &&
      (q === "" || e.title.toLowerCase().includes(q)),
  );
}

/**
 * The entries a scene's text names (a mention in its body or in any text field it holds) that it could link but has
 * not: they exist in `entries`, are not the scene, are of a linkable kind and are not linked yet. Each once, in the
 * order they are first named. Mentions only, nothing is inferred from a title (house decision #108).
 */
export function namedNotLinked({ scene, entries }: { scene: CodexEntry; entries: readonly CodexEntry[] }) {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const texts = [scene.body, ...Object.values(scene.fields).filter((v): v is string => typeof v === "string")];
  const seen = new Set<string>();
  return texts.flatMap((text) =>
    splitMentions(text).flatMap((part) => {
      const found = "id" in part && !seen.has(part.id) ? byId.get(part.id) : undefined;
      if (
        !found ||
        found.id === scene.id ||
        scene.links.includes(found.id) ||
        !linkableKinds(scene.kind).includes(found.kind)
      )
        return [];
      seen.add(found.id);
      return [found];
    }),
  );
}

/** True when a typed name is worth offering as a new entry: it is not empty and no entry already has that title. */
export function nameMatchesNone({ entries, name }: { entries: readonly CodexEntry[]; name: string }) {
  const q = name.trim().toLowerCase();
  return q !== "" && !entries.some((e) => e.title.trim().toLowerCase() === q);
}

const PLAYABLE_FIRST = ["active", "waiting", "planned"];

/**
 * Where ADD TO SCENE can put a creature: each adventure with its scenes, the scene in play first, then the waiting ones,
 * then planned (or with no status), then the played ones; scenes with no adventure come last.
 */
export function sceneTargets(entries: readonly CodexEntry[]) {
  const rank = (s: CodexEntry) => {
    const at = PLAYABLE_FIRST.indexOf(s.status ?? "planned");
    return at < 0 ? PLAYABLE_FIRST.length : at;
  };
  const tree = prepTree(entries);
  const sorted = (scenes: CodexEntry[]) => [...scenes].sort((a, b) => rank(a) - rank(b));
  return [
    ...tree.adventures.map((a) => ({ adventure: a.adventure as CodexEntry | null, scenes: sorted(a.scenes) })),
    { adventure: null, scenes: sorted(tree.loose) },
  ].filter((g) => g.scenes.length > 0);
}
