import { splitMentions, type CodexEntry, type CodexKind, type LatestBegin } from "@inconsistable/core-schema";
import { checkFieldValue, type Ruleset } from "@inconsistable/rules-engine";

import { declaredFields, shownFields, type ShownField } from "@/lib/entry-fields/entry-fields";
import { groupLinks, holdsPrep } from "@/lib/prep/prep";
import { EMPTY_PREP, resolveLine, type PrepWorld } from "@/lib/scene-prep/scene-prep";

// The scene being played, as a page (issue #216): what the AREA tab draws, worked out from the entries the GM's seat
// already holds. Nothing here sends anything.

/** The scene being played (status active), at most one. */
export const playingScene = (entries: readonly CodexEntry[]) =>
  entries.find((e) => e.kind === "scene" && e.status === "active") ?? null;

/** A scene's links by kind; `shown` is true once the entry is visible to the party or the public, to any audience. */
export function sceneCast({ scene, entries }: { scene: CodexEntry; entries: readonly CodexEntry[] }) {
  return groupLinks({ entry: scene, entries }).map(({ kind, entries: linked }) => ({
    kind: kind as CodexKind,
    entries: linked.map((entry) => ({ entry, shown: entry.visibility !== "gm" })),
  }));
}

/**
 * HERE NOW's two lists: what stays in the place, itself first, and what the scene being played brings (house decision
 * #250). Somebody who is always here is listed once, with what stays. `others` counts them all but the place.
 */
export function hereCast({
  place,
  playing,
  entries,
}: {
  place: CodexEntry | null;
  playing: CodexEntry | null;
  entries: readonly CodexEntry[];
}) {
  const stays = place
    ? [
        { kind: "location" as CodexKind, entries: [{ entry: place, shown: place.visibility !== "gm" }] },
        ...sceneCast({ scene: place, entries }),
      ]
    : [];
  const listed = new Set(stays.flatMap((g) => g.entries.map((e) => e.entry.id)));
  const brings = (playing ? sceneCast({ scene: playing, entries }) : [])
    .map((g) => ({ kind: g.kind, entries: g.entries.filter((e) => !listed.has(e.entry.id)) }))
    .filter((g) => g.entries.length > 0);
  const brought = brings.reduce((sum, g) => sum + g.entries.length, 0);
  return { stays, brings, listed, others: listed.size - (place ? 1 : 0) + brought };
}

/** An entry's shown fields split by what the ruleset declares: a `gm` field is closed, the rest read aloud or open. */
export function pageFields({ ruleset, entry }: { ruleset: Ruleset | null; entry: CodexEntry }) {
  const shown = shownFields({ ruleset, entry });
  const closed = (f: ShownField) => f.def.visibility === "gm";
  return { open: shown.filter((f) => !closed(f)), closed: shown.filter(closed) };
}

/** The room's latest begin and its scene while that scene is still the one played; null otherwise (TAKE BACK's guard). */
export function beginTakenBack({ begin, entries }: { begin: LatestBegin | null; entries: readonly CodexEntry[] }) {
  const scene = begin && entries.find((e) => e.id === begin.sceneId && e.status === "active");
  return begin && scene ? { begin, scene } : null;
}

/** The longest tagline the board carries; its line cuts it to the width. */
export const TAGLINE_MAX = 200;

/**
 * A scene's one line on the board: the first open (not `gm`) text field it holds, else the first line of its body with
 * mentions read as their titles, cut to TAGLINE_MAX.
 */
export function sceneTagline({ ruleset, scene }: { ruleset: Ruleset | null; scene: CodexEntry }): string {
  const open = shownFields({ ruleset, entry: scene }).find(
    (f) => f.def.type === "text" && f.def.visibility !== "gm" && typeof f.value === "string",
  );
  const body = splitMentions(scene.body)
    .map((p) => ("text" in p ? p.text : p.title))
    .join("");
  const text = (typeof open?.value === "string" ? open.value : body).trim().split("\n")[0] ?? "";
  return text.length > TAGLINE_MAX ? `${text.slice(0, TAGLINE_MAX - 1).trimEnd()}…` : text;
}

/** What a scene or a place needs before it is ready for the table (house decision #107): a field to fill, or an exit to wire. */
export type Fix = { kind: "field"; fieldId: string; label: string } | { kind: "exit"; lineId: string; label: string };

const isEmpty = (value: unknown) =>
  value === undefined ||
  value === null ||
  (typeof value === "string" && value.trim() === "") ||
  (Array.isArray(value) && value.length === 0);

/**
 * The fixes a scene has: each field its kind's `ready` names that is empty or no longer fits its declaration, then each
 * exit line naming no scene or place the GM's entries hold. A ruleset with no `ready` for scenes has only exit fixes; none
 * at all means ready. A seat without `secrets` is never sent a `gm` field's value, so such a field is not counted.
 */
export function sceneFixes({
  ruleset,
  scene,
  entries,
  secrets = true,
}: {
  ruleset: Ruleset | null;
  scene: CodexEntry;
  entries: readonly CodexEntry[];
  secrets?: boolean;
}): Fix[] {
  const needed = new Set(ruleset?.codex?.kinds[scene.kind]?.ready ?? []);
  const fields = declaredFields({ ruleset, kind: scene.kind })
    .filter(({ id, def }) => needed.has(id) && (secrets || def.visibility !== "gm"))
    .flatMap(({ id, def }): Fix[] => {
      const value = Object.hasOwn(scene.fields, id) ? scene.fields[id] : undefined;
      return isEmpty(value) || checkFieldValue({ def, value }) !== null
        ? [{ kind: "field", fieldId: id, label: def.label }]
        : [];
    });
  const targets = new Set(entries.filter(holdsPrep).map((e) => e.id));
  const exits = (scene.prep ?? EMPTY_PREP).exits.flatMap((l): Fix[] =>
    targets.has(l.sceneId) ? [] : [{ kind: "exit", lineId: l.id, label: l.label }],
  );
  return [...fields, ...exits];
}

/**
 * The missions of a scene (issue #216): the quests linked to the scene, with its status and the actors it is listed to
 * (an empty list: the whole table reads it). A quest linked to a place is always there, not a mission (house decision
 * #248).
 */
export function sceneMissions({ scene, entries }: { scene: CodexEntry; entries: readonly CodexEntry[] }) {
  const byId = new Map(entries.map((e) => [e.id, e]));
  return scene.links.flatMap((id) => {
    const quest = byId.get(id);
    return quest?.kind === "quest"
      ? [{ quest, status: quest.status, audience: quest.audienceMode === "listed" ? quest.audience : [] }]
      : [];
  });
}

/**
 * The pool lines of the scene being played that name one pool, each resolved against the room. The header's pool pad
 * draws them (issue #217); nothing is sent from here.
 */
export function scenePoolLines({
  entries,
  pool,
  world,
}: {
  entries: readonly CodexEntry[];
  pool: string;
  world: PrepWorld;
}) {
  const playing = playingScene(entries);
  return (playing?.prep ?? EMPTY_PREP).pools
    .filter((line) => line.pool === pool)
    .map((line) => ({ line, resolved: resolveLine({ kind: "pools", line, world }) }));
}
