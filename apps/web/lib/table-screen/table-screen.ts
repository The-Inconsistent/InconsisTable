import type { Actor, Encounter, LiveState } from "@inconsistable/core-schema";
import type { LayoutRow, Ruleset, SidesInitiative } from "@inconsistable/rules-engine";

import { layoutRows } from "../panels/panels.ts";
import { lineOf, type SidesLine } from "../sides/sides.ts";
import { currentOf } from "../track/track.ts";

/** One card of the table screen: an actor and the rows its ruleset lays out for the screen. */
export type ScreenCardOf = { actor: Actor; rows: readonly LayoutRow[] };

/**
 * The cards the table screen draws (house decision #127): every party character whose entity (or the shared layout)
 * declares a `screen` target. Without one, no card. They wait while a fight runs: the screen is the fight's alone.
 */
export function screenCardsOf({
  ruleset,
  state,
}: {
  ruleset: Ruleset | null | undefined;
  state: Pick<LiveState, "actors">;
}): ScreenCardOf[] {
  if (!ruleset) return [];
  const card = (actor: Actor): ScreenCardOf[] => {
    const rows = layoutRows({ ruleset, entity: actor.entity, target: "screen" });
    return rows && rows.length > 0 ? [{ actor, rows }] : [];
  };
  return state.actors.filter((a) => a.kind === "pc").flatMap(card);
}

/**
 * Whose turn it is, for the largest line on the TV. A sides fight says it itself (`lineOf`); in a ranked or seated order
 * it is who acts, a hidden combatant taking its turn (#68), or null: nobody has the turn (not started, or a phase
 * everyone plays at once).
 */
export function turnOf({ encounter, sides }: { encounter: Encounter; sides?: SidesInitiative }): SidesLine | null {
  if (encounter.begun !== undefined) return lineOf({ encounter, sides });
  const acting = currentOf(encounter);
  if (acting) return { key: "acting", name: acting.name };
  return encounter.unseen ? { key: "unseen" } : null;
}
