"use client";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import type { Actor, Encounter } from "@inconsistable/core-schema";
import type { SidesInitiative } from "@inconsistable/rules-engine";

import { AllyChip } from "@/components/gm/track/components/ally-chip/ally-chip";
import { SideLine } from "@/components/ui/order-view/components/side-line/side-line";
import { TurnMark } from "@/components/ui/order-view/components/turn-mark/turn-mark";
import { ActorPicture } from "@/components/ui/actor-picture/actor-picture";
import { HealthBar } from "@/components/ui/health-bar/health-bar";
import type { SustainedOf } from "@/lib/sustained/sustained";
import { groupBySide, markOf } from "@/lib/sides/sides";
import { stateKey } from "@/lib/track/track";

type SidesOrderProps = {
  encounter: Encounter;
  sides: SidesInitiative;
  actors: ReadonlyMap<string, Actor>;
  selectedId: string | undefined;
  onSelect: (id: string) => void;
  /** What each combatant sustains (house decision #91), as chips on its row. */
  sustainedOf?: SustainedOf;
  /** A row's shortcuts beside its button: its tag and steppers (house decision #92). */
  shortcutsOf?: (actorId: string) => ReactNode;
  /** The room, for each character's thumbnail (house decision #155). */
  campaignId: string;
  /** The ruleset's party side (house decision #228): an ally's row carries its chip. */
  party: string | null;
};

// The order of a sides fight: where it stands, then one group per side in the ruleset's order. Each row is a big target
// that selects the combatant for the panel beside it and carries its turn mark.
export function SidesOrder({
  encounter,
  sides,
  actors,
  selectedId,
  onSelect,
  sustainedOf,
  shortcutsOf,
  campaignId,
  party,
}: SidesOrderProps) {
  const tState = useTranslations("combatState");
  const tVisibility = useTranslations("combatVisibility");
  return (
    <>
      <SideLine encounter={encounter} sides={sides} />
      {groupBySide({ combatants: encounter.combatants, sides }).map((g) => (
        <section key={g.id} className="stack" aria-label={g.label}>
          <h3 className="head">{g.label}</h3>
          <ol className="order seat-strip">
            {g.combatants.map((c) => {
              const word = stateKey({ current: false, healthState: actors.get(c.actorId)?.fields.healthState });
              return (
                <li
                  key={c.id}
                  className="combatant"
                  data-acting={c.id === encounter.currentId}
                  data-selected={c.id === selectedId}
                >
                  <button className="who" aria-pressed={c.id === selectedId} onClick={() => onSelect(c.id)}>
                    <span className="name">
                      <ActorPicture campaignId={campaignId} actor={actors.get(c.actorId) ?? { name: c.name }} />
                      {c.name}
                    </span>
                    <span className="row small dim">
                      <TurnMark mark={markOf({ encounter, combatant: c, sides })} />
                      <AllyChip party={party} combatant={c} actors={actors} />
                      <span className="chip">{tVisibility(c.visibility)}</span>
                      {word && (
                        <span className="state-word" data-state={word}>
                          {tState(word)}
                        </span>
                      )}
                    </span>
                    <HealthBar
                      combatant={c}
                      conditions={encounter.conditionDefs}
                      sustained={sustainedOf?.(c.actorId)}
                    />
                  </button>
                  {shortcutsOf?.(c.actorId)}
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </>
  );
}
