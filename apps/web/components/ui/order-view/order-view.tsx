import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import type { Combatant, Encounter } from "@inconsistable/core-schema";
import type { SidesInitiative } from "@inconsistable/rules-engine";

import { SideLine } from "@/components/ui/order-view/components/side-line/side-line";
import { TurnMark } from "@/components/ui/order-view/components/turn-mark/turn-mark";
import { EndNotice } from "@/components/ui/end-notice/end-notice";
import { HealthBar } from "@/components/ui/health-bar/health-bar";
import type { TermEnv } from "@/components/ui/term-card/term-card";
import { PHONE_ROW } from "@/lib/runs/constants";
import { phoneRow } from "@/lib/runs/runs";
import type { SustainedOf } from "@/lib/sustained/sustained";
import { groupBySide, markOf } from "@/lib/sides/sides";
import { phaseOf, stateKey } from "@/lib/track/track";

/**
 * `sides`: the seat's manifest `initiative` for a sides fight; without it the side ids word themselves.
 * `conditions`: the seat's manifest conditions, for the labels of the ones a combatant carries.
 */
type OrderViewProps = {
  encounter: Encounter;
  sides?: SidesInitiative;
  conditions?: readonly { id: string; label: string; summary?: string; cite?: string }[];
  /** What each combatant sustains (house decision #91), as chips beside its conditions. */
  sustainedOf?: SustainedOf;
  /** A phone's own characters (actor ids), each row marked YOU (house decision #117). */
  you?: readonly string[];
  /**
   * A phone's rows that open a card under them (house decision #117): a foe's, and any other shown in full that is not
   * the seat's own, allies included. Which is open, the toggle and the card; `sent`, whether the seat was sent the row's
   * actor; `runs`, the actor ids of the allies the seat runs (they count as its side); `line`, the line under an ally's
   * row saying who runs it (null for any other).
   */
  cards?: {
    open: string | null;
    onToggle: (combatantId: string) => void;
    card: (c: Combatant) => ReactNode;
    sent: (c: Combatant) => boolean;
    runs?: readonly string[];
    line?: (c: Combatant) => ReactNode;
  };
  /** A phone's conditions open what they mean on a tap (house decision #126); the TV takes no input and has none. */
  terms?: TermEnv;
  /** The TV: the players' characters (actor ids), so each row's side can say ally or foe (house decision #207). */
  party?: readonly string[];
};

// The turn order as a seat that doesn't run the fight sees it (the table screen, a phone): who acts, in order, with the
// health the seat was sent, a line each. The acting row is marked by an edge and by the word ACTING, not by colour alone.
// A sides fight (its snapshot carries `begun`) is grouped by side, each row marked with its turn.
export function OrderView({
  encounter,
  sides,
  conditions = [],
  sustainedOf,
  you = [],
  cards,
  terms,
  party,
}: OrderViewProps) {
  const t = useTranslations("orderView");
  const tState = useTranslations("combatState");
  const phase = phaseOf(encounter);
  const sided = encounter.begun !== undefined;
  const lineOf = (c: Combatant) => cards?.line?.(c) ?? null;
  // A phone's row: its own, a foe's, one with a card, or a plain one (lib/runs).
  const rowOf = (c: Combatant) =>
    cards === undefined
      ? PHONE_ROW.plain
      : phoneRow({
          combatant: c,
          combatants: encounter.combatants,
          held: you,
          runs: cards.runs ?? [],
          ally: lineOf(c) !== null,
          sent: cards.sent(c),
        });
  const isFoe = (c: Combatant) => rowOf(c) === PHONE_ROW.foe;
  const opens = (c: Combatant) => rowOf(c) === PHONE_ROW.foe || rowOf(c) === PHONE_ROW.card;
  // A row says its side for a World's stripe (house decision #207): a phone's, against its own characters; the TV's,
  // against the players' characters (`party`), so a side holding one of them is the ally.
  const partySides = new Set(encounter.combatants.filter((c) => party?.includes(c.actorId)).map((c) => c.side));
  const sideOf = (c: Combatant) => {
    if (cards !== undefined) return isFoe(c) ? "foe" : "ally";
    if (partySides.size === 0) return undefined;
    return partySides.has(c.side) ? "ally" : "foe";
  };

  // The row's name: one with a card opens it, anyone else's is a plain label; an ally's says who runs it. The health
  // stays outside the button, so a condition in it can open its own meaning.
  const who = (c: Combatant, rest: ReactNode) => {
    const line = lineOf(c);
    return (
      <span className="who" style={{ cursor: "default" }}>
        {opens(c) ? (
          <button className="who-toggle" aria-expanded={cards?.open === c.id} onClick={() => cards?.onToggle(c.id)}>
            <span className="name">{c.name}</span>
          </button>
        ) : (
          <span className="name">{c.name}</span>
        )}
        {/* On its own turn the phone's head and the row's mark say so already. */}
        {you.includes(c.actorId) && c.id !== encounter.currentId && (
          <span className="chip" data-you="true">
            {t("you")}
          </span>
        )}
        {line !== null && <span className="ally-line">{line}</span>}
        {rest}
      </span>
    );
  };
  const card = (c: Combatant) =>
    opens(c) && cards?.open === c.id ? (
      <li key={`${c.id}-card`} className="foe-card">
        {cards.card(c)}
      </li>
    ) : null;

  return (
    <section className="stack order-view" aria-label={t("label")}>
      <h2 className="title">
        {/* A sides fight that has not begun is still being set up: there is no round yet. */}
        {encounter.begun === false
          ? t("lineSetup")
          : phase
            ? t("roundPhase", { round: encounter.round, phase: phase.label })
            : t("round", { round: encounter.round })}{" "}
        {encounter.paused && <span className="chip">{t("paused")}</span>}
      </h2>
      <EndNotice encounter={encounter} />
      {/* Where the turns are, in a line: a phone (with `cards`) says it on its plate, and who acts is marked on its row. */}
      {sided && cards === undefined && encounter.currentId === null && <SideLine encounter={encounter} sides={sides} />}
      {/* A ranked or seated order has no side line: say here that a hidden combatant holds the turn (#68). */}
      {!sided && encounter.unseen && cards === undefined && (
        <p className="side-line" role="status">
          {t("lineUnseen")}
        </p>
      )}
      {sided ? (
        groupBySide({ combatants: encounter.combatants, sides }).map((g) => (
          <section key={g.id} className="stack" aria-label={g.label}>
            <h3 className="head">{g.label}</h3>
            <ol className="order seat-strip">
              {g.combatants.flatMap((c) => [
                <li
                  key={c.id}
                  className="combatant"
                  data-acting={c.id === encounter.currentId}
                  data-you={you.includes(c.actorId) || undefined}
                  data-side={sideOf(c)}
                >
                  {who(
                    c,
                    <HealthBar
                      combatant={c}
                      conditions={conditions}
                      sustained={sustainedOf?.(c.actorId)}
                      terms={terms}
                    />,
                  )}
                  <TurnMark mark={markOf({ encounter, combatant: c, sides })} />
                </li>,
                card(c),
              ])}
            </ol>
          </section>
        ))
      ) : (
        <ol className="order seat-strip">
          {encounter.combatants.flatMap((c) => {
            const acting = c.id === encounter.currentId;
            const first = c.id === encounter.firstId;
            const done = phase?.mode === "simultaneous" && encounter.done.includes(c.id);
            const word = stateKey({ current: acting, healthState: undefined });
            return [
              <li
                key={c.id}
                className="combatant"
                data-acting={acting}
                data-you={you.includes(c.actorId) || undefined}
                data-side={sideOf(c)}
              >
                {who(
                  c,
                  <>
                    {first && (
                      <span className="chip" data-first="true">
                        {t("first")}
                      </span>
                    )}
                    <HealthBar
                      combatant={c}
                      conditions={conditions}
                      sustained={sustainedOf?.(c.actorId)}
                      terms={terms}
                    />
                  </>,
                )}
                {done && <span className="chip">{t("done")}</span>}
                {word && (
                  <span className="state-word" data-state={word}>
                    {tState(word)}
                  </span>
                )}
              </li>,
              card(c),
            ];
          })}
        </ol>
      )}
    </section>
  );
}
