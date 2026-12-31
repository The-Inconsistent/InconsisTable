import type { Actor, Encounter, LiveState } from "@inconsistable/core-schema";
import type { LayoutRow, Ruleset, SidesInitiative } from "@inconsistable/rules-engine";

import { layoutRows } from "../panels/panels.ts";
import { partsOf } from "../sheet/sheet.ts";
import { lineOf, type SidesLine } from "../sides/sides.ts";
import { currentOf } from "../track/track.ts";

/** One card of the table screen: an actor and the rows its ruleset lays out for the screen. */
export type ScreenCardOf = { actor: Actor; rows: readonly LayoutRow[] };

/**
 * The cards the table screen draws (house decision #127): every party character whose entity (or the shared layout)
 * declares a `screen` target that has something to draw. Without one, no card. They wait while a fight runs: the screen is the fight's alone.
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
    return rows && partsOf({ ruleset, actor, show: rows }).length > 0 ? [{ actor, rows }] : [];
  };
  return state.actors.filter((a) => a.kind === "pc").flatMap(card);
}

/** The most letters of a name the TV's turn line holds and still says what it is doing, in two lines. */
export const TURN_NAME = 28;
export const shortName = (name: string) => {
  const letters = Array.from(name);
  return letters.length > TURN_NAME
    ? `${letters
        .slice(0, TURN_NAME - 1)
        .join("")
        .trimEnd()}…`
    : name;
};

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
