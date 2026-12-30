import type { RequestAnswer, SpendRequest } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

// The pure side of spend requests (house decision #43): the limits the form keeps to, and which answers are new.

export const REQUEST_AMOUNT = { min: 1, max: 99 } as const;
export const REQUEST_NOTE_MAX = 140;

/** The ruleset's resource labels by id; empty while the ruleset is not loaded. */
export const resourceLabels = (ruleset: Ruleset | null): ReadonlyMap<string, string> =>
  new Map((ruleset?.resources ?? []).map((r) => [r.id, r.label]));

/** The ruleset's spend labels by id (house decision #84); empty while the ruleset is not loaded. */
export const spendLabels = (ruleset: Ruleset | null): ReadonlyMap<string, string> =>
  new Map((ruleset?.spends ?? []).map((s) => [s.id, s.label]));

/** An amount held inside what the server takes. */
export const clampAmount = (n: number): number => Math.min(REQUEST_AMOUNT.max, Math.max(REQUEST_AMOUNT.min, n));

/** The pending requests for one resource of one character. */
export const pendingFor = ({
  requests,
  actorId,
  resourceId,
}: {
  requests: readonly SpendRequest[];
  actorId: string;
  resourceId: string;
}): SpendRequest[] => requests.filter((q) => q.actorId === actorId && q.resourceId === resourceId);

/** The answers not yet seen, oldest first (the snapshot lists the newest first). */
export const unseen = ({
  answers,
  seen,
}: {
  answers: readonly RequestAnswer[];
  seen: ReadonlySet<string>;
}): RequestAnswer[] => answers.filter((a) => !seen.has(a.id)).reverse();

/** Gone requests that keep their row at once: enough for a tap in flight, too few to push the page off the screen. */
export const GONE_ROWS_MAX = 3;

/**
 * The rows the GM's bar shows: the ones it showed, in their places, then the new ones. A gone one (answered or withdrawn)
 * keeps its row, so nothing moves under a finger; past the cap the first gone ones go, and `moved` says the rest did move.
 */
export function requestRows({ rows, live }: { rows: readonly SpendRequest[]; live: readonly SpendRequest[] }): {
  rows: readonly SpendRequest[];
  moved: boolean;
} {
  const waits = new Set(live.map((q) => q.id));
  const shown = new Set(rows.map((q) => q.id));
  let extra = rows.filter((q) => !waits.has(q.id)).length - GONE_ROWS_MAX;
  const kept = rows.filter((q) => waits.has(q.id) || extra-- <= 0);
  const fresh = live.filter((q) => !shown.has(q.id));
  const moved = kept.length < rows.length;
  return { rows: moved || fresh.length > 0 ? [...kept, ...fresh] : rows, moved };
}
