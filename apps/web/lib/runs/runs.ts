import { isAlly, type Actor, type CodexEntry, type Combatant, type Encounter } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import type { RulesEntry } from "@/lib/library/library";
import { PHONE_ROW, type PhoneRow } from "./constants";

// Allies a player runs and followers given to a character (house decisions #228 to #231), read from what this seat was
// sent. The server decides every rule: this only says which rows and entries the phone draws for whom.

/** Whether one of the seat's characters runs this combatant (house decision #230): only an ally has a runner. */
export const runsIt = ({ combatant, held }: { combatant: Combatant; held: readonly string[] }) =>
  combatant.controllerId !== null && held.includes(combatant.controllerId);

/** The combatants the seat runs, in the order's order. */
export const runsOf = ({ encounter, held }: { encounter: Encounter | null; held: readonly string[] }) =>
  encounter?.combatants.filter((combatant) => runsIt({ combatant, held })) ?? [];

/** Whether the seat holds this combatant or runs it: the phone takes its turn as its own. */
export const isMine = ({ combatant, held }: { combatant: Combatant; held: readonly string[] }) =>
  held.includes(combatant.actorId) || runsIt({ combatant, held });

/**
 * A row of a phone's order (house decision #117): the seat's own; a foe's (another side than its characters' or the
 * allies it runs, or any it does not hold when none of them fights; never an ally), which opens a card with its numbers
 * or the line saying there are none; another it does not hold shown in full whose actor it was sent, allies included,
 * which opens a card; or a plain one. `runs` are the actor ids of the allies the seat runs; `ally`, whether this row is
 * an ally; `sent`, whether the seat was sent its actor.
 */
export function phoneRow({
  combatant,
  combatants,
  held,
  runs,
  ally,
  sent,
}: {
  combatant: Combatant;
  combatants: readonly Combatant[];
  held: readonly string[];
  runs: readonly string[];
  ally: boolean;
  sent: boolean;
}): PhoneRow {
  if (held.includes(combatant.actorId)) return PHONE_ROW.own;
  const sides = new Set(
    combatants.filter((c) => held.includes(c.actorId) || runs.includes(c.actorId)).map((c) => c.side),
  );
  if (!ally && (sides.size === 0 || !sides.has(combatant.side))) return PHONE_ROW.foe;
  return combatant.visibility === "full" && sent ? PHONE_ROW.card : PHONE_ROW.plain;
}

/** Who runs an ally, as its row says it: this seat, the GM, or another player's character (by name). */
export type AllyLine = { by: "you" } | { by: "gm" } | { by: "other"; name: string };

/**
 * The line under an ally's row, or null for a row that is not an ally (house decision #228: on the party side and not of
 * a party kind). `actors` is what the seat was sent: an ally's actor always reaches it (house decision #117).
 */
export function allyLine({
  combatant,
  party,
  actors,
  held,
}: {
  combatant: Combatant;
  party: string | null;
  actors: readonly Actor[];
  held: readonly string[];
}): AllyLine | null {
  const kind = actors.find((a) => a.id === combatant.actorId)?.kind;
  if (kind === undefined || !isAlly({ party, side: combatant.side, kind })) return null;
  if (combatant.controllerId === null) return { by: "gm" };
  if (held.includes(combatant.controllerId)) return { by: "you" };
  return { by: "other", name: actors.find((a) => a.id === combatant.controllerId)?.name ?? "" };
}

/** The codex entries given to one of the seat's characters as followers (house decision #229), by title. */
export const followersOf = ({ entries, held }: { entries: readonly CodexEntry[]; held: readonly string[] }) =>
  entries
    .filter((e) => e.followsId !== null && held.includes(e.followsId))
    .toSorted((a, b) => a.title.localeCompare(b.title));

/**
 * Whom a followed entry follows, as the notebook marks it: the character's name (empty when the seat was not sent it)
 * and the kind's `follow.label` when the seat's manifest carries it (only the GM side's does today: house decision
 * #229), else null for the app's own word. Null for an entry following nobody.
 */
export function followsLine({
  entry,
  ruleset,
  actors,
}: {
  entry: CodexEntry;
  ruleset: Ruleset | null;
  actors: readonly Actor[];
}): { label: string | null; name: string } | null {
  if (entry.followsId === null) return null;
  return {
    label: ruleset?.codex?.kinds[entry.kind]?.follow?.label ?? null,
    name: actors.find((a) => a.id === entry.followsId)?.name ?? "",
  };
}

/** The seat-scoped rules route asked for a follower's stat block (house decision #231): served to its holder only. */
export const followerUrl = ({ campaignId, entryId }: { campaignId: string; entryId: string }) =>
  `/api/campaigns/${encodeURIComponent(campaignId)}/rules?${new URLSearchParams({ follower: entryId })}`;

const blocks = new Map<string, Promise<RulesEntry | null>>();

/**
 * A follower's stat block by `followerUrl`, read once per URL for the session: the one entry the route answers, or null
 * when it refuses, answers nothing or the read fails.
 */
// ponytail: a refused or failed read, and a stat block the GM changes later, stay as first read until the page reloads;
// key the cache by the entry's stats once the seat is sent a version of it.
export function readFollower({
  url,
  read,
}: {
  url: string;
  read: (url: string) => Promise<readonly RulesEntry[]>;
}): Promise<RulesEntry | null> {
  const cached = blocks.get(url);
  if (cached) return cached;
  const lookup = async () => {
    try {
      const [entry = null] = await read(url);
      return entry;
    } catch {
      return null;
    }
  };
  const found = lookup();
  blocks.set(url, found);
  return found;
}

/**
 * The seat-scoped rules reads for the entries of one type a strike's means name. An ally's runner asks twice (house
 * decision #245): what any seat reads, and what the ally's own lists name, which may be `gm`.
 */
export const meansUrls = ({
  campaignId,
  type,
  limit,
  allyId,
}: {
  campaignId: string;
  type: string;
  limit: number;
  allyId?: string;
}) => {
  const url = `/api/campaigns/${encodeURIComponent(campaignId)}/rules?${new URLSearchParams({ type, limit: String(limit) })}`;
  return allyId === undefined ? [url] : [url, `${url}&${new URLSearchParams({ ally: allyId })}`];
};
