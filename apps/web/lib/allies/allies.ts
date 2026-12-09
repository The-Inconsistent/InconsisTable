import {
  isAlly,
  PARTY_KINDS,
  type ActionInput,
  type Actor,
  type ActorKind,
  type CodexEntry,
  type Combatant,
  type Encounter,
} from "@inconsistable/core-schema";
import type { CodexKindDef, Ruleset } from "@inconsistable/rules-engine";

// What the GM's screens offer for allies and followers (house decisions #228 to #231), read from the snapshot, the codex
// and the manifest alone. The server decides every rule: nothing here refuses, it only chooses what to offer.

export type Follow = NonNullable<CodexKindDef["follow"]>;

/** The lists of a kind's follow category (house decision #231): who may be given, fight as a foe, be run by a player. */
export type FollowList = Exclude<keyof NonNullable<Follow["category"]>, "field">;

/** The two sides a creature may join from the GM's screens: the opposing default, or the party side as an ally. */
export const JOINS = ["foe", "ally"] as const;
export type Joins = (typeof JOINS)[number];

/** The follow declaration of an entry's kind (house decision #229); undefined when it declares none. */
export const followOf = ({ ruleset, kind }: { ruleset: Ruleset | null | undefined; kind: CodexEntry["kind"] }) =>
  ruleset?.codex?.kinds[kind]?.follow;

/**
 * Whether the entry's category value is in one of the follow lists (house decision #231): a kind without a category, an
 * entry with no value and an omitted list allow it; an empty list allows nobody.
 */
export function allows({
  follow,
  entry,
  list,
}: {
  follow: Follow;
  entry: Pick<CodexEntry, "fields">;
  list: FollowList;
}): boolean {
  const category = follow.category;
  if (category === undefined) return true;
  const value = entry.fields[category.field];
  if (typeof value !== "string" || value === "") return true;
  return category[list]?.includes(value) ?? true;
}

/** The pack entry key the kind's `follow.stats` field holds on this entry; null when the kind names none or it is empty. */
export function statsOf({ follow, entry }: { follow: Follow; entry: Pick<CodexEntry, "fields"> }): string | null {
  if (follow.stats === undefined) return null;
  const value = entry.fields[follow.stats];
  return typeof value === "string" && value !== "" ? value : null;
}

/** The characters a follower is given to and an ally is run by: the room's actors of a party kind. */
export const partyActors = (actors: readonly Actor[]) => actors.filter((a) => PARTY_KINDS.has(a.kind));

/**
 * + FOLLOWERS: the entries following a character in the fight, of a kind that fields a stat block, and not fielded in it
 * yet. `add` hold a stat block to field; `noStats` name none, so they cannot join.
 */
export function followersToField({
  ruleset,
  entries,
  encounter,
  actors,
}: {
  ruleset: Ruleset | null | undefined;
  entries: readonly CodexEntry[];
  encounter: Pick<Encounter, "combatants"> | null;
  actors: readonly Pick<Actor, "id" | "codexEntryId">[];
}): { add: CodexEntry[]; noStats: CodexEntry[] } {
  const out = { add: [] as CodexEntry[], noStats: [] as CodexEntry[] };
  if (encounter === null) return out;
  const inFight = new Set(encounter.combatants.map((c) => c.actorId));
  const fielded = new Set(actors.flatMap((a) => (inFight.has(a.id) && a.codexEntryId ? [a.codexEntryId] : [])));
  for (const entry of entries) {
    if (entry.followsId === null || !inFight.has(entry.followsId) || fielded.has(entry.id)) continue;
    const follow = followOf({ ruleset, kind: entry.kind });
    if (follow?.stats === undefined) continue;
    (statsOf({ follow, entry }) === null ? out.noStats : out.add).push(entry);
  }
  return out;
}

/** What ADD TO FIGHT offers for an entry (house decision #231). */
export type FieldChoices = {
  /** It follows someone: the server places it on the party side, run by that character, so nothing is chosen. */
  followed: boolean;
  /** The sides it may join, in order; empty when it follows someone or may join neither. */
  joins: Joins[];
  /** Whether a player may run it, so RUN BY offers the characters. */
  playerRuns: boolean;
};

export function fieldChoices({
  follow,
  entry,
  party,
}: {
  follow: Follow;
  entry: Pick<CodexEntry, "fields" | "followsId">;
  party: string | null;
}): FieldChoices {
  const playerRuns = allows({ follow, entry, list: "playerRuns" });
  if (entry.followsId !== null) return { followed: true, joins: [], playerRuns };
  const joins = JOINS.filter((j) => (j === "foe" ? allows({ follow, entry, list: "foe" }) : party !== null));
  return { followed: false, joins, playerRuns };
}

/**
 * The one creature fielded from a codex entry. Temporary, as Auspex's fight rows are: the entry stays in the codex and is
 * fielded again for the next fight. The foe side sends no side (a spawn's default); an ally names the party side and its
 * runner, none for the GM.
 */
export function fieldAction({
  entryId,
  joins,
  party,
  controllerId,
}: {
  entryId: string;
  joins: Joins | null;
  party: string | null;
  controllerId: string | null;
}): ActionInput {
  const ally = joins === "ally" && party !== null;
  return {
    type: "actor.spawn",
    fromEntry: entryId,
    count: 1,
    temporary: true,
    ...(ally ? { side: party } : {}),
    ...(ally && controllerId !== null ? { controllerId } : {}),
  };
}

/** An ally's chip on its row: null for anyone else; else the name of the character whose player runs it, null for the GM. */
export function allyChip({
  party,
  combatant,
  kind,
  names,
}: {
  party: string | null;
  combatant: Pick<Combatant, "side" | "controllerId">;
  kind: ActorKind | undefined;
  names: ReadonlyMap<string, Pick<Actor, "name">>;
}): { runBy: string | null } | null {
  if (kind === undefined || !isAlly({ party, side: combatant.side, kind })) return null;
  const runner = combatant.controllerId === null ? undefined : names.get(combatant.controllerId);
  return { runBy: runner?.name ?? null };
}
